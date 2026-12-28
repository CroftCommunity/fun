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
    let layout = Layout::shipped();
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
    let layout = Layout::shipped();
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
        [4, 8, 9, 16, 1]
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

#[test]
fn rows_round_trip_with_their_acorns() {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    rows[6].replace_range(4..8, "trEe");
    rows[0].replace_range(12..13, "Z");
    let board = Board::from_rows(plain_layout(), &rows).expect("valid");
    assert_eq!(
        board.to_rows(),
        rows,
        "an Acorn reads back as the uppercase letter it stands for"
    );
}

// ---- staging: where the next tile may go ---------------------------------

fn glow(board: &Board, staged: &[(u8, u8)]) -> Vec<(u8, u8)> {
    let mut v = board.next_squares(staged, wordtree_core::RACK_SIZE);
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
    // Row 6 only, and only where seven tiles can still span the staged tile,
    // the new one and the Seed: columns 0..=2 and 4..=9, not 10..=12.
    let cols: Vec<u8> = g.iter().map(|&(_, c)| c).collect();
    assert_eq!(cols, [0, 1, 2, 4, 5, 6, 7, 8, 9]);
    assert!(g.iter().all(|&(r, _)| r == 6));
    assert!(!g.contains(&(6, 3)), "a staged square is not offered again");
}

#[test]
fn one_staged_tile_allows_its_row_and_column() {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    rows[6].replace_range(4..8, "tree");
    let board = Board::from_rows(plain_layout(), &rows).expect("valid");
    let g = glow(&board, &[(5, 5)]);
    // Row 5 within seven tiles of (5,5): columns 0..=11 less 5, eleven squares.
    // Column 5: rows 0..=4 above, and 7..=12 below, where the r already on the
    // board fills one square of the line for free: eleven squares.
    assert_eq!(g.len(), 11 + 11);
    assert!(!g.contains(&(5, 12)), "eight tiles away");
    assert!(g.contains(&(12, 5)), "the existing r saves a tile");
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
fn a_square_that_cannot_reach_a_tile_is_not_offered() {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    rows[6].replace_range(4..8, "tree");
    let board = Board::from_rows(plain_layout(), &rows).expect("valid");
    let g = glow(&board, &[]);
    // A corner shares no line with "tree" and no tile is beside its row or column.
    assert!(!g.contains(&(0, 0)));
    // The ends of row 6 reach "tree" with four and five tiles.
    assert!(g.contains(&(6, 0)) && g.contains(&(6, 12)));
    // Above the word: one tile touches it.
    assert!(g.contains(&(5, 5)));
    // Two rows up, a column play down onto the word still reaches it.
    assert!(g.contains(&(0, 5)), "six tiles down column 5 touch the r");
    // Off the word's rows and columns, but a column play up to (6,3) lands
    // beside the t: offered. Row 4 and column 0 touch nothing: not offered.
    assert!(g.contains(&(8, 3)));
    assert!(!g.contains(&(4, 0)));
}

#[test]
fn a_short_rack_shortens_the_reach() {
    let board = Board::new(plain_layout());
    // Two tiles left: on an empty board, only squares within one of the Seed.
    let mut g = board.next_squares(&[], 2);
    g.sort_unstable();
    assert_eq!(g, [(5, 6), (6, 5), (6, 6), (6, 7), (7, 6)]);
    assert!(
        board.next_squares(&[(6, 6), (6, 7)], 2).is_empty(),
        "the rack is used up"
    );
}

#[test]
fn the_last_tile_of_a_full_rack_is_still_offered() {
    // Six staged across the Seed's row; the seventh completes a seven-tile play.
    let board = Board::new(plain_layout());
    let staged: Vec<(u8, u8)> = (0..6).map(|c| (6, c)).collect();
    assert_eq!(
        board.next_squares(&staged, wordtree_core::RACK_SIZE),
        [(6, 6)]
    );
    // With one tile fewer in the rack there is nothing left to place.
    assert!(board.next_squares(&staged, 6).is_empty());
}

#[test]
fn a_full_rack_allows_no_more() {
    let board = Board::new(plain_layout());
    let staged: Vec<(u8, u8)> = (3..10).map(|c| (6, c)).collect();
    assert!(glow(&board, &staged).is_empty());
}
