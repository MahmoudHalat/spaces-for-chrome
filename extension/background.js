// Runs without a window. It places the docked helper beside Chrome, and records which tabs are open
// so they can be offered back after Chrome quits or crashes.
import { record } from "./lib/sessions.js";
import { cleanOptions } from "./lib/options.js";

const DOCKED = { dx: -208, dy: 0, width: 208, dHeight: 0 };
const MIN_HEIGHT = 240, ROOMY = 200, SHEET_WIDTH = 250;   // a sheet doesn't fit in less than ROOMY

const getHelper = async () => (await chrome.storage.session.get("helper")).helper ?? null;   // {windowId, popupId}
const getOptions = async () => cleanOptions((await chrome.storage.local.get("options")).options);
const getDocked = async () => ({ ...DOCKED, ...(await chrome.storage.local.get("placement")).placement?.docked });
const isTucked = async () => Boolean((await chrome.storage.session.get("tucked")).tucked);   // hidden behind Chrome while floating
const isWide = async () => Boolean((await chrome.storage.session.get("wide")).wide);   // widened while a sheet is open
async function saveDocked(docked) {
  const { placement } = await chrome.storage.local.get("placement");
  await chrome.storage.local.set({ placement: { ...placement, docked } });
}

// ---- The docked helper

let quietUntil = 0, roomLater = 0;   // while we move the helper ourselves, don't mistake it for the user's doing
const settled = (w) => w.state !== "minimized" && w.state !== "fullscreen";

async function place(popupId, main) {
  const { dx, dy, width: usual, dHeight } = await getDocked(), width = (await isWide()) ? Math.max(usual, SHEET_WIDTH) : usual;
  if (await isTucked()) {
    // While floating, the docked window waits behind Chrome's, out of sight, and moves with it.
    quietUntil = Date.now() + 700;
    return chrome.windows.update(popupId, { left: main.left + 40, top: main.top + 60, width, height: Math.max(MIN_HEIGHT, main.height - 120) }).catch(() => {});
  }
  const height = Math.max(MIN_HEIGHT, main.height + dHeight);
  quietUntil = Date.now() + 700;
  try {
    await chrome.windows.update(popupId, { left: main.left + dx, top: main.top + dy, width, height });
  } catch {
    // That spot is off screen. Sit just inside Chrome's edge instead; makeRoom then moves Chrome's edge aside.
    const left = dx < 0 ? main.left : main.left + main.width - width;
    await chrome.windows.update(popupId, { left, top: main.top, width, height }).catch(() => {});
  }
  if (width === usual) await makeRoom(popupId, main);   // not while it's widened for a moment to show a sheet
}

/**
 * Docked, Spaces sits beside Chrome, never under it: clicking Chrome would bring Chrome to the front and hide it,
 * and Chrome lets no window stay on top without taking the keyboard. So where they overlap, Chrome's edge moves aside.
 */
async function makeRoom(popupId, main) {
  const popup = await chrome.windows.get(popupId).catch(() => null);
  if (!popup || !settled(popup) || !settled(main)) return;
  const across = popup.left < main.left + main.width && popup.left + popup.width > main.left;
  const down = popup.top < main.top + main.height && popup.top + popup.height > main.top;
  if (!across || !down) return;
  const onLeft = popup.left + popup.width / 2 < main.left + main.width / 2;
  const left = onLeft ? popup.left + popup.width : main.left;
  const width = onLeft ? main.left + main.width - left : popup.left - main.left;
  if (width < 500) return;   // no room for both: leave Chrome alone
  // Remember the spot beside Chrome's new edge first: Chrome's move comes back as an event that places Spaces again.
  const was = await getDocked();
  await saveDocked({ ...was, dx: popup.left - left, dy: popup.top - main.top });
  quietUntil = Date.now() + 900;
  if (!(await chrome.windows.update(main.id, { state: "normal", left, width }).catch(() => null))) await saveDocked(was);
}

/** Opens the helper beside a Chrome window, or brings back the one that is already there. One at a time, so there is never a second. */
let docking = Promise.resolve();
function dock(windowId) {
  docking = docking.catch(() => {}).then(() => dockNow(windowId));
  return docking;
}

async function dockNow(windowId) {
  const open = await getHelper();
  if (open) {
    const popup = await chrome.windows.get(open.popupId).catch(() => null);
    if (popup && open.windowId === windowId) {
      // Tucked behind Chrome means it is floating; leave that alone.
      if (!(await isTucked())) await chrome.windows.update(popup.id, { focused: true }).catch(() => {});
      return;
    }
    if (popup) await chrome.windows.remove(popup.id).catch(() => {});
  }
  let main = await chrome.windows.get(windowId);
  const { dx, width } = await getDocked();
  if (settled(main) && main.left >= 0 && main.left + dx < 0) {
    // Make room at the left edge of the screen.
    await chrome.windows.update(windowId, { left: width, width: Math.max(500, main.width - (width - main.left)) }).catch(() => {});
    main = await chrome.windows.get(windowId);
  }
  quietUntil = Date.now() + 1500;
  const popup = await chrome.windows.create({ type: "popup", url: `helper.html?window=${windowId}`, focused: false, width, height: Math.max(MIN_HEIGHT, main.height) });
  await chrome.storage.session.set({ helper: { windowId, popupId: popup.id }, wide: false, tucked: false });
  if (settled(main)) await place(popup.id, main);
}

/** Puts the docked helper tight against one side of Chrome. */
async function lineUp(side) {
  const helper = await getHelper();
  if (!helper) return;
  const popup = await chrome.windows.get(helper.popupId), main = await chrome.windows.get(helper.windowId);
  const width = (await isWide()) ? (await getDocked()).width : popup.width;
  await saveDocked({ dx: side === "right" ? main.width : -width, dy: 0, width, dHeight: 0 });
  if (side === "left" && main.left >= 0 && main.left < width) {
    quietUntil = Date.now() + 700;
    await chrome.windows.update(main.id, { left: width, width: Math.max(500, main.width - (width - main.left)) }).catch(() => {});
  }
  await place(popup.id, await chrome.windows.get(main.id));
}

async function placeAgain() {
  const helper = await getHelper();
  if (!helper) return;
  const main = await chrome.windows.get(helper.windowId);
  if (settled(main)) await place(helper.popupId, main);
}

/** Hides the docked window behind Chrome's while floating, or puts it back beside Chrome. */
async function tuck(on) {
  const helper = await getHelper();
  if (!helper) return;
  await chrome.storage.session.set({ tucked: on });
  const main = await chrome.windows.get(helper.windowId).catch(() => null);
  if (!main) return;
  await chrome.windows.update(helper.popupId, { state: "normal" }).catch(() => {});
  if (settled(main)) await place(helper.popupId, main);
  if (on) await chrome.windows.update(main.id, { focused: true }).catch(() => {});
}

/** Gives a sheet room to be read, and takes it back afterwards. */
async function widen(on) {
  const helper = await getHelper();
  if (!helper || on === (await isWide()) || (on && (await getDocked()).width >= ROOMY)) return;
  await chrome.storage.session.set({ wide: on });
  const popup = await chrome.windows.get(helper.popupId), main = await chrome.windows.get(helper.windowId);
  if (settled(popup)) await place(popup.id, main);
}

chrome.action.onClicked.addListener((tab) => dock(tab.windowId));

chrome.windows.onBoundsChanged.addListener(async (w) => {
  const helper = await getHelper();
  if (!helper || !settled(w)) return;
  if (w.id === helper.windowId) {
    const popup = await chrome.windows.get(helper.popupId).catch(() => null);
    if (popup && settled(popup) && (await getOptions()).follow) await place(popup.id, w);
  } else if (w.id === helper.popupId && Date.now() > quietUntil) {
    const main = await chrome.windows.get(helper.windowId).catch(() => null);
    if (!main || !settled(main)) return;
    await saveDocked({ dx: w.left - main.left, dy: w.top - main.top, width: (await isWide()) ? (await getDocked()).width : w.width, dHeight: w.height - main.height });
    // He put Spaces over Chrome: once he lets go, Chrome makes room.
    clearTimeout(roomLater);
    roomLater = setTimeout(async () => { if (!(await isTucked()) && !(await isWide())) await makeRoom(w.id, await chrome.windows.get(main.id)); }, 500);
  }
});

async function openAtStart(delay = 1500) {
  await new Promise((done) => setTimeout(done, delay));
  if (!(await getOptions()).openAtStart || (await getHelper())) return;
  const main = (await chrome.windows.getAll({ windowTypes: ["normal"] })).find((w) => !w.incognito);
  if (main) await dock(main.id);
}
chrome.runtime.onStartup.addListener(() => openAtStart());

// On a Mac, Chrome keeps running with no windows. When the next one opens, bring the helper back too.
chrome.windows.onCreated.addListener(async (w) => {
  if (w.type !== "normal" || w.incognito || (await getHelper())) return;
  const others = (await chrome.windows.getAll({ windowTypes: ["normal"] })).filter((o) => o.id !== w.id && !o.incognito);
  if (!others.length) openAtStart(400);
});

chrome.commands.onCommand.addListener(async (_command, tab) => {
  if (!(await getHelper()) && tab) await dock(tab.windowId);   // an open helper handles shortcuts itself
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const work = {
    quiet: async () => { quietUntil = Date.now() + 1200; },
    place: placeAgain,
    tuck: () => tuck(Boolean(message.on)),
    widen: () => widen(Boolean(message.on)),
    lineUp: () => lineUp(message.side === "right" ? "right" : "left"),
    close: async () => { const helper = await getHelper(); if (helper) await chrome.windows.remove(helper.popupId).catch(() => {}); },
  }[message.type];
  if (!work) return;
  work().then(() => reply(true), () => reply(false));
  return true;
});

// ---- Recording open tabs

let timer = 0;
const closing = new Set();

async function snapshot() {
  const [tabs, groups] = await Promise.all([chrome.tabs.query({}), chrome.tabGroups.query({})]);
  const { iconWindow } = await chrome.storage.session.get("iconWindow");
  const mine = tabs.filter((t) => !t.incognito && t.windowId !== iconWindow), lists = [];
  for (const group of [...groups.filter((g) => g.windowId !== iconWindow), { id: -1, title: "", color: undefined }]) {
    const list = mine.filter((t) => t.groupId === group.id).map((t) => ({ title: t.title, url: t.pendingUrl || t.url }));
    if (list.length) lists.push({ title: group.title ?? "", color: group.color, tabs: list });
  }
  const { sessionId = crypto.randomUUID() } = await chrome.storage.session.get("sessionId");
  const { sessions = [] } = await chrome.storage.local.get("sessions");
  if (closing.size) return;
  const next = record(sessions, sessionId, lists), pages = (s) => JSON.stringify(s?.groups.map((g) => [g.title, g.color, g.tabs.map((t) => t.url)]));
  await chrome.storage.session.set({ sessionId, recorded: [...new Set(mine.filter((t) => /^https?:/.test(t.url)).map((t) => t.windowId))] });
  if (next !== sessions && !(sessions[0]?.id === sessionId && pages(sessions[0]) === pages(next[0]))) await chrome.storage.local.set({ sessions: next });
}

/** Waits a second for things to settle. Quitting closes tabs one by one, and those must stay in the record. */
function recordSoon() {
  if (timer) return;   // already due: a busy page can't keep putting it off
  timer = setTimeout(() => {
    timer = 0;
    if (!closing.size) snapshot().catch((error) => console.warn("Could not record tabs:", error.message));
  }, 1000);
}

for (const event of ["onCreated", "onMoved", "onAttached", "onReplaced"]) chrome.tabs[event].addListener(recordSoon);
chrome.tabs.onUpdated.addListener((_id, change) => { if (change.url || change.groupId !== undefined) recordSoon(); });
for (const event of ["onCreated", "onUpdated", "onRemoved"]) chrome.tabGroups[event].addListener(recordSoon);
chrome.tabs.onRemoved.addListener((_id, { windowId, isWindowClosing }) => {
  if (!isWindowClosing) return recordSoon();
  clearTimeout(timer);
  timer = 0;
  closing.add(windowId);
  setTimeout(() => { closing.delete(windowId); recordSoon(); }, 5000);
});

chrome.windows.onRemoved.addListener(async (id) => {
  const helper = await getHelper();
  if (helper && (id === helper.windowId || id === helper.popupId)) {
    await chrome.storage.session.remove("helper");
    if (id === helper.windowId) await chrome.windows.remove(helper.popupId).catch(() => {});
  }
  // Closing a window with pages in it ends that session, so its tabs can be offered back.
  const { recorded = [] } = await chrome.storage.session.get("recorded");
  if (recorded.includes(id)) await chrome.storage.session.set({ sessionId: crypto.randomUUID(), recorded: recorded.filter((w) => w !== id) });
});

recordSoon();

// For the tests, and for trying things in the console.
Object.assign(self, { dock, openAtStart, snapshot });
