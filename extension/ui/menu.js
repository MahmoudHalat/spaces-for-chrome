// A small menu at the pointer, or under a button. Works with the mouse and the keyboard.
import { $, describe, el, view } from "./dom.js";
import { hideTip } from "./tips.js";

let opener = null;

export const menuIsOpen = () => !$("menu").hidden;

export function closeMenu(refocus = false) {
  if (!menuIsOpen()) return;
  $("menu").hidden = true;
  $("menu").replaceChildren();
  if (refocus) opener?.()?.focus({ preventScroll: true });
}

/**
 * @param {{x: number, y: number, from?: Element}} place
 * @param {({label: string, run?: () => void, items?: any[], danger?: boolean, icon?: string} | null)[]} items null draws a line
 */
export function openMenu({ x, y, from = null }, items) {
  hideTip();
  opener = describe(from ?? view.doc.activeElement);
  const menu = $("menu");
  const fill = (list, back) => {
    const rows = list.map((item) => {
      if (!item) return el("hr");
      const button = el("button", item.danger ? "danger" : "", null, { type: "button", role: "menuitem", tabindex: "-1" });
      if (item.icon) button.append(el("span", "emoji", item.icon));
      button.append(el("span", "t", item.label));
      if (item.items) button.append(el("span", "arrow", "›"));
      button.addEventListener("click", () => {
        if (item.items) return fill(item.items, list);
        closeMenu(true);
        item.run();
      });
      return button;
    });
    if (back) {
      const button = el("button", "back", "‹ Back", { type: "button", role: "menuitem", tabindex: "-1" });
      button.addEventListener("click", () => fill(back));
      rows.unshift(button);
    }
    menu.replaceChildren(...rows);
    menu.hidden = false;
    const page = view.doc.documentElement;
    menu.style.left = `${Math.max(6, Math.min(x, page.clientWidth - menu.offsetWidth - 6))}px`;
    menu.style.top = `${Math.max(6, Math.min(y, page.clientHeight - menu.offsetHeight - 6))}px`;
    menu.querySelector("button")?.focus({ preventScroll: true });
  };
  fill(items.filter((item, i, all) => item || (i > 0 && i < all.length - 1 && all[i - 1])));
}

export function menuKeys(event) {
  if (!menuIsOpen()) return false;
  const buttons = [...$("menu").querySelectorAll("button")], at = buttons.indexOf(view.doc.activeElement);
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step) buttons[(at + step + buttons.length) % buttons.length].focus();
  else if (event.key === "Escape" || event.key === "Tab") closeMenu(true);
  else if (event.key === "ArrowRight") { if (buttons[at]?.querySelector(".arrow")) buttons[at].click(); }
  else if (event.key === "ArrowLeft") $("menu").querySelector(".back")?.click();
  else return false;
  event.preventDefault();
  return true;
}
