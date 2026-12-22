// Problems found by a reviewer acting like a person using it. Each happened once; none should again.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, ready, sample, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const page = `view.doc.querySelectorAll(".page")[app.state.spaces.indexOf(app.space)]`;
const rowNamed = (n) => `([...${page}.querySelectorAll(".row")].find(r=>r.querySelector(".t").textContent===${JSON.stringify(n)}))`;
const go = (n) => `(${rowNamed(n)}.querySelector(".go"))`;
const icon = (i) => `(view.doc.querySelectorAll("#spaces button")[${i}])`;
const item = (label) => `([...view.doc.querySelectorAll("#menu button")].find(b=>b.querySelector(".t")?.textContent===${JSON.stringify(label)}))`;
const inSheet = (label) => `([...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent===${JSON.stringify(label)}))`;
const undo = `(view.doc.querySelector("#toast button"))`;

test("a slow swipe that pauses, wobbles or turns into scrolling always settles on a space", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const slow = Array.from({ length: 12 }, (_, i) => [i * 16, 3, 0]);
  for (const [name, more] of [["wobble", [[260, 1, 0]]], ["scroll", [[260, 0, 9], [276, 0, 14], [292, 0, 20]]], ["pause", []], ["turn at once", [[200, 1, 30], [216, 0, 30]]]]) {
    await h.swipe([...slow, ...more]); await wait(400);
    const r = await h.run(`(()=>{const p=${page}.getBoundingClientRect();return [app.carousel.busy, Math.round(p.left), app.space.name]})()`);
    assert.deepEqual(r, [false, 0, "Work"], name);
  }
});

test("undo reverses one thing and keeps what was done since", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.click(rowNamed("Clients"), "right"); await h.click(item("Delete folder")); await h.idle(200);
  await h.run(`import("./lib/state.js").then(S=>app.change(s=>S.addSpace(s,{name:"Later"})))`); await h.idle(200);
  await h.click(undo); await h.idle(300);
  const s = await h.look();
  assert.ok(s.spaces.includes("Later") && s.pins.includes("Clients"), JSON.stringify(s.spaces));
});

test("closing a tab in Chrome never throws you into another space", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["one"]], ["Home", "blue", ["maps", "three"]]] }); t.after(() => chrome.stop());
  const close = () => h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([x])=>chrome.tabs.remove(x.id))`);
  await close(); await h.idle(900);
  let s = await h.look();
  assert.deepEqual([s.space, s.activeIn], ["Work", "Work"]);
  await h.run(`app.carousel.go(1,false)`); await h.idle(500);
  assert.equal((await h.look()).groups.includes("Work"), false, "and the unused blank tab goes when leaving");
  await close(); await h.idle(700);
  s = await h.look();
  assert.deepEqual([s.space, s.activeIn], ["Home", "Home"]);
});

test("after a restart, browsing on in a pin's tab keeps it that pin's tab, and each space's favourite has its own", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.click(go("Beta")); await h.idle(500);
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(500);
  await h.run(`app.carousel.go(1,false)`); await h.idle(400);
  const n = (await h.look()).tabs;
  await chrome.worker(`chrome.storage.session.remove(["tracked","pinTabs"]).then(()=>1)`);
  await h.run(`location.reload()`).catch(() => {});
  const k = await chrome.helper(); await k.idle(400);
  await k.run(`chrome.tabs.query({}).then(ts=>chrome.tabs.update(ts.find(t=>t.url.includes("beta")).id,{url:${JSON.stringify(sites.url("far", "away"))}})).then(()=>1)`); await k.idle(500);
  await k.click(`(view.doc.querySelector("#favs button"))`); await k.idle(500);
  let s = await k.look();
  assert.deepEqual([s.space, s.activeIn, s.tabs], ["Home", "Home", n + 1], "Home gets its own favourite tab; Work keeps its own");
  await k.run(`app.carousel.go(0,false)`); await k.idle(400);
  await k.click(go("Beta")); await k.idle(500);
  s = await k.look();
  assert.ok(s.url.includes("far") && s.tabs === n + 1, `${s.url} ${s.tabs}`);
});

test("clicking Close twice doesn't unpin", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const p = await h.at(`([...${rowNamed("Alpha")}.querySelectorAll(".go")][0])`); await h.mouse("mouseMoved", p.x, p.y); await wait(100);
  const x = await h.at(`([...${rowNamed("Alpha")}.querySelectorAll("button.x")].at(-1))`);
  for (let i = 0; i < 2; i++) { await h.mouse("mouseMoved", x.x, x.y); await h.mouse("mousePressed", x.x, x.y, { button: "left", clickCount: 1 }); await h.mouse("mouseReleased", x.x, x.y, { button: "left", clickCount: 1 }); await h.idle(450); }
  assert.ok((await h.look()).pins.some((n) => n.startsWith("Alpha")));
});

test("a space ungrouped in Chrome is put back together", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.run(`(async()=>{const [g]=await chrome.tabGroups.query({title:"Work"});await chrome.tabs.ungroup((await chrome.tabs.query({groupId:g.id})).map(t=>t.id))})()`); await h.idle(900);
  let s = await h.look();
  assert.deepEqual([s.loose, s.activeIn, s.groups.filter((g) => g === "Work").length], [0, "Work", 1]);
  await h.run(`app.carousel.go(1,false)`); await h.idle(400);
  s = await h.look();
  assert.deepEqual(s.open, ["three*"]);
});

test("dropping after a long list scrolled lands where the pointer is", async (t) => {
  const state = sample(sites); state.spaces[0].pins = Array.from({ length: 40 }, (_, i) => ({ id: `L${i}`, type: "link", title: `L${i}`, url: sites.url(`l${i}`) }));
  const { chrome, helper: h } = await ready(sites, { state }); t.after(() => chrome.stop());
  await h.run(`${page}.scrollTo(0,0)`); await wait(200);
  const a = await h.at(rowNamed("L2")), box = await h.at(`(${page})`), x = a.x, y = box.top + box.h - 12;
  await h.mouse("mouseMoved", a.x, a.y); await h.mouse("mousePressed", a.x, a.y, { button: "left", clickCount: 1 });
  await h.mouse("mouseMoved", x, a.y + 20, { button: "left", buttons: 1 }); await h.mouse("mouseMoved", x, y, { button: "left", buttons: 1 }); await wait(350);
  const under = await h.run(`view.doc.elementFromPoint(${x},${y}).closest(".row")?.querySelector(".t").textContent`);
  await h.mouse("mouseReleased", x, y, { button: "left", clickCount: 1 }); await h.idle(300);
  const order = await h.run(`app.space.pins.map(p=>p.title)`), gap = Math.abs(order.indexOf("L2") - order.indexOf(under));
  assert.ok(under && under !== "L17" && gap <= 2, `dropped at ${under}, landed at ${order.indexOf("L2")}`);
});

test("settings from an 86 px helper are readable, and the width comes back", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await wait(1200); await h.run(`chrome.windows.getCurrent().then(o=>chrome.windows.getCurrent().then(()=>chrome.windows.get(app.windowId)).then(m=>chrome.windows.update(o.id,{width:86,left:m.left-86}))).then(()=>1)`); await wait(1000);
  const width = () => h.run(`innerWidth`), gap = () => h.run(`(async()=>{const o=await chrome.windows.getCurrent(),m=await chrome.windows.get(app.windowId);return m.left-o.left-o.width})()`);
  assert.equal(await width(), 86);
  await h.click("#gear"); await wait(500); assert.ok(await width() >= 240);
  await h.click(inSheet("New space")); await wait(300); await h.click(`(view.doc.querySelector("#sheet header button"))`); await wait(600);
  assert.ok(await width() >= 240, "settings come back at a readable width");
  await h.click(inSheet("Line up with Chrome")); await wait(700);
  await h.key("Escape"); await wait(700);
  assert.deepEqual([await width(), await gap()], [86, 0]);
  await h.run(`chrome.windows.update(app.windowId,{left:320}).then(()=>1)`); await wait(900);
  assert.deepEqual([await width(), await gap()], [86, 0]);
});

test("keyboard focus survives redraws, and clicks without a pointer work", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  const focused = () => h.run(`(()=>{const e=view.doc.activeElement;return e.getAttribute("aria-label")||e.dataset.tip||e.title||e.id||e.tagName})()`);
  await h.run(`${page}.querySelector('.bar [aria-label="New tab"]').focus()`);
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("bg"))},active:false}).then(()=>1)`); await h.idle(1200);
  assert.equal(await focused(), "New tab");
  await h.click("#query"); await h.type("three"); await h.key("ArrowDown"); assert.equal(await focused(), "three");
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("bg2"))},active:false}).then(()=>1)`); await h.idle(1200);
  assert.equal(await focused(), "three"); await h.key("Escape");
  await h.run(`${page}.querySelector(".more").focus()`); await h.key("Enter"); await h.key("ArrowDown"); await h.key("Enter"); await wait(150); await h.type("Fresh"); await h.key("Enter"); await h.idle(300);
  assert.equal(await focused(), "More for Work");
  await h.run(`view.doc.querySelectorAll("#spaces button")[1].click()`); await h.idle(500);
  assert.equal((await h.look()).space, "Home");
});

test("long group names, messages over settings, many favourites, first questions, and handing the keyboard back", async (t) => {
  const state = sample(sites); state.favourites = Array.from({ length: 18 }, (_, i) => ({ id: `F${i}`, type: "link", title: `F${i}`, url: sites.url(`f${i}`) }));
  const { chrome, helper: h } = await ready(sites, { state }); t.after(() => chrome.stop());
  await h.run(`chrome.tabGroups.query({title:"Work"}).then(([g])=>chrome.tabGroups.update(g.id,{title:"${"long name ".repeat(8)}"})).then(()=>1)`); await h.idle(600);
  let s = await h.look();
  assert.ok(s.groups.includes(s.space) && s.space.length <= 60, "the group carries the shortened name");
  assert.ok(await h.run(`(()=>{const f=view.doc.getElementById("favs").getBoundingClientRect();return [...view.doc.querySelectorAll("#favs button")].some(b=>{const r=b.getBoundingClientRect();return r.top<f.bottom-4&&r.bottom>f.bottom+4})})()`), "a cut-off row shows there are more");
  await h.click("#gear"); await h.click(inSheet("Back up to a file")); await wait(200);
  assert.equal(await h.run(`(()=>{const r=view.doc.getElementById("toast").getBoundingClientRect();return view.doc.getElementById("toast").contains(view.doc.elementFromPoint(r.left+20,r.top+r.height/2))})()`), true);
  await h.key("Escape");
  // Invisible Chrome doesn't track focus, so look at what was asked for.
  await h.run(`(()=>{const u=chrome.windows.update.bind(chrome.windows);window.asked=[];chrome.windows.update=(id,c)=>{asked.push([id===app.windowId,c.focused]);return u(id,c)}})()`);
  await h.click(go("two"));
  for (let i = 0; i < 50 && !(await h.run(`asked.length`)); i++) await wait(100);   // a slow machine takes a while to switch tabs first
  assert.deepEqual(await h.run(`asked`), [[true, true]], "after choosing a tab, ⌘W and typing go to Chrome");
  const fresh = await launch(); t.after(() => fresh.stop());
  await fresh.worker(`(async()=>{for(const u of ${JSON.stringify([sites.url("a"), sites.url("b")])})await chrome.tabs.create({url:u})})()`);
  const k = await fresh.openHelper(); await k.idle(600);
  assert.match(await k.run(`view.doc.getElementById("notices").textContent`), /open tabs in General.*Coming from Arc/s);
});

test("second round: your own tab at a pinned address stays yours, and is always found", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha", "one"]], ["Home", "blue", ["mail", "maps"]]] }); t.after(() => chrome.stop());
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("delta"))}}).then(()=>1)`); await h.idle(1100);
  await h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([x])=>chrome.tabs.update(x.id,{url:${JSON.stringify(sites.url("doc", "Important"))}}))`); await h.idle(700);
  await h.click(go("one")); await h.idle(300);
  assert.ok((await h.look()).open.includes("Important"));
  // A pin's tab that has moved on is found by what it shows now.
  await h.run(`chrome.tabs.query({}).then(ts=>chrome.tabs.update(ts.find(t=>t.url.includes("alpha")).id,{url:${JSON.stringify(sites.url("alpha", "Roadmap"))}})).then(()=>1)`); await h.click(go("Alpha")); await h.idle(600);
  await h.click("#query"); await h.type("roadmap"); await h.idle(200);
  assert.deepEqual(await h.run(`[...view.doc.querySelectorAll("#hits .row .t")].map(e=>e.textContent)`), ["Alpha"]); await h.key("Escape");
  // Undoing a close never lets a favourite take Home's own mail tab.
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(500); await h.run(`app.closeTabs([app.browser.activeTab])`); await h.idle(300);
  await h.run(`app.closeTabs(app.browser.tabs.filter(t=>t.url.includes("one.")))`); await h.idle(300); await h.click(undo); await h.idle(700);
  await h.run(`app.carousel.go(1,false)`); await h.idle(400);
  assert.ok((await h.look()).open.some((n) => n.startsWith("mail")));
});

test("second round: closing quickly, and closing inside a group that isn't a space", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha"]], ["Home", "blue", ["maps", "three"]], ["Research", "purple", ["r1", "r2", "r3"]]] }); t.after(() => chrome.stop());
  await h.click(go("Alpha")); await wait(150);
  for (let i = 0; i < 2; i++) { await h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([x])=>chrome.tabs.remove(x.id))`); await wait(450); }
  await h.idle(600);
  let s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.groups.includes("Home")], ["Work", "Work", true]);
  assert.equal(await h.run(`chrome.tabs.query({}).then(ts=>ts.filter(t=>/maps|three/.test(t.url)).length)`), 2, "Home's tabs are untouched");
  await h.click(`(view.doc.querySelector("#others .go"))`); await h.idle(400);
  await h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([x])=>chrome.tabs.remove(x.id))`); await h.idle(700);
  s = await h.look();
  assert.deepEqual([s.space, s.activeIn], ["Work", "Research"]);
});

test("second round: a tab moved to another group stays there, width returns after floating, focus survives a new title", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["one"]], ["Home", "blue", ["maps", "flash"]]] }); t.after(() => chrome.stop());
  await h.run(`(async()=>{const x=(await chrome.tabs.query({})).find(t=>t.url.includes("one."));const [g]=await chrome.tabGroups.query({title:"Home"});await chrome.tabs.ungroup(x.id);await new Promise(r=>setTimeout(r,250));await chrome.tabs.group({tabIds:x.id,groupId:g.id})})()`); await h.idle(1500);
  assert.equal(await h.run(`chrome.tabs.query({}).then(async ts=>(await chrome.tabGroups.get(ts.find(t=>t.url.includes("one.")).groupId)).title)`), "Home");
  await h.run(`app.carousel.go(1,false)`); await h.idle(400);
  await h.run(`[...${page}.querySelectorAll(".row .go")].find(b=>b.textContent.startsWith("New message")).focus()`); await wait(1500);
  assert.match(await h.run(`view.doc.activeElement.textContent`), /New message/);
  await h.run(`chrome.windows.getCurrent().then(o=>chrome.windows.get(app.windowId).then(m=>chrome.windows.update(o.id,{width:86,left:m.left-86}))).then(()=>1)`); await wait(1000);
  await h.click("#gear"); await wait(500);
  await h.run(`[...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent==="Floating").click()`); await wait(1200);
  await h.run(`view.doc.querySelector('#sheet header button').click()`); await wait(300);
  await h.run(`app.windows.setPlace("dock")`); await wait(1300);
  assert.equal(await h.run(`chrome.windows.getCurrent().then(o=>o.width)`), 86);
  assert.deepEqual(chrome.errors, []);
});

test("third round: a closed favourite forgets its place, and dragging the current tab into a space goes there", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["one"]], ["Home", "blue", ["maps", "mail"]]] }); t.after(() => chrome.stop());
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(500);
  await h.run(`app.closeTabs([app.browser.activeTab])`); await h.idle(500);
  await chrome.worker(`chrome.storage.session.remove(["tracked","pinTabs"]).then(()=>1)`);
  await h.run(`location.reload()`).catch(() => {});
  const k = await chrome.helper(); await k.idle(400);
  await k.click(`(view.doc.querySelector("#favs button"))`); await k.idle(600);
  assert.equal(await k.run(`(async()=>{const [g]=await chrome.tabGroups.query({title:"Home"});return (await chrome.tabs.query({groupId:g.id})).length})()`), 2, "Home keeps its own mail tab");
  await wait(1000);
  await k.run(`(async()=>{const [x]=await chrome.tabs.query({active:true,windowId:app.windowId});const [g]=await chrome.tabGroups.query({title:"Home"});await chrome.tabs.group({tabIds:x.id,groupId:g.id})})()`); await k.idle(800);
  const s = await k.look();
  assert.deepEqual([s.space, s.activeIn], ["Home", "Home"]);
});
