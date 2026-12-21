// Turns raw trackpad movement into swipes. One gesture gives at most one step.
//
// macOS keeps sending "coasting" movement for about a second after the fingers lift. So once a step is
// decided, the rest of that gesture is ignored, and a new gesture is recognised while the old one still coasts.

/** @param {() => number} width the width of one page, in pixels */
export function swipeReader(width) {
  // rest: nothing going on. open: just started, direction unknown. track: moving sideways.
  // scroll: moving up or down, not ours. done: step decided, ignoring the rest.
  let mode = "rest";
  let x = 0, y = 0;          // distance since the gesture started
  let peak = 0, low = 0;     // fastest movement so far, and the slowest since then
  let last = 0, lastTime = -1e9, falling = 0;

  const needed = () => Math.min(160, Math.max(90, width() / 2));

  function isNewGesture(time, size, amount) {
    const gap = time - lastTime;
    if (mode === "rest" || gap > 200) return true;
    if (gap > 45 && size <= Math.abs(last) * 0.5) return true;                                       // fingers came back down
    if (mode === "done" && amount && last && Math.sign(amount) !== Math.sign(last)) return true;      // turned round
    return mode !== "track" && low <= peak * 0.25 && size >= low * 2 + 4;                             // sped up after dying away
  }

  return {
    /** @returns {null | {scroll: true} | {hold: true} | {drag: number} | {step: 1 | -1}} */
    feed(time, dx, dy) {
      if (!dx && !dy) return null;
      const sideways = Math.abs(dx) >= Math.abs(dy);
      const amount = mode === "done" ? dx : mode === "scroll" ? dy : sideways ? dx : dy;
      if (isNewGesture(time, Math.abs(amount), amount)) {
        mode = "open";
        x = y = peak = falling = last = 0;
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

      const along = mode === "scroll" ? dy : dx, speed = Math.abs(along);
      if (mode === "track" && last && along && Math.sign(along) !== Math.sign(last)) peak = falling = 0;
      falling = speed < Math.abs(last) ? falling + 1 : 0;
      if (speed >= peak) peak = low = speed;
      else low = Math.min(low, speed);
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
      mode = "rest";
      return far ? { step: Math.sign(x) } : { back: true };
    },
  };
}
