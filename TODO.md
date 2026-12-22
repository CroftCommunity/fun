# fun — TODO

> Known work only — items whose shape is already decided, and which may therefore be
> proposed as work. Anything still an open question (decide / verify / investigate /
> reconcile) belongs in the backlog of record, `discovery/alpha/ROADMAP_TODO.md`,
> however small or operational it is. Tracking scheme: `CroftC/.claude/TRACKING.md`;
> the two piles and why: its § "Two piles". Plan status lives on each plan's `Status:`
> line; `docs/STATE-OF-PLAY.md` is the dated narrative, not the work list.

## Open

- [ ] **A tap on the dock is lost when the game updates under the finger.** `renderDock`
  (`src/game-frame.ts`) replaces every button on each `update()`, so a press that starts on the old
  button and ends on the new one is no click. Shown on fun.croft.ing 2026-12-22, before counting
  landed, in Chromium and WebKit: on Cribbage, press Settings as the game loads and release after
  the redraw, and no sheet opens; without a redraw between, it opens. Cribbage redraws twice in the
  first 0.7 s. Likely, not proven, to be why `tests/cribbage.spec.ts` "two compact bars" failed once on CI's
  WebKit (run 51181586861). Fix: keep a button whose verb has not changed and patch it in place, as
  `patchMeter` does for the meters; the test is that press, redraw, release.
- [ ] **`security / deps` is red: 2 blocking (npm devDependency trees — vite, vitest, brace-expansion — and block-buffer in the Rust lockfiles).** Triaged in the workspace-wide
  advisory pass, croft-stack first: the handoff prompt is croft-stack `TODO.md` § Open,
  "Advisory triage, workspace-wide" (filed 2026-10-27).

## Mocks (`CroftC/.claude/MOCKS.md`)

- **The four direction sketches carry no version and no baseline** — `mocks/b-worlds.html`,
  `c-pond.html`, `d-game-frame.html`, `pwa.html` (rules 1–2; check 44 flags them on every
  audit). They are sketches (drawings, not built from the game code) and predate the rules.
  Owed: `mock-version` (1) and `mock-baseline` (`fun@<sha they were drawn at>`, from
  `git log --diff-filter=A`), `SKETCH` in each title, and the Revisions block. No captures
  are owed for a direction study; rule 8 does not apply until one is built.
- **`e-color-sort.html` is built (rule 7) but names no `mock-proposal`** (rule 8). Its
  Shipped-per-phase captures from `tools/mock-snaps.mjs` are the right shape; the owed part
  is the meta naming the branch sha the Proposed frames came from, so check 44 can resolve it.

## Shared code (`CroftC/.claude/SHARED-CODE.md`)

Six files are copies of croft-pwa's atproto module, headed "Ported from croft-pwa":
`src/atproto/oauth/{client,dpop,jose,pkce,resolve}.ts` and `src/atproto/read.ts`. They are
register rows in SHARED-CODE.md § Register of copies (rule 4: a copy is debt with a
name), so audit check 47b NOTEs them every run until this closes.

- [ ] When croft-pwa exports its atproto module as a package (its TODO § 3), replace the
      six files with a dependency pinned to a commit: `github:CroftCommunity/croft-pwa#<sha>`
      (rule 1), and delete the register rows in the same landing.
