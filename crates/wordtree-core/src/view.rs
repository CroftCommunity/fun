//! What one seat can see. This is what the engine takes and what the wasm
//! binding hands the page; never [`GameState`], which holds the other rack and
//! the bag order.

use serde::Serialize;

use crate::board::SIZE;
use crate::game::{End, GameState, RackTile, Seat};
use crate::tiles::{ACORNS, TILES};

/// One seat's view of the game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct View {
    /// Whose view this is.
    pub seat: Seat,
    /// Who moves next.
    pub to_move: Seat,
    /// Who moved first.
    pub opener: Seat,
    /// `[A, B]`.
    pub scores: [i32; 2],
    /// This seat's rack.
    pub rack: Vec<RackTile>,
    /// How many tiles the other seat holds.
    pub opponent_rack_len: usize,
    /// The other seat's rack, shown only once the game is over.
    pub opponent_rack: Option<Vec<RackTile>>,
    /// Tiles left in the bag.
    pub bag_len: usize,
    /// Tiles this seat has not seen (the bag and the other rack together), as
    /// counts: `a` to `z`, then Acorns. Never their order or their split.
    pub unseen: [u8; 27],
    /// The board as rows: `.` empty, `a-z` a lettered tile, `A-Z` an Acorn.
    pub board: Vec<String>,
    /// Scoreless turns in a row so far.
    pub scoreless_turns: u8,
    /// How the game ended, once it has.
    pub end: Option<End>,
}

impl View {
    /// `seat`'s view of `s`.
    #[must_use]
    pub fn for_seat(s: &GameState, seat: Seat) -> View {
        let mut unseen = [0u8; 27];
        for (n, spec) in unseen.iter_mut().zip(TILES.iter()) {
            *n = spec.count;
        }
        unseen[26] = ACORNS as u8;
        let mut seen = |code: u8| {
            if let Some(n) = unseen.get_mut(usize::from(code)) {
                *n = n.saturating_sub(1);
            }
        };
        for t in s.rack(seat) {
            seen(t.code());
        }
        for r in 0..SIZE as u8 {
            for c in 0..SIZE as u8 {
                if let Some(t) = s.board().tile(r, c) {
                    seen(if t.is_acorn() { 26 } else { t.letter() });
                }
            }
        }
        let other = s.rack(seat.other());
        View {
            seat,
            to_move: s.to_move(),
            opener: s.opener(),
            scores: s.scores(),
            rack: s.rack(seat).to_vec(),
            opponent_rack_len: other.len(),
            opponent_rack: s.end().map(|_| other.to_vec()),
            bag_len: s.bag_len(),
            unseen,
            board: s.board().to_rows(),
            scoreless_turns: s.scoreless_turns(),
            end: s.end(),
        }
    }
}
