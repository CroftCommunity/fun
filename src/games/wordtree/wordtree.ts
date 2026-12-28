//! WordTree over the `wordtree-wasm` binding: a crossword tile game on a 13 by
//! 13 grove, against the shelf's engine, on one device.
//!
//! Three things drive the UI, and all three come from the core:
//!
//! - **You only ever see your own rack.** The wrapper has no `state()`; the
//!   engine's tiles are a count until the game ends, and the bag is a number.
//! - **The core decides legality.** Select a tile, and the squares that keep
//!   your play to one line glow (`nextSquares`); stage tiles, and the core
//!   previews the words and the score, or says which word is not a word. Play
//!   sends the staged tiles; the core accepts or explains.
//! - **The engine plays from its own view.** `liveMove` reasons over seat B's
//!   view, never the state.
//!
//! A finished game is a verifiable `pond-outcome` record, shareable via `?r=`.

import type { GameModule, GameServices } from "../../contract.js";
import type { PlayService } from "../../usage/play.js";
import type { GameFrame, GameFrameSpec } from "../../game-frame.js";
import type { Progress } from "../../progress.js";
import type { SettingRow } from "../../settings-sheet.js";
import {
  declareAssistanceEnabled,
  hintsEnabled,
  setWordTreeLevel,
  setWordTreeTutor,
  wordTreeLevel,
  wordTreeTutorEnabled,
  type WordTreeLevel,
} from "../../settings.js";
import { decodeRecord, encodeRecord, verifyLine, verifyRecord, type VerifyResult, type WordTreeEnvelope } from "./wordtree-outcome.js";
import { WordTree, type LayoutInfo, type StagedTile, type UiView } from "./wordtree-wasm.js";

declare global {
  interface Window {
    /** E2E hook: the live binding + a re-render, so tests drive the core. */
    __wordtree?: {
      game: WordTree;
      refresh: () => void;
      seed: bigint;
      /** True while the engine is moving or a beat is playing. */
      busy: () => boolean;
      /** Submit a canonical code as your move, through the same path as the board's buttons. */
      submit: (code: string) => Promise<void>;
    };
  }
}

/** The opponent's identity: honest, it is the shelf's engine. */
const OPPONENT = { name: "The Engine", avatar: "🤖" } as const;

const HUMAN = 1 as const;
const ENGINE = 2 as const;

/**
 * The beats: the engine's think, and the pause before the result screen.
 * `?fast=1` collapses them to a frame for the browser suite.
 */
const BEATS = { think: 650, fanfare: 1400 } as const;
const FAST_BEATS = { think: 16, fanfare: 60 } as const;
let beats: { think: number; fanfare: number } = BEATS;

const LEVELS: readonly WordTreeLevel[] = ["Easy", "Medium", "Hard", "Expert"];

/** What a premium square is called, its short mark, and what it does. */
const SQUARES: Readonly<Record<string, { name: string; mark: string; effect: string; cls: string }>> = {
  l: { name: "Leaf", mark: "2L", effect: "doubles the letter", cls: "wt-leaf" },
  b: { name: "Blossom", mark: "3L", effect: "triples the letter", cls: "wt-blossom" },
  B: { name: "Branch", mark: "2W", effect: "doubles the word", cls: "wt-branch" },
  C: { name: "Crown", mark: "3W", effect: "triples the word", cls: "wt-crown" },
  S: { name: "Seed", mark: "★", effect: "the first word covers it", cls: "wt-seed" },
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) node.append(c);
  return node;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

function randomSeed(): bigint {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  return (BigInt(buf[0]!) << 21n) ^ BigInt(buf[1]!);
}

// ---------- pure helpers (unit-tested) ----------

/** The result in words, from your side. */
export function outcomeLabel(v: Pick<UiView, "result" | "scores">, endedEarly: string | null): string {
  const [you, them] = v.scores;
  switch (v.result) {
    case 1:
      return `You won ${you}–${them}`;
    case 2:
      return `The Engine won ${them}–${you}`;
    case 0:
      return `A draw at ${you}–${them}`;
    default:
      return endedEarly ?? "Ended early";
  }
}

/** The canonical exchange code for rack tiles: letters ascending, then `?` for each Acorn. */
export function exchangeCode(tiles: readonly string[]): string {
  const letters = tiles.filter((t) => t !== "?").sort();
  const acorns = tiles.filter((t) => t === "?");
  return `x:${letters.join("")}${acorns.join("")}`;
}

/** One line for the preview: the words, their scores, and the total. */
export function previewLine(words: readonly { text: string; score: number }[], total: number, fullBloom: boolean, bloom: number): string {
  if (words.length === 1 && !fullBloom) return `${words[0]!.text.toUpperCase()} = ${total}`;
  const parts = words.map((w) => `${w.text.toUpperCase()} ${w.score}`);
  const bonus = fullBloom ? ` + Full Bloom ${bloom}` : "";
  return `${parts.join(" + ")}${bonus} = ${total}`;
}

/** What the engine (or you) just did, in a sentence. */
export function narrate(last: UiView["last"]): string {
  if (!last) return "";
  const who = last.seat === HUMAN ? "You" : OPPONENT.name;
  if (last.kind === "pass") return `${who} passed.`;
  if (last.kind === "exchange") return `${who} swapped ${last.exchanged} ${last.exchanged === 1 ? "tile" : "tiles"}.`;
  const words = last.words.map((w) => w.text.toUpperCase()).join(", ");
  return `${who} played ${words} for ${last.score}.`;
}

// ---------- the setup card ----------

/** The New game card: difficulty. It persists itself; `onChange` lets the live module follow. */
export function wordTreeSetupRows(onChange?: { level?(l: WordTreeLevel): void }): SettingRow[] {
  return [
    {
      kind: "choice",
      id: "level",
      label: "Difficulty",
      hint: "Easy and Medium only play everyday words. Expert weighs every play by its score and the tiles it keeps. None of them sees your rack.",
      value: wordTreeLevel(),
      options: LEVELS.map((l) => ({ value: l, label: l })),
      onChange: (v) => {
        setWordTreeLevel(v as WordTreeLevel);
        onChange?.level?.(v as WordTreeLevel);
      },
    },
  ];
}

/** The poster's setup card: the registry's `setup` factory. */
export const wordTreeSetup = (): SettingRow[] => wordTreeSetupRows();

// ---------- the module ----------

interface ResultScreenOpts {
  label: string;
  finalBoard: HTMLElement;
  dictionary: number;
  shareUrl?: string;
  shared?: boolean;
  onReverify?: () => void;
  onPlayAgain?: () => void;
}

function renderResultScreen(env: WordTreeEnvelope, verification: VerifyResult, opts: ResultScreenOpts): HTMLElement {
  const rec = env.payload;
  const section = el("section", { class: "sol-result", role: "region", "aria-label": "Result" });
  const headline =
    verification.status === "verified"
      ? `${opts.label} — verifiable`
      : verification.status === "other-dictionary"
        ? `${opts.label} — from an earlier dictionary`
        : "Verification FAILED — this result does not check out";
  section.append(el("h2", { class: "sol-headline" }, headline));
  const badge = el("p", {
    class: `sol-verify-badge ${verification.ok ? "ok" : verification.status === "other-dictionary" ? "" : "fail"}`.trim(),
    role: "status",
  });
  badge.textContent = verifyLine(verification, opts.dictionary);
  section.append(badge, opts.finalBoard);

  const dl = el("dl", { class: "sol-record" });
  const row = (term: string, value: string, cls = ""): void => {
    dl.append(el("dt", {}, term), el("dd", cls ? { class: cls } : {}, value));
  };
  row("Result", opts.label);
  row("Moves", String(rec.move_count));
  row("Dictionary", `version ${env.version}`);
  row("Seed", String(rec.seed));
  row("Final hash", rec.final_hash, "sol-hash");
  section.append(dl);

  const controls = el("div", { class: "sol-result-controls" });
  if (opts.onReverify) {
    const b = el("button", { type: "button", class: "sol-reverify" }, "Re-verify");
    b.addEventListener("click", opts.onReverify);
    controls.append(b);
  }
  if (opts.shareUrl) {
    controls.append(el("a", { class: "sol-share", href: opts.shareUrl, "data-share": opts.shareUrl }, "Share this result"));
  }
  if (opts.onPlayAgain) {
    const b = el("button", { type: "button", class: "sol-again" }, opts.shared ? "Play a game" : "Play again");
    b.addEventListener("click", opts.onPlayAgain);
    controls.append(b);
  }
  section.append(controls);
  return section;
}

/** Construct a fresh WordTree module (the registry `load`). */
export function wordTreeModule(): GameModule {
  let game: WordTree | null = null;
  let verifier: WordTree | null = null;
  let layout: LayoutInfo | null = null;
  let container: HTMLElement | null = null;
  let frame: GameFrame | null = null;
  let play: PlayService | undefined;
  let pendingResume: Progress | null = null;
  let disposed = false;
  let busy = false;
  let ending = false;
  let seed = 0n;
  let level: WordTreeLevel = wordTreeLevel();
  let endedEarly: string | null = null;
  /** The rack slot selected to place next, or null. */
  let selected: number | null = null;
  /** Tiles on the board this turn, not yet played. */
  let staged: (StagedTile & { slot: number })[] = [];
  /** Swap mode: rack slots chosen to exchange. */
  let swapping: Set<number> | null = null;
  /** An Acorn waiting for its letter, at this square. */
  let acornAt: { row: number; col: number; slot: number } | null = null;
  let status = "";
  /** The core's reason for the last refused move; shown until the staged tiles change. */
  let refusal: string | null = null;
  let coach: string | null = null;
  /** The board shown at 44px squares in its own scrolling region. */
  let zoomed = false;
  /** Where typed letters go next, and which way they run. */
  let cursor: { row: number; col: number } | null = null;
  let across = true;
  /** True once a letter has been typed this turn: the cursor arrow shows. */
  let typing = false;
  /** A square to bring into view in the zoomed board after the next redraw. */
  let reveal: { row: number; col: number } | null = null;

  const view = (): UiView | null => (game ? game.view() : null);
  const live = (v: UiView | null): v is UiView => v !== null && v.result === -1;
  const humanTurn = (v: UiView | null): boolean => live(v) && v.toMove === HUMAN && !busy && !ending;

  const clearTurn = (): void => {
    refusal = null;
    typing = false;
    cursor = null;
    selected = null;
    staged = [];
    swapping = null;
    acornAt = null;
  };

  // ---------- the frame ----------

  const spec = (): GameFrameSpec => {
    const v = ending ? null : view();
    const mine = humanTurn(v);
    const thinking = live(v) && v.toMove === ENGINE && busy;
    const preferences: SettingRow[] = [
      {
        kind: "toggle",
        id: "tutor",
        label: "Tutor",
        hint: "Lists your strongest plays and grades the one you make. Scores are exact; which play is best is the engine's opinion.",
        value: wordTreeTutorEnabled(),
        onChange: (on) => {
          setWordTreeTutor(on);
          render();
        },
      },
    ];
    return {
      title: "WordTree",
      ground: "var(--wt-ground)",
      mode: level,
      meters: [
        { kind: "seat", id: "you", name: "You", glyph: "🌱", score: v ? v.scores[0] : 0, state: mine ? "active" : "idle", sub: mine ? "your move" : undefined },
        {
          kind: "seat",
          id: "engine",
          name: OPPONENT.name,
          glyph: OPPONENT.avatar,
          score: v ? v.scores[1] : 0,
          state: thinking ? "thinking" : "idle",
          // The bag rides on this seat's sub-line: a third meter crowds two seats off a phone.
          sub: thinking ? "thinking…" : v ? `${v.bagLen} in the bag` : undefined,
        },
      ],
      verbs: [
        hintsEnabled()
          ? { id: "hint", label: "Hint", icon: "✦", primary: true, disabled: !mine, onPress: showHint }
          : { id: "done", label: "I’m done", icon: "⇥", onPress: endNow },
        { id: "new", label: "New game", icon: "⟳", onPress: (btn) => frame?.openSheet("setup", btn) },
      ],
      setup: wordTreeSetupRows({
        level: (l) => {
          level = l;
        },
      }),
      preferences,
      onStart: () => void startGame(),
    };
  };
  const declare = (): void => frame?.update(spec());

  // ---------- the board ----------

  const squareLabel = (row: number, col: number, kind: string, tile: string | null, isStaged: boolean): string => {
    const where = `Row ${row + 1}, column ${col + 1}`;
    if (tile) {
      const acorn = tile === tile.toUpperCase();
      const value = acorn ? 0 : layout!.values[tile.charCodeAt(0) - 97]!;
      return `${where}, ${tile.toUpperCase()}${acorn ? ", an Acorn" : ""}, ${value} ${value === 1 ? "point" : "points"}${isStaged ? ", placed this turn: tap to take it back" : ""}`;
    }
    const sq = SQUARES[kind];
    return sq ? `${where}, ${sq.name}: ${sq.effect}` : `${where}, empty`;
  };

  const renderBoard = (v: UiView, interactive: boolean): HTMLElement => {
    const board = el("div", { class: "wt-board", role: "grid", "aria-label": "The board, 13 by 13" });
    const glow = new Set<string>();
    if (interactive && selected !== null && game) {
      for (const [r, c] of game.nextSquares(staged)) glow.add(`${r},${c}`);
    }
    const ring = new Set((v.last?.seat === ENGINE ? v.last.squares : []).map(([r, c]) => `${r},${c}`));
    for (let r = 0; r < layout!.rows.length; r += 1) {
      const rowEl = el("div", { class: "wt-row", role: "row" });
      for (let c = 0; c < layout!.rows.length; c += 1) {
        const kind = layout!.rows[r]![c]!;
        const onBoard = v.board[r]![c]!;
        const stagedTile = staged.find((s) => s.row === r && s.col === c);
        const tile = onBoard !== "." ? onBoard : (stagedTile?.letter ?? null);
        const sq = SQUARES[kind];
        const classes = ["wt-cell"];
        if (sq) classes.push(sq.cls);
        if (tile) classes.push("wt-has-tile");
        if (stagedTile) classes.push("wt-staged");
        if (ring.has(`${r},${c}`)) classes.push("wt-last");
        if (typing && cursor?.row === r && cursor.col === c) classes.push("wt-cursor", across ? "wt-across" : "wt-down");
        const legal = glow.has(`${r},${c}`);
        if (legal) classes.push("legal");
        const cell = el("button", {
          type: "button",
          role: "gridcell",
          class: classes.join(" "),
          "data-row": String(r),
          "data-col": String(c),
          "aria-label": squareLabel(r, c, kind, tile, Boolean(stagedTile)),
        });
        if (tile) {
          const acorn = tile === tile.toUpperCase();
          const value = acorn ? 0 : layout!.values[tile.charCodeAt(0) - 97]!;
          cell.append(
            el("span", { class: "wt-letter", "aria-hidden": "true" }, tile.toUpperCase()),
            el("span", { class: "wt-value", "aria-hidden": "true" }, String(value)),
          );
        } else if (sq) {
          cell.append(el("span", { class: "wt-mark", "aria-hidden": "true" }, sq.mark));
        }
        if (interactive) {
          cell.addEventListener("click", () => onSquare(r, c));
        } else {
          cell.setAttribute("tabindex", "-1");
        }
        rowEl.append(cell);
      }
      board.append(rowEl);
    }
    return board;
  };

  /** The rack slots not staged, in order. */
  const rackTiles = (v: UiView): { slot: number; tile: string }[] =>
    [...v.rack].map((tile, slot) => ({ slot, tile })).filter((t) => !staged.some((s) => s.slot === t.slot));

  const renderRack = (v: UiView, interactive: boolean): HTMLElement => {
    const rack = el("div", { class: "wt-rack", role: "group", "aria-label": "Your tiles" });
    for (const { slot, tile } of rackTiles(v)) {
      const acorn = tile === "?";
      const value = acorn ? 0 : layout!.values[tile.charCodeAt(0) - 97]!;
      const classes = ["wt-rack-tile"];
      if (selected === slot) classes.push("selected");
      if (swapping?.has(slot)) classes.push("swap");
      const b = el(
        "button",
        {
          type: "button",
          class: classes.join(" "),
          "data-slot": String(slot),
          "aria-pressed": String(selected === slot || Boolean(swapping?.has(slot))),
          "aria-label": acorn ? "An Acorn: stands for any letter, 0 points" : `${tile.toUpperCase()}, ${value} ${value === 1 ? "point" : "points"}`,
        },
        el("span", { class: "wt-letter", "aria-hidden": "true" }, acorn ? "🌰" : tile.toUpperCase()),
        el("span", { class: "wt-value", "aria-hidden": "true" }, String(value)),
      );
      if (interactive) b.addEventListener("click", () => onRackTile(slot));
      else b.disabled = true;
      rack.append(b);
    }
    return rack;
  };

  const renderActions = (v: UiView, interactive: boolean): HTMLElement => {
    const row = el("div", { class: "wt-actions" });
    // Each button carries an icon and its words; on a short stage the column
    // beside the board shows the icon and keeps the words as the accessible name.
    const ICONS: Record<string, string> = {
      "wt-play": "✓",
      "wt-recall": "↶",
      "wt-swap": "⇄",
      "wt-pass": "⏭",
      "wt-swap-confirm": "⇄",
      "wt-swap-cancel": "✕",
      "wt-zoom": zoomed ? "⊖" : "⊕",
    };
    const button = (cls: string, label: string, onPress: () => void, enabled: boolean): HTMLButtonElement => {
      const b = el(
        "button",
        { type: "button", class: cls, title: label },
        el("span", { class: "wt-act-icon", "aria-hidden": "true" }, ICONS[cls] ?? "•"),
        el("span", { class: "wt-act-label" }, label),
      );
      b.disabled = !enabled;
      b.addEventListener("click", onPress);
      return b;
    };
    const zoomButton = (): HTMLButtonElement => {
      const b = button("wt-zoom", zoomed ? "Zoom out" : "Zoom in", toggleZoom, true);
      b.setAttribute("aria-pressed", String(zoomed));
      return b;
    };
    if (swapping) {
      const n = swapping.size;
      row.append(
        button("wt-swap-confirm", n === 0 ? "Pick tiles to swap" : `Swap ${n} ${n === 1 ? "tile" : "tiles"}`, confirmSwap, interactive && n > 0),
        button("wt-swap-cancel", "Cancel", () => {
          swapping = null;
          render();
        }, interactive),
        zoomButton(),
      );
      return row;
    }
    const canSwap = v.bagLen >= layout!.rackSize;
    row.append(
      button("wt-play", "Play", playStaged, interactive && staged.length > 0),
      button("wt-recall", "Recall", () => {
        staged = [];
        selected = null;
        refusal = null;
        render();
      }, interactive && staged.length > 0),
      button("wt-swap", canSwap ? "Swap…" : "Bag low", () => {
        staged = [];
        selected = null;
        swapping = new Set();
        render();
      }, interactive && canSwap),
      button("wt-pass", "Pass", () => void submit("-"), interactive),
      zoomButton(),
    );
    return row;
  };

  const renderAcornPicker = (): HTMLElement => {
    const picker = el("div", { class: "wt-acorn-picker", role: "dialog", "aria-label": "Which letter is this Acorn?" });
    const head = el("div", { class: "wt-acorn-head" }, el("p", { class: "wt-acorn-title" }, "Which letter is this Acorn?"));
    picker.append(head);
    const grid = el("div", { class: "wt-acorn-letters" });
    for (let i = 0; i < 26; i += 1) {
      const letter = String.fromCharCode(65 + i);
      const b = el("button", { type: "button", class: "wt-acorn-letter" }, letter);
      b.addEventListener("click", () => {
        if (!acornAt) return;
        staged.push({ row: acornAt.row, col: acornAt.col, letter, slot: acornAt.slot });
        refusal = null;
        acornAt = null;
        selected = null;
        render();
      });
      grid.append(b);
    }
    const cancel = el("button", { type: "button", class: "wt-acorn-cancel" }, "Cancel");
    cancel.addEventListener("click", () => {
      acornAt = null;
      render();
    });
    head.append(cancel);
    picker.append(grid);
    return picker;
  };

  const renderTutor = (): HTMLElement | null => {
    if (!wordTreeTutorEnabled() || !game) return null;
    const panel = el("section", { class: "wt-tutor", "aria-label": "Tutor" });
    if (coach) panel.append(el("p", { class: "wt-coach" }, coach));
    const report = humanTurn(view()) ? game.tutor() : null;
    if (report) {
      const list = el("ol", { class: "wt-tutor-list" });
      for (const o of report.options.slice(0, 3)) {
        const what = o.words.length ? `${o.words.map((w) => w.toUpperCase()).join(", ")} for ${o.score}` : o.code === "-" ? "pass" : `swap (${o.code.slice(2)})`;
        list.append(el("li", {}, what));
      }
      panel.append(
        el("p", { class: "wt-tutor-note" }, "The engine’s top picks. Each score is exact; the ranking is its opinion of the tiles you would keep."),
        list,
      );
    }
    return panel.childNodes.length ? panel : null;
  };

  const statusLine = (v: UiView): string => {
    if (refusal) return refusal;
    if (typing && cursor && staged.length === 0) {
      return `Typing ${across ? "across" : "down"} from row ${cursor.row + 1}, column ${cursor.col + 1}. Press / to turn.`;
    }
    if (staged.length && game) {
      const p = game.preview(staged);
      if (p.ok) return previewLine(p.words, p.total, p.fullBloom, layout!.fullBloom);
      if (p.badWord) return `${p.badWord.toUpperCase()} is not in the dictionary`;
      return p.error ?? "";
    }
    if (swapping) return "Tap the tiles to swap. Swapping ends your turn and scores nothing.";
    // The opening tip lives here, in the reserved line, not in a toast: on a
    // short stage a toast would sit over the rack.
    if (!status && !v.last && v.toMove === HUMAN) {
      return selected === null ? "Tap a tile, then a glowing square." : "Now tap a glowing square.";
    }
    return status || narrate(v.last);
  };

  function render(): void {
    if (!container || !game || !layout || ending) return;
    const v = game.view();
    const interactive = humanTurn(v);
    // The player owns focus and the zoomed board's scroll; a redraw must keep both.
    const before = container.querySelector<HTMLElement>(".wt-board-viewport");
    const scroll = before ? { left: before.scrollLeft, top: before.scrollTop } : null;
    const focus = focusKey(document.activeElement);
    const viewport = el(
      "div",
      zoomed
        ? { class: "wt-board-viewport zoomed", tabindex: "0", role: "region", "aria-label": "The board, zoomed in: scroll to move around it" }
        : { class: "wt-board-viewport" },
      renderBoard(v, interactive && !acornAt),
    );
    const column = el(
      "div",
      { class: "wt-game" },
      el("div", { class: "wt-play-area" }, viewport, renderActions(v, interactive && !acornAt)),
      el("p", { class: "wt-status", role: "status", "aria-live": "polite" }, statusLine(v)),
      renderRack(v, interactive && !acornAt),
    );
    const tutor = renderTutor();
    if (tutor) column.append(tutor);
    if (acornAt) column.append(renderAcornPicker());
    container.replaceChildren(column);
    markTiny();
    if (zoomed) {
      if (scroll) {
        viewport.scrollLeft = scroll.left;
        viewport.scrollTop = scroll.top;
      }
      const target = reveal ?? (scroll ? null : zoomFocus(v));
      if (target) bringIntoView(viewport, target);
    }
    reveal = null;
    restoreFocus(focus);
    declare();
  }

  /**
   * Below about 21px a square's mark (2L, 3W) and a tile's value are too small to
   * read, and axe rightly fails their contrast. Then the unzoomed board shows
   * letters only; each square's spoken label still says what it is, and Zoom
   * shows it all at 44px.
   */
  function markTiny(): void {
    const board = container?.querySelector<HTMLElement>(".wt-board-viewport:not(.zoomed) .wt-board");
    const cell = board?.querySelector<HTMLElement>(".wt-cell");
    if (board && cell) board.classList.toggle("wt-tiny", cell.getBoundingClientRect().width < 21);
  }
  let resizeWatch: ResizeObserver | null = null;

  type FocusKey = { kind: "cell"; row: number; col: number } | { kind: "slot"; slot: number } | { kind: "class"; cls: string };

  /** Which control had focus, by what survives a redraw: a square's position, a rack slot, a button's class. */
  function focusKey(active: Element | null): FocusKey | null {
    if (!(active instanceof HTMLElement) || !container?.contains(active)) return null;
    if (active.dataset.row !== undefined) return { kind: "cell", row: Number(active.dataset.row), col: Number(active.dataset.col) };
    if (active.dataset.slot !== undefined) return { kind: "slot", slot: Number(active.dataset.slot) };
    const cls = active.classList[0];
    return cls ? { kind: "class", cls } : null;
  }

  function restoreFocus(key: FocusKey | null): void {
    if (!container) return;
    const want = typing && cursor ? ({ kind: "cell", row: cursor.row, col: cursor.col } as const) : key;
    if (!want) return;
    const target =
      want.kind === "cell"
        ? container.querySelector<HTMLElement>(`.wt-cell[data-row="${want.row}"][data-col="${want.col}"]`)
        : want.kind === "slot"
          ? container.querySelector<HTMLElement>(`.wt-rack-tile[data-slot="${want.slot}"]`)
          : container.querySelector<HTMLElement>(`.${want.cls}`);
    if (target && !(target as HTMLButtonElement).disabled) target.focus({ preventScroll: true });
  }

  /** Where the zoomed board should look first: your newest tile, the square a selected tile can go, the engine's last word, the Seed. */
  function zoomFocus(v: UiView): { row: number; col: number } {
    const newest = staged[staged.length - 1];
    if (newest) return newest;
    if (selected !== null && game) {
      const first = game.nextSquares(staged)[0];
      if (first) return { row: first[0], col: first[1] };
    }
    const last = v.last?.squares[0];
    if (last) return { row: last[0], col: last[1] };
    return { row: layout!.seed[0], col: layout!.seed[1] };
  }

  /** Scroll the zoomed board so a square sits in the middle of it. */
  function bringIntoView(viewport: HTMLElement, sq: { row: number; col: number }): void {
    const cell = viewport.querySelector<HTMLElement>(`.wt-cell[data-row="${sq.row}"][data-col="${sq.col}"]`);
    if (!cell) return;
    viewport.scrollLeft = cell.offsetLeft - viewport.clientWidth / 2 + cell.offsetWidth / 2;
    viewport.scrollTop = cell.offsetTop - viewport.clientHeight / 2 + cell.offsetHeight / 2;
  }

  function toggleZoom(): void {
    zoomed = !zoomed;
    render();
  }

  // ---------- typing ----------

  /** The direction the staged tiles fix, if two or more are down. */
  function stagedDirection(): boolean | null {
    if (staged.length < 2) return null;
    if (staged.every((t) => t.row === staged[0]!.row)) return true;
    if (staged.every((t) => t.col === staged[0]!.col)) return false;
    return null;
  }

  /** The next square from `from` along the typing direction that holds no tile, or null off the board. */
  function nextFree(v: UiView, from: { row: number; col: number }): { row: number; col: number } | null {
    let { row, col } = from;
    while (row < 13 && col < 13) {
      const empty = v.board[row]![col] === "." && !staged.some((t) => t.row === row && t.col === col);
      if (empty) return { row, col };
      if (across) col += 1;
      else row += 1;
    }
    return null;
  }

  function typeLetter(letter: string): void {
    if (!game || !cursor) return;
    const v = game.view();
    const fixed = stagedDirection();
    if (fixed !== null) across = fixed;
    const square = nextFree(v, cursor);
    // The core decides: a letter goes only where `next_squares` offers.
    if (!square || !game.nextSquares(staged).some(([r, c]) => r === square.row && c === square.col)) {
      refusal = "That square is not on your play’s line.";
      render();
      return;
    }
    const used = new Set(staged.map((t) => t.slot));
    const rack = [...v.rack];
    let slot = rack.findIndex((t, i) => t === letter && !used.has(i));
    let shown = letter;
    if (slot < 0) {
      slot = rack.findIndex((t, i) => t === "?" && !used.has(i));
      shown = letter.toUpperCase(); // an Acorn standing as this letter
    }
    if (slot < 0) {
      refusal = `There is no ${letter.toUpperCase()} in your rack.`;
      render();
      return;
    }
    staged.push({ row: square.row, col: square.col, letter: shown, slot });
    refusal = null;
    selected = null;
    const after = across ? { row: square.row, col: square.col + 1 } : { row: square.row + 1, col: square.col };
    cursor = after.row < 13 && after.col < 13 ? after : square;
    reveal = square;
    render();
  }

  function onKey(e: KeyboardEvent): void {
    if (!game || !humanTurn(game.view()) || acornAt || swapping) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    const onCell = active instanceof HTMLElement && active.dataset.row !== undefined;
    if (/^[a-zA-Z]$/.test(e.key) && onCell) {
      e.preventDefault();
      if (!typing || !cursor) {
        cursor = { row: Number(active.dataset.row), col: Number(active.dataset.col) };
        typing = true;
      }
      typeLetter(e.key.toLowerCase());
    } else if (e.key === "/" && onCell) {
      e.preventDefault();
      typing = true;
      cursor ??= { row: Number(active.dataset.row), col: Number(active.dataset.col) };
      across = !across;
      render();
    } else if (e.key === "Backspace" && staged.length > 0) {
      e.preventDefault();
      const last = staged.pop()!;
      cursor = { row: last.row, col: last.col };
      typing = true;
      refusal = null;
      render();
    } else if (e.key === "Enter" && onCell && staged.length > 0) {
      e.preventDefault();
      playStaged();
    } else if (e.key === "Escape" && staged.length > 0) {
      e.preventDefault();
      staged = [];
      refusal = null;
      typing = false;
      render();
    }
  }

  // ---------- input ----------

  function onRackTile(slot: number): void {
    if (!game || !humanTurn(game.view())) return;
    if (swapping) {
      if (swapping.has(slot)) swapping.delete(slot);
      else swapping.add(slot);
    } else {
      selected = selected === slot ? null : slot;
    }
    render();
  }

  function onSquare(row: number, col: number): void {
    if (!game) return;
    const v = game.view();
    if (!humanTurn(v)) return;
    cursor = { row, col };
    const already = staged.findIndex((s) => s.row === row && s.col === col);
    if (already >= 0) {
      staged.splice(already, 1);
      refusal = null;
      render();
      return;
    }
    if (selected === null) return;
    // The core decides where a tile may go; a square it does not offer does nothing.
    if (!game.nextSquares(staged).some(([r, c]) => r === row && c === col)) return;
    const tile = v.rack[selected]!;
    if (tile === "?") {
      acornAt = { row, col, slot: selected };
      render();
      return;
    }
    staged.push({ row, col, letter: tile, slot: selected });
    selected = null;
    status = "";
    refusal = null;
    reveal = { row, col };
    render();
  }

  function playStaged(): void {
    if (!game || staged.length === 0) return;
    const code = game.stagedCode(staged);
    const assessed = code && wordTreeTutorEnabled() ? game.assess(code) : null;
    const result = game.playTiles(staged);
    if (result !== "applied") {
      refusal = `Not played: ${game.lastError() || "that play is not allowed"}.`;
      render();
      return;
    }
    coach = assessed ? [assessed.scoreLine, assessed.valueLine].filter(Boolean).join(" ") : null;
    status = "";
    clearTurn();
    void afterHumanMove();
  }

  function confirmSwap(): void {
    if (!game || !swapping || swapping.size === 0) return;
    const rack = game.view().rack;
    const tiles = [...swapping].map((slot) => rack[slot]!);
    void submit(exchangeCode(tiles));
  }

  async function submit(code: string): Promise<void> {
    if (!game) return;
    const assessed = wordTreeTutorEnabled() ? game.assess(code) : null;
    if (game.play(code) !== "applied") {
      refusal = `Not played: ${game.lastError() || "that move is not allowed"}.`;
      render();
      return;
    }
    coach = assessed ? assessed.valueLine : null;
    status = "";
    clearTurn();
    await afterHumanMove();
  }

  async function afterHumanMove(): Promise<void> {
    render();
    await step();
  }

  /** Let the engine move while it is its turn; then finish or hand back. */
  async function step(): Promise<void> {
    if (!game || disposed) return;
    while (game.view().result === -1 && game.toMove() === ENGINE) {
      busy = true;
      render();
      await sleep(beats.think);
      if (disposed || !game) return;
      const code = game.liveMove(level) ?? "-";
      game.play(code);
      busy = false;
      render();
    }
    busy = false;
    if (game.view().result !== -1) {
      finish();
      return;
    }
    render();
  }

  function showHint(): void {
    if (!game || !humanTurn(game.view())) return;
    const report = game.tutor();
    const best = report?.options[0];
    if (!best) return;
    game.markAssistance();
    const what = best.words.length
      ? `play ${best.words.map((w) => w.toUpperCase()).join(", ")} for ${best.score}`
      : best.code === "-"
        ? "pass"
        : `swap ${best.code.slice(2).toUpperCase()}`;
    status = `Hint: ${what}. Counts as assistance.`;
    render();
  }

  function endNow(): void {
    if (!game || ending) return;
    endedEarly = `Ended early — move ${game.view().moves + 1} was next`;
    finish();
  }

  // ---------- ending ----------

  const verify = (env: WordTreeEnvelope): VerifyResult => verifyRecord(verifier!, env);

  const shareUrlFor = async (env: WordTreeEnvelope): Promise<string> => {
    const payload = await encodeRecord(env);
    const url = new URL(location.href);
    url.search = "";
    url.searchParams.set("r", payload);
    return url.toString();
  };

  const finalBoard = (v: UiView): HTMLElement => {
    const wrap = el("div", { class: "wt-final" }, renderBoard(v, false));
    if (v.opponentRack !== null) {
      wrap.append(el("p", { class: "wt-final-rack" }, `${OPPONENT.name} held: ${v.opponentRack ? v.opponentRack.toUpperCase().replaceAll("?", "🌰") : "nothing"}`));
    }
    return wrap;
  };

  function finish(): void {
    if (!game || !container) return;
    ending = true;
    if (endedEarly === null) play?.ended();
    const v = game.view();
    container.replaceChildren(
      el(
        "div",
        { class: "wt-game" },
        renderBoard(v, false),
        el("p", { class: `wt-status wt-flash${v.result === HUMAN ? " win" : ""}`, role: "status" }, outcomeLabel(v, endedEarly)),
      ),
    );
    declare();
    window.setTimeout(() => {
      if (!disposed) void presentResult();
    }, beats.fanfare);
  }

  async function presentResult(): Promise<void> {
    if (!container || !game) return;
    const env = game.outcome(declareAssistanceEnabled()) as WordTreeEnvelope;
    const v = game.view();
    const label = outcomeLabel(v, endedEarly);
    container.replaceChildren(el("div", { class: "sol-loading" }, "Preparing your verifiable result…"));
    const shareUrl = await shareUrlFor(env);
    if (disposed || !container) return;
    const build = (): HTMLElement =>
      renderResultScreen(env, verify(env), {
        label,
        finalBoard: finalBoard(v),
        dictionary: game!.lexiconVersion(),
        shareUrl,
        onReverify: () => container!.replaceChildren(build()),
        onPlayAgain: () => void startGame(),
      });
    container.replaceChildren(build());
  }

  async function startGame(seedOverride?: bigint): Promise<void> {
    if (!game || disposed) return;
    busy = false;
    ending = false;
    endedEarly = null;
    coach = null;
    status = "";
    clearTurn();
    seed = seedOverride ?? randomSeed();
    game.newGame(seed);
    play?.began();
    exposeHook();
    render();
    await step();
  }

  /** Resume is replay: the seed, then every code both seats played. */
  async function applyResume(p: Progress): Promise<void> {
    if (!game || disposed) return;
    const rec = p.record as { seed?: unknown; moves?: unknown };
    const setup = p.setup as { level?: unknown };
    if (LEVELS.includes(setup.level as WordTreeLevel)) level = setup.level as WordTreeLevel;
    busy = false;
    ending = false;
    endedEarly = null;
    coach = null;
    status = "";
    clearTurn();
    seed = typeof rec.seed === "string" ? BigInt(rec.seed) : randomSeed();
    game.newGame(seed);
    play?.resumed();
    const codes = Array.isArray(rec.moves) ? (rec.moves as unknown[]).filter((m): m is string => typeof m === "string") : [];
    game.loadMoves(codes);
    exposeHook();
    render();
    await step();
  }

  async function showShared(payload: string): Promise<void> {
    if (!container || !verifier) return;
    let env: WordTreeEnvelope;
    try {
      env = await decodeRecord(payload);
    } catch {
      container.replaceChildren(el("div", { class: "sol-error" }, "This shared result could not be read."));
      return;
    }
    if (disposed || !container) return;
    const verification = verify(env);
    const v = verifier.view();
    const [first, second] = v.scores;
    const label =
      verification.status === "other-dictionary"
        ? "A WordTree game"
        : v.result === -1
          ? "Ended early"
          : v.result === 0
            ? `A draw at ${first}–${second}`
            : v.result === 1
              ? `The first player won ${first}–${second}`
              : `The Engine won ${second}–${first}`;
    const build = (): HTMLElement =>
      renderResultScreen(env, verification, {
        label,
        finalBoard: finalBoard(v),
        dictionary: verifier!.lexiconVersion(),
        shared: true,
        onReverify: () => container!.replaceChildren(build()),
        onPlayAgain: () => {
          location.href = location.pathname;
        },
      });
    container.replaceChildren(build());
  }

  const exposeHook = (): void => {
    if (!game) return;
    window.__wordtree = { game, refresh: () => render(), seed, busy: () => busy, submit: (code) => submit(code) };
  };

  return {
    mount(c: HTMLElement, services?: GameServices): void {
      container = c;
      frame = services?.frame ?? null;
      play = services?.play;
      disposed = false;
      level = wordTreeLevel();
      frame?.onSettingsChange(() => render()); // Hints flips the verb
      container.addEventListener("keydown", onKey);
      if (typeof ResizeObserver === "function") {
        resizeWatch = new ResizeObserver(() => markTiny());
        resizeWatch.observe(container);
      }
      declare();
      container.replaceChildren(el("div", { class: "sol-loading" }, "Loading WordTree…"));
      void (async () => {
        try {
          game = await WordTree.load();
          verifier = await WordTree.load();
          layout = game.layout();
        } catch {
          if (!disposed && container) {
            container.replaceChildren(el("div", { class: "sol-error" }, "Could not load the game engine."));
          }
          return;
        }
        if (disposed) return;
        const url = new URL(location.href);
        beats = url.searchParams.get("fast") === "1" ? FAST_BEATS : BEATS;
        const shared = url.searchParams.get("r");
        if (shared) {
          await showShared(shared);
          return;
        }
        if (pendingResume) {
          const p = pendingResume;
          pendingResume = null;
          await applyResume(p);
          return;
        }
        const seedParam = url.searchParams.get("seed");
        await startGame(seedParam !== null ? BigInt(seedParam) : undefined);
      })();
    },
    unmount(): void {
      disposed = true;
      delete window.__wordtree;
      container?.removeEventListener("keydown", onKey);
      resizeWatch?.disconnect();
      resizeWatch = null;
      container?.replaceChildren();
      container = null;
      frame = null;
      game = null;
      verifier = null;
    },
    snapshot(): Progress {
      const v = game?.view();
      const now = new Date().toISOString();
      const done = v !== undefined && v.result !== -1;
      return {
        v: 1,
        status: done ? "finished" : "in-progress",
        startedAt: now,
        updatedAt: now,
        setup: { mode: "free", seed: seed.toString(), level },
        record: { seed: seed.toString(), moves: game ? game.moves() : [] },
        summary: { line: done && v ? outcomeLabel(v, endedEarly) : `Move ${(v?.moves ?? 0) + 1} · you ${v?.scores[0] ?? 0}–${v?.scores[1] ?? 0}` },
      };
    },
    resume(p: Progress): void {
      if (game) void applyResume(p);
      else pendingResume = p;
    },
  };
}
