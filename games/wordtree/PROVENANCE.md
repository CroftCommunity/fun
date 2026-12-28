# WordTree lexicon provenance and licences

WordTree's dictionary is **licence-clean, pinned and reproducible**. The committed file
`crates/wordtree-core/data/lexicon.txt` (arrives in Phase 1 of
`plans/2026-12-27-plan-wordtree.md`) is the source of truth; `tools/build-wordtree-lexicon.mjs`
regenerates it byte for byte from the archives below. The tool is not on the test gate.

Retrieved: **2026-12-27**. WordTree is an independent game: it uses no other product's
name, dictionary, board layout, tile counts or tile values.

## The file

| File | Words | Bytes | SHA-256 |
|---|---|---|---|
| `crates/wordtree-core/data/lexicon.txt` | 160,556 | 1,541,887 | `7edf5fd2fc210528b787a9da268c8d54c6eda0d89d94a83dad13e1a57e164476` |

Sorted, unique, lowercase `a-z`, one word per line, lengths 2 to 13.

## Source: ENABLE2K (Enhanced North American Benchmark LExicon)

- **Compiled by** Alan Beale; distributed by M. Cooper ("thegrendel").
- **Licence: public domain.** The archive's `README`: the word list "is placed in the Public
  Domain for anyone to use as they see fit. It is non-proprietary, free, and freely
  available for any legal use." Its `README.1ST`: "The ENABLE list has been placed in the
  Public Domain."
- **Where we read it.** The original distribution sites are gone. SCOWL keeps copies of both
  archives in `en-wl/wordlist`, commit `cbd0e208d5ac3786e221166f95e805efaeb2316f`
  (2007-11-13, "Initial check of copy of external wordlists needed by SCOWL"), at
  `other/enable2k.zip` and `other/supp2k.zip`. SCOWL's `r/README` (release 2020.12.07) names
  exactly that path as a mirror.

| Archive | SHA-256 (pinned in the tool) |
|---|---|
| `enable2k.zip` | `44e2dd5c16c14336e8d4075a2f625af55a47cbb8b9f9ebcb7fcc3b5b1e1f0e5e` |
| `supp2k.zip` | `ebf76040a9c963904a717befdda218cdca5a2d1a19ad3b72c654d1d3c8f10588` |

- **Authenticity check.** ENABLE's own `CHECKSUM.DOC` publishes the MD5 of `WORD.LST` as
  `B175518814B6B8787CFE34C7BB8705B6`; the mirrored file matches, and it holds 173,528 words,
  the count the README states. The tool refuses to run if either differs.

## Filtering

1. **Offensive words: ENABLE's own expurgation lists, "Aggressive" level.** The supplement's
   `expurgat.doc` (Alan Beale) defines three levels and says of the second that it "is most
   likely to be appropriate for use in situations involving children". Its lists
   (`divot1.xpg`, `divot2.xpg`, `divot3.xpg`) ship obfuscated, by the authors' choice: "the
   last thing we would ever want to do is to increase anyone's vocabulary of abuse." The
   supplement's `makelist.c` reads `divot1` for level 1, adds `divot2` for level 2, and all
   three for level 3. WordTree uses level 2, decoded in memory by the tool; **no removed
   word is written to the repository or printed.** 378 words are removed.
   - The same document warns that "complete expurgation of potentially offensive words is
     impossible" and makes no guarantee. Planned: a word a player reports goes into a
     WordTree-owned addendum the tool applies, with its own changelog line (none exist yet).
2. **Length 2 to 13.** A 13-wide board cannot hold a longer word: 12,594 words are dropped.

## Second source: hermitdave/FrequencyWords (word frequency)

- **What it is for.** How common each lexicon word is. It never decides what is a word. It
  weights the tile derivation (Phase 2) and will limit the Easy engine's vocabulary (Phase 5).
- **File:** `crates/wordtree-core/data/frequency.txt`, `word count` per line, 32,205 lines (the
  lexicon words the list counts), most common first, ties alphabetical. 416,606 bytes.
- **Source:** `content/2018/en/en_50k.txt` at commit `525f9b560de45753a5ea01069454e72e9aa541c6`,
  SHA-256 `5351ff405b1126ef555791dd4d9798a48e3e9a501a9fc481a9da957752cfb458`. Counts come
  from OpenSubtitles: the repository's README, at the pinned commit, says "The data used to
  generate 2018 lists can be found at http://opus.nlpl.eu/OpenSubtitles2018.php". So the
  weights reflect spoken film and TV English, which favours conversational words.
- **Licence: MIT**, (c) 2016 Hermit Dave, the same source Wyrdle vetted
  (`games/wyrdle/PROVENANCE.md`). MIT asks that its notice be included with copies, so the
  notice, byte for byte from the pinned commit, sits beside the data as
  `crates/wordtree-core/data/frequency.LICENSE`, and a test checks it is there.

## Not used, and why

- **`makelist.c` itself.** We do not run or ship it. It embeds a per-letter tile-limit table
  from the classic commercial game to validate words for that game; WordTree's tile counts
  are derived from this lexicon instead (Phase 2).
- **Eliot (GPL-2.0-or-later) and WordSmith (CC BY-NC-SA 3.0, proprietary dictionary)** were
  studied as references only. No code or data from either is in this repository.
- **Official tournament word lists** (TWL, CSW, OSPD and the like) are proprietary.
- **dwyl/english-words** (Unlicense, used by Wyrdle) is a general-purpose list; ENABLE was
  compiled for word games (its README: "the word list file itself retains the name WORD.LST,
  to retain compatibility with the WORDY utilities") and is the de facto open list for them.

## Regenerating

```
node tools/build-wordtree-lexicon.mjs                    # fetch from the pinned commit
node tools/build-wordtree-lexicon.mjs --archives <dir>   # or read the two zips locally
```

Output on 2026-12-27, run twice with identical bytes, and matched by an independent Python
implementation of the same steps:

```
lexicon: 160556 words (173528 in ENABLE, 378 expurgated, 12594 outside 2..13), 1541887 bytes
```
