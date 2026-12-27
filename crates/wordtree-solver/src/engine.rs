//! The engine's move: every option ranked by equity, then a level's noise.
//!
//! **Options.** Every legal play the level's vocabulary allows; every distinct
//! exchange while the bag holds a rack's worth; a pass only when there is
//! nothing else.
//!
//! **Equity**, in tenths of a point: ten times the score, plus the value of the
//! tiles kept. While the bag has tiles that value is the learned
//! [`crate::leave::SHIPPED`] table. Once the bag is empty, the unseen tiles are
//! exactly the other rack, so the leave is the endgame's arithmetic instead:
//! going out is worth twice the other rack's value (they lose it, you gain it),
//! and every tile kept costs twice its own.
//!
//! **Levels** are two knobs, neither of them a language model: a **vocabulary**
//! (Easy and Medium play only words from the top of the everyday frequency list,
//! the weakening `WordSmith`'s author described and did not ship), and
//! **sloppiness** (with that percent chance, a uniform pick among the top few
//! options instead of the best). Expert has no noise and never draws from the RNG.

use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

use rand::RngCore;
use wordtree_core::board::{Board, Layout};
use wordtree_core::game::{Move, RackTile};
use wordtree_core::notation::encode;
use wordtree_core::view::View;
use wordtree_core::RACK_SIZE;

use crate::leave::{self, SHIPPED};
use crate::movegen::generate;

/// Words in `data/common.txt`: the most common lexicon words, most common first.
pub const COMMON_WORDS: usize = 10_000;

static COMMON: &str = include_str!("../data/common.txt");

/// The common words, most common first.
pub fn common_words() -> impl Iterator<Item = &'static str> {
    COMMON.lines()
}

fn common_rank(word: &str) -> Option<usize> {
    static RANKS: OnceLock<HashMap<&'static str, usize>> = OnceLock::new();
    RANKS
        .get_or_init(|| common_words().enumerate().map(|(i, w)| (w, i)).collect())
        .get(word)
        .copied()
}

/// How strong the engine plays.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Level {
    /// Common words only, and often not its best.
    Easy,
    /// A wider vocabulary, sometimes not its best.
    Medium,
    /// Every word, occasionally not its best.
    Hard,
    /// Every word, always its best equity. Not perfect play: the leave is a
    /// learned model and the other rack is unseen.
    Expert,
}

impl Level {
    /// The level for a `0..3` code; out of range saturates to Expert.
    #[must_use]
    pub fn from_code(code: u32) -> Level {
        match code {
            0 => Level::Easy,
            1 => Level::Medium,
            2 => Level::Hard,
            _ => Level::Expert,
        }
    }
}

/// One level's knobs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Band {
    /// Only words among this many most common, if limited.
    pub vocabulary: Option<usize>,
    /// How many of the best options are eligible when sloppy.
    pub top_k: usize,
    /// Percent chance (0 to 100) of a random eligible option instead of the best.
    pub sloppiness_pct: u32,
}

/// The band for `level`. Measured by the self-play rig (`tests/rig.rs`).
#[must_use]
pub fn band_for(level: Level) -> Band {
    match level {
        Level::Easy => Band {
            vocabulary: Some(3_000),
            top_k: 6,
            sloppiness_pct: 60,
        },
        Level::Medium => Band {
            vocabulary: Some(10_000),
            top_k: 4,
            sloppiness_pct: 35,
        },
        Level::Hard => Band {
            vocabulary: None,
            top_k: 3,
            sloppiness_pct: 15,
        },
        Level::Expert => Band {
            vocabulary: None,
            top_k: 1,
            sloppiness_pct: 0,
        },
    }
}

/// An option and its worth.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opt {
    /// The move.
    pub mv: Move,
    /// Its canonical code.
    pub code: String,
    /// Points it scores now.
    pub score: u32,
    /// Score plus leave, in tenths of a point.
    pub equity: i32,
    /// The words a play forms, lowercase (empty for an exchange or a pass).
    pub words: Vec<String>,
}

/// The engine's chosen move.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choice {
    /// The move.
    pub mv: Move,
    /// Its canonical code.
    pub code: String,
}

/// What keeping `kept` is worth, in tenths, given what the view knows.
#[must_use]
pub fn leave_equity(view: &View, kept: &[RackTile]) -> i32 {
    if view.bag_len > 0 {
        return leave::value(&SHIPPED, kept);
    }
    let worth = |tiles: &mut dyn Iterator<Item = RackTile>| -> i32 {
        tiles.map(|t| i32::try_from(t.value()).unwrap_or(0)).sum()
    };
    if kept.is_empty() {
        let mut unseen = view.unseen.iter().enumerate().flat_map(|(i, &n)| {
            let t = if i < 26 {
                RackTile::Letter(i as u8)
            } else {
                RackTile::Acorn
            };
            std::iter::repeat_n(t, usize::from(n))
        });
        2 * 10 * worth(&mut unseen)
    } else {
        -2 * 10 * worth(&mut kept.iter().copied())
    }
}

fn without(rack: &[RackTile], used: &[RackTile]) -> Vec<RackTile> {
    let mut kept = rack.to_vec();
    for t in used {
        if let Some(i) = kept.iter().position(|x| x == t) {
            kept.remove(i);
        }
    }
    kept
}

/// Every option for the view's seat under `band`'s vocabulary, best equity
/// first, ties in code order.
#[must_use]
pub fn options(view: &View, band: Band) -> Vec<Opt> {
    let mut out = Vec::new();
    for c in generate(view) {
        let words: Vec<String> = c.words.iter().map(|w| w.text.clone()).collect();
        if let Some(cap) = band.vocabulary {
            if !words
                .iter()
                .all(|w| common_rank(w).is_some_and(|r| r < cap))
            {
                continue;
            }
        }
        let kept = without(&view.rack, &leave::tiles_used(&c.mv));
        let equity =
            10 * i32::try_from(c.score).unwrap_or(i32::MAX / 20) + leave_equity(view, &kept);
        out.push(Opt {
            mv: c.mv,
            code: c.code,
            score: c.score,
            equity,
            words,
        });
    }
    if view.bag_len >= RACK_SIZE && !view.rack.is_empty() {
        let board = Board::new(Layout::shipped());
        let mut seen = BTreeMap::new();
        let n = view.rack.len().min(RACK_SIZE);
        for mask in 1u32..(1 << n) {
            let returned: Vec<RackTile> = (0..n)
                .filter(|i| mask & (1 << i) != 0)
                .map(|i| view.rack[i])
                .collect();
            let mv = Move::Exchange(returned.clone());
            let Ok(code) = encode(&board, &mv) else {
                continue;
            };
            if seen.contains_key(&code) {
                continue;
            }
            let kept = without(&view.rack, &returned);
            seen.insert(
                code.clone(),
                Opt {
                    mv,
                    code,
                    score: 0,
                    equity: leave_equity(view, &kept),
                    words: Vec::new(),
                },
            );
        }
        out.extend(seen.into_values());
    }
    if out.is_empty() {
        out.push(Opt {
            mv: Move::Pass,
            code: "-".to_owned(),
            score: 0,
            equity: leave_equity(view, &view.rack),
            words: Vec::new(),
        });
    }
    out.sort_by(|a, b| b.equity.cmp(&a.equity).then_with(|| a.code.cmp(&b.code)));
    out
}

/// Pick from options ranked best first: the best, or with probability
/// `sloppiness_pct` a uniform one of the `top_k` best. The RNG is not drawn
/// from when `sloppiness_pct` is 0.
#[must_use]
pub fn select<'a>(ranked: &'a [Opt], band: Band, rng: &mut impl RngCore) -> Option<&'a Opt> {
    let first = ranked.first()?;
    if band.sloppiness_pct > 0 && rng.next_u32() % 100 < band.sloppiness_pct {
        let k = band.top_k.clamp(1, ranked.len());
        return ranked.get(rng.next_u32() as usize % k);
    }
    Some(first)
}

/// The engine's move for the view's seat at `level`, or `None` when it is not
/// that seat's turn or the game is over.
#[must_use]
pub fn live_move(view: &View, level: Level, rng: &mut impl RngCore) -> Option<Choice> {
    if view.end.is_some() || view.to_move != view.seat {
        return None;
    }
    let band = band_for(level);
    let ranked = options(view, band);
    select(&ranked, band, rng).map(|o| Choice {
        mv: o.mv.clone(),
        code: o.code.clone(),
    })
}
