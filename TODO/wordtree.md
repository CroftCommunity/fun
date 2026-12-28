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
- [ ] **Board squares under 44px on a phone.** Thirteen squares across a 390px phone are
      about 27px each: above WCAG 2.2's 24px target floor (a test pins it), below the
      shelf's 44px habit. Rack tiles and every button are 44px. A pinch-to-zoom or a
      tap-to-magnify row would close the gap. The same fix is what a 360×640 phone needs: there
      the board at 24px squares plus the button column is wider than the stage, so it scrolls.
- [ ] **Typed entry.** Planned in Phase 8 and not built: type letters onto the board with
      a direction toggle. Every square and tile is a button, so the keyboard already plays
      by Tab and Enter.
- [ ] **The rig is 35 s of the release gate** (the 600-game peek check). If the Rust job
      becomes CI's critical path, shrink it with a cheaper peek signal rather than fewer
      games: at 300 the margin could not be told from a coin flip.

