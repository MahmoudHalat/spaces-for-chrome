// Drives a real Chrome with its own temporary profile, over the debugging pipe. Never touches the user's Chrome.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Every Chrome a test starts is closed when its file ends, even after a failure or a timeout:
// one left open keeps the test run alive for ever.
const running = new Set();
const killAll = () => { for (const c of running) c.kill("SIGKILL"); };
test.after(killAll);
process.on("exit", killAll);
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const EXTENSION = fileURLToPath(new URL("../../extension", import.meta.url));
// GitHub's shared machines are slow: every fixed wait there is twice as long. Locally they stay short and strict.
const SLOW = process.env.CI ? 2 : 1;
export const wait = (ms) => new Promise((done) => setTimeout(done, ms * SLOW));

/** Small pages on made-up sites: http://<site>.localhost:<port>/<path> */
export async function startSites() {
  const server = http.createServer((request, response) => {
    const site = request.headers.host.split(".")[0], title = decodeURIComponent(request.url.slice(1)) || site;
    if (site.startsWith("hang")) return;   // a server that never answers
    if (request.url === "/favicon.ico") {
      response.setHeader("content-type", "image/svg+xml");
      const hue = [...site].reduce((n, c) => n + c.charCodeAt(0) * 37, 0) % 360;
      return response.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 60% 50%)"/></svg>`);
    }
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(`<!doctype html><title>${title.replace(/[<&]/g, (c) => `&#${c.charCodeAt(0)};`)}</title><link rel="icon" href="/favicon.ico" type="image/svg+xml"><h1>${site}</h1><input>${site === "flash" ? '<script>let n=0;setInterval(()=>{document.title="New message "+n++},300)</script>' : ""}`);
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address();
  return { url: (site, rest = "") => `http://${site}.localhost:${port}/${rest}`, stop: () => { server.closeAllConnections(); server.close(); } };
}

export async function launch({ profile = fs.mkdtempSync(path.join(os.tmpdir(), "spaces-test-")), headful = Boolean(process.env.HEADFUL), dark = true, restore = false, args = [] } = {}) {
  fs.mkdirSync(path.join(profile, "Default"), { recursive: true });
  const preferences = path.join(profile, "Default", "Preferences");
  if (!fs.existsSync(preferences)) fs.writeFileSync(preferences, JSON.stringify({ browser: { theme: { color_scheme: dark ? 2 : 1 } }, signin: { allowed: false } }));
  const chrome = spawn(CHROME, [`--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--disable-sync", "--remote-debugging-pipe", "--enable-unsafe-extension-debugging",
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--host-resolver-rules=MAP *.google.com 127.0.0.1:9, MAP google.com 127.0.0.1:9, MAP meet.new 127.0.0.1:9", ...args, ...(headful ? [] : ["--headless=new", "--screen-info={1600x1000}", "--window-size=1100,760"]), ...(restore ? ["--restore-last-session"] : ["about:blank"])], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const exited = new Promise((done) => chrome.on("exit", done));
  running.add(chrome); chrome.on("exit", () => running.delete(chrome));

  let lastId = 0, buffer = "";
  const waiting = new Map(), listeners = [];
  chrome.stdio[3].on("error", () => {});
  chrome.stdio[4].on("data", (chunk) => {
    buffer += chunk;
    for (let end; (end = buffer.indexOf("\0")) >= 0; buffer = buffer.slice(end + 1)) {
      const message = JSON.parse(buffer.slice(0, end));
      if (message.id) { waiting.get(message.id)?.(message); waiting.delete(message.id); }
      else for (const listen of listeners) listen(message);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((done, failed) => {
    const id = ++lastId, limit = setTimeout(() => { waiting.delete(id); failed(new Error(`${method} got no answer in 15 s: ${JSON.stringify(params).slice(0, 200)}`)); }, 15_000);
    waiting.set(id, (m) => { clearTimeout(limit); if (m.error) failed(new Error(`${method}: ${m.error.message}`)); else done(m.result); });
    chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  const { id: extensionId } = await send("Extensions.loadUnpacked", { path: EXTENSION });
  const errors = [];
  listeners.push((m) => {
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.description ?? a.value).join(" "));
  });
  const targets = async () => (await send("Target.getTargets", { filter: [{}] })).targetInfos;
  const attach = async (targetId) => {
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Runtime.enable", {}, sessionId).catch(() => {});
    return sessionId;
  };
  const run = async (session, code) => {
    const r = await send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true, userGesture: true }, session);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (what, check, ms = 8000) => {
    const end = Date.now() + ms;
    for (;;) {
      const value = await check();
      if (value) return value;
      if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
      await wait(60);
    }
  };

  const api = {
    profile, errors, extensionId, send, until, wait, pid: chrome.pid,
    async worker(code) {
      const target = await until("the background worker", async () => (await targets()).find((t) => t.type === "service_worker" && t.url.includes(extensionId)) ?? (await send("Target.createTarget", { url: `chrome-extension://${extensionId}/manifest.json` }).then(({ targetId }) => wait(300).then(() => send("Target.closeTarget", { targetId }))).then(() => null, () => null)));
      const session = await attach(target.targetId);
      await until("the background worker's APIs", () => run(session, `typeof chrome !== "undefined" && Boolean(chrome.storage && self.dock)`).catch(() => false));
      return run(session, code);
    },
    /** Tells Spaces that Chrome has just started, as Chrome does when Spaces is installed for good, and waits for the helper it opens. */
    async startup() {
      await api.worker(`chrome.runtime.onStartup.dispatch()`);
      return api.helper();
    },
    /** Opens the docked helper beside the main window and waits for it. */
    async openHelper() {
      await api.worker(`(async()=>{const w=(await chrome.windows.getAll({windowTypes:["normal"]}))[0];await chrome.windows.update(w.id,{left:240,top:40,width:1100,height:760});await self.dock(w.id)})()`);
      return api.helper();
    },
    async helper() {
      const target = await until("the helper", async () => (await targets()).find((t) => t.type === "page" && t.url.includes(`${extensionId}/helper.html`)), 12_000);
      const session = await attach(target.targetId);
      // Chrome follows the Mac's own light or dark setting here, so the one the test asked for is set on the page.
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] }, session);
      await until("the helper to be ready", () => run(session, `document.documentElement.dataset.ready==="true"`).catch(() => false));
      const h = (code) => run(session, code);
      const at = (selector) => h(`(()=>{const e=typeof ${JSON.stringify(selector)}==="string"?(${selector.startsWith("(") ? selector : `document.querySelector(${JSON.stringify(selector)})`}):null;if(!e)throw new Error("nothing at "+${JSON.stringify(selector)});for(let d=e.closest("details:not([open])");d;d=d.parentElement.closest("details:not([open])"))d.open=true;e.scrollIntoView({block:"nearest",behavior:"instant"});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2,w:b.width,h:b.height,left:b.left,top:b.top}})()`);
      const mouse = (type, x, y, more = {}) => send("Input.dispatchMouseEvent", { type, x, y, ...more }, session);
      const tools = {
        session, run: h, at, mouse,
        idle: async (ms = 250) => { await wait(ms); await until("the helper to settle", () => h("!app.carousel.busy")); await h("app.draw()"); },
        async click(selector, button = "left") {
          const p = await at(selector);
          await mouse("mouseMoved", p.x, p.y);
          await mouse("mousePressed", p.x, p.y, { button, clickCount: 1 });
          await mouse("mouseReleased", p.x, p.y, { button, clickCount: 1 });
        },
        async drag(from, to, { dx = 0, dy = 0, part = 0.5 } = {}) {
          const a = await at(from);
          await mouse("mouseMoved", a.x, a.y);
          await mouse("mousePressed", a.x, a.y, { button: "left", clickCount: 1 });
          await mouse("mouseMoved", a.x, a.y + 8, { button: "left", buttons: 1 });
          const b = await at(to), end = { x: b.x + dx, y: b.top + b.h * part + dy };
          for (let i = 1; i <= 6; i++) { await mouse("mouseMoved", a.x + ((end.x - a.x) * i) / 6, a.y + ((end.y - a.y) * i) / 6, { button: "left", buttons: 1 }); await wait(15); }
          await mouse("mouseReleased", end.x, end.y, { button: "left", clickCount: 1 });
        },
        async key(key, more = {}) {
          const codes = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Tab: 9, " ": 32 };
          const event = { key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: codes[key] ?? 0, ...(key === "Enter" ? { text: "\r" } : {}), ...more };
          await send("Input.dispatchKeyEvent", { type: "keyDown", ...event }, session);
          await send("Input.dispatchKeyEvent", { type: "keyUp", ...event }, session);
        },
        type: (text) => send("Input.insertText", { text }, session),
        /** Plays trackpad movement, [ms, dx, dy] each, on the helper wherever it is. */
        // Each event is stamped with its planned time, as a trackpad's hardware time would be, so late timers on a slow machine don't change the gesture.
        swipe: (events, on = "home") => h(`(async()=>{const e=${JSON.stringify(events)},el=()=>document.getElementById(${JSON.stringify(on)}),W=window,gaps=[];let last=0,go=true;const tick=n=>{if(last)gaps.push(n-last);last=n;if(go)W.requestAnimationFrame(tick)};W.requestAnimationFrame(tick);const t0=W.performance.now();await Promise.all(e.map(([t,x,y])=>new Promise(r=>setTimeout(()=>{const w=new W.WheelEvent("wheel",{deltaX:x,deltaY:y,bubbles:true,cancelable:true});Object.defineProperty(w,"timeStamp",{value:t0+t});el().dispatchEvent(w);r()},t))));await new Promise(r=>setTimeout(r,600));go=false;return Math.round(Math.max(...gaps))})()`),
        /** Puts a file into a file field, as if chosen in the dialog. */
        async upload(selector, file) {
          await until("the file field", () => h(`Boolean(document.querySelector(${JSON.stringify(selector)}))`));
          const { result } = await send("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(selector)})` }, session);
          await send("DOM.setFileInputFiles", { files: [file], objectId: result.objectId }, session);
        },
        async shot(name) {
          const { data } = await send("Page.captureScreenshot", { format: "png" }, session);
          fs.mkdirSync("tmp", { recursive: true });
          fs.writeFileSync(`tmp/${name}.png`, Buffer.from(data, "base64"));
        },
        /** What matters, in one look: spaces, current one, and Chrome's own view of it. */
        look: () => h(`(async()=>{await app.draw();const w=app.windowId,ts=await chrome.tabs.query({windowId:w}),gs=await chrome.tabGroups.query({windowId:w}),a=ts.find(t=>t.active),g=i=>gs.find(g=>g.id===i)?.title??"none",page=document.querySelectorAll(".page")[app.state.spaces.indexOf(app.space)],bar=page.querySelector(".bar");const rows=[...page.querySelectorAll(".row")].filter(r=>{for(let s=r.closest(".slot");s;s=s.parentElement.closest(".slot"))if(!s.hasAttribute("data-open"))return false;return true}),name=r=>r.querySelector(".t").textContent+(r.classList.contains("on")?"*":"")+(r.classList.contains("faded")?"-":"");return {space:app.space.name,spaces:app.state.spaces.map(s=>s.name),url:a?.pendingUrl||a?.url,title:a?.title,activeIn:a?g(a.groupId):null,tabs:ts.length,loose:ts.filter(t=>t.groupId===-1).length,asleep:ts.filter(t=>t.discarded).length,groups:gs.map(g=>g.title),expanded:gs.filter(g=>!g.collapsed).map(g=>g.title),order:[...new Set(ts.map(t=>g(t.groupId)))],pins:rows.filter(r=>r.compareDocumentPosition(bar)&4).map(name),open:rows.filter(r=>r.compareDocumentPosition(bar)&2).map(name),favs:[...document.querySelectorAll("#favs button")].map(b=>b.getAttribute("aria-label")+(b.classList.contains("on")?"*":"")),toast:document.getElementById("toast").hidden?"":document.getElementById("toast").firstElementChild.textContent}})()`),
      };
      return tools;
    },
    async quit() {
      await send("Browser.close").catch(() => {});
      await Promise.race([exited, wait(5000)]);
      if (chrome.exitCode === null) chrome.kill("SIGKILL");
    },
    async crash() {
      chrome.kill("SIGKILL");
      await exited;
    },
    async stop() {
      if (chrome.exitCode === null && !chrome.signalCode) await api.crash();
      await wait(100);
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
  return api;
}

/** Sample spaces: Work (favourites, a folder, pins), Home, Play. */
export function sample(sites) {
  const link = (id, site, rest = "") => ({ id, type: "link", title: site[0].toUpperCase() + site.slice(1), url: sites.url(site, rest) });
  return {
    version: 1, createdAt: Date.now(), lastBackupAt: null, currentId: "work", favourites: [link("fav-mail", "mail"), link("fav-hub", "hub")],
    spaces: [
      { id: "work", name: "Work", icon: "👨‍🚀", color: "cyan", pins: [link("p-alpha", "alpha"), { id: "f-clients", type: "folder", title: "Clients", open: true, children: [link("p-beta", "beta"), link("p-gamma", "gamma")] }, { id: "f-docs", type: "folder", title: "Docs", open: false, children: [link("p-delta", "delta")] }] },
      { id: "home", name: "Home", icon: "🌎", color: "blue", pins: [link("p-maps", "maps"), link("p-delta2", "delta")] },
      { id: "play", name: "Play", icon: "🚀", color: "orange", pins: [] },
    ],
  };
}

/** Chrome with the sample spaces saved and a few tabs open, ready to test. */
export async function ready(sites, { state = sample(sites), tabs = [["Work", "cyan", ["alpha", "one", "two"]], ["Home", "blue", ["maps", "three"]]], options = {}, ...how } = {}) {
  const chrome = await launch(how);
  try {
  await chrome.worker(`(async()=>{await chrome.storage.local.set(${JSON.stringify({ state, options, adoptAsked: true })});const w=(await chrome.windows.getAll({windowTypes:["normal"]}))[0].id,old=(await chrome.tabs.query({windowId:w})).map(t=>t.id);for(const [title,color,urls] of ${JSON.stringify(tabs.map(([t, c, s]) => [t, c, s.map((x) => sites.url(...[x].flat()))]))}){const ids=[];for(const url of urls)ids.push((await chrome.tabs.create({windowId:w,url,active:false})).id);const g=await chrome.tabs.group({tabIds:ids,createProperties:{windowId:w}});await chrome.tabGroups.update(g,{title,color,collapsed:title!=="Work"})}const first=(await chrome.tabs.query({windowId:w})).find(t=>!old.includes(t.id));if(first){await chrome.tabs.update(first.id,{active:true});for(const id of old)await chrome.tabs.remove(id).catch(()=>{})}})()`);
    return { chrome, helper: await chrome.openHelper() };
  } catch (error) {
    await chrome.stop();
    throw error;
  }
}
