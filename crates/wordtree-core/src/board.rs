//! The board: a 13 by 13 grid of squares, some of which multiply, with tiles on it.
//!
//! The layout lives in `data/board.txt`, one character per square:
//! `.` plain, `S` the Seed (the start square; it multiplies nothing),
//! `l` Leaf (letter x2), `b` Blossom (letter x3), `B` Branch (word x2),
//! `C` Crown (word x3). Lowercase multiplies a letter, uppercase a word.

use crate::RACK_SIZE;

/// Squares per side.
pub const SIZE: usize = 13;
const SIZE_U8: u8 = SIZE as u8;

const SHIPPED: &str = include_str!("../data/board.txt");

const SHIPPED_LAYOUT: Layout = match Layout::parse(SHIPPED) {
    Ok(layout) => layout,
    Err(_) => panic!("data/board.txt is not a valid layout"),
};

/// What a square does to the tile placed on it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Square {
    /// No multiplier.
    Plain,
    /// The start square: the first play must cover it. No multiplier.
    Seed,
    /// Doubles the letter placed on it.
    Leaf,
    /// Triples the letter placed on it.
    Blossom,
    /// Doubles every word the tile placed on it is part of.
    Branch,
    /// Triples every word the tile placed on it is part of.
    Crown,
}

impl Square {
    /// The factor applied to a new tile's value on this square.
    #[must_use]
    pub fn letter_multiplier(self) -> u32 {
        match self {
            Square::Leaf => 2,
            Square::Blossom => 3,
            _ => 1,
        }
    }

    /// The factor applied to a word whose new tile is on this square.
    #[must_use]
    pub fn word_multiplier(self) -> u32 {
        match self {
            Square::Branch => 2,
            Square::Crown => 3,
            _ => 1,
        }
    }

    /// The square's name, as the board labels it.
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Square::Plain => "plain",
            Square::Seed => "Seed",
            Square::Leaf => "Leaf",
            Square::Blossom => "Blossom",
            Square::Branch => "Branch",
            Square::Crown => "Crown",
        }
    }

    const fn from_byte(b: u8) -> Option<Self> {
        Some(match b {
            b'.' => Square::Plain,
            b'S' => Square::Seed,
            b'l' => Square::Leaf,
            b'b' => Square::Blossom,
            b'B' => Square::Branch,
            b'C' => Square::Crown,
            _ => return None,
        })
    }

    /// A stable byte for the square, for the state hash.
    pub(crate) fn code(self) -> u8 {
        match self {
            Square::Plain => 0,
            Square::Seed => 1,
            Square::Leaf => 2,
            Square::Blossom => 3,
            Square::Branch => 4,
            Square::Crown => 5,
        }
    }

    fn to_char(self) -> char {
        match self {
            Square::Plain => '.',
            Square::Seed => 'S',
            Square::Leaf => 'l',
            Square::Blossom => 'b',
            Square::Branch => 'B',
            Square::Crown => 'C',
        }
    }
}

/// Layout text [`Layout::parse`] refuses. Rows and columns count from 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum LayoutError {
    /// Not exactly [`SIZE`] rows.
    #[error("not {SIZE} rows")]
    RowCount,
    /// A row is not exactly [`SIZE`] squares.
    #[error("row {row} is not {SIZE} squares")]
    RowLength {
        /// The offending row.
        row: usize,
    },
    /// A character that names no square.
    #[error("({row},{col}) is not a square")]
    BadSquare {
        /// Its row.
        row: usize,
        /// Its column.
        col: usize,
    },
    /// No Seed.
    #[error("no Seed")]
    NoSeed,
    /// More than one Seed.
    #[error("more than one Seed")]
    TwoSeeds,
}

/// Where the multipliers and the Seed are.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    squares: [[Square; SIZE]; SIZE],
    seed: (u8, u8),
}

impl Layout {
    /// The layout `WordTree` ships (`data/board.txt`), parsed at compile time:
    /// a malformed file fails the build, so this cannot fail at run time.
    #[must_use]
    pub const fn shipped() -> Self {
        SHIPPED_LAYOUT
    }

    /// Read a layout from text, one row per line.
    ///
    /// # Errors
    ///
    /// A [`LayoutError`] naming the first problem met reading row by row: a row
    /// of the wrong length, an unknown character, a second Seed; then the row
    /// count, then a missing Seed.
    pub const fn parse(text: &str) -> Result<Self, LayoutError> {
        let bytes = text.as_bytes();
        let mut squares = [[Square::Plain; SIZE]; SIZE];
        let mut seed: Option<(u8, u8)> = None;
        let (mut r, mut c, mut i) = (0usize, 0usize, 0usize);
        while i < bytes.len() {
            let b = bytes[i];
            i += 1;
            if b == b'\r' {
                continue;
            }
            if b == b'\n' {
                if c != SIZE {
                    return Err(LayoutError::RowLength { row: r });
                }
                r += 1;
                c = 0;
                continue;
            }
            if r >= SIZE {
                return Err(LayoutError::RowCount);
            }
            if c >= SIZE {
                return Err(LayoutError::RowLength { row: r });
            }
            let Some(sq) = Square::from_byte(b) else {
                return Err(LayoutError::BadSquare { row: r, col: c });
            };
            if matches!(sq, Square::Seed) {
                if seed.is_some() {
                    return Err(LayoutError::TwoSeeds);
                }
                seed = Some((r as u8, c as u8));
            }
            squares[r][c] = sq;
            c += 1;
        }
        if c != 0 {
            if c != SIZE {
                return Err(LayoutError::RowLength { row: r });
            }
            r += 1;
        }
        if r != SIZE {
            return Err(LayoutError::RowCount);
        }
        match seed {
            Some(seed) => Ok(Layout { squares, seed }),
            None => Err(LayoutError::NoSeed),
        }
    }

    /// The square at `(row, col)`; off the board reads as plain.
    #[must_use]
    pub fn at(&self, row: u8, col: u8) -> Square {
        self.squares
            .get(usize::from(row))
            .and_then(|r| r.get(usize::from(col)))
            .copied()
            .unwrap_or(Square::Plain)
    }

    /// The Seed's `(row, col)`.
    #[must_use]
    pub fn seed(&self) -> (u8, u8) {
        self.seed
    }

    /// The layout as text, the form [`Layout::parse`] reads, newline-terminated.
    #[must_use]
    pub fn to_text(&self) -> String {
        let mut out = String::with_capacity(SIZE * (SIZE + 1));
        for row in &self.squares {
            out.extend(row.iter().map(|s| s.to_char()));
            out.push('\n');
        }
        out
    }
}

/// A tile on the board or in a rack: a letter, and whether it is an Acorn
/// standing as that letter (an Acorn scores 0).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Tile {
    letter: u8,
    acorn: bool,
}

impl Tile {
    /// A tile showing `letter` (`0..26`).
    #[must_use]
    pub fn new(letter: u8, acorn: bool) -> Self {
        Tile { letter, acorn }
    }

    /// The letter shown, `0..26`.
    #[must_use]
    pub fn letter(self) -> u8 {
        self.letter
    }

    /// Whether this is an Acorn.
    #[must_use]
    pub fn is_acorn(self) -> bool {
        self.acorn
    }
}

/// Tile rows [`Board::from_rows`] refuses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum BoardError {
    /// Not exactly [`SIZE`] rows.
    #[error("not {SIZE} rows")]
    RowCount,
    /// A row is not exactly [`SIZE`] squares.
    #[error("row {row} is not {SIZE} squares")]
    RowLength {
        /// The offending row.
        row: usize,
    },
    /// A character that is neither `.` nor a letter.
    #[error("({row},{col}) is not a tile")]
    BadTile {
        /// Its row.
        row: usize,
        /// Its column.
        col: usize,
    },
}

/// A layout with tiles on it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Board {
    layout: Layout,
    cells: [[Option<Tile>; SIZE]; SIZE],
}

impl Board {
    /// An empty board.
    #[must_use]
    pub fn new(layout: Layout) -> Self {
        Board {
            layout,
            cells: [[None; SIZE]; SIZE],
        }
    }

    /// A board from tile rows: `.` empty, `a-z` a lettered tile, `A-Z` an Acorn
    /// standing as that letter. For tests and fixtures.
    ///
    /// # Errors
    ///
    /// A [`BoardError`] for the wrong number or length of rows, or a bad character.
    pub fn from_rows(layout: Layout, rows: &[impl AsRef<str>]) -> Result<Self, BoardError> {
        if rows.len() != SIZE {
            return Err(BoardError::RowCount);
        }
        let mut board = Board::new(layout);
        for (r, line) in rows.iter().enumerate() {
            let line = line.as_ref();
            if line.chars().count() != SIZE {
                return Err(BoardError::RowLength { row: r });
            }
            for (c, ch) in line.chars().enumerate() {
                board.cells[r][c] = match ch {
                    '.' => None,
                    'a'..='z' => Some(Tile::new(ch as u8 - b'a', false)),
                    'A'..='Z' => Some(Tile::new(ch as u8 - b'A', true)),
                    _ => return Err(BoardError::BadTile { row: r, col: c }),
                };
            }
        }
        Ok(board)
    }

    /// The layout under the tiles.
    #[must_use]
    pub fn layout(&self) -> &Layout {
        &self.layout
    }

    /// The tile at `(row, col)`, if any; off the board is empty.
    #[must_use]
    pub fn tile(&self, row: u8, col: u8) -> Option<Tile> {
        self.cells
            .get(usize::from(row))
            .and_then(|r| r.get(usize::from(col)))
            .copied()
            .flatten()
    }

    /// Whether no tile has been played.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.cells.iter().flatten().all(Option::is_none)
    }

    /// The tiles as rows, the form [`Board::from_rows`] reads: `.` empty,
    /// `a-z` a lettered tile, `A-Z` an Acorn.
    #[must_use]
    pub fn to_rows(&self) -> Vec<String> {
        self.cells
            .iter()
            .map(|row| {
                row.iter()
                    .map(|cell| match cell {
                        None => '.',
                        Some(t) if t.is_acorn() => char::from(b'A' + t.letter()),
                        Some(t) => char::from(b'a' + t.letter()),
                    })
                    .collect()
            })
            .collect()
    }

    /// Put `tile` on `(row, col)`. Callers check legality first.
    pub(crate) fn set(&mut self, row: u8, col: u8, tile: Tile) {
        if let Some(cell) = self
            .cells
            .get_mut(usize::from(row))
            .and_then(|r| r.get_mut(usize::from(col)))
        {
            *cell = Some(tile);
        }
    }

    /// The squares the next tile of a play may go on, given the squares already
    /// staged this turn and how many tiles the rack holds (`rack_len`): empty,
    /// unstaged, on a line (row or column) through every staged square, and
    /// **reachable** on it. Reachable means the play could still be finished:
    /// the tiles needed to span the staged squares and this one (squares already
    /// holding a tile are free), plus any needed to extend the line until it
    /// touches a tile already down (or covers the Seed, on an empty board), fit
    /// in the rack. Whether the finished play spells words is
    /// [`crate::play::evaluate`]'s to say.
    #[must_use]
    pub fn next_squares(&self, staged: &[(u8, u8)], rack_len: usize) -> Vec<(u8, u8)> {
        let budget = rack_len.min(RACK_SIZE);
        if staged.len() >= budget {
            return Vec::new();
        }
        let mut out = Vec::new();
        for r in 0..SIZE_U8 {
            for c in 0..SIZE_U8 {
                if self.tile(r, c).is_some() || staged.contains(&(r, c)) {
                    continue;
                }
                let across = staged.iter().all(|&(sr, _)| sr == r)
                    && self.reachable(true, r, c, staged, budget);
                let down = !across
                    && staged.iter().all(|&(_, sc)| sc == c)
                    && self.reachable(false, c, r, staged, budget);
                if across || down {
                    out.push((r, c));
                }
            }
        }
        out
    }

    /// Whether a play along one line can include `pos` and every staged square
    /// and still be finished within `budget` tiles. `line` is the row (across)
    /// or the column (down); positions run along it.
    fn reachable(
        &self,
        across: bool,
        line: u8,
        pos: u8,
        staged: &[(u8, u8)],
        budget: usize,
    ) -> bool {
        let at = |p: u8| if across { (line, p) } else { (p, line) };
        let occupied = |p: u8| p < SIZE_U8 && self.tile(at(p).0, at(p).1).is_some();
        let mut lo = pos;
        let mut hi = pos;
        for &(r, c) in staged {
            let p = if across { c } else { r };
            lo = lo.min(p);
            hi = hi.max(p);
        }
        // Every empty square from lo to hi needs a tile; staged ones already have one.
        let filled = (lo..=hi).filter(|&p| !occupied(p)).count();
        if filled > budget {
            return false;
        }
        let spare = budget - filled;
        let touches = |p: u8| -> bool {
            let (r, c) = at(p);
            let side = |dr: i8, dc: i8| {
                let (nr, nc) = (r.checked_add_signed(dr), c.checked_add_signed(dc));
                matches!((nr, nc), (Some(nr), Some(nc)) if self.tile(nr, nc).is_some())
            };
            side(-1, 0) || side(1, 0) || side(0, -1) || side(0, 1)
        };
        if self.is_empty() {
            let (sr, sc) = self.layout.seed;
            let (seed_line, seed_pos) = if across { (sr, sc) } else { (sc, sr) };
            if seed_line != line {
                return false;
            }
            let cost = if seed_pos < lo {
                usize::from(lo - seed_pos)
            } else {
                usize::from(seed_pos.saturating_sub(hi))
            };
            return cost <= spare;
        }
        if (lo..=hi).any(|p| occupied(p) || touches(p)) {
            return true;
        }
        // Extend outward one empty square at a time, up to the spare tiles.
        for step in 1..=spare {
            let step = u8::try_from(step).unwrap_or(u8::MAX);
            let left = lo.checked_sub(step);
            let right = hi.checked_add(step).filter(|&p| p < SIZE_U8);
            if left.is_some_and(touches) || right.is_some_and(touches) {
                return true;
            }
        }
        false
    }
}
