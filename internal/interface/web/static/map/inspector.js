// @ts-check
// Onto Reality Map (map view) — the floating inspector: what the hovered or
// selected node or ghost is, and how to get there, with the hovered route's
// totals (the route itself is traced by render.js).

import { escapeHtml, modeStyle, physicalRoute, requiredTransition, routeTotals } from "../logic.js";
import { state } from "../api.js";
import { S } from "./state.js";
import { DOUBLE, DOUBLE_OR_ENTER, TAP } from "./dom.js";
import { edges, nodes } from "./graph.js";
import { ghostAffordable, ghostByMode } from "./ghosts.js";

const inspectorEl = document.getElementById("inspector");

// Hovered route preview: the physical path (EdgeSnapshot list) a click would
// travel from the current location to the hovered reachable node, plus its
// summed totals. Both are null when nothing routable is hovered. draw() traces
// the path and labels each hop's cost; renderInspector() shows the totals.
export let previewPath = null;
let previewTotals = null;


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
