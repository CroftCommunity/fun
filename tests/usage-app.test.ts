//! Where a build of the shelf keeps its usage counts and sends its reports, and that counting
//! can never break the page it counts (plans/2026-12-22-plan-usage-counts.md, phase 2).

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Report, StoragePort } from "croft-pwa/tally";

import { countGame, countPage, createUsage, placementFor, type UsageWindow } from "../src/usage/app.js";

const RECEIVER = "https://tally.croft.ing/v1/report";
const PUBLISHED = "https://fun.croft.ing";

describe("where a build keeps its counts and sends its reports", () => {
  it.each([
    [PUBLISHED, RECEIVER, { endpoint: RECEIVER, storageName: undefined }],
    [PUBLISHED, "", { endpoint: "", storageName: undefined }],
    ["http://localhost:4180", RECEIVER, { endpoint: "", storageName: "local" }],
    ["http://fun.croft.ing", RECEIVER, { endpoint: "", storageName: "local" }],
    ["https://fun.croft.ing.example", RECEIVER, { endpoint: "", storageName: "local" }],
    ["https://croftcommunity.github.io", RECEIVER, { endpoint: "", storageName: "local" }],
  ])("at %s, built with the address %j", (origin, endpoint, expected) => {
    expect(placementFor(origin, endpoint)).toEqual(expected);
  });
});

type Store = StoragePort & { readonly data: Map<string, string> };
const store = (): Store => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
};

const denied: StoragePort = {
  getItem: () => { throw new Error("denied"); },
  setItem: () => { throw new Error("denied"); },
  removeItem: () => { throw new Error("denied"); },
};

function rig(href: string, endpoint = "", local: StoragePort = store()) {
  const url = new URL(href);
  const written: Report[] = [];
  const win: UsageWindow = {
    location: { origin: url.origin, pathname: url.pathname, href: url.href },
    document: { referrer: "", visibilityState: "visible", readyState: "complete", addEventListener: () => undefined },
    performance: { getEntriesByType: () => [{ type: "navigate" }], now: () => 0 },
    addEventListener: () => undefined,
    setTimeout: () => undefined,
    localStorage: local,
    sessionStorage: store(),
  };
  const usage = createUsage({
    win,
    endpoint,
    now: () => Date.UTC(2026, 11, 22, 12),
    timeZone: () => "America/Chicago",
    write: (_line, report) => void written.push(report),
  });
  const waiting = (): Record<string, number> =>
    Object.fromEntries(Object.entries(usage.tally.view().periods[0]?.waiting ?? {}).filter(([name]) => !name.startsWith("active_")));
  return { usage, waiting, written };
}

describe("what a page counts", () => {
  it("counts the page, once a view, under the plain keys on the published site", () => {
    const local = store();
    const r = rig(`${PUBLISHED}/`, RECEIVER, local);
    r.usage.page("page_home");
    expect(r.waiting()).toEqual({ page_home: 1 });
    expect([...local.data.keys()].sort()).toEqual(["tally:fun:counts", "tally:fun:day"]);
    expect(r.usage.destination.label).toBe("tally.croft.ing");
    expect(r.usage.destination.delivers).toBe(true);
  });

  it("anywhere else keeps its own storage name and says its reports go to the console", () => {
    const local = store();
    const r = rig("http://localhost:4180/", RECEIVER, local);
    r.usage.page("page_home");
    expect([...local.data.keys()].sort()).toEqual(["tally:fun:local:counts", "tally:fun:local:day"]);
    expect(r.usage.destination.delivers).toBe(false);
  });

  it("counts a game by its own name, and nothing for a game the site does not ship", () => {
    const r = rig(`${PUBLISHED}/trio-tumble/`);
    r.usage.game("trio-tumble", "opened");
    r.usage.game("placeholder", "opened");
    expect(r.waiting()).toEqual({ feature_trio_tumble_opened: 1 });
  });

  it("never stores the address's query: a shared result is somebody's game", () => {
    const local = store();
    const r = rig(`${PUBLISHED}/2048/?r=SECRETRECORD&seed=7`, "", local);
    r.usage.game("2048", "opened");
    expect(JSON.stringify([...local.data])).not.toMatch(/SECRETRECORD|seed/);
    expect(JSON.stringify(r.usage.tally.view())).not.toMatch(/SECRETRECORD|seed/);
  });

  it("goes on counting for this page when storage is blocked", () => {
    const r = rig(`${PUBLISHED}/`, "", denied);
    expect(() => r.usage.page("page_home")).not.toThrow();
    expect(r.waiting()).toEqual({ page_home: 1 });
  });
});

describe("counting never breaks the page", () => {
  afterEach(() => vi.restoreAllMocks());

  it("warns once, and throws nothing, when the counter itself cannot be made", async () => {
    vi.resetModules();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => { throw new Error("no console either"); });
    const fresh = await import("../src/usage/app.js");
    expect(() => {
      fresh.countPage("page_home");
      fresh.countGame("chess", "opened");
      fresh.countGame("chess", "started");
    }).not.toThrow();
    expect(warn.mock.calls.filter(([line]) => String(line).startsWith("[usage] counting is unavailable"))).toHaveLength(1);
  });

  it("works in an ordinary page", () => {
    expect(() => {
      countPage("page_home");
      countGame("chess", "opened");
    }).not.toThrow();
  });
});
