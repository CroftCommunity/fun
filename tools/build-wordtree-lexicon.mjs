// Build WordTree's committed, licence-clean lexicon (plan
// plans/2026-12-27-plan-wordtree.md, Phase 0b).
//
// Produces three files consumed by `crates/wordtree-core`:
//   crates/wordtree-core/data/lexicon.txt        every playable word, sorted, one per line
//   crates/wordtree-core/data/frequency.txt      `word count` for the lexicon words that
//                                                hermitdave/FrequencyWords counts, most
//                                                common first, ties alphabetical
//   crates/wordtree-core/data/frequency.LICENSE  that list's MIT notice, which must
//                                                travel with it
//
// Source: ENABLE2K (public domain; see games/wordtree/PROVENANCE.md), the
// `enable2k.zip` and `supp2k.zip` archives as SCOWL keeps them in
// en-wl/wordlist at a pinned commit. Both archives are checked against pinned
// SHA-256s, and WORD.LST against the MD5 that ENABLE's own CHECKSUM.DOC
// publishes, so a changed upstream fails loudly instead of shifting the list.
//
// Filtering, in order:
//   1. ENABLE's own expurgation lists at its "Aggressive" level (divot1 + divot2
//      in supp2k.zip, the same selection makelist.c makes for level 2). The
//      lists are shipped obfuscated (high bit set); this tool decodes them in
//      memory and never writes or prints a removed word.
//   2. Length 2..=13: a 13-wide board cannot hold a longer word.
//
// This tool is documented and re-runnable but NOT on the test gate: the
// committed file is the source of truth (Wyrdle's build-wordlists.mjs is the
// precedent). Same archives in, byte-identical file out.
//
// Usage:
//   node tools/build-wordtree-lexicon.mjs                     fetch, verify, write
//   node tools/build-wordtree-lexicon.mjs --archives <dir>    read every source from <dir>
//   node tools/build-wordtree-lexicon.mjs --out <dir>         write the three files to <dir>

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

/** The en-wl/wordlist commit that checked these archives in (2007-11-13). */
const SCOWL_COMMIT = "cbd0e208d5ac3786e221166f95e805efaeb2316f";

/** hermitdave/FrequencyWords at the commit read on 2026-12-27 (MIT). */
const FREQ_COMMIT = "525f9b560de45753a5ea01069454e72e9aa541c6";

const ARCHIVES = {
  "enable2k.zip": "44e2dd5c16c14336e8d4075a2f625af55a47cbb8b9f9ebcb7fcc3b5b1e1f0e5e",
  "supp2k.zip": "ebf76040a9c963904a717befdda218cdca5a2d1a19ad3b72c654d1d3c8f10588",
  "en_50k.txt": "5351ff405b1126ef555791dd4d9798a48e3e9a501a9fc481a9da957752cfb458",
  LICENSE: "e08d916cc953f85f7dfa0df530f6d7931f14ce804d053602662d8649b5fac829",
};

/** ENABLE CHECKSUM.DOC: "The md5 signature for the WORD.LST file in ENABLE2K is B175518814B6B8787CFE34C7BB8705B6". */
const WORD_LST_MD5 = "b175518814b6b8787cfe34c7bb8705b6";
/** ENABLE README: "this enhanced Y2K update has 173,528". */
const WORD_LST_COUNT = 173528;

/** Expurgation level 2 ("Aggressive") reads divot1 and divot2 (makelist.c: `censor > i - DIVOT1`). */
const DIVOT_FILES = ["divot1.xpg", "divot2.xpg"];

const MIN_LEN = 2;
const MAX_LEN = 13;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function loadArchive(name, dir) {
  const bytes = dir
    ? await readFile(join(dir, name))
    : await fetchArchive(name);
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (sha !== ARCHIVES[name]) {
    throw new Error(`${name}: sha256 ${sha} does not match the pinned ${ARCHIVES[name]}`);
  }
  return bytes;
}

async function fetchArchive(name) {
  const url = name.endsWith(".zip")
    ? `https://github.com/en-wl/wordlist/raw/${SCOWL_COMMIT}/other/${name}`
    : name === "LICENSE"
      ? `https://raw.githubusercontent.com/hermitdave/FrequencyWords/${FREQ_COMMIT}/LICENSE`
      : `https://raw.githubusercontent.com/hermitdave/FrequencyWords/${FREQ_COMMIT}/content/2018/en/${name}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Read one member of a zip by name (stored or deflated), via the central directory. */
function unzipMember(zip, member) {
  // End of central directory: signature 0x06054b50, searched from the end.
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0; i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip: no end-of-central-directory record");
  const entries = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error("bad central directory entry");
    const method = zip.readUInt16LE(p + 10);
    const compSize = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const localOff = zip.readUInt32LE(p + 42);
    const name = zip.toString("latin1", p + 46, p + 46 + nameLen);
    if (name.toLowerCase() === member.toLowerCase()) {
      const lNameLen = zip.readUInt16LE(localOff + 26);
      const lExtraLen = zip.readUInt16LE(localOff + 28);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const data = zip.subarray(start, start + compSize);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data);
      throw new Error(`${member}: unsupported compression method ${method}`);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`${member}: not in archive`);
}

function lines(buf) {
  return buf
    .toString("latin1")
    .split(/\r?\n/)
    .filter((l) => l.length > 0);
}

/**
 * Decode one divot file into the lowercase words it removes from a
 * lowercase-only list. Each entry is a word with bit 7 set on its first byte
 * when it offends in every case; an entry without that bit offends only in the
 * case written, so one written capitalised cannot match a lowercase word.
 */
function decodeDivot(buf) {
  const out = new Set();
  for (const raw of buf.toString("latin1").split(/\r?\n/)) {
    if (raw.length === 0) continue;
    const allCases = (raw.charCodeAt(0) & 0x80) !== 0;
    const word = Array.from(raw, (c) => String.fromCharCode(c.charCodeAt(0) & 0x7f)).join("");
    if (!allCases && word[0] !== word[0].toLowerCase()) continue;
    out.add(word.toLowerCase());
  }
  return out;
}

async function main() {
  const dir = arg("--archives");
  const outDir = arg("--out") ?? join(root, "crates/wordtree-core/data");

  const enable = await loadArchive("enable2k.zip", dir);
  const supp = await loadArchive("supp2k.zip", dir);

  const wordLst = unzipMember(enable, "WORD.LST");
  const md5 = createHash("md5").update(wordLst).digest("hex");
  if (md5 !== WORD_LST_MD5) throw new Error(`WORD.LST md5 ${md5}, ENABLE publishes ${WORD_LST_MD5}`);
  const words = lines(wordLst);
  if (words.length !== WORD_LST_COUNT) {
    throw new Error(`WORD.LST has ${words.length} words, ENABLE's README says ${WORD_LST_COUNT}`);
  }
  if (!words.every((w) => /^[a-z]+$/.test(w))) throw new Error("WORD.LST holds a non a-z word");

  const removed = new Set();
  for (const f of DIVOT_FILES) for (const w of decodeDivot(unzipMember(supp, f))) removed.add(w);

  let expurgated = 0;
  let tooLong = 0;
  const kept = [];
  for (const w of words) {
    if (removed.has(w)) expurgated++;
    else if (w.length < MIN_LEN || w.length > MAX_LEN) tooLong++;
    else kept.push(w);
  }
  kept.sort();
  for (let i = 1; i < kept.length; i++) {
    if (kept[i - 1] === kept[i]) throw new Error(`duplicate word at line ${i + 1}`);
  }

  const text = kept.join("\n") + "\n";
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "lexicon.txt"), text);
  const digest = createHash("sha256").update(text).digest("hex");
  console.log(
    `lexicon: ${kept.length} words (${words.length} in ENABLE, ${expurgated} expurgated, ` +
      `${tooLong} outside ${MIN_LEN}..${MAX_LEN}), ${text.length} bytes, sha256 ${digest}`,
  );

  // Frequency: the lexicon words the subtitle corpus counts. Most common first;
  // the source's own order for equal counts is not a contract, so ties sort by word.
  const inLexicon = new Set(kept);
  const freq = [];
  for (const line of lines(await loadArchive("en_50k.txt", dir))) {
    const [word, count] = line.split(" ");
    if (inLexicon.has(word)) freq.push([word, Number(count)]);
  }
  freq.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const freqText = freq.map(([w, c]) => `${w} ${c}`).join("\n") + "\n";
  await writeFile(join(outDir, "frequency.txt"), freqText);
  await writeFile(join(outDir, "frequency.LICENSE"), await loadArchive("LICENSE", dir));
  console.log(`frequency: ${freq.length} lexicon words counted, ${freqText.length} bytes\n  -> ${outDir}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
