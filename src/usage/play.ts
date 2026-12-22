//! When a game counts as started and as finished. Each game says what happened to its board;
//! this decides what is counted, so that no path through a game can count twice.

/** How a board came to be in front of the player. */
export type Dealt = "began" | "resumed" | "restarted";

/** What a game tells the shelf about its board. */
export interface PlayService {
  /** A new board was dealt. */
  began(): void;
  /** The player's own half-done board was put back. */
  resumed(): void;
  /** The same deal was started over: a new game only if the last one had ended. */
  restarted(): void;
  /** The game's own rules ended the board, won or lost. Giving up is not an end. Safe to say again. */
  ended(): void;
}

export const createPlay = (count: (what: "started" | "finished") => void): PlayService => {
  let playing = false;
  const began = (): void => {
    playing = true;
    count("started");
  };
  return {
    began,
    resumed() {
      playing = true;
    },
    restarted() {
      if (!playing) began();
    },
    ended() {
      if (!playing) return;
      playing = false;
      count("finished");
    },
  };
};
