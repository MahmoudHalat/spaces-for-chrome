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
fs.writeFileSync(new URL("arc-small.json", import.meta.url), JSON.stringify(data, null, 1) + "\n");
