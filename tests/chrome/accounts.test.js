// Each space keeps its own Google account. Google's addresses go nowhere in these tests; only the addresses are checked.
import test from "node:test";
import assert from "node:assert/strict";
import { ready, sample, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const MAIL = "https://mail.google.com/mail/u/0/";
const groupTabs = (h, name) => h.run(`(async()=>{const [g]=await chrome.tabGroups.query({title:${JSON.stringify(name)}});return g?(await chrome.tabs.query({groupId:g.id})).map(t=>t.pendingUrl||t.url):[]})()`);
const state = () => {
  const s = sample(sites);
  s.favourites = [{ id: "fav-gmail", type: "link", title: "Gmail", url: MAIL }, ...s.favourites];
  s.spaces[1].google = 1;
  s.spaces[1].pins.push({ id: "p-cal", type: "link", title: "Calendar", url: "https://calendar.google.com/calendar/r" });
  return s;
};

test("Mail and Calendar open in each space's own account, each in its own tab", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: state() }); t.after(() => chrome.stop());
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(600);
  assert.ok((await groupTabs(h, "Work")).includes(MAIL), "Work has no account set: the saved address");
  await h.run(`app.carousel.go(1,false)`); await h.idle(500);
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(600);
  const home = await groupTabs(h, "Home");
  assert.ok(home.includes("https://mail.google.com/mail/u/1/"), JSON.stringify(home));
  assert.ok((await groupTabs(h, "Work")).includes(MAIL), "Work keeps its own Mail tab");
  assert.equal((await h.look()).favs[0], "Gmail*");
  await h.click(`([...view.doc.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t").textContent==="Calendar").querySelector(".go"))`); await h.idle(600);
  assert.ok((await groupTabs(h, "Home")).includes("https://calendar.google.com/calendar/u/1/r"), "a Google pin too");
  await h.run(`app.carousel.go(0,false)`); await h.idle(400);
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(500);
  assert.equal((await groupTabs(h, "Work")).filter((u) => u.includes("mail.google")).length, 1, "back in Work, its own tab again, not a new one");
  assert.deepEqual(chrome.errors, []);
});

test("switching account in Gmail teaches the space; it can be set by hand; it survives a reload", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: state() }); t.after(() => chrome.stop());
  await h.click(`(view.doc.querySelector("#favs button"))`); await h.idle(600);
  await h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([x])=>chrome.tabs.update(x.id,{url:"https://mail.google.com/mail/u/2/#inbox"}))`); await h.idle(700);
  assert.equal(await h.run(`app.space.google`), 2);
  assert.match((await h.look()).toast, /Work now opens Google in account 3/);
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:"https://mail.google.com/mail/u/4/"}).then(()=>1)`); await h.idle(1200);
  assert.equal(await h.run(`app.space.google`), 2, "an ordinary tab doesn't change it, only a pin's or favourite's");
  await h.click(`(view.doc.querySelectorAll("#spaces button")[0])`, "right"); await h.click(`([...view.doc.querySelectorAll("#menu button")].find(b=>b.textContent.includes("Edit space")))`);
  assert.equal(await h.run(`view.doc.querySelector("#sheet select").value`), "2");
  await h.run(`(s=>{s.value="0";s.dispatchEvent(new Event("change"))})(view.doc.querySelector("#sheet select"))`);
  await h.click(`([...view.doc.querySelectorAll("#sheet button")].find(b=>b.textContent==="Save"))`); await h.idle(300);
  assert.equal(await h.run(`chrome.storage.local.get("state").then(x=>x.state.spaces[0].google)`), 0);
  assert.deepEqual(chrome.errors, []);
});
