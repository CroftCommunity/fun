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
2. **Counts.** The 78 letter tiles are shared in proportion to weight by largest
   remainder, ties to the earlier letter, with a floor of one: a letter whose share
   is under one tile gets exactly one and leaves the pool, and the rest is shared
   again until no pooled letter falls under one.
3. **Values.** `1 + round(log_√2(heaviest / weight))`, capped at 10.

| Letter | a | b | c | d | e | f | g | h | i | j | k | l | m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Tiles | 6 | 2 | 3 | 3 | 9 | 1 | 2 | 2 | 5 | 1 | 1 | 4 | 2 |
| Value | 2 | 6 | 4 | 4 | 1 | 7 | 5 | 5 | 2 | 10 | 7 | 3 | 5 |

| Letter | n | o | p | q | r | s | t | u | v | w | x | y | z |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Tiles | 5 | 5 | 2 | 1 | 6 | 6 | 4 | 3 | 1 | 1 | 1 | 1 | 1 |
| Value | 3 | 3 | 5 | 10 | 2 | 2 | 3 | 5 | 8 | 7 | 10 | 6 | 10 |

28 of the 78 letter tiles are vowels (a, e, i, o, u), matching the vowels' 36%
share of the weighted letters. Until Phase 5 every letter got one tile before the
rest was shared, which handed 21 consonants a free tile, left vowels at 24, and
doubled the share of jammed endgames; see the plan's Phase 5 record.

## The board

13 by 13 squares (`board::SIZE`), laid out in `data/board.txt` as a tree: crowns in
the canopy, Branches running up the limbs and out along the roots, the Seed in the
centre of the trunk. Mirror-symmetric left to right only. The rules below are
tested on purpose-built boards, never the shipped one, so the layout can change
without re-locking them.

| Char | Square | Effect on a tile placed this turn |
|---|---|---|
| `.` | plain | none |
| `S` | Seed | none; the first play must cover it |
| `l` | Leaf | letter x2 |
| `b` | Blossom | letter x3 |
| `B` | Branch | word x2 |
| `C` | Crown | word x3 |

Counts: 4 Crowns, 8 Branches, 9 Blossoms, 16 Leaves, 1 Seed.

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
the sum of its words, plus **Full Bloom** (35)
when all seven rack tiles are played.

**One error, always the same one.** Checks run in a fixed order: empty, too many
tiles, off the board, occupied, the same square twice, not one line, a gap, missing
the Seed or not connected, no word, then the first word in reading order that is
not in the dictionary.

## A game

Two seats, A and B. **In a record, A is always the human**; the seed decides who
opens. `GameState::new(seed)` lays out all 80 tiles (`a` to `z` by count, then the
Acorns), shuffles them with `ChaCha20` seeded by `seed` (Fisher-Yates, top index
down, indices sampled as `u32`), takes the opener from the same stream
(`index(2) == 0` means A), and deals seven to the opener then seven to the other
seat, each drawn off the **end** of the bag.

A turn is one move:

- **Play.** Every placed tile must come from the mover's rack (a placement marked as
  an Acorn uses an Acorn; a lettered tile never stands in for one). Then the play
  rules above decide legality and score. The rack refills to seven from the bag.
- **Exchange** (1 to 7 rack tiles). Only while the bag holds at least seven. The
  mover **draws replacements first**, then the returned tiles go into the bag, then
  the bag is reshuffled by an RNG seeded with `seed ^ ((applied + 1) *
  0x9E3779B97F4A7C15)`, where `applied` counts the moves accepted before this one.
  Keyed on accepted moves, not list position, so replay that skips a refused move
  still reshuffles identically.
- **Pass.** Always allowed.

A move that scores 0 (a pass, an exchange, or a 0-point play) is **scoreless**.

**The end.** A player who empties their rack with the bag empty has **gone out**.
After **six scoreless turns in a row** the game has **stalled**. Either way, each
player's score drops by the value of the tiles left in their rack (Acorns 0), and a
player who went out gains the other's. Higher final score wins; level is a draw. A
refused move changes nothing, and nothing is accepted after the end.

## Move codes

One spelling per move (`notation::encode` / `decode`); `decode` refuses every other.

| Move | Code | Example |
|---|---|---|
| Play | `r,c,d:letters` | `6,4,a:trEe` |
| Exchange | `x:tiles` | `x:aeq?` |
| Pass | `-` | `-` |

`r,c` is the first new tile, 0-based, no leading zeros; `d` is `a` (across) or `d`
(down). `letters` are the new tiles only, in line order: lowercase a lettered tile,
uppercase an Acorn standing as that letter. Squares already holding a tile are
stepped over, not written (`5,5,d:ae` plays `a` and `e` around an existing `r`). A
single tile takes the direction of the longer word it forms, across on a tie. An
exchange lists letters ascending, then one `?` per Acorn.

## The state hash

`hash::state_hash`: lowercase-hex SHA-256 over `b"wordtree\0"`, `HASH_FORMAT` (1)
and `LEXICON_VERSION` as `u32` LE, the seed as `u64` LE, then for each of the 169
squares row by row its square code and its tile byte (0 empty, else `1 + letter`,
plus 32 for an Acorn), then opener and seat to move (0 A, 1 B), moves applied
(`u32` LE), scoreless turns (`u8`), both scores (`i32` LE), the end (0 none, 1 A
went out, 2 B went out, 3 stalled), then A's rack, B's rack and the bag, each as a
`u32` LE length and one byte per tile (the letter, or 26 for an Acorn). The hash
covers what no player can see (bag order, the other rack), so a record binds the
whole game.

## What a seat sees

`View::for_seat` is all a player, or the engine, is given: its own rack, the other
rack's **size**, the bag's size, both scores, the board, and the **unseen** tiles
(the bag and the other rack together) as 27 counts, never their order or split. The
other rack is shown only once the game is over. A test builds two positions that
differ only in bag order and in the other rack, and checks the views are equal.

## The record

`outcome::WordTree` implements `pond_outcome::Game`: kind `"wordtree"`, version =
`LEXICON_VERSION` (a record replays under the word list it was played with), moves
are codes. Replay starts from `GameState::new(seed)` and skips any code the position
refuses. `won` means A finished strictly ahead; `score` is empty, since final scores
can be negative and games can be drawn.

## Frozen

**Frozen 2026-12-27 (plan Phase 5):** the board (`data/board.txt`), the tile table
(78 letter tiles by the rule above, 2 Acorns) and Full Bloom (35). Chosen by Expert
self-play against four criteria set for this game: under 5% of games end in a
stall, 20% to 50% of plays touch a word multiplier, Full Bloom happens at least
once in five games, and no premium square goes unused in more than 95% of games.
Measured over 1,000 games: 4.5% stalls, 48.5%, 1.47 Full Blooms a game, and the
least-used premium square in 35% of games.

The state hash covers the layout, and the golden replay corpus (`vectors/`) pins
whole games, so changing any of these re-locks the corpus, which is the point: a
record made on one board does not verify on another.

