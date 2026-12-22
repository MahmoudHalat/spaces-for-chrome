import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { launch, ready, sample, startSites } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const page = `document.querySelectorAll(".page")[app.state.spaces.indexOf(app.space)]`;
const rowNamed = (n) => `([...${page}.querySelectorAll(".row")].find(r=>r.querySelector(".t").textContent===${JSON.stringify(n)}))`;
const icon = (i) => `(document.querySelectorAll("#spaces button")[${i}])`;
const item = (label) => `([...document.querySelectorAll("#menu button")].find(b=>b.querySelector(".t")?.textContent===${JSON.stringify(label)}))`;
const inSheet = (label) => `([...document.querySelectorAll("#sheet button, #sheet label")].find(b=>b.textContent===${JSON.stringify(label)}))`;
const undo = `(document.querySelector("#toast button"))`;
const saved = (h, code) => h.run(`chrome.storage.local.get("state").then(({state})=>${code})`);

test("dragging: spaces, pins, folders, favourites, open tabs", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.drag(icon(0), icon(1), { dx: 6 }); await h.idle(500);
  let s = await h.look();
  assert.deepEqual([s.spaces, s.order, s.space], [["Home", "Work", "Play"], ["Home", "Work"], "Work"], "Chrome's groups follow, the current space stays");
  await h.drag(icon(1), icon(0), { dx: -6 }); await h.idle(500);

  await h.drag(rowNamed("Alpha"), rowNamed("Clients"), { part: 0.5 }); await h.idle(300);
  assert.deepEqual(await saved(h, `state.spaces[0].pins[0].children.map(x=>x.title)`), ["Beta", "Gamma", "Alpha"], "into a folder");
  assert.ok((await h.look()).pins.includes("Alpha*"), "and its tab is still its own");
  await h.drag(rowNamed("Gamma"), rowNamed("Beta"), { part: 0.1 }); await h.idle(300);
  assert.deepEqual(await saved(h, `state.spaces[0].pins[0].children.map(x=>x.title)`), ["Gamma", "Beta", "Alpha"], "reorder inside it");
  await h.drag(rowNamed("Alpha"), rowNamed("Clients"), { part: 0.1 }); await h.idle(300);
  assert.deepEqual(await saved(h, `state.spaces[0].pins.map(x=>x.title)`), ["Alpha", "Clients", "Docs"], "and out again");
  await h.drag(rowNamed("Docs"), rowNamed("Clients"), { part: 0.5 }); await h.idle(300);
  assert.deepEqual(await saved(h, `state.spaces[0].pins[1].children.map(x=>x.title)`), ["Gamma", "Beta", "Docs"], "a folder into a folder");

  await h.drag(rowNamed("Beta"), `(document.querySelectorAll("#favs button")[0])`, { dx: -12 }); await h.idle(300);
  assert.deepEqual(await saved(h, `state.favourites.map(x=>x.title)`), ["Beta", "Mail", "Hub"]);
  await h.drag(rowNamed("two"), rowNamed("one"), { part: 0.1 }); await h.idle(500);
  assert.deepEqual((await h.look()).open, ["two", "one"], "open tabs reorder");
  await h.drag(rowNamed("two"), rowNamed("Alpha"), { part: 0.1 }); await h.idle(400);
  s = await h.look();
  assert.deepEqual([s.pins[0], s.open], ["two", ["one"]], "dragging an open tab up pins it");
  await h.drag(rowNamed("two"), rowNamed("one"), { part: 0.9 }); await h.idle(400);
  s = await h.look();
  assert.ok(!s.pins.includes("two") && s.open.includes("two"), "dragging it down unpins it");
  const n = s.tabs;
  await h.drag(rowNamed("Alpha"), icon(1)); await h.idle(600);
  s = await h.look();
  assert.deepEqual([s.space, s.tabs, s.pins.some((x) => x.startsWith("Alpha"))], ["Work", n, false], "onto a space moves it there");
  assert.equal(await h.run(`chrome.tabs.query({}).then(async ts=>(await chrome.tabGroups.get(ts.find(t=>t.url.includes("alpha")).groupId)).title)`), "Home", "with its tab");
  assert.equal(await h.run(`document.querySelectorAll(".ghost,.lifted,.drop-into").length + (document.getElementById("drop").hidden?0:1)`), 0, "nothing left behind");
  assert.deepEqual(chrome.errors, []);
});

test("spaces: add with an emoji, rename, recolour, delete and undo", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.click(icon(2), "right"); await h.click(item("New space")); await h.idle(300);
  await h.type("Garden"); await h.click(".icon-pick"); await h.type("tree"); await h.key("Enter");
  await h.shot("editor");
  await h.click(`(document.querySelector('.swatches [aria-label="Green"]'))`); await h.click(inSheet("Create space")); await h.idle(700);
  let s = await h.look();
  assert.deepEqual([s.space, s.activeIn, s.spaces.at(-1)], ["Garden", "Garden", "Garden"]);
  assert.deepEqual(await h.run(`[app.space.icon,app.space.color]`), ["🌳", "green"]);
  assert.equal(await h.run(`chrome.tabGroups.query({title:"Garden"}).then(([g])=>g.color)`), "green");

  await h.click(icon(0), "right"); await h.click(item("Edit space")); await h.run(`document.querySelector("#sheet .field").select()`);
  await h.type("home"); await h.key("Enter"); await h.idle(200);
  assert.match(await h.run(`document.querySelector(".problem").textContent`), /already used/);
  await h.run(`document.querySelector("#sheet .field").select()`); await h.type("Office"); await h.click(`(document.querySelector('.swatches [aria-label="Red"]'))`); await h.key("Enter"); await h.click(inSheet("Save")); await h.idle(500);
  s = await h.look();
  assert.ok(s.spaces.includes("Office") && s.groups.includes("Office") && !s.groups.includes("Work"));

  const before = await h.look();
  await h.click(icon(0)); await h.idle(500);
  await h.click(icon(0), "right"); await h.click(item("Delete space")); await h.idle(200);
  assert.match(await h.run(`document.getElementById("sheet").textContent`), /4 pinned links and 3 open tabs/);
  await h.shot("delete");
  await h.click(inSheet("Delete")); await h.idle(900);
  s = await h.look();
  assert.deepEqual([s.spaces.includes("Office"), s.groups.includes("Office"), s.space, s.activeIn], [false, false, "Home", "Home"]);
  await h.click(undo); await h.idle(1500);
  s = await h.look();
  assert.deepEqual([s.spaces, s.tabs], [before.spaces, before.tabs - 1], "its links and tabs are back (the unused blank tab isn't)");
  assert.equal(s.groups.filter((g) => g === "Office").length, 1);
  assert.deepEqual(chrome.errors, []);
});

test("menus: folders, renaming, moving; all by keyboard too", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.click(`(${page}.querySelector(".more"))`); await h.click(item("New folder")); await h.type("Reading"); await h.key("Enter"); await h.idle(300);
  assert.deepEqual(await saved(h, `state.spaces[0].pins.map(x=>x.title)`), ["Alpha", "Clients", "Docs", "Reading"]);
  await h.click(rowNamed("one"), "right"); await h.click(item("Pin to Work")); await h.idle(300);
  await h.click(rowNamed("one"), "right"); await h.click(item("Rename")); await h.run(`document.querySelector("#sheet .field").select()`); await h.type("First"); await h.key("Enter"); await h.idle(300);
  assert.ok((await h.look()).pins.includes("First"));
  await h.click(rowNamed("First"), "right"); await h.click(item("Move to space")); await h.key("ArrowDown"); await h.key("ArrowDown"); await h.key("Enter"); await h.idle(500);
  assert.deepEqual(await saved(h, `state.spaces[2].pins.map(x=>x.title)`), ["First"], "chosen with the arrow keys");
  await h.click(rowNamed("Clients"), "right"); await h.click(item("Delete folder")); await h.idle(300);
  assert.match((await h.look()).toast, /2 pinned links/);
  await h.click(undo); await h.idle(300);
  assert.ok((await h.look()).pins.includes("Clients"));
  await h.click(rowNamed("Alpha"), "right"); await h.key("Escape");
  assert.equal(await h.run(`document.getElementById("menu").hidden`), true);
  await h.run(`document.querySelectorAll("#spaces button")[0].focus()`); await h.key("ArrowRight", { modifiers: 1 }); await h.idle(500);
  assert.deepEqual((await h.look()).spaces, ["Home", "Work", "Play"], "Option+arrow reorders");
  assert.deepEqual(chrome.errors, []);
});

test("import from Arc: nothing saved until confirmed, damaged files change nothing, undo", async (t) => {
  const chrome = await launch(); t.after(() => chrome.stop());
  await chrome.worker(`chrome.storage.local.set({options:{place:"dock"}}).then(()=>1)`);
  const h = await chrome.openHelper(), dir = chrome.profile, bad = path.join(dir, "bad.json");
  fs.writeFileSync(bad, "{");
  await h.run(`(async()=>{const x=await chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(sites.url("kept"))}});await app.browser.put([x.id],app.space)})()`); await h.idle(400);
  const start = await h.run(`JSON.stringify(app.state)`);
  await h.click(`([...document.querySelectorAll(".notice button")].find(b=>b.textContent==="Import"))`); await h.idle(300);
  await h.shot("import");
  await h.upload("#sheet input[type=file]", bad); await h.idle(400);
  assert.match(await h.run(`document.querySelector(".problem").textContent`), /damaged/);
  await h.upload("#sheet input[type=file]", new URL("../fixtures/arc-small.json", import.meta.url).pathname.replace(/%20/g, " ")); await h.idle(400);
  const text = await h.run(`document.getElementById("sheet").textContent`);
  assert.match(text, /9 links in 2 spaces, with 2 folders/); assert.match(text, /2 links can't come over/);
  assert.equal(await h.run(`[...document.querySelectorAll("#sheet .sub input")].some(i=>i.checked)`), false, "open Arc tabs start unticked");
  assert.equal(await h.run(`JSON.stringify(app.state)`), start);
  await h.shot("import-preview");
  await h.click(inSheet("Import")); await h.idle(900);
  let s = await h.look();
  assert.deepEqual([s.spaces, s.space, s.favs, s.activeIn], [["Work", "Home"], "Work", ["Mail", "Chat"], "Work"]);
  assert.ok(s.pins.includes("Renamed-") && s.pins.includes("Clients"));
  assert.ok(s.open.some((n) => n.startsWith("kept")) && !s.groups.includes("General"), "tabs from the replaced first space come along");
  await h.shot("imported");
  assert.equal(await h.run(`document.getElementById("notices").textContent`), "", "the offer to import is gone");
  await h.click(undo); await h.idle(700);
  assert.deepEqual((await h.look()).spaces, ["General"]);
  assert.deepEqual(chrome.errors, []);
});

test("back up, change things, restore, undo", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  await h.run(`(()=>{const o=URL.createObjectURL;URL.createObjectURL=b=>{b.text().then(x=>window.backup=x);return o(b)}})()`);
  await h.click("#gear"); await h.click(inSheet("Back up to a file")); await h.idle(400);
  const file = path.join(chrome.profile, "backup.json"), cut = path.join(chrome.profile, "cut.json"), text = await h.run(`window.backup`);
  fs.writeFileSync(file, text); fs.writeFileSync(cut, text.slice(0, 200));
  assert.ok(await h.run(`app.state.lastBackupAt > Date.now()-5000`));
  await h.run(`app.unpin(app.state.spaces[0].pins[0], app.space)`); await h.idle(300);
  await h.run(`document.getElementById("sheet").hidden&&document.getElementById("gear").click()`); await h.click(inSheet("Restore from a backup"));
  await h.upload("#sheet input[type=file]", cut); await h.idle(300);
  assert.match(await h.run(`document.querySelector(".problem").textContent`), /Nothing was changed/);
  assert.ok(!(await h.look()).pins.some((p) => p.startsWith("Alpha")));
  await h.upload("#sheet input[type=file]", file); await h.idle(500);
  assert.ok((await h.look()).pins.some((p) => p.startsWith("Alpha")));
  await h.click(undo); await h.idle(400);
  assert.ok(!(await h.look()).pins.some((p) => p.startsWith("Alpha")));
  assert.deepEqual(chrome.errors, []);
});

test("first run asks before moving open tabs; the backup reminder comes after 30 days", async (t) => {
  const chrome = await launch(); t.after(() => chrome.stop());
  await chrome.worker(`(async()=>{await chrome.storage.local.set({options:{place:"dock"}});for(const u of ${JSON.stringify([sites.url("a"), sites.url("b")])})await chrome.tabs.create({url:u})})()`);
  const h = await chrome.openHelper(); await h.idle(900);
  assert.equal((await h.look()).loose, 3);
  await h.click(`([...document.querySelectorAll(".notice button")].find(b=>b.textContent==="Import")).parentElement.lastElementChild`.replace(/^/, "(").replace(/$/, ")")); await h.idle(200);
  await h.click(`([...document.querySelectorAll(".notice button")].find(b=>b.textContent==="Move"))`); await h.idle(700);
  const s = await h.look();
  assert.deepEqual([s.activeIn, s.loose], ["General", 1]);
  await h.run(`app.replaceState({...app.state,createdAt:Date.now()-31*24*3600*1000})`); await h.idle(300);
  assert.match(await h.run(`document.getElementById("notices").textContent`), /30 days/);
});

test("Match the top bar: a click on the bar sets the sidebar's first colour, and Esc changes nothing", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs: [["Work", "cyan", ["alpha"]]], dark: true }); t.after(() => chrome.stop());
  const top = () => h.run(`getComputedStyle(document.body).backgroundImage.match(/rgb\\([^)]*\\)/)[0]`);
  const choose = async (open) => { await h.run(`window.EyeDropper=class{open(){return ${open}}},1`); await h.click(inSheet("Match the top bar")); await h.idle(300); };
  const before = await top();
  await h.click("#gear"); await h.idle(300);
  await choose(`Promise.reject(new DOMException("","AbortError"))`);
  assert.equal(await top(), before);
  await choose(`Promise.resolve({sRGBHex:"#40302a"})`);
  assert.equal(await top(), "rgb(64, 48, 42)");
  assert.equal(await h.run(`chrome.storage.local.get("options").then(o=>o.options.bar)`), "#40302a");
});
