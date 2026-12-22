// Choosing several rows at once: ⌘-click adds or removes one, Shift-click takes everything in between.
import { $, el, iconButton, view } from "./dom.js";
import { openMenu } from "./menu.js";

export const picked = new Set();   // row keys: a pin's or folder's id, or "tab-<id>" for an open tab
let anchor = null;

const rowsOnPage = () => [...(view.doc.querySelector(".page:not([inert])")?.querySelectorAll(".row[data-node], .row[data-tab]") ?? [])].filter((r) => !r.closest(".slot:not([data-open])"));

/**
 * Like Finder: ⌘-click adds or removes one row. Shift-click selects everything from the starting point to this row,
 * where the starting point is the last row chosen, or else the current tab. The starting point stays put.
 */
export function pick(row, range) {
  const key = row.dataset.key;
  if (range) {
    const rows = rowsOnPage().map((r) => r.dataset.key);
    anchor ??= view.doc.querySelector(".page:not([inert]) .row.on")?.dataset.key ?? key;
    const from = rows.indexOf(anchor), to = rows.indexOf(key);
    if (from < 0 || to < 0) return;
    picked.clear();
    for (const k of rows.slice(Math.min(from, to), Math.max(from, to) + 1)) picked.add(k);
    return;
  }
  if (picked.has(key)) picked.delete(key);
  else picked.add(key);
  anchor = key;
}

/** Shift-drag: everything between the row it started on and the row under the pointer. */
export function sweep(fromRow, toRow) {
  anchor = fromRow.dataset.key;
  pick(toRow, true);
  anchor = fromRow.dataset.key;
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
  const others = app.state.spaces.filter((s) => s.id !== app.space.id);
  const tool = (icon, label, tip, run) => iconButton(icon, label, run, tip ? `${label}\n${tip}` : label);
  bar.replaceChildren(
    el("span", "count", `${picked.size} chosen`),
    ...(nodes.length ? [tool("toOpen", "Make open tabs", "Out of pinned, into this space's open tabs", () => app.pickedToOpen()), tool("unpin", "Unpin", "Open tabs stay open", () => app.pickedUnpin())] : []),
    ...(tabs.length ? [tool("pin", `Pin to ${app.space.name}`, "", () => app.pickedPin()), tool("close", "Close tabs", "", () => app.pickedClose())] : []),
    ...(others.length ? [tool("moveTo", "Move to another space", "", (e) => {
      const box = e.currentTarget.getBoundingClientRect();
      openMenu({ x: box.left, y: box.top - 4, from: e.currentTarget }, others.map((s) => ({ label: s.name, icon: s.icon, run: () => app.pickedMove(s) })));
    })] : []),
    el("span", "rule"),
    tool("close", "Clear the choice", "Or press Esc", () => { clearPicks(); drawPicks(app); }),
  );
  bar.lastElementChild.classList.add("done");
}
