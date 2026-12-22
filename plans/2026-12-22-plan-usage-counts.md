# Usage counts on the shelf (tally, roadmap M6)

**Status:** Pass 1 drafted 2026-12-22, with its gap analysis. Next: Pass 2. Nothing is built.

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
3. Count started and finished from the one place every game already passes through.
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

**Started and finished are read in `src/chrome.ts`, not in each game.** `mountGame` is the
one way in, and after every change the chrome already takes the game's own snapshot with its
status. A small pure function turns what it sees into counts:

| What the chrome sees | Counts |
|---|---|
| Play on the start screen, or a direct link that starts a board | started |
| Start on the New game sheet | started |
| Status goes from finished to in progress in the same visit (Play again, Next level, Try again) | started |
| Status goes from in progress to finished | finished |
| Continue on a saved game | nothing |
| A restart of the same deal part way through | nothing |
| A shared result opened with `?r=` | opened only |

*Rejected:* calls inside all 18 games (18 places to forget, and it spreads usage code into
folders that belong to the games). *Rejected:* spotting a new game by the snapshot's
`startedAt`; every game writes the time of the snapshot there, so it changes on each move.

**Align and Orchard Drop have no snapshot**, so nothing tells the chrome they ended. They get
one optional service, `finished()`, called where each already handles its end. *Rejected:*
giving them snapshots, which would also give them a Continue card: a product change.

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

The page's two sentences about the receiver are croft-pwa's, copied word for word from its
`src/pages/metrics.ts`.

### The counters: 113 wire names of 512

Pages 3 (home, how-to, usage). Games 54 (18 × 3). Common timings 3, in seven ranges each: 21.
Once-a-day kinds 5: 35. No `active_day`.

## Verified Assumptions

Read at `cf29ad7`, 2026-12-22.

| # | Claim | How |
|---|---|---|
| V1 | 18 games ship; the placeholder is a development fixture | `src/registry.ts` `SHIPPED` |
| V2 | Every game mounts through `mountGame`; opening is recorded beside `noteOpened` | `src/chrome.ts` |
| V3 | The snapshot is taken after every `frame.update()` through `frameUpdateHook` | `src/chrome.ts` |
| V4 | 16 of 18 games report `in-progress` or `finished`; Align and Orchard Drop do not | grep for `"finished"` in `src/games` |
| V5 | `startedAt` is the snapshot's own time in all 16 | grep for `startedAt` |
| V6 | All 18 games declare `onStart`, called only by the sheet's Start button | grep; `src/game-frame.ts` |
| V7 | The panel's two style variables, `--border` and `--font-mono`, exist in fun | `tokens.css`; `panel.css` |
| V8 | There are four skins; the accessibility matrix covers shared pages under each | `src/skins.ts`; `tests/a11y-matrix.spec.ts` |
| V9 | fun has no content security policy and no offline worker, so neither needs a change | grep: no hits |
| V10 | fun's deploy job builds in `build` and publishes from `main` only | `.github/workflows/deploy.yml` |
| V11 | A game's name fits the contract's grammar with a leading digit after `feature_` | contract § 2 pattern run on `feature_2048_opened`: matches |

## Phases

### Phase 0: Discovery
- [ ] **D1: Does the snapshot reach `finished` in all 16 games, and what does each entry look
  like?** Probe: in the built app, log each snapshot's status for each game through Play,
  finish, Play again, Continue, `?seed=` and `?r=`. Success: a table of status sequences for
  all 16. Watch: a shared result whose "Play today's board" button starts a game without
  passing through finished; if so, that start needs its own rule. Disposition: the table
  becomes phase 3's test cases.
- [ ] **D2: Does the pinned package pass fun's CI?** An earlier probe was blocked by the
  licence check; croft-pwa has since gained a `license` field. Probe: phase 1's own draft pull
  request. Success: `security / deps` shows no new finding.

### Phase 1: The list
**Changes:** `package.json` with its lockfile; `src/usage/registry.ts`; `tally-registry.json`.
Test: `tests/usage-registry.test.ts`.
**Tests:** the wire list is exactly 113 names; every shipped game has its three; the
placeholder has none; `registryProblem` finds nothing; the committed file equals the module.
**Done when:** adding a made-up game to `SHIPPED` fails the test with the receiver message.
**Validation:** `npm run test`.

### Phase 2: Pages and opened games
**Changes:** `src/usage/app.ts`; `src/chrome.ts`; `src/how-to-page.ts`. Tests: a unit file
and `tests/usage.spec.ts`.
**Tests:** published origin with an address sends, without one logs; any other host logs under
its own storage name; a throwing storage does not break a mount; home, how-to and one game
each count once; the sign-in return page counts nothing.
**Done when:** opening a game in the built app stores its opened counter at 1.
**Depends on:** 1.

### Phase 3: Started and finished
**Changes:** `src/usage/play.ts` (pure); `src/chrome.ts`; `src/game-frame.ts` (tells the chrome
that the sheet's Start was pressed).
**Tests:** one case per row of the table above, from D1's real sequences; a browser test that
plays a game of checkers to its end with `?fast=1` (honoured by checkers, chess, cribbage,
Othello and Color Sort).
**Done when:** play, finish, play again reads opened 1, started 2, finished 1.
**Mutation:** hand mutations of `play.ts` after its commit; survivors classed.
**Depends on:** D1, 2.

### Phase 4: Align and Orchard Drop finish
**Changes:** `src/contract.ts` and `src/chrome.ts` (the optional service); `align.ts`;
`orchard-drop.ts`. Four files, so two commits: the service with Align, then Orchard Drop.
**Tests:** each game, driven to its end, counts finished once; a shared result counts none.
**Depends on:** 3.

### Phase 5: The Usage data page
**5a:** `src/usage-page.ts`, `build.mjs` (page, script, `panel.css`, the published list),
`styles.css`. **5b:** links in `src/chrome.ts`, `src/home.ts`, `src/how-to-page.ts`.
**Tests:** play a game, follow the menu link, find its three counters at 1 and in the next
report; turn sharing off, reload, still off; the page joins the accessibility matrix under all
four skins and has no sideways scroll at 320, 360 and 390 pixels; its buttons are at least 44
pixels high; the two receiver sentences equal croft-pwa's.
**Depends on:** 2.

### Phase 6: Sending on
1. croft-stack: `tally/deploy/registries/fun.json`, the deploy test's list, a `TODO.md` line.
   Converge **only after the owner has seen the dry run and said yes**. Read back the hash.
2. fun, one pull request: the address in the deploy build only; the wording above; the README's
   "no account and no server" line; `CLAUDE.md`; the changelog.
3. One supervised visit with sharing on: 200, nothing dropped. One with sharing off: no
   request. Then fun appears on `tally.croft.ing/overview/`.
4. CroftC: the consumer in `SHARED-CODE.md` and its copies row; the focus line.
**Done when:** `tally show` on the host lists fun's names with nothing dropped.
**Rollback:** take the address out of the deploy build and redeploy; `tally forget` removes bad
totals.
**Depends on:** 1 to 5.

## Documentation Impact

- `docs/BUILDING-GAMES.md`, `README.md`, `CLAUDE.md` — phase 6. The adding-a-game steps in
  `docs/BUILDING-GAMES.md` gain "the receiver learns the names first" — phase 1.
- `CHANGELOG.md` — phase 6; nothing a player sees is announced before it is true.
- Left as they are, dated records or still true: the old plans that say "no telemetry";
  `src/record.ts`, `src/signin/index.ts` and Color Sort's "Nothing is sent until you say so",
  which are about a player's saved record. The last is read again in phase 6, because beside a
  usage count it could mislead.

## Delivery shape

Two fun pull requests: phases 1 to 5 (counts and shows, sends nothing), then phase 6. One in
croft-stack between them. Gate: `npm run gate`. Merge on green with a merge commit; claim
files for landings and for the converge.

## Concurrency Map

All phases sequential: 2, 3, 4 and 5b edit `src/chrome.ts`.

## Open Questions

None for the owner. Decided by agent, for override: an optional `finished()` service for the
two games without snapshots; restarting the same deal is not a new start; no footer on a
game's own screen; a shared result counts as opened only.

## Review Log

### Pass 1: Gap-analysis step — 2026-12-22
Searched `telemetry`, `analytics`, `tracking`, `no backend`, `no account`, `never sent`,
`startedAt`, `"finished"`, `onStart` in fun, and fun's name in croft-stack's registries. Base:
`origin/main` `cf29ad7`. No open fun pull request and no other fun worktree.
**Found:**
- The first draft told a new game by `startedAt`. It cannot (V5). Replaced by the table.
- "Play again" and "Next level" bypass `onStart`, so the finished-to-in-progress row is needed.
- Color Sort tells players "Nothing is sent until you say so". Added to phase 6.
**Concurrency:** no changes, map confirmed.
**Confirmed:** V1 to V11.

## Next pass

Pass 2, two independent reviewers (owner's choice of number and model), read-only.
Worktree: `CroftC/worktrees/usage-measurement/fun`, branch `claude/usage-measurement-fun`.
Attack first: the table of what counts as started, D1's shared-result case, and whether
phase 6's order can leave a window where the site sends names the receiver lacks.
