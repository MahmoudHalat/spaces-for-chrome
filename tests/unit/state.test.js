import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../../extension/lib/state.js";

const link = (title, url = `https://${title.toLowerCase()}.com/`) => ({ id: `id-${title}`, type: "link", title, url });
const base = () => {
  let s = S.empty();
  s = S.editSpace(s, s.spaces[0].id, { name: "One" });
  s = S.addSpace(s, { name: "Two", icon: "🚀", color: "orange" });
  return S.addSpace(s, { name: "Three", icon: "💬", color: "pink" });
};
const ids = (s) => s.spaces.map((x) => x.id);

test("a new state is valid and has one space", () => {
  assert.equal(S.validate(S.empty()).ok, true);
  assert.equal(S.empty().spaces.length, 1);
});
test("changes never alter the state they started from", () => {
  const s = base(), before = JSON.stringify(s);
  S.addPin(s, s.spaces[0].id, link("A"));
  S.moveSpace(s, s.spaces[0].id, 2);
  S.removeSpace(s, s.spaces[1].id);
  assert.equal(JSON.stringify(s), before);
});
test("reordering keeps the current space", () => {
  const s = { ...base() }; s.currentId = s.spaces[0].id;
  const t = S.moveSpace(s, s.spaces[0].id, 2);
  assert.deepEqual(t.spaces.map((x) => x.name), ["Two", "Three", "One"]);
  assert.equal(t.currentId, s.currentId);
});
test("removing the current space selects its neighbour, and the last one can't go", () => {
  let s = base(); s.currentId = s.spaces[2].id;
  s = S.removeSpace(s, s.spaces[2].id);
  assert.equal(s.currentId, s.spaces[1].id);
  s = S.removeSpace(s, s.spaces[0].id);
  assert.throws(() => S.removeSpace(s, s.spaces[0].id), /last space/i);
});
test("names must be unique, not empty, and not look like Claude's groups", () => {
  const s = base();
  for (const name of [" two ", "TWO", "Claude", "✅ Done"]) assert.throws(() => S.addSpace(s, { name }), /already used/, name);
  assert.throws(() => S.addSpace(s, { name: "  " }), /name/i);
  assert.equal(S.editSpace(s, s.spaces[1].id, { name: "two" }).spaces[1].name, "two", "a space can change its own capitals");
  assert.equal(S.freeName(s, "Two"), "Two 2");
});
test("pins, folders and favourites", () => {
  let s = base(); const [a, b] = ids(s);
  s = S.addFolder(s, a, "Work", null, "f1");
  s = S.addPin(s, a, link("A"), "f1");
  s = S.addPin(s, a, link("B"));
  assert.deepEqual(s.spaces[0].pins.map((x) => x.title), ["Work", "B"]);
  assert.equal(S.find(s, "id-A").parentId, "f1");
  s = S.moveNode(s, "id-B", { spaceId: b, index: 0 });
  assert.equal(s.spaces[1].pins[0].title, "B");
  s = S.moveNode(s, "id-A", { favourites: true, index: 0 });
  assert.equal(s.favourites[0].title, "A");
  assert.equal(S.find(s, "f1").node.children.length, 0);
  s = S.editNode(s, "f1", { title: "Clients", open: false });
  assert.deepEqual([S.find(s, "f1").node.title, S.find(s, "f1").node.open], ["Clients", false]);
  s = S.removeNode(s, "f1");
  assert.equal(S.find(s, "f1"), null);
  assert.deepEqual(S.allLinks(s).map((x) => x.title).sort(), ["A", "B"]);
});
test("moving within a list lands where it was dropped", () => {
  let s = base(); const a = s.spaces[0].id;
  for (const n of ["A", "B", "C", "D"]) s = S.addPin(s, a, link(n));
  const order = (x) => x.spaces[0].pins.map((p) => p.title).join("");
  assert.equal(order(S.moveNode(s, "id-A", { spaceId: a, index: 3 })), "BCAD");
  assert.equal(order(S.moveNode(s, "id-D", { spaceId: a, index: 1 })), "ADBC");
  assert.equal(order(S.moveNode(s, "id-B", { spaceId: a, index: 1 })), "ABCD");
});
test("a folder can't go into itself, into favourites, or past four levels", () => {
  let s = base(); const a = s.spaces[0].id;
  s = S.addFolder(s, a, "1", null, "f1");
  for (const n of [2, 3, 4]) s = S.addFolder(s, a, String(n), `f${n - 1}`, `f${n}`);
  assert.throws(() => S.addFolder(s, a, "5", "f4"), /four/i);
  assert.throws(() => S.moveNode(s, "f1", { spaceId: a, folderId: "f3", index: 0 }), /itself/i);
  assert.throws(() => S.moveNode(s, "f1", { spaceId: a, folderId: "f1", index: 0 }), /itself/i);
  assert.throws(() => S.moveNode(s, "f4", { favourites: true, index: 0 }), /favourites/i);
  s = S.addFolder(s, a, "other", null, "g1"); s = S.addFolder(s, a, "inner", "g1", "g2");
  assert.throws(() => S.moveNode(s, "g1", { spaceId: a, folderId: "f3", index: 0 }), /four/i);
});
test("unsafe links are refused", () => {
  const s = base();
  assert.throws(() => S.addPin(s, s.spaces[0].id, link("X", "javascript:alert(1)")), /web address/i);
});
test("validate rejects damaged data and says why", () => {
  const start = base(), good = S.addPin(start, start.spaces[0].id, link("A"));
  const broken = (f) => { const c = structuredClone(good); f(c); return S.validate(c); };
  assert.equal(S.validate(good).ok, true);
  for (const f of [
    (c) => { c.version = 9; }, (c) => { c.spaces = []; }, (c) => { c.spaces[1].id = c.spaces[0].id; },
    (c) => { c.favourites.push({ id: "z", type: "link", title: "x", url: "file:///etc/passwd" }); },
    (c) => { c.spaces[1].name = c.spaces[0].name; }, (c) => { c.spaces[0].color = "url(x)"; }, (c) => { c.spaces[0].pins = "x"; },
    (c) => { c.favourites.push({ id: "z", type: "folder", title: "x", children: [] }); },
  ]) { const r = broken(f); assert.equal(r.ok, false, f.toString()); assert.ok(r.error.length > 5); }
  for (const junk of [null, 5, "x", [], {}]) assert.equal(S.validate(junk).ok, false);
});
test("validate keeps only the fields it knows, and repairs a missing current space", () => {
  const s = base(); s.extra = 1; s.spaces[0].onclick = "x"; s.currentId = "gone";
  const r = S.validate(s);
  assert.equal(r.ok, true); assert.equal(r.state.extra, undefined); assert.equal(r.state.spaces[0].onclick, undefined);
  assert.equal(r.state.currentId, r.state.spaces[0].id);
});
test("free names never loop: Claude's marks are dropped and long names shortened", () => {
  let s = base();
  assert.equal(S.freeName(s, "✅ To do"), "To do");
  assert.equal(S.freeName(s, "🔔"), "Claude 2");
  const long = "n".repeat(60);
  s = S.addSpace(s, { name: long });
  const next = S.freeName(s, long);
  assert.ok(next.length <= 60 && next !== long); S.addSpace(s, { name: next });
});
test("undo puts one thing back and leaves later work alone", () => {
  let s = base(); const [a, b] = ids(s);
  s = S.addFolder(s, a, "Work", null, "f1"); s = S.addPin(s, a, link("A"), "f1"); s = S.addPin(s, a, link("B"));
  const at = S.find(s, "f1"); s = S.removeNode(s, "f1"); s = S.addPin(s, b, link("C"));
  s = S.putBack(s, at.node, at);
  assert.deepEqual([s.spaces[0].pins.map((x) => x.title), s.spaces[1].pins.length], [["Work", "B"], 1]);
  assert.equal(S.putBack(s, at.node, at).spaces[0].pins.length, 2, "twice is once");
  const gone = s.spaces[0]; s = S.removeSpace(s, a); s = S.addSpace(s, { name: gone.name });
  s = S.putBackSpace(s, gone, 0);
  assert.deepEqual([s.spaces[0].id, s.spaces[0].name, S.validate(s).ok], [a, "One 2", true]);
});
test("ids from a file can't be names that code relies on", () => {
  for (const id of ["a b", "<x>", "", "x".repeat(101)]) { const s = base(); s.spaces[0].id = id; assert.equal(S.validate(s).ok, false, id); }
});
test("undo never puts a folder somewhere that couldn't be read back", () => {
  let s = base(); const a = s.spaces[0].id;
  s = S.addFolder(s, a, "P", null, "p"); s = S.addFolder(s, a, "F", "p", "f"); s = S.addPin(s, a, link("In"), "f");
  s = S.addFolder(s, a, "1", null, "d1"); s = S.addFolder(s, a, "2", "d1", "d2"); s = S.addFolder(s, a, "3", "d2", "d3");
  const at = S.find(s, "f"); s = S.removeNode(s, "f"); s = S.moveNode(s, "p", { spaceId: a, folderId: "d3" });
  s = S.putBack(s, at.node, at);
  assert.equal(S.validate(s).ok, true); assert.equal(S.find(s, "f").parentId, null); assert.ok(S.find(s, "id-In"));
});
test("a saved item can't pass itself off as an open tab", () => {
  const s = S.empty();
  s.favourites = [{ id: "tab-12", type: "link", title: "x", url: "https://x.com/" }];
  assert.equal(S.validate(s).ok, false);
});
