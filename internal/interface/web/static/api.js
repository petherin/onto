// @ts-check
// Onto Reality Map — talking to the server. Every request funnels through
// apply(), which installs the new state, updates the shared parts of the page
// (header, log, console, sound) and announces it to the views (views.js), which
// draw it their own way. This module never imports a view.

import { detectTransition, sessionMoved, transitionIntensity } from "./logic.js";
import { playSound } from "./audio.js";
import { emit } from "./views.js";
import { forgetRank, renderCeremony, renderConfirm, renderDirty, renderGameButton, renderHUD, renderLog, renderQuestButton } from "./ui.js";

export let state = null;

// ── Server API and applying new state ────────────────────────────────────────

// API_TIMEOUT_MS is how long a request may take before it is given up: a
// phone's connection can stall without failing, and a move left waiting for
// ever would leave the walk unable to go through any portal.
export const API_TIMEOUT_MS = 20000;

async function api(path, body) {
  /** @type {RequestInit} */
  const opts = body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : {};
  if (typeof AbortSignal.timeout === "function") opts.signal = AbortSignal.timeout(API_TIMEOUT_MS);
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
// player fetches this browser's traveller ({code}, or {shared:true} when the
// server runs one shared game). claim switches to the traveller with code,
// returning an error message or "" on success.
export async function player() {
  try { return await api("/api/player"); }
  catch (err) { console.error("failed to load player", err); return { shared: true }; }
}
export async function claim(code) {
  const res = await fetch("/api/claim", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }),
  });
  if (!res.ok) return (await res.text()).trim() || "That code didn't work.";
  forgetRank();
  apply(await res.json());
  return "";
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

// apply installs a new server state: it updates the shared parts of the page,
// sounds any move, and announces the state to every view ("state" event, see
// views.js) with the reality transition it made, if any.
function apply(s) {
  const prev = state && state.session;
  state = s;
  renderHUD(s.session);
  renderLog(s);
  renderDirty(s);
  renderQuestButton(s);
  renderGameButton(s);
  renderConfirm(s);
  renderCeremony(s);
  const mode = detectTransition(prev, s.session);
  const intensity = mode ? transitionIntensity(mode) : 0;
  if (mode) {
    playSound(mode, intensity);
  } else if (prev && s.session && prev.Location !== s.session.Location) {
    // A plain physical move within the same reality (the travel command, or a
    // click on a reachable node): detectTransition finds no reality change, so
    // play the soft travel cue here. Ordinary travel is then as audible as a
    // transition, just quieter and shorter. A refused travel never reaches this
    // branch — the location is unchanged, so runMove sounds the blocked cue.
    playSound("travel");
  }
  emit("state", { state: s, prev, mode, intensity });
}

// resetMap is the full server-side reset back to the starting realities: it
// discards every branch reality transitions created. Views drop anything they
// cached first ("reset" event) so removed places vanish, and state is nulled
// so re-applying base reality isn't read as a reality transition (which would
// fire a stray effect).
export async function resetMap() {
  try {
    const s = await api("/api/reset", {});
    emit("reset");
    state = null;
    apply(s);
  } catch (err) { console.error("reset failed", err); }
}
