import fs from "node:fs";
import { SEEING } from "./static/seeing.js";
import { SENSES } from "./static/street/senses.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pictureFor, unpainted, weatherFor, WEATHERS, breakdown, decayed, drift, drifted } from "./static/street/pick.js";
import { KEYS, SCREENS } from "./static/street/layout.js";
import * as game from "./static/street/game.js";
import { OVERLAYS } from "./static/street/overlays.js";
import { ERAS, FRONTS } from "./static/street/eras.js";

const home = { HubbleVolume: "Local", Quantum: "Q0", Universe: "Origin", Mathematics: "Classical", Time: "0001-01-01T00:00:00Z" };

test("the flooded picture is only for a flooded street", () => {
  assert.equal(pictureFor([]), "home");
  assert.equal(pictureFor(["door-colour", "two-moons"]), "home");
  assert.equal(pictureFor(["flooded"]), "flood");
  assert.equal(pictureFor(["flooded", "era-gaslight"]), "flood");
});

test("the 1800s have their own picture, and things to find in it", () => {
  assert.equal(pictureFor(["era-gaslight", "door-colour"]), "gaslight");
  assert.equal(pictureFor(["era-trams"]), "home");
  assert.deepEqual(unpainted({ ...home, Time: "1860-01-01T00:00:00Z" }, ["era-gaslight"]), []);
  assert.deepEqual(unpainted({ ...home, Time: "1860-01-01T00:00:00Z" }, ["era-gaslight", "flooded"]), ["time"]);
  for (const [key, finds] of Object.entries(ERAS)) {
    assert.ok(KEYS.includes(key), key);
    for (const [name, { hit: [x, y, w, h], text }] of Object.entries(finds)) {
      assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 900 && y + h <= 1200, name);
      assert.ok(text, name);
      assert.ok(!(name in OVERLAYS), name);
    }
  }
});

test("what stands in front has its cut-out", () => {
  for (const [k, onTop] of Object.entries(FRONTS)) {
    assert.ok(KEYS.includes(k) && existsSync(new URL(`static/street/f_${k}.webp`, import.meta.url)), k);
    for (const v of onTop) assert.ok(v in OVERLAYS, v);
  }
});

test("unpainted names the axes nothing shows", () => {
  assert.deepEqual(unpainted(home, []), []);
  assert.deepEqual(unpainted({ ...home, HubbleVolume: "H1" }, ["two-moons"]), ["hubble"]);
  assert.deepEqual(unpainted({ ...home, HubbleVolume: "H1" }, ["flooded"]), []);
  assert.deepEqual(unpainted({ ...home, Universe: "U1", Mathematics: "M1", Time: "1850-01-01T00:00:00Z" }, []), ["universe", "mathematics", "time"]);
});

test("every picture has its files and a screen", () => {
  for (const k of KEYS) {
    assert.ok(SCREENS[k], k);
    for (const f of [`p_${k}.jpg`]) assert.ok(existsSync(new URL(`static/street/${f}`, import.meta.url)), f);
  }
});

const at = (s) => game.unlocked(s);

test("the street starts with observer and consensus", () => {
  assert.deepEqual(at(game.fresh()), ["observer", "consensus"]);
  assert.equal(game.toNext(game.fresh()), 3);
});

test("every three finds unlock the next move", () => {
  const s = { ...game.fresh(), found: ["a", "b", "c"] };
  assert.deepEqual(at(s), ["observer", "consensus", "simulation"]);
  assert.equal(game.toNext(s), 3);
  assert.ok(at({ ...s, found: [..."abcdef"] }).includes("quantum"));
  assert.equal(game.toNext({ ...s, found: Array.from({ length: 18 }, (_, i) => String(i)) }), 0);
});

test("moving, rewinding and going home keep the finds", () => {
  let s = { ...game.fresh(), found: ["plaque"] };
  s = game.forward(game.forward(s, "consensus"), "consensus");
  s = game.move(s, { observer: "bee" });
  const journey = `&journey=${s.journey}`;
  assert.ok(s.journey > 0);
  assert.equal(game.query(s), "consensus=2&observer=bee" + journey);
  s = game.rewind(s);
  assert.equal(game.query(s), "consensus=2" + journey);
  assert.equal(game.rewind(s).consensus, 1);
  assert.equal(game.away(game.rewind(game.rewind(s))), false);
  assert.deepEqual(game.home(s), { ...game.fresh(), found: ["plaque"] });
});

test("rewinding works on a game saved without a trail", () => {
  let s = game.restore(JSON.stringify({ consensus: 1, observer: "bee" }));
  s = game.rewind(game.rewind(s));
  assert.equal(game.away(s), false);
  assert.deepEqual(game.rewind(s), s);
});

test("restore takes only what it understands", () => {
  assert.deepEqual(game.restore(null), game.fresh());
  assert.deepEqual(game.restore("{oops"), game.fresh());
  const s = game.restore(JSON.stringify({ consensus: 2, quantum: -1, found: ["plaque", "plaque", 4], extra: 1 }));
  assert.equal(s.consensus, 2);
  assert.equal(s.quantum, 0);
  assert.deepEqual(s.found, ["plaque"]);
});

test("a tap finds the smallest change under it", () => {
  const places = { big: { hit: [0, 0, 400, 400] }, small: { hit: [100, 100, 20, 20] } };
  assert.equal(game.hitAt(places, ["big", "small"], 110, 110), "small");
  assert.equal(game.hitAt(places, ["big", "small"], 300, 300), "big");
  assert.equal(game.hitAt(places, ["small"], 300, 300), null);
});

test("every overlay has its cut-out", () => {
  assert.equal(Object.keys(OVERLAYS).length, 21);
  for (const v of Object.keys(OVERLAYS)) assert.ok(existsSync(new URL(`static/street/o_${v}.webp`, import.meta.url)), v);
});

test("the weather holds all day, and snow keeps to winter", () => {
  assert.equal(weatherFor(new Date(2026, 11, 26, 0, 1)), weatherFor(new Date(2026, 11, 26, 23, 59)));
  const year = Array.from({ length: 365 }, (_, i) => new Date(2027, 0, 1 + i));
  assert.deepEqual(new Set(year.map(weatherFor)), new Set(WEATHERS));
  for (const d of year) if (d.getMonth() > 2 && d.getMonth() < 10) assert.notEqual(weatherFor(d), "snow");
});

test("the simulation stops being drawn the deeper it goes", () => {
  const gone = (sim, keep) => decayed(sim, 900, 1200, keep).map(String);
  assert.deepEqual(gone(1), []);
  for (let sim = 2; sim < 8; sim++) {
    const deeper = new Set(gone(sim + 1));
    assert.ok(gone(sim).every((t) => deeper.has(t)), `nothing comes back at ${sim + 1}`);
    assert.ok(deeper.size > gone(sim).length, `more goes at ${sim + 1}`);
  }
  assert.ok(gone(99).length < 300, "never the whole picture");
  assert.ok(!gone(8, [[0, 0, 900, 1200]]).length, "what is to be found stays");
  assert.equal(breakdown(1), "");
  assert.notEqual(breakdown(2), breakdown(8));
});

test("consensus drifts further from the street the deeper it goes", () => {
  assert.deepEqual(drifted(1), []);
  for (let level = 1; level < 8; level++) {
    assert.ok(drifted(level + 1).length > drifted(level).length, `more slides at ${level + 1}`);
  }
  assert.equal(drift(1), "");
  assert.notEqual(drift(2), drift(8));
});

test("every observer the server can name looks different in the street", () => {
  const lens = fs.readFileSync(new URL("../../domain/universe/lens.go", import.meta.url), "utf8");
  const table = lens.slice(lens.indexOf("var observerSenses"), lens.indexOf("observerFallback ="));
  const visuals = [...table.matchAll(/, "([a-z-]+)"\},/g)].map((m) => m[1]);
  assert.ok(visuals.length > 10);
  for (const v of visuals) assert.ok(v === "echo" || v in SEEING || v in SENSES, v);
});

test("each journey from home shuffles what happens, and holds it", () => {
  const journeys = new Set();
  for (let i = 0; i < 20; i++) journeys.add(game.forward(game.fresh(), "consensus").journey);
  assert.ok(journeys.size > 1);

  const at = (journey) => drifted(4, [], journey).map((d) => String(d.from)).join(" ");
  assert.equal(at(7), at(7));
  assert.ok(new Set([1, 2, 3, 4, 5, 6].map(at)).size > 1);
  for (let level = 1; level < 8; level++) {
    assert.ok(drifted(level + 1, [], 7).length >= drifted(level, [], 7).length);
  }
  const gone = (journey) => decayed(4, 900, 1200, [], 240, journey).map(String).join(" ");
  assert.notEqual(gone(1), gone(2));
});
