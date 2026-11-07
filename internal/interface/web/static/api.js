// Onto Reality Map — talking to the server. Every request funnels through
// apply(), which installs the new state and fans it out to the map, the HUD,
// the effects and the sounds. Also the multi-step journeys a double-click makes.

import { detectTransition, journeyStep, modeStyle, sessionMoved, transitionIntensity } from "./logic.js";
import { S } from "./state.js";
import { canvas, NARROW_MAX } from "./dom.js";
import { nodes, shellOffsets, syncNodes } from "./graph.js";
import { cam, cancelCamAnim, fitAllGoal, frameToGroup, frameToNode } from "./camera.js";
import { activateGhost, ghostByMode, syncGhosts } from "./ghosts.js";
import { triggerEffect } from "./effects.js";
import { playSound } from "./audio.js";
import { renderScene, sceneTransition } from "./scene.js";
import { renderConfirm, renderDirty, renderHUD, renderInspector, renderLog, renderQuestButton, updatePreview } from "./ui.js";

export let state = null;

// ── Going places: travel and multi-step journeys ─────────────────────────────

// travelToSelected goes to the selected node (or runs the selected ghost's
// move). A node is reached by journeyTo, which chains whatever reality
// transitions and travel it needs; when there is no way there it gives the
// blocked cue (the inspector already says why).
export function travelToSelected() {
  if (S.selectedGhost) { const g = ghostByMode(S.selectedGhost); if (g) activateGhost(g); return; }
  const cur = state && state.session ? state.session.Location : null;
  const n = S.selectedId ? nodes.get(S.selectedId) : null;
  if (!n || n.id === cur) return;
  journeyTo(n.id);
}
// JOURNEY_MAX_STEPS bounds a double-click journey so a target that keeps
// receding (or a server quirk) can never loop forever.
const JOURNEY_MAX_STEPS = 24;
let journeyBusy = false;
// journeyTo repeats journeyStep — one reality transition at a time, then
// ordinary travel — until the node is reached. Each step is a normal command,
// so it costs, animates and logs exactly as if typed. It stops, with the
// blocked cue, as soon as a step is refused (e.g. not enough energy) or there
// is no way on.
async function journeyTo(id) {
  if (journeyBusy) return;
  journeyBusy = true;
  try {
    for (let i = 0; i < JOURNEY_MAX_STEPS; i++) {
      const sess = state && state.session;
      const n = nodes.get(id);
      if (!sess || !n || sess.Location === id || state.awaitingHomeConfirm) return;
      const step = journeyStep(sess, n.info);
      if (!step) { playSound("blocked"); return; }
      await run(step.command);
      if (!sessionMoved(sess, state && state.session)) { playSound("blocked"); return; }
    }
  } finally {
    journeyBusy = false;
  }
}

// ── Server API and applying new state ────────────────────────────────────────

async function api(path, body) {
  const opts = body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : {};
  const res = await fetch(path, opts);
  if (!res.ok) throw new Error(`${path} responded ${res.status}`);
  return res.json();
}

// refresh/run funnel every request through apply(). A failed request keeps the
// last-good state on screen and logs it, rather than surfacing an unhandled
// promise rejection or blanking the UI.
export async function refresh() {
  try { apply(await api("/api/state")); }
  catch (err) { console.error("failed to load state", err); }
}
export async function run(command) {
  try { apply(await api("/api/execute", { command })); }
  catch (err) { console.error(`command failed: ${command}`, err); }
}

// runMove runs a world-changing command (a transition, travel, observe or time
// branch) and, if it turns out to have been refused — the session neither moved
// nor spent (sessionMoved) — gives blocked feedback: a short error cue and, when
// the press came from a button, a flash on that button. Used for every control
// that should advance the map, so a dead-end press is never silent.
export async function runMove(command, btn) {
  const before = state && state.session;
  await run(command);
  if (!sessionMoved(before, state && state.session)) {
    playSound("blocked");
    if (btn) flashBlocked(btn);
  }
}

// flashBlocked briefly pulses a button to show its action was refused. Removing
// then re-adding the class (with a forced reflow between) restarts the CSS
// animation even on rapid repeat presses; the class is cleared when it ends.
function flashBlocked(btn) {
  btn.classList.remove("blocked-flash");
  void btn.offsetWidth;
  btn.classList.add("blocked-flash");
  btn.addEventListener("animationend", () => btn.classList.remove("blocked-flash"), { once: true });
}

function apply(s) {
  const prev = state && state.session;
  state = s;
  const hadNodes = nodes.size > 0;
  const added = syncNodes(s.graph);
  syncGhosts(s);
  renderHUD(s.session);
  renderLog(s);
  // The location and edges may have changed, so recompute any hovered preview
  // against the new state before the inspector reads it.
  updatePreview();
  renderInspector();
  renderDirty(s);
  renderQuestButton(s);
  renderConfirm(s);
  renderScene(s);
  const mode = detectTransition(prev, s.session);
  if (mode) {
    const intensity = transitionIntensity(mode);
    triggerEffect(mode, intensity);
    sceneTransition(mode);
    playSound(mode, intensity);
    // Halo whatever locations this transition just revealed, in the transition's
    // own colour, so the eye is drawn to what changed. Physical moves can add
    // nodes too, but only a reality transition arms the halo.
    const rgb = modeStyle(mode).rgb;
    const now = performance.now();
    for (const id of added) {
      const n = nodes.get(id);
      if (n) { n.spawn = now; n.spawnRgb = rgb; }
    }
  } else if (prev && s.session && prev.Location !== s.session.Location) {
    // A plain physical move within the same reality (the travel command, or a
    // click on a reachable node): detectTransition finds no reality change, so
    // play the soft travel cue here. Ordinary travel is then as audible as a
    // transition, just quieter and shorter. A refused travel never reaches this
    // branch — the location is unchanged, so runMove sounds the blocked cue.
    playSound("travel");
  }
  // Auto-frame the camera so it always follows where you are, however you got
  // there. A move that reveals new locations focuses on the freshly-revealed
  // group as the hero (frameToGroup), centred and never off-screen with the older
  // realities still visible around it. A move that changes location without
  // revealing anything — stepping back, or travelling to an already-seen node —
  // pans to re-centre the current location (frameToNode), keeping the current
  // zoom. Both are skipped on the first population and after a reset-map (both
  // start from an empty cache, hadNodes === false) so the deliberate boot framing
  // stands rather than being overridden.
  const locChanged = !prev || prev.Location !== s.session.Location;
  // The ghosts belong to the old location, so forget any ghost hover/selection.
  if (locChanged && (S.hoveredGhost || S.selectedGhost)) {
    S.hoveredGhost = null;
    S.selectedGhost = null;
    renderInspector();
  }
  // Drop a selection that no longer exists (a reset map) or that you have just
  // arrived at, so the inspector goes back to describing where you are.
  if (S.selectedId && (!nodes.has(S.selectedId) || S.selectedId === s.session.Location)) {
    S.selectedId = null;
    updatePreview();
    renderInspector();
  }
  // The first population (boot, or after a reset map) snaps straight to a frame
  // of the whole map at the current angle rather than flying in from nowhere.
  // On a narrow (phone) screen it instead centres on where you are, at the
  // zoom that fits the map: framing the whole map's bounding sphere in a tall,
  // thin view leaves you and your ring of moves squeezed against the bottom
  // overlays, with an empty band above.
  if (!hadNodes && nodes.size) {
    const fit = fitAllGoal();
    const here = nodes.get(s.session.Location);
    if (fit.target) {
      cancelCamAnim();
      cam.target = canvas.clientWidth <= NARROW_MAX && here ? { x: here.x, y: here.y, z: here.z } : fit.target;
      cam.dist = fit.dist;
    }
  }
  if (hadNodes) {
    if (added.length) frameToGroup(added);
    else if (locChanged) frameToNode(s.session.Location);
  }
}

// resetMap is the full server-side reset back to the starting realities: it
// discards every branch reality transitions created. Clear the local node cache
// first so removed nodes vanish, and null out state so re-applying base reality
// isn't read as a reality transition (which would fire a stray effect/halo).
export async function resetMap() {
  try {
    const s = await api("/api/reset", {});
    nodes.clear();
    shellOffsets.clear();
    state = null;
    apply(s);
  } catch (err) { console.error("reset failed", err); }
}
