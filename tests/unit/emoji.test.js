import test from "node:test";
import assert from "node:assert/strict";
import { EMOJI, isEmoji, search } from "../../extension/lib/emoji.js";
test("isEmoji accepts exactly one emoji", () => {
  for (const e of ["🚀", "👨‍🚀", "🇨🇦", "👍🏽", "❤️", "✈️", "1️⃣", "🏴󠁧󠁢󠁥󠁮󠁧󠁿"]) assert.equal(isEmoji(e), true, e);
  for (const e of ["a", "🚀🚀", "", " ", "1", "#", "🚀a", null]) assert.equal(isEmoji(e), false, String(e));
});
test("the list is big enough, unique, and all real emojis", () => {
  assert.ok(EMOJI.length >= 150, String(EMOJI.length));
  assert.equal(new Set(EMOJI.map((x) => x[0])).size, EMOJI.length);
  for (const [e, words] of EMOJI) { assert.equal(isEmoji(e), true, e); assert.ok(words.length > 1, e); }
});
test("search", () => {
  assert.ok(search("rocket").includes("🚀")); assert.ok(search("ROCK").includes("🚀"));
  assert.deepEqual(search("🦖"), ["🦖"], "a pasted emoji can be picked even if it isn't listed");
  assert.deepEqual(search("zzzz"), []);
});
