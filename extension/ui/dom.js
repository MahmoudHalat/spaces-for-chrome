// Small helpers for building the page. The interface moves between the docked window and the floating one,
// so everything looks up elements through `view.doc`, never through `document`.
export const view = { doc: document };
export const $ = (id) => view.doc.getElementById(id);
export const win = () => view.doc.defaultView;
export const calm = () => win().matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Makes an element. Text always goes in as text, so a page title can never become code. */
export function el(tag, className = "", text = null, attributes = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

/** Describes a control so the same one can be found after a redraw replaced it. */
export function describe(control) {
  const area = control?.closest?.("[id]");
  if (!control || control === view.doc.body || !area) return null;
  if (control.id) return () => $(control.id);
  // A row is known by its key, because a page can change its title at any time.
  const row = control.closest("[data-key], [data-space]");
  if (row) {
    const which = row === control ? -1 : [...row.querySelectorAll("button")].indexOf(control);
    const selector = row.dataset.key ? `[data-key="${CSS.escape(row.dataset.key)}"]` : `[data-space="${CSS.escape(row.dataset.space)}"]`;
    return () => {
      const now = [...($(area.id)?.querySelectorAll(selector) ?? [])].find((e) => !e.closest("[inert]"));
      return which < 0 ? now ?? null : now?.querySelectorAll("button")[which] ?? now?.querySelector("button") ?? null;
    };
  }
  const name = (e) => e.getAttribute("aria-label") || e.dataset.tip?.split("\n")[0] || e.title.split("\n")[0] || e.textContent;
  const alike = () => [...($(area.id)?.querySelectorAll("button, input") ?? [])].filter((e) => name(e) === wanted && !e.closest("[inert]"));
  const wanted = name(control), place = Math.max(0, alike().indexOf(control));
  return () => alike()[place] ?? alike()[0] ?? null;
}

const PATHS = {
  search: "M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500L20 20",
  float: "M8 8V5.500A1.500 1.500 0 0 1 9.500 4h9A1.500 1.500 0 0 1 20 5.500v9a1.500 1.500 0 0 1-1.500 1.500H16M5.500 8h9A1.500 1.500 0 0 1 16 9.500v9a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 4 18.500v-9A1.500 1.500 0 0 1 5.500 8z",
  plus: "M12 5.500v13M5.500 12h13",
  moon: "M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z",
  sweep: "M5 12.500h14M5 7.500h14M5 17.500h7",
  close: "M7 7l10 10M17 7L7 17",
  pin: "M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v5.500",
  unpin: "M9 4h6l-1 6 3 3v2h-4M10.300 10L7 13v2h5v5.500M4.500 4.500l15 15",
  check: "M5.500 12.500l4 4 9-9.500",
  bell: "M6.500 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5zM10.500 20.500h3",
  folder: "M3.500 7.500v10a1.500 1.500 0 0 0 1.500 1.500h14a1.500 1.500 0 0 0 1.500-1.500V9A1.500 1.500 0 0 0 19 7.500h-7.500L9.500 5H5a1.500 1.500 0 0 0-1.500 1.500z",
  folderOpen: "M3.500 17.500V6.500A1.500 1.500 0 0 1 5 5h4.500l2 2.500H18A1.500 1.500 0 0 1 19.500 9v1.500M3.500 17.500l2.300-6a1.500 1.500 0 0 1 1.400-1h13.300l-2.700 7.500a1.500 1.500 0 0 1-1.400 1H5a1.500 1.500 0 0 1-1.500-1.500z",
  gear: "M4 8h9M17 8h3M4 16h3M11 16h9M15 5.800a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 1 0 0-4.400zM9 13.800a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 1 0 0-4.400z",
  toOpen: "M12 4v10M8 10.500l4 4 4-4M5 19h14",
  moveTo: "M4 12h11M11.500 8l4 4-4 4M19.500 5v14",
  more: "M6 12h.01M12 12h.01M18 12h.01",
};

export function svg(name) {
  const ns = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  path.setAttribute("d", PATHS[name]);
  icon.append(path);
  return icon;
}

/** A button with only an icon. `tip` is the label shown on hover; a line break starts its second line. */
export function iconButton(icon, label, onClick, tip = label, className = "") {
  const button = el("button", className, null, { type: "button", "aria-label": label, title: tip });
  button.append(svg(icon));
  button.addEventListener("click", onClick);
  return button;
}
