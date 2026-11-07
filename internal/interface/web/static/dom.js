// Onto Reality Map — the canvas and its 2D context, the theme-dependent canvas
// colours, and the wording that depends on the input kind (mouse or touch).

export const canvas = document.getElementById("map");
// TOUCH_UI is true when the main input is a finger (phones, tablets): the same
// media query the CSS uses to swap in the touch hint. It only picks the words
// the inspector uses ("tap" / "double-tap"); both input kinds always work.
// NARROW_MAX is the canvas width (CSS px) at or below which the boot view
// centres on you rather than on the whole map; it matches the CSS phone layout.
export const NARROW_MAX = 700;
const TOUCH_UI = typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;
export const TAP = TOUCH_UI ? "tap" : "click";
export const DOUBLE = TOUCH_UI ? "double-tap" : "double-click";
export const DOUBLE_OR_ENTER = TOUCH_UI ? "double-tap" : "double-click or Enter";
export const ctx = canvas.getContext("2d");

// themeColors caches the theme-dependent canvas colours (the CSS handles the
// DOM). They are read from the CSS custom properties so the map follows the
// light/dark toggle without duplicating the palette here; refreshThemeColors()
// re-reads them whenever the theme changes so we never call getComputedStyle per
// frame. The reachable/quantum/transition hues (logic.js) read the same on both
// themes, so only the label/current-node/depth tints need swapping.
export const themeColors = { ink: "#d7e0ff", dim: "#7a86b6", good: "#57e2a5", depth: "#5a6699", bg: "#05060d" };
export function refreshThemeColors() {
  const cs = getComputedStyle(document.body);
  const read = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  themeColors.ink = read("--ink", themeColors.ink);
  themeColors.dim = read("--dim", themeColors.dim);
  themeColors.good = read("--good", themeColors.good);
  themeColors.depth = read("--depth", themeColors.depth);
  themeColors.bg = read("--bg", themeColors.bg);
}
