//! Opening someone else's result must not touch your own saved game. The chrome saves a
//! game's snapshot after every frame update, and a shared result (`?r=`) mounts the game
//! with an empty board behind it — so the empty board used to overwrite the visitor's save.

import { expect, test, type Page } from "@playwright/test";

import { flipToggle } from "./helpers/toggle.js";

// The dock's buttons are what a phone shows; a wide window moves them to the rail.
test.use({ viewport: { width: 390, height: 844 } });

const SAVED = {
  "2048": { line: "Score 36 · best tile 8", mode: "free" },
  looseends: { line: "Level 4 · 2 droplets", mode: "free" },
} as const;

/** A saved game as the store holds it, put there before the page's own scripts run once. */
async function seedSave(page: Page, id: keyof typeof SAVED): Promise<string> {
  const now = new Date().toISOString();
  const raw = JSON.stringify({
    v: 1,
    status: "in-progress",
    startedAt: now,
    updatedAt: now,
    setup: { mode: SAVED[id].mode },
    record: {},
    summary: { line: SAVED[id].line },
  });
  await page.goto("/how-to/");
  await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [`fun-progress-${id}`, raw]);
  return raw;
}

const stored = (page: Page, id: string): Promise<string | null> =>
  page.evaluate((k) => localStorage.getItem(k), `fun-progress-${id}`);

for (const id of ["2048", "looseends"] as const) {
  test(`${id}: opening a shared result leaves the visitor's saved game alone`, { tag: "@smoke" }, async ({ page }) => {
    const mine = await seedSave(page, id);
    await page.goto(`/${id}/?r=not-a-record`);
    // The game has mounted and declared its controls, which is when the save used to happen.
    await expect(page.locator('.gf-verb[data-verb="settings"]')).toBeVisible();
    await expect(page.getByText(/loading/i)).toHaveCount(0);
    expect(await stored(page, id)).toBe(mine);

    // Changing a setting re-declares the frame; still not the visitor's game.
    await page.locator('.gf-verb[data-verb="settings"]').click();
    await flipToggle(page, ".gf-sheet", "hints");
    await page.keyboard.press("Escape");
    expect(await stored(page, id)).toBe(mine);

    await page.goto(`/${id}/`);
    await expect(page.locator(".gf-continue-card")).toContainText(SAVED[id].line);
  });
}

test("a new game started from a shared result saves as usual and survives a reload", async ({ page }) => {
  await page.goto("/2048/?r=not-a-record");
  await expect(page.getByText(/loading/i)).toHaveCount(0);
  await page.locator('.gf-verb[data-verb="new"]').click();
  await page.locator(".gf-sheet-start").click();
  await expect(page.locator(".t48-board")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  expect(await stored(page, "2048")).not.toBeNull();
  await page.reload();
  await expect(page.locator(".gf-continue-card")).toBeVisible();
});
