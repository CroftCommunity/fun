//! Move codes: exactly one spelling for each move, so a record cannot be
//! written two ways.
//!
//! - **Play** `r,c,d:letters`: `r,c` the first new tile (0-based, no leading
//!   zeros), `d` `a` (across) or `d` (down), `letters` the new tiles only, in
//!   line order, lowercase for a lettered tile and uppercase for an Acorn
//!   standing as that letter. Tiles already on the board are stepped over, not
//!   written. A single tile takes the direction of the longer word it forms,
//!   across on a tie.
//! - **Exchange** `x:tiles`: letters ascending, then `?` for each Acorn.
//! - **Pass** `-`.
//!
//! [`decode`] refuses any other spelling, so a record either replays exactly or
//! does not verify.

use crate::board::{Board, SIZE};
use crate::game::{Move, RackTile};
use crate::play::{single_tile_reads_across, Placement};
use crate::RACK_SIZE;

const SIZE_U8: u8 = SIZE as u8;

/// Why a code was refused, or a move has no code.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum NotationError {
    /// Not of the form above.
    #[error("not a move code")]
    Syntax,
    /// A tile would land off the board.
    #[error("off the board")]
    OffBoard,
    /// The first new tile is on a taken square.
    #[error("the first tile's square is taken")]
    Occupied,
    /// A valid-looking code that is not the canonical spelling of its move.
    #[error("not the canonical spelling")]
    NotCanonical,
    /// A play whose tiles are not one unbroken line, so no code can name it.
    #[error("not one line")]
    NotOneLine,
    /// A play or exchange of no tiles.
    #[error("no tiles")]
    Empty,
}

/// The canonical code for `mv` on `board`.
///
/// # Errors
///
/// [`NotationError::Empty`] for no tiles, [`NotationError::NotOneLine`] for a play
/// that is not one unbroken line, or the error decoding its code would give.
pub fn encode(board: &Board, mv: &Move) -> Result<String, NotationError> {
    match mv {
        Move::Pass => Ok("-".to_owned()),
        Move::Exchange(tiles) => {
            if tiles.is_empty() {
                return Err(NotationError::Empty);
            }
            let mut sorted = tiles.clone();
            sorted.sort_unstable();
            Ok(format!(
                "x:{}",
                sorted.iter().map(|&t| tile_char(t)).collect::<String>()
            ))
        }
        Move::Play(placements) => {
            let Some(&first) = placements.first() else {
                return Err(NotationError::Empty);
            };
            let one_row = placements.iter().all(|p| p.row == first.row);
            let one_col = placements.iter().all(|p| p.col == first.col);
            if !one_row && !one_col {
                return Err(NotationError::NotOneLine);
            }
            let across = if placements.len() == 1 {
                single_tile_reads_across(board, first)
            } else {
                one_row
            };
            let mut sorted = placements.clone();
            sorted.sort_by_key(|p| if across { p.col } else { p.row });
            let letters: String = sorted.iter().map(|p| placement_char(*p)).collect();
            let code = format!(
                "{},{},{}:{letters}",
                sorted[0].row,
                sorted[0].col,
                if across { 'a' } else { 'd' }
            );
            if walk(board, sorted[0].row, sorted[0].col, across, &letters)? != sorted {
                return Err(NotationError::NotOneLine);
            }
            Ok(code)
        }
    }
}

/// The move a canonical code names on `board`.
///
/// # Errors
///
/// A [`NotationError`] for anything but the canonical spelling of a move.
pub fn decode(board: &Board, code: &str) -> Result<Move, NotationError> {
    if code == "-" {
        return Ok(Move::Pass);
    }
    if let Some(tiles) = code.strip_prefix("x:") {
        let parsed: Vec<RackTile> = tiles
            .chars()
            .map(|c| match c {
                'a'..='z' => Ok(RackTile::Letter(c as u8 - b'a')),
                '?' => Ok(RackTile::Acorn),
                _ => Err(NotationError::Syntax),
            })
            .collect::<Result<_, _>>()?;
        if parsed.is_empty() || parsed.len() > RACK_SIZE {
            return Err(NotationError::Syntax);
        }
        let mv = Move::Exchange(parsed);
        return canonical(board, code, mv);
    }
    let (head, letters) = code.split_once(':').ok_or(NotationError::Syntax)?;
    let mut parts = head.split(',');
    let (Some(r), Some(c), Some(d), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(NotationError::Syntax);
    };
    let (row, col) = (number(r)?, number(c)?);
    let across = match d {
        "a" => true,
        "d" => false,
        _ => return Err(NotationError::Syntax),
    };
    if letters.is_empty()
        || letters.len() > RACK_SIZE
        || !letters.bytes().all(|b| b.is_ascii_alphabetic())
    {
        return Err(NotationError::Syntax);
    }
    let mv = Move::Play(walk(board, row, col, across, letters)?);
    canonical(board, code, mv)
}

/// `mv` if `code` is its canonical spelling.
fn canonical(board: &Board, code: &str, mv: Move) -> Result<Move, NotationError> {
    match encode(board, &mv) {
        Ok(c) if c == code => Ok(mv),
        _ => Err(NotationError::NotCanonical),
    }
}

/// A decimal `0..13` with no sign and no leading zero.
fn number(s: &str) -> Result<u8, NotationError> {
    let digits_ok = !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if !digits_ok || (s.len() > 1 && s.starts_with('0')) || s.len() > 3 {
        return Err(NotationError::Syntax);
    }
    s.parse().map_err(|_| NotationError::Syntax)
}

/// Lay `letters` from `(row, col)` in one direction, stepping over taken squares.
fn walk(
    board: &Board,
    row: u8,
    col: u8,
    across: bool,
    letters: &str,
) -> Result<Vec<Placement>, NotationError> {
    if row >= SIZE_U8 || col >= SIZE_U8 {
        return Err(NotationError::OffBoard);
    }
    if board.tile(row, col).is_some() {
        return Err(NotationError::Occupied);
    }
    let (mut r, mut c) = (row, col);
    let mut out = Vec::with_capacity(letters.len());
    for ch in letters.bytes() {
        while r < SIZE_U8 && c < SIZE_U8 && board.tile(r, c).is_some() {
            if across {
                c += 1;
            } else {
                r += 1;
            }
        }
        if r >= SIZE_U8 || c >= SIZE_U8 {
            return Err(NotationError::OffBoard);
        }
        let acorn = ch.is_ascii_uppercase();
        out.push(Placement::new(r, c, ch.to_ascii_lowercase() - b'a', acorn));
        if across {
            c += 1;
        } else {
            r += 1;
        }
    }
    Ok(out)
}

fn tile_char(t: RackTile) -> char {
    match t {
        RackTile::Letter(l) => char::from(b'a' + l.min(25)),
        RackTile::Acorn => '?',
    }
}

fn placement_char(p: Placement) -> char {
    let base = if p.tile.is_acorn() { b'A' } else { b'a' };
    char::from(base + p.tile.letter().min(25))
}
