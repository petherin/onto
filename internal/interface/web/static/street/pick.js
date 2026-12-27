// @ts-check
// Which picture a session gets, worked out from the state alone (no DOM, so
// it is unit-tested in Node: ../../street.test.mjs).

// pictureFor names the base picture for the changes the scene notes describe:
// the flooded street when they say the place is flooded, the gaslit one in the
// 1800s, otherwise home. A flood hides the century.
// Everything else that differs is a cut-out on top, or is only in the notes.
export function pictureFor(visuals) {
  if (visuals.includes("flooded")) return "flood";
  return visuals.includes("era-gaslight") ? "gaslight" : "home";
}

// unpainted lists the changed axes that nothing in the picture shows.
export function unpainted(sess, visuals) {
  if (!sess) return [];
  const out = [];
  if (sess.HubbleVolume && sess.HubbleVolume !== "Local" && !visuals.includes("flooded")) out.push("hubble");
  if (sess.Universe && sess.Universe !== "Origin") out.push("universe");
  if (sess.Mathematics && sess.Mathematics !== "Classical") out.push("mathematics");
  const t = Date.parse(sess.Time);
  if (Number.isFinite(t) && new Date(t).getUTCFullYear() > 1 && pictureFor(visuals) !== "gaslight") out.push("time");
  return out;
}

export const WEATHERS = ["clear", "rain", "fog", "snow"];

// weatherFor is a day's weather: the same all day, so that it can't be taken
// for a change to spot. Snow falls only from November to March.
export function weatherFor(date) {
  const month = date.getMonth();
  const choices = month >= 10 || month <= 2 ? WEATHERS : WEATHERS.filter((w) => w !== "snow");
  let h = 2166136261;
  for (const c of `${date.getFullYear()}-${month + 1}-${date.getDate()}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return choices[(h >>> 0) % choices.length];
}

// How far the picture has stopped being drawn at each depth of simulation: the
// share of it gone to wireframe, and what the notes say about it.
const DECAY = [0, 0, 0.06, 0.14, 0.26, 0.4, 0.55, 0.68, 0.8];
const BREAKDOWN = [
  [8, "Almost nothing here is being drawn any more."],
  [6, "Most of the street is only its outlines."],
  [4, "The sky has stopped loading."],
  [2, "Patches of the street have stopped rendering."],
];

export const DECAY_TILE = 60;

export function breakdown(sim) {
  const line = BREAKDOWN.find(([from]) => sim >= from);
  return line ? line[1] : "";
}

// decayed lists the tiles, as [x, y], that are only wireframe at depth sim on a
// w×h picture. The same tiles stay gone deeper down, and the sky (the top
// skyline pixels) goes early. keep holds [x, y, w, h] areas left whole, so
// that what is there to be found can still be seen.
export function decayed(sim, w, h, keep = [], skyline = 240, journey = 0) {
  const share = DECAY[Math.min(sim, DECAY.length - 1)] || 0;
  const out = [];
  if (!share) return out;
  const t = DECAY_TILE;
  for (let y = 0; y < h; y += t) {
    for (let x = 0; x < w; x += t) {
      let n = Math.imul(x / t + 1, 374761393) + Math.imul(y / t + 1, 668265263) ^ Math.imul(journey, 2246822519);
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      const roll = ((n ^ (n >>> 16)) >>> 0) / 4294967296;
      if (roll >= share && !(sim >= 4 && y < skyline)) continue;
      if (keep.some(([kx, ky, kw, kh]) => x < kx + kw && x + t > kx && y < ky + kh && y + t > ky)) continue;
      out.push([x, y]);
    }
  }
  return out;
}

// How the street stops agreeing with itself as consensus drifts: each entry
// arrives at its level and stays. Boxes are [x, y, width, height] on the
// 900×1200 picture.
const DRIFT = [
  // The shop sign reads backwards, unless it has been renamed altogether.
  { level: 2, from: [180, 672, 430, 55], to: [180, 672, 430, 55], flip: "x", unless: "renamed" },
  // A chimney where none was.
  { level: 3, from: [98, 196, 100, 130], to: [270, 268, 100, 130] },
  // The upper floor no longer sits over the lower one.
  { level: 3, from: [0, 440, 900, 205], to: [75, 440, 900, 205] },
  // A door where a window was.
  { level: 4, from: [786, 804, 34, 142], to: [664, 798, 52, 150] },
  // The bakery's front stands on its head.
  { level: 5, from: [180, 745, 420, 230], to: [180, 745, 420, 230], flip: "y" },
  // Upstairs windows hang upside down.
  { level: 5, from: [216, 474, 94, 156], to: [216, 474, 94, 156], flip: "y" },
  { level: 5, from: [388, 506, 76, 142], to: [388, 506, 76, 142], flip: "y" },
  // The neighbours' houses change hands.
  { level: 6, from: [640, 490, 260, 460], to: [640, 490, 260, 460], flip: "x" },
  // A second street hangs in the sky.
  { level: 7, from: [0, 190, 900, 520], to: [0, 0, 900, 420], flip: "y", alpha: 0.75 },
  // Even next door is the wrong way round.
  { level: 8, from: [0, 340, 160, 610], to: [0, 340, 160, 610], flip: "x" },
];
const SLID = [
  [7, "There is another street overhead, and nobody minds."],
  [5, "Whole parts of the street are the wrong way round."],
  [2, "The street itself is sliding out of true."],
];

// Each journey shuffles when each piece arrives. The street in the sky always
// comes at the same depth, as the notes speak of it there.
function order(journey) {
  if (!journey) return DRIFT;
  const loose = DRIFT.filter((d) => !d.alpha);
  const levels = loose.map((d) => d.level);
  let n = journey >>> 0;
  for (let i = loose.length - 1; i > 0; i--) {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    const j = (n >>> 8) % (i + 1);
    [loose[i], loose[j]] = [loose[j], loose[i]];
  }
  return [...loose.map((d, i) => ({ ...d, level: levels[i] })), ...DRIFT.filter((d) => d.alpha)];
}

export const drifted = (level, visuals = [], journey = 0) =>
  order(journey).filter((d) => level >= d.level && !visuals.includes(d.unless));

export function drift(level) {
  const line = SLID.find(([from]) => level >= from);
  return line ? line[1] : "";
}
