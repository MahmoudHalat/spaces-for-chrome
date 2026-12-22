import test from "node:test";
import assert from "node:assert/strict";
import { cleanOptions, DEFAULTS } from "../../extension/lib/options.js";

test("the top bar's colour is a plain colour or the default", () => {
  assert.equal(cleanOptions({ bar: "#2A2f33" }).bar, "#2A2f33");
  for (const bar of ["red", "#fff", "#12345678", "url(x)", "#23292d;", 5, null, undefined]) assert.equal(cleanOptions({ bar }).bar, DEFAULTS.bar, String(bar));
});
