// @ts-check
// Which picture a session gets, worked out from the state alone (no DOM, so
// it is unit-tested in Node: ../../street.test.mjs).

// pictureFor names the base picture for the changes the scene notes describe:
// the flooded street only when they say the place is flooded, otherwise home.
// Everything else that differs is a cut-out on top, or is only in the notes.
export function pictureFor(visuals) {
  return visuals.includes("flooded") ? "flood" : "home";
}

// unpainted lists the changed axes that nothing in the picture shows.
export function unpainted(sess, visuals) {
  if (!sess) return [];
  const out = [];
  if (sess.HubbleVolume && sess.HubbleVolume !== "Local" && !visuals.includes("flooded")) out.push("hubble");
  if (sess.Universe && sess.Universe !== "Origin") out.push("universe");
  if (sess.Mathematics && sess.Mathematics !== "Classical") out.push("mathematics");
  const t = Date.parse(sess.Time);
  if (Number.isFinite(t) && new Date(t).getUTCFullYear() > 1) out.push("time");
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
export function decayed(sim, w, h, keep = [], skyline = 240) {
  const share = DECAY[Math.min(sim, DECAY.length - 1)] || 0;
  const out = [];
  if (!share) return out;
  const t = DECAY_TILE;
  for (let y = 0; y < h; y += t) {
    for (let x = 0; x < w; x += t) {
      let n = Math.imul(x / t + 1, 374761393) + Math.imul(y / t + 1, 668265263);
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      const roll = ((n ^ (n >>> 16)) >>> 0) / 4294967296;
      if (roll >= share && !(sim >= 4 && y < skyline)) continue;
      if (keep.some(([kx, ky, kw, kh]) => x < kx + kw && x + t > kx && y < ky + kh && y + t > ky)) continue;
      out.push([x, y]);
    }
  }
  return out;
}
