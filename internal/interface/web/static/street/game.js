// @ts-check
// The street view's own game, apart from the walk's: which reality the street
// is in, what has been spotted there, and which moves that has unlocked. No DOM,
// so it is unit-tested in Node: ../../street.test.mjs.

/** How many finds unlock the next move. */
export const PER_UNLOCK = 3;
/** Moves known from the start. */
export const OPEN = ["observer", "consensus"];
/** The moves to unlock, cheapest first. */
export const LADDER = ["simulation", "quantum", "time", "hubble", "universe", "math"];

const LEVELS = ["consensus", "simulation", "quantum", "hubble", "universe", "math"];
// What makes a reality: a level for each axis, the observer and the time.
const REALITY = [...LEVELS, "observer", "time"];
const TRAIL = 200; // how many changes can be rewound one by one

/** @returns {Record<string, any>} */
function blank() {
  return { ...Object.fromEntries(LEVELS.map((m) => [m, 0])), observer: "", time: "" };
}

// reality reads the reality out of v, taking only what it understands.
function reality(v) {
  const r = blank();
  for (const m of LEVELS) if (Number.isInteger(v?.[m]) && v[m] > 0) r[m] = v[m];
  for (const k of ["observer", "time"]) if (typeof v?.[k] === "string") r[k] = v[k];
  return r;
}

/** @returns {Record<string, any>} */
export function fresh() {
  return { ...blank(), found: [], trail: [], journey: 0 };
}

// restore reads a saved game, taking only what it understands.
export function restore(text) {
  const s = fresh();
  try {
    const v = JSON.parse(text) || {};
    Object.assign(s, reality(v));
    if (Number.isInteger(v.journey) && v.journey > 0) s.journey = v.journey;
    if (Array.isArray(v.trail)) s.trail = v.trail.slice(-TRAIL).map(reality);
    if (Array.isArray(v.found)) s.found = [...new Set(v.found.filter((f) => typeof f === "string"))];
  } catch { /* nothing saved, or not ours */ }
  return s;
}

export function unlocked(s) {
  return [...OPEN, ...LADDER.slice(0, Math.floor(s.found.length / PER_UNLOCK))];
}

// toNext is the finds still needed for the next move (0 when all are known).
export function toNext(s) {
  return Math.floor(s.found.length / PER_UNLOCK) >= LADDER.length ? 0 : PER_UNLOCK - (s.found.length % PER_UNLOCK);
}

// move changes the reality, remembering the one left so it can be rewound to.
// Setting out from home starts a new journey, which picks its own changes;
// every reality on it looks the same if rewound to.
export const move = (s, changes) => ({
  ...s,
  ...changes,
  journey: away(s) ? s.journey : 1 + Math.floor(Math.random() * 1e9),
  trail: [...s.trail, reality(s)].slice(-TRAIL),
});
export const forward = (s, mode) => move(s, { [mode]: s[mode] + 1 });
export const home = (s) => ({ ...fresh(), found: s.found });
export const away = (s) => REALITY.some((k) => Boolean(s[k]));

// rewind undoes the last change. With none remembered (a game saved before
// they were), it steps back along whichever axis is still away from home.
export function rewind(s) {
  if (s.trail.length) return { ...s, ...s.trail[s.trail.length - 1], trail: s.trail.slice(0, -1) };
  const mode = REALITY.find((k) => s[k]);
  if (!mode) return s;
  return { ...s, [mode]: mode === "observer" || mode === "time" ? "" : s[mode] - 1 };
}

// query is the reality as /api/scene takes it.
export function query(s) {
  const q = new URLSearchParams();
  for (const k of [...LEVELS, "observer", "time"]) if (s[k]) q.set(k, String(s[k]));
  if (s.journey) q.set("journey", String(s.journey));
  return q.toString();
}

// asSession is the reality in a session's terms, for picking the picture.
export function asSession(s) {
  return {
    Quantum: `Q${s.quantum}`,
    HubbleVolume: s.hubble ? `H${s.hubble}` : "Local",
    Universe: s.universe ? `U${s.universe}` : "Origin",
    Mathematics: s.math ? `M${s.math}` : "Classical",
    Simulation: s.simulation,
    Consensus: s.consensus,
    Observer: s.observer || "Human",
    Time: s.time || "0001-01-01T00:00:00Z",
  };
}

// hitAt is the change whose tap area holds the point, the smallest if several.
// places maps a visual to {hit: [x, y, w, h]}; pad widens small ones.
export function hitAt(places, visuals, x, y, pad = 12) {
  const hits = visuals.filter((v) => {
    const [hx, hy, w, h] = places[v].hit;
    return x >= hx - pad && x <= hx + w + pad && y >= hy - pad && y <= hy + h + pad;
  });
  const area = (v) => places[v].hit[2] * places[v].hit[3];
  return hits.sort((a, b) => area(a) - area(b))[0] || null;
}
