import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { swipeReader } from "../../extension/lib/swipe.js";
const run = (events, width = 240) => {
  const reader = swipeReader(() => width), out = [];
  events.forEach(([t, dx, dy], i) => {
    const r = reader.feed(t, dx, dy);
    if (r?.step) out.push([r.step, t]);
    if ((events[i + 1]?.[0] ?? Infinity) - t > 120) { const q = reader.rest(); if (q?.step) out.push([q.step, t + 120]); }
  });
  return out;
};
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../fixtures/${f}`, import.meta.url), "utf8")).filter((e) => e[1] === "w").map(([t, , x, y]) => [t, x, y]);
const real = load("swipes-1.json"), real2 = load("swipes-2.json"), steps = (e, w) => run(e, w).map((r) => r[0]);
const at = (ds, t0 = 0) => ds.map((d, i) => [t0 + i * 16, d, 0]);
const flick = [1, 8, 25, 50, 80, 90, 88, 80, 72, 64, 56, 49, 43, 37, 32, 28, 24, 20, 17, 14, 12, 10, 8, 6, 5, 4, 3, 2, 2, 1, 1, 1];
test("11 real trackpad swipes give 11 steps in the right directions", () => assert.deepEqual(steps(real), [1, 1, -1, 1, 1, -1, -1, -1, -1, 1, 1]));
test("5 more real swipes, recorded later", () => assert.deepEqual(steps(real2), [-1, 1, 1, -1, -1]));
test("each is decided within 200 ms", () => {
  const starts = [];
  real.filter((e) => e[0] > 350000).forEach(([t, x], i, a) => { const p = a[i - 1]; if (!p || t - p[0] > 60 || (Math.sign(x) !== Math.sign(p[1]) && x && p[1])) starts.push(t); });
  run(real).forEach((r, i) => assert.ok(r[1] - starts[i] <= 200, `swipe ${i + 1}`));
});
test("scrolling up and down never switches", () => assert.equal(run(real.filter((e) => e[0] < 300000)).length, 0));
test("one gesture is one step, however hard, long or uneven", () => {
  assert.equal(run(at(flick.map((d) => d * 3))).length, 1);
  assert.equal(run(at(Array(80).fill(14))).length, 1);
  assert.equal(run(at([4, 20, 54, 53, 40, 30, 63, 74, 75, 40, 60, 70, 50, 30, 20, 10, 5, 2, 1])).length, 1);
  assert.equal(run(at(flick).map(([t, x, y], i) => [t + (i > 12 ? 90 : 0), x, y])).length, 1, "a stutter in Chrome isn't a new swipe");
});
test("five quick flicks are five steps", () => {
  const e = []; let t = 0;
  for (let i = 0; i < 5; i++) { const f = at(flick.slice(0, 14), t); e.push(...f); t = f.at(-1)[0] + 60; }
  assert.equal(run(e).length, 5);
});
test("a nudge goes back; a slow drag past the middle steps once", () => {
  assert.equal(run(at([1, 3, 5, 6, 5, 3, 1])).length, 0);
  assert.equal(run(at(Array(45).fill(3))).length, 1);
});
test("works at 86 px wide", () => assert.equal(steps(real, 86).length, 11));
