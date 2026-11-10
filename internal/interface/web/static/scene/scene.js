// Onto Reality Map — the scene view: the place you are in, rather than the
// graph. The card shows where you are (name, address, description) and how
// this reality has changed it (the server's scene notes); doors are the
// physical ways on; rifts are the reality moves, each with a peek at what it
// would find, and the way back down every axis you have left. If a map view
// is present it sits in the corner as a minimap.
//
// The header's view button and V switch between it, the walkable world (the
// default) and the map.

import { axisActive, effectSpec, escapeHtml, isPhysical, modeStyle, TRANSITIONS_BY_COST } from "../logic.js";
import { runMove, state } from "../api.js";
import { findView, on, registerView } from "../views.js";
import { observerChips, typingFirst } from "../ui.js";
import { createPicture } from "./picture.js";

const rootEl = document.getElementById("scene");
const cardEl = document.getElementById("scene-card");
const whereEl = document.getElementById("scene-where");
const titleEl = document.getElementById("scene-title");
const descEl = document.getElementById("scene-desc");
const notesEl = document.getElementById("scene-notes");
const doorsEl = document.getElementById("scene-doors");
const riftsEl = document.getElementById("scene-rifts");
const peekEl = document.getElementById("scene-peek");
const pictureEl = document.getElementById("scene-picture");
const picture = pictureEl ? createPicture(pictureEl) : null;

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

// renderScene redraws the scene from a new state. It runs on every state,
// whichever view is showing, so switching is instant.
function renderScene(s) {
  const sess = s && s.session;
  if (!sess || !cardEl) return;
  const graphNodes = (s.graph && s.graph.Nodes) || [];
  const here = graphNodes.find((n) => n.ID === sess.Location) || {};
  const notes = sess.Scene || [];

  whereEl.textContent = sess.ShortOntoAddress || "";
  titleEl.textContent = placeName(here.Name) || sess.Location;
  if (picture) {
    picture.update(sess);
    pictureEl.setAttribute("aria-label", [`A picture of ${titleEl.textContent}`, ...notes.map((n) => n.Text)].join(". "));
  }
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

  renderDoors(sess, graphNodes, (s.graph && s.graph.Edges) || []);
  renderRifts(sess);
}

// renderDoors lists the physical ways on from here: each adjacent place
// reachable by ordinary travel, with how you get there and what it costs.
function renderDoors(sess, graphNodes, edges) {
  const names = new Map(graphNodes.map((n) => [n.ID, n]));
  const doors = edges.filter((e) => e.From === sess.Location && isPhysical(e.Mode) && names.get(e.To)?.Reachable);
  // The artefact the expedition sent you for, when it lies here: the walk
  // view finds it by looking; here, a search finds it, for a price.
  const a = sess.ArtefactHere || (sess.Shard && sess.Shard.Here ? { Name: `the shard of the ${sess.Shard.Mode} rift` } : null);
  const search = a
    ? `<button class="scene-door scene-search" data-search title="Search the place for it (the walk view lets you find it by looking, for nothing)">` +
      `<span class="door-name">🔍 Search for ${escapeHtml(a.Name)}</span><span class="door-how">search · ${Math.round(sess.SearchCost || 30)}</span></button>`
    : "";
  // Oddities here not yet in the field journal: a photograph notes them.
  const fresh = ((sess.Journal || {}).New || []).length;
  const photo = fresh
    ? `<button class="scene-door scene-photo" data-photo title="Photograph the oddities here for your field journal">` +
      `<span class="door-name">📷 Photograph ${fresh} ${fresh === 1 ? "oddity" : "oddities"}</span><span class="door-how">journal</span></button>`
    : "";
  doorsEl.innerHTML = photo + search + (doors.length
    ? doors.map((e) => {
      const n = names.get(e.To);
      return `<button class="scene-door" data-travel="${escapeHtml(e.To)}" title="${escapeHtml(n.Description || "")}">` +
        `<span class="door-name">${escapeHtml(placeName(n.Name) || e.To)}</span>` +
        `<span class="door-how">${escapeHtml(e.Mode)} · ${Math.round(e.Cost)}</span></button>`;
    }).join("")
    : '<span class="scene-none">No way on by foot or vehicle. Try a rift.</span>');
}

// renderRifts lists every reality move, cheapest first: forward into a new
// reality, then back down each axis you have left. Hovering or focusing one
// shows its peek.
function renderRifts(sess) {
  const peeks = sess.Peeks || {};
  const html = [];
  for (const t of TRANSITIONS_BY_COST) {
    const st = modeStyle(t.mode);
    // A move not yet learned: sealed (trying it says where its shard lies).
    const sealed = (sess.Locked || []).includes(t.mode);
    html.push(
      `<button class="scene-rift${sealed ? " sealed" : ""}" data-mode="${t.mode}" data-command="${escapeHtml(sealed && t.mode === "observer" ? "observe dog" : t.command)}" ` +
      `data-peek="${escapeHtml((sealed ? "Not yet learned. " : "") + (peeks[t.mode] || t.what))}" style="--rift-rgb:${sealed ? "120,120,130" : st.rgb}"${sealed ? ' data-sealed="1"' : ""}>` +
      `<span class="rift-icon">${sealed ? "🔒" : t.icon}</span><span class="rift-label">${escapeHtml(t.label)}</span>` +
      `<span class="rift-cost">${sealed ? "not yet learned" : t.costValue}</span></button>`,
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
      ? '<input name="v" placeholder="or type any observer" autocomplete="off" required>'
      : '<input name="v" type="datetime-local" step="1" required>'}` +
    `<button type="submit">${observer ? "observe 👁" : "time ⏱"}</button></form>` +
    (observer ? observerChips(state && state.session ? state.session.Observer : "Human") : "");
  const form = peekEl.querySelector("form");
  const input = form.querySelector("input");
  if (typingFirst()) input.focus();
  peekEl.querySelectorAll("[data-observer]").forEach((b) => {
    b.onclick = () => runMove("observe " + b.dataset.observer, btn);
  });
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
  if (e.target.closest("[data-photo]")) { runMove("photograph", e.target.closest("[data-photo]")); return; }
  if (e.target.closest("[data-search]")) { runMove("search", e.target.closest("[data-search]")); return; }
  const btn = e.target.closest("[data-travel]");
  if (btn) runMove("travel " + btn.dataset.travel, btn);
});
riftsEl.addEventListener("click", (e) => {
  const btn = e.target.closest(".scene-rift");
  if (!btn) return;
  if (!btn.dataset.sealed && (btn.dataset.mode === "observer" || btn.dataset.mode === "time")) { askValue(btn.dataset.mode, btn); return; }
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
function sceneTransition(mode) {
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

// ── The view ─────────────────────────────────────────────────────────────────

on("state", ({ state: s, mode }) => {
  renderScene(s);
  if (mode) sceneTransition(mode);
});

// The map, if there is one, shows as a minimap while the scene is up.
const minimap = (show) => {
  const map = findView("map");
  if (map && map.minimap) map.minimap(show);
};

registerView({
  id: "scene",
  label: "scene",
  icon: "🏞",
  root: rootEl,
  show: () => { minimap(true); picture?.start(); },
  hide: () => { minimap(false); picture?.stop(); },
});
