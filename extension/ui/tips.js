// Hover labels: quick, readable, and kept inside the window. Any element with a `title` gets one.
import { $, el, view } from "./dom.js";

let timer = 0, target = null, hiddenAt = 0;

export function hideTip() {
  clearTimeout(timer);
  timer = 0;
  if (!$("tip").hidden) {
    $("tip").hidden = true;
    hiddenAt = Date.now();
  }
}

/** Rows show their full title only when it's cut off. */
function isRedundant(element) {
  const name = element.querySelector(":scope > .t");
  return Boolean(name) && name.clientWidth > 0 && name.scrollWidth <= name.clientWidth && element.dataset.tip === name.textContent;
}

function show() {
  timer = 0;
  if (!target?.isConnected || isRedundant(target)) return;
  const [first, ...more] = target.dataset.tip.split("\n"), tip = $("tip");
  tip.replaceChildren(el("b", "", first), ...more.map((line) => el("span", "", line)));
  tip.hidden = false;
  const at = target.getBoundingClientRect(), page = view.doc.documentElement;
  const left = Math.min(page.clientWidth - tip.offsetWidth - 6, at.left + at.width / 2 - tip.offsetWidth / 2);
  const below = at.bottom + tip.offsetHeight + 12 < page.clientHeight;
  tip.style.left = `${Math.max(6, left)}px`;
  tip.style.top = `${below ? at.bottom + 6 : at.top - tip.offsetHeight - 6}px`;
}

function over(node, delay) {
  const next = node.closest?.("[title], [data-tip]");
  if (!next) {
    hideTip();
    target = null;
    return;
  }
  if (next.title) {
    next.dataset.tip = next.title;
    next.removeAttribute("title");   // or Chrome would show its own label too
  } else if (next === target && next.isConnected && (timer || !$("tip").hidden)) {
    return;
  }
  // The list was redrawn under the pointer: carry on with the new copy of the same button.
  const redrawn = target && !target.isConnected && target.dataset.tip === next.dataset.tip && (timer || !$("tip").hidden);
  target = next;
  if (redrawn) return;
  hideTip();
  timer = setTimeout(show, Date.now() - hiddenAt < 350 ? 0 : delay);
}

export function setTip(element, text) {
  if (element.dataset.tip) element.dataset.tip = text;
  else element.title = text;
}

/** Turns labels on for a document; called once for each window. */
export function watchTips(doc) {
  doc.addEventListener("pointerover", (e) => over(e.target, 320));
  doc.addEventListener("focusin", (e) => { if (e.target.matches?.(":focus-visible")) over(e.target, 500); });
  for (const event of ["pointerdown", "wheel", "keydown"]) {
    doc.addEventListener(event, () => { hideTip(); hiddenAt = 0; target = null; }, { passive: true, capture: true });
  }
  doc.documentElement.addEventListener("pointerleave", () => { hideTip(); target = null; });
}
