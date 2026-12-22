// Preferences: how the helper looks and where it sits.
const CHOICES = { look: ["auto", "light", "dark"], place: ["float", "dock"], side: ["left", "right"] };

export const DEFAULTS = Object.freeze({ look: "auto", tint: 1, grain: 1, place: "float", side: "left", follow: true, openAtStart: true, onlyWithChrome: true });

/** Fills gaps with defaults and drops anything unknown. */
export function cleanOptions(value = {}) {
  const options = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    const v = value?.[key];
    if (CHOICES[key]) { if (CHOICES[key].includes(v)) options[key] = v; }
    else if (typeof DEFAULTS[key] === "boolean") { if (typeof v === "boolean") options[key] = v; }
    else if (Number.isFinite(v)) options[key] = Math.min(2, Math.max(0, v));
  }
  return options;
}
