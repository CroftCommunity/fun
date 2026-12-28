//! Typed TS wrapper over the `wordtree-wasm` raw C-ABI binding. Loads the module
//! once per instance and presents the API the UI calls; the UI never
//! re-implements a rule. There is deliberately no `state()`: the binding writes
//! only the human's view, so the engine's rack and the bag order cannot reach
//! the page (`crates/wordtree-wasm/src/lib.rs`).
//!
//! Text crosses the boundary through the binding's input buffer: the wrapper
//! writes UTF-8 there and passes its length.

import type { Verifier } from "./wordtree-outcome.js";

/** One word a play formed, and its score. */
export interface WordScore {
  text: string;
  score: number;
}

/** The last move, for narration and the ring on the engine's tiles. */
export interface LastMove {
  /** 1 = you, 2 = the engine. */
  seat: 1 | 2;
  code: string;
  kind: "play" | "exchange" | "pass";
  score: number;
  words: WordScore[];
  /** `[row, col]` the play filled. */
  squares: [number, number][];
  exchanged: number;
}

/** Your view of the game. */
export interface UiView {
  /** 1 = your move, 2 = the engine's. */
  toMove: 1 | 2;
  opener: 1 | 2;
  /** `[you, the engine]`. */
  scores: [number, number];
  /** Your tiles: `a-z`, `?` an Acorn. */
  rack: string;
  opponentRackLen: number;
  /** The engine's tiles, only once the game is over. */
  opponentRack: string | null;
  bagLen: number;
  /** Tiles you have not seen, `a` to `z` then Acorns. */
  unseen: number[];
  /** Board rows: `.` empty, `a-z`, `A-Z` an Acorn. */
  board: string[];
  scorelessTurns: number;
  /** -1 ongoing, 0 draw, 1 you won, 2 the engine won. */
  result: -1 | 0 | 1 | 2;
  endReason: "wentOut" | "stalled" | null;
  wentOut: 1 | 2 | null;
  last: LastMove | null;
  moves: number;
}

/** The board's fixed facts. */
export interface LayoutInfo {
  /** `.` plain, `S` Seed, `l` Leaf, `b` Blossom, `B` Branch, `C` Crown. */
  rows: string[];
  seed: [number, number];
  /** Letter values `a` to `z`. */
  values: number[];
  counts: number[];
  acorns: number;
  fullBloom: number;
  rackSize: number;
}

/** What staged tiles would score. */
export interface Preview {
  ok: boolean;
  error: string | null;
  badWord: string | null;
  total: number;
  fullBloom: boolean;
  words: WordScore[];
}

/** One option, by the engine's reckoning. */
export interface TutorOption {
  code: string;
  score: number;
  /** Tenths of a point. */
  equity: number;
  regret: number;
  quality: "best" | "close" | "loose" | "blunder";
  words: string[];
}

/** Your best options. Scores are exact; values are the engine's opinion. */
export interface TutorReport {
  options: TutorOption[];
  bestScore: TutorOption | null;
  scoreExact: true;
  valueExact: false;
}

/** The engine's read on one of your moves. */
export interface Assessment {
  code: string;
  quality: TutorOption["quality"];
  regret: number;
  /** The exact score fact, for a play. */
  scoreLine: string | null;
  /** The engine's hedged opinion. */
  valueLine: string;
  scoreExact: boolean;
  valueExact: boolean;
}

/** A staged tile: where, and the letter it shows (uppercase for an Acorn). */
export interface StagedTile {
  row: number;
  col: number;
  letter: string;
}

/** Move application status. */
export type MoveStatus = "applied" | "illegal" | "over";
const STATUS: Record<number, MoveStatus> = { 0: "applied", 1: "illegal", 2: "over" };

/** Opponent difficulty. */
export type Level = "Easy" | "Medium" | "Hard" | "Expert";
const LEVEL_CODE: Record<Level, number> = { Easy: 0, Medium: 1, Hard: 2, Expert: 3 };

interface Exports {
  memory: WebAssembly.Memory;
  out_len(): number;
  in_ptr(): number;
  in_cap(): number;
  lexicon_version(): number;
  new_game(lo: number, hi: number): void;
  load_moves(len: number): number;
  layout_json(): number;
  view_json(): number;
  moves_json(): number;
  current_hash(): number;
  result_code(): number;
  to_move(): number;
  next_squares_json(len: number): number;
  preview_json(len: number): number;
  play_code(len: number): number;
  play_tiles(len: number): number;
  staged_code(len: number): number;
  last_error(): number;
  live_move(level: number): number;
  tutor_json(): number;
  assess_json(len: number): number;
  mark_assistance(): void;
  outcome_json(declare: number): number;
}

/** Encode staged tiles the way the binding reads them: `r,c,L;r,c,L`. */
export const stagedText = (tiles: readonly StagedTile[]): string =>
  tiles.map((t) => `${t.row},${t.col},${t.letter}`).join(";");

/** A loaded WordTree binding bound to one game. */
export class WordTree implements Verifier {
  private constructor(private readonly x: Exports) {}

  static async load(wasmUrl = "/wordtree.wasm"): Promise<WordTree> {
    const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl), {}).catch(async () =>
      WebAssembly.instantiate(await (await fetch(wasmUrl)).arrayBuffer(), {}),
    );
    return new WordTree(instance.exports as unknown as Exports);
  }

  private read(ptr: number): string {
    return new TextDecoder().decode(new Uint8Array(this.x.memory.buffer, ptr, this.x.out_len()));
  }

  /** Write `text` into the input buffer; returns its byte length (0 if too long). */
  private put(text: string): number {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > this.x.in_cap()) return 0;
    new Uint8Array(this.x.memory.buffer, this.x.in_ptr(), bytes.length).set(bytes);
    return bytes.length;
  }

  /** The record version a game played now carries. */
  lexiconVersion(): number {
    return this.x.lexicon_version();
  }
  newGame(seed: bigint): void {
    this.x.new_game(Number(seed & 0xffff_ffffn), Number((seed >> 32n) & 0xffff_ffffn));
  }
  /** Replay codes onto the current game (Continue); returns how many applied. */
  loadMoves(codes: readonly string[]): number {
    return this.x.load_moves(this.put(codes.join("\n")));
  }
  layout(): LayoutInfo {
    return JSON.parse(this.read(this.x.layout_json())) as LayoutInfo;
  }
  /** Your view: never the engine's rack mid-game, never the bag order. */
  view(): UiView {
    return JSON.parse(this.read(this.x.view_json())) as UiView;
  }
  moves(): string[] {
    return JSON.parse(this.read(this.x.moves_json())) as string[];
  }
  currentHash(): string {
    return this.read(this.x.current_hash());
  }
  /** -1 ongoing, 0 draw, 1 you won, 2 the engine won. */
  resultCode(): number {
    return this.x.result_code();
  }
  /** 1 you, 2 the engine, 0 with no game or once over. */
  toMove(): number {
    return this.x.to_move();
  }
  /** Squares the next tile may go on, given what is staged. The core decides. */
  nextSquares(staged: readonly { row: number; col: number }[]): [number, number][] {
    const text = staged.map((s) => `${s.row},${s.col}`).join(";");
    return JSON.parse(this.read(this.x.next_squares_json(this.put(text)))) as [number, number][];
  }
  /** What the staged tiles would score, without playing them. */
  preview(tiles: readonly StagedTile[]): Preview {
    return JSON.parse(this.read(this.x.preview_json(this.put(stagedText(tiles))))) as Preview;
  }
  /** Play a canonical code (`6,4,a:tree`, `x:aeq?`, `-`) for the seat to move. */
  play(code: string): MoveStatus {
    return STATUS[this.x.play_code(this.put(code))]!;
  }
  /** Play staged tiles for the seat to move. */
  playTiles(tiles: readonly StagedTile[]): MoveStatus {
    return STATUS[this.x.play_tiles(this.put(stagedText(tiles)))]!;
  }
  /** The canonical code staged tiles would be played as, or null if they are not one line. */
  stagedCode(tiles: readonly StagedTile[]): string | null {
    const code = this.read(this.x.staged_code(this.put(stagedText(tiles))));
    return code === "" ? null : code;
  }
  /** Why the last move was refused, in words. */
  lastError(): string {
    return this.read(this.x.last_error());
  }
  /** The engine's move for the seat to move, or null when there is none. */
  liveMove(level: Level): string | null {
    const code = this.read(this.x.live_move(LEVEL_CODE[level]));
    return code === "" ? null : code;
  }
  /** Your options, or null off your turn. */
  tutor(): TutorReport | null {
    return JSON.parse(this.read(this.x.tutor_json())) as TutorReport | null;
  }
  /** The engine's read on one of your codes, or null if it is not an option. */
  assess(code: string): Assessment | null {
    return JSON.parse(this.read(this.x.assess_json(this.put(code)))) as Assessment | null;
  }
  markAssistance(): void {
    this.x.mark_assistance();
  }
  /** The verifiable `pond-outcome` record envelope for the current game. */
  outcome(declareAssistance: boolean): unknown {
    return JSON.parse(this.read(this.x.outcome_json(declareAssistance ? 1 : 0)));
  }
}
