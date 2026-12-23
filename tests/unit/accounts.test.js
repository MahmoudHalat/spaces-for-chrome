import test from "node:test";
import assert from "node:assert/strict";
import { accountChosen, accountIn, meetFor, withAccount } from "../../extension/lib/accounts.js";

test("reads which Google account an address is for", () => {
  assert.equal(accountIn("https://mail.google.com/mail/u/1/#inbox"), 1);
  assert.equal(accountIn("https://calendar.google.com/calendar/u/2/r/week"), 2);
  assert.equal(accountIn("https://drive.google.com/drive/u/0/my-drive"), 0);
  assert.equal(accountIn("https://docs.google.com/document/d/abc/edit?authuser=3"), 3);
  assert.equal(accountIn("https://photos.google.com/u/1/albums"), 1);
  assert.equal(accountIn("https://mail.google.com/mail/"), null);
  assert.equal(accountIn("https://example.com/u/1/"), null);
  assert.equal(accountIn("https://docs.google.com/x?authuser=me@example.com"), null);
  assert.equal(accountIn("junk"), null);
});

test("opens the same place in another account", () => {
  assert.equal(withAccount("https://mail.google.com/mail/u/0/#inbox", 1), "https://mail.google.com/mail/u/1/#inbox");
  assert.equal(withAccount("https://mail.google.com/mail/", 2), "https://mail.google.com/mail/u/2/");
  assert.equal(withAccount("https://mail.google.com/", 1), "https://mail.google.com/mail/u/1/");
  assert.equal(withAccount("https://calendar.google.com/calendar/r", 1), "https://calendar.google.com/calendar/u/1/r");
  assert.equal(withAccount("https://drive.google.com/drive/my-drive", 1), "https://drive.google.com/drive/u/1/my-drive");
  assert.equal(withAccount("https://photos.google.com/", 3), "https://photos.google.com/u/3/");
  assert.equal(withAccount("https://docs.google.com/document/d/abc/edit", 1), "https://docs.google.com/document/d/abc/edit?authuser=1");
  assert.equal(withAccount("https://meet.google.com/abc-defg-hij?authuser=0", 2), "https://meet.google.com/abc-defg-hij?authuser=2");
  assert.equal(withAccount("https://github.com/", 1), "https://github.com/", "only Google");
  assert.equal(withAccount("https://mail.google.com/mail/u/0/", null), "https://mail.google.com/mail/u/0/", "no account set: unchanged");
});

test("round trip: an address made for an account reads back as that account", () => {
  for (const url of ["https://mail.google.com/mail/", "https://calendar.google.com/calendar/r", "https://docs.google.com/spreadsheets/d/x", "https://drive.google.com/"]) {
    for (const n of [0, 1, 4]) assert.equal(accountIn(withAccount(url, n)), n, `${url} ${n}`);
  }
});

test("only moving between Google's own apps in a Google pin's tab counts as choosing an account", () => {
  const mail = "https://mail.google.com/mail/u/0/";
  assert.equal(accountChosen(mail, "https://mail.google.com/mail/u/2/#inbox"), 2);
  assert.equal(accountChosen(mail, "https://docs.google.com/document/d/x/edit?authuser=1"), 1);
  for (const url of ["https://www.google.com/?authuser=7", "https://accounts.google.com/x?authuser=7", "https://sites.google.com/u/7/x", "https://mail.google.com.evil.example/mail/u/7/", "junk"]) assert.equal(accountChosen(mail, url), null, url);
  assert.equal(accountChosen("https://evil.example/", "https://mail.google.com/mail/u/7/"), null, "another site's pin can't");
});

test("a Meet link from anywhere opens in the space's account", () => {
  const call = "https://meet.google.com/abc-defg-hij";
  assert.equal(meetFor(call, "", 1), `${call}?authuser=1`, "from another app: no page before it");
  assert.equal(meetFor(`${call}?authuser=0`, "chrome://newtab/", 1), `${call}?authuser=1`, "Chrome's first account isn't a choice");
  assert.equal(meetFor(`${call}?authuser=0`, "https://app.slack.com/client/x", 2), `${call}?authuser=2`);
  assert.equal(meetFor("https://meet.new/", "", 1), "https://meet.google.com/new?authuser=1", "a new meeting is started by the right account");
  assert.equal(meetFor("https://meet.google.com/new", "", 1), "https://meet.google.com/new?authuser=1");
});

test("a Meet link clicked in a Google page keeps that page's account", () => {
  const call = "https://meet.google.com/abc-defg-hij";
  assert.equal(meetFor(`${call}?authuser=2`, "https://calendar.google.com/calendar/u/2/r", 1), null);
  assert.equal(meetFor(call, "https://mail.google.com/mail/u/2/#inbox", 1), `${call}?authuser=2`);
});

test("Meet is left alone when there is nothing to put right", () => {
  const call = "https://meet.google.com/abc-defg-hij";
  assert.equal(meetFor(`${call}?authuser=1`, "", 1), null, "already right");
  assert.equal(meetFor(call, "", 0), null, "no number means the first account");
  assert.equal(meetFor(call, "", null), null, "the space has no account of its own");
  assert.equal(meetFor(`${call}?authuser=2`, `${call}?authuser=1`, 1), null, "switched inside Meet");
  assert.equal(meetFor(`${call}?authuser=2`, "https://accounts.google.com/AccountChooser", 1), null, "chosen on Google's own page");
  assert.equal(meetFor(`${call}?authuser=me@example.com`, "", 1), null, "names the account itself");
  for (const url of ["https://docs.google.com/document/d/x/edit", "https://meet.google.com.evil.example/abc", "http://meet.google.com/abc", "junk", ""]) assert.equal(meetFor(url, "", 1), null, url);
});
