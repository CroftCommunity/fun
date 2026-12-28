//! A game: the bag, the racks, turns, exchanges, and how it ends.

use wordtree_core::board::{Board, Layout, SIZE};
use wordtree_core::game::{EndReason, Fixture, GameState, Move, RackTile, RuleError, Seat};
use wordtree_core::play::{Placement, PlayError, FULL_BLOOM};
use wordtree_core::tiles::{ACORNS, LETTER_TILES, TILES};
use wordtree_core::RACK_SIZE;

fn l(ch: char) -> RackTile {
    RackTile::Letter(ch as u8 - b'a')
}

fn rack(s: &str) -> Vec<RackTile> {
    s.chars()
        .map(|c| if c == '?' { RackTile::Acorn } else { l(c) })
        .collect()
}

fn p(row: u8, col: u8, ch: char) -> Placement {
    Placement::new(
        row,
        col,
        ch.to_ascii_lowercase() as u8 - b'a',
        ch.is_ascii_uppercase(),
    )
}

fn empty_board() -> Board {
    Board::new(Layout::shipped())
}

fn fixture(racks: [&str; 2], bag: &str) -> GameState {
    GameState::from_fixture(Fixture {
        seed: 1,
        board: empty_board(),
        racks: [rack(racks[0]), rack(racks[1])],
        bag: rack(bag),
        to_move: Seat::A,
        scores: [0, 0],
    })
}

/// Every tile in the game, wherever it is, as counts: a..z then Acorns.
fn census(s: &GameState) -> [u32; 27] {
    let mut n = [0u32; 27];
    let mut add = |t: RackTile| match t {
        RackTile::Letter(x) => n[usize::from(x)] += 1,
        RackTile::Acorn => n[26] += 1,
    };
    s.bag_tiles().iter().copied().for_each(&mut add);
    s.rack(Seat::A).iter().copied().for_each(&mut add);
    s.rack(Seat::B).iter().copied().for_each(&mut add);
    for r in 0..SIZE as u8 {
        for c in 0..SIZE as u8 {
            if let Some(t) = s.board().tile(r, c) {
                add(if t.is_acorn() {
                    RackTile::Acorn
                } else {
                    RackTile::Letter(t.letter())
                });
            }
        }
    }
    n
}

fn full_set() -> [u32; 27] {
    let mut n = [0u32; 27];
    for (i, t) in TILES.iter().enumerate() {
        n[i] = u32::from(t.count);
    }
    n[26] = ACORNS;
    n
}

#[test]
fn a_new_game_deals_seven_each_from_all_eighty_tiles() {
    let s = GameState::new(42);
    assert_eq!(s.rack(Seat::A).len(), RACK_SIZE);
    assert_eq!(s.rack(Seat::B).len(), RACK_SIZE);
    assert_eq!(s.bag_len() as u32, LETTER_TILES + ACORNS - 14);
    assert_eq!(census(&s), full_set());
    assert_eq!(s.scores(), [0, 0]);
    assert_eq!(s.to_move(), s.opener());
    assert!(s.end().is_none());
}

#[test]
fn the_seed_decides_the_deal_and_the_opener() {
    assert_eq!(GameState::new(7), GameState::new(7));
    assert_ne!(
        GameState::new(7).rack(Seat::A),
        GameState::new(8).rack(Seat::A)
    );
    let openers: Vec<Seat> = (0..32).map(|s| GameState::new(s).opener()).collect();
    assert!(openers.contains(&Seat::A) && openers.contains(&Seat::B));
}

#[test]
fn a_play_scores_takes_its_tiles_and_refills_the_rack() {
    let mut s = fixture(["treexyz", "aaaaaaa"], "bcd");
    let turn = s
        .apply(&Move::Play(vec![
            p(6, 4, 't'),
            p(6, 5, 'r'),
            p(6, 6, 'e'),
            p(6, 7, 'e'),
        ]))
        .expect("legal");
    assert_eq!((turn.seat, turn.score), (Seat::A, 7));
    assert_eq!(s.scores(), [7, 0]);
    assert_eq!(s.to_move(), Seat::B);
    // x y z kept, then three drawn from the end of the bag: d c b.
    assert_eq!(s.rack(Seat::A), rack("xyzdcb").as_slice());
    assert_eq!(s.bag_len(), 0);
    assert_eq!(
        s.board().tile(6, 4).map(wordtree_core::board::Tile::letter),
        Some(19)
    );
}

#[test]
fn a_play_must_come_from_the_rack() {
    let mut s = fixture(["trexyzq", "aaaaaaa"], "bcd");
    let before = s.clone();
    let tree = Move::Play(vec![p(6, 4, 't'), p(6, 5, 'r'), p(6, 6, 'e'), p(6, 7, 'e')]);
    assert_eq!(s.apply(&tree), Err(RuleError::NotInRack));
    assert_eq!(s, before, "a refused move changes nothing");
}

#[test]
fn an_acorn_can_stand_for_a_letter_the_rack_lacks() {
    let mut s = fixture(["tre?xyz", "aaaaaaa"], "");
    let tree = Move::Play(vec![p(6, 4, 't'), p(6, 5, 'r'), p(6, 6, 'e'), p(6, 7, 'E')]);
    assert_eq!(s.apply(&tree).map(|t| t.score), Ok(6));
    assert_eq!(s.rack(Seat::A), rack("xyz").as_slice());
    // A lettered tile cannot stand in for an Acorn.
    let mut s = fixture(["treexyz", "aaaaaaa"], "");
    let wild = Move::Play(vec![p(6, 4, 't'), p(6, 5, 'r'), p(6, 6, 'e'), p(6, 7, 'E')]);
    assert_eq!(s.apply(&wild), Err(RuleError::NotInRack));
}

#[test]
fn an_illegal_placement_is_refused_with_its_reason() {
    let mut s = fixture(["treexyz", "aaaaaaa"], "");
    let off_seed = Move::Play(vec![p(5, 4, 't'), p(5, 5, 'r'), p(5, 6, 'e'), p(5, 7, 'e')]);
    assert_eq!(
        s.apply(&off_seed),
        Err(RuleError::Play(PlayError::MissesSeed))
    );
}

#[test]
fn an_exchange_draws_first_then_returns_and_reshuffles() {
    let mut s = fixture(["abcdefg", "aaaaaaa"], "hijklmnop");
    s.apply(&Move::Exchange(rack("ab"))).expect("legal");
    // Two drawn from the end of the bag before the a and b go back.
    assert_eq!(s.rack(Seat::A), rack("cdefgpo").as_slice());
    assert_eq!(s.bag_len(), 9);
    let mut bag = s.bag_tiles().to_vec();
    bag.sort();
    assert_eq!(bag, rack("abhijklmn"));
    assert_eq!(s.to_move(), Seat::B);
    assert_eq!(s.scoreless_turns(), 1);
}

#[test]
fn an_exchange_needs_a_full_rack_of_tiles_in_the_bag() {
    let mut s = fixture(["abcdefg", "aaaaaaa"], "hijklm");
    assert_eq!(
        s.apply(&Move::Exchange(rack("a"))),
        Err(RuleError::BagTooSmall)
    );
    let mut s = fixture(["abcdefg", "aaaaaaa"], "hijklmn");
    assert_eq!(
        s.apply(&Move::Exchange(rack("z"))),
        Err(RuleError::NotInRack)
    );
    assert_eq!(
        s.apply(&Move::Exchange(vec![])),
        Err(RuleError::EmptyExchange)
    );
    assert!(s.apply(&Move::Exchange(rack("a"))).is_ok());
}

#[test]
fn the_reshuffle_is_keyed_on_moves_applied_so_replay_reproduces_it() {
    let run = || {
        let mut s = fixture(["abcdefg", "aaaaaaa"], "hijklmnopqrs");
        s.apply(&Move::Pass).expect("legal");
        s.apply(&Move::Exchange(rack("a"))).expect("legal");
        s
    };
    assert_eq!(run().bag_tiles(), run().bag_tiles());
    // The same exchange after a different number of moves shuffles differently.
    let mut early = fixture(["aaaaaaa", "abcdefg"], "hijklmnopqrs");
    early.apply(&Move::Pass).expect("legal");
    let mut late = fixture(["abcdefg", "aaaaaaa"], "hijklmnopqrs");
    late.apply(&Move::Pass).expect("legal");
    late.apply(&Move::Pass).expect("legal");
    early.apply(&Move::Exchange(rack("a"))).expect("legal");
    late.apply(&Move::Exchange(rack("a"))).expect("legal");
    assert_ne!(early.bag_tiles(), late.bag_tiles());
}

#[test]
fn six_scoreless_turns_end_the_game_and_racks_count_against_their_holders() {
    let mut s = fixture(["abc", "xq"], "");
    for _ in 0..5 {
        s.apply(&Move::Pass).expect("legal");
        assert!(s.end().is_none());
    }
    s.apply(&Move::Pass).expect("legal");
    let end = s.end().expect("over");
    assert_eq!(end.reason, EndReason::Stalled);
    // a2 b6 c4 = 12; x10 q10 = 20.
    assert_eq!(s.scores(), [-12, -20]);
    assert_eq!(end.winner, Some(Seat::A));
    assert_eq!(s.apply(&Move::Pass), Err(RuleError::GameOver));
}

#[test]
fn going_out_ends_the_game_and_collects_the_other_rack() {
    let mut s = fixture(["at", "xq?"], "");
    s.apply(&Move::Play(vec![p(6, 6, 'a'), p(6, 7, 't')]))
        .expect("legal");
    let end = s.end().expect("over");
    assert_eq!(end.reason, EndReason::WentOut(Seat::A));
    // "at" scores a2 t3 = 5, plus B's x10 q10 Acorn0 = 20; B loses 20.
    assert_eq!(s.scores(), [25, -20]);
    assert_eq!(end.winner, Some(Seat::A));
}

#[test]
fn level_scores_are_a_draw() {
    let mut s = fixture(["a", "a"], "");
    for _ in 0..6 {
        s.apply(&Move::Pass).expect("legal");
    }
    assert_eq!(s.end().map(|e| e.winner), Some(None));
}

#[test]
fn a_full_rack_played_earns_full_bloom() {
    let mut s = fixture(["blossom", "aaaaaaa"], "");
    let mv = Move::Play(
        "blossom"
            .chars()
            .enumerate()
            .map(|(i, c)| p(6, 3 + i as u8, c))
            .collect(),
    );
    let turn = s.apply(&mv).expect("legal");
    assert_eq!(turn.score, 24 + FULL_BLOOM);
    assert_eq!(s.end().map(|e| e.reason), Some(EndReason::WentOut(Seat::A)));
}

#[test]
fn codes_apply_through_notation() {
    let mut s = fixture(["treexyz", "aaaaaaa"], "bcd");
    assert_eq!(s.apply_code("6,4,a:tree").map(|t| t.score), Ok(7));
    assert!(matches!(
        s.apply_code("6,8,d:a"),
        Err(RuleError::Notation(_))
    ));
    assert_eq!(s.apply_code("-").map(|t| t.score), Ok(0));
}

#[test]
fn exchanges_never_create_or_lose_a_tile() {
    for seed in 0..20 {
        let mut s = GameState::new(seed);
        for round in 0..6 {
            let seat = s.to_move();
            // Exchange a different slice of the rack each round, then pass.
            let rack = s.rack(seat).to_vec();
            let k = 1 + (round % rack.len());
            s.apply(&Move::Exchange(rack[..k].to_vec())).expect("legal");
            assert_eq!(census(&s), full_set(), "seed {seed} round {round}");
            assert_eq!(s.rack(seat).len(), RACK_SIZE);
        }
        assert!(s.end().is_some(), "six scoreless turns stall the game");
    }
}
