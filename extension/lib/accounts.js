// Google numbers the accounts signed in to Chrome: /mail/u/0/ is the first, /mail/u/1/ the second, and so on.
// A space can keep its own account, so Mail, Calendar, Drive and Docs open in that space's account.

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
