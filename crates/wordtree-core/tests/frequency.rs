//! The committed word-frequency list: how common each lexicon word is in
//! everyday English. It never decides legality (that is `lexicon.txt`); it
//! weights the tile derivation and, later, limits the Easy engine's vocabulary.
//!
//! `data/frequency.txt` is written by `tools/build-wordtree-lexicon.mjs` from
//! hermitdave/FrequencyWords (MIT; notice in `data/frequency.LICENSE`).

use std::collections::HashSet;

fn read(name: &str) -> String {
    let path = format!("{}/data/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {path}: {e}"))
}

#[test]
fn every_entry_is_a_lexicon_word_with_a_positive_count() {
    let lexicon: HashSet<String> = read("lexicon.txt").lines().map(str::to_owned).collect();
    let text = read("frequency.txt");
    let mut seen = HashSet::new();
    for line in text.lines() {
        let (word, count) = line.split_once(' ').expect("`word count`");
        assert!(lexicon.contains(word), "{word} is not in the lexicon");
        let count: u64 = count.parse().expect("a count");
        assert!(count > 0, "{word}");
        assert!(seen.insert(word.to_owned()), "{word} twice");
    }
    assert_eq!(seen.len(), 32_205);
}

#[test]
fn entries_run_from_most_to_least_common_then_alphabetically() {
    let text = read("frequency.txt");
    let rows: Vec<(u64, &str)> = text
        .lines()
        .map(|l| {
            let (w, c) = l.split_once(' ').expect("`word count`");
            (c.parse().expect("a count"), w)
        })
        .collect();
    for pair in rows.windows(2) {
        let ((c0, w0), (c1, w1)) = (pair[0], pair[1]);
        assert!(c0 > c1 || (c0 == c1 && w0 < w1), "{w0} then {w1}");
    }
    assert!(text.ends_with('\n') && !text.contains('\r'));
}

#[test]
fn the_mit_notice_travels_with_the_data() {
    let notice = read("frequency.LICENSE");
    assert!(notice.contains("Copyright (c) 2016 Hermit Dave"));
    assert!(notice.contains("Permission is hereby granted, free of charge"));
}
