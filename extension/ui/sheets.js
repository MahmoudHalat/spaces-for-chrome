// The panel that slides up over the list: settings, editing a space, import, backup, and small questions.
import { addSpace, COLORS, editSpace } from "../lib/state.js";
import { search } from "../lib/emoji.js";
import { mergeArc, readArc } from "../lib/arc.js";
import { fromBackup, toBackup } from "../lib/backup.js";
import { countTabs } from "../lib/sessions.js";
import { $, describe, el, iconButton } from "./dom.js";
import { hideTip } from "./tips.js";

export const HUES = { cyan: 215, blue: 265, purple: 300, pink: 350, red: 25, orange: 58, yellow: 95, green: 155 };

let onClosed = null, opener = null, currentName = null;

export const sheetIsOpen = () => !$("sheet").hidden;
export const openSheetName = () => (sheetIsOpen() ? currentName : null);

/** Shows a sheet. `closed` runs once when it goes away, whatever the reason. */
function openSheet(app, name, title, content, closed = null) {
  const again = sheetIsOpen() && currentName === name;
  if (!again) {
    onClosed?.();
    if (!sheetIsOpen()) opener = describe(document.activeElement);
  }
  onClosed = closed;
  currentName = name;
  hideTip();
  const sheet = $("sheet"), top = el("header");
  top.append(el("h1", "", title), iconButton("close", "Close", () => closeSheet(app)));
  const scroll = again ? sheet.scrollTop : 0;
  sheet.replaceChildren(top, ...content.filter(Boolean));
  sheet.classList.toggle("still", again);
  sheet.hidden = false;
  sheet.scrollTop = scroll;
  $("gear").setAttribute("aria-expanded", name === "settings");
  app.widen(true);
  // Start on the first real choice, not on the close button, whose label would pop up.
  if (!again) (sheet.querySelector("[data-first]") ?? sheet.querySelector(":scope > :not(header) button, :scope > :not(header) input, :scope > button"))?.focus({ preventScroll: true });
}

export function closeSheet(app) {
  if (!sheetIsOpen()) return;
  $("sheet").hidden = true;
  $("sheet").replaceChildren();
  $("gear").setAttribute("aria-expanded", "false");
  app.widen(false);
  const run = onClosed;
  onClosed = currentName = null;
  run?.();
  if (!sheetIsOpen()) opener?.()?.focus({ preventScroll: true });
}

// ---- Parts

function button(label, run, className = "wide") {
  const b = el("button", className, label, { type: "button" });
  b.addEventListener("click", run);
  return b;
}

/** A row of options. `wide`: no label beside it, the options share the sheet's whole width. */
function choice(label, options, chosen, run, wide = false) {
  const line = el("div", wide ? "set wide-choice" : "set"), group = el("div", "choice", null, { role: "group", "aria-label": label });
  if (wide) line.append(group);
  else line.append(el("span", "", label), group);
  for (const [value, text] of options) {
    const b = button(text, () => {
      for (const other of group.children) other.setAttribute("aria-pressed", other === b);
      run(value);
    }, "");
    b.setAttribute("aria-pressed", value === chosen);
    group.append(b);
  }
  return line;
}

function toggle(label, on, run, note = null) {
  const line = el("label", "set"), box = el("input", "switch", null, { type: "checkbox", role: "switch" }), text = el("span", "", label);
  box.checked = on;
  box.addEventListener("change", () => run(box.checked));
  if (note) text.append(el("small", "", note));
  line.append(text, box);
  return line;
}

function slider(label, value, preview, done) {
  const line = el("label", "set"), input = el("input", "", null, { type: "range", min: "0", max: "2", step: "0.05" });
  input.value = value;
  input.addEventListener("input", () => preview(Number(input.value)));
  input.addEventListener("change", done);
  line.append(el("span", "", label), input);
  return line;
}

function swatches(label, chosen, run) {
  const group = el("div", "swatches", null, { role: "group", "aria-label": label });
  for (const color of COLORS) {
    const name = color[0].toUpperCase() + color.slice(1);
    const b = el("button", "", null, { type: "button", title: name, "aria-label": name, "aria-pressed": color === chosen });
    b.style.setProperty("--swatch", HUES[color]);
    b.addEventListener("click", () => {
      for (const other of group.children) other.setAttribute("aria-pressed", other === b);
      run(color);
    });
    group.append(b);
  }
  return group;
}

/** The same key press mustn't also click whatever gets focus next. */
function onEnter(event, run) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  run();
}

const problem = (message) => el("p", "problem", message, { role: "alert" });

// ---- Settings

/** A list of plain rows, for actions that open something: lighter than a stack of big buttons. */
function list(items) {
  const box = el("div", "list");
  for (const [label, run, className = ""] of items) {
    const row = el("button", className, label, { type: "button" });
    row.addEventListener("click", run);
    box.append(row);
  }
  return box;
}

/** macOS tints the window's bar with the wallpaper. You click the bar once, and the sidebar starts in the same colour. */
async function matchBar(app) {
  app.toast("Click the empty part of the bar at the top of Spaces");
  const picked = await new EyeDropper().open().catch(() => null);   // Esc: nothing changes
  if (!picked) return;
  app.setOptions({ bar: picked.sRGBHex });
  app.toast("The top bar matches now");
}

let moreOpen = false;   // "More" stays as it was left while the helper is open

export function settings(app) {
  const o = app.options, set = (change) => app.setOptions(change), again = () => settings(app);
  const more = el("details", "more");
  more.open = moreOpen;
  more.addEventListener("toggle", () => { moreOpen = more.open; });
  more.append(
    el("summary", "", "More"),
    slider("Colour strength", o.tint, (tint) => app.preview({ tint }), () => app.saveOptions()),
    slider("Texture", o.grain, (grain) => app.preview({ grain }), () => app.saveOptions()),
    toggle("Follow Chrome", o.follow, (follow) => set({ follow }), "Moves with Chrome's window"),
    toggle("Open when Chrome starts", o.openAtStart, (openAtStart) => set({ openAtStart })),
    toggle("Bring back tabs", o.bringBack, (bringBack) => set({ bringBack }), "Reopens your last tabs when Chrome starts"),
    list([
      ["Line up with Chrome", () => app.lineUp()],
      ["Match the top bar", () => matchBar(app)],
      ["Back up to a file", () => backUp(app)],
      ["Restore from a backup", () => restoreSheet(app)],
      ["Load missing site icons", async () => {
        const n = app.iconsMissing().length;
        if (!n) return app.toast("Every site's icon is already here");
        if (await confirmSheet(app, `Load icons for ${plural(n, "site")}?`, ICONS_NOTE, "Load icons")) app.loadIcons();
      }],
      ["Reopen earlier tabs", () => earlierSheet(app)],
    ]),
    button("Close Spaces", () => app.close(), "wide quiet"),
  );
  openSheet(app, "settings", "Settings", [
    el("h2", "section", "Appearance"),
    choice("Look", [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]], o.look, (look) => set({ look }), true),
    el("div", "space-colour", `${app.space.icon}  ${app.space.name}`),
    swatches(`Colour of ${app.space.name}`, app.space.color, (color) => app.change((s) => editSpace(s, app.space.id, { color }))),
    el("h2", "section", "Window"),
    choice("Side", [["left", "Left side"], ["right", "Right side"]], o.side, (side) => { set({ side }); app.lineUp(); }, true),
    list([["New space", () => spaceEditor(app, null, again)], ["Import from Arc", () => importSheet(app)]]),
    more,
  ]);
}

// ---- A space

/** A new space, or a space's name, emoji, colour and Google account: a big emoji, a name, a colour, done. */
export function spaceEditor(app, space, after = null) {
  const draft = { google: space?.google ?? null, name: space?.name ?? "", icon: space?.icon ?? "📁", color: space?.color ?? COLORS.find((c) => !app.state.spaces.some((s) => s.color === c)) ?? "blue" };
  const icon = el("button", "icon-pick", draft.icon, { type: "button", "aria-label": "Change emoji", title: "Change emoji", "aria-expanded": "false" });
  const tint = () => icon.style.setProperty("--swatch", HUES[draft.color]);
  tint();
  const name = el("input", "field big-name", null, { type: "text", placeholder: "Name your space", "aria-label": "Name", maxlength: "60", "data-first": "", spellcheck: "false" });
  name.value = draft.name;
  const trouble = el("div"), picker = emojiPicker((emoji) => {
    draft.icon = icon.textContent = emoji;
    picker.hidden = true;
    icon.setAttribute("aria-expanded", "false");
    name.focus();
  });
  picker.hidden = true;
  icon.addEventListener("click", () => {
    picker.hidden = !picker.hidden;
    icon.setAttribute("aria-expanded", !picker.hidden);
    if (!picker.hidden) picker.querySelector("input").focus();
  });

  let saving = false;
  const save = async () => {
    draft.name = name.value;
    try {
      const next = space ? editSpace(app.state, space.id, draft) : addSpace(app.state, draft);
      saving = true;
      closeSheet(app);
      await app.replaceState(next, { go: space ? null : next.spaces.at(-1).id });
      if (space) await app.browser.label(app.state.spaces.find((s) => s.id === space.id));
      after?.();
    } catch (error) {
      trouble.replaceChildren(problem(error.message));
      name.focus();
    }
  };
  name.addEventListener("keydown", (e) => onEnter(e, save));

  const hero = el("div", "space-hero");
  hero.append(icon, name);
  const colours = swatches("Colour", draft.color, (color) => { draft.color = color; tint(); });

  // Which Google account Mail, Calendar, Drive, Docs and Meet open in. A new space learns it on its own.
  let google = null;
  if (space) {
    const select = el("select", "", null, { "aria-label": "Google account" });
    select.append(new Option("First", ""), ...Array.from({ length: 6 }, (_, n) => new Option(`Account ${n + 1}`, String(n))));
    select.value = draft.google === null ? "" : String(draft.google);
    select.addEventListener("change", () => { draft.google = select.value === "" ? null : Number(select.value); });
    google = el("label", "account-row", null, { title: "Mail, Calendar, Drive, Docs and Meet open in this account here.\nSpaces learns it when you switch account in one of them." });
    google.append(el("span", "", "Google account"), select);
  }
  openSheet(app, "space", space ? "Edit space" : "New space", [hero, picker, colours, google, trouble, button(space ? "Save" : "Create space", save, "wide main")], () => { if (!saving) after?.(); });
}

function emojiPicker(onPick) {
  const box = el("div", "emojis"), field = el("input", "field", null, { type: "text", placeholder: "Search, or type any emoji", "aria-label": "Search emojis", spellcheck: "false" });
  const grid = el("div", "grid", null, { role: "listbox", "aria-label": "Emojis" });
  const fill = () => {
    const found = search(field.value);
    grid.replaceChildren(...found.map((emoji) => {
      const b = el("button", "", emoji, { type: "button", role: "option", tabindex: "-1" });
      b.addEventListener("click", () => onPick(emoji));
      return b;
    }));
    if (!found.length) grid.append(el("div", "none", "No match. Press fn+E to pick any Mac emoji."));
  };
  field.addEventListener("input", fill);
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); grid.querySelector("button")?.click(); }
    if (e.key === "ArrowDown") { e.preventDefault(); grid.querySelector("button")?.focus(); }
  });
  grid.addEventListener("keydown", (e) => {
    const all = [...grid.querySelectorAll("button")], at = all.indexOf(document.activeElement);
    const across = Math.max(1, Math.floor(grid.clientWidth / 30)), step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[e.key];
    if (!step) return;
    e.preventDefault();
    (all[at + step] ?? (step < 0 ? field : all[at]))?.focus();
  });
  box.append(field, grid);
  fill();
  return box;
}

// ---- Small questions

/** @returns {Promise<string>} what was typed, or "" if cancelled */
export function askText(app, title, value, placeholder = "Name") {
  return new Promise((answer) => {
    let result = "";
    const field = el("input", "field", null, { type: "text", placeholder, "aria-label": title, maxlength: "60", "data-first": "" });
    field.value = value;
    const done = () => { result = field.value.trim(); closeSheet(app); };
    field.addEventListener("keydown", (e) => onEnter(e, done));
    const actions = el("div", "actions");
    actions.append(button("Cancel", () => closeSheet(app), "wide quiet"), button("Save", done, "wide main"));
    openSheet(app, "ask", title, [field, actions], () => answer(result));
    field.select();
  });
}

/** @returns {Promise<boolean>} */
export function confirmSheet(app, title, text, action) {
  return new Promise((answer) => {
    let result = false;
    const actions = el("div", "actions"), no = button("Cancel", () => closeSheet(app), "wide quiet");
    no.dataset.first = "";
    actions.append(no, button(action, () => { result = true; closeSheet(app); }, "wide danger"));
    openSheet(app, "confirm", title, [el("p", "", text), actions], () => answer(result));
  });
}

// ---- Import, back up, restore

function filePicker(label, run, first = true) {
  const line = el("label", "wide main file", label), input = el("input", "", null, { type: "file", accept: ".json,application/json" });
  if (first) input.dataset.first = "";
  input.addEventListener("change", async () => { if (input.files[0]) run(await input.files[0].text()); });
  line.append(input);
  return line;
}

const ICONS_NOTE = "Opens each site once in a minimised window, so Chrome saves its icon. Spaces itself downloads nothing. The sites see a visit, and it appears in your history.";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const ARC_FOLDER = "~/Library/Application Support/Arc";

export function importSheet(app, trouble = null) {
  const steps = el("ol");
  steps.append(el("li", "", "Copy this folder's address:"), el("li", "", "Click “Choose Arc's file”, press ⌘⇧G, and paste it."), el("li", "", "Open StorableSidebar.json."));
  const path = button(ARC_FOLDER, async () => {
    try {
      await navigator.clipboard.writeText(ARC_FOLDER);
      path.textContent = "Copied";
    } catch {
      getSelection().selectAllChildren(path);
    }
    setTimeout(() => { path.textContent = ARC_FOLDER; }, 1500);
  }, "path");
  steps.children[0].append(path);
  openSheet(app, "import", "Import from Arc", [
    el("p", "", "Brings over your spaces, pinned links, folders and favourites. Nothing is saved until you say so."), steps,
    trouble && problem(trouble),
    filePicker("Choose Arc's file", (text) => {
      try {
        previewImport(app, readArc(text));
      } catch (error) {
        importSheet(app, error.message);
      }
    }),
  ]);
}

function previewImport(app, arc) {
  const chosen = { spaces: new Set(arc.spaces.map((s) => s.id)), open: new Set(), favourites: true, icons: false };
  const pick = (set, id) => (on) => (on ? set.add(id) : set.delete(id));
  const links = (nodes) => nodes.reduce((n, x) => n + (x.type === "folder" ? links(x.children) : 1), 0);
  const lines = arc.spaces.flatMap((s) => {
    const open = arc.openTabs[s.id].length;
    return [
      toggle(`${s.icon} ${s.name}`, true, pick(chosen.spaces, s.id), plural(links(s.pins), "pinned link")),
      open ? Object.assign(toggle(`Also its ${plural(open, "open tab")}`, false, pick(chosen.open, s.id), "Saved in a folder, not opened"), { className: "set sub" }) : null,
    ];
  });
  const skipped = el("details");
  skipped.append(el("summary", "", `${plural(arc.skipped.length, "link")} can't come over`), ...arc.skipped.map((s) => el("p", "", `${s.title}: ${s.reason.toLowerCase()}`)));
  openSheet(app, "import-preview", "What was found", [
    el("p", "", `${plural(arc.total, "link")} in ${plural(arc.spaces.length, "space")}, with ${plural(arc.counts.folders, "folder")}.`),
    ...lines,
    arc.favourites.length ? toggle("Favourites", true, (on) => { chosen.favourites = on; }, plural(arc.favourites.length, "link")) : null,
    arc.skipped.length ? skipped : null,
    toggle("Load site icons", false, (on) => { chosen.icons = on; }, ICONS_NOTE),
    button("Import", async () => {
      const before = app.state;
      let next;
      try {
        next = mergeArc(before, arc, chosen);
      } catch (error) {
        return importSheet(app, error.message);
      }
      closeSheet(app);
      await app.finishImport(next);
      app.toast("Imported from Arc", () => app.replaceState(before, { go: before.currentId }), { whole: true });
      if (chosen.icons) app.loadIcons();
    }, "wide main"),
  ]);
}

/** Saves text as a file in the Downloads folder. */
function download(name, text) {
  const link = el("a", "", null, { download: `${name}-${new Date().toISOString().slice(0, 10)}.json` });
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function backUp(app) {
  const state = { ...app.state, lastBackupAt: Date.now() };
  download("spaces-backup", toBackup(state, app.options));
  app.replaceState(state);
  app.toast("Backed up to your Downloads folder");
}

/** The last few sessions, in case an offer was missed or dismissed. */
export async function earlierSheet(app) {
  const { sessions = [] } = await chrome.storage.local.get("sessions"), { sessionId } = await chrome.storage.session.get("sessionId");
  const when = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const old = sessions.filter((s) => s.id !== sessionId);
  openSheet(app, "earlier", "Reopen earlier tabs", old.length
    ? [el("p", "", "Opens the tabs from then that aren't open now, asleep until you click them."), ...old.map((s) => button(`${when.format(s.at)}: ${plural(countTabs(s.groups), "tab")}`, () => { closeSheet(app); app.reopenTabs(s.groups); }))]
    : [el("p", "", "Nothing yet. Tabs are remembered each time Chrome quits or crashes.")]);
}

export async function restoreSheet(app, trouble = null) {
  const { damagedState } = await chrome.storage.local.get("damagedState");
  openSheet(app, "restore", "Restore from a backup", [
    el("p", "", "Replaces your spaces and pinned links with the ones in the file. Open tabs stay open. You can undo this right after."),
    trouble && problem(trouble),
    filePicker("Choose a backup", async (text) => {
      const file = fromBackup(text);
      if (!file.ok) return restoreSheet(app, file.error);
      const before = app.state, options = app.options;
      closeSheet(app);
      app.setOptions({ look: file.options.look, tint: file.options.tint, grain: file.options.grain });
      await app.replaceState(file.state, { go: file.state.currentId });
      app.toast("Backup restored", () => { app.setOptions(options); return app.replaceState(before, { go: before.currentId }); }, { whole: true });
    }),
    damagedState !== undefined && button("Save the damaged copy to a file", () => download("spaces-damaged", JSON.stringify(damagedState, null, 2))),
  ]);
}

