// Onto Reality Map — building the walkable world (world/) from the state.
//
// buildWorld turns a session (and the graph, for the ways on) into a world
// the engine can draw: the place itself in low-poly shapes, changed by every
// visual its reality's scene notes carry (look.js), and a portal for every
// move you can make from here: a gate for each way on by ordinary travel, a
// rift for each reality move and one for each step back. Walking into a
// portal makes its move (world.js).
//
// The place stands at the north of a plaza, with the gates out ringing the
// plaza's south and the steps back home close by. Round it lie its
// outskirts (streets, yards, trees or ruins, as suits the place), and the
// rifts into other realities are hidden about them: down alleys, behind
// buildings, among trees, somewhere else in each reality. Solid things
// (walls, trees, posts, people) are colliders, and findPath walks you round
// them. Everything is seeded from the place and its address (look.js), so a
// reality is built the same way each time.
//
// No DOM: unit-tested in Node (../../world.test.mjs).

import { axisActive, isPhysical, modeStyle, requiredTransition, TRANSITIONS_BY_COST } from "../logic.js";
import { lookFor, PALETTES, rng, signText } from "../look.js";
import { characterOf, countryside, FAMILY, TERRAIN, town, UNDER_HALF, underground } from "./kinds.js";
import { artefact as artefactModel, BROAD, shard as shardModel, car as carModel, CONIFER, person as personModel, personLook, posed, tree as treeModel } from "./models.js";

const TAU = Math.PI * 2;

// The time shown when the reality names none: a late-September afternoon,
// the sun low in the south-west, lighting the buildings' fronts and
// throwing long shadows across the plaza.
export const DEFAULT_HOUR = 16.5;
export const DEFAULT_DAY = 265;

// MIDSUMMER is the day of the year (from 0) of the longest day, which the
// world shows when the reality names no time.
export const MIDSUMMER = 171;

// timeOfDay is the hour (UTC, fractional) and day of the year of a session's
// time coordinate, or null where the reality names no time (the zero time).
export function timeOfDay(time) {
  if (!time) return null;
  const d = new Date(time);
  if (isNaN(d.getTime()) || d.getUTCFullYear() <= 1) return null;
  const day = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000);
  return { hour: d.getUTCHours() + d.getUTCMinutes() / 60, day };
}

// sunAt is where the sun stands at an hour on a day of the year, as in Leeds:
// it rises in the east, stands in the south at noon and sets in the west,
// with some sixteen and a half hours of daylight at midsummer and seven and
// a half at midwinter, standing 60° up at a midsummer noon and 14° at a
// midwinter one. day is 1 in full daylight and 0 at night; dusk peaks as the
// sun crosses the horizon.
export function sunAt(hour, dayOfYear = MIDSUMMER) {
  const season = Math.cos((2 * Math.PI * (dayOfYear - MIDSUMMER)) / 365);
  const length = 12 + 4.5 * season;           // hours of daylight
  const noon = (37 + 23 * season) * (Math.PI / 180);
  const sunrise = 12 - length / 2;
  // Up through the day, below the horizon through the night.
  const up = hour >= sunrise && hour <= 24 - sunrise;
  const phase = up ? (hour - sunrise) / length : ((hour - (24 - sunrise) + 24) % 24) / (24 - length);
  const elevation = up ? Math.sin(phase * Math.PI) * noon : -Math.sin(phase * Math.PI) * (noon * 0.45);
  const theta = ((hour - 12) / 12) * Math.PI;
  const ce = Math.cos(elevation);
  const dir = norm([-Math.sin(theta) * ce, Math.sin(elevation), -Math.cos(theta) * ce]);
  const deg = (elevation * 180) / Math.PI;
  const day = Math.max(0, Math.min(1, (deg + 6) / 14));
  const dusk = Math.max(0, 1 - Math.abs(deg - 2) / 10);
  return { dir, elevation, day, dusk };
}

// The light of the world being built (buildWorld sets it): the sun's
// direction for the canvas renderer's shading, and how much daylight there is.
let SUN = sunAt(DEFAULT_HOUR, DEFAULT_DAY).dir;
let DAY = 1;

// ── Colours and lighting ─────────────────────────────────────────────────────

export function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const scale = (c, f) => c.map((v) => Math.max(0, Math.min(255, v * f)));
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

// newell is a polygon's normal (Newell's method), robust for any convex face.
function newell(pts) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return norm([x, y, z]);
}

// lit shades a colour by how squarely its face meets the sun.
function lit(rgb, n) {
  const d = Math.max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]);
  return scale(rgb, (0.55 + 0.5 * d * DAY) * (0.3 + 0.7 * DAY));
}

// spotSeed is a number belonging to a spot in a reality, to choose a
// tree's species or someone's clothes there without drawing on the place's
// own random sequence (which lays out the rest).
function spotSeed(x, z, salt = 0) {
  let h = Math.imul(Math.round(x * 100) | 0, 73856093) ^ Math.imul(Math.round(z * 100) | 0, 19349663) ^ Math.imul(salt | 0, 83492791);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

// ── The kit: shapes a place is built from ───────────────────────────────────

// A Builder collects a world's polygons, sprites, colliders and the things
// the view animates.
class Builder {
  constructor(look, palette, R) {
    this.L = look;
    this.P = palette;
    this.R = R;
    this.polys = [];
    this.ground = [];
    this.sprites = [];
    this.colliders = [];
    this.anim = { windows: [], figures: [], lamps: [], roofs: [], walls: [], unobserved: [], clocks: [] };
    this.group = null;
    this.keepClear = []; // where the portals stand: nothing else goes there
    // For the terrain (see terrain()): what an object's parts are lifted by
    // together (the ground at its anchor), and where the ground stays level.
    this.anchor = null;
    this.flats = [];
  }

  // on builds one object standing at (x, z): its parts sit on the ground
  // there, together, however the land slopes.
  on(x, z, build) {
    const was = this.anchor;
    this.anchor = [x, z];
    try { return build(); } finally { this.anchor = was; }
  }
  v(k) { return this.L.vis.has(k); }

  // post makes a round thing solid: a trunk, a lamp post, someone standing.
  post(x, z, r) { this.colliders.push({ x, z, r }); }

  // spot is the nearest place to (x, z) at least r from every portal, so a
  // person, lamp or tree never stands in a gate or a rift.
  spot(x, z, r = 2.2) {
    const free = (px, pz) => this.keepClear.every((p) => Math.hypot(p.x - px, p.z - pz) >= r);
    if (free(x, z)) return [x, z];
    for (let d = 0.5; d <= 6; d += 0.5) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU;
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (free(px, pz)) return [px, pz];
      }
    }
    return [x, z];
  }

  // face adds a polygon. A solid face (outside given) is culled when seen
  // from behind; its normal is turned to point away from outside.
  // mat names the surface (brick, stone, roof, grass, water, ...) for a
  // renderer that draws materials (gl.js).
  face(pts, rgb, { from, alpha, tag, wire, group, depthBias, double, mat } = {}) {
    let n = newell(pts);
    if (from) {
      const c = pts.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / pts.length);
      if (n[0] * (c[0] - from[0]) + n[1] * (c[1] - from[1]) + n[2] * (c[2] - from[2]) < 0) n = [-n[0], -n[1], -n[2]];
    }
    // rgb is lit by the sun for the canvas renderer; base is the colour
    // itself, for a renderer that does its own lighting (gl.js).
    const poly = { pts, base: rgb, rgb: lit(rgb, n[1] < -0.5 ? [-n[0], -n[1], -n[2]] : n), alpha, tag, wire, depthBias, mat, group: group || this.group, anchor: this.anchor };
    if (from && !double) poly.n = n;
    this.polys.push(poly);
    return poly;
  }

  // box is an axis-aligned block standing from y0 to y1.
  box(x0, x1, y0, y1, z0, z1, rgb, opts = {}) {
    if (!this.anchor) return this.on((x0 + x1) / 2, (z0 + z1) / 2, () => this.box(x0, x1, y0, y1, z0, z1, rgb, opts));
    const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    const o = { from: c, ...opts };
    const out = [
      this.face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], rgb, o),
      this.face([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], rgb, o),
      this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], rgb, o),
      this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], rgb, o),
      this.face([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], rgb, o),
    ];
    if (opts.solid) {
      this.colliders.push({ x0, x1, z0, z1 });
      // A building stands on level ground; a hedge or a wall (low) follows the slope.
      // (With a margin of more than a cell of the land's grid, so it doesn't stand over a dip.)
      if (!opts.low && (x1 - x0) * (z1 - z0) >= 12) this.flats.push({ x0: x0 - 3, x1: x1 + 3, z0: z0 - 3, z1: z1 + 3 });
    }
    return out;
  }

  // gable is a pitched roof over a block, its ridge running east–west.
  gable(x0, x1, y, z0, z1, h, rgb) {
    if (!this.anchor) return this.on((x0 + x1) / 2, (z0 + z1) / 2, () => this.gable(x0, x1, y, z0, z1, h, rgb));
    const zm = (z0 + z1) / 2, c = [(x0 + x1) / 2, y + h / 3, zm];
    this.face([[x0, y, z0], [x1, y, z0], [x1, y + h, zm], [x0, y + h, zm]], rgb, { from: c, mat: "roof" });
    this.face([[x0, y, z1], [x1, y, z1], [x1, y + h, zm], [x0, y + h, zm]], rgb, { from: c, mat: "roof" });
    this.face([[x0, y, z0], [x0, y, z1], [x0, y + h, zm]], rgb, { from: c, mat: "roof" });
    this.face([[x1, y, z0], [x1, y, z1], [x1, y + h, zm]], rgb, { from: c, mat: "roof" });
    this.anim.roofs.push({ x0, x1, z0, z1, y, h });
  }

  // prism is an upright n-sided column (a tower, a trunk, a well shaft),
  // tapering to rTop; inward turns its faces to the inside.
  prism(x, z, r, y0, y1, sides, rgb, { rTop = r, inward = false, cap = true, ...opts } = {}) {
    if (!this.anchor) return this.on(x, z, () => this.prism(x, z, r, y0, y1, sides, rgb, { rTop, inward, cap, ...opts }));
    const c = [x, (y0 + y1) / 2, z];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * TAU, a1 = ((i + 1) / sides) * TAU;
      const pts = [
        [x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r],
        [x + Math.cos(a1) * rTop, y1, z + Math.sin(a1) * rTop], [x + Math.cos(a0) * rTop, y1, z + Math.sin(a0) * rTop],
      ];
      const from = inward ? [x + Math.cos((a0 + a1) / 2) * r * 3, c[1], z + Math.sin((a0 + a1) / 2) * r * 3] : c;
      this.face(pts, rgb, { from, ...opts });
    }
    if (cap && rTop > 0 && !inward) {
      const top = [];
      for (let i = 0; i < sides; i++) top.push([x + Math.cos((i / sides) * TAU) * rTop, y1, z + Math.sin((i / sides) * TAU) * rTop]);
      this.face(top, rgb, { from: [x, y0, z], ...opts });
    }
  }

  // cone is a pointed roof or a tree's crown.
  cone(x, z, r, y0, y1, sides, rgb, opts = {}) {
    if (!this.anchor) return this.on(x, z, () => this.cone(x, z, r, y0, y1, sides, rgb, opts));
    const c = [x, y0 + (y1 - y0) / 4, z];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * TAU, a1 = ((i + 1) / sides) * TAU;
      this.face([[x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r], [x, y1, z]], rgb, { from: c, ...opts });
    }
  }

  // disc is a flat round surface (a pond, a fountain's basin, a moss patch).
  disc(x, z, y, r, rgb, { sides = 16, alpha, ground = false, mat } = {}) {
    const pts = [];
    for (let i = 0; i < sides; i++) pts.push([x + Math.cos((i / sides) * TAU) * r, y, z + Math.sin((i / sides) * TAU) * r]);
    const poly = { pts, rgb, alpha, depthBias: 0.5, mat, anchor: this.anchor };
    (ground ? this.ground : this.polys).push(poly);
    return poly;
  }

  sprite(pos, draw, range) {
    const s = { pos, draw, range, anchor: this.anchor };
    this.sprites.push(s);
    return s;
  }

  // label is a floating sign of text, sized in metres.
  label(x, y, z, text, { size = 0.5, bg = "rgba(10,14,24,0.78)", fg = "#fff", sub, range = 45 } = {}) {
    // Readable from afar, never filling the view close to.
    const pxAt = (sc) => Math.max(9, Math.min(28, size * sc));
    const measure = (ctx, px) => {
      ctx.font = `600 ${px}px ui-sans-serif, system-ui, sans-serif`;
      const w = ctx.measureText(text).width;
      let subW = 0;
      if (sub) { ctx.font = `${px * 0.62}px ui-monospace, monospace`; subW = ctx.measureText(sub).width; }
      return [Math.max(w, subW) + px * 0.9, px * (sub ? 2.1 : 1.45)];
    };
    const s = this.sprite([x, y, z], (ctx, sx, sy, sc, dist) => {
      const px = pxAt(sc);
      // Gone underfoot.
      if (dist < 3) ctx.globalAlpha *= Math.max(0, (dist - 1.2) / 1.8);
      const [bw, bh] = measure(ctx, px);
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(sx - bw / 2, sy - bh / 2, bw, bh, px * 0.3);
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = `600 ${px}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillText(text, sx, sy - (sub ? px * 0.35 : 0));
      if (sub) { ctx.font = `${px * 0.62}px ui-monospace, monospace`; ctx.globalAlpha *= 0.8; ctx.fillText(sub, sx, sy + px * 0.55); }
    }, range);
    s.box = (ctx, sc) => measure(ctx, pxAt(sc));
    return s;
  }

  // window is a pane set just proud of a wall; z0 is the wall's south face.
  window(x, y, z, w, h, facing, litPane) {
    const P = this.P, v = (k) => this.v(k);
    let rgb = litPane ? P.lit : P.glass;
    if (v("abandoned")) rgb = [22, 22, 22];
    const d = 0.04 * facing;
    const poly = this.face([[x, y, z - d], [x + w, y, z - d], [x + w, y + h, z - d], [x, y + h, z - d]], rgb, { from: [x + w / 2, y + h / 2, z - facing], mat: litPane && !v("abandoned") ? "window-lit" : "glass" });
    poly.lit = litPane;
    this.anim.windows.push(poly);
    return poly;
  }

  // door is a door in a wall facing south (facing -1) or north (+1).
  door(x, z, w, h, rgb, facing = -1) {
    const v = (k) => this.v(k);
    const colour = v("door-colour") ? hsl((this.L.seed % 360) / 360, 0.85, 0.5) : rgb;
    const d = 0.05 * facing;
    const poly = this.face([[x, 0, z + d], [x + w, 0, z + d], [x + w, h, z + d], [x, h, z + d]], colour, { from: [x + w / 2, h / 2, z - facing], wire: v("missing-doors"), mat: "wood" });
    if (v("missing-doors")) poly.wireRgb = [0, 255, 170];
    if (!this.doorAt) this.doorAt = { x: x + w / 2, z: z + d * 4, h };
    return poly;
  }

  // building is a block with rows of windows on its south face, a door and,
  // optionally, a pitched roof.
  // ground false leaves the ground floor bare (for a shopfront or a pub's);
  // mat names the walls' surface (null: plain render), else red-brown walls
  // are brick and the rest stone.
  building(x0, x1, z0, z1, h, rgb, { roof, door = true, rows, cols, group = "building", ground = true, mat } = {}) {
    const v = (k) => this.v(k), P = this.P, R = this.R;
    if (v("war-ruins")) h = h * (0.45 + R() * 0.4);
    this.group = group;
    // Red-brown walls are brick; the rest are stone.
    this.box(x0, x1, 0, h, z0, z1, rgb, { solid: true, mat: mat === undefined ? (rgb[0] / Math.max(1, rgb[1]) > 1.35 ? "brick" : "stone") : mat || undefined });
    this.anim.walls.push({ x0, x1, z0, h });
    const w = x1 - x0;
    cols = cols || Math.max(1, Math.round(w / 3));
    rows = rows || Math.max(1, Math.floor((h - 1) / 3));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const wx = x0 + (w / cols) * (c + 0.5) - 0.55, wy = 1.4 + r * 3;
        if (r === 0 && (!ground || (door && c === Math.floor(cols / 2)))) continue;
        if (wy + 1.3 > h) continue;
        this.window(wx, wy, z0, 1.1, 1.3, -1, R() < 0.25);
      }
    }
    if (v("extra-window") && !this.extraWindow) {
      this.extraWindow = true;
      this.window(x0 + w / cols - 0.3, 2.9, z0, 0.6, 0.8, -1, true);
    }
    if (door && ground) this.door(x0 + w / 2 - 0.6, z0, 1.2, 2.2, P.wood);
    if (roof === "pitched" && !v("war-ruins")) this.gable(x0 - 0.3, x1 + 0.3, h, z0 - 0.3, z1 + 0.3, 2.6, scale(rgb, 0.6));
    else this.anim.roofs.push({ x0, x1, z0, z1, y: h, h: 0 });
    if (v("war-ruins")) this.rubble((x0 + x1) / 2, z0 - 1.5);
    this.group = null;
  }

  rubble(x, z) {
    for (let i = 0; i < 5; i++) {
      const s = 0.4 + this.R() * 0.7;
      const dx = (this.R() - 0.5) * 4, dz = (this.R() - 0.5) * 1.5;
      this.box(x + dx - s, x + dx + s, 0, s, z + dz - s, z + dz + s, scale(this.P.stone, 0.7), { mat: "stone" });
    }
  }

  // model sets down a model (models.js) at (x, z), turned by yaw (its +z
  // to the way yaw faces), lifted by y.
  model(polys, x, z, yaw = 0, { y = 0 } = {}) {
    if (!this.anchor) return this.on(x, z, () => this.model(polys, x, z, yaw, { y }));
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const T = (p) => [x + p[0] * c + p[2] * s, y + p[1], z - p[0] * s + p[2] * c];
    for (const q of polys) this.face(q.pts.map(T), q.rgb, { from: T(q.from), mat: q.mat });
  }

  // tree is a conifer (a spruce or a pine), or with broad a broad-leaved
  // tree (an oak, a lime, a birch, a poplar); broad may name the species.
  // Which, and its shape, are the spot's own.
  tree(x, z, s = 1, broad = false) {
    [x, z] = this.spot(x, z, 1.4 + s);
    return this.on(x, z, () => this.treeAt(x, z, s, broad));
  }
  treeAt(x, z, s, broad) {
    const P = this.P, seed = spotSeed(x, z, hashString(this.L.name || this.L.place || ""));
    const species = typeof broad === "string" ? broad : (broad ? BROAD : CONIFER)[seed % (broad ? BROAD : CONIFER).length];
    const leaf = BROAD.includes(species) ? blend(scale(P.ground, 0.85), [90, 130, 50], 0.25) : scale(P.ground, 0.75);
    this.post(x, z, (species === "oak" ? 0.36 : 0.26) * s);
    const t = treeModel(species, s, leaf, scale(P.wood, 0.85), seed);
    this.model(t.polys, x, z, (seed % 360) * (TAU / 360));
    this.shadow(x, z, t.spread * 0.85);
  }

  // shadow is a dark patch on the ground; in a universe where everything
  // casts two shadows, there are two.
  shadow(x, z, r) {
    // A painted shadow, for the canvas renderer; the GPU casts real ones.
    this.disc(x + r * 0.5, z - r * 0.4, 0.02, r, [0, 0, 0], { sides: 10, alpha: 0.18, ground: true }).painted = true;
    if (this.v("two-shadows")) this.disc(x - r * 0.6, z - r * 0.3, 0.02, r, [40, 0, 80], { sides: 10, alpha: 0.18, ground: true });
  }

  lamp(x, z) {
    if (this.L.era === "prehistory") return;
    [x, z] = this.spot(x, z, 2.4);
    this.on(x, z, () => this.lampAt(x, z));
  }
  lampAt(x, z) {
    const L = this.L, P = this.P;
    this.post(x, z, 0.15);
    const iron = L.era === "far-future" ? P.glass : [40, 40, 40];
    const glow = L.era === "candlelight" || L.era === "gaslight" ? P.lit : L.era === "far-future" ? P.glass : [245, 241, 216];
    let top;
    if (this.v("soft-iron")) { // Iron soft as wax: the post sags over.
      const segs = [[0, 0], [0.05, 1.2], [0.2, 2.2], [0.55, 2.9], [1.0, 3.1], [1.3, 2.7]];
      for (let i = 0; i < segs.length - 1; i++) {
        const [ax, ay] = segs[i], [bx, by] = segs[i + 1];
        this.box(x + Math.min(ax, bx) - 0.06, x + Math.max(ax, bx) + 0.06, Math.min(ay, by), Math.max(ay, by) + 0.08, z - 0.06, z + 0.06, iron);
      }
      top = [x + 1.3, 2.5, z];
    } else {
      this.box(x - 0.07, x + 0.07, 0, 3.6, z - 0.07, z + 0.07, iron, { mat: "metal" });
      top = [x, 3.75, z];
    }
    this.sprite(top, (ctx, sx, sy, sc) => {
      ctx.fillStyle = `rgb(${glow.join(",")})`;
      ctx.shadowColor = `rgb(${glow.join(",")})`;
      ctx.shadowBlur = 0.4 * sc;
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.5, 0.18 * sc), 0, TAU); ctx.fill();
    }, 60);
    this.anim.lamps.push(top);
  }

  person(x, z, rgb, s = 1) {
    if (this.v("abandoned")) return;
    [x, z] = this.spot(x, z);
    this.on(x, z, () => this.personAt(x, z, rgb, s));
  }
  personAt(x, z, rgb, s) {
    if (!this.v("low-gravity") || this.anim.figures.length) this.post(x, z, 0.3);
    const L = this.L, seed = spotSeed(x, z, hashString(L.name || L.place || ""));
    const lift = this.v("low-gravity") && this.anim.figures.length === 0 ? 0.9 : 0;
    this.shadow(x, z, 0.35 * s);
    const look = personLook(rgb, seed / 4294967296, { hat: L.era === "trams" || L.era === "gaslight" });
    // Standing about, mid-step or at ease, facing wherever.
    this.model(posed(personModel(look, s), ((seed >>> 4) % 5 - 2) * 0.06), x, z, (seed % 360) * (TAU / 360), { y: lift });
    this.anim.figures.push({ x, z, y: lift + 1.2 * s });
  }

  bench(x, z) {
    [x, z] = this.spot(x, z, 2.6);
    this.on(x, z, () => this.benchAt(x, z));
  }
  benchAt(x, z) {
    const P = this.P;
    if (this.v("chairs-shifted")) { // Moved a little to the left; its outline stays.
      this.face([[x - 1, 0.45, z], [x + 1, 0.45, z], [x + 1, 0.45, z + 0.5], [x - 1, 0.45, z + 0.5]], [255, 255, 255], { wire: true }).wireRgb = [255, 255, 255];
      x -= 0.8;
    }
    this.colliders.push({ x0: x - 1, x1: x + 1, z0: z, z1: z + 0.5 });
    this.box(x - 1, x + 1, 0.42, 0.5, z, z + 0.5, P.wood, { mat: "wood" });
    this.box(x - 1, x + 1, 0.5, 1.0, z + 0.42, z + 0.5, P.wood, { mat: "wood" });
    this.box(x - 0.9, x - 0.8, 0, 0.42, z + 0.1, z + 0.4, [50, 50, 50]);
    this.box(x + 0.8, x + 0.9, 0, 0.42, z + 0.1, z + 0.4, [50, 50, 50]);
  }

  // signpost is a board on a post with the place's name as this reality
  // spells it.
  signpost(x, z, text, opts) { this.on(x, z, () => this.signpostAt(x, z, text, opts)); }
  signpostAt(x, z, text, { bg = "#1d3b6e", fg = "#fff", h = 2.6 } = {}) {
    this.post(x, z, 0.12);
    this.box(x - 0.06, x + 0.06, 0, h, z - 0.06, z + 0.06, [50, 50, 50]);
    const t = signText(this.L, text);
    const placeholder = this.v("placeholder");
    this.label(x, h + 0.25, z, t, { size: 0.42, bg: placeholder ? "#ff00dc" : bg, fg: placeholder ? "#000" : fg, range: 35 });
  }

  // clock is a clock face whose hands keep this reality's time (world.js
  // turns them: a minute fast where the clocks run fast).
  clock(x, y, z, r) {
    const fast = this.v("clock-fast") ? 60000 : 0;
    this.anim.clocks.push({ x, y, z });
    return this.sprite([x, y, z], (ctx, sx, sy, sc) => {
      const R = r * sc;
      ctx.fillStyle = "#2b2b2b"; ctx.beginPath(); ctx.arc(sx, sy, R * 1.12, 0, TAU); ctx.fill();
      ctx.fillStyle = "#f4f0e2"; ctx.beginPath(); ctx.arc(sx, sy, R, 0, TAU); ctx.fill();
      const d = new Date(Date.now() + fast);
      const hand = (ang, len, w) => {
        ctx.strokeStyle = "#111"; ctx.lineWidth = Math.max(1, w * R); ctx.beginPath(); ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.sin(ang) * len * R, sy - Math.cos(ang) * len * R); ctx.stroke();
      };
      hand(((d.getHours() % 12) + d.getMinutes() / 60) / 12 * TAU, 0.5, 0.08);
      hand(d.getMinutes() / 60 * TAU, 0.8, 0.05);
      hand((d.getSeconds() + d.getMilliseconds() / 1000) / 60 * TAU, 0.85, 0.02);
    }, 90);
  }
}

function hsl(h, s, l) {
  const k = (n) => (n + h * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

// ── Places ───────────────────────────────────────────────────────────────────

// Each place builds itself north of the plaza (z ≥ 10) and says what lies
// under foot (groundAt: a colour for each metre square, or null for grass).
const PLACES = {
  home(B) {
    const P = B.P;
    const cols = [P.brick, scale(P.brick, 1.1), scale(P.brick, 0.9), P.brick];
    for (let i = 0; i < 4; i++) {
      const x0 = -18 + i * 9;
      B.building(x0, x0 + 8.6, 13, 20, 6.5, cols[i], { roof: "pitched" });
      B.box(x0 + 6, x0 + 7, 7.5, 10, 16, 17, scale(cols[i], 0.7), { mat: "brick" });
    }
    B.signpost(-21, 11, "HOME ROW", { bg: "#eeeeee", fg: "#222" });
    return (x, z) => (z > 7 && z < 11 ? B.P.road : z >= 11 && z < 13 ? scale(B.P.stone, 0.95) : null);
  },
  station(B) {
    const P = B.P;
    B.building(-26, -14, 13, 22, 9, P.stone, { door: false });
    B.building(14, 26, 13, 22, 10, P.stone, { door: false });
    // The shed: a facade with a great arched window, and the train beyond it.
    B.group = "building";
    const stone = scale(P.stone, 1.08);
    B.box(-12, -9, 0, 9, 12, 14, stone, { solid: true, mat: "stone" });
    B.box(9, 12, 0, 9, 12, 14, stone, { solid: true, mat: "stone" });
    B.box(-9, 9, 9, 12, 12, 14, stone, { mat: "stone" });
    B.box(-12, 12, 0, 1, 12, 14, scale(stone, 0.85), { mat: "stone" });
    // The arch over the glass, in segments.
    const arch = [];
    for (let i = 0; i <= 12; i++) { const a = Math.PI - (i / 12) * Math.PI; arch.push([Math.cos(a) * 9, 9 + Math.sin(a) * 5]); }
    for (let i = 0; i < 12; i++) {
      const [ax, ay] = arch[i], [bx, by] = arch[i + 1];
      B.face([[ax, ay, 12.9], [bx, by, 12.9], [bx, by, 32], [ax, ay, 32]], scale(P.stone, 0.75), { from: [0, 8, 22] });
    }
    B.face([[-9, 1, 12.95], [9, 1, 12.95], [9, 9, 12.95], [-9, 9, 12.95]], P.glass, { alpha: 0.45, double: true });
    B.face(arch.map(([x, y]) => [x, y, 12.95]).concat([[9, 9, 12.95]]), P.glass, { alpha: 0.45 });
    for (let i = 1; i < 8; i++) B.box(-9 + i * 2.25 - 0.06, -9 + i * 2.25 + 0.06, 1, 9 + Math.sin((i / 8) * Math.PI) * 5, 12.8, 12.9, scale(P.stone, 0.6), { mat: "stone" });
    B.box(-7, 7, 1.2, 4, 18, 21, [110, 40, 40]);
    for (let i = 0; i < 6; i++) B.window(-6.4 + i * 2.2, 2.4, 18, 1.2, 0.9, -1, true);
    B.group = null;
    B.colliders.push({ x0: -9, x1: 9, z0: 12.8, z1: 32 });
    B.door(-1, 12, 2, 3, [40, 40, 40]);
    B.clock(0, 10.8, 11.9, 0.9);
    B.label(0, 7.4, 11.9, signText(B.L, "LEEDS"), { size: 0.9, bg: B.v("placeholder") ? "#ff00dc" : "#123a7a", fg: B.v("placeholder") ? "#000" : "#fff", range: 70 });
    return (x, z) => (z > 7 && z < 12 ? scale(P.stone, 0.92) : null);
  },
  park(B) {
    const P = B.P;
    B.disc(-12, 16, 0.03, 6, P.glass, { ground: true, sides: 20, mat: "water" });
    B.water = { x: -12, z: 16, r: 6 };
    for (const [x, z, s] of [[-22, 22, 1.5], [-3, 20, 1.2], [8, 24, 1.8], [18, 14, 1.4], [22, 24, 1.6], [12, 12, 1], [-20, 8, 1.1], [20, -6, 1.3], [-22, -8, 1.2]]) B.tree(x, z, s);
    B.bench(6, 9);
    B.signpost(1.5, 11, "PARK", { bg: "#2f5a2f" });
    // A row of distant houses beyond the trees.
    for (let i = 0; i < 5; i++) B.building(-26 + i * 11, -17 + i * 11, 34, 40, 6, scale(P.brick, 0.9 + (i % 2) * 0.15), { roof: "pitched", door: false });
    return (x, z) => (Math.abs(x - 0.3 * z) < 1.4 ? [201, 185, 143] : null);
  },
  "city-centre"(B) {
    const P = B.P;
    B.building(-26, -15, 12, 22, 16, scale(P.stone, 0.9));
    B.building(-14, -9, 13, 22, 12, P.brick);
    B.building(9, 15, 13, 22, 13, scale(P.brick, 1.1));
    B.building(16, 26, 12, 22, 18, scale(P.stone, 0.8));
    // The town hall: pillars, a pediment and a clock tower.
    B.group = "building";
    B.box(-8, 8, 0, 8, 15, 24, P.stone, { solid: true, mat: "stone" });
    for (let i = 0; i < 7; i++) { B.prism(-6.6 + i * 2.2, 14.2, 0.35, 0, 7, 8, scale(P.stone, 1.12), { mat: "stone" }); B.post(-6.6 + i * 2.2, 14.2, 0.35); }
    B.box(-8, 8, 7, 8, 13.6, 15, P.stone, { mat: "stone" });
    B.face([[-8.3, 8, 13.6], [8.3, 8, 13.6], [0, 10.5, 13.6]], scale(P.stone, 0.9), { from: [0, 9, 18] });
    B.box(-2, 2, 8, 20, 17, 21, P.stone, { mat: "stone" });
    B.cone(0, 19, 2.8, 20, 24, 4, scale(P.stone, 0.7));
    B.anim.roofs.push({ x0: -2, x1: 2, z0: 17, z1: 21, y: 20, h: 0 });
    B.group = null;
    B.door(-1, 15, 2, 3, [58, 42, 26]);
    B.clock(0, 17.5, 16.95, 1.1);
    B.signpost(-16, 10, "THE HEADROW", { bg: "#1e1e1e" });
    return (x, z) => (z > 6 && z < 11 ? P.road : Math.abs(x) < 14 && z > -12 && z <= 6 ? scale(P.stone, 0.95) : null);
  },
  "kirkstall-abbey"(B) {
    const P = B.P;
    const stone = scale(P.stone, 0.92);
    B.group = "building";
    // The nave: a long wall broken by pointed arches open to the sky.
    for (let i = 0; i < 6; i++) {
      const x = -14 + i * 4.6;
      B.box(x, x + 1.6, 0, 7 + (i % 3 === 1 ? -2.5 : 0), 14, 15.6, stone, { mat: "stone" });
      if (i < 5) B.box(x + 1.6, x + 4.6, 5.2, 7, 14, 15.6, stone, { mat: "stone" });
    }
    B.box(-14, 14, 0, 4.5, 24, 25.5, stone, { mat: "stone" });
    B.box(14, 15.6, 0, 6, 14, 25.5, stone, { mat: "stone" });
    // The tower, its top broken.
    B.box(15, 20, 0, 15, 14, 19, scale(stone, 0.95), { solid: true, mat: "stone" });
    B.box(15, 17.5, 15, 17, 14, 19, scale(stone, 0.95), { mat: "stone" });
    B.group = null;
    // Solid where the stone stands; open through the arches.
    for (let i = 0; i < 6; i++) B.colliders.push({ x0: -14 + i * 4.6, x1: -12.4 + i * 4.6, z0: 14, z1: 15.6 });
    B.colliders.push({ x0: -14, x1: 14, z0: 24, z1: 25.5 }, { x0: 14, x1: 15.6, z0: 14, z1: 25.5 });
    B.doorAt = { x: 0, z: 13.5, h: 5 };
    for (const [x, z, s] of [[-22, 14, 1.5], [24, 10, 1.7], [-24, 26, 1.4]]) B.tree(x, z, s);
    B.signpost(-17, 10, "KIRKSTALL ABBEY", { bg: "#4b3a22" });
    B.water = { x: 0, z: 34, r: 8 };
    return (x, z) => (z > 30 && z < 38 ? P.glass : null);
  },
  well(B) {
    // At the bottom of the shaft: stone all round, sky far above.
    const stone = scale(B.P.stone, 0.55);
    B.prism(0, 0, 3.4, 0, 16, 18, stone, { inward: true, cap: false, mat: "stone" });
    for (let r = 1; r < 6; r++) B.prism(0, 0, 3.36, r * 2.8, r * 2.8 + 0.12, 18, scale(stone, 0.75), { inward: true, cap: false, mat: "stone" });
    B.box(0.9, 0.95, 1.1, 16, 0.9, 0.95, [107, 90, 58]);
    B.box(0.65, 1.2, 0.6, 1.1, 0.65, 1.2, B.P.wood);
    B.label(-2.2, 1.6, 2.4, signText(B.L, "NO WAY UP"), { size: 0.3, bg: "rgba(0,0,0,0)", fg: "rgba(255,255,255,0.5)", range: 8 });
    B.small = true;
    return () => scale(B.P.stone, 0.4);
  },
};

// wilderness is the place before it was built, or where it never was.
function wilderness(B) {
  const R = B.R, P = B.P;
  for (let i = 0; i < 26; i++) {
    const x = (R() - 0.5) * 60, z = 8 + R() * 30;
    B.tree(x, z, 0.8 + R() * 0.9);
  }
  if (B.L.era === "prehistory") { // A hut, and its smoke.
    B.cone(10, 16, 2.6, 0, 3.4, 8, P.wood);
    for (let i = 0; i < 6; i++) B.sprite([10 + i * 0.15, 4 + i * 1.2, 16], smoke(0.5 + i * 0.25), 60);
  }
  return () => null;
}

// farFuture is the place so far ahead that only the hills are left: glass
// towers and a dome where it stood.
function farFuture(B) {
  const R = B.R, P = B.P;
  for (let i = 0; i < 8; i++) {
    const x = -24 + i * 7 + R() * 2, z = 16 + R() * 10, h = 14 + R() * 26, r = 1.6 + R() * 1.4;
    B.group = "building";
    B.prism(x, z, r, 0, h, 6, scale(P.stone, 0.75 + R() * 0.35), { rTop: r * 0.45 });
    B.group = null;
    B.colliders.push({ x0: x - r, x1: x + r, z0: z - r, z1: z + r });
    B.anim.roofs.push({ x0: x - r * 0.45, x1: x + r * 0.45, z0: z - r * 0.45, z1: z + r * 0.45, y: h, h: 0 });
    for (let k = 1; k < 6; k++) B.sprite([x, (h / 6) * k, z - r * 0.9], dot(P.lit, 0.12), 70);
  }
  for (let i = 0; i < 10; i++) { // The dome.
    const a0 = (i / 10) * Math.PI, a1 = ((i + 1) / 10) * Math.PI;
    for (let j = 0; j < 4; j++) {
      const b0 = (j / 4) * (Math.PI / 2), b1 = ((j + 1) / 4) * (Math.PI / 2);
      const p = (a, b) => [Math.cos(a) * Math.cos(b) * 7, Math.sin(b) * 7, 22 - Math.sin(a) * Math.cos(b) * 7];
      B.face([p(a0, b0), p(a1, b0), p(a1, b1), p(a0, b1)], [160, 240, 255], { alpha: 0.35 });
    }
  }
  B.door(-0.6, 15.2, 1.2, 2.2, [10, 30, 40]);
  return () => null;
}

function smoke(r) {
  return (ctx, sx, sy, sc) => {
    ctx.fillStyle = "rgba(190,190,190,0.45)";
    ctx.beginPath(); ctx.arc(sx, sy, r * sc, 0, TAU); ctx.fill();
  };
}
function dot(rgb, r) {
  return (ctx, sx, sy, sc) => {
    ctx.fillStyle = `rgb(${rgb.join(",")})`;
    ctx.beginPath(); ctx.arc(sx, sy, Math.max(1, r * sc), 0, TAU); ctx.fill();
  };
}

// ── The era and the reality ──────────────────────────────────────────────────

// eraProps adds what the time puts in the street: carts, trams, cars, pods.
function eraProps(B) {
  const era = B.L.era, P = B.P;
  if (B.v("never-built")) return;
  if (era === "candlelight" || era === "gaslight") { // A horse and cart.
    B.colliders.push({ x0: 6, x1: 11.7, z0: 7.4, z1: 9.6 });
    B.box(6, 9, 0.6, 1.4, 8, 9.6, P.wood, { mat: "wood" });
    for (const x of [6.4, 8.6]) B.prism(x, 7.9, 0.55, 0.55, 0.62, 10, [58, 42, 26], { cap: false });
    B.box(9.4, 11.4, 1.0, 1.8, 8.4, 9.2, [107, 74, 47], { mat: "wood" });
    B.box(11.1, 11.7, 1.6, 2.5, 8.5, 9.1, [107, 74, 47], { mat: "wood" });
    for (const x of [9.6, 10.0, 10.9, 11.3]) B.box(x, x + 0.15, 0, 1.0, 8.6, 8.8, [90, 58, 32]);
    if (era === "gaslight") for (const r of B.anim.roofs.slice(0, 4)) for (let i = 0; i < 4; i++) B.sprite([r.x1 - 1.5, r.y + r.h + 1 + i * 1.6, (r.z0 + r.z1) / 2], smoke(0.4 + i * 0.25), 80);
  }
  if (era === "trams") {
    B.colliders.push({ x0: -6, x1: 6, z0: 8.2, z1: 10.4 });
    B.box(-6, 6, 0.3, 3.2, 8.2, 10.4, [168, 50, 45]);
    for (let i = 0; i < 5; i++) B.window(-5.2 + i * 2.2, 1.6, 8.2, 1.4, 1, -1, false);
    B.box(-30, 30, 6.2, 6.25, 9.25, 9.3, [30, 30, 30]);
  }
  if (era === "present" && ["home", "city-centre", "street"].includes(B.L.place)) {
    B.colliders.push({ x0: 3.9, x1: 8.3, z0: 8.3, z1: 10.1 });
    B.model(carModel("hatch", [61, 111, 176], blend([61, 111, 176], P.glass, 0.75)), 6.1, 9.2, Math.PI / 2);
  }
  if (era === "green-future") {
    for (const r of B.anim.roofs) {
      for (let x = r.x0 + 0.6; x < r.x1; x += 1.4) B.cone(x, (r.z0 + r.z1) / 2, 0.7, r.y + r.h * 0.6, r.y + r.h * 0.6 + 1.1, 5, [63, 154, 74]);
    }
    B.colliders.push({ x0: -3, x1: 1, z0: 8.4, z1: 10 });
    B.box(-3, 1, 1.6, 2.4, 8.4, 10, [242, 246, 245]);
  }
}

// reality adds the still changes each reality's notes describe.
function reality(B) {
  const v = (k) => B.v(k), P = B.P, R = B.R;
  const d = B.doorAt || { x: 0, z: 13, h: 3 };
  if (v("extra-tree")) B.tree(1.5, 9.5, 1.3);
  if (v("strange-dog")) B.dog = true;
  if (v("shrine")) { // Candles at the door, lanterns overhead.
    for (let i = 0; i < 5; i++) B.sprite([d.x - 1.2 + i * 0.6, 0.3, d.z - 0.6], candle, 40);
    for (let i = 0; i < 7; i++) B.sprite([d.x - 3 + i, d.h + 1.3 + Math.sin(i) * 0.2, d.z - 0.4], dot(i % 2 ? [216, 50, 60] : [242, 193, 78], 0.18), 50);
  }
  if (v("abandoned")) { // Weeds up every wall.
    for (const w of B.anim.walls) for (let i = 0; i < 6; i++) B.cone(w.x0 + R() * (w.x1 - w.x0), w.z0 - 0.2, 0.25, 0, 0.6 + R() * 0.8, 4, [79, 107, 47]);
  }
  if (v("ancient-stone")) { // Moss and wear on everything built.
    for (const p of B.polys) if (p.group === "building") p.rgb = blend(p.rgb, [96, 120, 60], 0.28);
    for (let i = 0; i < 40; i++) B.disc((R() - 0.5) * 50, 10 + R() * 14, 0.03, 0.4 + R() * 0.6, [70, 110, 40], { sides: 7, alpha: 0.6, ground: true });
  }
  if (v("parallel-meet")) { // Two parallel lines that meet just past the door.
    for (const x of [-3, 3]) B.ground.push({ pts: [[x - 0.15, 0.02, -20], [x + 0.15, 0.02, -20], [d.x + 0.05, 0.02, d.z - 1], [d.x - 0.05, 0.02, d.z - 1]], rgb: [240, 240, 240], depthBias: 0.3 });
  }
  if (v("placeholder")) { // A texture that never loaded.
    const [px, pz] = B.spot(11, 5, 2.2);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const c = (i + j) % 2 ? [0, 0, 0] : [255, 0, 220];
      B.face([[px - 1 + i * 0.5, 0.2 + j * 0.5, pz], [px - 0.5 + i * 0.5, 0.2 + j * 0.5, pz], [px - 0.5 + i * 0.5, 0.7 + j * 0.5, pz], [px - 1 + i * 0.5, 0.7 + j * 0.5, pz]], c, { double: true });
    }
  }
  if (v("fountain")) { // There for you; not for them.
    const [fx, fz] = B.spot(-6, 4, 3.6);
    B.post(fx, fz, 2.2);
    B.disc(fx, fz, 0.5, 2.2, scale(P.stone, 0.9), { alpha: 0.55 });
    B.prism(fx, fz, 0.25, 0, 1.6, 6, scale(P.stone, 0.8), { alpha: 0.55, mat: "stone" });
    B.fountain = [fx, 1.6, fz];
  }
  if (v("map-wrong")) { // A map that disagrees with the street.
    const [mx, mz] = B.spot(12, 1, 2);
    B.colliders.push({ x0: mx - 0.1, x1: mx + 0.1, z0: mz, z1: mz + 0.2 });
    B.box(mx - 0.1, mx + 0.1, 0, 1.4, mz, mz + 0.2, [50, 50, 50]);
    B.sprite([mx, 2, mz + 0.1], wrongMap, 30);
  }
  if (v("mismatched-exit")) { // A doorway onto somewhere else's night.
    const [x, z] = B.spot(21, 2, 3);
    B.box(x - 1.3, x - 1.1, 0, 3, z, z + 0.3, [180, 160, 170]);
    B.box(x + 1.1, x + 1.3, 0, 3, z, z + 0.3, [180, 160, 170]);
    B.box(x - 1.3, x + 1.3, 3, 3.2, z, z + 0.3, [180, 160, 170]);
    B.face([[x - 1.1, 0, z + 0.15], [x + 1.1, 0, z + 0.15], [x + 1.1, 3, z + 0.15], [x - 1.1, 3, z + 0.15]], [11, 15, 43], { double: true });
    for (let i = 0; i < 12; i++) B.sprite([x - 1 + R() * 2, 0.2 + R() * 2.6, z + 0.1], dot([255, 255, 255], 0.02), 25);
  }
  if (v("always-been")) { // A monolith nobody else finds strange.
    const [mx, mz] = B.spot(-16.3, 2.3, 2.5);
    B.box(mx - 0.7, mx + 0.7, 0, 5.5, mz - 0.3, mz + 0.3, [21, 21, 21], { solid: true });
  }
  if (v("plaque") && B.anim.walls.length) {
    const w = B.anim.walls[0];
    B.label(w.x0 + 1, 2.4, w.z0 - 0.1, "ON THIS SPOT IT HAPPENED", { size: 0.16, bg: "#2f5bb0", range: 12 });
  }
  if (v("unobserved")) { // Only there while someone else is looking.
    const start = B.polys.length;
    const [ux, uz] = B.spot(9, -2, 2);
    B.prism(ux, uz, 0.35, 0, 2.6, 6, [138, 138, 138], { mat: "stone" });
    B.box(ux - 0.4, ux + 0.4, 2.6, 3.2, uz - 0.4, uz + 0.4, [150, 150, 150], { mat: "stone" });
    B.anim.unobserved.push({ x: ux, z: uz, polys: B.polys.slice(start) });
  }
  if (v("flooded")) { // Water to the knees, the place reflected, a boat.
    B.ground.length = 0;
    B.flood = true;
    B.box(-3, 1, 0.3, 0.8, 6, 7.4, P.wood);
  }
  if (v("ledges")) { // Every ledge a perch.
    for (const r of B.anim.roofs) B.box(r.x0, r.x1, r.y - 0.06, r.y + 0.06, r.z0 - 0.08, r.z0, [255, 240, 150]);
  }
  if (v("smell")) { // Scent trails over the ground: who passed, and which way.
    for (let k = 0; k < 4; k++) {
      for (let x = -24; x < 24; x += 2) {
        const z0 = -6 + k * 3 + Math.sin(x / 4 + k) * 1.2, z1 = -6 + k * 3 + Math.sin((x + 2) / 4 + k) * 1.2;
        B.ground.push({ pts: [[x, 0.03, z0 - 0.08], [x + 2, 0.03, z1 - 0.08], [x + 2, 0.03, z1 + 0.08], [x, 0.03, z0 + 0.08]], rgb: [230, 220, 90], alpha: 0.7, depthBias: 0.2 });
      }
    }
  }
  if (v("brick-repeat")) { // One patch of wall, stamped over and over.
    for (const w of B.anim.walls) {
      for (let y = 0.6; y < w.h - 0.6; y += 1.2) for (let x = w.x0 + 0.3; x < w.x1 - 1; x += 1.6) {
        B.face([[x, y, w.z0 - 0.03], [x + 0.8, y, w.z0 - 0.03], [x + 0.8, y + 0.4, w.z0 - 0.03], [x, y + 0.4, w.z0 - 0.03]], scale(P.brick, 0.75), { from: [x, y, w.z0 + 1] });
      }
    }
  }
  if (v("fractal") && B.anim.walls.length) { // Each thing made of smaller copies of itself.
    const w = B.anim.walls[0];
    const copy = B.polys.filter((p) => p.group === "building" && p.pts.every((q) => q[0] >= w.x0 - 0.5 && q[0] <= w.x1 + 0.5 && q[2] >= w.z0 - 0.5 && q[2] <= w.z0 + 12));
    for (const k of [0.3, 0.09]) {
      for (const p of copy) {
        B.polys.push({ ...p, pts: p.pts.map(([x, y, z]) => [w.x0 + (x - w.x0) * k + (w.x1 - w.x0) * (1 - k) / 2, w.h + y * k, w.z0 + (z - w.z0) * k + 1]) });
      }
    }
  }
  if (v("near-far")) { // The far wall, also right beside you.
    const far = B.polys.filter((p) => p.group === "building");
    for (const p of far) B.polys.push({ ...p, n: undefined, pts: p.pts.map(([x, y, z]) => [16 + x * 0.45, y * 0.6, -14 + (z - 12) * 0.35]), alpha: 0.55 });
  }
  if (v("long-corridor")) { // The place again, further on, and again.
    const built = B.polys.filter((p) => p.group === "building");
    for (const dz of [26, 52, 78]) for (const p of built) B.polys.push({ ...p, pts: p.pts.map(([x, y, z]) => [x, y, z + dz]) });
  }
  // five-angles: corners that don't add up. Space itself twists (warp.js).
}

function candle(ctx, sx, sy, sc) {
  ctx.fillStyle = "#f3ead0"; ctx.fillRect(sx - 0.03 * sc, sy - 0.1 * sc, 0.06 * sc, 0.2 * sc);
  ctx.fillStyle = "#ffb84a"; ctx.beginPath(); ctx.arc(sx, sy - 0.14 * sc, Math.max(1.2, 0.04 * sc), 0, TAU); ctx.fill();
}

function wrongMap(ctx, sx, sy, sc) {
  const w = 1.4 * sc, h = 1 * sc;
  ctx.fillStyle = "#f2ead0"; ctx.fillRect(sx - w / 2, sy - h / 2, w, h);
  ctx.strokeStyle = "#c23"; ctx.lineWidth = Math.max(1, 0.04 * sc);
  ctx.beginPath(); ctx.moveTo(sx - w * 0.4, sy - h * 0.3); ctx.bezierCurveTo(sx + w * 0.4, sy - h * 0.4, sx - w * 0.3, sy + h * 0.4, sx + w * 0.4, sy + h * 0.3); ctx.stroke();
  ctx.fillStyle = "#000"; ctx.font = `bold ${Math.max(7, 0.12 * sc)}px system-ui`; ctx.textAlign = "center"; ctx.fillText("YOU ARE HERE?", sx, sy);
}

// sky is the light overhead: the era's palette (or this universe's colours)
// by day, gold at dusk, dark and starry at night; the sun while it is up, a
// moon at night, and any other moons.
function sky(B, light) {
  const v = (k) => B.v(k), L = B.L, P = B.P;
  let top = hexRgb(P.skyTop), bottom = hexRgb(P.skyBottom);
  if (v("unnamed-colours")) { top = hexRgb("#ff3df2"); bottom = hexRgb("#00ffb3"); }
  if (v("war-ruins")) { top = hexRgb("#5b5550"); bottom = hexRgb("#c9a27a"); }
  // Dusk warms the horizon and keeps the sky bright a while; night darkens
  // everything.
  const glow = Math.max(light.day, light.dusk * 0.8);
  bottom = blend(bottom, [250, 140, 70], light.dusk * 0.85);
  top = blend(top, [60, 70, 140], light.dusk * 0.5);
  top = blend([8, 12, 32], top, glow);
  bottom = blend([24, 34, 64], bottom, glow);
  const bodies = [];
  if (L.era === "far-future") bodies.push({ dir: norm([0.6, 0.35, 1]), size: 0.09, colour: "rgba(255,200,240,0.6)" });
  else if (light.sun[1] > -0.05) bodies.push({ dir: light.sun, size: 0.035, colour: light.dusk > 0.3 ? "rgba(255,190,120,0.95)" : "rgba(255,250,225,0.95)", glow: "rgba(255,240,200,0.8)" });
  if (light.day < 0.5 && !v("two-moons")) bodies.push({ dir: norm([-light.sun[0], Math.max(0.35, -light.sun[1]), -light.sun[2]]), size: 0.03, colour: "#e9e6da" });
  if (v("two-moons")) {
    bodies.push({ dir: norm([-0.4, 0.5, 1]), size: 0.05, colour: "#f2efe2" });
    bodies.push({ dir: norm([-0.15, 0.62, 1]), size: 0.025, colour: "#e8d9c4" });
  }
  const css = (c) => `rgb(${c.map((x) => Math.round(x)).join(",")})`;
  return { top: css(top), bottom: css(bottom), bodies, stars: 1 - light.day };
}

// HAZE is how thick the air is in each era: the near and far of the fog, in
// metres. Coal smoke closes in; the far future is clear.
const HAZE = {
  prehistory: [24, 90], candlelight: [16, 70], gaslight: [8, 48], trams: [20, 80],
  present: [28, 95], "green-future": [34, 120], "far-future": [40, 130],
};

// ── Portals: the gates and rifts ─────────────────────────────────────────────

// doorsFor lists the ways on from here by ordinary travel (as the scene's
// doors), from the graph.
export function doorsFor(sess, graph) {
  const nodes = new Map(((graph && graph.Nodes) || []).map((n) => [n.ID, n]));
  return ((graph && graph.Edges) || [])
    .filter((e) => e.From === sess.Location && isPhysical(e.Mode) && nodes.get(e.To)?.Reachable)
    .map((e) => ({ to: e.To, name: placeName(nodes.get(e.To).Name) || e.To, mode: e.Mode, cost: Math.round(e.Cost) }));
}

// riftsFor lists every reality move from here, cheapest first, then a step
// back down each axis you have left.
export function riftsFor(sess) {
  const peeks = sess.Peeks || {};
  // A move not yet learned: its rift is sealed (walking into it is refused,
  // and says where its shard lies), though its glimpse still shows.
  const locked = new Set(sess.Locked || []);
  const out = TRANSITIONS_BY_COST.map((t) => locked.has(t.mode)
    ? { command: t.mode === "observer" ? "observe dog" : t.command, mode: t.mode, label: t.label, icon: "🔒", sealed: true,
      peek: `Not yet learned. ${peeks[t.mode] || t.what}` }
    : {
      command: t.command, mode: t.mode, label: t.label, icon: t.icon, cost: t.costValue,
      peek: peeks[t.mode] || t.what, ask: t.mode === "observer" || t.mode === "time",
    });
  for (const t of TRANSITIONS_BY_COST) {
    if (!t.backCommand || !axisActive(t, sess[t.axis])) continue;
    out.push({ command: t.backCommand, mode: t.mode, label: t.backCommand, icon: "↩", back: true, peek: `Step back one ${t.label} level, toward home.` });
  }
  return out;
}

// placeName drops the reality shells from a place's name ("Station (Q2)").
const SHELL = /^(?:[QHUM]\d+|consensus \d+|sim:\d+|observer .+|\d{4}-\d\d-\d\dT[\d:]+Z)$/;
export function placeName(name) {
  let s = String(name || "");
  for (let m; (m = / \(([^()]*)\)$/.exec(s)) && SHELL.test(m[1]);) s = s.slice(0, m.index);
  return s;
}

// layout places the portals: rifts in an arc across the plaza before the
// place, the steps back in a smaller arc behind them, the gates round the
// south. In the well everything stands in a ring at the bottom of the shaft.
export function layout(nRifts, nBack, nDoors, small) {
  const ring = (n, cx, cz, r, a0, a1) => Array.from({ length: n }, (_, i) => {
    const a = n === 1 ? (a0 + a1) / 2 : a0 + ((a1 - a0) * i) / (n - 1);
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    return { x, z, yaw: Math.atan2(cx - x, cz - z) };
  });
  const deg = Math.PI / 180;
  if (small) {
    const all = ring(nRifts + nBack + nDoors + 1, 0, 0, 2.2, 100 * deg, 100 * deg + TAU * (1 - 1 / (nRifts + nBack + nDoors + 1)));
    return { rifts: all.slice(0, nRifts), back: all.slice(nRifts, nRifts + nBack), doors: all.slice(nRifts + nBack, nRifts + nBack + nDoors) };
  }
  return {
    rifts: ring(nRifts, 0, -4, 12, 20 * deg, 160 * deg),
    back: ring(nBack, 0, -4, 5, 235 * deg, 305 * deg),
    doors: ring(nDoors, 0, -4, 17, 205 * deg, 335 * deg),
  };
}

// portal builds one gate or rift facing the plaza and records it for the
// view: where it stands, what it does and how it is labelled.
function portal(B, p, at, i) {
  const { x, z, yaw } = at;
  const cx = Math.cos(yaw), sx = Math.sin(yaw); // along the portal: (cx, -sx); facing: (sx, cx)
  const along = (u, y, d = 0) => [x + cx * u + sx * d, y, z - sx * u + cx * d];
  const rgb = p.kind === "door" ? [110, 168, 255] : p.sealed ? [120, 120, 130] : modeStyle(p.mode).rgb.split(",").map(Number);
  const tag = "portal:" + i;
  const small = B.small;
  const w = small ? 0.7 : p.kind === "door" ? 1.6 : 1.3, h = small ? 1.9 : p.kind === "door" ? 3.0 : 2.6;
  if (p.kind === "door") { // A gateway: two posts and a lintel.
    const post = B.L.era === "far-future" ? [200, 220, 255] : scale(B.P.stone, 0.9);
    const wire = B.v("missing-doors");
    for (const u of [-w - 0.2, w]) {
      B.face([along(u, 0), along(u + 0.2, 0), along(u + 0.2, h), along(u, h)], post, { double: true, wire, mat: "stone" });
      const [px, , pz] = along(u + 0.1, 0);
      if (!small) B.post(px, pz, 0.15); // in the well's tight ring, never in a neighbour's way
    }
    B.face([along(-w - 0.2, h), along(w + 0.2, h), along(w + 0.2, h + 0.35), along(-w - 0.2, h + 0.35)], post, { double: true, wire, mat: "stone" });
  } else { // A rift: a ring of light hanging over the ground.
    const n = 18;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * TAU, a1 = ((k + 1) / n) * TAU;
      const pt = (a, r) => along(Math.cos(a) * w * r, h / 2 + 0.3 + Math.sin(a) * (h / 2) * r);
      B.face([pt(a0, 1), pt(a1, 1), pt(a1, 1.12), pt(a0, 1.12)], scale(rgb, p.back ? 0.8 : 1.1), { double: true, mat: p.sealed ? "metal" : "glow" });
    }
  }
  // The surface you step through.
  const surface = [];
  if (p.kind === "door") surface.push(along(-w, 0), along(w, 0), along(w, h), along(-w, h));
  else for (let k = 0; k < 20; k++) { const a = (k / 20) * TAU; surface.push(along(Math.cos(a) * w, h / 2 + 0.3 + Math.sin(a) * (h / 2))); }
  B.polys.push({ pts: surface, rgb, alpha: p.sealed ? 0.6 : 0.38, tag, surface: true, mat: p.kind === "door" ? "gate" : p.sealed ? "glass" : "portal", centre: [x, h / 2 + 0.3, z] });
  // Neighbouring rifts' labels sit at alternate heights, so a row of them
  // seen end on stays readable.
  const lift = p.kind === "door" ? 0.95 : 1.0 + (i % 2) * (small ? 0.35 : 0.75);
  B.label(x, h + lift, z, p.title, { size: small ? 0.2 : 0.42, sub: p.sub, bg: `rgba(${rgb.join(",")},0.82)`, fg: "#0b0f17", range: small ? 12 : 40 });
  return { ...p, x, z, yaw, w, h, rgb, tag };
}



// ── The lie of the land ──────────────────────────────────────────────────────

// terrain is the height of the ground across a world: hills as big as its
// kind has them (TERRAIN: none below ground, gentle swells in a town, rolling
// country, the moor's great hills), seeded by the place so they are always
// the same, and level wherever something needs it to be (the plaza, a
// building's footprint, a street, a pond: B.flats), easing into those over
// a few metres. It returns heightAt(x, z), smooth everywhere (from a 3 m
// grid), or null where the ground is flat throughout.
function terrain(B, kind, half) {
  const t = TERRAIN[kind];
  if (!t || !t.amp) return null;
  const R = rng(hashString("terrain " + (B.L.name || B.L.place)));
  // A few long, slow waves in random directions, summed: smooth hills.
  const waves = Array.from({ length: 5 }, (_, i) => {
    const a = R() * TAU, len = t.wave * (1 - i * 0.14);
    return { kx: Math.cos(a) / len * TAU, kz: Math.sin(a) / len * TAU, ph: R() * TAU, w: 1 / (1 + i * 0.6) };
  });
  const total = waves.reduce((s, w) => s + w.w, 0);
  const raw = (x, z) => {
    let h = 0;
    for (const w of waves) h += Math.sin(x * w.kx + z * w.kz + w.ph) * w.w;
    h /= total; // about -1..1
    return t.amp * (t.hills ? Math.max(0, h + 0.35) * 1.4 : h); // the moor: hills rising from the dale
  };
  const blend = 6;
  const level = (x, z) => {
    let m = 1;
    for (const f of B.flats) {
      const d = f.r !== undefined
        ? Math.max(0, Math.hypot(x - f.x, z - f.z) - f.r)
        : Math.hypot(Math.max(f.x0 - x, 0, x - f.x1), Math.max(f.z0 - z, 0, z - f.z1));
      if (d >= blend) continue;
      const k = d / blend;
      m = Math.min(m, k * k * (3 - 2 * k));
      if (m === 0) break;
    }
    // Down to meet the fields beyond, at the edge.
    const edge = Math.max(0, Math.min(1, (half + 4 - Math.max(Math.abs(x), Math.abs(z))) / 12));
    return m * edge;
  };
  const step = 3, span = half + 4, n = Math.round((2 * span) / step) + 1;
  const grid = new Float32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = -span + i * step, z = -span + j * step;
    grid[i * n + j] = raw(x, z) * level(x, z);
  }
  return (x, z) => {
    const fx = (x + span) / step, fz = (z + span) / step;
    if (fx < 0 || fz < 0 || fx >= n - 1 || fz >= n - 1) return 0;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = grid[i * n + j], b = grid[(i + 1) * n + j], c = grid[i * n + j + 1], d = grid[(i + 1) * n + j + 1];
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
  };
}

// drape lays the world on the land: the ground's every corner at the height
// there, and each thing raised to the ground under it (under its anchor, so
// a tree or a lamp stays upright and whole), the sprites, lamps, figures and
// portals with them.
function drape(world, heightAt) {
  const lift = (pts, dy) => { for (const q of pts) q[1] += dy; };
  const under = (p) => {
    if (p.anchor) return heightAt(p.anchor[0], p.anchor[1]);
    let x = 0, z = 0;
    for (const q of p.pts) { x += q[0]; z += q[2]; }
    return heightAt(x / p.pts.length, z / p.pts.length);
  };
  for (const g of world.ground) for (const q of g.pts) q[1] += heightAt(q[0], q[2]);
  for (const p of world.polys) {
    if (p.horizon) continue;
    const dy = under(p);
    if (!dy) continue;
    lift(p.pts, dy);
    if (p.centre) p.centre = [p.centre[0], p.centre[1] + dy, p.centre[2]];
  }
  for (const s of world.sprites) {
    const dy = s.anchor ? heightAt(s.anchor[0], s.anchor[1]) : heightAt(s.pos[0], s.pos[2]);
    s.pos = [s.pos[0], s.pos[1] + dy, s.pos[2]];
  }
  const a = world.anim;
  a.lamps = a.lamps.map(([x, y, z]) => [x, y + heightAt(x, z), z]);
  for (const f of a.figures) f.y += heightAt(f.x, f.z);
  if (a.fountain) a.fountain = [a.fountain[0], a.fountain[1] + heightAt(a.fountain[0], a.fountain[2]), a.fountain[2]];
  for (const p of world.portals) p.y = heightAt(p.x, p.z);
}

// ── Outskirts, and where the rifts hide ──────────────────────────────────────

// HALF is how far the walkable world reaches from the middle each way;
// CORE is the plaza and the place itself, which the outskirts surround.
const HALF = 56;
const CORE = { x0: -31, x1: 31, z0: -27, z1: 44 };
// PLAZA_KEEP is the plaza alone, for a place found further out that is all
// its kind round it.
const PLAZA_KEEP = { x0: -23, x1: 23, z0: -27, z1: 9 };
// RURAL_KEEP is the smaller clearing where you arrive in the country.
const RURAL_KEEP = { x0: -20, x1: 20, z0: -26, z1: -1 };

// STYLES are how the far future's outskirts are built (every other kind's
// are in kinds.js): glass towers among a few trees.
const STYLES = { future: { build: 0, towers: 0.55, trees: 0.15 } };

// hashString turns a name into a seed.
function hashString(t) {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// outskirts builds round the core in rows running east–west: lots of
// buildings (or trees, or ruins) with alleys between them and lanes between
// the rows. The layout is the place's own (each street too), the same in
// every reality; each
// alley and clearing is noted as a nook a rift could hide in. It returns
// what lies under foot there (paving down the lanes), or null.
function outskirts(B, styleName) {
  const st = STYLES[styleName] || STYLES.future;
  // Seeded by the place's own name: every street has outskirts of its own.
  const R = rng(hashString(B.L.name || B.L.place || "street") ^ 0x5bd1e995), P = B.P;
  const paved = [];
  const walls = B.anim.walls.length, roofs = B.anim.roofs.length;
  B.nooks = [];
  // Rows of lots, south to north; beside the core only to its east and west.
  const rows = [[-54, -47], [-43, -36], [-21, -14], [-10, -3], [1, 8], [12, 19], [23, 30], [34, 41], [48, 55]];
  const inCore = (x0, x1, z0, z1) => x1 > CORE.x0 && x0 < CORE.x1 && z1 > CORE.z0 && z0 < CORE.z1;
  for (const [z0, z1] of rows) {
    // The lane south of the row.
    paved.push({ x0: -HALF, x1: HALF, z0: z0 - 3.5, z1: z0 });
    let x = -54 + R() * 2;
    while (x < 52) {
      const w = 6 + Math.floor(R() * 7);
      const x1 = Math.min(54, x + w);
      if (x1 - x >= 4 && !inCore(x - 1, x1 + 1, z0 - 1, z1 + 1)) lot(x, x1, z0, z1);
      // The alley after it: wide enough, now and then, for a rift.
      const gap = R() < 0.45 ? 4.2 + R() * 1.2 : 1.6 + R() * 1.2;
      const ax = x1 + gap / 2;
      if (gap > 4 && !inCore(x1, x1 + gap, z0 - 2, z1 + 2) && ax < HALF - 3) {
        B.nooks.push({ x: ax, z: (z0 + z1) / 2, yaw: 0 });
        paved.push({ x0: x1, x1: x1 + gap, z0, z1 });
      }
      x = x1 + gap;
    }
  }
  // Clearings where there are no buildings: lots left to trees or ruins.
  function lot(x0, x1, z0, z1) {
    const roll = R();
    if (roll < st.build) {
      const h = st.h[0] + R() * (st.h[1] - st.h[0]);
      const rgb = scale(styleName === "city" || st.sheds ? (R() < 0.5 ? P.stone : P.brick) : P.brick, 0.82 + R() * 0.3);
      B.building(x0, x1, z0, z1, st.sheds ? Math.min(h, 6) : h, rgb, { roof: R() < st.roof ? "pitched" : undefined, door: R() < 0.7, group: "outskirts" });
      return;
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (st.walls && R() < st.walls) { // A broken wall, stones about it.
      const h = 1.5 + R() * 4.5;
      B.group = "outskirts";
      B.box(x0, x1, 0, h, cz - 0.7, cz + 0.7, scale(P.stone, 0.85 + R() * 0.15), { solid: true, mat: "stone" });
      B.group = null;
      B.nooks.push({ x: cx, z: z1 + 1.2, yaw: 0 });
      return;
    }
    if (st.towers && R() < st.towers) { // A glass tower.
      const r = 1.6 + R() * 1.2, h = 14 + R() * 24;
      B.group = "outskirts";
      B.prism(cx, cz, r, 0, h, 6, scale(P.stone, 0.75 + R() * 0.35), { rTop: r * 0.45 });
      B.group = null;
      B.post(cx, cz, r);
      return;
    }
    if (st.trees && R() < st.trees) { // A stand of trees, with room among them.
      const n = 2 + Math.floor(R() * 3);
      for (let i = 0; i < n; i++) B.tree(x0 + 1 + R() * (x1 - x0 - 2), z0 + R() * (z1 - z0), 0.9 + R() * 0.7);
    }
    B.nooks.push({ x: cx, z: cz, yaw: R() * TAU });
  }
  // The outskirts' buildings don't join the place's own in what the
  // reality does to walls and roofs (weeds, stamped bricks, smoke, ...).
  B.anim.walls.length = walls;
  B.anim.roofs.length = roofs;
  if (!st.paved) return null;
  const road = scale(P.road, 1.05), lane = scale(P.stone, 0.88);
  return (x, z) => {
    if (x > CORE.x0 && x < CORE.x1 && z > CORE.z0 && z < CORE.z1) return null;
    for (const r of paved) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return r.x1 - r.x0 > 20 ? road : lane;
    return null;
  };
}

// blockedAt reports whether a body of radius rad at (x, z) touches any of
// the colliders: rectangles { x0, x1, z0, z1 } and circles { x, z, r }.
export function blockedAt(colliders, x, z, rad = 0) {
  for (const c of colliders) {
    if (c.r !== undefined) { if (Math.hypot(x - c.x, z - c.z) < c.r + rad) return true; }
    else if (x > c.x0 - rad && x < c.x1 + rad && z > c.z0 - rad && z < c.z1 + rad) return true;
  }
  return false;
}

// grid is the world laid out in half-metre cells, each open or blocked to
// a walker of the given radius; kept on the world, since it never changes.
const CELL = 0.5;
function grid(world, rad) {
  const key = "grid" + rad;
  if (world[key]) return world[key];
  const half = world.bounds.half || world.bounds.r;
  const n = Math.ceil((2 * half) / CELL);
  const open = new Uint8Array(n * n);
  // Only the colliders near each row, for speed.
  for (let i = 0; i < n; i++) {
    const x = -half + (i + 0.5) * CELL;
    const near = world.colliders.filter((c) => (c.r !== undefined ? Math.abs(c.x - x) < c.r + rad + CELL : x > c.x0 - rad - CELL && x < c.x1 + rad + CELL));
    for (let j = 0; j < n; j++) {
      const z = -half + (j + 0.5) * CELL;
      const inside = world.bounds.r ? Math.hypot(x, z) < half - rad : true;
      open[i * n + j] = inside && !blockedAt(near, x, z, rad) ? 1 : 0;
    }
  }
  const g = { n, half, open, cell: (x, z) => [Math.floor((x + half) / CELL), Math.floor((z + half) / CELL)], at: (i, j) => [-half + (i + 0.5) * CELL, -half + (j + 0.5) * CELL] };
  Object.defineProperty(world, key, { value: g, enumerable: false });
  return g;
}

// findPath plans a walk from `from` to `to` ({x, z}) round everything solid
// and at least `clear` metres from each point in `avoid` (the other
// portals, so a walk to a gate never takes a rift on the way): A* over the
// half-metre grid, then straightened wherever a straight line is open. It
// returns the waypoints after `from`, ending at `to`; straight there if no
// way round is found.
export function findPath(world, from, to, { avoid = [], clear = 1.5, radius = 0.4 } = {}) {
  const g = grid(world, radius);
  const { n, open } = g;
  const near = (x, z) => avoid.some((o) => Math.hypot(o.x - x, o.z - z) < clear);
  const ok = (i, j) => i >= 0 && j >= 0 && i < n && j < n && open[i * n + j] === 1 && !near(...g.at(i, j));
  const [si, sj] = g.cell(from.x, from.z), [ti, tj] = g.cell(to.x, to.z);
  const goal = ti * n + tj, start = si * n + sj;
  const cost = new Float32Array(n * n).fill(Infinity), prev = new Int32Array(n * n).fill(-1);
  // A binary heap of [f, cell].
  const heap = [];
  const push = (f, c) => { heap.push([f, c]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const h = (i, j) => { const dx = Math.abs(i - ti), dz = Math.abs(j - tj); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  cost[start] = 0;
  push(h(si, sj), start);
  let found = start === goal;
  while (heap.length && !found) {
    const [, c] = pop();
    const ci = Math.floor(c / n), cj = c % n;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const i = ci + di, j = cj + dj, k = i * n + j;
      const isGoal = k === goal;
      if (!isGoal && !ok(i, j)) continue;
      if (di && dj && (!ok(ci + di, cj) || !ok(ci, cj + dj)) && !isGoal) continue; // no cutting corners
      const nc = cost[c] + (di && dj ? 1.414 : 1);
      if (nc >= cost[k]) continue;
      cost[k] = nc; prev[k] = c;
      if (isGoal) { found = true; break; }
      push(nc + h(i, j), k);
    }
  }
  if (!found) return [{ x: to.x, z: to.z }];
  const cells = [];
  for (let c = goal; c !== -1 && c !== start; c = prev[c]) cells.unshift(c);
  const pts = cells.map((c) => { const [x, z] = g.at(Math.floor(c / n), c % n); return { x, z }; });
  pts[pts.length - 1] = { x: to.x, z: to.z };
  // Straighten: from each point, go as far along the path as a clear line
  // reaches (clear exactly, not just cell by cell, so it never clips a post).
  const free = (x, z) => Math.abs(x) < g.half && Math.abs(z) < g.half && !blockedAt(world.colliders, x, z, radius) && !near(x, z);
  const clearLine = (a, b) => {
    const d = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.ceil(d / (CELL / 4));
    for (let s = 1; s < steps; s++) {
      if (!free(a.x + ((b.x - a.x) * s) / steps, a.z + ((b.z - a.z) * s) / steps)) return false;
    }
    return true;
  };
  const out = [];
  let at = from;
  for (let k = 0; k < pts.length;) {
    let far = k;
    for (let m = pts.length - 1; m > k; m--) if (clearLine(at, pts[m])) { far = m; break; }
    out.push(pts[far]);
    at = pts[far];
    k = far + 1;
  }
  return out;
}

// reachable is every open cell a walker can get to from (x, z).
function reachable(world, x, z, rad = 0.4) {
  const g = grid(world, rad);
  const seen = new Uint8Array(g.n * g.n);
  const [si, sj] = g.cell(x, z);
  const stack = [si * g.n + sj];
  seen[stack[0]] = 1;
  while (stack.length) {
    const c = stack.pop(), ci = Math.floor(c / g.n), cj = c % g.n;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i = ci + di, j = cj + dj;
      if (i < 0 || j < 0 || i >= g.n || j >= g.n) continue;
      const k = i * g.n + j;
      if (seen[k] || !g.open[k]) continue;
      seen[k] = 1;
      stack.push(k);
    }
  }
  return (px, pz) => { const [i, j] = g.cell(px, pz); return i >= 0 && j >= 0 && i < g.n && j < g.n && seen[i * g.n + j] === 1; };
}

// hideRifts chooses where the forward rifts stand: nooks in the outskirts
// (or anywhere open, failing those) that a walker can reach from the
// plaza, well out of it and spread apart, chosen afresh in each reality.
// taken are the spots already used (the gates, the steps back) and things
// that must keep clear of a rift; it returns { x, z, yaw } for each.
function hideRifts(world, nooks, count, seed, taken) {
  const half = world.bounds.half;
  const can = reachable(world, 0, -14);
  const R = rng(seed ^ 0x2545f491);
  const fits = (p) => Math.abs(p.x) < half - 3 && Math.abs(p.z) < half - 3 && !blockedAt(world.colliders, p.x, p.z, 1.6) &&
    can(p.x, p.z) && Math.hypot(p.x, p.z + 14) > (half < 40 ? 12 : 18) && taken.every((t) => Math.hypot(t.x - p.x, t.z - p.z) > (t.r || 6));
  let pool = nooks.filter(fits);
  // Too few nooks: anywhere open will do.
  for (let k = 0; pool.length < count * 2 && k < 400; k++) {
    const p = { x: (R() - 0.5) * 2 * (half - 4), z: (R() - 0.5) * 2 * (half - 4), yaw: R() * TAU };
    if (fits(p)) pool.push(p);
  }
  // Shuffled by the reality, then taken far enough apart.
  pool = pool.map((p) => [R(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
  for (const spread of [12, 9, 6, 3, 0]) {
    const out = [];
    for (const p of pool) {
      if (out.length === count) break;
      if (out.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= spread)) out.push(p);
    }
    if (out.length === count) return out.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw }));
  }
  return null;
}

// ── The world ────────────────────────────────────────────────────────────────

// buildWorld builds the world for a session (see the top of this file).
// doors and rifts default to the session's own (doorsFor, riftsFor).
// weather, if given (clear, cloudy, rain, mist or snow), sets the weather
// instead of the reality's own (for tests and screenshots).
export function buildWorld(sess, graph, { doors = doorsFor(sess, graph), rifts = riftsFor(sess), weather: pinnedWeather } = {}) {
  const look = lookFor(sess);
  const pal = PALETTES[look.era] || PALETTES.present;
  const P = {
    skyTop: pal.sky[0], skyBottom: pal.sky[1], hills: hexRgb(pal.hills), ground: hexRgb(pal.ground), stone: hexRgb(pal.stone),
    brick: hexRgb(pal.brick), road: hexRgb(pal.road), glass: hexRgb(pal.glass), wood: hexRgb(pal.wood), lit: hexRgb(pal.lit),
  };
  // The light: the hour and season the reality names, or an autumn afternoon.
  const when = timeOfDay(sess.Time) || { hour: DEFAULT_HOUR, day: DEFAULT_DAY };
  const hour = when.hour;
  const sunNow = sunAt(hour, when.day);
  SUN = sunNow.dir;
  DAY = look.era === "far-future" ? Math.max(0.6, sunNow.day) : sunNow.day;
  let weather = weatherFor(look, when.day, !!timeOfDay(sess.Time));
  if (CLOUDS[pinnedWeather] !== undefined) weather = { kind: pinnedWeather, clouds: CLOUDS[pinnedWeather] };
  const B = new Builder(look, P, rng(look.seed));
  B.night = DAY < 0.4;
  // What kind of place this is: from its name, and how far it lies from home.
  const node = ((graph && graph.Nodes) || []).find((n) => n.ID === sess.Location);
  const name = placeName(node && node.Name) || look.name;
  const character = characterOf(sess.Place || look.place, name);
  const family = FAMILY[character.kind];

  // Where the gates and the steps back will stand, first, so nothing else is
  // put there; the rifts forward are hidden once the place is built.
  const small = look.place === "well";
  const forward = rifts.filter((r) => !r.back).length;
  const at = layout(forward, rifts.filter((r) => r.back).length, doors.length, small);
  B.keepClear = small ? [...at.rifts, ...at.back, ...at.doors] : [...at.back, ...at.doors];

  // The place itself, as its era and its history left it, and round it, as
  // suits its kind.
  let groundAt;
  const named = look.place !== "street";
  const around = (kind, keepOut) => {
    const g = FAMILY[kind] === "urban" ? town(B, kind, { half: HALF, keepOut }) : countryside(B, kind, { half: HALF, keepOut });
    const placeGround = groundAt;
    groundAt = (x, z) => placeGround(x, z) || (g && g(x, z));
  };
  B.nooks = [];
  if (small) groundAt = PLACES.well(B);
  else if (family === "under" && !look.vis.has("never-built")) {
    // Below ground: walls all round, a roof over all, lanterns.
    B.half = UNDER_HALF;
    groundAt = underground(B, character.kind, [...at.back, ...at.doors, { x: 0, z: -14 }]);
    B.signpost(-6, -16, name.toUpperCase(), { bg: "#3a2e24" });
  } else if (look.vis.has("never-built") || look.era === "prehistory") {
    groundAt = wilderness(B);
    B.flats.push(RURAL_KEEP);
    around("forest", [CORE]);
  } else if (look.era === "far-future") {
    groundAt = farFuture(B);
    B.flats.push(PLAZA_KEEP);
    const g = outskirts(B, "future"), placeGround = groundAt;
    if (g) groundAt = (x, z) => placeGround(x, z) || g(x, z);
  } else if (named) {
    groundAt = PLACES[look.place](B);
    if (!B.doorAt) B.doorAt = { x: 0, z: 13, h: 3 };
    B.flats.push(CORE); // the place itself as it always was, on its level ground
    around(character.kind, [CORE]);
  } else {
    // A place found further out: all of it its kind, round the plaza (paved,
    // in a town).
    const setts = scale(P.stone, 0.8);
    groundAt = family === "urban" ? (x, z) => (x > -22 && x < 22 && z > -26 && z < 8 ? setts : null) : () => null;
    B.doorAt = { x: 0, z: 13, h: 3 };
    const plaza = family === "urban" ? PLAZA_KEEP : RURAL_KEEP;
    B.flats.push(plaza);
    around(character.kind, [plaza]);
    B.signpost(-21, 11, name.toUpperCase(), { bg: family === "urban" ? "#1d3b6e" : "#3f5a2f" });
  }
  B.rural = family === "green" || family === "wild";

  // People and lamps in the plaza.
  if (!small && !B.indoor && !look.vis.has("never-built")) {
    if (!B.rural) for (const [x, z] of [[-9, 8], [9, 8], [-19, 2], [19, 2]]) B.lamp(x, z);
    const R = B.R;
    B.person(-4 + R() * 2, 6 + R() * 2, [122, 59, 59]);
    B.person(5 + R() * 3, 3 + R() * 3, [59, 90, 122], 1.05);
    if (R() < 0.6) B.person(-12, 0, [90, 90, 59], 0.95);
    if (!B.rural) eraProps(B);
  }
  reality(B);

  // The ground: metre-wide colours where the place says so, grass elsewhere.
  if (!B.flood) groundTiles(B, groundAt, small);
  else floodPlane(B);
  if (!small && !B.indoor) hills(B, character.kind === "moor" ? 2.2 : character.kind === "forest" ? 1.4 : 1);
  // Underground there is no weather.
  if (B.indoor) weather = { kind: "clear", clouds: 0 };
  // Snow lies on the ground and the roofs.
  if (weather.kind === "snow") {
    for (const p of [...B.ground, ...B.polys]) {
      if (p.mat !== "grass" && p.mat !== "paving" && p.mat !== "roof") continue;
      const t = p.mat === "paving" ? 0.55 : 0.75;
      if (p.base) p.base = blend(p.base, [236, 240, 246], t);
      p.rgb = blend(p.rgb, [220, 226, 234], t);
    }
  }

  // The rifts forward, hidden about the outskirts (in the well, in its ring).
  if (!small && forward) {
    const taken = [...at.back, ...at.doors].map((p) => ({ x: p.x, z: p.z, r: 8 }))
      .concat(B.anim.figures.map((f) => ({ x: f.x, z: f.z, r: 2.5 })), B.anim.lamps.map(([x, , z]) => ({ x, z, r: 2.5 })),
        B.anim.unobserved.map((u) => ({ x: u.x, z: u.z, r: 2.5 })), B.fountain ? [{ x: B.fountain[0], z: B.fountain[2], r: 4 }] : []);
    const hid = hideRifts({ colliders: B.colliders, bounds: { half: B.half || HALF } }, B.nooks || [], forward, look.seed, taken);
    if (hid) at.rifts = hid;
  }

  // The portals.
  const portals = [];
  let ri = 0, bi = 0;
  for (const r of rifts) {
    const place = r.back ? at.back[bi++] : at.rifts[ri++];
    portals.push(portal(B, {
      kind: "rift", command: r.command, mode: r.mode, back: !!r.back, ask: !!r.ask, peek: r.peek, sealed: !!r.sealed,
      title: `${r.icon} ${r.label}`, sub: r.sealed ? "not yet learned" : r.cost ? String(r.cost) : r.back ? "back" : "",
    }, place, portals.length));
  }
  doors.forEach((d, k) => {
    portals.push(portal(B, {
      kind: "door", command: "travel " + d.to, to: d.to, mode: d.mode,
      peek: `${d.mode} to ${d.name}`, title: `→ ${d.name}`, sub: `${d.mode} · ${d.cost}`,
    }, at.doors[k], portals.length));
  });

  // The artefact the expedition sent you for, when it lies here: hidden about
  // the place as the rifts are (in the same spot each time; in the well, by
  // the wall), on a plinth, glinting.
  let found = null;
  const here = sess.ArtefactHere;
  if (here) {
    const taken = portals.map((p) => ({ x: p.x, z: p.z, r: 5 })).concat(B.anim.figures.map((f) => ({ x: f.x, z: f.z, r: 2.5 })));
    const spot = small ? [{ x: 1.4, z: 0.6, yaw: 0 }]
      : hideRifts({ colliders: B.colliders, bounds: { half: B.half || HALF } }, B.nooks || [], 1, here.Seed >>> 0, taken);
    if (spot) {
      const [{ x, z }] = spot, yaw = ((here.Seed >>> 8) % 360) * (TAU / 360);
      B.on(x, z, () => B.model(artefactModel(here.Kind), x, z, yaw));
      B.post(x, z, 0.3);
      const glint = B.sprite([x, 1.05, z], sparkle, 40);
      found = { x, z, name: here.Name, kind: here.Kind, glint };
    }
  }

  // The shard of the next move's rift, when it lies here: hidden the same
  // way, a crystal in its rift's colour hanging over the ground.
  let shard = null;
  if (sess.Shard && sess.Shard.Here) {
    const taken = portals.map((p) => ({ x: p.x, z: p.z, r: 5 })).concat(found ? [{ x: found.x, z: found.z, r: 6 }] : []);
    const spot = small ? [{ x: -1.4, z: 0.6, yaw: 0 }]
      : hideRifts({ colliders: B.colliders, bounds: { half: B.half || HALF } }, B.nooks || [], 1, sess.Shard.Seed >>> 0, taken);
    if (spot) {
      const [{ x, z }] = spot;
      const rgb = modeStyle(sess.Shard.Mode).rgb.split(",").map(Number);
      B.on(x, z, () => B.model(shardModel(rgb, sess.Shard.Seed >>> 0), x, z, ((sess.Shard.Seed >>> 4) % 360) * (TAU / 360)));
      const glint = B.sprite([x, 1.4, z], sparkle, 40);
      shard = { x, z, mode: sess.Shard.Mode, glint };
    }
  }

  // Another you, when one stands here: in a coat the colour of a rift's
  // light, facing the way you came, a faint glow about them.
  let self = null;
  if (sess.Self) {
    const taken = portals.map((p) => ({ x: p.x, z: p.z, r: 5 })).concat([found, shard].filter(Boolean).map((o) => ({ x: o.x, z: o.z, r: 6 })));
    const spot = small ? [{ x: 0, z: 1.6, yaw: 0 }]
      : hideRifts({ colliders: B.colliders, bounds: { half: B.half || HALF } }, B.nooks || [], 1, sess.Self.Seed >>> 0, taken);
    if (spot) {
      const [{ x, z }] = spot;
      const look = personLook([70, 190, 200], (sess.Self.Seed >>> 0) / 4294967296);
      look.skin = [224, 185, 148]; look.hair = [60, 44, 34];
      B.on(x, z, () => B.model(posed(personModel(look, 1)), x, z, Math.atan2(-x, -14 - z)));
      B.post(x, z, 0.35);
      B.label(x, 2.3, z, sess.Self.Spoken ? "you" : "you?", { size: 0.3, bg: "rgba(70,190,200,0.85)", fg: "#0b0f17", range: 25 });
      self = { x, z, spoken: !!sess.Self.Spoken };
    }
  }

  // The lie of the land: none below ground, in the well or under a flood.
  const landKind = look.vis.has("never-built") || look.era === "prehistory" ? "forest" : look.era === "far-future" ? "town" : character.kind;
  for (const p of B.ground) if (p.mat === "water") { // a pond lies level
    let x = 0, z = 0;
    for (const q of p.pts) { x += q[0]; z += q[2]; }
    x /= p.pts.length; z /= p.pts.length;
    const r = Math.max(...p.pts.map((q) => Math.hypot(q[0] - x, q[2] - z)));
    if (r < 20) B.flats.push({ x, z, r: r + 3.5 }); // more than a cell of the land's grid round it
  }
  const heightAt = !small && !B.indoor && !B.flood ? terrain(B, landKind, B.half || HALF) : null;

  const world = {
    look,
    polys: B.polys,
    ground: B.ground,
    sprites: B.sprites,
    colliders: B.colliders,
    portals,
    anim: { ...B.anim, fountain: B.fountain, dog: !!B.dog, flood: !!B.flood },
    ...lighting(B, sunNow, hour, small, weather, character.kind),
    weather,
    // What kind of place this is (kinds.js), how far it lies from home, and
    // whether it is below ground (no sky, no weather, no birds).
    kind: character.kind,
    remote: character.remote,
    indoor: !!B.indoor,
    // The height of the water that mirrors what stands over it: the flood,
    // or a pond or river at ground level; null where there is none.
    waterY: B.flood ? 0.45 : [...B.ground, ...B.polys].some((p) => p.mat === "water") ? 0.02 : null,
    // In another mathematics space bends (warp.js), and the renderer cuts
    // surfaces small enough to bend with it.
    warped: !!(look.strength && look.strength.math),
    bounds: small ? { r: 2.9 } : { half: B.half || HALF },
    eye: look.observer === "child" ? 1.05 : 1.65,
    // The height of the ground at (x, z).
    heightAt: heightAt || (() => 0),
    // What is underfoot at (x, z), for the sound of a step: "water", "stone"
    // (below ground, or down the well), "paving", "leaves" (a forest
    // floor), "mud" (a marsh) or "grass".
    surfaceAt: surfaceFor(B, groundAt, small, character.kind),
    // How the place sounds round a sound made in it (ambience.js): out in
    // the open, between buildings, or the echo of somewhere enclosed.
    space: small ? "well" : B.indoor ? character.kind : family === "urban" ? "street" : "open",
    // The artefact lying here, still to find ({ x, z, name, kind }), or null.
    artefact: found,
    // The shard of the next move to learn, when it lies here ({ x, z, mode }).
    shard,
    // Another you, when one stands here ({ x, z, spoken }).
    self,
  };
  if (heightAt) drape(world, heightAt);
  for (const p of portals) if (p.y === undefined) p.y = 0;
  return world;
}

// surfaceFor is what lies underfoot anywhere in a place built as B, whose
// ground groundAt colours (null for grass, the glass colour for water).
function surfaceFor(B, groundAt, small, kind) {
  const water = B.water, glass = B.P.glass;
  return (x, z) => {
    if (B.flood) return "water";
    if (small || B.indoor) return "stone";
    if (water && Math.hypot(x - water.x, z - water.z) < water.r) return "water";
    const c = groundAt ? groundAt(x, z) : null;
    if (c) return c === glass ? "water" : "paving";
    return kind === "forest" ? "leaves" : kind === "marsh" ? "mud" : "grass";
  };
}

// sparkle is an artefact's glint: motes of light turning about it, so it
// catches the eye from across the place.
function sparkle(c, x, y, sc) {
  const t = performance.now() / 1000;
  c.save();
  c.globalCompositeOperation = "lighter";
  const halo = c.createRadialGradient(x, y, 0, x, y, 0.55 * sc);
  halo.addColorStop(0, `rgba(255,232,160,${0.35 + 0.15 * Math.sin(t * 3)})`);
  halo.addColorStop(1, "rgba(255,232,160,0)");
  c.fillStyle = halo;
  c.beginPath(); c.arc(x, y, 0.55 * sc, 0, TAU); c.fill();
  for (let i = 0; i < 6; i++) {
    const a = t * 1.3 + i * (TAU / 6), r = (0.35 + 0.1 * Math.sin(t * 2 + i)) * sc;
    const px = x + Math.cos(a) * r, py = y - Math.sin(t * 1.7 + i) * 0.25 * sc - 0.2 * sc;
    const s = Math.max(1.2, 0.035 * sc) * (0.6 + 0.4 * Math.sin(t * 5 + i * 2));
    c.fillStyle = "rgba(255,236,170,0.9)";
    c.beginPath(); c.arc(px, py, s, 0, TAU); c.fill();
  }
  c.restore();
}

// weatherFor is the weather in a reality, seeded from it (not the place) so
// it is the same in every place in it, and each time you come back: fair in
// home reality, and otherwise mostly fair or cloudy, sometimes rain or mist; snow instead of rain in winter. The era
// and the reality's history weigh in: coal smoke hangs in the 1800s, war
// ruins sit under rain, the far future is clear. clouds is how much of the
// sky they cover (0 to 1).
const CLOUDS = { clear: 0.25, cloudy: 0.65, rain: 0.95, mist: 0.8, snow: 0.9 };
export function weatherFor(look, dayOfYear, timed) {
  const v = (k) => look.vis.has(k);
  if (!look.vis.size && !timed) return { kind: "clear", clouds: 0.25 };
  if (look.era === "far-future") return { kind: "clear", clouds: 0.1 };
  // The same weather everywhere in one reality, as you walk from place to place.
  const r = ((look.realitySeed ?? look.seed) % 1000) / 1000;
  let kind = r < 0.35 ? "clear" : r < 0.65 ? "cloudy" : r < 0.85 ? "rain" : "mist";
  if (look.era === "gaslight" || look.era === "candlelight") kind = r < 0.5 ? "mist" : kind;
  if (v("war-ruins")) kind = r < 0.5 ? "rain" : "mist";
  if (v("electric-air") || (look.strength && look.strength.consensus >= 2)) kind = kind === "clear" ? "cloudy" : kind;
  const winter = dayOfYear < 60 || dayOfYear > 334;
  if (winter && kind === "rain") kind = "snow";
  const clouds = CLOUDS[kind];
  return { kind, clouds };
}

// lighting is the light a world is seen in: the sky, the fog (the era's haze,
// in the sky's colour at the horizon), and for the GPU the sun (or at night
// the moon) to light and cast shadows by, with lamps lit as it gets dark.
function lighting(B, sunNow, hour, small, weather, kind) {
  if (B.indoor) { // Below ground: lantern light, dark stone, no sky.
    const cave = kind === "cavern";
    return {
      sky: { top: "rgb(12,10,10)", bottom: "rgb(26,22,20)", bodies: [], stars: 0, clouds: 0 },
      fog: { rgb: cave ? [14, 16, 22] : [22, 18, 15], near: 6, far: cave ? 44 : 38 },
      hour,
      sun: [0.2, 1, 0.1],
      light: { day: 0, dusk: 0, sunCol: [0.03, 0.03, 0.035], ambient: cave ? [0.13, 0.14, 0.18] : [0.2, 0.18, 0.17], lamps: 1 },
    };
  }
  const day = DAY, dusk = sunNow.dusk;
  // The afterglow lights the world a while after the sun has gone.
  const glow = Math.max(day, dusk * 0.6);
  const s = sky(B, { day, dusk, sun: sunNow.dir });
  s.clouds = weather.clouds;
  // Rain and snow dull the sky; mist closes in.
  if (weather.kind === "rain" || weather.kind === "snow" || weather.kind === "mist") {
    const grey = weather.kind === "snow" ? [200, 205, 212] : [120, 126, 134];
    const css = (c) => `rgb(${c.map((x) => Math.round(x)).join(",")})`;
    const dull = (c, t) => css(blend(c.match(/\d+/g).map(Number), scale(grey, Math.max(0.15, day)), t));
    s.top = dull(s.top, 0.6);
    s.bottom = dull(s.bottom, 0.5);
  }
  let [near, far] = small ? [6, 30] : HAZE[B.L.era] || HAZE.present;
  // A forest closes in, dark under its trees; a moor or marsh is hazy.
  if (kind === "forest") { near *= 0.4; far *= 0.55; }
  if (kind === "moor" || kind === "marsh") { near *= 0.7; far *= 0.8; }
  if (weather.kind === "mist") { near *= 0.35; far *= 0.5; }
  if (weather.kind === "rain" || weather.kind === "snow") { near *= 0.7; far *= 0.75; }
  const fogRgb = B.v("war-ruins") ? hexRgb("#8a7a6a") : s.bottom.match(/\d+/g).map(Number);
  // Shadows come from the sun by day and the moon by night, never from
  // below the horizon nor so low they stretch for ever.
  const caster = sunNow.dir[1] > 0.17 ? sunNow.dir : norm([sunNow.dir[0], 0.17, sunNow.dir[2]]);
  const moon = norm([-sunNow.dir[0], Math.max(0.35, -sunNow.dir[1]), -sunNow.dir[2]]);
  const sunCol = blend([0.62, 0.6, 0.55], [0.75, 0.48, 0.3], dusk * 0.8);
  return {
    sky: s,
    fog: { rgb: fogRgb, near, far },
    hour,
    sun: day > 0.05 ? caster : moon,
    light: {
      day,
      dusk,
      // Under cloud the sun is softer, the shadows fainter.
      sunCol: day > 0.05 ? sunCol.map((c) => c * Math.max(0.15, day) * (1 - 0.55 * Math.max(0, weather.clouds - 0.3))) : [0.12, 0.14, 0.2],
      ambient: blend(blend([0.12, 0.14, 0.22], [0.62, 0.48, 0.42], dusk * 0.6), [0.55, 0.58, 0.64], glow === day ? day : glow * 0.85).map((c) => c * (kind === "forest" ? 0.72 : 1)),
      lamps: Math.max(0, 1 - day * 1.6),
    },
  };
}

// groundTiles lays the ground in tiles, so fog shades it by distance.
function groundTiles(B, groundAt, small) {
  const P = B.P, R = rng(B.L.seed ^ 0x9e3779b9);
  const half = B.half || HALF, span = small ? 4 : B.indoor ? half : half + 4, step = small ? 1 : 3;
  for (let x = -span; x < span; x += step) {
    for (let z = -span; z < span; z += step) {
      let c = groundAt(x + step / 2, z + step / 2);
      const mat = !c ? "grass" : c === P.glass ? "water" : "paving";
      if (!c) c = scale(P.ground, 0.975 + R() * 0.05);
      B.ground.push({ pts: [[x, 0, z], [x + step, 0, z], [x + step, 0, z + step], [x, 0, z + step]], rgb: lit(c, [0, 1, 0]), base: c, mat });
    }
  }
  if (small || B.indoor) return;
  // Beyond the tiles, wide fields out to the horizon.
  const far = 160, g = lit(scale(P.ground, 0.95), [0, 1, 0]);
  for (const [x0, z0, x1, z1] of [[-far, -far, far, -span], [-far, span, far, far], [-far, -span, -span, span], [span, -span, far, span]]) {
    B.ground.push({ pts: [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]], rgb: g, base: scale(P.ground, 0.95), mat: "grass" });
  }
}

// floodPlane puts everything under knee-deep water. The surface near you is
// in tiles sorted with everything else, so it covers what stands in it up
// to the knee; further out it lies over the ground.
function floodPlane(B) {
  const far = 160, span = HALF + 4, step = 3, y = 0.45;
  B.ground.push({ pts: [[-far, 0, -far], [far, 0, -far], [far, 0, far], [-far, 0, far]], rgb: [30, 62, 84] });
  for (const [x0, z0, x1, z1] of [[-far, -far, far, -span], [-far, span, far, far], [-far, -span, -span, span], [span, -span, far, span]]) {
    B.ground.push({ pts: [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], rgb: [60, 110, 150] });
  }
  for (let x = -span; x < span; x += step) {
    for (let z = -span; z < span; z += step) {
      const ripple = ((x * 7 + z * 13) & 7) / 7;
      B.polys.push({ pts: [[x, y, z], [x + step, y, z], [x + step, y, z + step], [x, y, z + step]], rgb: blend([60, 110, 150], [78, 130, 168], ripple), alpha: 0.78, water: true, mat: "water" });
    }
  }
}

// hills are the same hills, in every era, all round the horizon.
function hills(B, tall = 1) {
  const n = 28, r = tall > 1.5 ? 120 : 150;
  const c = lit(B.P.hills, [0, 0.7, -0.7]);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
    const h0 = (14 + Math.sin(i * 1.7) * 6 + Math.sin(i * 0.6) * 5) * tall, h1 = (14 + Math.sin((i + 1) * 1.7) * 6 + Math.sin((i + 1) * 0.6) * 5) * tall;
    B.polys.push({ pts: [[Math.cos(a0) * r, 0, Math.sin(a0) * r], [Math.cos(a1) * r, 0, Math.sin(a1) * r], [Math.cos(a1) * r, h1, Math.sin(a1) * r], [Math.cos(a0) * r, h0, Math.sin(a0) * r]], rgb: c, base: B.P.hills, depthBias: 400, horizon: true });
  }
}

// guide is the next step towards the session's goal (sess.Goal: the
// objective's waypoint, or home once it is reached), as one of the world's
// portals: the rift for the first reality axis that differs (most exotic
// first, as the map's hint), else the first gate on the way to the goal's
// place. It returns { portal, text, value? } (value: the observer or time an
// observe or time rift needs), { here: true } when you are already there, or
// null with no goal or no way on from here.
export function guide(sess, graph, portals) {
  const goal = sess && sess.Goal;
  if (!goal) return null;
  const t = requiredTransition(sess, goal);
  if (t) {
    if (t.mode === "observer" || t.mode === "time") {
      const portal = portals.find((p) => p.kind === "rift" && p.mode === t.mode && !p.back);
      const value = t.mode === "observer" ? goal.Observer : goal.Time;
      return portal ? { portal, value, text: `${t.icon} ${t.mode === "observer" ? "observe " + value : "time " + value}` } : null;
    }
    const command = t.back ? t.backCommand : t.command.replace(/ ×\d+$/, "");
    const portal = portals.find((p) => p.command === command);
    return portal ? { portal, text: `${t.back ? "↩" : t.icon} ${t.command}` } : null;
  }
  // The right reality: now the right place, by ordinary travel.
  const nodes = new Map(((graph && graph.Nodes) || []).map((n) => [n.ID, n]));
  const isGoal = (id) => placeName((nodes.get(id) || {}).Name) === goal.Location;
  if (isGoal(sess.Location)) return { here: true };
  const edges = ((graph && graph.Edges) || []).filter((e) => isPhysical(e.Mode));
  const first = new Map([[sess.Location, null]]);
  const queue = [sess.Location];
  while (queue.length) {
    const at = queue.shift();
    for (const e of edges) {
      if (e.From !== at || first.has(e.To)) continue;
      first.set(e.To, first.get(at) || e.To);
      if (isGoal(e.To)) {
        const hop = first.get(e.To);
        const portal = portals.find((p) => p.kind === "door" && p.to === hop);
        return portal ? { portal, text: `→ ${goal.Location}` } : null;
      }
      queue.push(e.To);
    }
  }
  return null;
}

// crossed reports whether a step from `from` to `to` ({x, z}) passes through
// portal p's opening: across the plane it stands in, within its width (and
// a little more, so a walk through near a post still counts). A fast step,
// or one through the edge of a wide ring, never comes near the middle.
export function crossed(p, from, to, margin = 0.25) {
  const nx = Math.sin(p.yaw), nz = Math.cos(p.yaw); // the way it faces
  const ax = Math.cos(p.yaw), az = -Math.sin(p.yaw); // along it
  const s0 = (from.x - p.x) * nx + (from.z - p.z) * nz, s1 = (to.x - p.x) * nx + (to.z - p.z) * nz;
  if ((s0 > 0) === (s1 > 0) || s0 === s1) return false;
  const t = s0 / (s0 - s1);
  const x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t;
  return Math.abs((x - p.x) * ax + (z - p.z) * az) <= p.w + margin;
}

// spawnFor is where you stand on arriving: by the gate that leads back where
// you came from (so you seem to have walked through it), else south of the
// plaza looking north at the place.
export function spawnFor(world, from) {
  const back = from && world.portals.find((p) => p.kind === "door" && p.to === from);
  if (back) {
    const ix = Math.sin(back.yaw), iz = Math.cos(back.yaw);
    return { x: back.x + ix * 3, z: back.z + iz * 3, yaw: back.yaw };
  }
  if (world.bounds.r) return { x: 0, z: -0.4, yaw: 0 };
  return { x: 0, z: -14, yaw: 0 };
}
