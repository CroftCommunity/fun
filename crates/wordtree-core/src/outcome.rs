//! The verifiable record: `(seed, move codes)` replays to the final hash.

use pond_outcome::{Game, Replayed};

use crate::game::{GameState, Seat};
use crate::hash::state_hash;
use crate::LEXICON_VERSION;

/// The `pond_outcome::Game` marker for `WordTree`.
#[derive(Debug, Clone, Copy)]
pub struct WordTree;

/// Replay `moves` from `seed` the way verification does: a code the position
/// refuses is skipped, so a tampered record diverges from the honest hash.
#[must_use]
pub fn replay(seed: u64, moves: &[String]) -> GameState {
    let mut s = GameState::new(seed);
    for code in moves {
        let _ = s.apply_code(code);
    }
    s
}

impl Game for WordTree {
    type Move = String;
    const KIND: &'static str = "wordtree";
    /// The record version is the lexicon version: a record replays only under
    /// the word list it was played with.
    const VERSION: u32 = LEXICON_VERSION;

    fn replay(seed: u64, moves: &[String]) -> Replayed {
        let s = replay(seed, moves);
        // `won` means seat A (the human) finished strictly ahead. Scores can be
        // negative and games can be drawn, so `score` is left empty and the
        // result screen reads both totals from its own replay.
        let won = s.end().is_some_and(|e| e.winner == Some(Seat::A));
        Replayed::new(state_hash(&s), won)
    }
}
