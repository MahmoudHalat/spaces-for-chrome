// Saved spaces, pins and folders. Every change returns a new state and leaves the old one alone,
// so Undo is simply putting the old one back.
//
//   Link   {id, type: "link", title, url}
//   Folder {id, type: "folder", title, open, children: [Link | Folder]}
//   Space  {id, name, icon (one emoji), color (a Chrome group colour), google (which signed-in Google account: 0, 1, …, or null), pins: [Link | Folder]}
//   State  {version: 1, createdAt, lastBackupAt, currentId, spaces: [Space], favourites: [Link]}
import { isSafe } from "./links.js";
import { readMark } from "./claude.js";
import { isEmoji } from "./emoji.js";

export const COLORS = ["cyan", "blue", "purple", "pink", "red", "orange", "yellow", "green"];
export const MAX_DEPTH = 4;
const VERSION = 1;

const newId = () => crypto.randomUUID();
const copy = (value) => structuredClone(value);
const fail = (message) => { throw new Error(message); };
const tidy = (name) => String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
const fold = (name) => tidy(name).toLocaleLowerCase();

export function empty(now = Date.now()) {
  const space = { id: newId(), name: "General", icon: "🌎", color: "blue", google: null, pins: [] };
  return { version: VERSION, createdAt: now, lastBackupAt: null, currentId: space.id, spaces: [space], favourites: [] };
}

// ---- Looking things up

/** Visits every link and folder, top down. */
function walk(nodes, visit, parent = null, depth = 1) {
  nodes.forEach((node, index) => {
    visit(node, { list: nodes, index, parent, depth });
    if (node.type === "folder") walk(node.children, visit, node, depth + 1);
  });
}

/** @returns {{node, parentId, spaceId, index, depth} | null} spaceId is null for a favourite. */
export function find(state, id) {
  let hit = null;
  const look = (nodes, spaceId) => walk(nodes, (node, at) => {
    if (node.id === id) hit = { node, parentId: at.parent?.id ?? null, spaceId, index: at.index, depth: at.depth, list: at.list };
  });
  look(state.favourites, null);
  for (const space of state.spaces) look(space.pins, space.id);
  return hit;
}

export function linksIn(nodes) {
  const links = [];
  walk(nodes, (node) => { if (node.type === "link") links.push(node); });
  return links;
}

export function allLinks(state) {
  return [...state.favourites, ...state.spaces.flatMap((space) => linksIn(space.pins))];
}

const height = (node) => (node.type === "folder" ? 1 + Math.max(0, ...node.children.map(height)) : 0);
const spaceIn = (state, id) => state.spaces.find((space) => space.id === id) ?? fail("That space no longer exists");

// ---- Spaces

function checkName(state, name, exceptId) {
  const clean = tidy(name);
  if (!clean) fail("Give the space a name");
  // Groups are matched to spaces by name after a restart, so a name can only be used once, and not one of Claude's.
  if (readMark(clean).status || state.spaces.some((s) => s.id !== exceptId && fold(s.name) === fold(clean))) fail("That name is already used");
  return clean;
}

export function freeName(state, name) {
  const taken = (n) => { try { checkName(state, n); return false; } catch { return true; } };
  let base = tidy(name);
  while (readMark(base).status && readMark(base).name !== base) base = readMark(base).name;   // "✅ To do" → "To do"
  base = base.slice(0, 54).trim() || "Space";
  if (!taken(base)) return base;
  for (let n = 2; ; n++) if (!taken(`${base} ${n}`)) return `${base} ${n}`;
}

export function addSpace(state, { name, icon = "📁", color, pins = [], id = newId() }) {
  const next = copy(state);
  const free = COLORS.find((c) => !next.spaces.some((s) => s.color === c)) ?? COLORS[next.spaces.length % COLORS.length];
  next.spaces.push({ id, name: checkName(state, name), icon: isEmoji(icon) ? icon : "📁", color: COLORS.includes(color) ? color : free, google: null, pins: copy(pins) });
  return next;
}

export function editSpace(state, id, { name, icon, color, google }) {
  const next = copy(state), space = spaceIn(next, id);
  if (google !== undefined) space.google = google === null || (Number.isInteger(google) && google >= 0 && google < 20) ? google : fail("That isn't a Google account number");
  if (name !== undefined) space.name = checkName(state, name, id);
  if (icon !== undefined) space.icon = isEmoji(icon) ? icon : fail("Pick one emoji");
  if (color !== undefined) space.color = COLORS.includes(color) ? color : fail("Pick one of the colours");
  return next;
}

export function removeSpace(state, id) {
  if (state.spaces.length === 1) fail("The last space can't be deleted");
  const next = copy(state), index = next.spaces.indexOf(spaceIn(next, id));
  next.spaces.splice(index, 1);
  if (next.currentId === id) next.currentId = next.spaces[Math.min(index, next.spaces.length - 1)].id;
  return next;
}

export function moveSpace(state, id, index) {
  const next = copy(state), from = next.spaces.indexOf(spaceIn(next, id));
  const [space] = next.spaces.splice(from, 1);
  next.spaces.splice(Math.max(0, Math.min(index, next.spaces.length)), 0, space);
  return next;
}

// ---- Links and folders

/** The list a node should go into, and how deep that list is (1 = top level). */
function listFor(state, { spaceId, folderId, favourites }) {
  if (favourites) return { list: state.favourites, depth: 1 };
  if (!folderId) return { list: spaceIn(state, spaceId).pins, depth: 1 };
  const hit = find(state, folderId);
  if (hit?.node.type !== "folder") fail("That folder no longer exists");
  return { list: hit.node.children, depth: hit.depth + 1 };
}

export function addPin(state, spaceId, { id = newId(), title, url }, folderId = null) {
  if (!isSafe(url)) fail("Only web addresses can be pinned");
  const next = copy(state);
  listFor(next, spaceId ? { spaceId, folderId } : { favourites: true }).list.push({ id, type: "link", title: tidy(title) || url, url });
  return next;
}

export function addFolder(state, spaceId, title, parentId = null, id = newId()) {
  const next = copy(state), { list, depth } = listFor(next, { spaceId, folderId: parentId });
  if (depth > MAX_DEPTH) fail("Folders can go four levels deep");
  list.push({ id, type: "folder", title: tidy(title) || "New folder", open: true, children: [] });
  return next;
}

export function editNode(state, id, { title, open }) {
  const next = copy(state), node = find(next, id)?.node ?? fail("That item no longer exists");
  if (title !== undefined) node.title = tidy(title) || node.title;
  if (open !== undefined && node.type === "folder") node.open = Boolean(open);
  return next;
}

export function removeNode(state, id) {
  const next = copy(state), hit = find(next, id);
  if (hit) hit.list.splice(hit.index, 1);
  return next;
}

/** Puts a removed link or folder back where it was, or as near as there still is. */
export function putBack(state, node, { spaceId, parentId, index }) {
  const next = copy(state);
  if (find(next, node.id)) return next;
  const hit = parentId && find(next, parentId), fits = hit && hit.depth + 1 + Math.max(0, height(node) - 1) <= MAX_DEPTH;
  const parent = hit && (node.type === "link" || fits) ? hit.node : null, space = next.spaces.find((s) => s.id === spaceId);
  const list = parent ? parent.children : spaceId === null ? next.favourites : (space ?? fail("Its space has been deleted")).pins;
  list.splice(Math.min(index, list.length), 0, copy(node));
  return next;
}

/** Puts a deleted space back. If its name has been taken since, it gets a number. */
export function putBackSpace(state, space, index) {
  const next = copy(state);
  next.spaces.splice(Math.min(index, next.spaces.length), 0, { ...copy(space), name: freeName(state, space.name) });
  return next;
}

/** Moves a link or folder. `index` counts positions in the target list as it looks before the move. */
export function moveNode(state, id, { spaceId, folderId = null, favourites = false, index = Infinity }) {
  const next = copy(state), from = find(next, id) ?? fail("That item no longer exists");
  const { node } = from;
  if (node.type === "folder") {
    if (favourites) fail("Folders can't go in favourites");
    if (folderId && (folderId === id || find({ favourites: [], spaces: [{ pins: node.children }] }, folderId))) fail("A folder can't go inside itself");
  }
  const { list, depth } = listFor(next, { spaceId, folderId, favourites });
  if (node.type === "folder" && depth + height(node) - 1 > MAX_DEPTH) fail("Folders can go four levels deep");
  from.list.splice(from.index, 1);
  list.splice(Math.max(0, list === from.list && index > from.index ? index - 1 : index), 0, node);
  return next;
}

// ---- Checking data from storage or a file

/** Rebuilds a state from untrusted data, keeping only known fields. */
export function validate(value) {
  const seen = new Set();
  const id = (v) => {
    if (typeof v !== "string" || !/^(?!tab-)[\w-]{1,100}$/.test(v)) fail("an item has no proper id");
    if (seen.has(v)) fail("two items share an id");
    seen.add(v);
    return v;
  };
  const list = (v, what) => (Array.isArray(v) ? v : fail(`${what} is missing`));
  const node = (n, depth, linksOnly) => {
    if (n?.type === "link") {
      if (!isSafe(n.url)) fail("a link isn't a web address");
      return { id: id(n.id), type: "link", title: tidy(n.title) || n.url, url: n.url };
    }
    if (n?.type !== "folder" || linksOnly) fail("an item is of an unknown kind");
    if (depth > MAX_DEPTH) fail("folders go too deep");
    return { id: id(n.id), type: "folder", title: tidy(n.title) || "Folder", open: Boolean(n.open), children: list(n.children, "a folder's list").map((c) => node(c, depth + 1, false)) };
  };
  try {
    if (!value || typeof value !== "object") fail("there is no saved data in it");
    if (value.version !== VERSION) fail("it's from a version this one can't read");
    const state = { version: VERSION, createdAt: Number(value.createdAt) || Date.now(), lastBackupAt: Number(value.lastBackupAt) || null, currentId: null, spaces: [], favourites: list(value.favourites, "the favourites list").map((n) => node(n, 1, true)) };
    for (const s of list(value.spaces, "the list of spaces")) {
      if (!COLORS.includes(s?.color)) fail("a space has an unknown colour");
      state.spaces.push({ id: id(s.id), name: checkName(state, s.name), icon: isEmoji(s.icon) ? s.icon : "📁", color: s.color, google: Number.isInteger(s.google) && s.google >= 0 && s.google < 20 ? s.google : null, pins: list(s.pins, "a space's list").map((n) => node(n, 1, false)) });
    }
    if (!state.spaces.length) fail("it has no spaces");
    state.currentId = state.spaces.some((s) => s.id === value.currentId) ? value.currentId : state.spaces[0].id;
    return { ok: true, state };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
