// @ts-check
// Onto Reality Map (map view) — going places from the map: Enter or a
// double-click on a node chains whatever reality transitions and travel it
// takes to get there.

import { journeyStep, sessionMoved } from "../logic.js";
import { run, state } from "../api.js";
import { playSound } from "../audio.js";
import { S } from "./state.js";
import { nodes } from "./graph.js";
import { activateGhost, ghostByMode } from "./ghosts.js";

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
