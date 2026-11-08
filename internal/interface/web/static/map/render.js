// Onto Reality Map — drawing a frame: grid, reality shells, edges, the route
// preview, nodes and labels, then the ghosts, effects and markers on top.

import { abbreviateLabel, cameraAxes, clipSegment, colorFor, depthAlpha, edgeIndicator, edgeWeight, gridSpacing, labelsOverlap, modeStyle, project, projectCameraPoint, realityShells, rimPoint, SHELL_LABEL_ANGLE, SHELL_LABEL_KIND, shellSilhouette, shellStyle, spawnHalo, toCamera } from "../logic.js";
import { S } from "./state.js";
import { canvas, ctx, themeColors } from "./dom.js";
import { edges, graphNodes, nodes } from "./graph.js";
import { state } from "../api.js";
import { cam } from "./camera.js";
import { drawGhostLabels, drawGhosts, ghosts, layoutGhosts, placeMovePop, planGhostLabels } from "./ghosts.js";
import { drawEffects, shakeOffset } from "./effects.js";
import { previewPath } from "./inspector.js";

// ── Drawing the map: sizes, reality shells, grid and markers ─────────────────

// CUR_MIN_RADIUS is the on-screen radius the current location never drops below,
// whatever the zoom or map size. It is deliberately well above the ordinary dot
// floor (1.5) so the "you are here" marker (plus its green glow, drawn at
// r + 10) stays easy to spot even pulled right out over an enormous graph.
const CUR_MIN_RADIUS = 8;
// NODE_MAX_RADIUS caps a dot zoomed right in on, so one node never fills the view.
const NODE_MAX_RADIUS = 36;
// Labels are the costliest thing on the canvas and the first thing to turn a
// big map into noise, so only the LABEL_BUDGET nearest nodes drawn at least
// LABEL_MIN_RADIUS px across get one. The current, selected and hovered nodes
// are always labelled. Zooming in brings more labels in as dots grow.
const LABEL_BUDGET = 160;
const LABEL_MIN_RADIUS = 3;
// CULL_MARGIN keeps nodes just off the canvas edge in the frame so their halos
// and labels don't pop as they slide on screen.
const CULL_MARGIN = 60;

// nodeRadius sizes a node's dot from its projected scale (k, px per world unit).
function nodeRadius(isCur, p) {
  const r = Math.max((isCur ? 9 : 6) * p.k, isCur ? CUR_MIN_RADIUS : 1.5);
  return Math.min(r, NODE_MAX_RADIUS);
}

// drawRealityShells paints the nested reality spheres (realityShells in
// logic.js) behind the graph, so the map's Tegmark nesting reads at rest: the
// mathematical structure (Level IV) outermost, a bubble universe (Level II)
// nested inside it, and a Hubble volume (Level I) innermost with a thin dashed rim.
// The quantum branch (Level III) has no shell — its nodes stay tinted.
//
// The spheres are measured in world space from the nodes' live positions and
// drawn as their exact projected outline (shellSilhouette), so they keep their
// size and shape as the camera orbits and every node inside a sphere is drawn
// inside its outline. Each is shaded like a glass bubble: clear in the middle,
// glowing toward the rim. Spheres arrive outermost-first, so the big faint
// structure spheres paint behind the nested ones. A sphere the camera is inside
// (zoomed right in) is skipped rather than drawn inside-out.
const SHELL_LABEL_MIN_RADIUS = 34; // px: smaller spheres go unlabelled
function drawRealityShells(axes) {
  if (!graphNodes.length) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const posOf = (n) => {
    const live = nodes.get(n.ID);
    return live ? { x: live.x, y: live.y, z: live.z } : { x: 0, y: 0, z: 0 };
  };
  const shells = realityShells(graphNodes.filter((n) => nodes.has(n.ID)), posOf);
  const labels = [];
  ctx.save();
  for (const s of shells) {
    const sil = shellSilhouette({ x: s.cx, y: s.cy, z: s.cz }, s.radius, cam, w, h, axes);
    if (!sil) continue;
    if (sil.cx + sil.radius < 0 || sil.cx - sil.radius > w || sil.cy + sil.radius < 0 || sil.cy - sil.radius > h) continue;
    const st = shellStyle(s.kind);
    ctx.beginPath();
    ctx.moveTo(sil.points[0].x, sil.points[0].y);
    for (let i = 1; i < sil.points.length; i++) ctx.lineTo(sil.points[i].x, sil.points[i].y);
    ctx.closePath();
    // Glass-bubble shading: transparent core, colour building toward the rim.
    const g = ctx.createRadialGradient(sil.cx, sil.cy, 0, sil.cx, sil.cy, sil.radius);
    g.addColorStop(0, `rgba(${st.rgb},0)`);
    g.addColorStop(0.62, `rgba(${st.rgb},${st.fill * 0.25})`);
    g.addColorStop(0.92, `rgba(${st.rgb},${st.fill * 0.8})`);
    g.addColorStop(1, `rgba(${st.rgb},${st.fill * 1.4})`);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = st.width;
    ctx.strokeStyle = `rgba(${st.rgb},${st.line})`;
    ctx.setLineDash(st.dash);
    ctx.stroke();
    ctx.setLineDash([]);
    if (s.label && sil.radius >= SHELL_LABEL_MIN_RADIUS) labels.push({ s, sil, st });
  }
  // Labels last, over every rim. Each sits just outside the top of its own
  // sphere, centred, so it plainly belongs to that sphere. Where that spot is
  // taken (nested spheres share a top), it walks round the rim — starting from
  // its kind's preferred side (SHELL_LABEL_ANGLE) — to the first free spot, so
  // labels never stack. Outermost spheres claim their spots first.
  ctx.font = "11px ui-monospace, monospace";
  ctx.lineJoin = "round";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const placed = [];
  const step = Math.PI / 10;
  for (const { s, sil, st } of labels) {
    const text = `${SHELL_LABEL_KIND[s.kind] || s.kind} · ${abbreviateLabel(s.label, 18)}`;
    const tw = ctx.measureText(text).width + 6, th = 14;
    const pref = SHELL_LABEL_ANGLE[s.kind] ?? -Math.PI / 2;
    // Top first, then the kind's preferred side, then fanning out either way.
    const angles = [-Math.PI / 2, pref];
    for (let k = 1; k <= 6; k++) angles.push(pref - k * step, pref + k * step);
    let spot = null;
    for (const a of angles) {
      const p = rimPoint(sil, a);
      if (!p) continue;
      // Push the label's centre out from the rim far enough that the box clears it.
      const ux = Math.cos(a), uy = Math.sin(a);
      const reach = Math.abs(ux) * tw / 2 + Math.abs(uy) * th / 2 + 3;
      const cx = p.x + ux * reach, cy = p.y + uy * reach;
      const box = { x: cx - tw / 2, y: cy - th / 2, w: tw, h: th };
      if (!placed.some((b) => labelsOverlap(b, box))) { spot = { cx, cy, box }; break; }
    }
    if (!spot) continue;
    placed.push(spot.box);
    ctx.lineWidth = 3;
    ctx.strokeStyle = themeColors.bg;
    ctx.strokeText(text, spot.cx, spot.cy);
    ctx.fillStyle = `rgba(${st.rgb},0.95)`;
    ctx.fillText(text, spot.cx, spot.cy);
  }
  ctx.restore();
}

// strokeWorldSegment draws a world-space line clipped to the near plane, so a
// line that runs behind the camera still draws its visible part.
function worldSegment(a, b, axes, w, h) {
  const seg = clipSegment(toCamera(a, cam, axes), toCamera(b, cam, axes));
  if (!seg) return;
  const pa = projectCameraPoint(seg[0], w, h), pb = projectCameraPoint(seg[1], w, h);
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
}

// drawGrid paints a faint reference grid on the plane through the focus point
// (the x/y "ground" at the focus's depth layer), the galaxy-map trick that makes
// panning and tilting legible even over empty space. The cell size is a power of
// ten scaled to the zoom (gridSpacing), and lines are snapped to multiples of it
// so the grid stays fixed to the world and slides past as you move. Every tenth
// line is brighter, so a change of scale reads as the grid re-subdividing.
function drawGrid(axes, w, h) {
  const s = gridSpacing(cam.dist);
  const n = Math.min(60, Math.ceil((cam.dist * 1.4) / s));
  const t = cam.target;
  const ix0 = Math.round(t.x / s), iy0 = Math.round(t.y / s);
  const z = t.z;
  const lo = -n, hi = n;
  ctx.save();
  ctx.lineWidth = 1;
  for (const major of [false, true]) {
    ctx.beginPath();
    for (let i = lo; i <= hi; i++) {
      const ix = ix0 + i, iy = iy0 + i;
      if ((ix % 10 === 0) === major) {
        const x = ix * s;
        worldSegment({ x, y: (iy0 + lo) * s, z }, { x, y: (iy0 + hi) * s, z }, axes, w, h);
      }
      if ((iy % 10 === 0) === major) {
        const y = iy * s;
        worldSegment({ x: (ix0 + lo) * s, y, z }, { x: (ix0 + hi) * s, y, z }, axes, w, h);
      }
    }
    ctx.strokeStyle = themeColors.dim;
    ctx.globalAlpha = major ? 0.16 : 0.07;
    ctx.stroke();
  }
  ctx.restore();
}

// drawStalks drops a line from each highlighted node (current, selected,
// hovered) to the grid plane, with a small foot mark, so you can read how far
// above or below the focus layer a node sits — the depth cue a flat projection
// otherwise hides.
function drawStalks(ids, axes, w, h) {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = themeColors.dim;
  ctx.globalAlpha = 0.55;
  ctx.setLineDash([3, 3]);
  for (const id of ids) {
    const n = id ? nodes.get(id) : null;
    if (!n || !n.p || !n.p.visible) continue;
    const foot = { x: n.x, y: n.y, z: cam.target.z };
    ctx.beginPath();
    worldSegment(n, foot, axes, w, h);
    ctx.stroke();
    const fp = project(foot, cam, w, h, axes);
    if (fp.visible) {
      ctx.beginPath();
      ctx.arc(fp.x, fp.y, 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// drawFocusReticle marks the focus point — what the camera orbits and zooms
// about — as a small gapped crosshair at the canvas centre.
function drawFocusReticle(w, h) {
  const x = w / 2, y = h / 2, arm = 9, gap = 3;
  ctx.save();
  ctx.globalAlpha = 0.6;
  const stroke = () => {
    ctx.beginPath();
    ctx.moveTo(x - arm, y); ctx.lineTo(x - gap, y);
    ctx.moveTo(x + gap, y); ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm); ctx.lineTo(x, y - gap);
    ctx.moveTo(x, y + gap); ctx.lineTo(x, y + arm);
    ctx.stroke();
  };
  ctx.strokeStyle = "rgba(0,0,0,0.6)";
  ctx.lineWidth = 3;
  stroke();
  ctx.strokeStyle = themeColors.ink;
  ctx.lineWidth = 1.2;
  stroke();
  ctx.restore();
}

// youMarker is where the off-screen "you are here" arrow was last drawn (null
// when the current location is on screen); a click on it re-centres on you.
export let youMarker = null;
export const YOU_MARKER_HIT_R = 18;

// drawYouAreHere pins a green arrow to the canvas edge pointing toward the
// current location whenever it is off screen or behind the camera, so on a big
// map you always know which way home is. Click it (or press C) to fly back.
function drawYouAreHere(cur, axes, w, h) {
  youMarker = null;
  const n = cur ? nodes.get(cur) : null;
  if (!n || !n.p) return;
  const pad = 26;
  const onScreen = n.p.visible && n.p.x >= 0 && n.p.x <= w && n.p.y >= 0 && n.p.y <= h;
  if (onScreen) return;
  let dx, dy;
  if (n.p.visible) { dx = n.p.x - w / 2; dy = n.p.y - h / 2; }
  else { const c = toCamera(n, cam, axes); dx = c.x; dy = c.y; }
  const m = edgeIndicator(dx, dy, w, h, pad);
  if (!m) return;
  youMarker = m;
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.fillStyle = "rgba(87,226,165,0.18)";
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(m.angle);
  ctx.fillStyle = themeColors.good;
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.lineTo(-5, -7);
  ctx.lineTo(-1, 0);
  ctx.lineTo(-5, 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = themeColors.good;
  ctx.font = "11px ui-monospace, monospace";
  ctx.textAlign = m.x > w / 2 ? "right" : "left";
  ctx.fillText("you", m.x + (m.x > w / 2 ? -20 : 20), m.y + 4);
  ctx.restore();
}

// ── The frame: drawing everything ────────────────────────────────────────────

export function draw() {
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== canvas.clientWidth * dpr || canvas.height !== canvas.clientHeight * dpr) {
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Screen shake: a costly transition rattles the whole scene (triggerShake).
  // Applied as a decaying translate after the clear, so every layer — shells,
  // edges, nodes, effects — shudders together and settles.
  const sh = shakeOffset();
  if (sh) ctx.translate(sh.x, sh.y);
  const cur = state && state.session ? state.session.Location : null;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const axes = cameraAxes(cam);

  // Project every node exactly once per frame and cache the result (p, r,
  // onScreen) on the node: shells, edges, labels and hit-testing all read it, so
  // a large map costs one projection per node rather than one per use.
  for (const n of nodes.values()) {
    const p = project(n, cam, w, h, axes);
    n.p = p;
    n.r = p.visible ? nodeRadius(n.id === cur, p) : 0;
    n.onScreen = p.visible &&
      p.x > -CULL_MARGIN && p.x < w + CULL_MARGIN && p.y > -CULL_MARGIN && p.y < h + CULL_MARGIN;
  }

  drawGrid(axes, w, h);
  // Reality shells next, so the nested Tegmark-level circles sit behind the
  // edges and nodes as faint context rather than over them.
  drawRealityShells(axes);

  // Edges, batched: each mode has its own hue + dash, and cost owns the heft
  // (edgeWeight: log-scaled width and opacity), so edges sharing a mode and cost
  // draw identically. Grouping them into one path per style turns thousands of
  // stroke calls into a handful. Edges with an end behind the camera, or with
  // both ends off the same side of the canvas, are culled.
  const batches = new Map();
  for (const e of edges) {
    const a = nodes.get(e.From), b = nodes.get(e.To);
    if (!a || !b || !a.p.visible || !b.p.visible) continue;
    const pa = a.p, pb = b.p;
    if ((pa.x < 0 && pb.x < 0) || (pa.x > w && pb.x > w) || (pa.y < 0 && pb.y < 0) || (pa.y > h && pb.y > h)) continue;
    const key = e.Mode + "|" + e.Cost;
    let batch = batches.get(key);
    if (!batch) { batch = { mode: e.Mode, cost: e.Cost, segs: [] }; batches.set(key, batch); }
    batch.segs.push(pa, pb);
  }
  for (const batch of batches.values()) {
    const st = modeStyle(batch.mode);
    const wt = edgeWeight(batch.cost);
    ctx.lineWidth = wt.width;
    ctx.strokeStyle = `rgba(${st.rgb},${wt.alpha})`;
    ctx.setLineDash(st.dash);
    ctx.beginPath();
    for (let i = 0; i < batch.segs.length; i += 2) {
      ctx.moveTo(batch.segs[i].x, batch.segs[i].y);
      ctx.lineTo(batch.segs[i + 1].x, batch.segs[i + 1].y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Route preview: while a reachable node is hovered (or selected), trace the
  // physical path a travel would take — brighter, thicker solid segments in the
  // current-location green — and label each hop with its cost. Drawn under the
  // nodes so they stay legible on top; the totals go in the inspector.
  if (previewPath && previewPath.length) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(87,226,165,0.9)";
    ctx.fillStyle = themeColors.good;
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "center";
    for (const e of previewPath) {
      const a = nodes.get(e.From), b = nodes.get(e.To);
      if (!a || !b || !a.p.visible || !b.p.visible) continue;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y);
      ctx.lineTo(b.p.x, b.p.y);
      ctx.stroke();
      ctx.fillText(String(Math.round(e.Cost || 0)), (a.p.x + b.p.x) / 2, (a.p.y + b.p.y) / 2 - 4);
    }
    ctx.restore();
  }

  drawStalks([cur, S.selectedId, S.hoveredId], axes, w, h);

  // Paint on-screen nodes far-to-near so nearer nodes overlap farther ones — the
  // depth cue that sells the 3D rotation. The current location is forced to the
  // very end so it always paints on top: you must never lose track of where you
  // are.
  const drawn = [];
  for (const n of nodes.values()) if (n.onScreen) drawn.push(n);
  drawn.sort((a, b) => {
    if (a.id === cur) return 1;
    if (b.id === cur) return -1;
    return b.p.depth - a.p.depth;
  });
  // Depth range of what's on screen drives the relative fade (see depthAlpha).
  let minDepth = Infinity, maxDepth = -Infinity;
  for (const n of drawn) {
    if (n.p.depth < minDepth) minDepth = n.p.depth;
    if (n.p.depth > maxDepth) maxDepth = n.p.depth;
  }
  // Label level-of-detail: the nearest LABEL_BUDGET nodes big enough to read,
  // plus the current, selected and hovered nodes. drawn is far-to-near, so walk
  // it backwards.
  // Labels are placed greedily, highest priority first (current, selected,
  // hovered, then nearest), and a label that would overlap one already placed
  // is dropped, so names never print on top of each other; zoom in and the
  // dropped ones find room.
  const labelled = new Set();
  const placed = [];
  // The ghost ring is laid out first so node labels steer clear of it: each
  // ghost's dot and label box is pre-placed. (Your own, selected and hovered
  // nodes' labels are forced, so they still always show.)
  layoutGhosts(cur, axes, w, h);
  const ghostLabels = planGhostLabels();
  for (const g of ghosts) if (g.p) placed.push({ x: g.p.x - g.r, y: g.p.y - g.r, w: 2 * g.r, h: 2 * g.r });
  for (const l of ghostLabels) placed.push(l.box);
  const fontPx = (n) => Math.round(12 * Math.min(1.5, Math.max(0.85, n.p.k)));
  const tryLabel = (n, force) => {
    if (!n || !n.onScreen || labelled.has(n.id)) return false;
    const full = n.id === cur || n.id === S.selectedId || n.id === S.hoveredId;
    const text = full ? n.name : abbreviateLabel(n.name);
    const px = fontPx(n);
    const box = { x: n.p.x + n.r + 4, y: n.p.y + 4 - px, w: text.length * px * 0.6, h: px + 2 };
    if (!force && placed.some((b) => labelsOverlap(b, box))) return false;
    placed.push(box);
    labelled.add(n.id);
    return true;
  };
  for (const id of [cur, S.selectedId, S.hoveredId]) tryLabel(id ? nodes.get(id) : null, true);
  for (let i = drawn.length - 1, budget = LABEL_BUDGET; i >= 0 && budget > 0; i--) {
    if (drawn[i].r >= LABEL_MIN_RADIUS && tryLabel(drawn[i], false)) budget--;
  }
  const now = performance.now();
  for (const n of drawn) {
    const p = n.p, r = n.r;
    const isCur = n.id === cur;
    const isSel = n.id === S.selectedId;
    // Fade nodes by depth so a busy map stays readable; the current and selected
    // locations always stay at full opacity.
    const nodeAlpha = isCur || isSel ? 1 : depthAlpha(p.depth, minDepth, maxDepth);
    ctx.globalAlpha = nodeAlpha;
    // Spawn halo: a faint sphere around a node a reality transition just
    // revealed, fading and swelling over a couple of seconds (spawnHalo) before
    // it clears itself. Drawn behind the node, tinted with the transition colour.
    if (n.spawn) {
      const halo = spawnHalo(now - n.spawn);
      if (halo) {
        ctx.globalAlpha = halo.alpha * nodeAlpha;
        ctx.fillStyle = `rgba(${n.spawnRgb || "255,255,255"},1)`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + halo.grow, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = nodeAlpha;
      } else {
        n.spawn = 0;
      }
    }
    if (isCur) {
      ctx.fillStyle = "rgba(87,226,165,0.18)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = isCur ? themeColors.good : colorFor(n, state && state.session);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    // Selection ring: a bright outline marks the node a click or search picked.
    if (isSel) {
      ctx.strokeStyle = themeColors.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (!labelled.has(n.id)) continue;
    ctx.fillStyle = isCur ? themeColors.ink : themeColors.dim;
    ctx.font = `${fontPx(n)}px ui-monospace, monospace`;
    // Labels grow long fast, so abbreviate them by default; reveal the full name
    // for the current, selected and hovered nodes.
    const showFull = isCur || isSel || n.id === S.hoveredId;
    ctx.fillText(showFull ? n.name : abbreviateLabel(n.name), p.x + r + 4, p.y + 4);
    // Depth badge: the nesting-depth number to the left of each nested node, so
    // depth is legible without rotating. Base (depth 0) nodes are left unbadged.
    if (n.depth > 0) {
      ctx.fillStyle = isCur ? themeColors.ink : themeColors.depth;
      ctx.textAlign = "right";
      ctx.fillText(String(n.depth), p.x - r - 4, p.y + 4);
      ctx.textAlign = "left";
    }
  }
  ctx.globalAlpha = 1;

  // Ghosts paint over the nodes: they are the moves you can make right now and
  // win the hit test, so a neighbour's dot must never hide one.
  drawGhosts(cur);
  drawGhostLabels(ghostLabels);
  drawEffects(cur);
  drawFocusReticle(w, h);
  placeMovePop();
  drawYouAreHere(cur, axes, w, h);
}
