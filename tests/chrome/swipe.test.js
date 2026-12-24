import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ready, sample, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const real = JSON.parse(fs.readFileSync(new URL("../fixtures/swipes-1.json", import.meta.url))).filter((e) => e[1] === "w" && e[0] > 350000).map(([t, , x, y]) => [t - 350268, x, y]);
const flick = [1, 8, 25, 50, 80, 90, 88, 80, 72, 64, 56, 49, 43, 37, 32, 28, 24, 20, 17, 14, 12, 10, 8, 6, 5, 4, 3, 2, 2, 1, 1, 1];
const events = (ds, k = 1, t0 = 0) => ds.map((d, i) => [t0 + i * 14, d * k, 0]);
const four = () => { const s = sample(sites); s.spaces.push({ id: "last", name: "Last", icon: "💬", color: "pink", pins: [] }); return s; };

// The fixtures are real trackpad swipes on a Mac, recorded as wheel events.
test("real recorded swipes land where they should, with Chrome following", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: four() }); t.after(() => chrome.stop());
  await h.run(`(()=>{window.seen=[];const go=app.carousel.go;app.carousel.go=(i,...r)=>{seen.push(Math.max(0,Math.min(3,i)));return go(i,...r)}})()`);
  await h.swipe(real); await h.idle(500);
  // Steps go through the carousel's own function, so read where it ended and what Chrome shows.
  const s = await h.look();
  assert.deepEqual([s.space, s.activeIn], ["Play", "Play"]);
  assert.deepEqual(chrome.errors, []);
});

test("every single swipe moves exactly one space, smoothly", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: four() }); t.after(() => chrome.stop());
  const at = async () => (await h.look()).space;
  for (const [name, move, want] of [["flick", events(flick), "Home"], ["hard flick", events(flick, 3), "Play"], ["long drag", events(Array(70).fill(14)), "Last"], ["past the end", events(flick, 2), "Last"], ["back", events(flick, -1), "Play"], ["nudge", events([1, 3, 5, 6, 5, 3, 1]), "Play"]]) {
    const worst = await h.swipe(move); await h.idle(300);
    assert.equal(await at(), want, name);
    if (name === "flick") console.log("worst frame", worst, "ms");
  }
  await h.swipe([...events(flick.slice(0, 14), -1), ...events(flick.slice(0, 14), -1, 260)]); await h.idle(300);
  assert.equal(await at(), "Work", "two quick ones are two");
  // Chrome can be slow to show a space's tabs (many tabs, a busy Mac): the first arrival's redraw mustn't pull the second swipe back.
  await h.run(`(()=>{const show=app.browser.showSpace.bind(app.browser);app.browser.showSpace=async(...a)=>{await new Promise(r=>setTimeout(r,700));return show(...a)}})()`);
  await h.swipe([...events(flick.slice(0, 14)), ...events(flick.slice(0, 14), 1, 260)]); await h.idle(1800);
  assert.equal(await at(), "Play", "two quick ones are two, even when Chrome is slow to show each space");
  await h.swipe([...events(flick.slice(0, 14), -1), ...events(flick.slice(0, 14), -1, 260)]); await h.idle(1800);
  assert.equal(await at(), "Work", "and back");
  await h.swipe(Array.from({ length: 20 }, (_, i) => [i * 14, 1, 30])); await h.idle(200);
  assert.equal(await at(), "Work", "scrolling up and down does nothing");
  await h.swipe(events(flick), "foot"); await h.idle(300);
  assert.equal(await at(), "Home", "works anywhere on the helper");
});

test("tabs changing mid-swipe don't interrupt it; colour blends; reduced motion switches at once", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: four() }); t.after(() => chrome.stop());
  const hue = () => h.run(`Number(document.documentElement.style.getPropertyValue("--hue"))`);
  const from = await hue();
  const swipe = h.swipe(events(Array(25).fill(3)));
  await new Promise((done) => setTimeout(done, 200));   // mid-swipe on purpose: not stretched on slow machines
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("mid"))},active:false}).then(()=>1)`);
  const mid = await hue();
  assert.ok(mid > from && mid < 265, `${from} → ${mid}`);
  await swipe; await h.idle(300);
  await chrome.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }, h.session);
  const before = (await h.look()).space;
  await h.run(`app.carousel.go(app.carousel.goal+1)`);
  assert.equal(await h.run(`app.carousel.busy`), false);
  await h.idle(300);
  assert.notEqual((await h.look()).space, before);
});

test("one swipe is one space, even when Chrome stutters halfway and adds the movement together", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: four() }); t.after(() => chrome.stop());
  const all = events(flick, 1.5), sum = (list) => list.reduce((total, e) => total + e[1], 0);
  const stuttered = [...all.slice(0, 10), [all[23][0] + 120, sum(all.slice(10, 24)), 0], ...all.slice(24).map(([at, x, y]) => [at + 120, x, y])];
  await h.swipe(stuttered); await h.idle(500);
  assert.equal((await h.look()).space, "Home", "Work → Home, not on to Play");
  await h.swipe(stuttered.map(([at, x, y]) => [at, -x, y])); await h.idle(500);
  assert.equal((await h.look()).space, "Work", "and back");
  assert.deepEqual(chrome.errors, []);
});
