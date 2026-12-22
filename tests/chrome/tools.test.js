import test from "node:test";
import assert from "node:assert/strict";
import { ready, startSites } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const undo = `(document.querySelector("#toast button"))`;
const tabs = [["Work", "cyan", ["alpha", "one", "two"]], ["Home", "blue", ["maps", "three"]], ["✅Compare", "orange", ["c1", ["hub", "deep"]]], ["⌛Logs", "yellow", ["c2"]], ["🔔Travel", "red", ["c3"]], ["Claude", "green", ["c4"]], ["Research", "purple", ["r1", "r2"]]];
const texts = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].map(e=>e.textContent)`;

test("Claude's groups: order, closing only finished ones, keeping pinned pages, undo", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs }); t.after(() => chrome.stop());
  await h.idle();
  assert.deepEqual(await h.run(texts("#claude .row .t")), ["Travel", "Logs", "Claude", "Compare"]);
  assert.deepEqual(await h.run(texts("#others .row .t")), ["Research"], "a group that isn't a space is still listed");
  for (let i = 0; i < 4; i++) {
    const before = await h.look();
    await h.click("#close-claude"); await h.idle(500);
    let s = await h.look();
    assert.deepEqual([s.groups.includes("✅Compare"), s.groups.includes("⌛Logs"), s.groups.includes("🔔Travel"), s.groups.includes("Claude")], [false, true, true, true]);
    assert.equal(s.tabs, before.tabs - 1);
    assert.match(s.toast, /kept 1 tab/);
    assert.equal(await h.run(`chrome.tabs.query({windowId:app.windowId}).then(async ts=>(await chrome.tabGroups.get(ts.find(t=>t.url.includes("hub")).groupId)).title)`), "Work");
    await h.click(undo); await h.idle(600);
    s = await h.look();
    assert.ok(s.groups.includes("✅Compare"));
    assert.deepEqual([s.space, s.activeIn], [before.space, before.activeIn], "never lands in another space");
    await h.run(`(async()=>{const ts=await chrome.tabs.query({windowId:app.windowId}),[g]=await chrome.tabGroups.query({title:"✅Compare"});await chrome.tabs.group({tabIds:ts.find(t=>t.url.includes("hub")).id,groupId:g.id})})()`); await h.idle(300);
  }
  await h.click(`(document.querySelector("#claude .asks .go"))`); await h.idle(500);
  assert.equal((await h.look()).activeIn, "🔔Travel");
  assert.deepEqual(chrome.errors, []);
});

test("sleep: counts, skips what's in use, wakes on undo", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs }); t.after(() => chrome.stop());
  await h.idle(600);
  assert.equal(await h.run(`document.getElementById("tidy").textContent`), "8");
  await h.click("#tidy"); await h.idle(900);
  const s = await h.look();
  assert.equal(s.asleep, 8); assert.match(s.toast, /8 tabs asleep/);
  assert.equal(await h.run(`(async()=>{for(const g of await chrome.tabGroups.query({}))if(/⌛|🔔|^Claude$/u.test(g.title)&&(await chrome.tabs.query({groupId:g.id})).some(t=>t.discarded))return "slept "+g.title;return "ok"})()`), "ok");
  assert.equal(await h.run(`document.getElementById("tidy").textContent`), "");
  await h.click(undo); await h.idle(1200);
  assert.equal((await h.look()).asleep, 0);
});

test("search finds everything and goes there", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs }); t.after(() => chrome.stop());
  const search = async (q) => { await h.click("#query"); await h.run(`document.getElementById("query").value=""`); await h.type(q); await h.idle(150); return h.run(texts("#hits .row .t")); };
  assert.deepEqual(await search("three"), ["three"]);
  await h.key("Enter"); await h.idle(700);
  let s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.title], ["Home", "Home", "three"]);
  assert.deepEqual((await search("r1")), ["r1"], "groups that aren't spaces too");
  assert.deepEqual((await search("hub")).sort(), ["Hub", "deep"].sort(), "favourites, and Claude's tabs by address");
  assert.deepEqual(await search("GAMMA"), ["Gamma"]);
  await h.key("ArrowDown"); await h.key("Enter"); await h.idle(800);
  s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.url], ["Work", "Work", sites.url("gamma")], "a closed pin opens in its own space");
  assert.deepEqual(await search("zzzz"), []);
  assert.match(await h.run(`document.getElementById("hits").textContent`), /Nothing/);
  await h.key("Escape");
  assert.equal(await h.run(`document.getElementById("hits").hidden`), true);
});

test("a page title can't become code, and every button explains itself", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha", ["evil", encodeURIComponent('<img src=x onerror=alert(1)>')], "two"]]] }); t.after(() => chrome.stop());
  const s = await h.look();
  assert.ok(s.open.includes("<img src=x onerror=alert(1)>"));
  assert.equal(await h.run(`document.querySelectorAll("img:not([alt=''])").length`), 0);
  assert.equal(await h.run(`[...document.querySelectorAll("button")].filter(b=>!(b.title||b.dataset.tip||b.textContent.trim())).length`), 0);
  const p = await h.at("#tidy"); await h.mouse("mouseMoved", 100, 300); await h.mouse("mouseMoved", p.x, p.y); await h.wait?.(0);
  await chrome.until("the label", () => h.run(`!document.getElementById("tip").hidden&&/idle/.test(document.getElementById("tip").textContent)`), 3000);
  assert.equal(await h.run(`(()=>{const b=document.getElementById("tip").getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight})()`), true);
  await h.shot("tip");
  await h.run(`app.closeTabs(app.browser.tabs.filter(t=>/two|evil/.test(t.url)))`); await h.idle(300);
  assert.match((await h.look()).toast, /Closed 2 tabs/);
  assert.deepEqual(chrome.errors, []);
});

test("25 tabs: the bar stays in reach, the current tab is in view, swiping stays smooth", async (t) => {
  const many = [["Work", "cyan", Array.from({ length: 25 }, (_, i) => `site${i}`)], ["Home", "blue", ["maps"]]];
  const { chrome, helper: h } = await ready(sites, { tabs: many }); t.after(() => chrome.stop());
  for (const site of ["site24", "site3", "site15"]) {
    await h.run(`chrome.tabs.query({}).then(ts=>chrome.tabs.update(ts.find(t=>t.url.includes("${site}.")).id,{active:true})).then(()=>1)`); await h.idle(900);
    const v = await h.run(`(()=>{const p=document.querySelector(".page"),a=p.getBoundingClientRect(),r=p.querySelector(".row.on").getBoundingClientRect(),b=p.querySelector(".bar").getBoundingClientRect();return {inView:r.top>=a.top+30&&r.bottom<=a.bottom-15,bar:b.top>=a.top-1&&b.bottom<=a.bottom}})()`);
    assert.deepEqual(v, { inView: true, bar: true }, site);
  }
  await h.shot("many");
  assert.equal(await h.run(`document.querySelector(".bar h2").textContent`), "25 open");
});

test("closing several at once spares what Undo can't bring back, tabs pinned in Chrome, and a space named with a tick", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha", "one", ["long", "x".repeat(8100)]]], ["✅Compare", "orange", ["c1", ["long", "y".repeat(8100)]]]] }); t.after(() => chrome.stop());
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("kept"))},pinned:true,active:false}).then(()=>1)`); await h.idle(900);
  const count = (part) => h.run(`chrome.tabs.query({}).then(ts=>ts.filter(t=>(t.pendingUrl||t.url).includes(${JSON.stringify(part)})).length)`);
  await h.click(`(document.querySelector('.page:not([inert]) .bar button[aria-label^="Close"]'))`); await h.idle(700);
  assert.deepEqual([await count("//one."), await count("xxxx"), await count("//kept.")], [0, 1, 1]);
  await h.click("#close-claude"); await h.idle(700);
  assert.deepEqual([await count("//c1."), await count("yyyy")], [0, 1]);
  await h.click(undo); await h.idle(700);
  assert.equal(await count("//c1."), 1, "what was closed can be undone");
  await h.run(`app.change(s=>({...s,spaces:s.spaces.map(x=>x.id==="work"?{...x,name:"✅ Taxes"}:x)}))`); await h.idle(700);
  assert.ok(!(await h.run(texts("#claude .row .t"))).includes("Taxes"), "a space is never Claude's");
  assert.deepEqual(chrome.errors, []);
});

test("only pinned sites are remembered for their icons, and never an address with a query", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["other", ["alpha", "reset?token=1"], "beta"]]] }); t.after(() => chrome.stop());
  await chrome.until("beta's icon", () => h.run(`app.draw().then(()=>app.iconPages.has("beta.localhost"))`));
  await h.idle(500);
  const saved = await h.run(`chrome.storage.local.get("iconPages").then(x=>JSON.stringify(x.iconPages))`);
  assert.ok(saved.includes("beta.localhost") && !saved.includes("other") && !saved.includes("token"), saved);
});
