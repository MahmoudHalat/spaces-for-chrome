import test from "node:test";
import assert from "node:assert/strict";
import { ready, startSites } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const rowNamed = (n) => `([...view.doc.querySelectorAll(".page")[app.state.spaces.indexOf(app.space)].querySelectorAll(".row")].find(r=>r.querySelector(".t").textContent===${JSON.stringify(n)}))`;
const go = (n) => `(${rowNamed(n)}.querySelector(".go"))`;
const x = (n, label) => `([...${rowNamed(n)}.querySelectorAll(".x")].find(b=>b.getAttribute("aria-label").startsWith(${JSON.stringify(label)})))`;
const undo = `(view.doc.querySelector("#toast button"))`;

test("pinning, unpinning and choosing pins", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const start = await h.look();
  await h.click(go("one")); await h.idle(400);
  await h.click(x("one", "Pin")); await h.idle();
  let s = await h.look();
  assert.ok(s.pins.includes("one*") && !s.open.some((n) => n.startsWith("one")), "moves up to the pins, still open and current");
  assert.equal(s.tabs, start.tabs);

  await h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([t])=>chrome.tabs.update(t.id,{url:${JSON.stringify(sites.url("elsewhere", "Far away"))}}))`); await h.idle(700);
  s = await h.look();
  assert.ok(s.pins.includes("one*") && !s.open.some((n) => /Far/.test(n)), "after browsing on, it is still that pin's tab");
  await h.click(go("two")); await h.idle(300); await h.click(go("one")); await h.idle(300);
  s = await h.look();
  assert.ok(s.url.includes("elsewhere") && s.tabs === start.tabs, "choosing it goes to the same tab, not a copy");

  await h.click(x("one", "Close")); await h.idle(400);
  s = await h.look();
  assert.deepEqual([s.pins.includes("one-"), s.tabs, s.space, s.activeIn], [true, start.tabs - 1, "Work", "Work"], "closing keeps the pin and the space");
  const p = await h.at(go("one"));
  for (let i = 0; i < 2; i++) { await h.mouse("mousePressed", p.x, p.y, { button: "left", clickCount: 1 }); await h.mouse("mouseReleased", p.x, p.y, { button: "left", clickCount: 1 }); }
  await h.idle(700);
  s = await h.look();
  assert.deepEqual([s.tabs, s.activeIn, s.url], [start.tabs, "Work", sites.url("one")], "a double click opens one tab, at the pinned page");

  await h.click(x("one", "Unpin")); await h.idle();
  s = await h.look();
  assert.ok(!s.pins.some((n) => n.startsWith("one")) && s.open.includes("one*") && s.tabs === start.tabs, "unpinning leaves the tab open");
  await h.click(undo); await h.idle();
  assert.ok((await h.look()).pins.includes("one*"), "undo puts it back");
  await h.run(`app.pin(app.browser.tabs.find(t=>t.url.includes("alpha")), app.space)`); await h.idle();
  assert.match((await h.look()).toast, /Already pinned/);
  assert.deepEqual(chrome.errors, []);
});

test("a page pinned in two spaces has a tab in each, and so does a favourite", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha"]], ["Home", "blue", ["delta", "mail"]]] }); t.after(() => chrome.stop());
  await h.click(go("Docs")); await h.idle(500);
  assert.ok((await h.look()).pins.includes("Delta-"), "open only in Home, so not shown as open here");
  await h.click(go("Delta")); await h.idle(600);
  let s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.tabs], ["Work", "Work", 4]);
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(600);
  s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.tabs, s.favs[0]], ["Work", "Work", 5, "Mail*"], "opens its own tab here");
  await h.run(`app.carousel.go(1,false)`); await h.idle(400);
  assert.ok((await h.look()).open.some((n) => n.startsWith("mail")), "Home kept its own mail tab");
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(500);
  s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.tabs], ["Home", "Home", 5], "Home's favourite uses Home's own mail tab");
  assert.equal(await h.run(`chrome.tabs.query({}).then(async ts=>{const [g]=await chrome.tabGroups.query({title:"Work"});return ts.filter(t=>t.groupId===g.id&&t.url.includes("mail")).length})`), 1, "Work keeps its own");
});

test("sleeping pins wake without a copy, and closing a space's only tab stays in that space", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha", "one"]], ["Home", "blue", ["maps"]]] }); t.after(() => chrome.stop());
  await h.click(go("one")); await h.idle(300);
  await h.run(`chrome.tabs.query({}).then(ts=>chrome.tabs.discard(ts.find(t=>t.url.includes("alpha")).id)).then(()=>1)`); await h.idle(500);
  let s = await h.look();
  assert.ok(s.pins.includes("Alpha-"));
  await h.click(go("Alpha")); await h.idle(700);
  s = await h.look();
  assert.deepEqual([s.tabs, s.url], [3, sites.url("alpha")]);
  await h.run(`app.carousel.go(1,false)`); await h.idle(300);
  await h.click(x("Maps", "Close")); await h.idle(600);
  s = await h.look();
  assert.deepEqual([s.space, s.activeIn], ["Home", "Home"]);
  await h.click(undo); await h.idle(800);
  assert.ok((await h.look()).pins.some((n) => n === "Maps"), "undo opens it again as that pin");
});

test("folders: the open tab stays visible in a closed one, and the highlight lands on it", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.click(go("Beta")); await h.idle(600);
  await h.click(go("Clients")); await h.idle(700);
  let s = await h.look();
  assert.ok(s.pins.includes("Beta*") && !s.pins.some((n) => n.startsWith("Gamma")));
  const off = () => h.run(`(()=>{const p=view.doc.querySelectorAll(".page")[0],a=p.querySelector(".pill:not(.soft):not(.marker)").getBoundingClientRect(),b=p.querySelector(".row.on").getBoundingClientRect();return Math.abs(a.top-b.top)+Math.abs(a.height-b.height)})()`);
  await h.idle(400);
  assert.ok((await off()) < 1.5, String(await off()));
  await h.click(go("Clients")); await h.idle(700);
  assert.ok((await off()) < 1.5);
  s = await h.look();
  assert.ok(s.pins.some((n) => n.startsWith("Gamma")));
  assert.equal(await h.run(`chrome.storage.local.get("state").then(x=>x.state.spaces[0].pins[1].open)`), true, "remembered");
});

test("after a restart, a pin's tab is known by where it last was", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([t])=>chrome.tabs.update(t.id,{url:${JSON.stringify(sites.url("alpha", "deep/page"))}}))`); await h.idle(300);
  await h.click(go("Alpha")); await h.idle(500);
  const n = (await h.look()).tabs;
  await chrome.worker(`chrome.storage.session.remove(["tracked","pinTabs"]).then(()=>1)`);
  await h.run(`location.reload()`).catch(() => {});
  const again = await chrome.helper(); await again.idle();
  const s = await again.look();
  assert.ok(s.pins.includes("Alpha*"), JSON.stringify(s.pins)); assert.equal(s.tabs, n);
});
