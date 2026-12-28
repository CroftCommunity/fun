# TODO: WordTree

Status: **shipped 2026-12-28**: `/wordtree/`, against the engine, on one device. Plan:
`plans/2026-12-27-plan-wordtree.md`. Rules: `crates/wordtree-core/RULES.md`. Lexicon provenance:
`games/wordtree/PROVENANCE.md`.

## Follow-ups (deferred out of the plan, in the order they were deferred)

- [ ] **Daily solo mode** (O6). One shared, seeded bag per UTC day, played solo for the best
      total over the whole bag. Same core; no opponent, so none of the hidden-information
      machinery. Fits the shelf's daily pattern and makes scores comparable.
- [ ] **Exact endgame.** Once the bag is empty the opponent's rack is known exactly, so the
      endgame is perfect information and searchable to the end.
- [ ] **LLM-as-player trial**, as cribbage's: against the equity engine at each level, with the
      peek rig in place, before believing any result.
- [ ] **Reported-word addendum.** ENABLE's expurgation "can make NO GUARANTEE"; a word a player
      reports goes into a WordTree-owned list the lexicon builder applies, with a version bump.
- [ ] **Trademark check on the name** before any promotion: an iPad app "WordTree - A Daily Word
      Puzzle" exists; registers were not searched.
- [ ] **Hidden-information extraction**, at the third such game: WordTree copies cribbage's
      source-pin test, no-state-export leak test and peek-rig shape rather than extracting them.
- [ ] **Converge the usage receiver.** croft-stack#91 adds WordTree's three counters to
      `tally/deploy/registries/fun.json`; until it is merged and the tally tenant converged
      (croft-stack `docs/RUNBOOK.md`, ACTIVATE-TALLY), the receiver drops those three names.
      Every other game's counts are unaffected.
- [x] **Board squares under 44px on a phone**, **the 360×640 overflow** and **typed entry**:
      done in `plans/2026-12-28-plan-wordtree-small-phones-and-typing.md` (Zoom, a stage that
      fits every portrait phone down to 320×568, and typing with `/`, Backspace, Enter, Escape).
- [ ] **A phone on its side.** With the shelf's bars, the stage is 114 to 150px tall at
      667×375 and 844×390, and every board game scrolls there (chess by 272 to 308px, WordTree
      by 105 to 141). A shelf-level question (should the bars fold away in landscape?), not a
      WordTree one.
- [ ] **A real-phone pass.** The emulated pass (Chromium device profiles, no WebKit, no
      touch hardware) is recorded in the plan; Safari on a real iPhone is still unseen by
      anyone but CI's mobile-webkit emulation.
- [ ] **The rig is 35 s of the release gate** (the 600-game peek check). If the Rust job
      becomes CI's critical path, shrink it with a cheaper peek signal rather than fewer
      games: at 300 the margin could not be told from a coin flip.

