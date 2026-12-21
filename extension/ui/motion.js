// The highlights on a page of rows: one slides to the open tab, a softer one follows the mouse,
// and a small marker slides along the folder line.
import { calm, el, view, win } from "./dom.js";

const parts = new WeakMap();   // page → {current, hover, marker, key}

/** Makes an empty page with its highlights. Rows go into `.rows`. */
export function makePage(label) {
  const page = el("section", "page", null, { "aria-label": label });
  const inner = el("div", "inner"), rows = el("div", "rows");
  const pills = { current: el("i", "pill"), hover: el("i", "pill soft"), marker: el("i", "pill marker"), key: undefined };
  inner.append(pills.hover, pills.current, rows, pills.marker);
  page.append(inner);
  parts.set(page, pills);
  inner.addEventListener("pointermove", (e) => follow(page, e.target.closest(".row")));
  inner.addEventListener("pointerleave", () => follow(page, null));
  page.addEventListener("scroll", () => stick(page), { passive: true });
  return page;
}

export const rowsOf = (page) => page.querySelector(".rows");

function boxOf(page, row) {
  const outer = page.firstElementChild.getBoundingClientRect(), box = row.getBoundingClientRect();
  return { x: box.left - outer.left, y: box.top - outer.top, w: box.width, h: box.height };
}

function lay(pill, box, still) {
  if (!box || box.h < 2) {
    pill.style.opacity = 0;
    return;
  }
  // Appearing, or riding along with a folder: jump there. Otherwise slide.
  pill.style.transition = still || pill.style.opacity !== "1" || calm() ? "opacity .16s" : "";
  pill.style.transform = `translate(${box.x}px, ${box.y}px)`;
  pill.style.width = `${box.w}px`;
  pill.style.height = `${box.h}px`;
  pill.style.opacity = 1;
}

function follow(page, row, still = false) {
  lay(parts.get(page).hover, row && !row.classList.contains("on") ? boxOf(page, row) : null, still);
}

/** Moves the highlights to where the rows are now. */
export function glide(page, still = false) {
  const pills = parts.get(page), row = page.querySelector(".row.on"), key = row?.dataset.key;
  if (row && key !== pills.key) {
    if (!still) row.classList.add("arriving");
    row.scrollIntoView({ block: "nearest", behavior: still || calm() || pills.key === undefined ? "instant" : "smooth" });
  }
  const box = row && boxOf(page, row);
  lay(pills.current, box, still);
  lay(pills.marker, row?.closest(".kids") ? { x: box.x - 1, y: box.y + 7, w: 2, h: box.h - 14 } : null, still);
  pills.key = key;
  stick(page);
  follow(page, page.querySelector(".row:hover"), still);
}

/** Keeps the highlights on their rows while a folder folds. */
export function ride(page, ms) {
  const end = performance.now() + ms;
  const step = () => {
    glide(page, true);
    if (performance.now() < end) win().requestAnimationFrame(step);
  };
  step();
}

/** The "25 open" bar sticks while scrolling. It then takes the exact background behind it, so rows don't show through. */
function stick(page) {
  const bar = page.querySelector(".bar");
  if (!bar) return;
  const box = bar.getBoundingClientRect(), stuck = page.scrollTop > 0 && box.top <= page.getBoundingClientRect().top + 1;
  bar.classList.toggle("stuck", stuck);
  if (!stuck) return;
  const reach = Number(getComputedStyle(view.doc.body).getPropertyValue("--reach")) || 340;
  bar.style.setProperty("--from", `${Math.min(100, (box.top / reach) * 100)}%`);
  bar.style.setProperty("--to", `${Math.min(100, (box.bottom / reach) * 100)}%`);
}
