# WordTree: small phones, zoom, and typed entry

**Status:** DONE 2026-12-28 (branch `claude/upbeat-ramanujan-qe927d`). Follow-up to `plans/2026-12-27-plan-wordtree.md` (shipped as
fun#107), from its owed list: the phone square size, the 360×640 overflow, typed entry, and the
device pass (here an emulated one; see Phase 4).

## Problem Statement

Thirteen squares across a phone are small. At 390×844 they are about 27px, above WCAG 2.2's 24px
target floor (SC 2.5.8) but below the shelf's 44px habit; at 360×640 even 24px squares plus the
button column are wider than the stage, so the stage scrolls (and on the engine's turn nothing in
it is focusable, which axe reports). Separately, a keyboard player can play only by tabbing to each
square and each tile; the plan promised typing letters onto the board and did not ship it.

## Approach

Ana, on a small phone, taps Zoom: the board fills its own area at 44px squares and she drags it
around (or scrolls it with the keyboard); her staged tiles stay in view. Zoom off, the whole board
is back. On a laptop, Ben clicks the square where his word starts and types it; the letters come off
his rack, `/` turns his word down instead of across, Backspace takes the last letter back, Enter
plays, Escape recalls.

## Reasoning

- **Zoom is the "equivalent control".** SC 2.5.8 allows a target under 24px when an equivalent
  control on the page meets the size. The zoomed board is that control, at 44px. So on a stage too
  small for 24px squares the board may shrink to fit (no stage scroll), with Zoom always available.
  The zoomed board is a scroll region of its own: focusable, labelled, so axe's
  `scrollable-region-focusable` holds.
- **The core still decides.** A typed letter goes to the cursor square only if the core's
  `next_squares` offers it; otherwise to the next offered square along the direction; otherwise
  nowhere. Typing is a second way to stage, not a second rule.
- **Focus survives a redraw by position, not class.** The page rebuilds after every action, and a
  square's classes change as it glows or takes a tile, so the shared `ui-state` helper (class-keyed)
  cannot hold the cursor. WordTree keeps the cursor as (row, column) and refocuses it.

## Phases

1. **Zoom and fit.** A Zoom toggle on the board's button row; the zoomed board scrolls in its own
   focusable region and keeps the newest staged tile (else the selected tile's first offered square,
   else the Seed) in view; scroll position survives redraws. The unzoomed board's floor drops from
   24px so every stage fits. Tests: no stage scroll at 320×658, 360×640, 390×664; zoomed squares
   ≥ 44px; axe clean zoomed and unzoomed at 360×640.
2. **Typed entry.** Letters, `/`, Backspace, Enter, Escape, as above; a visible cursor arrow showing
   the direction; focus restored by position after each redraw. Tests: type a word from the rack and
   play it with Enter; a letter not in the rack does nothing; `/` turns the cursor.
3. **Guide.** A How to play entry for zoom and typing; the guide shot regenerated.
4. **Emulated device pass.** Chromium device profiles (iPhone SE, iPhone 13, Pixel 5, Galaxy S9+,
   iPad Mini): load, play to the end by taps, and record fit, target sizes and axe per profile.
   Honest about what it is not: no WebKit here, no real touch hardware, no real phone.

## Review Log

### Pass 1, 2026-12-28

Checked against `BUILDING-GAMES.md` §4 (the core decides legality: typing goes through
`next_squares`), §4b (sizes from the stage: the zoom region and the floor both read `--room-*`),
and §4c (Zoom is an on-board control, not a verb; it does not act on the game).

## Execution

### Phase 1: zoom and fit

- Zoom (⊕/⊖, `aria-pressed`) sits with Play, Recall, Swap and Pass. The zoomed board keeps the
  unzoomed board's footprint and scrolls inside it as a labelled, focusable region; it opens on
  your newest tile, else the first square a selected tile can go, else the engine's last word,
  else the Seed, and a redraw keeps where you had scrolled.
- The unzoomed floor dropped from 24px to 12px. **Measured, the first guess was wrong:** lowering
  the floor alone left 320×568 45px over, because the five-button column (now with Zoom) was taller
  than the shrunken board. On a stage under 340px tall the buttons stand two across.
- Below 21px a square's 2L/3W mark and a tile's value are unreadable and axe failed their contrast
  (1.72:1 at 5.4px); there the unzoomed board shows letters only (each square's spoken label still
  names it) and Zoom shows everything.
- Fit, measured in Chromium (stage overflow, page sideways scroll; plain and zoomed): zero at
  320×568, 320×658, 360×640, 375×667, 390×664, 393×727, 390×844, 768×1024, 1280×900. Axe clean at
  six small sizes × three seeds × plain and zoomed (36 scans).
- **Not fitting: a phone on its side** (667×375, 844×390). The stage is 114 to 150px tall there and
  every board game on the shelf scrolls (chess by 272 to 308px; WordTree by 105 to 141). Filed in
  `TODO/wordtree.md` as a shelf question.

### Phase 2: typed entry

- Click or tab to a square and type: a letter goes to the next empty square along the direction
  if the core's `next_squares` offers it, from a matching rack tile or else an Acorn. `/` turns,
  Backspace takes the last back, Enter plays, Escape recalls. A cursor arrow shows the direction;
  the status line names it. Focus is restored by (row, column) after each redraw, since a square's
  classes change as it glows.
- Specs: a word typed from the rack stages and Enter plays it onto the right squares; a letter not
  in the rack is refused by name; `/` turns the cursor.

### Phase 3: guide

- "Zoom and keys" section in How to play; `wordtree-board.jpg` regenerated (it now shows Zoom).

### Phase 4: emulated device pass

Playwright's device profiles in Chromium (viewport, pixel ratio, touch, mobile UA), each playing a
whole game against Easy by `tap()` alone, zooming where squares are under 24px:

| Device | Viewport | Squares | Rack | Stage scroll | Axe | Result |
|---|---|---|---|---|---|---|
| iPhone SE | 320×568 @2 | 12px (zoom 44) | 39px | 0 | clean | verified |
| iPhone 13 | 390×664 @3 | 21px (zoom 44) | 44px | 0 | clean | verified |
| Pixel 5 | 393×727 @2.75 | 23px (zoom 44) | 44px | 0 | clean | verified |
| Galaxy S9+ | 320×658 @4.5 | 17px (zoom 44) | 39px | 0 | clean | verified |
| iPad Mini | 768×1024 @2 | 42px | 46px | 0 | clean | verified |

**What it found:** the Acorn letter picker (395px) was taller than the iPhone SE and Galaxy S9+
stages, so its first rows sat under the score bar and could not be tapped; only a game with an
Acorn on your rack opens it, which is why no spec had. It now stays inside the stage (eight letters
across on a short stage, Cancel beside the title, and it scrolls inside itself as a last resort). A
spec pins it at 320×568, and it was seen failing against the old CSS before the fix.

**What it is not:** no WebKit in this container (CI's mobile-webkit shards cover Safari's engine),
no touch hardware, no real phone. Owed in `TODO/wordtree.md`.

