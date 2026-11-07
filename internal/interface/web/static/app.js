// Onto Reality Map — a self-contained canvas front-end for the Onto facade.
// No build step, no external deps: it talks to /api/state and /api/execute
// and renders the universe graph as a force-directed constellation. The pure
// view logic (defaults, mode styling, transition detection, node colouring, and
// the 3D projection maths) lives in logic.js so it can be unit-tested in Node.
//
// This file is the entry point: it loads the browser-side modules and starts
// the frame loop. Each module wires its own DOM listeners when it loads.
//
//   state.js    the selection state several modules share (S)
//   dom.js      the canvas, its context, theme colours and input-kind wording
//   graph.js    the node cache, syncing it from the server graph, and the
//               force layout
//   api.js      server requests, applying new state, and multi-step journeys
//   camera.js   the orbit camera: flights, keyboard flight, zoom, projection
//   ghosts.js   the ghost moves around you, their popover and the moves toggle
//   effects.js  transition animations and screen shake
//   audio.js    transition sounds and the mute toggle
//   render.js   drawing a frame of the map
//   input.js    mouse, touch, wheel, keyboard and search
//   ui.js       the header, inspector, log, console drawer, help and legends
//   scene.js    the scene view: the place you are in, its doors and rifts

import { refresh } from "./api.js";
import "./audio.js";
import { stepCamera } from "./camera.js";
import "./effects.js";
import "./ghosts.js";
import { layoutStep } from "./graph.js";
import "./input.js";
import "./scene.js";
import { draw } from "./render.js";
import "./ui.js";

// tick is the frame loop: settle the layout, move the camera, draw.
function tick() {
  layoutStep();
  stepCamera();
  draw();
  requestAnimationFrame(tick);
}

refresh();
requestAnimationFrame(tick);
