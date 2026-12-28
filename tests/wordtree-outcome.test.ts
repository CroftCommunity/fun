import { describe, expect, it } from "vitest";

import { verifyLine, verifyRecord, type Verifier, type WordTreeEnvelope } from "../src/games/wordtree/wordtree-outcome.js";

/** A fake binding: the hash is the codes played, joined; any code containing "!" is refused. */
function fake(version = 1, result = 1): Verifier & { played: string[] } {
  const played: string[] = [];
  return {
    played,
    lexiconVersion: () => version,
    newGame: () => {
      played.length = 0;
    },
    play: (code: string) => {
      if (!code.includes("!")) played.push(code);
    },
    currentHash: () => played.join("|"),
    resultCode: () => result,
  };
}

const env = (over: Partial<WordTreeEnvelope["payload"]> = {}, version = 1): WordTreeEnvelope => ({
  kind: "wordtree",
  version,
  payload: {
    kind: "wordtree",
    seed: 7,
    moves: ["6,6,a:at", "-"],
    move_count: 2,
    final_hash: "6,6,a:at|-",
    result: "Won",
    assistance: false,
    ...over,
  },
});

describe("verifyRecord", () => {
  it("replays and accepts an honest record", () => {
    const r = verifyRecord(fake(), env());
    expect(r).toMatchObject({ ok: true, status: "verified" });
  });

  it("refuses a tampered move list: a refused code replays as nothing", () => {
    const r = verifyRecord(fake(), env({ moves: ["6,6,a:at", "x!"] }));
    expect(r).toMatchObject({ ok: false, status: "mismatch", actual: "6,6,a:at" });
  });

  it("refuses a Won claim the replay does not reach", () => {
    expect(verifyRecord(fake(1, 2), env()).ok).toBe(false);
  });

  it("reports another dictionary as that, without replaying", () => {
    const v = fake(2);
    const r = verifyRecord(v, env({}, 1));
    expect(r).toMatchObject({ ok: false, status: "other-dictionary" });
    expect(v.played).toEqual([]);
    expect(verifyLine(r, 2)).toMatch(/earlier dictionary/);
    expect(verifyLine(r, 2)).not.toMatch(/failed/i);
  });

  it("refuses a record of another game", () => {
    expect(verifyRecord(fake(), { ...env(), kind: "chess" }).status).toBe("not-wordtree");
  });
});
