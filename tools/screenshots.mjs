// Makes the README's screenshots in a real, visible Chrome, with a fresh profile that has never signed in anywhere.
// The spaces are made up; the sites are real public pages that need no sign-in.
// Needs macOS (it uses the system's window capture). Then: python3 tools/compose.py <printed folder> docs/images
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, wait } from "../tests/chrome/driver.js";

const here = (p) => new URL(p, import.meta.url).pathname.replace(/%20/g, " ");
const WINS = path.join(os.tmpdir(), "spaces-wins");
execFileSync("swiftc", ["-O", "-o", WINS, here("wins.swift")]);

let n = 0;
const link = (title, url) => ({ id: `l${++n}`, type: "link", title, url });
const folder = (title, children, open = true) => ({ id: `f${++n}`, type: "folder", title, open, children });
const REPO = "https://github.com/MahmoudHalat/spaces-for-chrome";
const state = {
  version: 1, createdAt: Date.now(), lastBackupAt: Date.now(), currentId: "work",
  favourites: [link("GitHub", "https://github.com/"), link("YouTube", "https://www.youtube.com/"), link("Wikipedia", "https://en.wikipedia.org/wiki/Main_Page"), link("Figma", "https://www.figma.com/")],
  spaces: [
    { id: "work", name: "Work", icon: "💼", color: "blue", pins: [
      link("Spaces on GitHub", REPO), link("Linear", "https://linear.app/"),
      folder("Docs", [link("MDN Web Docs", "https://developer.mozilla.org/en-US/"), link("Chrome extensions", "https://developer.chrome.com/docs/extensions"), link("web.dev", "https://web.dev/")]),
      folder("Design", [link("Dribbble", "https://dribbble.com/"), link("Refactoring UI", "https://www.refactoringui.com/")], false),
    ] },
    { id: "home", name: "Home", icon: "🏡", color: "green", pins: [link("Bread – Wikipedia", "https://en.wikipedia.org/wiki/Bread"), link("OpenStreetMap", "https://www.openstreetmap.org/")] },
    { id: "side", name: "Side project", icon: "🚀", color: "orange", pins: [link("Product Hunt", "https://www.producthunt.com/"), link("Vercel", "https://vercel.com/")] },
    { id: "reading", name: "Reading", icon: "📚", color: "purple", pins: [link("Paul Graham: Essays", "https://paulgraham.com/articles.html")] },
  ],
};
const groups = [
  ["Work", "blue", [REPO, "https://developer.mozilla.org/en-US/", "https://docs.stripe.com/", "https://news.ycombinator.com/", "https://www.figma.com/"]],
  ["🔔Draft launch email", "red", ["https://en.wikipedia.org/wiki/Product_launch"]],
  ["⌛Summarise interviews", "yellow", ["https://www.nngroup.com/articles/user-interviews/"]],
  ["✅Compare vendors", "orange", ["https://www.cloudflare.com/"]],
  ["Home", "green", ["https://www.openstreetmap.org/", "https://en.wikipedia.org/wiki/Sourdough"]],
];

async function shoot(pass) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "spaces-shots-"));
  fs.mkdirSync(path.join(profile, "Default"));
  // Vertical tabs, dark. Chrome's own list is folded to icons for the docked pictures, and open under the floating one.
  fs.writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({ browser: { theme: { color_scheme: 2 } }, signin: { allowed: false }, vertical_tabs: { enabled: true, enabled_first_time: true, collapsed_state: pass === "docked" }, bookmark_bar: { show_on_all_tabs: false, show_tab_groups: false }, auto_pin_new_tab_groups: false, translate: { enabled: false } }));
  const chrome = await launch({ profile, headful: true, args: ["--test-type", "--hide-crash-restore-bubble", "--lang=en-US"] });
  const windows = () => execFileSync(WINS, [String(chrome.pid)]).toString().trim().split("\n").filter(Boolean).map((l) => { const [id, layer, x, y, w, h] = l.split(" ").map(Number); return { id, layer, x, y, w, h }; });
  const raw = path.join(profile, "raw");
  fs.mkdirSync(raw);
  try {
    await chrome.worker(`(async()=>{await chrome.storage.local.set(${JSON.stringify({ state, options: { place: "dock", look: "dark" }, adoptAsked: true, offer: { groups: [], seen: "x" }, placement: { docked: { dx: -264, dy: 0, width: 264, dHeight: 0 } } })});
      const w=(await chrome.windows.getAll({windowTypes:["normal"]}))[0],old=(await chrome.tabs.query({windowId:w.id})).map(t=>t.id);
      for(const [title,color,urls] of ${JSON.stringify(groups)}){const ids=[];for(const url of urls)ids.push((await chrome.tabs.create({windowId:w.id,url,active:false})).id);const g=await chrome.tabs.group({tabIds:ids,createProperties:{windowId:w.id}});await chrome.tabGroups.update(g,{title,color,collapsed:title!=="Work"})}
      await chrome.tabs.remove(old);})()`);
    const h = await chrome.openHelper();
    await h.run(`chrome.windows.update(app.windowId,{left:360,top:60,width:1240,height:800}).then(()=>1)`);
    await h.run(`app.loadIcons(),1`);   // visits each pinned site once, so every pin has its icon
    await chrome.until("icons", () => h.run(`/Loaded icons|already here/.test(view.doc.getElementById("toast").textContent)`), 90_000);
    await h.click(`([...view.doc.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t").textContent==="Spaces on GitHub").querySelector(".go"))`);
    await wait(4000);   // let the page finish loading
    const take = async (name) => {
      await h.mouse("mouseMoved", 4, 4);   // no hover buttons in the pictures
      await wait(900);
      await h.run(`view.doc.getElementById("toast").hidden=true;view.doc.getElementById("tip").hidden=true;view.doc.activeElement?.blur()`);
      await wait(400);
      const ws = windows();
      fs.writeFileSync(path.join(raw, `${name}.json`), JSON.stringify(ws));
      for (const w of ws) execFileSync("screencapture", ["-x", "-o", "-l", String(w.id), path.join(raw, `${name}-${w.id}.png`)]);
    };

    if (pass === "floating") {
      await h.run(`app.setOptions({place:"float"})`);
      await h.run(`app.windows.float()`);
      await wait(2500);
      if (process.env.DEBUG) console.log(JSON.stringify(windows()), JSON.stringify(await h.run(`chrome.windows.getAll().then(w=>w.map(x=>[x.id,x.type,x.state,x.left,x.top,x.width,x.height]))`)));
      await take("floating");
      return raw;
    }
    await take("docked");
    for (const t of ["MDN Web Docs", "Chrome extensions", "web.dev"]) await h.run(`(()=>{const r=[...view.doc.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t").textContent===${JSON.stringify(t)});app.pick(r,false)})()`);
    await take("chosen");
    await h.run(`app.clearPicks()`);
    const arc = path.join(profile, "StorableSidebar.json");
    execFileSync("node", [here("../tests/fixtures/make-arc.mjs"), "--rich", arc]);
    await h.run(`view.doc.getElementById("gear").click()`);
    await h.run(`[...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent==="Import from Arc").click()`);
    await wait(300);
    await h.upload("#sheet input[type=file]", arc);
    await take("import");
    await h.run(`view.doc.querySelector("#sheet header button").click()`);
    await h.run(`view.doc.getElementById("gear").click()`);
    await take("settings");
    return raw;
  } finally {
    await chrome.quit();
  }
}

const docked = process.env.ONLY === "floating" ? fs.mkdtempSync(path.join(os.tmpdir(), "spaces-shots-")) : await shoot("docked");
const floating = await shoot("floating");
for (const f of fs.readdirSync(floating)) fs.copyFileSync(path.join(floating, f), path.join(docked, f));
console.log(docked);
