// @ts-check
// Onto Reality Map — what the scene picture should show, worked out from the
// state alone (no DOM, so it is unit-tested in Node: ../look.test.mjs). It is
// shared by the views that picture a place: the scene (scene/picture.js) and
// the walkable world (world/).
//
// The server tags every change a scene note describes with a visual name
// ("two-moons", "sky-grid": universe.Visuals in lens.go), so the picture
// agrees with the words. lookFor gathers those names, the place to draw and a
// seed; the views paint them. VISUALS lists every name, a Go test checks it
// covers every name the server can send, and the Node tests check each view
// draws every one.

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
    // The reality alone, not the place: for what holds everywhere in it
    // (its weather).
    realitySeed: hash(...["Mathematics", "Universe", "HubbleVolume", "Quantum", "Simulation", "Consensus", "Observer", "Time"].map((k) => sess && sess[k])),
  };
}

// ── Shared by the views ──────────────────────────────────────────────────────

// Each era has its own light; everything else is drawn in it.
export const PALETTES = {
  prehistory: { sky: ["#88bde6", "#eef3dc"], hills: "#557a4f", ground: "#5d7f3e", stone: "#9b8f78", brick: "#7d6a55", road: "#7a6a4f", glass: "#9cc3d8", wood: "#6b4a2f", ink: "#2a2a2a", lit: "#ffd27a" },
  candlelight: { sky: ["#e49a5e", "#f8dcaf"], hills: "#6f6a4a", ground: "#6b6a3c", stone: "#a89678", brick: "#7f5a42", road: "#6e5a3e", glass: "#4a3a2c", wood: "#5b3e26", ink: "#2b2118", lit: "#ffb347" },
  gaslight: { sky: ["#a99d82", "#ddd2b4"], hills: "#6c6a58", ground: "#5f5e48", stone: "#968b76", brick: "#6e4a3a", road: "#4c4740", glass: "#3c3a34", wood: "#4a3626", ink: "#221d18", lit: "#ffcf73" },
  trams: { sky: ["#a3b7c7", "#e3e7e3"], hills: "#6d8170", ground: "#66755a", stone: "#aca394", brick: "#85574a", road: "#55585c", glass: "#7f95a3", wood: "#6a4e38", ink: "#25282b", lit: "#ffe39a" },
  present: { sky: ["#7fb8ea", "#dcecf8"], hills: "#6b8e66", ground: "#6a8a4b", stone: "#b8a88e", brick: "#9b5945", road: "#5a5e66", glass: "#a6cbe3", wood: "#7a5236", ink: "#1f2329", lit: "#fff2b0" },
  "green-future": { sky: ["#73cdf0", "#e9fbf4"], hills: "#5f9a6a", ground: "#5fa257", stone: "#d6d1c4", brick: "#b8866c", road: "#7d8b8a", glass: "#b9ecff", wood: "#7d6a4a", ink: "#1d2a28", lit: "#e8fff6" },
  "far-future": { sky: ["#2a1b5a", "#f08cb8"], hills: "#4b3b6e", ground: "#3d4a63", stone: "#c9c3e6", brick: "#8a7ab8", road: "#2f3550", glass: "#8ff2ff", wood: "#5b4f80", ink: "#f2eeff", lit: "#9ff7ff" },
};

// signText is the text on a sign as this reality spells it: renamed,
// misspelt, in another script, or a placeholder that never loaded.
export const OTHER_NAMES = { home: "HEARTH ROW", station: "LOIDIS CENTRAL", park: "THE GREEN", "city-centre": "MIDDLETON", "kirkstall-abbey": "KIRKSTEAD PRIORY", well: "THE DEEP" };
export function signText(L, text) {
  if (L.vis.has("placeholder")) return "PLACEHOLDER";
  if (L.vis.has("renamed")) text = OTHER_NAMES[L.name] || "ELSEWHERE";
  if (L.vis.has("sign-misspelt") && text.length > 3) {
    const i = 1 + (L.seed % (text.length - 2));
    text = text.slice(0, i) + text[i + 1] + text[i] + text.slice(i + 2);
  }
  if (L.vis.has("foreign-script")) {
    const glyphs = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
    text = [...text].reverse().map((ch, i) => (ch === " " ? " " : glyphs[(ch.charCodeAt(0) + i) % glyphs.length])).join("");
  }
  return text;
}
