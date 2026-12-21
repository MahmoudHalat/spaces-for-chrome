import test from "node:test";
import assert from "node:assert/strict";
import { toBackup, fromBackup } from "../../extension/lib/backup.js";
import * as S from "../../extension/lib/state.js";
test("back up, then restore, gives the same thing", () => {
  let s = S.empty(); s = S.addPin(s, s.spaces[0].id, { title: "A", url: "https://a.com/" });
  const r = fromBackup(toBackup(s, { look: "dark" }));
  assert.equal(r.ok, true); assert.deepEqual(r.state.spaces, s.spaces); assert.equal(r.options.look, "dark");
});
test("damaged or foreign files change nothing and say why", () => {
  const good = toBackup(S.empty(), {});
  for (const bad of ["", "{", good.slice(0, good.length / 2), "{}", '{"app":"other"}', good.replace(/"version": 1/g, '"version": 99')]) { const r = fromBackup(bad); assert.equal(r.ok, false); assert.equal(r.state, undefined); assert.ok(r.error.length > 10); }
});
test("options from a file can't smuggle in anything unknown", () => {
  const f = JSON.parse(toBackup(S.empty(), {})); f.options = { look: "url(x)", tint: 99, evil: 1, side: "right" };
  const r = fromBackup(JSON.stringify(f));
  assert.deepEqual([r.options.look, r.options.tint, r.options.evil, r.options.side], ["auto", 2, undefined, "right"]);
});
