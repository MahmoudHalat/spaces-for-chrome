// Pages that follow the fingers. They are moved straight from wheel events rather than by native scrolling:
// native scrolling can't finish until macOS stops sending coasting movement, about a second after the fingers lift.
import { swipeReader } from "../lib/swipe.js";
import { calm, view, win } from "./dom.js";

/**
 * @param {{pages: () => Element[], onPosition: (at: number) => void, onArrive: (index: number) => void, onIdle: () => void}} hooks
 *   onArrive runs shortly after a step is decided; passing quickly through a page doesn't count as arriving.
 */
export function carousel({ pages, onPosition, onArrive, onIdle }) {
  let at = 0, goal = 0;            // where the pages are, and where they are heading (page numbers)
  let busy = false, frame = 0, held = null, stillTimer = 0, arriveTimer = 0;
  const width = () => view.doc.body.clientWidth || 1;
  const last = () => pages().length - 1;
  const clamp = (i) => Math.max(0, Math.min(last(), i));
  const reader = swipeReader(width);

  function paint() {
    const w = width();
    pages().forEach((page, i) => {
      page.style.visibility = Math.abs(i - at) < 1 ? "" : "hidden";
      page.style.translate = `${Math.round((i - at) * w * 2) / 2}px`;
    });
    onPosition(at);
  }

  function stop() {
    if (frame) win().cancelAnimationFrame(frame);
    frame = 0;
  }

  function glide() {
    if (frame) return;
    busy = true;
    let then = 0;
    const step = (now) => {
      const elapsed = then ? Math.min(50, now - then) : 16;
      then = now;
      at += (goal - at) * (1 - Math.exp(-elapsed / 50));
      if (Math.abs(goal - at) < 0.003) {
        at = goal;
        frame = 0;
        busy = false;
        paint();
        onIdle();
        return;
      }
      paint();
      frame = win().requestAnimationFrame(step);
    };
    frame = win().requestAnimationFrame(step);
  }

  function go(index, animate = true) {
    goal = clamp(index);
    clearTimeout(arriveTimer);
    if (!animate || calm()) {
      stop();
      busy = false;
      at = goal;
      paint();
      onArrive(goal);
      onIdle();
    } else {
      glide();
      arriveTimer = setTimeout(() => onArrive(goal), 80);
    }
  }

  function wheel(event) {
    const move = reader.feed(event.timeStamp, event.deltaX, event.deltaY);
    if (!move) return;                 // too small to tell; if a drag is held, its timer will settle it
    if (move.scroll) {
      if (held !== null) {             // he turned to scrolling halfway through a swipe
        clearTimeout(stillTimer);
        held = null;
        go(goal);
      }
      return;
    }
    clearTimeout(stillTimer);
    event.preventDefault();
    if (move.step) {
      held = null;
      go(goal + move.step);
    } else if (move.drag !== undefined) {
      if (held === null) {
        stop();
        held = at;
      }
      busy = true;
      let next = held + move.drag / width();
      if (next < 0) next *= 0.25;                                   // resist at the ends
      if (next > last()) next = last() + (next - last()) * 0.25;
      at = Math.max(goal - 1, Math.min(goal + 1, next));
      paint();
      stillTimer = setTimeout(() => {
        held = null;
        go(goal + (reader.rest()?.step ?? 0));
      }, 120);
    }
  }

  return {
    go,
    paint,
    /** Puts the pages at an index without telling anyone, for example after a redraw. */
    sync(index) {
      if (busy) return paint();
      at = goal = clamp(index);
      paint();
    },
    listen: (element) => element.addEventListener("wheel", wheel, { passive: false }),
    get busy() { return busy; },
    get goal() { return goal; },
    /** The animation belongs to one window; start clean when the interface moves to another. */
    reset() {
      frame = 0;
      busy = false;
      held = null;
      at = goal;
    },
  };
}
