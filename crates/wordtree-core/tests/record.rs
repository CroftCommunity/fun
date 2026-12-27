//! The hash, the per-seat view, and the verifiable record.

use pond_outcome::{attest, verify, Outcome};
use wordtree_core::board::{Board, Layout};
use wordtree_core::dawg::Dawg;
use wordtree_core::game::{Fixture, GameState, Move, RackTile, Seat};
use wordtree_core::hash::state_hash;
use wordtree_core::outcome::{replay, WordTree};
use wordtree_core::play::{evaluate, Placement};
use wordtree_core::view::View;
use wordtree_core::LEXICON_VERSION;

fn l(ch: char) -> RackTile {
    RackTile::Letter(ch as u8 - b'a')
}

/// The first seed (from 0) whose opener can play a two-letter word on the Seed,
/// and that word's code. Deterministic, so the tests below are fixed games.
fn an_opening() -> (u64, String) {
    let dict = Dawg::embedded();
    for seed in 0..500 {
        let s = GameState::new(seed);
        let rack = s.rack(s.opener());
        for (i, a) in rack.iter().enumerate() {
            for (j, b) in rack.iter().enumerate() {
                let (RackTile::Letter(a), RackTile::Letter(b)) = (a, b) else {
                    continue;
                };
                if i == j {
                    continue;
                }
                let play = [
                    Placement::new(6, 6, *a, false),
                    Placement::new(6, 7, *b, false),
                ];
                if evaluate(s.board(), &play, &dict).is_ok() {
                    let code = format!("6,6,a:{}{}", (b'a' + a) as char, (b'a' + b) as char);
                    return (seed, code);
                }
            }
        }
    }
    panic!("no opening in 500 seeds");
}

#[test]
fn the_hash_is_pinned_and_moves_with_the_state() {
    let s = GameState::new(0);
    assert_eq!(state_hash(&s), state_hash(&GameState::new(0)));
    assert_ne!(state_hash(&s), state_hash(&GameState::new(1)));
    let mut passed = s.clone();
    passed.apply(&Move::Pass).expect("legal");
    assert_ne!(state_hash(&s), state_hash(&passed));
    assert_eq!(state_hash(&s).len(), 64);
}

#[test]
fn a_record_replays_to_its_hash_and_a_tampered_one_does_not() {
    let (seed, opening) = an_opening();
    let moves = vec![opening.clone(), "-".to_owned(), "-".to_owned()];
    let live = replay(seed, &moves);
    assert_eq!(live.applied(), 3);

    let record = attest::<WordTree>(seed, moves.clone(), Outcome::Abandoned, Some(false));
    assert!(verify::<WordTree>(&record).ok);

    // A code that is not canonical is skipped, so the replay diverges.
    let mut tampered = record.clone();
    tampered.moves[1] = "x:".to_owned();
    assert!(!verify::<WordTree>(&tampered).ok);
    // Skipping keys later reshuffles on moves applied, not list position.
    assert_eq!(replay(seed, &tampered.moves).applied(), 2);
}

#[test]
fn a_finished_game_records_who_won() {
    // Six passes: both racks count against their holders; A wins iff A's rack is lighter.
    let moves: Vec<String> = vec!["-".to_owned(); 6];
    let s = replay(3, &moves);
    let end = s.end().expect("stalled");
    let record = attest::<WordTree>(3, moves, Outcome::Abandoned, Some(false));
    assert_eq!(record.result == Outcome::Won, end.winner == Some(Seat::A));
    assert!(verify::<WordTree>(&record).ok);
    assert_eq!(record.kind, "wordtree");
}

#[test]
fn the_record_version_is_the_lexicon_version() {
    use pond_outcome::Game;
    assert_eq!(WordTree::VERSION, LEXICON_VERSION);
}

// ---- the view ------------------------------------------------------------------

#[test]
fn a_view_shows_its_own_rack_and_hides_the_other() {
    let s = GameState::new(9);
    let v = View::for_seat(&s, Seat::A);
    assert_eq!(v.rack, s.rack(Seat::A));
    assert_eq!(v.opponent_rack_len, 7);
    assert_eq!(v.opponent_rack, None);
    assert_eq!(v.bag_len, s.bag_len());
    // What A has not seen: the bag and B's rack, as counts only.
    let unseen: u32 = v.unseen.iter().map(|&n| u32::from(n)).sum();
    assert_eq!(unseen as usize, s.bag_len() + 7);
}

#[test]
fn the_view_does_not_depend_on_what_the_seat_cannot_see() {
    // Same board and own rack; the bag order and the other rack's split differ.
    let make = |bag: &str, other: &str| {
        GameState::from_fixture(Fixture {
            seed: 1,
            board: Board::new(Layout::shipped()),
            racks: [
                "abcdefg".chars().map(l).collect(),
                other.chars().map(l).collect(),
            ],
            bag: bag.chars().map(l).collect(),
            to_move: Seat::A,
            scores: [0, 0],
        })
    };
    let one = make("hijkl", "mnopqrs");
    let two = make("srqpo", "lkjihnm");
    assert_eq!(View::for_seat(&one, Seat::A), View::for_seat(&two, Seat::A));
    assert_ne!(View::for_seat(&one, Seat::B), View::for_seat(&two, Seat::B));
}

#[test]
fn the_other_rack_is_shown_once_the_game_is_over() {
    let s = replay(3, &vec!["-".to_owned(); 6]);
    let v = View::for_seat(&s, Seat::A);
    assert_eq!(v.opponent_rack.as_deref(), Some(s.rack(Seat::B)));
}

#[test]
fn the_view_board_reads_as_rows() {
    let (seed, opening) = an_opening();
    let s = replay(seed, std::slice::from_ref(&opening));
    let v = View::for_seat(&s, Seat::A);
    assert_eq!(v.board.len(), 13);
    assert_eq!(&v.board[6][6..8], &opening[6..8]);
    assert_eq!(
        Board::from_rows(Layout::shipped(), &v.board).as_ref(),
        Ok(s.board())
    );
}

#[test]
fn the_hash_covers_what_the_players_cannot_see() {
    // Two positions a seat's view cannot tell apart must still hash apart: the
    // record binds the whole game, bag order and both racks included.
    let make = |bag: &str, other: &str| {
        GameState::from_fixture(Fixture {
            seed: 1,
            board: Board::new(Layout::shipped()),
            racks: [
                "abcdefg".chars().map(l).collect(),
                other.chars().map(l).collect(),
            ],
            bag: bag.chars().map(l).collect(),
            to_move: Seat::A,
            scores: [0, 0],
        })
    };
    let base = state_hash(&make("hijkl", "mnopqrs"));
    assert_ne!(base, state_hash(&make("lkjih", "mnopqrs")), "bag order");
    assert_ne!(
        base,
        state_hash(&make("hijkl", "srqponm")),
        "the other rack"
    );
    assert_ne!(
        base,
        state_hash(&make("hijkm", "lnopqrs")),
        "which tiles are where"
    );
}
