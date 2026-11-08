// Unit tests for static/look.js, the pure part of the scene picture:
// what to draw for a session. Run with `node --test` from this directory, or
// `make test-js` from the repo root.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PLACES, VISUALS, hash, lookFor, rng } from "./static/look.js";

const session = (place, scene = [], address = "onto://" + place) => ({ Place: place, OntoAddress: address, Scene: scene });

test("base reality: the place, no visuals, the present", () => {
  const l = lookFor(session("station"));
  assert.equal(l.place, "station");
  assert.equal(l.vis.size, 0);
  assert.equal(l.era, "present");
  assert.equal(l.observer, null);
  assert.deepEqual(l.strength, {});
});

test("a place without its own drawing is drawn as a street", () => {
  assert.equal(lookFor(session("home-1")).place, "street");
  assert.equal(lookFor(session("home-1")).name, "home-1");
  assert.equal(lookFor({}).place, "street");
  assert.equal(lookFor(null).place, "street");
});

test("every visual of every note is gathered, with each reality's strength", () => {
  const l = lookFor(session("park", [
    { Mode: "quantum", Visuals: ["door-colour", "music", "extra-tree"] },
    { Mode: "observer", Visuals: ["thermal"] },
    { Mode: "time", Visuals: ["era-gaslight"] },
  ]));
  assert.deepEqual([...l.vis].sort(), ["door-colour", "era-gaslight", "extra-tree", "music", "thermal"]);
  assert.deepEqual(l.strength, { quantum: 3, observer: 1, time: 1 });
  assert.equal(l.observer, "thermal");
  assert.equal(l.era, "gaslight");
});

test("the seed is stable per reality and differs between realities", () => {
  const a = lookFor(session("home", [], "onto://Q1/Home"));
  assert.equal(a.seed, lookFor(session("home", [], "onto://Q1/Home")).seed);
  assert.notEqual(a.seed, lookFor(session("home", [], "onto://Q2/Home")).seed);
  assert.notEqual(a.seed, lookFor(session("park", [], "onto://Q1/Home")).seed);
  assert.equal(hash("a", "b"), hash("a", "b"));
  assert.notEqual(hash("ab", ""), hash("a", "b"), "parts are kept apart");
});

test("rng repeats for a seed and stays in [0, 1)", () => {
  const r1 = rng(42), r2 = rng(42), r3 = rng(43);
  const xs = Array.from({ length: 50 }, r1);
  assert.deepEqual(xs, Array.from({ length: 50 }, r2));
  assert.notDeepEqual(xs, Array.from({ length: 50 }, r3));
  for (const x of xs) assert.ok(x >= 0 && x < 1);
});

test("picture.js draws every visual and place look.js lists", () => {
  // The observer filters (seeing.js) and the sign text (the shared part of
  // look.js, after its VISUALS list) are shared; the rest is the picture's own.
  const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  const shared = read("./static/look.js");
  const src = [read("./static/scene/picture.js"), read("./static/seeing.js"),
    shared.slice(shared.indexOf("// ── Shared by the views"))].join("\n");
  const drawn = (name) => src.includes(`"${name}"`) || src.includes(`${name}(c, `) || new RegExp(`\\b${name}:`).test(src);
  for (const [axis, names] of Object.entries(VISUALS)) {
    for (const v of names) {
      const name = axis === "time" ? v.replace(/^era-/, "") : v;
      assert.ok(drawn(name), `picture.js has nothing for ${axis} visual "${v}"`);
    }
  }
  for (const p of [...PLACES, "street"]) assert.ok(drawn(p), `picture.js has no painter for "${p}"`);
  const all = Object.values(VISUALS).flat();
  assert.equal(new Set(all).size, all.length, "each visual is listed once");
});
