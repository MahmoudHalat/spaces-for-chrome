// Turns raw trackpad movement into swipes. One gesture gives at most one step.
//
// macOS keeps sending "coasting" movement for about a second after the fingers lift. So once a step is
// decided, the rest of that gesture is ignored, and a new gesture is recognised while the old one still coasts.
//
// While Chrome is busy it adds movements together: a pause, then one big one. That mustn't pass for a new gesture, so
// speeds are compared, not sizes. Coasting only slows down. Fingers coming back down start slowly, then speed up.

/** @param {() => number} width the width of one page, in pixels */
export function swipeReader(width) {
  // rest: nothing going on. open: just started, direction unknown. track: moving sideways.
  // scroll: moving up or down, not ours. done: step decided, ignoring the rest.
  let mode = "rest";
  let x = 0, y = 0;          // distance since the gesture started
  let peak = 0;              // biggest movement so far
  let top = 0, low = 0;      // highest speed so far, and the lowest since then
  let last = 0, lastTime = -1e9, falling = 0;

  const needed = () => Math.min(160, Math.max(90, width() / 2));

  /** Movement per 16 ms, the usual time between two of them. */
  const speedOf = (size, gap) => size / Math.max(1, gap / 16);

  function isNewGesture(gap, size, amount) {
    if (mode === "rest") return true;
    const speed = speedOf(size, gap);
    if (mode === "done") {
      if (gap > 1200 || (gap > 45 && speed <= low * 0.25 && size <= low * 0.5)) return true;   // coasting is over, or fingers came back down
      if (amount && last && Math.sign(amount) !== Math.sign(last)) return true;                            // turned round
    } else if (gap > 200 || (gap > 45 && size <= Math.abs(last) * 0.5)) {
      return true;
    }
    return mode !== "track" && low <= top * 0.25 && speed >= low * 2 + 4;                                 // sped up after dying away
  }

  return {
    /** @returns {null | {scroll: true} | {hold: true} | {drag: number} | {step: 1 | -1}} */
    feed(time, dx, dy) {
      if (!dx && !dy) return null;
      const sideways = Math.abs(dx) >= Math.abs(dy);
      const amount = mode === "done" ? dx : mode === "scroll" ? dy : sideways ? dx : dy;
      const gap = time - lastTime;
      if (isNewGesture(gap, Math.abs(amount), amount)) {
        mode = "open";
        x = y = peak = top = falling = last = 0;
        low = Infinity;
      }
      if (mode === "open") {
        x += dx;
        y += dy;
        if (Math.abs(x) + Math.abs(y) < 3) {
          lastTime = time;
          last = amount;
          return null;
        }
        mode = Math.abs(x) > Math.abs(y) ? "track" : "scroll";
      } else if (mode === "track") {
        x += dx;
      }

      const along = mode === "scroll" ? dy : dx, size = Math.abs(along), speed = speedOf(size, gap);
      if (mode === "track" && last && along && Math.sign(along) !== Math.sign(last)) peak = top = falling = 0;
      falling = size < Math.abs(last) ? falling + 1 : 0;
      peak = Math.max(peak, size);
      if (speed >= top) top = low = speed;
      else low = size <= low ? size : Math.min(low, speed);   // a small one after a pause may have movement missing: its speed would be too low
      last = along;
      lastTime = time;

      if (mode === "scroll") return { scroll: true };
      if (mode === "done") return { hold: true };
      const flicked = falling >= 3 && peak >= 10 && Math.abs(x) >= 24 && Math.sign(x) === Math.sign(along);
      if (flicked || Math.abs(x) >= needed()) {
        mode = "done";
        return { step: Math.sign(x) };
      }
      return { drag: x };
    },
    /** Call when movement has stopped for a moment. */
    rest() {
      if (mode !== "track") return null;
      const far = Math.abs(x) >= needed() * 0.6;
      mode = far ? "done" : "rest";   // a step was taken, so the rest of this gesture is ignored too
      return far ? { step: Math.sign(x) } : { back: true };
    },
  };
}
