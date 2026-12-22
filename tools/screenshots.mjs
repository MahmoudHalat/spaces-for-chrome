// Makes the README's screenshots: a real Chrome window, with made-up spaces and made-up sites.
// Needs macOS (it uses the system's window capture) and opens a visible Chrome for a minute.
//   node tools/screenshots.mjs        writes docs/images/*.png
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { launch, wait } from "../tests/chrome/driver.js";

const OUT = new URL("../docs/images/", import.meta.url).pathname.replace(/%20/g, " ");
const WINS = path.join(os.tmpdir(), "spaces-wins");
execFileSync("swiftc", ["-O", "-o", WINS, new URL("wins.swift", import.meta.url).pathname.replace(/%20/g, " ")]);

// ---- Made-up sites: http://<name>.example, each with a title, a colour and a letter for its icon.
const SITES = {
  inbox: ["Inbox (3) – Mailbox", 210, "M"], calendar: ["Calendar – Week 51", 4, "C"], chat: ["Chat – #general", 280, "C"], music: ["Focus playlist", 330, "♪"],
  roadmap: ["Q1 roadmap – Planner", 250, "P"], components: ["Components – Design system", 300, "D"], tokens: ["Colour tokens – Design system", 300, "D"],
  standup: ["Standup notes – Docs", 200, "D"], hiring: ["Hiring plan – Docs", 200, "D"], planning: ["2027 planning – Docs", 200, "D"],
  review: ["Pull request #482: Faster sync – Code", 140, "<"], analytics: ["Analytics – Last 30 days", 30, "A"], launch: ["Launch checklist – Planner", 250, "P"],
  research: ["User interviews – Notes", 45, "N"], vendors: ["Vendor comparison – Sheets", 120, "S"], budget: ["Household budget – Sheets", 120, "S"],
  recipes: ["Weeknight recipes", 15, "R"], trip: ["Weekend in the mountains – Notes", 45, "N"], garden: ["Garden plan – Notes", 45, "N"],
  landing: ["Landing page draft – Site builder", 170, "S"], ideas: ["Feature ideas – Board", 60, "B"], essay: ["The case for slow software – Reader", 20, "R"],
};
const page = (name) => {
  const [title, hue, letter] = SITES[name] ?? [name, 0, "?"];
  return `<!doctype html><meta charset=utf-8><title>${title}</title><link rel=icon href=/icon.svg><style>
  body{margin:0;font:15px/1.5 -apple-system,sans-serif;color:#1d2433;background:#f6f7f9}header{height:56px;display:flex;align-items:center;gap:12px;padding:0 28px;background:hsl(${hue} 55% 42%);color:#fff;font-weight:600}
  header i{width:28px;height:28px;border-radius:7px;background:#fff3;display:grid;place-items:center;font-style:normal}main{display:grid;grid-template-columns:220px 1fr;gap:28px;padding:28px}
  nav div,article div{height:12px;border-radius:6px;background:#dfe3ea;margin:0 0 16px}nav div:nth-child(odd){width:70%}article h1{font-size:26px;margin:0 0 18px}
  article div:nth-child(3n){width:82%}article div:nth-child(4n){width:64%}.card{height:120px;border-radius:12px;background:#fff;box-shadow:0 1px 3px #0001;margin:0 0 18px}</style>
  <header><i>${letter}</i>${title.split(" – ").at(-1)}</header><main><nav>${"<div></div>".repeat(9)}</nav><article><h1>${title.split(" – ")[0]}</h1>${"<div></div>".repeat(5)}<section class=card></section>${"<div></div>".repeat(6)}</article></main>`;
};
// https with a certificate that only this test Chrome trusts, so the address bar looks normal.
const certs = fs.mkdtempSync(path.join(os.tmpdir(), "spaces-cert-")), key = path.join(certs, "key.pem"), cert = path.join(certs, "cert.pem");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=example", "-addext", "subjectAltName=DNS:*.example"], { stdio: "ignore" });
const spki = execSync(`openssl x509 -in "${cert}" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64`).toString().trim();
const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
  const name = req.headers.host.split(".")[0], [, hue = 0, letter = "?"] = SITES[name] ?? [];
  if (req.url === "/icon.svg") {
    res.setHeader("content-type", "image/svg+xml");
    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="hsl(${hue} 60% 48%)"/><text x="16" y="22" font-family="-apple-system,Helvetica" font-weight="700" font-size="17" fill="#fff" text-anchor="middle">${letter.replace("<", "&lt;")}</text></svg>`);
  }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end(page(name));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const port = server.address().port, url = (name) => `https://${name}.example/`;

// ---- Made-up spaces
let n = 0;
const link = (name, title = SITES[name][0].split(" – ")[0]) => ({ id: `l${++n}`, type: "link", title, url: url(name) });
const folder = (title, children, open = true) => ({ id: `f${++n}`, type: "folder", title, open, children });
const state = {
  version: 1, createdAt: Date.now(), lastBackupAt: Date.now(), currentId: "work",
  favourites: [link("inbox", "Mail"), link("calendar", "Calendar"), link("chat", "Chat"), link("music", "Music")],
  spaces: [
    { id: "work", name: "Work", icon: "💼", color: "cyan", pins: [link("roadmap", "Q1 roadmap"), folder("Design system", [link("components", "Components"), link("tokens", "Colour tokens")]), folder("Team", [link("standup", "Standup notes"), link("hiring", "Hiring plan")], false)] },
    { id: "home", name: "Home", icon: "🏡", color: "green", pins: [link("budget", "Household budget"), link("recipes", "Weeknight recipes")] },
    { id: "side", name: "Side project", icon: "🚀", color: "orange", pins: [link("landing", "Landing page"), link("ideas", "Feature ideas")] },
    { id: "reading", name: "Reading", icon: "📚", color: "purple", pins: [link("essay", "The case for slow software")] },
  ],
};
const groups = [["Work", "cyan", ["roadmap", "components", "planning", "review", "analytics"]], ["🔔Draft launch email", "red", ["launch"]], ["⌛Summarise interviews", "yellow", ["research"]], ["✅Compare vendors", "orange", ["vendors"]], ["Home", "green", ["trip", "garden"]]];

// ---- A Chrome with vertical tabs, dark, at a set size
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "spaces-shots-"));
fs.mkdirSync(path.join(profile, "Default"));
fs.writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({ browser: { theme: { color_scheme: 2 } }, signin: { allowed: false }, vertical_tabs: { enabled: true, enabled_first_time: true, collapsed_state: false }, bookmark_bar: { show_on_all_tabs: false, show_tab_groups: false }, auto_pin_new_tab_groups: false }));
const chrome = await launch({ profile, headful: true, args: [`--host-resolver-rules=MAP *.example 127.0.0.1:${port}`, `--ignore-certificate-errors-spki-list=${spki}`, "--test-type", "--hide-crash-restore-bubble"] });
const windows = () => execFileSync(WINS, [String(chrome.pid)]).toString().trim().split("\n").filter(Boolean).map((l) => { const [id, layer, x, y, w, h] = l.split(" ").map(Number); return { id, layer, x, y, w, h }; });
const capture = (win, file) => execFileSync("screencapture", ["-x", "-o", "-l", String(win.id), file]);

try {
  await chrome.worker(`(async()=>{await chrome.storage.local.set(${JSON.stringify({ state, options: { place: "dock", look: "dark" }, adoptAsked: true, offer: { groups: [], seen: "x" } })});
    const w=(await chrome.windows.getAll({windowTypes:["normal"]}))[0],old=(await chrome.tabs.query({windowId:w.id})).map(t=>t.id);
    await chrome.windows.update(w.id,{left:300,top:70,width:1280,height:820});
    for(const [title,color,names] of ${JSON.stringify(groups.map(([t, c, s]) => [t, c, s.map(url)]))}){const ids=[];for(const u of names)ids.push((await chrome.tabs.create({windowId:w.id,url:u,active:false})).id);const g=await chrome.tabs.group({tabIds:ids,createProperties:{windowId:w.id}});await chrome.tabGroups.update(g,{title,color,collapsed:title!=="Work"})}
    await chrome.tabs.remove(old);})()`);
  await wait(1500);
  const h = await chrome.openHelper();
  await h.run(`app.loadIcons()`);   // visits the made-up sites once, so every pin has its icon
  await chrome.until("icons", () => h.run(`/Loaded icons/.test(view.doc.getElementById("toast").textContent)`), 60_000);
  await h.run(`view.doc.getElementById("toast").hidden=true`);
  await h.click(`([...view.doc.querySelectorAll(".row .go")].find(b=>b.textContent.includes("Pull request")))`);
  await h.idle(1200);
  const shots = {};

  // 1. Floating over Chrome's own tab list
  await h.run(`app.setOptions({place:"float"})`);
  await h.run(`app.windows.float()`);
  await wait(2500);
  await h.run(`view.doc.getElementById("toast").hidden=true`);
  await wait(500);
  shots.floating = windows();

  fs.mkdirSync(OUT, { recursive: true });
  const raw = path.join(profile, "raw");
  fs.mkdirSync(raw);
  for (const w of shots.floating) capture(w, path.join(raw, `floating-${w.layer}-${w.id}.png`));
  fs.writeFileSync(path.join(raw, "floating.json"), JSON.stringify(shots.floating));

  // 2. Settings, 3. Several chosen, 4. Import from Arc (made-up file): in the floating window
  const inPip = async (name, setup) => {
    await setup();
    await wait(900);
    await h.run(`view.doc.getElementById("tip").hidden=true;view.doc.activeElement?.blur()`);
    const pip = windows().find((w) => w.layer > 0);
    capture(pip, path.join(raw, `${name}.png`));
  };
  await inPip("settings", () => h.run(`view.doc.getElementById("gear").click()`));
  await h.run(`view.doc.querySelector("#sheet header button").click()`);
  await inPip("chosen", async () => {
    for (const t of ["Components", "Colour tokens"]) await h.run(`(()=>{const r=[...view.doc.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t").textContent===${JSON.stringify(t)});app.pick(r,false)})()`);
  });
  await h.run(`app.clearPicks()`);
  const arc = path.join(profile, "StorableSidebar.json");
  execFileSync("node", [new URL("../tests/fixtures/make-arc.mjs", import.meta.url).pathname.replace(/%20/g, " "), "--rich", arc]);
  await inPip("import", async () => {
    await h.run(`view.doc.getElementById("gear").click()`);
    await h.run(`[...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent==="Import from Arc").click()`);
    await wait(300);
    await h.upload("#sheet input[type=file]", arc);
  });
  fs.writeFileSync(path.join(raw, "done"), "");
  console.log(raw);
} finally {
  await chrome.quit();
  server.close();
  fs.rmSync(certs, { recursive: true, force: true });
}
