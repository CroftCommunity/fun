//! Golden vectors: the locked `(seed, move codes) -> state_hash` corpus.
//!
//! These files are the shared truth between two checks that must agree: this
//! test replays each natively, and `crates/xbuild` replays the same files inside
//! `wasm32-unknown-unknown`. Both discover the directory and fail on an empty
//! one, so "nothing graded" is never a pass. Recorded from Expert self-play by
//! `wordtree-solver/tests/vectors_gen.rs`.

use std::fs;

use wordtree_core::hash::state_hash;
use wordtree_core::outcome::replay;

#[test]
fn every_vector_replays_to_its_recorded_hash() {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/vectors");
    let mut files: Vec<_> = fs::read_dir(dir)
        .expect("vectors/")
        .map(|e| e.expect("entry").path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    files.sort();
    assert!(files.len() >= 6, "found {} vectors in {dir}", files.len());
    for path in files {
        let v: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).expect("read")).expect("json");
        let seed = v["seed"].as_u64().expect("seed");
        let moves: Vec<String> = v["moves"]
            .as_array()
            .expect("moves")
            .iter()
            .map(|m| m.as_str().expect("a code").to_owned())
            .collect();
        let want = v["final_state_hash"].as_str().expect("hash");
        assert_eq!(
            state_hash(&replay(seed, &moves)),
            want,
            "{}",
            path.display()
        );
    }
}

#[test]
fn the_corpus_walks_the_paths_it_claims() {
    // Cheap guards that the recorded games still contain what their names say.
    let read = |f: &str| {
        let text = fs::read_to_string(format!("{}/vectors/{f}", env!("CARGO_MANIFEST_DIR")))
            .expect("read");
        serde_json::from_str::<serde_json::Value>(&text).expect("json")
    };
    let codes = |v: &serde_json::Value| -> Vec<String> {
        v["moves"]
            .as_array()
            .expect("moves")
            .iter()
            .map(|m| m.as_str().unwrap_or("").to_owned())
            .collect()
    };
    let went_out = read("03-went-out.json");
    let s = replay(went_out["seed"].as_u64().expect("seed"), &codes(&went_out));
    assert!(matches!(
        s.end().map(|e| e.reason),
        Some(wordtree_core::game::EndReason::WentOut(_))
    ));
    let stalled = read("04-stalled.json");
    let s = replay(stalled["seed"].as_u64().expect("seed"), &codes(&stalled));
    assert_eq!(
        s.end().map(|e| e.reason),
        Some(wordtree_core::game::EndReason::Stalled)
    );
    let wild = codes(&read("05-exchange-and-acorn.json"));
    assert!(wild.iter().any(|c| c.starts_with("x:")));
    assert!(wild
        .iter()
        .any(|c| !c.starts_with("x:") && c.chars().any(|ch| ch.is_ascii_uppercase())));
    let tampered = read("06-tampered.json");
    let t = codes(&tampered);
    let s = replay(tampered["seed"].as_u64().expect("seed"), &t);
    assert_eq!(s.applied() as usize, t.len() - 4, "four codes are refused");
}
