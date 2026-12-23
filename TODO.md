# fun — TODO

> Known work only — items whose shape is already decided, and which may therefore be
> proposed as work. Anything still an open question (decide / verify / investigate /
> reconcile) belongs in the backlog of record, `discovery/alpha/ROADMAP_TODO.md`,
> however small or operational it is. Tracking scheme: `CroftC/.claude/TRACKING.md`;
> the two piles and why: its § "Two piles". Plan status lives on each plan's `Status:`
> line; `docs/STATE-OF-PLAY.md` is the dated narrative, not the work list.

## Open

- [ ] **On a wide screen, a click on a setting in the rail can be lost when the game updates under it.**
  `renderExtra` (`src/game-frame.ts`) still replaces the whole panel on each `update()`, the fault the
  dock had until 2026-12-22. Found by reading the code, not yet reproduced. Fix: keep the panel when
  its rows have not changed, as the open sheet does; the test is press, redraw, release at 1280px.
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
