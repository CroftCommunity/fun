# wordtree-core: rules and determinism contract

The deterministic heart of WordTree, a crossword tile game. This document is the
source of truth for what the core implements; it grows one section per phase of
`plans/2026-12-27-plan-wordtree.md`. Sections not yet written are not yet rules.

## The dictionary

**What counts as a word.** Exactly the lines of `data/lexicon.txt`: 160,556 words,
lowercase `a-z`, 2 to 13 letters (`MIN_WORD_LEN`, `MAX_WORD_LEN`; the board is 13
squares across). Nothing else is a word, whatever its case. Source and filtering:
`games/wordtree/PROVENANCE.md` (ENABLE2K, public domain, ENABLE's own "Aggressive"
expurgation). Some familiar short words are absent because ENABLE2K predates them;
"qi" and "za" are pinned as non-words by a test so nobody is surprised later.

**The list is versioned.** A finished game replays against the list it was played
under, so the list is part of the record's meaning. `LEXICON_VERSION` and
`LEXICON_SHA256` are pinned together in `tests/lexicon.rs`; changing the file without
bumping the version, or the reverse, fails that test.

| Version | SHA-256 of `lexicon.txt` | What changed |
|---|---|---|
| 1 | `7edf5fd2fc210528b787a9da268c8d54c6eda0d89d94a83dad13e1a57e164476` | First list (Phase 1) |

**The shipped form is a DAWG.** The wasm embeds `data/lexicon.dawg`, not the text.
The DAWG is the minimal word graph for the list (Appel and Jacobson's encoding, see
`src/dawg.rs`): 116,521 edges, 466,088 bytes, built deterministically by
`dawg::build`. Three tests tie it to the text:

- `committed_dawg_is_a_fresh_build_of_the_lexicon`: the committed bytes equal a fresh
  build of `lexicon.txt`.
- `embedded_dawg_holds_exactly_the_lexicon`: walking the DAWG yields exactly the list,
  and lookup agrees with the list for every word and for a near miss of every word.
- `embedded_dawg_is_well_formed_and_its_size_is_pinned`: the bytes pass
  `Dawg::from_bytes` and their size is pinned under the 512 KiB budget.

To change the list: run `tools/build-wordtree-lexicon.mjs` (or edit its filtering),
bump `LEXICON_VERSION` and `LEXICON_SHA256` together, add a row above, then re-lock
the DAWG with
`cargo test --release -p wordtree-core --test dawg -- --ignored gen_dawg`.

**Lookups cannot panic.** Every read of the DAWG is bounds-checked and enumeration
stops at `MAX_WORD_LEN`, so malformed or cyclic bytes give wrong answers, never a
crash (a wasm panic aborts the module). The embedded bytes are proven well formed by
the tests rather than re-checked on every load.

## The tiles

**80 tiles:** 78 letter tiles and 2 **Acorns** (wildcards: an Acorn stands for any
letter and scores 0). Counts and values are derived from WordTree's own lexicon by
`tiles::derive` (rule in `src/tiles.rs`); `tiles::TILES` is its committed output and
`tests/tiles.rs` checks they are equal.

1. **Weight.** Each lexicon word of 2 to 8 letters adds `ilog2(count + 1) + 1` per
   occurrence of each of its letters, where `count` is its everyday frequency
   (`data/frequency.txt`, 0 if uncounted).
2. **Counts.** One tile per letter, then the other 52 shared in proportion to weight
   by largest remainder, ties to the earlier letter.
3. **Values.** `1 + round(log_√2(heaviest / weight))`, capped at 10.

| Letter | a | b | c | d | e | f | g | h | i | j | k | l | m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Tiles | 5 | 2 | 3 | 3 | 7 | 2 | 3 | 2 | 5 | 1 | 2 | 4 | 2 |
| Value | 2 | 6 | 4 | 4 | 1 | 7 | 5 | 5 | 2 | 10 | 7 | 3 | 5 |

| Letter | n | o | p | q | r | s | t | u | v | w | x | y | z |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Tiles | 4 | 4 | 3 | 1 | 5 | 5 | 4 | 3 | 2 | 2 | 1 | 2 | 1 |
| Value | 3 | 3 | 5 | 10 | 2 | 2 | 3 | 5 | 8 | 7 | 10 | 6 | 10 |

24 of the 78 letter tiles are vowels (a, e, i, o, u). The budget (80) is a draft
(plan O3); Phase 5 tunes it by self-play and then freezes it.

## The board

13 by 13 squares (`board::SIZE`), laid out in `data/board.txt` as a tree: crowns in
the canopy, Branches running up the limbs and out along the roots, the Seed in the
centre of the trunk. Mirror-symmetric left to right only. **A draft:** Phase 5 tunes it
by self-play and then freezes it, so the rules below are tested on purpose-built
boards, never the shipped one.

| Char | Square | Effect on a tile placed this turn |
|---|---|---|
| `.` | plain | none |
| `S` | Seed | none; the first play must cover it |
| `l` | Leaf | letter x2 |
| `b` | Blossom | letter x3 |
| `B` | Branch | word x2 |
| `C` | Crown | word x3 |

Draft counts: 4 Crowns, 12 Branches, 9 Blossoms, 16 Leaves, 1 Seed.

**Where the next tile may go** (`Board::next_squares`, the UI's glow): an empty,
unstaged square on a row or column that holds every tile staged so far this turn;
on an empty board, that line must also hold the Seed; none once seven are staged.
This keeps a play one line. Whether it connects and spells words is the play's
check below.

## A play

`play::evaluate` checks a play and scores it without changing the board. A play is
1 to 7 tiles (`RACK_SIZE`) on empty squares in one row or one column, with every
square between the first and last filled by a new or existing tile. The first play
covers the Seed; every later play has a new tile next to (not diagonal to) an
existing one.

**Words formed.** The longest run of tiles through the play along its line, if two
or more letters, then for each new tile in line order the run across it, if two or
more letters. A single tile reads across first. Every word formed must be in the
dictionary; at least one must exist.

**Scoring.** Per word: each tile's value (an Acorn's is 0), times the Leaf or
Blossom under it if the tile is new; the sum, times every Branch and Crown under the
word's new tiles. Premiums under earlier tiles count for nothing. The play scores
the sum of its words, plus **Full Bloom** (35, a draft Phase 5 sets by self-play)
when all seven rack tiles are played.

**One error, always the same one.** Checks run in a fixed order: empty, too many
tiles, off the board, occupied, the same square twice, not one line, a gap, missing
the Seed or not connected, no word, then the first word in reading order that is
not in the dictionary.
