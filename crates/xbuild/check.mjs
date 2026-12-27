// Cross-build determinism check (master-plan Phase 2).
//
// Loads the wasm build of `xbuild`, computes solitaire hashes in wasm, and
// asserts they equal the LOCKED NATIVE golden hashes recorded in
// solitaire-core/vectors/. Byte-identical hashes across targets = the Rust->wasm
// determinism property. Exits non-zero on any mismatch.
//
// Usage: node check.mjs <xbuild.wasm> <solitaire-vectors> <dots-vectors> <furrow-vectors> <orchard-vectors> <cribbage-vectors> <mahjong-vectors> <chess-vectors> <looseends-vectors> <wordtree-vectors>
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const [wasmPath, vectorsDir, dotsVectorsDir, furrowVectorsDir, orchardVectorsDir, cribbageVectorsDir, mahjongVectorsDir, chessVectorsDir, looseendsVectorsDir, wordtreeVectorsDir] =
  process.argv.slice(2);
if (!wasmPath || !vectorsDir || !dotsVectorsDir || !furrowVectorsDir || !orchardVectorsDir || !cribbageVectorsDir || !mahjongVectorsDir || !chessVectorsDir || !looseendsVectorsDir || !wordtreeVectorsDir) {
  console.error(
    "usage: node check.mjs <xbuild.wasm> <solitaire-vectors-dir> <dots-vectors-dir> <furrow-vectors-dir> <orchard-vectors-dir> <cribbage-vectors-dir> <mahjong-vectors-dir> <chess-vectors-dir> <looseends-vectors-dir> <wordtree-vectors-dir>",
  );
  process.exit(2);
}

const { instance } = await WebAssembly.instantiate(
  await readFile(wasmPath),
  {},
);
const {
  memory,
  hash_len,
  deal_hash,
  draw_cycle_hash,
  dots_replay_hash,
  dots_in_ptr,
  dots_in_cap,
  furrow_replay_hash,
  cribbage_replay_hash,
  move_in_ptr,
  move_in_cap,
  orchard_scenario_count,
  orchard_scenario_hash,
  mahjong_scenario_count,
  mahjong_scenario_hash,
  chess_replay_hash,
  chess_in_ptr,
  chess_in_cap,
  looseends_replay_hash,
  wordtree_replay_hash,
  wordtree_in_ptr,
  wordtree_in_cap,
} = instance.exports;
const len = hash_len();

function readHash(ptr) {
  return new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len));
}
async function goldenHash(file) {
  const v = JSON.parse(await readFile(join(vectorsDir, file), "utf8"));
  return v.final_state_hash;
}
async function vectorFrom(dir, file) {
  return JSON.parse(await readFile(join(dir, file), "utf8"));
}
// Write a vector's move bytes into the shared wasm input buffer, then hash the
// replay through `hash`. There is no allocator in a freestanding wasm module, so
// a move list crosses the boundary as bytes in a static buffer and a count.
function replayHash(hash, ptr, cap, moves) {
  if (moves.length > cap())
    throw new Error("move list exceeds the wasm input buffer");
  new Uint8Array(memory.buffer, ptr(), moves.length).set(moves);
  return readHash(hash(moves.length));
}
const dotsHash = (moves) =>
  replayHash(dots_replay_hash, dots_in_ptr, dots_in_cap, moves);
const furrowHash = (moves) =>
  replayHash(furrow_replay_hash, move_in_ptr, move_in_cap, moves);

// (wasm export, native golden vector) pairs — same (seed, moves), both targets.
const cases = [
  {
    name: "deal-only (seed 0)",
    wasm: () => readHash(deal_hash(0, 0)),
    golden: "01-deal-only.json",
  },
  {
    name: "draw-cycle (seed 0)",
    wasm: () => readHash(draw_cycle_hash(0, 0)),
    golden: "02-draw-cycle.json",
  },
];

// Dots and Boxes: the vector file carries both the moves and the native hash, so
// the same file drives both halves of the claim.
for (const file of ["01-empty.json", "02-lowest-legal-game.json"]) {
  const v = await vectorFrom(dotsVectorsDir, file);
  cases.push({
    name: `dots ${v.name}`,
    wasm: () => dotsHash(v.moves),
    goldenValue: v.final_state_hash,
  });
}

// Furrow (mancala). Worth more here than for any other core enrolled: a sow is
// up to thirteen writes from one move code, and the extra-turn chain and the
// end-of-game sweep are the paths where a `usize` on the hashed path would
// actually show. 03 is the vector chosen to walk all three.
for (const file of [
  "01-opening.json",
  "02-lowest-legal-game.json",
  "03-extra-turn-chain.json",
]) {
  const v = await vectorFrom(furrowVectorsDir, file);
  cases.push({
    name: `furrow ${v.name}`,
    wasm: () => furrowHash(v.moves),
    goldenValue: v.final_state_hash,
  });
}

// Cribbage: the seed reshuffles every deal, so the seed crosses too (as two
// u32 halves, the same way solitaire's does). A full game is ~160 codes.
for (const file of [
  "01-opening.json",
  "02-full-game-with-gos-and-muggins.json",
  "03-skunk.json",
]) {
  const v = await vectorFrom(cribbageVectorsDir, file);
  const seed = BigInt(v.seed);
  const lo = Number(seed & 0xffffffffn);
  const hi = Number(seed >> 32n);
  cases.push({
    name: `cribbage ${v.name}`,
    wasm: () => {
      if (v.moves.length > move_in_cap())
        throw new Error("move list exceeds the wasm input buffer");
      new Uint8Array(memory.buffer, move_in_ptr(), v.moves.length).set(v.moves);
      return readHash(cribbage_replay_hash(lo, hi, v.moves.length));
    },
    goldenValue: v.final_state_hash,
  });
}

// Chess: the first core whose move code is wider than a byte (15 bits), so it
// has its own u16 input buffer. The seed crosses as two u32 halves. The loop
// discovers the directory rather than naming files — and FAILS on an empty
// one (VERIFICATION.md shape 3): an empty or misnamed vectors directory must
// be a red run, not a green run that graded nothing.
{
  const files = (await readdir(chessVectorsDir)).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) {
    console.error(`chess: no vector files in ${chessVectorsDir} — nothing graded is a FAIL`);
    process.exit(1);
  }
  for (const file of files) {
    const v = await vectorFrom(chessVectorsDir, file);
    const seed = BigInt(v.seed);
    const lo = Number(seed & 0xffffffffn);
    const hi = Number(seed >> 32n);
    cases.push({
      name: `chess ${v.name}`,
      wasm: () => {
        if (v.moves.length > chess_in_cap())
          throw new Error("move list exceeds the chess input buffer");
        new Uint16Array(memory.buffer, chess_in_ptr(), v.moves.length).set(v.moves);
        return readHash(chess_replay_hash(lo, hi, v.moves.length));
      },
      goldenValue: v.final_state_hash,
    });
  }
}

// Loose Ends: generation, the lock draw and the lock rule in `release` are all
// on the path — a vector is (level, releases), and a release the rules refuse
// is a no-op on both targets. The loop discovers the directory and FAILS on an
// empty one, the chess shape: nothing graded is a red run.
{
  const files = (await readdir(looseendsVectorsDir)).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) {
    console.error(`looseends: no vector files in ${looseendsVectorsDir} — nothing graded is a FAIL`);
    process.exit(1);
  }
  for (const file of files) {
    const v = await vectorFrom(looseendsVectorsDir, file);
    if (!Array.isArray(v.moves)) {
      console.error(`looseends ${file}: moves is a recording directive, not a list — record it natively first`);
      process.exit(1);
    }
    cases.push({
      name: `looseends ${v.name}`,
      wasm: () => {
        if (v.moves.length > move_in_cap())
          throw new Error("release list exceeds the wasm input buffer");
        new Uint8Array(memory.buffer, move_in_ptr(), v.moves.length).set(v.moves);
        return readHash(looseends_replay_hash(v.level, v.moves.length));
      },
      goldenValue: v.final_state_hash,
    });
  }
}

// WordTree: the first core whose move code is text, so moves cross as UTF-8,
// one code per line, in their own byte buffer; the seed crosses as two u32
// halves. The bag shuffle, every exchange reshuffle, the DAWG lookups and the
// scoring all run inside wasm. Discovers the directory and FAILS on an empty
// one: nothing graded is a red run.
{
  const files = (await readdir(wordtreeVectorsDir)).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) {
    console.error(`wordtree: no vector files in ${wordtreeVectorsDir} — nothing graded is a FAIL`);
    process.exit(1);
  }
  for (const file of files) {
    const v = await vectorFrom(wordtreeVectorsDir, file);
    const seed = BigInt(v.seed);
    const lo = Number(seed & 0xffffffffn);
    const hi = Number(seed >> 32n);
    const bytes = new TextEncoder().encode(v.moves.join("\n"));
    cases.push({
      name: `wordtree ${v.name}`,
      wasm: () => {
        if (bytes.length > wordtree_in_cap())
          throw new Error("move text exceeds the wordtree input buffer");
        new Uint8Array(memory.buffer, wordtree_in_ptr(), bytes.length).set(bytes);
        return readHash(wordtree_replay_hash(lo, hi, bytes.length));
      },
      goldenValue: v.final_state_hash,
    });
  }
}

let ok = true;
for (const c of cases) {
  const got = c.wasm();
  const want = c.goldenValue ?? (await goldenHash(c.golden));
  if (got === want) {
    console.log(`PASS  ${c.name}: wasm == native  ${got}`);
  } else {
    console.error(`FAIL  ${c.name}: wasm ${got} != native ${want}`);
    ok = false;
  }
}
// ── Orchard Drop ────────────────────────────────────────────────────────────
// The whole stack in one comparison: orchard's state_hash folds in
// pond-physics' world hash, so a divergence anywhere from the fixed-point
// solver up through the merge rule shows here. That is why the physics crate
// has no separate entry — it is covered transitively, and a second entry would
// only be a second chance to disagree.

{
  const files = (await readdir(orchardVectorsDir)).filter((f) => f.endsWith(".json")).sort();
  const count = orchard_scenario_count();
  if (files.length !== count) {
    console.error(
      `orchard: ${files.length} vector files but the wasm reports ${count} scenarios — ` +
        "one of them is unchecked",
    );
    ok = false;
  }
  for (const file of files) {
    const v = JSON.parse(await readFile(join(orchardVectorsDir, file), "utf8"));
    const got = readHash(orchard_scenario_hash(v.index));
    if (got !== v.final_state_hash) {
      console.error(
        `orchard ${v.name}: wasm ${got} != native ${v.final_state_hash}`,
      );
      ok = false;
    } else {
      console.log(`orchard ${v.name}: ${got} (native == wasm)`);
    }
  }
}

// ── Mahjong ─────────────────────────────────────────────────────────────────
// The deal itself is a seeded peel and the shuffle continues that stream, so
// the vectors cover generation as well as play: a divergence in the RNG or the
// FREE predicate between targets shows as a different deal, not only a
// different position.
{
  const files = (await readdir(mahjongVectorsDir)).filter((f) => f.endsWith(".json")).sort();
  const count = mahjong_scenario_count();
  if (files.length !== count) {
    console.error(
      `mahjong: ${files.length} vector files but the wasm reports ${count} scenarios — one of them is unchecked`,
    );
    ok = false;
  }
  for (const file of files) {
    const v = JSON.parse(await readFile(join(mahjongVectorsDir, file), "utf8"));
    const got = readHash(mahjong_scenario_hash(v.index));
    if (got !== v.final_state_hash) {
      console.error(`mahjong ${v.name}: wasm ${got} != native ${v.final_state_hash}`);
      ok = false;
    } else {
      console.log(`mahjong ${v.name}: ${got} (native == wasm)`);
    }
  }
}

console.log(
  ok
    ? "cross-build determinism: OK (wasm hashes == native golden hashes)"
    : "cross-build determinism: FAILED",
);
process.exit(ok ? 0 : 1);
