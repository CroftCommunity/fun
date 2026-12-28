import { describe, expect, it } from "vitest";

import { exchangeCode, narrate, outcomeLabel, previewLine } from "../src/games/wordtree/wordtree.js";

describe("WordTree's pure helpers", () => {
  it("labels a result from your side, draws included", () => {
    expect(outcomeLabel({ result: 1, scores: [300, 280] }, null)).toBe("You won 300–280");
    expect(outcomeLabel({ result: 2, scores: [280, 300] }, null)).toBe("The Engine won 300–280");
    expect(outcomeLabel({ result: 0, scores: [290, 290] }, null)).toBe("A draw at 290–290");
    expect(outcomeLabel({ result: -1, scores: [0, 0] }, "Ended early — move 3 was next")).toBe("Ended early — move 3 was next");
  });

  it("writes an exchange the one way the core accepts: letters ascending, Acorns last", () => {
    expect(exchangeCode(["q", "?", "a", "e"])).toBe("x:aeq?");
    expect(exchangeCode(["?", "?"])).toBe("x:??");
  });

  it("previews one word plainly, several as a sum, and names Full Bloom", () => {
    expect(previewLine([{ text: "zoons", score: 31 }], 31, false, 35)).toBe("ZOONS = 31");
    expect(previewLine([{ text: "trees", score: 9 }, { text: "its", score: 7 }], 16, false, 35)).toBe("TREES 9 + ITS 7 = 16");
    expect(previewLine([{ text: "blossom", score: 24 }], 59, true, 35)).toBe("BLOSSOM 24 + Full Bloom 35 = 59");
  });

  it("narrates a move without saying which tiles an exchange returned", () => {
    const base = { code: "", score: 0, words: [], squares: [], exchanged: 0 };
    expect(narrate({ ...base, seat: 2, kind: "exchange", exchanged: 3 })).toBe("The Engine swapped 3 tiles.");
    expect(narrate({ ...base, seat: 1, kind: "pass" })).toBe("You passed.");
    expect(narrate({ ...base, seat: 2, kind: "play", score: 18, words: [{ text: "grove", score: 18 }] })).toBe("The Engine played GROVE for 18.");
    expect(narrate(null)).toBe("");
  });
});
