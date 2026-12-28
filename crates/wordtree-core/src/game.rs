//! A game of `WordTree`: the bag, two racks, turns, and the end.
//!
//! Two seats, A and B. In a record A is always the human; the seed decides who
//! opens. The 80 tiles are shuffled once from the seed and drawn off the end of
//! the bag; the opener draws seven, then the other seat.
//!
//! A turn is a [`Move`]: a play, an exchange, or a pass.
//!
//! - **Play.** The tiles must be in the mover's rack (an Acorn placement uses an
//!   Acorn); [`crate::play::evaluate`] decides the rest and the score. The rack
//!   then refills to seven from the bag.
//! - **Exchange.** Only while the bag holds at least a rack's worth. The mover
//!   draws replacements first, then the returned tiles go into the bag, then the
//!   bag is reshuffled with an RNG keyed on the seed and the number of moves
//!   applied so far, so a replay that skips a refused move still reshuffles the
//!   same way.
//! - **Pass.** Always allowed.
//!
//! **The end.** When the bag is empty and a player's rack empties, that player
//! has gone out. After six turns in a row that score nothing, the game has
//! stalled. Either way each player loses the value of the tiles left in their
//! rack, and a player who went out gains the other's. The higher score wins;
//! level scores are a draw. A refused move changes nothing.

use serde::{Deserialize, Serialize};

use crate::board::{Board, Layout};
use crate::dawg::Dawg;
use crate::notation::{self, NotationError};
use crate::play::{evaluate, Placement, PlayError, ScoredWord};
use crate::rng::DetRng;
use crate::tiles::{ACORNS, TILES};
use crate::RACK_SIZE;

/// Consecutive scoreless turns that end the game.
pub const STALL_TURNS: u8 = 6;

/// A seat at the table.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Seat {
    /// Seat A: the human, in a record.
    A,
    /// Seat B: the engine, in a record.
    B,
}

impl Seat {
    /// The other seat.
    #[must_use]
    pub fn other(self) -> Seat {
        match self {
            Seat::A => Seat::B,
            Seat::B => Seat::A,
        }
    }

    /// `0` for A, `1` for B.
    #[must_use]
    pub fn idx(self) -> usize {
        match self {
            Seat::A => 0,
            Seat::B => 1,
        }
    }
}

/// A tile in a rack or the bag: a letter (`0..26`), or an Acorn not yet
/// standing for one. Letters order before Acorns.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum RackTile {
    /// A lettered tile.
    Letter(u8),
    /// A wildcard.
    Acorn,
}

impl RackTile {
    /// What the tile scores if left in a rack at the end.
    #[must_use]
    pub fn value(self) -> u32 {
        match self {
            RackTile::Letter(l) => TILES.get(usize::from(l)).map_or(0, |t| u32::from(t.value)),
            RackTile::Acorn => 0,
        }
    }

    /// A stable byte: the letter, or 26 for an Acorn.
    #[must_use]
    pub fn code(self) -> u8 {
        match self {
            RackTile::Letter(l) => l,
            RackTile::Acorn => 26,
        }
    }
}

/// One turn's action.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Move {
    /// Put tiles on the board.
    Play(Vec<Placement>),
    /// Swap these rack tiles for ones from the bag.
    Exchange(Vec<RackTile>),
    /// Do nothing.
    Pass,
}

/// What an accepted move did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Turn {
    /// Who moved.
    pub seat: Seat,
    /// Points scored (0 for an exchange or a pass).
    pub score: u32,
    /// The words a play formed, with their scores.
    pub words: Vec<ScoredWord>,
}

/// Why the game ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EndReason {
    /// This seat emptied its rack with the bag empty.
    WentOut(Seat),
    /// Six scoreless turns in a row.
    Stalled,
}

/// How the game ended. Final scores are in [`GameState::scores`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct End {
    /// Why.
    pub reason: EndReason,
    /// The higher final score, or `None` for a draw.
    pub winner: Option<Seat>,
}

/// Why a move was refused.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum RuleError {
    /// The game is over.
    #[error("the game is over")]
    GameOver,
    /// A tile the move uses is not in the mover's rack.
    #[error("a tile is not in the rack")]
    NotInRack,
    /// An exchange of nothing.
    #[error("nothing to exchange")]
    EmptyExchange,
    /// Fewer tiles in the bag than a rack holds.
    #[error("the bag is too low to exchange")]
    BagTooSmall,
    /// The placement is not legal.
    #[error(transparent)]
    Play(#[from] PlayError),
    /// The move code is not a canonical code.
    #[error(transparent)]
    Notation(#[from] NotationError),
}

/// A position built by hand, for tests and tools. Nothing checks that its
/// tiles add up to a real bag.
#[derive(Debug, Clone)]
pub struct Fixture {
    /// The seed exchanges reshuffle from.
    pub seed: u64,
    /// The board.
    pub board: Board,
    /// `[A, B]`.
    pub racks: [Vec<RackTile>; 2],
    /// The bag; the end is drawn first.
    pub bag: Vec<RackTile>,
    /// Who moves next (and is taken as the opener).
    pub to_move: Seat,
    /// `[A, B]`.
    pub scores: [i32; 2],
}

/// The whole position, both racks and the bag order included. Only the core
/// and replay see this; a player sees a [`crate::view::View`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GameState {
    seed: u64,
    opener: Seat,
    to_move: Seat,
    board: Board,
    racks: [Vec<RackTile>; 2],
    bag: Vec<RackTile>,
    scores: [i32; 2],
    applied: u32,
    scoreless: u8,
    end: Option<End>,
}

/// Every tile, `a` to `z` then the Acorns, before shuffling.
fn full_bag() -> Vec<RackTile> {
    let mut bag = Vec::new();
    for (letter, spec) in (0u8..).zip(TILES.iter()) {
        bag.extend(std::iter::repeat_n(
            RackTile::Letter(letter),
            usize::from(spec.count),
        ));
    }
    bag.extend(std::iter::repeat_n(RackTile::Acorn, ACORNS as usize));
    bag
}

impl GameState {
    /// A new game on the shipped board: the bag shuffled from `seed`, the opener
    /// drawn from the same stream, seven tiles each.
    #[must_use]
    pub fn new(seed: u64) -> Self {
        let mut rng = DetRng::from_seed(seed);
        let mut bag = full_bag();
        rng.shuffle(&mut bag);
        let opener = if rng.index(2) == 0 { Seat::A } else { Seat::B };
        let mut s = GameState {
            seed,
            opener,
            to_move: opener,
            board: Board::new(Layout::shipped()),
            racks: [Vec::new(), Vec::new()],
            bag,
            scores: [0, 0],
            applied: 0,
            scoreless: 0,
            end: None,
        };
        s.refill(opener);
        s.refill(opener.other());
        s
    }

    /// A position from a [`Fixture`].
    #[must_use]
    pub fn from_fixture(f: Fixture) -> Self {
        GameState {
            seed: f.seed,
            opener: f.to_move,
            to_move: f.to_move,
            board: f.board,
            racks: f.racks,
            bag: f.bag,
            scores: f.scores,
            applied: 0,
            scoreless: 0,
            end: None,
        }
    }

    /// The seed.
    #[must_use]
    pub fn seed(&self) -> u64 {
        self.seed
    }

    /// Who moved first.
    #[must_use]
    pub fn opener(&self) -> Seat {
        self.opener
    }

    /// Who moves next.
    #[must_use]
    pub fn to_move(&self) -> Seat {
        self.to_move
    }

    /// The board.
    #[must_use]
    pub fn board(&self) -> &Board {
        &self.board
    }

    /// A seat's rack, in the order its tiles arrived.
    #[must_use]
    pub fn rack(&self, seat: Seat) -> &[RackTile] {
        &self.racks[seat.idx()]
    }

    /// Tiles left in the bag.
    #[must_use]
    pub fn bag_len(&self) -> usize {
        self.bag.len()
    }

    /// The bag in draw order (the end is drawn first). Hidden from players: a
    /// [`crate::view::View`] carries only counts.
    #[must_use]
    pub fn bag_tiles(&self) -> &[RackTile] {
        &self.bag
    }

    /// `[A, B]`; final once [`GameState::end`] is `Some`.
    #[must_use]
    pub fn scores(&self) -> [i32; 2] {
        self.scores
    }

    /// Moves accepted so far.
    #[must_use]
    pub fn applied(&self) -> u32 {
        self.applied
    }

    /// Scoreless turns in a row so far.
    #[must_use]
    pub fn scoreless_turns(&self) -> u8 {
        self.scoreless
    }

    /// How the game ended, once it has.
    #[must_use]
    pub fn end(&self) -> Option<End> {
        self.end
    }

    /// Apply a move code (see [`crate::notation`]).
    ///
    /// # Errors
    ///
    /// [`RuleError::Notation`] if the code is not canonical, else as [`GameState::apply`].
    pub fn apply_code(&mut self, code: &str) -> Result<Turn, RuleError> {
        let mv = notation::decode(&self.board, code)?;
        self.apply(&mv)
    }

    /// Apply `mv` for the seat to move. On error nothing changes.
    ///
    /// # Errors
    ///
    /// The [`RuleError`] that refuses the move.
    pub fn apply(&mut self, mv: &Move) -> Result<Turn, RuleError> {
        if self.end.is_some() {
            return Err(RuleError::GameOver);
        }
        let seat = self.to_move;
        let turn = match mv {
            Move::Play(placements) => self.play(seat, placements)?,
            Move::Exchange(tiles) => self.exchange(seat, tiles)?,
            Move::Pass => Turn {
                seat,
                score: 0,
                words: Vec::new(),
            },
        };
        self.scoreless = if turn.score == 0 {
            self.scoreless.saturating_add(1)
        } else {
            0
        };
        self.applied = self.applied.saturating_add(1);
        self.to_move = seat.other();
        if self.end.is_none() && self.scoreless >= STALL_TURNS {
            self.finish(EndReason::Stalled);
        }
        Ok(turn)
    }

    fn play(&mut self, seat: Seat, placements: &[Placement]) -> Result<Turn, RuleError> {
        let needed = placements.iter().map(|p| {
            if p.tile.is_acorn() {
                RackTile::Acorn
            } else {
                RackTile::Letter(p.tile.letter())
            }
        });
        let remaining = take(&self.racks[seat.idx()], needed)?;
        let scored = evaluate(&self.board, placements, &Dawg::embedded())?;
        for p in placements {
            self.board.set(p.row, p.col, p.tile);
        }
        self.racks[seat.idx()] = remaining;
        self.scores[seat.idx()] += i32::try_from(scored.total).unwrap_or(i32::MAX);
        self.refill(seat);
        if self.bag.is_empty() && self.racks[seat.idx()].is_empty() {
            self.finish(EndReason::WentOut(seat));
        }
        Ok(Turn {
            seat,
            score: scored.total,
            words: scored.words,
        })
    }

    fn exchange(&mut self, seat: Seat, tiles: &[RackTile]) -> Result<Turn, RuleError> {
        if tiles.is_empty() {
            return Err(RuleError::EmptyExchange);
        }
        if self.bag.len() < RACK_SIZE {
            return Err(RuleError::BagTooSmall);
        }
        let remaining = take(&self.racks[seat.idx()], tiles.iter().copied())?;
        self.racks[seat.idx()] = remaining;
        self.refill(seat);
        self.bag.extend_from_slice(tiles);
        DetRng::for_exchange(self.seed, self.applied).shuffle(&mut self.bag);
        Ok(Turn {
            seat,
            score: 0,
            words: Vec::new(),
        })
    }

    /// Draw from the end of the bag until the rack holds seven or the bag is empty.
    fn refill(&mut self, seat: Seat) {
        while self.racks[seat.idx()].len() < RACK_SIZE {
            let Some(t) = self.bag.pop() else { break };
            self.racks[seat.idx()].push(t);
        }
    }

    fn finish(&mut self, reason: EndReason) {
        let left = [rack_value(&self.racks[0]), rack_value(&self.racks[1])];
        for seat in [Seat::A, Seat::B] {
            self.scores[seat.idx()] -= left[seat.idx()];
        }
        if let EndReason::WentOut(seat) = reason {
            self.scores[seat.idx()] += left[seat.other().idx()];
        }
        let [a, b] = self.scores;
        let winner = match a.cmp(&b) {
            std::cmp::Ordering::Greater => Some(Seat::A),
            std::cmp::Ordering::Less => Some(Seat::B),
            std::cmp::Ordering::Equal => None,
        };
        self.end = Some(End { reason, winner });
    }
}

fn rack_value(rack: &[RackTile]) -> i32 {
    let total: u32 = rack.iter().map(|t| t.value()).sum();
    i32::try_from(total).unwrap_or(i32::MAX)
}

/// `rack` without one of each of `needed`, keeping the order of what is left.
fn take(
    rack: &[RackTile],
    needed: impl Iterator<Item = RackTile>,
) -> Result<Vec<RackTile>, RuleError> {
    let mut left = rack.to_vec();
    for t in needed {
        let Some(i) = left.iter().position(|&x| x == t) else {
            return Err(RuleError::NotInRack);
        };
        left.remove(i);
    }
    Ok(left)
}
