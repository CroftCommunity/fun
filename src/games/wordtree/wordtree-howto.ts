//! WordTree's "How to play" guide (pure data, see src/how-to.ts). Leads with the
//! interaction (tap a tile, tap a glowing square), then the words and the
//! squares, then scoring, the other moves, the end, and what the engine can and
//! cannot see.

import type { Guide } from "../../how-to.js";

export const WORDTREE_GUIDE: Guide = {
  title: "How to play WordTree",
  lede: "A crossword tile game on a 13 by 13 grove, against the shelf's engine. You and The Engine take turns laying letter tiles to make words, crossword-style, on squares that multiply letters and words. Seven tiles each, drawn from a bag of eighty. Highest score when the tiles run out wins. The engine never sees your tiles, and every finished game is a record anyone can re-verify.",
  entries: [
    {
      testid: "howto-goal",
      title: "The board, and your tiles",
      toc: "The board",
      blocks: [
        {
          kind: "prose",
          text: "The board is a tree. The star in the trunk is the Seed: the first word must cover it. Coloured squares multiply. Each one is marked with what it does, so you never need the colour to tell: 2L doubles a letter (a Leaf), 3L triples it (a Blossom), 2W doubles a whole word (a Branch), 3W triples it (a Crown).",
        },
        {
          kind: "prose",
          text: "Your seven tiles sit under the board. Each shows its letter and its points. The acorn is a wildcard, an Acorn: it can be any letter and scores nothing.",
        },
        {
          kind: "shot",
          name: "wordtree-board",
          alt: "A WordTree game: the frame's seats naming You and The Engine with their scores and the tiles left in the bag, the 13 by 13 board with its marked squares, a word placed across the star, the score preview under the board, and the remaining tiles in the rack with Play, Recall, Swap and Pass beneath.",
          caption: "A word placed across the Seed, with the preview under the board saying what it scores.",
        },
      ],
    },
    {
      testid: "howto-play",
      title: "Making a play",
      toc: "Making a play",
      blocks: [
        {
          kind: "steps",
          items: [
            "Tap a tile in your rack. The squares it may go on glow with a dashed ring.",
            "Tap a glowing square to put the tile there. Tap it again to take it back.",
            "Keep going: once two tiles are down, only their row or their column glows.",
            "The line under the board shows the words you are making and their score, or which word is not in the dictionary.",
            "Tap Play. If the play is not allowed, nothing moves and the line says why.",
          ],
        },
        {
          kind: "note",
          text: "A play is one row or one column, with no gaps except tiles already on the board. After the first word, every play must touch a tile that is already down. Every word your tiles make, along the line and across it, must be a word.",
        },
      ],
    },
    {
      testid: "howto-zoom-keys",
      title: "Small screens, and playing from the keyboard",
      toc: "Zoom and keys",
      blocks: [
        {
          kind: "prose",
          text: "On a small phone the whole board is small. Tap Zoom (⊕) and the squares grow to full size; drag the board, or scroll it, to move around. Your newest tile stays in view. Tap Zoom again to see the whole board.",
        },
        {
          kind: "steps",
          items: [
            "Tab to the square where your word starts (or click it), and type the word. The letters come off your rack; an Acorn stands in for a letter you do not have.",
            "Press / to turn your word down instead of across.",
            "Backspace takes the last letter back. Enter plays. Escape takes them all back.",
          ],
        },
      ],
    },
    {
      testid: "howto-score",
      title: "Scoring",
      toc: "Scoring",
      blocks: [
        {
          kind: "prose",
          text: "A word scores the points on its tiles. A Leaf or Blossom under a tile you just placed doubles or triples that tile; a Branch or Crown under one doubles or triples the whole word, and two of them multiply together. A square only counts the turn a tile lands on it. If one tile makes two words, both score.",
        },
        {
          kind: "prose",
          text: "Use all seven tiles in one play and you get Full Bloom: 35 extra points.",
        },
        {
          kind: "note",
          text: "The letter values and how many of each letter are in the bag are WordTree's own, worked out from how often each letter appears in its dictionary. E is common and worth 1. J, Q, X and Z are rare and worth 10.",
        },
      ],
    },
    {
      testid: "howto-other",
      title: "Swapping, passing, and the engine's turn",
      toc: "Swap and pass",
      blocks: [
        {
          kind: "steps",
          items: [
            "Swap: tap Swap…, pick the tiles you want rid of, and confirm. You draw new ones and they go back in the bag. You can only swap while the bag holds at least seven tiles.",
            "Pass: skip your turn.",
            "The Engine then moves. Its seat says it is thinking; its new tiles get a red ring, and a note says what it played.",
          ],
        },
      ],
    },
    {
      testid: "howto-end",
      title: "The end",
      toc: "The end",
      blocks: [
        {
          kind: "prose",
          text: "When the bag is empty and someone plays their last tile, they have gone out and the game ends. It also ends after six turns in a row that score nothing. Either way, each player loses the points on the tiles still in their rack, and a player who went out gains the other player's. Higher score wins.",
        },
        {
          kind: "prose",
          text: "The result screen re-checks the game by replaying every move against the rules, and gives you a link that anyone can open to check it again.",
        },
      ],
    },
    {
      testid: "howto-engine",
      title: "The engine, hints and the tutor",
      toc: "The engine",
      blocks: [
        {
          kind: "prose",
          text: "Choose a difficulty when you start. Easy and Medium only play everyday words. Hard and Expert know every word; Expert also weighs which tiles a play leaves in its rack. None of them can see your tiles or the order of the bag: the engine is handed only what its own seat can see, and a test reads its code to keep it that way.",
        },
        {
          kind: "prose",
          text: "Hint names the engine's pick for you and counts as assistance on your record. The tutor, off unless you turn it on in Settings, lists the strongest plays and grades the one you make. Its scores are exact. Which play is best is only ever the engine's opinion, and it says so.",
        },
        {
          kind: "note",
          text: "The dictionary is ENABLE, a public-domain word list, with offensive words removed. Some short words you may know (QI, ZA) are newer than it and are not in it.",
        },
      ],
    },
  ],
};
