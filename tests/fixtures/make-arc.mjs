// Writes arc-small.json: invented data in the same shape as Arc's StorableSidebar.json.
import fs from "node:fs";
const tab = (id, parentID, savedURL, savedTitle, title = null) => ({ id, parentID, childrenIds: [], title, data: { tab: { savedURL, savedTitle } } });
const list = (id, parentID, title, childrenIds) => ({ id, parentID, title, childrenIds, data: { list: {} } });
const box = (id, childrenIds) => ({ id, parentID: null, title: null, childrenIds, data: { itemContainer: {} } });
const items = [
  box("w-pin", ["t-a", "f-clients"]), box("w-open", ["t-loose"]), box("h-pin", ["t-file"]), box("h-open", []), box("fav-1", ["t-mail"]), box("fav-2", ["t-mail2", "t-chat"]),
  tab("t-a", "w-pin", "https://alpha.example/", "Alpha", "Renamed"), list("f-clients", "w-pin", "Clients", ["f-inner", "t-b"]), list("f-inner", "f-clients", "Inner", ["t-deep"]),
  tab("t-deep", "f-inner", "https://deep.example/", "Deep"), tab("t-b", "f-clients", "https://beta.example/", "Beta"), tab("t-loose", "w-open", "https://loose.example/", "Loose"),
  tab("t-file", "h-pin", "file:///Users/x/a.pdf", "A file"), tab("t-mail", "fav-1", "https://mail.example/", "Mail"), tab("t-mail2", "fav-2", "https://mail.example/#inbox", "Mail again"), tab("t-chat", "fav-2", "https://chat.example/", "Chat"),
  tab("t-orphan", "nowhere", "https://orphan.example/", "Orphan"),
];
const space = (id, title, pin, open, emoji) => ({ id, title, containerIDs: ["pinned", pin, "unpinned", open], customInfo: emoji ? { iconType: { emoji_v2: emoji } } : {}, profile: { default: true } });
const alt = (a) => a.flatMap((x) => [x.id, x]);
const data = { version: 1, sidebar: { containers: [{ global: {} }, { spaces: alt([space("s-w", "Work", "w-pin", "w-open", "👨‍🚀"), space("s-h", "Home", "h-pin", "h-open", null)]), topAppsContainerIDs: [{ default: true }, "fav-1", { custom: {} }, "fav-2"], items: alt(items) }] } };
// --rich <file>: a bigger made-up file, for screenshots.
const rich = process.argv.indexOf("--rich");
if (rich < 0) {
  fs.writeFileSync(new URL("arc-small.json", import.meta.url), JSON.stringify(data, null, 1) + "\n");
} else {
  let n = 0;
  const all = [], id = () => `r${++n}`;
  const t = (parent, name) => { const x = tab(id(), parent, `https://${name.toLowerCase().replace(/[^a-z]+/g, "-")}.example/`, name); all.push(x); return x.id; };
  const l = (parent, name, make) => { const x = list(id(), parent, name, []); all.push(x); x.childrenIds = make(x.id); return x.id; };
  const b = (make) => { const x = box(id(), []); all.push(x); x.childrenIds = make(x.id); return x.id; };
  const spaces = [
    ["Work", "💼", (p) => [t(p, "Q1 roadmap"), l(p, "Design system", (q) => [t(q, "Components"), t(q, "Colour tokens"), t(q, "Icons")]), l(p, "Team", (q) => [t(q, "Standup notes"), t(q, "Hiring plan")]), t(p, "Analytics")], (p) => ["Pull request #482", "2027 planning", "Launch checklist"].map((x) => t(p, x))],
    ["Home", "🏡", (p) => [t(p, "Household budget"), t(p, "Weeknight recipes"), l(p, "Trips", (q) => [t(q, "Mountains"), t(q, "Coast")])], (p) => [t(p, "Garden plan")]],
    ["Side project", "🚀", (p) => [t(p, "Landing page"), t(p, "Feature ideas")], () => []],
    ["Reading", "📚", (p) => [t(p, "The case for slow software"), t(p, "Notes on design")], (p) => ["Long read", "Essay draft", "Paper"].map((x) => t(p, x))],
  ].map(([title, emoji, pinned, open], i) => ({ id: `s${i}`, title, containerIDs: ["pinned", b(pinned), "unpinned", b(open)], customInfo: { iconType: { emoji_v2: emoji } } }));
  const favs = b((p) => ["Mail", "Calendar", "Chat", "Music"].map((x) => t(p, x)));
  const file = { version: 1, sidebar: { containers: [{ global: {} }, { spaces: alt(spaces), topAppsContainerIDs: [{ default: true }, favs], items: alt(all) }] } };
  fs.writeFileSync(process.argv[rich + 1], JSON.stringify(file));
}
