# Changelog — fun

What changed for a player at `fun.croft.ing`. The pond deploys from `main` (Pages), so
landing *is* releasing: sections are months, each entry dated by its landing. Per
`CroftC/.claude/CHANGELOGS.md`, the branch that changes something a player runs adds its
entry here before it lands. Contexts are the shelf's chrome and the individual games.

Contexts: shelf · wordtree · mahjong · looseends · color-sort · align · 2048 · bubble · checkers · chess · wyrdle · trio-tumble · othello · cribbage · furrow · dots · drop4 · blockdoku · orchard · sinker · solitaire · every-game · frame · tooling

Started 2026-08-29; the August entries below are the landings of that month, and everything
earlier is in `git log`.

## 2026-12

- 2026-12-28 **wordtree:** fits every phone held upright, down to an iPhone SE: on a short
  screen the buttons stand beside the board, and a new Zoom button shows the board at full-size
  squares you can drag around. On a keyboard, click or tab to a square and type your word; `/`
  turns it down, Backspace takes a letter back, Enter plays. The Acorn's letter picker no longer
  hides under the score bar on a small phone. (plan wordtree-small-phones-and-typing)
- 2026-12-28 **color-sort:** pressing Hint again and again now always finishes the puzzle. On some
  puzzles (today's daily among them) the hints went round in a circle, each one undoing the last,
  because every hint came from a fresh search; a hint now keeps following the line it came from
  for as long as you do.
- 2026-12-28 **wordtree:** a new game, WordTree (`/wordtree/`): lay letter tiles crossword-style
  on a 13 by 13 grove and outscore The Engine at Easy, Medium, Hard or Expert. Tap a tile and the
  squares it may go on glow; the line under the board previews your words and score, or names the
  word that is not a word. Its board, letter values and tile counts are its own, worked out from its
  dictionary (ENABLE, public domain, offensive words removed). The engine never sees your tiles, a
  hint counts as assistance, a tutor (off by default) grades your plays, and every finished game is a
  record anyone can re-verify from a share link. (plan wordtree)
- 2026-12-23 **shelf:** the Usage data page's introduction now names the once-a-day counts (roughly
  where in the world, and what kind of browser and device), and says that sharing starts off in a
  browser that asks sites not to share your data. What is counted and sent has not changed.
- 2026-12-22 **frame:** a tap on a game's bottom buttons is no longer lost when the game redraws
  while the finger is down. The buttons were replaced on every redraw; now they stay and only what
  changed on them is updated. Keyboard focus stays on the button too.
- 2026-12-22 **shelf:** the published shelf sends its usage counts to the usage receiver, at
  `tally.croft.ing`. Sharing is on by default; the Usage data page shows exactly what is sent
  and turns it off. Pull request and local builds send nothing. Color Sort's sign-in offer now
  says it is your record that is not sent anywhere until you say so. (plan usage-counts)
- 2026-12-22 **shelf:** a Usage data page (`/usage/`), linked from the foot of the shelf, the How to
  play pages and each game's menu. The shelf now counts its pages, how often each game is
  opened, started and finished, and how long pages take, and the page shows all of it. The
  counts stay on the device: nothing is sent yet. (plan usage-counts)
- 2026-12-22 **every-game:** Wyrdle, Blockdoku and Loose Ends save the end of a game as an end, so
  the front door offers a new game and no longer Continue on a finished one.
- 2026-12-22 **every-game:** opening someone else's shared result no longer wipes your own
  saved game. The board behind the result was saved over it, so Continue came back at the
  start. A new game begun from a shared result still saves as usual.
- 2026-12-22 **tooling:** `serde_json` 1.0.145 to 1.0.157 in both Rust lockfiles, for three
  advisories (RUSTSEC-2026-0649, -0650, -0659). Every recorded game still replays to the same hash.
- 2026-12-22 **tooling:** a stalled browser install on CI is retried for real. The first attempt's
  `apt-get` outlived its time limit and held the package lock, so every retry failed at once.

## 2026-09

- 2026-09-09 **chess:** six painted piece sets under Settings → Pieces — Garden, Arcade,
  Ancients, Frontier, Tides and Diner — each cut from a painted starting position into a
  sprite sheet, chosen the same way as Classic, Bold and Emoji and remembered. A set is
  fetched only when it is chosen; the board, the rules and the record never see one.
  (plan chess-painted-sets)
- 2026-09-08 **looseends:** from level 8 an arrow can be tied to a neighbour — a lock on its
  head, a dashed tie to the arrow holding it. It stays put even with a clear lane until that
  arrow has left; tapping it lights the key and costs nothing. One tie at level 8, eight by
  level 100; levels 1–7 and the daily boards are unchanged, board for board. (plan
  looseends-mechanic, mock G)
- 2026-09-08 **chess:** a third piece pack, Emoji — a court (💂 🐴 🧙 🏰 👸 🤴) on a round
  token in its side's colour — under Settings → Pieces beside Classic and Bold. The board,
  the rules and the record never see a pack. (mock F Q8: "Emoji later")
- 2026-09-08 **every-game:** on a desktop every poster's art is the whole splash at its own shape — a
  poster's lettering sits at its foot, and the half-width column cropped it away (2048 on a
  short window lost its bottom third); the setup and Play centre in the room beside it.
  (owner, 2026-09-08)
- 2026-09-08 **every-game:** more life in checkers, chess and cribbage. A moved man or piece slides in from the
  square it left; the cribbage show calls the hand's or the crib's total, a hand of nothing is
  a nineteen, and muggins names what was taken. (beats follow-up)
- 2026-09-08 **bubble:** the launcher chips left the HUD — the canvas has drawn the loaded and
  the next piece since the fruit landed — so a phone's board is taller; they still name the
  pieces for a screen reader.
- 2026-09-08 **every-game:** on every poster, a shelf name split at its colon shows the title with the subtitle
  beside it, so "Trio Tumble  Jewel Drop" is one line and its poster fits a phone again.
- 2026-09-08 **every-game:** on every poster, the title and pitch sit on a translucent, blurred panel over
  the art. The splash carries its own lettering, and the pitch set straight on it was
  unreadable (Trio Tumble, Dots on a phone). (owner review of PR #82)
- 2026-09-08 **every-game:** the rest of the fill, for Furrow, Trio Tumble, solitaire, Bubble and
  cribbage. Each
  now sizes from the stage the way the eight grids do: Furrow's pits across from the width
  (a desktop board was 448px wide in a 960px stage), Trio Tumble's gems from the short side,
  solitaire's cards from the width (real card size on a desktop), Bubble's canvas from the
  height with its 22rem cap gone, cribbage's table and cards from the width. Every how-to
  shot regenerated — the ground changed every stage. (mock F2.6–F2.7, phase 4, play-surface)
- 2026-09-08 **tooling:** the gate's `tools/stale-shots.sh` runs first and names any game whose module
  changed against `origin/main` without a how-to shot of its own changing (PR #79 landed
  eight resized boards with every shot stale). No `origin/main` — CI's shallow checkout —
  means nothing to compare, and it says so.
- 2026-09-08 **every-game:** life on the versus boards — Drop 4, Othello, checkers, chess, Dots,
  Furrow and cribbage. One vocabulary of beats, played from the move the core already resolved: Drop 4's
  disc falls into its slot and settles; Othello's turned discs flip over, outward from the
  play, and four or more get their count; a taken man or piece shrinks out where it stood
  (checkers, chess); a crowning says "King!", a check says "Check!"; a closed box pulses and a
  double gets its count; a Furrow capture says so and a store that grew nudges its count; a
  pegged fifteen, thirty-one, pair or run is called over the cribbage table. Each beat has a
  short synthesised voice under the Sound row, and reduced motion collapses every beat to its
  last frame. (mock F Q11, phase 9, play-surface)
- 2026-09-08 **furrow:** the board stands up on a phone. Upright is the across board turned a
  quarter: your six pits are the right-hand column sowing upward into your store at the top,
  The Engine's the left-hand column sowing down into its store at the bottom; the pits grow to
  44px and more from the stage's height and nothing scrolls. Settings → Board: Auto / Across /
  Upright; Auto follows the screen's shape, so a desktop stays across. The core's pit order
  never changes — only the CSS turns. (mock F Q5, phase 8, play-surface)
- 2026-09-08 **looseends:** level 1 is a puzzle. The campaign curve is rebased — ten arrows
  on a 6×8 with snakes of 3–5 at level 1, ~16 by the end of Easy, the top of the curve where
  it was (68 on 18×26) — so the first board is a knot to read rather than three arrows on a
  5×6. Golden vectors re-recorded; the daily board is untouched; solved levels stay solved.
  (mock F Q10, phase 11, play-surface)
- 2026-09-08 **tooling:** the guide shots' Furrow result step taps through one evaluate and waits for
  the core to take the move, so a re-rendered pit can no longer slip out from under the tap.
- 2026-09-08 **every-game:** one shape for hand controls, 2048 and Align first. Settings → Every game
  gains **On-screen controls: Auto / On / Off** — Auto shows a pad on a touch screen and hides
  it where there is a keyboard; swipes and keys always work. 2048's arrow pad and Align's
  buttons are the same pad: translucent 60–64px targets over the game's ground. Align's is
  the split — move and Hold under the left thumb, the rotates and drops under the right —
  beneath the well, never over it, and the well itself now takes a tap to rotate, a flick
  down to drop, a flick sideways to move. With the pad off, 2048's tiles take its room.
  (mock F Q3 + Q4, phase 7, play-surface)
- 2026-09-08 **every-game:** the stage carries the game's own ground — a pool of the board's
  colour under the board and a faint vignette at the edges, so the room around a felt table is
  green and the room around a mancala board is wood. The frame holds the hook; the colour is
  the game's (ADR-0003). (mock F Q2, phase 6, play-surface)
- 2026-09-08 **every-game:** on every poster, a setup choice with three or fewer options is a segmented
  control — one row of segments with the chosen option's note under it — instead of three
  44px lines, so the Trio Tumble and chess posters fit a 390×844 phone without scrolling.
  (mock F Q6, phase 5, play-surface)
- 2026-09-08 **chess:** the board is a set. A wooden frame with the ranks down its left and the
  files under it — outside the squares, turned with the board when you play Black — a shadow on
  the ground, and the last move ringed rather than boxed. Settings gains **Pieces**: Classic
  (the outlined set) or Bold (heavier, flat, with a shadow); the choice is remembered and never
  changes the game. On a phone the frame is a hairline gutter so the 44px squares still fit.
  (mock F Q8, phase 10b, play-surface)
- 2026-09-08 **cribbage:** the table plays Tuesday Night Rainfall. It had named nothing and
  so played the shelf's bed; of the four airier candidates it takes the one no other game
  names. (mock F Q9, phase 12, play-surface)
- 2026-09-05 **bubble:** the pieces are fruit. Six fruit — apple, blueberries, kiwi, grapes,
  orange, lemon — sit in glass bubbles, the loaded one in a launcher ring with the next in a
  dashed ring beside it; the launcher chip names the fruit for a screen reader. A fruit has
  its own shape as well as its own colour, so the pieces stay distinct however you see
  colour. (mock F Q7, phase 10a, play-surface)

- 2026-09-05 **mahjong:** the music is Porch Light Nocturne. Mahjong named no track of
  its own and played the shelf's bed. (mock F Q9, play-surface)

- 2026-09-04 **shelf:** the board fills the stage. Every grid board — Othello, checkers,
  chess, Drop 4, Dots and Boxes, 2048, Wyrdle, Blockdoku — now sizes from the room it has
  rather than the width of the window, so a desktop shows a board as tall as the stage and a
  phone a board as wide as it (Othello on a desktop went from 363px to 782px; 2048's tiles on
  a phone from 58px to 79px). Color Sort's tubes grow on a desktop and keep their phone size.
  The first-move hint sits in its own lane under the board instead of over its bottom row,
  and wraps instead of running off a phone. (mock F, play-surface)

- 2026-09-04 **shelf:** Play is always reachable on the front door. A game whose New game
  card is taller than the screen (Trio Tumble's nine options, Dots, chess on a phone) hid
  Play under the bottom edge; the card now scrolls behind a Play button that stays put.
  (mock F, play-surface)

- 2026-09-04 **orchard:** the crate is centred on a desktop and as tall as the stage. It had
  sat at the left edge since 2026-08-30 — a merge-conflict marker left in the stylesheet
  had disabled its layout rule; the stylesheet now refuses such markers. (mock F, play-surface)

## 2026-08

- 2026-08-30 **shelf:** Sign in at Bluesky works again. The sheet's Bluesky row failed with
  "Could not start sign-in: protected-resource failed: 404": `bsky.social` is an entryway —
  the sign-in server for a fleet of data servers — and does not publish the document a
  single-host provider (Blacksky, EuroSky, Northsky) does. Discovery now reads the entryway
  as the sign-in server when that document is missing, the order the reference atproto
  client uses. (signin-entryway)

- 2026-08-30 **chess:** a new game. Chess against The Engine at four levels, with
  the rules built fresh and verified by perft: castling by tapping the king two
  squares, en passant, promotion through a picker, and the draws (stalemate,
  threefold, fifty moves, insufficient material) applied by the game. Play White,
  Black (the board turns) or random; the seats show captured material and the last
  move in notation; Undo takes back a pair; a hint points at a move; a finished
  game is a verifiable, shareable record. Settings → Tutor explains your options
  in notation with an idea each and is honest about what it has proven; on a
  WebGPU device the experimental local-AI opponent (Ash) is there too. A "How to
  play" guide leads with what a new player gets wrong.
  (`plans/2026-08-30-plan-chess-vs-engine.md`)
- 2026-08-30 **mahjong:** a new game — Mahjong solitaire, tile matching. Tap a free tile
  (nothing on it, a long side open), then its match; flowers match any flower and seasons
  any season. Five boards on a ladder — Pond 36, Bridge 60, Fortress 88, Steps 112 and the
  144-tile Turtle — then the five in a cycle, endless; a daily Turtle everyone shares.
  Every deal is winnable by construction (the layout is peeled backwards and the peel
  becomes the dealt pairs), so is every shuffle, which re-deals what is left and goes in the
  record. Undo, a hint that says whether its pair is a proven line or a best guess, Classic
  or Large-print faces (no CJK font needed for the latter), a verification-forward win and
  a `?r=` share that re-verifies. (`plans/2026-08-30-plan-mahjong.md`)

- 2026-08-30 **color-sort:** the pour is a pour. The tube lifts, travels and tilts over
  its target, a stream bridges them while each unit leaves and arrives, and it returns —
  balls hop an arc, nuts unscrew off the thread and screw down onto the bolt (the bolt
  skin is now a bolt on a base plate, not a tube of hexagons). A tap during the return
  acts on the true board. Undo plays the pour back. A tube that fills drops its cap on,
  flashes, and chimes. **Pour speed** (Slow · Normal · Fast · Off) joins Settings; a
  reduced-motion preference picks Off until you choose. Sound is synthesised, a voice per
  skin, under the shelf's Sound row. (`plans/2026-08-29-plan-color-sort-redesign.md`, mock E)
- 2026-08-30 **color-sort:** Endless first. A bare land opens the poster on Endless level
  1 (four colours, six tubes); Daily is visible in the card and locked — "unlocks after 5
  solves · N to go" — then opens, with a Today's-puzzle chip on the poster while the
  default stays Endless. `?daily=1` is the deep link. Moves · par-or-level · best are the
  meters; Undo · Hint · New game · Restart the dock; tubes are 48px on a phone (they were
  43, under the tap floor). Your stats and the deal in progress are one record per game
  (`fun-record-<game>`), shaped for a lexicon, kept in this browser.
- 2026-08-30 **shelf:** sign in with your atmo provider. The header's ◎ opens the sheet
  ported from croft-pwa — Bluesky, Blacksky and EuroSky with Create account and Sign in,
  Northsky (invite only) and any handle behind Another provider. OAuth is PAR + PKCE +
  DPoP, no dependencies; `/signin/` is the callback. Signing in ties your local records to
  your DID; nothing is sent anywhere. Color Sort offers it under a result. Under 40rem the
  drawer toggle is the ☰ alone — the header was full.

- 2026-08-30 **shelf:** ⤢ is the real thing. Full screen asks the browser's Fullscreen
  API — the frame stays, the shelf bar goes, and leaving by Esc or a gesture un-presses
  the toggle — and where a browser has no API for a page (iOS Safari; Playwright's WebKit)
  it says so in a toast instead of pretending: "Full screen isn't available in this
  browser — install the app for it." A feature-detect, not a try/catch: on those browsers
  the function simply is not there. (`plans/2026-08-30-plan-game-frame.md` Phase 22, D5)
- 2026-08-30 **shelf:** the control surfaces the games used to draw for themselves are
  gone from `styles.css` — the Solitaire-era control bar, mode buttons and settings
  disclosure, Drop 4's turn bar, Align's slider row, Color Sort's action row, the Tier-2
  wrapped-game residue (3.4 KB) — and a unit test keeps them out of `src/` and the
  stylesheet. Cribbage's `.crib-turnbar` survives as the final table's scoreline.
  (`plans/2026-08-30-plan-game-frame.md` Phase 22)
- 2026-08-30 **looseends:** inside the frame. The poster is the home now — its own home
  screen is gone — and the Levels card (the dock's one verb) offers the next unsolved
  level, the level grid or the daily calendar; the level and the solved tally are the
  meters; the overlay HUD (back, droplets, hint) stays on the board; the tagline is a
  toast. Back from the grid or the calendar returns to the board. The continue card
  reopens the level you were on (a level is a short run of taps; it restarts).
  (`plans/2026-08-30-plan-game-frame.md` Phase 21)
- 2026-08-30 **align:** the board's height is now set in pixels from the room the pad
  leaves (a ResizeObserver), not by CSS percentage. `height: 100%` of the flexed row
  never settled on CI's Linux WebKit — the pad moved every frame and no tap was
  "stable" — while macOS WebKit and Chromium were fine. Same sizes as before on both.
- 2026-08-30 **orchard:** inside the frame. Score, best and the next fruit are the
  meters (told only when they change, not every frame); Daily or Free play is the New
  game card, and the chip says which; the rules sentence is a toast. A `?seed=` link is
  a free-play run of that seed, as on every other game. No continue card: the run is
  wall-clock physics, and the core hands out its record only at the end.
  (`plans/2026-08-30-plan-game-frame.md` Phase 20)
- 2026-08-30 **color-sort:** inside the frame. Moves and par are the meters and the chip
  says Daily or the level; Undo, Restart and Hint are dock verbs (Strict mode takes Undo
  away); Daily/Endless is the New game card; skin, fruit icons and Strict mode are in
  Settings; the rules and the no-moves-left notice are toasts. Leave mid-game and the
  continue card replays every pour. (`plans/2026-08-30-plan-game-frame.md` Phase 19)
- 2026-08-30 **shelf:** a choice in the settings sheet no longer loses its selection.
  The sheet's radios were named by row id, and the frame renders a game's preferences
  twice (the phone's sheet, and the rail's inline panel rebuilt on every update) — one
  radio group across both copies, so the hidden copy unchecked the visible one. Seen as a
  skin pick that "did not change its state" and as a CI-only unchecked peg-board mode on
  Cribbage. Each sheet render now has its own group.
- 2026-08-30 **align:** inside the frame. Score, level and lines are the meters (told only
  when they change, not every frame); Marathon (daily), a new Marathon or Sprint 40 is the
  New game card, and the chip says which; vibration and the left/right speed are in
  Settings; the rules sentence is a toast. The board gives up height on a short phone so
  the touch pad stays on screen — at 390×844 the column was 83px taller than the stage
  and a tap on the pad scrolled the board 46px — and keeps its aspect on both engines
  (WebKit squashed it under a plain max-height). No continue card yet: the core exposes
  its input log only at the end of a run. (`plans/2026-08-30-plan-game-frame.md` Phase 18)
- 2026-08-30 **2048:** inside the frame. Score and best tile are the meters; today's board
  or a fresh one is the New game card, and the chip says which; the rules sentence is a
  toast; the "+N" floats from the board's top edge. Leave mid-game and the continue card
  replays every slide. (`plans/2026-08-30-plan-game-frame.md` Phase 17)
- 2026-08-30 **bubble:** inside the frame. Three fixed meters — the level (or shots left),
  the score, and a clock slot that reads "—" until the practice timer is on (bubbles left,
  in Classic) — so toggling the timer moves nothing; Levels/Classic and Daily/New board
  are the New game card; the aim guide, the timer and the four aim tunables with their
  live demos are in Settings; the launcher chip, the progress bar and the drop countdown
  stay beside the board. Leave mid-game and the continue card replays every shot.
  (`plans/2026-08-30-plan-game-frame.md` Phase 16)
- 2026-08-30 **frame:** a game page is exactly one viewport tall, and the frame clips its
  own overflow. Measured at 390×844, Bubble's page was 893px — tapping Fire scrolled the
  page and the board jumped 123px; and at 1280×800 the rail's inline settings ran every
  game page past the viewport (240px on Bubble, 28px on Dots). Bubble's canvas now
  shrinks to the stage (floor 16rem) so the aim bar and Fire stay on screen.
  (`plans/2026-08-30-plan-game-frame.md` Phase 16)
- 2026-08-30 **cribbage:** inside the frame. Seats carry the scores and whose crib it is;
  Difficulty and which way the table faces are the New game card; the tutor, counting your
  own hands (muggins) and the peg-board mode are in Settings; the rules sentence is a
  toast; the status line under the table keeps its height. The phase verbs — throw, go,
  the count — stay on the table, where the cards are. Leave mid-game and the continue
  card replays every code both seats played.
  (`plans/2026-08-30-plan-game-frame.md` Phase 15)
- 2026-08-30 **shelf:** every game's start screen is the poster again — the splash art,
  the title, the pitch and Play over the whole frame. It had been rendering as a 46px
  bordered strip with the art cropped away in both palettes: the setup sheet's Start
  button and the start screen shared one CSS class, and the button's height won. The
  e2e now measures the poster's height rather than asserting it is visible.
- 2026-08-30 **shelf:** the Placeholder "game" is off the site — no `/placeholder/`
  page, not in the drawer, not in the bundle. It is the frame's test fixture and stays
  one: the unit and e2e runs build it in under `FUN_DEV_GAMES=1`.
- 2026-08-30 **furrow:** inside the frame. Seats carry the stores and say "go again" when a
  seed lands in a store; Difficulty is the New game card; the tutor and Millet, the local-AI
  opponent, are in Settings with the measured disclosure on the row; the rules sentence
  and the banter are toasts; the status line below the board keeps its height instead of
  collapsing. Leave mid-game and the continue card replays the sowing.
  (`plans/2026-08-30-plan-game-frame.md` Phase 14)
- 2026-08-30 **dots:** inside the frame. Seats carry the box counts, and "goes again" is
  said on the seat that keeps the turn rather than as a sentence that appeared under the
  lattice; Difficulty and your seat are the New game card; the tutor and the local-AI
  opponent are in Settings with the download disclosed on the row. Leave mid-game and
  the continue card replays the edges. (`plans/2026-08-30-plan-game-frame.md` Phase 13)
- 2026-08-30 **checkers:** inside the frame, the Othello shape: two seats with piece counts
  and whose move it is (The Engine’s pulses while it thinks), Difficulty and your men on
  the start screen and the New game sheet, the tutor and the local-AI opponent in
  Settings, the rules sentence and the banter as toasts, the fanfare under the final
  board. Leave mid-game and the continue card replays it.
  (`plans/2026-08-30-plan-game-frame.md` Phase 12)
- 2026-08-30 **drop4:** inside the frame. Two seats above the board say who is who and whose
  move it is — The Engine’s pulses while it thinks, instead of a "thinking…" word that
  wrapped the turn bar; Difficulty and your mark are the start screen’s card and the New
  game sheet; the tutor and the local-AI opponent are in Settings; the goal sentence and
  Chip’s banter are toasts. Leave mid-game and the continue card replays it.
  (`plans/2026-08-30-plan-game-frame.md` Phase 11)
- 2026-08-30 **blockdoku:** inside the frame. Score, best and streak are the meters; Undo,
  Hint (or I’m stuck) and New board are the buttons; today’s board versus a new one and
  the difficulty (which restarts, so it belongs there) are the New board card. The
  instruction banner that re-wrote itself above the board every time you picked a piece
  up is a one-time toast. Leave a board and the continue card replays your placements.
  (`plans/2026-08-30-plan-game-frame.md` Phase 10)
- 2026-08-30 **wyrdle:** inside the frame. Guesses left is the meter, Hint (or I’m done)
  and New word are the buttons under the keyboard, today’s word versus a new one is the
  start screen’s card — and "Not in word list" is a toast over the grid, not a bar that
  shoved it down for a second and a half. Leave mid-word and the continue card brings
  your guesses back. (`plans/2026-08-30-plan-game-frame.md` Phase 9)
- 2026-08-30 **trio-tumble:** inside the frame — thirteen pills in four rows above the board
  are now one chip ("Campaign · 3 of 6", "Clear jelly · Today’s"), three meters, and
  Hint, Restart (in the campaign) and New board under the board. Board, objective and
  level are chosen on the start screen or the New board card; locked levels show as
  locked. Leave any board and come back to the bare URL to continue it.
  (`plans/2026-08-30-plan-game-frame.md` Phase 8)
- 2026-08-30 **solitaire:** inside the frame. Moves, cards in stock and cards home are the
  meters above the felt; Undo, Hint (or I’m stuck) and New deal are the buttons under it;
  Today’s deal versus a new deal is chosen on the start screen or the New deal sheet;
  Auto-play is in Settings. Leave a deal and come back to the bare URL: the continue card
  says "7 moves · 3 of 52 home" and Continue replays it, assistance and all.
  (`plans/2026-08-30-plan-game-frame.md` Phase 7)
- 2026-08-30 **othello:** the first game inside the frame. Two seats above the board say
  who is who, the score, and whose move it is — The Engine's seat pulses while it thinks
  instead of a line of text appearing; Difficulty and which disc you play moved to the
  start screen and the New game sheet; the tutor and the local-AI opponent are in
  Settings; the opening hint is a passing toast. Leave a game and come back to the bare
  URL and the continue card says "Move 14 · you lead 9–4" — Continue replays it. And the
  board no longer moves while you play: it did, by 24.8px, on every engine turn on a
  phone. (`plans/2026-08-30-plan-game-frame.md` Phase 6)
- 2026-08-30 **shelf:** the game frame arrives — one structure for every game page, with
  fixed-height bands (game bar, meters, dock) around the board so nothing above it can
  move while you play. Every game page now renders inside it: the shelf header is one row
  again on a phone (it wrapped to two on every game page), and *How to play* / *open in a
  new tab* moved into the game bar's ⋯ menu. On a desktop window the frame's controls
  stand up as a rail beside the board — verbs, the game's setup read-only, and every
  setting inline; on a phone, Settings opens a bottom sheet with the shared rows (Hints,
  Declare assistance, Sound, and a new *Controls on the left* that moves the rail to the
  left of the board and reverses the dock's buttons) first and the game's own second. The
  games' own controls migrate one at a time. And every game now opens on a **start
  screen** — the game's splash, its name, one line, Play — or, if you left a game
  unfinished, a continue card with where you were; a shared `?r=` link and any other
  deep link still open straight onto the board. The home page's *Continue* reads the same
  record and says where you were ("Move 14 · you lead 9–4") instead of only naming the game. Also: a game page's tab now reads the game's name ("Trio Tumble: Jewel Drop")
  rather than its slug. (`plans/2026-08-30-plan-game-frame.md` Phases 1–2)
- 2026-08-30 **shelf:** three more pieces in the library — *Porcelain Afternoon*, *The
  Last Cab Home*, *Tuesday Night Rainfall* (each about three minutes, so they play out
  rather than loop). No game names them by default yet; they are in the track list.
- 2026-08-29 **shelf:** a music transport in the header — previous, play/pause, the
  track's name, next. The name drops down the whole list, headed by *Couple tracks to
  games*: on (the default), opening a game starts its own track; off, the shelf plays
  whatever you last picked, everywhere. Play/pause is the same switch as the appearance
  sheet's Music toggle. A piece that ends advances. On a phone prev/next move into the
  list and the name truncates. (`plans/2026-08-29-plan-music-bar.md`)
- 2026-08-29 **cribbage:** a real peg board — three streets of forty holes across the middle
  of the table, two pegs a side that leapfrog and walk hole by hole as the score ticks,
  the engine's hand above and yours below (Settings can swap them), and the whole table
  centred: a missing comment opener in the stylesheet had been swallowing the layout rule
  since the game shipped. Settings → Peg board also offers two compact bars, or no board
  during the deal and a replay of its pegging when the deal ends, for a phone's screen.
- 2026-08-29 **cribbage:** real art — the home tile shows the commissioned icon in place of
  the placeholder sketch, and portrait + landscape splash sources are filed for the
  launch-screen step when the manifest arrives (`TODO/pwa.md`).
- 2026-08-29 **cribbage:** a settings panel opened while the engine is still moving no
  longer snaps shut when its move lands — the same re-render defect Dots had, now covered
  by the shared fix. (`plans/2026-08-29-plan-cribbage-vs-engine.md`, post-landing)
- 2026-08-29 **cribbage:** the first hidden-information game, played against the engine —
  The Engine by default, a persona slot wired as in furrow; a game is worth 1, a skunk 2, a
  double skunk 3; manual counting is a setting and counting is a Claim move. Phase 4 closed
  the mutation survivors and split the browser suite at its fast seam.
- 2026-08-29 **shelf:** a re-render does not discard what the player did — the tutor's
  reading survives, the panel the player opened stays open.
- 2026-08-29 **shelf:** Tier 2 is purged — the tier, its machinery, and its last exclusion.
- 2026-08-29 **shelf:** the accessibility matrix is one test per game; the e2e split is one
  job per browser engine so a failure names the engine, and it is recorded why the split
  must not be consolidated for speed.
- 2026-08 **orchard:** the native game, the record, and the wrap retired; the crate covers
  itself, not just the boundary; the cross-build check runs — and it never did before.
- 2026-08 **shelf:** skins subsume themes — `data-theme` is gone, light and dark are registry
  entries, and a skin restyles chrome roles only (board surfaces and per-game palettes stay
  outside its reach: `docs/adr/0001-chrome-and-game-tokens.md`).
- 2026-08 **sinker:** a dig-a-path physics puzzle joins the shelf; Astray, HexGL and Clumsy
  Bird are removed, and the rest get portrait splashes.
