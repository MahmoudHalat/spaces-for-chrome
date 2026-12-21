import test from "node:test";
import assert from "node:assert/strict";
import { isSafe, normalise, same, covers, host } from "../../extension/lib/links.js";

test("only web addresses are safe to open", () => {
  for (const good of ["https://a.com", "http://localhost:3000/x"]) assert.equal(isSafe(good), true, good);
  for (const bad of ["file:///x", "javascript:1", "chrome://settings", "data:text/html,x", "", null, undefined, "not a url", " javascript:1"]) assert.equal(isSafe(bad), false, String(bad));
});
test("the same page is recognised with www, a trailing slash or a fragment", () => {
  assert.equal(same("https://www.a.com/#x", "https://a.com"), true);
  assert.equal(same("https://A.com/p/", "https://a.com/p"), true);
  assert.equal(same("https://a.com/p?x=1", "https://a.com/p?x=2"), false);
  assert.equal(same("", ""), false);
});
test("web apps that put the page in the fragment stay separate", () => {
  assert.equal(same("https://mail.a.com/#/inbox", "https://mail.a.com/#/sent"), false);
});
test("a pin covers its own page and pages under it, and nothing else", () => {
  assert.equal(covers("https://github.com", "https://github.com/a/b"), true);
  assert.equal(covers("https://github.com/a", "https://github.com/a?tab=x"), true);
  assert.equal(covers("https://github.com/a", "https://github.com/ab"), false);
  assert.equal(covers("https://git.com", "https://git.com.evil.io"), false);
  assert.equal(covers("https://a.com", "http://a.com/x"), true);
});
test("host and normalise cope with junk", () => {
  assert.equal(host("https://www.a.com/x"), "a.com");
  assert.equal(host("junk"), "");
  assert.equal(normalise("junk"), "junk");
});
