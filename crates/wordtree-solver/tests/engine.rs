//! The engine's choices: options, equity, levels, and the vocabulary limit.

use std::collections::HashSet;

use rand::{RngCore, SeedableRng};
use rand_chacha::ChaCha20Rng;
use wordtree_core::board::{Board, Layout};
use wordtree_core::game::{Fixture, GameState, Move, RackTile, Seat};
use wordtree_core::view::View;
use wordtree_solver::engine::{self, band_for, live_move, options, Level, COMMON_WORDS};

fn l(c: char) -> RackTile {
    RackTile::Letter(c as u8 - b'a')
}

fn rack(s: &str) -> Vec<RackTile> {
    s.chars()
        .map(|c| if c == '?' { RackTile::Acorn } else { l(c) })
        .collect()
}

fn fixture(own: &str, other: &str, bag: &str) -> GameState {
    GameState::from_fixture(Fixture {
        seed: 1,
        board: Board::new(Layout::shipped()),
        racks: [rack(own), rack(other)],
        bag: rack(bag),
        to_move: Seat::A,
        scores: [0, 0],
    })
}

fn rng() -> ChaCha20Rng {
    ChaCha20Rng::seed_from_u64(9)
}

#[test]
fn the_engine_waits_its_turn_and_stops_at_the_end() {
    let s = fixture("tree", "aaaa", "");
    assert!(live_move(&View::for_seat(&s, Seat::B), Level::Expert, &mut rng()).is_none());
    let mut over = s.clone();
    for _ in 0..6 {
        over.apply(&Move::Pass).expect("legal");
    }
    assert!(live_move(&View::for_seat(&over, Seat::A), Level::Expert, &mut rng()).is_none());
}

#[test]
fn expert_plays_the_best_equity_and_leaves_the_rng_alone() {
    let s = GameState::new(4);
    let v = View::for_seat(&s, s.to_move());
    let best = options(&v, band_for(Level::Expert))
        .into_iter()
        .next()
        .expect("an option");
    let mut r = rng();
    let chosen = live_move(&v, Level::Expert, &mut r).expect("a move");
    assert_eq!(chosen.code, best.code);
    assert_eq!(
        r.next_u32(),
        rng().next_u32(),
        "Expert never draws from the RNG"
    );
}

#[test]
fn options_rank_by_equity_then_code() {
    let s = GameState::new(5);
    let list = options(&View::for_seat(&s, s.to_move()), band_for(Level::Expert));
    assert!(!list.is_empty());
    for pair in list.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        assert!(a.equity > b.equity || (a.equity == b.equity && a.code < b.code));
    }
}

#[test]
fn exchanges_are_offered_only_while_the_bag_can_refill() {
    let full = fixture("qqvvjjx", "aaaaaaa", "abcdefg");
    let codes: HashSet<String> = options(&View::for_seat(&full, Seat::A), band_for(Level::Expert))
        .into_iter()
        .map(|o| o.code)
        .collect();
    assert!(codes.contains("x:jjqqvvx"));
    assert!(codes.contains("x:q"));
    assert!(
        !codes.contains("-"),
        "no pass while something else is possible"
    );
    // Exchanges are listed once per distinct set of returned tiles: 3*3*3*2 - 1.
    assert_eq!(codes.iter().filter(|c| c.starts_with("x:")).count(), 53);

    let low = fixture("qqvvjjx", "aaaaaaa", "abcdef");
    let list = options(&View::for_seat(&low, Seat::A), band_for(Level::Expert));
    assert!(list.iter().all(|o| !o.code.starts_with("x:")));
    assert_eq!(
        list.iter().map(|o| o.code.as_str()).collect::<Vec<_>>(),
        ["-"]
    );
}

#[test]
fn in_the_endgame_going_out_is_worth_the_other_rack_twice() {
    // Bag empty: "at" goes out, and B's x and q (10 + 10) are worth 2 x 20 points.
    let s = fixture("at", "xq", "");
    // In a real game with the bag empty, what A has not seen is exactly B's rack.
    let mut v = View::for_seat(&s, Seat::A);
    v.unseen = [0; 27];
    v.unseen[usize::from(b'x' - b'a')] = 1;
    v.unseen[usize::from(b'q' - b'a')] = 1;
    let list = options(&v, band_for(Level::Expert));
    let out = list.iter().find(|o| o.code == "6,6,a:at").expect("at");
    assert_eq!(out.equity, 10 * 5 + 2 * 10 * 20);
}

#[test]
fn a_leave_is_valued_by_the_shipped_table() {
    let s = fixture("?ateqqq", "aaaaaaa", "bcdefghijk");
    let list = options(&View::for_seat(&s, Seat::A), band_for(Level::Expert));
    let o = list
        .iter()
        .find(|o| o.code == "x:qqq")
        .expect("exchange qqq");
    assert_eq!(
        o.equity,
        wordtree_solver::leave::value(&wordtree_solver::leave::SHIPPED, &rack("?ate"))
    );
}

#[test]
fn the_common_word_list_is_the_top_of_the_frequency_list() {
    let freq = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../wordtree-core/data/frequency.txt"
    ))
    .expect("frequency.txt");
    let top: Vec<&str> = freq
        .lines()
        .take(COMMON_WORDS)
        .filter_map(|l| l.split(' ').next())
        .collect();
    let common: Vec<&str> = engine::common_words().collect();
    assert_eq!(
        common, top,
        "data/common.txt is stale: run the gen_common generator"
    );
}

/// Write `data/common.txt` after `frequency.txt` changes:
/// `cargo test --release -p wordtree-solver --test engine -- --ignored gen_common`
#[test]
#[ignore = "a generator, run by hand to re-lock the artefact"]
fn gen_common() {
    let freq = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../wordtree-core/data/frequency.txt"
    ))
    .expect("frequency.txt");
    let top: Vec<&str> = freq
        .lines()
        .take(COMMON_WORDS)
        .filter_map(|l| l.split(' ').next())
        .collect();
    std::fs::write(
        concat!(env!("CARGO_MANIFEST_DIR"), "/data/common.txt"),
        top.join("\n") + "\n",
    )
    .expect("write");
}

#[test]
fn easy_and_medium_only_play_common_words() {
    for (level, cap) in [(Level::Easy, 3_000), (Level::Medium, 10_000)] {
        assert_eq!(band_for(level).vocabulary, Some(cap));
        let allowed: HashSet<&str> = engine::common_words().take(cap).collect();
        let mut plays = 0;
        for seed in 0..10 {
            let s = GameState::new(seed);
            for o in options(&View::for_seat(&s, s.to_move()), band_for(level)) {
                for w in &o.words {
                    assert!(allowed.contains(w.as_str()), "{level:?} played {w}");
                }
                plays += usize::from(!o.words.is_empty());
            }
        }
        assert!(plays > 50, "{level:?} found only {plays} plays");
    }
}

#[test]
fn sloppier_levels_draw_from_the_rng() {
    let s = GameState::new(6);
    let v = View::for_seat(&s, s.to_move());
    let picks: HashSet<String> = (0..40)
        .map(|i| {
            let mut r = ChaCha20Rng::seed_from_u64(i);
            live_move(&v, Level::Easy, &mut r).expect("a move").code
        })
        .collect();
    assert!(picks.len() > 1, "Easy should not always play the same move");
}

#[test]
fn levels_have_codes_and_out_of_range_is_expert() {
    let levels: Vec<Level> = (0..5).map(Level::from_code).collect();
    assert_eq!(
        levels,
        [
            Level::Easy,
            Level::Medium,
            Level::Hard,
            Level::Expert,
            Level::Expert
        ]
    );
}

#[test]
fn in_the_endgame_each_tile_kept_costs_twice_its_value() {
    // Bag empty: "at" keeps the q (10), which costs 2 x 10 x 10 tenths.
    let s = fixture("atq", "xe", "");
    let mut v = View::for_seat(&s, Seat::A);
    v.unseen = [0; 27];
    v.unseen[usize::from(b'x' - b'a')] = 1;
    v.unseen[usize::from(b'e' - b'a')] = 1;
    let list = options(&v, band_for(Level::Expert));
    let at = list.iter().find(|o| o.code == "6,6,a:at").expect("at");
    assert_eq!(at.equity, 10 * 5 - 2 * 10 * 10);
}

#[test]
fn a_vocabulary_of_n_words_means_the_first_n_and_no_more() {
    // "you" is the most common word (rank 0): a vocabulary of none refuses it,
    // a vocabulary of one allows it.
    assert_eq!(engine::common_words().next(), Some("you"));
    let s = fixture("you", "aaaaaaa", "");
    let v = View::for_seat(&s, Seat::A);
    let with = |n: usize| {
        let mut band = band_for(Level::Expert);
        band.vocabulary = Some(n);
        options(&v, band)
            .into_iter()
            .filter(|o| !o.words.is_empty())
            .count()
    };
    assert_eq!(with(0), 0);
    assert!(with(1) > 0);
}

#[test]
fn easy_plays_its_best_about_half_the_time() {
    // Easy: a 60% chance of a uniform pick among the top 6, so the best is
    // played with probability 0.4 + 0.6 / 6 = 0.5. Over 400 seeds, deterministic.
    let s = GameState::new(6);
    let v = View::for_seat(&s, s.to_move());
    let best = options(&v, band_for(Level::Easy))
        .into_iter()
        .next()
        .expect("an option")
        .code;
    let hits = (0..400u64)
        .filter(|&i| {
            live_move(&v, Level::Easy, &mut ChaCha20Rng::seed_from_u64(i))
                .expect("a move")
                .code
                == best
        })
        .count();
    assert!(
        (152..=248).contains(&hits),
        "best played {hits} times in 400"
    );
}
