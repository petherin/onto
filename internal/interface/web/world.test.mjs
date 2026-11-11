// Unit tests for the walkable world (static/world/): building a world from a
// session (build.js) and the camera maths that draws it (engine.js). Run with
// `node --test` from this directory, or `make test-js` from the repo root.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { blockedAt, buildWorld, crossed, doorsFor, findPath, layout, placeName, riftsFor, spawnFor } from "./static/world/build.js";
import { camera, clipNear, declutter, NEAR, pointInPolygon, project, toCamera } from "./static/world/engine.js";
import { PLACES, VISUALS } from "./static/look.js";

// A session in base reality at place, with the given scene notes.
const session = (place, scene = [], extra = {}) => ({
  Place: place, Location: place, OntoAddress: "onto://Leeds/" + place, Scene: scene, Peeks: { quantum: "A tree stands where there was none." },
  Mathematics: "Classical", Universe: "Origin", HubbleVolume: "Local", Quantum: "Q0", Simulation: 0, Consensus: 0, Observer: "Human",
  ...extra,
});
const graph = (from, ...to) => ({
  Nodes: [{ ID: from, Name: "Here", Reachable: true }, ...to.map((t) => ({ ID: t, Name: t[0].toUpperCase() + t.slice(1) + " (Q1)", Reachable: true }))],
  Edges: to.map((t) => ({ From: from, To: t, Mode: "walk", Cost: 1.4 })),
});

test("doorsFor lists the ways on by ordinary travel, named without shells", () => {
  const g = graph("home", "station", "park");
  g.Nodes.push({ ID: "far", Name: "Far", Reachable: false });
  g.Edges.push({ From: "home", To: "far", Mode: "walk", Cost: 1 }, { From: "home", To: "home-q1", Mode: "quantum", Cost: 20 });
  assert.deepEqual(doorsFor(session("home"), g), [
    { to: "station", name: "Station", mode: "walk", cost: 1 },
    { to: "park", name: "Park", mode: "walk", cost: 1 },
  ]);
  assert.equal(placeName("Station (Q2) (sim:1)"), "Station");
  assert.equal(placeName("The Oak (old)"), "The Oak (old)");
});

test("riftsFor has every reality move, then a step back down each axis left", () => {
  const base = riftsFor(session("home"));
  assert.equal(base.length, 8);
  assert.ok(base.every((r) => !r.back));
  assert.equal(base.find((r) => r.mode === "quantum").peek, "A tree stands where there was none.");
  assert.ok(base.find((r) => r.mode === "observer").ask, "observe needs someone to see as");

  const away = riftsFor(session("home", [], { Quantum: "Q2", Simulation: 1 }));
  assert.deepEqual(away.filter((r) => r.back).map((r) => r.command).sort(), ["shift back", "simulate back"]);
});

test("buildWorld has a portal for every move, each making that move", () => {
  const w = buildWorld(session("home"), graph("home", "station", "park"));
  const commands = w.portals.map((p) => p.command);
  assert.deepEqual(commands.filter((c) => c.startsWith("travel ")).sort(), ["travel park", "travel station"]);
  for (const r of riftsFor(session("home"))) assert.ok(commands.includes(r.command), r.command);
  // Every portal has a surface to see and pick, tagged with its index.
  w.portals.forEach((p, i) => assert.ok(w.polys.some((poly) => poly.tag === "portal:" + i && poly.surface)));
});

test("portals stand apart, inside the place and clear of its buildings", () => {
  for (const place of [...PLACES, "home-1"]) {
    const w = buildWorld(session(place), graph(place, "a", "b", "c"));
    const ps = w.portals;
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        assert.ok(Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z) > (w.bounds.r ? 0.6 : 1.8), `${place}: ${ps[i].title} and ${ps[j].title} overlap`);
      }
      const p = ps[i];
      if (w.bounds.half) assert.ok(Math.abs(p.x) < w.bounds.half && Math.abs(p.z) < w.bounds.half, `${place}: ${p.title} outside`);
      else assert.ok(Math.hypot(p.x, p.z) < w.bounds.r, `${place}: ${p.title} outside`);
      assert.ok(!blockedAt(w.colliders, p.x, p.z, 0.3), `${place}: ${p.title} inside something solid`);
    }
  }
});

test("people, lamps and props keep out of the gates and rifts", () => {
  const notes = [{ Mode: "consensus", Visuals: ["fountain", "unobserved", "always-been"] }];
  for (const place of [...PLACES.filter((p) => p !== "well"), "home-1"]) {
    const w = buildWorld(session(place, notes), graph(place, "a", "b", "c", "d"));
    const things = [...w.anim.figures, ...w.anim.lamps.map(([x, , z]) => ({ x, z })),
      ...w.anim.unobserved, ...(w.anim.fountain ? [{ x: w.anim.fountain[0], z: w.anim.fountain[2] }] : [])];
    for (const t of things) {
      for (const p of w.portals) {
        assert.ok(Math.hypot(t.x - p.x, t.z - p.z) >= 1.9, `${place}: something at ${t.x.toFixed(1)},${t.z.toFixed(1)} stands in ${p.title}`);
      }
    }
  }
});

test("flood water is sorted with everything else, so it covers what stands in it", () => {
  const w = buildWorld(session("home", [{ Mode: "hubble", Visuals: ["flooded"] }]), graph("home"));
  const water = w.polys.filter((p) => p.water);
  assert.ok(water.length > 100);
  assert.ok(water.every((p) => p.alpha < 1 && p.pts.every((q) => q[1] > 0.3)));
});

test("labels that would cover a nearer one are hidden, but never the one ahead", () => {
  const box = (bw, bh) => ({ box: () => [bw, bh] });
  const sprites = [
    { s: box(100, 30), x: 500, y: 200, dist: 20 },  // ahead, far
    { s: box(100, 30), x: 580, y: 205, dist: 5 },   // nearer, overlapping it from the side
    { s: box(100, 30), x: 200, y: 200, dist: 8 },   // off to the side, clear
    { s: box(100, 30), x: 230, y: 210, dist: 12 },  // behind the side one
    { s: {}, x: 230, y: 210, dist: 1 },             // can't be measured: always drawn
  ];
  declutter(null, sprites, 1000, 400);
  assert.deepEqual(sprites.map((s) => !!s.skip), [false, true, false, true, false]);
});

// walked checks a walk along path from `from` keeps clear of everything
// solid and of the portals in `avoid`.
function walked(w, from, path, avoid, clear) {
  const pts = [from, ...path];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
    for (let s = 0; s <= d; s += 0.1) {
      const x = pts[i].x + ((pts[i + 1].x - pts[i].x) * s) / d, z = pts[i].z + ((pts[i + 1].z - pts[i].z) * s) / d;
      assert.ok(!blockedAt(w.colliders, x, z, 0.3), `walks into something solid at ${x.toFixed(1)},${z.toFixed(1)}`);
      for (const o of avoid) assert.ok(Math.hypot(x - o.x, z - o.z) > clear, `walks through ${o.title}`);
    }
  }
}

test("a walk goes round walls, trees and the other portals, to where it was going", () => {
  for (const place of ["home", "city-centre", "park", "kirkstall-abbey", "station"]) {
    const w = buildWorld(session(place), graph(place, "a", "b"));
    const from = spawnFor(w, null);
    for (const p of w.portals) {
      const others = w.portals.filter((q) => q !== p);
      const path = findPath(w, from, p, { avoid: others, clear: 1.5, radius: 0.4 });
      assert.deepEqual(path[path.length - 1], { x: p.x, z: p.z }, `${place}: ends at ${p.title}`);
      // The last step is into the portal itself; up to it, clear of all.
      walked(w, from, path.slice(0, -1), others, 1.2);
    }
  }
  // Behind a wall: round it, not through it.
  const wall = { colliders: [{ x0: -5, x1: 5, z0: 4, z1: 5 }], bounds: { half: 20 } };
  const path = findPath(wall, { x: 0, z: 0 }, { x: 0, z: 10 });
  assert.ok(path.length > 1, "turns a corner");
  walked(wall, { x: 0, z: 0 }, path, [], 0);
});

test("the rifts forward hide about the outskirts; the ways home stay in the plaza", () => {
  for (const place of PLACES.filter((p) => p !== "well")) {
    const w = buildWorld(session(place), graph(place, "a", "b"));
    const start = spawnFor(w, null);
    const forward = w.portals.filter((p) => p.kind === "rift" && !p.back);
    assert.equal(forward.length, 8);
    for (const r of forward) {
      assert.ok(Math.hypot(r.x - start.x, r.z - start.z) > 18, `${place}: ${r.title} is out of the plaza`);
      assert.ok(!blockedAt(w.colliders, r.x, r.z, 1.4), `${place}: ${r.title} has room round it`);
      const path = findPath(w, start, r, { avoid: w.portals.filter((q) => q !== r) });
      walked(w, start, path.slice(0, -1), [], 0);
    }
    for (let i = 0; i < forward.length; i++) for (let j = i + 1; j < forward.length; j++) {
      assert.ok(Math.hypot(forward[i].x - forward[j].x, forward[i].z - forward[j].z) >= 3, `${place}: rifts too close`);
    }
    for (const p of w.portals.filter((q) => q.kind === "door" || q.back)) {
      assert.ok(Math.hypot(p.x, p.z + 4) < 22, `${place}: ${p.title} stays by the plaza`);
    }
  }
  // Somewhere else in another reality; the same each time in this one.
  const spots = (address) => buildWorld(session("home", [], { OntoAddress: address }), graph("home", "park"))
    .portals.filter((p) => p.kind === "rift" && !p.back).map((p) => [p.x, p.z]);
  assert.deepEqual(spots("onto://Q1/Leeds/Home"), spots("onto://Q1/Leeds/Home"));
  assert.notDeepEqual(spots("onto://Q1/Leeds/Home"), spots("onto://Q2/Leeds/Home"));
  // In the well there is nowhere to hide: everything stands in the ring.
  const well = buildWorld(session("well"), graph("well"));
  for (const p of well.portals) assert.ok(Math.hypot(p.x, p.z) < 2.5);
});

test("walking from place to place in one reality, its changes and weather go with you", () => {
  const notes = [{ Mode: "universe", Visuals: ["heat-shimmer"] }];
  const worlds = ["home", "station", "park", "city-centre"].map((p) => buildWorld(session(p, notes, { Universe: "U1" }), graph(p, "a")));
  for (const w of worlds) {
    assert.deepEqual(w.weather, worlds[0].weather, `${w.look.place} has the same weather`);
    assert.deepEqual([...w.look.vis], ["heat-shimmer"]);
  }
});

test("every place has its own layout, the same in each reality", () => {
  const outskirts = (place, address) => buildWorld(session(place, [], address ? { OntoAddress: address } : {}), graph(place))
    // The place's fabric: what is built and grown (everything with a
    // surface), not the people about or the portals.
    .polys.filter((p) => p.mat && p.mat !== "glow" && !p.tag && !p.surface).map((p) => p.pts[0].map((v) => v.toFixed(2)).join(","));
  const seen = new Set();
  for (const place of [...PLACES.filter((p) => p !== "well"), "briggate", "headingley"]) {
    const key = outskirts(place).join("|");
    assert.ok(!seen.has(key), `${place} has the same outskirts as another place`);
    seen.add(key);
  }
  // Another reality of the same street: the same streets round it.
  assert.deepEqual(outskirts("briggate", "onto://Q1/Leeds/briggate"), outskirts("briggate", "onto://Q2/Leeds/briggate"));
});

// ── Kinds of place (kinds.js) ────────────────────────────────────────────────

import { characterOf, FAMILY, remotenessOf } from "./static/world/kinds.js";

test("how far a place lies from home is read from its ID", () => {
  assert.equal(remotenessOf("home"), 0);
  assert.equal(remotenessOf("park"), 1);
  assert.equal(remotenessOf("park-1-2"), 3);
  assert.equal(remotenessOf("kirkstall-abbey-2"), 4);
  assert.equal(remotenessOf("city-centre-3-1-4"), 5);
});

test("a place is what its name says, and the further from home the wilder", () => {
  const share = (ids, name, want) => ids.filter((id) => want(characterOf(id, name).kind)).length / ids.length;
  const ids = (root) => Array.from({ length: 300 }, (_, i) => `${root}-${i}`);
  assert.ok(share(ids("home"), "The Sunken Undercroft", (k) => k === "cellar") > 0.9, "an undercroft is a cellar");
  assert.ok(share(ids("home"), "The Salt Wharf", (k) => k === "waterside") > 0.85, "a wharf is waterside");
  assert.ok(share(ids("park"), "The Hidden Culvert", (k) => k === "tunnels") > 0.85, "a culvert is a tunnel");
  assert.ok(share(ids("park-1"), "The Moss Hollow", (k) => k === "forest" || k === "cavern") > 0.7, "moss and a hollow: woods or a cave");
  assert.equal(characterOf("station", "Station").kind, "railway");
  assert.equal(characterOf("park", "Park").kind, "parkland");
  // Names that say little: built up near home, wild and strange far out.
  const vague = ["The Quiet Lane", "The Grey Steps", "The Pale Gate", "The Amber Crossing"];
  const mix = (root) => {
    const all = vague.flatMap((n) => ids(root).map((id) => FAMILY[characterOf(id, n).kind]));
    return (f) => all.filter((x) => x === f).length / all.length;
  };
  const near = mix("home"), far = mix("park-1-2-3-4-5-6");
  assert.ok(near("urban") > far("urban") + 0.2, `towns near home (${near("urban")}) not far out (${far("urban")})`);
  assert.ok(far("wild") + far("under") > near("wild") + near("under") + 0.2, "wild and underground far out");
});

test("every kind of place builds, its rifts reachable; below ground it is roofed in", () => {
  const places = [
    ["home-1", "The Sunken Undercroft", "cellar"], ["park-1-1", "The Hidden Culvert", "tunnels"], ["home-2", "The Lantern Arcade", "high-street"],
    ["station-1", "The Iron Sidings", "railway"], ["park-2", "The Marsh Causeway", "marsh"], ["home-3", "The Narrow Court", null],
    ["home-4", "The Quiet Green", null], ["park-1-2-3", "The Frostbitten Reach", null], ["park-1-2", "The Moss Hollow", null],
  ];
  const seen = new Set();
  for (const [id, name, want] of places) {
    const g = { Nodes: [{ ID: id, Name: name, Reachable: true }, { ID: "home", Name: "Home", Reachable: true }], Edges: [{ From: id, To: "home", Mode: "walk", Cost: 1 }] };
    const w = buildWorld(session(id, [], { Place: id, Location: id, OntoAddress: "onto://Leeds/" + id }), g);
    if (want) assert.equal(w.kind, want, name);
    seen.add(w.kind);
    const start = spawnFor(w, null);
    assert.ok(!blockedAt(w.colliders, start.x, start.z, 0.4), `${name}: you arrive somewhere open`);
    const rifts = w.portals.filter((p) => p.kind === "rift" && !p.back);
    assert.equal(rifts.length, 8, name);
    for (const r of w.portals) {
      assert.ok(!blockedAt(w.colliders, r.x, r.z, 0.3), `${name}: ${r.title} stands in the open`);
      const path = findPath(w, start, r, { avoid: w.portals.filter((q) => q !== r) });
      walked(w, start, path.slice(0, -1), [], 0);
    }
    if (FAMILY[w.kind] === "under") {
      assert.ok(w.indoor && w.bounds.half < 30, `${name}: a close place below ground`);
      assert.equal(w.weather.kind, "clear");
      assert.ok(w.polys.some((p) => p.pts.every((q) => q[1] > 4)), `${name}: a roof overhead`);
      assert.ok(w.anim.lamps.length > 0, `${name}: something to see by`);
    } else assert.ok(!w.indoor);
  }
  assert.ok(seen.size >= 7, `a variety of kinds: ${[...seen]}`);
});

test("a town has shops, pubs and its buildings of note, with squares and car parks", () => {
  const signs = new Set();
  for (let i = 0; i < 6; i++) {
    const id = "city-centre-" + i;
    const g = { Nodes: [{ ID: id, Name: "The Lantern Arcade", Reachable: true }], Edges: [] };
    const w = buildWorld(session(id, [], { Place: id, Location: id }), g);
    assert.equal(FAMILY[w.kind], "urban");
    for (const s of w.sprites) if (s.box) signs.add(s);
  }
  assert.ok(signs.size > 20, "plenty of shop and pub signs");
});

test("the land rises and falls as its kind has it, level where it must be", () => {
  const place = (id, name) => buildWorld(session(id, [], { Place: id, Location: id, OntoAddress: "onto://Leeds/" + id }),
    { Nodes: [{ ID: id, Name: name, Reachable: true }, { ID: "home", Name: "Home", Reachable: true }], Edges: [{ From: id, To: "home", Mode: "walk", Cost: 1 }] });
  const range = (w) => {
    let lo = Infinity, hi = -Infinity;
    for (let x = -50; x <= 50; x += 2) for (let z = -50; z <= 50; z += 2) { const h = w.heightAt(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return hi - lo;
  };
  const moor = place("park-1-2-3", "The Frostbitten Reach");
  assert.equal(moor.kind, "moor");
  assert.ok(range(moor) > 5, `the moor's hills (${range(moor).toFixed(1)} m)`);
  const town = buildWorld(session("home"), graph("home", "park"));
  assert.ok(range(town) < 3, `a town barely swells (${range(town).toFixed(1)} m)`);
  for (const w of [moor, town, place("park-2", "The Quiet Green")]) {
    // Level where you arrive, under every building, in every pond.
    const start = spawnFor(w, null);
    assert.ok(Math.abs(w.heightAt(start.x, start.z)) < 0.01, "you arrive on level ground");
    for (const c of w.colliders) if (c.r === undefined && (c.x1 - c.x0) * (c.z1 - c.z0) >= 40) {
      assert.ok(Math.abs(w.heightAt((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2)) < 0.05, "a building stands on level ground");
    }
    for (const g of w.ground) if (g.mat === "water") {
      const ys = g.pts.map((q) => q[1]);
      assert.ok(Math.max(...ys) - Math.min(...ys) < 0.05, "a pond lies level");
    }
    // Everything stands on the land: the rifts and gates, and the trees.
    for (const p of w.portals) assert.ok(Math.abs(p.y - w.heightAt(p.x, p.z)) < 1e-6, p.title);
    for (const c of w.colliders.filter((c) => c.r !== undefined && c.r > 0.25).slice(0, 30)) {
      const trunk = w.polys.filter((p) => p.anchor && Math.hypot(p.anchor[0] - c.x, p.anchor[1] - c.z) < 1e-6);
      if (!trunk.length) continue;
      const foot = Math.min(...trunk.flatMap((p) => p.pts.map((q) => q[1])));
      assert.ok(Math.abs(foot - w.heightAt(c.x, c.z)) < 0.05, "a tree stands on the ground");
    }
  }
  // Below ground, the floor is flat.
  const cellar = place("home-1", "The Sunken Undercroft");
  assert.equal(range(cellar), 0);
  // The same land each time.
  assert.equal(place("park-1-2-3", "The Frostbitten Reach").heightAt(31, 27), moor.heightAt(31, 27));
});

test("trees, lamp posts, people and benches are solid", () => {
  const w = buildWorld(session("park"), graph("park", "a"));
  for (const [x, , z] of w.anim.lamps) assert.ok(blockedAt(w.colliders, x, z), "a lamp post");
  for (const f of w.anim.figures) assert.ok(blockedAt(w.colliders, f.x, f.z), "someone standing");
  const trunks = w.colliders.filter((c) => c.r !== undefined && c.r >= 0.25);
  assert.ok(trunks.length >= 9, "the park's trees");
  // Through the abbey's arches, but not its piers.
  const abbey = buildWorld(session("kirkstall-abbey"), graph("kirkstall-abbey"));
  assert.ok(!blockedAt(abbey.colliders, -10.6, 14.8, 0.35), "under an arch");
  assert.ok(blockedAt(abbey.colliders, -13.2, 14.8, 0.35), "a pier");
});

test("walking through a portal anywhere across its width takes it, however fast", () => {
  // A ring 2.6 m wide facing north (yaw 0) at the origin: its opening runs east–west.
  const ring = { x: 0, z: 0, yaw: 0, w: 1.3 };
  assert.ok(crossed(ring, { x: 0, z: -0.3 }, { x: 0, z: 0.3 }), "through the middle");
  assert.ok(crossed(ring, { x: 1.2, z: 0.4 }, { x: 1.2, z: -0.4 }), "through the edge, either way");
  assert.ok(crossed(ring, { x: -0.5, z: -0.9 }, { x: -0.6, z: 0.9 }), "a long step clean over the middle");
  assert.ok(!crossed(ring, { x: 2.5, z: -0.4 }, { x: 2.5, z: 0.4 }), "past its side");
  assert.ok(!crossed(ring, { x: 0, z: -2 }, { x: 0, z: -0.5 }), "up to it but not through");
  assert.ok(!crossed(ring, { x: -3, z: 0.2 }, { x: 3, z: 0.2 }), "along it, not through it");
  // Turned to face east, its opening runs north–south.
  const gate = { x: 10, z: 5, yaw: Math.PI / 2, w: 1.6 };
  assert.ok(crossed(gate, { x: 9.6, z: 6.2 }, { x: 10.4, z: 6.2 }));
  assert.ok(!crossed(gate, { x: 9.6, z: 7.5 }, { x: 10.4, z: 7.5 }));
  // Every portal in a world, walked straight through its middle along the way it faces.
  const w = buildWorld(session("home"), graph("home", "station", "park"));
  for (const p of w.portals) {
    const nx = Math.sin(p.yaw), nz = Math.cos(p.yaw);
    assert.ok(crossed(p, { x: p.x - nx, z: p.z - nz }, { x: p.x + nx, z: p.z + nz }), p.title);
  }
});

test("you arrive by the gate back to where you came from, facing in", () => {
  const w = buildWorld(session("station"), graph("station", "home", "city-centre"));
  const gate = w.portals.find((p) => p.to === "home");
  const at = spawnFor(w, "home");
  const d = Math.hypot(at.x - gate.x, at.z - gate.z);
  assert.ok(d > 2 && d < 4, "a few steps in from the gate");
  assert.ok(Math.hypot(at.x, at.z + 4) < Math.hypot(gate.x, gate.z + 4), "further into the plaza than the gate");
  assert.deepEqual(spawnFor(w, "nowhere"), { x: 0, z: -14, yaw: 0 });
  const well = buildWorld(session("well"), graph("well"));
  assert.ok(Math.hypot(spawnFor(well, null).x, spawnFor(well, null).z) < well.bounds.r);
});

test("the same reality is built the same way; another is not", () => {
  const notes = [{ Mode: "quantum", Visuals: ["door-colour", "extra-tree"] }];
  const a = buildWorld(session("home", notes), graph("home", "station"));
  const b = buildWorld(session("home", notes), graph("home", "station"));
  assert.deepEqual(a.polys.map((p) => p.rgb), b.polys.map((p) => p.rgb));
  const other = buildWorld(session("home", notes, { OntoAddress: "onto://Q2/Leeds/Home" }), graph("home", "station"));
  assert.notDeepEqual(a.polys.map((p) => p.rgb), other.polys.map((p) => p.rgb));
});

test("realities change the world: eras, history, and how you see it", () => {
  const plain = buildWorld(session("city-centre"), graph("city-centre"));
  const never = buildWorld(session("city-centre", [{ Mode: "hubble", Visuals: ["never-built"] }]), graph("city-centre"));
  assert.ok(!never.polys.some((p) => p.group === "building"), "where it was never built there is nothing built");
  assert.ok(never.colliders.every((c) => c.r !== undefined || (c.x1 - c.x0) * (c.z1 - c.z0) < 4), "only trees and fallen logs to bump into");
  assert.ok(plain.colliders.length > 0);
  const flooded = buildWorld(session("home", [{ Mode: "hubble", Visuals: ["flooded"] }]), graph("home"));
  assert.ok(flooded.anim.flood);
  const moons = buildWorld(session("home", [{ Mode: "hubble", Visuals: ["two-moons"] }]), graph("home"));
  assert.equal(moons.sky.bodies.length, plain.sky.bodies.length + 2);
  const child = buildWorld(session("home", [{ Mode: "observer", Visuals: ["child"] }]), graph("home"));
  assert.ok(child.eye < plain.eye, "a child sees from lower down");
  const future = buildWorld(session("station", [{ Mode: "time", Visuals: ["era-far-future"] }]), graph("station"));
  assert.notEqual(future.sky.top, plain.sky.top);
});

test("layout keeps the arcs apart and the well's ring inside the shaft", () => {
  const out = layout(8, 3, 4, false);
  assert.equal(out.rifts.length, 8);
  assert.equal(out.back.length, 3);
  assert.equal(out.doors.length, 4);
  for (const p of [...out.rifts, ...out.back, ...out.doors]) {
    // Each faces the middle of the plaza.
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    assert.ok(fx * (0 - p.x) + fz * (-4 - p.z) > 0);
  }
  const small = layout(8, 2, 1, true);
  for (const p of [...small.rifts, ...small.back, ...small.doors]) assert.ok(Math.hypot(p.x, p.z) < 2.5);
});

test("the camera looks north at yaw 0 and turns east as yaw grows", () => {
  const cam = camera([0, 1.6, 0], 0, 0, Math.PI / 2, 200, 100);
  assert.deepEqual(toCamera(cam, 0, 1.6, 5).map((v) => +v.toFixed(6)), [0, 0, 5]);
  assert.deepEqual(project(cam, [0, 0, 5]), [100, 50]);
  const east = camera([0, 1.6, 0], Math.PI / 2, 0, Math.PI / 2, 200, 100);
  assert.ok(Math.abs(toCamera(east, 5, 1.6, 0)[0]) < 1e-9 && toCamera(east, 5, 1.6, 0)[2] > 4.99);
  const up = camera([0, 1.6, 0], 0, 0.3, Math.PI / 2, 200, 100);
  assert.ok(project(up, toCamera(up, 0, 1.6, 5))[1] > 50, "looking up, the horizon drops");
});

test("clipNear cuts a polygon at the near plane", () => {
  const clipped = clipNear([[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]]);
  assert.equal(clipped.length, 4);
  assert.ok(clipped.every((p) => p[2] >= NEAR - 1e-12));
  assert.equal(clipNear([[0, 0, -1], [1, 0, -1], [0, 1, -1]]).length, 0);
  assert.ok(pointInPolygon(5, 5, [[0, 0], [10, 0], [10, 10], [0, 10]]));
  assert.ok(!pointInPolygon(15, 5, [[0, 0], [10, 0], [10, 10], [0, 10]]));
});

test("the world draws every visual and place look.js lists", () => {
  const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  const shared = read("./static/look.js");
  const src = [read("./static/world/build.js"), read("./static/world/world.js"), read("./static/world/warp.js"), read("./static/seeing.js"),
    shared.slice(shared.indexOf("// ── Shared by the views"))].join("\n");
  const drawn = (name) => src.includes(`"${name}"`) || src.includes(`${name}(B`) || new RegExp(`\\b${name}:`).test(src);
  for (const [axis, names] of Object.entries(VISUALS)) {
    for (const v of names) {
      const name = axis === "time" ? v.replace(/^era-/, "") : v;
      assert.ok(drawn(name), `the world has nothing for ${axis} visual "${v}"`);
    }
  }
  for (const p of [...PLACES, "street"]) assert.ok(drawn(p), `the world has no builder for "${p}"`);
  // And every place and visual builds without error.
  for (const p of [...PLACES, "home-1"]) {
    for (const [axis, names] of Object.entries(VISUALS)) {
      for (const v of names) buildWorld(session(p, [{ Mode: axis, Visuals: [v] }]), graph(p, "x"));
    }
  }
});

// ── The WebGL renderer's maths (gl.js) ───────────────────────────────────────

import { colour, fan, invert, mul, viewProj } from "./static/world/gl.js";

test("the WebGL camera puts every point where the canvas renderer does", () => {
  const cam = camera([3, 1.6, -7], 0.7, 0.2, 1.15, 640, 360);
  const vp = viewProj(cam);
  for (const p of [[0, 0, 0], [5, 2, 10], [-8, 0.5, 4], [2, 9, 20]]) {
    const c = toCamera(cam, ...p);
    if (c[2] <= 0) continue;
    const [sx, sy] = project(cam, c);
    const clip = [0, 1, 2, 3].map((r) => vp[r] * p[0] + vp[4 + r] * p[1] + vp[8 + r] * p[2] + vp[12 + r]);
    const gx = (clip[0] / clip[3] * 0.5 + 0.5) * 640, gy = (0.5 - clip[1] / clip[3] * 0.5) * 360;
    assert.ok(Math.abs(gx - sx) < 1e-3 && Math.abs(gy - sy) < 1e-3, `${p}: canvas ${sx},${sy} vs GL ${gx},${gy}`);
    assert.ok(Math.abs(clip[2] / clip[3]) <= 1, "inside the depth range");
  }
  const id = mul(vp, invert(vp));
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(id[i] - (i % 5 === 0 ? 1 : 0)) < 1e-4);
});

// ── The three.js renderer's space (gl-three.js) ─────────────────────────────

import * as THREE from "./static/vendor/three/three.module.js";
import { aim, mirror } from "./static/world/gl-three.js";

test("the three.js camera puts every point where the canvas renderer does", () => {
  for (const [pos, yaw, pitch] of [[[3, 1.6, -7], 0.7, 0.2], [[-2, 1.7, 5], -2.4, -0.3], [[0, 1.6, -14], 0, 0.05]]) {
    const cam = camera(pos, yaw, pitch, 1.15, 640, 360);
    const c3 = new THREE.PerspectiveCamera(60, 1, 0.05, 420);
    aim(c3, cam);
    for (const p of [[0, 0, 0], [5, 2, 10], [-8, 0.5, 4], [2, 9, 20], [-6, 1, -3]]) {
      const c = toCamera(cam, ...p);
      if (c[2] <= 0.1) continue;
      const [sx, sy] = project(cam, c);
      // The game's x is mirrored into three.js's right-handed space.
      const n = new THREE.Vector3(-p[0], p[1], p[2]).project(c3);
      const gx = (n.x * 0.5 + 0.5) * 640, gy = (0.5 - n.y * 0.5) * 360;
      assert.ok(Math.abs(gx - sx) < 1e-3 && Math.abs(gy - sy) < 1e-3, `${p}: canvas ${sx},${sy} vs three.js ${gx},${gy}`);
    }
  }
});

test("every real surface has its detail and surface maps", async () => {
  const { TEXTURES } = await import("./static/world/gl-three.js");
  const { statSync } = await import("node:fs");
  assert.ok(TEXTURES.length >= 6);
  for (const name of TEXTURES) for (const kind of ["detail", "surface"]) {
    const f = new URL(`./static/world/textures/${name}.${kind}.jpg`, import.meta.url);
    const size = statSync(f).size;
    assert.ok(size > 10_000 && size < 400_000, `${name}.${kind}.jpg is ${size} bytes`);
  }
});

test("mirror turns the game's triangles into three.js's, still facing the way their normals point", () => {
  const F = 18;
  const polys = [
    { pts: [[0, 0, 0], [2, 0, 0], [2, 3, 0], [0, 3, 0]], rgb: [200, 100, 0] }, // a wall
    { pts: [[0, 0, 0], [0, 0, 4], [5, 0, 4]], rgb: [0, 255, 51] },             // ground, wound the other way
    { pts: [[1, 0, 1], [1, 2, 1], [1, 2, 3]], rgb: [255, 255, 255] },           // a wall facing east or west
  ];
  const game = fan(polys);
  const three = mirror(fan(polys));
  assert.equal(three.length, game.length);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  for (let t = 0; t < three.length; t += 3 * F) {
    const corner = (d, k) => [...d.slice(t + k * F, t + k * F + 3)];
    // Same corners, x mirrored, the second and third swapped.
    for (const [k, from] of [[0, 0], [1, 2], [2, 1]]) {
      const g = corner(game, from), m = corner(three, k);
      assert.deepEqual(m, [-g[0], g[1], g[2]]);
      assert.deepEqual([...three.slice(t + k * F + 10, t + k * F + 16)], [...game.slice(t + from * F + 10, t + from * F + 16)], "barycentrics and edges travel with their corner");
    }
    // Wound anticlockwise round the normal, as three.js takes a front face.
    const [a, b, c] = [0, 1, 2].map((k) => corner(three, k));
    const geo = cross(sub(b, a), sub(c, a));
    const nrm = [...three.slice(t + 3, t + 6)];
    assert.ok(geo[0] * nrm[0] + geo[1] * nrm[1] + geo[2] * nrm[2] > 0, "front face matches its normal");
    // The normal is the game's, mirrored.
    assert.deepEqual(nrm, [-game[t + 3], game[t + 4], game[t + 5]]);
  }
  // Colours made linear: 255 stays 1, 51 (0.2) becomes about 0.033.
  const g = 6 * F; // the ground's first corner (the wall is two triangles)
  assert.ok(Math.abs(three[g + 7] - 1) < 1e-6);
  assert.ok(Math.abs(three[g + 8] - 0.0331) < 1e-3);
});

test("fan turns polygons into triangles, marking only the polygon's own edges", () => {
  const quad = { pts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], rgb: [10, 20, 30], alpha: 0.5 };
  const tri = { pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], base: [1, 2, 3], wire: true };
  const v = fan([quad, tri], { solid: true });
  const F = 18;
  assert.equal(v.length, (2 + 1) * 3 * F, "a quad is two triangles, a triangle one");
  // Each fan triangle's inner diagonal is not an edge of the quad.
  const mask = (k) => [...v.slice(k * F + 13, k * F + 16)];
  assert.deepEqual(mask(0), [1, 0, 1]);
  assert.deepEqual(mask(3), [1, 1, 0]);
  assert.deepEqual(mask(6), [1, 1, 1], "a triangle's edges are all its own");
  assert.deepEqual([...v.slice(6, 10)], [10, 20, 30, 0.5], "the quad's colour and alpha");
  assert.deepEqual([...v.slice(6 * F + 6, 6 * F + 9)], [1, 2, 3], "base colour wins over the lit one");
  assert.equal(v[6 * F + 16], 1, "flagged as wire");
});

test("colour reads the colours the worlds use", () => {
  assert.deepEqual(colour("#ff0080").map((x) => +x.toFixed(3)), [1, 0, 0.502, 1]);
  assert.deepEqual(colour("rgba(255,250,225,0.95)").map((x) => +x.toFixed(3)), [1, 0.98, 0.882, 0.95]);
  assert.deepEqual(colour([255, 0, 0]), [1, 0, 0, 1]);
});

// ── Light and materials ──────────────────────────────────────────────────────

import { sunAt, timeOfDay } from "./static/world/build.js";
import { MATERIALS } from "./static/world/gl.js";

test("timeOfDay reads the hour and day of the year, or nothing for no time", () => {
  assert.equal(timeOfDay(undefined), null);
  assert.equal(timeOfDay("0001-01-01T00:00:00Z"), null);
  assert.deepEqual(timeOfDay("2026-06-21T12:30:00Z"), { hour: 12.5, day: 171 });
});

test("the sun keeps Leeds's hours: high in summer, low in winter, gone at night", () => {
  const deg = (r) => (r * 180) / Math.PI;
  const noon = sunAt(12, 171);
  assert.ok(Math.abs(deg(noon.elevation) - 60) < 0.5, "high at a midsummer noon");
  assert.ok(noon.dir[2] < 0 && Math.abs(noon.dir[0]) < 1e-9, "due south at noon");
  assert.ok(Math.abs(deg(sunAt(12, 355).elevation) - 14) < 1, "low at a midwinter noon");
  assert.ok(sunAt(7, 171).dir[0] > 0 && sunAt(17, 171).dir[0] < 0, "east in the morning, west in the evening");
  assert.ok(sunAt(19, 171).day === 1 && sunAt(19, 355).day < 0.3, "light on a summer evening, all but dark on a winter one");
  assert.equal(sunAt(23.5, 171).day, 0);
  assert.ok(sunAt(20.6, 171).dusk > 0.3, "dusk as it sets");
});

test("worlds are lit by the hour and hazed by the era", () => {
  const at = (time, era = "era-present", place = "city-centre") => buildWorld(session(place, [{ Mode: "time", Visuals: [era] }], { Time: time }), graph(place));
  const day = buildWorld(session("city-centre"), graph("city-centre"));
  const night = at("2026-06-21T23:30:00Z");
  assert.equal(day.light.day, 1);
  assert.equal(day.sky.stars, 0);
  assert.equal(night.light.day, 0);
  assert.equal(night.sky.stars, 1);
  assert.ok(night.light.lamps > 0.9, "the lamps are lit");
  assert.ok(night.sun[1] > 0, "shadows come from the moon, above the horizon");
  assert.ok(night.sky.top !== day.sky.top);
  const smoke = at("1888-06-21T12:00:00Z", "era-gaslight", "station");
  assert.ok(smoke.fog.far < day.fog.far && smoke.fog.near < day.fog.near, "coal smoke closes in");
});

test("surfaces are named for what they are made of, and the shader knows every name", () => {
  const w = buildWorld(session("home"), graph("home", "station"));
  const mats = new Set([...w.polys, ...w.ground].map((p) => p.mat).filter(Boolean));
  for (const m of ["brick", "roof", "grass", "glass", "wood", "leaf", "metal", "glow", "portal", "gate", "stone"]) {
    if (m === "leaf" || m === "stone") continue; // not every place has trees or stone
    assert.ok(mats.has(m), `home has ${m}`);
  }
  for (const place of [...PLACES, "home-1"]) {
    const pw = buildWorld(session(place, [{ Mode: "hubble", Visuals: ["flooded"] }]), graph(place, "x"));
    for (const p of [...pw.polys, ...pw.ground]) if (p.mat) assert.ok(MATERIALS[p.mat], `${place}: unknown material ${p.mat}`);
  }
});

test("water knows its height, for the reflection", () => {
  assert.equal(buildWorld(session("home"), graph("home")).waterY, null, "no water at home");
  assert.equal(buildWorld(session("home", [{ Mode: "hubble", Visuals: ["flooded"] }]), graph("home")).waterY, 0.45);
  assert.equal(buildWorld(session("park"), graph("park")).waterY, 0.02, "the pond");
  assert.equal(buildWorld(session("kirkstall-abbey"), graph("kirkstall-abbey")).waterY, 0.02, "the river");
});

// ── Bent space (warp.js) and the pieces it bends (gl.js fan) ─────────────────

import { warpParams, warpPoint } from "./static/world/warp.js";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";

test("only a mathematical reality bends space, each in its own way", () => {
  const lookOf = (visuals) => ({ vis: new Set(visuals), strength: visuals.length ? { math: visuals.length } : {} });
  assert.equal(warpParams(lookOf([])), null);
  assert.ok(warpParams(lookOf(["window-count"])).curve > 0, "a bowl");
  assert.ok(warpParams(lookOf(["five-angles"])).twist > 0);
  assert.ok(warpParams(lookOf(["long-corridor"])).stretch > 0);
  assert.ok(warpParams(lookOf(["near-far"])).stretch < 0);
  assert.ok(warpParams(lookOf(["parallel-meet"])).curve < 0, "a small planet");
  assert.ok(warpParams(lookOf(["loop"])).bend > 0);
  assert.notEqual(warpParams(lookOf(["extra-direction"]), 1000).breath, 0);
});

test("warpPoint bends space round the eye, leaving the eye where it is", () => {
  const eye = [3, 1.6, -2];
  const none = { curve: 0, twist: 0, stretch: 0, bend: 0, breath: 0 };
  const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  assert.ok(close(warpPoint(none, eye, [10, 2, 7]), [10, 2, 7]), "flat space is unbent");
  for (const w of [{ ...none, curve: 0.01 }, { ...none, twist: 0.1 }, { ...none, stretch: 0.02 }, { ...none, bend: 0.03 }, { ...none, breath: 0.2 }]) {
    assert.ok(close(warpPoint(w, eye, [3, 0, -2]), [3, 0, -2]), `the ground under you stays put: ${JSON.stringify(w)}`);
  }
  const far = [3, 0, 28]; // 30 m north, on the ground
  assert.ok(warpPoint({ ...none, curve: 0.01 }, eye, far)[1] > 8, "a bowl lifts what is far");
  assert.ok(warpPoint({ ...none, curve: -0.01 }, eye, far)[1] < -8, "a small planet drops it");
  const dist = (p) => Math.hypot(p[0] - eye[0], p[2] - eye[2]);
  assert.ok(dist(warpPoint({ ...none, stretch: 0.02 }, eye, far)) > 40, "stretched further");
  assert.ok(dist(warpPoint({ ...none, stretch: -0.011 }, eye, far)) < 25, "folded nearer");
  const tw = warpPoint({ ...none, twist: 0.1 }, eye, [3, 10, 28]);
  assert.ok(Math.abs(dist(tw) - 30) < 1e-9 && Math.abs(tw[0] - 3) > 1, "a twist turns, at the same distance");
  // Rolled into a cylinder: half way round, a thing on the ground is overhead.
  const b = 1 / 34;
  const over = warpPoint({ ...none, bend: b }, eye, [3 + Math.PI / b, 0, -2]);
  assert.ok(Math.abs(over[0] - 3) < 1e-6 && Math.abs(over[1] - 2 / b) < 1e-6);
});

test("fan cuts big faces small enough to bend, still drawing only their own edges", () => {
  const quad = { pts: [[0, 0, 0], [10, 0, 0], [10, 0, 10], [0, 0, 10]], rgb: [1, 2, 3] };
  const F = 18;
  const v = fan([quad], { maxEdge: 2.5 });
  const n = v.length / F;
  assert.ok(n / 3 > 2 * 16, "split into many pieces");
  for (let t = 0; t < n; t += 3) {
    const p = [0, 1, 2].map((k) => [...v.slice((t + k) * F, (t + k) * F + 3)]);
    for (let k = 0; k < 3; k++) assert.ok(Math.hypot(p[k][0] - p[(k + 1) % 3][0], p[k][2] - p[(k + 1) % 3][2]) <= 2.5 + 1e-9);
  }
  // A corner on the quad's own boundary lies on a masked edge; one inside
  // the quad does not.
  for (let i = 0; i < n; i++) {
    const at = v.slice(i * F, i * F + 3), bary = v.slice(i * F + 10, i * F + 13), mask = v.slice(i * F + 13, i * F + 16);
    const edge = Math.min(...[0, 1, 2].map((k) => (mask[k] > 0.5 ? bary[k] : 1)));
    const onBoundary = at[0] === 0 || at[0] === 10 || at[2] === 0 || at[2] === 10;
    if (onBoundary) assert.ok(edge < 1e-6, `${[...at]} is on the quad's edge`);
    else assert.ok(edge > 1e-6, `${[...at]} is inside the quad`);
  }
  assert.equal(fan([quad]).length / F, 6, "unbent, a quad is two triangles");
});

test("every front-end module parses", () => {
  // The Node tests can't load the modules that need a page, so check that
  // each one at least parses (a slip there would only show in a browser).
  const dir = new URL("./static/", import.meta.url);
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(new URL(e.name + "/", d));
      else if (e.name.endsWith(".js")) files.push(new URL(e.name, d));
    }
  };
  walk(dir);
  assert.ok(files.length > 10);
  for (const f of files) execFileSync(process.execPath, ["--check", f.pathname]);
});

// ── The beacon (build.guide) ─────────────────────────────────────────────────

import { guide } from "./static/world/build.js";

test("the beacon stands over the next step towards the goal", () => {
  const goal = (extra) => ({ Mathematics: "Classical", Universe: "Origin", HubbleVolume: "Local", Quantum: "Q0", Simulation: 0, Consensus: 0, Observer: "Human", Time: "0001-01-01T00:00:00Z", Location: "Home", ...extra });
  const base = { Time: "0001-01-01T00:00:00Z" };
  const at = (place, extra, g, gr = graph(place, "station")) => {
    const s = session(place, [], { ...base, ...extra, Goal: g });
    const w = buildWorld(s, gr);
    return guide(s, gr, w.portals);
  };
  // No game, no beacon.
  assert.equal(at("home", {}, null), null);
  // The objective is Q2: shift.
  assert.equal(at("home", {}, goal({ Quantum: "Q2" })).portal.command, "shift");
  // Coming home from Q2: shift back.
  assert.equal(at("home", { Quantum: "Q2" }, goal({ Home: true })).portal.command, "shift back");
  // Back from another observer, or another time: the rift, with the value.
  const obs = at("home", { Observer: "Bat" }, goal({ Home: true }));
  assert.equal(obs.portal.mode, "observer");
  assert.equal(obs.value, "Human");
  const when = at("home", { Time: "1850-01-01T00:00:00Z" }, goal({ Home: true }));
  assert.equal(when.portal.mode, "time");
  assert.equal(when.value, "0001-01-01T00:00:00Z");
  // The right reality, the wrong place: the first gate on the way.
  const g = graph("home", "station");
  g.Nodes.push({ ID: "city", Name: "City Centre", Reachable: true });
  g.Edges.push({ From: "station", To: "city", Mode: "rail", Cost: 3 });
  const route = at("home", {}, goal({ Location: "City Centre" }), g);
  assert.equal(route.portal.to, "station", "through the station");
  // Already there.
  const named = graph("home", "station");
  named.Nodes[0].Name = "Home (Q0)";
  assert.deepEqual(at("home", {}, goal({}), named), { here: true });
});

// ── Weather (build.weatherFor) ───────────────────────────────────────────────

import { weatherFor } from "./static/world/build.js";

test("each reality has its own weather, the same each time", () => {
  const lookOf = (visuals, seed, era = "present") => ({ vis: new Set(visuals), seed, era, strength: {} });
  assert.equal(weatherFor(lookOf([], 7), 265, false).kind, "clear", "home reality is fair");
  const kinds = new Set();
  for (let seed = 0; seed < 1000; seed += 37) kinds.add(weatherFor(lookOf(["door-colour"], seed), 200, false).kind);
  assert.deepEqual([...kinds].sort(), ["clear", "cloudy", "mist", "rain"], "realities differ");
  assert.deepEqual(weatherFor(lookOf(["door-colour"], 812), 200, false), weatherFor(lookOf(["door-colour"], 812), 200, false));
  assert.equal(weatherFor(lookOf(["door-colour"], 700), 10, true).kind, "snow", "rain falls as snow in winter");
  assert.equal(weatherFor(lookOf(["era-far-future"], 700, "far-future"), 200, true).kind, "clear");
  assert.ok(["rain", "mist"].includes(weatherFor(lookOf(["war-ruins"], 3), 200, false).kind), "ruins under rain or smoke");
});

test("weather changes the world: mist closes in, snow lies on the ground", () => {
  const find = (want, extra = {}) => {
    for (let i = 0; i < 400; i++) {
      const s = session("home", [{ Mode: "quantum", Visuals: ["door-colour"] }], { Quantum: "Q" + (i + 1), ...extra });
      const w = buildWorld(s, graph("home"));
      if (w.weather.kind === want) return w;
    }
    return null;
  };
  const clear = find("clear"), mist = find("mist");
  assert.ok(mist.fog.far < clear.fog.far && mist.fog.near < clear.fog.near);
  assert.ok(mist.sky.clouds > clear.sky.clouds);
  const snow = find("snow", { Time: "2026-01-10T12:00:00Z" });
  const grass = snow.ground.find((p) => p.mat === "grass");
  assert.ok(grass.base[2] > 200, "the grass is white");
});

// ── Models: people, cars, trees ─────────────────────────────────────────────

import { BROAD, CAR_SIZE, car as carModel, CONIFER, person, personLook, posed, tree as treeModel } from "./static/world/models.js";

const span = (polys, k) => {
  const v = polys.flatMap((p) => p.pts.map((q) => q[k]));
  return [Math.min(...v), Math.max(...v)];
};

test("a person stands on the ground, about as tall as a person, arms and legs on pivots", () => {
  const look = personLook([120, 60, 60], 0.3, { hat: true, umbrella: true });
  assert.deepEqual(personLook([120, 60, 60], 0.3, { hat: true, umbrella: true }), look, "the same clothes each time");
  const p = person(look);
  for (const k of ["legL", "legR", "armL", "armR"]) assert.ok(p[k].length && p.pivots[k], k);
  const whole = posed(p);
  const [y0, y1] = span(whole, 1);
  assert.ok(Math.abs(y0) < 0.02, `feet on the ground (${y0})`);
  assert.ok(y1 > 1.7 && y1 < 2.4, `tall as a person with an umbrella (${y1})`);
  // Mid-stride, a leg swings back and its foot comes up off the ground.
  const back = span(posed(p, 0.4).filter((q) => p.legL.some((l) => l.rgb === q.rgb)), 2);
  assert.ok(back[0] < -0.3, "the left leg swings back");
  for (const q of whole) assert.ok(q.from && q.pts.every((v) => v.every(Number.isFinite)), "every face knows its inside");
});

test("cars come in kinds, each within its footprint, wheels on the ground", () => {
  for (const kind of Object.keys(CAR_SIZE)) {
    const polys = carModel(kind, [200, 30, 30], [120, 140, 160]);
    const [hw, hl] = CAR_SIZE[kind];
    const [x0, x1] = span(polys, 0), [z0, z1] = span(polys, 2), [y0, y1] = span(polys, 1);
    assert.ok(x0 >= -hw - 0.1 && x1 <= hw + 0.1, `${kind}: as wide as it says`);
    assert.ok(z0 >= -hl - 0.15 && z1 <= hl + 0.15, `${kind}: as long as it says`);
    assert.ok(Math.abs(y0) < 0.01 && y1 > 1.3 && y1 < 2.1, `${kind}: on its wheels (${y0}..${y1})`);
    assert.ok(polys.some((p) => p.mat === "glass"), `${kind}: has windows`);
  }
});

test("trees of every species stand on the ground, each one different", () => {
  for (const sp of new Set([...BROAD, ...CONIFER])) {
    const t = treeModel(sp, 1, [60, 110, 50], [90, 60, 40], 42);
    const [y0, y1] = span(t.polys, 1);
    assert.ok(Math.abs(y0) < 0.01, `${sp}: on the ground`);
    assert.ok(y1 > 4 && y1 < 8, `${sp}: tree-sized (${y1})`);
    assert.ok(t.polys.some((p) => p.mat === "leaf") && t.spread > 0, `${sp}: has leaves`);
    assert.notDeepEqual(treeModel(sp, 1, [60, 110, 50], [90, 60, 40], 43).polys, t.polys, `${sp}: seeded`);
  }
  // A park has more than one kind of tree.
  const w = buildWorld(session("park"), graph("park", "a", "b"));
  const crowns = new Set(w.polys.filter((p) => p.mat === "leaf").map((p) => p.pts.length));
  assert.ok(crowns.size >= 2, "spruces' tiers and broad trees' clumps");
});

test("the weather can be pinned (for screenshots and tests), never to something unknown", () => {
  const own = buildWorld(session("home"), graph("home", "a")).weather;
  for (const kind of ["clear", "cloudy", "rain", "mist", "snow"]) {
    assert.equal(buildWorld(session("home"), graph("home", "a"), { weather: kind }).weather.kind, kind);
  }
  assert.deepEqual(buildWorld(session("home"), graph("home", "a"), { weather: "frogs" }).weather, own);
  assert.deepEqual(buildWorld(session("home"), graph("home", "a"), { weather: null }).weather, own);
});

import { artefact as artefactModel } from "./static/world/models.js";

test("every artefact stands on its plinth, small enough to carry, with something glinting", () => {
  for (const kind of ["key", "jar", "cog", "map", "stone", "lantern", "ticket", "book", "bell", "compass", "feather", "watch"]) {
    const polys = artefactModel(kind);
    const [y0, y1] = span(polys, 1), [x0, x1] = span(polys, 0);
    assert.ok(Math.abs(y0) < 0.01 && y1 > 0.69 && y1 < 1.4, `${kind}: on its plinth (${y0}..${y1})`);
    assert.ok(x1 - x0 < 0.8, `${kind}: hand-sized`);
    assert.ok(polys.some((p) => p.mat === "glow"), `${kind}: catches the eye`);
  }
});

test("an artefact lying here is hidden about the place, the same spot each time, and reachable", () => {
  const here = { Name: "the brass key", Kind: "key", Seed: 123456789 };
  const s = session("park", [], { ArtefactHere: here });
  const w = buildWorld(s, graph("park", "a", "b"));
  assert.ok(w.artefact, "it's there");
  assert.equal(w.artefact.name, "the brass key");
  assert.ok(Math.hypot(w.artefact.x, w.artefact.z + 14) > 12, "not in plain sight of where you arrive");
  const again = buildWorld(s, graph("park", "a", "b")).artefact;
  assert.deepEqual([again.x, again.z], [w.artefact.x, w.artefact.z], "the same spot each time");
  const other = buildWorld(session("park", [], { ArtefactHere: { ...here, Seed: 987 } }), graph("park", "a", "b")).artefact;
  assert.notDeepEqual([other.x, other.z], [w.artefact.x, w.artefact.z], "another artefact, another spot");
  const path = findPath(w, { x: 0, z: -14 }, { x: w.artefact.x + 1, z: w.artefact.z }, { radius: 0.4 });
  assert.ok(path, "you can walk to it");
  for (const p of w.portals) assert.ok(Math.hypot(p.x - w.artefact.x, p.z - w.artefact.z) > 4, "clear of the portals");
  // Nothing lies about when the session has nothing here.
  assert.equal(buildWorld(session("park"), graph("park", "a", "b")).artefact, null);
  // In the well, by the wall.
  assert.ok(buildWorld(session("well", [], { ArtefactHere: here }), graph("well", "a")).artefact);
});

test("a move not yet learned has its rift sealed; the next move's shard hangs where it lies", () => {
  const s = session("park", [], { Locked: ["consensus", "observer"], Shard: { Mode: "consensus", Clue: "x", Here: true, Seed: 4242 } });
  const rifts = riftsFor(s);
  const drift = rifts.find((r) => r.mode === "consensus" && !r.back);
  assert.ok(drift.sealed && drift.icon === "🔒" && !drift.ask, "sealed, and no asking");
  assert.equal(rifts.find((r) => r.mode === "observer").command, "observe dog", "trying it says where to learn it");
  assert.ok(!rifts.find((r) => r.mode === "quantum").sealed, "the quantum shift is always known");
  const w = buildWorld(s, graph("park", "a", "b"));
  const sealed = w.portals.find((p) => p.mode === "consensus" && p.kind === "rift");
  assert.ok(sealed.sealed && sealed.rgb.join() === "120,120,130", "grey, unlit");
  assert.ok(w.shard && w.shard.mode === "consensus", "the shard hangs here");
  assert.ok(findPath(w, { x: 0, z: -14 }, { x: w.shard.x + 1, z: w.shard.z }, { radius: 0.4 }), "within reach");
  assert.equal(buildWorld(session("park", [], { Shard: { Mode: "consensus", Clue: "x", Here: false, Seed: 1 } }), graph("park", "a")).shard, null);
});

test("another you stands about the place, within reach, clear of the portals", () => {
  const s = session("park", [], { Self: { Kind: "gift", Spoken: false, Seed: 777 } });
  const w = buildWorld(s, graph("park", "a", "b"));
  assert.ok(w.self && !w.self.spoken, "there");
  assert.ok(findPath(w, { x: 0, z: -14 }, { x: w.self.x + 1.2, z: w.self.z }, { radius: 0.4 }), "within reach");
  for (const p of w.portals) assert.ok(Math.hypot(p.x - w.self.x, p.z - w.self.z) > 4, "clear of the portals");
  assert.ok(w.sprites.some((sp) => sp.box), "labelled");
  assert.equal(buildWorld(session("park"), graph("park", "a")).self, null);
});

test("what is underfoot, and how a place sounds", () => {
  const park = buildWorld(session("park"), graph("park", "a"));
  assert.equal(park.surfaceAt(-12, 16), "water", "the park's pond");
  assert.equal(park.space, "open");
  const surfaces = new Set();
  for (let x = -30; x <= 30; x += 3) for (let z = -30; z <= 30; z += 3) surfaces.add(park.surfaceAt(x, z));
  assert.ok(surfaces.has("grass"), "the park's lawns");
  const city = buildWorld(session("city-centre"), graph("city-centre", "a"));
  assert.equal(city.surfaceAt(0, 0), "paving", "the square");
  assert.equal(city.space, "street", "between buildings");
  const well = buildWorld(session("well"), graph("well"));
  assert.equal(well.surfaceAt(0, 0), "stone");
  assert.equal(well.space, "well");
  const place = (id, name) => buildWorld(session(id, [], { Place: id, Location: id, OntoAddress: "onto://Leeds/" + id }),
    { Nodes: [{ ID: id, Name: name, Reachable: true }, { ID: "home", Name: "Home", Reachable: true }], Edges: [{ From: id, To: "home", Mode: "walk", Cost: 1 }] });
  const cellar = place("home-1", "The Sunken Undercroft");
  assert.equal(cellar.surfaceAt(0, 0), "stone", "a cellar's floor");
  assert.equal(cellar.space, "cellar", "and its echo");
  const flood = buildWorld(session("home", [{ Mode: "hubble", Visuals: ["flooded"] }]), graph("home"));
  assert.equal(flood.surfaceAt(5, 5), "water", "knee-deep");
});

test("each footstep and each space has its sound", async () => {
  const { STEPS, SPACES } = await import("./static/world/acoustics.js");
  for (const s of ["grass", "wet-grass", "leaves", "mud", "paving", "wet-paving", "stone", "water", "snow"]) assert.ok(STEPS[s] && STEPS[s].length, s);
  assert.ok(SPACES.cavern.decay > SPACES.cellar.decay, "a cave rings longest");
  assert.equal(SPACES.open.decay, 0, "the open air doesn't echo");
});

test("each creature has a body: where its eyes are, how it moves, how it sounds", async () => {
  const { BODIES, bodyFor, hover } = await import("./static/world/bodies.js");
  const { GAITS } = await import("./static/world/acoustics.js");
  assert.equal(bodyFor("Bee"), BODIES.bee, "any spelling");
  assert.equal(bodyFor("a tired giraffe"), BODIES.human, "anyone else walks as a person");
  assert.equal(bodyFor(undefined), BODIES.human);
  assert.ok(BODIES.eagle.eye > 5, "an eagle sees from high up");
  assert.ok(BODIES.spider.eye < 0.2 && BODIES.child.eye < BODIES.human.eye, "a spider and a child from low down");
  for (const flier of ["bee", "eagle", "owl", "bat"]) {
    const b = BODIES[flier];
    assert.ok(b.fly > 0 && !b.steps && b.sound, `${flier} flies, without steps, and is heard`);
    assert.notEqual(hover(b, 0.3), hover(b, 1.1), `${flier} rises and falls`);
  }
  assert.equal(hover(BODIES.human, 1), 0, "a person keeps their height");
  for (const [name, b] of Object.entries(BODIES)) if (b.steps) assert.ok(GAITS[b.steps], `${name}'s steps have a sound`);
});

test("the quality governor steps down soon when frames are slow, and settles", async () => {
  const { createGovernor, QUALITY } = await import("./static/world/quality.js");
  let now = 0, changes = 0;
  const g = createGovernor(() => changes++, { search: "", touch: false, clock: () => now });
  assert.equal(g.level, 0, "full detail on a desktop");
  for (let i = 0; i < 20; i++) { now += 250; g.frame(250); } // dire frames
  assert.equal(g.level, QUALITY.length - 1, "down to the lightest within seconds");
  assert.ok(changes >= 2);
  for (let i = 0; i < 400; i++) { now += 10; g.frame(10); } // quick, but only 4s
  assert.equal(g.level, QUALITY.length - 1, "no stepping back up so soon after stepping down");
  for (let i = 0; i < 4000; i++) { now += 10; g.frame(10); }
  assert.ok(g.level < QUALITY.length - 1, "back up once it has settled");
  const pinned = createGovernor(() => {}, { search: "?quality=2", clock: () => now });
  for (let i = 0; i < 50; i++) pinned.frame(300);
  assert.equal(pinned.level, 2, "a pinned level stays");
  assert.equal(createGovernor(() => {}, { search: "", touch: true }).level, 1, "a step down on a phone");
});
