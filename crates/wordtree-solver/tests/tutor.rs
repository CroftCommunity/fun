//! The tutor: facts about a play, with every claim bound to whether it is exact.
//! A play's score and the best score available are exact (generation is
//! exhaustive). Its value is not (the leave is a model and the other rack is
//! unseen), so every value verdict is hedged.

use wordtree_core::game::GameState;
use wordtree_core::view::View;
use wordtree_solver::tutor::{assess, score_line, value_line, MoveClass};

#[test]
fn the_best_option_has_no_regret() {
    let s = GameState::new(11);
    let r = assess(&View::for_seat(&s, s.to_move()));
    assert_eq!(r.options[0].regret, 0);
    assert_eq!(r.options[0].quality, MoveClass::Best);
    assert!(r.score_exact);
    assert!(!r.value_exact, "a leave value is never exact");
}

#[test]
fn score_facts_name_the_gap_and_the_word() {
    // The first seed whose opener has plays at two different scores; a fixed
    // seed broke once already, when the tile counts changed under it.
    let r = (0..100)
        .map(|seed| {
            let s = GameState::new(seed);
            assess(&View::for_seat(&s, s.to_move()))
        })
        .find(|r| {
            let scores: std::collections::BTreeSet<u32> = r
                .options
                .iter()
                .filter(|o| !o.words.is_empty())
                .map(|o| o.score)
                .collect();
            scores.len() >= 2
        })
        .expect("a seed with two play scores");
    let top = r.best_score_play.clone().expect("a play exists");
    assert_eq!(
        score_line(&r, &top.code).as_deref(),
        Some("That was the highest-scoring play available.")
    );
    let weaker = r
        .options
        .iter()
        .find(|o| o.score < top.score && !o.words.is_empty())
        .expect("a weaker play");
    let line = score_line(&r, &weaker.code).expect("a play");
    let gap = top.score - weaker.score;
    assert_eq!(
        line,
        format!(
            "{gap} more points were available, with {}.",
            top.words[0].to_uppercase()
        )
    );
    assert_eq!(score_line(&r, "-"), None, "a pass has no score fact");
}

#[test]
fn value_verdicts_are_always_hedged() {
    for q in [
        MoveClass::Best,
        MoveClass::Close,
        MoveClass::Loose,
        MoveClass::Blunder,
    ] {
        let line = value_line(q).to_lowercase();
        for overclaim in ["best", "highest", "threw", "lost", "mistake", "wrong"] {
            assert!(!line.contains(overclaim), "{q:?}: {line}");
        }
        assert!(
            line.contains("engine"),
            "{q:?} should say whose judgement it is: {line}"
        );
    }
}

#[test]
fn classes_follow_regret_in_tenths() {
    assert_eq!(MoveClass::of(0), MoveClass::Best);
    assert_eq!(MoveClass::of(30), MoveClass::Close);
    assert_eq!(MoveClass::of(31), MoveClass::Loose);
    assert_eq!(MoveClass::of(80), MoveClass::Loose);
    assert_eq!(MoveClass::of(81), MoveClass::Blunder);
}

#[test]
fn regret_is_the_distance_below_the_engines_pick() {
    // A position where the best equity is not zero, so a sign slip cannot hide.
    let r = (0..100)
        .map(|seed| {
            let s = GameState::new(seed);
            assess(&View::for_seat(&s, s.to_move()))
        })
        .find(|r| r.options.first().is_some_and(|o| o.equity != 0) && r.options.len() > 3)
        .expect("a seed with options");
    let best = r.options[0].equity;
    for o in &r.options {
        assert_eq!(o.regret, best - o.equity, "{}", o.code);
        assert!(o.regret >= 0);
        assert_eq!(o.quality, MoveClass::of(o.regret));
    }
}
