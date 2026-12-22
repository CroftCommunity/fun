//! What the shelf's reading pages share ("How to play", "Usage data"): the way back, the light
//! or dark button, and the footer. A game's own page has the drawer chrome instead.

import { applySkin, currentSkin, isDark, siblingOf, togglePalette } from "./skins.js";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) node.append(c);
  return node;
}

/** The shelf's footer: the way to what the shelf counts, and to turning sharing off. */
export const siteFooter = (): HTMLElement =>
  el("footer", { class: "site-foot" }, el("a", { href: "/usage/" }, "Usage data"));

const themeButton = (): HTMLButtonElement => {
  const button = el("button", { class: "theme-toggle", "aria-label": "Toggle light or dark theme" });
  const paint = (): void => {
    const dark = isDark();
    button.textContent = dark ? "☀" : "☾";
    button.setAttribute("aria-pressed", String(dark));
    // A family with one palette has nowhere to toggle to — disable VISIBLY
    // rather than looking live and doing nothing (forage ADR-003).
    button.disabled = siblingOf(currentSkin()) === undefined;
  };
  paint();
  button.addEventListener("click", () => {
    togglePalette();
    paint();
  });
  return button;
};

/** Put a reading page into `#app`: header, `main`, and the footer unless the page is where it leads. */
export const mountContentPage = (options: {
  readonly back: { readonly href: string; readonly label: string };
  readonly main: readonly Node[];
  readonly footer?: boolean;
}): void => {
  const app = document.getElementById("app");
  if (!app) throw new Error("content page: #app not found");
  applySkin(currentSkin());
  app.append(
    el("header", { class: "chrome-header" }, el("a", { class: "newtab", href: options.back.href }, options.back.label), themeButton()),
    el("main", { class: "play-area" }, ...options.main),
    ...((options.footer ?? true) ? [siteFooter()] : []),
  );
};
