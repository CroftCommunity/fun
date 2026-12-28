//! Engine-grounded coaching, every claim bound to whether it is exact.
//!
//! **Score is exact.** Move generation is exhaustive, so "that was the
//! highest-scoring play available" and "12 more points were available, with
//! GROVE" are true sentences, and [`score_line`] says them plainly.
//!
//! **Value is not.** A play's equity adds a learned leave model and, mid-game,
//! knows only counts of the unseen tiles. So [`value_line`] always speaks as the
//! engine's opinion and never says a move was best or a mistake. The wording is
//! fixed here and pinned by tests, so a caller cannot make the tutor overclaim.

use wordtree_core::view::View;

use crate::engine::{band_for, options, Level, Opt};

/// A move's equity regret, by class (tenths of a point).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MoveClass {
    /// The engine's own pick.
    Best,
    /// Within 3 points of it.
    Close,
    /// 3 to 8 points behind.
    Loose,
    /// More than 8 points behind.
    Blunder,
}

impl MoveClass {
    /// The class for a regret in tenths.
    #[must_use]
    pub fn of(regret: i32) -> MoveClass {
        match regret {
            i32::MIN..=0 => MoveClass::Best,
            1..=30 => MoveClass::Close,
            31..=80 => MoveClass::Loose,
            _ => MoveClass::Blunder,
        }
    }
}

/// One option, assessed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Assessed {
    /// The move's code.
    pub code: String,
    /// Points it scores.
    pub score: u32,
    /// Equity in tenths.
    pub equity: i32,
    /// Equity behind the engine's pick, in tenths.
    pub regret: i32,
    /// Its class.
    pub quality: MoveClass,
    /// Words a play forms.
    pub words: Vec<String>,
}

/// Every option for the view's seat, at full vocabulary, best equity first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Report {
    /// The options.
    pub options: Vec<Assessed>,
    /// The highest-scoring play, if any play exists.
    pub best_score_play: Option<Assessed>,
    /// Scores are exact: always true.
    pub score_exact: bool,
    /// Equity is exact: always false.
    pub value_exact: bool,
}

fn assessed(o: Opt, best: i32) -> Assessed {
    let regret = best - o.equity;
    Assessed {
        code: o.code,
        score: o.score,
        equity: o.equity,
        regret,
        quality: MoveClass::of(regret),
        words: o.words,
    }
}

/// Assess every option for the view's seat.
#[must_use]
pub fn assess(view: &View) -> Report {
    let all = options(view, band_for(Level::Expert));
    let best = all.first().map_or(0, |o| o.equity);
    let opts: Vec<Assessed> = all.into_iter().map(|o| assessed(o, best)).collect();
    let best_score_play = opts
        .iter()
        .filter(|o| !o.words.is_empty())
        .max_by(|a, b| a.score.cmp(&b.score).then_with(|| b.code.cmp(&a.code)))
        .cloned();
    Report {
        options: opts,
        best_score_play,
        score_exact: true,
        value_exact: false,
    }
}

/// The exact score fact for the play `code`, or `None` if it is not a play in the report.
#[must_use]
pub fn score_line(report: &Report, code: &str) -> Option<String> {
    let played = report
        .options
        .iter()
        .find(|o| o.code == code && !o.words.is_empty())?;
    let top = report.best_score_play.as_ref()?;
    if played.score >= top.score {
        return Some("That was the highest-scoring play available.".to_owned());
    }
    let word = top.words.first()?.to_uppercase();
    Some(format!(
        "{} more points were available, with {word}.",
        top.score - played.score
    ))
}

/// The engine's opinion of a move of `quality`, always hedged.
#[must_use]
pub fn value_line(quality: MoveClass) -> &'static str {
    match quality {
        MoveClass::Best => "The engine would have played that too.",
        MoveClass::Close => "The engine rates that close to its own pick.",
        MoveClass::Loose => "The engine would have kept a stronger rack.",
        MoveClass::Blunder => "The engine thinks that gives up a good deal.",
    }
}
