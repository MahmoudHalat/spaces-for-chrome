// Reads Arc's sidebar file (StorableSidebar.json).
//
// What the file looks like: one entry of sidebar.containers has `items`, `spaces` and `topAppsContainerIDs`.
// Lists alternate an id with the thing itself. A space's containerIDs alternates "pinned"/"unpinned" with the
// id of a container item; topAppsContainerIDs alternates a login with the id of its favourites.
import { isSafe, normalise, same } from "./links.js";
import { MAX_DEPTH, addPin, addSpace, editSpace, freeName, removeSpace, validate } from "./state.js";
import { isEmoji } from "./emoji.js";

const NOT_ARC = "This doesn't look like Arc's sidebar file.";

/** @returns {{spaces, favourites, openTabs, skipped, counts, total}} Throws with a plain message if unreadable. */
export function readArc(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is damaged, or it isn't Arc's sidebar file.");
  }
  const box = data?.sidebar?.containers?.find?.((c) => Array.isArray(c?.items) && Array.isArray(c?.spaces));
  if (!box) throw new Error(NOT_ARC);

  const objects = (list) => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === "object");
  const items = new Map(objects(box.items).filter((i) => typeof i.id === "string").map((i) => [i.id, i]));
  const tabs = [...items.values()].filter((i) => i.data?.tab);
  const counts = { pinned: 0, favourites: 0, open: 0, folders: 0 };
  const skipped = [], used = new Set();

  const nameOf = (item) => [item.title, item.data.tab?.savedTitle, item.data.tab?.savedURL].find((x) => x && typeof x === "string") ?? "Untitled";
  const children = (item) => (Array.isArray(item?.childrenIds) ? item.childrenIds : []).map((id) => items.get(id)).filter((i) => i && !used.has(i.id));

  /** Turns a container's children into links and folders, keeping their order. */
  function read(parent, kind, depth = 1) {
    const nodes = [];
    for (const item of children(parent)) {
      if (used.has(item.id)) continue;
      used.add(item.id);
      if (item.data?.tab) {
        const url = item.data.tab.savedURL;
        if (!isSafe(url)) {
          skipped.push({ title: nameOf(item), reason: "Not a web address" });
          continue;
        }
        counts[kind]++;
        nodes.push({ id: crypto.randomUUID(), type: "link", title: nameOf(item), url });
      } else if (item.data?.list) {
        counts.folders++;
        const inside = read(item, kind, depth + 1);
        // Deeper than this can hold: keep the links, drop the folder around them.
        if (depth > MAX_DEPTH) nodes.push(...inside);
        else nodes.push({ id: crypto.randomUUID(), type: "folder", title: item.title || "Folder", open: false, children: inside });
      } else {
        nodes.push(...read(item, kind, depth));
      }
    }
    return nodes;
  }
  const flat = (nodes) => nodes.flatMap((n) => (n.type === "folder" ? flat(n.children) : [n]));

  const openTabs = {};
  const spaces = objects(box.spaces).map((space, i) => {
    const id = crypto.randomUUID(), at = {};
    const ids = Array.isArray(space.containerIDs) ? space.containerIDs : [];
    for (let n = 0; n + 1 < ids.length; n += 2) at[ids[n]] = items.get(ids[n + 1]);
    const emoji = space.customInfo?.iconType?.emoji_v2;
    const pins = read(at.pinned, "pinned");
    openTabs[id] = flat(read(at.unpinned, "open"));
    return { id, name: String(space.title || `Space ${i + 1}`), icon: isEmoji(emoji) ? emoji : "📁", pins };
  });

  const favourites = [], seen = new Set();
  const tops = Array.isArray(box.topAppsContainerIDs) ? box.topAppsContainerIDs : [];
  for (const id of tops.filter((x) => typeof x === "string")) {
    for (const link of flat(read(items.get(id), "favourites"))) {
      if (seen.has(normalise(link.url))) continue;
      seen.add(normalise(link.url));
      favourites.push(link);
    }
  }
  for (const tab of tabs) if (!used.has(tab.id)) skipped.push({ title: nameOf(tab), reason: "Not in any space in Arc" });
  if (!spaces.length && !tabs.length) throw new Error(NOT_ARC);
  return { spaces, favourites, openTabs, skipped, counts, total: tabs.length };
}

/**
 * Adds what was read from Arc to a state.
 * @param {{spaces: Set<string>, open: Set<string>, favourites: boolean}} choice which spaces, and whose open tabs
 */
export function mergeArc(state, arc, choice) {
  let next = state, first = null;
  const untouched = state.spaces.length === 1 && !state.spaces[0].pins.length ? state.spaces[0].id : null;
  const chosen = arc.spaces.filter((s) => choice.spaces.has(s.id));
  for (const space of chosen) {
    const pins = [...space.pins], open = choice.open.has(space.id) ? arc.openTabs[space.id] : [];
    if (open.length) pins.push({ id: crypto.randomUUID(), type: "folder", title: "Open in Arc", open: false, children: open });
    // A space with the same name that has nothing in it yet is filled; otherwise the new one gets its own name.
    const twin = next.spaces.find((s) => !s.pins.length && s.name.toLowerCase() === space.name.trim().toLowerCase());
    if (twin) {
      next = editSpace(next, twin.id, { icon: space.icon });
      next.spaces.find((s) => s.id === twin.id).pins = structuredClone(pins);
    } else {
      next = addSpace(next, { id: space.id, name: freeName(next, space.name), icon: space.icon, pins });
    }
    first ??= twin?.id ?? space.id;
  }
  if (choice.favourites) {
    for (const link of arc.favourites) if (!next.favourites.some((f) => same(f.url, link.url))) next = addPin(next, null, link);
  }
  if (untouched && first && next.spaces.length > 1 && !next.spaces.find((s) => s.id === untouched).pins.length) next = removeSpace(next, untouched);
  if (first) next = { ...next, currentId: first };
  // Keep the order the spaces had in Arc.
  const rank = (s) => { const i = chosen.findIndex((c) => c.id === s.id || c.name.toLowerCase() === s.name.toLowerCase()); return i < 0 ? -1 : i; };
  const checked = validate({ ...next, spaces: [...next.spaces].sort((a, b) => rank(a) - rank(b)) });
  if (!checked.ok) throw new Error(`This can't be imported: ${checked.error}. Nothing was changed.`);
  return checked.state;
}
