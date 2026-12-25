// @ts-check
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
//     street/     one rendered street corner by home, which reality changes
//                 round (the default view)
//     world/      the place you are in, in 3D: walk about it, and through
//                 its gates and rifts
//     scene/      the place you are in, pictured, with its doors and rifts
//     map/        the 3D map of every reality explored
//
// To add or drop a view, follow ../VIEWS.md: in short, a folder with a module
// that calls registerView and listens for the "state" event, an import below,
// a stylesheet link and a root element in index.html.

import "./ui.js";
import "./audio.js";
import { refresh } from "./api.js";
import { startViews } from "./views.js";

import "./street/street.js";
import "./world/world.js";
import "./scene/scene.js";
import "./map/map.js";

startViews();
refresh();
