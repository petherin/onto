// Onto Reality Map — the orbit camera: automatic flights (focusing a node,
// following a move, the view presets), keyboard flight, smooth zoom, and
// projecting world points with the live camera.

import { angleLerp, clampDist, clampPitch, FIT_GROUP_MARGIN, FIT_GROUP_MIN_RADIUS, focalLength, frameSphere, LADDER_VIEW, moveFocus, project, zoomCamera } from "../logic.js";
import { canvas } from "./dom.js";
import { nodes } from "./graph.js";
import { state } from "../api.js";

// cam is the orbit camera (see the camera notes in logic.js): it looks at a
// focus point (target) from dist away at a heading (yaw) and tilt (pitch).
// Dragging, the wheel, the keyboard and the view buttons all move it. It boots
// side-on (LADDER_VIEW): nesting depth runs down the screen, base reality on top.
export const cam = { target: { x: 0, y: 0, z: 0 }, yaw: LADDER_VIEW.yaw, pitch: LADDER_VIEW.pitch, dist: 900 };
export function setCam(next) {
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

// ── Camera flights ───────────────────────────────────────────────────────────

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
export function setFitView() {
  flyTo(fitAllGoal());
}
// fitAllGoal is the {target, dist} that frames every node (empty before the
// first state arrives, so the flight then only changes the angle).
export function fitAllGoal() {
  const fit = frameSphere(nodes.values(), canvas.clientWidth, canvas.clientHeight);
  return fit ? { target: fit.target, dist: fit.dist } : {};
}
// frameToGroup makes a freshly-revealed group of nodes the hero: the camera
// flies to centre them, zoomed so they sit in the middle of the canvas with the
// surrounding realities still visible (FIT_GROUP_MARGIN). FIT_GROUP_MIN_RADIUS
// floors the framing so a one-to-three-node reveal settles at a steady,
// moderate zoom rather than diving all the way in.
export function frameToGroup(ids) {
  const group = ids.map((id) => nodes.get(id)).filter(Boolean);
  const fit = frameSphere(group, canvas.clientWidth, canvas.clientHeight, FIT_GROUP_MARGIN, FIT_GROUP_MIN_RADIUS);
  if (!fit) return;
  flyTo({ target: fit.target, dist: fit.dist });
}
// frameToNode flies the focus onto a single node, keeping the current zoom and
// angle. Used for a move that changes location without revealing new nodes, for
// selecting a node, and for "locate me".
export function frameToNode(id) {
  if (!nodes.has(id)) return;
  flyTo({ nodeId: id });
}
// locateCurrent re-centres on where you are — the "find me" action (C key and
// the locate button), however lost in a huge map you've got.
export function locateCurrent() {
  const cur = state && state.session ? state.session.Location : null;
  if (cur) frameToNode(cur);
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
export const keysDown = new Set();
const KEY_PAN_SPEED = 0.9;    // × dist per second
const KEY_TURN_SPEED = 1.6;   // radians per second
const KEY_ZOOM_SPEED = 1.6;   // log-distance per second
const KEY_EASE = 10;          // velocity response (per second)
const camVel = { forward: 0, strafe: 0, rise: 0, yaw: 0, pitch: 0 };
let lastFrame = performance.now();

function axisKeys(pos, neg) {
  return (pos.some((k) => keysDown.has(k)) ? 1 : 0) - (neg.some((k) => keysDown.has(k)) ? 1 : 0);
}

export function stepCamera() {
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
export function screenOf(n) {
  const p = n ? toScreen(n) : null;
  return p && p.visible ? p : { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
}
// fxScale is the on-screen size of one world unit at the focus, clamped, used to
// size the transition effects so they read at any zoom without swamping the
// screen when zoomed right in.
export function fxScale() {
  const k = focalLength(canvas.clientHeight) / cam.dist;
  return Math.min(4, Math.max(0.25, k));
}

// stopAutoCamera cancels any automatic flight and pending zoom glide: manual
// input (a drag, a touch gesture) always wins.
export function stopAutoCamera() {
  camAnim = null;
  zoomPending = 0;
}
// cancelCamAnim cancels an in-flight automatic flight only.
export function cancelCamAnim() {
  camAnim = null;
}
// wheelZoom queues a wheel or trackpad zoom of delta log-distance units, anchored
// on a canvas point; stepCamera glides it in over a few frames.
export function wheelZoom(delta, anchor) {
  zoomPending += delta;
  zoomPending = Math.max(-4, Math.min(4, zoomPending));
  zoomAnchor = anchor;
}
