// Onto Reality Map — selection and the controls: mouse, touch, wheel and pinch
// zoom, the keyboard, and search.

import { escapeHtml, orbitCamera, panCamera, searchNodes, zoomCamera } from "./logic.js";
import { S } from "./state.js";
import { canvas } from "./dom.js";
import { nodes } from "./graph.js";
import { state, travelToSelected } from "./api.js";
import { cam, frameToNode, keysDown, locateCurrent, setCam, setFitView, stopAutoCamera, wheelZoom } from "./camera.js";
import { activateGhost, closeMovePop, ghostAt, movePop, toggleGhosts } from "./ghosts.js";
import { playSound, unlockAudio } from "./audio.js";
import { YOU_MARKER_HIT_R, youMarker } from "./render.js";
import { renderInspector, toggleConsole, updatePreview } from "./ui.js";
import { toggleSceneMode } from "./scene.js";

// ── Selection ────────────────────────────────────────────────────────────────

// selectNode picks a node: the camera focuses it and the inspector describes it
// (hover still takes priority). null clears the selection.
function selectNode(id) {
  S.selectedId = id && nodes.has(id) ? id : null;
  if (S.selectedId) { S.selectedGhost = null; closeMovePop(); }
  if (S.selectedId) frameToNode(S.selectedId);
  updatePreview();
  renderInspector();
}
// selectGhost picks a ghost move (clearing any node selection) so the inspector
// describes it and Enter makes it. The camera stays put: the ghost is always
// right beside you.
function selectGhost(mode) {
  S.selectedId = null;
  S.selectedGhost = mode;
  if (movePop && movePop !== mode) closeMovePop();
  updatePreview();
  renderInspector();
}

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
    if (S.hoveredId !== null || S.hoveredGhost !== null) { S.hoveredId = null; S.hoveredGhost = null; updatePreview(); renderInspector(); }
    return;
  }
  // Ghosts sit on top of the map, so they win the hit test over nodes.
  const ghost = ghostAt(e.offsetX, e.offsetY);
  const hit = ghost ? null : nodeAt(e.offsetX, e.offsetY);
  const id = hit ? hit.id : null;
  const gm = ghost ? ghost.mode : null;
  if (id !== S.hoveredId || gm !== S.hoveredGhost) { S.hoveredId = id; S.hoveredGhost = gm; updatePreview(); renderInspector(); }
  const overMarker = youMarker && Math.hypot(e.offsetX - youMarker.x, e.offsetY - youMarker.y) <= YOU_MARKER_HIT_R;
  canvas.style.cursor = hit || ghost || overMarker ? "pointer" : "";
});
canvas.addEventListener("mouseleave", () => {
  if (S.hoveredId !== null || S.hoveredGhost !== null) { S.hoveredId = null; S.hoveredGhost = null; updatePreview(); renderInspector(); }
});
window.addEventListener("mousemove", (e) => {
  if (!dragging) return;
  if (!dragging.moved) {
    if (Math.hypot(e.clientX - dragging.x0, e.clientY - dragging.y0) < CLICK_SLOP) return;
    dragging.moved = true;
    stopAutoCamera(); // a manual drag cancels any in-flight automatic flight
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
    if (S.selectedGhost || S.selectedId) travelToSelected();
    return;
  }
  lastTap = { t: now, x: p.x, y: p.y };
  clickAt(p.x, p.y);
}, { passive: false });
canvas.addEventListener("touchcancel", () => { touchGesture = null; });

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
  wheelZoom(dy * (e.ctrlKey ? PINCH_ZOOM_RATE : WHEEL_ZOOM_RATE), { x: e.offsetX, y: e.offsetY });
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
      else if (S.selectedGhost) { e.preventDefault(); S.selectedGhost = null; renderInspector(); }
      else if (S.selectedId) { e.preventDefault(); selectNode(null); }
      break;
    case "KeyM": e.preventDefault(); toggleGhosts(); break;
    case "KeyV": e.preventDefault(); toggleSceneMode(); break;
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
