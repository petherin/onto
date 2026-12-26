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

/** @returns {Record<string, any>} */
export function fresh() {
  return { ...Object.fromEntries(LEVELS.map((m) => [m, 0])), observer: "", time: "", found: [] };
}

// restore reads a saved game, taking only what it understands.
export function restore(text) {
  const s = fresh();
  try {
    const v = JSON.parse(text) || {};
    for (const m of LEVELS) if (Number.isInteger(v[m]) && v[m] > 0) s[m] = v[m];
    for (const k of ["observer", "time"]) if (typeof v[k] === "string") s[k] = v[k];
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

export const forward = (s, mode) => ({ ...s, [mode]: s[mode] + 1 });
export const back = (s, mode) => ({ ...s, [mode]: mode === "observer" || mode === "time" ? "" : Math.max(0, s[mode] - 1) });
export const home = (s) => ({ ...fresh(), found: s.found });
export const active = (s, mode) => Boolean(s[mode]);

// query is the reality as /api/scene takes it.
export function query(s) {
  const q = new URLSearchParams();
  for (const k of [...LEVELS, "observer", "time"]) if (s[k]) q.set(k, String(s[k]));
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
