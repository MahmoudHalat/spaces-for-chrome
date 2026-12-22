// Clean up: closes tabs that are open twice and puts idle ones to sleep, with one undo for both.
import test from "node:test";
import assert from "node:assert/strict";
import { ready, sample, startSites } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const undo = `(document.querySelector("#toast button"))`;
const DOC = "https://docs.google.com/document/d/x/edit";
/** How many tabs show a page, by the group they're in. */
const where = (h, part) => h.run(`(async()=>{const gs=await chrome.tabGroups.query({}),ts=(await chrome.tabs.query({})).filter(t=>(t.pendingUrl||t.url).includes(${JSON.stringify(part)}));return ts.map(t=>gs.find(g=>g.id===t.groupId)?.title??"none").sort()})()`);

test("closes duplicates in a space and between spaces, sleeps the rest, and one undo brings it all back", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha", "one", "one", "two"]], ["Home", "blue", ["maps", "two", "three"]], ["⌛Logs", "yellow", ["three", "one"]], ["Research", "purple", ["three"]]] }); t.after(() => chrome.stop());
  await h.idle(900);
  const before = await h.look();
  assert.match(await h.run(`document.getElementById("tidy").getAttribute("aria-label")`), /^Clean up: close 3 duplicate tabs, put \d idle tabs to sleep$/);
  await h.click("#tidy"); await h.idle(1200);
  let s = await h.look();
  assert.match(s.toast, /^Closed 3 duplicates, \d tabs asleep$/);
  assert.equal(s.tabs, before.tabs - 3);
  assert.deepEqual([s.space, s.url], [before.space, before.url], "the current tab doesn't change");
  assert.deepEqual(await where(h, "//one."), ["Work", "⌛Logs"], "Claude's tabs are never touched");
  assert.equal((await where(h, "//two.")).length, 1);
  assert.equal((await where(h, "//three.")).filter((g) => g !== "⌛Logs").length, 1);
  assert.equal(await h.run(`document.getElementById("tidy").textContent`), "");
  await h.click(undo); await h.idle(3000);
  s = await h.look();
  assert.equal(s.tabs, before.tabs);
  assert.deepEqual(await where(h, "//two."), ["Home", "Work"], "each back in its own space");
  assert.deepEqual(await where(h, "//one."), ["Work", "Work", "⌛Logs"]);
  assert.deepEqual(chrome.errors, []);
});

test("the same page in different Google accounts stays open in both", async (t) => {
  const state = sample(sites);
  state.spaces[1].google = 1;
  const { chrome, helper: h } = await ready(sites, { state }); t.after(() => chrome.stop());
  await h.run(`(async()=>{for(const [name,urls] of [["Work",${JSON.stringify([DOC, "https://mail.google.com/mail/u/0/"])}],["Home",${JSON.stringify([DOC, "https://mail.google.com/mail/u/1/"])}]]){const [g]=await chrome.tabGroups.query({title:name});for(const url of urls){const x=await chrome.tabs.create({windowId:app.windowId,url,active:false});await chrome.tabs.group({tabIds:x.id,groupId:g.id})}}})()`);
  await h.idle(1500);
  await h.run(`app.cleanUp()`); await h.idle(700);
  assert.deepEqual(await where(h, "docs.google"), ["Home", "Work"]);
  assert.deepEqual(await where(h, "mail.google"), ["Home", "Work"]);
  // Once both spaces use the same account, it's the same page twice.
  await h.run(`app.change(s=>({...s,spaces:s.spaces.map(x=>x.id==="work"?{...x,google:1}:x)}))`);
  await h.run(`app.cleanUp()`); await h.idle(700);
  assert.equal((await where(h, "docs.google")).length, 1);
  assert.equal((await where(h, "mail.google")).length, 2, "the addresses still say different accounts");
});

test("a pin whose tab was the duplicate stays pinned and opens again, and undo gives it its tab back", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha", "maps"]], ["Home", "blue", ["maps"]]] }); t.after(() => chrome.stop());
  await h.run(`app.carousel.go(1,false)`); await h.idle(700);
  await h.click(`([...document.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t").textContent==="Maps").querySelector(".go"))`); await h.idle(500);
  await h.run(`app.carousel.go(0,false)`); await h.idle(900);
  await h.click("#tidy"); await h.idle(900);
  assert.deepEqual(await where(h, "//maps."), ["Work"], "the ordinary tab stays, because the pin is still there to click");
  await h.click(undo); await h.idle(2000);
  assert.deepEqual(await where(h, "//maps."), ["Home", "Work"]);
  await h.run(`app.cleanUp()`); await h.idle(900);
  await h.run(`app.carousel.go(1,false)`); await h.idle(700);
  assert.ok((await h.look()).pins.some((p) => p.startsWith("Maps")), "still pinned in Home");
  await h.click(`([...document.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t").textContent==="Maps").querySelector(".go"))`); await h.idle(700);
  const s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.url], ["Home", "Home", sites.url("maps")]);
  assert.deepEqual(chrome.errors, []);
});
