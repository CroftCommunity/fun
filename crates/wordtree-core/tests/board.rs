//! The board: its squares, the shipped layout, and which squares a tile may go
//! on next while a play is being staged.
//!
//! Layout characters: `.` plain, `S` the Seed (start square, no multiplier),
//! `l` Leaf (letter x2), `b` Blossom (letter x3), `B` Branch (word x2),
//! `C` Crown (word x3). Lowercase multiplies a letter, uppercase a word.

use wordtree_core::board::{Board, Layout, LayoutError, Square, SIZE};

fn plain_layout() -> Layout {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    rows[6].replace_range(6..7, "S");
    Layout::parse(&rows.join("\n")).expect("plain layout")
}

#[test]
fn squares_multiply_as_named() {
    use Square::{Blossom, Branch, Crown, Leaf, Plain, Seed};
    let m = |s: Square| (s.letter_multiplier(), s.word_multiplier());
    assert_eq!(m(Plain), (1, 1));
    assert_eq!(m(Seed), (1, 1));
    assert_eq!(m(Leaf), (2, 1));
    assert_eq!(m(Blossom), (3, 1));
    assert_eq!(m(Branch), (1, 2));
    assert_eq!(m(Crown), (1, 3));
    assert_eq!(
        [Plain, Seed, Leaf, Blossom, Branch, Crown].map(Square::name),
        ["plain", "Seed", "Leaf", "Blossom", "Branch", "Crown"]
    );
}

#[test]
fn the_shipped_layout_is_a_tree() {
    let layout = Layout::shipped().expect("data/board.txt parses");
    assert_eq!(layout.seed(), (6, 6), "the Seed is the centre");
    for r in 0..SIZE {
        for c in 0..SIZE {
            assert_eq!(
                layout.at(r as u8, c as u8),
                layout.at(r as u8, (SIZE - 1 - c) as u8),
                "mirror-symmetric left to right at ({r},{c})"
            );
        }
    }
    let flipped = (0..SIZE).any(|r| {
        (0..SIZE).any(|c| layout.at(r as u8, c as u8) != layout.at((SIZE - 1 - r) as u8, c as u8))
    });
    assert!(flipped, "a tree is not symmetric top to bottom");
}

#[test]
fn the_shipped_layout_counts_are_pinned() {
    // A draft: Phase 5 tunes the layout by self-play and freezes it.
    let layout = Layout::shipped().expect("parses");
    let count = |s: Square| {
        (0..SIZE)
            .flat_map(|r| (0..SIZE).map(move |c| (r, c)))
            .filter(|&(r, c)| layout.at(r as u8, c as u8) == s)
            .count()
    };
    assert_eq!(
        [
            Square::Crown,
            Square::Branch,
            Square::Blossom,
            Square::Leaf,
            Square::Seed
        ]
        .map(count),
        [4, 12, 9, 16, 1]
    );
}

#[test]
fn layout_text_round_trips() {
    let text = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/data/board.txt"))
        .expect("board.txt");
    let layout = Layout::parse(&text).expect("parses");
    assert_eq!(layout.to_text(), text);
}

#[test]
fn layout_parse_refuses_bad_text() {
    let row = ".".repeat(SIZE);
    let mut rows = vec![row.clone(); SIZE];
    assert_eq!(Layout::parse(&rows.join("\n")), Err(LayoutError::NoSeed));
    rows[6].replace_range(6..7, "S");
    rows[0].replace_range(0..1, "S");
    assert_eq!(Layout::parse(&rows.join("\n")), Err(LayoutError::TwoSeeds));
    rows[0].replace_range(0..1, "x");
    assert_eq!(
        Layout::parse(&rows.join("\n")),
        Err(LayoutError::BadSquare { row: 0, col: 0 })
    );
    rows[0] = ".".repeat(SIZE - 1);
    assert_eq!(
        Layout::parse(&rows.join("\n")),
        Err(LayoutError::RowLength { row: 0 })
    );
    assert_eq!(
        Layout::parse(&rows[1..].join("\n")),
        Err(LayoutError::RowCount)
    );
}

#[test]
fn from_rows_places_letters_and_acorns() {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    rows[6].replace_range(4..8, "trEe");
    let board = Board::from_rows(plain_layout(), &rows).expect("valid");
    let t = board.tile(6, 4).expect("a tile");
    assert_eq!((t.letter(), t.is_acorn()), (19, false));
    let e = board.tile(6, 6).expect("a tile");
    assert_eq!(
        (e.letter(), e.is_acorn()),
        (4, true),
        "uppercase is an Acorn"
    );
    assert!(board.tile(0, 0).is_none());
    assert!(
        board.tile(13, 0).is_none(),
        "off the board is empty, not a panic"
    );
    assert!(!board.is_empty());
    assert!(Board::new(plain_layout()).is_empty());
}

// ---- staging: where the next tile may go ---------------------------------

fn glow(board: &Board, staged: &[(u8, u8)]) -> Vec<(u8, u8)> {
    let mut v = board.next_squares(staged);
    v.sort_unstable();
    v
}

#[test]
fn on_an_empty_board_the_first_tile_goes_in_the_seeds_row_or_column() {
    let board = Board::new(plain_layout());
    let g = glow(&board, &[]);
    assert_eq!(g.len(), 25);
    assert!(g.iter().all(|&(r, c)| r == 6 || c == 6));
}

#[test]
fn on_an_empty_board_a_staged_tile_off_the_seeds_column_fixes_the_row() {
    let board = Board::new(plain_layout());
    let g = glow(&board, &[(6, 3)]);
    assert_eq!(g.len(), 12);
    assert!(g.iter().all(|&(r, _)| r == 6));
    assert!(!g.contains(&(6, 3)), "a staged square is not offered again");
}

#[test]
fn one_staged_tile_allows_its_row_and_column() {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    rows[6].replace_range(4..8, "tree");
    let board = Board::from_rows(plain_layout(), &rows).expect("valid");
    let g = glow(&board, &[(5, 5)]);
    // Row 5 and column 5, minus the staged square and the occupied (6,5).
    assert_eq!(g.len(), 12 + 11);
    assert!(!g.contains(&(6, 5)), "an occupied square never glows");
}

#[test]
fn two_staged_tiles_fix_the_line() {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    rows[6].replace_range(4..8, "tree");
    let board = Board::from_rows(plain_layout(), &rows).expect("valid");
    let g = glow(&board, &[(5, 5), (7, 5)]);
    assert!(g.iter().all(|&(_, c)| c == 5));
    assert_eq!(g.len(), 13 - 3);
    assert!(glow(&board, &[(5, 5), (7, 6)]).is_empty(), "not in a line");
}

#[test]
fn a_full_rack_allows_no_more() {
    let board = Board::new(plain_layout());
    let staged: Vec<(u8, u8)> = (3..10).map(|c| (6, c)).collect();
    assert!(glow(&board, &staged).is_empty());
}
