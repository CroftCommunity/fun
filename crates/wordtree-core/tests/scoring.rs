//! Placement legality and scoring, on purpose-built boards so tuning the
//! shipped layout later re-locks nothing here.
//!
//! Tile values used below (see `tiles::TILES`): a2 b6 e1 i2 l3 m5 o3 r2 s2 t3 x10.

use wordtree_core::board::{Board, Layout, SIZE};
use wordtree_core::dawg::Dawg;
use wordtree_core::play::{evaluate, Placement, PlayError, FULL_BLOOM};

/// A plain board with the Seed in the centre and `marks` as (row, col, char).
fn layout(marks: &[(usize, usize, char)]) -> Layout {
    let mut grid = vec![vec!['.'; SIZE]; SIZE];
    grid[6][6] = 'S';
    for &(r, c, ch) in marks {
        grid[r][c] = ch;
    }
    let text: Vec<String> = grid.into_iter().map(|r| r.into_iter().collect()).collect();
    Layout::parse(&text.join("\n")).expect("test layout")
}

/// A board with `words` placed as (row, col, text) across.
fn board(layout: Layout, words: &[(usize, usize, &str)]) -> Board {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    for &(r, c, w) in words {
        rows[r].replace_range(c..c + w.len(), w);
    }
    Board::from_rows(layout, &rows).expect("test board")
}

fn across(row: u8, col: u8, letters: &str) -> Vec<Placement> {
    letters
        .chars()
        .enumerate()
        .map(|(i, ch)| tile(row, col + i as u8, ch))
        .collect()
}

fn down(row: u8, col: u8, letters: &str) -> Vec<Placement> {
    letters
        .chars()
        .enumerate()
        .map(|(i, ch)| tile(row + i as u8, col, ch))
        .collect()
}

/// Lowercase is a lettered tile, uppercase an Acorn standing as that letter.
fn tile(row: u8, col: u8, ch: char) -> Placement {
    Placement::new(
        row,
        col,
        ch.to_ascii_lowercase() as u8 - b'a',
        ch.is_ascii_uppercase(),
    )
}

fn score(board: &Board, play: &[Placement]) -> Result<u32, PlayError> {
    evaluate(board, play, &Dawg::embedded()).map(|s| s.total)
}

// ---- the first play ----------------------------------------------------------

#[test]
fn the_first_play_covers_the_seed_and_scores_its_letters() {
    let b = board(layout(&[]), &[]);
    // t3 r2 e1 e1; the Seed multiplies nothing.
    assert_eq!(score(&b, &across(6, 4, "tree")), Ok(7));
    assert_eq!(score(&b, &down(3, 6, "tree")), Ok(7));
}

#[test]
fn the_first_play_must_cover_the_seed() {
    let b = board(layout(&[]), &[]);
    assert_eq!(score(&b, &across(5, 4, "tree")), Err(PlayError::MissesSeed));
}

#[test]
fn a_single_tile_is_not_a_word() {
    let b = board(layout(&[]), &[]);
    assert_eq!(score(&b, &[tile(6, 6, 'a')]), Err(PlayError::NoWord));
}

#[test]
fn every_word_formed_must_be_in_the_dictionary() {
    let b = board(layout(&[]), &[]);
    assert_eq!(
        score(&b, &across(6, 4, "trex")),
        Err(PlayError::NotAWord("trex".into()))
    );
}

#[test]
fn the_reported_words_read_in_order_with_their_scores() {
    let b = board(layout(&[]), &[]);
    let s = evaluate(&b, &across(6, 4, "tree"), &Dawg::embedded()).expect("legal");
    let words: Vec<(&str, u32)> = s.words.iter().map(|w| (w.text.as_str(), w.score)).collect();
    assert_eq!(words, [("tree", 7)]);
    assert!(!s.full_bloom);
}

// ---- multipliers ---------------------------------------------------------------

#[test]
fn a_leaf_doubles_one_letter_and_a_blossom_triples_it() {
    let b = board(layout(&[(6, 4, 'l'), (6, 5, 'b')]), &[]);
    // t3*2 + r2*3 + e1 + e1
    assert_eq!(score(&b, &across(6, 4, "tree")), Ok(6 + 6 + 2));
}

#[test]
fn branch_doubles_crown_triples_and_they_compound() {
    let b = board(layout(&[(6, 4, 'B')]), &[]);
    assert_eq!(score(&b, &across(6, 4, "tree")), Ok(14));
    let b = board(layout(&[(6, 4, 'C')]), &[]);
    assert_eq!(score(&b, &across(6, 4, "tree")), Ok(21));
    let b = board(layout(&[(6, 4, 'B'), (6, 7, 'B')]), &[]);
    assert_eq!(score(&b, &across(6, 4, "tree")), Ok(28), "two Branches: x4");
    let b = board(layout(&[(6, 4, 'C'), (6, 7, 'B')]), &[]);
    assert_eq!(
        score(&b, &across(6, 4, "tree")),
        Ok(42),
        "Crown and Branch: x6"
    );
}

#[test]
fn a_letter_multiplier_applies_before_the_word_multiplier() {
    let b = board(layout(&[(6, 4, 'b'), (6, 7, 'B')]), &[]);
    // (t3*3 + r2 + e1 + e1) * 2
    assert_eq!(score(&b, &across(6, 4, "tree")), Ok(26));
}

#[test]
fn a_premium_under_an_existing_tile_counts_only_once() {
    // "tree" already sits on a Crown and a Blossom; adding "s" scores them plainly.
    let b = board(layout(&[(6, 4, 'C'), (6, 5, 'b')]), &[(6, 4, "tree")]);
    assert_eq!(score(&b, &[tile(6, 8, 's')]), Ok(9));
}

#[test]
fn an_acorn_scores_nothing_but_still_carries_the_word_multiplier() {
    let b = board(layout(&[(6, 4, 'b'), (6, 7, 'B')]), &[]);
    // An Acorn as t on the Blossom: (0 + r2 + e1 + e1) * 2.
    assert_eq!(score(&b, &across(6, 4, "Tree")), Ok(8));
}

#[test]
fn seven_tiles_earn_full_bloom() {
    let b = board(layout(&[]), &[]);
    // b6 l3 o3 s2 s2 o3 m5
    assert_eq!(score(&b, &across(6, 3, "blossom")), Ok(24 + FULL_BLOOM));
    let s = evaluate(&b, &across(6, 3, "blossom"), &Dawg::embedded()).expect("legal");
    assert!(s.full_bloom);
}

// ---- words formed against existing tiles ----------------------------------------

#[test]
fn one_tile_can_form_two_words_and_both_score() {
    // "tree" across row 6; "i" and "t" above column 8. An s at (6,8) makes
    // "trees" across and "its" down.
    let mut rows = vec![".".repeat(SIZE); SIZE];
    rows[6].replace_range(4..8, "tree");
    rows[4].replace_range(8..9, "i");
    rows[5].replace_range(8..9, "t");
    let b = Board::from_rows(layout(&[]), &rows).expect("valid");
    let s = evaluate(&b, &[tile(6, 8, 's')], &Dawg::embedded()).expect("legal");
    let words: Vec<(&str, u32)> = s.words.iter().map(|w| (w.text.as_str(), w.score)).collect();
    assert_eq!(words, [("trees", 9), ("its", 7)]);
    assert_eq!(s.total, 16);

    // A Leaf under the s doubles it in both words.
    let b = Board::from_rows(layout(&[(6, 8, 'l')]), &rows).expect("valid");
    assert_eq!(score(&b, &[tile(6, 8, 's')]), Ok(11 + 9));
}

#[test]
fn a_play_may_straddle_an_existing_tile() {
    // "are" down column 5 through the r of "tree": a above, e below.
    let b = board(layout(&[]), &[(6, 4, "tree")]);
    assert_eq!(score(&b, &[tile(5, 5, 'a'), tile(7, 5, 'e')]), Ok(5));
}

#[test]
fn a_cross_word_that_is_not_a_word_refuses_the_play() {
    // An x under the t of "tree" makes "tx" down.
    let b = board(layout(&[]), &[(6, 4, "tree")]);
    assert_eq!(
        score(&b, &[tile(7, 4, 'x'), tile(7, 5, 'i')]),
        Err(PlayError::NotAWord("tx".into()))
    );
}

// ---- geometry ----------------------------------------------------------------------

#[test]
fn geometry_errors() {
    let empty = board(layout(&[]), &[]);
    let b = board(layout(&[]), &[(6, 4, "tree")]);
    assert_eq!(score(&empty, &[]), Err(PlayError::Empty));
    assert_eq!(
        score(&b, &[tile(13, 0, 'a')]),
        Err(PlayError::OffBoard { row: 13, col: 0 })
    );
    assert_eq!(
        score(&b, &[tile(6, 4, 'a')]),
        Err(PlayError::Occupied { row: 6, col: 4 })
    );
    assert_eq!(
        score(&b, &[tile(5, 4, 'a'), tile(5, 4, 'a')]),
        Err(PlayError::SameSquare { row: 5, col: 4 })
    );
    assert_eq!(
        score(&b, &[tile(5, 4, 'a'), tile(4, 5, 'a')]),
        Err(PlayError::NotInLine)
    );
    assert_eq!(
        score(&b, &[tile(5, 2, 'a'), tile(5, 4, 'a')]),
        Err(PlayError::Gap)
    );
    assert_eq!(score(&b, &across(0, 0, "at")), Err(PlayError::NotConnected));
    let eight: Vec<Placement> = (0..8).map(|c| tile(0, c, 'a')).collect();
    assert_eq!(score(&empty, &eight), Err(PlayError::TooManyTiles));
}

#[test]
fn placements_may_arrive_in_any_order() {
    let b = board(layout(&[]), &[]);
    let mut play = across(6, 4, "tree");
    play.reverse();
    assert_eq!(score(&b, &play), Ok(7));
}
