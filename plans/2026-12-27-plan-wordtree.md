# WordTree: a crossword tile game vs the engine

**Status:** SHIPPED 2026-12-28 by PR #107: phases 0a to 9 and 11 done (the study, the lexicon, the
core, the engine, the mutation audit, the binding, `/wordtree/`, its guide, the docs). **Owed:**
Phase 10, the device pass (no phone in this session), and the usage receiver's converge
(croft-stack#91). Passes 1 to 3 in the Review Log; the owner took every default in O1 to O6.

**Owner ask (2026-12-27):** "build a scrabble clone but once all branding and IP has to be
distinct, let's call it WordTree", studying two references, then "build it to match the fun
game standards".

## Problem Statement

The shelf has no word-building board game. The genre (players draw letter tiles, lay words
crossword-style on a grid of score multipliers, highest total wins) is one of the most played
board-game shapes there is, and it fits the shelf's strengths: rules are a pure function of
the board, a word's legality is a dictionary lookup, and a finished game replays from
`(seed, moves)`.

Two things make this more than "another versus game":

1. **The IP line is the product requirement.** The owner asked for a clone whose branding and
   IP are distinct. The genre's best-known product is a registered trademark (Eliot's site
   carries the notice "SCRABBLE® is a registered trademark", owned by Hasbro in North America
   and Mattel/J.W. Spear elsewhere). The one well-documented dispute in this genre, Hasbro v.
   the makers of Scrabulous (2008), ended with the suit withdrawn after the game was reworked as
   Lexulous with **a rearranged multiplier layout, different tile values, and an 8-tile rack**
   (Wikipedia, NPR; see Sources). No court ruled on what was protectable in that case, so the
   lesson is practical, not legal: **copy the genre's mechanics, never its board, its numbers,
   its name, its look, or its dictionary.** This plan derives every number from our own data
   so that "ours" is checkable, not asserted.
2. **It is the shelf's second hidden-information game.** Each player's rack is private and the
   bag order is unknown. Cribbage (`plans/2026-08-29-plan-cribbage-vs-engine.md`) established
   that such a game does **not** implement `adversary_core::Adversary` (whose crate header says
   it is for "perfect-information, deterministic, turn-based, zero-sum" games) and instead
   ships a per-seat `View`, a solver that can only see a `View`, a binding with no state export,
   and a peek rig. WordTree inherits that block (`docs/BUILDING-GAMES.md` §10, "Variation:
   hidden information") rather than inventing a new one.

## Phase 0a: the study (done 2026-12-27)

### The two references

| | Eliot | WordSmith |
|---|---|---|
| What | Desktop crossword-tile game, five modes (Free game, Duplicate, Training, Arbitration, Topping) | Python/Pygame game vs one computer opponent, two modes (Training with a Hint button; Challenge) |
| Licence | GPL-2.0-or-later (site and repo `ipkiss42/eliot`) | Page footer: CC BY-NC-SA 3.0; the site calls it "open-source", but NC is not an OSI licence |
| Board / tiles | Not stated on any page; dictionaries ship a per-language "letters file" (letter, points, count, vowel/consonant flags) | Not stated; "The rules are the same as Scrabble" |
| Dictionary | Compiled `.dawg` per language, built from a word list plus a letters file; word-list licences deferred to each source | "Scrabble Official Dictionary" in a plain text file, swappable |
| AI | "configurable artificial intelligence"; best-move search "almost instantaneous"; method not documented on the site | Enumerates "slots", permutes tiles into them, hash-lookup per word, gives up after 15 s; holds blanks and Q/Z/X/J back (a leave heuristic); one difficulty; the author's unfinished idea was to weaken it by restricting it to common words |

**What we take from them:** the shape of the problem and the published algorithm ideas. Eliot
confirms that a DAWG-backed dictionary with a separate letters file is the workable data split.
WordSmith confirms three design facts: illegal moves should cost nothing (the tiles go back to
the rack), the engine's main weakness without a leave heuristic is spending its best tiles too
early, and **vocabulary restriction is a natural difficulty knob**.

**What we must not take:** code or data from either. Eliot is GPL (reusing its code would make
WordTree's code GPL); WordSmith is non-commercial share-alike and ships a proprietary
dictionary. This is a clean-room build from the papers below. No file from either project is
fetched into the repo.

### How the engine is built (the literature)

- **Appel and Jacobson, "The World's Fastest Scrabble Program", CACM 31(5), May 1988.** A
  backtracking move generator over a **DAWG** (directed acyclic word graph: a dictionary trie
  with identical suffixes merged, so a whole word list fits in memory). It works outward from
  **anchors** (empty squares next to existing tiles) and prunes with **cross-checks** (for each
  empty square, the set of letters that would form a valid perpendicular word there).
- **Gordon, "A Faster Scrabble Move Generation Algorithm", Software: Practice and Experience
  24(2), 1994.** Replaces the DAWG with a **GADDAG**, which stores each word from every
  possible "hook" letter backwards then forwards, removing the unconstrained prefix generation
  Appel and Jacobson named as their main inefficiency. Secondary sources (Wikipedia's GADDAG and
  Maven articles, corroboration only) put it at about twice as fast for about five times the
  memory.

The trade-off matters here because the dictionary ships inside a wasm module a phone downloads.
**Decision: DAWG first** (smaller download), measure move generation per turn in wasm, and
build the GADDAG only if the measured engine turn misses its budget (Phase 4).

## Approach (the user story)

Ana opens `/wordtree/`. She sees a 13 by 13 grove-themed board, her seven tiles, and the
engine's seat ("The Gardener"). She taps a tile, taps a square, repeats; the board shows a live
score preview and red-underlines any word that isn't in the dictionary. Play is enabled only
when the core says the placement is legal. The Gardener thinks for a beat and plays; its new
tiles carry a ring. When the bag runs dry and someone goes out, the result screen leads with the
verified record, and a `?r=` link lets her friend replay the whole game and re-check every word.

## Reasoning

### What makes WordTree ours (the IP decisions)

Every row below is a deliberate difference, and every number is produced by a committed tool
from our own inputs, so a test can pin it and a reader can regenerate it.

| Element | WordTree | How it is made ours |
|---|---|---|
| Name and identity | **WordTree**; tree/grove theme throughout | Own name; own tokens appended to the shared `tokens.css`. See O1: an iPad daily puzzle already uses the name |
| Board | **13 by 13** (O2), mirror-symmetric left to right only, laid out as a tree | Original layout, authored in `crates/wordtree-core/data/board.txt`, tuned by self-play and frozen in Phase 5 |
| Multiplier names | **Leaf** (letter x2), **Blossom** (letter x3), **Branch** (word x2), **Crown** (word x3), **Seed** (start square, no multiplier) | Own vocabulary; squares carry text labels, never colour alone |
| Tile counts and values | Derived from **letter frequency in our lexicon** | `tools/wordtree-tiles.mjs` computes counts and values; a golden test pins the output |
| Wildcard | **Acorn** (blank), 0 points | Own name |
| All-tiles bonus | **Full Bloom**, value set by self-play | Not copied from any product |
| Dictionary | **ENABLE** (public domain), filtered | See below |

**Board motif (draft, tuned in Phase 2).** The Seed sits at the centre. Branch squares run up
and out along two diagonals from the trunk like limbs; Blossoms sit at the limb tips; Crowns sit
in the canopy row and the corners of the canopy; Leaves scatter through the canopy; a few
Branches form roots below the trunk. Left-right symmetry only (the familiar board is symmetric
under all eight rotations and reflections), so the WordTree board reads as a tree at a glance and
cannot be mistaken for anything else. The exact cells are a Phase 5 output, chosen against two
targets measured by engine self-play: mean points per turn, and how often the best play touches a
word multiplier.

**Tiles from data.** For each letter, count its occurrences across lexicon words of playable
length (2 to 8, weighted by a word-frequency list so rare words do not dominate). Tile counts are
that share of the total tile budget (O3): every letter gets 1, the rest of the budget is shared
by the largest-remainder method, ties broken by alphabetical order, so the counts always sum to
the budget exactly. Values are inverse-frequency tiers on a 1 to 10 scale. Two Acorns. The tool's inputs are the committed lexicon and the frequency list, so
the output is byte-identical on rerun. This makes the numbers provably ours and also tuned to the
dictionary we actually ship, which a borrowed table would not be.

### The dictionary

- **ENABLE** (Enhanced North American Benchmark LExicon), compiled by Alan Beale. Its README
  (fetched from Debian's `scowl` source, `r/enable/README`, 2026-12-27) says the word list "is
  placed in the Public Domain for anyone to use as they see fit" and that the updated edition
  "has 173,528" words. Full provenance, pins and checks: `games/wordtree/PROVENANCE.md`.
- **Filtering (O4, decided: removed for everyone).** ENABLE's own supplement ships expurgation
  lists at three levels; WordTree uses level 2, "Aggressive", which its author says "is most
  likely to be appropriate for use in situations involving children". Same public-domain source,
  so no second licence to clear. 378 words go.
- **Frequency ordering** reuses Wyrdle's already-vetted source, hermitdave/FrequencyWords
  (`en_50k.txt`, MIT, recorded in `games/wyrdle/PROVENANCE.md`), for tile derivation and for the
  vocabulary difficulty knob.
- **The lexicon is part of the record, enforced game-side.** If the dictionary changes, an old
  game's words could become illegal and its replay would fail. `pond_outcome::Verification` is
  only `{ok, expected, actual}` and `Record` has no digest field, so a shared-code route would
  touch every game. Instead: WordTree's `Game::VERSION` is bumped on every lexicon change, a Rust
  test pairs the lexicon's SHA-256 with that version (change one without the other and it goes
  red), and WordTree's verify screen reads the envelope version first and says "recorded under an
  earlier dictionary" rather than "does not verify". Wyrdle has the same exposure (it replays a
  non-word as a no-op, `crates/wyrdle-core/src/game.rs:168-176`) and has never had to face it
  because its lists have not changed; noted in `TODO/wordtree.md` as a shelf follow-up.
- **Measured (Phase 0b).** 160,556 words after filtering and the 2 to 13 length cut; 1,541,887
  bytes as text, 415 KB gzipped. A minimal DAWG has 49,464 nodes and 116,521 edges, about 466 KB
  at 4 bytes per edge before compression. The wasm embeds the DAWG, not the text.

### Rules as code (the core decides)

- Two players, seats A (opens) and B. Seven-tile racks (O5). The bag is shuffled once from the
  seed with the shelf's integer RNG; draws come off its end.
- **A move** is one of: `Play(placements)`, `Exchange(tiles)` (only while the bag holds at least a
  rack's worth), `Pass`. Placements are in one row or column, contiguous with existing tiles, form
  only dictionary words, and the first play covers the Seed. Illegal placements are rejected by
  the core and cost nothing (the WordSmith rule; there is no challenge phase because the core is
  the referee).
- **Exchange determinism.** The player draws replacements first, then the returned tiles go back
  into the bag, then the bag is reshuffled with an RNG keyed on `(seed, number of applied
  moves)`. Keyed on *applied* moves, not the raw list index, so a refused move skipped during
  replay cannot shift every later draw.
- **Refused moves on replay are no-ops** (cribbage's `outcome.rs` and Wyrdle's `replay` do the
  same): the hash then diverges from the honest game and verification fails.
- **Scoring.** Letter multipliers apply to newly placed tiles only, word multipliers multiply the
  whole word, every word formed scores, Full Bloom is added when all seven rack tiles are played.
- **The end.** The game ends when the bag is empty and one player has played out, or after six
  consecutive scoreless turns. Unplayed tiles are subtracted from their holder; a player who went
  out adds the opponent's remainder. These are the genre's common rules; noted so a reviewer can
  check each is pinned by a golden vector.
- **Move code, canonical.** A play is variable-length, so it cannot pack into one integer the way
  checkers' jump chain does; `pond_outcome::Game::Move` only needs `Serialize + DeserializeOwned
  + Clone`, so a `String` works. One spelling per move, and the parser refuses any other:
  - Play: `r,c,d:letters`. `r,c` are 0-based, the first *newly placed* tile; `d` is `a` (across)
    or `d` (down); `letters` are only the newly placed tiles, in line order, lowercase `a-z` for
    a lettered tile and uppercase for an Acorn standing as that letter. A single-tile play takes
    the direction of the longer word it forms, across on a tie.
  - Exchange: `x:` then the returned tiles sorted, `?` for an Acorn, sorted last.
  - Pass: `-`.
  The `?r=` share is deflated, which keeps a 25-turn game a portable URL.
- **Outcome mapping.** The human is always seat A in the record; the seed decides who opens.
  `Replayed.won` is "A finished strictly ahead". `score` is `None`: final scores can go negative
  and `Replayed.score` is `u64`, so the result screen derives both totals and the draw label from
  its own replay, as Drop 4 derives a draw from the live result code.

### The opponent: strength from equity, honesty from the View

- **View.** `View::for_seat` holds the board, own rack, both scores, bag count, and the **unseen
  multiset** (bag plus opponent's rack, as letter counts, never as an order). The solver's public
  surface takes only a `View`; a test reads the solver's source and fails if `GameState` appears
  outside `#[cfg(test)]` (cribbage's pin, reused as a pattern).
- **Generation is exhaustive.** Anchors plus cross-checks over the DAWG lists every legal play. So
  "this is the highest-scoring play available" is a fact, and the tutor's `exact` can honestly be
  true for **score**. It is never true for **value**, because value depends on the unseen tiles.
- **Equity = score + leave value.** The leave value scores the tiles kept (WordSmith's finding:
  holding Acorns and high-value letters until they pay). v1 leave table is built at build time from
  engine self-play and committed with byte-identical regeneration, like cribbage's crib table.
- **Difficulty** has two knobs, neither of them the LLM: **vocabulary** (Easy knows only words in
  the frequency top N, the idea WordSmith's author described and never shipped) and **pick rank**
  (noise over ranked equities; cribbage pins that its RNG is untouched when sloppiness is zero,
  `crates/cribbage-solver/src/live.rs:98`, and Expert is the zero-sloppiness level here too).
  Expert plays top equity from the full lexicon.
- **Budget.** Search is bounded by a node budget, never a clock (`adversary_solver::NodeBudget` is
  the shelf rule), so the engine's choice is identical on every machine.
- **Endgame is perfect information.** Once the bag is empty, the unseen multiset *is* the
  opponent's rack. An exact endgame search is a named follow-up, not v1.
- **Peek rig.** A test-only engine handed the full state (bag order and the other rack) must beat
  the honest Expert by a measurable margin. The margin will be smaller than cribbage's 81% because
  knowing a rack matters less here; Phase 5 measures it and pins a floor below the measurement.

### Reuse decision: extract nothing yet

Cribbage's plan said a second hidden-information game "would be the time to extract what is
shared". What would actually be shared is small: the source-pin test, the no-state-export leak
test, and the peek rig's shape. The View types, engines and rigs have nothing in common. Decision:
**copy the three test patterns, extract nothing**, and record the duplication in `TODO/wordtree.md`
so a third hidden-information game makes the call with three examples in hand.

### Alternatives considered and rejected

- **15 by 15 board.** Distinctness is easier at 13 (no layout of the familiar size to resemble),
  and 13 cells across fit the shelf's stage with larger tap targets than 15. Cell size comes
  from the stage, never the viewport (§4b); Phase 8 adds WordTree's row to
  `tests/play-surface.spec.ts`.
- **GADDAG first.** Faster, about five times larger; size is the binding constraint on the web.
- **Building the DAWG in the browser at load.** Puts minimization on every page load and makes
  load time device-dependent; build it once at build time and embed bytes, with a golden digest.
- **Daily solo mode in v1.** A shared daily bag played solo for best score fits the shelf well
  (Eliot's Training and Topping modes are this shape), but it is a second product. Filed as a
  follow-up (O6).
- **LLM opponent.** As with cribbage, deferred to a follow-on trial with the engine as baseline.

## Verified Assumptions

| Assumption | Checked how | Result |
|---|---|---|
| ENABLE is public domain | Its README and README.1ST, read from the pinned archive | Holds ("placed in the Public Domain") |
| The ENABLE we read is ENABLE | MD5 of WORD.LST vs ENABLE's own CHECKSUM.DOC; word count vs README | Both match (`b1755188…`, 173,528) |
| The expurgation lists carry no second licence | Same supplement archive, same authors | Holds |
| The lexicon builder is right | Independent Python implementation of the same steps | Same 160,556 words, same SHA-256 |
| Both references are unsafe to copy from | Eliot home page + repo; WordSmith download page footer | GPL-2.0+; CC BY-NC-SA 3.0 |
| `Game::Move` takes a string | `crates/pond-outcome/src/lib.rs:20` | `Serialize + DeserializeOwned + Clone` |
| Verify cannot report a distinct failure kind | `crates/pond-outcome/src/lib.rs:108-119` | Only `{ok, expected, actual}`; hence the game-side version check |
| Hidden-information games do not implement `Adversary` | `crates/adversary-core/src/lib.rs` header; `BUILDING-GAMES.md` §10 | Holds; cribbage is the precedent |
| Cribbage shipped no LLM opponent | cribbage plan, "LLM as the player" | Deferred to a follow-on trial |
| Frequency list is already licence-vetted | `games/wyrdle/PROVENANCE.md` | hermitdave/FrequencyWords, MIT |
| xbuild can carry a full game's move list | `crates/xbuild/src/lib.rs`: `IN_CAP` is 256 bytes | **No**; WordTree adds its own cap, as chess did (`CHESS_IN_CAP`) |
| "WordTree" is free as a name | App Store search | **No**: an iPad app "WordTree - A Daily Word Puzzle" exists. Owner kept the name (O1). Trademark registers not searched |
| DAWG fits a phone download | Measured, Phase 0b | About 466 KB raw; Phase 1 pins a ceiling |

## Shared files this plan touches

A game touches shared files only at its wiring points (`BUILDING-GAMES.md` §1). Named here so
none is a surprise in review:

- **Workspace:** root `Cargo.toml` (members, `workspace.dependencies`), `Cargo.lock`.
- **Cross-build:** `crates/xbuild` (`Cargo.toml`, `src/lib.rs` with a WordTree input cap,
  `check.mjs`, `run.sh` vector directories).
- **Build:** `tools/build-wasm.sh` (`-p` list), `build.mjs` (module list).
- **Shelf registries:** `src/registry.ts`, `src/how-to-registry.ts`, `src/music.ts`,
  `src/beats.ts`, `src/usage/registry.ts`, `tally-registry.json`; the receiver's copy in
  croft-stack `tally/deploy/registries/fun.json` first.
- **Theme:** `tokens.css` (append-only WordTree tokens), `tests/tokens.test.ts`.
- **Shared tests and tools:** `tests/shelf.test.ts`, `tests/usage-registry.test.ts`,
  `tests/usage-play.spec.ts`, `tests/play-surface.spec.ts`, `tools/guide-shots.mjs`,
  `tools/mock-snaps.mjs`.
- **Docs:** `docs/BUILDING-GAMES.md` §10 and the checklists, `CHANGELOG.md`, `TODO/wordtree.md`.

## Phases

Each phase is TDD (red first), commits green, and names its verification. Rust phases end with
`npm run test:rust`; UI phases with `npm run gate`. Tests that enumerate a large space (the
DAWG-equals-list check, the brute-force generator comparison, self-play) are marked
`#[cfg_attr(debug_assertions, ignore = "…")]` so the debug-build mutation audit stays affordable,
and each has a small debug-run sibling so the audit still sees that code.

### Part A: the core

**Phase 0b: Measure and source. DONE 2026-12-27.** `tools/build-wordtree-lexicon.mjs` and
`games/wordtree/PROVENANCE.md`. Measurements are in "The dictionary" above.

**Phase 1: `wordtree-core`, dictionary. DONE 2026-12-27.** Red first: a test that `data/lexicon.txt` exists, is
sorted, unique, `a-z`, lengths 2 to 13, 160,556 words, SHA-256 pinned and paired with
`Game::VERSION`. Then run the builder to commit the file. Then the DAWG, in Rust: `dawg::build`
over the list, a committed `data/lexicon.dawg` with a regeneration test (fresh build equals the
committed bytes), a test that enumerating the DAWG yields exactly `lexicon.txt`, `contains`, and a
size ceiling test. The wasm embeds only the DAWG bytes. Also `crates/wordtree-core/RULES.md`.

**Phase 2: `wordtree-core`, board, tiles, scoring. DONE 2026-12-27.** Rules tested on **test boards** built with a
`from_rows` helper, so tuning the production layout later re-locks nothing here.
`tools/wordtree-tiles.mjs` (largest remainder, pinned output), placement legality, cross-word
formation, every multiplier, Full Bloom. Edge cases: a word through two word multipliers, an Acorn
on a letter multiplier, a single tile forming two words. Plus the **staging API** the UI needs to
glow legal squares: given the tiles already staged this turn, which squares can take the next one.
The core decides; the UI never infers the line or contiguity.

**Phase 3: `wordtree-core`, game, View, record. DONE 2026-12-27.** Bag, draws, exchange order and reshuffle, end
rules, final adjustments, `state_hash` (integers little-endian, no floats), `View::for_seat`, the
canonical move-code parser (refuses every non-canonical spelling), `pond_outcome::Game` with
refused moves as no-ops. Unit-level replay tests only; the golden corpus waits for the frozen board.

### Part B: the engine

**Phase 4: `wordtree-solver`, move generation. DONE 2026-12-27.** Anchors and cross-checks over the DAWG, taking only
a `View`. Correctness: on random positions, the generator's set equals a brute-force enumerator's.
Measure plays/sec native and wasm; decide on GADDAG here.

**Phase 5: equity, difficulty, tutor, rigs, freeze. DONE 2026-12-27.** Leave table (build-time, committed),
vocabulary and rank knobs, `tutor::assess` with `exact` bound to score only, source-pin test, peek
rig, self-play by level. Then tune the production board and tile budget against Phase 2's targets
and **freeze them**. Only now record the golden replay corpus in
`crates/wordtree-core/vectors/`, with a tampered-list vector, and enrol it in `crates/xbuild` so
native == wasm is checked. The leave table is regenerated against the frozen board in the same
commit.

**Phase 6: mutation audit. DONE 2026-12-28.** `cargo mutants --in-place` on core and solver (commit first); triage
every survivor as equivalent or a real gap, recorded here.

### Part C: ship it

**Phase 7: `wordtree-wasm` + typed wrapper. DONE 2026-12-28.** Raw C-ABI + serde-JSON, never panics, `view_json` only
(leak test: no engine tile in it), `staging_json` for the glow, `preview_json` for live scoring and
word underlines, `live_move`, `tutor_json`.

**Phase 8: playable `/wordtree/`. DONE 2026-12-28.** Game frame spec (§4c) with registry `pitch` and a `setup`
factory; the board-top stability spec (`tests/helpers/board-top.ts`) written and run red first.
Tap tile then tap square, keyboard entry with a direction toggle, live preview, engine seat with a
thinking beat and a ring on its tiles, `snapshot()`/`resume()`, result screen with verify (and the
"earlier dictionary" message) and `?r=` share, tutor panel off by default. Standard settings: hints
on gives a Hint verb (the engine's best play), and using Hint or the tutor sets declared
assistance; hints off gives "I'm stuck", which ends the game and reports it. Usage counts: the
three `feature_wordtree_*` names go to croft-stack's receiver list first, then
`npm run usage:list`, `services.play` `began`/`resumed`/`ended`, and a row in
`tests/usage-play.spec.ts`. Wiring test through the entry point; axe clean in both themes.

**Phase 9: how to play + guide shots** (DONE 2026-12-28), then **Phase 10: device pass** (OWED: see its record), then **Phase 11: docs,
CHANGELOG, `BUILDING-GAMES.md` §10 gains the second hidden-information example, gate, land.**

## Decisions (owner, 2026-12-27: "go with the defaults")

- **O1. Name: WordTree**, kept despite the App Store app of that name. Trademark registers not
  searched; worth a check before any promotion.
- **O2. Board: 13 by 13.**
- **O3. Tile budget: about 80**, tuned in Phase 5.
- **O4. Offensive words: removed for everyone** (ENABLE's Aggressive level).
- **O5. Rack: 7 tiles.**
- **O6. Daily solo mode: follow-up**, filed in `TODO/wordtree.md`.

## Sources

- Eliot: https://ipkiss42.github.io/eliot/en/ and https://github.com/ipkiss42/eliot
- WordSmith: https://www.scotthyoung.com/blog/wordsmith-download/ and
  https://www.scotthyoung.com/blog/2013/02/21/wordsmith/
- Appel and Jacobson 1988: https://cacm.acm.org/?p=10958
- Gordon 1994: DOI 10.1002/spe.4380240205
- ENABLE README: https://sources.debian.org/src/scowl/5-4/r/enable/README
- ENABLE2K and its supplement, as SCOWL mirrors them: https://github.com/en-wl/wordlist, commit
  `cbd0e208d5ac3786e221166f95e805efaeb2316f`, `other/enable2k.zip` and `other/supp2k.zip`
- Lexulous changes after the Hasbro suit: https://en.wikipedia.org/wiki/Lexulous and
  https://www.npr.org/2009/01/14/99338221/word-score-scrabulous-returns-as-lexulous
- Name collision: https://apps.apple.com/us/app/id6446817670

## Review Log

### Pass 1: Gap analysis, 2026-12-27

- Checked the plan against the Tier-1 and hidden-information checklists in `BUILDING-GAMES.md`.
  Added: the lexicon digest (a gap no prior game had, because none validated moves against a word
  list); xbuild enrolment named explicitly in Phase 3; the usage-count names in Phase 8; the guide
  shots phase.
- Removed a hand-drawn 13 by 13 layout from the draft: it had not been measured against anything,
  and a fixed grid in a plan invites building it as is. The motif and the two tuning targets
  replace it.

### Pass 2: Independent review, 2026-12-27

A fresh agent read the plan against `BUILDING-GAMES.md`, CLAUDE.md, the cribbage plan and crates,
Wyrdle, `pond-outcome` and `xbuild`. Each finding below was checked against the cited source
before acting on it.

- **Wrong:** the lexicon digest could not ride in the record or be reported by `verify` without
  shared code (`Verification` is `{ok, expected, actual}`). Replaced by a game-side
  `VERSION`-paired digest and a version check on the verify screen.
- **Wrong:** "Wyrdle never needed this". It has the same exposure; noted as a shelf follow-up.
- **Wrong:** the cribbage RNG pin is "untouched when sloppiness is zero", not "at the top level".
- **Omitted:** §4b (a cell size had been reasoned from a viewport), the staging API behind the
  legal-square glow, standard settings and what counts as assistance, the full usage wiring,
  `RULES.md`, the frame's `pitch`/`setup` and board-top spec, the mutation audit's debug cost.
  All now in the phases.
- **Risks fixed in the design:** a canonical move code with a refusing parser; refused moves as
  no-ops; exchange RNG keyed on applied moves, draw-then-return order pinned; the outcome mapping
  (no draw and no negative score in `Replayed`); remainder handling in tile derivation.
- **Ordering:** golden vectors were to be locked before the board was tuned, which would re-lock
  them. Rules now test on `from_rows` boards; the replay corpus is recorded after the Phase 5
  freeze.
- **Shared files:** listed in their own section, including xbuild's 256-byte input cap.

### Pass 3: Quality gates, 2026-12-27

- Every phase names its red test first and its verification command; the two data artifacts
  (`lexicon.txt`, the tile table) each arrive behind a failing test, never ahead of one.
- Determinism checks named: no floats on the hashed path, RNG keyed on applied moves, the
  engine bounded by a node budget, the golden corpus enrolled in xbuild after the freeze.
- Honesty checks named: `exact` bound to score only, the source-pin and no-state-export tests,
  the peek rig, the dictionary-version message.
- `npm run lint` and the doc-adjacent unit tests (`no-eggplant`, `gate-reachability`,
  `stale-shots`) pass with the Phase 0b files in place.

### Phase 0b execution, 2026-12-27

- Debian's `scowl` source packages carry ENABLE's documents but not `WORD.LST`; SCOWL's own
  `r/README` names the `en-wl/wordlist` mirror at `cbd0e208`, which holds both archives.
- The offensive-word list question resolved inside ENABLE itself (its supplement's
  `expurgat.doc` and three obfuscated lists), so no second source or licence was needed.
- The builder was checked three ways: two runs byte-identical, a network run identical to the
  local one, and an independent Python implementation agreeing on count and SHA-256.
- `lexicon.txt` is not committed yet: it is data, and Phase 1 opens with the failing test it must
  satisfy.

### Phase 1 execution, 2026-12-27

- **Red, then data.** `tests/lexicon.rs` failed on the missing file before the builder ran;
  the committed `lexicon.txt` is the builder's network output, identical to Phase 0b's.
- **The DAWG matches an independent count.** `dawg::build` produces 116,521 edges (466,088
  bytes with the header), the same edge count Phase 0b's separate Python minimiser measured.
  The whole-lexicon build takes 0.11 s in release.
- **The tests were seen to fail.** Flipping one bit of the committed DAWG turned both
  whole-lexicon tests red, with the first differing word index and "stale: run the gen_dawg
  generator". The first version of the enumeration assertion dumped 1.9 MB of word list on
  failure; it now reports the first difference.
- **A fact the plan had wrong by omission.** ENABLE2K predates "qi" and "za" (checked against
  the list), so WordTree does not have them. WordSmith's study found QI its single most useful
  word; Phase 5's self-play tuning will see the board without it. Pinned as non-words by a test.
- **Hardening beyond the plan.** `build` refuses words longer than 13 letters, so enumeration can
  stop at `MAX_WORD_LEN`; a unit test shows a self-referencing edge cannot loop it, and another
  feeds unvalidated garbage to every lookup without a panic.
- **Clippy.** Pedantic reads the brand name as an identifier; Rust doc comments write it in
  backticks rather than adding a shared `clippy.toml`.
- `npm run test:rust` (whole workspace, pinned 1.97.1) passes; the crate also builds for
  `wasm32-unknown-unknown`.

### Phase 2 execution, 2026-12-27

- **Tiles derived in Rust, not a Node tool (a change from the plan).** A regeneration test
  compares the committed `tiles::TILES` with a fresh `tiles::derive` on every gate run, which a
  Node tool off the gate could not do. That needed `data/frequency.txt` committed (32,205 lines,
  417 KB), which Phase 5's Easy vocabulary needs anyway. Its MIT notice is committed beside it.
- **The weighting barely matters.** Frequency weighting moves letter shares by under a point
  (S from 9.3% to 8.6%). Kept because it is principled and costs nothing more.
- **Values in steps of √2, not 2.** Base-2 tiers topped out at 7, too little for a letter used
  0.2% of the time. The table (E 7 tiles worth 1; J, Q, X, Z one tile worth 10) agreed with an
  independent Python calculation.
- **Draft values to tune in Phase 5:** the board layout (4 Crowns, 12 Branches, 9 Blossoms,
  16 Leaves), the 80-tile budget, and Full Bloom at 35.
- **Tests seen to bite.** Hand-applied mutations (a premium counted under an old tile, an Acorn
  scored at face value, the gap check removed) each turned the scoring tests red.
- **A slip, recorded.** A cross-check script comparing the RULES.md tile table to the source was
  run on a line before `git commit` rather than gating it, and reported a mismatch while the
  commit went ahead. The script was wrong (its pattern also matched a placeholder inside
  `derive`); scoped to the literal, all 26 entries match. Every check before a commit is gated
  with `&&` from here on.
- `Board::set` was written and removed: nothing calls it until Phase 3 applies plays.

### Phase 3 execution, 2026-12-27

- **The shipped layout is parsed at compile time.** `Layout::parse` is a `const fn`, and the
  embedded `board.txt` goes through it in a `const`, so a malformed layout fails the build and
  `GameState::new` cannot fail. One parser serves both the shipped layout and test layouts.
- **The RNG cannot panic.** Copied from cribbage's (the isolation rule), minus its `assert!` and
  `expect`: an empty range yields 0, and the bag never exceeds 80 tiles.
- **Canonical codes by construction.** `decode` parses strictly, then re-encodes and refuses any
  code that does not come back identical. That one check covers leading zeros, unsorted
  exchanges and a single tile written in the wrong direction.
- **A gap the tests did not cover, found before committing.** Nothing checked that the hash
  covers what players cannot see. Added a test that bag order, the other rack, and where a tile
  sits each change the hash.
- **Tests seen to bite.** Six hand-applied mutations each turned the suite red: returning
  exchanged tiles before drawing, a reshuffle that ignores the move count, going out without
  collecting the other rack, a view that shows the other rack mid-game, a non-canonical code
  accepted, and the bag left out of the hash.
- **A test of mine was wrong, not the code.** The tile-conservation test first ran eight rounds
  of exchanges, and the eighth was refused because six scoreless turns had already ended the
  game, as the rules say.
- **Deferred, as planned:** the golden replay corpus and its xbuild enrolment wait for the
  Phase 5 board freeze. Until then replay is covered by unit tests only.

### Phase 4 execution, 2026-12-27

- **`wordtree-solver::generate(&View)`**: Appel and Jacobson's anchors, cross-checks and
  left-part/extend-right over the core's DAWG, rows directly and columns on the transposed grid.
  Each play found is scored by the core's `evaluate` and named by its canonical code, so the engine
  cannot disagree with the referee about a score, and a single tile found in both passes appears
  once.
- **Checked against brute force.** A reference enumerator sharing no code with the generator (every
  ordering of every rack subset, each Acorn as each letter, written as a code at every square and
  kept when the core's `decode` and `evaluate` accept it) agrees exactly on 48 positions from greedy
  self-play: 3,599 plays compared on five-tile racks, plus three games' positions with an Acorn. A
  non-vacuity floor (30 positions, 24 with tiles down, 3,000 plays) keeps the comparison honest.
  My first floor, 5,000 plays, was a guess and failed against the measured 3,599.
- **Tests seen to bite.** Four hand-applied mutations (no left parts from the rack, no down pass,
  no Acorn while extending right, no word recorded at the board's edge) each turned the brute-force
  comparisons red. Dropping the cross-checks would not: `evaluate` filters the illegal plays it lets
  through, so that bug costs time, not correctness. Recorded so the mutation audit does not chase it.
- **Honesty, source-pinned.** `tests/honesty.rs` reads the solver's `src/` and fails if it names
  `GameState`, `bag_tiles`, `from_fixture` or `outcome::replay`.
- **Measured, and the GADDAG decision.** Greedy self-play, 20 games, 503 turns: 0.83 ms a turn
  native, 1.11 ms in wasm under Node 22 (same 503 turns in both, an early native == wasm signal).
  Over 200 games (5,086 turns) the worst single turn was 40.5 ms native, on a rack holding both
  Acorns, which happened on 9 turns. **Decision: keep the DAWG.** A GADDAG's roughly fivefold memory
  buys nothing at these times. A scratch module with the core, the solver and the DAWG is 588 KB of
  wasm, 347 KB gzipped. Measured with a throwaway crate outside the repository, not committed.

### Phase 5 execution, part 1 (equity, levels, tutor, rigs), 2026-12-27

- **The leave is learned.** `leave::fit` gives each feature of a kept rack (each tile kind, a
  duplicate letter, no vowel, all vowels) its lift: the seat's mean next-turn score with the
  feature minus the overall mean, in integer tenths, over 400 games of greedy self-play (about
  4,800 observations). It agrees with WordSmith's finding that the wildcard is the best tile to
  hold: an Acorn +7.5 points, a duplicate -7.7, no vowel -4.9, all vowels -2.5, Q -6.6, J -5.8.
  The fit runs in `tests/` because it needs whole games; `src/` holds only the pure `fit`, so the
  source pin still means something. A regeneration test re-fits on every release gate (8 s).
- **Equity** is ten times the score plus the leave. Once the bag is empty the unseen tiles are
  exactly the other rack, so the leave becomes the endgame's arithmetic: going out is worth twice
  the other rack, each tile kept costs twice its own value. Exchanges are listed once per distinct
  set of returned tiles; a pass only when nothing else is possible.
- **Levels:** Easy plays only the 3,000 most common words, Medium 10,000 (`data/common.txt`,
  regenerated from `frequency.txt` and checked), with cribbage-style sloppiness (60% and 35% chance
  of a random pick from the top 6 or 4). Hard has every word and 15% sloppiness over the top 3.
  Expert has no noise and a test shows it never draws from the RNG.
- **The tutor** states score facts plainly ("12 more points were available, with GROVE"), because
  generation is exhaustive, and always hedges value ("The engine would have kept a stronger
  rack"). A test fails if a value line says best, highest, threw, lost, mistake or wrong, or
  forgets to say it is the engine's opinion.
- **Measured** (each seed played twice with seats swapped; a draw counts half):

  | Pairing | Games | First player's share |
  |---|---|---|
  | Expert vs Greedy (score only) | 800 | 62.0% |
  | Peeker (knows its next draws) vs Expert | 800 | 58.6% |
  | Expert vs Hard | 200 | 52.7% |
  | Hard vs Medium | 200 | 98.0% |
  | Medium vs Easy | 200 | 93.5% |
  | Expert vs Easy | 200 | 100% |

  At 200 games the first two read 56.2% and 55.5%, under two standard errors from a coin flip, so
  they were re-measured at 800 before being claimed. The vocabulary limit is a steep handicap; how
  Easy feels to a person is a device-pass question (Phase 10).
- **The gate's tripwire.** Self-play is deterministic, so `the_ladder_holds_and_peeking_pays`
  computes exact shares (300 games: 59.8% and 58.7%) and floors them at 55%, 19 s in release.
  Seen to trip: with the leave valued at zero, Expert falls to 50.5% against Greedy and the test
  fails. The peek margin is the cheating alarm: if the honest engine began seeing hidden tiles it
  would shrink.

### Phase 5 execution, part 2 (tuning, freeze, corpus), 2026-12-27

- **The targets, set here because the plan named none.** The plan said "tune against mean points
  per turn and how often the best play touches a word multiplier" without numbers. Four criteria,
  chosen as design intent for this game: under 5% of Expert games stall; 20% to 50% of plays touch
  a word multiplier; Full Bloom at least once in five games; no premium square unused in more than
  95% of games.
- **The draft failed two.** 300 Expert games: 14.3% stalled, 54.0% of plays touched a word
  multiplier. Every stall was six passes at an empty bag, none an exchange: genuine jams, not an
  engine that exchanged too eagerly.
- **The cause was the tile rule.** Vowels are 36% of the weighted letters but were 24 of 78 tiles
  (31%): giving every letter one tile before sharing the rest handed 21 consonants a free tile. The
  rule now apportions the whole budget with a floor of one only where a letter's share is under one
  tile, which gives 28 vowels (36%). Values are unchanged (they come from weights, not counts).
  Stalls fell to 6.7%.
- **Then the board.** Turning the four outermost root Branches plain (12 to 8) brought word-multiplier
  plays to 48.4% and stalls to 4.3%. With the leave re-fitted on that board and re-measured over
  1,000 games: **4.5% stalls, 48.5% word-multiplier plays, 1.47 Full Blooms a game, least-used premium
  square in 35% of games.** All four criteria hold. Frozen: `board.txt`, the tile table, Full Bloom 35.
- **The re-fit moved the engine's numbers.** On the frozen board the leave is Acorn +9.8, duplicate
  -7.7, no vowel -4.9, all vowels -5.1, and at 800 games Expert beats Greedy 56.3% (was 62.0%) and
  the peeker beats Expert 55.2% (was 58.6%). Both still several standard errors above a coin flip;
  the leave's edge is smaller with a better-balanced bag.
- **A gate check sized too small.** At 300 games the peek check read 51.0%, under its 55% floor:
  too few games to tell a ~5-point margin from 50%. It now plays 600 games (53.8%, floor 52%) and
  Expert/Greedy 300 (55.8%, floor 53%). The rig is 34 s of the release gate. CI runs the Rust job in
  parallel with the browser shards (the critical path), so CI wall clock should not move; a local
  `npm run gate` gets slower by about that much.
- **A brittle test, caught by the full gate.** A tutor test hard-coded seed 11 and assumed its
  opening rack could play; under the new tile counts it cannot. After regenerating the tiles I had
  re-run only the tile, leave and rig tests. It now searches for a seed with plays at two scores.
  Lesson recorded: after regenerating shared data, run every suite that reads it.
- **Golden corpus, enrolled.** `crates/wordtree-core/vectors/` holds six games recorded from Expert
  self-play by `wordtree-solver/tests/vectors_gen.rs` (the core cannot call the engine): a new game,
  an opening, a game won by going out, a stalled game, a game with an exchange and an Acorn play,
  and that won-by-going-out game with four refused codes spliced in (it hashes identically to the
  honest game, as it should). `tests/vectors.rs` replays them natively and checks each still walks
  the path its name claims. `crates/xbuild` gained `wordtree_replay_hash` with its own 4 KiB text
  buffer (moves are UTF-8 codes, one per line); `check.mjs` discovers the directory and fails on an
  empty one; `run.sh` passes it. **All six: wasm == native.** Seen to fail: one corrupted hash turned
  both the native test and the cross-build check red.

### Phases 7 to 9 execution, 2026-12-28

- **The binding** (`crates/wordtree-wasm`, 9 Rust tests) holds one game and writes only the
  human's view; a test asserts the view JSON has no bag field and no engine rack mid-game. Text
  crosses through an 8 KiB input buffer. `live_move` first returned a status code with no way for
  the page to read the code it wrote; it returns the buffer pointer now, like every other text
  export. `staged_code` was added so the tutor can judge a play before it is made. The module is
  834 KB (445 KB gzipped), the shelf's largest; the 466 KB dictionary is most of it.
- **The page** follows §4c: two seats (You, The Engine), Hint (I'm done with hints off) and New
  game as verbs, Difficulty as setup, the tutor as a preference (off by default). Play, Recall,
  Swap and Pass stay on the board, as the moves that are the game. Every square is a button with a
  spoken label and a text mark (2L 3L 2W 3W), so colour is never the only signal.
- **What the first screenshots showed, and the fixes.** (1) The glow lit almost every empty square
  once tiles were down: `next_squares` enforced one line but nothing about reach. It now offers a
  square only if the play can still be finished within the rack, and takes the rack's size; a
  property test stages every generated play (over 1,000) to show the glow never hides a legal one,
  and a boundary test pins the seventh tile, which the property test missed (a hand-applied
  off-by-one survived it). (2) A third meter (tiles in the bag) crowded the seats until the name
  and score overlapped; the count moved to The Engine's sub-line. (3) The status line was coloured
  for a dark ground the frame does not paint. (4) The engine's move was narrated twice.
- **A refusal had nowhere to show.** With tiles still staged, the live preview always won the
  status line, so the core's reason for refusing Play never appeared. A refusal line now shows until
  the staged tiles change. Found by the browser spec on its first run.
- **Art** is original: an SVG tree whose canopy is tiles spelling WORDTREE (with the frozen values),
  rendered to JPEG by Playwright. **Tokens** clear AA in every skin; the legal-square ring first
  failed 3:1 on the Crown's amber (2.46) and was darkened.
- **Usage counts.** The three names reach the receiver by croft-stack#91. Its converge is an
  Ansible run against the production host, which this session cannot reach, so fun ships first.
  Checked in the receiver's code that this is safe: `judge.rs` drops undeclared names one by one
  and keeps the rest of the report, so only WordTree's counts are lost until the converge.
- **Browser spec** (`tests/wordtree.spec.ts`, 11 tests) runs green on Chromium locally. Locally the
  repo's pinned Playwright (1.61.1, build 1228) has no browser, so the runs used the container's
  Chromium 1243 through a scratch config. Two existing How-to tests fail there and are not
  regressions: that Chromium defers off-screen images, and the test does not scroll (checked: every
  image loads once scrolled into view). Mobile WebKit is CI's.

### Phase 10: the device pass, OWED

Not done: this session has no phone. What to look at on one: the 13-across board at about 27px a
square (above WCAG 2.2's 24px floor, below the shelf's 44px habit), the Acorn letter picker, and
whether Easy is beatable by a new player. Filed in `TODO/wordtree.md`.

### Phase 6 execution: the mutation audit, 2026-12-28

`cargo mutants --package wordtree-core --package wordtree-solver -j 2 --timeout 300` on commit
`f686653`, in a detached worktree with no `node_modules` (so the scratch-copy failure CLAUDE.md
records did not arise and `--in-place` was not needed). **835 mutants: 645 caught, 11 timed out
(infinite loops, which count as detected), 81 unviable, 98 missed** (39 core, 59 solver). Each
survivor was triaged; the ones called real were closed with a test seen to kill a hand-applied copy
of the mutant (debug build, as the audit runs).

**Real gaps, closed:**

- `Board::to_rows` never round-tripped an Acorn (mutant: the uppercase guard set to false).
- Notation's length caps were only ever tested where another rule refused first: an eight-letter
  play on open board and an eight-tile exchange, plus a coordinate of 0 decoding at all.
- The tile floor loop was never exercised past one pass: a case where a letter falls under one
  tile only after the weightless letters are floored (single-pass would give it none), and the
  all-weightless fallback.
- The move generator's brute-force comparison runs in release only and its one debug sibling was
  too small: left-part and cross-check survivors lived in debug. The debug check now compares
  four-tile and Acorn racks over ten mid-game boards (6 s).
- `Level::from_code` had no test caller; the endgame cost of tiles kept was untested (only going
  out was); the vocabulary cap's boundary; the sloppiness draw (a 1%-sloppy mutant passed a
  "varies at least once" test by luck; it is now a 400-seed frequency band around the expected
  0.5); the tutor's regret sign, hidden because its test position's best equity was exactly 0.

**Equivalent or backstopped** (recorded so a later audit does not chase them): `|` vs `^` on
disjoint bit fields in the DAWG edge; `number()`'s guards, which the strict parse and the
canonical re-encode already enforce; off-board guards that `tile()` repeats; the DAWG magic having
bit 6 set (so a header-only dictionary passes either way); a child node's `terminal` field unused in
enumeration; overflow branches no real weight or edge count reaches (`MAX_CHILD`, the `u128`
overflow in `value_for`); `round` boundaries that need an irrational ratio to be exact; a left-part
limit one larger than useful (left parts that leave no tile for the anchor record nothing); the
cross-checks, whose bugs `evaluate` filters (they cost time, not correctness).

**Release-only by design:** the 20 deleted minus signs in the shipped leave table survive the debug
build, where the 400-game re-fit is skipped; the release gate's re-fit test kills them (checked by
hand on one).

### CI round 1, 2026-12-28

- **Mobile WebKit's axe scan failed on WordTree** (`scrollable-region-focusable` on `.gf-stage`).
  Measured in Chromium at the iPhone 13 viewport (390×664): the stage is 424px tall and the stacked
  board (24px squares, WCAG 2.2's floor), status, rack and buttons needed 474, so the stage scrolled;
  on the engine's turn nothing inside it is focusable. On a short stage (a container query on the
  stage, never the viewport) the Play, Recall, Swap and Pass buttons now stand in a column beside the
  board, icon-only with their words kept as accessible names, and the status line is one line. The
  opening tip moved from a toast, which sat over the rack there, into the status line. Fits at
  390×664, 390×844, 768×1024, 1280×720 and 1280×900; a spec now pins the 390×664 case on Chromium, and
  axe run locally at that size is clean on the engine's turn and on yours. **Not fitting: 360×640**,
  where 13 squares at 24px plus one 44px column are wider than the stage: filed with the phone
  square-size item.
- **Two Color Sort daily tests failed on every branch** on 2026-12-28: Hint cycled on that day's
  puzzle. Fixed in this PR (see the PR's Color Sort section and `CHANGELOG.md`).

