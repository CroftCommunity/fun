//! The shelf's one usage-counting instance. The library is `croft-pwa/tally`; what is counted
//! is `./registry.ts`; the plan is `plans/2026-12-22-plan-usage-counts.md`.
//!
//! Counting happens on the device. Only the published site can send, and only when its build
//! was given the receiver's address (the main-branch deploy). Every other place keeps its
//! counts under a separate storage name and writes its reports to the console.
//!
//! Nothing here may put content into a counter or a stored event: the page label is the path
//! alone, because a shared result's address carries somebody's game in its query.

import {
  commonTimings,
  createSharing,
  createTally,
  destinationFor,
  watchPage,
  type Destination,
  type PageName,
  type PageWindow,
  type Report,
  type Sharing,
  type StoragePort,
  type Tally,
} from "croft-pwa/tally";

import { REGISTRY, gameCounter, type GameCount } from "./registry.js";

/** Put into the bundle by build.mjs from the build's TALLY_ENDPOINT; '' for none. */
declare const __TALLY_ENDPOINT__: string | undefined;

const PUBLISHED = REGISTRY.origins[0];

export type UsagePage = PageName<typeof REGISTRY>;

export interface Placement {
  /** The receiver's address, or '' when this build's reports stay on the device. */
  readonly endpoint: string;
  /** The storage name that keeps this build's counts apart; none on the published site. */
  readonly storageName: string | undefined;
}

/** Where a build counts and sends, from the origin it runs at and the address it was built with. */
export const placementFor = (origin: string, endpoint: string): Placement =>
  origin === PUBLISHED ? { endpoint, storageName: undefined } : { endpoint: "", storageName: "local" };

/** The part of `window` usage counting touches. */
export interface UsageWindow extends PageWindow {
  readonly location: { readonly origin: string; readonly pathname: string; readonly href: string };
  readonly performance: PageWindow["performance"] & { now(): number };
  readonly localStorage: StoragePort;
  readonly sessionStorage: StoragePort;
}

export interface UsageDeps {
  readonly win: UsageWindow;
  readonly endpoint: string;
  readonly now?: () => number;
  readonly timeZone?: () => string;
  /** Where a report is written when it does not leave the device. */
  readonly write?: (line: string, report: Report) => void;
}

export interface Usage {
  readonly tally: Tally<typeof REGISTRY>;
  readonly sharing: Sharing;
  readonly destination: Destination;
  /** Count one view of a page of the shelf. */
  readonly page: (name: UsagePage) => void;
  /** Count one thing about a game; nothing for a game the site does not ship. */
  readonly game: (id: string, what: GameCount) => void;
}

/** Reaching for storage can throw when it is blocked. Here the library sees the throw and counts in memory. */
const port = (reach: () => StoragePort): StoragePort => ({
  getItem: (key) => reach().getItem(key),
  setItem: (key, value) => reach().setItem(key, value),
  removeItem: (key) => reach().removeItem(key),
});

export const createUsage = (deps: UsageDeps): Usage => {
  const { win } = deps;
  const placement = placementFor(win.location.origin, deps.endpoint);
  const named = placement.storageName === undefined ? {} : { storageName: placement.storageName };
  const storage = port(() => win.localStorage);
  const sharing = createSharing({ app: REGISTRY.app, storage, ...named });
  const destination = destinationFor(
    placement.endpoint,
    deps.write ?? ((line, report) => console.debug(`[usage] ${line}`, report)),
  );
  const tally = createTally({
    registry: REGISTRY,
    storage,
    session: port(() => win.sessionStorage),
    transport: destination.transport,
    sharing: sharing.on,
    page: () => win.location.pathname,
    log: {
      debug: (line, value) => console.debug(`[usage] ${line}`, value ?? ""),
      info: (line, value) => console.info(`[usage] ${line}`, value ?? ""),
      warn: (line, value) => console.warn(`[usage] ${line}`, value ?? ""),
    },
    elapsed: () => win.performance.now(),
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.timeZone ? { timeZone: deps.timeZone } : {}),
    ...named,
  });
  console.info(`[usage] counting as ${placement.storageName ?? "published"}; reports go to ${destination.label}`);

  return {
    tally,
    sharing,
    destination,
    page: (name) => watchPage(tally, name, win),
    game: (id, what) => {
      const counter = gameCounter(id, what);
      // The library's types take literal names, and these come from the game list. gameCounter
      // returns only a declared one, and the library refuses any other at run time.
      if (counter !== null) tally.record(counter as Parameters<typeof tally.record>[0]);
    },
  };
};

let running: Usage | undefined;

/** This page's instance, made on first use: counting starts, and what is due is sent. */
export const usage = (): Usage => {
  if (running === undefined) {
    const win = window as unknown as UsageWindow;
    running = createUsage({ win, endpoint: typeof __TALLY_ENDPOINT__ === "string" ? __TALLY_ENDPOINT__ : "" });
    void running.tally.start(document);
    commonTimings(running.tally, win);
  }
  return running;
};

/** Counting must never break the page it counts: a failure is one warning, and the call is dropped. */
let warned = false;
const safely = (count: (u: Usage) => void): void => {
  try {
    count(usage());
  } catch (err) {
    if (!warned) console.warn(`[usage] counting is unavailable on this page: ${String(err)}`);
    warned = true;
  }
};

export const countPage = (name: UsagePage): void => safely((u) => u.page(name));
export const countGame = (id: string, what: GameCount): void => safely((u) => u.game(id, what));
