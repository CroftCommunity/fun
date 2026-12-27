//! Records `wordtree-core`'s golden replay corpus from real engine play. The core
//! cannot call the engine (the engine depends on it), so the recorder lives here
//! and writes into `../wordtree-core/vectors/`. Run by hand after the frozen
//! board, tiles or rules change, then commit the files:
//! `cargo test --release -p wordtree-solver --test vectors_gen -- --ignored --nocapture`

use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;
use serde_json::json;
use wordtree_core::game::{EndReason, GameState, Move};
use wordtree_core::hash::state_hash;
use wordtree_core::outcome::replay;
use wordtree_core::view::View;
use wordtree_solver::engine::{live_move, Level};

/// An Expert-vs-Expert game from `seed`, up to `limit` moves.
fn expert_game(seed: u64, limit: usize) -> (Vec<String>, GameState) {
    let mut rng = ChaCha20Rng::seed_from_u64(seed);
    let mut s = GameState::new(seed);
    let mut moves = Vec::new();
    while s.end().is_none() && moves.len() < limit {
        let c =
            live_move(&View::for_seat(&s, s.to_move()), Level::Expert, &mut rng).expect("a move");
        s.apply_code(&c.code).expect("legal");
        moves.push(c.code);
    }
    (moves, s)
}

fn write(file: &str, name: &str, note: &str, seed: u64, moves: &[String]) {
    let hash = state_hash(&replay(seed, moves));
    let v = json!({ "name": name, "note": note, "seed": seed, "moves": moves, "final_state_hash": hash });
    let path = format!(
        "{}/../wordtree-core/vectors/{file}",
        env!("CARGO_MANIFEST_DIR")
    );
    std::fs::write(
        &path,
        serde_json::to_string_pretty(&v).expect("json") + "\n",
    )
    .expect("write");
    println!("{file}: seed {seed}, {} moves, {hash}", moves.len());
}

fn first_seed(pred: impl Fn(&[String], &GameState) -> bool) -> (u64, Vec<String>) {
    for seed in 0..500 {
        let (moves, s) = expert_game(seed, 300);
        if pred(&moves, &s) {
            return (seed, moves);
        }
    }
    panic!("no seed in 500 fits");
}

#[test]
#[ignore = "a recorder, run by hand to re-lock the corpus"]
fn gen_vectors() {
    write(
        "01-new-game.json",
        "new game",
        "The shuffle, the opener and the deal; no moves.",
        0,
        &[],
    );

    let (opening, _) = expert_game(1, 1);
    write(
        "02-opening.json",
        "opening",
        "One Expert opening play on the Seed.",
        1,
        &opening,
    );

    let (seed, moves) = first_seed(|_, s| {
        s.end()
            .is_some_and(|e| matches!(e.reason, EndReason::WentOut(_)))
    });
    write(
        "03-went-out.json",
        "a full game, won by going out",
        "Expert v Expert to the end; the end adjustment collects the other rack.",
        seed,
        &moves,
    );

    let (stall_seed, stall) =
        first_seed(|_, s| s.end().is_some_and(|e| e.reason == EndReason::Stalled));
    write(
        "04-stalled.json",
        "a full game, stalled",
        "Expert v Expert until six scoreless turns; both racks count against their holders.",
        stall_seed,
        &stall,
    );

    let (wild_seed, wild) = first_seed(|m, _| {
        m.iter().any(|c| c.starts_with("x:"))
            && m.iter().any(|c| {
                c.contains(':')
                    && !c.starts_with("x:")
                    && c.chars().any(|ch| ch.is_ascii_uppercase())
            })
    });
    write(
        "05-exchange-and-acorn.json",
        "an exchange and an Acorn",
        "A full game with at least one exchange (the reshuffle RNG) and one Acorn play.",
        wild_seed,
        &wild,
    );

    // Tampered: refused codes spliced into game 03. Both targets must skip them
    // identically, and the later exchanges must still reshuffle the same way.
    let mut tampered = moves.clone();
    tampered.insert(3, "6,8,d:".to_owned());
    tampered.insert(1, "x:".to_owned());
    tampered.insert(0, "06,6,a:at".to_owned());
    tampered.push("-".to_owned());
    write("06-tampered.json", "tampered", "Game 03 with three malformed codes spliced in and a move after the end; every one is skipped.", seed, &tampered);
    let _ = Move::Pass;
}
