//! The "How to play" page (`/how-to/?game=<id>`). A slim, standalone content
//! page: the shared header with a back-to-game link, then the game's guide
//! rendered from pure data. Reused by every game.

import { el, mountContentPage } from "./content-page.js";
import { displayName } from "./contract.js";
import { findGuide } from "./how-to-registry.js";
import { renderGuide } from "./how-to.js";
import { REGISTRY } from "./registry.js";
import { countPage } from "./usage/app.js";

const gameId = new URLSearchParams(location.search).get("game");
const guide = findGuide(gameId);
const entry = REGISTRY.find((g) => g.id === gameId);

const content = (): Node[] => {
  if (!guide) {
    return [
      el(
        "div",
        { class: "welcome" },
        gameId ? `No how-to-play guide for “${gameId}” yet.` : "Pick a game to see how to play it.",
      ),
    ];
  }
  // This page has room for the whole name where a 360px tile does not, so it is
  // the surface that shows it. Composed via displayName, never concatenated
  // here — see src/contract.ts.
  const full = entry ? displayName(entry) : undefined;
  document.title = `Croft · fun — ${full ?? guide.title}`;
  return [...(entry?.subtitle ? [el("p", { class: "how-to-fullname" }, full!)] : []), renderGuide(guide)];
};

mountContentPage({
  back: gameId ? { href: `/${gameId}/`, label: "← Back to the game" } : { href: "/", label: "← Games" },
  main: content(),
});
countPage("page_how_to");
