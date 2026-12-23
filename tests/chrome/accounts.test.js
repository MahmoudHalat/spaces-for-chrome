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
  await h.click(`(document.querySelector("#favs button"))`); await h.idle(600);
  assert.ok((await groupTabs(h, "Work")).includes(MAIL), "Work has no account set: the saved address");
  await h.run(`app.carousel.go(1,false)`); await h.idle(500);
  await h.click(`(document.querySelector("#favs button"))`); await h.idle(600);
  const home = await groupTabs(h, "Home");
  assert.ok(home.includes("https://mail.google.com/mail/u/1/"), JSON.stringify(home));
  assert.ok((await groupTabs(h, "Work")).includes(MAIL), "Work keeps its own Mail tab");
  assert.equal((await h.look()).favs[0], "Gmail*");
  await h.click(`([...document.querySelectorAll(".page:not([inert]) .row")].find(r=>r.querySelector(".t").textContent==="Calendar").querySelector(".go"))`); await h.idle(600);
  assert.ok((await groupTabs(h, "Home")).includes("https://calendar.google.com/calendar/u/1/r"), "a Google pin too");
  await h.run(`app.carousel.go(0,false)`); await h.idle(400);
  await h.click(`(document.querySelector("#favs button"))`); await h.idle(500);
  assert.equal((await groupTabs(h, "Work")).filter((u) => u.includes("mail.google")).length, 1, "back in Work, its own tab again, not a new one");
  assert.deepEqual(chrome.errors, []);
});

test("switching account in Gmail teaches the space; it can be set by hand; it survives a reload", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: state() }); t.after(() => chrome.stop());
  await h.click(`(document.querySelector("#favs button"))`); await h.idle(600);
  await h.run(`chrome.tabs.query({active:true,windowId:app.windowId}).then(([x])=>chrome.tabs.update(x.id,{url:"https://mail.google.com/mail/u/2/#inbox"}))`); await h.idle(700);
  assert.equal(await h.run(`app.space.google`), 2);
  assert.match((await h.look()).toast, /Work now opens Google in account 3/);
  await h.run(`chrome.tabs.create({windowId:app.windowId,url:"https://mail.google.com/mail/u/4/"}).then(()=>1)`); await h.idle(1200);
  assert.equal(await h.run(`app.space.google`), 2, "an ordinary tab doesn't change it, only a pin's or favourite's");
  await h.click(`(document.querySelectorAll("#spaces button")[0])`, "right"); await h.click(`([...document.querySelectorAll("#menu button")].find(b=>b.textContent.includes("Edit space")))`);
  assert.equal(await h.run(`document.querySelector("#sheet select").value`), "2");
  await h.run(`(s=>{s.value="0";s.dispatchEvent(new Event("change"))})(document.querySelector("#sheet select"))`);
  await h.click(`([...document.querySelectorAll("#sheet button")].find(b=>b.textContent==="Save"))`); await h.idle(300);
  assert.equal(await h.run(`chrome.storage.local.get("state").then(x=>x.state.spaces[0].google)`), 0);
  assert.deepEqual(chrome.errors, []);
});

const CALL = "https://meet.google.com/abc-defg-hij";
const meets = async (h, name) => (await groupTabs(h, name)).filter((u) => u.includes("meet."));
const open = (h, url, more = "") => h.run(`chrome.tabs.create({windowId:app.windowId,url:${JSON.stringify(url)}${more}}).then(t=>t.id)`);

test("Meet links from outside Spaces open in the space's own account, and a tab already in Meet is never touched", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: state() }); t.after(() => chrome.stop());
  await h.run(`app.carousel.go(1,false)`); await h.idle(500);
  const id = await open(h, `${CALL}?authuser=0`); await h.idle(1200);   // as Chrome opens a link from another app
  assert.deepEqual(await meets(h, "Home"), [`${CALL}?authuser=1`]);
  await h.run(`chrome.tabs.update(${id},{url:"${CALL}?authuser=3"}).then(()=>1)`); await h.idle(900);
  assert.deepEqual(await meets(h, "Home"), [`${CALL}?authuser=3`], "switched in Meet: the user's choice stays");
  await h.run(`chrome.tabs.remove(${id})`); await h.idle(300);

  // Typed or pasted into a blank tab.
  const blank = await h.run(`app.newTab().then(()=>chrome.tabs.query({active:true,windowId:app.windowId})).then(([x])=>x.id)`); await h.idle(500);
  await h.run(`chrome.tabs.update(${blank},{url:"${CALL}"}).then(()=>1)`); await h.idle(900);
  assert.deepEqual(await meets(h, "Home"), [`${CALL}?authuser=1`]);
  await h.run(`chrome.tabs.update(${blank},{url:"${sites.url("news")}"}).then(()=>1)`); await h.idle(600);
  await h.run(`chrome.tabs.update(${blank},{url:"https://meet.new/"}).then(()=>1)`); await h.idle(900);
  assert.deepEqual(await meets(h, "Home"), ["https://meet.google.com/new?authuser=1"], "a new meeting too");
  await h.run(`chrome.tabs.remove(${blank})`); await h.idle(300);

  // Clicked in another account's Calendar.
  const calendar = await open(h, "https://calendar.google.com/calendar/u/2/r"); await h.idle(900);
  await open(h, `${CALL}?authuser=2`, `,openerTabId:${calendar}`); await h.idle(1000);
  assert.deepEqual(await meets(h, "Home"), [`${CALL}?authuser=2`]);
  assert.deepEqual(chrome.errors, []);
});

test("Meet stays as it is in a space with no account, in another group, and when closed tabs are reopened", async (t) => {
  const { chrome, helper: h } = await ready(sites, { state: state() }); t.after(() => chrome.stop());
  const id = await open(h, `${CALL}?authuser=2`); await h.idle(1200);
  assert.deepEqual(await meets(h, "Work"), [`${CALL}?authuser=2`], "Work has no account set");
  await h.run(`app.browser.read(app.state.spaces).then(()=>app.closeTabs(app.browser.tabs.filter(x=>x.id===${id})))`); await h.idle(400);
  await h.run(`app.change(s=>({...s,spaces:s.spaces.map(x=>x.id==="work"?{...x,google:1}:x)}))`);
  await h.run(`app.browser.reopen([{spaceId:"work",title:"Work",tabs:[{url:"${CALL}?authuser=2"}]}],app.space,app.state.spaces)`); await h.idle(1000);
  assert.deepEqual(await meets(h, "Work"), [`${CALL}?authuser=2`], "reopened as it was");
  const other = await open(h, sites.url("news")); await h.idle(900);
  await h.run(`chrome.tabs.group({tabIds:[${other}],createProperties:{windowId:app.windowId}}).then(g=>chrome.tabGroups.update(g,{title:"Else"}))`); await h.idle(400);
  await h.run(`chrome.tabs.update(${other},{url:"${CALL}?authuser=0"}).then(()=>1)`); await h.idle(900);
  assert.deepEqual(await meets(h, "Else"), [`${CALL}?authuser=0`], "not one of the spaces");
  assert.deepEqual(chrome.errors, []);
});
