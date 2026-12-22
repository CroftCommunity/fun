//! The games-drawer chrome: a slide-out drawer that switches games over a
//! persistent play area, plus full-screen and open-in-new-tab affordances.
//! Built once; every game mounts into it via the module contract. Game
//! selection is a real navigation to the game's own URL (`/<id>/`), so each
//! game is addressable and "open in new tab" works with no client router.

import type { GameModule, PresentationMode } from "./contract.js";
import { findGame, REGISTRY } from "./registry.js";
import { applySkin, currentSkin, isDark, setSkin, siblingOf, togglePalette } from "./skins.js";
import { renderHome } from "./home.js";
import { siteFooter } from "./content-page.js";
import { appearanceSpec } from "./appearance.js";
import { currentSession, handleCallback, openSignIn, renderSignInControl } from "./signin/index.js";
import { startMusic } from "./music.js";
import { renderMusicBar } from "./music-bar.js";
import { renderSettingsSheet } from "./settings-sheet.js";
import { renderGameFrame, type GameFrame } from "./game-frame.js";
import { clearProgress, readProgress, writeProgress, type Progress } from "./progress.js";
import {
  controlsOnLeft,
  declareAssistanceEnabled,
  padMode,
  hintsEnabled,
  setControlsOnLeft,
  setDeclareAssistance,
  setHintsEnabled,
  setPadMode,
} from "./settings.js";
import { displayName } from "./contract.js";
import {
  LAYOUT_KEY,
  buildShelfModel,
  noteOpened,
  prefersLayoutFor,
  resolveLayout,
  type ShelfState,
} from "./shelf.js";
import { countGame, countPage } from "./usage/app.js";
import { createPlay } from "./usage/play.js";

/** Test-facing handle to the running chrome. */
export interface Chrome {
  openDrawer(): void;
  closeDrawer(): void;
  toggleDrawer(): void;
  isDrawerOpen(): boolean;
  toggleFullscreen(): void;
  isFullscreen(): boolean;
  currentGameId(): string | null;
  mountedModule(): GameModule | null;
}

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

/** Whether the page is showing someone else's result. Every game opens one only for a non-empty `?r=`. */
function showsSharedResult(): boolean {
  return Boolean(new URLSearchParams(window.location.search).get("r"));
}

/** A new game has begun on a shared result's page: the address stops naming that result. */
function leaveSharedResult(): void {
  if (showsSharedResult()) window.history.replaceState(null, "", window.location.pathname);
}

const SHELF_STATE_KEY = "fun-shelf-state";

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The shelf's own record of what it has seen opened. Never a game's progress. */
function readShelfState(): ShelfState {
  try {
    const raw = localStorage.getItem(SHELF_STATE_KEY);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    // Storage is user-writable and survives releases; keep only string values
    // rather than trusting the shape a previous version happened to write.
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(([, v]) => typeof v === "string"),
    ) as ShelfState;
  } catch {
    return {};
  }
}

function writeShelfState(state: ShelfState): void {
  try {
    localStorage.setItem(SHELF_STATE_KEY, JSON.stringify(state));
  } catch {
    // Storage denied: the shelf simply forgets. Never fail a launch for it.
  }
}

/** Boot the chrome into `root` (defaults to `document.body`). */
export function boot(root: HTMLElement = document.body): Chrome {
  const gameId = root.dataset.game ?? null;

  const toggle = el("button", {
    class: "drawer-toggle",
    "aria-expanded": "false",
    "aria-controls": "games-drawer",
    "aria-label": "Open games drawer",
  });
  // "☰ Games" on a desktop; the glyph alone under 40rem, where the header is
  // full (measured 2026-08-30 at 390px: 381px of controls before sign-in joined).
  toggle.append("☰ ", el("span", { class: "drawer-toggle-text" }, "Games"));

  const drawer = el("nav", {
    id: "games-drawer",
    class: "drawer",
    "aria-label": "Games",
    hidden: "",
  });
  const drawerClose = el("button", {
    class: "drawer-close",
    "aria-label": "Close games drawer",
  });
  drawerClose.textContent = "✕";
  drawer.append(el("div", { class: "drawer-head" }, drawerClose));
  const list = el("ul", { class: "drawer-list" });
  for (const g of REGISTRY) {
    const link = el(
      "a",
      { href: `/${g.id}/`, class: "drawer-item", "data-game-id": g.id },
      `${g.emoji} ${g.title}`,
    );
    if (g.status === "soon") {
      link.append(el("span", { class: "badge" }, "soon"));
      link.setAttribute("aria-disabled", "false"); // still linkable to its page
    }
    if (g.id === gameId) link.setAttribute("aria-current", "page");
    // A <ul> may only directly contain <li>. The links were appended straight to
    // the list, which axe's `list` rule fails — a real bug that shipped because
    // every existing scan ran with the drawer CLOSED (and therefore `hidden`,
    // so axe skipped it). Found by the M6 matrix, which opens it.
    list.append(el("li", {}, link));
  }
  drawer.append(list);

  const fullscreenBtn = el("button", {
    class: "fullscreen-toggle",
    "aria-pressed": "false",
    "aria-label": "Toggle full screen",
  });
  fullscreenBtn.textContent = "⤢";

  // Theme toggle (Phase E). Pre-paint set [data-theme]; sync the manifest colour
  // and reflect the current theme on the control.
  applySkin(currentSkin());
  const themeBtn = el("button", {
    class: "theme-toggle",
    "aria-pressed": String(isDark()),
    "aria-label": "Toggle light or dark theme",
  });
  const paintThemeBtn = (): void => {
    const dark = isDark();
    themeBtn.textContent = dark ? "☀" : "☾";
    themeBtn.setAttribute("aria-pressed", String(dark));
    // A family with one palette has nowhere to toggle to. Disable VISIBLY
    // rather than letting the control look live and do nothing — a silent
    // no-op from a working-looking button is the failure forage's ADR-003
    // calls out, and the reason the disabled state is deliberate.
    themeBtn.disabled = siblingOf(currentSkin()) === undefined;
  };
  paintThemeBtn();
  themeBtn.addEventListener("click", () => {
    togglePalette();
    paintThemeBtn();
    // The panel captures the running skin when it is painted, so a palette
    // change made while it is open leaves it describing the previous side —
    // and the next style choice would then land on the wrong palette.
    if (!appearancePanel.hidden) paintAppearance();
  });

  // Appearance: which identity the shelf wears, and what the home page opens on.
  // Lives in the header rather than a game's own settings because the skin is
  // shelf-wide — a per-game home for a global preference is where "I changed it
  // and it changed back" comes from.
  const appearanceBtn = el("button", {
    class: "appearance-toggle",
    "aria-expanded": "false",
    "aria-controls": "appearance-panel",
    "aria-label": "Appearance settings",
  });
  appearanceBtn.textContent = "\u2699";
  // A named landmark, not a bare div: axe's `region` rule fails page content
  // that belongs to no landmark, and this panel sits between the header and
  // <main>. Caught by the picker's own axe test.
  const appearancePanel = el("section", {
    id: "appearance-panel",
    class: "appearance-panel",
    "aria-label": "Appearance",
    hidden: "",
  });

  // Lazy by construction: startMusic fetches nothing unless the stored
  // preference is already "on". A visitor who never asks for sound pays no bytes.
  const music = startMusic(gameId);
  // The transport lives in the header beside the palette and appearance
  // controls; its dropdown is a sibling landmark-free panel under the header,
  // like the appearance panel. Both read the same player, so neither can lie.
  const musicBar = renderMusicBar(music);
  music.subscribe(() => {
    if (!appearancePanel.hidden) paintAppearance();
  });

  const paintAppearance = (): void => {
    appearancePanel.replaceChildren(
      renderSettingsSheet(
        appearanceSpec({
          skin: currentSkin(),
          layout: readStored(LAYOUT_KEY),
          track: music.current(),
          music: music.isEnabled(),
          onMusic: (on) => music.setEnabled(on),
          onSkin: (id) => {
            setSkin(id);
            paintThemeBtn();
            paintAppearance();
            repaintHome();
          },
          onLayout: (id) => {
            try {
              if (id) localStorage.setItem(LAYOUT_KEY, id);
              else localStorage.removeItem(LAYOUT_KEY);
            } catch {
              // Storage denied: the choice applies for this page view only.
            }
            paintAppearance();
            repaintHome();
          },
        }),
      ),
    );
  };
  appearanceBtn.addEventListener("click", () => {
    const open = appearancePanel.hidden;
    appearancePanel.hidden = !open;
    appearanceBtn.setAttribute("aria-expanded", String(open));
    if (open) paintAppearance();
  });

  const heading = el(
    "h1",
    { class: "visually-hidden" },
    gameId ? `fun.croft.ing — ${gameId}` : "fun.croft.ing — games",
  );
  // Sign in — one identity for every game (plan 2026-08-29 color-sort redesign,
  // D10): "Sign in" opens the atmo-provider sheet; signed in, the person.
  const signInControl = renderSignInControl({ host: root, onChange: () => undefined });
  const header = el(
    "header",
    { class: "chrome-header" },
    heading,
    toggle,
    fullscreenBtn,
    musicBar.bar,
    themeBtn,
    appearanceBtn,
    signInControl,
  );
  // "How to play" and "open in a new tab" used to sit in this header and wrapped
  // it to a second row on every phone (110px against home's 64 — plan Phase 0).
  // They live in the game bar's ⋯ menu now; the frame renders them.

  // Click-off backdrop: covers the page while the drawer is open so a click
  // anywhere outside the drawer recollapses it.
  const scrim = el("div", { class: "drawer-scrim", hidden: "" });

  const playArea = el("main", { class: "play-area", id: "play-area" });

  root.prepend(header, scrim, drawer, musicBar.list, appearancePanel, playArea);

  /** Render (or re-render) the home page in the layout currently in force. */
  function repaintHome(): void {
    if (gameId) return;
    playArea.replaceChildren();
    const now = new Date();
    const progress = Object.fromEntries(
      REGISTRY.filter((g) => g.status === "playable")
        .map((g) => [g.id, readProgress(g.id, now)] as const)
        .filter((pair): pair is readonly [string, Progress] => pair[1] !== null),
    );
    renderHome(
      playArea,
      buildShelfModel({ games: REGISTRY, state: readShelfState(), now, progress }),
      resolveLayout(readStored(LAYOUT_KEY), prefersLayoutFor(currentSkin())),
    );
    root.querySelector(".site-foot")?.remove();
    root.append(siteFooter());
  }

  // --- mount the current game / welcome ---
  let mounted: GameModule | null = null;
  let frame: GameFrame | null = null;
  let frameUpdateHook: (() => void) | null = null;
  const mode: PresentationMode = gameId ? "standalone" : "drawer";
  const entry = gameId ? findGame(gameId) : undefined;
  if (root.dataset.page === "signin") {
    // The OAuth callback page (/signin/): finish the exchange and go back where
    // the person was. Silence is success; the only copy here is the failure.
    const status = el("p", { class: "welcome", "data-signin-callback": "", role: "status" }, "Signing in…");
    playArea.append(status);
    handleCallback(REGISTRY.map((g) => g.id))
      .then((handled) => {
        if (!handled) status.replaceChildren("Nothing to finish here. ", el("a", { href: "/" }, "Back to the games"));
      })
      .catch((err: unknown) => {
        const reason = err instanceof Error ? err.message : String(err);
        status.replaceChildren(`Could not finish sign-in: ${reason}. `, el("a", { href: "/" }, "Back to the games"));
      });
  } else if (!gameId) {
    // The home page. Was one sentence over an empty page; it is now the model
    // rendered in whichever layout is in force (M3).
    repaintHome();
    countPage("page_home");
  } else if (!entry) {
    playArea.append(el("div", { class: "welcome" }, "Unknown game."));
  } else if (entry.status === "soon" || !entry.load) {
    playArea.append(
      el("div", { class: "welcome" }, `${entry.title} is coming soon.`),
    );
  } else {
    // Every game page renders inside the frame (plan Phase 2). A game that has
    // not migrated keeps its own controls inside the stage; a migrated one
    // declares them with frame.update().
    frame = renderGameFrame(playArea, undefined, {
      title: displayName(entry),
      // The "Every game" section of the settings sheet. Read at open time so the
      // rows show what is stored now, not what was stored at mount.
      common: () => [
        {
          kind: "toggle",
          id: "hints",
          label: "Hints",
          hint: "Off turns Hint into \u201cI\u2019m stuck\u201d, which ends the game honestly.",
          value: hintsEnabled(),
          onChange: (on) => setHintsEnabled(on),
        },
        {
          kind: "toggle",
          id: "declare-assistance",
          label: "Declare assistance used",
          hint: "Undo and hints mark the record.",
          value: declareAssistanceEnabled(),
          onChange: (on) => setDeclareAssistance(on),
        },
        {
          kind: "toggle",
          id: "sound",
          label: "Sound",
          value: music.isEnabled(),
          onChange: (on) => music.setEnabled(on),
        },
        {
          kind: "choice",
          id: "pad",
          label: "On-screen controls",
          hint: "The arrow pad in 2048, the thumb clusters in Align. Auto shows them on a touch screen; swipes and keys always work.",
          value: padMode(),
          options: [
            { value: "auto", label: "Auto" },
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
          ],
          onChange: (v) => setPadMode(v === "on" || v === "off" ? v : "auto"),
        },
        {
          kind: "toggle",
          id: "controls-left",
          label: "Controls on the left",
          hint: "The rail moves to the left of the board on a desktop; the dock's buttons reverse on a phone.",
          value: controlsOnLeft(),
          onChange: (on) => {
            setControlsOnLeft(on);
            frame?.setSide(on ? "left" : "right");
          },
        },
      ],
      side: controlsOnLeft() ? "left" : "right",
      onUpdate: () => frameUpdateHook?.(),
      onSheetStart: leaveSharedResult,
      menu: [
        { label: "How to play", href: `/how-to/?game=${entry.id}` },
        { label: "Usage data", href: "/usage/" },
        { label: "Open in a new tab ↗", href: `/${entry.id}/`, newTab: true },
      ],
    });
    // The shelf records the LAND, poster or board (plan 5b's recorded decision).
    writeShelfState(noteOpened(readShelfState(), entry.id, new Date()));
    countGame(entry.id, "opened");

    const game = entry;
    const theFrame = frame;
    const save = (): void => {
      if (showsSharedResult()) return; // the board behind it is empty, and the store holds the visitor's own game
      if (mounted?.snapshot) writeProgress(game.id, mounted.snapshot());
    };
    const mountGame = (resume?: Progress): void => {
      mounted = game.load!();
      mounted.mount(theFrame.mount, {
        mode,
        frame: theFrame,
        play: createPlay((what) => countGame(game.id, what)),
        signIn: {
          current: () => {
            const s = currentSession();
            return s ? { did: s.did, handle: s.handle } : null;
          },
          open: () => openSignIn({ host: root, onChange: () => undefined }),
        },
      });
      if (resume) mounted.resume?.(resume);
      save();
    };
    const showStart = (): void => {
      theFrame.renderStart({
        id: game.id,
        title: game.title,
        ...(game.subtitle ? { subtitle: game.subtitle } : {}),
        ...(game.pitch ? { pitch: game.pitch } : {}),
        ...(game.setup ? { setup: game.setup() } : {}),
        ...(game.chip ? { chip: game.chip() } : {}),
        progress: readProgress(game.id),
        onPlay: () => mountGame(),
        onResume: (p) => mountGame(p),
        onNewGame: () => {
          clearProgress(game.id);
          showStart();
        },
      });
    };
    // A bare URL is the front door — the poster, or the continue card when the
    // store holds a game. Any query (?r=, ?seed=, ?play=1…) is a deep link and
    // mounts the board directly (plan Q7).
    if (window.location.search) {
      console.debug(`[frame] start=direct id=${game.id} progress=${readProgress(game.id)?.status ?? "none"}`);
      mountGame();
    } else {
      showStart();
    }
    // The frame's update() fires this: after every declared change, the store
    // gets the game's own snapshot. `mounted` is null during the mount's first
    // declaration, so the initial write happens in mountGame instead.
    frameUpdateHook = save;
  }

  // --- drawer open/close + focus trap + ESC ---
  let open = false;
  const setOpen = (next: boolean): void => {
    open = next;
    drawer.hidden = !open;
    scrim.hidden = !open;
    root.classList.toggle("drawer-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close games drawer" : "Open games drawer");
    if (open) {
      const first = drawer.querySelector<HTMLElement>("a, button");
      first?.focus();
    } else {
      toggle.focus();
    }
  };

  toggle.addEventListener("click", () => setOpen(!open));
  drawerClose.addEventListener("click", () => setOpen(false));
  scrim.addEventListener("click", () => setOpen(false));

  drawer.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key !== "Tab") return;
    const focusables = [...drawer.querySelectorAll<HTMLElement>("a, button")];
    if (focusables.length === 0) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  // --- full screen: the Fullscreen API, the frame intact, the shelf bar gone (plan D5) ---
  // Feature-detect, not try/catch: Playwright's mobile-webkit (and iOS Safari for
  // anything but video) has NO API — `requestFullscreen` is undefined and the
  // call throws TypeError (D1, recorded) — so asking is the wrong shape. Where the
  // detect fails, ⤢ says so in the frame's toast and stays unpressed. The game
  // instance is never remounted either way.
  let full = false;
  const paintFull = (next: boolean): void => {
    full = next;
    root.classList.toggle("fullscreen", full);
    fullscreenBtn.setAttribute("aria-pressed", String(full));
  };
  const canFullscreen = (): boolean =>
    typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled === true;
  const setFull = (next: boolean): void => {
    if (next && !canFullscreen()) {
      console.debug("[chrome] fullscreen unavailable: no Fullscreen API");
      frame?.toast("Full screen isn\u2019t available in this browser \u2014 install the app for it.", 6000);
      return;
    }
    paintFull(next);
    if (next) {
      document.documentElement.requestFullscreen().catch((err: unknown) => {
        console.debug(`[chrome] fullscreen refused: ${String(err)}`);
        paintFull(false);
      });
    } else if (document.fullscreenElement) {
      void document.exitFullscreen();
    }
  };
  // The browser leaves full screen on its own too (Esc, a gesture): follow it.
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && full) paintFull(false);
  });
  fullscreenBtn.addEventListener("click", () => setFull(!full));

  return {
    openDrawer: () => setOpen(true),
    closeDrawer: () => setOpen(false),
    toggleDrawer: () => setOpen(!open),
    isDrawerOpen: () => open,
    toggleFullscreen: () => setFull(!full),
    isFullscreen: () => full,
    currentGameId: () => gameId,
    mountedModule: () => mounted,
  };
}
