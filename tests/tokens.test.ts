//! Token discipline (Phase E), mirroring croft-pwa: `tokens.css` is the ONLY
//! file that may hold raw hex, and every text/UI colour pair must clear WCAG AA
//! in BOTH themes. The ratios are load-bearing — a future colour tweak that
//! breaks a floor fails the gate rather than shipping an illegible surface.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { SKINS } from "../src/skins.js";

// Resolve from the repo root (vitest's cwd) rather than import.meta.url, which
// the transform can rebase away from the real file.
function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

const HEX = /#[0-9a-fA-F]{3,8}\b/g;

describe("hex is confined to tokens.css", () => {
  it("styles.css references semantic tokens only (no raw hex)", () => {
    expect(read("styles.css").match(HEX) ?? []).toEqual([]);
  });

  it("tokens.css is where the palette lives", () => {
    expect((read("tokens.css").match(HEX) ?? []).length).toBeGreaterThan(10);
  });
});

function relLuminance(hex: string): number {
  const n = hex.replace("#", "");
  const ch = [0, 2, 4].map((i) => {
    const v = parseInt(n.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function ratio(a: string, b: string): number {
  const la = relLuminance(a);
  const lb = relLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

const css = read("tokens.css");

// Each SKIN carries exactly one palette (src/skins.ts). Resolving one means
// doing what the cascade does: start from `:root`, then apply every block whose
// selector list names this skin, in source order.
//
// It is NOT a slice between two markers. Since M4 the game palettes are shared
// by every dark skin through a GROUPED selector —
// `[data-skin="worlds-dark"], [data-skin="pond-dark"]` — precisely so the dark
// game values are not hand-synced across families, which is the drift ADR-003
// removed. A slicing parser reads that group as an empty block and grades the
// wrong thing while staying green.
function blocks(source: string): Array<{ selector: string; decls: Record<string, string> }> {
  const out: Array<{ selector: string; decls: Record<string, string> }> = [];
  // Strip comments first: without this the "selector" captured for the first
  // block is the whole file header, and `:root` never matches at its end.
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const decls: Record<string, string> = {};
    for (const d of (m[2] as string).matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) {
      decls[d[1] as string] = d[2] as string;
    }
    out.push({ selector: (m[1] as string).trim(), decls });
  }
  return out;
}

const BLOCKS = blocks(css);

function scope(skin: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const b of BLOCKS) {
    const isRoot = /(^|,)\s*:root\s*$/.test(b.selector);
    const namesSkin = b.selector.includes(`[data-skin="${skin}"]`);
    if (isRoot || namesSkin) Object.assign(map, b.decls);
  }
  return map;
}

// [foreground token, background token, floor]
const PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ["ink", "bg", 4.5],
  ["ink-muted", "bg", 4.5],
  ["ink", "surface", 4.5],
  ["ink-muted", "surface", 4.5],
  ["link", "bg", 4.5],
  ["accent-ink", "accent", 4.5],
  ["active-ink", "active", 4.5],
  ["danger-ink", "danger", 4.5],
  ["danger", "surface", 4.5],
  ["suit-red", "card", 4.5],
  ["suit-black", "card", 4.5],
  ["felt-ink", "felt", 3], // labels/hints on the felt table — UI/large floor
  // The home page (M3) puts --active on both grounds as text: the shelf
  // layout's group label, and the "opened today" mark on a surface pill.
  // Recorded here because a pair nothing asserts is a pair that can rot —
  // axe caught --accent used the same way at 2.13:1 in the light palette.
  ["active", "bg", 4.5],
  ["active", "surface", 4.5],
  ["focus", "bg", 3], // focus ring is a UI indicator
  ["gem-0", "surface", 3], // Trio Tumble gem glyphs on their tile — large-glyph floor
  ["gem-1", "surface", 3],
  ["gem-2", "surface", 3],
  ["gem-3", "surface", 3],
  ["gem-4", "surface", 3],
  ["gem-5", "surface", 3],
  ["wy-correct-ink", "wy-correct", 4.5], // Wyrdle tile letters on their state fill
  ["wy-present-ink", "wy-present", 4.5],
  ["wy-absent-ink", "wy-absent", 4.5],
  ["t48-lo-ink", "t48-lo", 3], // 2048 tile numerals (large + bold → large-glyph floor)
  ["t48-mid-ink", "t48-mid", 3],
  ["t48-hi-ink", "t48-hi", 3],
  ["t48-max-ink", "t48-max", 3],
  ["d4-x", "d4-slot", 3], // Drop 4 discs must read against the empty slot (UI floor)
  ["d4-o", "d4-slot", 3],
  ["chk-a", "chk-dark", 3], // checkers men must read on the playable dark square
  ["chk-b", "chk-dark", 3],
  ["chk-legal", "chk-dark", 3], // the tap-target hint is a UI indicator
  // Chess: pieces stand on both square colours. A white piece reads by its
  // outline, a black piece by its fill; the three markers are UI indicators.
  ["chs-a-ink", "chs-light", 3],
  ["chs-a-ink", "chs-dark", 3],
  ["chs-b", "chs-light", 3],
  ["chs-b", "chs-dark", 3],
  ["chs-legal", "chs-light", 3],
  ["chs-legal", "chs-dark", 3],
  ["chs-check", "chs-light", 3],
  ["chs-check", "chs-dark", 3],
  ["chs-last", "chs-light", 3],
  ["chs-last", "chs-dark", 3],
  // The set's coordinates sit on the wooden frame (phase 10b) — small text, so 4.5.
  ["chs-frame-ink", "chs-frame", 4.5],
  ["chs-frame-ink", "chs-frame-deep", 4.5],
  // Dots and Boxes: the two sides' edges and box fills read against the paper,
  // and the box mark reads against the fill. The mark is painted in the paper
  // colour, which inverts with the theme, so one pair per side covers both.
  ["dots-a", "dots-paper", 4.5],
  ["dots-b", "dots-paper", 4.5],
  ["dots-ink", "dots-paper", 3], // the lattice dots are a UI element
  ["dots-hint", "dots-paper", 3], // the legal-edge hint is a UI indicator
  // Furrow: the seed counts are numerals on a pit well, so they take the text
  // floor. The two sides' colours are rims and store fills against the board, so
  // they take the UI floor -- and they are reinforced by a mark (▲ / ●), which is
  // what actually carries ownership at a glance. The landing and legal colours
  // are two *different* indicators on the same well, and both must clear the UI
  // floor there: a hint that only reads by hue would be no hint at all.
  ["fur-seed", "fur-well", 4.5],
  ["fur-a", "fur-board", 3],
  ["fur-b", "fur-board", 3],
  ["fur-landing", "fur-well", 3],
  ["fur-legal", "fur-well", 3],
  ["wt-mark-ink", "wt-square", 4.5],
  ["wt-mark-ink", "wt-leaf", 4.5],
  ["wt-mark-ink", "wt-blossom", 4.5],
  ["wt-mark-ink", "wt-branch", 4.5],
  ["wt-mark-ink", "wt-crown", 4.5],
  ["wt-mark-ink", "wt-seed", 4.5],
  ["wt-tile-ink", "wt-tile", 4.5],
  ["wt-legal", "wt-crown", 3],
  ["wt-legal", "wt-square", 3],
  ["wt-staged", "wt-tile", 3],
  ["wt-last", "wt-tile", 3],
  ["wt-board", "wt-square", 3],
  // Mahjong: glyphs on the ivory face. Numerals and characters take the text
  // floor; the coloured dots/sticks are large marks and take the UI floor.
  ["mj-ink", "mj-face", 4.5],
  ["mj-red", "mj-face", 4.5],
  ["mj-green", "mj-face", 3],
  ["mj-blue", "mj-face", 3],
];

describe.each(Object.keys(SKINS))("tokens: skin %s clears WCAG AA", (name) => {
  const map = scope(name);
  it.each(PAIRS)("%s on %s ≥ %s:1", (fg, bg, floor) => {
    expect(map[fg], `missing --${fg} in skin ${name}`).toBeTruthy();
    expect(map[bg], `missing --${bg} in skin ${name}`).toBeTruthy();
    expect(ratio(map[fg] as string, map[bg] as string)).toBeGreaterThanOrEqual(floor);
  });
});
