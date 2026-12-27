//! The DAWG: a minimal word graph that answers "is this a word?" and lets the
//! move generator walk the dictionary letter by letter.
//!
//! The small cases run in every build. The cases over the whole lexicon are
//! ignored in debug builds (the mutation audit builds debug, and building
//! 160k words there costs seconds per mutant); the release gate runs them.

use std::collections::HashSet;

use wordtree_core::dawg::{self, BuildError, Dawg, DawgError, Node};

fn words(list: &[&str]) -> Vec<u8> {
    dawg::build(list).expect("valid list")
}

#[test]
fn contains_exactly_the_built_words() {
    let bytes = words(&["cat", "cats", "dog"]);
    let d = Dawg::from_bytes(&bytes).expect("valid");
    for w in ["cat", "cats", "dog"] {
        assert!(d.contains_str(w), "{w} should be a word");
    }
    for w in [
        "", "c", "ca", "catss", "do", "dogs", "act", "z", "CAT", "c t",
    ] {
        assert!(!d.contains_str(w), "{w:?} should not be a word");
    }
}

#[test]
fn letter_index_lookup_agrees_with_string_lookup() {
    let bytes = words(&["ab", "abz"]);
    let d = Dawg::from_bytes(&bytes).expect("valid");
    assert!(d.contains(&[0, 1]));
    assert!(d.contains(&[0, 1, 25]));
    assert!(!d.contains(&[0]));
    assert!(!d.contains(&[0, 1, 26]), "26 is not a letter");
    assert!(!d.contains(&[]));
}

#[test]
fn enumerates_the_words_in_order() {
    let list = ["a", "ab", "abc", "b", "ba", "zz"];
    let bytes = words(&list);
    let d = Dawg::from_bytes(&bytes).expect("valid");
    assert_eq!(d.words(), list);
}

#[test]
fn shared_suffixes_are_stored_once() {
    // A trie needs 8 edges for these; merging the common "s" ending leaves 7.
    let bytes = words(&["cats", "dogs"]);
    assert_eq!(bytes.len(), 4 * (1 + 7), "a header word plus 7 edges");
    // And it still knows exactly these two words.
    let d = Dawg::from_bytes(&bytes).expect("valid");
    assert_eq!(d.words(), ["cats", "dogs"]);
    assert!(!d.contains_str("cogs"));
}

#[test]
fn the_same_list_builds_the_same_bytes() {
    let list = ["ape", "apes", "grape", "grapes", "tape", "tapes"];
    assert_eq!(words(&list), words(&list));
}

#[test]
fn an_empty_list_builds_an_empty_dictionary() {
    let bytes = words(&[]);
    let d = Dawg::from_bytes(&bytes).expect("valid");
    assert!(d.words().is_empty());
    assert!(!d.contains_str("a"));
}

#[test]
fn walking_by_node_matches_lookup() {
    let bytes = words(&["at", "ate", "to"]);
    let d = Dawg::from_bytes(&bytes).expect("valid");
    let a = d.child(d.root(), 0).expect("a");
    assert!(!a.is_terminal());
    let at = d.child(a, 19).expect("at");
    assert!(at.is_terminal());
    let ate = d.child(at, 4).expect("ate");
    assert!(ate.is_terminal());
    assert_eq!(d.child(ate, 0), None);
    assert_eq!(d.child(d.root(), 1), None, "no word starts with b");
    assert_eq!(d.child(d.root(), 26), None, "26 is not a letter");
    // The letters that can follow "a": only t.
    assert_eq!(d.letters(a), vec![19]);
    assert_eq!(d.letters(d.root()), vec![0, 19]);
}

#[test]
fn root_is_never_a_word() {
    let bytes = words(&["a"]);
    let d = Dawg::from_bytes(&bytes).expect("valid");
    assert!(!d.root().is_terminal());
    assert!(!Node::NONE.is_terminal());
    assert_eq!(d.letters(Node::NONE), Vec::<u8>::new());
}

#[test]
fn build_refuses_a_list_it_cannot_represent() {
    assert_eq!(
        dawg::build(&["b", "a"]),
        Err(BuildError::NotSorted { line: 2 })
    );
    assert_eq!(
        dawg::build(&["a", "a"]),
        Err(BuildError::NotSorted { line: 2 })
    );
    assert_eq!(dawg::build(&["a", ""]), Err(BuildError::Empty { line: 2 }));
    assert_eq!(
        dawg::build(&["aB"]),
        Err(BuildError::NotLowercase { line: 1 })
    );
    assert_eq!(
        dawg::build(&["é"]),
        Err(BuildError::NotLowercase { line: 1 })
    );
    assert_eq!(
        dawg::build(&["abcdefghijklm", "abcdefghijklmn"]),
        Err(BuildError::TooLong { line: 2 })
    );
}

#[test]
fn from_bytes_refuses_malformed_input() {
    let good = words(&["cat", "dog"]);
    assert_eq!(Dawg::from_bytes(&[]).err(), Some(DawgError::TooShort));
    assert_eq!(
        Dawg::from_bytes(&good[..good.len() - 1]).err(),
        Some(DawgError::Ragged)
    );

    let mut magic = good.clone();
    magic[0] ^= 1;
    assert_eq!(Dawg::from_bytes(&magic).err(), Some(DawgError::BadMagic));

    // Edge 1 is the root's first edge; corrupt one field at a time.
    let edge = |b: &[u8]| u32::from_le_bytes([b[4], b[5], b[6], b[7]]);
    let with = |w: u32| {
        let mut b = good.clone();
        b[4..8].copy_from_slice(&w.to_le_bytes());
        b
    };
    let e = edge(&good);
    assert_eq!(
        Dawg::from_bytes(&with((e & !0x1f) | 0x1a)).err(),
        Some(DawgError::BadLetter { edge: 1 })
    );
    assert_eq!(
        Dawg::from_bytes(&with((e & 0x7f) | (9999 << 7))).err(),
        Some(DawgError::BadChild { edge: 1 })
    );
    // A child pointing back at the header word.
    assert_eq!(
        Dawg::from_bytes(&with(e & 0x7f)).map(|_| ()),
        Ok(()),
        "child 0 means no children, which is well formed"
    );

    // The last edge must close its node.
    let mut open = good.clone();
    let n = open.len();
    let last = u32::from_le_bytes([open[n - 4], open[n - 3], open[n - 2], open[n - 1]]);
    open[n - 4..].copy_from_slice(&(last & !dawg::LAST).to_le_bytes());
    assert_eq!(Dawg::from_bytes(&open).err(), Some(DawgError::Unterminated));
}

// ---- the shipped dictionary ------------------------------------------------

fn lexicon() -> Vec<String> {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/data/lexicon.txt");
    std::fs::read_to_string(path)
        .unwrap_or_else(|e| panic!("read {path}: {e}"))
        .lines()
        .map(str::to_owned)
        .collect()
}

fn fresh_build() -> Vec<u8> {
    let list = lexicon();
    let refs: Vec<&str> = list.iter().map(String::as_str).collect();
    dawg::build(&refs).expect("lexicon builds")
}

/// Re-lock `data/lexicon.dawg` after `data/lexicon.txt` changes:
/// `cargo test --release -p wordtree-core --test dawg -- --ignored gen_dawg`
#[test]
#[ignore = "a generator, run by hand to re-lock the artefact"]
fn gen_dawg() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/data/lexicon.dawg");
    std::fs::write(path, fresh_build()).expect("write lexicon.dawg");
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "whole-lexicon build; the release gate runs it"
)]
fn committed_dawg_is_a_fresh_build_of_the_lexicon() {
    assert!(
        Dawg::embedded_bytes() == fresh_build().as_slice(),
        "data/lexicon.dawg is stale: run the gen_dawg generator"
    );
}

#[test]
fn embedded_dawg_is_well_formed_and_its_size_is_pinned() {
    let bytes = Dawg::embedded_bytes();
    assert!(Dawg::from_bytes(bytes).is_ok());
    // 116,521 edges plus the header word, measured in Phase 0b by an
    // independent minimiser. The ceiling is what the plan budgets.
    assert_eq!(bytes.len(), 4 * (116_521 + 1));
    assert!(bytes.len() <= 512 * 1024);
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "whole-lexicon walk; the release gate runs it"
)]
fn embedded_dawg_holds_exactly_the_lexicon() {
    let d = Dawg::embedded();
    let list = lexicon();
    let walked = d.words();
    // Report the first difference, not two 160k-word lists.
    let first_diff = walked.iter().zip(&list).position(|(a, b)| a != b);
    assert_eq!(first_diff, None, "enumeration differs from the word list");
    assert_eq!(walked.len(), list.len(), "enumeration equals the word list");

    let set: HashSet<&str> = list.iter().map(String::as_str).collect();
    for w in &list {
        assert!(d.contains_str(w), "{w}");
        // A near miss of every word: last letter changed. Lookup must agree
        // with the list either way.
        let mut b = w.clone().into_bytes();
        let end = b.len() - 1;
        b[end] = if b[end] == b'z' { b'a' } else { b[end] + 1 };
        let near = String::from_utf8(b).expect("ascii");
        assert_eq!(d.contains_str(&near), set.contains(near.as_str()), "{near}");
    }
}

#[test]
fn embedded_dawg_knows_a_few_words() {
    // Runs in debug too, so the audit sees the embedded path.
    let d = Dawg::embedded();
    for w in ["tree", "leaf", "blossom", "acorn", "ox"] {
        assert!(d.contains_str(w), "{w}");
    }
    // ENABLE2K predates "qi" and "za"; they are not WordTree words.
    for w in ["qi", "za", "wordtree", "xq", "a", "zzzz"] {
        assert!(!d.contains_str(w), "{w}");
    }
}
