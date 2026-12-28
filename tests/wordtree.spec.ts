//! WordTree through its own page: the board, the rack, the core-driven glow, the
//! engine's reply, the record and its share. The engine's rack is never on the
//! page; the board does not move while the engine thinks.

import { expect, test, type Page } from "@playwright/test";
import { boardTopStable } from "./helpers/board-top.js";

async function ready(page: Page): Promise<void> {
  await expect(page.locator(".wt-board")).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__wordtree));
}

/** Wait until it is your move (nothing animating) or the game is over. */
const waitHumanOrOver = (page: Page): Promise<unknown> =>
  page.waitForFunction(
    () => {
      const h = window.__wordtree;
      if (!h || h.busy()) return false;
      const v = h.game.view();
      return v.result !== -1 || v.toMove === 1;
    },
    undefined,
    { timeout: 60_000 },
  );

/**
 * Stage the engine's own suggestion for you through the board: tap each rack
 * tile, then its square (an Acorn picks its letter from the picker). Returns
 * the code, or null when the best move is not a play.
 */
async function stageBest(page: Page): Promise<string | null> {
  const plan = await page.evaluate(() => {
    const h = window.__wordtree!;
    const code = h.game.liveMove("Expert");
    if (!code || code === "-" || code.startsWith("x:")) return null;
    const [head, letters] = code.split(":") as [string, string];
    const [r0, c0, d] = head.split(",") as [string, string, string];
    const board = h.game.view().board;
    let r = Number(r0);
    let c = Number(c0);
    const steps: { row: number; col: number; letter: string }[] = [];
    const advance = (): void => {
      if (d === "a") c += 1;
      else r += 1;
    };
    for (const letter of letters) {
      while (board[r]![c] !== ".") advance();
      steps.push({ row: r, col: c, letter });
      advance();
    }
    return { code, steps };
  });
  if (!plan) return null;
  for (const s of plan.steps) {
    const acorn = s.letter === s.letter.toUpperCase();
    const want = acorn ? "🌰" : s.letter.toUpperCase();
    await page.locator(".wt-rack-tile", { has: page.locator(".wt-letter", { hasText: new RegExp(`^${want}$`) }) }).first().click();
    await page.locator(`.wt-cell[data-row="${s.row}"][data-col="${s.col}"]`).click();
    if (acorn) await page.locator(".wt-acorn-letter", { hasText: new RegExp(`^${s.letter}$`) }).click();
  }
  return plan.code;
}

test("the board, the rack and the seats render", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  await waitHumanOrOver(page);
  await expect(page.locator(".wt-cell")).toHaveCount(169);
  await expect(page.locator(".wt-rack-tile")).toHaveCount(7);
  // Every premium square says what it does in text, not only in colour.
  await expect(page.locator(".wt-cell.wt-crown .wt-mark", { hasText: "3W" }).first()).toBeVisible();
  await expect(page.locator(".wt-cell.wt-seed")).toHaveCount(1);
  await expect(page.locator('.gf-seat[data-meter="you"]')).toContainText(/you/i);
  await expect(page.locator('.gf-seat[data-meter="engine"]')).toContainText(/the engine/i);
  await expect(page.locator('.gf-seat[data-meter="engine"]')).toContainText(/in the bag/i);
});

test("a tile glows exactly the squares the core offers, and an unoffered square does nothing", async ({ page }) => {
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  await waitHumanOrOver(page);
  await page.locator(".wt-rack-tile").first().click();
  const offered = await page.evaluate(() => window.__wordtree!.game.nextSquares([]).length);
  await expect(page.locator(".wt-cell.legal")).toHaveCount(offered);
  // The top-left corner is never offered on the first move (it is not on the Seed's line).
  const corner = page.locator('.wt-cell[data-row="0"][data-col="0"]');
  await expect(corner).not.toHaveClass(/legal/);
  await corner.click();
  await expect(page.locator(".wt-cell.wt-staged")).toHaveCount(0);
});

test("a play staged on the board scores what the preview said, and the engine replies", async ({ page }) => {
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  await waitHumanOrOver(page);
  const code = await stageBest(page);
  test.skip(code === null, "the engine's pick for this rack is not a play");
  await expect(page.locator(".wt-status")).toContainText(/= \d+/);
  const promised = Number((await page.locator(".wt-status").textContent())!.match(/= (\d+)/)![1]);
  const before = await page.evaluate(() => window.__wordtree!.game.view().scores[0]);
  await page.locator(".wt-play").click();
  await waitHumanOrOver(page);
  const v = await page.evaluate(() => window.__wordtree!.game.view());
  expect(v.scores[0] - before).toBe(promised);
  if (v.result === -1) {
    expect(v.last?.seat).toBe(2);
    if (v.last?.kind === "play") await expect(page.locator(".wt-cell.wt-last").first()).toBeVisible();
  }
});

test("thinking is the engine's seat state and the board does not move across its reply", { tag: "@smoke" }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/wordtree/?seed=7");
  await ready(page);
  await waitHumanOrOver(page);
  const v = await boardTopStable(page, ".wt-board", async () => {
    await page.locator(".wt-pass").click();
    await waitHumanOrOver(page);
    await page.locator('.gf-verb[data-verb="settings"]').click();
    await expect(page.locator(".gf-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
  });
  expect(v.frames).toBeGreaterThan(5);
  expect(v, `board top moved ${v.delta}px over ${v.frames} frames`).toMatchObject({ stable: true });
});

test("a word that is not a word is named, and Play is refused with the core's reason", async ({ page }) => {
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  await waitHumanOrOver(page);
  // Two tiles on the Seed's row: whatever they spell, the core judges it.
  const tiles = page.locator(".wt-rack-tile");
  const [r, c] = await page.evaluate(() => {
    const [sr, sc] = window.__wordtree!.game.layout().seed;
    return [sr, sc];
  });
  await tiles.first().click();
  await page.locator(`.wt-cell[data-row="${r}"][data-col="${c}"]`).click();
  await tiles.first().click();
  await page.locator(`.wt-cell[data-row="${r}"][data-col="${c + 1}"]`).click();
  const preview = await page.evaluate(() => {
    const h = window.__wordtree!;
    return h.game.view().board.length;
  });
  expect(preview).toBe(13);
  const status = (await page.locator(".wt-status").textContent()) ?? "";
  if (/not in the dictionary/.test(status)) {
    const scoreBefore = await page.evaluate(() => window.__wordtree!.game.view().scores[0]);
    await page.locator(".wt-play").click();
    await expect(page.locator(".wt-status")).toContainText(/Not played: .* is not a word/);
    expect(await page.evaluate(() => window.__wordtree!.game.view().scores[0])).toBe(scoreBefore);
    await expect(page.locator(".wt-cell.wt-staged")).toHaveCount(2);
  } else {
    await expect(page.locator(".wt-status")).toContainText(/= \d+/);
  }
});

test("the engine's tiles are never on the page", async ({ page }) => {
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  await waitHumanOrOver(page);
  const v = await page.evaluate(() => window.__wordtree!.game.view());
  expect(v.opponentRack).toBeNull();
  expect(v.opponentRackLen).toBe(7);
  await expect(page.locator(".wt-rack-tile")).toHaveCount(v.rack.length);
});

test("a hint names a play and counts as assistance; with hints off the control ends the game", async ({ page }) => {
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  await waitHumanOrOver(page);
  await page.locator('.gf-verb[data-verb="hint"]').click();
  await expect(page.locator(".wt-status")).toContainText(/Hint: .*Counts as assistance/);

  await page.addInitScript(() => localStorage.setItem("fun-hints", "off"));
  await page.goto("/wordtree/?seed=8&fast=1");
  await ready(page);
  await page.locator('.gf-verb[data-verb="done"]').click();
  await expect(page.locator(".sol-result")).toBeVisible();
  await expect(page.locator(".sol-headline")).toContainText(/Ended early/);
});

test("the tutor is off by default and lists plays when switched on", async ({ page }) => {
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  await waitHumanOrOver(page);
  await expect(page.locator(".wt-tutor")).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("fun-wordtree-tutor", "on"));
  await page.evaluate(() => window.__wordtree!.refresh());
  await expect(page.locator(".wt-tutor-note")).toContainText(/exact/);
  await expect(page.locator(".wt-tutor-list li").first()).toBeVisible();
});

test("a full game ends in a verifiable result, and its share re-verifies", { tag: "@long" }, async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem("fun-wordtree-level", "Easy"));
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  for (let i = 0; i < 200; i += 1) {
    await waitHumanOrOver(page);
    const over = await page.evaluate(() => window.__wordtree!.game.view().result !== -1);
    if (over) break;
    await page.evaluate(async () => {
      const h = window.__wordtree!;
      await h.submit(h.game.liveMove("Expert") ?? "-");
    });
  }
  await expect(page.locator(".sol-result")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".sol-headline")).toContainText(/verifiable/);
  await expect(page.locator(".sol-verify-badge.ok")).toBeVisible();
  const share = await page.locator(".sol-share").getAttribute("href");
  expect(share).toContain("?r=");
  await page.goto(share!);
  await expect(page.locator(".sol-result")).toBeVisible();
  await expect(page.locator(".sol-verify-badge.ok")).toBeVisible();
});

test("leaving mid-game and returning to the bare URL resumes the same position", async ({ page }) => {
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  await waitHumanOrOver(page);
  await page.locator(".wt-pass").click();
  await waitHumanOrOver(page);
  const hash = await page.evaluate(() => window.__wordtree!.game.currentHash());
  await page.goto("/wordtree/");
  const card = page.locator(".gf-continue");
  await expect(card).toBeVisible();
  await expect(card.locator(".gf-start-line")).toContainText(/move/i);
  await card.locator(".gf-continue-btn").click();
  await ready(page);
  await waitHumanOrOver(page);
  expect(await page.evaluate(() => window.__wordtree!.game.currentHash())).toBe(hash);
});

test("the board fits a narrow phone and the rack clears the 44px tap floor", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  const fit = await page.evaluate(() => ({
    pageScrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    boardRight: document.querySelector(".wt-board")!.getBoundingClientRect().right,
    viewport: document.documentElement.clientWidth,
    cell: document.querySelector(".wt-cell")!.getBoundingClientRect().width,
  }));
  expect(fit.pageScrolls).toBe(false);
  expect(fit.boardRight).toBeLessThanOrEqual(fit.viewport);
  // 13 squares across a phone cannot all be 44px; WCAG 2.2's 24px target floor holds.
  expect(fit.cell).toBeGreaterThanOrEqual(24);
  for (const box of await page.locator(".wt-rack-tile").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()))) {
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
});

test("on a short phone stage nothing scrolls: the buttons move beside the board", async ({ page }) => {
  // The iPhone 13 profile's stage is 424px tall; stacked, the board, rack and
  // buttons need about 474. The stage must not scroll (axe: a scrollable region
  // must be keyboard-reachable, and on the engine's turn nothing in it is).
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/wordtree/?seed=7&fast=1");
  await ready(page);
  const m = await page.evaluate(() => {
    const s = document.querySelector(".gf-stage")!;
    const board = document.querySelector(".wt-board")!.getBoundingClientRect();
    const play = document.querySelector(".wt-play")!.getBoundingClientRect();
    return { over: s.scrollHeight - s.clientHeight, besideBoard: play.left >= board.right - 1 };
  });
  expect(m.over, "the stage does not scroll").toBeLessThanOrEqual(0);
  expect(m.besideBoard, "the buttons sit beside the board").toBe(true);
  // Their words are still their accessible names.
  await expect(page.getByRole("button", { name: "Pass" })).toBeVisible();
});

