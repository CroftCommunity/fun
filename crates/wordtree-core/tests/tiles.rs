//! `WordTree`'s tile counts and values are derived from its own lexicon, not
//! borrowed from any other game. `tiles::derive` is the rule; `tiles::TILES` is
//! what ships; the regeneration test keeps the two equal.

use wordtree_core::tiles::{self, DeriveError, TileSpec, ACORNS, LETTER_TILES, TILES};

fn read(name: &str) -> String {
    let path = format!("{}/data/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {path}: {e}"))
}

fn letter(c: char) -> usize {
    (c as u8 - b'a') as usize
}

#[test]
fn shipped_table_is_a_fresh_derivation() {
    let fresh = tiles::derive(&read("lexicon.txt"), &read("frequency.txt"), LETTER_TILES)
        .expect("derivable");
    assert_eq!(
        fresh, TILES,
        "tiles::TILES is stale: run the gen_tiles generator"
    );
}

/// Print a fresh `TILES` literal after the lexicon, frequency list or rule changes:
/// `cargo test --release -p wordtree-core --test tiles -- --ignored gen_tiles --nocapture`
#[test]
#[ignore = "a generator, run by hand to re-lock the artefact"]
fn gen_tiles() {
    let fresh = tiles::derive(&read("lexicon.txt"), &read("frequency.txt"), LETTER_TILES)
        .expect("derivable");
    println!("pub const TILES: [TileSpec; 26] = [");
    for (i, t) in fresh.iter().enumerate() {
        let c = (b'a' + i as u8) as char;
        println!(
            "    TileSpec {{ count: {}, value: {} }}, // {c}",
            t.count, t.value
        );
    }
    println!("];");
}

#[test]
fn the_bag_holds_eighty_tiles() {
    let letters: u32 = TILES.iter().map(|t| u32::from(t.count)).sum();
    assert_eq!(letters, LETTER_TILES);
    assert_eq!((LETTER_TILES, ACORNS), (78, 2));
}

#[test]
fn every_letter_is_in_the_bag_and_worth_one_to_ten() {
    for (i, t) in TILES.iter().enumerate() {
        assert!(t.count >= 1, "letter {i} has no tile");
        assert!((1..=10).contains(&t.value), "letter {i} worth {}", t.value);
    }
}

#[test]
fn a_more_common_letter_is_never_worth_more() {
    let w = tiles::letter_weights(&read("lexicon.txt"), &read("frequency.txt")).expect("weights");
    for i in 0..26 {
        for j in 0..26 {
            if w[i] > w[j] {
                assert!(TILES[i].value <= TILES[j].value, "letters {i} and {j}");
                assert!(TILES[i].count >= TILES[j].count, "letters {i} and {j}");
            }
        }
    }
}

#[test]
fn the_shipped_extremes() {
    // The most common letter is worth 1 and has the most tiles; the rarest are
    // worth the cap. Pinned so a change to the rule is visible in review.
    assert_eq!(TILES[letter('e')], TileSpec { count: 9, value: 1 });
    for c in ['j', 'q', 'x', 'z'] {
        assert_eq!(
            TILES[letter(c)],
            TileSpec {
                count: 1,
                value: 10
            },
            "{c}"
        );
    }
}

#[test]
fn spare_tiles_go_by_largest_remainder_then_alphabet() {
    // Three letters with equal weight share 2 spare tiles: a and b win the tie.
    let t = tiles::derive("ab\nbc\nca\n", "", 28).expect("derivable");
    let counts: Vec<u8> = t.iter().map(|s| s.count).collect();
    assert_eq!(&counts[..4], &[2, 2, 1, 1]);
    assert_eq!(counts.iter().map(|&c| u32::from(c)).sum::<u32>(), 28);
}

#[test]
fn frequency_weights_a_word_by_its_bit_length() {
    // "ab" counted 3 times weighs ilog2(3+1)+1 = 3; "cd" is uncounted and weighs 1.
    let w = tiles::letter_weights("ab\ncd\n", "ab 3\n").expect("weights");
    assert_eq!(&w[..4], &[3, 3, 1, 1]);
    // Words outside 2..=8 letters do not count: racks are seven tiles.
    let w = tiles::letter_weights("a\nabcdefghi\n", "").expect("weights");
    assert!(w.iter().all(|&x| x == 0));
}

#[test]
fn values_step_by_root_two() {
    // e weighs 64; a letter 2x rarer is 1 + round(log_sqrt2(2)) = 3; 4x rarer, 5.
    let lexicon = "ee\nef\nfg\n";
    let w = tiles::letter_weights(lexicon, "ee 1000000000\n").expect("weights");
    let t = tiles::derive(lexicon, "ee 1000000000\n", 26).expect("derivable");
    assert_eq!(t[letter('e')].value, 1);
    assert!(w[letter('e')] > w[letter('f')]);
    // A letter with no weight at all is worth the cap.
    assert_eq!(t[letter('a')].value, 10);
    assert_eq!(tiles::value_for(64, 32), 3);
    assert_eq!(tiles::value_for(64, 16), 5);
    assert_eq!(tiles::value_for(64, 64), 1);
    assert_eq!(tiles::value_for(64, 0), 10);
    assert_eq!(tiles::value_for(1_000_000, 1), 10);
}

#[test]
fn derive_refuses_what_it_cannot_honour() {
    assert_eq!(
        tiles::derive("ab\n", "", 25),
        Err(DeriveError::BudgetBelowAlphabet)
    );
    assert_eq!(
        tiles::derive("ab\n", "ab many\n", 26),
        Err(DeriveError::BadFrequencyLine { line: 1 })
    );
}

#[test]
fn vowels_get_their_share_of_the_bag() {
    // Vowels are about 36% of the weighted letters, so about 36% of the tiles:
    // the floor of one tile per letter must not dilute them (it did, at 24).
    let vowels: u32 = ['a', 'e', 'i', 'o', 'u']
        .iter()
        .map(|&c| u32::from(TILES[letter(c)].count))
        .sum();
    assert_eq!(vowels, 28);
}

#[test]
fn a_letter_below_one_tiles_share_gets_exactly_one() {
    // a and e share 30 tiles' worth; b's share is a fraction of one tile.
    let lexicon = "ae\n".repeat(40) + "ab\n";
    let t = tiles::derive(&lexicon, "", 30).expect("derivable");
    assert_eq!(t[letter('b')].count, 1);
    assert!(t.iter().all(|s| s.count >= 1));
    assert_eq!(t.iter().map(|s| u32::from(s.count)).sum::<u32>(), 30);
    // The 24 letters at the floor leave 6 for a and e, split by weight (41 vs 40).
    assert_eq!((t[letter('a')].count, t[letter('e')].count), (3, 3));
}

#[test]
fn a_letter_can_fall_under_one_tile_on_a_second_pass() {
    // a weighs 40 and b 2. On the first pass b's share of 30 tiles is over one, but
    // once the 24 weightless letters take their one tile each, only 6 are left to
    // share and b's share is under one: it must still get exactly one tile, which
    // a single pass would not give it (it would round to none).
    let lexicon = "aa\n".repeat(20) + "bb\n";
    let t = tiles::derive(&lexicon, "", 30).expect("derivable");
    assert_eq!((t[letter('a')].count, t[letter('b')].count), (5, 1));
    assert!(t.iter().all(|s| s.count >= 1));
    assert_eq!(t.iter().map(|s| u32::from(s.count)).sum::<u32>(), 30);
}

#[test]
fn with_no_weight_at_all_every_letter_gets_one_and_the_spare_goes_by_the_alphabet() {
    let t = tiles::derive("", "", 30).expect("derivable");
    let counts: Vec<u8> = t.iter().map(|s| s.count).collect();
    assert_eq!(&counts[..5], &[2, 2, 2, 2, 1]);
    assert_eq!(counts.iter().map(|&c| u32::from(c)).sum::<u32>(), 30);
}
