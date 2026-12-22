//! Usage counts in the built site: what each page and each opened game stores on the device.

import { expect, test, type Page } from "@playwright/test";

import { counts } from "./helpers/usage.js";

const only = async (page: Page): Promise<Record<string, number>> => {
  const all = await counts(page);
  return Object.fromEntries(Object.entries(all).filter(([name]) => !/^(active|time)_/.test(name)));
};

test("the home page and the how-to page each count once, and a game counts as opened", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/");
  await expect.poll(() => only(page)).toEqual({ page_home: 1 });
  await page.goto("/how-to/?game=chess");
  await expect.poll(() => only(page)).toEqual({ page_home: 1, page_how_to: 1 });
  // The start screen is up and nobody has pressed Play: opened, and no more.
  await page.goto("/chess/");
  await expect(page.locator(".gf-play")).toBeVisible();
  await expect.poll(() => only(page)).toEqual({ page_home: 1, page_how_to: 1, feature_chess_opened: 1 });
});

test("the sign-in return page and the development fixture count nothing of their own", async ({ page }) => {
  await page.goto("/signin/");
  await expect(page.locator("[data-signin-callback]")).toBeVisible();
  await page.goto("/placeholder/");
  await expect(page.locator(".gf-play")).toBeVisible();
  expect(await only(page)).toEqual({});
});

test("the published list is the one the pages count by", async ({ page, request }) => {
  const list = (await (await request.get("/tally-registry.json")).json()) as { app: string; metrics: Record<string, unknown> };
  expect(list.app).toBe("fun");
  await page.goto("/");
  await expect.poll(async () => Object.keys(await counts(page)).length).toBeGreaterThan(5);
  for (const name of Object.keys(await counts(page))) {
    const declared = Object.keys(list.metrics).some((m) => name === m || name.startsWith(`${m}__`));
    expect(declared, name).toBe(true);
  }
});
