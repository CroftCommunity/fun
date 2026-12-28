//! Started and finished, in the built site, for every game the shelf ships. The rows are keyed
//! by the shelf's own list: a game with no row here fails, so no game can ship uncounted.
//! The meanings: plans/2026-12-22-plan-usage-counts.md § Reasoning.

import { expect, test, type Page } from "@playwright/test";

import { SHIPPED } from "../src/registry.js";
import { counts } from "./helpers/usage.js";
import { flipToggle } from "./helpers/toggle.js";

type Tally = { readonly opened: number; readonly started: number; readonly finished: number };

const tallyOf = async (page: Page, id: string): Promise<Tally> => {
  const all = await counts(page);
  const of = (what: string): number => all[`feature_${id.replaceAll("-", "_")}_${what}`] ?? 0;
  return { opened: of("opened"), started: of("started"), finished: of("finished") };
};
const expectTally = (page: Page, id: string, want: Tally): Promise<void> =>
  expect.poll(() => tallyOf(page, id), { message: `${id}: opened, started, finished` }).toEqual(want);

/** The board is up: the start screen has gone and the engine has loaded. */
const mounted = async (page: Page): Promise<void> => {
  await expect(page.locator(".gf-start")).toHaveCount(0);
  await expect(page.locator(".sol-loading, .le-loading")).toHaveCount(0);
};

type Row = {
  /** A direct link that deals a board this row can play to its end. */
  readonly link: string;
  readonly toTheEnd: (page: Page) => Promise<void>;
  /** The button that starts the next game from the end screen. */
  readonly again?: string;
  /** Without a saved game there is no Continue card. */
  readonly saves?: false;
};

/** Play the versus games through their own boards: a move for the human, then wait for the engine. */
const versus = (hook: string, move: (page: Page) => Promise<void>, over = "board().result", ready = ".legal, .selectable") => async (page: Page): Promise<void> => {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    await page.waitForFunction((s) => document.querySelector(`.sol-result, ${s}`) !== null, ready);
    if (await page.evaluate(([h, o]) => new Function("g", `return g.${o}`)((window as unknown as Record<string, { game: unknown }>)[h!]!.game) !== -1, [hook, over])) return;
    await move(page);
  }
  throw new Error("the game did not end");
};
const tapFirst = (selector: string) => async (page: Page): Promise<void> => {
  await page.evaluate((s) => document.querySelector<HTMLElement>(s)?.click(), selector);
  await page.waitForTimeout(20);
};

const ROWS: Readonly<Record<string, Row>> = {
  solitaire: {
    link: "/solitaire/?seed=0",
    toTheEnd: async (page) => {
      await page.evaluate(async () => {
        const pack = await (await fetch("/daily-pack.json")).json();
        const h = window.__solitaire!;
        h.game.newGame(BigInt(pack.payload.fixture.seed));
        for (const move of pack.payload.fixture.moves) h.game.play(move);
        h.refresh();
      });
    },
  },
  "trio-tumble": {
    link: "/trio-tumble/?level=1",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        const h = window.__trioTumble!;
        for (let i = 0; i < 60; i += 1) {
          const m = h.game.legalMoves();
          if (m.length === 0) break;
          h.game.play(m[0]!);
        }
        h.refresh();
      });
    },
    again: ".m3-next-level",
  },
  bubble: {
    link: "/bubble/?variant=classic&seed=495",
    toTheEnd: async (page) => {
      await page.evaluate(async () => {
        const pack = await (await fetch("/bubble-daily-pack.json")).json();
        const h = window.__bubble!;
        h.game.newGame(BigInt(pack.payload.fixture.seed));
        for (const angle of pack.payload.fixture.moves) h.game.shoot(angle);
        h.refresh();
      });
    },
  },
  wyrdle: {
    link: "/wyrdle/?seed=7",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        for (const w of ["crane", "slate", "about", "house", "light", "world"]) window.__wyrdle!.submitGuess(w);
      });
    },
  },
  "2048": {
    link: "/2048/?seed=7",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        const h = window.__t2048!;
        for (let i = 0; i < 4000; i += 1) {
          const b = h.game.board();
          if (b.won || b.stuck) break;
          h.game.move((["Left", "Down", "Right", "Up"] as const)[i % 4]!);
        }
        h.refresh();
      });
    },
  },
  drop4: { link: "/drop4/?seed=7", toTheEnd: versus("__drop4", tapFirst(".drop4-col.legal")) },
  othello: { link: "/othello/?seed=7&fast=1", toTheEnd: versus("__othello", tapFirst(".othello-cell.legal")) },
  checkers: {
    link: "/checkers/?seed=7&fast=1",
    toTheEnd: versus("__checkers", async (page) => {
      await page.evaluate(() => {
        const mv = window.__checkers!.game.board().legal[0];
        if (!mv) return;
        for (const sq of [mv.from, ...mv.path]) document.querySelector<HTMLElement>(`.checkers-square[data-sq="${sq}"]`)?.click();
      });
      await page.waitForTimeout(20);
    }),
  },
  dots: { link: "/dots/?seed=7", toTheEnd: versus("__dots", tapFirst(".dots-edge.legal")) },
  furrow: { link: "/furrow/?seed=7", toTheEnd: versus("__furrow", tapFirst(".furrow-pit.mine.legal")) },
  align: {
    link: "/align/?seed=7",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        const h = window.__align!;
        for (let i = 0; i < 400 && !h.board().over; i += 1) {
          h.input("HardDrop");
          h.tick(1);
        }
      });
    },
    saves: false,
  },
  blockdoku: {
    link: "/blockdoku/?seed=7",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        const g = window.__blockdoku!.game;
        for (let i = 0; i < 400 && !g.isOver(); i += 1) {
          const m = g.legalMoves()[0];
          if (!m) break;
          g.playPlace(m.slot, m.row, m.col);
        }
        window.__blockdoku!.refresh();
      });
    },
  },
  looseends: {
    link: "/looseends/?level=3",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        const h = window.__looseends!;
        for (let guard = 0; guard < 500 && h.board().remaining > 0; guard += 1) {
          h.board().arrows.forEach((a, i) => {
            if (a.present && a.free) h.tapArrow(i);
          });
        }
      });
    },
    again: '.le-modal button:text-is("Next level")',
  },
  mahjong: {
    link: "/mahjong/?level=1",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        const h = window.__mahjong!;
        for (let guard = 0; guard < 80; guard += 1) {
          const hint = h.hint();
          if (!hint) break;
          h.tap(hint.a);
          h.tap(hint.b);
        }
      });
    },
  },
  "color-sort": {
    link: "/color-sort/?level=1",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        const h = window.__colorSort!;
        for (let i = 0; i < 300 && !h.game.isWon(); i += 1) {
          const mv = h.game.hint();
          if (!mv) break;
          h.game.pour(mv.from, mv.to);
        }
        h.refresh();
      });
    },
  },
  "orchard-drop": {
    link: "/orchard-drop/?seed=5",
    toTheEnd: async (page) => {
      await page.evaluate(() => {
        const o = window.__orchard!;
        for (let i = 0; i < 400 && !o.over(); i += 1) {
          o.aim(220);
          o.release();
          o.fastForward(40);
        }
      });
    },
    again: '.sol-result button:text-is("Play again")',
    saves: false,
  },
  cribbage: {
    link: "/cribbage/?seed=7&fast=1",
    toTheEnd: versus(
      "__cribbage",
      async (page) => {
        await page.evaluate(() => {
          const h = window.__cribbage!;
          if (h.busy()) return;
          const click = (s: string): void => document.querySelector<HTMLElement>(s)?.click();
          const v = h.game.view();
          if (v.phase === "discard") {
            const need = 2 - document.querySelectorAll(".crib-hand .crib-card.selected").length;
            for (let i = 0; i < need; i += 1) click(".crib-hand .crib-card:not(.selected)");
            click(".crib-throw");
          } else if (v.legal.length === 1 && v.legal[0] === 20) click(".crib-go");
          else click(".crib-hand .crib-card.legal");
        });
        await page.waitForTimeout(20);
      },
      "view().result",
      ".crib-hand .crib-card, .crib-go",
    ),
  },
  chess: {
    link: "/chess/?seed=3&fast=1",
    toTheEnd: versus("__chess", async (page) => {
      await page.evaluate(() => {
        const mv = window.__chess!.game.board().legal[0];
        if (!mv) return;
        for (const n of [mv.from, mv.to]) document.querySelector<HTMLElement>(`.chess-square[data-sq="${n}"]`)?.click();
        document.querySelector<HTMLElement>('.chess-picker-card button[data-promo="4"]')?.click();
      });
      await page.waitForTimeout(20);
    }),
  },
  wordtree: {
    link: "/wordtree/?seed=7&fast=1",
    toTheEnd: versus(
      "__wordtree",
      async (page) => {
        await page.evaluate(async () => {
          const h = window.__wordtree!;
          if (h.busy() || h.game.view().toMove !== 1) return;
          await h.submit(h.game.liveMove("Expert") ?? "-");
        });
        await page.waitForTimeout(20);
      },
      "view().result",
      ".wt-rack-tile, .wt-pass",
    ),
  },
};

test("every shipped game has a row, and every row a game", () => {
  expect(Object.keys(ROWS).sort()).toEqual(SHIPPED.map((g) => g.id).sort());
});

for (const { id } of SHIPPED) {
  const row = ROWS[id];
  if (!row) continue;
  test(`${id}: Play is a start, Continue is not, an end counts once, and the next game is a start`, { tag: "@long" }, async ({ page }) => {
    test.setTimeout(120_000);
    // The weakest opponent, so a full game is quick; a stored preference only chess needs.
    await page.addInitScript(() => localStorage.setItem("fun-chess-level", "Easy"));

    await page.goto(`/${id}/`);
    await expectTally(page, id, { opened: 1, started: 0, finished: 0 });
    await page.locator(".gf-play").click();
    await expectTally(page, id, { opened: 1, started: 1, finished: 0 });

    const saves = row.saves ?? true;
    if (saves) {
      await mounted(page);
      await page.goto(`/${id}/`);
      await page.locator(".gf-continue-btn").click();
      await mounted(page);
      await expectTally(page, id, { opened: 2, started: 1, finished: 0 });
    }
    const opened = saves ? 3 : 2;

    await page.goto(row.link);
    await expectTally(page, id, { opened, started: 2, finished: 0 });
    await mounted(page);
    await row.toTheEnd(page);
    const again = page.locator(row.again ?? ".sol-again").first();
    await expect(again).toBeVisible({ timeout: 30_000 });
    await expectTally(page, id, { opened, started: 2, finished: 1 });

    if (saves) {
      // The end is saved as an end: the front door offers a new game, not the finished one.
      const stored = await page.evaluate((k) => (JSON.parse(localStorage.getItem(k)!) as { status: string }).status, `fun-progress-${id}`);
      expect(stored).toBe("finished");
    }
    await again.click();
    await expectTally(page, id, { opened, started: 3, finished: 1 });
  });
}

test("Start on the New game sheet after a finished game is one start, not two", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/2048/?seed=7");
  await mounted(page);
  await ROWS["2048"]!.toTheEnd(page);
  await expectTally(page, "2048", { opened: 1, started: 1, finished: 1 });
  await page.locator('.gf-verb[data-verb="new"]').click();
  await page.locator(".gf-sheet-start").click();
  await expect(page.locator(".t48-board")).toBeVisible();
  await expectTally(page, "2048", { opened: 1, started: 2, finished: 1 });
});

for (const id of ["2048", "align", "bubble", "cribbage", "dots", "drop4", "furrow", "trio-tumble", "wyrdle"]) {
  test(`${id}: giving up is not finishing, and the game after it is a start`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ROWS[id]!.link);
    await mounted(page);
    await page.locator('.gf-verb[data-verb="settings"]').click();
    await flipToggle(page, ".gf-sheet", "hints");
    await page.keyboard.press("Escape");
    await page.locator('.gf-verb[data-verb="done"]').click();
    await expect(page.locator(".sol-again")).toBeVisible();
    await expectTally(page, id, { opened: 1, started: 1, finished: 0 });
    await page.locator(".sol-again").click();
    await expectTally(page, id, { opened: 1, started: 2, finished: 0 });
  });
}

test("a Loose Ends level lost to its last droplet is finished, and Try again is a start", async ({ page }) => {
  await page.goto("/looseends/?level=3");
  await mounted(page);
  await page.evaluate(() => {
    const h = window.__looseends!;
    const blocked = h.board().arrows.findIndex((a) => a.present && !a.free);
    for (let i = 0; i < 10; i += 1) h.tapArrow(blocked);
  });
  const again = page.locator('.le-modal button:text-is("Try again")');
  await expect(again).toBeVisible();
  await expectTally(page, "looseends", { opened: 1, started: 1, finished: 1 });
  await again.click();
  await expectTally(page, "looseends", { opened: 1, started: 2, finished: 1 });
});

for (const link of ["/color-sort/?level=1", "/color-sort/?daily=1"]) {
  test(`${link}: back on your own half-done tubes is no start, and today's solved daily shown again is nothing`, async ({ page }) => {
    await page.goto(link);
    await mounted(page);
    await expectTally(page, "color-sort", { opened: 1, started: 1, finished: 0 });
    // One pour through the board itself, so the game saves it.
    await page.evaluate(() => {
      const h = window.__colorSort!;
      const mv = h.game.hint()!;
      h.tapTube(mv.from);
      h.tapTube(mv.to);
    });
    await expect.poll(() => page.evaluate(() => window.__colorSort!.board().moveCount)).toBe(1);
    await page.goto(link);
    await mounted(page);
    await expect.poll(() => page.evaluate(() => window.__colorSort!.board().moveCount)).toBe(1);
    await expectTally(page, "color-sort", { opened: 2, started: 1, finished: 0 });
    await ROWS["color-sort"]!.toTheEnd(page);
    await expect(page.locator(".sol-result")).toBeVisible();
    await expectTally(page, "color-sort", { opened: 2, started: 1, finished: 1 });
    if (!link.includes("daily")) return;
    await page.goto(link);
    await expect(page.locator(".sol-result")).toBeVisible();
    await expectTally(page, "color-sort", { opened: 3, started: 1, finished: 1 });
  });
}

test("the end screen drawn again after a settings change does not count again", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/wyrdle/?seed=7");
  await mounted(page);
  await ROWS["wyrdle"]!.toTheEnd(page);
  await expect(page.locator(".sol-result")).toBeVisible();
  await page.locator('.gf-verb[data-verb="settings"]').click();
  await flipToggle(page, ".gf-sheet", "hints");
  await expect(page.locator(".sol-result")).toBeVisible();
  await expectTally(page, "wyrdle", { opened: 1, started: 1, finished: 1 });
});

test("a shared result counts as opened, and no more", async ({ page }) => {
  for (const id of ["2048", "orchard-drop"]) {
    await page.goto(`/${id}/?r=not-a-record`);
    await expect(page.locator(".sol-loading")).toHaveCount(0);
    await expect(page.locator(".sol-error, .sol-status")).not.toHaveCount(0);
    await expectTally(page, id, { opened: 1, started: 0, finished: 0 });
  }
});

test("Loose Ends' list of levels starts nothing until a level is tapped", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/looseends/?play=1");
  await mounted(page);
  await expectTally(page, "looseends", { opened: 1, started: 1, finished: 0 });
  await page.locator('.gf-verb[data-verb="new"]').click();
  await page.locator('.gf-sheet input[value="levels"]').check();
  await page.locator(".gf-sheet-start").click();
  const level = page.locator(".le-tile:not([disabled])").first();
  await expect(level).toBeVisible();
  await expectTally(page, "looseends", { opened: 1, started: 1, finished: 0 });
  await level.click();
  await expectTally(page, "looseends", { opened: 1, started: 2, finished: 0 });
});

test("restarting the same deal part way through is not a new game", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [id, link] of [["trio-tumble", "/trio-tumble/?level=1"], ["color-sort", "/color-sort/?level=1"]] as const) {
    await page.goto(link);
    await mounted(page);
    await expectTally(page, id, { opened: 1, started: 1, finished: 0 });
    await page.locator('.gf-verb[data-verb="restart"]').click();
    await mounted(page);
    await expectTally(page, id, { opened: 1, started: 1, finished: 0 });
  }
});
