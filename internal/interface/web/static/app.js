// Onto Reality Map — a self-contained canvas front-end for the Onto facade.
// No build step, no external deps: it talks to /api/state and /api/execute.
// The pure view logic (defaults, mode styling, transition detection, node
// colouring, and the 3D projection maths) lives in logic.js so it can be
// unit-tested in Node.
//
// This file is the entry point. It loads the shared core and the views, then
// shows the remembered view and fetches the first state.
//
//   The core (never imports a view):
//     api.js      server requests; applies each state and announces it
//     views.js    the view registry and the core's events (see there)
//     ui.js       the header, log, console drawer, help and command buttons
//     audio.js    transition sounds and the mute toggle
//     logic.js    the pure logic: axes, styles, layout and projection maths
//
//   The views (each a folder: its modules, its stylesheet, and its block in
//   index.html), registered in the order they are imported:
//     map/        the 3D map of every reality explored (the default view)
//     scene/      the place you are in, its doors and rifts (secret, ?scene)
//
// To add a view, give it a folder with a module that calls registerView and
// listens for the "state" event, import that module below, link its
// stylesheet and add its root element to index.html. To drop one, remove
// those three things.

import "./ui.js";
import "./audio.js";
import { refresh } from "./api.js";
import { startViews } from "./views.js";

import "./map/map.js";
import "./scene/scene.js";

startViews();
refresh();
