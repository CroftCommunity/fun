//! Deterministic, headless rules engine for `WordTree`, a crossword tile game.
//!
//! See `RULES.md` for the rules and the determinism contract, and
//! `games/wordtree/PROVENANCE.md` for where the lexicon comes from.

#![warn(missing_docs)]

pub mod board;
pub mod dawg;
pub mod game;
pub mod hash;
pub mod notation;
pub mod outcome;
pub mod play;
mod rng;
pub mod tiles;
pub mod view;

/// Which word list a game was played under. Bumped whenever `data/lexicon.txt`
/// changes, so a record made under an earlier list can be told apart from a
/// tampered one (`tests/lexicon.rs` pins this together with [`LEXICON_SHA256`]).
pub const LEXICON_VERSION: u32 = 1;

/// SHA-256 of `data/lexicon.txt`, lowercase hex.
pub const LEXICON_SHA256: &str = "7edf5fd2fc210528b787a9da268c8d54c6eda0d89d94a83dad13e1a57e164476";

/// The shortest playable word.
pub const MIN_WORD_LEN: usize = 2;

/// The longest playable word: the board is 13 squares across.
pub const MAX_WORD_LEN: usize = 13;

/// Tiles in a full rack.
pub const RACK_SIZE: usize = 7;
