// The only file that opens, closes, moves or groups tabs.
//
// Each space is one Chrome tab group with the space's name. Each pin owns at most one tab: a space's pin
// only ever uses a tab inside that space, and a favourite keeps a tab of its own that follows the user around.
import { isSafe, same } from "./links.js";
import { linksIn, COLORS } from "./state.js";
import { readMark } from "./claude.js";
import { duplicates } from "./duplicates.js";
import { meetFor } from "./accounts.js";

const NEW_TAB = /^chrome:\/\/(newtab|new-tab-page)/;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const map = (values = {}) => Object.assign(Object.create(null), values);   // ids are keys, so no inherited names

/** Runs a Chrome call. Tabs can vanish at any moment, so a missing one is not an error. */
async function attempt(call) {
  for (let tries = 0; ; tries++) {
    try {
      return await call();
    } catch (error) {
      const busy = /cannot be edited right now|dragging a tab/i.test(error.message);
      if (busy && tries < 15) await wait(100);
      else if (busy || /No (tab|group|window|current window)|Grouping is not supported|not found|Cannot discard/i.test(error.message)) return null;
      else throw error;
    }
  }
}

/** Which tab a link owns: a pin has one; a favourite has one in each space, kept as "favouriteId@spaceId". */
export const keyOf = (link, space, current) => (space ? link.id : `${link.id}@${current.id}`);

export const addressOf = (tab) => tab.pendingUrl || tab.url || "";

/** Closing several at once spares tabs that Undo couldn't bring back (files, very long addresses) and ones pinned in Chrome itself. */
export const mayClose = (tab) => !tab.pinned && (isSafe(addressOf(tab)) || /^(chrome|about):/.test(addressOf(tab)));

const AT_ONCE = 8;   // tabs loading together while many are reopened

/** A tab that hasn't reached its page yet forgets its address if it's put to sleep. */
const canSleep = (tab) => Boolean(tab.url) && !tab.pendingUrl && tab.url !== "about:blank" && !tab.url.startsWith("chrome-extension:");

export class Browser {
  /** @param {() => object} getState the saved spaces and favourites, as they are now */
  constructor(windowId, getState) {
    this.windowId = windowId;
    this.getState = getState;
    this.tabs = [];
    this.groups = [];
    this.tracked = map();  // spaceId → {groupId, title, color} as last seen, so a rename in Chrome can be noticed
    this.pinTabs = map();  // linkId → tabId, for this Chrome session
    this.lastUrls = map(); // linkId → where that tab last was, to recognise it after a restart
    this.spare = null;     // the blank tab made for an empty space
    this.movedAt = 0;      // when we last switched tabs ourselves
    this.opening = new Map();
    this.unclaimed = null; // tabs that pins may still recognise as theirs: "all" after a restart, or a set of ids after reopening
    this.expected = null;  // the tab that should be current, as far as we know
    this.places = new Map(); // tabId → the page it's on, so arriving in Meet can be told from moving around in it
  }

  async load() {
    const session = await chrome.storage.session.get(["pinTabs", "tracked"]);
    const local = await chrome.storage.local.get("lastUrls");
    this.pinTabs = map(session.pinTabs);
    this.tracked = map(session.tracked);
    this.lastUrls = map(local.lastUrls);
    this.unclaimed = session.pinTabs ? null : "all";
    for (const tab of (await attempt(() => chrome.tabs.query({ windowId: this.windowId }))) ?? []) this.places.set(tab.id, addressOf(tab));
  }

  /** True for a moment after we switched tabs, so our own switching isn't mistaken for the user's. */
  get justMoved() {
    return Date.now() - this.movedAt < 900;
  }

  // ---- Reading

  /** Refreshes tabs and groups. @returns {{spaceId, name?, color?, tabIds?}[]} spaces whose group was renamed, recoloured or taken apart in Chrome */
  async read(spaces) {
    const before = this.tabs;
    const [tabs, groups] = await Promise.all([attempt(() => chrome.tabs.query({ windowId: this.windowId })), attempt(() => chrome.tabGroups.query({ windowId: this.windowId }))]);
    this.tabs = tabs ?? [];
    this.groups = groups ?? [];
    const changes = this.#match(spaces, before);
    this.#claim();
    this.#remember();
    this.expected = this.activeTab?.id ?? null;
    return changes;
  }

  #match(spaces, tabsBefore) {
    const before = JSON.stringify(this.tracked), changes = [], claimed = new Set();
    for (const id of Object.keys(this.tracked)) {
      const group = this.groups.find((g) => g.id === this.tracked[id].groupId);
      if (group && spaces.some((s) => s.id === id)) {
        claimed.add(group.id);
        continue;
      }
      // Ungrouped in Chrome: its tabs are still open, so they go back together.
      const members = tabsBefore.filter((t) => t.groupId === this.tracked[id].groupId).map((t) => t.id);
      const tabIds = this.tabs.filter((t) => t.groupId === -1 && !t.pinned && members.includes(t.id)).map((t) => t.id);
      if (!group && tabIds.length && spaces.some((s) => s.id === id)) changes.push({ spaceId: id, tabIds });
      delete this.tracked[id];
    }
    for (const space of spaces) {
      const seen = this.tracked[space.id];
      if (seen) {
        const group = this.groups.find((g) => g.id === seen.groupId), change = { spaceId: space.id };
        if (group.title !== seen.title && group.title !== space.name) change.name = group.title;
        if (group.color !== seen.color && group.color !== space.color) change.color = group.color;
        if (change.name !== undefined || change.color !== undefined) changes.push(change);
        Object.assign(seen, { title: group.title, color: group.color });
      } else {
        const group = this.groups.find((g) => !claimed.has(g.id) && g.title === space.name);
        if (group) {
          claimed.add(group.id);
          this.tracked[space.id] = { groupId: group.id, title: group.title, color: group.color };
        }
      }
    }
    if (JSON.stringify(this.tracked) !== before) chrome.storage.session.set({ tracked: this.tracked });
    return changes;
  }

  /**
   * Right after a restart or reopening, gives pins their tabs back: first those at a pin's own address, then those
   * where a pin's tab last was. Only then: at any other time an open tab is the user's own, even if it's at a pinned address.
   */
  #claim() {
    if (!this.unclaimed || !this.tabs.some((t) => isSafe(t.url))) return;
    const mayTake = (tab) => this.unclaimed === "all" || this.unclaimed.has(tab.id);
    const { spaces, favourites } = this.getState(), held = new Set(), open = new Set(this.tabs.map((t) => t.id));
    for (const tabId of Object.values(this.pinTabs)) if (open.has(tabId)) held.add(tabId);
    let changed = false;
    const claim = (key, tabs, url) => {
      if (!url || open.has(this.pinTabs[key])) return;
      const tab = tabs.find((t) => !held.has(t.id) && mayTake(t) && same(addressOf(t), url));
      if (!tab) return;
      this.pinTabs[key] = tab.id;
      held.add(tab.id);
      changed = true;
    };
    const inGroup = (space) => { const group = this.groupFor(space); return group ? this.tabs.filter((t) => t.groupId === group.id) : []; };
    const pins = spaces.flatMap((space) => linksIn(space.pins).map((link) => [link.id, inGroup(space), link.url]));
    for (const [key, tabs, url] of pins) claim(key, tabs, url);
    for (const [key, tabs] of pins) claim(key, tabs, this.lastUrls[key]);
    for (const space of spaces) for (const link of favourites) claim(keyOf(link, null, space), inGroup(space), this.lastUrls[keyOf(link, null, space)]);
    this.unclaimed = null;
    if (changed) chrome.storage.session.set({ pinTabs: this.pinTabs });
  }

  #remember() {
    let changed = false;
    for (const [linkId, tabId] of Object.entries(this.pinTabs)) {
      const tab = this.tabs.find((t) => t.id === tabId);
      if (tab && isSafe(tab.url) && this.lastUrls[linkId] !== tab.url) {
        this.lastUrls[linkId] = tab.url;
        changed = true;
      }
    }
    if (!changed) return;
    const known = new Set([...linksIn(this.getState().favourites), ...this.getState().spaces.flatMap((s) => linksIn(s.pins))].map((l) => l.id));
    for (const id of Object.keys(this.lastUrls)) if (!known.has(id.split("@")[0]) && !(id in this.pinTabs)) delete this.lastUrls[id];
    chrome.storage.local.set({ lastUrls: this.lastUrls }).catch(() => {});
  }

  get activeTab() {
    return this.tabs.find((t) => t.active) ?? null;
  }

  groupFor(space) {
    const id = this.tracked[space.id]?.groupId;
    return this.groups.find((g) => g.id === id) ?? null;
  }

  spaceOfTab(tab, spaces) {
    return (tab && tab.groupId !== -1 && spaces.find((s) => this.tracked[s.id]?.groupId === tab.groupId)) || null;
  }

  /** The tabs of a space. Tabs in no group count as part of the current one. */
  tabsIn(space, current) {
    const group = this.groupFor(space);
    return this.tabs.filter((t) => (group && t.groupId === group.id) || (t.groupId === -1 && space.id === current.id));
  }

  /** The tab a pin (space given) or favourite (space null) owns, if it is open. */
  tabFor(link, space, current) {
    const key = keyOf(link, space, current), home = space ?? current;
    const own = this.tabsIn(home, current).find((t) => t.id === this.pinTabs[key]);
    return own ?? (space ? this.#lookAlike(link, space, current) : null);
  }

  /** A tab in a space at a pin's address (or the address it opens at there) that no other pin owns. */
  #lookAlike(link, space, current, url = link.url) {
    const isPin = linksIn(space.pins).some((l) => l.id === link.id);
    const key = keyOf(link, isPin ? space : null, space);
    const held = new Set(Object.entries(this.pinTabs).filter(([id]) => id !== key).map(([, tabId]) => tabId));
    return this.tabsIn(space, current).find((t) => !held.has(t.id) && [link.url, url, this.lastUrls[key]].some((u) => same(addressOf(t), u))) ?? null;
  }

  /** Groups that are neither a space nor Claude's. */
  otherGroups() {
    const ours = new Set(Object.values(this.tracked).map((t) => t.groupId));
    return this.groups.filter((g) => !ours.has(g.id) && !readMark(g.title).status);
  }

  /** Claude's groups. A space is never one, whatever its name starts with. */
  claudeGroups() {
    const order = { asks: 0, working: 1, unknown: 2, done: 3 }, ours = new Set(Object.values(this.tracked).map((t) => t.groupId));
    return this.groups
      .filter((group) => !ours.has(group.id))
      .map((group) => ({ group, ...readMark(group.title), tabs: this.tabs.filter((t) => t.groupId === group.id) }))
      .filter((c) => c.status && c.tabs.length)
      .sort((a, b) => order[a.status] - order[b.status]);
  }

  /** Not in use: not the current tab, not playing sound, not in a Claude group that may still be busy. */
  idleTabs() {
    const busy = new Set(this.claudeGroups().filter((c) => c.status !== "done").map((c) => c.group.id));
    return this.tabs.filter((t) => !t.active && !t.discarded && !t.audible && t.status !== "unloaded" && !busy.has(t.groupId) && canSleep(t));
  }

  /** Tabs open twice, in this space or another. Claude's groups are left alone, and so are tabs pinned in Chrome. */
  duplicateTabs(spaces, current) {
    const claude = new Set(this.claudeGroups().map((c) => c.group.id)), owned = new Set(Object.values(this.pinTabs));
    return duplicates(this.tabs.filter((t) => !t.pinned && !claude.has(t.groupId)).map((tab) => {
      const space = this.spaceOfTab(tab, spaces) ?? (tab.groupId === -1 ? current : null);
      return { tab, place: space?.id ?? tab.groupId, google: space?.google ?? null, owned: owned.has(tab.id) };
    }));
  }

  // ---- Pins

  link(linkId, tabId) {
    this.pinTabs[linkId] = tabId;
    chrome.storage.session.set({ pinTabs: this.pinTabs });
  }

  /** Forgets a pin's tab, and for a favourite, its tab in every space. @returns the tab it had, if any */
  unlink(linkId) {
    const keys = Object.keys(this.pinTabs).concat(Object.keys(this.lastUrls)).filter((k) => k === linkId || k.startsWith(`${linkId}@`));
    const tabId = this.pinTabs[linkId] ?? keys.map((k) => this.pinTabs[k]).find(Boolean);
    for (const key of keys) {
      delete this.pinTabs[key];
      delete this.lastUrls[key];
    }
    chrome.storage.session.set({ pinTabs: this.pinTabs });
    chrome.storage.local.set({ lastUrls: this.lastUrls });
    return tabId;
  }

  /** A pin's tab was closed while Chrome carries on: where it was no longer says anything after a restart. */
  closed(tabId) {
    const ids = Object.keys(this.pinTabs).filter((id) => this.pinTabs[id] === tabId && id in this.lastUrls);
    for (const id of ids) delete this.lastUrls[id];
    if (ids.length) chrome.storage.local.set({ lastUrls: this.lastUrls }).catch(() => {});
  }

  /** Chrome sometimes gives a sleeping tab a new id. */
  replaced(newId, oldId) {
    if (this.places.has(oldId)) this.places.set(newId, this.places.get(oldId));
    this.places.delete(oldId);
    for (const [linkId, tabId] of Object.entries(this.pinTabs)) if (tabId === oldId) this.link(linkId, newId);
  }

  /** A tab went to a page. If it has just arrived in Meet from somewhere else, it goes on to the right Google account. */
  async arrived(tab, url, spaces, current) {
    const before = this.places.get(tab.id);
    this.places.set(tab.id, url);
    const space = this.spaceOfTab(tab, spaces) ?? (tab.groupId === -1 && !tab.pinned ? current : null);
    if (!space || !/^https:\/\/meet\.(google\.com|new)(\/|\?|$)/.test(url)) return;
    // A new tab has no page before it, but may have been opened from one.
    const from = before && before !== "about:blank" ? before : tab.openerTabId ? addressOf((await attempt(() => chrome.tabs.get(tab.openerTabId))) ?? {}) : "";
    const better = meetFor(url, from, space.google);
    if (better) await attempt(() => chrome.tabs.update(tab.id, { url: better }));
  }

  /**
   * Goes to a pin's tab, or opens it. A favourite has a tab of its own in each space. `url` is where it opens in
   * this space, which can differ from the saved address (another Google account). Clicking twice quickly opens one tab.
   */
  openLink(link, space, current, spaces, url = link.url) {
    if (!isSafe(url)) return Promise.resolve();
    const key = keyOf(link, space, current);
    if (!this.opening.has(key)) {
      const work = (async () => {
        await this.read(spaces);
        this.movedAt = Date.now();
        const home = space ?? current, tab = this.tabFor(link, space, current) ?? this.#lookAlike(link, home, current, url);
        if (tab) {
          this.link(key, tab.id);
          if (tab.groupId !== this.groupFor(home)?.id) await this.put([tab.id], home);
          return this.goTo(tab.id);
        }
        const made = await attempt(() => chrome.tabs.create({ windowId: this.windowId, url }));
        if (!made) return;
        this.link(key, made.id);
        await this.put([made.id], home);
        this.movedAt = Date.now();
      })().finally(() => this.opening.delete(key));
      this.opening.set(key, work);
    }
    return this.opening.get(key);
  }

  // ---- Tabs and groups

  /** Hands the keyboard to Chrome, so typing and ⌘W go to the page and not to the helper. */
  focusWindow() {
    return attempt(() => chrome.windows.update(this.windowId, { focused: true }));
  }

  async goTo(tabId) {
    this.movedAt = Date.now();
    this.expected = tabId;
    await attempt(() => chrome.tabs.update(tabId, { active: true }));
  }

  /** Shows a tab in place of a blank one. */
  async swap(blankId, tabId) {
    await this.goTo(tabId);
    await attempt(() => chrome.tabs.remove(blankId));
  }

  /** Puts tabs in a space, making its group if there isn't one. One at a time, so a space never gets two groups. */
  put(tabIds, space) {
    this.putting = (this.putting ?? Promise.resolve()).catch(() => {}).then(() => this.#putNow(tabIds, space));
    return this.putting;
  }

  async #putNow(tabIds, space) {
    if (!tabIds.length) return;
    const groups = (await attempt(() => chrome.tabGroups.query({ windowId: this.windowId }))) ?? [];
    const known = groups.find((g) => g.id === this.tracked[space.id]?.groupId);
    const groupId = await attempt(() => chrome.tabs.group(known ? { tabIds, groupId: known.id } : { tabIds, createProperties: { windowId: this.windowId } }));
    if (groupId === null || known) return;
    this.tracked[space.id] = { groupId, title: space.name, color: space.color };
    chrome.storage.session.set({ tracked: this.tracked });
    await attempt(() => chrome.tabGroups.update(groupId, { title: space.name, color: space.color }));
  }

  /** Puts a space's tabs back in a group after they were ungrouped. If one is being dragged, it waits, and leaves it where it's dropped. */
  async regroup(tabIds, space) {
    await wait(500);
    for (let tries = 0; tries < 100; tries++) {
      const now = (await attempt(() => chrome.tabs.query({ windowId: this.windowId }))) ?? [];
      const loose = now.filter((t) => tabIds.includes(t.id) && t.groupId === -1).map((t) => t.id);
      if (!loose.length) return;
      try {
        await chrome.tabs.move(loose[0], { index: now.find((t) => t.id === loose[0]).index });   // refused during a drag
        return this.put(loose, space);
      } catch {
        await wait(100);
      }
    }
  }

  /** Opens a blank tab in a space. */
  async blank(space) {
    this.movedAt = Date.now();
    const tab = await attempt(() => chrome.tabs.create({ windowId: this.windowId }));
    if (tab) await this.put([tab.id], space);
    this.movedAt = Date.now();
    return tab;
  }

  /** Shows a space: opens its group, goes to its last used tab, folds the rest. */
  async showSpace(space, spaces) {
    this.movedAt = Date.now();
    const spare = this.spare;
    this.spare = null;
    await this.read(spaces);
    let group = this.groupFor(space);
    if (group) {
      await attempt(() => chrome.tabGroups.update(group.id, { collapsed: false }));
      const latest = this.tabs.filter((t) => t.groupId === group.id).sort((a, b) => b.lastAccessed - a.lastAccessed)[0];
      if (latest && !latest.active) await attempt(() => chrome.tabs.update(latest.id, { active: true }));
    } else {
      this.spare = (await this.blank(space))?.id ?? null;
    }
    await this.read(spaces);
    group = this.groupFor(space);
    await this.foldOthers(group?.id);
    const unused = spare && this.tabs.find((t) => t.id === spare && !t.active && NEW_TAB.test(addressOf(t)));
    if (unused) await attempt(() => chrome.tabs.remove(unused.id));
    this.movedAt = Date.now();
  }

  async foldOthers(groupId) {
    for (const g of this.groups) if (g.id !== groupId && !g.collapsed) await attempt(() => chrome.tabGroups.update(g.id, { collapsed: true }));
  }

  /** Makes the group match the space after it was renamed or recoloured here. */
  async label(space) {
    const group = this.groupFor(space);
    if (!group) return;
    Object.assign(this.tracked[space.id], { title: space.name, color: space.color });
    chrome.storage.session.set({ tracked: this.tracked });
    await attempt(() => chrome.tabGroups.update(group.id, { title: space.name, color: space.color }));
  }

  /** Puts Chrome's groups in the same order as the spaces, with everything else after them. */
  async applyOrder(spaces) {
    await this.read(spaces);
    const ours = spaces.map((s) => this.groupFor(s)).filter(Boolean);
    for (const group of [...ours, ...this.groups.filter((g) => !ours.includes(g))]) await attempt(() => chrome.tabGroups.move(group.id, { index: -1 }));
  }

  /** Moves an open tab into a space, before another tab if one is given. */
  async moveTab(tabId, space, beforeId = null) {
    this.movedAt = Date.now();
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (tab.groupId !== this.groupFor(space)?.id) await this.put([tabId], space);
    const now = (await attempt(() => chrome.tabs.query({ windowId: this.windowId }))) ?? [];
    const from = now.find((t) => t.id === tabId), before = now.find((t) => t.id === beforeId);
    const last = now.filter((t) => t.groupId === from?.groupId).at(-1);
    if (!from || !last) return;
    const index = before ? (from.index < before.index ? before.index - 1 : before.index) : last.index;
    if (index !== from.index) await attempt(() => chrome.tabs.move(tabId, { index }));
    await this.put([tabId], space);
  }

  /** Closes tabs. @returns what to pass to reopen() to undo it. */
  async close(tabs, current, spaces) {
    await this.read(spaces);
    const ids = new Set(tabs.map((t) => t.id)), open = this.tabs.filter((t) => ids.has(t.id));
    const closed = [];
    for (const tab of open) {
      if (!isSafe(addressOf(tab))) continue;
      const space = this.spaceOfTab(tab, spaces) ?? (tab.groupId === -1 ? current : null);
      const group = this.groups.find((g) => g.id === tab.groupId), key = space?.id ?? tab.groupId;
      let entry = closed.find((c) => c.key === key);
      if (!entry) closed.push((entry = { key, spaceId: space?.id ?? null, title: group?.title ?? "", color: group?.color, tabs: [] }));
      entry.tabs.push({ url: addressOf(tab), linkId: Object.keys(this.pinTabs).find((id) => this.pinTabs[id] === tab.id) });
    }
    // If the current tab is going, first move to another one in this space, so Chrome can't jump to a different space.
    if (this.activeTab && ids.has(this.activeTab.id)) {
      const next = this.tabsIn(current, current).filter((t) => !ids.has(t.id)).sort((a, b) => b.lastAccessed - a.lastAccessed)[0];
      if (next) await this.goTo(next.id);
      else this.spare = (await this.blank(current))?.id ?? null;
    }
    for (const tab of open) await attempt(() => chrome.tabs.remove(tab.id));
    return closed;
  }

  /**
   * Opens tabs again in their groups, in the background, a few at a time.
   * @param {{spaceId?, title, color, tabs: {url, linkId?}[]}[]} list
   * @param {{sleep?: boolean, claim?: boolean, onProgress?: (done: number, total: number) => void}} how sleep: put each to sleep once it has loaded; claim: let pins recognise them
   */
  async reopen(list, current, spaces, { sleep = false, claim = false, onProgress } = {}) {
    const total = list.reduce((n, g) => n + g.tabs.length, 0);
    let done = 0;
    const opened = new Set();
    for (const entry of list) {
      const space = spaces.find((s) => s.id === entry.spaceId) ?? (entry.title ? spaces.find((s) => s.name === entry.title) : current);
      const tabs = entry.tabs.filter((t) => isSafe(t.url));
      for (let i = 0; i < tabs.length; i += AT_ONCE) {
        const made = [];
        for (const { url, linkId } of tabs.slice(i, i + AT_ONCE)) {
          const tab = await attempt(() => chrome.tabs.create({ windowId: this.windowId, url, active: false }));
          if (!tab) continue;
          this.places.set(tab.id, url);   // it comes back as it was, even in another Google account
          if (linkId) this.link(linkId, tab.id);
          made.push(tab.id);
        }
        await this.read(spaces);
        if (space) await this.put(made, space);
        else await this.#putInGroup(made, entry);
        if (sleep) await Promise.all(made.map((id) => this.#sleepWhenLoaded(id)));
        done += made.length;
        for (const id of made) opened.add(id);
        onProgress?.(done, total);
      }
    }
    if (claim) this.unclaimed = opened;
    await this.read(spaces);
    await this.foldOthers(this.groupFor(current)?.id);
  }

  async #putInGroup(tabIds, { title, color }) {
    if (!tabIds.length) return;
    const same = this.groups.find((g) => g.title === title);
    const groupId = await attempt(() => chrome.tabs.group(same ? { tabIds, groupId: same.id } : { tabIds, createProperties: { windowId: this.windowId } }));
    if (groupId !== null && !same) await attempt(() => chrome.tabGroups.update(groupId, { title, collapsed: true, ...(color ? { color } : {}) }));
  }

  /** Waits for a tab to load, then puts it to sleep. One that's slow to load is left to finish. */
  async #sleepWhenLoaded(tabId) {
    for (let i = 0; i < 40; i++) {
      const tab = await attempt(() => chrome.tabs.get(tabId));
      if (!tab || tab.active) return;
      if (tab.status === "complete" && canSleep(tab)) return attempt(() => chrome.tabs.discard(tabId));
      await wait(200);
    }
  }

  /** Opens addresses as tabs in a space without switching to them. */
  async openQuietly(urls, space) {
    const made = [];
    for (const url of urls.filter(isSafe)) {
      const tab = await attempt(() => chrome.tabs.create({ windowId: this.windowId, url, active: false }));
      if (tab) made.push(tab.id);
    }
    await this.put(made, space);
    return made;
  }

  /**
   * Visits sites once, in a minimised window of their own, so Chrome saves their icons. Spaces itself downloads
   * nothing: Chrome loads the page as if the user had opened it. @returns {{url, page}[]} each site that gave an icon, and the page it ended up on
   */
  async loadIcons(urls, onProgress) {
    const window = await attempt(() => chrome.windows.create({ state: "minimized", focused: false }));
    if (!window) return [];
    await chrome.storage.session.set({ iconWindow: window.id });   // so its tabs aren't recorded or offered back
    const got = [], spare = window.tabs?.[0]?.id;
    try {
      for (let i = 0; i < urls.length; i += 4) {
        await Promise.all(urls.slice(i, i + 4).map(async (url) => {
          const tab = await attempt(() => chrome.tabs.create({ windowId: window.id, url, active: false }));
          for (let t = 0; tab && t < 50; t++) {
            const now = await attempt(() => chrome.tabs.get(tab.id));
            if (!now) break;
            if (now.favIconUrl) { got.push({ url, page: now.url }); break; }
            if (now.status === "complete" && t > 15) break;
            await wait(200);
          }
          if (tab) await attempt(() => chrome.tabs.remove(tab.id));
        }));
        onProgress?.(Math.min(urls.length, i + 4), urls.length);
      }
    } finally {
      if (spare) await attempt(() => chrome.tabs.remove(spare));
      await attempt(() => chrome.windows.remove(window.id));
      await chrome.storage.session.remove("iconWindow");
    }
    return got;
  }

  /** Puts tabs to sleep. @returns the ids that did */
  async sleep(tabs) {
    const slept = await Promise.all(tabs.map(async ({ id }) => {
      const tab = await attempt(() => chrome.tabs.get(id));
      return tab && !tab.active && canSleep(tab) ? attempt(() => chrome.tabs.discard(id)) : null;
    }));
    return slept.filter(Boolean).map((t) => t.id);
  }

  async wake(tabIds) {
    await Promise.all(tabIds.map((id) => attempt(() => chrome.tabs.reload(id))));
  }

  /** A tab nobody grouped joins the current space. Waits a moment first, so Claude can claim its own. */
  async adopt(tabId, currentSpace) {
    await wait(700);
    const tab = await attempt(() => chrome.tabs.get(tabId));
    if (!tab || tab.windowId !== this.windowId || tab.groupId !== -1 || tab.pinned) return;
    if (tab.active) this.movedAt = Date.now();
    await this.put([tabId], currentSpace());
  }

  /** Pinned addresses anywhere: used to keep tabs when closing Claude's groups. */
  static pinnedUrls(state) {
    return [...state.favourites, ...state.spaces.flatMap((s) => linksIn(s.pins))].map((l) => l.url);
  }

  static isGroupColor(color) {
    return COLORS.includes(color);
  }
}
