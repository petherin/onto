// Onto Reality Map — the ghost moves, one dashed placeholder per forward reality
// transition, ringed around your node: syncing them from the state, laying them
// out, drawing them, hit-testing them, their value popover and the moves toggle.

import { forwardMoves, ghostHidden, labelsOverlap, layerZ, layoutTarget, modeStyle, project, shellKeys, shellOffsetX } from "../logic.js";
import { S } from "./state.js";
import { ctx, themeColors } from "./dom.js";
import { graphNodes, nodes, shellOffsets } from "./graph.js";
import { runMove, state } from "../api.js";
import { cam } from "./camera.js";
import { renderInspector } from "./inspector.js";

// Ghost moves: one dashed placeholder node per forward reality transition,
// drawn where that transition's new reality would appear (forwardMoves). They
// replace the old side panel of transition buttons: double-click a ghost to
// make the move. Each is {mode, label, command, cost, icon, needsInput, depth,
// tx, ty, x, y, z, hidden, p, r}. S.hoveredGhost / S.selectedGhost (state.js)
// hold a ghost's mode; a ghost selection and a node selection never coexist.
// ghostsOn is the show/hide toggle (M or the "moves" button), remembered per
// browser.
export let ghosts = [];
export let ghostsOn = true;
try { ghostsOn = localStorage.getItem("onto.moves") !== "0"; } catch { /* storage blocked */ }
// movePop is the ghost whose value popover (observe / time) is open, or null.
export let movePop = null;

// ── Syncing the ghost moves ──────────────────────────────────────────────────

// syncGhosts rebuilds the ghost moves around the current location from its
// NodeSnapshot (forwardMoves). Each ghost's home (tx, ty) is the layout home a
// real node in that reality would take — including its reality spheres'
// sideways offset — one nesting layer deeper. drawGhosts aims each ghost's
// tether at that spot. A ghost whose reality already exists gives way to
// the real node (ghostHidden). The selection and popover are dropped if their
// ghost has gone.
export function syncGhosts(s) {
  const cur = s.session && s.session.Location;
  const snap = graphNodes.find((n) => n.ID === cur);
  const anchor = cur ? nodes.get(cur) : null;
  ghosts = [];
  if (snap && anchor) {
    for (const m of forwardMoves(snap)) {
      const home = layoutTarget(m.snapshot);
      const tx = home.x + shellOffsetX(shellKeys(m.snapshot), shellOffsets);
      const ty = home.y;
      const g = { ...m, tx, ty, tz: layerZ(m.depth) };
      g.hidden = ghostHidden(g, nodes.values());
      ghosts.push(g);
    }
  }
  if (S.selectedGhost && !ghostByMode(S.selectedGhost)) S.selectedGhost = null;
  if (S.hoveredGhost && !ghostByMode(S.hoveredGhost)) S.hoveredGhost = null;
  if (movePop && !ghostByMode(movePop)) closeMovePop();
}
// ghostByMode finds the visible ghost for a transition mode (null when the
// ghosts are hidden or that one has given way to a real node).
export function ghostByMode(mode) {
  if (!ghostsOn) return null;
  return ghosts.find((g) => g.mode === mode && !g.hidden) || null;
}
// ghostAffordable reports whether the session's energy covers the move. With no
// energy pool in force every move is affordable.
export function ghostAffordable(g) {
  const sess = state && state.session;
  if (!sess || !sess.HasEnergy) return true;
  return (sess.RemainingEnergy ?? sess.Energy ?? 0) >= g.cost;
}
// activateGhost makes a ghost's move: a plain command runs straight away, while
// observe and time open the small value popover beside the ghost first.
export function activateGhost(g) {
  if (g.needsInput) { openMovePop(g.mode); return; }
  closeMovePop();
  S.selectedGhost = null;
  runMove(g.command);
}

// ── Ghost moves: layout, drawing and hit-testing ─────────────────────────────

// GHOST_RADIUS is a ghost's on-screen radius; GHOST_GAP the clear space
// between your node's rim and the ring of ghosts; GHOST_STEP the angle between
// neighbouring ghosts on that ring.
const GHOST_RADIUS = 11;
const GHOST_GAP = 46;
const GHOST_STEP = (30 * Math.PI) / 180;
// GHOST_AIM is how far (as a fraction of the step) along the real move the
// direction probe is taken: close enough to you to stay in front of the camera.
const GHOST_AIM = 0.05;
// layoutGhosts places the forward moves as a ring around the current location,
// whatever the zoom. A real reality step is several times the physical ring and
// mostly runs into the screen, so ghosts at their true spots would sit off
// screen or pile up; instead each ghost's true on-screen direction is measured
// (toward the layout home its reality will take), the ghosts are sorted by it
// and spread evenly around that mean direction, and each gets a dashed tether in
// the transition's colour and dash (drawGhosts; unaffordable moves fainter, the
// hovered or selected one brighter). The screen position is cached on each
// ghost for node-label placement, ghost labels and hit-testing.
export function layoutGhosts(cur, axes, w, h) {
  const from = cur ? nodes.get(cur) : null;
  for (const g of ghosts) { g.p = null; g.r = 0; }
  if (!ghostsOn || !from || !from.onScreen || (state && state.awaitingHomeConfirm)) return;
  const live = [];
  let sx = 0, sy = 0;
  for (const g of ghosts) {
    if (g.hidden) continue;
    const probe = project({
      x: from.x + (g.tx - from.tx) * GHOST_AIM,
      y: from.y + (g.ty - from.ty) * GHOST_AIM,
      z: from.z + (g.tz - layerZ(from.depth)) * GHOST_AIM,
    }, cam, w, h, axes);
    let dx = probe.visible ? probe.x - from.p.x : 0;
    let dy = probe.visible ? probe.y - from.p.y : 1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) { dx = 0; dy = 1; } else { dx /= len; dy /= len; }
    g.angle = Math.atan2(dy, dx);
    sx += dx; sy += dy;
    live.push(g);
  }
  if (!live.length) return;
  const mean = Math.hypot(sx, sy) > 1e-6 ? Math.atan2(sy, sx) : Math.PI / 2;
  const rel = (g) => { let d = g.angle - mean; while (d > Math.PI) d -= 2 * Math.PI; while (d <= -Math.PI) d += 2 * Math.PI; return d; };
  live.sort((a, b) => rel(a) - rel(b));
  // The ring tightens as you zoom out (your node shrinks) so it stays local.
  const ring = from.r + Math.max(20, Math.min(GHOST_GAP, from.r * 1.6)) + GHOST_RADIUS;
  live.forEach((g, i) => {
    const ang = mean + (i - (live.length - 1) / 2) * GHOST_STEP;
    const ux = Math.cos(ang), uy = Math.sin(ang);
    g.p = { x: from.p.x + ux * ring, y: from.p.y + uy * ring, depth: from.p.depth - 1, ux, uy };
    g.r = GHOST_RADIUS;
  });
}
// drawGhosts paints the ghosts layoutGhosts placed: a dashed tether from you
// and a dashed hollow node with the transition's icon.
export function drawGhosts(cur) {
  const from = cur ? nodes.get(cur) : null;
  if (!from || !from.p) return;
  ctx.save();
  for (const g of ghosts) {
    if (!g.p) continue;
    const p = g.p, ux = p.ux, uy = p.uy;
    const st = modeStyle(g.mode);
    const hot = g.mode === S.hoveredGhost || g.mode === S.selectedGhost;
    ctx.globalAlpha = (ghostAffordable(g) ? 1 : 0.35) * (hot ? 1 : 0.75);
    ctx.setLineDash(st.dash.length ? st.dash : [3, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(${st.rgb},0.55)`;
    ctx.beginPath();
    ctx.moveTo(from.p.x + ux * (from.r + 3), from.p.y + uy * (from.r + 3));
    ctx.lineTo(p.x - ux * g.r, p.y - uy * g.r);
    ctx.stroke();
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = hot ? 2 : 1.4;
    ctx.fillStyle = hot ? `rgba(${st.rgb},0.28)` : themeColors.bg;
    ctx.strokeStyle = `rgba(${st.rgb},0.95)`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, g.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (g.mode === S.selectedGhost) {
      ctx.setLineDash([]);
      ctx.strokeStyle = themeColors.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, g.r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = `rgb(${st.rgb})`;
    ctx.fillText(g.icon, p.x, p.y + 1);
  }
  ctx.restore();
}
// planGhostLabels decides which ghosts are named with their command and cost
// ("shift · 20") and where; it runs before node labels are placed, so a node
// name gives way to a ghost's label rather than printing over it. To keep a zoomed-out map clear,
// the ring is only fully labelled while it has focus (a ghost or your node
// hovered or selected, or you are zoomed in); otherwise only the hovered or
// selected ghost is. Labels that would collide are dropped, except that one.
// GHOST_LABEL_NODE_R: once your node is drawn at least this big (zoomed in)
// there is room to label every ghost; further out only a focused ring is labelled.
const GHOST_LABEL_NODE_R = 20;
export function planGhostLabels() {
  const plan = [];
  if (!ghostsOn) return plan;
  const cur = state && state.session ? state.session.Location : null;
  const from = cur ? nodes.get(cur) : null;
  const focused = S.hoveredGhost || S.selectedGhost || S.hoveredId === cur || S.selectedId === cur || (from && from.r >= GHOST_LABEL_NODE_R);
  const placed = [];
  const order = [...ghosts].sort((a, b) => (b.mode === S.hoveredGhost || b.mode === S.selectedGhost) - (a.mode === S.hoveredGhost || a.mode === S.selectedGhost));
  for (const g of order) {
    if (!g.p || g.hidden) continue;
    const hot = g.mode === S.hoveredGhost || g.mode === S.selectedGhost;
    if (!hot && !focused) continue;
    const text = `${g.command} · ${g.cost}`;
    // Labels sit on the outer side of the ring so they never cover your node.
    const tw = text.length * 6.6;
    const right = g.p.ux >= -0.2;
    const lx = right ? g.p.x + g.r + 4 : g.p.x - g.r - 4 - tw;
    const box = { x: lx, y: g.p.y - 7, w: tw, h: 13 };
    if (!hot && placed.some((b) => labelsOverlap(b, box))) continue;
    placed.push(box);
    plan.push({ g, text, box, hot });
  }
  return plan;
}
// drawGhostLabels paints the labels planGhostLabels kept.
export function drawGhostLabels(plan) {
  ctx.save();
  ctx.font = "11px ui-monospace, monospace";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  for (const { g, text, box, hot } of plan) {
    const st = modeStyle(g.mode);
    ctx.globalAlpha = (ghostAffordable(g) ? 1 : 0.4) * (hot ? 1 : 0.75);
    ctx.fillStyle = `rgb(${st.rgb})`;
    ctx.fillText(text, box.x, g.p.y + 4);
  }
  ctx.restore();
}
// ghostAt returns the visible ghost under a screen point (the nearest one when
// several overlap), using the projection drawGhosts cached last frame.
export function ghostAt(sx, sy) {
  let best = null, bestDepth = Infinity;
  for (const g of ghosts) {
    if (!g.p || g.hidden) continue;
    const hit = Math.max(g.r + 3, 9);
    const dx = sx - g.p.x, dy = sy - g.p.y;
    if (dx * dx + dy * dy > hit * hit) continue;
    if (g.p.depth < bestDepth) { bestDepth = g.p.depth; best = g; }
  }
  return best;
}

// ── Ghost value popover (observe / time) ─────────────────────────────────────
// Observe and time need a value, so double-clicking their ghost opens a small
// form pinned beside it (placeMovePop keeps it there as the camera moves).
const movePopEl = document.getElementById("move-pop");
const observeForm = document.getElementById("move-pop-observe");
const timeForm = document.getElementById("move-pop-time");
const observerInput = document.getElementById("observer-input");
const timeInput = document.getElementById("time-input");
function openMovePop(mode) {
  movePop = mode;
  S.selectedGhost = mode;
  observeForm.classList.toggle("hidden", mode !== "observer");
  timeForm.classList.toggle("hidden", mode !== "time");
  movePopEl.classList.remove("hidden");
  placeMovePop();
  const input = mode === "observer" ? observerInput : timeInput;
  input.focus();
  if (mode === "observer") input.select();
  renderInspector();
}
export function closeMovePop() {
  if (!movePop) return;
  movePop = null;
  movePopEl.classList.add("hidden");
  if (movePopEl.contains(document.activeElement)) document.activeElement.blur();
}
// placeMovePop pins the open popover under its ghost, or closes it when the
// ghost has gone off screen (or been hidden).
export function placeMovePop() {
  if (!movePop) return;
  const g = ghostByMode(movePop);
  if (!g || !g.p) { closeMovePop(); return; }
  movePopEl.style.left = g.p.x + "px";
  movePopEl.style.top = (g.p.y + g.r) + "px";
}
// Time: the datetime-local value is wall-clock local time; convert it to a UTC
// RFC3339 timestamp (dropping milliseconds) so it matches the format the
// facade's `time <RFC3339>` command expects.
timeForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = timeInput.value;
  if (!v) return;
  const d = new Date(v);
  if (isNaN(d.getTime())) return;
  const btn = document.getElementById("time-go");
  closeMovePop();
  runMove("time " + d.toISOString().replace(/\.\d{3}Z$/, "Z"), btn);
});
// Observe: send whatever perspective was typed (free-form, e.g. Bat, Dog,
// Machine); the facade creates the branch on demand.
observeForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = observerInput.value.trim();
  if (!v) return;
  closeMovePop();
  runMove("observe " + v);
});
for (const f of [observeForm, timeForm]) {
  f.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMovePop(); }
  });
}

// ── Moves toggle ─────────────────────────────────────────────────────────────
const movesBtn = document.getElementById("moves-btn");
function renderMovesBtn() {
  if (movesBtn) movesBtn.classList.toggle("off", !ghostsOn);
}
export function toggleGhosts() {
  ghostsOn = !ghostsOn;
  try { localStorage.setItem("onto.moves", ghostsOn ? "1" : "0"); } catch { /* storage blocked */ }
  if (!ghostsOn) { S.hoveredGhost = null; S.selectedGhost = null; closeMovePop(); }
  renderMovesBtn();
  renderInspector();
}
if (movesBtn) movesBtn.addEventListener("click", toggleGhosts);
renderMovesBtn();
