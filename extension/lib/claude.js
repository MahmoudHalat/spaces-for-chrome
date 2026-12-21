// Claude's extension marks its tab groups with an emoji. This isn't a published feature, so if it ever
// changes, this is the only file to fix. Until then such groups show under "Other groups" and nothing closes.
const MARKS = [["🔔", "asks"], ["⌛", "working"], ["⏳", "working"], ["✅", "done"]];

/** @returns {{status: "asks"|"working"|"done"|"unknown"|null, name: string}} null means: not one of Claude's. */
export function readMark(title = "") {
  const text = title.trim();
  for (const [mark, status] of MARKS) {
    if (text.startsWith(mark)) return { status, name: text.slice(mark.length).replace(/^\uFE0F/, "").trim() || "Claude" };
  }
  return { status: text === "Claude" ? "unknown" : null, name: text };
}
