// Coming back after a quit: interrupted halfway, alongside Chrome's own restore, and when it isn't wanted.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, ready, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const tabs = [["Work", "cyan", ["alpha", "one", "two"]], ["Home", "blue", ["maps", "three"]], ["🔔Travel", "red", ["c3"]], ["Research", "purple", ["r1", "r2"]]];
const total = 8;
const groups = (h) => h.run(`(async()=>{const ts=await chrome.tabs.query({}),gs=await chrome.tabGroups.query({});return Object.fromEntries(gs.map(g=>[g.title,ts.filter(t=>t.groupId===g.id).map(t=>new URL(t.pendingUrl||t.url).hostname.split(".")[0]).sort()]))})()`);
const notices = (h) => h.run(`document.getElementById("notices").textContent`);

test("quitting halfway through, the rest comes back the next time", async (t) => {
  const many = Array.from({ length: 30 }, (_, i) => `s${i}`), { chrome } = await ready(sites, { tabs: [["Work", "cyan", many]] });
  await wait(2800); await chrome.quit(); await wait(400);
  const two = await launch({ profile: chrome.profile }); t.after(() => two.stop());
  const k = await two.startup();
  await two.until("some to open", async () => (await k.run(`chrome.tabs.query({}).then(ts=>ts.length)`)) > 10);
  await two.crash(); await wait(400);
  const three = await launch({ profile: chrome.profile }); t.after(() => three.stop());
  const m = await three.startup();
  await three.until("the rest", async () => (await groups(m)).Work?.length === many.length && m.run(`document.getElementById("toast").textContent.startsWith("Reopened")`), 25_000);
  assert.deepEqual((await groups(m)).Work, [...many].sort());
});

test("if Chrome restores its own tabs, none are doubled, in any window", async (t) => {
  const { chrome } = await ready(sites, { tabs });
  await chrome.worker(`chrome.windows.create({url:${JSON.stringify(sites.url("elsewhere"))},focused:false}).then(()=>1)`);
  await wait(2800); await chrome.quit(); await wait(400);
  const two = await launch({ profile: chrome.profile, restore: true }); t.after(() => two.stop());
  await two.startup(); await wait(4500);
  const urls = await two.worker(`chrome.tabs.query({}).then(ts=>ts.map(t=>t.pendingUrl||t.url).filter(u=>u.startsWith("http")).sort())`);
  assert.equal(new Set(urls).size, urls.length, urls.join("\n"));
  assert.ok(urls.length >= total);
});

test("pages you closed yourself stay closed, and it can be turned off", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs });
  await h.run(`(async()=>{await chrome.tabs.create({windowId:app.windowId,url:"about:blank"});await app.closeTabs(app.browser.tabs.filter(t=>/^http/.test(t.url)))})()`);
  await wait(2800); await chrome.quit(); await wait(400);
  const two = await launch({ profile: chrome.profile }); t.after(() => two.stop());
  let k = await two.startup(); await wait(3000);
  assert.deepEqual(await groups(k), {});
  assert.doesNotMatch(await notices(k), /last time/);
  await k.run(`document.getElementById("gear").click()`);
  await k.run(`[...document.querySelectorAll("#sheet button")].find(b=>b.textContent==="Reopen earlier tabs").click()`); await wait(400);
  assert.match(await k.run(`document.getElementById("sheet").textContent`), /tabs?/, "but can still be reopened from settings");
  // Turned off, they're only offered.
  await k.run(`app.setOptions({bringBack:false})`);
  await k.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("later"))}}).then(()=>1)`); await wait(2800);
  await two.quit(); await wait(400);
  const three = await launch({ profile: chrome.profile }); t.after(() => three.stop());
  k = await three.startup(); await wait(2500);
  assert.match(await notices(k), /1 tab from last time/);
  assert.equal(await k.run(`chrome.tabs.query({}).then(ts=>ts.filter(t=>t.url.includes("later")).length)`), 0);
});
