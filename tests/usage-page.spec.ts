//! The Usage data page in the built site: everything the shelf has counted, exactly what the
//! next report would carry, and the way to turn sharing off. The panel is croft-pwa's and is
//! tested there; this holds what the shelf adds: the way in, the words, the look and the fit.

import { ONCE_A_DAY_NOTE, RECEIVER_SCOPE } from "croft-pwa/tally";
import { expect, test, type Page } from "@playwright/test";

const part = (page: Page, name: string) => page.locator(`[data-tally="${name}"]`);
const counted = (page: Page, name: string) => page.locator(`[data-tally^="count:"][data-tally$=":${name}"]`);

test("from a game's menu to its three counts, and the report that would carry them", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/orchard-drop/?seed=5");
  await expect(page.locator(".orch-canvas")).toBeVisible();
  await page.waitForFunction(() => window.__orchard?.world() !== null);
  await page.evaluate(() => {
    const o = window.__orchard!;
    for (let i = 0; i < 400 && !o.over(); i += 1) {
      o.aim(220);
      o.release();
      o.fastForward(40);
    }
  });
  await page.locator(".gf-more").click();
  await page.locator(".gf-menu").getByRole("link", { name: "Usage data" }).click();
  await expect(page).toHaveURL(/\/usage\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Usage data");
  for (const what of ["opened", "started", "finished"]) await expect(counted(page, `feature_orchard_drop_${what}`)).toBeVisible();
  await expect(counted(page, "page_usage")).toBeVisible();
});

test("the page says the owner's two sentences, and whose each is", async ({ page }) => {
  await page.goto("/usage/");
  await expect(page.getByText(RECEIVER_SCOPE, { exact: true })).toBeVisible();
  await expect(part(page, "counters-note")).toHaveText(ONCE_A_DAY_NOTE);
  // "Each of these" is about the once-a-day lines, so they are the ones just above it.
  await expect(page.locator('[data-tally^="registry:"]').last()).toHaveAttribute("data-tally", "registry:active_device");
});

test("the introduction names the once-a-day counts, and what else turns sharing off", async ({ page }) => {
  await page.goto("/usage/");
  const introduction = page.getByText("The shelf counts how it is used");
  await expect(introduction).toContainText("and, once a day, roughly where in the world and on what kind of browser and device.");
  await expect(introduction).toContainText("Sharing is on unless your browser asks sites not to share your data, or you turn it off here.");
});

test("a copy that is not the published site logs its reports and never says it sent one", async ({ page }) => {
  await page.goto("/usage/");
  await part(page, "send-now").click();
  await expect(part(page, "last-attempt")).toContainText(/logged/i);
  await expect(part(page, "last-attempt")).not.toContainText(/sent/i);
});

test("sharing turned off stays off, and only that button stands out", async ({ page }) => {
  await page.goto("/usage/");
  const toggle = part(page, "sharing-toggle");
  await expect(toggle).toHaveText("Turn sharing off");
  await expect(page.locator(".usage-primary")).toHaveCount(1);
  await expect(toggle).toHaveClass(/usage-primary/);
  await toggle.click();
  await expect(toggle).toHaveText("Turn sharing on");
  await expect(page.locator(".usage-primary")).toHaveCount(0);
  await page.reload();
  await expect(toggle).toHaveText("Turn sharing on");
  await expect(part(page, "next-empty")).toContainText("Sharing is off");
});

test("the shelf and a How to play page each link to it", async ({ page }) => {
  for (const from of ["/", "/how-to/?game=chess"]) {
    await page.goto(from);
    await page.getByRole("contentinfo").getByRole("link", { name: "Usage data" }).click();
    await expect(page).toHaveURL(/\/usage\/$/);
  }
  await page.getByRole("link", { name: "← Games" }).click();
  await expect(page.locator(".home")).toBeVisible();
});

test("changing the shelf's look keeps one footer", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /appearance settings/i }).click();
  await page.locator(".appearance-panel button, .appearance-panel input").first().click();
  await expect(page.getByRole("contentinfo")).toHaveCount(1);
});

test("it fits a narrow phone, and every control clears the 44px tap floor", async ({ page }) => {
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto("/usage/");
    await expect(part(page, "sharing-toggle")).toBeVisible();
    const seen = await page.evaluate(() => {
      const visible = [...document.querySelectorAll<HTMLElement>("#app *")].filter((n) => n.getClientRects().length > 0);
      const name = (n: HTMLElement): string => `${n.tagName}.${n.className} "${(n.textContent ?? "").slice(0, 24)}"`;
      return {
        // Measured per element: under overflow-x: clip a scrollWidth check cannot fail.
        wide: visible.filter((n) => n.getBoundingClientRect().right > innerWidth + 0.5).map(name),
        short: visible.filter((n) => n.matches("button, a") && n.getBoundingClientRect().height < 44).map(name),
      };
    });
    expect(seen, `at ${width}px`).toEqual({ wide: [], short: [] });
  }
});
