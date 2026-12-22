//! Cribbage over the `cribbage-wasm` binding: two-hand, six-card cribbage to
//! 121 against the shelf's engine, on one device.
//!
//! Four things drive the UI, and all four come from the core:
//!
//! - **You only ever see your own view.** The wrapper has no `state()`; the
//!   engine's hand is not in any buffer this file reads. Card backs are drawn
//!   from a *count*.
//! - **The core decides legality.** Every card is tappable; what does not play
//!   is refused by the core rather than gated here. The one piece of UI-side
//!   gating is the discard's "two selected" confirm, because a throw is two
//!   cards and one tap is not a move.
//! - **Counting is a move.** With manual counting off (the default) the UI
//!   submits the core's exact claim on your behalf after a beat, narrating the
//!   breakdown; with it on, you type a number and the core grades it — an
//!   under-count is the engine's by muggins.
//! - **The game's value is stated.** A win is worth 1, a skunk 2, a double
//!   skunk 3; the record carries it and the end screen says it.
//!
//! A finished game is a verifiable `pond-outcome` record, shareable via `?r=`.

import type { GameModule, GameServices } from "../../contract.js";
import type { PlayService } from "../../usage/play.js";
import type { GameFrame, GameFrameSpec } from "../../game-frame.js";
import type { Progress } from "../../progress.js";
import type { SettingRow } from "../../settings-sheet.js";
import { beatSound, beatWord } from "../../beats.js";
import { captureUiState, restoreUiState } from "../../ui-state.js";
import {
  cribbageBoard,
  cribbageLevel,
  cribbageManualCount,
  cribbageSeatsFlipped,
  cribbageTutorEnabled,
  declareAssistanceEnabled,
  hintsEnabled,
  setCribbageBoard,
  setCribbageLevel,
  setCribbageManualCount,
  setCribbageSeatsFlipped,
  setCribbageTutor,
  type CribbageBoard,
  type CribbageLevel,
} from "../../settings.js";
import {
  advancePegs,
  paintPegs,
  pegSteps,
  renderBoard,
  scoreEvents,
  type Pegs,
  type ScoreEvent,
} from "./cribbage-board.js";
import {
  decodeRecord,
  encodeRecord,
  verifyRecord,
  type CribbageEnvelope,
  type VerifyResult,
} from "./cribbage-outcome.js";
import {
  CLAIM_BASE,
  Cribbage,
  discardCode,
  GO_CODE,
  PLAY_BASE,
  type Assessment,
  type CardView,
  type LastEvent,
  type Phase,
  type Level,
  type RevealedHand,
  type UiView,
} from "./cribbage-wasm.js";

declare global {
  interface Window {
    /** E2E hook: the live binding + a re-render, so tests drive the core. */
    __cribbage?: {
      game: Cribbage;
      refresh: () => void;
      seed: bigint;
      /** True while the engine is moving or a beat is playing — tests wait on this. */
      busy: () => boolean;
    };
  }
}

/** The opponent's identity — honest: it is the shelf's engine. */
const OPPONENT = { name: "The Engine", avatar: "🤖" } as const;
/**
 * The persona slot for the opt-in local-AI opponent, wired the way Furrow wires
 * Millet so the LLM trial is a name and a prompt, not a UI change. The trial
 * has not shipped for cribbage (plan O4), so the slot is reserved and unused.
 */
const LOCAL_AI_PERSONA = { name: "The Engine", avatar: "🤖" } as const;
type OpponentKind = "engine" | "local-ai";

const HUMAN = 1 as const;
const ENGINE = 2 as const;

/**
 * The beats: how long the engine appears to think, the pause after a scoring
 * event so its line can be read, the pause before an automatic claim so the
 * hand is seen before it is counted, and the beat before the result screen.
 *
 * `?fast=1` collapses them to a frame. It exists for the browser suite: a full
 * game is ~10 deals of beats, which held a CI worker for over a minute per
 * engine while asserting nothing about the beats themselves, and the mobile
 * leg was starving other suites' page loads (2026-08-29, run 33263190505).
 */
const BEATS = { think: 420, settle: 260, show: 900, fanfare: 1400 } as const;
const FAST_BEATS = { think: 16, settle: 16, show: 16, fanfare: 60 } as const;
let beats: { think: number; settle: number; show: number; fanfare: number } = BEATS;

const LEVELS: readonly CribbageLevel[] = ["Easy", "Medium", "Hard", "Expert"];
const BOARD_MODES: readonly { value: CribbageBoard; label: string }[] = [
  { value: "board", label: "Full board" },
  { value: "bars", label: "Two score bars" },
  { value: "recap", label: "Replay the pegging after each deal" },
];
const TARGET = 121;
const SKUNK_LINE = 90;
/** How long a peg rests in each hole as it walks; `?fast=1` and reduced motion jump. */
const HOLE_MS = 45;
/** How long the recap board stays up after its last peg comes to rest. */
const RECAP_LINGER = 1600;

const SUITS = ["♣", "♦", "♥", "♠"] as const;
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;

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

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });

function randomSeed(): bigint {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  return (BigInt(buf[0]!) << 21n) ^ BigInt(buf[1]!);
}

// ---------- pure helpers (unit-tested) ----------

/** Whether a suit draws red (♦ ♥). */
export function isRed(suit: number): boolean {
  return suit === 1 || suit === 2;
}

/** How a card reads: rank then suit glyph. */
export function cardLabel(c: CardView): string {
  return `${RANKS[c.rank - 1] ?? "?"}${SUITS[c.suit] ?? "?"}`;
}

/** Where a peg sits along the track, as a percentage of 121, clamped. */
export function pegPercent(score: number): number {
  return Math.max(0, Math.min(100, (score / TARGET) * 100));
}

const who = (seat: 1 | 2, opponent: string): string => (seat === HUMAN ? "You" : opponent);

/** The end screen's headline: the score and the game's value. */
export function outcomeLabel(v: UiView, endedEarly: string | null): string {
  if (v.result === -1) return endedEarly ?? "Ended early";
  const [you, them] = v.scores;
  const games = v.value === 1 ? "1 game" : `${v.value} games`;
  if (v.result === HUMAN) {
    const verb = v.value === 3 ? "double-skunked" : v.value === 2 ? "skunked" : "beat";
    return v.value === 1
      ? `You won ${you}–${them} — worth ${games}`
      : `You ${verb} ${OPPONENT.name} ${you}–${them} — worth ${games}`;
  }
  const verb = v.value === 3 ? "double-skunked you" : v.value === 2 ? "skunked you" : "won";
  return `${OPPONENT.name} ${verb} ${them}–${you} — worth ${games}`;
}

/** What to do now, in one line. */
export function turnLine(v: UiView, opponent: string): string {
  const mine = v.toMove === HUMAN;
  switch (v.phase) {
    case "discard": {
      const crib = v.dealer === HUMAN ? "your crib" : `${opponent}'s crib`;
      return mine
        ? `Choose two cards to throw — it is ${crib}.`
        : `${opponent} is choosing its throw to ${crib}.`;
    }
    case "peg":
      if (!mine) return `${opponent} to play — the count is ${v.count}.`;
      return v.legal.length === 1 && v.legal[0] === GO_CODE
        ? `Nothing plays under 31 — say go. The count is ${v.count}.`
        : `Your play — the count is ${v.count}.`;
    case "showNonDealer":
    case "showDealer": {
      const owner = (v.phase === "showDealer") === (v.dealer === HUMAN) ? "your hand" : `${opponent}'s hand`;
      return `The show: counting ${owner}.`;
    }
    case "showCrib":
      return `The show: counting the crib (${v.dealer === HUMAN ? "yours" : `${opponent}'s`}).`;
    case "over":
      return "Game over.";
  }
}

function breakdownWords(b: NonNullable<LastEvent["actual"]>): string {
  const parts: string[] = [];
  if (b.fifteens) parts.push(`fifteens ${b.fifteens}`);
  if (b.pairs) parts.push(`pairs ${b.pairs}`);
  if (b.runs) parts.push(`runs ${b.runs}`);
  if (b.flush) parts.push(`flush ${b.flush}`);
  if (b.nobs) parts.push(`nobs ${b.nobs}`);
  return parts.join(", ");
}

/** A scoring event as one line, or null when nothing scored. */
export function scoredLine(last: LastEvent, opponent: string): string | null {
  const name = who(last.seat, opponent);
  switch (last.kind) {
    case "heels":
      return `${name}: 2 for his heels`;
    case "go":
      return `${name}: 1 for the go`;
    case "lastCard":
      return `${name}: 1 for last card`;
    case "peg": {
      if (last.points === 0) return null;
      const parts: string[] = [];
      if (last.fifteen) parts.push(`fifteen ${last.fifteen}`);
      if (last.thirtyOne) parts.push(`thirty-one ${last.thirtyOne}`);
      if (last.pairs) parts.push(`${last.pairs === 2 ? "a pair" : last.pairs === 6 ? "pair royal" : "double pair royal"} ${last.pairs}`);
      if (last.run) parts.push(`run of ${last.run}`);
      return `${name}: ${parts.join(", ")} — ${last.points}`;
    }
    case "claim": {
      const actual = last.actual!;
      const claimed = last.claimed ?? 0;
      const muggins = last.muggins ?? 0;
      const other = last.seat === HUMAN ? opponent : "You";
      const verb = last.seat === HUMAN ? "counted" : "counted";
      if (muggins > 0) return `${name} ${verb} ${claimed} of ${actual.total} — ${other} took ${muggins} by muggins`;
      if (claimed > actual.total) return `${name} claimed ${claimed} but the hand is ${actual.total}: ${breakdownWords(actual)}`;
      const words = actual.total === 0 ? "nothing" : breakdownWords(actual);
      return `${name} ${verb} ${actual.total}: ${words}`;
    }
  }
}

/**
 * The word over the table for a scoring event (beats, phase 9), or null when the
 * seat's line is all it deserves — heels, a go, last card. Pegging calls fifteen
 * first, then thirty-one, a pair by its size, a run by its length; the show calls
 * the hand's (or the crib's) total, a hand of nothing is a nineteen, and muggins
 * names what was taken. Pure.
 */
export function beatCall(last: LastEvent, phase: Phase): string | null {
  if (last.kind === "peg") {
    if (last.points === 0) return null;
    if (last.fifteen) return "Fifteen two!";
    if (last.thirtyOne) return "Thirty-one!";
    if (last.pairs) return last.pairs === 2 ? "A pair!" : last.pairs === 6 ? "Pair royal!" : "Double pair royal!";
    if (last.run) return `Run of ${RUN_WORDS[last.run] ?? last.run}!`;
    return null;
  }
  if (last.kind === "claim") {
    if ((last.muggins ?? 0) > 0) return `Muggins ${last.muggins}!`;
    const total = last.actual?.total ?? 0;
    if (total === 0) return "Nineteen!";
    return `${phase === "showCrib" ? "Crib" : "Hand"}: ${total}!`;
  }
  return null;
}
const RUN_WORDS: Readonly<Record<number, string>> = { 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven" };

/** The coach's line plus a pointer at the better move, hedged like the line. */
export function coachFor(a: Assessment, best: number | null): string {
  if (a.regret === 0 || best === null) return a.line;
  if (a.exact) return `${a.line} Best keep: throw pair ${best}.`;
  return `${a.line} It would have played card ${best - PLAY_BASE + 1}.`;
}

// ---------- the module ----------

interface ResultScreenOpts {
  label: string;
  finalTable: HTMLElement;
  shareUrl?: string;
  shared?: boolean;
  onReverify?: () => void;
  onPlayAgain?: () => void;
}

function renderResultScreen(
  env: CribbageEnvelope,
  verification: VerifyResult,
  opts: ResultScreenOpts,
): HTMLElement {
  const rec = env.payload;
  const section = el("section", { class: "sol-result", role: "region", "aria-label": "Result" });
  section.append(
    el(
      "h2",
      { class: "sol-headline" },
      verification.ok ? `${opts.label} — verifiable` : "Verification FAILED — this result does not check out",
    ),
  );
  const badge = el("p", { class: `sol-verify-badge ${verification.ok ? "ok" : "fail"}`, role: "status" });
  badge.textContent = verification.ok
    ? "Verified ✓ — re-checked by replaying every deal, throw, play and count against the core."
    : `Verification failed — expected hash ${verification.expected}, replay produced ${verification.actual}.`;
  section.append(badge, opts.finalTable);

  const dl = el("dl", { class: "sol-record" });
  const row = (term: string, value: string, cls = ""): void => {
    dl.append(el("dt", {}, term), el("dd", cls ? { class: cls } : {}, value));
  };
  row("Result", opts.label);
  row("Moves", String(rec.move_count));
  if (rec.score !== undefined) row("Worth", `${rec.score} ${rec.score === 1 ? "game" : "games"}`);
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
  if (controls.childNodes.length) section.append(controls);
  return section;
}

/**
 * The New game card: difficulty and which way the table faces. Both are decisions
 * for the start of a game, not the middle of a deal — the seats stay put once cards
 * are out. Each row persists itself; `onChange` lets the live module follow.
 */
export function cribbageSetupRows(onChange?: { level?(l: CribbageLevel): void }): SettingRow[] {
  return [
    {
      kind: "choice",
      id: "level",
      label: "Difficulty",
      hint: "Expert throws by exact expectation over every card that could be cut and looks two plays ahead when pegging. It never sees your hand.",
      value: cribbageLevel(),
      options: LEVELS.map((l) => ({ value: l, label: l })),
      onChange: (v) => {
        setCribbageLevel(v as CribbageLevel);
        onChange?.level?.(v as CribbageLevel);
      },
    },
    {
      kind: "toggle",
      id: "seats",
      label: "Your hand on top, the engine's below",
      value: cribbageSeatsFlipped(),
      onChange: (on) => setCribbageSeatsFlipped(on),
    },
  ];
}

/** The poster's setup card — the registry's `setup` factory. */
export const cribbageSetup = (): SettingRow[] => cribbageSetupRows();

/** Construct a fresh cribbage module (the registry `load`). */
export function cribbageModule(): GameModule {
  let game: Cribbage | null = null;
  let verifier: Cribbage | null = null;
  let container: HTMLElement | null = null;
  let disposed = false;
  let busy = false;
  let ending = false;
  let frame: GameFrame | null = null;
  let play: PlayService | undefined;
  let pendingResume: Progress | null = null;
  /** Every code played this game, both seats, in order — the progress record. */
  let moves: number[] = [];
  let toasted = false;
  let seed = 0n;
  let level: CribbageLevel = cribbageLevel();
  let status = "";
  /** Hand positions selected for the throw (at most two). */
  let selected: number[] = [];
  let coachMsg: string | null = null;
  let pendingCoach: string | null = null;
  let endedEarly: string | null = null;
  let tutorView: { note: string; options: string[]; hash: string } | null = null;
  // The board. `pegs` is each seat's pair at rest (the front peg IS the score);
  // `shown` is where the front peg is drawn right now, behind `pegs` while a
  // walk is under way; `back` is where the back peg is drawn — it leaps to the
  // old score the moment a walk begins, which is the leapfrog on a real board.
  const restPegs = (): { 1: Pegs; 2: Pegs } => ({ 1: { back: 0, front: 0 }, 2: { back: 0, front: 0 } });
  let pegs: { 1: Pegs; 2: Pegs } = restPegs();
  let shown: { 1: number; 2: number } = { 1: 0, 2: 0 };
  let back: { 1: number; 2: number } = { 1: 0, 2: 0 };
  let lastScores: [number, number] = [0, 0];
  let lastDealNo = 1;
  /** Score changes this deal, for the recap. */
  let dealEvents: ScoreEvent[] = [];
  /** Walks still to paint, in order. */
  let walkQueue: ScoreEvent[] = [];
  let walking = false;
  let recap: { dealNo: number; events: ScoreEvent[] } | null = null;
  let recapTimer = 0;
  // The persona slot is wired but empty (plan O4): the engine is the opponent.
  const opponentKind = "engine" as OpponentKind;
  const opponentIdentity = (): { name: string; avatar: string } =>
    opponentKind === "local-ai" ? LOCAL_AI_PERSONA : OPPONENT;

  const setStatus = (text: string): void => {
    status = text;
    const node = container?.querySelector(".crib-status");
    if (node) node.textContent = text;
  };

  // ---------- rendering ----------

  const cardNode = (c: CardView, attrs: Record<string, string> = {}, tag: "button" | "div" = "div"): HTMLElement => {
    const colour = isRed(c.suit) ? "red" : "black";
    const node = el(tag, { ...attrs, class: `crib-card ${colour} ${attrs.class ?? ""}`.trim(), "aria-label": attrs["aria-label"] ?? cardLabel(c) });
    if (tag === "button") node.setAttribute("type", "button");
    else node.setAttribute("role", "img");
    node.append(el("span", { class: "crib-rank" }, RANKS[c.rank - 1] ?? "?"), el("span", { class: "crib-suit" }, SUITS[c.suit] ?? "?"));
    return node;
  };
  const backNode = (): HTMLElement => el("div", { class: "crib-card back", "aria-hidden": "true" });

  const renderTurnbar = (v: UiView): HTMLElement => {
    const mine = v.toMove === HUMAN;
    const crib = (seat: 1 | 2): string => (v.dealer === seat ? " · crib" : "");
    return el(
      "div",
      { class: "crib-turnbar", role: "status" },
      el("span", { class: `crib-seat you${mine ? " active" : ""}` }, `You ${v.scores[0]}${crib(HUMAN)}`),
      el(
        "span",
        { class: `crib-seat them${mine ? "" : " active"}` },
        `${opponentIdentity().avatar} ${opponentIdentity().name} ${v.scores[1]}${crib(ENGINE)}`,
      ),
    );
  };

  const names = (): { 1: string; 2: string } => ({ 1: "You", 2: opponentIdentity().name });

  /** The compact alternative: two bars to 121 with the skunk line at 90. */
  const renderBars = (): HTMLElement => {
    const track = (seat: 1 | 2): HTMLElement =>
      el(
        "div",
        { class: `crib-track ${seat === HUMAN ? "you" : "them"}`, role: "img", "aria-label": `${names()[seat]}: ${shown[seat]} of ${TARGET}` },
        el("span", { class: "crib-skunk", "aria-hidden": "true", style: `left:${pegPercent(SKUNK_LINE)}%` }),
        el("span", { class: "crib-bar-peg", "aria-hidden": "true", "data-seat": String(seat), "data-hole": String(shown[seat]), style: `left:${pegPercent(shown[seat])}%` }),
      );
    return el(
      "div",
      { class: "crib-pegboard crib-bars", role: "group", "aria-label": "Peg board" },
      track(ENGINE),
      track(HUMAN),
      el("span", { class: "crib-skunk-label", "aria-hidden": "true" }, "skunk line"),
    );
  };

  /** The real board, pegs drawn where the walk has them. */
  const renderLiveBoard = (): SVGSVGElement =>
    renderBoard({
      pegs: { 1: { back: back[1], front: pegs[1].front }, 2: { back: back[2], front: pegs[2].front } },
      shown,
      names: names(),
    });

  /** The board at rest for a finished game: the pegs on the final scores. */
  const renderFinalBoard = (v: UiView): SVGSVGElement => {
    const at = (seat: 1 | 2): Pegs => {
      const score = Math.min(v.scores[seat - 1]!, TARGET);
      return pegs[seat].front === score ? pegs[seat] : { back: score, front: score };
    };
    return renderBoard({ pegs: { 1: at(1), 2: at(2) }, shown: { 1: at(1).front, 2: at(2).front }, names: names() });
  };

  /** What sits in the board slot of the table: the board, the bars, the recap, or nothing. */
  const renderBoardSlot = (): HTMLElement | SVGSVGElement | null => {
    if (recap) {
      return el(
        "div",
        { class: "crib-recap", role: "status" },
        el("p", { class: "crib-recap-title" }, `Deal ${recap.dealNo} — the pegging`),
        renderLiveBoard(),
      );
    }
    const mode = cribbageBoard();
    if (mode === "board") return renderLiveBoard();
    if (mode === "bars") return renderBars();
    return null;
  };

  /** Walk the queued score changes hole by hole, painting whichever board is on screen. */
  const startWalk = (): void => {
    if (walking) return;
    walking = true;
    const instant = (): boolean => beats === FAST_BEATS || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = (): void => {
      if (disposed) {
        walking = false;
        return;
      }
      const head = walkQueue[0];
      if (!head) {
        walking = false;
        return;
      }
      const seat = head.seat;
      if (shown[seat] === head.from) back = { ...back, [seat]: head.from };
      const steps = pegSteps(shown[seat], head.to);
      if (steps.length === 0) {
        walkQueue = walkQueue.slice(1);
        tick();
        return;
      }
      const next = instant() ? steps[steps.length - 1]! : steps[0]!;
      shown = { ...shown, [seat]: next };
      if (container) paintPegs(container, seat, next, back[seat]);
      window.setTimeout(tick, instant() ? 0 : HOLE_MS);
    };
    tick();
  };

  /** The deal is over: put the board up with the pegs where the deal began and replay it. */
  const startRecap = (dealNo: number, events: ScoreEvent[]): void => {
    const startOf = (seat: 1 | 2): number => events.find((e) => e.seat === seat)?.from ?? pegs[seat].front;
    shown = { 1: startOf(1), 2: startOf(2) };
    back = { ...shown };
    walkQueue = [...events];
    recap = { dealNo, events };
    const holes = events.reduce((n, e) => n + (e.to - e.from), 0);
    const fast = beats === FAST_BEATS;
    window.clearTimeout(recapTimer);
    recapTimer = window.setTimeout(
      () => {
        recap = null;
        render();
      },
      fast ? 60 : holes * HOLE_MS + RECAP_LINGER,
    );
  };

  /**
   * Bring the board's model up to the view: advance the pegs for any score
   * change, queue the walk (or bank it for the recap), and notice a deal ending.
   */
  const syncBoard = (v: UiView): void => {
    const events = scoreEvents(lastScores, v.scores);
    lastScores = v.scores;
    for (const e of events) pegs = { ...pegs, [e.seat]: advancePegs(pegs[e.seat], e.to) };
    const mode = cribbageBoard();
    if (mode === "recap") {
      dealEvents = [...dealEvents, ...events];
      if (v.dealNo !== lastDealNo && dealEvents.length) startRecap(lastDealNo, dealEvents);
      if (!recap) {
        // Nothing to walk while the board is down: the pegs sit on the score.
        shown = { 1: pegs[1].front, 2: pegs[2].front };
        back = { 1: pegs[1].back, 2: pegs[2].back };
      }
    } else {
      walkQueue = [...walkQueue, ...events];
    }
    if (v.dealNo !== lastDealNo) {
      lastDealNo = v.dealNo;
      dealEvents = [];
    }
    if (walkQueue.length) startWalk();
  };

  const resetBoard = (): void => {
    pegs = restPegs();
    shown = { 1: 0, 2: 0 };
    back = { 1: 0, 2: 0 };
    lastScores = [0, 0];
    lastDealNo = 1;
    dealEvents = [];
    walkQueue = [];
    recap = null;
    window.clearTimeout(recapTimer);
  };

  const renderRevealed = (r: RevealedHand, interactive: boolean): HTMLElement => {
    const ownerName = r.step === "crib" ? `${who(r.owner, opponentIdentity().name)} — the crib` : `${who(r.owner, opponentIdentity().name)}`;
    const box = el("div", { class: `crib-revealed ${r.owner === HUMAN ? "you" : "them"}${r.actual ? " graded" : ""}`, "data-step": r.step });
    box.append(el("p", { class: "crib-revealed-owner" }, ownerName));
    box.append(el("div", { class: "crib-cards" }, ...r.cards.map((c) => cardNode(c))));
    if (r.actual) {
      const words = r.actual.total === 0 ? "nothing" : breakdownWords(r.actual);
      const claimed = r.claimed ?? r.actual.total;
      const line =
        r.muggins && r.muggins > 0
          ? `Counted ${claimed} of ${r.actual.total} — ${r.muggins} went by muggins`
          : claimed > r.actual.total
            ? `Claimed ${claimed}; the hand is ${r.actual.total}: ${words}`
            : `${r.actual.total}: ${words}`;
      box.append(el("p", { class: "crib-breakdown" }, line));
    } else if (interactive) {
      // Manual counting: the claim is yours to make.
      const input = el("input", { type: "number", min: "0", max: "29", inputmode: "numeric", class: "crib-claim-input", "aria-label": "Your count" });
      const submit = el("button", { type: "button", class: "crib-claim" }, "Count it");
      const claim = (): void => {
        const n = Number((input as HTMLInputElement).value);
        if (!Number.isInteger(n) || n < 0 || n > 29) {
          setStatus("A hand counts 0 to 29.");
          return;
        }
        void applyMove(CLAIM_BASE + n);
      };
      submit.addEventListener("click", claim);
      input.addEventListener("keydown", (ev) => {
        if ((ev as KeyboardEvent).key === "Enter") claim();
      });
      box.append(el("div", { class: "crib-claim-row" }, input, submit));
    } else {
      box.append(el("p", { class: "crib-breakdown pending" }, "Counting…"));
    }
    return box;
  };

  const renderTable = (v: UiView, interactive: boolean): HTMLElement => {
    const opp = el(
      "div",
      { class: "crib-opp", role: "img", "aria-label": `${opponentIdentity().name} holds ${v.opponentCards} ${v.opponentCards === 1 ? "card" : "cards"}` },
      ...Array.from({ length: v.opponentCards }, backNode),
    );
    const cut = v.cut
      ? cardNode(v.cut, { class: "cut", "aria-label": `Cut: ${cardLabel(v.cut)}` })
      : el("div", { class: "crib-card slot", role: "img", "aria-label": "The cut, face down" });
    const crib = el(
      "div",
      { class: "crib-crib", role: "img", "aria-label": `${v.dealer === HUMAN ? "Your" : `${opponentIdentity().name}'s`} crib: ${v.cribCards} cards` },
      ...Array.from({ length: Math.min(v.cribCards, 2) }, backNode),
      el("span", { class: "crib-crib-label" }, v.dealer === HUMAN ? "your crib" : `${opponentIdentity().name}'s crib`),
    );
    const stack = el(
      "div",
      { class: "crib-stack", role: "group", "aria-label": `Played this count: ${v.stack.map(cardLabel).join(" ") || "nothing"}` },
      ...v.stack.map((c) => cardNode(c, { class: "played" })),
    );
    const count = el("p", { class: "crib-count", role: "status" }, v.phase === "peg" ? `Count ${v.count}` : "");

    const showing = v.revealed.length > 0;
    const show = showing
      ? el(
          "div",
          { class: "crib-show" },
          ...v.revealed.map((r) => {
            const stepPhase = r.step === "nonDealer" ? "showNonDealer" : r.step === "dealer" ? "showDealer" : "showCrib";
            const yours = r.owner === HUMAN && v.phase === stepPhase && v.toMove === HUMAN && cribbageManualCount() && !r.actual;
            return renderRevealed(r, yours);
          }),
        )
      : null;

    const hand = el(
      "div",
      { class: "crib-hand", role: "group", "aria-label": "Your hand" },
      ...v.hand.map((c, i) => {
        const legalPlay = v.phase === "peg" && interactive && v.legal.includes(PLAY_BASE + i);
        const classes = [
          v.phase === "discard" && selected.includes(i) ? "selected" : "",
          legalPlay ? "legal" : "",
        ]
          .filter(Boolean)
          .join(" ");
        const node = cardNode(c, { class: classes, "data-index": String(i), "aria-label": `${cardLabel(c)}${selected.includes(i) ? ", selected" : ""}` }, "button");
        if (!interactive) node.setAttribute("aria-disabled", "true");
        return node;
      }),
    );

    const actions = el("div", { class: "crib-actions" });
    if (v.phase === "discard" && interactive) {
      const throwBtn = el("button", { type: "button", class: "crib-throw" }, "Throw to crib");
      if (selected.length !== 2) throwBtn.setAttribute("disabled", "disabled");
      throwBtn.addEventListener("click", () => {
        if (selected.length !== 2) return;
        void applyMove(discardCode(selected[0]!, selected[1]!));
      });
      actions.append(throwBtn);
    }
    if (v.phase === "peg" && interactive && v.legal.includes(GO_CODE)) {
      const goBtn = el("button", { type: "button", class: "crib-go" }, "Go");
      goBtn.addEventListener("click", () => void applyMove(GO_CODE));
      actions.append(goBtn);
    }

    // Engine on top, the board across the middle, the played cards beside your
    // hand, your hand at the bottom — or the mirror of that, on request.
    const board = renderBoardSlot();
    const middle = [el("div", { class: "crib-middle" }, cut, crib, stack, count), ...(show ? [show] : [])];
    const slot = board ? [board] : [];
    const order = cribbageSeatsFlipped() ? [hand, actions, ...middle, ...slot, opp] : [opp, ...slot, ...middle, hand, actions];
    return el("div", { class: "crib-table", role: "group", "aria-label": "The table" }, ...order);
  };

  const humanToMove = (): boolean => Boolean(game) && game!.view().toMove === HUMAN && game!.view().result === -1;

  // --- what the frame shows: seats with scores and whose crib, the level chip, verbs, setup, preferences ---
  const dropWalk = (): void => {
    // Whatever was mid-walk or mid-recap is dropped: the new mode starts at rest.
    recap = null;
    window.clearTimeout(recapTimer);
    walkQueue = [];
    shown = { 1: pegs[1].front, 2: pegs[2].front };
    back = { 1: pegs[1].back, 2: pegs[2].back };
  };

  const spec = (): GameFrameSpec => {
    const v = game && !ending ? game.view() : null;
    const opp = opponentIdentity();
    const live = v !== null && v.result === -1;
    const humanTurn = live && v.toMove === HUMAN && !busy;
    const engineThinking = live && v.toMove === ENGINE && busy;
    const hints = hintsEnabled();
    const cribSub = (seat: 1 | 2): { sub: string } | Record<string, never> => (v && v.dealer === seat ? { sub: "the crib" } : {});
    const preferences: SettingRow[] = [
      {
        kind: "toggle",
        id: "tutor",
        label: "Tutor",
        hint: "Explains your options — exact at the throw, the engine's reading while pegging — and grades the move you made.",
        value: cribbageTutorEnabled(),
        onChange: (on) => {
          setCribbageTutor(on);
          render();
        },
      },
      {
        kind: "toggle",
        id: "manual",
        label: "Count my own hands (muggins on)",
        hint: "Type your total at the show and the core grades it. Count short and the engine takes the difference.",
        value: cribbageManualCount(),
        onChange: (on) => {
          setCribbageManualCount(on);
          render();
          void step();
        },
      },
      {
        kind: "choice",
        id: "board",
        label: "Peg board",
        hint: "Two compact bars, or no board during the deal and a replay of its pegging when it ends — for a small screen.",
        value: cribbageBoard(),
        options: BOARD_MODES.map((m) => ({ value: m.value, label: m.label })),
        onChange: (value) => {
          setCribbageBoard(value as CribbageBoard);
          dropWalk();
          render();
        },
      },
    ];
    return {
      title: "Cribbage",
      ground: "var(--felt)",
      mode: level,
      meters: [
        { kind: "seat", id: "you", name: "You", glyph: "🙂", score: v ? v.scores[0] : 0, state: humanTurn ? "active" : "idle", ...cribSub(HUMAN) },
        {
          kind: "seat",
          id: "engine",
          name: opp.name,
          glyph: opp.avatar,
          score: v ? v.scores[1] : 0,
          state: engineThinking ? "thinking" : "idle",
          ...cribSub(ENGINE),
        },
      ],
      verbs: [
        hints
          ? { id: "hint", label: "Hint", icon: "✦", primary: true, onPress: showHint }
          : { id: "done", label: "I’m done", icon: "⇥", onPress: endNow },
        { id: "new", label: "New game", icon: "⟳", onPress: (btn) => frame?.openSheet("setup", btn) },
      ],
      setup: cribbageSetupRows({
        level: (l) => {
          level = l;
        },
      }),
      preferences,
      onStart: () => void startGame(),
    };
  };
  const declare = (): void => frame?.update(spec());

  const showHint = (): void => {
    if (!game || busy || ending || !humanToMove()) return;
    const v = game.view();
    const report = game.tutor();
    const best = report.moves[0];
    if (!best) return;
    game.markAssistance();
    if (v.phase === "discard") {
      const pairs: [number, number][] = [];
      for (let a = 0; a < 6; a += 1) for (let b = a + 1; b < 6; b += 1) pairs.push([a, b]);
      const [a, b] = pairs[best.code] ?? [0, 1];
      setStatus(`Hint: throw ${cardLabel(v.hand[a]!)} ${cardLabel(v.hand[b]!)} — ${(best.expected / 100).toFixed(1)} expected on average. Counts as assistance.`);
    } else {
      const c = v.hand[best.code - PLAY_BASE];
      setStatus(`Hint: play ${c ? cardLabel(c) : "a card"} — ${best.line} Counts as assistance.`);
    }
  };

  const endNow = (): void => {
    if (!game || ending) return;
    endedEarly = `Ended early — deal ${game.view().dealNo} was in progress`;
    finish();
  };

  const renderTutorPanel = (): HTMLElement => {
    const panel = el("section", { class: "crib-tutor", "aria-label": "Tutor" });
    const explain = el("button", { type: "button", class: "crib-tutor-explain" }, "Explain my options");
    const note = el("p", { class: "crib-tutor-note", "aria-live": "polite" });
    const optionsEl = el("ul", { class: "crib-tutor-options", "aria-label": "Options" });
    if (tutorView && game && tutorView.hash === game.currentHash()) {
      note.textContent = tutorView.note;
      optionsEl.replaceChildren(...tutorView.options.map((line) => el("li", {}, line)));
    }
    explain.addEventListener("click", () => {
      if (!game || busy || ending || !humanToMove()) return;
      const g = game;
      const v = g.view();
      const report = g.tutor();
      const at = g.currentHash();
      const heading = report.exact
        ? "Exact — averaged over every card that could be cut:"
        : "The engine's reading (the other hand is a model, not a fact):";
      const pairs: [number, number][] = [];
      for (let a = 0; a < 6; a += 1) for (let b = a + 1; b < 6; b += 1) pairs.push([a, b]);
      const options = report.moves.slice(0, 6).map((m) => {
        const what =
          v.phase === "discard"
            ? `throw ${pairs[m.code]!.map((i) => cardLabel(v.hand[i]!)).join(" ")}`
            : `play ${cardLabel(v.hand[m.code - PLAY_BASE]!)}`;
        return `${what} — ${(m.expected / 100).toFixed(1)} (${m.quality})`;
      });
      tutorView = { note: heading, options, hash: at };
      note.textContent = heading;
      optionsEl.replaceChildren(...options.map((line) => el("li", {}, line)));
    });
    const coach = el("p", { class: "crib-tutor-coach", role: "status", "aria-live": "polite" });
    if (coachMsg) coach.textContent = coachMsg;
    panel.append(explain, note, optionsEl, coach);
    return panel;
  };

  const render = (): void => {
    if (!game || !container || ending) return;
    const v = game.view();
    syncBoard(v);
    const interactive = v.toMove === HUMAN && !busy && v.result === -1;
    // The player's open settings panel and focus survive the rebuild: the
    // engine's resting render lands at a moment nothing in the UI predicts, and
    // on CI it landed between a test opening the panel and checking a box inside
    // it (run 33264669353, mobile-webkit — the Dots hang, again).
    const ui = captureUiState(container);
    container.replaceChildren(
      el(
        "div",
        { class: "crib-game" },
        renderTable(v, interactive),
        el("p", { class: "crib-turnline" }, turnLine(v, opponentIdentity().name)),
        ...(cribbageTutorEnabled() ? [renderTutorPanel()] : []),
        el("p", { class: "crib-status", role: "status" }, status),
      ),
    );
    container.querySelector(".crib-hand")?.addEventListener("click", onHandClick);
    if (!toasted && interactive && v.phase === "discard") {
      toasted = true;
      frame?.toast("Throw two to the crib, play to 31, count your hand — first to 121 wins. Whose crib it is rides on the dealer's seat.", 6000);
    }
    declare();
    restoreUiState(container, ui);
  };

  // ---------- moves ----------

  const narrate = (v: UiView): void => {
    if (!v.last) return;
    const line = scoredLine(v.last, opponentIdentity().name);
    if (line) setStatus(line);
    // Beat (phase 9): the call over the table — pegging, the show, the crib.
    if (frame && beats !== FAST_BEATS) {
      const call = beatCall(v.last, v.phase);
      if (call) {
        beatWord(frame.stage, call);
        beatSound("word");
      }
    }
  };

  const onHandClick = (ev: Event): void => {
    const target = (ev.target as HTMLElement | null)?.closest("[data-index]");
    if (!target || !game || busy || ending) return;
    const v = game.view();
    if (v.toMove !== HUMAN || v.result === -1 === false) return;
    const i = Number(target.getAttribute("data-index"));
    if (v.phase === "discard") {
      selected = selected.includes(i) ? selected.filter((x) => x !== i) : [...selected, i].slice(-2);
      render();
      return;
    }
    if (v.phase === "peg") void applyMove(PLAY_BASE + i);
  };

  const applyMove = async (code: number): Promise<void> => {
    if (!game || busy || ending) return;
    if (game.view().toMove !== HUMAN) return;
    if (status) setStatus("");
    if (cribbageTutorEnabled()) {
      const a = game.assess(code);
      pendingCoach = a ? coachFor(a, game.tutor().best) : null;
    }
    const outcome = game.play(code);
    if (outcome !== "applied") {
      setStatus("That move is not legal here.");
      render();
      return;
    }
    moves.push(code);
    selected = [];
    coachMsg = pendingCoach;
    pendingCoach = null;
    tutorView = null;
    narrate(game.view());
    render();
    await step();
  };

  /** Guards against two loops driving the engine at once. */
  let stepping = false;

  /**
   * Let the engine move, and make automatic claims, for as long as the turn is
   * not the human's to act. `busy` is held for the WHOLE loop — including the
   * settle beat after each move — and the resting view is painted exactly once,
   * at exit. The first version released `busy` before the settle beat so the
   * player could act sooner; measured in the e2e suite, that let a tap start a
   * second loop while the first was still asleep, and the two then drove the
   * engine together, re-rendering under every tap.
   */
  const step = async (): Promise<void> => {
    if (!game || disposed || ending || stepping) return;
    stepping = true;
    busy = true;
    let guard = 0;
    try {
      while (game.view().result === -1 && guard < 60) {
        guard += 1;
        const v = game.view();
        const atShow = v.phase.startsWith("show");
        if (v.toMove === ENGINE) {
          render();
          await sleep(atShow ? beats.show : beats.think);
          if (disposed || !game) return;
          const mv = game.liveMove(level as Level);
          if (mv === null) break;
          game.play(mv);
          moves.push(mv);
        } else if (atShow && !cribbageManualCount()) {
          render();
          await sleep(beats.show);
          if (disposed || !game) return;
          const claim = game.autoClaim();
          if (claim === null) break;
          game.play(claim);
          moves.push(claim);
        } else {
          break;
        }
        narrate(game.view());
        render();
        await sleep(beats.settle);
        if (disposed || !game) return;
      }
    } finally {
      stepping = false;
      busy = false;
    }
    if (game.view().result !== -1) {
      finish();
      return;
    }
    render();
  };

  // ---------- ending ----------

  const verify = (env: CribbageEnvelope): VerifyResult => verifyRecord(verifier!, env);

  const shareUrlFor = async (env: CribbageEnvelope): Promise<string> => {
    const payload = await encodeRecord(env);
    const url = new URL(location.href);
    url.search = "";
    url.searchParams.set("r", payload);
    return url.toString();
  };

  const finalTable = (v: UiView): HTMLElement =>
    el("div", { class: "crib-final" }, renderTurnbar(v), renderFinalBoard(v));

  const finish = (): void => {
    if (!game || !container) return;
    ending = true;
    if (endedEarly === null) play?.ended();
    const v = game.view();
    const won = v.result === HUMAN;
    window.clearTimeout(recapTimer);
    recap = null;
    walkQueue = [];
    container.replaceChildren(
      el(
        "div",
        { class: "crib-game" },
        renderFinalBoard(v),
        el("p", { class: `crib-flash${won ? " win" : ""}`, role: "status" }, outcomeLabel(v, endedEarly)),
        el("p", { class: "crib-status", role: "status" }, status),
      ),
    );
    declare();
    window.setTimeout(() => {
      if (disposed) return;
      void presentResult();
    }, beats.fanfare);
  };

  const presentResult = async (): Promise<void> => {
    if (!container || !game) return;
    const env = game.outcome(declareAssistanceEnabled()) as CribbageEnvelope;
    const v = game.view();
    const label = outcomeLabel(v, endedEarly);
    container.replaceChildren(el("div", { class: "sol-loading" }, "Preparing your verifiable result…"));
    const shareUrl = await shareUrlFor(env);
    if (disposed || !container) return;
    const build = (): HTMLElement =>
      renderResultScreen(env, verify(env), {
        label,
        finalTable: finalTable(v),
        shareUrl,
        onReverify: () => container!.replaceChildren(build()),
        onPlayAgain: () => void startGame(),
      });
    container.replaceChildren(build());
  };

  async function startGame(seedOverride?: bigint): Promise<void> {
    if (!game || disposed) return;
    busy = false;
    ending = false;
    selected = [];
    coachMsg = null;
    pendingCoach = null;
    endedEarly = null;
    tutorView = null;
    resetBoard();
    seed = seedOverride ?? randomSeed();
    game.newGame(seed);
    play?.began();
    moves = [];
    setStatus("");
    exposeHook();
    render();
    await step();
  }

  /** Resume is replay: the seed, then every code both seats played, with the pegs set to the score. */
  const applyResume = async (p: Progress): Promise<void> => {
    if (!game || disposed) return;
    const rec = p.record as { seed?: unknown; moves?: unknown };
    const setup = p.setup as { level?: unknown };
    if (LEVELS.includes(setup.level as CribbageLevel)) level = setup.level as CribbageLevel;
    busy = false;
    ending = false;
    selected = [];
    coachMsg = null;
    pendingCoach = null;
    endedEarly = null;
    tutorView = null;
    toasted = true;
    resetBoard();
    seed = typeof rec.seed === "string" ? BigInt(rec.seed) : randomSeed();
    game.newGame(seed);
    play?.resumed();
    moves = [];
    for (const code of Array.isArray(rec.moves) ? (rec.moves as unknown[]) : []) {
      if (typeof code !== "number" || game.play(code) !== "applied") break;
      moves.push(code);
    }
    const v = game.view();
    pegs = { 1: { back: 0, front: v.scores[0] }, 2: { back: 0, front: v.scores[1] } };
    shown = { 1: v.scores[0], 2: v.scores[1] };
    lastScores = v.scores;
    lastDealNo = v.dealNo;
    setStatus("");
    exposeHook();
    render();
    await step();
  };

  const showShared = async (payload: string): Promise<void> => {
    if (!container) return;
    let env: CribbageEnvelope;
    try {
      env = await decodeRecord(payload);
    } catch {
      container.replaceChildren(el("div", { class: "sol-error" }, "This shared result could not be read."));
      return;
    }
    if (disposed || !container) return;
    const verification = verify(env);
    const v = verifier!.view();
    const worth = v.value === 1 ? "worth 1 game" : `worth ${v.value} games`;
    const label =
      v.result === -1
        ? "Ended early"
        : v.result === 1
          ? `First player won ${v.scores[0]}–${v.scores[1]} — ${worth}`
          : `Second player won ${v.scores[1]}–${v.scores[0]} — ${worth}`;
    const build = (): HTMLElement =>
      renderResultScreen(env, verification, {
        label,
        finalTable: finalTable(v),
        shared: true,
        onReverify: () => container!.replaceChildren(build()),
        onPlayAgain: () => {
          location.href = location.pathname;
        },
      });
    container.replaceChildren(build());
  };

  const exposeHook = (): void => {
    if (!game) return;
    window.__cribbage = { game, refresh: () => render(), seed, busy: () => busy };
  };

  return {
    mount(c: HTMLElement, services?: GameServices): void {
      container = c;
      frame = services?.frame ?? null;
      play = services?.play;
      disposed = false;
      level = cribbageLevel();
      frame?.onSettingsChange(() => render()); // Hints flips the verb
      declare();
      container.replaceChildren(el("div", { class: "sol-loading" }, "Loading Cribbage…"));
      void (async () => {
        try {
          game = await Cribbage.load();
          verifier = await Cribbage.load();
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
      window.clearTimeout(recapTimer);
      delete window.__cribbage;
      container?.replaceChildren();
      container = null;
      frame = null;
      game = null;
      verifier = null;
    },
    // --- the progress store: the seed and every code played; resume is replay ---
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
        record: { seed: seed.toString(), moves: [...moves] },
        summary: { line: done && v ? outcomeLabel(v, endedEarly) : `Deal ${v?.dealNo ?? 1} · you ${v?.scores[0] ?? 0}–${v?.scores[1] ?? 0}` },
      };
    },
    resume(p: Progress): void {
      if (game) void applyResume(p);
      else pendingResume = p;
    },
  };
}
