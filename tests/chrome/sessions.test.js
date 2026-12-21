import test from "node:test";
import assert from "node:assert/strict";
import { launch, ready, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const tabs = [["Work", "cyan", ["alpha", "one", "two"]], ["Home", "blue", ["maps", "three"]], ["🔔Travel", "red", ["c3"]], ["Research", "purple", ["r1", "r2"]]];

for (const how of ["quit", "crash"]) {
  test(`after a ${how}, one click brings back every tab, asleep, in its group`, async (t) => {
    const { chrome, helper: h } = await ready(sites, { tabs });
    const before = await h.look();
    await wait(2600);   // recorded a second after things settle, then written to disk
    if (how === "quit") await h.run(`(async()=>{const w=(await chrome.windows.getAll({windowTypes:["normal"]}))[0];for(const x of (await chrome.tabs.query({windowId:w.id})).slice(0,0))await chrome.tabs.remove(x.id)})()`);
    await chrome[how](); await wait(400);
    const two = await launch({ profile: chrome.profile }); t.after(() => two.stop());
    // Something already open at the start mustn't hide the offer.
    await two.worker(`(async()=>{const w=(await chrome.windows.getAll({windowTypes:["normal"]}))[0];const x=await chrome.tabs.create({windowId:w.id,url:${JSON.stringify(sites.url("early"))}});const g=await chrome.tabs.group({tabIds:x.id});await chrome.tabGroups.update(g,{title:"✅Left over"})})()`);
    const k = await two.openHelper(); await k.idle(400);
    const offer = await k.run(`view.doc.getElementById("notices").textContent`);
    assert.match(offer, /8 tabs from last time/);
    assert.ok((await k.look()).pins.some((p) => p.startsWith("Alpha")), "pins survived");
    await k.click(`([...view.doc.querySelectorAll(".notice button")].find(b=>b.textContent==="Reopen"))`);
    await two.until("reopening", () => k.run(`/Reopened 8/.test(view.doc.getElementById("toast").textContent)`), 25_000); await k.idle(500);
    const s = await k.look();
    for (const [name, , list] of tabs) assert.equal(await k.run(`(async()=>{const g=(await chrome.tabGroups.query({title:${JSON.stringify(name)}}));return g.length+":"+(await chrome.tabs.query({groupId:g[0].id})).length+":"+g[0].color})()`), `1:${list.length}:${tabs.find((x) => x[0] === name)[1]}`, name);
    assert.ok(s.asleep >= 7, `${s.asleep} asleep`);
    assert.deepEqual(s.order.filter((g) => before.groups.includes(g)), before.order, "in the same order");
    assert.equal(await k.run(`view.doc.getElementById("notices").textContent.includes("last time")`), false, "not offered twice");
    assert.deepEqual(two.errors, []);
  });
}

test("closing the window ends that session, so its tabs are offered in the next one", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: tabs.slice(0, 2) }); t.after(() => chrome.stop());
  await wait(2000);
  await chrome.worker(`(async()=>{const old=(await chrome.windows.getAll({windowTypes:["normal"]}))[0];await chrome.windows.create({url:"about:blank"});await chrome.windows.remove(old.id)})()`); await wait(1500);
  const k = await chrome.openHelper(); await k.idle(500);
  assert.match(await k.run(`view.doc.getElementById("notices").textContent`), /5 tabs from last time/);
});

test("tabs you close yourself aren't offered back", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs }); await wait(1500);
  await h.run(`app.closeTabs(app.browser.tabs.filter(t=>/one|two/.test(t.url)))`); await wait(2600);
  await chrome.crash(); await wait(300);
  const two = await launch({ profile: chrome.profile }); t.after(() => two.stop());
  const k = await two.openHelper(); await k.idle(400);
  assert.match(await k.run(`view.doc.getElementById("notices").textContent`), /6 tabs from last time/);
});

test("when Chrome restores its own tabs, nothing is doubled and the offer goes away", async (t) => {
  const { chrome } = await ready(sites, { tabs });
  await wait(2600); await chrome.quit(); await wait(400);
  const two = await launch({ profile: chrome.profile, restore: true }); t.after(() => two.stop());
  const k = await two.openHelper(); await k.idle(1800);
  const s = await k.look();
  assert.deepEqual([s.space, s.activeIn, s.groups.filter((g) => g === "Work").length], ["Work", "Work", 1], JSON.stringify(s));
  assert.ok(s.tabs >= 8 && s.tabs <= 9, `${s.tabs} tabs`);
  assert.ok(s.pins.some((p) => p.startsWith("Alpha*") || p === "Alpha"), "its pin found it");
  assert.doesNotMatch(await k.run(`view.doc.getElementById("notices").textContent`), /last time/);
  await k.run(`app.closeTabs(app.browser.tabs.filter(t=>/three/.test(t.url)))`); await k.idle(500);
  assert.doesNotMatch(await k.run(`view.doc.getElementById("notices").textContent`), /last time/, "closing one later doesn't bring the offer back");
});
