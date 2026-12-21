// Addresses: which may be opened, and when two of them are the same page.

const LONGEST = 8000;   // a page can give itself an address of megabytes, which would fill the storage

/** Only ordinary web pages may ever be opened, pinned, recorded or restored. */
export function isSafe(url) {
  if (typeof url !== "string" || url.length > LONGEST || !/^https?:\/\//i.test(url)) return false;
  try {
    const { protocol, hostname } = new URL(url);
    return (protocol === "https:" || protocol === "http:") && hostname !== "";
  } catch {
    return false;
  }
}

export function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** One spelling per page: no "www.", no trailing slash, no fragment (unless the fragment is the page, as in "#/inbox"). */
export function normalise(url) {
  try {
    const u = new URL(url);
    const fragment = /^#!?\//.test(u.hash) ? u.hash : "";
    return u.protocol + "//" + u.host.replace(/^www\./, "") + u.pathname.replace(/\/+$/, "") + u.search + fragment;
  } catch {
    return url || "";
  }
}

export function same(a, b) {
  return Boolean(a) && Boolean(b) && normalise(a) === normalise(b);
}

/** True when `tabUrl` is the pinned page or a page under it. A pin for github.com covers all of GitHub. */
export function covers(pinUrl, tabUrl) {
  if (!isSafe(pinUrl) || !isSafe(tabUrl)) return false;
  if (host(pinUrl) !== host(tabUrl) || new URL(pinUrl).port !== new URL(tabUrl).port) return false;
  const pin = new URL(pinUrl), tab = new URL(tabUrl);
  const base = pin.pathname.replace(/\/+$/, "");
  if (tab.pathname.replace(/\/+$/, "") !== base && !tab.pathname.startsWith(base + "/")) return false;
  return !pin.search || pin.search === tab.search;
}
