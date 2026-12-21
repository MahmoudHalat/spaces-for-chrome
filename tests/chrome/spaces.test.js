import test from "node:test";
import assert from "node:assert/strict";
import { launch, ready, sample, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());

test("showing a space opens its group, goes to its last tab and folds the rest, quickly", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.run(`(async()=>{const x=(await chrome.tabs.query({})).find(t=>t.url.includes("three"));await chrome.tabs.update(x.id,{active:true})})()`); await h.idle(900);
  let s = await h.look();
  assert.deepEqual([s.space, s.expanded], ["Home", ["Home"]], "picking a tab in Chrome moves the helper to its space");
  const took = await h.run(`(async()=>{const t0=performance.now();app.carousel.go(0,false);for(;;){const [a]=await chrome.tabs.query({windowId:app.windowId,active:true});if(a.url.includes("alpha"))return performance.now()-t0;await new Promise(r=>setTimeout(r,5));if(performance.now()-t0>3000)return 9999}})()`);
  assert.ok(took < 250, `${Math.round(took)} ms`);
  await h.idle();
  s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.expanded], ["Work", "Work", ["Work"]]);
  await h.run(`app.carousel.go(1,false)`); await h.idle();
  assert.match((await h.look()).url, /three/, "back to the tab last used there");
  assert.deepEqual(chrome.errors, []);
});

test("an empty space gets one blank tab, taken away again if it wasn't used", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const before = (await h.look()).tabs;
  await h.run(`app.carousel.go(2,false)`); await h.idle(500);
  let s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.tabs], ["Play", "Play", before + 1]);
  await h.run(`app.carousel.go(0,false)`); await h.idle(500);
  s = await h.look();
  assert.deepEqual([s.space, s.tabs], ["Work", before]);
  await h.run(`app.carousel.go(2,false)`); await h.idle(500);
  await h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([x])=>chrome.tabs.update(x.id,{url:${JSON.stringify(sites.url("used"))}}))`); await h.idle(600);
  await h.run(`app.carousel.go(0,false)`); await h.idle(500);
  assert.equal((await h.look()).tabs, before + 1, "a used one stays");
});

test("renaming or recolouring a group in Chrome changes the space; an unusable name is put back", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const rename = (from, to) => h.run(`(async()=>{const [g]=await chrome.tabGroups.query({title:${JSON.stringify(from)}});await chrome.tabGroups.update(g.id,${JSON.stringify(to)})})()`);
  await rename("Work", { title: "Office", color: "red" }); await h.idle(400);
  assert.deepEqual(await h.run(`[app.space.name, app.space.color]`), ["Office", "red"]);
  for (const bad of ["home", "", "Claude", "✅Done"]) {
    await rename("Office", { title: bad }); await h.idle(500);
    const s = await h.look();
    assert.ok(s.groups.includes("Office") && s.spaces.includes("Office"), `${bad}: ${JSON.stringify(s.groups)}`);
  }
  assert.equal(await h.run(`chrome.storage.local.get("state").then(x=>x.state.spaces[0].name)`), "Office");
});

test("a new tab joins the current space; one closed or moved mid-action causes no error", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("new"))}}).then(()=>1)`); await h.idle(1100);
  let s = await h.look();
  assert.deepEqual([s.loose, s.activeIn, s.space], [0, "Work", "Work"]);
  await h.run(`(async()=>{const ts=await chrome.tabs.query({windowId:app.windowId});const w=ts.filter(t=>/one|two/.test(t.url));app.closeTabs(w);chrome.tabs.remove(w[0].id).catch(()=>{});app.goToTab(w[1],null);app.carousel.go(1,false);app.carousel.go(0,false);await chrome.windows.create({tabId:ts.find(t=>t.url.includes("three")).id})})()`);
  await h.idle(1200);
  s = await h.look();
  assert.equal(s.space, "Work");
  assert.deepEqual(chrome.errors, []);
});

test("spaces find their groups again after a restart, and Chrome never gets two for one space", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.run(`app.carousel.go(2,false)`); await h.idle(400);
  await h.run(`Promise.all([app.openPin({id:"x1",type:"link",title:"a",url:${JSON.stringify(sites.url("aa"))}},app.space),app.openPin({id:"x2",type:"link",title:"b",url:${JSON.stringify(sites.url("bb"))}},app.space),app.newTab()]).then(()=>1)`); await h.idle(500);
  let s = await h.look();
  assert.equal(s.groups.filter((g) => g === "Play").length, 1);
  await chrome.worker(`chrome.storage.session.remove(["tracked","pinTabs"]).then(()=>1)`);
  await h.run(`location.reload()`).catch(() => {});
  const again = await chrome.helper(); await again.idle();
  s = await again.look();
  assert.deepEqual([s.space, s.activeIn, s.loose], ["Play", "Play", 0]);
});

test("damaged saved data is kept aside, never overwritten", async (t) => {
  const chrome = await launch(); t.after(() => chrome.stop());
  const bad = { ...sample(sites), spaces: [{ id: "a", name: "A", icon: "🚀", color: "nope", pins: [] }] };
  await chrome.worker(`chrome.storage.local.set(${JSON.stringify({ state: bad })}).then(()=>1)`);
  const h = await chrome.openHelper(); await wait(200);
  assert.deepEqual(await h.run(`chrome.storage.local.get("damagedState").then(x=>x.damagedState)`), bad);
  assert.match(await h.run(`document.getElementById("notices").textContent`), /damaged/);
});
