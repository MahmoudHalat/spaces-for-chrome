// Back up to a file, and restore from one.
import { validate } from "./state.js";
import { cleanOptions } from "./options.js";

const APP = "spaces-for-chrome";

export function toBackup(state, options) {
  return JSON.stringify({ app: APP, savedAt: new Date().toISOString(), state, options }, null, 2);
}

/** @returns {{ok: true, state, options} | {ok: false, error: string}} */
export function fromBackup(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file is damaged or incomplete. Nothing was changed." };
  }
  if (file?.app !== APP) return { ok: false, error: "This isn't a Spaces backup. Nothing was changed." };
  const checked = validate(file.state);
  if (!checked.ok) return { ok: false, error: `This backup can't be used: ${checked.error}. Nothing was changed.` };
  return { ok: true, state: checked.state, options: cleanOptions(file.options) };
}
