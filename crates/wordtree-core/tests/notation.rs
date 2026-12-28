//! Move codes: the one spelling of each move that goes in a record.
//!
//! - Play: `r,c,d:letters`. `r,c` is the first new tile (0-based), `d` is `a`
//!   (across) or `d` (down), `letters` are the new tiles only, in line order;
//!   lowercase a lettered tile, uppercase an Acorn standing as that letter. Tiles
//!   already on the board are skipped over, not written. A single tile takes the
//!   direction of the longer word it forms, across on a tie.
//! - Exchange: `x:` then the returned tiles, letters ascending, `?` per Acorn last.
//! - Pass: `-`.
//!
//! `decode` refuses anything that is not the canonical spelling.

use wordtree_core::board::{Board, Layout, SIZE};
use wordtree_core::game::{Move, RackTile};
use wordtree_core::notation::{decode, encode, NotationError};
use wordtree_core::play::Placement;

fn board(words: &[(usize, usize, &str)]) -> Board {
    let mut rows = vec![".".repeat(SIZE); SIZE];
    for &(r, c, w) in words {
        rows[r].replace_range(c..c + w.len(), w);
    }
    Board::from_rows(Layout::shipped(), &rows).expect("test board")
}

fn p(row: u8, col: u8, ch: char) -> Placement {
    Placement::new(
        row,
        col,
        ch.to_ascii_lowercase() as u8 - b'a',
        ch.is_ascii_uppercase(),
    )
}

fn l(ch: char) -> RackTile {
    RackTile::Letter(ch as u8 - b'a')
}

#[test]
fn a_play_round_trips() {
    let b = board(&[]);
    let mv = Move::Play(vec![p(6, 4, 't'), p(6, 5, 'r'), p(6, 6, 'E'), p(6, 7, 'e')]);
    assert_eq!(encode(&b, &mv), Ok("6,4,a:trEe".to_owned()));
    assert_eq!(decode(&b, "6,4,a:trEe"), Ok(mv));
    let down = Move::Play(vec![p(3, 6, 't'), p(4, 6, 'r')]);
    assert_eq!(encode(&b, &down), Ok("3,6,d:tr".to_owned()));
    assert_eq!(decode(&b, "3,6,d:tr"), Ok(down));
}

#[test]
fn placements_in_any_order_encode_the_same() {
    let b = board(&[]);
    let mv = Move::Play(vec![p(6, 7, 'e'), p(6, 4, 't'), p(6, 6, 'e'), p(6, 5, 'r')]);
    assert_eq!(encode(&b, &mv), Ok("6,4,a:tree".to_owned()));
}

#[test]
fn tiles_already_down_are_skipped_not_written() {
    // "are" down column 5 through the r of "tree": the code names a and e only.
    let b = board(&[(6, 4, "tree")]);
    let mv = Move::Play(vec![p(5, 5, 'a'), p(7, 5, 'e')]);
    assert_eq!(encode(&b, &mv), Ok("5,5,d:ae".to_owned()));
    assert_eq!(decode(&b, "5,5,d:ae"), Ok(mv));
}

#[test]
fn a_single_tile_takes_the_direction_of_its_longer_word() {
    let b = board(&[(6, 4, "tree")]);
    let s = Move::Play(vec![p(6, 8, 's')]);
    assert_eq!(encode(&b, &s), Ok("6,8,a:s".to_owned()));
    assert_eq!(decode(&b, "6,8,d:s"), Err(NotationError::NotCanonical));
    // Under the t: the down word (2) is longer than the across word (1).
    let under = Move::Play(vec![p(7, 4, 'o')]);
    assert_eq!(encode(&b, &under), Ok("7,4,d:o".to_owned()));
    assert_eq!(decode(&b, "7,4,a:o"), Err(NotationError::NotCanonical));
}

#[test]
fn exchange_and_pass() {
    let b = board(&[]);
    let x = Move::Exchange(vec![RackTile::Acorn, l('q'), l('a'), l('e')]);
    assert_eq!(encode(&b, &x), Ok("x:aeq?".to_owned()));
    assert_eq!(
        decode(&b, "x:aeq?"),
        Ok(Move::Exchange(vec![
            l('a'),
            l('e'),
            l('q'),
            RackTile::Acorn
        ]))
    );
    assert_eq!(encode(&b, &Move::Pass), Ok("-".to_owned()));
    assert_eq!(decode(&b, "-"), Ok(Move::Pass));
}

#[test]
fn every_other_spelling_is_refused() {
    let b = board(&[(6, 4, "tree")]);
    for bad in [
        "",
        " -",
        "--",
        "6,4,a",
        "6,4,a:",
        "06,1,a:t",
        "6,01,a:t",
        "6,4,x:t",
        "6,4,A:t",
        "6;4,a:t",
        "6,4,a:t1",
        "6,4,a:abcdefgh",
        "x:",
        "x:?a",
        "x:ba",
        "x:A",
        "x:a b",
        "-1,4,a:t",
    ] {
        assert!(decode(&b, bad).is_err(), "{bad:?} should be refused");
    }
    assert_eq!(decode(&b, "13,0,a:t"), Err(NotationError::OffBoard));
    assert_eq!(decode(&b, "6,12,a:ab"), Err(NotationError::OffBoard));
    assert_eq!(
        decode(&b, "6,4,a:s"),
        Err(NotationError::Occupied),
        "first tile on a tile"
    );
}

#[test]
fn a_zero_coordinate_is_a_coordinate_and_lengths_are_capped_where_nothing_else_refuses() {
    let empty = board(&[]);
    // 0 is written "0", not refused as a leading zero.
    let edge = Move::Play(vec![p(6, 0, 'a'), p(6, 1, 't')]);
    assert_eq!(encode(&empty, &edge), Ok("6,0,a:at".to_owned()));
    assert_eq!(decode(&empty, "6,0,a:at"), Ok(edge));
    // Eight letters on open board: only the rack-size cap refuses them.
    assert_eq!(decode(&empty, "0,0,a:abcdefgh"), Err(NotationError::Syntax));
    // An eight-tile exchange: only the cap refuses it here too.
    assert_eq!(decode(&empty, "x:abcdefgh"), Err(NotationError::Syntax));
    assert!(
        decode(&empty, "x:abcdefg").is_ok(),
        "seven is a rack's worth"
    );
}

#[test]
fn a_play_that_is_not_one_line_has_no_code() {
    let b = board(&[]);
    let bent = Move::Play(vec![p(6, 6, 'a'), p(7, 7, 't')]);
    assert_eq!(encode(&b, &bent), Err(NotationError::NotOneLine));
    let gapped = Move::Play(vec![p(6, 4, 'a'), p(6, 6, 't')]);
    assert_eq!(encode(&b, &gapped), Err(NotationError::NotOneLine));
    assert_eq!(encode(&b, &Move::Play(vec![])), Err(NotationError::Empty));
    assert_eq!(
        encode(&b, &Move::Exchange(vec![])),
        Err(NotationError::Empty)
    );
}
