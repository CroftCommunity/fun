//! The canonical state hash, the verifiable-outcome anchor.
//!
//! Lowercase-hex SHA-256 over a domain tag, the hash format and lexicon
//! versions, then every field of the position in a fixed order: integers
//! little-endian, lists length-prefixed, so the hash is byte-identical on native
//! and `wasm32`. The layout is hashed too, so a record names the board it was
//! played on.

use sha2::{Digest, Sha256};

use crate::board::SIZE;
use crate::game::{EndReason, GameState, RackTile, Seat};
use crate::LEXICON_VERSION;

/// Bumped when the encoding below changes.
pub const HASH_FORMAT: u32 = 1;

/// The lowercase-hex SHA-256 of `s`'s canonical encoding.
#[must_use]
pub fn state_hash(s: &GameState) -> String {
    let mut h = Sha256::new();
    h.update(b"wordtree\x00");
    h.update(HASH_FORMAT.to_le_bytes());
    h.update(LEXICON_VERSION.to_le_bytes());
    h.update(s.seed().to_le_bytes());
    let board = s.board();
    for r in 0..SIZE as u8 {
        for c in 0..SIZE as u8 {
            let cell = board
                .tile(r, c)
                .map_or(0, |t| 1 + t.letter() + if t.is_acorn() { 32 } else { 0 });
            h.update([board.layout().at(r, c).code(), cell]);
        }
    }
    h.update([seat_byte(s.opener()), seat_byte(s.to_move())]);
    h.update(s.applied().to_le_bytes());
    h.update([s.scoreless_turns()]);
    for score in s.scores() {
        h.update(score.to_le_bytes());
    }
    h.update([match s.end().map(|e| e.reason) {
        None => 0,
        Some(EndReason::WentOut(Seat::A)) => 1,
        Some(EndReason::WentOut(Seat::B)) => 2,
        Some(EndReason::Stalled) => 3,
    }]);
    tiles(&mut h, s.rack(Seat::A));
    tiles(&mut h, s.rack(Seat::B));
    tiles(&mut h, s.bag_tiles());
    hex::encode(h.finalize())
}

fn seat_byte(s: Seat) -> u8 {
    match s {
        Seat::A => 0,
        Seat::B => 1,
    }
}

fn tiles(h: &mut Sha256, ts: &[RackTile]) {
    h.update((ts.len() as u32).to_le_bytes());
    h.update(ts.iter().map(|t| t.code()).collect::<Vec<u8>>());
}
