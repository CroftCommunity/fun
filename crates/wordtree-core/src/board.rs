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

static SHIPPED: &str = include_str!("../data/board.txt");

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

    fn from_char(c: char) -> Option<Self> {
        Some(match c {
            '.' => Square::Plain,
            'S' => Square::Seed,
            'l' => Square::Leaf,
            'b' => Square::Blossom,
            'B' => Square::Branch,
            'C' => Square::Crown,
            _ => return None,
        })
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
    /// The layout `WordTree` ships (`data/board.txt`).
    ///
    /// # Errors
    ///
    /// Only if the committed file is malformed, which the crate's tests rule out.
    pub fn shipped() -> Result<Self, LayoutError> {
        Self::parse(SHIPPED)
    }

    /// Read a layout from text, one row per line.
    ///
    /// # Errors
    ///
    /// A [`LayoutError`] naming the first problem: the row count, a row's
    /// length, an unknown character, or not exactly one Seed.
    pub fn parse(text: &str) -> Result<Self, LayoutError> {
        let rows: Vec<&str> = text.lines().collect();
        if rows.len() != SIZE {
            return Err(LayoutError::RowCount);
        }
        let mut squares = [[Square::Plain; SIZE]; SIZE];
        let mut seed = None;
        for (r, line) in rows.iter().enumerate() {
            if line.chars().count() != SIZE {
                return Err(LayoutError::RowLength { row: r });
            }
            for (c, ch) in line.chars().enumerate() {
                let sq = Square::from_char(ch).ok_or(LayoutError::BadSquare { row: r, col: c })?;
                if sq == Square::Seed {
                    if seed.is_some() {
                        return Err(LayoutError::TwoSeeds);
                    }
                    seed = Some((r as u8, c as u8));
                }
                squares[r][c] = sq;
            }
        }
        let seed = seed.ok_or(LayoutError::NoSeed)?;
        Ok(Layout { squares, seed })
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

    /// The squares the next tile of a play may go on, given the squares already
    /// staged this turn: empty, unstaged, and on a line (row or column) that
    /// holds every staged square. On an empty board the line must also hold the
    /// Seed. Whether the finished play connects and spells words is
    /// [`crate::play::evaluate`]'s to say; this only keeps the play one line.
    #[must_use]
    pub fn next_squares(&self, staged: &[(u8, u8)]) -> Vec<(u8, u8)> {
        if staged.len() >= RACK_SIZE {
            return Vec::new();
        }
        let first = self.is_empty();
        let (sr, sc) = self.layout.seed;
        let row_ok = |r: u8| staged.iter().all(|&(sr2, _)| sr2 == r) && (!first || r == sr);
        let col_ok = |c: u8| staged.iter().all(|&(_, sc2)| sc2 == c) && (!first || c == sc);
        let mut out = Vec::new();
        for r in 0..SIZE_U8 {
            for c in 0..SIZE_U8 {
                let free = self.tile(r, c).is_none() && !staged.contains(&(r, c));
                let on_line = if staged.is_empty() && !first {
                    true
                } else {
                    row_ok(r) || col_ok(c)
                };
                if free && on_line {
                    out.push((r, c));
                }
            }
        }
        out
    }
}
