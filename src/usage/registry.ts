//! What the shelf counts, in the tally contract's shape (croft-pwa docs/TALLY-CONTRACT.md).
//! This is the one place a counter is declared. The three counters of each game come from the
//! shelf's own game list, so a second list cannot drift from it.
//!
//! A counter is a name and a number. None carries content: not a score, a result, a level, a
//! move, or anything about who played.
//!
//! A NEW NAME (a new game makes three) goes to the receiver's copy first: croft-stack
//! `tally/deploy/registries/fun.json`, converged before the site that sends it deploys. The
//! receiver drops a name it does not know and says nothing. `tally-registry.json` is the list
//! as the receiver was last given it; `tests/usage-registry.test.ts` fails when they differ.

import type { TallyRegistry } from "croft-pwa/tally";

import type { GameEntry } from "../contract.js";
import { SHIPPED } from "../registry.js";

const UNTIL = "2027-12-31";
const BUCKETS = "as one of seven broad ranges";

/** The three things counted about a game. */
export const GAME_COUNTS = ["opened", "started", "finished"] as const;
export type GameCount = (typeof GAME_COUNTS)[number];
export type GameCounter = `feature_${string}_${GameCount}`;

type Feature = { readonly type: "feature"; readonly expires: string; readonly disclosure: string };

const nameOf = (id: string, what: GameCount): GameCounter => `feature_${id.replaceAll("-", "_")}_${what}`;

const lineOf: Readonly<Record<GameCount, (title: string) => string>> = {
  opened: (title) => `That ${title} was opened`,
  started: (title) => `That a new game of ${title} was started`,
  finished: (title) => `That a game of ${title} was played to its end (not whether it was won, or the score)`,
};

const gameMetrics = (games: readonly Pick<GameEntry, "id" | "title">[]): Readonly<Record<GameCounter, Feature>> =>
  Object.fromEntries(
    games.flatMap(({ id, title }) =>
      GAME_COUNTS.map((what) => [nameOf(id, what), { type: "feature", expires: UNTIL, disclosure: lineOf[what](title) }]),
    ),
  );

/** The shelf's registry for a list of games. */
export const usageRegistry = (games: readonly Pick<GameEntry, "id" | "title">[]) =>
  ({
    v: 1,
    app: "fun",
    origins: ["https://fun.croft.ing"],
    grain: "day",
    metrics: {
      page_home: { type: "page", expires: UNTIL, disclosure: "That the games shelf was opened" },
      page_how_to: { type: "page", expires: UNTIL, disclosure: "That a How to play page was opened (not which game's)" },
      page_usage: { type: "page", expires: UNTIL, disclosure: "That this Usage data page was opened" },
      ...gameMetrics(games),
      time_load: { type: "timing", expires: UNTIL, disclosure: `How long a page took to finish loading, ${BUCKETS}` },
      time_fcp: { type: "timing", expires: UNTIL, disclosure: `How long until something first appeared on a page, ${BUCKETS}` },
      time_lcp: { type: "timing", expires: UNTIL, disclosure: `How long until the largest part of a page appeared, ${BUCKETS}` },
      // Once a day each, counted by the library. The words are the owner's, the same on every
      // Croft app. They stay last: the page's note about them sits directly under the list.
      active_place: { type: "place", expires: UNTIL, disclosure: "That the app was used on a given day, and in which of seventeen parts of the world, taken from this device's time zone setting (never from its address)" },
      active_browser: { type: "browser", expires: UNTIL, disclosure: "That the app was used on a given day, and in which kind of browser (Chrome, Safari, Firefox, Edge or another), with no version" },
      active_engine: { type: "engine", expires: UNTIL, disclosure: "That the app was used on a given day, and on which browser engine (Chromium, WebKit, Gecko or another), with no version" },
      active_system: { type: "system", expires: UNTIL, disclosure: "That the app was used on a given day, and on which kind of system (Android, iOS, Windows, macOS, Linux or another), with no version" },
      active_device: { type: "device", expires: UNTIL, disclosure: "That the app was used on a given day, and whether on a phone, a tablet or a desktop" },
    },
  }) as const satisfies TallyRegistry;

/** What fun.croft.ing counts. */
export const REGISTRY = usageRegistry(SHIPPED);

/** The counter for one thing about a game, or null for a game the site does not ship. */
export const gameCounter = (id: string, what: GameCount): GameCounter | null =>
  SHIPPED.some((g) => g.id === id) ? nameOf(id, what) : null;
