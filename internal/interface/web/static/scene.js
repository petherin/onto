// Onto Reality Map — the scene view: the place you are in, rather than the
// graph. The card shows where you are (name, address, description) and how
// this reality has changed it (the server's scene notes); doors are the
// physical ways on; rifts are the reality moves, each with a peek at what it
// would find, and the way back down every axis you have left. The map shrinks
// to a minimap in the corner.
//
// The scene view is a hidden prototype: everyone gets the map, and nothing on
// the page offers the scene. Opening the site with ?scene unlocks it in that
// browser (remembered), showing the "scene" / "map" button and the V key;
// ?scene=0 locks it again. The parameter is removed from the address bar once
// read, so a shared link never passes the switch on.

import { axisActive, effectSpec, escapeHtml, isPhysical, modeStyle, TRANSITIONS_BY_COST } from "./logic.js";
import { runMove } from "./api.js";
import { edges, graphNodes } from "./graph.js";
import { setFitView } from "./camera.js";

const stageEl = document.getElementById("stage");
const cardEl = document.getElementById("scene-card");
const whereEl = document.getElementById("scene-where");
const titleEl = document.getElementById("scene-title");
const descEl = document.getElementById("scene-desc");
const notesEl = document.getElementById("scene-notes");
const doorsEl = document.getElementById("scene-doors");
const riftsEl = document.getElementById("scene-rifts");
const peekEl = document.getElementById("scene-peek");
const viewBtn = document.getElementById("view-mode");
const minimapBtn = document.getElementById("minimap-open");

// ── Scene / map toggle ───────────────────────────────────────────────────────

// readUnlock applies a ?scene / ?scene=0 in the address (unlocking or locking
// the scene view, and opening it on unlock), strips it from the address bar,
// and returns whether the scene view is unlocked in this browser.
function readUnlock() {
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
  let unlocked = false;
  try { unlocked = localStorage.getItem("onto.scene") === "1"; } catch { /* storage blocked */ }
  const url = new URL(location.href);
  if (url.searchParams.has("scene")) {
    unlocked = url.searchParams.get("scene") !== "0";
    store("onto.scene", unlocked ? "1" : "0");
    if (unlocked) store("onto.view", "scene");
    url.searchParams.delete("scene");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return unlocked;
}
const unlocked = readUnlock();

let sceneMode = false;
try { sceneMode = unlocked && localStorage.getItem("onto.view") !== "map"; } catch { /* storage blocked */ }

export function isSceneMode() { return sceneMode; }

function applyMode() {
  stageEl.classList.toggle("scene-mode", sceneMode);
  if (viewBtn) {
    viewBtn.hidden = !unlocked;
    viewBtn.querySelector(".btn-label").textContent = sceneMode ? "map" : "scene";
    viewBtn.querySelector(".btn-icon").textContent = sceneMode ? "🗺" : "🏞";
    viewBtn.title = sceneMode ? "Show the full map (V)" : "Show the scene: where you are (V)";
  }
}

export function toggleSceneMode() {
  if (!unlocked) return;
  sceneMode = !sceneMode;
  try { localStorage.setItem("onto.view", sceneMode ? "scene" : "map"); } catch { /* storage blocked */ }
  applyMode();
  // The canvas has just changed size, so reframe the whole map in it.
  requestAnimationFrame(() => setFitView());
}

if (viewBtn) viewBtn.addEventListener("click", toggleSceneMode);
if (minimapBtn) minimapBtn.addEventListener("click", toggleSceneMode);
applyMode();

// ── Rendering ────────────────────────────────────────────────────────────────

// placeName drops the reality shells from a place's name ("Station (Q2)
// (sim:1)" → "Station"): in the scene the notes already say which reality
// you are in. Parenthesised text that is not a shell is part of the name.
const SHELL = /^(?:[QHUM]\d+|consensus \d+|sim:\d+|observer .+|\d{4}-\d\d-\d\dT[\d:]+Z)$/;
export function placeName(name) {
  let s = String(name || "");
  for (let m; (m = / \(([^()]*)\)$/.exec(s)) && SHELL.test(m[1]);) s = s.slice(0, m.index);
  return s;
}

const chip = (mode, text) => {
  const st = modeStyle(mode);
  return `<span class="scene-chip" style="border-color:rgba(${st.rgb},0.55);color:rgb(${st.rgb})">${escapeHtml(text)}</span>`;
};

// renderScene redraws the scene from a new state. Called from apply() on
// every state change, whichever view is showing, so switching is instant.
export function renderScene(s) {
  const sess = s && s.session;
  if (!sess || !cardEl) return;
  const here = graphNodes.find((n) => n.ID === sess.Location) || {};
  const notes = sess.Scene || [];

  whereEl.textContent = sess.ShortOntoAddress || "";
  titleEl.textContent = placeName(here.Name) || sess.Location;
  descEl.textContent = here.Description || "";
  notesEl.innerHTML = notes
    .map((n) => `<li>${chip(n.Mode, n.Label)}<span>${escapeHtml(n.Text)}</span></li>`)
    .join("");
  notesEl.hidden = notes.length === 0;
  // The card takes the colour of the last reality entered, so each one feels
  // like somewhere else; base reality stays neutral.
  const last = notes[notes.length - 1];
  cardEl.style.setProperty("--reality-rgb", last ? modeStyle(last.Mode).rgb : "110,168,255");
  cardEl.classList.toggle("in-reality", !!last);

  renderDoors(sess);
  renderRifts(sess);
}

// renderDoors lists the physical ways on from here: each adjacent place
// reachable by ordinary travel, with how you get there and what it costs.
function renderDoors(sess) {
  const names = new Map(graphNodes.map((n) => [n.ID, n]));
  const doors = edges.filter((e) => e.From === sess.Location && isPhysical(e.Mode) && names.get(e.To)?.Reachable);
  doorsEl.innerHTML = doors.length
    ? doors.map((e) => {
      const n = names.get(e.To);
      return `<button class="scene-door" data-travel="${escapeHtml(e.To)}" title="${escapeHtml(n.Description || "")}">` +
        `<span class="door-name">${escapeHtml(placeName(n.Name) || e.To)}</span>` +
        `<span class="door-how">${escapeHtml(e.Mode)} · ${Math.round(e.Cost)}</span></button>`;
    }).join("")
    : '<span class="scene-none">No way on by foot or vehicle. Try a rift.</span>';
}

// renderRifts lists every reality move, cheapest first: forward into a new
// reality, then back down each axis you have left. Hovering or focusing one
// shows its peek.
function renderRifts(sess) {
  const peeks = sess.Peeks || {};
  const html = [];
  for (const t of TRANSITIONS_BY_COST) {
    const st = modeStyle(t.mode);
    html.push(
      `<button class="scene-rift" data-mode="${t.mode}" data-command="${escapeHtml(t.command)}" ` +
      `data-peek="${escapeHtml(peeks[t.mode] || t.what)}" style="--rift-rgb:${st.rgb}">` +
      `<span class="rift-icon">${t.icon}</span><span class="rift-label">${escapeHtml(t.label)}</span>` +
      `<span class="rift-cost">${t.costValue}</span></button>`,
    );
  }
  for (const t of TRANSITIONS_BY_COST) {
    if (!t.backCommand || !axisActive(t, sess[t.axis])) continue;
    const st = modeStyle(t.mode);
    html.push(
      `<button class="scene-rift back" data-command="${escapeHtml(t.backCommand)}" ` +
      `data-peek="${escapeHtml(`Step back one ${t.label} level, toward home.`)}" style="--rift-rgb:${st.rgb}">` +
      `<span class="rift-icon">↩</span><span class="rift-label">${escapeHtml(t.backCommand)}</span></button>`,
    );
  }
  riftsEl.innerHTML = html.join("");
  showPeek(null);
}

function showPeek(btn) {
  if (!btn) {
    peekEl.innerHTML = '<span class="scene-none">Hover a rift to glimpse what lies through it.</span>';
    return;
  }
  peekEl.innerHTML = `<span class="peek-icon">${btn.querySelector(".rift-icon").textContent}</span>${escapeHtml(btn.dataset.peek)}`;
}

// ── Choosing a way on ────────────────────────────────────────────────────────

// askValue swaps the peek line for a small form when a move needs a value
// (observe needs a perspective, time a moment), then runs the move.
function askValue(mode, btn) {
  const observer = mode === "observer";
  peekEl.innerHTML =
    `<form class="scene-ask">${observer
      ? '<input name="v" list="observer-list" placeholder="observer, e.g. Bat" autocomplete="off" required>'
      : '<input name="v" type="datetime-local" step="1" required>'}` +
    `<button type="submit">${observer ? "observe 👁" : "time ⏱"}</button></form>`;
  const form = peekEl.querySelector("form");
  const input = form.querySelector("input");
  input.focus();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    if (observer) { runMove("observe " + v, btn); return; }
    const d = new Date(v);
    if (!isNaN(d.getTime())) runMove("time " + d.toISOString().replace(/\.\d{3}Z$/, "Z"), btn);
  });
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); showPeek(null); } });
}

doorsEl.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-travel]");
  if (btn) runMove("travel " + btn.dataset.travel, btn);
});
riftsEl.addEventListener("click", (e) => {
  const btn = e.target.closest(".scene-rift");
  if (!btn) return;
  if (btn.dataset.mode === "observer" || btn.dataset.mode === "time") { askValue(btn.dataset.mode, btn); return; }
  runMove(btn.dataset.command, btn);
});
for (const ev of ["mouseover", "focusin"]) {
  riftsEl.addEventListener(ev, (e) => {
    const btn = e.target.closest(".scene-rift");
    if (btn && !peekEl.querySelector("form")) showPeek(btn);
  });
}

// sceneTransition plays a transition's character on the card itself (the
// same kinds as the map's canvas effects: a quantum flicker, a universe fade,
// a simulation glitch, …), so the scene feels each crossing too.
export function sceneTransition(mode) {
  if (!cardEl) return;
  const { kind, duration } = effectSpec(mode);
  cardEl.style.setProperty("--fx-ms", Math.min(duration, 1600) + "ms");
  cardEl.classList.remove(...[...cardEl.classList].filter((c) => c.startsWith("fx-")));
  void cardEl.offsetWidth; // restart the animation on repeat moves
  cardEl.classList.add("fx-" + kind);
}
if (cardEl) {
  cardEl.addEventListener("animationend", () => {
    cardEl.classList.remove(...[...cardEl.classList].filter((c) => c.startsWith("fx-")));
  });
}
