import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pictureFor, unpainted } from "./static/street/pick.js";
import { KEYS, SCREENS } from "./static/street/layout.js";

const home = { HubbleVolume: "Local", Quantum: "Q0", Universe: "Origin", Mathematics: "Classical", Time: "0001-01-01T00:00:00Z" };

test("pictureFor picks the closest painted reality", () => {
  assert.equal(pictureFor(home), "home");
  assert.equal(pictureFor({ ...home, Quantum: "Q2" }), "q1");
  assert.equal(pictureFor({ ...home, Quantum: "Q2", HubbleVolume: "H1" }), "flood");
});

test("unpainted names the axes with no picture", () => {
  assert.deepEqual(unpainted(home), []);
  assert.deepEqual(unpainted({ ...home, Universe: "U1", Mathematics: "M1", Time: "1850-01-01T00:00:00Z" }), ["universe", "mathematics", "time"]);
});

test("every picture has its files and a screen", () => {
  for (const k of KEYS) {
    assert.ok(SCREENS[k], k);
    for (const f of [`p_${k}.jpg`, `s_${k}.jpg`]) assert.ok(existsSync(new URL(`static/street/${f}`, import.meta.url)), f);
  }
});
