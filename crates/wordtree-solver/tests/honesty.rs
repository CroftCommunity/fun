//! The engine sees what a player sees. `GameState` holds the other rack and the
//! bag order; the engine's source must never name it, or the calls that reach
//! into it. Tests may use it to build positions: they live in `tests/`, which
//! this check does not read.

use std::fs;

#[test]
fn the_engine_source_never_touches_the_full_state() {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/src");
    let mut read = 0;
    for entry in fs::read_dir(dir).expect("src") {
        let path = entry.expect("entry").path();
        let text = fs::read_to_string(&path).expect("source");
        read += 1;
        for forbidden in ["GameState", "bag_tiles", "from_fixture", "outcome::replay"] {
            assert!(
                !text.contains(forbidden),
                "{} names {forbidden}",
                path.display()
            );
        }
    }
    assert!(
        read >= 2,
        "read the engine's source files, not an empty directory"
    );
}
