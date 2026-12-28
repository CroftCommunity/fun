//! What the shelf counts, held to the tally contract (croft-pwa docs/TALLY-CONTRACT.md) and to
//! the owner's decisions of 2026-12-22 (plans/2026-12-22-plan-usage-counts.md).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIMITS, NAME_RE, expandRegistry, registryProblem } from "croft-pwa/tally";

import { SHIPPED } from "../src/registry.js";
import { GAME_COUNTS, gameCounter, usageRegistry, REGISTRY } from "../src/usage/registry.js";

const entries = Object.entries(REGISTRY.metrics);
const namesOf = (type: string): string[] => entries.filter(([, m]) => m.type === type).map(([n]) => n);

describe("what the shelf counts", () => {
  it("counts three pages, and three things about each shipped game", () => {
    expect(namesOf("page")).toEqual(["page_home", "page_how_to", "page_usage"]);
    // The games by name, not derived: this is the list the receiver has to hold.
    const games = [
      "solitaire", "trio_tumble", "bubble", "wyrdle", "2048", "drop4", "othello", "checkers", "dots",
      "furrow", "align", "blockdoku", "looseends", "mahjong", "color_sort", "orchard_drop", "cribbage", "chess", "wordtree",
    ];
    expect(new Set(namesOf("feature"))).toEqual(
      new Set(games.flatMap((g) => [`feature_${g}_opened`, `feature_${g}_started`, `feature_${g}_finished`])),
    );
  });

  it("has a counter for every shipped game and none for the development fixture", () => {
    for (const { id } of SHIPPED) {
      for (const what of GAME_COUNTS) expect(namesOf("feature")).toContain(gameCounter(id, what));
    }
    expect(gameCounter("placeholder", "opened")).toBeNull();
    expect(gameCounter("no-such-game", "started")).toBeNull();
  });

  it("comes to 116 names on the wire, and a receiver will load it", () => {
    // 3 pages + 19 games x 3 + 3 timings x 7 + 17 places + 5 browsers + 4 engines + 6 systems + 3 devices
    const wire = expandRegistry(REGISTRY);
    expect(wire.size).toBe(3 + 19 * 3 + 3 * 7 + 17 + 5 + 4 + 6 + 3);
    expect(wire.size).toBe(116);
    expect(registryProblem(REGISTRY)).toBeNull();
    for (const name of wire.keys()) {
      expect(name).toMatch(NAME_RE);
      expect(name.length).toBeLessThanOrEqual(LIMITS.nameMaxLength);
    }
  });

  it("lists the five once-a-day counters last, for the note that sits under them", () => {
    expect(entries.slice(-5).map(([name, m]) => [name, m.type])).toEqual([
      ["active_place", "place"],
      ["active_browser", "browser"],
      ["active_engine", "engine"],
      ["active_system", "system"],
      ["active_device", "device"],
    ]);
    expect(Object.keys(REGISTRY.metrics)).not.toContain("active_day");
  });

  it("says each game's three counts in plain words, by the game's own name", () => {
    const line = (name: string): string | undefined => (REGISTRY.metrics as Record<string, { disclosure: string }>)[name]?.disclosure;
    expect(line("feature_dots_opened")).toBe("That Dots and Boxes was opened");
    expect(line("feature_dots_started")).toBe("That a new game of Dots and Boxes was started");
    expect(line("feature_dots_finished")).toBe("That a game of Dots and Boxes was played to its end (not whether it was won, or the score)");
    // The panel writes the full stop itself.
    for (const [name, m] of entries) expect(m.disclosure, name).not.toMatch(/\.\s*$/);
  });

  it("is the list the receiver was given: a new game reaches the receiver before it ships", () => {
    const committed: unknown = JSON.parse(readFileSync("tally-registry.json", "utf8"));
    expect(
      committed,
      "The usage counters changed. The receiver must learn the new names FIRST, or it drops them without an error: " +
        "copy the new list to croft-stack tally/deploy/registries/fun.json and converge it, then run `npm run usage:list` here.",
    ).toEqual(REGISTRY);
  });

  it("follows the game list: one more game is three more names", () => {
    const more = usageRegistry([...SHIPPED, { id: "new-game", title: "New Game" }]);
    expect(expandRegistry(more).size).toBe(119);
    expect(Object.keys(more.metrics)).toContain("feature_new_game_started");
    expect(more).not.toEqual(JSON.parse(readFileSync("tally-registry.json", "utf8")));
  });
});
