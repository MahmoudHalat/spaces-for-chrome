import test from "node:test";
import assert from "node:assert/strict";
import { readMark } from "../../extension/lib/claude.js";
test("Claude's marks", () => {
  assert.deepEqual(readMark("🔔Book travel"), { status: "asks", name: "Book travel" });
  assert.deepEqual(readMark("⌛ Check logs"), { status: "working", name: "Check logs" });
  assert.deepEqual(readMark("✅Compare"), { status: "done", name: "Compare" });
  assert.deepEqual(readMark("✅"), { status: "done", name: "Claude" });
  assert.deepEqual(readMark("Claude"), { status: "unknown", name: "Claude" });
  assert.deepEqual(readMark("Claude notes"), { status: null, name: "Claude notes" });
  assert.deepEqual(readMark(undefined), { status: null, name: "" });
});
