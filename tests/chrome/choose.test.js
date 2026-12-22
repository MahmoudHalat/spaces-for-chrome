import test from "node:test";
import assert from "node:assert/strict";
import { ready, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const page = `view.doc.querySelectorAll(".page")[app.state.spaces.indexOf(app.space)]`;
const rowNamed = (n) => `([...${page}.querySelectorAll(".row")].find(r=>r.querySelector(".t").textContent===${JSON.stringify(n)}))`;
const go = (n) => `(${rowNamed(n)}.querySelector(".go"))`;
const bar = (label) => `([...view.doc.querySelectorAll("#picked button")].find(b=>b.getAttribute("aria-label")===${JSON.stringify(label)}))`;
const CMD = 4, SHIFT = 8;
async function click(h, selector, modifiers = 0) {
  const p = await h.at(selector);
  await h.mouse("mouseMoved", p.x, p.y);
  await h.mouse("mousePressed", p.x, p.y, { button: "left", clickCount: 1, modifiers });
  await h.mouse("mouseReleased", p.x, p.y, { button: "left", clickCount: 1, modifiers });
}

test("choose several pins with ⌘ and Shift, and make them open tabs in one go", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const before = await h.look();
  await click(h, go("Beta"), CMD);
  await h.run(`app.carousel.go(app.state.spaces.indexOf(app.space), false)`); await h.idle(150);
  await click(h, go("Gamma"), CMD); await h.idle(200);
  assert.equal(await h.run(`view.doc.querySelector("#picked .count").textContent`), "2 chosen", "the carousel settling where it was keeps the choice");
  assert.deepEqual((await h.look()).url, before.url, "choosing doesn't open anything");
  await click(h, go("Beta"), CMD); await click(h, go("Alpha"), CMD); await click(h, go("Docs"), SHIFT); await h.idle(200);
  assert.equal(await h.run(`view.doc.querySelector("#picked .count").textContent`), "5 chosen", "Shift takes everything from the last one chosen, the folder too");
  await click(h, go("Clients"), SHIFT); await h.idle(100);
  assert.equal(await h.run(`view.doc.querySelector("#picked .count").textContent`), "2 chosen", "a second Shift-click keeps the same starting point, as in Finder");
  await click(h, go("Docs"), SHIFT); await h.idle(100);
  await h.click(bar("Make open tabs")); await h.idle(900);
  let s = await h.look();
  assert.deepEqual(await h.run(`app.space.pins.map(p=>p.title)`), [], "a chosen folder takes its pins along");
  for (const name of ["alpha", "gamma", "delta"]) assert.ok(s.open.some((n) => n.startsWith(name)), `${name} is an open tab`);
  assert.equal(s.tabs, before.tabs + 3, "pins that weren't open are opened, the open one isn't doubled");
  assert.equal(await h.run(`view.doc.getElementById("picked").hidden`), true);
  await h.click(`(view.doc.querySelector("#toast button"))`); await h.idle(400);
  assert.deepEqual(await h.run(`app.space.pins.map(p=>p.title)`), ["Alpha", "Clients", "Docs"], "one undo puts them all back");
  await click(h, go("one"), CMD); await click(h, go("two"), CMD); await h.key("Escape");
  assert.equal(await h.run(`view.doc.getElementById("picked").hidden`), true, "Esc clears the choice");
  assert.deepEqual(chrome.errors, []);
});

test("a redraw between pressing and letting go doesn't lose the click", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  // Pages update in the background all the time, and each update redraws the list.
  async function clickThroughRedraw(selector, modifiers = 0) {
    const p = await h.at(selector);
    await h.mouse("mouseMoved", p.x, p.y);
    await h.mouse("mousePressed", p.x, p.y, { button: "left", clickCount: 1, modifiers });
    await h.run(`app.draw()`);
    await h.mouse("mouseReleased", p.x, p.y, { button: "left", clickCount: 1, modifiers });
    await h.idle(300);
  }
  await clickThroughRedraw(go("Gamma"), CMD);
  assert.equal(await h.run(`view.doc.querySelector("#picked .count")?.textContent`), "1 chosen", "a row");
  await clickThroughRedraw(bar("Make open tabs"));
  assert.ok(!(await h.run(`app.space.pins.map(p=>p.title)`)).includes("Gamma"), "a button in the chosen bar");
  await clickThroughRedraw(go("two"));
  assert.match((await h.look()).url, /\/two/, "an open tab");
  assert.deepEqual(chrome.errors, []);
});

test("dragging several chosen rows moves them all; tabs can be chosen, pinned and moved too", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await click(h, go("Beta"), CMD); await click(h, go("Gamma"), CMD);
  await h.drag(rowNamed("Beta"), rowNamed("two"), { part: 0.6 }); await h.idle(900);
  let s = await h.look();
  assert.ok(s.open.some((n) => n.startsWith("beta")) && s.open.some((n) => n.startsWith("gamma")), JSON.stringify(s.open));
  await click(h, go("one"), CMD); await click(h, go("two"), CMD); await h.idle(100);
  await h.click(bar("Move to another space")); await h.click(`([...view.doc.querySelectorAll("#menu button")].find(b=>b.textContent.includes("Home")))`); await h.idle(800);
  s = await h.look();
  assert.deepEqual([s.space, s.open.some((n) => /^(one|two)/.test(n))], ["Work", false], "moved to Home without following them");
  assert.equal(await h.run(`chrome.tabs.query({}).then(async ts=>{const [g]=await chrome.tabGroups.query({title:"Home"});return ts.filter(t=>t.groupId===g.id&&/one|two/.test(t.url)).length})`), 2);
});

test("the floating window docks when its Chrome window is minimised, and goes when it closes", async (t) => {
  const { chrome, helper: h } = await ready(sites, { options: { place: "float" } }); t.after(() => chrome.stop());
  await h.run(`app.windows.float()`); await wait(1200);
  assert.equal(await h.run(`app.windows.floating`), true);
  await h.run(`chrome.windows.update(app.windowId,{state:"minimized"}).then(()=>1)`); await wait(1200);
  assert.equal(await h.run(`app.windows.floating`), false, "minimised: no floating window over other apps");
  await h.run(`chrome.windows.update(app.windowId,{state:"normal"}).then(()=>1)`); await wait(500);
  await h.run(`app.windows.float()`); await wait(1200);
  const count = () => chrome.worker(`chrome.windows.getAll().then(w=>w.filter(x=>x.type!=="normal"||x.tabs===undefined).length+":"+w.length)`);
  await chrome.worker(`chrome.windows.getAll({windowTypes:["normal"]}).then(async ws=>{await chrome.windows.create({url:"about:blank"});await chrome.windows.remove(ws[0].id)})`); await wait(1200);
  const left = await chrome.worker(`chrome.windows.getAll({populate:true}).then(ws=>ws.filter(w=>w.tabs.some(t=>t.url.includes("helper.html"))||w.tabs.length===0||w.tabs.some(t=>t.url.startsWith("chrome-extension"))).length)`);
  assert.equal(left, 0, "nothing of the helper is left floating");
});

test("loading icons visits each missing site once, out of sight, and leaves no trace in the tabs", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha"]]] }); t.after(() => chrome.stop());
  await h.run(`chrome.storage.local.set({iconPages:{}}).then(()=>{app.iconPages=new Map()})`);
  const missing = await h.run(`app.iconsMissing().length`), before = await h.look();
  assert.equal(missing, 7, "one visit per site, not per link");
  await h.click("#gear"); await h.click(`([...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent==="Load missing site icons"))`); await wait(200);
  assert.match(await h.run(`view.doc.getElementById("sheet").textContent`), /downloads nothing.*history/s);
  await h.click(`([...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent==="Load icons"))`);
  await chrome.until("the icons", () => h.run(`/Loaded icons/.test(view.doc.getElementById("toast").textContent)`), 40_000);
  const s = await h.look();
  assert.deepEqual([s.tabs, s.groups], [before.tabs, before.groups], "nothing new in his window");
  assert.equal(await chrome.worker(`chrome.windows.getAll().then(w=>w.length)`), 2, "the icon window is gone");
  assert.ok(await h.run(`app.iconPages.size`) >= 6, String(await h.run(`app.iconPages.size`)));
  await wait(1500);
  assert.equal(await chrome.worker(`chrome.storage.local.get("sessions").then(x=>JSON.stringify(x.sessions??[]).includes("gamma"))`), false, "those visits aren't recorded as tabs to reopen");
  assert.deepEqual(chrome.errors, []);
});

test("Shift-click from the current tab, Shift-drag across rows, and icons for every page of a site", async (t) => {
  const state = (await import("./driver.js")).sample(sites);
  state.spaces[0].pins.push({ id: "p-deep", type: "link", title: "Alpha deep page", url: sites.url("alpha", "deep/page") });
  const { chrome, helper: h } = await ready(sites, { state }); t.after(() => chrome.stop());
  await click(h, go("Docs"), SHIFT); await h.idle(150);
  assert.equal(await h.run(`view.doc.querySelector("#picked .count").textContent`), "5 chosen", "from Alpha, the current tab, to Docs");
  await h.key("Escape");
  const a = await h.at(go("Beta")), b = await h.at(go("one"));
  await h.mouse("mouseMoved", a.x, a.y); await h.mouse("mousePressed", a.x, a.y, { button: "left", clickCount: 1, modifiers: SHIFT });
  for (let i = 1; i <= 8; i++) { await h.mouse("mouseMoved", a.x, a.y + ((b.y - a.y) * i) / 8, { button: "left", buttons: 1, modifiers: SHIFT }); await wait(20); }
  await h.mouse("mouseReleased", b.x, b.y, { button: "left", clickCount: 1, modifiers: SHIFT }); await h.idle(150);
  assert.deepEqual(await h.run(`[...view.doc.querySelectorAll(".row.picked .t")].map(e=>e.textContent)`), ["Beta", "Gamma", "Docs", "Alpha deep page", "one"], "Shift-drag takes every row it crosses");
  assert.deepEqual(chrome.errors, []);
  await h.key("Escape");
  await h.run(`chrome.storage.local.set({iconPages:{}}).then(()=>{app.iconPages=new Map()})`);
  await h.run(`app.loadIcons(),1`); await chrome.until("icons", () => h.run(`/Loaded icons/.test(view.doc.getElementById("toast").textContent)`), 40_000); await h.idle(300);
  assert.equal(await h.run(`[...view.doc.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t").textContent==="Alpha deep page").querySelector(".ic img")?.src.includes(encodeURIComponent(${JSON.stringify(sites.url("alpha"))}))`), true, "a pin on another page of a site uses the page where the icon was seen");
});
