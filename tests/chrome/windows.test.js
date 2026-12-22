import test from "node:test";
import assert from "node:assert/strict";
import { launch, ready, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const wins = (h) => h.run(`(async()=>{const m=await chrome.windows.get(app.windowId),o=await chrome.windows.getCurrent(),all=await chrome.windows.getAll();const f=app.windows.floating&&all.find(w=>w.type==="normal"&&w.id!==m.id);const b=w=>w&&{x:w.left,y:w.top,w:w.width,h:w.height,state:w.state};return {main:b(m),docked:b(o),floating:b(f)}})()`);
const inSheet = (label) => `([...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent===${JSON.stringify(label)}))`;

test("docked: beside Chrome, follows it, remembers his size and place", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  let w = await wins(h);
  assert.deepEqual([w.docked.x + w.docked.w, w.docked.y, w.docked.h], [w.main.x, w.main.y, w.main.h]);
  await h.run(`chrome.windows.update(app.windowId,{left:300,top:90}).then(()=>1)`); await wait(900);
  w = await wins(h);
  assert.deepEqual([w.docked.x, w.docked.y], [92, 90]);
  await h.run(`chrome.windows.getCurrent().then(o=>chrome.windows.update(o.id,{left:120,top:140,width:180,height:600})).then(()=>1)`); await wait(1000);
  await h.run(`chrome.windows.update(app.windowId,{left:340}).then(()=>1)`); await wait(900);
  w = await wins(h);
  assert.deepEqual([w.docked.x, w.docked.y, w.docked.w], [160, 140, 180]);
  await h.click("#gear"); await wait(500);
  assert.ok((await h.run(`innerWidth`)) >= 240, "widens for settings");
  await h.click(`([...view.doc.querySelectorAll("#sheet .choice button")].find(b=>b.textContent==="Right side"))`); await wait(700);
  w = await wins(h);
  assert.equal(w.docked.x, w.main.x + w.main.w);
  await h.key("Escape"); await wait(400);
  await chrome.worker(`self.dock((async()=>1)()&&0).catch(()=>{})`).catch(() => {});
  assert.deepEqual(chrome.errors, []);
});

test("docked: Chrome never covers Spaces; where they would overlap, Chrome's edge moves aside", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const apart = (w) => w.docked.x + w.docked.w <= w.main.x || w.main.x + w.main.w <= w.docked.x;
  await h.run(`chrome.windows.update(app.windowId,{left:0,top:40,width:1300}).then(()=>1)`); await wait(1400);
  let w = await wins(h);
  assert.ok(apart(w), `Chrome pushed against the screen's left edge makes room: ${JSON.stringify(w)}`);
  assert.equal(w.main.x, w.docked.x + w.docked.w, "side by side, touching");
  await h.run(`chrome.windows.update(app.windowId,{left:300,width:900}).then(()=>1)`); await wait(1000);
  w = await wins(h);
  assert.ok(apart(w) && w.docked.x + w.docked.w === w.main.x, `and keeps following from the new spot: ${JSON.stringify(w)}`);
  await h.run(`chrome.windows.getCurrent().then(o=>chrome.windows.update(o.id,{left:${w.main.x + 100}}))`); await wait(1600);
  w = await wins(h);
  assert.ok(apart(w), `dragged over Chrome, Chrome makes room when he lets go: ${JSON.stringify(w)}`);
  assert.deepEqual(chrome.errors, []);
});

test("floating: covers Chrome's list, follows it, comes back where it was", async (t) => {
  const { chrome, helper: h } = await ready(sites, { options: { place: "float" } }); t.after(() => chrome.stop());
  assert.match(await h.run(`view.doc.getElementById("notices").textContent`), /Float over Chrome/);
  await h.click(`(view.doc.querySelector(".notice .link"))`); await wait(1200);
  let w = await wins(h);
  assert.ok(w.floating, "floating");
  assert.ok(w.docked.state === "normal" && w.docked.x > w.main.x && w.docked.x + w.docked.w < w.main.x + w.main.w && w.docked.y > w.main.y && w.docked.y + w.docked.h < w.main.y + w.main.h, `the docked window waits behind Chrome's: ${JSON.stringify(w)}`);
  assert.deepEqual([w.floating.x, w.floating.y], [w.main.x, w.main.y + 44]);
  await h.run(`chrome.windows.update(app.windowId,{left:320,top:80}).then(()=>1)`); await wait(900);
  w = await wins(h);
  assert.deepEqual([w.floating.x, w.floating.y], [320, 124], "follows");
  let s = await h.look();
  assert.deepEqual([s.space, s.pins[0]], ["Work", "Alpha*"]);
  await h.run(`app.carousel.go(1)`); await h.idle(500);
  assert.equal((await h.look()).activeIn, "Home", "switching works from the floating window");
  await h.run(`view.doc.getElementById("gear").click()`); await wait(300);
  assert.equal(await h.run(`view.doc.querySelector('[aria-label=Place] [aria-pressed=true]').textContent`), "Floating");
  await h.run(`${inSheet("Docked").slice(1, -1)}.click()`); await wait(1200);
  w = await wins(h);
  assert.deepEqual([w.floating, w.docked.state], [false, "normal"]);
  assert.deepEqual((await h.look()).space, "Home");
  assert.equal(await h.run(`document.getElementById("notices").textContent.includes("Float")`), false, "Docked was his choice, so it stops offering");
  assert.deepEqual(chrome.errors, []);
});

test("another pop-out takes the slot: docked comes back and offers to float again, without fighting for it", async (t) => {
  const { chrome, helper: h } = await ready(sites, { options: { place: "float" } }); t.after(() => chrome.stop());
  await h.run(`app.windows.float()`); await wait(1000);
  const site = (await chrome.send("Target.getTargets", { filter: [{}] })).targetInfos.find((x) => x.type === "page" && x.url.includes("alpha"));
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId: site.targetId, flatten: true });
  const r = await chrome.send("Runtime.evaluate", { expression: `documentPictureInPicture.requestWindow({width:300,height:300}).then(()=>"open",e=>"no: "+e.message)`, awaitPromise: true, userGesture: true, returnByValue: true }, sessionId);
  await wait(1200);
  if (r.result.value !== "open") return t.skip(`a test site can't pop out here (${r.result.value})`);
  assert.equal(await h.run(`app.windows.floating`), false);
  assert.match(await h.run(`document.getElementById("notices").textContent`), /Float again/);
  assert.equal(await chrome.send("Runtime.evaluate", { expression: `!!documentPictureInPicture.window`, returnByValue: true }, sessionId).then((x) => x.result.value), true, "his pop-out is left alone");
  assert.ok((await h.look()).tabs > 0);
});

test("opening by itself at start, the toolbar icon, closing, and other windows", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const count = () => chrome.worker(`chrome.windows.getAll({windowTypes:["popup"]}).then(w=>w.length)`);
  const main = await h.run(`app.windowId`), tabs = (await h.look()).tabs;
  await chrome.worker(`self.dock(${main}).then(()=>1)`); await wait(300);
  assert.equal(await count(), 1, "the icon never makes a second one");
  await h.run(`app.windows.closeHelper()`).catch(() => {}); await wait(500);
  assert.equal(await count(), 0);
  assert.equal(await chrome.worker(`chrome.tabs.query({windowId:${main}}).then(t=>t.length)`), tabs, "closing it closes no tabs");
  await chrome.worker(`chrome.storage.local.set({options:{openAtStart:false}}).then(()=>self.openAtStart(0))`); await wait(300);
  assert.equal(await count(), 0, "unless turned off");
  await chrome.worker(`chrome.storage.local.set({options:{openAtStart:true}}).then(()=>self.openAtStart(0))`); await wait(700);
  assert.equal(await count(), 1);
  const other = await chrome.worker(`chrome.windows.create({url:${JSON.stringify(sites.url("other"))}}).then(w=>w.id)`); await wait(1200);
  assert.equal(await chrome.worker(`chrome.tabs.query({windowId:${other}}).then(t=>t[0].groupId)`), -1, "tabs in other windows are left alone");
  await chrome.worker(`chrome.windows.remove(${main}).then(()=>1)`); await wait(700);
  assert.equal(await count(), 0, "goes away with its Chrome window");
});

test("a saved place that's off screen is pulled back on", async (t) => {
  const chrome = await launch(); t.after(() => chrome.stop());
  await chrome.worker(`chrome.storage.local.set({placement:{docked:{dx:-4000,dy:-3000,width:208,dHeight:0}},options:{place:"dock"}}).then(()=>1)`);
  const h = await chrome.openHelper(); await wait(500);
  const w = await wins(h);
  assert.ok(w.docked.x >= 0 && w.docked.y >= 0, JSON.stringify(w.docked));
});
