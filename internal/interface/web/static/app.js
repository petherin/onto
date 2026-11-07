// Onto Reality Map — a self-contained canvas front-end for the Onto facade.
// No build step, no external deps: it talks to /api/state and /api/execute
// and renders the universe graph as a force-directed constellation. The pure
// view logic (defaults, mode styling, transition detection, node colouring, and
// the 3D projection maths) lives in logic.js so it can be unit-tested in Node.

import {
  DEFAULTS,
  modeStyle,
  edgeWeight,
  TRANSITION_LEGEND,
  TRANSITIONS_BY_COST,
  detectTransition,
  transitionIntensity,
  dramaSpec,
  impactVoices,
  SHATTER_MIN_INTENSITY,
  requiredTransition,
  journeyStep,
  forwardMoves,
  ghostHidden,
  physicalRoute,
  routeTotals,
  effectSpec,
  soundSpec,
  sessionMoved,
  colorFor,
  layerZ,
  layoutTarget,
  realityShells,
  shellStyle,
  LADDER_VIEW,
  clampDist,
  clampPitch,
  cameraAxes,
  toCamera,
  projectCameraPoint,
  clipSegment,
  panCamera,
  orbitCamera,
  zoomCamera,
  moveFocus,
  frameSphere,
  FIT_GROUP_MARGIN,
  FIT_GROUP_MIN_RADIUS,
  gridSpacing,
  angleLerp,
  edgeIndicator,
  searchNodes,
  focalLength,
  shellKeys,
  shellOffsetX,
  separateShells,
  shellSilhouette,
  rimPoint,
  labelsOverlap,
  SHELL_LABEL_ANGLE,
  SHELL_LABEL_KIND,
  isPhysical,
  edgeRestLength,
  spawnHalo,
  project,
  depthAlpha,
  abbreviateLabel,
  escapeHtml,
} from "./logic.js";

const canvas = document.getElementById("map");
// TOUCH_UI is true when the main input is a finger (phones, tablets): the same
// media query the CSS uses to swap in the touch hint. It only picks the words
// the inspector uses ("tap" / "double-tap"); both input kinds always work.
// NARROW_MAX is the canvas width (CSS px) at or below which the boot view
// centres on you rather than on the whole map; it matches the CSS phone layout.
const NARROW_MAX = 700;
const TOUCH_UI = typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;
const TAP = TOUCH_UI ? "tap" : "click";
const DOUBLE = TOUCH_UI ? "double-tap" : "double-click";
const DOUBLE_OR_ENTER = TOUCH_UI ? "double-tap" : "double-click or Enter";
const ctx = canvas.getContext("2d");
const brandEl = document.getElementById("brand");
const axesEl = document.getElementById("axes");
const costEl = document.getElementById("cost-value");
const budgetEl = document.getElementById("budget"); // energy pool chip (id kept for CSS)
const budgetValueEl = document.getElementById("budget-value");
const objectiveEl = document.getElementById("objective");
const logEl = document.getElementById("log");
const cmdInput = document.getElementById("cmd");
const confirmEl = document.getElementById("confirm");
const inspectorEl = document.getElementById("inspector");
const saveBtn = document.getElementById("save-btn");
const questBtn = document.getElementById("quest-btn");

// ── State ────────────────────────────────────────────────────────────────────

let state = null;
let edges = [];
const nodes = new Map(); // id -> {id, name, x, y, z, vx, vy, vz}
// The latest NodeSnapshot list, kept as-is so drawRealityShells can regroup it
// into nested reality shells each frame (realityShells reuses layoutTarget/layerZ
// to place each shell exactly where the layout settles its nodes).
let graphNodes = [];
// shellOffsets holds each reality sphere's sideways spacing offset (shell key →
// world x), maintained by separateShells so sibling spheres never overlap.
const shellOffsets = new Map();

// Hovered route preview: the physical path (EdgeSnapshot list) a click would
// travel from the current location to the hovered reachable node, plus its
// summed totals. Both are null when nothing routable is hovered. draw() traces
// the path and labels each hop's cost; renderInspector() shows the totals.
let previewPath = null;
let previewTotals = null;

// themeColors caches the theme-dependent canvas colours (the CSS handles the
// DOM). They are read from the CSS custom properties so the map follows the
// light/dark toggle without duplicating the palette here; refreshThemeColors()
// re-reads them whenever the theme changes so we never call getComputedStyle per
// frame. The reachable/quantum/transition hues (logic.js) read the same on both
// themes, so only the label/current-node/depth tints need swapping.
const themeColors = { ink: "#d7e0ff", dim: "#7a86b6", good: "#57e2a5", depth: "#5a6699", bg: "#05060d" };
function refreshThemeColors() {
  const cs = getComputedStyle(document.body);
  const read = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  themeColors.ink = read("--ink", themeColors.ink);
  themeColors.dim = read("--dim", themeColors.dim);
  themeColors.good = read("--good", themeColors.good);
  themeColors.depth = read("--depth", themeColors.depth);
  themeColors.bg = read("--bg", themeColors.bg);
}
// cam is the orbit camera (see the camera notes in logic.js): it looks at a
// focus point (target) from dist away at a heading (yaw) and tilt (pitch).
// Dragging, the wheel, the keyboard and the view buttons all move it. It boots
// side-on (LADDER_VIEW): nesting depth runs down the screen, base reality on top.
const cam = { target: { x: 0, y: 0, z: 0 }, yaw: LADDER_VIEW.yaw, pitch: LADDER_VIEW.pitch, dist: 900 };
function setCam(next) {
  cam.target = next.target; cam.yaw = next.yaw; cam.pitch = next.pitch; cam.dist = next.dist;
}
// camAnim flies the camera toward a goal over a short time (ease-in-out), for
// focusing a node, following a move and the view presets. The goal's focus can
// be a fixed point (toTarget) or a live node (toNodeId), re-read every frame so
// the flight lands on the node even while the layout is still settling. Any
// manual camera input (drag, wheel, keys) clears it so the user always wins.
let camAnim = null;
// Smooth zoom: wheel/keys add to zoomPending (in log-distance units) and tick()
// bleeds it off over a few frames, anchored on zoomAnchor (the cursor), so a
// notchy mouse wheel glides rather than jumps.
let zoomPending = 0;
let zoomAnchor = null;
// selectedId is the node picked by a click or a search: the camera focuses it,
// the inspector describes it, and Enter / double-click travels there.
let selectedId = null;

// Ghost moves: one dashed placeholder node per forward reality transition,
// drawn where that transition's new reality would appear (forwardMoves). They
// replace the old side panel of transition buttons: double-click a ghost to
// make the move. Each is {mode, label, command, cost, icon, needsInput, depth,
// tx, ty, x, y, z, hidden, p, r}. hoveredGhost / selectedGhost hold a ghost's
// mode; a ghost selection and a node selection never coexist. ghostsOn is the
// show/hide toggle (M or the "moves" button), remembered per browser.
let ghosts = [];
let hoveredGhost = null;
let selectedGhost = null;
let ghostsOn = true;
try { ghostsOn = localStorage.getItem("onto.moves") !== "0"; } catch { /* storage blocked */ }
// movePop is the ghost whose value popover (observe / time) is open, or null.
let movePop = null;

// ── Camera flights and selection ─────────────────────────────────────────────

// flyTo starts a camera flight. Omitted goal fields keep their current value.
function flyTo({ target, nodeId, dist, yaw, pitch }, dur = 650) {
  zoomPending = 0;
  camAnim = {
    t0: performance.now(),
    dur,
    from: { target: { ...cam.target }, dist: cam.dist, yaw: cam.yaw, pitch: cam.pitch },
    toTarget: target ? { ...target } : null,
    toNodeId: nodeId || null,
    toDist: dist === undefined ? cam.dist : clampDist(dist),
    toYaw: yaw === undefined ? cam.yaw : yaw,
    toPitch: pitch === undefined ? cam.pitch : clampPitch(pitch),
  };
}
function stepCamAnim() {
  if (!camAnim) return;
  const p = Math.min(1, (performance.now() - camAnim.t0) / camAnim.dur);
  const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  let goal = camAnim.toTarget;
  if (camAnim.toNodeId) {
    const n = nodes.get(camAnim.toNodeId);
    goal = n ? { x: n.x, y: n.y, z: n.z } : null;
  }
  const f = camAnim.from;
  if (goal) {
    cam.target = {
      x: f.target.x + (goal.x - f.target.x) * e,
      y: f.target.y + (goal.y - f.target.y) * e,
      z: f.target.z + (goal.z - f.target.z) * e,
    };
  }
  // Distance eases in log space so a flight across orders of magnitude of zoom
  // feels even rather than lurching at one end.
  cam.dist = Math.exp(Math.log(f.dist) + (Math.log(camAnim.toDist) - Math.log(f.dist)) * e);
  cam.yaw = angleLerp(f.yaw, camAnim.toYaw, e);
  cam.pitch = f.pitch + (camAnim.toPitch - f.pitch) * e;
  if (p >= 1) camAnim = null;
}

// setFitView keeps the current angle but frames every node on screen — the way
// back from anywhere, however far the map has sprawled.
function setFitView() {
  flyTo(fitAllGoal());
}
// fitAllGoal is the {target, dist} that frames every node (empty before the
// first state arrives, so the flight then only changes the angle).
function fitAllGoal() {
  const fit = frameSphere(nodes.values(), canvas.clientWidth, canvas.clientHeight);
  return fit ? { target: fit.target, dist: fit.dist } : {};
}
// frameToGroup makes a freshly-revealed group of nodes the hero: the camera
// flies to centre them, zoomed so they sit in the middle of the canvas with the
// surrounding realities still visible (FIT_GROUP_MARGIN). FIT_GROUP_MIN_RADIUS
// floors the framing so a one-to-three-node reveal settles at a steady,
// moderate zoom rather than diving all the way in.
function frameToGroup(ids) {
  const group = ids.map((id) => nodes.get(id)).filter(Boolean);
  const fit = frameSphere(group, canvas.clientWidth, canvas.clientHeight, FIT_GROUP_MARGIN, FIT_GROUP_MIN_RADIUS);
  if (!fit) return;
  flyTo({ target: fit.target, dist: fit.dist });
}
// frameToNode flies the focus onto a single node, keeping the current zoom and
// angle. Used for a move that changes location without revealing new nodes, for
// selecting a node, and for "locate me".
function frameToNode(id) {
  if (!nodes.has(id)) return;
  flyTo({ nodeId: id });
}
// locateCurrent re-centres on where you are — the "find me" action (C key and
// the locate button), however lost in a huge map you've got.
function locateCurrent() {
  const cur = state && state.session ? state.session.Location : null;
  if (cur) frameToNode(cur);
}
// selectNode picks a node: the camera focuses it and the inspector describes it
// (hover still takes priority). null clears the selection.
function selectNode(id) {
  selectedId = id && nodes.has(id) ? id : null;
  if (selectedId) { selectedGhost = null; closeMovePop(); }
  if (selectedId) frameToNode(selectedId);
  updatePreview();
  renderInspector();
}

// ── Going places: travel and multi-step journeys ─────────────────────────────

// travelToSelected goes to the selected node (or runs the selected ghost's
// move). A node is reached by journeyTo, which chains whatever reality
// transitions and travel it needs; when there is no way there it gives the
// blocked cue (the inspector already says why).
function travelToSelected() {
  if (selectedGhost) { const g = ghostByMode(selectedGhost); if (g) activateGhost(g); return; }
  const cur = state && state.session ? state.session.Location : null;
  const n = selectedId ? nodes.get(selectedId) : null;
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
let logCount = 0;
// Mirrors stateDTO.Dirty: true when the session has unsaved mutations. Drives
// the save-button indicator and the beforeunload guard.
let dirty = false;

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
async function refresh() {
  try { apply(await api("/api/state")); }
  catch (err) { console.error("failed to load state", err); }
}
async function run(command) {
  try { apply(await api("/api/execute", { command })); }
  catch (err) { console.error(`command failed: ${command}`, err); }
}

// runMove runs a world-changing command (a transition, travel, observe or time
// branch) and, if it turns out to have been refused — the session neither moved
// nor spent (sessionMoved) — gives blocked feedback: a short error cue and, when
// the press came from a button, a flash on that button. Used for every control
// that should advance the map, so a dead-end press is never silent.
async function runMove(command, btn) {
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
  const mode = detectTransition(prev, s.session);
  if (mode) {
    const intensity = transitionIntensity(mode);
    triggerEffect(mode, intensity);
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
  if (locChanged && (hoveredGhost || selectedGhost)) {
    hoveredGhost = null;
    selectedGhost = null;
    renderInspector();
  }
  // Drop a selection that no longer exists (a reset map) or that you have just
  // arrived at, so the inspector goes back to describing where you are.
  if (selectedId && (!nodes.has(selectedId) || selectedId === s.session.Location)) {
    selectedId = null;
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
      camAnim = null;
      cam.target = canvas.clientWidth <= NARROW_MAX && here ? { x: here.x, y: here.y, z: here.z } : fit.target;
      cam.dist = fit.dist;
    }
  }
  if (hadNodes) {
    if (added.length) frameToGroup(added);
    else if (locChanged) frameToNode(s.session.Location);
  }
}

// renderConfirm shows the Confirm/Cancel bar and locks the free-text input
// while the server is awaiting a 'home' confirmation, so the two-step flow is
// obvious and can't be sidestepped by typing an unrelated command.
function renderConfirm(s) {
  if (s.awaitingHomeConfirm) {
    confirmEl.classList.remove("hidden");
    cmdInput.disabled = true;
  } else {
    confirmEl.classList.add("hidden");
    cmdInput.disabled = false;
  }
}

// ── Syncing the map and the ghost moves ──────────────────────────────────────

// syncNodes adds any newly-seen locations near the current node and keeps the
// live edge list. Positions persist across refreshes so the map stays stable.
function syncNodes(graph) {
  edges = graph.Edges || [];
  graphNodes = graph.Nodes || [];
  // Slide sibling reality spheres apart sideways wherever they would overlap
  // (separateShells); the offsets persist, so existing realities stay put and
  // only move as far as a newcomer needs.
  separateShells(graphNodes, shellOffsets);
  const added = [];
  for (const n of graph.Nodes || []) {
    // Every node has a deterministic x/y home (layoutTarget): its reality's
    // centre plus a fixed physical offset, so the map is ordered and repeatable,
    // shifted sideways by its reality spheres' spacing offsets. The tick()
    // target-spring holds nodes there while repulsion nudges them apart just
    // enough to avoid overlap. z is owned by the depth layer.
    const home = layoutTarget(n);
    const target = { x: home.x + shellOffsetX(shellKeys(n), shellOffsets), y: home.y };
    if (!nodes.has(n.ID)) {
      // Seed at the target (with a tiny jitter so overlapping seeds separate)
      // instead of a random ring, so a node animates in near its final home
      // rather than flying across the map.
      nodes.set(n.ID, {
        id: n.ID,
        name: n.Name || n.ID,
        quantum: n.Quantum,
        depth: n.Depth || 0,
        reachable: n.Reachable,
        info: nodeInfo(n),
        tx: target.x,
        ty: target.y,
        x: target.x + (Math.random() - 0.5) * 8,
        y: target.y + (Math.random() - 0.5) * 8,
        z: layerZ(n.Depth) + (Math.random() - 0.5) * 20,
        vx: 0, vy: 0, vz: 0,
      });
      added.push(n.ID);
    } else {
      const node = nodes.get(n.ID);
      node.name = n.Name || n.ID;
      node.quantum = n.Quantum;
      node.depth = n.Depth || 0;
      node.reachable = n.Reachable;
      node.info = nodeInfo(n);
      node.tx = target.x;
      node.ty = target.y;
    }
  }
  return added;
}

// syncGhosts rebuilds the ghost moves around the current location from its
// NodeSnapshot (forwardMoves). Each ghost's home (tx, ty) is the layout home a
// real node in that reality would take — including its reality spheres'
// sideways offset — one nesting layer deeper. drawGhosts aims each ghost's
// tether at that spot. A ghost whose reality already exists gives way to
// the real node (ghostHidden). The selection and popover are dropped if their
// ghost has gone.
function syncGhosts(s) {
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
  if (selectedGhost && !ghostByMode(selectedGhost)) selectedGhost = null;
  if (hoveredGhost && !ghostByMode(hoveredGhost)) hoveredGhost = null;
  if (movePop && !ghostByMode(movePop)) closeMovePop();
}
// ghostByMode finds the visible ghost for a transition mode (null when the
// ghosts are hidden or that one has given way to a real node).
function ghostByMode(mode) {
  if (!ghostsOn) return null;
  return ghosts.find((g) => g.mode === mode && !g.hidden) || null;
}
// ghostAffordable reports whether the session's energy covers the move. With no
// energy pool in force every move is affordable.
function ghostAffordable(g) {
  const sess = state && state.session;
  if (!sess || !sess.HasEnergy) return true;
  return (sess.RemainingEnergy ?? sess.Energy ?? 0) >= g.cost;
}
// activateGhost makes a ghost's move: a plain command runs straight away, while
// observe and time open the small value popover beside the ghost first.
function activateGhost(g) {
  if (g.needsInput) { openMovePop(g.mode); return; }
  closeMovePop();
  selectedGhost = null;
  runMove(g.command);
}

// ── Header, log and inspector ────────────────────────────────────────────────

function badge(label, value, active, extraClass = "") {
  const cls = "badge" + (active ? " active" : "") + (extraClass ? " " + extraClass : "");
  return `<span class="${cls}">${escapeHtml(label)} <b>${escapeHtml(value)}</b></span>`;
}

function renderHUD(sess) {
  if (!sess) return;
  // The brand label carries the proper onto:// address of the current location
  // (URL form): "onto" and "://" keep their styling, the rest is the address.
  const rest = (sess.ShortOntoAddress || "").replace(/^onto:\/\//, "");
  brandEl.innerHTML = `onto<span>://</span><b class="brand-addr">${escapeHtml(rest)}</b>`;
  brandEl.title = sess.OntoAddress || sess.ShortOntoAddress || "";
  const parts = [
    badge("math", sess.Mathematics, sess.Mathematics !== DEFAULTS.Mathematics),
    badge("universe", sess.Universe, sess.Universe !== DEFAULTS.Universe),
    badge("Hubble", sess.HubbleVolume, sess.HubbleVolume !== DEFAULTS.HubbleVolume),
    badge("quantum", sess.Quantum, sess.Quantum !== DEFAULTS.Quantum),
    badge("sim", sess.Simulation, sess.Simulation > 0),
    badge("cons", sess.Consensus, sess.Consensus > 0),
    badge("observer", sess.Observer, sess.Observer !== DEFAULTS.Observer),
  ];
  axesEl.innerHTML = parts.join("");
  costEl.textContent = Math.round(sess.CumulativeCost || 0);
  renderGame(sess);
}

// renderGame updates the energy chip and objective badge from the session's
// game state. Both are hidden entirely when no energy/target is in force, so a
// non-game session shows only the cost chip.
function renderGame(sess) {
  // The 'new quest' button only re-rolls a quest in game mode; outside game mode
  // there is no energy pool or objective pool to draw from, so disable it. HasEnergy
  // is the game-mode signal — game mode always installs energy, non-game
  // sessions never do.
  if (questBtn) questBtn.disabled = !sess.HasEnergy;
  if (budgetEl) {
    // Zero max energy is not shown at all: no limit is in force (unlimited
    // spending). Finite energy spent down to nothing is shown as
    // "exhausted" — a limit is in force but no money is left — so the two are
    // never confused.
    if (sess.HasEnergy) {
      budgetEl.style.display = "";
      const remaining = sess.RemainingEnergy ?? sess.Energy ?? 0;
      const exhausted = remaining <= 0;
      const regen = sess.RegenPerMove ? " (+".concat(Math.round(sess.RegenPerMove), "/move)") : "";
      budgetValueEl.textContent = (exhausted ? "exhausted" : Math.round(remaining)) + regen;
      budgetEl.classList.toggle("low", exhausted);
      budgetEl.title = exhausted ? "Energy exhausted — no spending left" : "Energy remaining";
    } else {
      budgetEl.style.display = "none";
    }
  }
  if (!objectiveEl) return;
  if (!sess.HasTarget) { objectiveEl.style.display = "none"; return; }
  objectiveEl.style.display = "";
  const target = (sess.TargetShortAddress || "").replace(/^onto:\/\//, "");
  const par = Math.round(sess.Par || 0);
  const count = sess.ObjectiveCount || 0;
  const done = sess.ObjectivesDone || 0;
  if (sess.Won) {
    objectiveEl.className = "objective won";
    objectiveEl.textContent = `✓ you win — ${stars(sess.Stars)} (${Math.round(sess.CumulativeCost || 0)} / par ${par})`;
  } else if (sess.ReachedTarget) {
    objectiveEl.className = "objective reached";
    objectiveEl.textContent = `objective ${done + 1}/${count} reached — return home to complete it (par ${par})`;
  } else {
    objectiveEl.className = "objective";
    objectiveEl.textContent = `objective ${done + 1}/${count}: reach ${target} & return home (par ${par})`;
  }
}

// stars renders a 0..3 efficiency rating as filled and empty stars, matching
// the CLI win banner.
function stars(n) {
  n = Math.max(0, Math.min(3, n | 0));
  return "★".repeat(n) + "☆".repeat(3 - n);
}

function renderLog(s) {
  const hist = (s.session && s.session.History) || [];
  // Only re-render when something changed to avoid flicker/scroll resets.
  const signature = (s.response || "") + "|" + hist.length;
  if (signature === logEl.dataset.sig) return;
  logEl.dataset.sig = signature;
  if (s.response) {
    const div = document.createElement("div");
    div.className = "entry";
    div.textContent = s.response;
    logEl.appendChild(div);
    scrollLog();
    if (++logCount > 40) logEl.removeChild(logEl.firstChild);
  }
}

// scrollLog keeps the newest response in view: the bottom of the whole log
// when the console is open, or the start of the latest entry when it is
// collapsed to a short preview (so a long answer reads from its first line).
function scrollLog() {
  const last = logEl.lastElementChild;
  if (consoleEl && consoleEl.classList.contains("collapsed") && last) logEl.scrollTop = last.offsetTop;
  else logEl.scrollTop = logEl.scrollHeight;
}

// nodeInfo distils a NodeSnapshot into the fields the inspector reads: display
// name, description, canonical onto:// address, reachability, and the reality
// axes requiredTransition() diffs against the session. Stored on each node in
// syncNodes so the inspector needs no second graph lookup.
function nodeInfo(n) {
  return {
    id: n.ID,
    name: n.Name || n.ID,
    description: n.Description || "",
    address: n.OntoAddress || "",
    reachable: !!n.Reachable,
    Mathematics: n.Mathematics,
    Universe: n.Universe,
    HubbleVolume: n.HubbleVolume,
    Quantum: n.Quantum,
    Simulation: n.Simulation,
    Consensus: n.Consensus,
    Observer: n.Observer,
  };
}

// updatePreview recomputes the hovered route preview: the physical path from the
// current location to the hovered node, but only when that node is reachable by
// ordinary travel. It is cleared for the current node, unreachable nodes, or no
// hover, so the map only ever previews a journey a click would actually make.
// Called whenever the hover or the underlying state changes.
function updatePreview() {
  const sess = state && state.session;
  const cur = sess && sess.Location;
  const focusId = hoveredId || selectedId;
  const node = focusId ? nodes.get(focusId) : null;
  if (cur && node && node.reachable && focusId !== cur) {
    previewPath = physicalRoute(cur, focusId, edges);
    previewTotals = previewPath ? routeTotals(previewPath) : null;
  } else {
    previewPath = null;
    previewTotals = null;
  }
}

// renderInspector fills the floating top-left inspector. It describes where you
// are — the current node — by default, and switches to the hovered node's
// details while the pointer is over one. The footer answers "how do I get
// there?": you-are-here, click-to-travel (with the previewed route's hops, cost
// and distance) for a reachable same-reality node, a command chip when a reality
// transition is required (requiredTransition), or no-route when it's otherwise
// unreachable.
function renderInspector() {
  if (!inspectorEl) return;
  const sess = state && state.session;
  const ghost = ghostByMode(hoveredGhost) || (!hoveredId ? ghostByMode(selectedGhost) : null);
  if (ghost) { renderGhostInspector(ghost); return; }
  const curId = sess && sess.Location;
  const targetId = hoveredId || selectedId || curId;
  const node = targetId ? nodes.get(targetId) : null;
  const info = node && node.info;
  if (!info) { inspectorEl.innerHTML = ""; return; }
  let status;
  if (info.id === curId) {
    status = '<span class="insp-status here">you are here</span>';
  } else if (info.reachable) {
    // Hovering a node that isn't selected yet: a click selects it. The selected
    // node itself travels on double-click or Enter.
    const hint = info.id === selectedId ? `${DOUBLE_OR_ENTER} to travel` : `${TAP} to select · ${DOUBLE} to travel`;
    status = `<span class="insp-status go">${hint}</span>`;
    // Surface the previewed route's totals: hop count, summed travel cost, and
    // distance in km — the same figures the CLI `route` command reports.
    if (previewTotals) {
      const hops = `${previewTotals.steps} ${previewTotals.steps === 1 ? "hop" : "hops"}`;
      status +=
        `<span class="insp-status dim">${hops} · cost ${Math.round(previewTotals.cost)} · ${previewTotals.distance.toFixed(1)} km</span>`;
    }
  } else {
    const t = requiredTransition(sess, info);
    if (t) {
      const st = modeStyle(t.mode);
      status =
        '<span class="insp-status">needs</span>' +
        `<span class="cmd-chip" style="border-color:rgba(${st.rgb},0.5);color:rgb(${st.rgb})">${escapeHtml(t.command)}</span>` +
        `<span class="insp-status dim">to reach this ${escapeHtml(t.label)} · ${DOUBLE} to go</span>`;
    } else {
      status = '<span class="insp-status blocked">no route from here</span>';
    }
  }
  const desc = info.description ? `<div class="insp-desc">${escapeHtml(info.description)}</div>` : "";
  const addr = info.address ? `<div class="insp-addr" title="onto address">${escapeHtml(info.address)}</div>` : "";
  inspectorEl.innerHTML =
    `<div class="insp-title">${escapeHtml(info.name)}</div>` + desc + addr +
    `<div class="insp-foot">${status}</div>`;
}

// renderGhostInspector describes a ghost move: what the transition is, the
// command it runs and its cost, and whether your energy covers it.
function renderGhostInspector(g) {
  const st = modeStyle(g.mode);
  const chip = `<span class="cmd-chip" style="border-color:rgba(${st.rgb},0.5);color:rgb(${st.rgb})">${escapeHtml(g.command)}</span>`;
  const act = g.needsInput ? `${DOUBLE} to choose` : g.mode === selectedGhost ? `${DOUBLE_OR_ENTER} to go` : `${DOUBLE} to go`;
  const status = ghostAffordable(g)
    ? `${chip}<span class="insp-status">cost ${g.cost}</span><span class="insp-status go">${act}</span>`
    : `${chip}<span class="insp-status blocked">needs ${g.cost} energy</span>`;
  inspectorEl.innerHTML =
    `<div class="insp-title">${escapeHtml(g.icon)} new ${escapeHtml(g.label)} reality</div>` +
    `<div class="insp-desc">${escapeHtml(g.what || "")}</div>` +
    `<div class="insp-foot">${status}</div>`;
}

// renderDirty mirrors stateDTO.Dirty onto the save button (a dot appears when
// there are unsaved mutations) and keeps the module `dirty` flag the
// beforeunload guard reads in sync.
// renderQuestButton shows "new quest" only when rolling one can work (an
// objective pool is configured); otherwise the quest is fixed.
function renderQuestButton(s) {
  if (questBtn) questBtn.hidden = !(s && s.canRollQuest);
}

function renderDirty(s) {
  dirty = !!(s && s.dirty);
  if (saveBtn) saveBtn.classList.toggle("dirty", dirty);
}

// ── Force-directed layout ────────────────────────────────────────────────────

// REPULSION_MAX_NODES caps the all-pairs anti-overlap force. It is O(n²) per
// frame, so on an enormous, deeply-chained map (hundreds of generated nodes in
// one reality) it is what makes the map feel sluggish. Above this count we skip
// it entirely: repulsion only ever nudged co-located nodes apart, and the
// deterministic target spring below already lays every node out at its own home
// (the downward chain tree spreads siblings and depth on its own), so dropping
// it costs almost nothing visually while keeping the frame responsive.
const REPULSION_MAX_NODES = 350;

function tick() {
  const arr = [...nodes.values()];
  // Repulsion between every pair of nodes, now in three dimensions. It is only
  // there to keep nodes that share a layout home from overlapping, so it is
  // gentle — the deterministic target spring below owns the overall shape. On a
  // huge map (see REPULSION_MAX_NODES) it is skipped to keep the frame quick.
  if (arr.length <= REPULSION_MAX_NODES) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i], b = arr[j];
        let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        let d2 = dx * dx + dy * dy + dz * dz || 0.01;
        const f = 1400 / d2;
        const d = Math.sqrt(d2);
        const ux = dx / d, uy = dy / d, uz = dz / d;
        a.vx += ux * f; a.vy += uy * f; a.vz += uz * f;
        b.vx -= ux * f; b.vy -= uy * f; b.vz -= uz * f;
      }
    }
  }
  // Springs along edges pull connected nodes toward a rest length. They act in
  // the x/y plane only: z is owned by the depth-layer spring below, so an edge
  // never drags a node off its own nesting layer. The rest length varies by mode
  // (edgeRestLength) so a reality's locations cluster. Only physical edges
  // spring: a reality-transition edge spans two realities whose placement is
  // owned by the layout and the sphere spacing (separateShells), and pulling
  // along it would drag sibling spheres back into each other. This is a soft
  // trim on top of the deterministic target spring.
  for (const e of edges) {
    if (!isPhysical(e.Mode)) continue;
    const a = nodes.get(e.From), b = nodes.get(e.To);
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
    const f = (d - edgeRestLength(e.Mode)) * 0.008;
    const ux = dx / d, uy = dy / d;
    a.vx += ux * f; a.vy += uy * f;
    b.vx -= ux * f; b.vy -= uy * f;
  }
  // x/y: a firm spring toward the node's deterministic layout home (tx/ty), so
  // realities settle into ordered, predictable clusters instead of a random
  // organic scatter. z: a stiffer spring toward the node's depth layer, so
  // nested realities stack into shells. Then damping and integration.
  for (const n of arr) {
    n.vx += (n.tx - n.x) * 0.03; n.vy += (n.ty - n.y) * 0.03;
    n.vz += (layerZ(n.depth) - n.z) * 0.05;
    n.vx *= 0.86; n.vy *= 0.86; n.vz *= 0.86;
    n.x += n.vx; n.y += n.vy; n.z += n.vz;
  }
  stepCamera();
  draw();
  requestAnimationFrame(tick);
}

// ── Camera motion ────────────────────────────────────────────────────────────
// Keyboard flight, galaxy-map style: held keys set a desired velocity for the
// focus point and the camera eases toward it (and glides to a stop on release),
// so movement has a little inertia instead of stepping. Speeds are fractions of
// the camera distance per second, so the same key covers the same share of the
// screen at every zoom. Shift triples everything.
//
//   W/S or ↑/↓   move the focus forward/back across the map
//   A/D or ←/→   move it left/right
//   R/F          rise toward base reality / sink into deeper realities
//   Q/E          turn the heading
//   Z/X          tilt toward top-down / toward the ladder
//   + / -        zoom in / out
const keysDown = new Set();
const KEY_PAN_SPEED = 0.9;    // × dist per second
const KEY_TURN_SPEED = 1.6;   // radians per second
const KEY_ZOOM_SPEED = 1.6;   // log-distance per second
const KEY_EASE = 10;          // velocity response (per second)
const camVel = { forward: 0, strafe: 0, rise: 0, yaw: 0, pitch: 0 };
let lastFrame = performance.now();

function axisKeys(pos, neg) {
  return (pos.some((k) => keysDown.has(k)) ? 1 : 0) - (neg.some((k) => keysDown.has(k)) ? 1 : 0);
}

function stepCamera() {
  const now = performance.now();
  // Clamp dt so a backgrounded tab doesn't come back and fling the camera.
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const boost = keysDown.has("ShiftLeft") || keysDown.has("ShiftRight") ? 3 : 1;
  const want = {
    forward: axisKeys(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]),
    strafe: axisKeys(["KeyD", "ArrowRight"], ["KeyA", "ArrowLeft"]),
    rise: axisKeys(["KeyR", "PageUp"], ["KeyF", "PageDown"]),
    yaw: axisKeys(["KeyE"], ["KeyQ"]),
    pitch: axisKeys(["KeyZ"], ["KeyX"]),
  };
  const ease = 1 - Math.exp(-KEY_EASE * dt);
  let moving = false;
  for (const k of Object.keys(camVel)) {
    camVel[k] += (want[k] * boost - camVel[k]) * ease;
    if (Math.abs(camVel[k]) < 1e-3 && !want[k]) camVel[k] = 0;
    if (camVel[k]) moving = true;
  }
  if (moving) {
    camAnim = null; // flying by hand overrides any automatic flight
    const amount = KEY_PAN_SPEED * cam.dist * dt;
    let next = moveFocus(cam, camVel.forward, camVel.strafe, camVel.rise, amount);
    next = { ...next, yaw: next.yaw + camVel.yaw * KEY_TURN_SPEED * dt, pitch: clampPitch(next.pitch + camVel.pitch * KEY_TURN_SPEED * dt) };
    setCam(next);
  }
  const zoomKeys = axisKeys(["Minus", "NumpadSubtract"], ["Equal", "NumpadAdd"]);
  if (zoomKeys) {
    zoomPending += zoomKeys * KEY_ZOOM_SPEED * boost * dt;
    zoomAnchor = null; // keyboard zoom homes on the focus point
  }
  // Bleed off pending zoom over a few frames for a smooth glide.
  if (zoomPending) {
    camAnim = null;
    const step = Math.abs(zoomPending) < 1e-4 ? zoomPending : zoomPending * (1 - Math.exp(-14 * dt));
    zoomPending -= step;
    const a = zoomAnchor || { x: w / 2, y: h / 2 };
    setCam(zoomCamera(cam, Math.exp(step), a.x, a.y, w, h));
  }
  stepCamAnim();
}

// toScreen projects a world point with the live camera and the canvas's CSS-pixel
// size (draw() applies the devicePixelRatio transform, so CSS px are what the
// context draws in). Returns {x, y, depth, k, visible}; see project in logic.js.
function toScreen(n) { return project(n, cam, canvas.clientWidth, canvas.clientHeight); }
// screenOf is toScreen with a fallback to the canvas centre for a point behind
// the camera, for effects that just need somewhere sensible to originate.
function screenOf(n) {
  const p = n ? toScreen(n) : null;
  return p && p.visible ? p : { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
}
// fxScale is the on-screen size of one world unit at the focus, clamped, used to
// size the transition effects so they read at any zoom without swamping the
// screen when zoomed right in.
function fxScale() {
  const k = focalLength(canvas.clientHeight) / cam.dist;
  return Math.min(4, Math.max(0.25, k));
}

// ── Transition animation ─────────────────────────────────────────────────────
// detectTransition (logic.js) diffs a reality axis between snapshots; when it
// reports a change we queue an effect. Each transition plays its own
// character-matched animation (effectSpec picks the kind + duration): a universe
// shift fades reality to black and back, a quantum shift flickers through
// superposed ghosts, an observer shift blinks new eyes open, and so on. The
// colour always comes from that transition's modeStyle, so the effect matches
// the edges and the legend.
const effects = [];

// triggerEffect queues a transition's animation. Every transition plays its own
// character-matched effect (effectSpec), and a costly one — scaled by its σ cost
// via transitionIntensity/dramaSpec — also shakes the screen, harder the dearer
// the move, so cheap shifts get a near-zero shake and keep their quiet character.
// The number-storm overlay that bursts the old structure apart and reassembles
// it as the new one is the mathematical-structure shift's signature alone: it
// fires only for mode "math" (at full intensity), so other big moves (Hubble volume,
// universe) still shake with cost but don't borrow the numbers — their own
// dramatic flourishes are still to be designed.
function triggerEffect(mode, intensity = 0) {
  const now = performance.now();
  const { kind, duration } = effectSpec(mode);
  effects.push({ mode, kind, duration, start: now });
  const drama = dramaSpec(intensity);
  triggerShake(drama.shakeAmp, drama.shakeDuration);
  if (mode === "math" && drama.shatter) {
    effects.push({ mode, kind: "shatter", duration: drama.duration, start: now, drama, particles: null });
  }
}

// ── Screen shake ─────────────────────────────────────────────────────────────
// A costly transition rattles the canvas. triggerShake arms a decaying jitter
// scaled by the move's intensity (dramaSpec); shakeOffset returns the current
// frame's offset (or null once spent) for draw() to translate the whole scene
// by. The amplitude eases out (squared decay) so the world settles rather than
// stopping dead. A near-zero amplitude (a cheap shift) arms nothing.
let shake = null;

function triggerShake(amp, duration) {
  if (amp <= 0.1) return;
  shake = { start: performance.now(), duration, amp };
}

function shakeOffset() {
  if (!shake) return null;
  const p = (performance.now() - shake.start) / shake.duration;
  if (p >= 1) { shake = null; return null; }
  const a = shake.amp * (1 - p) * (1 - p);
  return { x: (Math.random() * 2 - 1) * a, y: (Math.random() * 2 - 1) * a };
}

// ── Transition sound ─────────────────────────────────────────────────────────
// Each reality transition plays its own layered, cinematic cue (soundSpec picks
// the voices in logic.js). The Web Audio context is created lazily — primed on
// the first user gesture (see unlockAudio) so the browser's autoplay policy is
// satisfied without a separate "click to enable" step, and lazily created by
// playSound too if a cue somehow fires first. A muted preference persists in
// localStorage and gates playback entirely.
//
// Each cue is sound-designed in a Star Wars / Alien spirit — organic and grungy
// rather than clean, so voices carry per-voice distortion (drive), ring
// modulation, FM at inharmonic ratios, and random pitch jitter (see logic.js).
// The graph gives every cue a shared, scored space. Each voice fans into a dry
// bus and a reverb send; the reverb is a ConvolverNode fed a synthesised
// decaying-noise impulse (no asset) after a short pre-delay, so tails bloom like
// a film score. Both buses pass through a gentle WaveShaper (analog-style warmth)
// and a DynamicsCompressor (glue + peak taming) before the destination.
// MASTER_GAIN keeps the mix gentle so a move never startles.
//
// One exception to the all-synthesised rule: the mathematical-structure shift
// also layers a single real recorded explosion (a CC0 sample, see
// MATH_EXPLOSION_URL) under its crystal chord, so the dearest move detonates.
const MASTER_GAIN = 0.12;
const REVERB_SECONDS = 3.4;   // impulse length — how long the tail rings
const REVERB_DECAY = 2.2;     // higher = faster decay (steeper tail)
const REVERB_WET = 0.38;      // reverb send level relative to the dry bus
const REVERB_PREDELAY = 0.03; // gap before the tail — pushes the space back
// The mathematical-structure shift layers a real recorded explosion under its
// synthesised crystal chord — the one audio asset in the app: a CC0 "weird
// explosion" (freesound.org/s/336009, public domain, no attribution required),
// embedded and served with the SPA. MATH_EXPLOSION_GAIN is its level relative to
// MASTER_GAIN, before the intensity lift in playSound.
const MATH_EXPLOSION_URL = "sounds/math-explosion.mp3";
const MATH_EXPLOSION_GAIN = 5.0;
let audioCtx = null;
let dryBus = null;    // voices → here (dry) → saturation
let wetSend = null;   // voices → here → pre-delay → convolver → saturation
let noiseBuffer = null; // shared white-noise source buffer for noise voices
let mathExplosionBuffer = null; // decoded math-only explosion sample (loadMathExplosion)
let muted = localStorage.getItem("onto.muted") === "1";

// makeImpulse builds a stereo impulse response as exponentially-decaying white
// noise — a cheap, dependency-free convolution reverb that sounds like a large,
// soft hall rather than a specific room.
function makeImpulse(ctx) {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * REVERB_SECONDS);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, REVERB_DECAY);
    }
  }
  return buf;
}

// makeNoise builds a couple of seconds of stereo white noise, looped by every
// "noise" voice to synthesise whooshes, risers, and air.
function makeNoise(ctx) {
  const len = Math.floor(ctx.sampleRate * 2);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

// saturationCurve is a soft tanh-style shaping curve: near-linear at low level,
// gently rounding peaks, so the mix reads as warm rather than clipped.
function saturationCurve() {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = 1.6;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x);
  }
  return curve;
}

// makeDriveCurve builds a per-voice distortion curve — the "grunge". amount 0 is
// clean; higher values fold peaks over into gritty, saturated harmonics so a
// voice reads as an abused analog source (metal, tape, blown speaker) rather than
// a clean oscillator. Uses the classic k-parameter soft-clip shape.
function makeDriveCurve(amount) {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = amount * 60;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

// ensureAudio lazily builds the context and the shared master chain on the first
// transition. Returns false if the browser has no Web Audio support.
function ensureAudio() {
  if (audioCtx) return true;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return false;
  audioCtx = new Ctor();
  const master = audioCtx.createDynamicsCompressor();
  const shaper = audioCtx.createWaveShaper();
  shaper.curve = saturationCurve();
  shaper.oversample = "2x";
  shaper.connect(master);
  master.connect(audioCtx.destination);
  dryBus = audioCtx.createGain();
  dryBus.gain.value = 1;
  dryBus.connect(shaper);
  const reverb = audioCtx.createConvolver();
  reverb.buffer = makeImpulse(audioCtx);
  const preDelay = audioCtx.createDelay(1);
  preDelay.delayTime.value = REVERB_PREDELAY;
  wetSend = audioCtx.createGain();
  wetSend.gain.value = REVERB_WET;
  wetSend.connect(preDelay).connect(reverb).connect(shaper);
  noiseBuffer = makeNoise(audioCtx);
  loadMathExplosion();
  return true;
}

// loadMathExplosion fetches and decodes the one real audio asset in the app — a
// CC0 "weird explosion" layered under the mathematical-structure cue (playSound).
// It's fired once from ensureAudio and cached, so the sample is decoded before a
// transition fires; a failure just leaves the synthesised cue to play alone. The
// URL is relative, served from the embedded static bundle like the page itself.
async function loadMathExplosion() {
  if (mathExplosionBuffer) return;
  try {
    const res = await fetch(MATH_EXPLOSION_URL);
    mathExplosionBuffer = await audioCtx.decodeAudioData(await res.arrayBuffer());
  } catch (err) {
    console.error("math explosion sample load failed", err);
  }
}

// playSample fires a decoded audio buffer through the same dry + reverb buses
// every synthesised voice uses, so a recorded sample sits in the same scored
// space (saturation, glue compression, and the shared tail) as the rest of the cue.
function playSample(buffer, gainValue, when) {
  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  const gain = audioCtx.createGain();
  gain.gain.value = gainValue * MASTER_GAIN;
  src.connect(gain);
  gain.connect(dryBus);
  gain.connect(wetSend);
  src.start(when);
}

// applyRing ring-modulates a voice: the signal passes through a gain node whose
// gain is swung by a sine at ring.freq. At depth 1 the gain crosses zero — true
// ring modulation, the clangorous metallic sidebands of classic sci-fi robots
// and alien voices; below 1 it stays partly open, blending toward tremolo.
// Returns the ring node so the caller keeps building the chain.
function applyRing(v, inNode, t0, t2) {
  const depth = v.ring.depth === undefined ? 1 : v.ring.depth;
  const ring = audioCtx.createGain();
  ring.gain.value = 1 - depth; // base offset; the modulator swings ±depth around it
  const mod = audioCtx.createOscillator();
  mod.frequency.value = v.ring.freq;
  const md = audioCtx.createGain();
  md.gain.value = depth;
  mod.connect(md).connect(ring.gain);
  mod.start(t0);
  mod.stop(t2 + 0.05);
  inNode.connect(ring);
  return ring;
}

// applyFM frequency-modulates an oscillator carrier: a modulator at freq×ratio
// bends the carrier's frequency by ±depth Hz. Non-integer ratios give inharmonic
// partials — struck metal, groaning hulls, organic "clang" — instead of a clean
// pitch, which is what pulls the timbre away from a synthesiser.
function applyFM(v, carrier, t0, t2) {
  const mod = audioCtx.createOscillator();
  mod.frequency.value = v.freq * v.fm.ratio;
  const md = audioCtx.createGain();
  md.gain.value = v.fm.depth;
  mod.connect(md).connect(carrier.frequency);
  mod.start(t0);
  mod.stop(t2 + 0.05);
}

// applyLFO wires a modulation oscillator onto a voice: a gain target multiplies
// the envelope (tremolo/flicker) via an inserted node; a pitch target sways the
// source's detune (vibrato/wobble); a filter target sweeps the filter cutoff
// (organic movement). Returns the (possibly new) output node so the caller can
// keep building the chain. The modulator runs for the voice's whole life.
function applyLFO(v, source, filter, envOut, t0, t2) {
  const mod = audioCtx.createOscillator();
  mod.frequency.value = v.lfo.freq;
  const depth = audioCtx.createGain();
  depth.gain.value = v.lfo.depth;
  mod.connect(depth);
  mod.start(t0);
  mod.stop(t2 + 0.05);
  if (v.lfo.target === "pitch" && source.detune) {
    depth.connect(source.detune); // cents
    return envOut;
  }
  if (v.lfo.target === "filter" && filter) {
    depth.connect(filter.frequency); // Hz
    return envOut;
  }
  // gain flicker: a node whose gain oscillates about 1 by ±depth.
  const trem = audioCtx.createGain();
  trem.gain.value = 1;
  depth.connect(trem.gain);
  envOut.connect(trem);
  return trem;
}

function playSound(mode, intensity = 0) {
  if (muted) return;
  try {
    if (!ensureAudio()) return;
    if (audioCtx.state === "suspended") audioCtx.resume();
    const now = audioCtx.currentTime;
    // Big moves hit harder: a costly transition (transitionIntensity) both lifts
    // every voice's level and, past the shatter threshold, adds a low-end impact
    // (impactVoices) under the character cue, so the sound scales with the σ cost
    // the same way the shake and the number storm do.
    const i = Math.max(0, Math.min(1, intensity));
    const gainScale = 0.75 + i * 0.6;
    const spec = soundSpec(mode);
    const voices = i >= SHATTER_MIN_INTENSITY ? [...spec.voices, ...impactVoices(i)] : spec.voices;
    for (const v of voices) {
      const t0 = now + (v.delay || 0);
      const t1 = t0 + v.attack;
      const t2 = t1 + v.release;

      // Source: filtered white noise for "noise" voices, otherwise an oscillator
      // (optionally FM'd for inharmonic, organic timbres).
      let source;
      if (v.type === "noise") {
        source = audioCtx.createBufferSource();
        source.buffer = noiseBuffer;
        source.loop = true;
      } else {
        source = audioCtx.createOscillator();
        source.type = v.type;
        source.frequency.setValueAtTime(v.freq, t0);
        if (v.freqEnd) source.frequency.exponentialRampToValueAtTime(v.freqEnd, t2);
        // detune + a random per-play jitter so repeats never sound identical.
        const jitter = v.jitter ? (Math.random() * 2 - 1) * v.jitter : 0;
        if (v.detune || jitter) source.detune.setValueAtTime((v.detune || 0) + jitter, t0);
        if (v.fm) applyFM(v, source, t0, t2);
      }

      // Per-voice chain:
      //   source → [ring mod] → [drive] → [filter sweep] → gain(env) → [LFO] → [pan]
      let node = source;
      if (v.ring) node = applyRing(v, node, t0, t2);
      if (v.drive) {
        const shaper = audioCtx.createWaveShaper();
        shaper.curve = makeDriveCurve(v.drive);
        shaper.oversample = "4x";
        node.connect(shaper);
        node = shaper;
      }
      let filter = null;
      if (v.filter) {
        filter = audioCtx.createBiquadFilter();
        filter.type = v.filter.type || "lowpass";
        filter.Q.value = v.filter.q || 1;
        filter.frequency.setValueAtTime(v.filter.freq, t0);
        if (v.filter.freqEnd) filter.frequency.exponentialRampToValueAtTime(v.filter.freqEnd, t2);
        node.connect(filter);
        node = filter;
      }
      const gain = audioCtx.createGain();
      // Linear attack up to the voice's peak, then an exponential decay to near
      // silence (exponential ramps can't reach exactly 0).
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(v.gain * MASTER_GAIN * gainScale, t1);
      gain.gain.exponentialRampToValueAtTime(0.0001, t2);
      node.connect(gain);
      let out = gain;
      if (v.lfo) out = applyLFO(v, source, filter, out, t0, t2);
      if (v.pan !== undefined && audioCtx.createStereoPanner) {
        const panner = audioCtx.createStereoPanner();
        panner.pan.value = v.pan;
        out.connect(panner);
        out = panner;
      }
      // Send each voice to both the dry bus and the reverb, so every layer sits
      // in the same scored space.
      out.connect(dryBus);
      out.connect(wetSend);
      source.start(t0);
      source.stop(t2 + 0.05);
    }
    // The mathematical-structure shift's signature: a real recorded explosion
    // fired at the top of the cue, beneath the synthesised crystal chord, so the
    // dearest move actually detonates instead of only chiming. Math-only, scaled
    // by the same intensity lift as the voices, and skipped silently if the
    // sample hasn't finished decoding yet.
    if (mode === "math" && mathExplosionBuffer) {
      playSample(mathExplosionBuffer, MATH_EXPLOSION_GAIN * gainScale, now);
    }
  } catch (err) {
    console.error("sound failed", err);
  }
}

// First-gesture audio unlock. A browser only lets an AudioContext start (or
// resume from "suspended") inside a real user gesture. Every cue is played after
// an await (the /api/execute round-trip), which on WebKit (Safari, iOS) falls
// outside the gesture window and would leave the context suspended, so no sound
// ever reaches the speakers. Chromium and Firefox use "sticky" activation and
// forgive this; Safari does not. Priming the context on the first pointer/key/
// touch anywhere — synchronously, inside that gesture — means every later
// playSound just works. It runs regardless of mute so unmuting mid-session needs
// no special case: a muted context simply sits idle (playSound short-circuits).
// The listeners are one-shot.
function unlockAudio() {
  if (!ensureAudio()) return;
  if (audioCtx.state === "suspended") audioCtx.resume();
}
for (const ev of ["pointerdown", "keydown", "touchstart"]) {
  window.addEventListener(ev, unlockAudio, { once: true });
}

// ── Header toggles (sound, theme, labels) and help ───────────────────────────

// Mute toggle: flips the preference, persists it, and reflects state in the
// button glyph/title. Muting never touches the audio graph — playSound simply
// short-circuits — so an in-flight sound is left to finish naturally.
const muteBtn = document.getElementById("mute");
function renderMute() {
  if (!muteBtn) return;
  muteBtn.textContent = muted ? "🔕" : "🔔";
  muteBtn.title = muted ? "Transition sounds off — click to unmute" : "Transition sounds on — click to mute";
  muteBtn.classList.toggle("muted", muted);
}
if (muteBtn) {
  muteBtn.addEventListener("click", () => {
    muted = !muted;
    localStorage.setItem("onto.muted", muted ? "1" : "0");
    renderMute();
  });
  renderMute();
}

// Theme toggle: flips the colour scheme, persists the choice, and re-reads the
// canvas colours so the map follows the DOM. Dark is the default; the choice is
// remembered across reloads. renderTheme() applies the current state, so calling
// it on load restores a saved light preference before the first paint.
const themeBtn = document.getElementById("theme");
let light = localStorage.getItem("onto.theme") === "light";
function renderTheme() {
  document.body.classList.toggle("light", light);
  refreshThemeColors();
  if (themeBtn) {
    themeBtn.textContent = light ? "☀️" : "🌙";
    themeBtn.title = light ? "Light scheme — click for dark" : "Dark scheme — click for light";
  }
}
if (themeBtn) {
  themeBtn.addEventListener("click", () => {
    light = !light;
    localStorage.setItem("onto.theme", light ? "light" : "dark");
    renderTheme();
  });
}
renderTheme();

// Label-mode toggle: cycles the control buttons between text + icons, text only,
// and icons only, persisting the choice. A mode class on the controls container
// drives the CSS that hides the label or the icon span; the toggle's own glyph
// reflects the current mode.
const LABEL_MODES = ["both", "text", "icons"];
const controlsEl = document.querySelector(".controls");
const labelsBtn = document.getElementById("labels");
let labelMode = localStorage.getItem("onto.labels") || "both";
if (!LABEL_MODES.includes(labelMode)) labelMode = "both";
function renderLabels() {
  if (controlsEl) {
    controlsEl.classList.toggle("labels-text", labelMode === "text");
    controlsEl.classList.toggle("labels-icons", labelMode === "icons");
  }
  if (labelsBtn) {
    labelsBtn.textContent = labelMode === "both" ? "Aa🙂" : labelMode === "text" ? "Aa" : "🙂";
    const desc = labelMode === "both" ? "text + icons" : labelMode === "text" ? "text only" : "icons only";
    labelsBtn.title = `Button labels: ${desc} — click to cycle`;
  }
}
if (labelsBtn) {
  labelsBtn.addEventListener("click", () => {
    labelMode = LABEL_MODES[(LABEL_MODES.indexOf(labelMode) + 1) % LABEL_MODES.length];
    localStorage.setItem("onto.labels", labelMode);
    renderLabels();
  });
}
renderLabels();

// Help modal: an About/Help overlay explaining reality transitions. Its axis
// table is built from the same cost-sorted view the legend uses, so the colours,
// commands, and costs never drift from the map and it reads cheapest-first.
(function initHelp() {
  const modal = document.getElementById("help-modal");
  const openBtn = document.getElementById("help-btn");
  const closeBtn = document.getElementById("help-close");
  const backdrop = document.getElementById("help-backdrop");
  const axesBox = document.getElementById("help-axes");
  if (!modal || !openBtn) return;
  if (axesBox) {
    axesBox.innerHTML = TRANSITIONS_BY_COST.map(({ mode, label, command, cost, what, refs }) => {
      const st = modeStyle(mode);
      const links = (refs || [])
        .map((r) => `<a class="help-ref" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.label)} ↗</a>`)
        .join("");
      const refsRow = links ? `<span class="help-axis-refs">${links}</span>` : "";
      return (
        '<div class="help-axis">' +
        `<i class="line" style="background:rgb(${st.rgb})"></i>` +
        `<span class="help-axis-name">${escapeHtml(label)}</span>` +
        `<span class="cmd-chip" style="border-color:rgba(${st.rgb},0.5);color:rgb(${st.rgb})">${escapeHtml(command)}</span>` +
        `<span class="help-axis-cost">${escapeHtml(cost || "")}</span>` +
        `<span class="help-axis-what">${escapeHtml(what || "")}</span>` +
        refsRow +
        "</div>"
      );
    }).join("");
  }
  const open = () => modal.classList.remove("hidden");
  const close = () => modal.classList.add("hidden");
  openBtn.addEventListener("click", open);
  if (closeBtn) closeBtn.addEventListener("click", close);
  if (backdrop) backdrop.addEventListener("click", close);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) {
      e.preventDefault();
      close();
    }
  });
})();

// ── Drawing the map: sizes, reality shells, grid and markers ─────────────────

// CUR_MIN_RADIUS is the on-screen radius the current location never drops below,
// whatever the zoom or map size. It is deliberately well above the ordinary dot
// floor (1.5) so the "you are here" marker (plus its green glow, drawn at
// r + 10) stays easy to spot even pulled right out over an enormous graph.
const CUR_MIN_RADIUS = 8;
// NODE_MAX_RADIUS caps a dot zoomed right in on, so one node never fills the view.
const NODE_MAX_RADIUS = 36;
// Labels are the costliest thing on the canvas and the first thing to turn a
// big map into noise, so only the LABEL_BUDGET nearest nodes drawn at least
// LABEL_MIN_RADIUS px across get one. The current, selected and hovered nodes
// are always labelled. Zooming in brings more labels in as dots grow.
const LABEL_BUDGET = 160;
const LABEL_MIN_RADIUS = 3;
// CULL_MARGIN keeps nodes just off the canvas edge in the frame so their halos
// and labels don't pop as they slide on screen.
const CULL_MARGIN = 60;

// nodeRadius sizes a node's dot from its projected scale (k, px per world unit).
function nodeRadius(isCur, p) {
  const r = Math.max((isCur ? 9 : 6) * p.k, isCur ? CUR_MIN_RADIUS : 1.5);
  return Math.min(r, NODE_MAX_RADIUS);
}

// drawRealityShells paints the nested reality spheres (realityShells in
// logic.js) behind the graph, so the map's Tegmark nesting reads at rest: the
// mathematical structure (Level IV) outermost, a bubble universe (Level II)
// nested inside it, and a Hubble volume (Level I) innermost with a thin dashed rim.
// The quantum branch (Level III) has no shell — its nodes stay tinted.
//
// The spheres are measured in world space from the nodes' live positions and
// drawn as their exact projected outline (shellSilhouette), so they keep their
// size and shape as the camera orbits and every node inside a sphere is drawn
// inside its outline. Each is shaded like a glass bubble: clear in the middle,
// glowing toward the rim. Spheres arrive outermost-first, so the big faint
// structure spheres paint behind the nested ones. A sphere the camera is inside
// (zoomed right in) is skipped rather than drawn inside-out.
const SHELL_LABEL_MIN_RADIUS = 34; // px: smaller spheres go unlabelled
function drawRealityShells(axes) {
  if (!graphNodes.length) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const posOf = (n) => {
    const live = nodes.get(n.ID);
    return live ? { x: live.x, y: live.y, z: live.z } : { x: 0, y: 0, z: 0 };
  };
  const shells = realityShells(graphNodes.filter((n) => nodes.has(n.ID)), posOf);
  const labels = [];
  ctx.save();
  for (const s of shells) {
    const sil = shellSilhouette({ x: s.cx, y: s.cy, z: s.cz }, s.radius, cam, w, h, axes);
    if (!sil) continue;
    if (sil.cx + sil.radius < 0 || sil.cx - sil.radius > w || sil.cy + sil.radius < 0 || sil.cy - sil.radius > h) continue;
    const st = shellStyle(s.kind);
    ctx.beginPath();
    ctx.moveTo(sil.points[0].x, sil.points[0].y);
    for (let i = 1; i < sil.points.length; i++) ctx.lineTo(sil.points[i].x, sil.points[i].y);
    ctx.closePath();
    // Glass-bubble shading: transparent core, colour building toward the rim.
    const g = ctx.createRadialGradient(sil.cx, sil.cy, 0, sil.cx, sil.cy, sil.radius);
    g.addColorStop(0, `rgba(${st.rgb},0)`);
    g.addColorStop(0.62, `rgba(${st.rgb},${st.fill * 0.25})`);
    g.addColorStop(0.92, `rgba(${st.rgb},${st.fill * 0.8})`);
    g.addColorStop(1, `rgba(${st.rgb},${st.fill * 1.4})`);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = st.width;
    ctx.strokeStyle = `rgba(${st.rgb},${st.line})`;
    ctx.setLineDash(st.dash);
    ctx.stroke();
    ctx.setLineDash([]);
    if (s.label && sil.radius >= SHELL_LABEL_MIN_RADIUS) labels.push({ s, sil, st });
  }
  // Labels last, over every rim. Each sits just outside the top of its own
  // sphere, centred, so it plainly belongs to that sphere. Where that spot is
  // taken (nested spheres share a top), it walks round the rim — starting from
  // its kind's preferred side (SHELL_LABEL_ANGLE) — to the first free spot, so
  // labels never stack. Outermost spheres claim their spots first.
  ctx.font = "11px ui-monospace, monospace";
  ctx.lineJoin = "round";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const placed = [];
  const step = Math.PI / 10;
  for (const { s, sil, st } of labels) {
    const text = `${SHELL_LABEL_KIND[s.kind] || s.kind} · ${abbreviateLabel(s.label, 18)}`;
    const tw = ctx.measureText(text).width + 6, th = 14;
    const pref = SHELL_LABEL_ANGLE[s.kind] ?? -Math.PI / 2;
    // Top first, then the kind's preferred side, then fanning out either way.
    const angles = [-Math.PI / 2, pref];
    for (let k = 1; k <= 6; k++) angles.push(pref - k * step, pref + k * step);
    let spot = null;
    for (const a of angles) {
      const p = rimPoint(sil, a);
      if (!p) continue;
      // Push the label's centre out from the rim far enough that the box clears it.
      const ux = Math.cos(a), uy = Math.sin(a);
      const reach = Math.abs(ux) * tw / 2 + Math.abs(uy) * th / 2 + 3;
      const cx = p.x + ux * reach, cy = p.y + uy * reach;
      const box = { x: cx - tw / 2, y: cy - th / 2, w: tw, h: th };
      if (!placed.some((b) => labelsOverlap(b, box))) { spot = { cx, cy, box }; break; }
    }
    if (!spot) continue;
    placed.push(spot.box);
    ctx.lineWidth = 3;
    ctx.strokeStyle = themeColors.bg;
    ctx.strokeText(text, spot.cx, spot.cy);
    ctx.fillStyle = `rgba(${st.rgb},0.95)`;
    ctx.fillText(text, spot.cx, spot.cy);
  }
  ctx.restore();
}

// strokeWorldSegment draws a world-space line clipped to the near plane, so a
// line that runs behind the camera still draws its visible part.
function worldSegment(a, b, axes, w, h) {
  const seg = clipSegment(toCamera(a, cam, axes), toCamera(b, cam, axes));
  if (!seg) return;
  const pa = projectCameraPoint(seg[0], w, h), pb = projectCameraPoint(seg[1], w, h);
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
}

// drawGrid paints a faint reference grid on the plane through the focus point
// (the x/y "ground" at the focus's depth layer), the galaxy-map trick that makes
// panning and tilting legible even over empty space. The cell size is a power of
// ten scaled to the zoom (gridSpacing), and lines are snapped to multiples of it
// so the grid stays fixed to the world and slides past as you move. Every tenth
// line is brighter, so a change of scale reads as the grid re-subdividing.
function drawGrid(axes, w, h) {
  const s = gridSpacing(cam.dist);
  const n = Math.min(60, Math.ceil((cam.dist * 1.4) / s));
  const t = cam.target;
  const ix0 = Math.round(t.x / s), iy0 = Math.round(t.y / s);
  const z = t.z;
  const lo = -n, hi = n;
  ctx.save();
  ctx.lineWidth = 1;
  for (const major of [false, true]) {
    ctx.beginPath();
    for (let i = lo; i <= hi; i++) {
      const ix = ix0 + i, iy = iy0 + i;
      if ((ix % 10 === 0) === major) {
        const x = ix * s;
        worldSegment({ x, y: (iy0 + lo) * s, z }, { x, y: (iy0 + hi) * s, z }, axes, w, h);
      }
      if ((iy % 10 === 0) === major) {
        const y = iy * s;
        worldSegment({ x: (ix0 + lo) * s, y, z }, { x: (ix0 + hi) * s, y, z }, axes, w, h);
      }
    }
    ctx.strokeStyle = themeColors.dim;
    ctx.globalAlpha = major ? 0.16 : 0.07;
    ctx.stroke();
  }
  ctx.restore();
}

// drawStalks drops a line from each highlighted node (current, selected,
// hovered) to the grid plane, with a small foot mark, so you can read how far
// above or below the focus layer a node sits — the depth cue a flat projection
// otherwise hides.
function drawStalks(ids, axes, w, h) {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = themeColors.dim;
  ctx.globalAlpha = 0.55;
  ctx.setLineDash([3, 3]);
  for (const id of ids) {
    const n = id ? nodes.get(id) : null;
    if (!n || !n.p || !n.p.visible) continue;
    const foot = { x: n.x, y: n.y, z: cam.target.z };
    ctx.beginPath();
    worldSegment(n, foot, axes, w, h);
    ctx.stroke();
    const fp = project(foot, cam, w, h, axes);
    if (fp.visible) {
      ctx.beginPath();
      ctx.arc(fp.x, fp.y, 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// drawFocusReticle marks the focus point — what the camera orbits and zooms
// about — as a small gapped crosshair at the canvas centre.
function drawFocusReticle(w, h) {
  const x = w / 2, y = h / 2, arm = 9, gap = 3;
  ctx.save();
  ctx.globalAlpha = 0.6;
  const stroke = () => {
    ctx.beginPath();
    ctx.moveTo(x - arm, y); ctx.lineTo(x - gap, y);
    ctx.moveTo(x + gap, y); ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm); ctx.lineTo(x, y - gap);
    ctx.moveTo(x, y + gap); ctx.lineTo(x, y + arm);
    ctx.stroke();
  };
  ctx.strokeStyle = "rgba(0,0,0,0.6)";
  ctx.lineWidth = 3;
  stroke();
  ctx.strokeStyle = themeColors.ink;
  ctx.lineWidth = 1.2;
  stroke();
  ctx.restore();
}

// youMarker is where the off-screen "you are here" arrow was last drawn (null
// when the current location is on screen); a click on it re-centres on you.
let youMarker = null;
const YOU_MARKER_HIT_R = 18;

// drawYouAreHere pins a green arrow to the canvas edge pointing toward the
// current location whenever it is off screen or behind the camera, so on a big
// map you always know which way home is. Click it (or press C) to fly back.
function drawYouAreHere(cur, axes, w, h) {
  youMarker = null;
  const n = cur ? nodes.get(cur) : null;
  if (!n || !n.p) return;
  const pad = 26;
  const onScreen = n.p.visible && n.p.x >= 0 && n.p.x <= w && n.p.y >= 0 && n.p.y <= h;
  if (onScreen) return;
  let dx, dy;
  if (n.p.visible) { dx = n.p.x - w / 2; dy = n.p.y - h / 2; }
  else { const c = toCamera(n, cam, axes); dx = c.x; dy = c.y; }
  const m = edgeIndicator(dx, dy, w, h, pad);
  if (!m) return;
  youMarker = m;
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.fillStyle = "rgba(87,226,165,0.18)";
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(m.angle);
  ctx.fillStyle = themeColors.good;
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.lineTo(-5, -7);
  ctx.lineTo(-1, 0);
  ctx.lineTo(-5, 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = themeColors.good;
  ctx.font = "11px ui-monospace, monospace";
  ctx.textAlign = m.x > w / 2 ? "right" : "left";
  ctx.fillText("you", m.x + (m.x > w / 2 ? -20 : 20), m.y + 4);
  ctx.restore();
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
function layoutGhosts(cur, axes, w, h) {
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
function drawGhosts(cur) {
  const from = cur ? nodes.get(cur) : null;
  if (!from || !from.p) return;
  ctx.save();
  for (const g of ghosts) {
    if (!g.p) continue;
    const p = g.p, ux = p.ux, uy = p.uy;
    const st = modeStyle(g.mode);
    const hot = g.mode === hoveredGhost || g.mode === selectedGhost;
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
    if (g.mode === selectedGhost) {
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
function planGhostLabels() {
  const plan = [];
  if (!ghostsOn) return plan;
  const cur = state && state.session ? state.session.Location : null;
  const from = cur ? nodes.get(cur) : null;
  const focused = hoveredGhost || selectedGhost || hoveredId === cur || selectedId === cur || (from && from.r >= GHOST_LABEL_NODE_R);
  const placed = [];
  const order = [...ghosts].sort((a, b) => (b.mode === hoveredGhost || b.mode === selectedGhost) - (a.mode === hoveredGhost || a.mode === selectedGhost));
  for (const g of order) {
    if (!g.p || g.hidden) continue;
    const hot = g.mode === hoveredGhost || g.mode === selectedGhost;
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
function drawGhostLabels(plan) {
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
function ghostAt(sx, sy) {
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

// ── The frame: drawing everything ────────────────────────────────────────────

function draw() {
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== canvas.clientWidth * dpr || canvas.height !== canvas.clientHeight * dpr) {
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Screen shake: a costly transition rattles the whole scene (triggerShake).
  // Applied as a decaying translate after the clear, so every layer — shells,
  // edges, nodes, effects — shudders together and settles.
  const sh = shakeOffset();
  if (sh) ctx.translate(sh.x, sh.y);
  const cur = state && state.session ? state.session.Location : null;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const axes = cameraAxes(cam);

  // Project every node exactly once per frame and cache the result (p, r,
  // onScreen) on the node: shells, edges, labels and hit-testing all read it, so
  // a large map costs one projection per node rather than one per use.
  for (const n of nodes.values()) {
    const p = project(n, cam, w, h, axes);
    n.p = p;
    n.r = p.visible ? nodeRadius(n.id === cur, p) : 0;
    n.onScreen = p.visible &&
      p.x > -CULL_MARGIN && p.x < w + CULL_MARGIN && p.y > -CULL_MARGIN && p.y < h + CULL_MARGIN;
  }

  drawGrid(axes, w, h);
  // Reality shells next, so the nested Tegmark-level circles sit behind the
  // edges and nodes as faint context rather than over them.
  drawRealityShells(axes);

  // Edges, batched: each mode has its own hue + dash, and cost owns the heft
  // (edgeWeight: log-scaled width and opacity), so edges sharing a mode and cost
  // draw identically. Grouping them into one path per style turns thousands of
  // stroke calls into a handful. Edges with an end behind the camera, or with
  // both ends off the same side of the canvas, are culled.
  const batches = new Map();
  for (const e of edges) {
    const a = nodes.get(e.From), b = nodes.get(e.To);
    if (!a || !b || !a.p.visible || !b.p.visible) continue;
    const pa = a.p, pb = b.p;
    if ((pa.x < 0 && pb.x < 0) || (pa.x > w && pb.x > w) || (pa.y < 0 && pb.y < 0) || (pa.y > h && pb.y > h)) continue;
    const key = e.Mode + "|" + e.Cost;
    let batch = batches.get(key);
    if (!batch) { batch = { mode: e.Mode, cost: e.Cost, segs: [] }; batches.set(key, batch); }
    batch.segs.push(pa, pb);
  }
  for (const batch of batches.values()) {
    const st = modeStyle(batch.mode);
    const wt = edgeWeight(batch.cost);
    ctx.lineWidth = wt.width;
    ctx.strokeStyle = `rgba(${st.rgb},${wt.alpha})`;
    ctx.setLineDash(st.dash);
    ctx.beginPath();
    for (let i = 0; i < batch.segs.length; i += 2) {
      ctx.moveTo(batch.segs[i].x, batch.segs[i].y);
      ctx.lineTo(batch.segs[i + 1].x, batch.segs[i + 1].y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Route preview: while a reachable node is hovered (or selected), trace the
  // physical path a travel would take — brighter, thicker solid segments in the
  // current-location green — and label each hop with its cost. Drawn under the
  // nodes so they stay legible on top; the totals go in the inspector.
  if (previewPath && previewPath.length) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(87,226,165,0.9)";
    ctx.fillStyle = themeColors.good;
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "center";
    for (const e of previewPath) {
      const a = nodes.get(e.From), b = nodes.get(e.To);
      if (!a || !b || !a.p.visible || !b.p.visible) continue;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y);
      ctx.lineTo(b.p.x, b.p.y);
      ctx.stroke();
      ctx.fillText(String(Math.round(e.Cost || 0)), (a.p.x + b.p.x) / 2, (a.p.y + b.p.y) / 2 - 4);
    }
    ctx.restore();
  }

  drawStalks([cur, selectedId, hoveredId], axes, w, h);

  // Paint on-screen nodes far-to-near so nearer nodes overlap farther ones — the
  // depth cue that sells the 3D rotation. The current location is forced to the
  // very end so it always paints on top: you must never lose track of where you
  // are.
  const drawn = [];
  for (const n of nodes.values()) if (n.onScreen) drawn.push(n);
  drawn.sort((a, b) => {
    if (a.id === cur) return 1;
    if (b.id === cur) return -1;
    return b.p.depth - a.p.depth;
  });
  // Depth range of what's on screen drives the relative fade (see depthAlpha).
  let minDepth = Infinity, maxDepth = -Infinity;
  for (const n of drawn) {
    if (n.p.depth < minDepth) minDepth = n.p.depth;
    if (n.p.depth > maxDepth) maxDepth = n.p.depth;
  }
  // Label level-of-detail: the nearest LABEL_BUDGET nodes big enough to read,
  // plus the current, selected and hovered nodes. drawn is far-to-near, so walk
  // it backwards.
  // Labels are placed greedily, highest priority first (current, selected,
  // hovered, then nearest), and a label that would overlap one already placed
  // is dropped, so names never print on top of each other; zoom in and the
  // dropped ones find room.
  const labelled = new Set();
  const placed = [];
  // The ghost ring is laid out first so node labels steer clear of it: each
  // ghost's dot and label box is pre-placed. (Your own, selected and hovered
  // nodes' labels are forced, so they still always show.)
  layoutGhosts(cur, axes, w, h);
  const ghostLabels = planGhostLabels();
  for (const g of ghosts) if (g.p) placed.push({ x: g.p.x - g.r, y: g.p.y - g.r, w: 2 * g.r, h: 2 * g.r });
  for (const l of ghostLabels) placed.push(l.box);
  const fontPx = (n) => Math.round(12 * Math.min(1.5, Math.max(0.85, n.p.k)));
  const tryLabel = (n, force) => {
    if (!n || !n.onScreen || labelled.has(n.id)) return false;
    const full = n.id === cur || n.id === selectedId || n.id === hoveredId;
    const text = full ? n.name : abbreviateLabel(n.name);
    const px = fontPx(n);
    const box = { x: n.p.x + n.r + 4, y: n.p.y + 4 - px, w: text.length * px * 0.6, h: px + 2 };
    if (!force && placed.some((b) => labelsOverlap(b, box))) return false;
    placed.push(box);
    labelled.add(n.id);
    return true;
  };
  for (const id of [cur, selectedId, hoveredId]) tryLabel(id ? nodes.get(id) : null, true);
  for (let i = drawn.length - 1, budget = LABEL_BUDGET; i >= 0 && budget > 0; i--) {
    if (drawn[i].r >= LABEL_MIN_RADIUS && tryLabel(drawn[i], false)) budget--;
  }
  const now = performance.now();
  for (const n of drawn) {
    const p = n.p, r = n.r;
    const isCur = n.id === cur;
    const isSel = n.id === selectedId;
    // Fade nodes by depth so a busy map stays readable; the current and selected
    // locations always stay at full opacity.
    const nodeAlpha = isCur || isSel ? 1 : depthAlpha(p.depth, minDepth, maxDepth);
    ctx.globalAlpha = nodeAlpha;
    // Spawn halo: a faint sphere around a node a reality transition just
    // revealed, fading and swelling over a couple of seconds (spawnHalo) before
    // it clears itself. Drawn behind the node, tinted with the transition colour.
    if (n.spawn) {
      const halo = spawnHalo(now - n.spawn);
      if (halo) {
        ctx.globalAlpha = halo.alpha * nodeAlpha;
        ctx.fillStyle = `rgba(${n.spawnRgb || "255,255,255"},1)`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + halo.grow, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = nodeAlpha;
      } else {
        n.spawn = 0;
      }
    }
    if (isCur) {
      ctx.fillStyle = "rgba(87,226,165,0.18)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = isCur ? themeColors.good : colorFor(n, state && state.session);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    // Selection ring: a bright outline marks the node a click or search picked.
    if (isSel) {
      ctx.strokeStyle = themeColors.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (!labelled.has(n.id)) continue;
    ctx.fillStyle = isCur ? themeColors.ink : themeColors.dim;
    ctx.font = `${fontPx(n)}px ui-monospace, monospace`;
    // Labels grow long fast, so abbreviate them by default; reveal the full name
    // for the current, selected and hovered nodes.
    const showFull = isCur || isSel || n.id === hoveredId;
    ctx.fillText(showFull ? n.name : abbreviateLabel(n.name), p.x + r + 4, p.y + 4);
    // Depth badge: the nesting-depth number to the left of each nested node, so
    // depth is legible without rotating. Base (depth 0) nodes are left unbadged.
    if (n.depth > 0) {
      ctx.fillStyle = isCur ? themeColors.ink : themeColors.depth;
      ctx.textAlign = "right";
      ctx.fillText(String(n.depth), p.x - r - 4, p.y + 4);
      ctx.textAlign = "left";
    }
  }
  ctx.globalAlpha = 1;

  // Ghosts paint over the nodes: they are the moves you can make right now and
  // win the hit test, so a neighbour's dot must never hide one.
  drawGhosts(cur);
  drawGhostLabels(ghostLabels);
  drawEffects(cur);
  drawFocusReticle(w, h);
  placeMovePop();
  drawYouAreHere(cur, axes, w, h);
}

// ── Transition effects: per-frame renderers ──────────────────────────────────

// drawEffects advances each active transition and hands it to the renderer for
// its kind (EFFECT_RENDERERS), passing normalised progress t in [0,1), the
// transition's rgb, the screen-space origin (the current location), and the
// canvas size. Finished effects are dropped. Called every frame from draw().
function drawEffects(curId) {
  if (!effects.length) return;
  const now = performance.now();
  const node = curId ? nodes.get(curId) : null;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const origin = screenOf(node);
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    const t = (now - e.start) / e.duration;
    if (t >= 1) { effects.splice(i, 1); continue; }
    const render = EFFECT_RENDERERS[e.kind] || EFFECT_RENDERERS.ripple;
    ctx.save();
    render(t, modeStyle(e.mode).rgb, origin, w, h, e);
    ctx.restore();
  }
}

// Each renderer draws one transition for progress t in [0,1). They run inside a
// ctx.save()/restore() so they can set alpha, line styles, and clips freely.
//
// buildShatter creates the one-off cloud of glyphs the mathematical-structure
// shift shatters into: each glyph gets a random outward direction and distance
// (scaled by the move's spread), a spin, a size (bigger at full intensity, which
// is where the math shift runs), a short numeric-or-symbolic token, and a target
// node on the new structure — sampled from the live graph with a small
// offset — to reassemble onto. A per-glyph launch delay staggers the burst so
// the explosion ripples out rather than leaving all at once. With no nodes yet
// it falls back to the origin, so the storm still resolves to where you are.
function buildShatter(drama) {
  const ids = [...nodes.keys()];
  const out = [];
  for (let k = 0; k < drama.glyphs; k++) {
    out.push({
      angle: Math.random() * Math.PI * 2,
      dist: drama.spread * (0.35 + Math.random() * 0.65),
      spin: (Math.random() * 2 - 1) * Math.PI * 2,
      size: 14 + Math.random() * (14 + drama.intensity * 30),
      delay: Math.random() * 0.12,
      glyph: shatterGlyph(),
      nodeId: ids.length ? ids[Math.floor(Math.random() * ids.length)] : null,
      offX: (Math.random() * 2 - 1) * 10,
      offY: (Math.random() * 2 - 1) * 10,
    });
  }
  return out;
}

// SHATTER_SYMBOLS is the palette of esoteric mathematical notation the structure
// shatters into alongside the digits — integrals and contour integrals, del and
// partials, n-ary sums/products, set and logic operators, tensor/direct sums,
// aleph and beth numbers, the Weierstrass ℘, blackboard-bold number sets, Greek,
// and a few arcane relations (bowtie, multimap, pitchfork). All are BMP code
// points (single UTF-16 units) so plain string indexing samples them cleanly,
// and the renderer uses a symbol-capable font fallback so none render as tofu.
const SHATTER_SYMBOLS =
  "∫∮∯∇∂∑∏∐√∞∅∈∋⊂⊃∪∩⋃⋂∀∃∴∵≡≅≈⊕⊗⊙⊢⊨⋀⋁⨁⨂⨆⨅⨌⟨⟩↦⇒⇔ℵℶℷ℘ℝℂℤℕℚλπφψΩΓΔΘΛΞΣΦΨ≺≻⋈⋔⊸⅋";

// shatterGlyph returns one token the structure shatters into: about half the time
// an esoteric mathematical symbol (occasionally a short cluster), otherwise a
// short run of digits, so raw numbers and notation spill out together rather than
// a uniform digit rain.
function shatterGlyph() {
  if (Math.random() < 0.5) {
    const n = Math.random() < 0.3 ? 2 : 1;
    let s = "";
    for (let i = 0; i < n; i++) s += SHATTER_SYMBOLS[Math.floor(Math.random() * SHATTER_SYMBOLS.length)];
    return s;
  }
  const len = 1 + Math.floor(Math.random() * 3);
  let s = "";
  for (let i = 0; i < len; i++) s += Math.floor(Math.random() * 10);
  return s;
}

const EFFECT_RENDERERS = {
  // Plain travel and unknown modes: staggered expanding rings from the origin.
  ripple(t, rgb, o) {
    for (let k = 0; k < 3; k++) {
      const tt = t - k * 0.12;
      if (tt <= 0) continue;
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${rgb},${(1 - tt) * 0.9})`;
      ctx.lineWidth = 2.5 * (1 - tt) + 0.5;
      ctx.arc(o.x, o.y, 12 + tt * 130 * fxScale(), 0, Math.PI * 2);
      ctx.stroke();
    }
  },

  // Universe shift: the whole screen dissolves to a dark tinted void at the
  // midpoint, then the new bubble universe fades back in.
  fade(t, rgb, o, w, h) {
    const a = Math.sin(t * Math.PI);            // 0 → 1 → 0
    ctx.fillStyle = `rgba(6,4,14,${Math.min(1, a * 1.6)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `rgba(${rgb},${a * 0.25})`; // a wash of the universe's hue
    ctx.fillRect(0, 0, w, h);
  },

  // Quantum shift: several jittered, flickering ghost rings — superposed
  // possibilities collapsing to one.
  superposition(t, rgb, o) {
    const fade = 1 - t;
    for (let k = 0; k < 6; k++) {
      const jx = (Math.random() - 0.5) * 26 * fade;
      const jy = (Math.random() - 0.5) * 26 * fade;
      const r = 10 + t * 120 * fxScale() + Math.random() * 22;
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${rgb},${(0.15 + Math.random() * 0.5) * fade})`;
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.arc(o.x + jx, o.y + jy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  },

  // Hubble-volume move: a bright bar sweeps sideways across the map with a trailing
  // wake, like scrubbing along a filmstrip.
  sweep(t, rgb, o, w, h) {
    const x = t * (w + 160) - 80;
    const g = ctx.createLinearGradient(x - 90, 0, x + 30, 0);
    g.addColorStop(0, `rgba(${rgb},0)`);
    g.addColorStop(0.85, `rgba(${rgb},${0.45 * (1 - t * 0.4)})`);
    g.addColorStop(1, `rgba(${rgb},${0.85 * (1 - t * 0.4)})`);
    ctx.fillStyle = g;
    ctx.fillRect(x - 90, 0, 120, h);
    ctx.strokeStyle = `rgba(235,240,255,${0.55 * (1 - t)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  },

  // Simulation shift: the frame tears into horizontally-displaced scanline
  // bands, as if the world is being re-rendered.
  glitch(t, rgb, o, w, h) {
    const fade = 1 - t;
    for (let b = 0; b < 16; b++) {
      if (Math.random() > 0.55) continue;
      const by = Math.random() * h;
      const bh = 3 + Math.random() * 18;
      const off = (Math.random() - 0.5) * 70 * fade;
      ctx.fillStyle = `rgba(${rgb},${(0.08 + Math.random() * 0.3) * fade})`;
      ctx.fillRect(off, by, w, bh);
    }
  },

  // Observer shift: eyelids close from top and bottom and reopen — waking as a
  // different observer.
  blink(t, rgb, o, w, h) {
    const a = Math.sin(t * Math.PI);           // fully shut at the midpoint
    const lid = a * (h / 2 + 2);
    ctx.fillStyle = "rgba(3,4,11,0.97)";
    ctx.fillRect(0, 0, w, lid);
    ctx.fillRect(0, h - lid, w, lid);
    ctx.fillStyle = `rgba(${rgb},${0.6 * a})`; // glowing rim on each lid edge
    ctx.fillRect(0, lid - 2, w, 2);
    ctx.fillRect(0, h - lid, w, 2);
  },

  // Consensus drift: a heavy, wobbling shockwave rolls outward as agreed reality
  // settles into a new shape.
  shockwave(t, rgb, o) {
    const fade = 1 - t;
    const base = 10 + t * 200 * fxScale();
    ctx.strokeStyle = `rgba(${rgb},${0.9 * fade})`;
    ctx.lineWidth = 3 * fade + 0.5;
    ctx.beginPath();
    for (let ang = 0; ang <= Math.PI * 2 + 0.16; ang += 0.16) {
      const r = base + Math.sin(ang * 6 + t * 18) * 12 * fade;
      const px = o.x + Math.cos(ang) * r, py = o.y + Math.sin(ang) * r;
      if (ang === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  },

  // Time shift: a clock hand sweeps a full turn around the origin, tracing a
  // dial as it goes.
  clock(t, rgb, o) {
    const R = 130 * fxScale();
    const fade = 1 - t;
    ctx.strokeStyle = `rgba(${rgb},${0.35 * fade})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(o.x, o.y, R, 0, Math.PI * 2);
    ctx.stroke();
    const ang = -Math.PI / 2 + t * Math.PI * 2;
    ctx.strokeStyle = `rgba(${rgb},${0.9 * fade})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(o.x, o.y);
    ctx.lineTo(o.x + Math.cos(ang) * R, o.y + Math.sin(ang) * R);
    ctx.stroke();
    ctx.strokeStyle = `rgba(${rgb},${0.55 * fade})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(o.x, o.y, R, -Math.PI / 2, ang);
    ctx.stroke();
  },

  // Mathematical shift: the underlying grid of structure flashes into view and
  // fades, exposing the maths beneath the world.
  grid(t, rgb, o, w, h) {
    const a = Math.sin(t * Math.PI);
    ctx.strokeStyle = `rgba(${rgb},${0.35 * a})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const gap = 40;
    for (let x = 0; x <= w; x += gap) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = 0; y <= h; y += gap) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
  },

  // The mathematical-structure shift's signature (armed for mode "math" only in
  // triggerEffect): the old structure detonates into a storm of numbers that
  // shoots out from where you are — fast, on an ease-out burst so it explodes
  // then coasts — before reassembling onto the new structure's node positions.
  // Particles are built once (stored on the effect) then re-targeted to the live
  // nodes every frame, so they land on the new structure even as the camera
  // reframes and the layout settles. Each glyph draws a short motion-blur trail
  // (a few dimmer copies at earlier times) so the explosion and the gather both
  // streak, and a per-glyph launch delay ripples the blast outward.
  shatter(t, rgb, o, w, h, e) {
    if (!e.particles) e.particles = buildShatter(e.drama);
    const easeOut = (x) => 1 - Math.pow(1 - x, 3);          // fast then coasting
    const smooth = (x) => x * x * (3 - 2 * x);
    // posAt places a glyph at animation time tt: an ease-out fling apart for the
    // first half, then a smooth draw-back to its target node over the second.
    const posAt = (p, tt) => {
      const lt = Math.max(0, Math.min(1, (tt - p.delay) / (1 - p.delay)));
      const burst = easeOut(Math.min(1, lt / 0.5));
      const gather = smooth(Math.max(0, (lt - 0.45) / 0.55));
      const ex = o.x + Math.cos(p.angle) * p.dist * burst;
      const ey = o.y + Math.sin(p.angle) * p.dist * burst;
      const tgt = p.nodeId && nodes.has(p.nodeId) ? screenOf(nodes.get(p.nodeId)) : o;
      return {
        x: ex + (tgt.x + p.offX - ex) * gather,
        y: ey + (tgt.y + p.offY - ey) * gather,
        gather,
      };
    };
    const fadeIn = Math.min(1, t / 0.1);
    const fadeOut = 1 - Math.max(0, (t - 0.9) / 0.1);
    const trails = [0, 0.035, 0.07];   // trailing copies at earlier times
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const p of e.particles) {
      // ui-monospace keeps the digits crisp; the symbol fonts cover any esoteric
      // glyph the mono face lacks (per-glyph fallback), so notation never tofus.
      ctx.font = `${p.size}px ui-monospace, "Apple Symbols", "Segoe UI Symbol", "STIX Two Math", monospace`;
      for (let ti = trails.length - 1; ti >= 0; ti--) {
        const { x, y, gather } = posAt(p, t - trails[ti]);
        const alpha = fadeIn * fadeOut * (1 - gather * 0.8) * (1 - ti * 0.32);
        if (alpha <= 0) continue;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.spin * (t - trails[ti]));
        ctx.fillStyle = `rgba(${rgb},${alpha})`;
        ctx.fillText(p.glyph, 0, 0);
        ctx.restore();
      }
    }
  },
};

// ── Interaction ──────────────────────────────────────────────────────────────

// nodeAt returns the node under the screen point, matching what the user sees and
// can act on. It reads the projection draw() cached on each node last frame.
// Among every node within the hit radius it prefers the nearest *reachable* one
// (the blue "travel here" nodes), falling back to the nearest node of any kind
// so unreachable places can still be hovered, inspected and selected. This
// matters where nodes crowd a single spot, as an auto-generated chain does.
// "Nearest" is the smallest projected depth — the same front-to-back order
// draw() paints in — so the pick is the one on top.
function nodeAt(sx, sy) {
  const cur = state && state.session ? state.session.Location : null;
  let top = null, topDepth = Infinity;
  let reachable = null, reachableDepth = Infinity;
  for (const n of nodes.values()) {
    const p = n.p;
    if (!p || !n.onScreen) continue;
    const dx = sx - p.x, dy = sy - p.y;
    const hit = Math.max(n.r + 4, 8);
    if (dx * dx + dy * dy > hit * hit) continue;
    if (p.depth < topDepth) { topDepth = p.depth; top = n; }
    if (n.reachable && n.id !== cur && p.depth < reachableDepth) {
      reachableDepth = p.depth; reachable = n;
    }
  }
  return reachable || top;
}

// ── Mouse ────────────────────────────────────────────────────────────────────
// Galaxy-map controls:
//   left-drag            orbit about the focus point
//   right-drag, middle-drag or Shift+drag   pan (grab the map and slide it)
//   wheel / pinch        zoom toward the cursor
//   click a node         select it and fly the focus to it
//   double-click a node  travel there (Enter does the same for the selection)
// A press only counts as a click if the pointer barely moved, so a drag that
// starts on a node still orbits or pans instead of selecting.
const CLICK_SLOP = 4;
let dragging = null;
// The node under the pointer, if any. draw() reveals its full (un-abbreviated)
// label; cleared while dragging and when the pointer leaves the canvas.
let hoveredId = null;
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("mousedown", (e) => {
  e.preventDefault();
  // Keyboard flight needs the page, not a text box, to have focus.
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  const pan = e.button === 1 || e.button === 2 || e.shiftKey;
  dragging = { x0: e.clientX, y0: e.clientY, moved: false, pan, button: e.button };
});
canvas.addEventListener("mousemove", (e) => {
  if (dragging) {
    if (hoveredId !== null || hoveredGhost !== null) { hoveredId = null; hoveredGhost = null; updatePreview(); renderInspector(); }
    return;
  }
  // Ghosts sit on top of the map, so they win the hit test over nodes.
  const ghost = ghostAt(e.offsetX, e.offsetY);
  const hit = ghost ? null : nodeAt(e.offsetX, e.offsetY);
  const id = hit ? hit.id : null;
  const gm = ghost ? ghost.mode : null;
  if (id !== hoveredId || gm !== hoveredGhost) { hoveredId = id; hoveredGhost = gm; updatePreview(); renderInspector(); }
  const overMarker = youMarker && Math.hypot(e.offsetX - youMarker.x, e.offsetY - youMarker.y) <= YOU_MARKER_HIT_R;
  canvas.style.cursor = hit || ghost || overMarker ? "pointer" : "";
});
canvas.addEventListener("mouseleave", () => {
  if (hoveredId !== null || hoveredGhost !== null) { hoveredId = null; hoveredGhost = null; updatePreview(); renderInspector(); }
});
window.addEventListener("mousemove", (e) => {
  if (!dragging) return;
  if (!dragging.moved) {
    if (Math.hypot(e.clientX - dragging.x0, e.clientY - dragging.y0) < CLICK_SLOP) return;
    dragging.moved = true;
    camAnim = null; // a manual drag cancels any in-flight automatic flight
    zoomPending = 0;
    canvas.classList.add(dragging.pan ? "panning" : "orbiting");
  }
  if (dragging.pan) {
    setCam(panCamera(cam, e.movementX, e.movementY, canvas.clientHeight));
  } else {
    setCam(orbitCamera(cam, e.movementX, e.movementY));
  }
});
window.addEventListener("mouseup", (e) => {
  const d = dragging;
  dragging = null;
  canvas.classList.remove("panning", "orbiting");
  if (!d || d.moved || d.button !== 0 || e.target !== canvas) return;
  clickAt(e.offsetX, e.offsetY);
});
canvas.addEventListener("dblclick", (e) => actAt(e.offsetX, e.offsetY));
// clickAt is a click (or a touch tap) at a canvas point: the off-screen "you"
// arrow re-centres on you; a ghost or node selects it; empty space leaves the
// selection alone (Esc clears it).
function clickAt(x, y) {
  if (youMarker && Math.hypot(x - youMarker.x, y - youMarker.y) <= YOU_MARKER_HIT_R) {
    locateCurrent();
    return;
  }
  const ghost = ghostAt(x, y);
  if (movePop && (!ghost || ghost.mode !== movePop)) closeMovePop();
  if (ghost) { selectGhost(ghost.mode); return; }
  const hit = nodeAt(x, y);
  if (hit) selectNode(hit.id);
}
// actAt is a double-click (or double-tap) at a canvas point: make a ghost's
// move, or go to the node (journeyTo via travelToSelected).
function actAt(x, y) {
  const ghost = ghostAt(x, y);
  if (ghost) { selectGhost(ghost.mode); activateGhost(ghost); return; }
  const hit = nodeAt(x, y);
  if (!hit) return;
  selectNode(hit.id);
  travelToSelected();
}

// ── Touch ────────────────────────────────────────────────────────────────────
// Phone and tablet controls, mirroring the mouse:
//   one-finger drag        orbit about the focus point
//   two-finger drag        pan
//   pinch                  zoom about the point between the fingers
//   tap                    select (same as a click)
//   double-tap             go to / make the move the first tap selected (as a double-click)
// The canvas has touch-action: none and every handler cancels the event, so the
// browser neither scrolls nor zooms the page nor synthesises mouse events. A
// gesture that ever had two fingers down never counts as a tap.
const TAP_SLOP = 10;            // px a finger may wander and still tap
const DOUBLE_TAP_MS = 320;      // max gap between the taps of a double-tap
const DOUBLE_TAP_SLOP = 30;     // px between the two taps of a double-tap
let touchGesture = null;        // {x0, y0, moved, multi, last: {x, y}, pinch}
let lastTap = null;             // {t, x, y} of the previous tap
function touchPoint(t) {
  const r = canvas.getBoundingClientRect();
  return { x: t.clientX - r.left, y: t.clientY - r.top };
}
// pinchState is the midpoint and finger spread of the first two touches.
function pinchState(touches) {
  const a = touchPoint(touches[0]), b = touchPoint(touches[1]);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
}
function stopAutoCamera() {
  camAnim = null;
  zoomPending = 0;
}
canvas.addEventListener("touchstart", (e) => {
  e.preventDefault();
  unlockAudio();
  // First touch on the map: let the phone layout fade the hint and colour key.
  document.body.classList.add("map-touched");
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (e.touches.length === 1) {
    const p = touchPoint(e.touches[0]);
    touchGesture = { x0: p.x, y0: p.y, moved: false, multi: false, last: p, pinch: null };
  } else if (touchGesture) {
    touchGesture.multi = true;
    touchGesture.pinch = pinchState(e.touches);
  }
}, { passive: false });
canvas.addEventListener("touchmove", (e) => {
  e.preventDefault();
  const g = touchGesture;
  if (!g) return;
  if (e.touches.length >= 2) {
    const now = pinchState(e.touches);
    const was = g.pinch || now;
    stopAutoCamera();
    // Pan by the midpoint's travel, then zoom about the new midpoint by how
    // much the fingers spread, so the map stays pinned under both fingers.
    setCam(panCamera(cam, now.x - was.x, now.y - was.y, canvas.clientHeight));
    setCam(zoomCamera(cam, was.d / now.d, now.x, now.y, canvas.clientWidth, canvas.clientHeight));
    g.pinch = now;
    g.moved = true;
    return;
  }
  const p = touchPoint(e.touches[0]);
  if (!g.moved && Math.hypot(p.x - g.x0, p.y - g.y0) < TAP_SLOP) return;
  if (!g.moved) { g.moved = true; stopAutoCamera(); }
  // After a pinch, the finger left on the glass resumes orbiting from where it
  // is now rather than jumping by the whole pinch.
  if (g.pinch) { g.pinch = null; g.last = p; return; }
  setCam(orbitCamera(cam, p.x - g.last.x, p.y - g.last.y));
  g.last = p;
}, { passive: false });
canvas.addEventListener("touchend", (e) => {
  e.preventDefault();
  const g = touchGesture;
  if (!g) return;
  if (e.touches.length > 0) {
    // One finger lifted from a pinch: carry on with the one that remains.
    g.pinch = e.touches.length >= 2 ? pinchState(e.touches) : null;
    if (e.touches.length === 1) g.last = touchPoint(e.touches[0]);
    return;
  }
  touchGesture = null;
  if (g.moved || g.multi) return;
  const now = performance.now();
  const p = { x: g.x0, y: g.y0 };
  if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < DOUBLE_TAP_SLOP) {
    // The first tap selected the target and started flying the camera to it,
    // so by now it has moved on screen: act on that selection rather than on
    // whatever sits under the second tap.
    lastTap = null;
    if (selectedGhost || selectedId) travelToSelected();
    return;
  }
  lastTap = { t: now, x: p.x, y: p.y };
  clickAt(p.x, p.y);
}, { passive: false });
canvas.addEventListener("touchcancel", () => { touchGesture = null; });
// selectGhost picks a ghost move (clearing any node selection) so the inspector
// describes it and Enter makes it. The camera stays put: the ghost is always
// right beside you.
function selectGhost(mode) {
  selectedId = null;
  selectedGhost = mode;
  if (movePop && movePop !== mode) closeMovePop();
  updatePreview();
  renderInspector();
}
// Warn before leaving with unsaved mutations, so a branch-heavy session isn't
// lost to an accidental navigation. Armed only while the server reports dirty.
window.addEventListener("beforeunload", (e) => {
  if (!dirty) return;
  e.preventDefault();
  e.returnValue = "";
});

// ── Wheel and pinch zoom ─────────────────────────────────────────────────────

// Wheel zoom. The delta is used as-is (normalised to pixels) rather than as a
// fixed step per event, so a trackpad's stream of small deltas zooms smoothly
// and a mouse wheel's big notches glide (tick() bleeds zoomPending off over a
// few frames). A trackpad pinch arrives as a ctrl+wheel with small deltas, so it
// is scaled up to feel direct. The zoom is anchored on the cursor.
const WHEEL_ZOOM_RATE = 0.0015;   // log-distance per pixel of wheel delta
const PINCH_ZOOM_RATE = 0.01;
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  let dy = e.deltaY;
  if (e.deltaMode === 1) dy *= 16;
  else if (e.deltaMode === 2) dy *= canvas.clientHeight;
  zoomPending += dy * (e.ctrlKey ? PINCH_ZOOM_RATE : WHEEL_ZOOM_RATE);
  zoomPending = Math.max(-4, Math.min(4, zoomPending));
  zoomAnchor = { x: e.offsetX, y: e.offsetY };
}, { passive: false });

// ── Keyboard ─────────────────────────────────────────────────────────────────
// Held keys fly the camera (see stepCamera); a few one-shot keys act on the map.
// Everything is ignored while typing in a text box or with a modifier other
// than Shift, and while the home confirmation or help dialog owns the keyboard.
const FLIGHT_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "KeyR", "KeyF", "KeyQ", "KeyE", "KeyZ", "KeyX",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown",
  "Equal", "Minus", "NumpadAdd", "NumpadSubtract", "ShiftLeft", "ShiftRight",
]);
function typingIn(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}
function helpOpen() {
  const m = document.getElementById("help-modal");
  return m && !m.classList.contains("hidden");
}
window.addEventListener("keydown", (e) => {
  if (typingIn(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (helpOpen() || (state && state.awaitingHomeConfirm)) return;
  if (FLIGHT_KEYS.has(e.code)) {
    keysDown.add(e.code);
    if (!e.code.startsWith("Shift")) e.preventDefault();
    return;
  }
  switch (e.code) {
    case "KeyC": e.preventDefault(); locateCurrent(); break;
    case "Enter": case "NumpadEnter":
      // Leave Enter alone on a focused button (it presses the button).
      if (e.target && e.target.tagName === "BUTTON") break;
      e.preventDefault(); travelToSelected(); break;
    case "Escape":
      if (movePop) { e.preventDefault(); closeMovePop(); }
      else if (selectedGhost) { e.preventDefault(); selectedGhost = null; renderInspector(); }
      else if (selectedId) { e.preventDefault(); selectNode(null); }
      break;
    case "KeyM": e.preventDefault(); toggleGhosts(); break;
    case "KeyL": e.preventDefault(); toggleConsole(); break;
    case "Slash": e.preventDefault(); if (searchInput) { searchInput.focus(); searchInput.select(); } break;
    case "Period": e.preventDefault(); setFitView(); break;
  }
});
window.addEventListener("keyup", (e) => { keysDown.delete(e.code); });
// Releasing keys while another window has focus never fires keyup here, so drop
// everything on blur rather than flying on forever.
window.addEventListener("blur", () => keysDown.clear());

// ── Search ───────────────────────────────────────────────────────────────────
// Find a place by name or ID and fly to it (press / to jump to the box). The
// suggestion list is rebuilt as you type from searchNodes' ranking; Enter
// selects the best match, focuses the camera on it and hands the keyboard back
// to the map, so a second Enter travels there.
const searchInput = document.getElementById("map-search");
const searchList = document.getElementById("map-search-list");
if (searchInput) {
  const refreshSuggestions = () => {
    if (!searchList) return;
    const found = searchNodes(nodes.values(), searchInput.value, 12);
    searchList.innerHTML = found
      .map((n) => `<option value="${escapeHtml(n.name)}">${escapeHtml(n.id)}</option>`)
      .join("");
  };
  searchInput.addEventListener("input", refreshSuggestions);
  // Picking a suggestion with the mouse fills the box with that exact name
  // (firing change, not Enter), so an exact match flies there straight away.
  searchInput.addEventListener("change", () => {
    const [best] = searchNodes(nodes.values(), searchInput.value, 1);
    if (best && best.name.toLowerCase() === searchInput.value.trim().toLowerCase()) {
      selectNode(best.id);
      searchInput.blur();
    }
  });
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); searchInput.blur(); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const [best] = searchNodes(nodes.values(), searchInput.value, 1);
    if (!best) { playSound("blocked"); return; }
    selectNode(best.id);
    searchInput.blur();
  });
}

// ── Header buttons and the command line ──────────────────────────────────────

// Commands that legitimately don't move the session (they manage the session or
// map, not the position) are run plainly; everything else goes through runMove so
// a refused transition/travel flashes the button and sounds the blocked cue.
const NON_MOVE_CMDS = new Set(["save", "home", "quest"]);
document.querySelectorAll("button[data-cmd]").forEach((b) => {
  b.addEventListener("click", () => {
    const cmd = b.dataset.cmd;
    if (NON_MOVE_CMDS.has(cmd.split(" ")[0])) run(cmd);
    else runMove(cmd, b);
  });
});

// View buttons (client-side only, no server round-trip): "fit" keeps the
// current angle but frames every node on screen; "find me" flies back to you.
document.getElementById("view-fit").addEventListener("click", setFitView);
document.getElementById("view-locate").addEventListener("click", locateCurrent);

// Reset map: full server-side reset back to the starting realities. Distinct
// from the view buttons (which only move the camera) — this discards every branch
// reality transitions created. Clear the local node cache first so removed
// nodes vanish, and null out state so re-applying base reality isn't read as a
// reality transition (which would fire a stray effect/halo).
document.getElementById("reset-map").addEventListener("click", async () => {
  try {
    const s = await api("/api/reset", {});
    nodes.clear();
    shellOffsets.clear();
    state = null;
    apply(s);
  } catch (err) { console.error("reset failed", err); }
});

document.getElementById("cmdform").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = cmdInput.value.trim();
  cmdInput.value = "";
  if (v) run(v);
});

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
  selectedGhost = mode;
  observeForm.classList.toggle("hidden", mode !== "observer");
  timeForm.classList.toggle("hidden", mode !== "time");
  movePopEl.classList.remove("hidden");
  placeMovePop();
  const input = mode === "observer" ? observerInput : timeInput;
  input.focus();
  if (mode === "observer") input.select();
  renderInspector();
}
function closeMovePop() {
  if (!movePop) return;
  movePop = null;
  movePopEl.classList.add("hidden");
  if (movePopEl.contains(document.activeElement)) document.activeElement.blur();
}
// placeMovePop pins the open popover under its ghost, or closes it when the
// ghost has gone off screen (or been hidden).
function placeMovePop() {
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
function toggleGhosts() {
  ghostsOn = !ghostsOn;
  try { localStorage.setItem("onto.moves", ghostsOn ? "1" : "0"); } catch { /* storage blocked */ }
  if (!ghostsOn) { hoveredGhost = null; selectedGhost = null; closeMovePop(); }
  renderMovesBtn();
  renderInspector();
}
if (movesBtn) movesBtn.addEventListener("click", toggleGhosts);
renderMovesBtn();

// Home confirmation: buttons plus y / n / Esc shortcuts, active only while the
// server reports it is awaiting confirmation.
document.getElementById("confirm-yes").addEventListener("click", () => run("y"));
document.getElementById("confirm-no").addEventListener("click", () => run("n"));
window.addEventListener("keydown", (e) => {
  if (!state || !state.awaitingHomeConfirm) return;
  if (e.key === "y" || e.key === "Y") { e.preventDefault(); run("y"); }
  else if (e.key === "n" || e.key === "N" || e.key === "Escape") { e.preventDefault(); run("n"); }
});

// ── Console drawer ───────────────────────────────────────────────────────────
// The log, home confirmation and command line live in a drawer under the map.
// Collapsed it shows just the latest response; expanded (L, or the "log"
// button) it shows the whole log at a height set by dragging its top edge.
const consoleEl = document.getElementById("console");
const consoleToggle = document.getElementById("console-toggle");
function setConsoleOpen(open) {
  consoleEl.classList.toggle("collapsed", !open);
  consoleToggle.textContent = open ? "log ▾" : "log ▴";
  try { localStorage.setItem("onto.console", open ? "1" : "0"); } catch { /* storage blocked */ }
  scrollLog();
}
function toggleConsole() { setConsoleOpen(consoleEl.classList.contains("collapsed")); }
consoleToggle.addEventListener("click", toggleConsole);
try { setConsoleOpen(localStorage.getItem("onto.console") === "1"); } catch { setConsoleOpen(false); }
(function initConsoleResizer() {
  const resizer = document.getElementById("console-resizer");
  const MIN = 120;      // keep a few log lines
  const MAP_MIN = 240;  // always leave room for the map
  let active = false;
  resizer.addEventListener("mousedown", (e) => {
    e.preventDefault();
    active = true;
    resizer.classList.add("dragging");
    document.body.style.userSelect = "none";
  });
  window.addEventListener("mousemove", (e) => {
    if (!active) return;
    const bottom = consoleEl.getBoundingClientRect().bottom;
    const max = bottom - document.querySelector("main").getBoundingClientRect().top - MAP_MIN;
    consoleEl.style.height = Math.max(MIN, Math.min(max, bottom - e.clientY)) + "px";
  });
  window.addEventListener("mouseup", () => {
    if (!active) return;
    active = false;
    resizer.classList.remove("dragging");
    document.body.style.userSelect = "";
  });
})();

// ── Map keys (legends) ───────────────────────────────────────────────────────

// Populate the transitions key from MODE_STYLE so its colours never drift from
// the edges and animations they describe.
(function buildTransitionsLegend() {
  const el = document.getElementById("legend-transitions");
  if (!el) return;
  el.innerHTML =
    '<span class="legend-title">transitions</span>' +
    TRANSITION_LEGEND.map(({ mode, label, command }) => {
      const st = modeStyle(mode);
      return `<span class="legend-item"><i class="line" style="background:rgb(${st.rgb})"></i>${escapeHtml(label)}<span class="legend-cmd">${escapeHtml(command)}</span></span>`;
    }).join("");
})();

// Populate the reality-shell key from SHELL_STYLE so the ring colours match the
// nested circles drawRealityShells paints. Each row names a Tegmark level and its
// shell, outermost first; the quantum branch (Level III) is intentionally absent
// since it has no shell (its nodes are tinted instead — see the node-colour key).
(function buildShellsLegend() {
  const el = document.getElementById("legend-shells");
  if (!el) return;
  const rows = [
    { kind: "math", label: "mathematical", level: "IV" },
    { kind: "universe", label: "universe", level: "II" },
    { kind: "hubble", label: "Hubble volume", level: "I" },
  ];
  el.innerHTML =
    '<span class="legend-title">reality shells</span>' +
    rows.map(({ kind, label, level }) => {
      const st = shellStyle(kind);
      return `<span class="legend-item"><i class="ring" style="border-color:rgba(${st.rgb},0.8)"></i>${escapeHtml(label)}<span class="legend-cmd">Lvl ${escapeHtml(level)}</span></span>`;
    }).join("");
})();

refresh();
requestAnimationFrame(tick);
