// Takes the README's pictures in a real, visible Chrome, with a fresh profile that has never signed in anywhere.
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
const wiki = (page) => `https://en.wikipedia.org/wiki/${page}`;

// Each space, the pages open in it, and the one that shows (always its first pin).
const CARINA = "https://esawebb.org/images/weic2205a/zoomable/";   // Image: NASA, ESA, CSA, and STScI
const SPACES = [
  { id: "space", name: "Stargazing", icon: "🔭", color: "purple", open: ["https://apod.nasa.gov/apod/astropix.html", "https://stellarium-web.org/"], pins: [
    link("Cosmic Cliffs", CARINA), link("NASA", "https://www.nasa.gov/"),
    folder("Nebulae", [link("Orion", wiki("Orion_Nebula")), link("Tarantula", "https://science.nasa.gov/mission/webb/"), link("Ring", "https://esahubble.org/")]),
    folder("Gear", [link("Telescopes", wiki("Telescope")), link("Filters", wiki("Astronomical_filter"))], false),
  ] },
  { id: "work", name: "Work", icon: "💼", color: "blue", open: ["https://docs.stripe.com/", "https://news.ycombinator.com/"], pins: [
    link("Linear", "https://linear.app/"), link("Figma", "https://www.figma.com/"),
    folder("Docs", [link("MDN Web Docs", "https://developer.mozilla.org/en-US/"), link("Chrome extensions", "https://developer.chrome.com/docs/extensions"), link("web.dev", "https://web.dev/")]),
    folder("Launch", [link("Product Hunt", "https://www.producthunt.com/")], false),
  ] },
  { id: "trip", name: "Morocco trip", icon: "✈️", color: "orange", open: ["https://www.openstreetmap.org/", wiki("Marrakesh")], pins: [
    link("Morocco guide", "https://www.lonelyplanet.com/destinations/morocco"), link("Getting around", "https://www.rome2rio.com/"),
    folder("Cities", [link("Chefchaouen", wiki("Chefchaouen")), link("Fez", "https://en.wikivoyage.org/wiki/Fez"), link("Essaouira", "https://en.wikivoyage.org/wiki/Essaouira")]),
    folder("Food", [link("Tagine", wiki("Tajine")), link("Mint tea", wiki("Maghrebi_mint_tea"))], false),
  ] },
  { id: "home", name: "Home", icon: "🌿", color: "green", open: ["https://www.ifixit.com/", wiki("Monstera_deliciosa")], pins: [
    link("Sourdough", "https://www.kingarthurbaking.com/"), link("Plant care", "https://www.rhs.org.uk/plants"),
    folder("Recipes", [link("Weeknight dinners", "https://www.seriouseats.com/"), link("Bread", wiki("Bread")), link("Soups", "https://www.bbcgoodfood.com/")]),
    folder("Garden", [link("Olive tree", wiki("Olive")), link("Fig", wiki("Common_fig"))], false),
  ] },
];
const CLAUDE = [
  ["🔔Plan the route", wiki("Fez,_Morocco")],
  ["⌛Compare flights", wiki("Casablanca")],
  ["✅Find a riad", wiki("Riad_(architecture)")],
];
const state = {
  version: 1, createdAt: Date.now(), lastBackupAt: Date.now(), currentId: SPACES[0].id,
  favourites: [link("GitHub", "https://github.com/"), link("YouTube", "https://www.youtube.com/"), link("Wikipedia", wiki("Main_Page")), link("Figma", "https://www.figma.com/")],
  spaces: SPACES.map(({ open, ...space }) => space),
};
const groups = [...SPACES.map((s) => [s.name, s.color, [s.pins[0].url, ...s.open]]), ...CLAUDE.map(([title, url]) => [title, "grey", [url]])];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "spaces-shots-"));
fs.mkdirSync(path.join(profile, "Default"));
// Vertical tabs, dark, with Chrome's own list folded to icons, as the guide suggests.
fs.writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({ browser: { theme: { color_scheme: 2 } }, signin: { allowed: false }, vertical_tabs: { enabled: true, enabled_first_time: true, collapsed_state: true }, bookmark_bar: { show_on_all_tabs: false, show_tab_groups: false }, auto_pin_new_tab_groups: false, translate: { enabled: false } }));
const chrome = await launch({ profile, headful: true, args: ["--test-type", "--hide-crash-restore-bubble", "--lang=en-US"] });
const windows = () => execFileSync(WINS, [String(chrome.pid)]).toString().trim().split("\n").filter(Boolean).map((l) => { const [id, layer, x, y, w, h] = l.split(" ").map(Number); return { id, layer, x, y, w, h }; });
const raw = path.join(profile, "raw");
fs.mkdirSync(raw);
try {
  await chrome.worker(`(async()=>{await chrome.storage.local.set(${JSON.stringify({ state, options: { look: "dark", tint: 1.5 }, adoptAsked: true, offer: { groups: [], seen: "x" } })});
    const w=(await chrome.windows.getAll({windowTypes:["normal"]}))[0],old=(await chrome.tabs.query({windowId:w.id})).map(t=>t.id);
    for(const [title,color,urls] of ${JSON.stringify(groups)}){const ids=[];for(const url of urls)ids.push((await chrome.tabs.create({windowId:w.id,url,active:false})).id);const g=await chrome.tabs.group({tabIds:ids,createProperties:{windowId:w.id}});await chrome.tabGroups.update(g,{title,color,collapsed:title!==${JSON.stringify(SPACES[0].name)}})}
    await chrome.tabs.remove(old);})()`);
  const h = await chrome.openHelper();
  await h.run(`chrome.windows.update(app.windowId,{left:360,top:60,width:860,height:676}).then(()=>1)`);
  // Visits each pinned site once, so every pin has its icon. A site that was slow gets another go.
  for (let i = 0; i < 3 && await h.run(`app.iconsMissing().length`); i++) {
    await h.run(`app.loadIcons(),1`);
    await chrome.until("icons", () => h.run(`/Loaded icons/.test(document.getElementById("toast").textContent)`), 90_000);
  }
  for (const [i, space] of SPACES.entries()) {
    await h.click(`#spaces button:nth-of-type(${i + 1})`);
    await wait(1200);
    await h.click(`([...document.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t")?.textContent===${JSON.stringify(space.pins[0].title)}).querySelector(".go"))`);
    await wait(5000);   // let the page finish loading
    if (space.pins[0].url === CARINA) {   // zoom in until the picture fills the window
      const page = (await chrome.send("Target.getTargets", { filter: [{}] })).targetInfos.find((x) => x.type === "page" && x.url === CARINA);
      const { sessionId } = await chrome.send("Target.attachToTarget", { targetId: page.targetId, flatten: true });
      for (let k = 0; k < 3; k++) { await chrome.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 420, y: 330, deltaX: 0, deltaY: -120 }, sessionId); await wait(300); }
      await wait(4000);   // the sharper tiles arrive
    }
    await h.mouse("mouseMoved", 4, 4);   // no hover buttons in the pictures
    await wait(900);
    await h.run(`document.getElementById("toast").hidden=true;document.getElementById("tip").hidden=true;document.activeElement?.blur()`);
    await wait(400);
    const ws = windows();
    fs.writeFileSync(path.join(raw, `${space.id}.json`), JSON.stringify(ws));
    for (const w of ws) execFileSync("screencapture", ["-x", "-o", "-l", String(w.id), path.join(raw, `${space.id}-${w.id}.png`)]);
  }
} finally {
  await chrome.quit();
}
console.log(raw);
