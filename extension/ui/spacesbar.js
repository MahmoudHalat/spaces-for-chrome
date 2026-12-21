// The row of spaces at the bottom. When the emojis don't fit, all but the current one shrink to dots.
import { $, el, view } from "./dom.js";
import { hideTip } from "./tips.js";
import * as menus from "./menus.js";

const ROOMY = 34, SNUG = 27;   // how wide an emoji's place is, at most and at least

export function drawBar(app) {
  $("spaces").replaceChildren(...app.state.spaces.map((space) => {
    const button = el("button", "", null, { type: "button", title: space.name, "aria-label": space.name });
    button.dataset.space = space.id;
    button.append(el("span", "emoji", space.icon));
    return button;
  }));
  fit(app);
  mark(app.carousel.goal);
}

export function fit(app) {
  const bar = $("spaces"), count = app.state.spaces.length, each = Math.floor(bar.clientWidth / count), tight = count > 1 && each < SNUG;
  bar.classList.toggle("dots", tight);
  bar.style.setProperty("--place", `${tight ? ROOMY : Math.min(ROOMY, Math.max(SNUG, each))}px`);
  if (tight) bar.style.setProperty("--dot", `${Math.max(7, Math.min(16, Math.floor((bar.clientWidth - ROOMY) / (count - 1))))}px`);
}

export function mark(index) {
  [...$("spaces").children].forEach((button, i) => button.setAttribute("aria-pressed", i === index));
}

/** Click to jump, drag to reorder, Option+arrow to reorder from the keyboard. */
export function watchBar(app) {
  const bar = $("spaces"), buttons = () => [...bar.children];
  let held = null, startX = 0, from = 0, to = 0, middles = [], moving = false;

  function finish(keep) {
    if (!held) return;
    const moved = moving, button = held;
    held = null;
    moving = false;
    app.reordering = false;
    for (const b of buttons()) b.style.translate = "";
    button.classList.remove("drag");
    if (moved && keep && from !== to) app.moveSpace(app.state.spaces[from].id, to);
    else if (moved) app.draw();
    else if (keep) app.carousel.go(from);
  }
  bar.addEventListener("pointerdown", (event) => {
    held = event.button === 0 ? event.target.closest("button") : null;
    if (!held) return;
    startX = event.clientX;
    from = to = buttons().indexOf(held);
    middles = buttons().map((b) => b.offsetLeft + b.offsetWidth / 2);
    bar.setPointerCapture(event.pointerId);
  });
  bar.addEventListener("pointermove", (event) => {
    if (!held) return;
    const dx = event.clientX - startX;
    if (!moving) {
      if (Math.abs(dx) < 5) return;
      moving = app.reordering = true;
      hideTip();
      held.classList.add("drag");
    }
    held.style.translate = `${dx}px`;
    const width = held.offsetWidth, middle = middles[from] + dx;
    to = middles.reduce((best, m, i) => (Math.abs(m - middle) < Math.abs(middles[best] - middle) ? i : best), from);
    buttons().forEach((b, i) => {
      if (b !== held) b.style.translate = i > from && i <= to ? `${-width}px` : i < from && i >= to ? `${width}px` : "";
    });
  });
  bar.addEventListener("pointerup", () => finish(true));
  bar.addEventListener("pointercancel", () => finish(false));
  bar.addEventListener("keydown", (event) => {
    const index = buttons().indexOf(event.target), step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (index < 0) return;
    if (step && event.altKey) {
      if (index + step >= 0 && index + step < buttons().length) app.moveSpace(app.state.spaces[index].id, index + step).then(() => buttons()[index + step]?.focus());
    } else if (step) {
      buttons()[index + step]?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      app.carousel.go(index);
    } else {
      return;
    }
    event.preventDefault();
  });
  // A click without a pointer: screen readers and voice control.
  bar.addEventListener("click", (event) => {
    const index = buttons().indexOf(event.target.closest("button"));
    if (event.detail === 0 && index >= 0) app.carousel.go(index);
  });
  bar.addEventListener("contextmenu", (event) => {
    const button = event.target.closest("button"), space = app.state.spaces.find((s) => s.id === button?.dataset.space);
    if (!space) return;
    event.preventDefault();
    const box = button.getBoundingClientRect();
    menus.spaceMenu(app, { x: event.clientX || box.left, y: event.clientY || box.top, from: button }, space);
  });
}
