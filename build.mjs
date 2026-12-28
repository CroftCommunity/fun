// Static build for fun.croft.ing (front-plan Phase 1): esbuild-bundle the
// vanilla-TS chrome into one app.js, then emit a per-game static entry page
// (`/<id>/index.html`) plus the home page (`/`). Per-game static pages give
// clean, shareable, new-tab-able URLs with no client router or Pages 404 hack.
// A second bundle (how-to.js) powers the shared "How to play" page (`/how-to/`).
import { build } from "esbuild";
import { skinInit } from "./tools/skin-init.mjs";
import { GAME_PAGES as registryPages, readRegistryTitles } from "./tools/registry-titles.mjs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readTallyEndpoint } from "croft-pwa/tally";

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "dist");

// Game entry pages: "" is the home/drawer page (no game mounted); the rest carry
// <body data-game> so the chrome knows what to mount. The list and each page's
// name are READ FROM src/registry.ts (tools/registry-titles.mjs), so a game
// registered without a page — or a page without a game — cannot happen, and the
// tab reads the game's name rather than its slug.
// Dev fixtures (the placeholder game) get a page and ride into the bundle only when
// the caller sets FUN_DEV_GAMES=1 — the unit and e2e runs do; the deploy build does
// not. Substituted into the bundle as a literal so the browser never touches `process`.
const DEV_GAMES = process.env.FUN_DEV_GAMES === "1";
// Where the published site sends its usage reports (src/usage/app.ts). Unset for every build
// but the main-branch deploy; the library refuses a value that is not a receiver's address.
const TALLY = readTallyEndpoint(process.env.TALLY_ENDPOINT);
const REGISTRY_SOURCE = await readFile(join(root, "src/registry.ts"), "utf8");
const TITLES = readRegistryTitles(REGISTRY_SOURCE, { devGames: DEV_GAMES });
const GAME_PAGES = ["", ...registryPages(REGISTRY_SOURCE, { devGames: DEV_GAMES })];

// Tier-2 wrapped games: their vendored bundle ships under src/games/<id>/vendor/
// and is served at /<id>/vendor/ for the sandboxed iframe to load same-origin.


// Pre-paint skin resolution: set [data-skin] before first paint so a palette
// never flashes. GENERATED from src/skins.ts rather than hand-kept, because the
// script and the module must agree on the answer and two hand-kept lists are
// exactly the pair that drifts — tests/skin-init.test.ts runs the emitted script
// and asserts it lands where resolveSkin does.
const SKIN_INIT = skinInit(await readFile(join(root, "src/skins.ts"), "utf8"));

function page({ title, dataAttr = "", base, script, appDiv = false }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <meta name="description" content="fun.croft.ing — the Croft games pond, a determinism-first local-first game shelf." />
    <meta name="theme-color" content="#1f5c3f" />
    <script>${SKIN_INIT}</script>
    <link rel="stylesheet" href="${base}styles.css" />
  </head>
  <body${dataAttr}>
    ${appDiv ? '<div id="app"></div>\n    ' : ""}<script type="module" src="${base}${script}"></script>
  </body>
</html>
`;
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

await build({
  entryPoints: [join(root, "src/main.ts"), join(root, "src/how-to-page.ts"), join(root, "src/usage-page.ts")],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: true,
  outdir: dist,
  entryNames: "[name]",
  define: {
    "process.env.FUN_DEV_GAMES": JSON.stringify(DEV_GAMES ? "1" : ""),
    __TALLY_ENDPOINT__: JSON.stringify(TALLY.endpoint),
  },
});
// esbuild names outputs after their entry file; rename to the referenced names.
async function rename(from, to) {
  await cp(join(dist, from), join(dist, to));
  await rm(join(dist, from));
  if (await exists(join(dist, `${from}.map`))) {
    await cp(join(dist, `${from}.map`), join(dist, `${to}.map`));
    await rm(join(dist, `${from}.map`));
  }
}
await rename("main.js", "app.js");
await rename("how-to-page.js", "how-to.js");
await rename("usage-page.js", "usage.js");

// Embedded WebLLM runtime — a SEPARATE bundle at /vendor/webllm.js so the
// experimental local-AI opponent's library ships from our own origin (never a
// third-party CDN: offline-capable PWA + no CDN-served executable code).
// WebLLMRuntime dynamic-imports it by URL, lazily, only when the toggle fires —
// so it is NOT in app.js and non-AI games never load it.
await build({
  entryPoints: [join(root, "src/harness/webllm-vendor.ts")],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: false, // a third-party lib chunk — no need to ship its 6MB map
  platform: "browser",
  outfile: join(dist, "vendor", "webllm.js"),
});

// The browser AI-scoring harness (P6) — a SEPARATE bundle at /vendor/harness.js
// that the standalone trial driver (tools/harness-trial.mjs) imports into a real
// WebGPU page to measure the shipped hybrid vs the engine. Never in app.js.
await build({
  entryPoints: [join(root, "src/harness/harness-trial-entry.ts")],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: false,
  platform: "browser",
  outfile: join(dist, "vendor", "harness.js"),
});

// One stylesheet: tokens (the only hex) then components. The pre-paint script
// has already set [data-theme] by the time this loads.
const tokensCss = await readFile(join(root, "tokens.css"), "utf8");
const stylesCss = await readFile(join(root, "styles.css"), "utf8");
// The usage panel's own layout comes with the library; the shelf's rules follow and win.
const panelCss = await readFile(fileURLToPath(import.meta.resolve("croft-pwa/tally/panel.css")), "utf8");
await writeFile(join(dist, "styles.css"), `${tokensCss}\n${panelCss}\n${stylesCss}`);
if (await exists(join(root, "CNAME"))) await cp(join(root, "CNAME"), join(dist, "CNAME"));

// The solitaire wasm binding (built by `npm run build:wasm` with the rustup
// toolchain — see tools/build-wasm.sh). Copied to /solitaire.wasm for fetch.
const wasm = join(root, "target/wasm32-unknown-unknown/release/solitaire_wasm.wasm");
if (await exists(wasm)) await cp(wasm, join(dist, "solitaire.wasm"));
else missingArtifact("note: solitaire.wasm not built yet — run `npm run build:wasm` (Phase D needs it)");

const m3wasm = join(root, "target/wasm32-unknown-unknown/release/trio_tumble_wasm.wasm");
if (await exists(m3wasm)) await cp(m3wasm, join(dist, "trio-tumble.wasm"));
else missingArtifact("note: trio-tumble.wasm not built yet — run `npm run build:wasm` (Trio Tumble needs it)");

const bwasm = join(root, "target/wasm32-unknown-unknown/release/bubble_wasm.wasm");
if (await exists(bwasm)) await cp(bwasm, join(dist, "bubble.wasm"));
else missingArtifact("note: bubble.wasm not built yet — run `npm run build:wasm` (bubble needs it)");

const orchwasm = join(root, "target/wasm32-unknown-unknown/release/orchard_wasm.wasm");
if (await exists(orchwasm)) await cp(orchwasm, join(dist, "orchard-drop.wasm"));
else missingArtifact("note: orchard-drop.wasm not built yet — run `npm run build:wasm`");

const wywasm = join(root, "target/wasm32-unknown-unknown/release/wyrdle_wasm.wasm");
if (await exists(wywasm)) await cp(wywasm, join(dist, "wyrdle.wasm"));
else missingArtifact("note: wyrdle.wasm not built yet — run `npm run build:wasm` (wyrdle needs it)");

const t48wasm = join(root, "target/wasm32-unknown-unknown/release/twenty48_wasm.wasm");
if (await exists(t48wasm)) await cp(t48wasm, join(dist, "2048.wasm"));
else missingArtifact("note: 2048.wasm not built yet — run `npm run build:wasm` (2048 needs it)");

const d4wasm = join(root, "target/wasm32-unknown-unknown/release/drop4_wasm.wasm");
if (await exists(d4wasm)) await cp(d4wasm, join(dist, "drop4.wasm"));
else missingArtifact("note: drop4.wasm not built yet — run `npm run build:wasm` (drop4 needs it)");

const owasm = join(root, "target/wasm32-unknown-unknown/release/othello_wasm.wasm");
if (await exists(owasm)) await cp(owasm, join(dist, "othello.wasm"));
else missingArtifact("note: othello.wasm not built yet — run `npm run build:wasm` (othello needs it)");

const dtwasm = join(root, "target/wasm32-unknown-unknown/release/dots_wasm.wasm");
if (await exists(dtwasm)) await cp(dtwasm, join(dist, "dots.wasm"));
else missingArtifact("note: dots.wasm not built yet — run `npm run build:wasm` (dots needs it)");
const fuwasm = join(root, "target/wasm32-unknown-unknown/release/furrow_wasm.wasm");
if (await exists(fuwasm)) await cp(fuwasm, join(dist, "furrow.wasm"));
else missingArtifact("note: furrow.wasm not built yet — run `npm run build:wasm` (furrow needs it)");
const crwasm = join(root, "target/wasm32-unknown-unknown/release/cribbage_wasm.wasm");
if (await exists(crwasm)) await cp(crwasm, join(dist, "cribbage.wasm"));
else missingArtifact("note: cribbage.wasm not built yet — run `npm run build:wasm` (cribbage needs it)");
const wtwasm = join(root, "target/wasm32-unknown-unknown/release/wordtree_wasm.wasm");
if (await exists(wtwasm)) await cp(wtwasm, join(dist, "wordtree.wasm"));
else missingArtifact("note: wordtree.wasm not built yet — run `npm run build:wasm` (wordtree needs it)");
const ckwasm = join(root, "target/wasm32-unknown-unknown/release/checkers_wasm.wasm");
if (await exists(ckwasm)) await cp(ckwasm, join(dist, "checkers.wasm"));
else missingArtifact("note: checkers.wasm not built yet — run `npm run build:wasm` (checkers needs it)");
const chwasm = join(root, "target/wasm32-unknown-unknown/release/chess_wasm.wasm");
if (await exists(chwasm)) await cp(chwasm, join(dist, "chess.wasm"));
else missingArtifact("note: chess.wasm not built yet — run `npm run build:wasm` (chess needs it)");

const alwasm = join(root, "target/wasm32-unknown-unknown/release/align_wasm.wasm");
if (await exists(alwasm)) await cp(alwasm, join(dist, "align.wasm"));
else missingArtifact("note: align.wasm not built yet — run `npm run build:wasm` (align needs it)");

const bdwasm = join(root, "target/wasm32-unknown-unknown/release/blockdoku_wasm.wasm");
if (await exists(bdwasm)) await cp(bdwasm, join(dist, "blockdoku.wasm"));
else missingArtifact("note: blockdoku.wasm not built yet — run `npm run build:wasm` (blockdoku needs it)");

const lewasm = join(root, "target/wasm32-unknown-unknown/release/looseends_wasm.wasm");
if (await exists(lewasm)) await cp(lewasm, join(dist, "looseends.wasm"));
else missingArtifact("note: looseends.wasm not built yet — run `npm run build:wasm` (loose ends needs it)");

const mjwasm = join(root, "target/wasm32-unknown-unknown/release/mahjong_wasm.wasm");
if (await exists(mjwasm)) await cp(mjwasm, join(dist, "mahjong.wasm"));
else missingArtifact("note: mahjong.wasm not built yet — run `npm run build:wasm` (mahjong needs it)");

const cswasm = join(root, "target/wasm32-unknown-unknown/release/color_sort_wasm.wasm");
if (await exists(cswasm)) await cp(cswasm, join(dist, "color-sort.wasm"));
else missingArtifact("note: color-sort.wasm not built yet — run `npm run build:wasm` (color-sort needs it)");

// The winnable-daily pack (Phase S) — served static so the daily mode and the
// E2E win-path fixture can fetch it. `payload[0]` is the win-path fixture.
const pack = join(root, "games/solitaire/daily-pack.json");
if (await exists(pack)) await cp(pack, join(dist, "daily-pack.json"));
else missingArtifact("note: daily-pack.json missing — solitaire's daily mode needs it (Phase S)");

// The Trio Tumble clear-the-blockers winnable-daily pack (served static so the
// blockers daily mode and its E2E win-path fixture can fetch it).
const m3pack = join(root, "games/trio-tumble/blockers-pack.json");
if (await exists(m3pack)) await cp(m3pack, join(dist, "trio-tumble-blockers-pack.json"));
else missingArtifact("note: trio-tumble-blockers-pack.json missing — Trio Tumble's clear-the-blockers daily needs it");

const m3jpack = join(root, "games/trio-tumble/jelly-pack.json");
if (await exists(m3jpack)) await cp(m3jpack, join(dist, "trio-tumble-jelly-pack.json"));
else missingArtifact("note: trio-tumble-jelly-pack.json missing — Trio Tumble's clear-the-jelly daily needs it");

const m3ipack = join(root, "games/trio-tumble/ingredients-pack.json");
if (await exists(m3ipack)) await cp(m3ipack, join(dist, "trio-tumble-ingredients-pack.json"));
else missingArtifact("note: trio-tumble-ingredients-pack.json missing — Trio Tumble's ingredients daily needs it");

const m3cpack = join(root, "games/trio-tumble/checklist-pack.json");
if (await exists(m3cpack)) await cp(m3cpack, join(dist, "trio-tumble-checklist-pack.json"));
else missingArtifact("note: trio-tumble-checklist-pack.json missing — Trio Tumble's checklist (orders) daily needs it");

const m3opack = join(root, "games/trio-tumble/obstacles-pack.json");
if (await exists(m3opack)) await cp(m3opack, join(dist, "trio-tumble-obstacles-pack.json"));
else missingArtifact("note: trio-tumble-obstacles-pack.json missing — Trio Tumble's clear-the-obstacles daily needs it");

// The Trio Tumble campaign ladder (curated levels over verifiable seeds) — served
// static so the campaign mode and its E2E can fetch it.
const m3campaign = join(root, "games/trio-tumble/campaign-pack.json");
if (await exists(m3campaign)) await cp(m3campaign, join(dist, "trio-tumble-campaign-pack.json"));
else missingArtifact("note: trio-tumble-campaign-pack.json missing — Trio Tumble's campaign needs it");

// The bubble-shooter clear-the-board winnable-daily pack (served static so the
// daily mode and its E2E win-path fixture can fetch it).
const bpack = join(root, "games/bubble/daily-pack.json");
if (await exists(bpack)) await cp(bpack, join(dist, "bubble-daily-pack.json"));
else missingArtifact("note: bubble-daily-pack.json missing — bubble's daily mode needs it (B4)");

// The Wyrdle answer daily-pack (served static so the daily mode and the E2E
// win-path fixture can fetch it). `payload.fixture` is the win-path fixture.
const wypack = join(root, "games/wyrdle/daily-pack.json");
if (await exists(wypack)) await cp(wypack, join(dist, "wyrdle-daily-pack.json"));
else missingArtifact("note: wyrdle-daily-pack.json missing — wyrdle's daily mode needs it (W3)");

const t48pack = join(root, "games/2048/daily-pack.json");
if (await exists(t48pack)) await cp(t48pack, join(dist, "2048-daily-pack.json"));
else missingArtifact("note: 2048-daily-pack.json missing — 2048's daily mode needs it (T3)");

const bdpack = join(root, "games/blockdoku/daily-pack.json");
if (await exists(bdpack)) await cp(bdpack, join(dist, "blockdoku-daily-pack.json"));
else missingArtifact("note: blockdoku-daily-pack.json missing — blockdoku's daily mode needs it (B9)");

// Static assets: how-to screenshots (regenerated by `npm run guide:shots`) and
// the self-hosted display font.
const assets = join(root, "assets");
if (await exists(assets)) await cp(assets, join(dist, "assets"), { recursive: true });

// Per-game assets: src/games/<id>/assets -> dist/<id>/assets. A game's own art
// lives with the game (CLAUDE.md "Game isolation"), unlike the shelf-level
// assets/ tree above. tests/art.test.ts asserts the registry's `cover: true`
// claims match what is actually on disk, in both directions.
for (const id of GAME_PAGES.filter(Boolean)) {
  const from = join(root, "src", "games", id, "assets");
  if (await exists(from)) await cp(from, join(dist, id, "assets"), { recursive: true });
}

// Tier-2 vendored bundles: copy src/games/<id>/vendor -> dist/<id>/vendor so the
// wrapped game's sandboxed iframe loads it same-origin (no runtime third-party
// fetch — every asset is ours, served from our origin).


for (const id of GAME_PAGES) {
  const dir = id ? join(dist, id) : dist;
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "index.html"),
    page({
      title: id ? `Croft · fun — ${TITLES[id]}` : "Croft · fun",
      dataAttr: id ? ` data-game="${id}"` : "",
      base: id ? "/" : "./",
      script: "app.js",
    }),
  );
}

// Sign-in (plan 2026-08-29 color-sort redesign, D8/D10): the OAuth callback page
// and the hosted client metadata that IS the client_id when deployed.
await mkdir(join(dist, "signin"), { recursive: true });
await writeFile(
  join(dist, "signin", "index.html"),
  page({ title: "Croft · fun — signing in", dataAttr: ' data-page="signin"', base: "/", script: "app.js" }),
);
await cp(join(root, "client-metadata.json"), join(dist, "client-metadata.json"));

// What the shelf counts, published as plain data (tests/usage-registry.test.ts holds the
// file to src/usage/registry.ts, which is what the pages count by).
await cp(join(root, "tally-registry.json"), join(dist, "tally-registry.json"));

// The shared "How to play" page (reads ?game=<id>).
await mkdir(join(dist, "how-to"), { recursive: true });
await writeFile(
  join(dist, "how-to", "index.html"),
  page({ title: "Croft · fun — how to play", base: "/", script: "how-to.js", appDiv: true }),
);

// What the shelf counts, and turning sharing off.
await mkdir(join(dist, "usage"), { recursive: true });
await writeFile(
  join(dist, "usage", "index.html"),
  page({ title: "Croft · fun — usage data", base: "/", script: "usage.js", appDiv: true }),
);

console.log(`built app.js + how-to.js + usage.js + ${GAME_PAGES.length + 2} pages -> dist/`);

/**
 * A built artifact (a wasm module, a daily pack) is missing. Locally that is a note — a developer working on one
 * game need not build the others. Under CI it is an error: the e2e shards download
 * the modules from the `wasm` job, and a shard that lost its artifact would
 * otherwise serve a shelf with no engines and pass whatever tests it could.
 */
function missingArtifact(note) {
  if (process.env.CI) throw new Error(note.replace(/^note: /, "CI: "));
  console.warn(note);
}

async function exists(p) {
  const { access } = await import("node:fs/promises");
  return access(p).then(() => true).catch(() => false);
}
