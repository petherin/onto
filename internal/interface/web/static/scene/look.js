// Onto Reality Map — what the scene picture should show, worked out from the
// state alone (no DOM, so it is unit-tested in Node: ../../look.test.mjs).
//
// The server tags every change a scene note describes with a visual name
// ("two-moons", "sky-grid": universe.Visuals in lens.go), so the picture
// agrees with the words. lookFor gathers those names, the place to draw and a
// seed; picture.js paints them. VISUALS lists every name picture.js draws, and
// a Go test checks it covers every name the server can send.

// PLACES are the places with their own drawing; any other place (a nearby
// place, or one from a saved map) is drawn as a street.
export const PLACES = ["home", "station", "park", "city-centre", "kirkstall-abbey", "well"];

// VISUALS is every visual name picture.js draws, by the reality it comes from.
export const VISUALS = {
  quantum: ["door-colour", "extra-tree", "clock-fast", "chairs-shifted", "music", "sign-misspelt", "strange-dog", "extra-window"],
  hubble: ["never-built", "flooded", "war-ruins", "ancient-stone", "foreign-script", "two-moons", "shrine", "abandoned"],
  universe: ["low-gravity", "unnamed-colours", "slow-sound", "two-shadows", "water-uphill", "heat-shimmer", "soft-iron", "electric-air"],
  math: ["five-angles", "long-corridor", "window-count", "parallel-meet", "fractal", "near-far", "loop", "extra-direction"],
  simulation: ["repeat-walker", "texture-pop", "brick-repeat", "fan-hum", "sky-grid", "placeholder", "reflection-lag", "missing-doors"],
  consensus: ["fountain", "map-wrong", "renamed", "unobserved", "mismatched-exit", "always-been", "plaque"],
  observer: ["echo", "smell", "ledges", "ultraviolet", "far-sight", "night-sight", "thermal", "touch", "sonar",
    "hyper-colour", "vibration", "signals", "alien", "child", "other-senses"],
  time: ["era-prehistory", "era-candlelight", "era-gaslight", "era-trams", "era-present", "era-green-future", "era-far-future"],
};

const ERA_PREFIX = "era-";

// hash is a 32-bit FNV-1a hash of the strings, so a seed is stable.
export function hash(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = String(p ?? "") + "\0";
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h >>> 0;
}

// rng returns a seeded random number generator (mulberry32): the same seed
// always draws the same picture.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// lookFor works out what to draw for a session: the place, the visuals of
// every scene note, how many changes each reality made (its strength), the
// era, the observer's way of seeing, and a seed from the full address so each
// reality of a place is drawn its own way.
export function lookFor(sess) {
  const notes = (sess && sess.Scene) || [];
  const vis = new Set();
  const strength = {};
  let era = "present";
  let observer = null;
  for (const n of notes) {
    const visuals = n.Visuals || [];
    strength[n.Mode] = visuals.length;
    for (const v of visuals) {
      vis.add(v);
      if (v.startsWith(ERA_PREFIX)) era = v.slice(ERA_PREFIX.length);
      if (n.Mode === "observer") observer = v;
    }
  }
  const place = (sess && sess.Place) || "";
  return {
    place: PLACES.includes(place) ? place : "street",
    name: place,
    vis,
    strength,
    era,
    observer,
    seed: hash(place, sess && sess.OntoAddress),
  };
}
