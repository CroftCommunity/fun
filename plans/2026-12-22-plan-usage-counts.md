# Usage counts on the shelf (tally, roadmap M6)

**Status:** Phases 1 to 4 built 2026-12-22 (fun #101). Phase 5: the receiver's copy landed (croft-stack #77), the converge waits for the owner, and the change that turns sending on waits for the converge.
Nothing is built, apart from one fix that came out of the review (phase 0, F1).

Parent: discovery `alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` (M6; R23, R24,
R28, R30). Contract: croft-pwa `docs/TALLY-CONTRACT.md`, version 3. Worked example: arecipe
`plans/2026-12-04-plan-usage-counts.md`.

## Problem Statement

The shelf has 18 games and the owner cannot tell which are opened, which are played, and which
are given up. "Difficult to know where to prioritize without understanding ANY usage patters",
he said, and set the limit in the same sentence: "quantification and telemetry, never
identifying or private data". Players must be shown exactly what is sent and be able to turn
it off.

## Approach

Bob taps Chess. His browser adds one to "Chess was opened". He presses Play: one to "a new game
of Chess began". He loses: one to "a game of Chess was finished". He opens Usage data from the
menu, reads those three lines and the exact next report, and can turn sharing off. The counts
go to the receiver as numbers for the day; it keeps no row about Bob.

1. Install `croft-pwa/tally` at a pinned commit. Declare the counters. Publish the list.
2. Count the three pages and each opened game.
3. Have each game say when a new game began and when one ended; one shared rule counts them.
4. Add the Usage data page.
5. Teach the receiver the names, then turn sending on, with the wording, in one change.

## Reasoning

**What the three words mean (R28).** Opened: the game's screen was shown, even if nobody
pressed Play. Started: a new game began; continuing a saved one is not a start. Finished: it
reached its end, won or lost. Scores, results, levels and moves are never counted.

**Names come from the game list.** `feature_<game>_opened`, `_started`, `_finished`, with
hyphens as underscores (`feature_trio_tumble_opened`). A hand-kept second list of 18 games
would drift. The list is also committed as `tally-registry.json`, and a test compares the
two: adding a game then fails the gate until that file changes, and the failure message says
the receiver must learn the names first. Without it a new game would send names the receiver
drops, and nobody would notice.

**Each game says when it began and ended; one shared rule counts.** The chrome hands every game
a small `play` service with three calls, and the rule behind it is a pure function:

| The game says | When | The rule |
|---|---|---|
| `began()` | it has dealt a new board, after its engine loaded | count started; now playing |
| `resumed()` | it has put back a board part way through | count nothing; now playing |
| `ended()` | its own rules ended the board, won or lost | if playing, count finished once; now over |

What follows from it:
- Play, the New game sheet, Play again, Next level, Try again, a tapped level or day, and a
  direct link such as `?seed=7` all deal a board, so each is one start. None can count twice.
- Continue is not a start. Nor is a restart of the same deal part way through, nor Play in
  Color Sort or Trio Tumble when it puts back the player's own half-done board.
- A shared result (`?r=`) deals nothing, so it counts as opened only.
- Giving up ("I'm done", "I'm stuck") is not finished: started minus finished is how the owner
  sees which games are given up. The next Play again is a start.
- An engine that fails to load deals nothing and counts nothing.

*Rejected after trying it on the built site:* reading the saved game's status in the chrome,
the first draft's design. Wyrdle, Blockdoku and Loose Ends never report "finished" to the
chrome; Align and Orchard Drop have no saved status at all; giving up leaves the status
unchanged, so the next start is missed; and Start on the sheet after a finished game matched
two rules and counted twice. *Accepted cost:* two or three lines in each of 18 games. A
browser test over the shipped list fails for any game that does not make the calls.

**A page, not a section of the settings sheet (R24).** The panel lists 40 or more lines and
its own buttons, and the other two apps use a page. It is linked from the game bar's ⋯ menu,
the settings sheet, and a small footer on home, how-to and the page itself. A game's own
screen has no footer; the menu is its way there.

**Only the published site sends.** The receiver address is given to the main-branch deploy
only, and the code uses it only at `https://fun.croft.ing`. Every other build keeps its counts
under a separate storage name and says "logged", not "sent".

**Counting never breaks a game.** Every call is wrapped: a failure is one console warning.

### Wording approved by the owner (2026-12-22)

Replaces "No backend, no telemetry-home, no ads, no dark patterns" in `docs/BUILDING-GAMES.md`:

> Games run in the browser, with no backend, no ads and no dark patterns. The shelf sends
> usage counts, such as how often a game was opened, started or finished, and never who
> played. Counting is on by default. Everything it sends is shown on the Usage data page,
> where it can be turned off.

The page's two sentences about the receiver are croft-pwa's. They are private to its own page
today, so `croft-pwa/tally` exports them first and fun shows them from the package: no copy to
drift, here or on the next two sites.

### The counters: 113 wire names of 512

Pages 3 (home, how-to, usage). Games 54 (18 × 3). Common timings 3, in seven ranges each: 21.
Once-a-day kinds 5: 35. No `active_day`.

## Verified Assumptions

Read at `cf29ad7`, 2026-12-22.

| # | Claim | How |
|---|---|---|
| V1 | 18 games ship; the placeholder is a development fixture | `src/registry.ts` `SHIPPED` |
| V2 | Every game mounts through `mountGame`; opening is recorded beside `noteOpened` | `src/chrome.ts` |
| V3 | Every game deals new boards in one to three functions of its own, and has one place where its rules end a board | searched in all 18, and the irregular ones read; `startGame`, `startLevel`, `startDaily`, `startDeal`, `start` |
| V4 | The saved status cannot carry these counts | the browser suite (461 tests) run on an instrumented copy of the built site: Wyrdle, Blockdoku and Loose Ends never reported "finished", and their code shows why: the end screen is drawn without a frame update |
| V5 | A finished saved game offers no Continue | `src/game-frame.ts` `renderStart` |
| V6 | Opening a shared result overwrote the visitor's own saved game | reproduced: 2048 at score 36 came back at 0. Fixed by F1 |
| V7 | The panel's two style variables, `--border` and `--font-mono`, exist in fun | `tokens.css`; `panel.css` |
| V8 | There are four skins; the accessibility matrix covers shared pages under each | `src/skins.ts`; `tests/a11y-matrix.spec.ts` |
| V9 | fun has no content security policy and no offline worker, so neither needs a change | grep: no hits |
| V10 | The `build` job runs for pull requests too; only the upload and publish are limited to `main`. So the address must be conditional on the ref | `.github/workflows/deploy.yml` |
| V11 | A game's name fits the contract's grammar with a leading digit after `feature_` | contract § 2 pattern run on `feature_2048_opened`: matches |

## Phases

### Phase 0: Before counting
- [x] **D1: Does the saved status carry started and finished?** No (V4). The design changed.
- [ ] **F1: A shared result must not overwrite the visitor's saved game.** Its own pull request,
  first, because it loses players' games today. It also makes Play after a shared result behave
  as a player expects: their own Continue card, or the poster.
- [ ] **P1: `croft-pwa/tally` exports the two receiver sentences**, and croft-pwa's own page uses
  the export. fun pins the commit that has it.
- [ ] **D2: Does the pinned package pass fun's CI?** An earlier probe was blocked by the licence
  check; croft-pwa has since gained a `license` field. Probe: phase 1's own draft pull request.
  Success: `security / deps` shows no new finding. If it does not pass: stop and fix it in
  croft-pwa. Disposition: throwaway.

### Phase 1: The list
**Changes:** `package.json` with its lockfile; `src/usage/registry.ts`; `tally-registry.json`.
Test: `tests/usage-registry.test.ts`.
**Tests:** the wire list is exactly 113 names; every shipped game has its three; the
placeholder has none; `registryProblem` finds nothing; the committed file equals the module;
every name the page code can record is declared, and the reverse.
**Done when:** adding a made-up game to `SHIPPED` fails the test with the receiver message.
**Validation:** `npm run test`.
**Depends on:** P1.

### Phase 2: Pages and opened games
**Changes:** `src/usage/app.ts`; `src/chrome.ts`; `src/how-to-page.ts`; `build.mjs` (puts the
receiver address, empty by default, into the bundle). Tests: a unit file and
`tests/usage.spec.ts`.
**Tests:** published origin with an address sends, without one logs; any other host logs under
its own storage name; a throwing storage does not break a mount; home, how-to and one game
each count once; the sign-in return page counts nothing.
**Done when:** opening a game in the built app stores its opened counter at 1.
**Depends on:** 1.

### Phase 3: Started and finished
**Changes:** `src/usage/play.ts` (the pure rule), `src/contract.ts` (the service), `src/chrome.ts`,
then the games in five commits:
- **3a** the rule, the service and checkers.
- **3b** chess, Othello, Drop 4, Dots and Boxes, Furrow, cribbage.
- **3c** 2048, solitaire, Wyrdle, Blockdoku, Bubble.
- **3d** Mahjong, Color Sort, Trio Tumble, Loose Ends (levels, saved boards, pickers).
- **3e** Align, Orchard Drop.

**Unit tests of the rule:** began, ended, began gives 2 and 1; ended twice gives 1; ended with
nothing playing gives 0; resumed then ended gives 0 and 1; began twice (a give-up) gives 2 and 0.
**Browser test, one row per shipped game** (`tests/usage-play.spec.ts`): press Play on the start
screen: started 1. Reload and Continue, where the game has one: still 1. Drive it to its end
through its existing test hook: finished 1. Change a setting on the result: still 1. Play again
or Next level: started 2, finished 1. The rows are keyed by `SHIPPED`, so a new game without a
row fails.
**Also:** Start on the sheet after a finish adds one, not two; "I'm done" then Play again gives
started 2, finished 0; a shared result gives 0 and 0; Loose Ends' picker counts nothing until a
level is tapped; Trio Tumble's Restart and Color Sort's restart count nothing.
**Done when:** the table passes in both browser engines.
**Mutation:** hand mutations of `play.ts` after its commit; survivors classed.
**Depends on:** F1, 2.

### Phase 4: The Usage data page
**4a:** `src/usage-page.ts`, `build.mjs` (page, script, `panel.css`, the published list),
`styles.css`. **4b:** links in `src/chrome.ts`, `src/home.ts`, `src/how-to-page.ts`.
**Tests:** play a game, follow the menu link, find its three counters at 1 and in the next
report; turn sharing off, reload, still off; the page joins the accessibility matrix under all
four skins and has no sideways scroll at 320, 360 and 390 pixels; its buttons are at least 44
pixels high; the page shows the two sentences the package exports.
**Changelog:** an entry in this pull request: the page exists, counts stay on the device.
**Depends on:** 3.

### Phase 5: Sending on
1. croft-stack: `tally/deploy/registries/fun.json`; the two tests that pin the set of files
   (`croft-tally/tests/tally_deploy.rs`, `tests/tally_activation.bats`); a `TODO.md` line.
   Converge **only after the owner has seen the dry run and said yes**. Read back the hash.
2. fun, one pull request: the address in `.github/workflows/deploy.yml`, on the build step and
   only for `main`; a test like arecipe's `deploy-builds.spec.ts` that it is there once,
   conditional, and nowhere else; the wording above; the README; `CLAUDE.md`; the changelog.
3. One supervised visit with sharing on: 200, nothing dropped. One with sharing off: no
   request. Then fun appears on `tally.croft.ing/overview/`.
4. CroftC: the consumer in `SHARED-CODE.md` and its copies row; the focus line; and a workspace
   audit check that each app's published list equals the receiver's copy. fun's own test cannot
   see the receiver, so without this a later game could send names that are silently dropped.
**Done when:** `tally show` on the host lists fun's names with nothing dropped.
**Rollback:** the reliable stop is on the receiver: set fun's `accept` to off. Then take the
address out of the deploy build and redeploy; pages already open keep sending until reloaded.
`tally forget` removes bad totals.
**Depends on:** 1 to 4.

## Documentation Impact

- `docs/BUILDING-GAMES.md` — phase 3 adds the `play` calls to the game standard; phase 1 adds
  "the receiver learns the names first" to the steps for adding a game; phase 5 replaces the
  "no telemetry-home" line with the approved wording.
- `README.md`, `CLAUDE.md` — phase 5. The README's "runs offline with no account and no server"
  is about playing and checking a result, which stays true; it gains the approved wording after it.
- `CHANGELOG.md` — F1, phase 4 and phase 5, each saying only what is true when it lands.
- Kept, still true: the solitaire and Trio Tumble guides' "no account, no server" and
  `docs/TRIO-TUMBLE-STORY.md`, which are about checking a result or keeping progress;
  `docs/BUILDING-GAMES.md`'s "fully client-side", about where the game runs; `src/record.ts` and
  `src/signin/index.ts`, about a player's saved record. Old plans are dated records.
- Changed in phase 5: Color Sort's "Nothing is sent until you say so". Beside a usage count it
  could mislead, so it will name what it means: the player's record.

## Delivery shape

In order: F1 (fun), P1 (croft-pwa), fun phases 1 to 4 (counts and shows, sends nothing),
croft-stack's list and converge, fun phase 5, CroftC. Gate: `npm run gate`. Merge on green with a merge commit; claim
files for landings and for the converge.

## Concurrency Map

F1 and P1 are in different repos and can run side by side. Phases 1 to 5 are sequential: 2, 3
and 4b edit `src/chrome.ts`.

## Open Questions

None for the owner. Decided by agent, for override:
1. Giving up is not finished.
2. Restarting the same deal, or being put back on your own half-done board, is not a start.
3. A shared result counts as opened only.
4. No footer on a game's own screen; its menu links to the page.

## Review Log

### Pass 1: Gap-analysis step — 2026-12-22
Searched `telemetry`, `analytics`, `tracking`, `no backend`, `no account`, `never sent`,
`startedAt`, `"finished"`, `onStart` in fun, and fun's name in croft-stack's registries. Base:
`origin/main` `cf29ad7`. No open fun pull request and no other fun worktree.
**Found:**
- The first draft told a new game by `startedAt`. It cannot: every game writes the
  snapshot's own time there. Replaced by a table of status changes, itself replaced in Pass 2.
- "Play again" and "Next level" bypass `onStart`, so the finished-to-in-progress row is needed.
- Color Sort tells players "Nothing is sent until you say so". Added to the last phase.
**Concurrency:** no changes, map confirmed.
**Confirmed:** V1 to V11.

### Pass 2: Independent review — 2026-12-22
Two read-only reviewers (one on outcomes and failures, one on facts and consistency), given the
plan and the code. The findings taken were re-checked against the files or the built site.
**Taken:**
- Status inference fails in five games, misses starts after a give-up, and counts twice after a
  finished game. Phase 3 redesigned; the old phase 4 folded into it.
- A shared result overwrites the visitor's save. Reproduced, wider than this plan: F1.
- Loose Ends' Start opens a picker; Trio Tumble's Play can put back a saved board. Both in the rule.
- The browser test never pressed Play, because `?fast=1` skips the start screen. It now does.
- The build runs on pull requests, so the address must be conditional, with a test (V10, phase 5).
- `build.mjs` was missing from phase 2; the changelog entry from the first pull request.
- "The sentences equal croft-pwa's" could not be tested. The package exports them instead (P1).
- A receiver that lacks a new game's names drops them silently. An audit check in phase 5.
- Rollback now leads with the receiver's switch. The second test that pins the files is named.
- Each "no server" line has a decision and a reason.
**Not taken:** changing the approved wording's "no backend". The owner approved those words.
**Confirmed by the reviewers:** 113 names, the 18 games, one `mountGame`, no page policy or
offline worker, licences compatible, phase 5's order leaves no window, and counts made before
sending is on are not sent later.

### Pass 3: Quality gates — 2026-12-22
Deliverable: the owner can read, per game, how often it was opened, started and finished; observed
as fun's row on `tally.croft.ing/overview/`. Spot-check base: `cf29ad7`, unchanged on `origin/main`.
**TDD ordering:** every phase opens with named tests; phase 3's five commits each add their rows
first. **Tests that can fail:** the rule's cases name the edges (twice, none playing, after a
resume, after a give-up); the table is keyed by the shipped list, not a copy of it.
**Observability:** one console warning per failure; the Usage data page itself shows each count.
**Validation:** the converge is the one external write: dry run shown, owner's yes, hash read back.
**Discovery:** D1 answered now rather than deferred; D2 has a stop. **Concurrency:** map updated.
**Documentation impact:** moved into the phases that trigger it. **Confirmed ready:** yes.

## Next pass

Execution, starting with F1 and P1. Worktrees under `CroftC/worktrees/usage-measurement/`;
fun's branch is `claude/usage-measurement-fun`.
