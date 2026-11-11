// Onto Reality Map — the walkable world: the place you are in, in 3D, as its
// reality has changed it. You walk about and look around; the ways on stand
// round the plaza as gates and the reality moves hang in it as rifts, and
// walking into one makes its move. A gate takes you to the next place, where
// you arrive by the gate back; a rift changes the reality around you where
// you stand.
//
// build.js turns the state into the world, engine.js draws it; this module is
// the view: the player, the controls, the moving parts of each reality (look.js
// visuals that need a clock, or the player), the observer's way of seeing
// (seeing.js), and the transitions. Its markup is the #world-view block in
// index.html and its styles are world.css.
//
// Controls: W A S D or the arrow keys to walk (shift to hurry), drag to look,
// click a rift or gate to walk into it, or click the ground to walk there. On
// a phone, drag to look and use the pad, or tap.

import { effectSpec, modeStyle, sessionMoved } from "../logic.js";
import { run, runMove, state } from "../api.js";
import { observerChips, typingFirst } from "../ui.js";
import { findView, isActive, on, registerView } from "../views.js";
import { SEEING, seePixels } from "../seeing.js";
import { blockedAt, buildWorld, crossed, findPath, guide, hexRgb, spawnFor } from "./build.js";
import { personLook } from "./models.js";
import { camera, drawSprites, pickables, pointInPolygon, project, render, toCamera } from "./engine.js";
import { createRenderer } from "./gl.js";
import { warpParams, warpPoint } from "./warp.js";
import { createAmbience } from "./ambience.js";
import { bodyFor, hover } from "./bodies.js";

const sound = createAmbience();

const root = document.getElementById("world-view");
const canvas = document.getElementById("world-canvas");
const ctx = canvas ? canvas.getContext("2d") : null;
const titleEl = document.getElementById("world-title");
const cameraEl = document.getElementById("world-camera");
const cameraCount = document.getElementById("world-camera-count");
const peekEl = document.getElementById("world-peek");
const askEl = document.getElementById("world-ask");
const padEl = document.getElementById("world-pad");

const TAU = Math.PI * 2;
const FOV = 1.15;
const RADIUS = 0.35;
const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

let world = null;
const player = { x: 0, z: -14, yaw: 0, pitch: 0.05, bob: 0 };
let placed = false;
let armed = false;      // portals only trigger once you have stepped clear of them
let pending = false;    // a move is on its way to the server
let through = null;     // the portal being walked through, to come out beyond it
let target = null;      // where a click asked to walk to: { x, z, portal?, via: [{x, z}] }
let effect = null;      // the transition playing: { kind, rgb, start, duration }
let notice = null;      // a short message over the view: { text, until }
let way = null;         // the next step towards the game's goal (build.guide)
let party = null;       // a celebration playing: { start, big, bits }
let hits = [];          // tagged screen polygons from the last frame, for picking
let raf = 0, last = 0, active = false;
const keys = new Set();
const pad = new Set();
const live = {};        // the moving parts of the current world

// ?weather=rain (or clear, cloudy, mist, snow) pins the weather, for
// screenshots and tests.
const pinnedWeather = (() => { try { return new URLSearchParams(location.search).get("weather"); } catch { return null; } })();

// ── Building a world from each state ─────────────────────────────────────────

on("state", ({ state: s, prev, mode }) => {
  if (!s || !s.session) return;
  const sess = s.session;
  const travelledFrom = prev && !mode && prev.Location !== sess.Location ? prev.Location : null;
  const wasSmall = world && !!world.bounds.r;
  world = buildWorld(sess, s.graph, { weather: pinnedWeather });
  previewCache = new Map();
  addLife(world);
  sound.set(world);
  if (!placed || travelledFrom || wasSmall !== !!world.bounds.r) {
    const at = spawnFor(world, travelledFrom);
    player.x = at.x; player.z = at.z; player.yaw = at.yaw; player.pitch = 0.05;
    placed = true;
  } else if (through && mode) {
    // Through the rift: you come out the far side of it, in the new reality,
    // carried on the way you were going (even walking backwards).
    const far = world.bounds.r ? 0.9 : 2.2;
    const [dx, dz] = through.dir;
    moveTo(through.x + dx * far, through.z + dz * far);
  }
  through = null;
  armed = false;
  pending = false;
  target = null;
  if (titleEl) titleEl.textContent = (sess.ShortOntoAddress || "").replace(/^onto:\/\//, "");
  way = guide(sess, s.graph, world.portals);
  if (sess.Collapse) serverOffset = sess.Collapse.Now - Date.now();
  celebrate(prev, sess);
  showCamera(sess);
  if (mode) startEffect(effectSpec(mode).kind, modeStyle(mode).rgb, effectSpec(mode).duration);
  else if (travelledFrom) startEffect("travel", "110,168,255", 700);
  resize();
});

on("reset", () => { placed = false; });

// addLife adds the parts of a reality that move: drifting leaves, music,
// sparks, water climbing walls, the repeating passer-by, a fountain's spray,
// the dog that knows your name.
function addLife(w) {
  const v = (k) => w.look.vis.has(k);
  for (const k of Object.keys(live)) delete live[k];
  const add = (pos, draw, range = 50) => { const s = { pos, draw, range }; w.sprites.push(s); return s; };
  const night = w.light && w.light.day < 0.3;
  const wet = w.weather && (w.weather.kind === "rain" || w.weather.kind === "snow");
  const outdoors = !w.bounds.r && !w.indoor;
  // People out walking, dressed for the era; fewer at night or in the wet,
  // none where the place was abandoned or never built.
  if (outdoors && !v("abandoned") && !v("never-built")) {
    const n = night ? 1 : wet ? 2 : w.look.era === "prehistory" ? 2 : 5;
    const cloth = ["#7a3b3b", "#3b5a7a", "#5a5a3b", "#6b4a7a", "#3b6b5a", "#8a6a3a"];
    const hat = w.look.era === "gaslight" || w.look.era === "trams";
    live.strollers = Array.from({ length: n }, (_, i) => {
      const at = strollTarget(w, i * 7.3);
      return {
        x: at[0], z: at[1], tx: at[0], tz: at[1], yaw: 0, stride: i * 1.3, speed: 0.9 + ((i * 37) % 10) / 20, seed: i * 13.7,
        look: personLook(hexRgb(cloth[i % cloth.length]), i * 0.137 + w.look.seed / 4294967296, { hat, umbrella: wet }),
        s: add([at[0], w.heightAt(at[0], at[1]), at[1]], figure(cloth[i % cloth.length], hat, wet), 45),
      };
    });
  }
  // Birds wheeling overhead by day; bats about the lamps at night.
  if (outdoors && !wet) {
    live.birds = Array.from({ length: night ? 4 : 9 }, (_, i) => ({ i, bat: night, s: add([0, 0, 0], bird(night), 120) }));
  }
  if (v("low-gravity")) { // Dropped things drift down like leaves.
    live.leaves = Array.from({ length: 24 }, (_, i) => add([0, 0, 0], leaf(i % 2 ? "#d9a441" : "#c44")));
  }
  if (v("music")) { // A song from somewhere close.
    live.notes = Array.from({ length: 6 }, (_, i) => add([0, 0, 0], note(i % 2 ? "♪" : "♫")));
  }
  if (v("electric-air")) live.spark = add([0, 0, 0], spark);
  if (v("water-uphill")) { // Silver threads climbing the walls.
    live.threads = w.anim.walls.slice(0, 4).flatMap((wall) => [0.25, 0.6, 0.85].map((f) => ({ x: wall.x0 + (wall.x1 - wall.x0) * f, z: wall.z0 - 0.1, h: wall.h, s: add([0, 0, 0], thread) })));
  }
  if (v("repeat-walker")) { // The same passer-by, again and again.
    live.walkers = [0, 1, 2].map(() => add([0, 0, 0], walker("#6b3b7a")));
    live.walkerLook = personLook(hexRgb("#6b3b7a"), 0.5);
  }
  if (w.anim.fountain) live.spray = add(w.anim.fountain, spray);
  if (w.anim.dog) live.dog = add([2.5, 0.35, -9], dog);
  if (v("slow-sound")) live.rings = [];
  if (v("sky-grid") || v("unnamed-colours")) live.sky = true;
}

// strollTarget picks somewhere in the plaza to walk to, clear of the portals
// and the buildings.
function strollTarget(w, salt) {
  for (let k = 0; k < 20; k++) {
    const r = Math.abs(Math.sin(salt * 12.9898 + k * 78.233 + performance.now() * 0.001) * 43758.5453) % 1;
    const q = Math.abs(Math.sin(salt * 93.9898 + k * 17.233 + performance.now() * 0.0013) * 24634.6345) % 1;
    const x = -20 + r * 40, z = -16 + q * 26;
    if (w.portals.some((p) => Math.hypot(p.x - x, p.z - z) < 2.4)) continue;
    if (blockedAt(w.colliders, x, z, 1)) continue;
    return [x, z];
  }
  return [0, -10];
}

// ── Sprites that move ────────────────────────────────────────────────────────

// figure is someone out walking, legs swinging, an umbrella in the wet.
function figure(colour, hat, umbrella) {
  return (c, x, y, sc) => {
    const swing = Math.sin(performance.now() / 160 + x) * 0.08 * sc;
    c.fillStyle = colour; c.fillRect(x - 0.2 * sc, y - 1.5 * sc, 0.4 * sc, 0.7 * sc);
    c.fillStyle = "#222"; c.fillRect(x - 0.15 * sc + swing, y - 0.8 * sc, 0.1 * sc, 0.8 * sc); c.fillRect(x + 0.05 * sc - swing, y - 0.8 * sc, 0.1 * sc, 0.8 * sc);
    c.fillStyle = "#e0b994"; c.beginPath(); c.arc(x, y - 1.65 * sc, 0.14 * sc, 0, TAU); c.fill();
    if (hat) { c.fillStyle = "#222"; c.fillRect(x - 0.17 * sc, y - 1.86 * sc, 0.34 * sc, 0.1 * sc); }
    if (umbrella) { c.fillStyle = "#1f2a44"; c.beginPath(); c.arc(x, y - 1.95 * sc, 0.5 * sc, Math.PI, 0); c.fill(); }
  };
}

// bird is a bird (or a bat) seen from below, wings beating.
function bird(bat) {
  return (c, x, y, sc) => {
    const flap = Math.sin(performance.now() / (bat ? 60 : 110) + x) * 0.5 + 0.5;
    const w = Math.max(3, (bat ? 0.25 : 0.45) * sc);
    c.strokeStyle = bat ? "rgba(20,16,24,0.9)" : "rgba(30,30,36,0.85)";
    c.lineWidth = Math.max(1, w * 0.12);
    c.beginPath(); c.moveTo(x - w, y - w * 0.5 * flap); c.quadraticCurveTo(x - w * 0.4, y - w * 0.2, x, y); c.quadraticCurveTo(x + w * 0.4, y - w * 0.2, x + w, y - w * 0.5 * flap); c.stroke();
  };
}

function leaf(colour) {
  return (c, x, y, sc) => { c.fillStyle = colour; c.fillRect(x - 0.1 * sc, y - 0.05 * sc, 0.2 * sc, 0.1 * sc); };
}
function note(ch) {
  return (c, x, y, sc) => { c.fillStyle = "#fff"; c.font = `${Math.max(10, 0.5 * sc)}px serif`; c.textAlign = "center"; c.fillText(ch, x, y); };
}
function spark(c, x, y, sc) {
  c.strokeStyle = "rgba(200,170,255,0.95)"; c.lineWidth = Math.max(1, 0.03 * sc); c.beginPath(); c.moveTo(x, y);
  for (let k = 1; k < 6; k++) c.lineTo(x + Math.sin(performance.now() / 40 + k * 3) * 0.3 * sc, y - k * 0.2 * sc);
  c.stroke();
}
function thread(c, x, y, sc) {
  c.strokeStyle = "rgba(220,240,255,0.85)"; c.lineWidth = Math.max(1, 0.03 * sc);
  c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 1.2 * sc); c.stroke();
}
function walker(colour) {
  return (c, x, y, sc) => {
    const swing = Math.sin(performance.now() / 140) * 0.08 * sc;
    c.fillStyle = colour; c.fillRect(x - 0.2 * sc, y - 1.5 * sc, 0.4 * sc, 0.7 * sc);
    c.fillStyle = "#222"; c.fillRect(x - 0.15 * sc + swing, y - 0.8 * sc, 0.1 * sc, 0.8 * sc); c.fillRect(x + 0.05 * sc - swing, y - 0.8 * sc, 0.1 * sc, 0.8 * sc);
    c.fillStyle = "#e0b994"; c.beginPath(); c.arc(x, y - 1.65 * sc, 0.14 * sc, 0, TAU); c.fill();
  };
}
function spray(c, x, y, sc) {
  c.strokeStyle = "rgba(200,230,255,0.75)"; c.lineWidth = Math.max(1, 0.03 * sc);
  for (let k = -3; k <= 3; k++) {
    const h = (0.9 + Math.sin(performance.now() / 200 + k) * 0.15) * sc;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + k * 0.25 * sc, y - h, x + k * 0.45 * sc, y + 1.1 * sc); c.stroke();
  }
}
// dog is the dog you don't know, always facing you, greeting you by name.
function dog(c, x, y, sc) {
  c.fillStyle = "#a0703f";
  c.fillRect(x - 0.35 * sc, y - 0.1 * sc, 0.7 * sc, 0.3 * sc);
  c.beginPath(); c.arc(x, y - 0.25 * sc, 0.2 * sc, 0, TAU); c.fill();
  c.fillStyle = "#000"; c.beginPath(); c.arc(x - 0.07 * sc, y - 0.28 * sc, 0.03 * sc, 0, TAU); c.arc(x + 0.07 * sc, y - 0.28 * sc, 0.03 * sc, 0, TAU); c.fill();
  if (Math.sin(performance.now() / 700) > 0) {
    c.fillStyle = "#fff"; c.font = `${Math.max(10, 0.22 * sc)}px system-ui`; c.textAlign = "center";
    c.fillText("Hello again!", x, y - 0.6 * sc);
  }
}

// moveLife puts the moving parts where they are at time t.
function moveLife(t) {
  if (!world) return;
  const a = world.anim;
  const dt = Math.min(0.1, live.lastT ? (t - live.lastT) / 1000 : 0);
  live.lastT = t;
  if (live.strollers) for (const p of live.strollers) { // walking somewhere, then somewhere else
    const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
    if (d < 0.3) { [p.tx, p.tz] = strollTarget(world, p.seed + t * 0.001); continue; }
    p.x += (dx / d) * p.speed * dt; p.z += (dz / d) * p.speed * dt;
    p.yaw = Math.atan2(dx, dz);
    p.stride += p.speed * dt;
    p.s.pos = [p.x, world.heightAt(p.x, p.z), p.z];
  }
  if (live.birds) for (const b of live.birds) { // a flock wheeling (bats flit about the lamps)
    const k = b.i, T = t / 1000;
    if (b.bat) {
      const l = a.lamps[k % Math.max(1, a.lamps.length)] || [0, 4, 0];
      b.s.pos = [l[0] + Math.sin(T * 2.3 + k) * 2.5, l[1] + 1.5 + Math.sin(T * 3.1 + k * 2) * 1.2, l[2] + Math.cos(T * 1.9 + k) * 2.5];
    } else {
      const ang = T * 0.12 + k * 0.18, r = 30 + (k % 3) * 2;
      b.s.pos = [Math.cos(ang) * r, 24 + Math.sin(T * 0.5 + k) * 1.5 + (k % 4), 6 + Math.sin(ang) * r];
    }
  }
  if (live.leaves) live.leaves.forEach((s, i) => {
    const p = (t / 9000 + i / live.leaves.length) % 1;
    s.pos = [((i * 37) % 40) - 20 + Math.sin(p * 12 + i) * 2, 8 * (1 - p), ((i * 53) % 30) - 12];
  });
  if (live.notes) live.notes.forEach((s, i) => {
    const p = (t / 3000 + i / live.notes.length) % 1;
    s.pos = [-8 + Math.sin(p * 9 + i) * 0.8, 1.5 + p * 4, 11];
  });
  if (live.spark && a.lamps.length) live.spark.pos = Math.sin(t / 130) > 0.6 ? a.lamps[Math.floor(t / 400) % a.lamps.length] : [0, -99, 0];
  if (live.threads) live.threads.forEach((th, i) => { const p = (t / 2500 + i * 0.13) % 1; th.s.pos = [th.x, p * th.h, th.z]; });
  if (live.walkers) live.walkers.forEach((s, i) => { const x = ((t * 0.0016 + i * 15) % 50) - 25; s.pos = [x, world.heightAt(x, 9.5), 9.5]; });
  // Windows you count give a different answer each time.
  if (world.look.vis.has("window-count")) {
    const tick = Math.floor(t / 700);
    a.windows.forEach((w, i) => { w.hidden = ((i * 2654435761 + tick * 40503) >>> 0) % 5 === 0; });
  }
  // Some things are only there while someone else is looking: look straight
  // at it and it is gone.
  for (const u of a.unobserved) {
    const dx = u.x - player.x, dz = u.z - player.z;
    const off = Math.abs(angleDiff(Math.atan2(dx, dz), player.yaw));
    for (const p of u.polys) p.hidden = off < 0.35;
  }
  // Footsteps heard a second late: rings where you walked.
  if (live.rings) live.rings = live.rings.filter((r) => t - r.t < 2600);
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

// ── The player ───────────────────────────────────────────────────────────────

function step(dt, t) {
  if (!world) return;
  // Shift hurries, and so does a walk to somewhere clicked that is still far off.
  const far = target && Math.hypot(target.x - player.x, target.z - player.z) > 5;
  const fast = keys.has("ShiftLeft") || keys.has("ShiftRight") || far;
  const speed = (fast ? 8 : 4.2) * (world.bounds.r ? 0.5 : 1) * body().speed;
  let fwd = 0, side = 0, turn = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp") || pad.has("fwd")) fwd += 1;
  if (keys.has("KeyS") || keys.has("ArrowDown") || pad.has("back")) fwd -= 1;
  if (keys.has("KeyA")) side -= 1;
  if (keys.has("KeyD")) side += 1;
  if (keys.has("ArrowLeft") || pad.has("left")) turn -= 1;
  if (keys.has("ArrowRight") || pad.has("right")) turn += 1;
  player.yaw += turn * 1.9 * dt;

  if (fwd || side) target = null;
  unstick();
  const from = { x: player.x, z: player.z };
  if (target) { // Walk toward what was clicked, turning to face it.
    // Round any portal in the way first.
    while (target.via && target.via.length > 1 && Math.hypot(target.via[0].x - player.x, target.via[0].z - player.z) < 0.6) target.via.shift();
    const goal = target.via && target.via.length ? target.via[0] : target;
    const dx = goal.x - player.x, dz = goal.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.25 && (!target.via || target.via.length <= 1)) target = null;
    else {
      const want = Math.atan2(dx, dz);
      player.yaw += angleDiff(want, player.yaw) * Math.min(1, dt * 6);
      fwd = Math.min(1, dist / 1.5 + 0.3);
    }
  }
  // A walk that has stuck (something in the way it couldn't plan round, a
  // stroller) gives up after a moment, rather than pushing for ever.
  if (target) {
    const moved = live.stuck ? Math.hypot(player.x - live.stuck.x, player.z - live.stuck.z) : 1;
    if (!live.stuck || moved > 0.3) live.stuck = { x: player.x, z: player.z, t };
    else if (t - live.stuck.t > 1500) { target = null; live.stuck = null; }
  } else live.stuck = null;
  if (fwd || side) {
    const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
    const len = Math.hypot(fwd, side) || 1;
    const mx = ((sy * fwd + cy * side) / len) * speed * dt * Math.min(1, Math.hypot(fwd, side));
    const mz = ((cy * fwd - sy * side) / len) * speed * dt * Math.min(1, Math.hypot(fwd, side));
    moveTo(player.x + mx, player.z + mz);
    const before = Math.floor(player.bob / Math.PI);
    player.bob += dt * speed * 2.2;
    if (Math.floor(player.bob / Math.PI) !== before && body().steps) sound.step(underfoot(), body().steps);
    if (live.rings && (!live.lastStep || t - live.lastStep > 420)) { live.lastStep = t; live.rings.push({ x: player.x, z: player.z, t: t + 900 }); }
  }
  checkPortals(from);
  checkArtefact();
  checkSelf();
  // A rift close by hums, louder as you near it: hunting one down by ear.
  let near = Infinity;
  for (const p of world.portals) if (p.kind === "rift" && !p.back) near = Math.min(near, Math.hypot(p.x - player.x, p.z - player.z));
  sound.rift(world.bounds.r ? 0 : Math.max(0, 1 - near / 24));
  sound.body(body().sound, keys.size > 0 || pad.size > 0 || !!target);
}

// unstick moves you out of anything solid you find yourself inside (a new
// reality can put a monolith or someone standing just where you arrived),
// to the nearest open spot: inside, every step would be blocked.
function unstick() {
  if (!blockedAt(world.colliders, player.x, player.z, RADIUS)) return;
  for (let r = 0.25; r <= 8; r += 0.25) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = player.x + Math.sin(a) * r, z = player.z + Math.cos(a) * r;
      if (!blockedAt(world.colliders, x, z, RADIUS + 0.05)) { player.x = x; player.z = z; return; }
    }
  }
}

// moveTo moves the player, sliding along walls rather than through them, and
// keeping inside the place (or, where walking straight brings you back where
// you started, round to the other side).
function moveTo(x, z) {
  // Walls, trunks, posts and people; and those out walking, who are solid
  // too (you can't walk through one; once in one, you can step out).
  const walkers = live.strollers || [];
  const blocked = (px, pz) => blockedAt(world.colliders, px, pz, RADIUS) ||
    walkers.some((p) => Math.hypot(p.x - px, p.z - pz) < 0.6 && Math.hypot(p.x - px, p.z - pz) < Math.hypot(p.x - player.x, p.z - player.z));
  if (!blocked(x, player.z)) player.x = x;
  if (!blocked(player.x, z)) player.z = z;
  const b = world.bounds;
  if (b.r) {
    const d = Math.hypot(player.x, player.z);
    if (d > b.r) { player.x *= b.r / d; player.z *= b.r / d; }
  } else if (world.look.vis.has("loop")) {
    if (player.x > b.half) player.x -= 2 * b.half;
    if (player.x < -b.half) player.x += 2 * b.half;
    player.z = Math.max(-b.half, Math.min(b.half, player.z));
  } else {
    player.x = Math.max(-b.half, Math.min(b.half, player.x));
    player.z = Math.max(-b.half, Math.min(b.half, player.z));
  }
}

// checkPortals makes a portal's move once you walk into it. After any move
// they wait until you have stepped clear of them all.
// A portal takes you when this frame's step passes through its opening
// (anywhere across its width), or when you stand right in its middle.
function checkPortals(from) {
  let nearest = Infinity, hit = null;
  // On a walk to a portal, only that one takes you.
  const candidates = target && target.portal ? [target.portal] : world.portals;
  for (const p of candidates) {
    if (riftClosed(p)) continue;
    const d = Math.hypot(p.x - player.x, p.z - player.z);
    if (d < nearest) { nearest = d; hit = p; }
  }
  const reach = world.bounds.r ? 0.45 : 0.85;
  if (!armed) { if (nearest > reach + 0.9) armed = true; return; }
  if (pending) return;
  // (Not a wrap round a looping reality, which jumps you across the place.)
  const step = from ? Math.hypot(player.x - from.x, player.z - from.z) : 0;
  const passed = step > 0 && step < 5 && candidates.find((p) => !riftClosed(p) && crossed(p, from, player));
  if (passed) enter(passed);
  else if (nearest < reach) enter(hit);
}

// checkArtefact takes the artefact lying here when you reach it (and it
// chimes, louder as you near it, so it can be found by ear).
let taking = false;
function checkArtefact() {
  // The nearer of the artefact and the shard lying here.
  const a = [world.artefact, world.shard].filter(Boolean)
    .sort((p, q) => Math.hypot(p.x - player.x, p.z - player.z) - Math.hypot(q.x - player.x, q.z - player.z))[0];
  if (!a) { sound.artefact(0); return; }
  const d = Math.hypot(a.x - player.x, a.z - player.z);
  sound.artefact(Math.max(0, 1 - d / 30));
  if (d > 1.3 || taking || pending) return;
  taking = true;
  runMove(a === world.shard ? "take shard" : "take artefact").catch((err) => console.warn("Taking the artefact didn't reach the server:", err)).finally(() => { taking = false; });
}

// checkSelf talks to the other you here when you walk up to them, once.
let talking = false;
function checkSelf() {
  const o = world.self;
  if (!o || o.spoken || talking || pending || Math.hypot(o.x - player.x, o.z - player.z) > 1.8) return;
  talking = true;
  o.spoken = true;
  run("talk").then(() => { speech = { text: (state && state.response) || "", until: performance.now() + 12000 }; })
    .catch((err) => console.warn("The talk didn't reach the server:", err)).finally(() => { talking = false; });
}
// What another you said, shown along the bottom for a while.
let speech = null;

async function enter(portal) {
  armed = false;
  target = null;
  if (portal.ask && !portal.sealed) { ask(portal); return; }
  await go(portal.command, portal);
}

async function go(command, portal) {
  pending = true;
  // The way you went in: from where you stand to the portal's middle (or the
  // way you face, if you are right in it).
  if (portal) {
    let dx = portal.x - player.x, dz = portal.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) { dx = Math.sin(player.yaw); dz = Math.cos(player.yaw); } else { dx /= d; dz /= d; }
    through = { x: portal.x, z: portal.z, dir: [dx, dz] };
  } else through = null;
  const before = state && state.session;
  try {
    await runMove(command);
  } catch (err) {
    // Lost on its way (the network, the server): not stuck waiting for ever.
    console.warn("The move didn't reach the server:", err);
  }
  if (!sessionMoved(before, state && state.session)) {
    // Refused (energy, or no way through): step back out of it.
    pending = false;
    if (portal) {
      player.x -= Math.sin(player.yaw) * 1.6;
      player.z -= Math.cos(player.yaw) * 1.6;
    }
    const msg = (state && state.response) || "That way is closed.";
    say(msg.split("\n").find((l) => l.trim()) || msg);
  }
}

// ask swaps the hint for a small form when a rift needs a value: who to
// see as, or when to go.
function ask(portal) {
  if (!askEl) return;
  const observer = portal.mode === "observer";
  const suggested = way && way.portal === portal ? way.value : null;
  const current = state && state.session ? state.session.Observer : "Human";
  askEl.innerHTML = observer
    ? '<div class="world-ask-row"><input name="v" placeholder="or type any observer" autocomplete="off"><button type="submit">observe 👁</button><button type="button" data-cancel>✕</button></div>' + observerChips(current, suggested)
    : '<div class="world-ask-row"><input name="v" type="datetime-local" step="1" required><button type="submit">go ⏱</button><button type="button" data-cancel>✕</button></div>';
  askEl.hidden = false;
  const input = askEl.querySelector("input");
  // Following the beacon: offer the value the goal needs.
  if (suggested && !observer) input.value = suggested.replace(/Z$/, "").slice(0, 19);
  if (typingFirst()) input.focus();
  askEl.querySelectorAll("[data-observer]").forEach((b) => {
    b.onclick = () => { askEl.hidden = true; go("observe " + b.dataset.observer, portal); };
  });
  askEl.onsubmit = (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    askEl.hidden = true;
    if (observer) { go("observe " + v, portal); return; }
    const d = new Date(v);
    if (!isNaN(d.getTime())) go("time " + d.toISOString().replace(/\.\d{3}Z$/, "Z"), portal);
  };
  askEl.querySelector("[data-cancel]").onclick = () => { askEl.hidden = true; canvas.focus(); };
}

function say(text) { notice = { text, until: performance.now() + 3200 }; }

// ── Drawing a frame ──────────────────────────────────────────────────────────

const scratches = new Map();
function scratch(w, h) {
  const key = w + "x" + h;
  if (!scratches.has(key)) { const c = document.createElement("canvas"); c.width = w; c.height = h; scratches.set(key, c); }
  return scratches.get(key);
}

function frame(t) {
  raf = 0;
  if (!active || !ctx) return;
  // Shown before the first state has come (it is the default view): keep the
  // loop going until there is a world to draw.
  if (!world) { raf = requestAnimationFrame(frame); return; }
  const dt = Math.min(0.1, last ? (t - last) / 1000 : 0);
  if (last) govern(t - last);
  last = t;
  // Whatever goes wrong in one frame, the next one comes: an error must
  // never stop the view (it would freeze, deaf to every key and drag).
  try {
    const t0 = performance.now();
    step(dt, t);
    const t1 = performance.now();
    moveLife(t);
    const t2 = performance.now();
    draw(t);
    slowFrame(t1 - t0, t2 - t1, performance.now() - t2);
  } catch (err) {
    failed(err);
  }
  raf = requestAnimationFrame(frame);
}

// slowFrame says, now and then, when a frame took over a second and which
// part of it did, so a stall on a phone can be told apart from a freeze and
// reported.
let slowSaid = -Infinity;
function slowFrame(stepMs, lifeMs, drawMs) {
  const total = stepMs + lifeMs + drawMs;
  if (total < 1000 || performance.now() - slowSaid < 20000) return;
  slowSaid = performance.now();
  const part = drawMs >= stepMs && drawMs >= lifeMs ? "drawing" : stepMs >= lifeMs ? "walking" : "the life about";
  const msg = `A slow frame: ${Math.round(total)} ms, mostly ${part} (${gl3d ? gl3d.kind || "webgl" : "canvas"}, quality ${quality}).`;
  console.warn(msg);
  say(msg);
}

// lost recovers from the GPU dropping the view's drawing (phones do, short of
// memory): a fresh plain WebGL renderer takes over at the next frame, rather
// than the canvas renderer, which is far too slow for a whole place on a
// phone. If plain WebGL is lost again soon, the canvas it is.
let lostAt = -Infinity;
function lost(g) {
  g.canvas.remove();
  if (g.dispose) try { g.dispose(); } catch { /* gone already */ }
  const again = performance.now() - lostAt < 30000;
  lostAt = performance.now();
  gl3d = again && g.kind !== "three" ? null : glOn(createRenderer);
  if (gl3d && quality < QUALITY.length - 1) quality++;
  const msg = `The GPU dropped the 3D view (${g.kind || "webgl"}); ${gl3d ? "drawing it again with plain WebGL" : "drawing on the canvas"}, at lower quality.`;
  console.warn(msg);
  say(msg);
}

// failed reports a frame that went wrong, once, in the console and over the
// view. If it was the GPU's drawing, the canvas renderer takes over.
let reported = false;
function failed(err) {
  if (gl3d && drawingOnGPU) {
    const was = gl3d;
    was.canvas.remove();
    if (was.dispose) try { was.dispose(); } catch { /* already gone */ }
    // three.js failing falls back to plain WebGL; WebGL failing, to the canvas.
    gl3d = was.kind === "three" ? glOn(createRenderer) : null;
    console.error(`The 3D view's ${was.kind || "WebGL"} drawing failed; drawing ${gl3d ? "with plain WebGL" : "on the canvas"} instead.`, err);
    say(`${was.kind === "three" ? "three.js" : "WebGL"} failed (${err && err.message}); switched to the ${gl3d ? "plain WebGL" : "simple"} renderer.`);
    return;
  }
  if (reported) return;
  reported = true;
  console.error("The 3D view hit an error:", err);
  say(`Something went wrong drawing this view: ${err && err.message}`);
}

function draw(t) {
  const W = canvas.width, H = canvas.height;
  const v = (k) => world.look.vis.has(k);
  const S = world.look.strength;
  const eye = eyeAt(t) + (body().fly ? 0 : Math.sin(player.bob) * 0.04);
  const cam = camera([player.x, eye, player.z], player.yaw, player.pitch, FOV, W, H);
  const opts = {};
  if (v("loop")) opts.offsets = [[0, 0], [2 * world.bounds.half, 0], [-2 * world.bounds.half, 0]];
  if (S.simulation >= 2) opts.wireFar = 34 - S.simulation * 3;
  if (v("texture-pop") && (t / 1600) % 1 < 0.45) opts.flatFar = 16;
  opts.sky = (c, cm, horizon) => skyLife(c, cm, horizon, t);
  // Bent space, round where you stand.
  const bend = warpParams(world.look, t);
  if (bend) { opts.warpParams = bend; opts.warp = (p) => warpPoint(bend, cam.pos, p); }
  ctx.save();
  if (S.consensus && Math.sin(t / 900) > 0.985 - S.consensus * 0.004) ctx.translate((Math.sin(t) * 6) | 0, 0);
  const g = renderer();
  drawingOnGPU = !!g;
  const drawn = g && g.draw(world, cam, {
    ...opts, time: t, quality: QUALITY[quality], skyGrid: v("sky-grid") && (t / 2600) % 1 < 0.18, skyWeird: v("unnamed-colours"),
    previews: (shown = g.kind === "three" ? previews(t) : []),
    actors: g.kind === "three" ? actors(t) : null,
  });
  // People out walking are figures in the three.js view; elsewhere, sprites.
  const figures = g && drawn && g.kind === "three";
  for (const p of live.strollers || []) p.s.hidden = figures;
  for (const s of live.walkers || []) s.hidden = figures;
  drawingOnGPU = false;
  if (g) g.canvas.hidden = !drawn;
  if (g && !drawn) lost(g);
  if (drawn) {
    // The GPU's picture shows through from underneath, with the signs and
    // effects drawn over it on this canvas. Only when an effect needs the
    // picture's own pixels (an observer's eyes, a ghost, a glitch) is it
    // copied up here, which is slow on phones.
    if (needsPixels(t)) ctx.drawImage(g.canvas, 0, 0);
    else ctx.clearRect(0, 0, W, H);
    hits = pickables(world, cam, opts.offsets, opts.warp);
    drawSprites(ctx, world, cam, opts.offsets, opts.warp);
  } else {
    hits = render(ctx, world, cam, opts);
  }
  ctx.restore();
  footRings(cam, t);
  beacon(cam, opts.warp, t);
  weather(t);
  post(cam, t);
  unease(t);
  snareFx(t);
  collapseFx(cam, opts.warp, t);
  shutterFlash(t);
  drawParty(t);
  drawEffect(t);
  showPeek();
  if (notice && t < notice.until) drawNotice(notice.text);
}

// actors are the people out walking, for a renderer that draws them as
// figures: where each is, which way they face, and how far their legs swing
// (a stride's swing every 1.3m or so).
function actors(t) {
  const out = [];
  for (const p of live.strollers || []) {
    out.push({ key: p, look: p.look, x: p.x, y: world.heightAt(p.x, p.z), z: p.z, yaw: p.yaw, swing: Math.sin(p.stride * 4.8) * 0.42 });
  }
  (live.walkers || []).forEach((s, i) => {
    out.push({ key: s, look: live.walkerLook, x: s.pos[0], y: s.pos[1], z: s.pos[2], yaw: Math.PI / 2, swing: Math.sin(t * 0.0016 * 4.8 + i) * 0.42 });
  });
  return out;
}

// ── Through the rifts ────────────────────────────────────────────────────────

// previews are the rifts to show the far side of (the nearest one or two
// within reach and ahead of you; none when frames are slow): each with the
// world its reality would be here (built once for this world), and how to
// draw it. The server sends each rift's reality (sess.Previews); observing
// and time travel, which need a value first, have none.
let previewCache = new Map();
let shown = []; // the previews drawn in the last frame
function previews(t) {
  const pv = state && state.session && state.session.Previews;
  if (!pv || quality >= 2 || world.bounds.r) return [];
  const ahead = [];
  for (const p of world.portals) {
    if (p.kind !== "rift" || p.ask) continue;
    const key = p.back ? p.mode + "-back" : p.mode;
    if (!pv[key]) continue;
    const dx = p.x - player.x, dz = p.z - player.z, d = Math.hypot(dx, dz);
    if (d > 26 || dx * Math.sin(player.yaw) + dz * Math.cos(player.yaw) < -1) continue;
    ahead.push({ p, key, d });
  }
  ahead.sort((a, b) => a.d - b.d);
  return ahead.slice(0, coarse ? 1 : 2).map(({ p, key }) => {
    const w = previewWorld(key);
    return { portal: p, world: w, opts: realityOpts(w, t) };
  });
}

// previewWorld is the world through the rift keyed key: this place, in that
// reality (with no portals of its own).
function previewWorld(key) {
  if (!previewCache.has(key)) {
    const pv = state.session.Previews[key];
    const sess = { ...state.session, ...pv, Scene: pv.Scene || [], Previews: null };
    previewCache.set(key, buildWorld(sess, state.graph, { doors: [], rifts: [], weather: pinnedWeather }));
  }
  return previewCache.get(key);
}

// realityOpts is how a reality is drawn: its bent space, its wireframe, its
// flickering textures, its sky.
function realityOpts(w, t) {
  const v = (k) => w.look.vis.has(k), S = w.look.strength;
  const o = { skyGrid: v("sky-grid") && (t / 2600) % 1 < 0.18, skyWeird: v("unnamed-colours") };
  if (S.simulation >= 2) o.wireFar = 34 - S.simulation * 3;
  if (v("texture-pop") && (t / 1600) % 1 < 0.45) o.flatFar = 16;
  const bend = warpParams(w.look, t);
  if (bend) o.warpParams = bend;
  return o;
}

// renderer is the GPU's renderer on a canvas the size of the view's, made on
// first use. three.js (gl-three.js: realistic materials, the sky's light,
// soft shadows, bloom) is loaded in the background; until it is ready, or if
// it fails, plain WebGL (gl.js) draws; where WebGL2 is missing, null, and the
// canvas renderer (engine.js) draws instead. Where WebGL is drawn in software
// (no GPU: SwiftShader, llvmpipe), three.js's HDR and post-processing would
// stall the page, so plain WebGL stays. ?renderer=three, gl or canvas in the
// address picks one.
let gl3d, drawingOnGPU = false;
const wanted = (() => { try { return new URLSearchParams(location.search).get("renderer"); } catch { return null; } })();
function glOn(create) {
  const c = document.createElement("canvas");
  c.className = "world-gl";
  c.setAttribute("aria-hidden", "true");
  const r = create(c);
  if (r) root.insertBefore(c, canvas);
  return r;
}
async function loadThree() {
  try {
    const { createRenderer: createThree } = await import("./gl-three.js");
    const r = glOn(createThree);
    if (!r) return;
    // Swap the plain renderer out, and free its GPU context.
    const was = gl3d;
    gl3d = r;
    if (was) {
      was.canvas.remove();
      const lose = was.canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
    }
  } catch (err) {
    console.warn("three.js renderer unavailable; drawing with plain WebGL.", err);
  }
}
// software reports whether WebGL on canvas is drawn by the CPU.
function software(c) {
  try {
    const gl = c.getContext("webgl2");
    const info = gl && gl.getExtension("WEBGL_debug_renderer_info");
    const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl && gl.getParameter(gl.RENDERER);
    return /swiftshader|llvmpipe|softpipe|software/i.test(String(name || ""));
  } catch { return false; }
}
function renderer() {
  if (gl3d === undefined) {
    gl3d = wanted === "canvas" ? null : glOn(createRenderer);
    const soft = gl3d && software(gl3d.canvas);
    if (gl3d && (wanted === "three" || (wanted !== "gl" && !soft))) loadThree();
    // three.js asked for without a GPU: start at the lightest it draws.
    if (soft && wanted === "three" && pinned === null) quality = QUALITY.length - 1;
  }
  if (gl3d && (gl3d.canvas.width !== canvas.width || gl3d.canvas.height !== canvas.height)) {
    gl3d.canvas.width = canvas.width;
    gl3d.canvas.height = canvas.height;
  }
  return gl3d;
}

// needsPixels reports whether this frame's effects work on the picture's own
// pixels, so the GPU's picture must be copied into the 2D canvas first.
function needsPixels(t) {
  const v = (k) => world.look.vis.has(k);
  const S = world.look.strength;
  const o = world.look.observer;
  return !!(S.quantum || S.simulation >= 3 || v("heat-shimmer") || v("extra-direction") || v("reflection-lag") ||
    (o && (SEEING[o] || o === "child" || o === "far-sight")) ||
    (effect && (effect.kind === "superposition" || effect.kind === "glitch") && t - effect.start < effect.duration));
}

// ── Quality ──────────────────────────────────────────────────────────────────

// QUALITY is what each level of detail draws: the share of the view's
// pixels, the shadow map's size (0: no shadows), whether water reflects, and
// (with three.js) soft shadows in corners and bloom.
// The view starts at 0 (one step down on a touch screen) and steps down
// while frames are slow, back up while they are quick, so a phone stays
// responsive in the costliest realities.
export const QUALITY = [
  { scale: 1, shadows: 2048, reflections: true, ao: true, bloom: true },
  { scale: 0.85, shadows: 1024, reflections: true, ao: false, bloom: true },
  { scale: 0.7, shadows: 1024, reflections: false, ao: false, bloom: false },
  { scale: 0.55, shadows: 0, reflections: false, ao: false, bloom: false },
];
const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
// ?quality=0 (finest) to 3 in the address pins the level, and the view
// leaves it there however the frames go.
const pinned = (() => { try { const q = new URLSearchParams(location.search).get("quality"); return q !== null && /^[0-3]$/.test(q) ? Number(q) : null; } catch { return null; } })();
let quality = pinned ?? (coarse ? 1 : 0);
let frameMs = 16, slowFor = 0, quickFor = 0, steppedDown = -Infinity;

// GOVERN tunes govern: how long frames must be slow before the quality
// steps down (soon when they are very slow, two steps at once when they are
// dire), and how long after a step down before it may step back up, so the
// view settles rather than swinging between a level it can't keep and one
// it can.
export const GOVERN = { slowMs: 45, verySlowMs: 90, direMs: 180, slowFor: 1500, verySlowFor: 400, quickMs: 22, quickFor: 5000, settle: 30000 };

// govern takes each frame's time and steps the quality down while frames
// are slow, or up after a long run of quick ones (but not soon after a step
// down).
function govern(ms) {
  if (pinned !== null) { frameMs = ms; return; }
  frameMs += (Math.min(ms, 500) - frameMs) * 0.1;
  const G = GOVERN, now = performance.now();
  if (frameMs > G.slowMs) { slowFor += ms; quickFor = 0; } else if (frameMs < G.quickMs) { quickFor += ms; slowFor = 0; } else { slowFor = quickFor = 0; }
  const limit = frameMs > G.verySlowMs ? G.verySlowFor : G.slowFor;
  if (slowFor > limit && quality < QUALITY.length - 1) {
    quality = Math.min(QUALITY.length - 1, quality + (frameMs > G.direMs ? 2 : 1));
    slowFor = 0; frameMs = (frameMs + G.slowMs) / 2; steppedDown = now;
    resize();
  }
  if (quickFor > G.quickFor && quality > 0 && now - steppedDown > G.settle) { quality--; quickFor = 0; resize(); }
}

// skyLife draws what moves in the sky: a grid for an instant, impossible
// colours shifting.
function skyLife(c, cam, horizon, t) {
  const v = (k) => world.look.vis.has(k);
  if (v("unnamed-colours")) { c.save(); c.globalCompositeOperation = "hue"; c.globalAlpha = 0.35; c.fillStyle = `hsl(${(t / 30) % 360},100%,50%)`; c.fillRect(0, 0, cam.w, Math.max(0, horizon)); c.restore(); }
  if (v("sky-grid") && (t / 2600) % 1 < 0.18) {
    c.strokeStyle = "rgba(0,255,200,0.55)"; c.lineWidth = 1;
    for (let x = (-player.yaw * 300) % 40; x < cam.w; x += 40) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, horizon); c.stroke(); }
    for (let y = horizon - 20; y > 0; y -= 30) { c.beginPath(); c.moveTo(0, y); c.lineTo(cam.w, y); c.stroke(); }
  }
}

function footRings(cam, t) {
  if (!live.rings) return;
  for (const r of live.rings) {
    const age = t - r.t;
    if (age < 0) continue;
    const p = age / 1700;
    const pts = [];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU;
      const qx = r.x + Math.cos(a) * (0.3 + p * 3), qz = r.z + Math.sin(a) * (0.3 + p * 3);
      const q = toCamera(cam, qx, world.heightAt(qx, qz) + 0.02, qz);
      if (q[2] < 0.2) { pts.length = 0; break; }
      pts.push(project(cam, q));
    }
    if (!pts.length) continue;
    ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - p)})`; ctx.lineWidth = 1.5;
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
  }
}

// post layers the reality's ways of being seen over the drawn frame.
// unease shows reality debt at the edges of the view: nothing while it is
// steady, a darkening, wavering rim once unsettled, and once slipping a red
// rim with bands of the picture tearing loose. (Drawn over the picture, not
// from it, so it costs a phone nothing.)
// ── A reality coming apart ───────────────────────────────────────────────────

// The server's clock, as the last state gave it (its time less ours), so the
// countdown and the rifts closing keep to the server's schedule.
let serverOffset = 0;
const serverNow = () => Date.now() + serverOffset;
// The command that takes each rift, as the server's collapse names it.
const RIFT_KEY = { quantum: "shift", hubble: "hubble", universe: "universe", math: "mathematical", simulation: "simulate", consensus: "drift", observer: "observe", time: "time" };
const riftKey = (p) => (p.back ? p.command : RIFT_KEY[p.mode] || p.command);
// riftClosed reports whether a rift has closed in the collapse under way.
function riftClosed(p) {
  const c = state && state.session && state.session.Collapse;
  if (!c || p.kind !== "rift") return false;
  const at = c.Closes[riftKey(p)];
  return at !== undefined && serverNow() >= at;
}
let collapseSent = 0;

// collapseFx shows a reality coming apart: closed rifts dark and dead,
// those about to close flickering red, the edges of the view reddening and
// cracking, debris falling and the view shaking as the end nears, a rumble
// growing and, at the last, an alarm; and at the end, it asks the server to
// finish it. The cracks are white edged in black, and the banner over the
// view (collapseBanner) is plain HTML, so whatever tints a creature's senses
// put on the world, the signs still stand out.
function collapseFx(cam, warp, t) {
  const c = state && state.session && state.session.Collapse;
  collapseBanner(c);
  if (!c) { sound.quake(0); shake(0); return; }
  const now = serverNow(), left = Math.max(0, c.EndsAt - now);
  const span = Math.max(1000, c.EndsAt - (c.StartAt || c.EndsAt - 60000));
  const k = Math.max(0, Math.min(1, 1 - left / span));
  sound.quake(Math.max(0.15, k));
  if (left < 15000) sound.alarm(1 - left / 15000);
  shake(reduced ? 0 : 1.5 + 6 * k);
  const W = canvas.width, H = canvas.height;
  ctx.save();
  for (const p of world.portals) {
    if (p.kind !== "rift") continue;
    const at = c.Closes[riftKey(p)];
    if (at === undefined) continue;
    const q = [p.x, (p.y || 0) + p.h / 2 + 0.3, p.z], w = warp ? warp(q) : q;
    const v = toCamera(cam, w[0], w[1], w[2]);
    if (v[2] < 0.5) continue;
    const [sx, sy] = project(cam, v), r = (p.w * cam.f) / v[2], ry = r * (p.h / 2) / p.w;
    if (now >= at) {
      ctx.fillStyle = "rgba(12,10,16,0.82)";
      ctx.beginPath(); ctx.ellipse(sx, sy, r * 1.05, ry * 1.05, 0, 0, TAU); ctx.fill();
    } else if (at - now < 4000 && !reduced) {
      ctx.strokeStyle = `rgba(255,60,60,${0.4 + 0.4 * Math.sin(t / 60)})`;
      ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath(); ctx.ellipse(sx, sy, r * 1.1, ry * 1.1, 0, 0, TAU); ctx.stroke();
    }
  }
  // The edges pulse, dark and red, like a heartbeat quickening.
  const beat = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(t / (520 - 320 * k));
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * (0.55 - 0.3 * k), W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, "rgba(120,0,0,0)");
  g.addColorStop(0.7, `rgba(150,10,10,${(0.25 + 0.35 * k) * (0.6 + 0.4 * beat)})`);
  g.addColorStop(1, `rgba(20,0,0,${0.55 + 0.35 * k})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  cracks(W, H, k);
  if (!reduced) {
    ctx.strokeStyle = "rgba(230,220,210,0.5)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 10 + 30 * k; i++) {
      const x = ((i * 137.7) % 1) * W + Math.sin(i) * 40, y = ((t / (700 - 300 * k) + i * 0.173) % 1) * H;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 2, y + 10 + 20 * k); ctx.stroke();
    }
  }
  ctx.restore();
  // The end: the server throws you out (once; it answers with the new state).
  if (left === 0 && performance.now() - collapseSent > 5000) {
    collapseSent = performance.now();
    run("where").catch((err) => console.warn("The collapse didn't reach the server:", err));
  }
}

// cracks splits the view from its edges: more cracks, reaching further, as
// the end nears, each white edged in black so it shows over any colour.
function cracks(W, H, k) {
  const n = 4 + Math.floor(10 * k), reach = 0.12 + 0.3 * k;
  for (const [style, width] of [["rgba(0,0,0,0.85)", 4], ["rgba(255,255,255,0.95)", 1.6]]) {
    ctx.strokeStyle = style; ctx.lineWidth = width;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const side = i % 4, along = ((i * 0.618) % 1);
      let x = side === 0 ? along * W : side === 1 ? W : side === 2 ? along * W : 0;
      let y = side === 0 ? 0 : side === 1 ? along * H : side === 2 ? H : along * H;
      const dx = (W / 2 - x), dy = (H / 2 - y), len = Math.hypot(dx, dy);
      ctx.moveTo(x, y);
      for (let s = 1; s <= 6; s++) {
        const j = Math.sin(i * 12.9 + s * 78.2) * 0.35;
        x += (dx / len) * (len * reach / 6) - (dy / len) * j * 22;
        y += (dy / len) * (len * reach / 6) + (dx / len) * j * 22;
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
}

// shake jiggles the view by up to amp pixels (0: still).
let shook = false;
function shake(amp) {
  if (amp <= 0) { if (shook) { canvas.style.transform = ""; if (gl3d) gl3d.canvas.style.transform = ""; shook = false; } return; }
  const tf = `translate(${((Math.random() - 0.5) * amp).toFixed(1)}px, ${((Math.random() - 0.5) * amp).toFixed(1)}px)`;
  canvas.style.transform = tf;
  if (gl3d) gl3d.canvas.style.transform = tf;
  shook = true;
}

// collapseBanner is the warning over the view while a reality comes apart:
// plain HTML, high in contrast, untouched by the way a creature sees.
const bannerEl = root && root.querySelector("#world-collapse");
function collapseBanner(c) {
  if (!bannerEl) return;
  bannerEl.hidden = !c;
  if (!c) return;
  const left = Math.max(0, Math.ceil((c.EndsAt - serverNow()) / 1000));
  const text = `⚠ Reality collapsing — ${left}s`;
  if (bannerEl.textContent !== text) bannerEl.textContent = text;
  bannerEl.classList.toggle("final", left <= 10);
}

// collapseHint is the countdown, for the bar along the bottom.
function collapseHint() {
  const c = state && state.session && state.session.Collapse;
  if (!c || !world) return null;
  const left = Math.max(0, Math.ceil((c.EndsAt - serverNow()) / 1000));
  const open = world.portals.filter((p) => p.kind === "rift" && c.Closes[riftKey(p)] !== undefined && !riftClosed(p)).length;
  return `This reality is coming apart: ${left}s! ${open ? `${open} ${open === 1 ? "rift is" : "rifts are"} still open here.` : "Every rift here has closed."} Get out, or go home.`;
}

// photograph notes the oddities here in the field journal: a click and a
// flash of white, whatever the journal makes of it.
let flashAt = -1e9;
function photograph() {
  flashAt = performance.now();
  sound.shutter();
  run("photograph").catch((err) => console.warn("The photograph didn't reach the server:", err));
}
cameraEl?.addEventListener("click", photograph);

function shutterFlash(t) {
  const age = t - flashAt;
  if (age < 0 || age > 300) return;
  ctx.save();
  ctx.fillStyle = `rgba(255,255,255,${0.85 * (1 - age / 300)})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

// showCamera marks the camera when something here isn't in the journal yet.
function showCamera(sess) {
  if (!cameraEl) return;
  const n = (sess && sess.Journal && sess.Journal.New || []).length;
  cameraEl.classList.toggle("has-new", n > 0);
  cameraCount.hidden = n === 0;
  cameraCount.textContent = n;
  cameraEl.title = n ? `Photograph ${n} ${n === 1 ? "oddity" : "oddities"} here for your field journal (P)` : "Photograph the oddities here for your field journal (P)";
}

// snareFx shows the snare holding you, over the picture: a time eddy's
// slow rings turning in from the edges, consensus collapse's world not
// quite agreeing with itself (a doubled, sliding rim), a σ leak's motes of
// reality draining upward. (An observer lock needs nothing: you see as the
// creature does.)
function snareFx(t) {
  const sn = state && state.session && state.session.Snare;
  if (!sn || reduced) return;
  const W = canvas.width, H = canvas.height, R = Math.hypot(W, H) / 2;
  ctx.save();
  if (sn.Kind === "time-eddy") {
    ctx.strokeStyle = "rgba(160,200,255,0.18)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const r = R * (1 - ((t / 4000 + i / 4) % 1) * 0.55);
      ctx.beginPath(); ctx.ellipse(W / 2, H / 2, r, r * 0.8, t / 3000, 0.2, TAU - 0.2); ctx.stroke();
    }
  } else if (sn.Kind === "consensus-collapse") {
    const dx = Math.sin(t / 900) * 10;
    ctx.strokeStyle = "rgba(255,180,90,0.22)";
    ctx.lineWidth = 6;
    ctx.strokeRect(10 + dx, 10, W - 20, H - 20);
    ctx.strokeRect(10 - dx, 14, W - 20, H - 28);
  } else if (sn.Kind === "sigma-leak") {
    ctx.fillStyle = "rgba(200,140,255,0.6)";
    for (let i = 0; i < 40; i++) {
      const x = ((i * 97.13) % 1) * W + Math.sin(t / 700 + i) * 12;
      const y = H - (((t / 5000 + i * 0.137) % 1) * H);
      ctx.beginPath(); ctx.arc(x, y, 1.5 + (i % 3), 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

function unease(t) {
  const sess = state && state.session;
  if (!sess || !sess.DebtOn) return;
  const f = (sess.Debt || 0) / (sess.DebtLimit || 100);
  if (f < 0.35) return;
  const W = canvas.width, H = canvas.height;
  const k = Math.min(1, (f - 0.35) / 0.65), slipping = sess.DebtState === "slipping";
  const wob = reduced ? 0 : Math.sin(t / 700) * 0.04 * k;
  const rim = slipping ? "150,20,40" : "60,20,80";
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * (0.62 - 0.22 * k + wob), W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, `rgba(${rim},0)`);
  g.addColorStop(1, `rgba(${rim},${0.25 + 0.45 * k})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (slipping && !reduced) { // bands of the world tearing loose
    ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < 3; i++) {
      const phase = Math.floor(t / 140) * 7 + i * 13;
      if (Math.sin(phase * 12.9898) > 0.35) continue;
      const y = (Math.abs(Math.sin(phase * 78.233)) * H) | 0, h = 2 + (Math.abs(Math.sin(phase * 3.1)) * 10 * k) | 0;
      ctx.fillStyle = `rgba(255,60,90,${0.08 + 0.12 * k})`;
      ctx.fillRect(Math.sin(phase) * 12, y, W, h);
    }
  }
  ctx.restore();
}

function post(cam, t) {
  const W = canvas.width, H = canvas.height;
  const v = (k) => world.look.vis.has(k);
  const S = world.look.strength;
  if (S.quantum) { // A neighbouring branch shows through.
    ctx.globalAlpha = 0.08 + 0.05 * S.quantum;
    ctx.drawImage(canvas, Math.sin(t / 700) * (4 + S.quantum * 2), Math.cos(t / 900) * 2);
    ctx.globalAlpha = 1;
  }
  if (v("heat-shimmer")) for (let y = Math.floor(H * 0.45); y < H; y += 4) { const h = Math.min(4, H - y); ctx.drawImage(canvas, 0, y, W, h, Math.sin(y / 9 + t / 160) * 2.5, y, W, h); }
  if (v("extra-direction")) {
    ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = 0.22;
    ctx.translate(W / 2, H / 2); ctx.rotate(Math.sin(t / 2000) * 0.08); ctx.scale(1.04, 1.04); ctx.translate(-W / 2, -H / 2);
    ctx.filter = "hue-rotate(160deg)"; ctx.drawImage(canvas, 0, 0); ctx.restore();
  }
  if (v("reflection-lag")) { ctx.save(); ctx.globalAlpha = 0.3; ctx.globalCompositeOperation = "screen"; ctx.drawImage(canvas, 5 + Math.sin(t / 300) * 2, 0); ctx.restore(); }

  // The observer's way of seeing.
  const o = world.look.observer;
  if (o && SEEING[o]) seePixels(ctx, SEEING[o]);
  if (o === "child") { ctx.save(); ctx.globalCompositeOperation = "saturation"; ctx.globalAlpha = 0.3; ctx.fillStyle = "hsl(0,100%,50%)"; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  if (o === "far-sight") { // Detail sharpens to impossible distances: what you look at, close up.
    const r = Math.min(W, H) * 0.17, zoom = 4, cx = W - r - 14, cy = r + 14;
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip(); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, W / 2 - r / zoom, H / 2 - r / zoom, (2 * r) / zoom, (2 * r) / zoom, cx - r, cy - r, 2 * r, 2 * r);
    ctx.restore(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  }
  if (o === "thermal") for (const f of world.anim.figures) glowAt(cam, f, "rgba(255,200,60,0.5)");
  if (o === "echo" || o === "sonar") { // Calls ringing out and back.
    for (let k = 0; k < 3; k++) {
      const p = ((t / 2200) + k / 3) % 1;
      ctx.strokeStyle = `rgba(150,200,255,${0.7 * (1 - p)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(W / 2, H + 20, 40 + p * W * 0.6, Math.PI, TAU); ctx.stroke();
    }
  }
  if (o === "vibration") for (const f of world.anim.figures) glowAt(cam, f, null, t);
  if (o === "signals") for (let k = 0; k < 18; k++) { ctx.fillStyle = "rgba(80,255,140,0.9)"; ctx.fillRect((k * 131 + t * 0.2 * (1 + (k % 3))) % W, H * 0.1 + ((k * 53) % (H * 0.6)), 4, 4); }

  // Simulation: the deeper you are, the more the rendering shows.
  if (S.simulation) {
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
    if (S.simulation >= 3) {
      const small = scratch(Math.ceil(W / 4), Math.ceil(H / 4));
      const sc = small.getContext("2d");
      sc.drawImage(canvas, 0, 0, small.width, small.height);
      ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, W, H); ctx.restore();
    }
  }
  if (v("fan-hum")) { const y = (t * 0.08) % (H + 60) - 30; ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fillRect(0, y, W, 24); }
}

function glowAt(cam, f, colour, t) {
  const q = toCamera(cam, f.x, f.y, f.z);
  if (q[2] < 0.5) return;
  const [x, y] = project(cam, q);
  const r = (0.6 * cam.f) / q[2];
  if (colour) { ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.restore(); return; }
  const p = (t / 900 + f.x / 7) % 1;
  ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - p)})`; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(x, y + r * 1.6, r * (0.4 + p * 3), r * (0.1 + p * 0.6), 0, 0, TAU); ctx.stroke();
}

// underfoot is what your footsteps fall on.
// body is the body you are in: the observer's (bodies.js), a person's for
// most. It decides how high you see from, how you move and how you sound.
function body() { return bodyFor(state && state.session && state.session.Observer); }

// eyeAt is the height you see from at time t: the ground, the body's eyes
// above it (a bee hovering, an eagle wheeling high), and a little more where
// gravity is low.
function eyeAt(t) {
  const b = body();
  // Below ground, or down the well, even an eagle keeps under the roof.
  const eye = world.indoor || world.bounds.r ? Math.min(b.eye, 2.2) : b.eye;
  return world.heightAt(player.x, player.z) + eye + hover(b, t / 1000) + (world.look.vis.has("low-gravity") ? 0.25 : 0);
}

// underfoot is what you are stepping on where you stand: the ground there
// (build.js surfaceAt), under snow when it is snowing, wet when it rains.
function underfoot() {
  const s = world.surfaceAt ? world.surfaceAt(player.x, player.z) : "grass";
  const wx = world.weather && world.weather.kind;
  if (s !== "water" && s !== "stone" && wx === "snow") return "snow";
  if (wx === "rain" && (s === "paving" || s === "grass")) return s === "paving" ? "wet-paving" : "wet-grass";
  return s;
}

// weather draws what falls: rain in slanting streaks, snow drifting down,
// a pale veil of mist low over the ground. It moves with your turning, so
// it seems to fill the space round you.
function weather(t) {
  const kind = world.weather && world.weather.kind;
  if (!kind || kind === "clear" || kind === "cloudy" || reduced) return;
  const W = canvas.width, H = canvas.height;
  const turn = player.yaw * W * 0.6;
  ctx.save();
  if (kind === "rain") {
    ctx.strokeStyle = "rgba(200,210,225,0.45)"; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 160; i++) {
      const x = (((i * 97.13 - turn) % W) + W) % W, y = ((t * (0.9 + (i % 5) * 0.1) + i * 53.7) % (H + 40)) - 20;
      ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 14);
    }
    ctx.stroke();
  } else if (kind === "snow") {
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    for (let i = 0; i < 110; i++) {
      const x = (((i * 61.7 - turn + Math.sin(t / 900 + i) * 14) % W) + W) % W, y = ((t * (0.04 + (i % 4) * 0.012) + i * 41.3) % (H + 10)) - 5;
      ctx.beginPath(); ctx.arc(x, y, 1 + (i % 3) * 0.6, 0, TAU); ctx.fill();
    }
  } else if (kind === "mist") {
    const g = ctx.createLinearGradient(0, H * 0.35, 0, H);
    g.addColorStop(0, "rgba(220,224,230,0)");
    g.addColorStop(1, "rgba(220,224,230,0.22)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

// ── The game in the world ────────────────────────────────────────────────────

// beacon stands a column of light over the portal that is the next step
// towards the goal, and when it is out of view, points the way to it from
// the edge of the screen.
function beacon(cam, warp, t) {
  if (!way || !way.portal) return;
  const p = way.portal;
  const home = state && state.session && state.session.Goal && state.session.Goal.Home;
  const rgb = home ? "120,230,170" : "255,214,92";
  const at = (y) => { const q = [p.x, y + (p.y || 0), p.z]; const w = warp ? warp(q) : q; return toCamera(cam, w[0], w[1], w[2]); };
  const foot = at(0.05), top = at(60);
  const pulse = 0.75 + 0.25 * Math.sin(t / 260);
  if (foot[2] > 0.5 && top[2] > 0.5) {
    const [fx, fy] = project(cam, foot), [tx, ty] = project(cam, top);
    const width = Math.max(4, (1.1 * cam.f) / foot[2]);
    const g = ctx.createLinearGradient(fx, fy, tx, ty);
    g.addColorStop(0, `rgba(${rgb},${0.55 * pulse})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = g;
    ctx.lineCap = "round";
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.lineWidth = width * 0.3;
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(tx, ty); ctx.stroke();
    // A ring rising from its foot.
    const r = (t / 1400) % 1;
    ctx.strokeStyle = `rgba(${rgb},${0.8 * (1 - r)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(fx, fy - r * width * 3, width * (0.8 + r), width * 0.25 * (0.8 + r), 0, 0, TAU); ctx.stroke();
    ctx.restore();
    if (fx > 0 && fx < cam.w && fy > 0 && fy < cam.h) return;
  }
  // Off screen: an arrow at the top of the view, turned towards it.
  const ang = angleDiff(Math.atan2(p.x - player.x, p.z - player.z), player.yaw);
  const cx = cam.w / 2 + Math.max(-1, Math.min(1, ang / 1.2)) * (cam.w / 2 - 40), cy = 34;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  ctx.fillStyle = `rgba(${rgb},${0.9 * pulse})`;
  ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(11, 10); ctx.lineTo(0, 4); ctx.lineTo(-11, 10); ctx.closePath(); ctx.fill();
  ctx.restore();
}

// celebrate marks the game's moments: a waypoint reached, an objective
// completed on the return home, and the win.
function celebrate(prev, sess) {
  if (!prev) return;
  const before = notice;
  // An achievement, or the journal filling.
  const got = ((sess.Journal || {}).Achievements || []).filter((a) => !((prev.Journal || {}).Achievements || []).includes(a));
  if (got.length) {
    party = { start: performance.now(), big: true, bits: confetti(140) };
    notice = { text: `🏅 Achievement: ${got.join(", ")}!`, until: performance.now() + 6000, good: true };
    return;
  }
  const more = ((sess.Journal || {}).Photos || 0) - ((prev.Journal || {}).Photos || 0);
  if (more > 0) {
    notice = { text: `📷 ${more} new ${more === 1 ? "oddity" : "oddities"} for your journal (${sess.Journal.Photos} of ${sess.Journal.Total}, ${sess.Journal.Score} points).`, until: performance.now() + 4500, good: true };
    return;
  }
  // A move learned: the biggest news of all.
  const learned = (prev.Locked || []).filter((m) => !(sess.Locked || []).includes(m));
  if (learned.length && sess.HasEnergy) {
    party = { start: performance.now(), big: true, bits: confetti(160) };
    const word = { consensus: "drift", observer: "observe as another creature", simulation: "enter simulations", quantum: "shift between quantum branches", time: "travel in time", hubble: "cross Hubble volumes", universe: "cross to other universes", math: "cross to other mathematics" }[learned[0]] || learned[0];
    notice = { text: `You learned to ${word}! Its rifts are open to you now.`, until: performance.now() + 6000, good: true };
    return;
  }
  if (sess.Strain && sess.Strain !== prev.Strain) {
    notice = { text: sess.Strain, until: performance.now() + 6000 };
    return;
  }
  if (sess.Collapse && !prev.Collapse) {
    notice = { text: "The ground shudders: this reality is coming apart! Get out before its rifts close.", until: performance.now() + 6000 };
    return;
  }
  if (prev.Collapse && !sess.Collapse) {
    const thrown = state && /comes apart round you/.test(state.response || "");
    notice = thrown ? { text: "The reality came apart round you: thrown home.", until: performance.now() + 6000 }
      : { text: "You're out in time! Behind you the reality folds away.", until: performance.now() + 5000, good: true };
    if (!thrown) party = { start: performance.now(), big: false, bits: confetti(60) };
    return;
  }
  if (sess.Snare && (!prev.Snare || prev.Snare.Kind !== sess.Snare.Kind)) {
    notice = { text: `A snare: ${sess.Snare.Label}! ${cap(sess.Snare.Escape)}.`, until: performance.now() + 6000 };
    return;
  }
  if (prev.Snare && !sess.Snare) {
    notice = { text: `Free of the ${prev.Snare.Label}.`, until: performance.now() + 4000, good: true };
    return;
  }
  cheer(prev, sess);
  if (notice !== before || !sess.DebtOn) return;
  // The reality's hold on you.
  const now = performance.now();
  if (prev.DebtState !== "slipping" && sess.DebtState === "slipping") {
    notice = { text: "Reality is slipping: every move costs more. Head home!", until: now + 5000 };
  } else if (prev.DebtState === "steady" && sess.DebtState === "unsettled") {
    notice = { text: "Reality grows unsettled: no energy comes back until you go home.", until: now + 5000 };
  } else if (state && /throws you home/.test(state.response || "")) {
    notice = { text: prev.Carrying && !sess.Carrying && (sess.ObjectivesDone || 0) === (prev.ObjectivesDone || 0)
      ? `Reality threw you home, and ${prev.Carrying} slipped from your grasp.` : "Reality threw you home.", until: now + 6000 };
  }
}

// cheer marks the game's milestones: an artefact found, an objective done, the win.
function cheer(prev, sess) {
  if (!sess.HasTarget) return;
  if (sess.Won && !prev.Won) {
    const stars = "★".repeat(sess.Stars || 0) + "☆".repeat(Math.max(0, 3 - (sess.Stars || 0)));
    party = { start: performance.now(), big: true, bits: confetti(220) };
    notice = { text: `You win!  ${stars}`, until: performance.now() + 6000, good: true };
  } else if ((sess.ObjectivesDone || 0) > (prev.ObjectivesDone || 0)) {
    party = { start: performance.now(), big: false, bits: confetti(90) };
    notice = { text: `Objective ${sess.ObjectivesDone} of ${sess.ObjectiveCount} complete!`, until: performance.now() + 4000, good: true };
  } else if (sess.Carrying && !prev.Carrying) {
    party = { start: performance.now(), big: false, bits: confetti(70) };
    notice = { text: `You found ${sess.Carrying}! Now follow the beacon home.`, until: performance.now() + 5000, good: true };
  } else if (sess.ReachedTarget && !prev.ReachedTarget) {
    party = { start: performance.now(), big: false, bits: confetti(50) };
    notice = { text: "Objective reached — now follow the beacon home.", until: performance.now() + 4000, good: true };
  } else if (solvedNow(prev, sess)) {
    party = { start: performance.now(), big: false, bits: confetti(40) };
    notice = { text: sess.ArtefactHere ? "This is the reality the clue describes, and it lies somewhere here!" : "This is the reality the clue describes! Follow the beacon.", until: performance.now() + 5000, good: true };
  } else if (sess.ArtefactHere && (!prev.ArtefactHere || prev.Location !== sess.Location)) {
    notice = { text: `${cap(sess.ArtefactHere.Name)} is somewhere here. Listen for it, and look for its glint.`, until: performance.now() + 5000, good: true };
  }
}

// solvedNow reports whether the current objective's clue was just solved.
function solvedNow(prev, sess) {
  const i = sess.ObjectivesDone || 0;
  const was = (prev.Objectives || [])[i], now = (sess.Objectives || [])[i];
  return !!(was && now && now.Artefact && !was.Solved && now.Solved && (prev.ObjectivesDone || 0) === i);
}

const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

function confetti(n) {
  const colours = ["#ffd65c", "#78e6aa", "#ff6fb0", "#6ea8ff", "#c79bff"];
  return Array.from({ length: n }, (_, i) => ({
    x: Math.random(), vx: (Math.random() - 0.5) * 0.25, vy: 0.15 + Math.random() * 0.35, spin: Math.random() * 10,
    colour: colours[i % colours.length], size: 4 + Math.random() * 6,
  }));
}

function drawParty(t) {
  if (!party || reduced) return;
  const age = (t - party.start) / 1000, life = party.big ? 5 : 3;
  if (age > life) { party = null; return; }
  const W = canvas.width, H = canvas.height;
  ctx.save();
  ctx.globalAlpha = Math.min(1, (life - age) / 0.8);
  for (const b of party.bits) {
    const x = (b.x + b.vx * age) * W, y = (-0.05 + b.vy * age + 0.08 * age * age) * H;
    ctx.save(); ctx.translate(x, y); ctx.rotate(b.spin * age);
    ctx.fillStyle = b.colour; ctx.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
    ctx.restore();
  }
  ctx.restore();
}

// ── Transitions ──────────────────────────────────────────────────────────────

function startEffect(kind, rgb, duration) {
  if (reduced) return;
  effect = { kind, rgb, start: performance.now(), duration };
}

// drawEffect plays the crossing: each reality move has its own (the same
// kinds as the map's: a fade, a flicker, a sweep, a glitch, a blink, …).
function drawEffect(t) {
  if (!effect) return;
  const p = (t - effect.start) / effect.duration;
  if (p >= 1) { effect = null; return; }
  const W = canvas.width, H = canvas.height, rgb = effect.rgb;
  const out = 1 - p;
  ctx.save();
  switch (effect.kind) {
    case "fade": case "travel":
      ctx.fillStyle = effect.kind === "travel" ? `rgba(5,8,16,${out})` : `rgba(0,0,0,${Math.min(1, out * 1.4)})`;
      ctx.fillRect(0, 0, W, H);
      break;
    case "superposition":
      for (let k = 0; k < 3; k++) { ctx.globalAlpha = out * 0.35; ctx.drawImage(canvas, Math.sin(t / 30 + k) * 18 * out, Math.cos(t / 40 + k) * 6 * out); }
      break;
    case "sweep": {
      const x = p * (W + 200) - 100;
      const g = ctx.createLinearGradient(x - 120, 0, x + 120, 0);
      g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(0.5, `rgba(${rgb},0.7)`); g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      break;
    }
    case "glitch":
      // Strips of the picture, torn sideways (kept inside it: some browsers
      // refuse to copy from outside the canvas).
      for (let k = 0; k < 12; k++) { const h = Math.max(1, Math.min(H, Math.round(4 + Math.random() * 20))), y = Math.floor(Math.random() * (H - h + 1)); ctx.drawImage(canvas, 0, y, W, h, (Math.random() - 0.5) * 60 * out, y, W, h); }
      ctx.fillStyle = `rgba(${rgb},${0.25 * out})`; ctx.fillRect(0, 0, W, H);
      break;
    case "blink": { // Eyelids close and open: you wake as someone else.
      const lid = (p < 0.5 ? p * 2 : (1 - p) * 2) * (H / 2 + 4);
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, lid); ctx.fillRect(0, H - lid, W, lid);
      break;
    }
    case "shockwave":
      ctx.strokeStyle = `rgba(${rgb},${out})`; ctx.lineWidth = 6 * out + 1;
      ctx.beginPath(); ctx.arc(W / 2, H / 2, p * Math.hypot(W, H) * 0.6, 0, TAU); ctx.stroke();
      break;
    case "clock":
      ctx.fillStyle = `rgba(120,90,40,${0.45 * out})`; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = `rgba(${rgb},${out})`; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(W / 2, H / 2); ctx.lineTo(W / 2 + Math.sin(p * TAU * 2) * H * 0.35, H / 2 - Math.cos(p * TAU * 2) * H * 0.35); ctx.stroke();
      break;
    case "grid":
      ctx.strokeStyle = `rgba(${rgb},${0.7 * out})`; ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 28) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 28) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      break;
    default:
      ctx.strokeStyle = `rgba(${rgb},${out})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(W / 2, H / 2, p * W * 0.5, 0, TAU); ctx.stroke();
  }
  ctx.restore();
}

// ── What is ahead, and messages ──────────────────────────────────────────────

// showPeek names the portal ahead of you, and what it would do.
function showPeek() {
  if (!peekEl) return;
  const W = canvas.width, H = canvas.height;
  let ahead = null;
  for (let i = hits.length - 1; i >= 0; i--) {
    if (pointInPolygon(W / 2, H / 2, hits[i].screen)) { ahead = hits[i]; break; }
  }
  const p = ahead && ahead.tag.startsWith("portal:") ? world.portals[+ahead.tag.slice(7)] : null;
  const goal = way && way.portal ? `Follow the beacon: ${way.text}${state && state.session && state.session.Goal && state.session.Goal.Home ? ", on the way home" : ""}.` : null;
  const clue = clueHint(state && state.session);
  const hunt = world.artefact ? `Find ${world.artefact.name}: listen for its chime, look for its glint (or type search, for ${Math.round((state && state.session && state.session.SearchCost) || 30)}).` : null;
  const shardHunt = world.shard ? `A shard of the ${world.shard.mode} rift hangs somewhere here: listen for it, look for its glint.` : null;
  const learn = state && state.session && state.session.Shard && state.session.HasEnergy ? `A shard of the ${state.session.Shard.Mode} rift lies at ${state.session.Shard.Clue}` : null;
  const sn = state && state.session && state.session.Snare;
  const snared = sn ? `Snared: ${sn.Label}${sn.Creature ? ` (you sense as a ${sn.Creature})` : ""} — ${sn.Escape}, or go home.` : null;
  const odd = state && state.session && state.session.Journal && (state.session.Journal.New || []).length
    ? "📷 Something here isn't in your field journal yet: press P, or the camera." : null;
  const said = speech && performance.now() < speech.until ? speech.text.replace(/\n+🏅.*$/s, "") : null;
  const meet = world.self && !world.self.spoken ? "Someone here looks just like you. Walk up to them." : null;
  const text = collapseHint() || said || (p ? `${p.title} — ${p.peek}` : meet || snared || goal || hunt || shardHunt || clue || odd || learn || "Walk with W A S D or the arrows, drag to look. Walk into a rift or a gate to take it, or click one.");
  if (peekEl.textContent !== text) peekEl.textContent = text;
  peekEl.classList.toggle("ahead", !!p);
}

// clueHint, while a clue is still to solve, sets the clue beside what is
// seen where you stand, so you can tell when they match.
function clueHint(sess) {
  if (!sess || !sess.Objectives) return null;
  const o = sess.Objectives[sess.ObjectivesDone || 0];
  if (!o || !o.Artefact || o.Solved || sess.Carrying) return null;
  const clue = (o.Label || "").split(" — ").slice(1).join(" — ");
  const here = (sess.Scene || []).map((n) => n.Text).join(" ") || "Nothing out of the ordinary.";
  return `The clue: ${clue}  Here: “${here}” (A rift's glimpse shows what lies beyond it; or type hint, for 25.)`;
}

function drawNotice(text) {
  const W = canvas.width;
  ctx.save();
  ctx.font = "600 15px ui-sans-serif, system-ui, sans-serif";
  const w = Math.min(W - 24, ctx.measureText(text).width + 28);
  ctx.fillStyle = notice && notice.good ? "rgba(8,22,16,0.85)" : "rgba(20,8,14,0.85)"; ctx.fillRect(W / 2 - w / 2, 14, w, 34);
  ctx.fillStyle = notice && notice.good ? "#9ff0c4" : "#ff8fb8"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, W / 2, 31, W - 40);
  ctx.restore();
}

// ── Input ────────────────────────────────────────────────────────────────────

const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"]);
const typing = (e) => { const t = e.target; return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable); };

window.addEventListener("keydown", (e) => {
  if (!isActive("world") || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  const help = document.getElementById("help-modal");
  if (help && !help.classList.contains("hidden")) return;
  if (e.code === "KeyP" && !e.repeat) { photograph(); return; }
  if (!MOVE_KEYS.has(e.code)) return;
  keys.add(e.code);
  if (e.code.startsWith("Arrow")) e.preventDefault();
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => { keys.clear(); pad.clear(); });

// Drag to look; a click (a press that barely moved) picks what is under it.
// A mouse turns the way it moves. A finger pushes the scene instead: drag
// left and the view swings right, drag down and it tilts up.
let drag = null;
if (canvas) {
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId, sign: e.pointerType === "touch" ? -1 : 1 };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX; drag.y = e.clientY;
    player.yaw += drag.sign * dx * 0.006;
    player.pitch = Math.max(-1.2, Math.min(1.25, player.pitch - drag.sign * dy * 0.005));
  });
  canvas.addEventListener("pointerup", (e) => {
    const was = drag;
    drag = null;
    if (!was || was.moved > 6) return;
    pick(e);
  });
  canvas.addEventListener("pointercancel", () => { drag = null; });
}

// route plans the way to (x, z): round walls, trees and the like, and round
// every portal but the one you are making for.
function route(x, z, portal) {
  const small = !!world.bounds.r;
  return findPath(world, player, { x, z }, { avoid: world.portals.filter((q) => q !== portal), clear: small ? 0.5 : 1.5, radius: small ? 0.2 : RADIUS + 0.05 });
}

// walkTo sets off for a portal, round anything in the way.
function walkTo(p) {
  target = { x: p.x, z: p.z, portal: p, via: route(p.x, p.z, p) };
  armed = true;
}

// pick walks you to what you clicked: into a portal, or to a spot on the
// ground.
function pick(e) {
  if (!world) return;
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * canvas.width, y = ((e.clientY - r.top) / r.height) * canvas.height;
  for (let i = hits.length - 1; i >= 0; i--) {
    if (!pointInPolygon(x, y, hits[i].screen)) continue;
    if (hits[i].tag.startsWith("portal:")) {
      const p = world.portals[+hits[i].tag.slice(7)];
      walkTo(p);
      return;
    }
    break;
  }
  // The ground under the pointer: cast a ray from the eye to the land.
  const cam = camera([player.x, eyeAt(performance.now()), player.z], player.yaw, player.pitch, FOV, canvas.width, canvas.height);
  const cxr = (x - canvas.width / 2) / cam.f, cyr = -(y - canvas.height / 2) / cam.f;
  const dyc = cyr * cam.cp + cam.sp, zf = -cyr * cam.sp + cam.cp;
  // Along the ray from the eye until it meets the land.
  const dx = cxr * cam.cy + zf * cam.sy, dz = -cxr * cam.sy + zf * cam.cy, y0 = cam.pos[1];
  let k = -1;
  for (let s = 0.5; s < 160; s += s < 20 ? 0.25 : 1) {
    if (y0 + dyc * s <= world.heightAt(player.x + dx * s, player.z + dz * s)) { k = s; break; }
  }
  if (k < 0) return;
  const tx = player.x + dx * k, tz = player.z + dz * k;
  target = { x: tx, z: tz, via: route(tx, tz, null) };
}

// The ambience follows the header's mute button.
document.getElementById("mute")?.addEventListener("click", () => sound.follow());

if (padEl) {
  for (const b of padEl.querySelectorAll("[data-pad]")) {
    const dir = b.dataset.pad;
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); pad.add(dir); b.setPointerCapture(e.pointerId); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => pad.delete(dir));
  }
}

// ── The view ─────────────────────────────────────────────────────────────────

// resize keeps the drawing buffer near the view's size, smaller where an
// observer's way of seeing has to touch every pixel.
function resize() {
  if (!canvas || !active) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const heavy = world && world.look.observer && SEEING[world.look.observer];
  const k = Math.min(1, (heavy ? 640 : 1100) / w) * QUALITY[quality].scale;
  const cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
}
if (typeof ResizeObserver === "function" && canvas) new ResizeObserver(resize).observe(canvas);

const minimap = (show) => {
  const map = findView("map");
  if (map && map.minimap) map.minimap(show);
};

registerView({
  id: "world",
  label: "walk",
  icon: "🚶",
  root,
  show: () => {
    active = true;
    sound.start();
    minimap(true);
    resize();
    last = 0;
    if (!raf) raf = requestAnimationFrame(frame);
  },
  hide: () => {
    active = false;
    sound.stop();
    keys.clear(); pad.clear();
    minimap(false);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  },
});

// For tests and debugging: where you stand and what is around you, and
// walkInto(command), which walks you into that move's portal as clicking it
// would.
if (root) {
  root.walkState = () => ({
    player: { ...player },
    portals: world ? world.portals.map(({ title, command, x, z, yaw, w, kind, mode, sealed }) => ({ title, command, x, z, yaw, w, kind, mode, sealed: !!sealed })) : [],
    shard: world && world.shard ? { x: world.shard.x, z: world.shard.z, mode: world.shard.mode } : null,
    self: world && world.self ? { x: world.self.x, z: world.self.z, spoken: world.self.spoken } : null,
    visuals: world ? [...world.look.vis] : [],
    beacon: way && way.portal ? way.portal.command : null,
    weather: world && world.weather ? world.weather.kind : null,
    life: { strollers: (live.strollers || []).length, birds: (live.birds || []).length, figures: (live.strollers || []).some((p) => p.s.hidden) },
    previews: shown.map((pv) => pv.portal.command),
    artefact: world && world.artefact ? { x: world.artefact.x, z: world.artefact.z, name: world.artefact.name, kind: world.artefact.kind } : null,
    pending, armed, keys: [...keys], renderer: gl3d ? gl3d.kind || "webgl" : "canvas", quality, frameMs: Math.round(frameMs),
    underfoot: world ? underfoot() : null, space: world ? world.space : null,
    eye: world ? +(eyeAt(performance.now()) - world.heightAt(player.x, player.z)).toFixed(2) : null,
  });
  root.walkInto = (command) => {
    const p = world && world.portals.find((q) => q.command === command);
    if (!p) return false;
    walkTo(p);
    return true;
  };
  // walkPose stands you somewhere exactly (x, z, yaw, pitch; any left out
  // stay), for tests and screenshots that must see the same view each time.
  root.walkPose = (pose) => {
    for (const k of ["x", "z", "yaw", "pitch"]) if (Number.isFinite(pose[k])) player[k] = pose[k];
    target = null;
  };
}
