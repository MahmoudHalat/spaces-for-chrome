import test from "node:test";
import assert from "node:assert/strict";
import { duplicates } from "../../extension/lib/duplicates.js";
let id = 0;
const item = (url, { title = "Page", place = "work", google = null, owned = false, at = ++id, ...tab } = {}) => ({ tab: { id: ++id, url, title, lastAccessed: at, status: "complete", active: false, audible: false, ...tab }, place, google, owned });
const kept = (...items) => { const gone = duplicates(items); return items.map((i) => !gone.includes(i.tab)); };
const A = "https://a.example/x";

test("one of each stays: the one used last, in a space or between spaces", () => {
  assert.deepEqual(kept(item(A, { at: 1 }), item(A, { at: 3 }), item(A, { at: 2 })), [false, true, false]);
  assert.deepEqual(kept(item(A, { at: 1 }), item(A, { at: 2, place: "home" })), [false, true]);
  assert.deepEqual(kept(item(A), item("https://a.example/y"), item(`${A}?q=1`), item(`${A}#part`)), [true, true, true, true], "only the exact address");
});
test("different accounts are never merged", () => {
  const mail = (n) => `https://mail.google.com/mail/u/${n}/#inbox`, doc = "https://docs.google.com/document/d/x/edit";
  assert.deepEqual(kept(item(mail(0)), item(mail(1), { place: "home" })), [true, true], "the number in the address");
  assert.deepEqual(kept(item(mail(0), { title: "Inbox (3) - ada@example.com" }), item(mail(0), { title: "Inbox (3) - bob@example.com" })), [true, true], "the name in the title");
  assert.deepEqual(kept(item(doc, { google: 0 }), item(doc, { place: "home", google: 1 })), [true, true], "no number, but the spaces use different accounts");
  assert.deepEqual(kept(item(doc, { google: 0 }), item(doc, { place: "home" })), [true, true], "or one doesn't say");
  assert.deepEqual(kept(item("https://www.youtube.com/", { google: 0 }), item("https://www.youtube.com/", { place: "home", google: 1 })), [true, true], "YouTube too");
  assert.deepEqual(kept(item("https://app.example/", { title: "Ada's team" }), item("https://app.example/", { title: "Bob's team" })), [true, true], "any site that names the account");
});
test("the same account is merged, whatever the unread count", () => {
  const mail = "https://mail.google.com/mail/u/1/#inbox";
  assert.deepEqual(kept(item(mail, { title: "Inbox (3) - ada@example.com", at: 1 }), item(mail, { title: "Inbox (1,204) - ada@example.com", at: 2, place: "home" })), [false, true]);
  assert.deepEqual(kept(item("https://docs.google.com/x", { google: 1, at: 1 }), item("https://docs.google.com/x", { google: 1, at: 2, place: "home" })), [false, true]);
});
test("a tab in use always stays", () => {
  assert.deepEqual(kept(item(A, { active: true, at: 1 }), item(A, { at: 9 })), [true, false]);
  assert.deepEqual(kept(item(A, { audible: true, at: 1 }), item(A, { at: 9 })), [true, false]);
  assert.deepEqual(kept(item(A, { active: true }), item(A, { audible: true })), [true, true]);
});
test("a pin's tab stays in its own space; between spaces the ordinary tab does", () => {
  assert.deepEqual(kept(item(A, { owned: true, at: 1 }), item(A, { at: 9 })), [true, false]);
  assert.deepEqual(kept(item(A, { owned: true, at: 9 }), item(A, { at: 1, place: "home" })), [false, true]);
});
test("tabs that can't be judged or reopened are left alone", () => {
  const twice = (url, more) => assert.deepEqual(kept(item(url, more), item(url, more)), [true, true], url);
  twice("file:///x.pdf"); twice("chrome://settings/"); twice("about:blank"); twice(`https://a.example/${"x".repeat(9000)}`);
  twice(A, { status: "loading" }); twice(A, { pendingUrl: "https://b.example/" }); twice(A, { title: "" });
});
