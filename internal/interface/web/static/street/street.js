// @ts-check
// Onto Reality Map — the street view (the default): one street corner by
// home, path-traced ahead of time (tools/street-art/), which stays put while
// reality changes round it. It is a game of its own, apart from the walk: no
// energy, quest or walking. Drift and see what has changed, tap each change you
// can find, and every few finds unlock another move (game.js). Its reality and
// finds are kept in this browser; the server only describes a reality.

import { escapeHtml, modeStyle, TRANSITIONS_BY_COST } from "../logic.js";
import { isActive, registerView } from "../views.js";
import { observerChips, typingFirst } from "../ui.js";
import { lookFor, rng } from "../look.js";
import { SEEING, seePixels } from "../seeing.js";
import { SENSES } from "./senses.js";
import { pictureFor, unpainted, weatherFor, WEATHERS, DECAY_TILE, breakdown, decayed, drift, drifted } from "./pick.js";
import { drawWeather } from "./weather.js";
import { H, KEYS, SCREENS, W, WATER } from "./layout.js";
import { OVERLAYS } from "./overlays.js";
import { DRAWN } from "./drawn.js";
import { ERAS, ERA_FINDS, FRONTS } from "./eras.js";
import * as game from "./game.js";
import { chime, drawFound } from "./mark.js";

const SAVE_KEY = "onto.street.v1";

// ?weather=rain tries a weather on, whatever the day's is.
const asked_for = new URLSearchParams(location.search).get("weather");
const weather = WEATHERS.includes(asked_for || "") ? String(asked_for) : weatherFor(new Date());

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const rootEl = $("street-view");
const canvas = /** @type {HTMLCanvasElement} */ ($("street-picture"));
const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
const notesEl = $("street-notes");
const moreEl = $("street-more");
const splitEl = $("street-split");
const askEl = $("street-ask");
const movesEl = $("street-moves");
const homeEl = $("street-home");
const addressEl = $("street-address");

const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** @param {number} w @param {number} h */
const sheet = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const context = (c) => /** @type {CanvasRenderingContext2D} */ (c.getContext("2d", { willReadFrequently: true }));

// ── The pictures ─────────────────────────────────────────────────────────────

// Loaded on first showing, so a player who prefers another view never
// fetches them.
const images = new Map();
function image(name, type = "jpg") {
  let img = images.get(name);
  if (!img) {
    img = new Image();
    img.onload = () => { stills.clear(); paintedSet = null; draw(); };
    img.src = `street/${name}.${type}`;
    images.set(name, img);
  }
  return img;
}
const ready = (img) => img.complete && img.naturalWidth > 0;

// ── What to draw ─────────────────────────────────────────────────────────────

// Every change that can be found.
const PLACES = { ...OVERLAYS, ...DRAWN, ...ERA_FINDS };

// tell says what a change is: the server's words, or for a period's, its own.
const tell = (visual) => scene.Changes[visual] || ERA_FINDS[visual]?.text || "";

// shot is everything about the reality the picture depends on.
function shot(sess, notes, journey) {
  const L = lookFor({ ...sess, Scene: notes });
  const visuals = notes.flatMap((n) => n.Visuals || []);
  const key = pictureFor(visuals);
  return {
    key,
    visuals,
    journey,
    sim: (sess && sess.Simulation) || 0,
    consensus: (sess && sess.Consensus) || 0,
    seeing: L.observer && (L.observer in SEEING || L.observer in SENSES) ? L.observer : null,
    other: unpainted(sess, visuals),
    spots: [...visuals.filter((v) => v in PLACES), ...Object.keys(ERAS[key] || {})],
  };
}

// stamp draws a change's cut-out where it belongs.
function stamp(g, visual) {
  const img = image(`o_${visual}`, "webp"), p = OVERLAYS[visual];
  if (ready(img)) g.drawImage(img, p.x, p.y, p.w, p.h);
  return ready(img);
}

// cover draws what stands nearer than the cut-outs back over them, and then
// those that belong on top of it.
function cover(g, v) {
  const onTop = FRONTS[v.key];
  if (!onTop) return true;
  const img = image(`f_${v.key}`, "webp");
  if (ready(img)) g.drawImage(img, 0, 0, W, H);
  return onTop.filter((visual) => v.spots.includes(visual)).every((visual) => stamp(g, visual)) && ready(img);
}

// The further consensus drifts, the less the street agrees with itself. The
// pieces come from the untouched picture, and cut-outs are stamped on after.
function slide(g, img, level, visuals, journey) {
  for (const { from: [x, y, w, h], to: [tx, ty, tw, th], flip, alpha } of drifted(level, visuals, journey)) {
    g.save();
    g.globalAlpha = alpha || 1;
    g.translate(tx + (flip === "x" ? tw : 0), ty + (flip === "y" ? th : 0));
    g.scale(flip === "x" ? -1 : 1, flip === "y" ? -1 : 1);
    g.drawImage(img, x, y, w, h, 0, 0, tw, th);
    g.restore();
  }
}

// What is only there while someone is looking comes and goes; a still picture
// (a bat's, or another creature's) holds it.
const flickers = (v, visual) => visual === "unobserved" && !calm && !v.seeing;

// A still is the unmoving part of a shot, made once: the picture, its cut-outs,
// and the observer's way of seeing it.
const stills = new Map();
function still(v) {
  const id = [v.key, v.journey, v.sim > 0, v.consensus, v.seeing, v.other.join(), v.visuals.join()].join("|");
  let c = stills.get(id);
  if (c) return c;
  const img = image(`p_${v.key}`);
  c = sheet(W, H);
  const g = context(c);
  g.fillStyle = "#0d0f1a";
  g.fillRect(0, 0, W, H);
  if (!ready(img)) return c;
  g.drawImage(img, 0, 0, W, H);
  slide(g, img, v.consensus, v.visuals, v.journey);
  let whole = true;
  for (const visual of v.spots) if (visual in OVERLAYS && !flickers(v, visual)) whole = stamp(g, visual) && whole;
  whole = cover(g, v) && whole;
  if (v.other.length) {
    // Not painted yet: a cast says something is off; the notes say what.
    g.globalCompositeOperation = "color";
    g.globalAlpha = 0.55;
    g.fillStyle = v.other.includes("time") ? "#a07848" : "#6a3fd0";
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
  }
  if (v.seeing && v.seeing !== "echo" && v.seeing in SEEING) seePixels(g, SEEING[v.seeing]);
  if (stills.size >= 6) stills.clear();
  if (whole) stills.set(id, c);
  return c;
}

const noise = rng(20260101);
const DROPS = Array.from({ length: 170 }, () => [noise() * 1100, noise() * H]);

// paint draws a shot at time t (seconds) onto g, a W×H surface. screen is
// what the set in the window shows.
function paint(g, v, t, screen) {
  const src = still(v);
  g.drawImage(src, 0, 0);
  const flood = v.key === "flood";
  if (flood && !calm) {
    // The water moves, only below where it meets the houses.
    g.save();
    g.beginPath();
    WATER.forEach(([x, y], i) => (i ? g.lineTo(x, y + 4) : g.moveTo(x, y + 4)));
    g.lineTo(W + 100, H);
    g.lineTo(-100, H);
    g.clip();
    const top = Math.min(...WATER.map((p) => p[1]));
    for (let y = top; y < H; y += 5) {
      g.drawImage(src, 0, y, W, 5, Math.sin(t * 1.8 + y * 0.11) * (1 + ((y - top) / (H - top)) * 4), y, W, 5);
    }
    g.restore();
  }
  const set = SCREENS[v.key];
  for (const visual of v.spots) {
    if (!flickers(v, visual)) continue;
    g.globalAlpha = Math.max(0, Math.min(1, 0.5 + Math.sin(t * 0.9) * 1.6));
    stamp(g, visual);
    g.globalAlpha = 1;
    cover(g, v);
  }
  if (screen) g.drawImage(screen, set.x, set.y, set.w, set.h);
  if (v.seeing && v.seeing in SENSES) {
    g.save();
    SENSES[v.seeing](g, src, calm ? 0 : t, image(`p_${v.key}`));
    g.restore();
  }
  if (flood && !calm) {
    g.strokeStyle = "rgba(205,215,255,0.22)";
    g.lineWidth = 1.2;
    g.beginPath();
    for (const [dx, dy] of DROPS) {
      const x = ((dx + t * 60) % 1100) - 80, y = (dy + t * 1100) % H;
      g.moveTo(x, y);
      g.lineTo(x - 6, y + 26);
    }
    g.stroke();
  }
  // A flooded street has its own rain.
  if (!flood) drawWeather(g, weather, calm ? 0 : t);
  if (v.sim > 1) decay(g, v, src, t);
  if (v.visuals.includes("texture-pop")) unsharpen(g, t);
  if (v.visuals.includes("sky-grid")) {
    g.strokeStyle = "rgba(110,255,220,0.22)";
    g.lineWidth = 1.5;
    g.beginPath();
    for (let x = 0; x <= W; x += 60) { g.moveTo(x, 0); g.lineTo(x, 200); }
    for (let y = 0; y <= 200; y += 40) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
  }
  if (v.sim > 0) {
    g.fillStyle = "rgba(0,20,30,0.14)";
    for (let y = 0; y < H; y += 7) g.fillRect(0, y, W, 2);
    if (!calm && Math.sin(t * 1.7) > 0.82) {
      for (let i = 0; i < 7; i++) {
        const y = ((i * 397 + Math.floor(t * 9) * 131) % H);
        g.drawImage(src, 0, y, W, 18, ((i % 3) - 1) * 45, y, W, 18);
      }
    }
  }
}

// Faraway textures stay coarse, sharpening now and then.
const coarse = sheet(10, 20);
function unsharpen(g, t) {
  const [x, y, w, h] = DRAWN["texture-pop"].hit;
  context(coarse).drawImage(g.canvas, x, y, w, h, 0, 0, 10, 20);
  g.imageSmoothingEnabled = false;
  g.globalAlpha = calm ? 1 : Math.max(0, Math.min(1, 0.7 + Math.sin(t * 1.3) * 1.5));
  g.drawImage(coarse, 0, 0, 10, 20, x, y, w, h);
  g.globalAlpha = 1;
  g.imageSmoothingEnabled = true;
}

// The wireframe of a still, made once: what shows where the picture has
// stopped being drawn.
const wires = new WeakMap();
function wire(src) {
  let c = wires.get(src);
  if (c) return c;
  c = sheet(W, H);
  const g = context(c);
  g.drawImage(src, 0, 0);
  seePixels(g, (r, gr, b, l, edge) => (edge > 14 ? [90, 255, 190] : [3, 12, 14]));
  wires.set(src, c);
  return c;
}

// decay drops tiles of the picture to wireframe, more the deeper the sim.
function decay(g, v, src, t) {
  // What can be spotted stays drawn, apart from the grid, which is the sky.
  const keep = v.spots.filter((s) => s !== "sky-grid").map((s) => PLACES[s].hit);
  const tiles = decayed(v.sim, W, H, keep, undefined, v.journey);
  if (!tiles.length) return;
  const lines = wire(src), n = DECAY_TILE;
  tiles.forEach(([x, y], i) => {
    // Now and then a gone tile slips sideways.
    const slip = !calm && v.sim >= 4 && Math.sin(t * 2.3 + i * 7.1) > 0.96 ? 12 : 0;
    g.drawImage(lines, x, y, n, n, x + slip, y, n, n);
  });
}

// What the set shows: the next layer down.
const setCanvas = sheet(300, 400);
let paintedSet = null;
function screenFor(v) {
  const id = `${v.key}|${v.sim}`;
  if (paintedSet !== id) {
    const g = context(setCanvas);
    g.setTransform(1 / 3, 0, 0, 1 / 3, 0, 0);
    const next = { key: v.key, sim: v.sim + 1, consensus: 0, seeing: null, other: [], spots: [], visuals: [] };
    paint(g, next, 0, null);
    if (ready(image(`p_${v.key}`))) paintedSet = id;
  }
  return setCanvas;
}

// ── A bat: outlines, lit where an echo has just passed ──────────────────────

const edges = sheet(450, 600), mask = sheet(450, 600);
let edgesOf = null, pinged = 0, ping = { x: 450, y: 900 };
function echo(g, v, t) {
  const src = still(v);
  if (edgesOf !== src) {
    edgesOf = src;
    const e = context(edges);
    e.setTransform(1, 0, 0, 1, 0, 0);
    e.drawImage(src, 0, 0, 450, 600);
    seePixels(e, (r, gr, b, l, edge) => (edge > 16 ? [130, 240, 255] : [2, 4, 11]));
  }
  if (t - pinged > 3.2) pinged = t;
  const age = calm ? 3 : t - pinged, r = age * 360;
  const m = context(mask);
  m.globalCompositeOperation = "source-over";
  m.drawImage(edges, 0, 0);
  if (!calm) {
    m.globalCompositeOperation = "destination-in";
    const fade = m.createRadialGradient(ping.x / 2, ping.y / 2, Math.max(0, r - 420), ping.x / 2, ping.y / 2, r + 20);
    fade.addColorStop(0, "rgba(0,0,0,0.35)");
    fade.addColorStop(0.9, "#000");
    fade.addColorStop(1, "rgba(0,0,0,0.08)");
    m.fillStyle = fade;
    m.fillRect(0, 0, 450, 600);
  }
  g.fillStyle = "#02040b";
  g.fillRect(0, 0, W, H);
  g.drawImage(mask, 0, 0, W, H);
}

// ── Putting it on screen ─────────────────────────────────────────────────────

const front = sheet(W, H), other = sheet(W, H);
let now = null;    // the shot being shown
let cross = null;  // the crossing under way, from one shot to the next
let split = false; // waiting for the player to stay or cross
let frame = 0;

function compose(target, v, t) {
  const g = context(target);
  if (v.seeing === "echo") echo(g, v, t);
  else paint(g, v, t, screenFor(v));
}

// fit places the whole picture in the canvas, so that no change to be found
// is cut off. It sits at the foot, leaving any spare room above for the notes.
function fit(cw, ch) {
  const s = Math.min(cw / W, ch / H);
  return { s, x: (cw - W * s) / 2, y: ch - H * s };
}

function draw(ms = performance.now()) {
  if (!now || !isActive("street")) return;
  const t = ms / 1000;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  if (!cw || !ch) return;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  const f = fit(cw, ch);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  ctx.translate(f.x, f.y);
  ctx.scale(f.s, f.s);
  compose(front, now, t);

  if (cross) {
    const k = Math.min(1, (ms - cross.at) / cross.ms), e = k * k * (3 - 2 * k);
    compose(other, cross.from, t);
    if (cross.dive) {
      // Into the set (or back out of it): zoom between the whole street and
      // the window, the far side drawn inside the screen.
      const out = cross.dive < 0;
      const outer = out ? front : other, inner = out ? other : front;
      const set = SCREENS[out ? now.key : cross.from.key];
      const z = out ? 1 - e : e, big = W / set.w, m = (Math.pow(big, z) - 1) / (big - 1);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.clip();
      ctx.translate(-set.x * big * m, -set.y * big * m);
      ctx.scale(1 + (big - 1) * m, 1 + (big - 1) * m);
      ctx.drawImage(outer, 0, 0);
      ctx.drawImage(inner, set.x, set.y, set.w, set.h);
      ctx.restore();
    } else {
      // A blink: out to black and back, so no change is seen arriving.
      ctx.drawImage(k < 0.5 ? other : front, 0, 0);
      ctx.globalAlpha = 1 - Math.abs(2 * k - 1);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (k >= 1) cross = null;
  } else if (split) {
    // The next branch, leaning out of this one: left stays, right crosses.
    // It only doubles this one: what differs there is for crossing to find.
    compose(other, now, t);
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.drawImage(front, -40, 0);
    ctx.drawImage(other, 40, 0);
    ctx.globalAlpha = 0.8;
    ctx.drawImage(front, 0, 0, W / 2, H, 0, 0, W / 2, H);
    ctx.drawImage(other, W / 2, 0, W / 2, H, W / 2, 0, W / 2, H);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.fillRect(W / 2 - 2, 0, 4, H);
    ctx.restore();
  } else {
    ctx.drawImage(front, 0, 0);
    drawFound(ctx, PLACES, now.spots.filter((v) => play.found.includes(v)), tapped.visual, t - tapped.at, calm);
  }
}

let tapped = { visual: "", at: 0 }; // the change last touched, and when

function tick(ms) {
  draw(ms);
  frame = requestAnimationFrame(tick);
}

function setSplit(on) {
  split = on;
  splitEl.hidden = !on;
}

// ── The page round the picture ───────────────────────────────────────────────

let saved = null;
try { saved = localStorage.getItem(SAVE_KEY); } catch { /* private window */ }
let play = game.restore(saved);
let scene = { Notes: [], Changes: {} };
let said = "";    // the line under the notes: a find, or what a lock needs
let asked = 0;    // the latest scene asked for, so a slow reply can't undo it
let busy = false; // a scene is on its way
let returning = false; // rewinding home by itself

const PAINTED = Object.keys(PLACES).length;

function renderPage() {
  const spots = (now && now.spots) || [];
  const here = spots.filter((v) => play.found.includes(v)).length;
  const lines = [];
  for (const n of scene.Notes || []) {
    const st = modeStyle(n.Mode);
    const label = `<b style="color:rgb(${st.rgb})">${escapeHtml(n.Label)}</b> `;
    // What can be spotted isn't told until it has been.
    const spotting = (n.Visuals || []).some((v) => v in PLACES);
    const text = spotting
      ? n.Visuals.filter((v) => play.found.includes(v)).map(tell).join(" ") || "Something has changed."
      : n.Text;
    lines.push(`<li>${label}${escapeHtml(text)}</li>`);
  }
  const slid = drift(play.consensus);
  if (slid) lines.push(`<li class="street-deep">${slid}</li>`);
  const gone = breakdown(play.simulation);
  if (gone) lines.push(`<li class="street-deep">${gone}</li>`);
  if (here < spots.length) lines.push(`<li class="street-hunt">Tap what's different: ${here} of ${spots.length} found here.</li>`);
  else if (spots.length) lines.push('<li class="street-hunt">All found here. Drift again for more.</li>');
  else if (!lines.length) lines.push('<li class="street-hunt">Drift with consensus, then tap what changed.</li>');
  if (weather !== "clear") lines.push(`<li class="street-found">today: ${weather}</li>`);
  if (said) lines.push(`<li class="street-said">${escapeHtml(said)}</li>`);
  lines.push(`<li class="street-found street-count">found ${play.found.filter((v) => v in PLACES).length} of ${PAINTED} across all realities</li>`);
  notesEl.innerHTML = lines.join("");
  canvas.setAttribute("aria-label", "A street corner by home");
  const address = String(scene.Address || "onto://").replace(/^onto:\/\//, "");
  addressEl.innerHTML = `onto<span>://</span><b>${escapeHtml(address)}</b>`;

  const open = game.unlocked(play);
  const moves = TRANSITIONS_BY_COST.map((t) => {
    const sealed = !open.includes(t.mode);
    const next = sealed && t.mode === game.LADDER[open.length - game.OPEN.length];
    return `<button type="button" class="street-move${sealed ? " sealed" : ""}" data-mode="${t.mode}" title="${escapeHtml(t.what)}">` +
      `<i aria-hidden="true">${sealed ? "🔒" : t.icon}</i><b>${escapeHtml(t.label)}</b>` +
      `${next ? `<small>${game.toNext(play)} more to find</small>` : ""}</button>`;
  });
  movesEl.innerHTML = moves.join("");
  // Ways home, in a row of their own so they are never scrolled out of sight.
  homeEl.hidden = !returning && !game.away(play);
  homeEl.innerHTML = returning
    ? '<button type="button" data-stop><b>✋ stop here</b></button>'
    : '<button type="button" data-rewind><b>↩ rewind</b></button><button type="button" data-home><b>🏠 return home</b></button>';
}

function keep() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(play)); } catch { /* not kept */ }
}

// enter takes the street to the reality next describes, crossing over to it.
async function enter(next, animate = true) {
  const mine = ++asked;
  busy = true;
  let reply;
  try {
    const res = await fetch(`/api/scene?${game.query(next)}`);
    if (!res.ok) throw new Error(res.statusText);
    reply = await res.json();
  } catch {
    if (mine === asked) { busy = false; said = "Couldn't reach the server. Try again."; renderPage(); }
    return;
  }
  if (mine !== asked) return;
  busy = false;
  play = { ...next, found: play.found };
  scene = reply;
  said = "";
  keep();
  const to = shot(game.asSession(play), scene.Notes || [], play.journey);
  if (animate && now && isActive("street") && !calm) {
    const dive = Math.sign(to.sim - now.sim);
    cross = { from: now, at: performance.now(), ms: dive ? 2200 : 800, dive };
  }
  now = to;
  setSplit(false);
  askEl.innerHTML = "";
  renderPage();
  // What is on the canvas, for tests and debugging.
  rootEl.dataset.picture = to.key;
  rootEl.dataset.weather = weather;
  rootEl.dataset.spots = to.spots.join(" ");
  rootEl.dataset.seeing = to.seeing || "";
  draw();
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// goHome rewinds by itself until the street is home, a few long strides at
// most, unless stopped.
async function goHome() {
  returning = true;
  renderPage();
  const stride = Math.max(1, Math.ceil(play.trail.length / 6));
  while (returning && isActive("street") && game.away(play)) {
    let next = play;
    for (let i = 0; i < stride && game.away(next); i++) next = game.rewind(next);
    const before = play;
    await enter(next);
    if (play === before) break; // no reply
    do await pause(150); while (cross && isActive("street"));
    await pause(350);
  }
  returning = false;
  if (!game.away(play)) { play = game.home(play); keep(); }
  renderPage();
}

// askValue offers the observers, or a date, for the moves that need one.
function askValue(mode) {
  const observer = mode === "observer";
  askEl.innerHTML =
    (observer ? observerChips(play.observer || "Human") : "") +
    `<form>${observer
      ? '<input name="v" placeholder="or type any observer" aria-label="Observer" autocomplete="off" maxlength="40" required>'
      : '<input name="v" type="datetime-local" step="1" aria-label="Date and time" required>'}` +
    `<button type="submit">${observer ? "observe 👁" : "time ⏱"}</button></form>`;
  const form = /** @type {HTMLFormElement} */ (askEl.querySelector("form"));
  const input = /** @type {HTMLInputElement} */ (form.querySelector("input"));
  if (typingFirst()) input.focus();
  const observe = (name) => enter(game.move(play, { observer: /^human$/i.test(name) ? "" : name }));
  askEl.querySelectorAll("[data-observer]").forEach((b) => {
    /** @type {HTMLElement} */ (b).onclick = () => observe(/** @type {HTMLElement} */ (b).dataset.observer || "");
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    if (observer) { observe(v); return; }
    const d = new Date(v);
    if (!isNaN(d.getTime())) enter(game.move(play, { time: d.toISOString().replace(/\.\d{3}Z$/, "Z") }));
  });
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); askEl.innerHTML = ""; } });
}

movesEl.addEventListener("click", (e) => {
  const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest("button"));
  if (!btn || cross || busy || returning) return;
  setSplit(false);
  askEl.innerHTML = "";
  const { mode } = btn.dataset;
  if (!mode) return;
  if (!game.unlocked(play).includes(mode)) {
    const next = game.LADDER[game.unlocked(play).length - game.OPEN.length];
    said = mode === next
      ? `Find ${game.toNext(play)} more changes to unlock this.`
      : "Unlock the moves before this one first.";
    renderPage();
    return;
  }
  if (mode === "observer" || mode === "time") { askValue(mode); return; }
  // A shift shows the other branch first.
  if (mode === "quantum") { setSplit(true); return; }
  enter(game.forward(play, mode));
});
moreEl.addEventListener("click", () => {
  const open = notesEl.classList.toggle("open");
  moreEl.setAttribute("aria-expanded", String(open));
  moreEl.textContent = open ? "✕ less" : "ⓘ more";
});
homeEl.addEventListener("click", (e) => {
  const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest("button"));
  if (!btn) return;
  // Stopping works mid-crossing; the rest waits for it to finish.
  if (btn.hasAttribute("data-stop")) { returning = false; return; }
  if (cross || busy || returning) return;
  setSplit(false);
  askEl.innerHTML = "";
  if (btn.hasAttribute("data-rewind")) enter(game.rewind(play));
  else if (btn.hasAttribute("data-home")) goHome();
});
splitEl.addEventListener("click", (e) => {
  const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest("button"));
  if (!btn) return;
  setSplit(false);
  if (btn.dataset.choice === "cross") enter(game.forward(play, "quantum"));
});

// A tap on the picture: an echo for a bat, and a find if a change is there.
canvas.addEventListener("pointerdown", (e) => {
  const box = canvas.getBoundingClientRect(), f = fit(box.width, box.height);
  const x = (e.clientX - box.left - f.x) / f.s, y = (e.clientY - box.top - f.y) / f.s;
  ping = { x, y };
  pinged = performance.now() / 1000;
  if (!now || cross || split || busy) return;
  // Something new first; else one already found says what it was again.
  const hidden = game.hitAt(PLACES, now.spots.filter((v) => !play.found.includes(v)), x, y);
  const visual = hidden || game.hitAt(PLACES, now.spots, x, y);
  if (!visual) return;
  tapped = { visual, at: performance.now() / 1000 };
  chime(Boolean(hidden));
  if (calm) {
    // Nothing is moving to redraw it, or to take the flash away again.
    draw();
    setTimeout(() => draw(), 2100);
  }
  if (!hidden) {
    said = tell(visual);
    renderPage();
    return;
  }
  const before = game.unlocked(play);
  play = { ...play, found: [...play.found, visual] };
  keep();
  const gained = game.unlocked(play).find((m) => !before.includes(m));
  const move = gained && TRANSITIONS_BY_COST.find((t) => t.mode === gained);
  said = `Found: ${tell(visual)}${move ? ` You can now use ${move.label}.` : ""}`;
  renderPage();
});

// ── The view ─────────────────────────────────────────────────────────────────

registerView({
  id: "street",
  label: "street",
  icon: "🏘",
  root: rootEl,
  leave: "Leave the street and walk about in 3D? The walk is a separate game. Your street is kept.",
  show: () => {
    for (const k of KEYS) image(`p_${k}`);
    for (const visual of Object.keys(OVERLAYS)) image(`o_${visual}`, "webp");
    if (!frame) frame = requestAnimationFrame(tick);
    enter(play, false);
  },
  hide: () => {
    cancelAnimationFrame(frame);
    frame = 0;
    cross = null;
    returning = false;
    setSplit(false);
  },
});
