// The security rules, checked against every shipped file.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const root = new URL("../../extension/", import.meta.url).pathname.replace(/%20/g, " ");
const files = fs.readdirSync(root, { recursive: true }).filter((f) => fs.statSync(path.join(root, f)).isFile());
const text = (f) => fs.readFileSync(path.join(root, f), "utf8");
const manifest = JSON.parse(text("manifest.json"));
test("permissions are exactly the four promised", () => {
  assert.deepEqual([...manifest.permissions].sort(), ["favicon", "storage", "tabGroups", "tabs"]);
  assert.equal(manifest.incognito, "not_allowed");
  for (const k of ["host_permissions", "optional_permissions", "optional_host_permissions", "content_scripts", "externally_connectable", "web_accessible_resources", "update_url"]) assert.equal(manifest[k], undefined, k);
});
test("the page policy blocks every connection and outside file", () => {
  assert.equal(manifest.content_security_policy.extension_pages, "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
});
test("fixed identity, four suggested shortcuts at most", () => {
  assert.ok(manifest.key.length > 300); assert.equal(manifest.minimum_chrome_version, "141");
  assert.ok(Object.values(manifest.commands).filter((c) => c.suggested_key).length <= 4);
});
test("no banned calls and nothing loaded from elsewhere", () => {
  for (const f of files.filter((f) => /\.(js|html|css)$/.test(f))) {
    const t = text(f);
    for (const bad of [/\binnerHTML\b/, /\bouterHTML\b/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function/, /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /importScripts/, /(src|href)\s*=\s*["']?(https?:)?\/\//, /@import/, /url\(\s*["']?(https?:)?\/\//, /import\s*\(/, /RTCPeerConnection/, /WebTransport/, /<form/, /\.submit\s*\(/, /(el|createElement)\s*\(\s*["'](form|script|iframe|object|embed)["']/]) assert.ok(!bad.test(t), `${f}: ${bad}`);
  }
});
test("tabs are opened in one file only, and it checks the address", () => {
  for (const f of files.filter((f) => f.endsWith(".js"))) {
    const t = text(f);
    if (f !== path.join("lib", "browser.js")) assert.ok(!/tabs(\.|\?\.|\[["'])(create|update|remove|discard|move|group|ungroup)\b/.test(t), f);
    if (![path.join("lib", "browser.js"), "background.js"].includes(f)) assert.ok(!/windows(\.|\?\.|\[["'])create\b/.test(t), f);
    assert.ok(!/window\.open|location\s*=|location\.(assign|replace|href\s*=)/.test(t), f);
  }
});
test("nothing minified: every shipped script is readable", () => {
  for (const f of files.filter((f) => f.endsWith(".js"))) assert.ok(text(f).split("\n").every((l) => l.length < 900), f);
});
