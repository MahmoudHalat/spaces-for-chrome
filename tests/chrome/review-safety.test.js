// Ways a reviewer found to lose tabs or pins. Each happened once; none should again.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { launch, ready, sample, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const page = `view.doc.querySelectorAll(".page")[app.state.spaces.indexOf(app.space)]`;
const notices = (h) => h.run(`view.doc.getElementById("notices").textContent`);
const reopen = `([...view.doc.querySelectorAll(".notice button")].find(b=>b.textContent==="Reopen"))`;
const urls = (h) => h.run(`chrome.tabs.query({windowId:app.windowId}).then(ts=>ts.map(t=>t.pendingUrl||t.url))`);

test("a tab that hasn't connected yet is never put to sleep, so its address survives", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha", "one"]]] }); t.after(() => chrome.stop());
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("hang1"))},active:false}).then(()=>1)`); await h.idle(900);
  await h.run(`app.sleepIdle()`); await wait(500);
  assert.ok((await urls(h)).includes(sites.url("hang1")));
  h.run(`app.reopenTabs([{title:"Work",color:"cyan",tabs:[{url:${JSON.stringify(sites.url("hang2"))}},{url:${JSON.stringify(sites.url("two"))}}]}]).then(()=>1)`).catch(() => {});
  await chrome.until("reopening", () => h.run(`/Reopened 2/.test(view.doc.getElementById("toast").textContent)`), 20_000);
  assert.ok((await urls(h)).includes(sites.url("hang2")));
});

test("a page that keeps changing its title doesn't stop tabs being recorded", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["flash"]]] }); t.after(() => chrome.stop());
  await wait(800);
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("during"))},active:false}).then(()=>1)`); await wait(2600);
  assert.ok(await chrome.worker(`chrome.storage.local.get("sessions").then(x=>JSON.stringify(x.sessions[0]).includes("during"))`));
});

// Three Chrome starts in one test: about 40 seconds on GitHub's machines, so it gets more than the usual 45.
test("an interrupted reopening, or an ignored offer, is offered again", { timeout: 120_000 }, async (t) => {
  const names = Array.from({ length: 12 }, (_, i) => `s${i}`), { chrome } = await ready(sites, { tabs: [["Work", "cyan", names]] }); t.after(() => chrome.stop());
  await wait(2400); await chrome.crash(); await wait(300);
  const two = await launch({ profile: chrome.profile }); t.after(() => two.stop()); let k = await two.openHelper(); await k.idle(300);
  assert.match(await notices(k), /12 tabs/);
  await k.click(reopen); await two.until("some to open", async () => (await urls(k)).length >= 5);
  await k.run(`app.windows.closeHelper()`).catch(() => {}); await wait(600);
  k = await two.openHelper(); await k.idle(500);
  const left = Number((await notices(k)).match(/(\d+) tabs? from last time/)?.[1]);
  assert.ok(left > 0 && left < 12, `${left} left`);
  // Ignore it, open one page, quit: the next start still offers all of them.
  await wait(1500); await two.crash(); await wait(300);
  const three = await launch({ profile: chrome.profile }); t.after(() => three.stop());
  k = await three.openHelper(); await k.idle(500);
  assert.match(await notices(k), /12 tabs from last time/);
  await k.click(`(${reopen}.parentElement.lastElementChild)`); await k.idle(300);
  assert.doesNotMatch(await notices(k), /last time/);
  await k.run(`view.doc.getElementById("gear").click()`); await k.run(`[...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent==="Reopen earlier tabs").click()`); await wait(400);
  assert.match(await k.run(`view.doc.getElementById("sheet").textContent`), /12 tabs/, "and still in settings after dismissing");
});

test("folding a folder and then deleting its space works; files are kept, not lost", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const file = path.join(chrome.profile, "note.html"); fs.writeFileSync(file, "<title>Note</title>");
  await h.run(`(async()=>{const x=await chrome.tabs.create({windowId:app.windowId,url:"file://${file}",active:false});await app.browser.put([x.id],app.space)})()`); await h.idle(300);
  await h.click(`([...${page}.querySelectorAll(".folder-row .go")][0])`);
  await h.click(`(${page}.querySelector(".more"))`); await h.click(`([...view.doc.querySelectorAll("#menu button")].find(b=>b.textContent==="Delete space"))`); await wait(200);
  const text = await h.run(`view.doc.getElementById("sheet").textContent`);
  assert.match(text, /4 pinned links and 3 open tabs/); assert.match(text, /1 tab that can't be reopened/);
  await h.click(`([...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent==="Delete"))`); await h.idle(900);
  const s = await h.look();
  assert.deepEqual([s.spaces, s.space, s.activeIn], [["Home", "Play"], "Home", "Home"]);
  assert.ok((await urls(h)).some((u) => u.startsWith("file:")));
  assert.deepEqual(chrome.errors, []);
});

test("opening twice at once makes one helper, and odd ids or a full disk break nothing", async (t) => {
  const chrome = await launch(); t.after(() => chrome.stop());
  const state = sample(sites); state.spaces[0].id = "constructor"; state.currentId = "constructor"; state.spaces[1].id = "__proto__";
  await chrome.worker(`chrome.storage.local.set(${JSON.stringify({ options: { place: "dock" }, adoptAsked: true, state })}).then(()=>1)`);
  await chrome.worker(`(async()=>{const w=(await chrome.windows.getAll({windowTypes:["normal"]}))[0];await Promise.all([self.dock(w.id),self.dock(w.id),self.dock(w.id)])})()`);
  const h = await chrome.helper(); await h.idle(300);
  assert.equal(await chrome.worker(`chrome.windows.getAll({windowTypes:["popup"]}).then(w=>w.length)`), 1);
  await h.run(`app.carousel.go(1,false)`); await h.idle(400); await h.run(`app.carousel.go(0,false)`); await h.idle(400);
  assert.deepEqual([(await h.look()).space, chrome.errors], ["Work", []]);
  await h.run(`chrome.storage.local.set({sessions:"x".repeat(10_400_000)}).then(()=>1)`);
  await h.run(`app.change(s=>({...s,favourites:[...s.favourites,{id:"big",type:"link",title:"${"t".repeat(50)}",url:${JSON.stringify(sites.url("big", "p".repeat(7000)))}}]}))`); await wait(500);
  for (let i = 0; i < 12; i++) await h.run(`app.change(s=>({...s,favourites:[...s.favourites,{id:"b${i}",type:"link",title:"b",url:${JSON.stringify(sites.url(`b${i}`, "p".repeat(7500)))}}]}))`);
  await wait(500);
  assert.equal(await h.run(`chrome.storage.local.get("state").then(x=>x.state.favourites.length)`), 15, "pins win over old records when space runs out");
});
