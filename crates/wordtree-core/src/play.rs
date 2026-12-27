//! Whether a play is legal, and what it scores.
//!
//! A play puts one to [`RACK_SIZE`] tiles on empty squares in one row or one
//! column, with no gap that an existing tile does not fill. The first play
//! covers the Seed; every later play touches a tile already down. Every word
//! the play forms (the word along its line, and each word across it through a
//! new tile) must be in the dictionary.
//!
//! A word scores the sum of its letters' values, with Leaf and Blossom
//! multiplying the new tiles on them, times the product of the Branch and Crown
//! squares under its new tiles. A premium under a tile from an earlier turn
//! counts for nothing. An Acorn's letter is worth 0. Playing all seven rack
//! tiles adds [`FULL_BLOOM`].
//!
//! Checks run in a fixed order, so a play breaking several rules always reports
//! the same one: empty, too many tiles, off the board, occupied, same square
//! twice, not one line, a gap, missing the Seed or not connected, no word, then
//! the first word (in reading order) not in the dictionary.

use crate::board::{Board, Tile, SIZE};
use crate::dawg::Dawg;
use crate::tiles::TILES;
use crate::RACK_SIZE;

/// The bonus for playing all seven rack tiles in one turn. A draft value:
/// Phase 5 of the plan sets it by self-play.
pub const FULL_BLOOM: u32 = 35;

const SIZE_U8: u8 = SIZE as u8;

/// One tile put down this turn.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Placement {
    /// Row, `0..13`.
    pub row: u8,
    /// Column, `0..13`.
    pub col: u8,
    /// The tile, with the letter it shows.
    pub tile: Tile,
}

impl Placement {
    /// A tile showing `letter` (`0..26`) at `(row, col)`; `acorn` if it is an Acorn.
    #[must_use]
    pub fn new(row: u8, col: u8, letter: u8, acorn: bool) -> Self {
        Placement {
            row,
            col,
            tile: Tile::new(letter, acorn),
        }
    }
}

/// One word a play forms, and what it scores.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScoredWord {
    /// The word, lowercase.
    pub text: String,
    /// Its first square's row.
    pub row: u8,
    /// Its first square's column.
    pub col: u8,
    /// Whether it reads across (else down).
    pub across: bool,
    /// Its score.
    pub score: u32,
}

/// What a legal play scores.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlayScore {
    /// The words formed: the word along the play's line first, then the words
    /// across it in line order.
    pub words: Vec<ScoredWord>,
    /// The play's score, Full Bloom included.
    pub total: u32,
    /// Whether all seven rack tiles were played.
    pub full_bloom: bool,
}

/// Why a play is not legal.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum PlayError {
    /// No tiles.
    #[error("no tiles placed")]
    Empty,
    /// More tiles than a rack holds.
    #[error("more than {RACK_SIZE} tiles")]
    TooManyTiles,
    /// A tile off the board.
    #[error("({row},{col}) is off the board")]
    OffBoard {
        /// Its row.
        row: u8,
        /// Its column.
        col: u8,
    },
    /// A tile on a square that already has one.
    #[error("({row},{col}) is taken")]
    Occupied {
        /// Its row.
        row: u8,
        /// Its column.
        col: u8,
    },
    /// Two tiles on one square.
    #[error("two tiles on ({row},{col})")]
    SameSquare {
        /// Its row.
        row: u8,
        /// Its column.
        col: u8,
    },
    /// The tiles are not in one row or one column.
    #[error("not in one line")]
    NotInLine,
    /// An empty square between the tiles.
    #[error("a gap in the line")]
    Gap,
    /// The first play does not cover the Seed.
    #[error("the first play must cover the Seed")]
    MissesSeed,
    /// A later play touches no tile already down.
    #[error("not connected to the tiles already down")]
    NotConnected,
    /// The play forms no word of two or more letters.
    #[error("no word formed")]
    NoWord,
    /// A word formed is not in the dictionary.
    #[error("{0} is not a word")]
    NotAWord(String),
}

/// Check `play` against `board` and `dict`, and score it. Does not change the board.
///
/// # Errors
///
/// The first [`PlayError`] the play breaks, in the order the module doc gives.
pub fn evaluate(board: &Board, play: &[Placement], dict: &Dawg) -> Result<PlayScore, PlayError> {
    if play.is_empty() {
        return Err(PlayError::Empty);
    }
    if play.len() > RACK_SIZE {
        return Err(PlayError::TooManyTiles);
    }
    for (i, p) in play.iter().enumerate() {
        if p.row >= SIZE_U8 || p.col >= SIZE_U8 {
            return Err(PlayError::OffBoard {
                row: p.row,
                col: p.col,
            });
        }
        if board.tile(p.row, p.col).is_some() {
            return Err(PlayError::Occupied {
                row: p.row,
                col: p.col,
            });
        }
        if play[..i].iter().any(|q| (q.row, q.col) == (p.row, p.col)) {
            return Err(PlayError::SameSquare {
                row: p.row,
                col: p.col,
            });
        }
    }

    let one_row = play.iter().all(|p| p.row == play[0].row);
    let one_col = play.iter().all(|p| p.col == play[0].col);
    if !one_row && !one_col {
        return Err(PlayError::NotInLine);
    }
    // A single tile is both; read it across first.
    let across = one_row;
    let mut sorted = play.to_vec();
    sorted.sort_by_key(|p| if across { p.col } else { p.row });

    let view = Overlay { board, play };
    let (first, last) = (sorted[0], sorted[sorted.len() - 1]);
    let gap = if across {
        (first.col..=last.col).any(|c| view.tile(first.row, c).is_none())
    } else {
        (first.row..=last.row).any(|r| view.tile(r, first.col).is_none())
    };
    if gap {
        return Err(PlayError::Gap);
    }

    if board.is_empty() {
        let seed = board.layout().seed();
        if !play.iter().any(|p| (p.row, p.col) == seed) {
            return Err(PlayError::MissesSeed);
        }
    } else if !play.iter().any(|p| touches_existing(board, p.row, p.col)) {
        return Err(PlayError::NotConnected);
    }

    let mut spans = Vec::new();
    let main = view.span(first.row, first.col, across);
    if main.len >= 2 {
        spans.push(main);
    }
    for p in &sorted {
        let cross = view.span(p.row, p.col, !across);
        if cross.len >= 2 {
            spans.push(cross);
        }
    }
    // A single tile whose across word is too short still forms its down word,
    // which the loop above found as a cross word.
    if spans.is_empty() {
        return Err(PlayError::NoWord);
    }

    let mut words = Vec::with_capacity(spans.len());
    for span in spans {
        let (text, letters) = view.spell(&span);
        if !dict.contains(&letters) {
            return Err(PlayError::NotAWord(text));
        }
        let score = view.score(&span);
        words.push(ScoredWord {
            text,
            row: span.row,
            col: span.col,
            across: span.across,
            score,
        });
    }
    let full_bloom = play.len() == RACK_SIZE;
    let total =
        words.iter().map(|w| w.score).sum::<u32>() + if full_bloom { FULL_BLOOM } else { 0 };
    Ok(PlayScore {
        words,
        total,
        full_bloom,
    })
}

/// Whether a single tile at `p` reads across: its across word is at least as
/// long as its down word. The move code writes a single tile this way.
pub(crate) fn single_tile_reads_across(board: &Board, p: Placement) -> bool {
    let play = [p];
    let view = Overlay { board, play: &play };
    view.span(p.row, p.col, true).len >= view.span(p.row, p.col, false).len
}

fn touches_existing(board: &Board, row: u8, col: u8) -> bool {
    let up = row.checked_sub(1).map(|r| (r, col));
    let left = col.checked_sub(1).map(|c| (row, c));
    [up, Some((row + 1, col)), left, Some((row, col + 1))]
        .into_iter()
        .flatten()
        .any(|(r, c)| board.tile(r, c).is_some())
}

/// A run of tiles along one line.
struct Span {
    row: u8,
    col: u8,
    across: bool,
    len: u8,
}

impl Span {
    /// The square `i` steps along the run.
    fn square(&self, i: u8) -> (u8, u8) {
        if self.across {
            (self.row, self.col + i)
        } else {
            (self.row + i, self.col)
        }
    }
}

/// The board as it would be with the play's tiles down.
struct Overlay<'a> {
    board: &'a Board,
    play: &'a [Placement],
}

impl Overlay<'_> {
    /// The tile at a square, and whether it is new this turn.
    fn get(&self, row: u8, col: u8) -> Option<(Tile, bool)> {
        if let Some(t) = self.board.tile(row, col) {
            return Some((t, false));
        }
        self.play
            .iter()
            .find(|p| (p.row, p.col) == (row, col))
            .map(|p| (p.tile, true))
    }

    fn tile(&self, row: u8, col: u8) -> Option<Tile> {
        self.get(row, col).map(|(t, _)| t)
    }

    /// The maximal run through `(row, col)` in one direction.
    fn span(&self, row: u8, col: u8, across: bool) -> Span {
        let step_back = |r: u8, c: u8| {
            if across {
                c.checked_sub(1).map(|c| (r, c))
            } else {
                r.checked_sub(1).map(|r| (r, c))
            }
        };
        let (mut r, mut c) = (row, col);
        while let Some((pr, pc)) = step_back(r, c) {
            if self.tile(pr, pc).is_none() {
                break;
            }
            (r, c) = (pr, pc);
        }
        let mut span = Span {
            row: r,
            col: c,
            across,
            len: 0,
        };
        loop {
            let (sr, sc) = span.square(span.len);
            if sr >= SIZE_U8 || sc >= SIZE_U8 || self.tile(sr, sc).is_none() {
                break;
            }
            span.len += 1;
        }
        span
    }

    fn spell(&self, span: &Span) -> (String, Vec<u8>) {
        let letters: Vec<u8> = (0..span.len)
            .filter_map(|i| {
                let (r, c) = span.square(i);
                self.tile(r, c).map(Tile::letter)
            })
            .collect();
        let text = letters.iter().map(|&l| char::from(b'a' + l)).collect();
        (text, letters)
    }

    fn score(&self, span: &Span) -> u32 {
        let layout = self.board.layout();
        let mut sum = 0;
        let mut word_multiplier = 1;
        for i in 0..span.len {
            let (r, c) = span.square(i);
            let Some((tile, new)) = self.get(r, c) else {
                continue;
            };
            let value = if tile.is_acorn() {
                0
            } else {
                TILES
                    .get(usize::from(tile.letter()))
                    .map_or(0, |t| u32::from(t.value))
            };
            if new {
                let square = layout.at(r, c);
                sum += value * square.letter_multiplier();
                word_multiplier *= square.word_multiplier();
            } else {
                sum += value;
            }
        }
        sum * word_multiplier
    }
}
