// Draws one space: its name, pinned links and folders, then its open tabs.
import { addressOf, mayClose } from "../lib/browser.js";
import { host, isSafe } from "../lib/links.js";
import { linksIn } from "../lib/state.js";
import { el, iconButton, svg } from "./dom.js";
import { ride, rowsOf } from "./motion.js";
import * as menus from "./menus.js";

/** The site's icon if Chrome has one, otherwise its first letter. */
export function siteIcon(app, title, url, tab) {
  // Chrome keeps each icon under the exact page it was seen on, so a pin uses the page where its site's icon was seen.
  const seen = app.iconPages.get(host(url));
  if (!tab?.favIconUrl && !seen) return el("span", "ic letter", ([...title.trim()][0] ?? "•").toUpperCase());
  const holder = el("span", "ic"), image = el("img", "", null, { alt: "" });
  // `v` changes when the site's icon does, so an old one isn't shown from the cache.
  const query = new URLSearchParams({ size: "32", pageUrl: tab?.favIconUrl ? addressOf(tab) : seen ?? url, v: `${tab?.favIconUrl?.length ?? 0}${tab?.favIconUrl?.slice(-24) ?? ""}` });
  image.src = `${chrome.runtime.getURL("/_favicon/")}?${query}`;
  holder.append(image);
  return holder;
}

/** Text with the searched part marked. */
function marked(text, query) {
  const span = el("span", "t"), at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) span.textContent = text;
  else span.append(text.slice(0, at), el("mark", "", text.slice(at, at + query.length)), text.slice(at + query.length));
  return span;
}

export function row(app, { title, url, tab = null, query = "", key, buttons = [], onOpen, onMenu, data = {} }) {
  const asleep = tab?.discarded, line = el("div", `row${tab?.active ? " on" : ""}${!tab || asleep ? " faded" : ""}`);
  line.dataset.key = key;
  Object.assign(line.dataset, data);
  const go = el("button", "go", null, { type: "button", title: asleep ? `${title} (asleep)` : title });
  if (tab?.active) go.setAttribute("aria-current", "page");
  go.append(siteIcon(app, title, url, tab), marked(title, query));
  if (asleep) {
    const moon = el("span", "asleep", null, { title: "Asleep\nWakes up when you click it" });
    moon.append(svg("moon"));
    go.append(moon);
  }
  go.addEventListener("click", (event) => {
    if ((event.metaKey || event.shiftKey) && (data.node || data.tab)) {
      event.preventDefault();
      return app.pick(line, event.shiftKey);
    }
    app.clearPicks();
    onOpen(event);
  });
  go.addEventListener("auxclick", (e) => { if (e.button === 1 && tab) app.closeTabs([tab]); });
  if (onMenu) line.addEventListener("contextmenu", (e) => { e.preventDefault(); onMenu({ x: e.clientX || go.getBoundingClientRect().left + 20, y: e.clientY || go.getBoundingClientRect().bottom, from: go }); });
  line.append(go, ...buttons);
  return line;
}

export function pinRow(app, node, space, parentId, index, query = "") {
  const tab = app.browser.tabFor(node, space, app.space);
  const buttons = [iconButton("unpin", `Unpin ${node.title}`, () => app.unpin(node, space), tab ? "Unpin\nThe tab stays open" : "Unpin", "x")];
  if (tab) buttons.push(iconButton("close", `Close ${node.title}`, () => app.closeTabs([tab]), "Close tab\nThe pin stays", "x"));
  else buttons.push(el("span", "x gap"));   // so Unpin never slides under a second click
  return row(app, {
    title: node.title, url: node.url, tab, query, key: node.id, buttons,
    onOpen: () => app.openPin(node, space),
    onMenu: (at) => menus.pinMenu(app, at, node, space),
    data: query ? {} : { node: node.id, parent: parentId ?? "", index },
  });
}

function folderRows(app, node, space, parentId, index) {
  const isCurrent = (n) => (n.type === "folder" ? n.children.some(isCurrent) : Boolean(app.browser.tabFor(n, space, app.space)?.active));
  const wrap = el("div", "folder"), line = el("div", "row folder-row"), kids = el("div", "kids");
  const go = el("button", "go", null, { type: "button", title: node.title }), count = el("span", "n", linksIn(node.children).length);
  Object.assign(line.dataset, { node: node.id, parent: parentId ?? "", index, key: node.id });
  go.append(svg("folder"), el("span", "t", node.title), count);
  let open = node.open;

  // Every child is always there. In a closed folder they fold to nothing, except the way to the open tab.
  const show = () => {
    go.setAttribute("aria-expanded", open);
    go.firstChild.replaceWith(svg(open ? "folderOpen" : "folder"));
    line.dataset.open = open;
    count.hidden = open;
    let any = false;
    [...kids.children].forEach((slot, i) => {
      const visible = open || isCurrent(node.children[i]);
      any ||= visible;
      slot.toggleAttribute("data-open", visible);
      slot.inert = !visible;
      slot.style.setProperty("--i", i);
    });
    kids.toggleAttribute("data-any", any);
  };
  kids.append(...node.children.map((child, i) => {
    const slot = el("div", "slot"), inside = el("div");
    inside.append(drawNode(app, child, space, node.id, i));
    slot.append(inside);
    return slot;
  }));
  if (!node.children.length) kids.append(Object.assign(el("div", "slot"), { hidden: true }));
  show();
  go.addEventListener("click", (event) => {
    if (event.metaKey || event.shiftKey) return app.pick(line, event.shiftKey);
    app.clearPicks();
    open = !open;
    app.setFolder(node.id, open);
    kids.classList.toggle("opening", open);
    show();
    ride(wrap.closest(".page"), 380);
  });
  line.addEventListener("contextmenu", (e) => { e.preventDefault(); menus.folderMenu(app, { x: e.clientX || 40, y: e.clientY || go.getBoundingClientRect().bottom, from: go }, node, space); });
  line.append(go);
  wrap.append(line, kids);
  return wrap;
}

const drawNode = (app, node, space, parentId, index) =>
  (node.type === "folder" ? folderRows : pinRow)(app, node, space, parentId, index);

export function openRow(app, tab, space, query = "") {
  const url = addressOf(tab), title = tab.title || url || "New tab", buttons = [];
  if (isSafe(url) && space) buttons.push(iconButton("pin", `Pin ${title}`, () => app.pin(tab, space), `Pin to ${space.name}`, "x"));
  buttons.push(iconButton("close", `Close ${title}`, () => app.closeTabs([tab]), "Close tab", "x"));
  return row(app, {
    title, url, tab, query, key: `tab-${tab.id}`, buttons,
    onOpen: () => app.goToTab(tab, space),
    onMenu: space ? (at) => menus.tabMenu(app, at, tab, space) : null,
    data: query || !space ? {} : { tab: tab.id },
  });
}

/** Open tabs of a space that no pin or favourite stands for. */
export function looseTabs(app, space) {
  const { browser, state } = app;
  const owned = new Set([...state.favourites.map((f) => browser.tabFor(f, null, space)?.id), ...linksIn(space.pins).map((l) => browser.tabFor(l, space, app.space)?.id)]);
  return browser.tabsIn(space, app.space).filter((t) => !owned.has(t.id));
}

export function drawSpace(app, page, space) {
  const tabs = looseTabs(app, space);
  const name = el("div", "name"), menuButton = iconButton("more", `More for ${space.name}`, (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    menus.spaceMenu(app, { x: box.left, y: box.bottom + 2, from: e.currentTarget }, space);
  }, `${space.name}\nEdit, add a folder, or delete`, "more");
  name.append(el("h1", "t", space.name), menuButton);
  name.addEventListener("contextmenu", (e) => { e.preventDefault(); menus.spaceMenu(app, { x: e.clientX, y: e.clientY }, space); });

  const bar = el("div", "bar");
  bar.append(el("h2", "", tabs.length ? `${tabs.length} open` : "No open tabs"));
  const closable = tabs.filter(mayClose), label = `Close ${closable.length} open tab${closable.length > 1 ? "s" : ""}`;
  if (closable.length) bar.append(iconButton("sweep", label, () => app.closeTabs(closable), `${label}\nPinned tabs stay`));
  bar.append(iconButton("plus", "New tab", () => app.newTab()));

  rowsOf(page).replaceChildren(name, ...space.pins.map((node, i) => drawNode(app, node, space, null, i)), bar, ...tabs.map((tab) => openRow(app, tab, space)));
  page.setAttribute("aria-label", space.name);
  page.inert = space !== app.space;
}

export function drawFavourites(app, holder) {
  holder.replaceChildren(...app.state.favourites.map((link, index) => {
    const tab = app.browser.tabFor(link, null, app.space);
    const button = el("button", tab?.active ? "on" : "", null, { type: "button", title: link.title, "aria-label": link.title });
    Object.assign(button.dataset, { node: link.id, index });
    button.append(siteIcon(app, link.title, link.url, tab));
    button.addEventListener("click", () => app.openPin(link, null));
    button.addEventListener("contextmenu", (e) => { e.preventDefault(); menus.favouriteMenu(app, { x: e.clientX, y: e.clientY, from: button }, link, tab); });
    return button;
  }));
  holder.classList.toggle("empty", !app.state.favourites.length);
}

/** Claude's groups: those that need the user first, then working, then finished. */
export function drawClaude(app, holder) {
  const groups = app.browser.claudeGroups(), done = groups.filter((g) => g.status === "done").length;
  if (!groups.length) return holder.replaceChildren();
  const head = el("div", "head");
  head.append(el("span", "", "Claude"));
  if (done) {
    const button = el("button", "link", null, { type: "button", id: "close-claude", title: "Close finished Claude groups\nPinned pages are kept" });
    button.append(el("span", "long", `Close ${done} done`), el("span", "short", `Close ${done}`));
    button.addEventListener("click", () => app.closeClaude());
    head.append(button);
  }
  const words = { asks: "needs you", working: "working", unknown: "open", done: "finished" };
  holder.replaceChildren(head, ...groups.map(({ name, status, tabs }) => {
    const line = el("div", `row ${status}`), go = el("button", "go", null, { type: "button", title: `${name}: ${words[status]}` }), dot = el("span", "state");
    if (status === "asks" || status === "done") dot.append(svg(status === "asks" ? "bell" : "check"));
    go.append(dot, el("span", "t", name), el("span", "n", status === "asks" ? "Reply" : tabs.length));
    go.addEventListener("click", () => app.goToTab(latest(tabs), null));
    line.append(go);
    return line;
  }));
}

const latest = (tabs) => [...tabs].sort((a, b) => b.lastAccessed - a.lastAccessed)[0];

/** Groups that aren't a space or Claude's. Listed so no tab is ever hidden. */
export function drawOthers(app, holder) {
  const groups = app.browser.otherGroups().map((g) => ({ g, tabs: app.browser.tabs.filter((t) => t.groupId === g.id) })).filter((x) => x.tabs.length);
  if (!groups.length) return holder.replaceChildren();
  const head = el("div", "head");
  head.append(el("span", "", "Other groups"));
  holder.replaceChildren(head, ...groups.map(({ g, tabs }) => {
    const name = g.title || tabs[0].title || "Unnamed group", line = el("div", `row${tabs.some((t) => t.active) ? " here" : ""}`);
    const go = el("button", "go", null, { type: "button", title: `${name}\n${tabs.length} tab${tabs.length > 1 ? "s" : ""}, not in a space` });
    go.append(el("span", "state dot"), el("span", "t", name), el("span", "n", tabs.length));
    go.addEventListener("click", () => app.goToTab(latest(tabs), null));
    line.addEventListener("contextmenu", (e) => { e.preventDefault(); menus.groupMenu(app, { x: e.clientX, y: e.clientY, from: go }, g, tabs); });
    line.append(go);
    return line;
  }));
}

/** Search across every space, every pin and every other group. */
export function drawHits(app, holder, query) {
  const { browser, state } = app, out = [];
  const matches = (...texts) => texts.join(" ").toLowerCase().includes(query);
  /** A pin is also found by the page its tab is on now. */
  const showing = (link, space) => { const tab = browser.tabFor(link, space, app.space); return tab ? [tab.title, addressOf(tab)] : []; };
  const add = (title, rows) => { if (rows.length) out.push(el("div", "section", title), ...rows); };
  add("Favourites", state.favourites.filter((f) => matches(f.title, f.url, ...showing(f, null))).map((f) => row(app, { title: f.title, url: f.url, tab: browser.tabFor(f, null, app.space), query, key: f.id, onOpen: () => app.openPin(f, null) })));
  for (const space of state.spaces) {
    const pins = linksIn(space.pins).filter((l) => matches(l.title, l.url, ...showing(l, space))).map((l) => pinRow(app, l, space, null, 0, query));
    const tabs = looseTabs(app, space).filter((t) => (space === app.space || t.groupId !== -1) && matches(t.title, addressOf(t))).map((t) => openRow(app, t, space, query));
    add(space.name, [...pins, ...tabs]);
  }
  for (const group of [...browser.claudeGroups().map((c) => c.group), ...browser.otherGroups()]) {
    add(group.title || "Unnamed group", browser.tabs.filter((t) => t.groupId === group.id && matches(t.title, addressOf(t))).map((t) => openRow(app, t, null, query)));
  }
  holder.replaceChildren(...(out.length ? out : [el("div", "none", "Nothing open or pinned matches.")]));
}
