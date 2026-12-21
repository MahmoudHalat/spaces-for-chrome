import test from "node:test";
import assert from "node:assert/strict";
import { record, missing, nextOffer, countTabs, KEEP } from "../../extension/lib/sessions.js";
const g = (title, ...urls) => ({ title, color: "blue", tabs: urls.map((url) => ({ title: url, url })) });
test("the current session is updated in place, a new one goes on top, five are kept", () => {
  let s = record([], "a", [g("X", "https://x.com/")], 1);
  s = record(s, "a", [g("X", "https://x.com/", "https://y.com/")], 2);
  assert.equal(s.length, 1); assert.equal(s[0].groups[0].tabs.length, 2);
  for (const id of ["b", "c", "d", "e", "f"]) s = record(s, id, [g("X", "https://x.com/")], 3);
  assert.equal(s.length, KEEP); assert.equal(s[0].id, "f");
});
test("an empty session never replaces a full one", () => {
  const s = record([], "a", [g("X", "https://x.com/")], 1);
  assert.deepEqual(record(s, "a", [], 2), s);
  assert.deepEqual(record(s, "b", [g("X")], 2), s);
});
const none = { groups: [], seen: null };
test("offers the last session once, minus what's open", () => {
  const s = record([], "a", [g("X", "https://x.com/"), g("Y", "https://y.com/", "https://z.com/"), g("", "https://loose.com/")], 1);
  const offer = nextOffer(none, s, "b");
  assert.deepEqual([countTabs(offer.groups), offer.seen], [4, "a"]);
  assert.deepEqual(missing(offer.groups, ["https://x.com/", "https://www.y.com"]).map((x) => [x.title, x.tabs.length]), [["Y", 1], ["", 1]]);
  assert.equal(nextOffer(none, s, "a"), none, "never the session that is running");
  assert.equal(nextOffer(none, [], "b"), none);
  assert.deepEqual(nextOffer({ groups: [], seen: "a" }, s, "b").groups, [], "a dismissed one stays dismissed");
});
test("an offer that was ignored or interrupted isn't lost behind a newer, smaller session", () => {
  let s = record([], "big", [g("X", "https://1.com/", "https://2.com/", "https://3.com/")], 1);
  const left = nextOffer(none, s, "small");
  s = record(s, "small", [g("X", "https://3.com/", "https://4.com/"), g("New", "https://5.com/")], 2);
  const next = nextOffer(left, s, "now");
  assert.deepEqual(next.groups.map((x) => [x.title, x.tabs.length]), [["X", 4], ["New", 1]]);
  assert.equal(countTabs(left.groups), 3, "the earlier offer isn't altered");
});
test("unsafe addresses are never recorded or offered", () => {
  const s = record([], "a", [g("X", "javascript:1", "https://x.com/", "chrome://settings/")], 1);
  assert.deepEqual(s[0].groups[0].tabs.map((t) => t.url), ["https://x.com/"]);
  assert.deepEqual(missing([{ title: "X", color: "blue", tabs: [{ url: "javascript:1", title: "" }] }], []), []);
  assert.deepEqual(record([], "a", [g("X", `https://x.com/${"a".repeat(9000)}`)], 1), [], "nor absurdly long ones");
});
