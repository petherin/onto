// Onto Reality Map — the local node cache. syncNodes merges each server graph
// into it (positions persist, so the map stays stable) and layoutStep runs one
// frame of the force layout that settles every node at its home.

import { edgeRestLength, isPhysical, layerZ, layoutTarget, separateShells, shellKeys, shellOffsetX } from "./logic.js";

export let edges = [];
export const nodes = new Map(); // id -> {id, name, x, y, z, vx, vy, vz}
// The latest NodeSnapshot list, kept as-is so drawRealityShells can regroup it
// into nested reality shells each frame (realityShells reuses layoutTarget/layerZ
// to place each shell exactly where the layout settles its nodes).
export let graphNodes = [];
// shellOffsets holds each reality sphere's sideways spacing offset (shell key →
// world x), maintained by separateShells so sibling spheres never overlap.
export const shellOffsets = new Map();

// ── Syncing the map ──────────────────────────────────────────────────────────

// syncNodes adds any newly-seen locations near the current node and keeps the
// live edge list. Positions persist across refreshes so the map stays stable.
export function syncNodes(graph) {
  edges = graph.Edges || [];
  graphNodes = graph.Nodes || [];
  // Slide sibling reality spheres apart sideways wherever they would overlap
  // (separateShells); the offsets persist, so existing realities stay put and
  // only move as far as a newcomer needs.
  separateShells(graphNodes, shellOffsets);
  const added = [];
  for (const n of graph.Nodes || []) {
    // Every node has a deterministic x/y home (layoutTarget): its reality's
    // centre plus a fixed physical offset, so the map is ordered and repeatable,
    // shifted sideways by its reality spheres' spacing offsets. The tick()
    // target-spring holds nodes there while repulsion nudges them apart just
    // enough to avoid overlap. z is owned by the depth layer.
    const home = layoutTarget(n);
    const target = { x: home.x + shellOffsetX(shellKeys(n), shellOffsets), y: home.y };
    if (!nodes.has(n.ID)) {
      // Seed at the target (with a tiny jitter so overlapping seeds separate)
      // instead of a random ring, so a node animates in near its final home
      // rather than flying across the map.
      nodes.set(n.ID, {
        id: n.ID,
        name: n.Name || n.ID,
        quantum: n.Quantum,
        depth: n.Depth || 0,
        reachable: n.Reachable,
        info: nodeInfo(n),
        tx: target.x,
        ty: target.y,
        x: target.x + (Math.random() - 0.5) * 8,
        y: target.y + (Math.random() - 0.5) * 8,
        z: layerZ(n.Depth) + (Math.random() - 0.5) * 20,
        vx: 0, vy: 0, vz: 0,
      });
      added.push(n.ID);
    } else {
      const node = nodes.get(n.ID);
      node.name = n.Name || n.ID;
      node.quantum = n.Quantum;
      node.depth = n.Depth || 0;
      node.reachable = n.Reachable;
      node.info = nodeInfo(n);
      node.tx = target.x;
      node.ty = target.y;
    }
  }
  return added;
}

// nodeInfo distils a NodeSnapshot into the fields the inspector reads: display
// name, description, canonical onto:// address, reachability, and the reality
// axes requiredTransition() diffs against the session. Stored on each node in
// syncNodes so the inspector needs no second graph lookup.
function nodeInfo(n) {
  return {
    id: n.ID,
    name: n.Name || n.ID,
    description: n.Description || "",
    address: n.OntoAddress || "",
    reachable: !!n.Reachable,
    Mathematics: n.Mathematics,
    Universe: n.Universe,
    HubbleVolume: n.HubbleVolume,
    Quantum: n.Quantum,
    Simulation: n.Simulation,
    Consensus: n.Consensus,
    Observer: n.Observer,
  };
}

// ── Force-directed layout ────────────────────────────────────────────────────

// REPULSION_MAX_NODES caps the all-pairs anti-overlap force. It is O(n²) per
// frame, so on an enormous, deeply-chained map (hundreds of generated nodes in
// one reality) it is what makes the map feel sluggish. Above this count we skip
// it entirely: repulsion only ever nudged co-located nodes apart, and the
// deterministic target spring below already lays every node out at its own home
// (the downward chain tree spreads siblings and depth on its own), so dropping
// it costs almost nothing visually while keeping the frame responsive.
const REPULSION_MAX_NODES = 350;

export function layoutStep() {
  const arr = [...nodes.values()];
  // Repulsion between every pair of nodes, now in three dimensions. It is only
  // there to keep nodes that share a layout home from overlapping, so it is
  // gentle — the deterministic target spring below owns the overall shape. On a
  // huge map (see REPULSION_MAX_NODES) it is skipped to keep the frame quick.
  if (arr.length <= REPULSION_MAX_NODES) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i], b = arr[j];
        let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        let d2 = dx * dx + dy * dy + dz * dz || 0.01;
        const f = 1400 / d2;
        const d = Math.sqrt(d2);
        const ux = dx / d, uy = dy / d, uz = dz / d;
        a.vx += ux * f; a.vy += uy * f; a.vz += uz * f;
        b.vx -= ux * f; b.vy -= uy * f; b.vz -= uz * f;
      }
    }
  }
  // Springs along edges pull connected nodes toward a rest length. They act in
  // the x/y plane only: z is owned by the depth-layer spring below, so an edge
  // never drags a node off its own nesting layer. The rest length varies by mode
  // (edgeRestLength) so a reality's locations cluster. Only physical edges
  // spring: a reality-transition edge spans two realities whose placement is
  // owned by the layout and the sphere spacing (separateShells), and pulling
  // along it would drag sibling spheres back into each other. This is a soft
  // trim on top of the deterministic target spring.
  for (const e of edges) {
    if (!isPhysical(e.Mode)) continue;
    const a = nodes.get(e.From), b = nodes.get(e.To);
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
    const f = (d - edgeRestLength(e.Mode)) * 0.008;
    const ux = dx / d, uy = dy / d;
    a.vx += ux * f; a.vy += uy * f;
    b.vx -= ux * f; b.vy -= uy * f;
  }
  // x/y: a firm spring toward the node's deterministic layout home (tx/ty), so
  // realities settle into ordered, predictable clusters instead of a random
  // organic scatter. z: a stiffer spring toward the node's depth layer, so
  // nested realities stack into shells. Then damping and integration.
  for (const n of arr) {
    n.vx += (n.tx - n.x) * 0.03; n.vy += (n.ty - n.y) * 0.03;
    n.vz += (layerZ(n.depth) - n.z) * 0.05;
    n.vx *= 0.86; n.vy *= 0.86; n.vz *= 0.86;
    n.x += n.vx; n.y += n.vy; n.z += n.vz;
  }
}
