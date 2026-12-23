// Google numbers the accounts signed in to Chrome: /mail/u/0/ is the first, /mail/u/1/ the second, and so on.
// A space can keep its own account, so Mail, Calendar, Drive, Docs and Meet open in that space's account.

const PATHS = { "mail.google.com": "mail", "calendar.google.com": "calendar", "drive.google.com": "drive", "photos.google.com": "", "contacts.google.com": "", "keep.google.com": "", "tasks.google.com": "" };
const isGoogle = (host) => host === "google.com" || host.endsWith(".google.com");

/** The account number a Google address is for, or null if it doesn't say (or isn't Google). */
export function accountIn(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!isGoogle(u.hostname)) return null;
  const inPath = u.pathname.match(/^\/(?:[a-z]+\/)?u\/(\d{1,2})(?:\/|$)/);
  if (inPath) return Number(inPath[1]);
  const param = u.searchParams.get("authuser");
  return param !== null && /^\d{1,2}$/.test(param) ? Number(param) : null;
}

/** The account someone switched to in a pin's tab. Counts only from one Google app to another: any other site could send its tab to an address with a number in it. */
export function accountChosen(pinUrl, tabUrl) {
  const isApp = (url) => {
    try {
      const { hostname } = new URL(url);
      return hostname in PATHS || hostname === "docs.google.com";
    } catch {
      return false;
    }
  };
  return isApp(pinUrl) && isApp(tabUrl) ? accountIn(tabUrl) : null;
}

/** The same Google address, for account `n`. Other addresses, and n of null, come back unchanged. */
export function withAccount(url, n) {
  if (n === null || n === undefined) return url;
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (!isGoogle(u.hostname)) return url;
  const product = PATHS[u.hostname];
  const inPath = /^(\/(?:[a-z]+\/)?u\/)\d{1,2}(?=\/|$)/;
  if (inPath.test(u.pathname)) {
    u.pathname = u.pathname.replace(inPath, `$1${n}`);
  } else if (product !== undefined) {
    // mail.google.com/mail/… → /mail/u/n/…; photos.google.com/… → /u/n/…
    const prefix = product ? `/${product}` : "";
    const rest = product && u.pathname.startsWith(prefix) ? u.pathname.slice(prefix.length) : u.pathname;
    u.pathname = `${prefix}/u/${n}${rest.startsWith("/") ? rest : `/${rest}`}`;
    u.searchParams.delete("authuser");
  } else {
    u.searchParams.set("authuser", String(n));
  }
  return u.toString();
}

const isMeet = (u) => u.protocol === "https:" && (u.hostname === "meet.google.com" || u.hostname === "meet.new");
/** An address that starts a new meeting, and so belongs to whichever account opens it. */
export const startsMeeting = (url) => /^https:\/\/(meet\.new(\/|\?|$)|meet\.google\.com\/new(\/|\?|$))/.test(url ?? "");

/**
 * Where a tab that has just arrived in Meet should go instead, or null to leave it. A link from another app opens in
 * Chrome's first account, so it moves to the space's account `n`, or to that of the Google page it was clicked in.
 * A tab already in Meet is never moved: that would drop a call, or undo the user's own choice of account.
 * @param {string} from the page before it, or the one it was clicked in; "" if there is none
 */
export function meetFor(url, from, n) {
  if (n === null || n === undefined) return null;
  let u, before = null;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  try {
    before = new URL(from);
  } catch { /* nothing before it */ }
  if (!isMeet(u) || (before && (isMeet(before) || before.hostname === "accounts.google.com"))) return null;
  if (u.searchParams.has("authuser") && accountIn(url) === null && u.hostname !== "meet.new") return null;   // names an account by its email
  const want = accountIn(from) ?? n;
  if ((accountIn(url) ?? 0) === want) return null;
  return withAccount(u.hostname === "meet.new" ? "https://meet.google.com/new" : url, want);
}
