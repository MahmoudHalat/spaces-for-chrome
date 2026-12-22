// After a quit, a crash or a closed window, everything comes back by itself, as it did in Arc.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, ready, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const tabs = [["Work", "cyan", ["alpha", "one", "two"]], ["Home", "blue", ["maps", "three"]], ["🔔Travel", "red", ["c3"]], ["Research", "purple", ["r1", "r2"]]];
const total = 8;
const groups = (h) => h.run(`(async()=>{const ts=await chrome.tabs.query({}),gs=await chrome.tabGroups.query({});return Object.fromEntries(gs.map(g=>[g.title,ts.filter(t=>t.groupId===g.id).map(t=>new URL(t.pendingUrl||t.url).hostname.split(".")[0]).sort()]))})()`);
const everything = Object.fromEntries(tabs.map(([name, , list]) => [name, [...list].sort()]));
const notices = (h) => h.run(`document.getElementById("notices").textContent`);
const back = (chrome, h, n = total) => chrome.until(`${n} tabs to come back`, () => h.run(`document.getElementById("toast").textContent.includes("Reopened ${n} tab")`), 25_000);
/** Shows a page, then waits until it's recorded and written to disk. */
const leaveOn = async (h, site) => { await h.run(`chrome.tabs.query({}).then(ts=>chrome.tabs.update(ts.find(t=>t.url.includes("//${site}.")).id,{active:true})).then(()=>1)`); await wait(2800); };

for (const how of ["quit", "crash"]) {
  test(`after a ${how}, every tab comes back by itself, on the page you left`, async (t) => {
    const { chrome, helper: h } = await ready(sites, { tabs });
    await leaveOn(h, "three");
    await chrome[how](); await wait(400);
    const two = await launch({ profile: chrome.profile }); t.after(() => two.stop());
    const k = await two.startup(); await back(two, k); await k.idle(700);
    assert.deepEqual(await groups(k), everything);
    const s = await k.look();
    assert.deepEqual([s.url, s.space, s.activeIn], [sites.url("three"), "Home", "Home"]);
    assert.equal(s.tabs, total, "the blank tab is gone");
    assert.equal(s.asleep, total - 1);
    assert.doesNotMatch(await notices(k), /last time/);
    assert.deepEqual(two.errors, []);
    // And again the next day: nothing is lost or doubled.
    await wait(2600); await two.quit(); await wait(400);
    const three = await launch({ profile: chrome.profile }); t.after(() => three.stop());
    const m = await three.startup(); await back(three, m); await m.idle(500);
    assert.deepEqual(await groups(m), everything);
  });
}

test("close the window, open a new one: everything comes back", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs }); t.after(() => chrome.stop());
  await leaveOn(h, "one");
  await chrome.worker(`(async()=>{for(const w of await chrome.windows.getAll({windowTypes:["normal"]}))await chrome.windows.remove(w.id)})()`); await wait(1200);
  await chrome.worker(`chrome.windows.create({}).then(()=>1)`);
  const k = await chrome.helper(); await back(chrome, k); await k.idle(700);
  assert.deepEqual(await groups(k), everything);
  assert.equal((await k.look()).url, sites.url("one"));
});
