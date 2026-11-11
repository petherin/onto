// @ts-check
// Onto Reality Map (map view) — the entry point of the 3D map: it registers
// the view, follows the core's events (a new state, a map reset, a theme
// change) and runs the frame loop. The rest of the map lives beside it:
//
//   state.js      the selection several map modules share (S)
//   dom.js        the canvas, its context, theme colours, input-kind wording
//   graph.js      the node cache, syncNodes and the force layout
//   camera.js     the orbit camera: flights, keyboard flight, zoom, projection
//   ghosts.js     the ghost moves around you, their popover, the moves toggle
//   effects.js    the transition animations and screen shake
//   render.js     drawing a frame
//   input.js      mouse, touch, wheel, keyboard and search
//   inspector.js  the floating inspector and the hovered route
//   legends.js    the colour keys
//   journey.js    double-click journeys to a node
//
// Its markup is the #map-view block in index.html (plus the header buttons
// tagged data-view="map"), and its styles are map.css.

import { modeStyle } from "../logic.js";
import { cam, cancelCamAnim, fitAllGoal, frameToGroup, frameToNode, locateCurrent, setFitView, stepCamera } from "./camera.js";
import { canvas, NARROW_MAX, refreshThemeColors } from "./dom.js";
import { layoutStep, nodes, shellOffsets, syncNodes } from "./graph.js";
import { syncGhosts } from "./ghosts.js";
import { triggerEffect } from "./effects.js";
import { draw } from "./render.js";
import { renderInspector, updatePreview } from "./inspector.js";
import { S } from "./state.js";
import { isActive, on, registerView, switchTo } from "../views.js";
import "./input.js";
import "./legends.js";

const root = document.getElementById("map-view");

// ── Following the game ───────────────────────────────────────────────────────

// A new state: merge its graph into the node cache, rebuild the ghosts, play
// any transition, and keep the camera on where you are.
on("state", ({ state: s, prev, mode, intensity }) => {
  const hadNodes = nodes.size > 0;
  const added = syncNodes(s.graph);
  syncGhosts(s);
  // The location and edges may have changed, so recompute any hovered preview
  // against the new state before the inspector reads it.
  updatePreview();
  renderInspector();
  if (mode) {
    triggerEffect(mode, intensity);
    // Halo whatever locations this transition just revealed, in the transition's
    // own colour, so the eye is drawn to what changed. Physical moves can add
    // nodes too, but only a reality transition arms the halo.
    const rgb = modeStyle(mode).rgb;
    const now = performance.now();
    for (const id of added) {
      const n = nodes.get(id);
      if (n) { n.spawn = now; n.spawnRgb = rgb; }
    }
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
});

// A map reset: forget every cached node so removed places vanish.
on("reset", () => {
  nodes.clear();
  shellOffsets.clear();
});

// The canvas colours follow the light/dark theme.
on("theme", refreshThemeColors);
refreshThemeColors();

// ── The frame loop ───────────────────────────────────────────────────────────

// tick settles the layout, moves the camera and draws, every frame.
function tick() {
  layoutStep();
  stepCamera();
  draw();
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ── Header buttons ───────────────────────────────────────────────────────────

// View buttons (client-side only, no server round-trip): "fit" keeps the
// current angle but frames every node on screen; "find me" flies back to you.
document.getElementById("view-fit").addEventListener("click", setFitView);
document.getElementById("view-locate").addEventListener("click", locateCurrent);

// ── The view ─────────────────────────────────────────────────────────────────

// reframe fits the whole map into the canvas once it has its new size.
const reframe = () => requestAnimationFrame(() => setFitView());

// minimap shows the map as a small inset while another view is active (the
// scene uses it), or returns it to normal. Clicking the inset opens the map.
function minimap(onInset) {
  root.classList.toggle("minimap", onInset);
  root.hidden = !onInset && !isActive("map");
  reframe();
}
document.getElementById("minimap-open").addEventListener("click", () => switchTo("map"));

registerView({
  id: "map",
  label: "map",
  icon: "🗺",
  root,
  show: reframe,
  minimap,
});
