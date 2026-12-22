import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readArc, mergeArc } from "../../extension/lib/arc.js";
const small = fs.readFileSync(new URL("../fixtures/arc-small.json", import.meta.url), "utf8");
test("reads spaces, order, nesting, names and emojis", () => {
  const r = readArc(small);
  assert.deepEqual(r.spaces.map((s) => [s.name, s.icon]), [["Work", "👨‍🚀"], ["Home", "📁"]]);
  assert.deepEqual(r.spaces[0].pins.map((p) => p.title), ["Renamed", "Clients"]);
  const clients = r.spaces[0].pins[1];
  assert.equal(clients.type, "folder");
  assert.deepEqual(clients.children.map((c) => [c.type, c.title]), [["folder", "Inner"], ["link", "Beta"]]);
  assert.equal(clients.children[0].children[0].url, "https://deep.example/");
});
test("favourites merge without duplicates, and everything is accounted for", () => {
  const r = readArc(small);
  assert.deepEqual(r.favourites.map((f) => f.url), ["https://mail.example/", "https://chat.example/"]);
  assert.deepEqual(Object.values(r.openTabs).flat().map((t) => t.title), ["Loose"]);
  assert.deepEqual(r.skipped.map((s) => s.title), ["A file", "Orphan"]); assert.match(r.skipped[0].reason, /web address/i);
  assert.equal(r.counts.pinned + r.counts.favourites + r.counts.open + r.skipped.length, r.total);
  assert.equal(r.total, 9);
});
test("damaged files give a plain message", () => {
  for (const bad of ["", "{", "[]", "{}", '{"sidebar":{}}', '{"sidebar":{"containers":[{"items":5}]}}']) assert.throws(() => readArc(bad), /Arc/, bad);
});
test("a folder that contains itself doesn't hang", () => {
  const d = JSON.parse(small); const items = d.sidebar.containers[1].items;
  const f = items.find((i) => i.id === "f-inner"); f.childrenIds.push("f-clients");
  assert.ok(readArc(JSON.stringify(d)).total >= 9);
});
// Try your own: ARC_FILE="$HOME/Library/Application Support/Arc/StorableSidebar.json" npm test
test("a real Arc file: every link is accounted for", { skip: !process.env.ARC_FILE }, () => {
  const r = readArc(fs.readFileSync(process.env.ARC_FILE, "utf8"));
  console.log(JSON.stringify({ total: r.total, counts: r.counts, skipped: r.skipped.length, spaces: r.spaces.length }));
  assert.equal(r.counts.pinned + r.counts.favourites + r.counts.open + r.skipped.length, r.total);
});
test("merging fills an empty first space, keeps Arc's order, and leaves unticked things out", async () => {
  const S = await import("../../extension/lib/state.js");
  const arc = readArc(small), all = new Set(arc.spaces.map((s) => s.id));
  const start = S.empty();
  const s = mergeArc(start, arc, { spaces: all, open: new Set(), favourites: true });
  assert.deepEqual(s.spaces.map((x) => x.name), ["Work", "Home"], "the unused General space makes way");
  assert.equal(S.validate(s).ok, true, S.validate(s).error);
  assert.equal(s.favourites.length, 2);
  assert.equal(start.spaces.length, 1, "the state it started from is untouched");
  const again = mergeArc(s, readArc(small), { spaces: new Set(), open: new Set(), favourites: true });
  assert.equal(again.favourites.length, 2, "importing twice doesn't double favourites");
  const arc2 = readArc(small), two = mergeArc(s, arc2, { spaces: new Set([arc2.spaces[0].id]), open: new Set([arc2.spaces[0].id]), favourites: false });
  const added = two.spaces.find((x) => x.name === "Work 2");
  assert.equal(added.pins.at(-1).title, "Open in Arc"); assert.equal(added.pins.at(-1).children[0].title, "Loose");
  assert.equal(S.validate(two).ok, true);
});
test("titles that aren't text can't break the list", async () => {
  const S = await import("../../extension/lib/state.js"), d = JSON.parse(small);
  for (const i of d.sidebar.containers[1].items) if (i && typeof i === "object") i.title = { odd: 1 };
  const arc = readArc(JSON.stringify(d)), s = mergeArc(S.empty(), arc, { spaces: new Set(arc.spaces.map((x) => x.id)), open: new Set(), favourites: true });
  for (const l of S.allLinks(s)) assert.equal(typeof l.title, "string");
  assert.ok(s.spaces.every((x) => x.pins.every((p) => typeof p.title === "string")));
});
