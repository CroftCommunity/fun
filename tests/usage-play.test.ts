//! When a game counts as started and as finished (plans/2026-12-22-plan-usage-counts.md, phase 3).

import { describe, expect, it } from "vitest";

import { createPlay, type PlayService } from "../src/usage/play.js";

type Call = keyof PlayService;

/** What a sequence of calls from a game comes to. */
const totals = (...calls: readonly Call[]): { started: number; finished: number } => {
  const seen: string[] = [];
  const play = createPlay((what) => seen.push(what));
  for (const call of calls) play[call]();
  return { started: seen.filter((w) => w === "started").length, finished: seen.filter((w) => w === "finished").length };
};

describe("when a game is started and when it is finished", () => {
  it.each<[string, readonly Call[], { started: number; finished: number }]>([
    ["nothing dealt: a shared result, or an engine that did not load", [], { started: 0, finished: 0 }],
    ["a new board", ["began"], { started: 1, finished: 0 }],
    ["a new board played to its end", ["began", "ended"], { started: 1, finished: 1 }],
    ["the end screen drawn again, after a setting changed", ["began", "ended", "ended"], { started: 1, finished: 1 }],
    ["play again", ["began", "ended", "began"], { started: 2, finished: 1 }],
    ["two games, both played out", ["began", "ended", "began", "ended"], { started: 2, finished: 2 }],
    ["given up, then a new one", ["began", "began"], { started: 2, finished: 0 }],
    ["put back on a saved board", ["resumed"], { started: 0, finished: 0 }],
    ["a saved board played to its end", ["resumed", "ended"], { started: 0, finished: 1 }],
    ["a saved board, finished, then a new one", ["resumed", "ended", "began"], { started: 1, finished: 1 }],
    ["the same deal started over part way through", ["began", "restarted", "ended"], { started: 1, finished: 1 }],
    ["a saved board started over", ["resumed", "restarted", "ended"], { started: 0, finished: 1 }],
    ["the same deal played again after its end", ["began", "ended", "restarted", "ended"], { started: 2, finished: 2 }],
    ["an end with no board in play: today's puzzle, already solved, shown again", ["ended"], { started: 0, finished: 0 }],
  ])("%s", (_what, calls, expected) => {
    expect(totals(...calls)).toEqual(expected);
  });

  it("says which came first", () => {
    const seen: string[] = [];
    const play = createPlay((what) => seen.push(what));
    play.began();
    play.ended();
    expect(seen).toEqual(["started", "finished"]);
  });
});
