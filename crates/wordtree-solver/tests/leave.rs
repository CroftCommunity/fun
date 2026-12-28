//! What the tiles a play keeps are worth: learned from self-play, committed as
//! `leave::SHIPPED`, and checked against a fresh fit on every release gate.

use wordtree_core::game::{GameState, RackTile, Seat};
use wordtree_core::view::View;
use wordtree_solver::generate;
use wordtree_solver::leave::{self, LeaveTable, Observation, MIN_SUPPORT, SHIPPED};

fn l(c: char) -> RackTile {
    RackTile::Letter(c as u8 - b'a')
}

fn obs(tiles: &str, next: u32) -> Observation {
    Observation {
        leave: tiles
            .chars()
            .map(|c| if c == '?' { RackTile::Acorn } else { l(c) })
            .collect(),
        next_score: next,
    }
}

#[test]
fn a_feature_is_worth_its_lift_over_the_mean_in_tenths() {
    // Mean next score 15. With an s in the leave: 20, so s is worth +5.0 = 50 tenths.
    let mut data = Vec::new();
    for _ in 0..MIN_SUPPORT {
        data.push(obs("s", 20));
        data.push(obs("b", 10));
    }
    let t = leave::fit(&data);
    assert_eq!(t.tile[usize::from(b's' - b'a')], 50);
    assert_eq!(t.tile[usize::from(b'b' - b'a')], -50);
    assert_eq!(t.tile[0], 0, "a feature never seen is worth nothing");
}

#[test]
fn a_feature_seen_too_rarely_is_worth_nothing() {
    let mut data = vec![obs("q", 0); MIN_SUPPORT - 1];
    data.extend(vec![obs("e", 20); 100]);
    assert_eq!(leave::fit(&data).tile[usize::from(b'q' - b'a')], 0);
}

#[test]
fn duplicates_and_vowel_balance_are_features() {
    let t = LeaveTable {
        tile: [0; 27],
        duplicate: -30,
        no_vowel: -20,
        all_vowels: -10,
    };
    let v = |s: &str| leave::value(&t, &obs(s, 0).leave);
    assert_eq!(v(""), 0);
    assert_eq!(v("st"), -20, "two consonants: no vowel");
    assert_eq!(v("ss"), -30 - 20, "a duplicate and no vowel");
    assert_eq!(v("s?"), 0, "an Acorn can be a vowel");
    assert_eq!(v("aei"), -10, "three vowels and nothing else");
    assert_eq!(v("ae"), 0, "two vowels are not yet unbalanced");
}

#[test]
fn a_tile_counts_once_however_many_copies() {
    let mut t = LeaveTable {
        tile: [0; 27],
        duplicate: 0,
        no_vowel: 0,
        all_vowels: 0,
    };
    t.tile[4] = 7;
    assert_eq!(leave::value(&t, &obs("ee", 0).leave), 7);
}

/// Greedy self-play (top score, else pass), recording each mover's leave while
/// the bag can still refill it, and that seat's score on its next turn.
fn self_play_observations(games: u64) -> Vec<Observation> {
    let mut out = Vec::new();
    for seed in 0..games {
        let mut s = GameState::new(seed);
        let mut pending: [Option<Vec<RackTile>>; 2] = [None, None];
        let mut turns = 0;
        while s.end().is_none() && turns < 200 {
            let seat = s.to_move();
            let view = View::for_seat(&s, seat);
            let best = generate(&view).into_iter().next();
            let score = best.as_ref().map_or(0, |c| c.score);
            if let Some(kept) = pending[seat.idx()].take() {
                out.push(Observation {
                    leave: kept,
                    next_score: score,
                });
            }
            if s.bag_len() >= 7 {
                let mut kept = view.rack.clone();
                if let Some(c) = &best {
                    for t in leave::tiles_used(&c.mv) {
                        if let Some(i) = kept.iter().position(|&x| x == t) {
                            kept.remove(i);
                        }
                    }
                }
                pending[seat.idx()] = Some(kept);
            }
            let code = best.map_or_else(|| "-".to_owned(), |c| c.code);
            s.apply_code(&code).expect("legal");
            turns += 1;
        }
        let _ = Seat::A;
    }
    out
}

/// Games of greedy self-play the shipped table is fitted on.
const FIT_GAMES: u64 = 400;

/// Print a fresh `SHIPPED` after the lexicon, tiles, board or fit changes:
/// `cargo test --release -p wordtree-solver --test leave -- --ignored gen_leave --nocapture`
#[test]
#[ignore = "a generator, run by hand to re-lock the artefact"]
fn gen_leave() {
    let data = self_play_observations(FIT_GAMES);
    let t = leave::fit(&data);
    println!(
        "// {} observations from {FIT_GAMES} games of greedy self-play",
        data.len()
    );
    println!("{t:#?}");
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "400 games of self-play; the release gate runs it"
)]
fn shipped_table_is_a_fresh_fit() {
    let fresh = leave::fit(&self_play_observations(FIT_GAMES));
    assert_eq!(
        fresh, SHIPPED,
        "leave::SHIPPED is stale: run the gen_leave generator"
    );
}

#[test]
fn the_shipped_table_prizes_acorns_and_dislikes_duplicates() {
    // Sanity on what was learned, not a pin of exact numbers. Checked at compile
    // time: a regenerated table that breaks these fails the build.
    const {
        assert!(SHIPPED.tile[26] > 0, "an Acorn is worth keeping");
        assert!(SHIPPED.duplicate < 0, "duplicates hurt");
        assert!(SHIPPED.no_vowel < 0, "a vowelless leave hurts");
    }
}
