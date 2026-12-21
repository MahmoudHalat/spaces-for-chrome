import test from "node:test";
import assert from "node:assert/strict";
import { launch, startSites, ready } from "./driver.js";
test("opens with nothing saved, and shows the sample", async (t) => {
  const sites = await startSites(); t.after(() => sites.stop());
  const chrome = await launch(); t.after(() => chrome.stop());
  const h = await chrome.openHelper();
  assert.equal((await h.look()).space, "General");
  await h.shot("first-run");
  assert.deepEqual(chrome.errors, []);
  const { chrome: two, helper } = await ready(sites); t.after(() => two.stop());
  console.log(JSON.stringify(await helper.look(), null, 1));
  await helper.shot("sample");
  assert.deepEqual(two.errors, []);
});
