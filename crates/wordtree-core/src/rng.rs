//! Deterministic, seeded RNG for the bag: the same `ChaCha20` primitive every
//! shelf core uses (`cribbage-core/src/rng.rs`), copied rather than imported so
//! the game-isolation rule holds. Unlike that copy, nothing here can panic: the
//! bag is never larger than 80 tiles, and an empty range yields 0.

use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha20Rng;

/// Seeded deterministic RNG.
#[derive(Clone)]
pub(crate) struct DetRng {
    inner: ChaCha20Rng,
}

impl DetRng {
    /// Seed from an explicit `u64`.
    pub(crate) fn from_seed(seed: u64) -> Self {
        Self {
            inner: ChaCha20Rng::seed_from_u64(seed),
        }
    }

    /// The RNG for the reshuffle after the exchange that is move number
    /// `applied` (0-based, counting only moves the game accepted).
    pub(crate) fn for_exchange(seed: u64, applied: u32) -> Self {
        let key = (u64::from(applied) + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15);
        Self::from_seed(seed ^ key)
    }

    /// Uniform index in `0..len`, sampled as a fixed-width `u32` so the stream is
    /// the same on native and `wasm32`. `0` for an empty range.
    pub(crate) fn index(&mut self, len: usize) -> usize {
        let Ok(len) = u32::try_from(len) else {
            return 0;
        };
        if len == 0 {
            return 0;
        }
        self.inner.gen_range(0..len) as usize
    }

    /// In-place Fisher-Yates shuffle, top index down.
    pub(crate) fn shuffle<T>(&mut self, slice: &mut [T]) {
        for i in (1..slice.len()).rev() {
            let j = self.index(i + 1);
            slice.swap(i, j);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_seed_same_shuffle_different_seed_different() {
        let shuffled = |seed| {
            let mut v: Vec<u8> = (0..80).collect();
            DetRng::from_seed(seed).shuffle(&mut v);
            v
        };
        assert_eq!(shuffled(7), shuffled(7));
        assert_ne!(shuffled(7), shuffled(8));
        assert_ne!(shuffled(7), (0..80).collect::<Vec<u8>>());
    }

    #[test]
    fn an_empty_range_is_zero_not_a_panic() {
        assert_eq!(DetRng::from_seed(1).index(0), 0);
    }

    #[test]
    fn exchange_streams_differ_by_move_number() {
        let draw = |applied| DetRng::for_exchange(5, applied).index(1_000_000);
        assert_eq!(draw(3), draw(3));
        assert_ne!(draw(3), draw(4));
    }
}
