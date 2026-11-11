// @ts-check
// Onto Reality Map (map view) — the map's keys: the transition colours and
// the reality-shell rings, built from logic.js so they never drift from what
// the map draws.

import { escapeHtml, modeStyle, shellStyle, TRANSITION_LEGEND } from "../logic.js";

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
