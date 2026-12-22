// Finds tabs that are open twice. An extension can't see who a page is signed in as, so this only counts
// two tabs as the same when everything it can see agrees; when in doubt, both stay.
//   Item {tab, place, google, owned}   place: its space or group; google: that space's Google account; owned: a pin's tab
import { accountIn } from "./accounts.js";
import { host, isSafe } from "./links.js";

const GOOGLE = /(^|\.)(google|youtube)\.com$/;

/** The page's title without its unread count: "(3) Inbox - ada@example.com" → "Inbox - ada@example.com". */
const titleOf = (tab) => (tab.title ?? "").replace(/\(\d[\d,.]*\+?\)/g, "").replace(/\s+/g, " ").trim();

/**
 * What two tabs must share to be the same page in the same account:
 * the exact address, the title (many sites put the account's name there), and for Google, the account.
 */
function identity({ tab, google }) {
  const account = GOOGLE.test(host(tab.url)) ? accountIn(tab.url) ?? `space ${google ?? "unset"}` : "";
  return JSON.stringify([tab.url.replace(/#$/, ""), titleOf(tab), account]);
}

/** Of each set of twins, the ones that can go. A tab in use is never one of them. */
function spares(items, key, prefer) {
  const sets = new Map();
  for (const item of items) sets.set(key(item), [...(sets.get(key(item)) ?? []), item]);
  const rank = (i) => [i.tab.active, i.tab.audible, prefer(i)].map(Number);
  return [...sets.values()].flatMap((set) => {
    const [, ...rest] = set.sort((a, b) => {
      const x = rank(a), y = rank(b), at = x.findIndex((v, n) => v !== y[n]);
      return at < 0 ? (b.tab.lastAccessed ?? 0) - (a.tab.lastAccessed ?? 0) : y[at] - x[at];
    });
    return rest.filter((i) => !i.tab.active && !i.tab.audible);
  });
}

/** @returns {object[]} the tabs to close, so that each page stays open once */
export function duplicates(items) {
  const pages = items.filter(({ tab }) => isSafe(tab.url) && !tab.pendingUrl && tab.status !== "loading" && titleOf(tab));
  // In one space, a pin's own tab stays.
  const within = spares(pages, (i) => `${i.place} ${identity(i)}`, (i) => i.owned);
  // Between spaces it's the other way round: a pin whose tab closes is still there to click, an ordinary tab would be gone.
  const across = spares(pages.filter((i) => !within.includes(i)), identity, (i) => !i.owned);
  return [...within, ...across].map((i) => i.tab);
}
