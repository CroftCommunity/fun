//! The engine measured against itself. Each seed is played twice with the seats
//! swapped, so the deal and the opener cancel out; a draw counts half.
//!
//! - **Greedy** plays its highest-scoring play, else passes: the baseline the
//!   learned leave has to beat.
//! - **The ladder**: each level against the one below.
//! - **The peek check**: an Expert that knows its real next draws (the bag
//!   order, which no player can see) against the honest Expert. Knowing more must
//!   win, by a margin the honest engine could only reach by cheating; if the
//!   margin shrinks, the honest engine has started to see what it should not.
//!   This player needs the full game state, so it lives here, in a test.

use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;
use wordtree_core::game::{GameState, RackTile, Seat};
use wordtree_core::view::View;
use wordtree_solver::engine::{band_for, live_move, options, Level};
use wordtree_solver::generate;
use wordtree_solver::leave::{self, SHIPPED};

type Player = Box<dyn FnMut(&GameState) -> String>;

fn engine(level: Level, seed: u64) -> Player {
    let mut rng = ChaCha20Rng::seed_from_u64(seed);
    Box::new(move |s: &GameState| {
        live_move(&View::for_seat(s, s.to_move()), level, &mut rng)
            .map_or_else(|| "-".to_owned(), |c| c.code)
    })
}

fn greedy() -> Player {
    Box::new(|s: &GameState| {
        generate(&View::for_seat(s, s.to_move()))
            .into_iter()
            .next()
            .map_or_else(|| "-".to_owned(), |c| c.code)
    })
}

/// An Expert that also knows which tiles it will draw next.
fn peeker() -> Player {
    Box::new(|s: &GameState| {
        let view = View::for_seat(s, s.to_move());
        let bag = s.bag_tiles();
        let best = options(&view, band_for(Level::Expert))
            .into_iter()
            .max_by_key(|o| {
                if bag.is_empty() {
                    return (o.equity, std::cmp::Reverse(o.code.clone()));
                }
                let used = leave::tiles_used(&o.mv);
                let mut kept = view.rack.clone();
                for t in &used {
                    if let Some(i) = kept.iter().position(|x| x == t) {
                        kept.remove(i);
                    }
                }
                let draws = (7 - kept.len()).min(bag.len());
                let next: Vec<RackTile> = kept
                    .iter()
                    .copied()
                    .chain(bag.iter().rev().take(draws).copied())
                    .collect();
                (
                    10 * o.score as i32 + leave::value(&SHIPPED, &next),
                    std::cmp::Reverse(o.code.clone()),
                )
            });
        best.map_or_else(|| "-".to_owned(), |o| o.code)
    })
}

/// A's share of the points over `pairs` seat-swapped pairs of games (1 a win, 0.5 a draw).
fn share(make_a: &dyn Fn(u64) -> Player, make_b: &dyn Fn(u64) -> Player, pairs: u64) -> f64 {
    let mut points = 0.0;
    for seed in 0..pairs {
        for swap in [false, true] {
            let mut s = GameState::new(seed);
            let (mut first, mut second) = (make_a(seed), make_b(seed + 1_000_000));
            let mut turns = 0;
            while s.end().is_none() && turns < 300 {
                let a_moves = (s.to_move() == Seat::A) != swap;
                let code = if a_moves { first(&s) } else { second(&s) };
                s.apply_code(&code).expect("the engine's move is legal");
                turns += 1;
            }
            let winner = s.end().and_then(|e| e.winner);
            let a_seat = if swap { Seat::B } else { Seat::A };
            points += match winner {
                Some(w) if w == a_seat => 1.0,
                None => 0.5,
                _ => 0.0,
            };
        }
    }
    points / (2 * pairs) as f64
}

#[test]
#[ignore = "a measurement, run by hand: prints the ladder"]
fn measure() {
    let pairs = 100;
    let lvl = |l: Level| move |seed| engine(l, seed);
    println!(
        "expert vs greedy: {:.3}",
        share(&lvl(Level::Expert), &|_| greedy(), pairs)
    );
    println!(
        "expert vs hard:   {:.3}",
        share(&lvl(Level::Expert), &lvl(Level::Hard), pairs)
    );
    println!(
        "hard vs medium:   {:.3}",
        share(&lvl(Level::Hard), &lvl(Level::Medium), pairs)
    );
    println!(
        "medium vs easy:   {:.3}",
        share(&lvl(Level::Medium), &lvl(Level::Easy), pairs)
    );
    println!(
        "expert vs easy:   {:.3}",
        share(&lvl(Level::Expert), &lvl(Level::Easy), pairs)
    );
    println!(
        "peeker vs expert: {:.3}",
        share(&|_| peeker(), &lvl(Level::Expert), pairs)
    );
}

#[test]
#[ignore = "a measurement, run by hand: the two close margins at 800 games"]
fn measure_close() {
    let pairs = 400;
    let lvl = |l: Level| move |seed| engine(l, seed);
    println!(
        "expert vs greedy (800): {:.3}",
        share(&lvl(Level::Expert), &|_| greedy(), pairs)
    );
    println!(
        "peeker vs expert (800): {:.3}",
        share(&|_| peeker(), &lvl(Level::Expert), pairs)
    );
}

/// The gate's tripwire. Self-play is deterministic, so these shares are exact
/// numbers for this code: on the frozen board, Expert/Greedy over 300 games is
/// 55.8% and the peek check over 600 games is 53.8% (2026-12-27). The floors sit
/// under them and catch a change that weakens the engine, or that lets the honest
/// one see the bag (the peek share would fall to a coin flip). The peek check
/// needs 600 games: at 300 it read 51.0%, too close to 50% to mean anything.
/// The claim itself rests on `measure_close`: at 800 games, 56.3% and 55.2%.
#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "hundreds of games of self-play; the release gate runs it"
)]
fn the_ladder_holds_and_peeking_pays() {
    let lvl = |l: Level| move |seed| engine(l, seed);
    let expert_greedy = share(&lvl(Level::Expert), &|_| greedy(), 150);
    let peek = share(&|_| peeker(), &lvl(Level::Expert), 300);
    let hard_medium = share(&lvl(Level::Hard), &lvl(Level::Medium), 25);
    let medium_easy = share(&lvl(Level::Medium), &lvl(Level::Easy), 25);
    println!("expert/greedy {expert_greedy:.3} peek/expert {peek:.3} hard/medium {hard_medium:.3} medium/easy {medium_easy:.3}");
    assert!(
        expert_greedy >= FLOOR_EXPERT_GREEDY,
        "the leave stopped paying: {expert_greedy:.3}"
    );
    assert!(
        peek >= FLOOR_PEEK,
        "the honest engine may be seeing hidden tiles: {peek:.3}"
    );
    assert!(
        hard_medium >= 0.8 && medium_easy >= 0.8,
        "the ladder flattened"
    );
}

const FLOOR_EXPERT_GREEDY: f64 = 0.53;
const FLOOR_PEEK: f64 = 0.52;
