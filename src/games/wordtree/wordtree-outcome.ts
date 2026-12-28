//! Pure outcome/verify/share logic for WordTree, no DOM. The verifiable claim:
//! "from seed X this list of move codes reached this result". Verification
//! replays the codes through the core and re-derives the hash; nothing stored
//! is trusted.
//!
//! One thing is particular to a word game: the record means something only
//! under the word list it was played with. The envelope's version IS the
//! lexicon version (`crates/wordtree-core/RULES.md`, "The dictionary"), so a
//! record from an earlier list is reported as exactly that, not as a forgery.

import { decodeShare, encodeShare } from "../share.js";

/** Result from the human's (seat A's) side. A draw is recorded as `Lost`. */
export type WordTreeResult = "Won" | "Lost" | "Abandoned";

/** A `pond_outcome::Record` for WordTree as it crosses the boundary. */
export interface WordTreeRecord {
  kind: string;
  seed: number;
  /** Move codes in play order, both seats. */
  moves: string[];
  move_count: number;
  final_hash: string;
  result: WordTreeResult;
  assistance: boolean | null;
}

/** A `pond-docformat` envelope wrapping a [`WordTreeRecord`]. */
export interface WordTreeEnvelope {
  kind: string;
  /** The lexicon version the game was played under. */
  version: number;
  payload: WordTreeRecord;
}

/** Why a record did or did not check out. */
export type VerifyStatus = "verified" | "mismatch" | "other-dictionary" | "not-wordtree";

/** The result of re-verifying a record by replay. */
export interface VerifyResult {
  ok: boolean;
  status: VerifyStatus;
  expected: string;
  actual: string;
}

/** The binding surface [`verifyRecord`] drives (the `WordTree` wrapper satisfies it). */
export interface Verifier {
  lexiconVersion(): number;
  newGame(seed: bigint): void;
  play(code: string): unknown;
  currentHash(): string;
  /** -1 ongoing, 0 draw, 1 you won, 2 the engine won. */
  resultCode(): number;
}

/** Encode an envelope as the `?r=` share payload (deflated). */
export async function encodeRecord(env: WordTreeEnvelope): Promise<string> {
  return encodeShare(env);
}

/** Decode a `?r=` payload back into an envelope. */
export async function decodeRecord(payload: string): Promise<WordTreeEnvelope> {
  return decodeShare<WordTreeEnvelope>(payload);
}

/**
 * Re-verify a record by replaying `(seed, moves)` and re-hashing; never trusts
 * the stored hash. A refused code replays as a no-op, so a forged list
 * diverges. A `Won` record must re-reach a win for you. A record from another
 * dictionary is not replayed at all: its words may not be words in this one.
 */
export function verifyRecord(v: Verifier, env: WordTreeEnvelope): VerifyResult {
  const rec = env.payload;
  if (env.kind !== "wordtree" || rec.kind !== "wordtree") {
    return { ok: false, status: "not-wordtree", expected: rec.final_hash, actual: "" };
  }
  if (env.version !== v.lexiconVersion()) {
    return { ok: false, status: "other-dictionary", expected: rec.final_hash, actual: "" };
  }
  v.newGame(BigInt(rec.seed));
  for (const code of rec.moves) v.play(code);
  const actual = v.currentHash();
  const hashOk = actual === rec.final_hash;
  const resultOk = rec.result !== "Won" || v.resultCode() === 1;
  const ok = hashOk && resultOk;
  return { ok, status: ok ? "verified" : "mismatch", expected: rec.final_hash, actual };
}

/** The sentence a result screen leads with for a verification. */
export function verifyLine(r: VerifyResult, dictionaryVersion: number): string {
  switch (r.status) {
    case "verified":
      return "Verified ✓ — re-checked by replaying every play, exchange and pass against the core.";
    case "other-dictionary":
      return `Recorded under an earlier dictionary (this game uses version ${dictionaryVersion}), so its words cannot be re-checked here. That is not the same as failing.`;
    case "not-wordtree":
      return "This is not a WordTree result.";
    case "mismatch":
      return `Verification failed — expected hash ${r.expected}, replay produced ${r.actual}.`;
  }
}
