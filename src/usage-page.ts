//! The Usage data page (`/usage/`): everything the shelf has counted on this device, exactly
//! what the next report carries, what each counter means, and the button that turns sharing
//! off. The panel is the shared library's and shows all of what usage counting holds, so this
//! page adds only a title, a short introduction, the owner's sentence about whose promises
//! these are, and the shelf's look.

import { ONCE_A_DAY_NOTE, RECEIVER_SCOPE, renderPanel } from "croft-pwa/tally";

import { el, mountContentPage } from "./content-page.js";
import { countPage, usage } from "./usage/app.js";
import { REGISTRY } from "./usage/registry.js";

const INTRODUCTION =
  "The shelf counts how it is used: which games are opened, started and finished, roughly " +
  "how long pages take to appear, and, once a day, roughly where in the world and on what kind " +
  "of browser and device. A count is a name and a number. It never says who played, what the " +
  "score was, or which moves were made. Everything counted is on this page, along with exactly " +
  "what the next report carries. Sharing is on unless your browser asks sites not to share your " +
  "data, or you turn it off here.";

// Counted before the panel is drawn, so this visit is in what the panel shows.
countPage("page_usage");
const { tally, sharing, destination } = usage();

const panel = renderPanel({
  tally,
  sharing,
  registry: REGISTRY,
  destination: destination.label,
  requestNote: destination.requestNote,
  // False without a receiver: the panel then says a report was "logged", never "sent".
  delivers: destination.delivers,
  countersNote: ONCE_A_DAY_NOTE,
  classes: { section: "panel", button: "usage-button", primaryButton: "usage-button usage-primary", note: "usage-note" },
});

mountContentPage({
  back: { href: "/", label: "← Games" },
  main: [el("section", { class: "panel" }, el("h1", {}, "Usage data"), el("p", {}, INTRODUCTION), el("p", {}, RECEIVER_SCOPE)), panel.element],
  footer: false,
});
