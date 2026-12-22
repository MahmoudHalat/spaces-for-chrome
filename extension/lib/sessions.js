// Which tabs were open, kept so they can come back after Chrome quits or crashes.
//   Session {id, at, groups: [{title, color, tabs: [{title, url}]}], emptied?}   newest first; title "" means tabs in no group.
//   emptied: the user closed every page before the end, so they don't come back by themselves. They can still be reopened.
import { isSafe, normalise, same } from "./links.js";

export const KEEP = 10;

export function record(sessions, id, groups, at = Date.now()) {
  const clean = groups
    .map((g) => ({ title: g.title ?? "", color: g.color, tabs: g.tabs.filter((t) => isSafe(t.url)).map(({ title, url }) => ({ title, url })) }))
    .filter((g) => g.tabs.length);
  if (!clean.length) return sessions[0]?.id === id && !sessions[0].emptied ? [{ ...sessions[0], emptied: true }, ...sessions.slice(1)] : sessions;
  return [{ id, at, groups: clean }, ...sessions.filter((s) => s.id !== id)].slice(0, KEEP);
}

/** Tabs from `groups` that aren't open now, grouped as they were. */
export function missing(groups, openUrls) {
  const open = new Set(openUrls.map(normalise));
  return groups
    .map((g) => ({ ...g, tabs: g.tabs.filter((t) => isSafe(t.url) && !open.has(normalise(t.url))) }))
    .filter((g) => g.tabs.length);
}

/**
 * What to offer back: whatever is left of an earlier offer, plus the last session if it hasn't been offered yet.
 * An offer lasts until its tabs are open again or it's dismissed, so an interrupted reopening can be finished.
 * @param {{groups, seen: string|null}} offer
 */
export function nextOffer(offer, sessions, currentId) {
  const last = sessions.find((s) => s.id !== currentId);
  if (!last || last.id === offer.seen) return offer;
  const groups = offer.groups.map((g) => ({ ...g, tabs: [...g.tabs] }));
  if (last.emptied) return { groups, seen: last.id };
  for (const g of last.groups) {
    const twin = groups.find((x) => x.title === g.title);
    if (!twin) groups.push(g);
    else twin.tabs.push(...g.tabs.filter((t) => !twin.tabs.some((x) => same(x.url, t.url))));
  }
  return { groups, seen: last.id };
}

export const countTabs = (groups) => groups.reduce((n, g) => n + g.tabs.length, 0);
