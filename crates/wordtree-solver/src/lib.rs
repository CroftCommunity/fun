//! `WordTree`'s engine. Its public functions take a [`wordtree_core::view::View`]
//! and nothing else: what one seat can see. `tests/honesty.rs` reads this
//! crate's source and fails if the full game state appears in it.

#![warn(missing_docs)]

pub mod movegen;

pub use movegen::{generate, Candidate};
pub mod engine;
pub mod leave;
pub mod tutor;
