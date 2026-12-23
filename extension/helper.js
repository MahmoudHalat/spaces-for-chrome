// The helper: holds what is saved, listens to Chrome, and redraws.
import * as S from "./lib/state.js";
import { Browser, addressOf, keyOf, mayClose } from "./lib/browser.js";
import { accountChosen, startsMeeting, withAccount } from "./lib/accounts.js";
import { covers, host, isSafe, same } from "./lib/links.js";
import { countTabs, missing, nextOffer } from "./lib/sessions.js";
import { cleanOptions } from "./lib/options.js";
import { $, describe, el, iconButton, svg } from "./ui/dom.js";
import { carousel } from "./ui/carousel.js";
import { glide, makePage } from "./ui/motion.js";
import { drawClaude, drawFavourites, drawHits, drawOthers, drawSpace } from "./ui/list.js";
import { drawBar, fit, mark, watchBar } from "./ui/spacesbar.js";
import { isDragging, watchDrags } from "./ui/drag.js";
import { closeMenu, menuIsOpen, menuKeys } from "./ui/menu.js";
import { closeSheet, HUES, importSheet, openSheetName, backUp, restoreSheet, settings, sheetIsOpen } from "./ui/sheets.js";
import { setTip, watchTips } from "./ui/tips.js";
import { clearPicks, drawPicks, pick, picked, sweep } from "./ui/pick.js";

const MONTH = 30 * 24 * 3600 * 1000;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const windowId = Number(new URLSearchParams(location.search).get("window")) || (await chrome.windows.getCurrent()).id;

const app = {
  windowId,
  state: null,
  options: null,
  browser: new Browser(windowId, () => app.state),
  carousel: null,
  iconPages: new Map(),   // site → a page on it whose icon Chrome has
  reordering: false,

  get space() {
    return app.state.spaces.find((s) => s.id === app.state.currentId);
  },
  /** The space as it is now. A menu or row may hold it from before the last change. */
  fresh: (space) => space && (app.state.spaces.find((s) => s.id === space.id) ?? null),

  // ---- Saving

  async save() {
    try {
      await chrome.storage.local.set({ state: app.state });
    } catch {
      // Out of room. Spaces and pins matter more than the record of old tabs.
      await chrome.storage.local.remove(["sessions", "iconPages"]);
      await chrome.storage.local.set({ state: app.state }).catch(() => app.toast("Couldn't save. Back up from Settings now, so nothing is lost."));
    }
  },
  saveOptions: () => chrome.storage.local.set({ options: app.options }),
  setOptions(change) {
    app.options = cleanOptions({ ...app.options, ...change });
    app.saveOptions();
    drawTheme();
    draw();
  },
  preview(change) {
    Object.assign(app.options, change);
    drawTheme();
  },

  /** Makes a change to the saved spaces. If it isn't allowed, says why and changes nothing. `undo` reverses just this change. */
  change(make, message = null, undo = null) {
    const before = app.state;
    try {
      const next = make(before), checked = S.validate(next);
      // Never save something that couldn't be read back at the next start.
      if (!checked.ok) throw new Error(`That can't be done: ${checked.error}`);
      app.state = next;
    } catch (error) {
      app.toast(error.message);
      return false;
    }
    app.save();
    if (undoWhole) app.forgetUndo();   // that undo would take this change with it
    syncGroups(before);
    draw();
    if (message) app.toast(message, undo && (() => app.change(undo)));
    return true;
  },

  /** Swaps in a whole state, for undo, import and restore. Stays in the current space unless told to go elsewhere. */
  async replaceState(next, { go = null } = {}) {
    if (undoWhole) app.forgetUndo();
    const before = app.state, here = next.spaces.some((s) => s.id === before.currentId) ? before.currentId : next.currentId;
    app.state = { ...next, currentId: here };
    await app.save();
    syncGroups(before);
    await draw();
    const index = app.state.spaces.findIndex((s) => s.id === (go ?? here));
    if (app.state.spaces[index].id !== before.currentId) await arrive(index);
    else app.carousel.sync(index);
  },

  /** Import may drop the empty first space. Any tabs in its group move to the space shown next. */
  async finishImport(next) {
    const gone = app.state.spaces.filter((s) => !next.spaces.some((n) => n.id === s.id)).map((s) => app.browser.groupFor(s)?.id);
    const strays = app.browser.tabs.filter((t) => t.groupId !== -1 && gone.includes(t.groupId));
    firstRun = false;
    await app.browser.put(strays.map((t) => t.id), next.spaces.find((s) => s.id === next.currentId));
    await app.replaceState(next, { go: next.currentId });
  },

  // ---- Pins and tabs

  async openPin(link, space) {
    space = app.fresh(space);
    if (space && space !== app.space) await arrive(app.state.spaces.indexOf(space));
    // Google opens in this space's own account, if it has one.
    await app.browser.openLink(link, space && app.space, app.space, app.state.spaces, withAccount(link.url, app.space.google ?? null));
    await app.browser.focusWindow();
    await draw();
  },
  newTab: () => app.browser.blank(app.space).then(() => app.browser.focusWindow()).then(draw),

  async goToTab(tab, space) {
    space = app.fresh(space);
    if (space && space !== app.space) await arrive(app.state.spaces.indexOf(space), false);
    await app.browser.goTo(tab.id);
    await app.browser.focusWindow();
    draw();
  },

  pin(tab, space) {
    space = app.fresh(space);
    const url = addressOf(tab);
    if (S.linksIn(space.pins).some((l) => same(l.url, url))) return app.toast(`Already pinned in ${space.name}`);
    const id = crypto.randomUUID();
    app.browser.link(id, tab.id);
    app.change((s) => S.addPin(s, space.id, { id, title: tab.title || host(url), url }), "Pinned", (s) => S.removeNode(s, id));
  },

  favourite(tab) {
    const url = addressOf(tab);
    if (app.state.favourites.some((l) => same(l.url, url))) return app.toast("Already a favourite");
    const id = crypto.randomUUID();
    app.browser.link(keyOf({ id }, null, app.space), tab.id);
    app.change((s) => S.addPin(s, null, { id, title: tab.title || host(url), url }), "Added to favourites", (s) => S.removeNode(s, id));
  },

  unpin(link, space) {
    const at = S.find(app.state, link.id), tabId = app.browser.unlink(link.id);
    if (!at || !app.change((s) => S.removeNode(s, link.id))) return;
    app.toast(space ? "Unpinned" : "Removed from favourites", () => {
      if (tabId) app.browser.link(link.id, tabId);
      app.change((s) => S.putBack(s, at.node, at));
    });
  },

  removeFolder(folder) {
    const n = S.linksIn(folder.children).length, at = S.find(app.state, folder.id);
    if (!at) return;
    app.change((s) => S.removeNode(s, folder.id), n ? `Deleted ${folder.title} and ${plural(n, "pinned link")}` : `Deleted ${folder.title}`, (s) => S.putBack(s, at.node, at));
  },

  /** Opens or folds a folder. The page animates this itself, so the redraw waits. */
  setFolder(id, open) {
    app.state = S.editNode(app.state, id, { open });
    app.save();
    holdUntil = Date.now() + 400;
    setTimeout(draw, 420);
  },

  /** Moves a pin or folder, and brings its open tabs along if it changes space. */
  async moveNode(id, to) {
    const hit = S.find(app.state, id), from = app.state.spaces.find((s) => s.id === hit?.spaceId) ?? null;
    if (!hit) return;
    const links = hit.node.type === "folder" ? S.linksIn([hit.node]) : [hit.node];
    const tabs = links.map((l) => [l, app.browser.tabFor(l, from, app.space)]).filter(([, tab]) => tab);
    if (!app.change((s) => S.moveNode(s, id, to))) return;
    for (const [link, tab] of tabs) app.browser.link(link.id, tab.id);
    const target = app.state.spaces.find((s) => s.id === to.spaceId);
    if (target && target.id !== from?.id && !(from === null && target === app.space)) {
      for (const [, tab] of tabs) await moveOut(tab, target);
    }
    draw();
  },

  async moveTab(tab, space, beforeId = null) {
    space = app.fresh(space);
    if (space !== app.space) return moveOut(tab, space).then(draw);
    await app.browser.moveTab(tab.id, space, beforeId);
    draw();
  },

  async moveTabs(tabs, space) {
    space = app.fresh(space);
    await app.browser.put(tabs.map((t) => t.id), space);
    await app.browser.read(app.state.spaces);
    if (app.browser.activeTab && tabs.some((t) => t.id === app.browser.activeTab.id)) await arrive(app.state.spaces.indexOf(space));
    draw();
  },

  async closeTabs(tabs) {
    const closed = await app.browser.close(tabs, app.space, app.state.spaces);
    app.toast(`Closed ${plural(tabs.length, "tab")}`, closed.length ? () => app.browser.reopen(closed, app.space, app.state.spaces) : null);
    draw();
  },

  /** Closes finished Claude groups. Tabs at a pinned address, or that couldn't be reopened, are kept and moved into the current space. */
  async closeClaude() {
    await app.browser.read(app.state.spaces);
    const pinned = Browser.pinnedUrls(app.state), done = app.browser.claudeGroups().filter((g) => g.status === "done");
    if (!done.length) return app.toast("No finished Claude groups");
    const tabs = done.flatMap((g) => g.tabs), kept = tabs.filter((t) => !mayClose(t) || pinned.some((url) => covers(url, addressOf(t))));
    await app.browser.put(kept.map((t) => t.id), app.space);
    const closed = await app.browser.close(tabs.filter((t) => !kept.includes(t)), app.space, app.state.spaces);
    app.toast(`Closed ${plural(done.length, "group")}${kept.length ? `, kept ${plural(kept.length, "tab")}` : ""}`, closed.length ? () => app.browser.reopen(closed, app.space, app.state.spaces) : null);
    draw();
  },

  /** What cleaning up would do: close tabs that are open twice, and put the idle ones that are left to sleep. */
  untidy() {
    const twice = app.browser.duplicateTabs(app.state.spaces, app.space);
    return { twice, idle: app.browser.idleTabs().filter((t) => !twice.includes(t)) };
  },

  async cleanUp() {
    await app.browser.read(app.state.spaces);
    const { twice, idle } = app.untidy();
    if (!twice.length && !idle.length) return app.toast("Nothing to clean up");
    const closed = twice.length ? await app.browser.close(twice, app.space, app.state.spaces) : [];
    const slept = await app.browser.sleep(idle);
    const did = [twice.length && `closed ${plural(twice.length, "duplicate")}`, slept.length && `${plural(slept.length, "tab")} asleep`].filter(Boolean).join(", ");
    app.toast(did ? did[0].toUpperCase() + did.slice(1) : "Nothing to clean up", did && (async () => {
      await app.browser.wake(slept);
      await app.browser.reopen(closed, app.space, app.state.spaces, { sleep: true });
    }));
    draw();
  },

  // ---- Several rows at once

  pick(row, range) {
    pick(row, range);
    drawPicks(app);
  },
  clearPicks() {
    if (!picked.size) return;
    clearPicks();
    drawPicks(app);
  },
  /** The chosen pins and folders (with where they are) and open tabs, in the order they're listed. */
  pickedItems() {
    const nodes = [], tabs = [];
    for (const key of picked) {
      if (key.startsWith("tab-")) {
        const tab = app.browser.tabs.find((t) => `tab-${t.id}` === key);
        if (tab) tabs.push(tab);
      } else {
        const at = S.find(app.state, key);
        if (at) nodes.push(at);
      }
    }
    // A folder that's chosen takes its contents with it, so they aren't handled twice.
    const inside = new Set(nodes.filter((n) => n.node.type === "folder").flatMap((n) => S.linksIn(n.node.children).map((l) => l.id)));
    return { nodes: nodes.filter((n) => !inside.has(n.node.id)), tabs };
  },

  /** Takes the chosen pins out of the pinned list and leaves them as open tabs in this space. */
  async pickedToOpen() {
    const { nodes } = app.pickedItems(), space = app.space;
    const links = nodes.flatMap((n) => (n.node.type === "folder" ? S.linksIn(n.node.children) : [n.node]));
    const closed = links.filter((l) => !app.browser.tabFor(l, space, app.space)).map((l) => l.url);
    for (const l of links) app.browser.unlink(l.id);
    await app.removeNodes(nodes, `Moved ${plural(links.length, "link")} to open tabs`);
    await app.browser.openQuietly(closed, space);
    draw();
  },
  pickedUnpin() {
    const { nodes } = app.pickedItems();
    for (const n of nodes) for (const l of n.node.type === "folder" ? S.linksIn(n.node.children) : [n.node]) app.browser.unlink(l.id);
    return app.removeNodes(nodes, `Unpinned ${plural(nodes.length, "item")}`);
  },
  /** Removes several pins and folders as one change, with one undo that puts them all back. */
  removeNodes(nodes, message) {
    clearPicks();
    const ids = nodes.map((n) => n.node.id);
    app.change((s) => ids.reduce((x, id) => S.removeNode(x, id), s), message, (s) => [...nodes].sort((a, b) => a.index - b.index).reduce((x, at) => S.putBack(x, at.node, at), s));   // lowest first, so each lands where it was
  },
  async pickedPin() {
    const { tabs } = app.pickedItems();
    clearPicks();
    for (const tab of tabs.filter((t) => isSafe(addressOf(t)) && !S.linksIn(app.space.pins).some((l) => same(l.url, addressOf(t))))) {
      const id = crypto.randomUUID();
      app.browser.link(id, tab.id);
      app.change((s) => S.addPin(s, app.space.id, { id, title: tab.title || host(addressOf(tab)), url: addressOf(tab) }));
    }
    app.toast(`Pinned ${plural(tabs.length, "tab")}`);
  },
  pickedClose() {
    const { tabs } = app.pickedItems();
    clearPicks();
    return app.closeTabs(tabs);
  },
  async pickedMove(space) {
    const { nodes, tabs } = app.pickedItems();
    clearPicks();
    for (const n of nodes) await app.moveNode(n.node.id, { spaceId: space.id });
    for (const tab of tabs) await moveOut(tab, space);
    app.toast(`Moved ${plural(nodes.length + tabs.length, "item")} to ${space.name}`);
    draw();
  },

  // ---- Site icons

  /** Hosts whose icon Chrome hasn't got yet, one address each. */
  iconsMissing() {
    const byHost = new Map();
    for (const link of S.allLinks(app.state)) if (isSafe(link.url) && !app.iconPages.has(host(link.url)) && !byHost.has(host(link.url))) byHost.set(host(link.url), link.url);
    return [...byHost.values()];
  },
  async loadIcons() {
    const urls = app.iconsMissing();
    if (!urls.length) return app.toast("Every site's icon is already here");
    const got = await app.browser.loadIcons(urls, (done, total) => app.toast(`Loading icons: ${done} of ${total} sites`));
    for (const { url, page } of got) app.iconPages.set(host(url), isSafe(page) ? page : url);
    await saveIconPages();
    app.toast(`Loaded icons for ${plural(got.length, "site")}${got.length < urls.length ? `. ${urls.length - got.length} didn't give one` : ""}`);
    draw();
  },

  // ---- Spaces

  async moveSpace(id, index) {
    if (!app.change((s) => S.moveSpace(s, id, index))) return;
    syncCarousel();
    await app.browser.applyOrder(app.state.spaces);
    await draw();
  },

  /** What deleting a space would take. Files and Chrome's own pages can't be reopened, so those are kept. */
  countsFor(space) {
    const tabs = app.browser.tabsIn(app.fresh(space), app.space).filter((t) => !isBlank(t));
    return { links: S.linksIn(app.fresh(space).pins).length, tabs: tabs.filter((t) => isSafe(addressOf(t))).length, kept: tabs.filter((t) => !isSafe(addressOf(t))).length };
  },

  async removeSpace(space) {
    space = app.fresh(space);
    if (!space) return;
    const before = app.state, index = before.spaces.indexOf(space), group = app.browser.groupFor(space), tabs = group ? app.browser.tabs.filter((t) => t.groupId === group.id) : [];
    const next = S.removeSpace(before, space.id);
    if (space === app.space) await arrive(before.spaces.findIndex((s) => s.id === next.currentId), false);
    await app.browser.put(tabs.filter((t) => !isSafe(addressOf(t)) && !isBlank(t)).map((t) => t.id), app.space);
    const closed = await app.browser.close(tabs.filter((t) => isSafe(addressOf(t)) || isBlank(t)), app.space, app.state.spaces);
    app.state = { ...next, currentId: app.state.currentId };
    await app.save();
    syncCarousel();
    app.toast(`Deleted ${space.name}`, async () => {
      app.change((s) => S.putBackSpace(s, space, index));
      await app.browser.reopen(closed, app.space, app.state.spaces);
      await app.browser.applyOrder(app.state.spaces);
    });
    draw();
  },

  groupToSpace(group) {
    const name = S.freeName(app.state, group.title || "New space");
    if (!app.change((s) => S.addSpace(s, { name, color: group.color }))) return;
    const space = app.state.spaces.at(-1);
    app.browser.tracked[space.id] = { groupId: group.id, title: group.title, color: group.color };
    app.browser.read(app.state.spaces).then(() => app.browser.label(space)).then(draw);
  },

  // ---- Messages

  /** @param {{whole?: boolean}} how whole: the undo swaps back everything, so a later change withdraws it */
  toast(message, undo = null, { whole = false } = {}) {
    const box = $("toast");
    box.firstElementChild.textContent = message;
    box.lastElementChild.hidden = !undo;
    box.hidden = false;
    undoLast = undo;
    undoWhole = whole;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, 12_000);
  },

  forgetUndo() {
    undoLast = null;
    undoWhole = false;
    $("toast").lastElementChild.hidden = true;
  },

  /** A sheet needs room. The docked helper widens while one is open, then goes back. One request at a time, and only the last wish counts. */
  widen(on) {
    wantWide = on;
    widening = widening.then(async () => {
      if (wantWide === on) await chrome.runtime.sendMessage({ type: "widen", on }).catch(() => {});
    });
  },

  // ---- The window

  draw: () => draw(),
  /** Puts Spaces tight against the chosen side of Chrome. */
  lineUp: () => chrome.runtime.sendMessage({ type: "lineUp", side: app.options.side }).catch(() => {}),
  close: () => chrome.runtime.sendMessage({ type: "close" }).catch(() => {}),
};

let undoLast = null, undoWhole = false, toastTimer = 0, wantWide = false, widening = Promise.resolve(), holdUntil = 0;
let pressedAt = 0;
const pressing = () => Date.now() - pressedAt < 5000;   // a lost letting-go never stops redraws for long
/** The button came up: redraw once the click it finished has run. */
function letGo() {
  if (!pressedAt) return;
  pressedAt = 0;
  setTimeout(draw, 0);
}
let damaged = false, firstRun = false, adoptAsked = true, offer = { groups: [], seen: null }, reopening = false, dismissedBackup = false;
const isBlank = (tab) => /^(chrome:\/\/(newtab|new-tab-page)|about:blank)/.test(addressOf(tab));
let followUser = false, closedTab = null, arriving = Promise.resolve();   // closedTab: the user closed the current tab, and whether it was in the current space

// ---- Moving between spaces

/** Makes a space current and shows its tabs in Chrome. Runs one at a time; a space passed on the way is skipped. */
let arrivals = 0;   // arrivals still on their way

/** Puts the carousel on the current space, unless the user has already swiped on and that arrival is still coming. */
function syncCarousel() {
  if (arrivals) return app.carousel.paint();
  app.carousel.sync(app.state.spaces.indexOf(app.space));
}

function arrive(index, animate = false) {
  const space = app.state.spaces[index];
  if (!space) return arriving;
  if (app.carousel.goal !== index) {
    app.carousel.go(index, animate);   // calls back here once it gets there
    return arriving;
  }
  arrivals++;
  arriving = arriving.catch(() => {}).then(async () => {
    if (app.state.spaces[app.carousel.goal] !== space && app.state.spaces.includes(space)) return;
    if (!app.state.spaces.some((s) => s.id === space.id)) return;
    app.state = { ...app.state, currentId: space.id };
    app.save();
    if (openSheetName() === "settings") settings(app);
    await app.browser.showSpace(app.space, app.state.spaces);
    await draw();
  }).finally(() => {
    if (--arrivals === 0 && app.state.spaces[app.carousel.goal] !== app.space) syncCarousel();
  });
  return arriving;
}

/** Sends a tab to another space without following it there. */
async function moveOut(tab, space) {
  await app.browser.read(app.state.spaces);
  if (app.browser.activeTab?.id === tab.id) {
    const next = app.browser.tabsIn(app.space, app.space).filter((t) => t.id !== tab.id).sort((a, b) => b.lastAccessed - a.lastAccessed)[0];
    if (next) await app.browser.goTo(next.id);
    else await app.browser.blank(app.space);
  }
  await app.browser.put([tab.id], space);
  await app.browser.read(app.state.spaces);
  await app.browser.foldOthers(app.browser.groupFor(app.space)?.id);
}

/** After a change here, makes Chrome's groups carry the new names and colours. */
function syncGroups(before) {
  for (const space of app.state.spaces) {
    const old = before.spaces.find((s) => s.id === space.id);
    if (old && (old.name !== space.name || old.color !== space.color)) app.browser.label(space);
  }
}

/** Names and colours changed on the group in Chrome come back here. A name that can't be used is put back. */
function takeChanges(changes) {
  for (const { spaceId, name, color, tabIds } of changes) {
    if (tabIds) {
      app.browser.regroup(tabIds, app.state.spaces.find((s) => s.id === spaceId)).then(draw);
      continue;
    }
    try {
      app.state = S.editSpace(app.state, spaceId, { name, ...(Browser.isGroupColor(color) ? { color } : {}) });
      app.save();
      const space = app.state.spaces.find((s) => s.id === spaceId);
      if (name !== undefined && space.name !== name) app.browser.label(space);   // tidied or shortened
    } catch {
      app.browser.label(app.state.spaces.find((s) => s.id === spaceId));
    }
  }
}

// ---- Drawing

const pages = new Map();   // spaceId → its page
let drawing = null, again = false, waiting = 0;

/** Redraws everything. Waits while something is moving under the fingers. */
function draw() {
  if (drawing) {
    again = true;
    return drawing;
  }
  drawing = (async () => {
    do {
      again = false;
      await drawOnce();
    } while (again);
  })().catch((error) => console.error(error)).finally(() => { drawing = null; });
  return drawing;
}

async function drawOnce() {
  takeChanges(await app.browser.read(app.state.spaces));
  if (followUser) await followActiveTab();
  if (app.carousel.busy || isDragging() || app.reordering || pressing()) return;   // drawn when it settles, or when the button comes up
  const left = holdUntil - Date.now();
  if (left > 0) {
    clearTimeout(waiting);
    waiting = setTimeout(draw, left);
    return;
  }
  rememberIcons();
  const active = document.activeElement, focused = $("sheet").contains(active) || $("menu").contains(active) ? null : describe(active);
  const elements = app.state.spaces.map((space) => {
    if (!pages.has(space.id)) pages.set(space.id, makePage(space.name));
    const page = pages.get(space.id);
    drawSpace(app, page, space);
    return page;
  });
  for (const id of pages.keys()) if (!app.state.spaces.some((s) => s.id === id)) pages.delete(id);
  const holder = $("pages");
  if (elements.length !== holder.children.length || elements.some((e, i) => holder.children[i] !== e)) holder.replaceChildren(...elements);
  drawFavourites(app, $("favs"));
  drawClaude(app, $("claude"));
  drawOthers(app, $("others"));
  drawBar(app);
  drawTidy();
  drawNotices();
  drawSearch();
  drawPicks(app);
  syncCarousel();
  if (focused && !document.activeElement?.isConnected || document.activeElement === document.body) focused?.()?.focus({ preventScroll: true });
  requestAnimationFrame(() => { for (const page of elements) glide(page); });
}

/** The user picked a tab in Chrome itself: go to the space it's in. */
async function followActiveTab() {
  followUser = false;
  const space = app.browser.spaceOfTab(app.browser.activeTab, app.state.spaces), closed = closedTab;
  closedTab = null;
  // The user closed the current tab and Chrome chose this one. Closing must never jump to another space.
  if (closed) {
    if (space !== app.space && (space || closed.inSpace)) await app.browser.showSpace(app.space, app.state.spaces);
    return;
  }
  if (!space || space === app.space) return;
  app.state = { ...app.state, currentId: space.id };
  app.save();
  app.carousel.go(app.state.spaces.indexOf(space));
  await app.browser.foldOthers(app.browser.groupFor(space)?.id);
}

/** Notes a page that showed a pinned site's icon. Only for pinned sites, and never an address with a query, which may hold something private. */
function rememberIcons() {
  const links = S.allLinks(app.state), sites = new Set(links.map((l) => host(l.url)));
  let changed = false;
  for (const site of app.iconPages.keys()) if (!sites.has(site)) changed = app.iconPages.delete(site);
  for (const tab of app.browser.tabs) {
    if (!tab.favIconUrl || !isSafe(tab.url) || !sites.has(host(tab.url)) || app.iconPages.has(host(tab.url))) continue;
    if (/\?|#.*=/.test(tab.url) && !links.some((l) => l.url === tab.url)) continue;
    app.iconPages.set(host(tab.url), tab.url);
    changed = true;
  }
  if (changed) saveIconPages();
}

const saveIconPages = () => chrome.storage.local.set({ iconPages: Object.fromEntries(app.iconPages) }).catch(() => {});

function drawTheme() {
  const { look, tint, grain, bar } = app.options;
  const { style } = document.documentElement;
  style.colorScheme = look === "auto" ? "light dark" : look;
  style.setProperty("--tint", tint);
  style.setProperty("--grain", grain);
  style.setProperty("--bar", bar);
  document.body.classList.toggle("blend", look !== "light");
}

function onPosition(at) {
  const spaces = app.state.spaces, low = Math.max(0, Math.min(spaces.length - 1, Math.floor(at)));
  const from = HUES[spaces[low].color], to = HUES[(spaces[low + 1] ?? spaces[low]).color];
  const turn = ((to - from + 540) % 360) - 180;   // the short way round the colour wheel
  document.documentElement.style.setProperty("--hue", from + turn * Math.max(0, Math.min(1, at - low)));
  mark(Math.max(0, Math.min(spaces.length - 1, Math.round(at))));
}

function drawTidy() {
  const { twice, idle } = app.untidy(), button = $("tidy"), n = twice.length + idle.length;
  const parts = [twice.length && `close ${plural(twice.length, "duplicate tab")}`, idle.length && `put ${plural(idle.length, "idle tab")} to sleep`].filter(Boolean);
  const label = n ? `Clean up: ${parts.join(", ")}` : "Nothing to clean up";
  button.classList.toggle("none", !n);
  button.lastElementChild.textContent = n || "";
  button.setAttribute("aria-label", label);
  setTip(button, `${label}\n${n ? "In every space. The same page in different accounts stays open. A sleeping tab wakes when you click it. Text you typed but didn't send may be lost." : "No page is open twice, and everything not in use is asleep."}`);
}

/** Short offers under the search field. At most two at a time. */
function drawNotices() {
  const list = [], add = (text, action, run, dismiss = null) => {
    const box = el("div", "notice"), button = el("button", "link", action, { type: "button" });
    button.addEventListener("click", run);
    box.append(el("span", "", text), button);
    if (dismiss) box.append(iconButton("close", "Dismiss", () => { dismiss(); drawNotices(); }));
    list.push(box);
  };
  if (damaged) add("Saved spaces were damaged. A copy was kept.", "Restore", () => restoreSheet(app), () => { damaged = false; });
  // Tabs that have been open since are done with, so closing one later doesn't bring the offer back.
  const back = missing(offer.groups, app.browser.tabs.map(addressOf)), count = countTabs(back);
  // While they're reopening the whole list stays, in case Chrome stops before they're recorded again.
  if (!reopening && count !== countTabs(offer.groups)) setOffer(back);
  if (count && !reopening) add(`${plural(count, "tab")} from last time`, "Reopen", () => app.reopenTabs(offer.groups), () => setOffer([]));
  const loose = app.browser.tabs.filter((t) => t.groupId === -1 && !t.pinned && isSafe(addressOf(t)));
  if (!adoptAsked && loose.length) add(`Put your ${plural(loose.length, "open tab")} in ${app.space.name}?`, "Move", () => { doneAsking(); app.browser.put(loose.map((t) => t.id), app.space).then(draw); }, doneAsking);
  if (firstRun) add("Coming from Arc?", "Import", () => importSheet(app), () => { firstRun = false; });
  const since = app.state.lastBackupAt ?? app.state.createdAt;
  if (!dismissedBackup && Date.now() - since > MONTH) add("No backup in the last 30 days", "Back up", () => backUp(app), () => { dismissedBackup = true; });
  $("notices").replaceChildren(...list.slice(0, 2));
}

function doneAsking() {
  adoptAsked = true;
  chrome.storage.local.set({ adoptAsked });
}

function setOffer(groups) {
  offer = { ...offer, groups };
  chrome.storage.local.set({ offer }).catch(() => {});
}

/** Every tab open now, in any window, so nothing is opened twice. */
const openNow = async () => (await chrome.tabs.query({})).filter((t) => !t.incognito).map(addressOf);

/** Reopens tabs from an earlier session, leaving out those already open. resume: start with the page the user was on. */
app.reopenTabs = async (earlier, { resume = false } = {}) => {
  if (reopening) return;
  const offered = earlier === offer.groups;
  reopening = true;
  try {
    let groups = missing(earlier, await openNow());
    const total = countTabs(groups);
    if (!total) return app.toast("Those tabs are already open");
    drawNotices();
    let before = 0;
    const bring = (list) => app.browser.reopen(list, app.space, app.state.spaces, { sleep: true, claim: true, onProgress: (done) => app.toast(before + done < total ? `Reopening ${before + done} of ${total}` : `Reopened ${plural(total, "tab")}`) });
    if (resume) {
      const { lastPage } = await chrome.storage.local.get("lastPage");
      const group = groups.find((g) => g.tabs.some((t) => same(t.url, lastPage))), last = group?.tabs.find((t) => same(t.url, lastPage));
      if (last && await pickUp({ ...group, tabs: [last] })) {
        before = 1;
        groups = groups.map((g) => ({ ...g, tabs: g.tabs.filter((t) => t !== last) })).filter((g) => g.tabs.length);
      }
      groups.sort((a, b) => (b.title === app.space.name) - (a.title === app.space.name));   // this space first
    }
    await bring(groups);
    await app.browser.applyOrder(app.state.spaces);
    if (offered) {
      await new Promise((done) => setTimeout(done, 2500));   // by now the background has recorded them as open
      setOffer([]);   // all of them: a page that moved, say to a sign-in page, was reopened too
    }
  } finally {
    reopening = false;
    draw();
  }
};

/** Opens the page the user was last on in place of the blank tab Chrome starts with. @returns whether it did */
async function pickUp(group) {
  const blank = app.browser.activeTab;
  if (!blank || !isBlank(blank)) return false;
  await app.browser.reopen([group], app.space, app.state.spaces, { claim: true });
  const tab = app.browser.tabs.find((t) => same(addressOf(t), group.tabs[0].url));
  if (!tab) return false;
  if (app.browser.activeTab?.id !== blank.id) return true;   // the user has gone somewhere else since
  followUser = true;
  await app.browser.swap(blank.id, tab.id);
  await draw();
  return true;
}

/** After a start, everything comes back by itself. Chrome may be restoring tabs too, so wait until it's done. */
async function bringBack() {
  if (!offer.groups.length) return;
  for (let still = 0, count = -1, i = 0; still < 5 && i < 40; i++) {
    const now = (await chrome.tabs.query({})).length;
    still = now === count ? still + 1 : 0;
    count = now;
    await new Promise((done) => setTimeout(done, 250));
  }
  setOffer(missing(offer.groups, await openNow()));
  if (offer.groups.length) await app.reopenTabs(offer.groups, { resume: true });
}

function drawSearch() {
  const query = $("query").value.trim().toLowerCase();
  $("hits").hidden = !query;
  $("home").hidden = Boolean(query);
  if (query) drawHits(app, $("hits"), query);
}

function clearSearch() {
  $("query").value = "";
  drawSearch();
  for (const page of $("pages").children) glide(page, true);
}

function resized() {
  fit(app);
  app.carousel.paint();
  for (const page of $("pages").children) glide(page, true);
}

// ---- Input

function keys(event) {
  if (menuKeys(event)) return;
  if (event.key === "Escape") {
    if (sheetIsOpen()) closeSheet(app);
    else if (picked.size) app.clearPicks();
    else if ($("query").value) clearSearch();
    else return;
    event.preventDefault();
  }
}

function drop(source, target) {
  const { area } = target;
  // Dragging one of several chosen rows moves them all.
  if (picked.size > 1 && picked.has(source.kind === "tab" ? `tab-${source.id}` : source.id)) {
    const space = app.state.spaces.find((s) => s.id === target.spaceId);
    if (area === "space" && space) return app.pickedMove(space);
    if (area === "open") return app.pickedToOpen();
    if (area === "pins") {
      const { nodes, tabs } = app.pickedItems();
      clearPicks();
      let index = target.index;
      for (const n of nodes) {
        if (!app.change((s) => S.moveNode(s, n.node.id, { spaceId: app.space.id, folderId: target.folderId, index }))) break;
        if (index !== Infinity) index++;
      }
      return tabs.length ? app.pickedPin() : draw();
    }
    return;
  }
  if (source.kind === "node") {
    if (area === "space") return app.moveNode(source.id, { spaceId: target.spaceId });
    if (area === "favourites") return app.moveNode(source.id, { favourites: true, index: target.index });
    if (area === "pins") return app.moveNode(source.id, { spaceId: app.space.id, folderId: target.folderId, index: target.index });
    const hit = S.find(app.state, source.id);
    if (hit?.node.type === "link") return app.unpin(hit.node, app.state.spaces.find((s) => s.id === hit.spaceId) ?? null);
    return;
  }
  const tab = app.browser.tabs.find((t) => t.id === Number(source.id));
  if (!tab) return;
  if (area === "space") return app.moveTab(tab, app.state.spaces.find((s) => s.id === target.spaceId));
  if (area === "open") return target.beforeId === tab.id ? undefined : app.moveTab(tab, app.space, target.beforeId);
  const url = addressOf(tab), known = area === "favourites" ? app.state.favourites : S.linksIn(app.space.pins);
  if (known.some((l) => same(l.url, url))) return app.toast("Already pinned there");
  const id = crypto.randomUUID(), spaceId = area === "favourites" ? null : app.space.id;
  app.browser.link(spaceId ? id : keyOf({ id }, null, app.space), tab.id);
  const to = area === "favourites" ? { favourites: true, index: target.index } : { spaceId, folderId: target.folderId, index: target.index };
  app.change((s) => S.moveNode(S.addPin(s, spaceId, { id, title: tab.title || host(url), url }), id, to), area === "favourites" ? "Added to favourites" : "Pinned", (s) => S.removeNode(s, id));
}

const commands = {
  "next-space": () => app.carousel.go((app.carousel.goal + 1) % app.state.spaces.length),
  "previous-space": () => app.carousel.go((app.carousel.goal + app.state.spaces.length - 1) % app.state.spaces.length),
  "close-claude": () => app.closeClaude(),
  "clean-up": () => app.cleanUp(),
  "find-tab": async () => {
    closeSheet(app);
    await chrome.windows.update((await chrome.windows.getCurrent()).id, { focused: true }).catch(() => {});
    window.focus();
    $("query").focus();
    $("query").select();
  },
};

// ---- Starting up

async function start() {
  const saved = await chrome.storage.local.get(["state", "options", "iconPages", "adoptAsked", "sessions", "offer"]);
  const session = await chrome.storage.session.get(["sessionId", "fresh"]);
  app.options = cleanOptions(saved.options);
  const checked = saved.state === undefined ? null : S.validate(saved.state);
  if (checked?.ok) {
    app.state = checked.state;
  } else {
    if (checked) {
      // Never write over data that can't be read: keep a copy first.
      damaged = true;
      await chrome.storage.local.set({ damagedState: saved.state });
    }
    firstRun = true;
    app.state = S.empty();
    await app.save();
  }
  app.iconPages = new Map(Object.entries(saved.iconPages ?? {}).filter(([, page]) => isSafe(page)));
  adoptAsked = saved.adoptAsked ?? false;
  offer = nextOffer(saved.offer ?? offer, saved.sessions ?? [], session.sessionId);
  chrome.storage.local.set({ offer }).catch(() => {});
  await app.browser.load();

  app.carousel = carousel({
    pages: () => [...$("pages").children],
    onPosition,
    // Choices belong to one space: they go on a swipe to another, not when the carousel settles where it was.
    onArrive: (index) => { if (app.state.spaces[index] && app.state.spaces[index] !== app.space) { app.clearPicks(); arrive(index, true); } },
    onIdle: () => draw(),
  });
  document.title = "\u200b";   // the window's title bar stays clean

  for (const id of ["home", "claude", "others", "foot", "find", "notices", "picked"]) app.carousel.listen($(id));
  const drags = watchDrags($("home"), drop, draw, (from, to) => { sweep(from, to); drawPicks(app); });
  watchBar(app);
  watchTips();
  window.addEventListener("keydown", keys);
  window.addEventListener("resize", resized);
  window.addEventListener("blur", () => { closeMenu(); letGo(); });
  document.addEventListener("pointerdown", (e) => { if (menuIsOpen() && !e.target.closest("#menu")) closeMenu(); }, true);
  // While a button is down the list isn't redrawn: a redraw replaces the row under the pointer, and the click is lost.
  document.addEventListener("pointerdown", () => { pressedAt = Date.now(); }, true);
  window.addEventListener("pointerup", letGo, true);
  window.addEventListener("pointercancel", letGo, true);
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") drags.cancel(); }, true);

  $("find").prepend(svg("search"));
  $("tidy").prepend(svg("broom"));
  $("tidy").addEventListener("click", () => app.cleanUp());
  $("gear").append(svg("gear"));
  $("gear").addEventListener("click", () => (openSheetName() === "settings" ? closeSheet(app) : settings(app)));
  $("toast").lastElementChild.addEventListener("click", async () => {
    $("toast").hidden = true;
    const undo = undoLast;
    undoLast = null;
    await undo?.();
    draw();
  });
  $("query").addEventListener("input", drawSearch);
  $("query").addEventListener("keydown", (e) => {
    const first = $("hits").querySelector(".go");
    if (e.key === "Enter") { first?.click(); clearSearch(); }
    if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); }
  });
  $("hits").addEventListener("click", (e) => { if (e.target.closest(".go")) clearSearch(); });
  $("hits").addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...$("hits").querySelectorAll(".go")];
    if (!step) return;
    e.preventDefault();
    (all[all.indexOf(document.activeElement) + step] ?? $("query")).focus();
  });

  const soon = (() => { let queued = false; return () => { if (!queued) { queued = true; setTimeout(() => { queued = false; draw(); }, 16); } }; })();
  for (const event of ["onCreated", "onUpdated", "onRemoved", "onMoved", "onActivated", "onAttached", "onDetached", "onReplaced"]) chrome.tabs[event].addListener(soon);
  for (const event of ["onCreated", "onUpdated", "onRemoved", "onMoved"]) chrome.tabGroups[event].addListener(soon);
  chrome.tabs.onReplaced.addListener((added, removed) => app.browser.replaced(added, removed));
  chrome.tabs.onCreated.addListener((tab) => { if (tab.windowId === windowId && adoptAsked) app.browser.adopt(tab.id, () => app.space); });
  // The user switched Google account in a Google pin's tab: that space keeps that account from now on.
  chrome.tabs.onUpdated.addListener((id, change, tab) => {
    if (!change.url || tab.windowId !== windowId) return;
    const key = Object.keys(app.browser.pinTabs).find((k) => app.browser.pinTabs[k] === id);
    const link = key && S.allLinks(app.state).find((l) => l.id === key.split("@")[0]), n = link ? accountChosen(link.url, change.url) : null;
    if (n === null) return;
    const space = app.browser.spaceOfTab(tab, app.state.spaces);
    if (!space || (space.google ?? 0) === n) return;
    const was = space.google ?? null;
    app.change((s) => S.editSpace(s, space.id, { google: n }), `${space.name} now opens Google in account ${n + 1}`, (s) => S.editSpace(s, space.id, { google: was }));
  });
  // Meet links from Slack, an email or a calendar app open in the space's account. A new meeting is caught before it's made.
  chrome.tabs.onUpdated.addListener((id, change, tab) => {
    const url = change.url ?? (startsMeeting(tab.pendingUrl) ? tab.pendingUrl : null);
    if (url && tab.windowId === windowId) app.browser.arrived(tab, url, app.state.spaces, app.space);
  });
  // A tab that was blank or loose joins once it's used.
  chrome.tabs.onUpdated.addListener((id, change, tab) => { if (change.url && tab.windowId === windowId && tab.groupId === -1 && adoptAsked && isSafe(change.url)) app.browser.adopt(id, () => app.space); });
  const left = (id, where) => {
    if (where !== windowId || id !== app.browser.expected) return;
    const tab = app.browser.tabs.find((t) => t.id === id), pinned = Object.values(app.browser.pinTabs).includes(id);
    closedTab = { inSpace: tab ? app.browser.spaceOfTab(tab, app.state.spaces) === app.space : pinned };
    followUser = true;
    soon();
  };
  chrome.tabs.onRemoved.addListener((id, info) => {
    app.browser.places.delete(id);
    if (info.isWindowClosing) return;
    left(id, info.windowId);
    app.browser.closed(id);
  });
  // The user dragged the current tab into another space's group: go there with it.
  chrome.tabs.onUpdated.addListener((_id, change, tab) => {
    if (change.groupId === undefined || !tab.active || tab.windowId !== windowId || app.browser.justMoved) return;
    followUser = true;
    soon();
  });
  chrome.tabs.onDetached.addListener((id, info) => left(id, info.oldWindowId));
  chrome.tabs.onActivated.addListener(({ windowId: where }) => {
    if (where !== windowId || app.browser.justMoved) return;
    followUser = true;
    soon();
  });
  chrome.commands.onCommand.addListener((command) => commands[command]?.());

  drawTheme();
  await draw();
  if (!saved.adoptAsked && !app.browser.tabs.some((t) => t.groupId === -1 && isSafe(addressOf(t)))) doneAsking();
  // Start in the space whose tab is showing.
  followUser = true;
  await draw();
  document.documentElement.dataset.ready = "true";
  await chrome.storage.session.remove("fresh");
  if (session.fresh && app.options.bringBack) await bringBack();
}

Object.assign(window, { app });   // for the tests, and for trying things in the console
await start();
