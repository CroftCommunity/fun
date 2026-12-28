//! How the draft board, tile budget and Full Bloom play, measured by Expert
//! self-play. Run by hand before freezing them (plan Phase 5); prints only.

use std::collections::HashMap;

use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;
use wordtree_core::board::{Layout, Square, SIZE};
use wordtree_core::game::{EndReason, GameState, Move};
use wordtree_core::play::FULL_BLOOM;
use wordtree_core::view::View;
use wordtree_solver::engine::{live_move, Level};

#[test]
#[ignore = "a measurement, run by hand before the freeze"]
fn measure_the_draft() {
    let games: u64 = std::env::var("WT_GAMES")
        .ok()
        .and_then(|g| g.parse().ok())
        .unwrap_or(300);
    let layout = Layout::shipped();
    let (mut turns, mut plays, mut word_mult_plays, mut blooms, mut stalls) =
        (0u32, 0u32, 0u32, 0u32, 0u32);
    let (mut points, mut scoring_points) = (0i64, 0u64);
    let mut used_in: HashMap<(u8, u8), u64> = HashMap::new();
    for seed in 0..games {
        let mut rng = ChaCha20Rng::seed_from_u64(seed);
        let mut s = GameState::new(seed);
        let mut squares_this_game = std::collections::HashSet::new();
        let mut n = 0u32;
        while s.end().is_none() && n < 300 {
            let v = View::for_seat(&s, s.to_move());
            let c = live_move(&v, Level::Expert, &mut rng).expect("a move");
            let turn = s.apply_code(&c.code).expect("legal");
            if let Move::Play(ps) = &c.mv {
                plays += 1;
                scoring_points += u64::from(turn.score);
                blooms += u32::from(ps.len() == 7);
                if ps
                    .iter()
                    .any(|p| layout.at(p.row, p.col).word_multiplier() > 1)
                {
                    word_mult_plays += 1;
                }
                for p in ps {
                    squares_this_game.insert((p.row, p.col));
                }
            }
            n += 1;
        }
        turns += n;
        if s.end().is_some_and(|e| e.reason == EndReason::Stalled) {
            stalls += 1;
        }
        points += i64::from(s.scores()[0] + s.scores()[1]);
        for sq in squares_this_game {
            *used_in.entry(sq).or_default() += 1;
        }
    }
    let g = games as f64;
    println!(
        "games {games}, turns/game {:.1}, plays/game {:.1}",
        f64::from(turns) / g,
        f64::from(plays) / g
    );
    println!(
        "final points per seat per game {:.1}, points per play {:.1}",
        points as f64 / (2.0 * g),
        scoring_points as f64 / f64::from(plays)
    );
    println!(
        "stalled {:.1}%, Full Bloom ({FULL_BLOOM}) {:.2} per game",
        100.0 * f64::from(stalls) / g,
        f64::from(blooms) / g
    );
    println!(
        "plays touching a word multiplier {:.1}%",
        100.0 * f64::from(word_mult_plays) / f64::from(plays)
    );
    let mut by_kind: HashMap<&str, Vec<f64>> = HashMap::new();
    for r in 0..SIZE as u8 {
        for c in 0..SIZE as u8 {
            let sq = layout.at(r, c);
            if matches!(sq, Square::Plain | Square::Seed) {
                continue;
            }
            let share = *used_in.get(&(r, c)).unwrap_or(&0) as f64 / g;
            by_kind.entry(sq.name()).or_default().push(share);
            if share < 0.05 {
                println!(
                    "  dead? {} at ({r},{c}) used in {:.1}% of games",
                    sq.name(),
                    100.0 * share
                );
            }
        }
    }
    for (k, v) in by_kind {
        let min = v.iter().copied().fold(f64::MAX, f64::min);
        let mean = v.iter().sum::<f64>() / v.len() as f64;
        println!(
            "  {k}: {} squares, used in {:.0}% of games on average, least {:.0}%",
            v.len(),
            100.0 * mean,
            100.0 * min
        );
    }
}

#[test]
#[ignore = "a measurement, run by hand: why games stall"]
fn why_games_stall() {
    let mut report = Vec::new();
    for seed in 0..300u64 {
        let mut rng = ChaCha20Rng::seed_from_u64(seed);
        let mut s = GameState::new(seed);
        let mut last: Vec<(String, usize)> = Vec::new();
        let mut n = 0;
        while s.end().is_none() && n < 300 {
            let v = View::for_seat(&s, s.to_move());
            let c = live_move(&v, Level::Expert, &mut rng).expect("a move");
            last.push((c.code.clone(), s.bag_len()));
            s.apply_code(&c.code).expect("legal");
            n += 1;
        }
        if s.end().is_some_and(|e| e.reason == EndReason::Stalled) {
            let tail: Vec<String> = last
                .iter()
                .rev()
                .take(6)
                .rev()
                .map(|(c, b)| format!("{c}@bag{b}"))
                .collect();
            report.push(format!("seed {seed}: {}", tail.join(" ")));
        }
    }
    let exchanges_mid = report
        .iter()
        .filter(|r| r.contains("x:") && !r.contains("@bag0"))
        .count();
    println!(
        "{} stalls; {} involve an exchange with tiles in the bag",
        report.len(),
        exchanges_mid
    );
    for r in report.iter().take(12) {
        println!("  {r}");
    }
}
