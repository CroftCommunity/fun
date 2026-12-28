//! Move generation: every legal play from a seat's view, and nothing else.
//!
//! The reference is a brute-force enumerator that uses only the core's public
//! rules: every ordering of every subset of the rack (each Acorn as each letter),
//! written as a code at every square in both directions, kept when the core's
//! `decode` accepts the code and `evaluate` accepts the play. It shares no code
//! with the generator.

use std::collections::{BTreeSet, HashSet};

use wordtree_core::board::{Board, Layout, SIZE};
use wordtree_core::dawg::Dawg;
use wordtree_core::game::{GameState, Move, RackTile, Seat};
use wordtree_core::notation::{decode, encode};
use wordtree_core::play::evaluate;
use wordtree_core::view::View;
use wordtree_solver::generate;

fn board_of(view: &View) -> Board {
    Board::from_rows(Layout::shipped(), &view.board).expect("a view's board")
}

fn brute(view: &View) -> BTreeSet<String> {
    let board = board_of(view);
    let dict = Dawg::embedded();
    let mut spellings = HashSet::new();
    let rack = &view.rack;
    let mut stack: Vec<(Vec<usize>, String)> = vec![(Vec::new(), String::new())];
    while let Some((used, s)) = stack.pop() {
        if !s.is_empty() {
            spellings.insert(s.clone());
        }
        for (i, &t) in rack.iter().enumerate() {
            if used.contains(&i) {
                continue;
            }
            let mut next = used.clone();
            next.push(i);
            match t {
                RackTile::Letter(l) => stack.push((next, format!("{s}{}", (b'a' + l) as char))),
                RackTile::Acorn => {
                    for l in 0..26u8 {
                        stack.push((next.clone(), format!("{s}{}", (b'A' + l) as char)));
                    }
                }
            }
        }
    }
    let mut found = BTreeSet::new();
    for s in &spellings {
        for r in 0..SIZE {
            for c in 0..SIZE {
                for d in ['a', 'd'] {
                    let code = format!("{r},{c},{d}:{s}");
                    let Ok(Move::Play(ps)) = decode(&board, &code) else {
                        continue;
                    };
                    if evaluate(&board, &ps, &dict).is_ok() {
                        found.insert(code);
                    }
                }
            }
        }
    }
    found
}

fn generated(view: &View) -> BTreeSet<String> {
    generate(view).into_iter().map(|c| c.code).collect()
}

/// Positions from greedy self-play: each turn the mover plays the top-scoring
/// candidate, or passes. Yields the mover's view before each move.
fn positions(seed: u64, turns: usize) -> Vec<View> {
    let mut s = GameState::new(seed);
    let mut out = Vec::new();
    for _ in 0..turns {
        if s.end().is_some() {
            break;
        }
        let view = View::for_seat(&s, s.to_move());
        let best = generate(&view).into_iter().next();
        out.push(view);
        let code = best.map_or_else(|| "-".to_owned(), |c| c.code);
        s.apply_code(&code)
            .expect("the generator's top play is legal");
    }
    out
}

fn with_rack(view: &View, rack: Vec<RackTile>) -> View {
    let mut v = view.clone();
    v.rack = rack;
    v
}

#[test]
fn an_opening_pair_is_found_in_every_legal_spot() {
    let s = GameState::new(0);
    let v = with_rack(
        &View::for_seat(&s, Seat::A),
        vec![RackTile::Letter(0), RackTile::Letter(19)],
    );
    let got = generated(&v);
    for code in [
        "6,5,a:at", "6,6,a:at", "5,6,d:at", "6,6,d:at", "6,5,a:ta", "6,6,a:ta", "5,6,d:ta",
        "6,6,d:ta",
    ] {
        assert!(got.contains(code), "{code} missing from {got:?}");
    }
    assert_eq!(got.len(), 8);
}

#[test]
fn every_candidate_is_legal_scored_by_the_core_and_canonical() {
    let dict = Dawg::embedded();
    for v in positions(1, 6) {
        let board = board_of(&v);
        for c in generate(&v) {
            let Move::Play(ps) = &c.mv else {
                panic!("plays only")
            };
            let scored = evaluate(&board, ps, &dict).expect("legal");
            assert_eq!(c.score, scored.total, "{}", c.code);
            assert_eq!(encode(&board, &c.mv).as_deref(), Ok(c.code.as_str()));
            assert_eq!(decode(&board, &c.code).as_ref(), Ok(&c.mv));
        }
    }
}

#[test]
fn candidates_come_best_first_in_a_fixed_order() {
    for v in positions(2, 4) {
        let list = generate(&v);
        for pair in list.windows(2) {
            let (a, b) = (&pair[0], &pair[1]);
            assert!(a.score > b.score || (a.score == b.score && a.code < b.code));
        }
        assert_eq!(list, generate(&v));
    }
}

#[test]
fn nothing_to_play_is_an_empty_list() {
    let s = GameState::new(0);
    assert!(generate(&with_rack(&View::for_seat(&s, Seat::A), vec![])).is_empty());
    // A rack of one letter cannot open: the first word needs two.
    let one = with_rack(&View::for_seat(&s, Seat::A), vec![RackTile::Letter(0)]);
    assert!(generate(&one).is_empty());
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "brute force over many positions; the release gate runs it"
)]
fn matches_brute_force_on_five_lettered_tiles() {
    let (mut checked, mut plays, mut later) = (0, 0, 0);
    for seed in 0..6 {
        for v in positions(seed, 8) {
            let letters: Vec<RackTile> = v
                .rack
                .iter()
                .copied()
                .filter(|t| *t != RackTile::Acorn)
                .take(5)
                .collect();
            let v = with_rack(&v, letters);
            let expected = brute(&v);
            assert_eq!(generated(&v), expected, "seed {seed}, board {:?}", v.board);
            checked += 1;
            plays += expected.len();
            later += usize::from(v.board.iter().any(|row| row != "............."));
        }
    }
    // Not vacuous: many positions, most of them mid-game, thousands of plays compared (3,599 measured).
    assert!(checked >= 30, "only {checked} positions");
    assert!(later >= 24, "only {later} positions had tiles down");
    assert!(plays >= 3_000, "only {plays} plays compared");
    println!("compared {plays} plays over {checked} positions");
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "brute force over many positions; the release gate runs it"
)]
fn matches_brute_force_with_an_acorn() {
    for seed in 10..13 {
        for v in positions(seed, 6) {
            let mut rack: Vec<RackTile> = v
                .rack
                .iter()
                .copied()
                .filter(|t| *t != RackTile::Acorn)
                .take(3)
                .collect();
            rack.push(RackTile::Acorn);
            let v = with_rack(&v, rack);
            assert_eq!(generated(&v), brute(&v), "seed {seed}, board {:?}", v.board);
        }
    }
}

#[test]
fn brute_force_agrees_on_small_racks_in_debug_too() {
    // So the mutation audit, which builds debug, still compares against the
    // reference on real mid-game boards: four lettered tiles, and three with an
    // Acorn, over the first positions of three games.
    let mut compared = 0;
    for seed in 0..3 {
        for v in positions(seed, 5).into_iter().skip(1) {
            let letters: Vec<RackTile> = v
                .rack
                .iter()
                .copied()
                .filter(|t| *t != RackTile::Acorn)
                .collect();
            let four = with_rack(&v, letters.iter().copied().take(4).collect());
            assert_eq!(generated(&four), brute(&four), "seed {seed}");
            let mut wild: Vec<RackTile> = letters.iter().copied().take(2).collect();
            wild.push(RackTile::Acorn);
            let wild = with_rack(&v, wild);
            assert_eq!(generated(&wild), brute(&wild), "seed {seed}, with an Acorn");
            compared += brute(&four).len();
        }
    }
    assert!(compared > 100, "only {compared} plays compared");
}

#[test]
fn the_glow_never_hides_a_legal_play() {
    // For every play the generator finds, staging its tiles one at a time (in
    // line order, and in reverse) finds each next square offered by the core.
    let mut checked = 0;
    for seed in 0..3 {
        for v in positions(seed, 8) {
            let board = board_of(&v);
            for c in generate(&v) {
                let Move::Play(ps) = &c.mv else { continue };
                let mut order: Vec<(u8, u8)> = ps.iter().map(|p| (p.row, p.col)).collect();
                order.sort_unstable();
                for seq in [order.clone(), order.iter().rev().copied().collect()] {
                    let mut staged = Vec::new();
                    for sq in seq {
                        let offered = board.next_squares(&staged, v.rack.len());
                        assert!(
                            offered.contains(&sq),
                            "{} hides {sq:?} after {staged:?}",
                            c.code
                        );
                        staged.push(sq);
                    }
                }
                checked += 1;
            }
        }
    }
    assert!(checked > 1_000, "only {checked} plays checked");
}
