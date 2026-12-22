// Dragging rows: pins, folders, favourites and open tabs.
import { $, el, view } from "./dom.js";
import { hideTip } from "./tips.js";

let dragging = false;
export const isDragging = () => dragging;

/**
 * Where a drop would land.
 * @returns {null | {area: "pins"|"favourites"|"open"|"space", ...}}
 */
function targetAt(x, y, source) {
  const under = view.doc.elementFromPoint(x, y);
  if (!under) return null;
  const space = under.closest("[data-space]");
  if (space) return { area: "space", spaceId: space.dataset.space, element: space, into: true };

  if (under.closest("#favs")) {
    const button = under.closest("#favs button"), box = button?.getBoundingClientRect();
    if (!button) return { area: "favourites", index: Infinity, element: $("favs"), into: true };
    const after = x > box.left + box.width / 2;
    return { area: "favourites", index: Number(button.dataset.index) + (after ? 1 : 0), element: button, side: after ? "right" : "left" };
  }
  const row = under.closest(".row");
  if (row?.dataset.node) {
    const box = row.getBoundingClientRect(), part = (y - box.top) / box.height;
    const at = { area: "pins", folderId: row.dataset.parent || null, element: row };
    const index = Number(row.dataset.index);
    if (row.classList.contains("folder-row") && source.id !== row.dataset.node) {
      if (part > 0.25 && part < 0.75) return { area: "pins", folderId: row.dataset.node, index: Infinity, element: row, into: true };
      if (part >= 0.75 && row.dataset.open === "true") return { area: "pins", folderId: row.dataset.node, index: 0, element: row, side: "bottom" };
    }
    return { ...at, index: index + (part > 0.5 ? 1 : 0), side: part > 0.5 ? "bottom" : "top" };
  }
  if (row?.dataset.tab) {
    const box = row.getBoundingClientRect(), after = y > box.top + box.height / 2;
    const next = after ? row.nextElementSibling?.dataset?.tab : row.dataset.tab;
    return { area: "open", beforeId: next ? Number(next) : null, element: row, side: after ? "bottom" : "top" };
  }
  const page = under.closest(".page");
  if (!page) return null;
  const bar = page.querySelector(".bar");
  if (bar && y >= bar.getBoundingClientRect().top) return { area: "open", beforeId: null, element: bar, side: "bottom" };
  return { area: "pins", folderId: null, index: y < page.getBoundingClientRect().top + 30 ? 0 : Infinity, element: bar, side: "top" };
}

function mark(target) {
  const line = $("drop");
  for (const e of view.doc.querySelectorAll(".drop-into")) e.classList.remove("drop-into");
  line.hidden = !target || target.into;
  if (!target) return;
  if (target.into) {
    target.element.classList.add("drop-into");
    return;
  }
  const box = target.element.getBoundingClientRect(), flat = target.side === "top" || target.side === "bottom";
  Object.assign(line.style, flat
    ? { left: `${box.left + 6}px`, top: `${(target.side === "top" ? box.top : box.bottom) - 1}px`, width: `${box.width - 12}px`, height: "2px" }
    : { left: `${(target.side === "left" ? box.left - 3 : box.right + 3) - 1}px`, top: `${box.top + 4}px`, width: "2px", height: `${box.height - 8}px` });
}

/**
 * @param {(source: {kind: "node"|"tab", id: string}, target: object) => void} onDrop
 * @param {(from: Element, to: Element) => void} onSweep holding Shift and dragging across rows selects them instead
 */
export function watchDrags(element, onDrop, onEnd, onSweep) {
  let sweeping = null;
  let source = null, from = null, start = null, ghost = null, target = null, scroller = 0, at = null;

  function aim() {
    target = targetAt(at.x, at.y, source);
    mark(target);
  }

  function begin() {
    dragging = true;
    hideTip();
    ghost = el("div", "ghost");
    ghost.append(from.querySelector(".ic, svg")?.cloneNode(true) ?? "", el("span", "t", from.querySelector(".t")?.textContent ?? ""));
    view.doc.body.append(ghost);
    from.classList.add("lifted");
    view.doc.body.classList.add("dragging");
  }
  function finish(drop) {
    clearInterval(scroller);
    if (dragging && drop) aim();
    ghost?.remove();
    from?.classList.remove("lifted");
    view.doc.body.classList.remove("dragging");
    mark(null);
    const was = dragging, s = source, t = target;
    dragging = false;
    source = from = ghost = target = null;
    if (!was) return;
    // The click that follows a drag isn't a click.
    const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
    const doc = view.doc;
    doc.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => doc.removeEventListener("click", swallow, { capture: true }), 50);
    if (drop && t) onDrop(s, t);
    onEnd();
  }

  element.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest(".x")) return;
    const row = event.target.closest("[data-node], [data-tab]");
    if (row && event.shiftKey) {
      sweeping = { from: row, pointer: event.pointerId };   // a Shift-click, unless it moves onto another row
      return;
    }
    from = row;
    if (!from) return;
    source = from.dataset.node ? { kind: "node", id: from.dataset.node } : { kind: "tab", id: from.dataset.tab };
    start = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
  });
  element.addEventListener("pointermove", (event) => {
    if (sweeping && event.pointerId === sweeping.pointer) {
      const over = view.doc.elementFromPoint(event.clientX, event.clientY)?.closest("[data-node], [data-tab]");
      if (!over || over === (sweeping.last ?? sweeping.from)) return;
      if (!sweeping.last) element.setPointerCapture(event.pointerId);
      onSweep(sweeping.from, (sweeping.last = over));
      return;
    }
    if (!source || event.pointerId !== start.pointer) return;
    if (!dragging) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
      element.setPointerCapture(event.pointerId);
      begin();
    }
    ghost.style.translate = `${event.clientX + 10}px ${event.clientY - 12}px`;
    at = { x: event.clientX, y: event.clientY };
    aim();
    // Near the top or bottom of a long list, scroll it.
    clearInterval(scroller);
    const page = target?.element?.closest?.(".page"), box = page?.getBoundingClientRect();
    const push = !box ? 0 : event.clientY < box.top + 28 ? -7 : event.clientY > box.bottom - 28 ? 7 : 0;
    if (push) scroller = setInterval(() => { page.scrollBy(0, push); aim(); }, 16);
  });
  element.addEventListener("pointerup", () => {
    if (sweeping) {
      // After a sweep, the click that follows isn't a click.
      if (sweeping.last) {
        const swallow = (e) => { e.stopPropagation(); e.preventDefault(); }, doc = view.doc;
        doc.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => doc.removeEventListener("click", swallow, { capture: true }), 50);
      }
      return void (sweeping = null);
    }
    finish(true);
  });
  element.addEventListener("pointercancel", () => finish(false));
  return { cancel: () => finish(false) };
}
