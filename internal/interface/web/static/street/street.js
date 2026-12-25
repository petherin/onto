// @ts-check
// Onto Reality Map — the street view (the default): one street corner by
// home, path-traced ahead of time (tools/street-art/), which stays put while
// reality changes round it. Each kind of move crosses over its own way: a
// quantum shift splits the picture for you to choose, a simulation is entered
// through the set in the shop window, and other observers see it with their
// own eyes. The buttons run the game's own commands, so costs, locks and
// refusals are the same as everywhere else.
//
// Only the one corner is painted. Elsewhere the view says where you are and
// offers the walk, and the server's scene notes always say what differs.

import { axisActive, escapeHtml, isPhysical, modeStyle, placeName, TRANSITIONS_BY_COST } from "../logic.js";
import { runMove, state } from "../api.js";
import { isActive, on, registerView, switchTo } from "../views.js";
import { observerChips, typingFirst } from "../ui.js";
import { lookFor, rng } from "../look.js";
import { SEEING, seePixels } from "../seeing.js";
import { pictureFor, unpainted } from "./pick.js";
import { FLOWERS, H, KEYS, SCREENS, SIGN, W, WATER } from "./layout.js";

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const rootEl = $("street-view");
const canvas = /** @type {HTMLCanvasElement} */ ($("street-picture"));
const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
const notesEl = $("street-notes");
const awayEl = $("street-away");
const splitEl = $("street-split");
const askEl = $("street-ask");
const movesEl = $("street-moves");
const doorsEl = $("street-doors");

const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** @param {number} w @param {number} h */
const sheet = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const context = (c) => /** @type {CanvasRenderingContext2D} */ (c.getContext("2d", { willReadFrequently: true }));

// ── The pictures ─────────────────────────────────────────────────────────────

// Loaded on first showing, so a player who prefers another view never
// fetches them.
const images = new Map();
function image(name) {
  let img = images.get(name);
  if (!img) {
    img = new Image();
    img.onload = () => { stills.clear(); paintedSet = null; draw(); };
    img.src = `street/${name}.jpg`;
    images.set(name, img);
  }
  return img;
}
const ready = (img) => img.complete && img.naturalWidth > 0;

// ── What to draw ─────────────────────────────────────────────────────────────

// shot is everything about the session the picture depends on.
function shot(sess) {
  const L = lookFor(sess);
  return {
    key: pictureFor(sess),
    sim: (sess && sess.Simulation) || 0,
    consensus: (sess && sess.Consensus) || 0,
    seeing: L.observer && L.observer in SEEING ? L.observer : null,
    other: unpainted(sess),
  };
}

// A still is the unmoving part of a shot, made once: the picture, the sim's
// unloaded sign, and the observer's way of seeing it.
const stills = new Map();
function still(v) {
  const id = [v.key, v.sim > 0, v.seeing, v.other.join()].join("|");
  let c = stills.get(id);
  if (c) return c;
  const img = image(`p_${v.key}`);
  const sign = v.sim > 0 ? image(`s_${v.key}`) : null;
  c = sheet(W, H);
  const g = context(c);
  g.fillStyle = "#0d0f1a";
  g.fillRect(0, 0, W, H);
  if (!ready(img) || (sign && !ready(sign))) return c;
  g.drawImage(img, 0, 0, W, H);
  if (sign) g.drawImage(sign, SIGN.x, SIGN.y, SIGN.w, SIGN.h);
  if (v.other.length) {
    // Not painted yet: a cast says something is off; the notes say what.
    g.globalCompositeOperation = "color";
    g.globalAlpha = 0.55;
    g.fillStyle = v.other.includes("time") ? "#a07848" : "#6a3fd0";
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
  }
  if (v.seeing && v.seeing !== "echo") seePixels(g, SEEING[v.seeing]);
  if (stills.size >= 6) stills.clear();
  stills.set(id, c);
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
  if (screen) g.drawImage(screen, set.x, set.y, set.w, set.h);
  if (v.seeing === "ultraviolet" && !flood) {
    for (const [x, y] of FLOWERS) {
      const glow = g.createRadialGradient(x, y, 0, x, y, 22);
      glow.addColorStop(0, "rgba(255,246,120,0.85)");
      glow.addColorStop(1, "rgba(255,246,120,0)");
      g.fillStyle = glow;
      g.fillRect(x - 22, y - 22, 44, 44);
    }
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
  if (v.consensus > 0 && !calm) {
    // Drifting: nothing quite stays put, more so the further you go.
    const amp = Math.min(v.consensus, 4) * 3;
    for (let y = 0; y < H; y += 8) {
      g.drawImage(g.canvas, 0, y, W, 8, Math.sin(t * 0.9 + y * 0.018) * amp, y, W, 8);
    }
  }
  if (v.sim > 0) {
    g.strokeStyle = "rgba(110,255,220,0.22)";
    g.lineWidth = 1.5;
    g.beginPath();
    for (let x = 0; x <= W; x += 60) { g.moveTo(x, 0); g.lineTo(x, 260); }
    for (let y = 0; y <= 260; y += 52) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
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

// What the set shows: the next layer down.
const setCanvas = sheet(300, 400);
let paintedSet = null;
function screenFor(v) {
  const id = `${v.key}|${v.sim}`;
  if (paintedSet !== id) {
    const g = context(setCanvas);
    g.setTransform(1 / 3, 0, 0, 1 / 3, 0, 0);
    const next = { key: v.key, sim: v.sim + 1, consensus: 0, seeing: null, other: [] };
    paint(g, next, 0, null);
    if (ready(image(`p_${v.key}`)) && ready(image(`s_${v.key}`))) paintedSet = id;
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

// fit places the picture in the canvas: it fills a tall screen, and sits
// whole in the middle of a wide one.
function fit(cw, ch) {
  const s = cw / ch > W / H ? ch / H : Math.max(cw / W, ch / H);
  return { s, x: (cw - W * s) / 2, y: (ch - H * s) / 2 };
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
      ctx.drawImage(other, 0, 0);
      ctx.globalAlpha = e;
      ctx.drawImage(front, 0, 0);
      ctx.globalAlpha = 1;
    }
    if (k >= 1) cross = null;
  } else if (split) {
    // The next branch, leaning out of this one: left stays, right crosses.
    compose(other, { ...now, key: "q1" }, t);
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
  }
}

function tick(ms) {
  draw(ms);
  frame = requestAnimationFrame(tick);
}

function setSplit(on) {
  split = on;
  splitEl.hidden = !on;
}

// ── The page round the picture ───────────────────────────────────────────────

function renderPage(s) {
  const sess = s.session;
  const nodes = new Map(((s.graph && s.graph.Nodes) || []).map((n) => [n.ID, n]));
  const here = nodes.get(sess.Location) || {};
  const name = placeName(here.Name) || sess.Location;
  const notes = sess.Scene || [];

  canvas.setAttribute("aria-label", ["A street corner by home", ...notes.map((n) => n.Text)].join(". "));
  notesEl.innerHTML = notes.map((n) => {
    const st = modeStyle(n.Mode);
    return `<li><b style="color:rgb(${st.rgb})">${escapeHtml(n.Label)}</b> ${escapeHtml(n.Text)}</li>`;
  }).join("");

  const away = sess.Place !== "home";
  awayEl.hidden = !away;
  rootEl.classList.toggle("away", away);
  const title = awayEl.querySelector("h2");
  if (title) title.textContent = name;

  const locked = sess.Locked || [];
  const moves = TRANSITIONS_BY_COST.map((t) => {
    const sealed = locked.includes(t.mode);
    const command = sealed && t.mode === "observer" ? "observe dog" : t.command;
    return `<button type="button" class="street-move${sealed ? " sealed" : ""}" data-mode="${t.mode}" data-command="${escapeHtml(command)}"` +
      `${sealed ? ' data-sealed="1"' : ""} title="${escapeHtml(t.what)}">` +
      `<b>${sealed ? "🔒" : t.icon} ${escapeHtml(t.label)}</b><small>${sealed ? "not yet learned" : t.costValue}</small></button>`;
  });
  const backs = TRANSITIONS_BY_COST.filter((t) => t.backCommand && axisActive(t, sess[t.axis])).map((t) =>
    `<button type="button" class="street-move back" data-command="${escapeHtml(t.backCommand || "")}">` +
    `<b>↩ ${escapeHtml(t.backCommand || "")}</b><small>toward home</small></button>`);
  movesEl.innerHTML = backs.join("") + moves.join("");

  const edges = (s.graph && s.graph.Edges) || [];
  const doors = edges.filter((e) => e.From === sess.Location && isPhysical(e.Mode) && nodes.get(e.To)?.Reachable)
    .map((e) => `<button type="button" data-command="travel ${escapeHtml(e.To)}">${escapeHtml(placeName(nodes.get(e.To).Name) || e.To)}` +
      `<small>${escapeHtml(e.Mode)} · ${Math.round(e.Cost)}</small></button>`);
  if (((sess.Journal || {}).New || []).length) doors.unshift('<button type="button" data-command="photograph">📷 Photograph</button>');
  if (sess.ArtefactHere || (sess.Shard && sess.Shard.Here)) {
    doors.unshift(`<button type="button" data-command="search">🔍 Search<small>${Math.round(sess.SearchCost || 30)}</small></button>`);
  }
  doorsEl.innerHTML = doors.join("");
  askEl.innerHTML = "";
}

// askValue offers the observers, or a date, for the moves that need one.
function askValue(mode, btn) {
  const observer = mode === "observer";
  askEl.innerHTML =
    (observer ? observerChips(state && state.session ? state.session.Observer : "Human") : "") +
    `<form>${observer
      ? '<input name="v" placeholder="or type any observer" aria-label="Observer" autocomplete="off" required>'
      : '<input name="v" type="datetime-local" step="1" aria-label="Date and time" required>'}` +
    `<button type="submit">${observer ? "observe 👁" : "time ⏱"}</button></form>`;
  const form = /** @type {HTMLFormElement} */ (askEl.querySelector("form"));
  const input = /** @type {HTMLInputElement} */ (form.querySelector("input"));
  if (typingFirst()) input.focus();
  askEl.querySelectorAll("[data-observer]").forEach((b) => {
    /** @type {HTMLElement} */ (b).onclick = () => runMove("observe " + /** @type {HTMLElement} */ (b).dataset.observer, btn);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    if (observer) { runMove("observe " + v, btn); return; }
    const d = new Date(v);
    if (!isNaN(d.getTime())) runMove("time " + d.toISOString().replace(/\.\d{3}Z$/, "Z"), btn);
  });
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); askEl.innerHTML = ""; } });
}

movesEl.addEventListener("click", (e) => {
  const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest("button"));
  if (!btn || cross) return;
  setSplit(false);
  const { mode, command, sealed } = btn.dataset;
  if (!sealed && (mode === "observer" || mode === "time")) { askValue(mode, btn); return; }
  // A shift shows the other branch first. A sealed one goes straight to the
  // game, which says where its shard lies.
  if (!sealed && mode === "quantum" && state && state.session.Place === "home") { setSplit(true); return; }
  runMove(command || "", btn);
});
splitEl.addEventListener("click", (e) => {
  const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest("button"));
  if (!btn) return;
  setSplit(false);
  if (btn.dataset.choice === "cross") runMove("shift");
});
doorsEl.addEventListener("click", (e) => {
  const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest("button"));
  if (btn) runMove(btn.dataset.command || "", btn);
});
awayEl.querySelector("button")?.addEventListener("click", () => switchTo("world"));
canvas.addEventListener("pointerdown", (e) => {
  const box = canvas.getBoundingClientRect(), f = fit(box.width, box.height);
  ping = { x: (e.clientX - box.left - f.x) / f.s, y: (e.clientY - box.top - f.y) / f.s };
  pinged = performance.now() / 1000;
});

// ── The view ─────────────────────────────────────────────────────────────────

on("state", ({ state: s, prev }) => {
  if (!s || !s.session) return;
  const next = shot(s.session);
  if (prev && now && isActive("street") && !calm) {
    const dive = Math.sign(next.sim - now.sim);
    const changed = dive || next.key !== now.key || next.seeing !== now.seeing || next.consensus !== now.consensus;
    if (changed) cross = { from: now, at: performance.now(), ms: dive ? 2200 : 800, dive };
  }
  now = next;
  setSplit(false);
  renderPage(s);
  // What is on the canvas, for tests and debugging.
  rootEl.dataset.picture = next.key;
  draw();
});
on("reset", () => { cross = null; });

registerView({
  id: "street",
  label: "street",
  icon: "🏘",
  root: rootEl,
  show: () => {
    for (const k of KEYS) { image(`p_${k}`); image(`s_${k}`); }
    if (!frame) frame = requestAnimationFrame(tick);
  },
  hide: () => {
    cancelAnimationFrame(frame);
    frame = 0;
    cross = null;
    setSplit(false);
  },
});
