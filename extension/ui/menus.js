// What each right-click menu offers.
import { addFolder, addPin, editNode, moveNode, find } from "../lib/state.js";
import { addressOf } from "../lib/browser.js";
import { isSafe } from "../lib/links.js";
import { openMenu } from "./menu.js";
import { askText, confirmSheet, spaceEditor } from "./sheets.js";

const toSpace = (app, except, run) => ({
  label: "Move to space",
  items: app.state.spaces.filter((s) => s.id !== except?.id).map((s) => ({ label: s.name, icon: s.icon, run: () => run(s) })),
});
const several = (app) => app.state.spaces.length > 1;

async function rename(app, node) {
  const title = await askText(app, "Rename", node.title);
  if (title) app.change((s) => editNode(s, node.id, { title }));
}

async function newFolder(app, space, parentId = null) {
  const title = await askText(app, "New folder", "", "Folder name");
  if (title) app.change((s) => addFolder(s, space.id, title, parentId));
}

export function pinMenu(app, at, node, space) {
  const inFolder = find(app.state, node.id)?.parentId;
  openMenu(at, [
    { label: "Rename", run: () => rename(app, node) },
    { label: "Add to favourites", run: () => app.moveNode(node.id, { favourites: true }) },
    several(app) ? toSpace(app, space, (s) => app.moveNode(node.id, { spaceId: s.id })) : null,
    inFolder ? { label: "Move out of folder", run: () => app.moveNode(node.id, { spaceId: space.id }) } : null,
    { label: "Unpin", run: () => app.unpin(node, space) },
  ].filter(Boolean));
}

export function favouriteMenu(app, at, link, tab) {
  openMenu(at, [
    { label: "Rename", run: () => rename(app, link) },
    { label: `Pin to ${app.space.name} instead`, run: () => app.moveNode(link.id, { spaceId: app.space.id }) },
    tab ? { label: "Close tab", run: () => app.closeTabs([tab]) } : null,
    { label: "Remove from favourites", run: () => app.unpin(link, null) },
  ].filter(Boolean));
}

export function folderMenu(app, at, node, space) {
  openMenu(at, [
    { label: "Rename", run: () => rename(app, node) },
    { label: "New folder inside", run: () => newFolder(app, space, node.id) },
    several(app) ? toSpace(app, space, (s) => app.moveNode(node.id, { spaceId: s.id })) : null,
    { label: "Delete folder", danger: true, run: () => app.removeFolder(node) },
  ].filter(Boolean));
}

export function tabMenu(app, at, tab, space) {
  const safe = isSafe(addressOf(tab));
  openMenu(at, [
    safe ? { label: `Pin to ${space.name}`, run: () => app.pin(tab, space) } : null,
    safe ? { label: "Add to favourites", run: () => app.favourite(tab) } : null,
    several(app) ? toSpace(app, space, (s) => app.moveTab(tab, s)) : null,
    { label: "Close tab", run: () => app.closeTabs([tab]) },
  ].filter(Boolean));
}

export function groupMenu(app, at, group, tabs) {
  openMenu(at, [
    { ...toSpace(app, null, (s) => app.moveTabs(tabs, s)), label: "Move tabs to space" },
    { label: "Make this a space", run: () => app.groupToSpace(group) },
  ]);
}

export function spaceMenu(app, at, space) {
  const index = app.state.spaces.findIndex((s) => s.id === space.id), last = app.state.spaces.length - 1;
  openMenu(at, [
    { label: "Edit space", run: () => spaceEditor(app, app.fresh(space)) },
    { label: "New folder", run: () => newFolder(app, space) },
    { label: "New space", run: () => spaceEditor(app, null) },
    index > 0 ? { label: "Move left", run: () => app.moveSpace(space.id, index - 1) } : null,
    index < last ? { label: "Move right", run: () => app.moveSpace(space.id, index + 1) } : null,
    several(app) ? { label: "Delete space", danger: true, run: () => deleteSpace(app, space) } : null,
  ].filter(Boolean));
}

export async function deleteSpace(app, space) {
  const { links, tabs, kept } = app.countsFor(space), count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const text = links || tabs ? `Its ${[links && count(links, "pinned link"), tabs && count(tabs, "open tab")].filter(Boolean).join(" and ")} will go too. You can undo this right after.` : "It's empty.";
  const rest = kept ? ` ${count(kept, "tab")} that can't be reopened, like a file, will move to another space.` : "";
  if (await confirmSheet(app, `Delete ${space.icon} ${space.name}?`, (kept && !links && !tabs ? "" : text) + rest, "Delete")) app.removeSpace(space);
}
