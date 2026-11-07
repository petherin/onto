// Onto Reality Map — the DOM around the map: the header (address, axes, cost,
// energy, objective), the log, the inspector, the header toggles and help, the
// command buttons, the home confirmation, the console drawer and the legends.

import { DEFAULTS, escapeHtml, modeStyle, physicalRoute, requiredTransition, routeTotals, shellStyle, TRANSITION_LEGEND, TRANSITIONS_BY_COST } from "./logic.js";
import { S } from "./state.js";
import { DOUBLE, DOUBLE_OR_ENTER, refreshThemeColors, TAP } from "./dom.js";
import { edges, nodes } from "./graph.js";
import { resetMap, run, runMove, state } from "./api.js";
import { locateCurrent, setFitView } from "./camera.js";
import { ghostAffordable, ghostByMode } from "./ghosts.js";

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

// Hovered route preview: the physical path (EdgeSnapshot list) a click would
// travel from the current location to the hovered reachable node, plus its
// summed totals. Both are null when nothing routable is hovered. draw() traces
// the path and labels each hop's cost; renderInspector() shows the totals.
export let previewPath = null;
let previewTotals = null;

let logCount = 0;
// Mirrors stateDTO.Dirty: true when the session has unsaved mutations. Drives
// the save-button indicator and the beforeunload guard.
let dirty = false;

// renderConfirm shows the Confirm/Cancel bar and locks the free-text input
// while the server is awaiting a 'home' confirmation, so the two-step flow is
// obvious and can't be sidestepped by typing an unrelated command.
export function renderConfirm(s) {
  if (s.awaitingHomeConfirm) {
    confirmEl.classList.remove("hidden");
    cmdInput.disabled = true;
  } else {
    confirmEl.classList.add("hidden");
    cmdInput.disabled = false;
  }
}

// ── Header, log and inspector ────────────────────────────────────────────────

function badge(label, value, active, extraClass = "") {
  const cls = "badge" + (active ? " active" : "") + (extraClass ? " " + extraClass : "");
  return `<span class="${cls}">${escapeHtml(label)} <b>${escapeHtml(value)}</b></span>`;
}

export function renderHUD(sess) {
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

export function renderLog(s) {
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



// updatePreview recomputes the hovered route preview: the physical path from the
// current location to the hovered node, but only when that node is reachable by
// ordinary travel. It is cleared for the current node, unreachable nodes, or no
// hover, so the map only ever previews a journey a click would actually make.
// Called whenever the hover or the underlying state changes.
export function updatePreview() {
  const sess = state && state.session;
  const cur = sess && sess.Location;
  const focusId = S.hoveredId || S.selectedId;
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
export function renderInspector() {
  if (!inspectorEl) return;
  const sess = state && state.session;
  const ghost = ghostByMode(S.hoveredGhost) || (!S.hoveredId ? ghostByMode(S.selectedGhost) : null);
  if (ghost) { renderGhostInspector(ghost); return; }
  const curId = sess && sess.Location;
  const targetId = S.hoveredId || S.selectedId || curId;
  const node = targetId ? nodes.get(targetId) : null;
  const info = node && node.info;
  if (!info) { inspectorEl.innerHTML = ""; return; }
  let status;
  if (info.id === curId) {
    status = '<span class="insp-status here">you are here</span>';
  } else if (info.reachable) {
    // Hovering a node that isn't selected yet: a click selects it. The selected
    // node itself travels on double-click or Enter.
    const hint = info.id === S.selectedId ? `${DOUBLE_OR_ENTER} to travel` : `${TAP} to select · ${DOUBLE} to travel`;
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
  const act = g.needsInput ? `${DOUBLE} to choose` : g.mode === S.selectedGhost ? `${DOUBLE_OR_ENTER} to go` : `${DOUBLE} to go`;
  const status = ghostAffordable(g)
    ? `${chip}<span class="insp-status">cost ${g.cost}</span><span class="insp-status go">${act}</span>`
    : `${chip}<span class="insp-status blocked">needs ${g.cost} energy</span>`;
  inspectorEl.innerHTML =
    `<div class="insp-title">${escapeHtml(g.icon)} new ${escapeHtml(g.label)} reality</div>` +
    `<div class="insp-desc">${escapeHtml(g.what || "")}</div>` +
    `<div class="insp-foot">${status}</div>`;
}

// renderQuestButton shows "new quest" only when rolling one can work (an
// objective pool is configured); otherwise the quest is fixed.
export function renderQuestButton(s) {
  if (questBtn) questBtn.hidden = !(s && s.canRollQuest);
}

// renderDirty mirrors stateDTO.Dirty onto the save button (a dot appears when
// there are unsaved mutations) and keeps the module `dirty` flag the
// beforeunload guard reads in sync.
export function renderDirty(s) {
  dirty = !!(s && s.dirty);
  if (saveBtn) saveBtn.classList.toggle("dirty", dirty);
}

// ── Header toggles (theme, labels) and help ──────────────────────────────────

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

// Warn before leaving with unsaved mutations, so a branch-heavy session isn't
// lost to an accidental navigation. Armed only while the server reports dirty.
window.addEventListener("beforeunload", (e) => {
  if (!dirty) return;
  e.preventDefault();
  e.returnValue = "";
});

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

// Reset map: full server-side reset back to the starting realities (resetMap
// in api.js). Distinct from the view buttons, which only move the camera.
document.getElementById("reset-map").addEventListener("click", resetMap);

document.getElementById("cmdform").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = cmdInput.value.trim();
  cmdInput.value = "";
  if (v) run(v);
});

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
export function toggleConsole() { setConsoleOpen(consoleEl.classList.contains("collapsed")); }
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
