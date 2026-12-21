// Choosing several rows at once: ⌘-click adds or removes one, Shift-click takes everything in between.
import { $, el, iconButton, view } from "./dom.js";
import { openMenu } from "./menu.js";

export const picked = new Set();   // row keys: a pin's or folder's id, or "tab-<id>" for an open tab
let anchor = null;

const rowsOnPage = () => [...(view.doc.querySelector(".page:not([inert])")?.querySelectorAll(".row[data-node], .row[data-tab]") ?? [])].filter((r) => !r.closest(".slot:not([data-open])"));

export function pick(row, range) {
  const key = row.dataset.key;
  if (range && anchor) {
    const rows = rowsOnPage().map((r) => r.dataset.key), from = rows.indexOf(anchor), to = rows.indexOf(key);
    if (from >= 0 && to >= 0) for (const k of rows.slice(Math.min(from, to), Math.max(from, to) + 1)) picked.add(k);
  } else if (picked.has(key)) {
    picked.delete(key);
  } else {
    picked.add(key);
  }
  anchor = key;
}

export function clearPicks() {
  picked.clear();
  anchor = null;
}

/** Marks the chosen rows, drops any that are gone, and shows what can be done with them. */
export function drawPicks(app) {
  const rows = rowsOnPage(), here = new Set(rows.map((r) => r.dataset.key));
  for (const key of [...picked]) if (!here.has(key)) picked.delete(key);
  for (const row of view.doc.querySelectorAll(".row.picked")) row.classList.remove("picked");
  for (const row of rows) if (picked.has(row.dataset.key)) row.classList.add("picked");
  const bar = $("picked"), { nodes, tabs } = app.pickedItems();
  bar.hidden = !picked.size;
  if (!picked.size) return bar.replaceChildren();
  const action = (label, run) => {
    const b = el("button", "link", label, { type: "button" });
    b.addEventListener("click", run);
    return b;
  };
  const others = app.state.spaces.filter((s) => s.id !== app.space.id);
  bar.replaceChildren(
    el("span", "count", `${picked.size} chosen`),
    ...(nodes.length ? [action("Make open tabs", () => app.pickedToOpen()), action("Unpin", () => app.pickedUnpin())] : []),
    ...(tabs.length ? [action("Pin", () => app.pickedPin()), action("Close", () => app.pickedClose())] : []),
    ...(others.length ? [action("Move…", (e) => {
      const box = e.currentTarget.getBoundingClientRect();
      openMenu({ x: box.left, y: box.top - 4, from: e.currentTarget }, others.map((s) => ({ label: s.name, icon: s.icon, run: () => app.pickedMove(s) })));
    })] : []),
    iconButton("close", "Clear the choice", () => { clearPicks(); drawPicks(app); }, "Clear the choice\nOr press Esc"),
  );
}
