// Unit tests for the pure front-end logic in static/logic.js. Run with Node's
// built-in test runner (no external dependencies): `node --test` from this
// directory, or `make test-js` from the repo root. Only the framework-free
// maths lives in logic.js, so these cover it without a DOM or a browser.

import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULTS,
  modeStyle,
  DEFAULT_MODE_STYLE,
  effectSpec,
  EFFECT_KIND,
  EFFECT_DURATION,
  DEFAULT_EFFECT_KIND,
  soundSpec,
  SOUND_SPEC,
  DEFAULT_SOUND,
  BLOCKED_SOUND,
  TRAVEL_SOUND,
  sessionMoved,
  detectTransition,
  transitionIntensity,
  dramaSpec,
  impactVoices,
  SHATTER_MIN_INTENSITY,
  TRANSITIONS,
  TRANSITIONS_BY_COST,
  TRANSITION_LEGEND,
  AXIS_MODE,
  requiredTransition,
  journeyStep,
  forwardMoves,
  ghostHidden,
  MOVE_ICON,
  BACK_COMMAND,
  isPhysical,
  PHYSICAL_MODES,
  physicalRoute,
  routeTotals,
  colorFor,
  NODE_REACHABLE,
  NODE_QUANTUM,
  NODE_UNREACHABLE,
  layerZ,
  LAYER_GAP,
  hashString,
  axisLevel,
  realityCenter,
  layoutTarget,
  AXIS_DIR,
  REALITY_SPREAD,
  PHYS_RADIUS,
  CHAIN_STEP,
  CHAIN_FAN,
  chainIndices,
  realityShells,
  SHELL_STYLE,
  SHELL_PAD,
  SHELL_GAP,
  SHELL_SEPARATION,
  shellKeys,
  shellOffsetX,
  overlappingSiblings,
  separateShells,
  shellSilhouette,
  rimPoint,
  labelsOverlap,
  shellStyle,
  edgeRestLength,
  REST_PHYSICAL,
  REST_TRANSITION,
  edgeWeight,
  EDGE_COST_MIN,
  EDGE_COST_MAX,
  EDGE_WIDTH_MIN,
  EDGE_WIDTH_MAX,
  EDGE_ALPHA_MIN,
  EDGE_ALPHA_MAX,
  spawnHalo,
  SPAWN_HALO_MS,
  SPAWN_HALO_ALPHA,
  project,
  CAM_FOV,
  CAM_NEAR,
  CAM_MIN_DIST,
  CAM_MAX_DIST,
  CAM_PITCH_MIN,
  CAM_PITCH_MAX,
  LADDER_VIEW,
  focalLength,
  clampDist,
  clampPitch,
  cameraAxes,
  toCamera,
  clipSegment,
  worldPerPixel,
  screenToFocusPlane,
  panCamera,
  orbitCamera,
  zoomCamera,
  moveFocus,
  frameSphere,
  FIT_MARGIN,
  FIT_GROUP_MARGIN,
  FIT_GROUP_MIN_RADIUS,
  gridSpacing,
  angleLerp,
  edgeIndicator,
  searchNodes,
  depthAlpha,
  MIN_DEPTH_ALPHA,
  abbreviateLabel,
  LABEL_MAX,
  escapeHtml,
} from "./static/logic.js";

test("modeStyle returns solid blue for physical modes", () => {
  const st = modeStyle("walk");
  assert.equal(st.rgb, "110,168,255");
  assert.deepEqual(st.dash, []);
});

test("modeStyle returns a distinct dashed style per transition", () => {
  assert.deepEqual(modeStyle("quantum").dash, [4, 4]);
  assert.deepEqual(modeStyle("hubble").dash, [7, 4]);
  assert.notEqual(modeStyle("quantum").rgb, modeStyle("hubble").rgb);
});

test("modeStyle falls back for unknown modes", () => {
  assert.equal(modeStyle("nonsense"), DEFAULT_MODE_STYLE);
  assert.equal(modeStyle(undefined), DEFAULT_MODE_STYLE);
});

test("effectSpec gives each reality transition its own animation kind", () => {
  assert.equal(effectSpec("universe").kind, "fade");
  assert.equal(effectSpec("quantum").kind, "superposition");
  assert.equal(effectSpec("observer").kind, "blink");
  // Distinct kinds so no two transitions look the same.
  const kinds = Object.values(EFFECT_KIND);
  assert.equal(new Set(kinds).size, kinds.length);
});

test("effectSpec falls back to the ripple for physical/unknown modes", () => {
  assert.equal(effectSpec("walk").kind, DEFAULT_EFFECT_KIND);
  assert.equal(effectSpec(undefined).kind, DEFAULT_EFFECT_KIND);
  assert.equal(effectSpec("walk").kind, "ripple");
});

test("effectSpec returns the duration for its kind", () => {
  assert.equal(effectSpec("universe").duration, EFFECT_DURATION.fade);
  assert.equal(effectSpec("walk").duration, EFFECT_DURATION.ripple);
  // Every declared kind has a positive duration.
  for (const kind of new Set([...Object.values(EFFECT_KIND), DEFAULT_EFFECT_KIND])) {
    assert.ok(EFFECT_DURATION[kind] > 0, `missing duration for ${kind}`);
  }
});

test("soundSpec gives each reality transition its own character", () => {
  // Cues lead with a noise texture (whoosh/swell) then stack their tonal body,
  // so the tonal character lives in the layers rather than the first voice.
  assert.ok(soundSpec("hubble").voices.some((v) => v.type === "sawtooth"), "a Hubble-volume move has a saw riser");
  assert.ok(soundSpec("simulation").voices.some((v) => v.type === "square"), "simulation is buzzy squares");
  // The clock still lands two crisp ticks at the same pitch, one after the other.
  const ticks = soundSpec("time").voices.filter((v) => v.type === "sine" && v.freq === 1200);
  assert.equal(ticks.length, 2, "the clock strikes twice");
  assert.ok(ticks[1].delay > ticks[0].delay, "the second tick arrives after the first");
});

test("every reality transition is layered like a film cue, not a bare tone", () => {
  // Each named transition stacks multiple voices (texture + sub + body + shimmer)
  // so it reads as cinematic rather than a single oscillator.
  for (const mode of Object.keys(SOUND_SPEC)) {
    assert.ok(soundSpec(mode).voices.length >= 2, `${mode} should be layered`);
    // Every cue opens with a noise texture leading into the tonal hit.
    assert.ok(soundSpec(mode).voices.some((v) => v.type === "noise"), `${mode} needs a noise texture`);
  }
  // Cinematic weight: the universe reset carries a deep sub-bass drop.
  const universe = soundSpec("universe").voices;
  assert.ok(universe.some((v) => v.freqEnd !== undefined && v.freqEnd <= 60), "universe needs a sub drop");
});

test("soundSpec falls back to the default sound for unknown modes", () => {
  assert.equal(soundSpec("walk").voices, DEFAULT_SOUND);
  assert.equal(soundSpec(undefined).voices, DEFAULT_SOUND);
});

test("soundSpec duration spans the latest-finishing voice's delay, attack and release", () => {
  // The chime tail under the clock ticks outlasts the ticks themselves, so the
  // reported duration follows whichever voice finishes last, not the array order.
  for (const mode of [...Object.keys(SOUND_SPEC), "walk"]) {
    const { voices, duration } = soundSpec(mode);
    const end = Math.max(...voices.map((v) => (v.delay || 0) + v.attack + v.release));
    assert.equal(duration, end, `${mode} duration must span its longest voice`);
  }
});

test("every declared sound voice has a sane, playable envelope", () => {
  const specs = [...Object.values(SOUND_SPEC), DEFAULT_SOUND, BLOCKED_SOUND, TRAVEL_SOUND];
  for (const voices of specs) {
    for (const v of voices) {
      // Pitched voices carry a frequency; noise voices are broadband, so they
      // shape their character through a filter instead of a pitch.
      if (v.type === "noise") {
        assert.ok(v.filter, "a noise voice must be shaped by a filter");
      } else {
        assert.ok(v.freq > 0, `freq must be positive, got ${v.freq}`);
      }
      assert.ok(v.gain > 0 && v.gain <= 1, `gain must be in (0,1], got ${v.gain}`);
      assert.ok(v.attack > 0 && v.release > 0, "attack and release must be positive");
      if (v.freqEnd !== undefined) assert.ok(v.freqEnd > 0, "freqEnd must be positive for a glide");
      if (v.pan !== undefined) assert.ok(v.pan >= -1 && v.pan <= 1, `pan must be in [-1,1], got ${v.pan}`);
      if (v.filter) {
        assert.ok(v.filter.freq > 0, "filter start cutoff must be positive");
        if (v.filter.freqEnd !== undefined) assert.ok(v.filter.freqEnd > 0, "filter sweep target must be positive");
      }
      if (v.lfo) {
        assert.ok(["gain", "pitch", "filter"].includes(v.lfo.target), `lfo target must be gain, pitch or filter, got ${v.lfo.target}`);
        assert.ok(v.lfo.freq > 0, "lfo rate must be positive");
        assert.ok(v.lfo.depth > 0, "lfo depth must be positive");
      }
      // Grunge/organic shaping fields must stay in sane ranges.
      if (v.drive !== undefined) assert.ok(v.drive > 0 && v.drive <= 1, `drive must be in (0,1], got ${v.drive}`);
      if (v.jitter !== undefined) assert.ok(v.jitter > 0, `jitter must be positive cents, got ${v.jitter}`);
      if (v.ring) {
        assert.ok(v.ring.freq > 0, "ring frequency must be positive");
        if (v.ring.depth !== undefined) assert.ok(v.ring.depth > 0 && v.ring.depth <= 1, `ring depth must be in (0,1], got ${v.ring.depth}`);
      }
      if (v.fm) {
        assert.ok(v.fm.ratio > 0, "fm ratio must be positive");
        assert.ok(v.fm.depth > 0, "fm depth must be positive");
      }
    }
  }
});

test("the palette leans on organic, grungy techniques, not clean oscillators", () => {
  // The Star Wars / Alien character comes from abused sources — distortion,
  // ring modulation, inharmonic FM, and per-play jitter — so at least some voice
  // must reach for each, or we've drifted back to a plain synthesiser.
  const all = Object.values(SOUND_SPEC).flat();
  assert.ok(all.some((v) => v.drive), "some voice should be driven/distorted for grit");
  assert.ok(all.some((v) => v.ring), "some voice should be ring-modulated for metallic character");
  assert.ok(all.some((v) => v.fm), "some voice should use FM for inharmonic, organic timbres");
  assert.ok(all.some((v) => v.jitter), "some voice should jitter for organic imperfection");
});

test("soundSpec serves the blocked cue and it stays out of the transition palette", () => {
  // A refused press must sound distinct from any transition, so the blocked cue
  // is its own spec, reached only through the "blocked" mode.
  const { voices, duration } = soundSpec("blocked");
  assert.equal(voices, BLOCKED_SOUND, "the blocked mode must serve BLOCKED_SOUND");
  assert.ok(duration > 0, "the blocked cue must have a positive duration");
  assert.ok(!Object.values(SOUND_SPEC).includes(BLOCKED_SOUND), "the blocked cue must not be a transition sound");
});

test("soundSpec serves the travel cue and it stays out of the transition palette", () => {
  // Ordinary physical travel is a plain location change, not a reality shift, so
  // it has its own soft cue reached only through the "travel" mode.
  const { voices, duration } = soundSpec("travel");
  assert.equal(voices, TRAVEL_SOUND, "the travel mode must serve TRAVEL_SOUND");
  assert.ok(duration > 0, "the travel cue must have a positive duration");
  assert.ok(!Object.values(SOUND_SPEC).includes(TRAVEL_SOUND), "the travel cue must not be a transition sound");
});

test("sessionMoved tells a real move from a refused one", () => {
  // A genuine move changes the location or spends energy; when neither changes
  // the action was blocked. The very first apply (no prior session) counts as a
  // move so the opening state is never mistaken for a block.
  const base = { Location: "a", CumulativeCost: 10 };
  assert.equal(sessionMoved(null, base), true, "first apply is never a block");
  assert.equal(sessionMoved(base, base), false, "an identical snapshot is a block");
  assert.equal(sessionMoved(base, { Location: "b", CumulativeCost: 10 }), true, "a new location is a move");
  assert.equal(sessionMoved(base, { Location: "a", CumulativeCost: 12 }), true, "spent energy is a move");
});

test("detectTransition returns null when a snapshot is missing", () => {
  assert.equal(detectTransition(null, { Quantum: "Q1" }), null);
  assert.equal(detectTransition({ Quantum: "Q0" }, null), null);
});

test("detectTransition returns null when no reality axis changed", () => {
  const s = { Quantum: "Q0", Universe: "Origin", Location: "home" };
  // A pure location change is not a reality transition.
  assert.equal(detectTransition(s, { ...s, Location: "park" }), null);
});

test("detectTransition names the changed axis", () => {
  const base = { Quantum: "Q0", HubbleVolume: "Local", Observer: "Human", Time: "t0" };
  assert.equal(detectTransition(base, { ...base, Quantum: "Q1" }), "quantum");
  assert.equal(detectTransition(base, { ...base, Observer: "Bat" }), "observer");
  assert.equal(detectTransition(base, { ...base, Time: "t1" }), "time");
});

test("detectTransition prefers the most-exotic axis when several change", () => {
  const base = { Universe: "Origin", Quantum: "Q0" };
  // Universe is checked before Quantum, so it wins.
  const next = { Universe: "Alt", Quantum: "Q1" };
  assert.equal(detectTransition(base, next), "universe");
});

test("detectTransition names the mathematical axis with the shared 'math' mode", () => {
  // Regression: the mode string detectTransition returns must match the key the
  // style, effect, and sound tables use (all "math"), so a structure shift gets
  // its own teal grid + crystal chord instead of falling back to the ripple and
  // the default tone. The bug was a "maths" typo in the TRANSITIONS entry.
  const base = { Mathematics: "Classical" };
  const mode = detectTransition(base, { ...base, Mathematics: "NonEuclidean" });
  assert.equal(mode, "math");
  assert.equal(effectSpec(mode).kind, "grid");
  assert.equal(soundSpec(mode).voices, SOUND_SPEC.math);
  assert.notEqual(modeStyle(mode), DEFAULT_MODE_STYLE);
});

test("transitionIntensity rises with cost, is 0 for the cheapest, 1 for the dearest", () => {
  // Log-scaled drama: the cheapest transition (observer, 2 σ) sits at 0 and the
  // dearest (mathematical, 50,000 σ) at 1, with the rest strictly increasing by
  // cost in between, so shake/storm/sound all track what a move costs.
  assert.equal(transitionIntensity("observer"), 0);
  assert.equal(transitionIntensity("math"), 1);
  const ordered = ["observer", "consensus", "simulation", "quantum", "time", "hubble", "universe", "math"];
  for (let k = 1; k < ordered.length; k++) {
    assert.ok(
      transitionIntensity(ordered[k]) > transitionIntensity(ordered[k - 1]),
      `intensity should increase from ${ordered[k - 1]} to ${ordered[k]}`,
    );
  }
  // Physical/unknown modes carry no cost, so they add no drama.
  assert.equal(transitionIntensity("walk"), 0);
  assert.equal(transitionIntensity(undefined), 0);
});

test("dramaSpec suppresses the number storm below the threshold and scales it above", () => {
  // Cheap shifts keep their quiet character — a faint shake, no glyphs — while
  // costly ones burst into a longer, wider storm with more, bigger numbers.
  const cheap = dramaSpec(transitionIntensity("observer"));
  assert.equal(cheap.shatter, false);
  assert.equal(cheap.glyphs, 0);
  assert.equal(cheap.shakeAmp, 0);

  const big = dramaSpec(transitionIntensity("math"));
  assert.equal(big.shatter, true);
  assert.ok(big.glyphs > 0, "a structure shift throws glyphs");
  assert.ok(big.shakeAmp > cheap.shakeAmp, "a dearer move shakes harder");
  assert.ok(big.duration > dramaSpec(SHATTER_MIN_INTENSITY).duration, "and runs longer");

  // Intensity is clamped to [0,1], so out-of-range inputs never blow up the storm.
  assert.equal(dramaSpec(-5).intensity, 0);
  assert.equal(dramaSpec(9).intensity, 1);
});

test("impactVoices adds a scaled low-end wallop in the ordinary voice schema", () => {
  // The extra impact must be renderable by the same player path as any voice
  // (type + gain + attack + release), and hit harder for a dearer move.
  const soft = impactVoices(0.4);
  const hard = impactVoices(1);
  for (const v of [...soft, ...hard]) {
    assert.ok(typeof v.type === "string" && v.gain > 0 && v.attack >= 0 && v.release > 0);
  }
  assert.ok(hard[0].gain > soft[0].gain, "the sub boom is louder for a bigger move");
});

test("AXIS_MODE derives from TRANSITIONS in its most-exotic detection order", () => {
  // AXIS_MODE drives detectTransition's tie-break, so it must preserve the
  // declaration order of the single source of truth.
  assert.equal(AXIS_MODE.length, TRANSITIONS.length);
  TRANSITIONS.forEach((t, i) => {
    assert.deepEqual(AXIS_MODE[i], [t.axis, t.mode]);
  });
});

test("TRANSITION_LEGEND derives from the cost-sorted view, cheapest-first", () => {
  // The visible legend/modal read cheapest-first, independent of the detection
  // order, so they derive from TRANSITIONS_BY_COST.
  assert.equal(TRANSITIONS_BY_COST.length, TRANSITIONS.length);
  assert.equal(TRANSITION_LEGEND.length, TRANSITIONS.length);
  TRANSITIONS_BY_COST.forEach((t, i) => {
    assert.deepEqual(TRANSITION_LEGEND[i], { mode: t.mode, label: t.label, command: t.command });
  });
  // Costs are non-decreasing across the sorted view.
  for (let i = 1; i < TRANSITIONS_BY_COST.length; i++) {
    assert.ok(
      TRANSITIONS_BY_COST[i - 1].costValue <= TRANSITIONS_BY_COST[i].costValue,
      `legend not ascending by cost at index ${i}`,
    );
  }
});

test("every legend row carries a command, so the legend is consistent", () => {
  // The bug this fixes: some legend rows showed the traversal command, some
  // didn't. Now every transition has a non-empty command.
  for (const row of TRANSITION_LEGEND) {
    assert.ok(row.command && row.command.length > 0, `missing command for ${row.mode}`);
    assert.ok(row.label && row.label.length > 0, `missing label for ${row.mode}`);
  }
});

test("requiredTransition returns null when a snapshot is missing", () => {
  assert.equal(requiredTransition(null, { Quantum: "Q1" }), null);
  assert.equal(requiredTransition({ Quantum: "Q0" }, null), null);
});

test("requiredTransition returns null when the node is in the same reality", () => {
  const sess = { Universe: "Origin", HubbleVolume: "Local", Quantum: "Q0", Mathematics: "Classical", Simulation: 0, Consensus: 0, Observer: "Human" };
  // Same reality, different physical place — reachable by ordinary travel.
  const node = { ...sess, Location: "park" };
  assert.equal(requiredTransition(sess, node), null);
});

test("requiredTransition names the transition and command for the differing axis", () => {
  const sess = { Quantum: "Q0", Observer: "Human", Simulation: 0 };
  assert.equal(requiredTransition(sess, { Quantum: "Q1" }).command, "shift");
  assert.equal(requiredTransition(sess, { Observer: "Bat" }).command, "observe Bat");
  assert.equal(requiredTransition(sess, { Simulation: 1 }).mode, "simulation");
});

test("requiredTransition names the back command when the node is nearer base", () => {
  const sess = { Quantum: "Q2", Consensus: 1, Simulation: 2, HubbleVolume: "H1", Universe: "U1", Mathematics: "M1" };
  assert.equal(requiredTransition({ Quantum: "Q2" }, { Quantum: "Q0" }).command, "shift back ×2");
  assert.equal(requiredTransition({ Quantum: "Q2" }, { Quantum: "Q1" }).command, "shift back");
  assert.equal(requiredTransition({ Consensus: 1 }, { Consensus: 0 }).command, "align");
  assert.equal(requiredTransition({ Simulation: 2 }, { Simulation: 1 }).command, "simulate back");
  assert.equal(requiredTransition({ HubbleVolume: "H1" }, { HubbleVolume: "Local" }).command, "hubble back");
  assert.equal(requiredTransition({ Universe: "U1" }, { Universe: "Origin" }).command, "universe back");
  assert.equal(requiredTransition({ Mathematics: "M1" }, { Mathematics: "Classical" }).command, "mathematical back");
  assert.equal(requiredTransition(sess, { ...sess, Quantum: "Q3" }).command, "shift");
  assert.equal(requiredTransition({ Quantum: "Q0" }, { Quantum: "Q3" }).command, "shift ×3");
});

test("requiredTransition skips axes the node does not carry", () => {
  // A NodeSnapshot has no Time field, so a Time-only session difference must
  // not register as a required transition.
  const sess = { Quantum: "Q0", Time: "t5" };
  assert.equal(requiredTransition(sess, { Quantum: "Q0" }), null);
});

test("requiredTransition prefers the most-exotic axis when several differ", () => {
  const sess = { Universe: "Origin", Quantum: "Q0" };
  const node = { Universe: "Alt", Quantum: "Q1" };
  assert.equal(requiredTransition(sess, node).mode, "universe");
});

test("isPhysical: the travel-command modes are physical, transitions are not", () => {
  // Mirrors universe.TravelModeVO.IsPhysical() — the solid-blue travel modes.
  for (const mode of ["walk", "cycle", "drive", "rail", "flight", "orbit", "warp"]) {
    assert.equal(isPhysical(mode), true, `${mode} should be physical`);
    assert.ok(PHYSICAL_MODES.has(mode), `${mode} should be in PHYSICAL_MODES`);
  }
  for (const mode of ["quantum", "hubble", "universe", "observer", "time", undefined, "nonsense"]) {
    assert.equal(isPhysical(mode), false, `${String(mode)} should not be physical`);
  }
});

test("physicalRoute: returns null for missing or identical endpoints", () => {
  const edges = [{ From: "home", To: "park", Mode: "walk", Cost: 1, Distance: 1 }];
  assert.equal(physicalRoute(null, "park", edges), null);
  assert.equal(physicalRoute("home", null, edges), null);
  assert.equal(physicalRoute("home", "home", edges), null);
});

test("physicalRoute: finds a multi-hop physical path and preserves order", () => {
  const edges = [
    { From: "home", To: "station", Mode: "walk", Cost: 1, Distance: 1.6 },
    { From: "station", To: "city", Mode: "rail", Cost: 3, Distance: 3.0 },
  ];
  const path = physicalRoute("home", "city", edges);
  assert.equal(path.length, 2);
  assert.deepEqual(path.map((e) => e.To), ["station", "city"]);
});

test("physicalRoute: follows only physical edges, never a reality transition", () => {
  // branch is reachable only across a quantum hop, so there is no physical route.
  const edges = [
    { From: "home", To: "branch", Mode: "quantum", Cost: 20, Distance: 0 },
    { From: "branch", To: "far", Mode: "walk", Cost: 1, Distance: 1 },
  ];
  assert.equal(physicalRoute("home", "far", edges), null);
});

test("physicalRoute: prefers the fewest-hops route, mirroring the BFS pathfinder", () => {
  // A direct drive and a two-hop walk both reach city; BFS returns the shorter.
  const edges = [
    { From: "home", To: "mid", Mode: "walk", Cost: 1, Distance: 1 },
    { From: "mid", To: "city", Mode: "walk", Cost: 1, Distance: 1 },
    { From: "home", To: "city", Mode: "drive", Cost: 5, Distance: 8 },
  ];
  const path = physicalRoute("home", "city", edges);
  assert.equal(path.length, 1);
  assert.equal(path[0].Mode, "drive");
});

test("physicalRoute: returns null when there is no route at all", () => {
  const edges = [{ From: "home", To: "park", Mode: "walk", Cost: 1, Distance: 1 }];
  assert.equal(physicalRoute("home", "island", edges), null);
});

test("routeTotals: sums cost and distance and counts hops", () => {
  const path = [
    { From: "home", To: "station", Mode: "walk", Cost: 1, Distance: 1.6 },
    { From: "station", To: "city", Mode: "rail", Cost: 3, Distance: 3.0 },
  ];
  const totals = routeTotals(path);
  assert.equal(totals.steps, 2);
  assert.equal(totals.cost, 4);
  assert.ok(Math.abs(totals.distance - 4.6) < 1e-9);
});

test("routeTotals: a null or empty path totals to zero", () => {
  assert.deepEqual(routeTotals(null), { steps: 0, cost: 0, distance: 0 });
  assert.deepEqual(routeTotals([]), { steps: 0, cost: 0, distance: 0 });
});

test("colorFor: reachable nodes are blue", () => {
  assert.equal(colorFor({ reachable: true, Quantum: "Q9" }, { Quantum: "Q0" }), NODE_REACHABLE);
});

test("colorFor: pink only when the quantum branch alone stands in the way", () => {
  const sess = { Universe: "Origin", Quantum: "Q2", Observer: "Human" };
  assert.equal(colorFor({ reachable: false, Universe: "Origin", Quantum: "Q0" }, sess), NODE_QUANTUM, "base branch seen from Q2 is pink");
  assert.equal(colorFor({ reachable: false, Universe: "Origin", Quantum: "Q3" }, sess), NODE_QUANTUM);
  assert.equal(colorFor({ reachable: false, Universe: "U1", Quantum: "Q2" }, sess), NODE_UNREACHABLE, "your branch but another universe is grey");
  assert.equal(colorFor({ reachable: false, Universe: "U1", Quantum: "Q0" }, sess), NODE_UNREACHABLE, "a universe away too");
});

test("colorFor: reads the axes from node.info when present, grey without a session", () => {
  const n = { reachable: false, info: { Quantum: "Q1" } };
  assert.equal(colorFor(n, { Quantum: "Q0" }), NODE_QUANTUM);
  assert.equal(colorFor(n, null), NODE_UNREACHABLE);
  assert.equal(colorFor({ reachable: false }, { Quantum: "Q0" }), NODE_UNREACHABLE);
});

test("layerZ: base reality (depth 0) sits on the z=0 plane", () => {
  assert.equal(layerZ(0), 0);
});

test("layerZ: each depth is one LAYER_GAP deeper than the last", () => {
  assert.equal(layerZ(1), LAYER_GAP);
  assert.equal(layerZ(3), 3 * LAYER_GAP);
  assert.equal(layerZ(2) - layerZ(1), LAYER_GAP);
});

test("layerZ: missing or non-finite depth falls back to base reality", () => {
  assert.equal(layerZ(undefined), 0);
  assert.equal(layerZ(null), 0);
  assert.equal(layerZ(NaN), 0);
  assert.equal(layerZ("nonsense"), 0);
});

test("edgeRestLength: physical modes rest short so a reality's locations cluster", () => {
  assert.equal(edgeRestLength("walk"), REST_PHYSICAL);
  assert.equal(edgeRestLength("flight"), REST_PHYSICAL);
});

test("edgeRestLength: reality transitions rest longer, pushing child sub-graphs out", () => {
  assert.equal(edgeRestLength("quantum"), REST_TRANSITION);
  assert.equal(edgeRestLength("hubble"), REST_TRANSITION);
  assert.ok(REST_TRANSITION > REST_PHYSICAL);
});

test("edgeRestLength: unknown modes fall on the transition side", () => {
  assert.equal(edgeRestLength("nonsense"), REST_TRANSITION);
  assert.equal(edgeRestLength(undefined), REST_TRANSITION);
});

test("edgeWeight: cost at/under the floor sits at the thin, faint end", () => {
  const floor = edgeWeight(EDGE_COST_MIN);
  assert.ok(Math.abs(floor.width - EDGE_WIDTH_MIN) < 1e-9);
  assert.ok(Math.abs(floor.alpha - EDGE_ALPHA_MIN) < 1e-9);
  // 0, undefined, and sub-floor costs all clamp to the same thin, faint end.
  assert.deepEqual(edgeWeight(0), floor);
  assert.deepEqual(edgeWeight(undefined), floor);
  assert.deepEqual(edgeWeight(-100), floor);
});

test("edgeWeight: cost at/over the cap saturates at the thick, opaque end", () => {
  const cap = edgeWeight(EDGE_COST_MAX);
  assert.ok(Math.abs(cap.width - EDGE_WIDTH_MAX) < 1e-9);
  assert.ok(Math.abs(cap.alpha - EDGE_ALPHA_MAX) < 1e-9);
  // A runaway cost past the cap can't blow the map out — it stays clamped.
  assert.deepEqual(edgeWeight(EDGE_COST_MAX * 1000), cap);
});

test("edgeWeight: width and alpha rise monotonically with cost", () => {
  const cheap = edgeWeight(2);       // an observe shift
  const mid = edgeWeight(500);
  const dear = edgeWeight(50000);    // a mathematical shift
  assert.ok(cheap.width < mid.width && mid.width < dear.width);
  assert.ok(cheap.alpha < mid.alpha && mid.alpha < dear.alpha);
});

test("spawnHalo: is null before it starts and once it has run its course", () => {
  assert.equal(spawnHalo(-1), null);
  assert.equal(spawnHalo(SPAWN_HALO_MS), null);
  assert.equal(spawnHalo(SPAWN_HALO_MS + 100), null);
});

test("spawnHalo: starts at its peak alpha and fades to zero as it grows", () => {
  const start = spawnHalo(0);
  const mid = spawnHalo(SPAWN_HALO_MS / 2);
  assert.equal(start.alpha, SPAWN_HALO_ALPHA);
  assert.ok(start.alpha > mid.alpha, "alpha must fade over time");
  assert.ok(mid.grow > start.grow, "sphere must swell over time");
});

test("spawnHalo: honours an explicit duration", () => {
  assert.equal(spawnHalo(500, 1000).t, 0.5);
  assert.equal(spawnHalo(1000, 1000), null);
});


const approx = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);
// A camera looking straight down onto the x/y plane at the origin.
const topDown = (over = {}) => ({ target: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, dist: 900, ...over });

test("depthAlpha: the nearest node is fully opaque, the farthest is floored", () => {
  approx(depthAlpha(-80, -80, 80), 1);
  approx(depthAlpha(80, -80, 80), MIN_DEPTH_ALPHA);
});

test("depthAlpha: the midpoint fades halfway toward the floor", () => {
  approx(depthAlpha(0, -80, 80), 1 - 0.5 * (1 - MIN_DEPTH_ALPHA));
});

test("depthAlpha: a flat set (no depth spread) stays fully opaque", () => {
  approx(depthAlpha(42, 42, 42), 1);
});

test("depthAlpha: a distant node is dimmer than a near one across the same range", () => {
  const near = project({ x: 0, y: 0, z: -80 }, topDown(), 800, 600);
  const far = project({ x: 0, y: 0, z: 80 }, topDown(), 800, 600);
  const lo = Math.min(near.depth, far.depth), hi = Math.max(near.depth, far.depth);
  assert.ok(depthAlpha(far.depth, lo, hi) < depthAlpha(near.depth, lo, hi));
});

test("abbreviateLabel: names within the limit are returned unchanged", () => {
  assert.equal(abbreviateLabel("Local"), "Local");
  const exact = "x".repeat(LABEL_MAX);
  assert.equal(abbreviateLabel(exact), exact);
});

test("abbreviateLabel: long names are cut to the limit with a trailing ellipsis", () => {
  const long = "SupermassiveBlackHole";
  const out = abbreviateLabel(long);
  assert.equal(out.length, LABEL_MAX);
  assert.ok(out.endsWith("\u2026"));
  assert.equal(out, long.slice(0, LABEL_MAX - 1) + "\u2026");
});

test("abbreviateLabel: honours an explicit max", () => {
  assert.equal(abbreviateLabel("HelloWorld", 5), "Hell\u2026");
});

test("abbreviateLabel: non-string input yields an empty string", () => {
  assert.equal(abbreviateLabel(undefined), "");
  assert.equal(abbreviateLabel(null), "");
});

test("escapeHtml: leaves ordinary text untouched", () => {
  assert.equal(escapeHtml("Bat"), "Bat");
  assert.equal(escapeHtml("Hubble volume H2-2"), "Hubble volume H2-2");
});

test("escapeHtml: neutralises markup so values can't inject HTML", () => {
  assert.equal(
    escapeHtml('<img src=x onerror="alert(1)">'),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;",
  );
  assert.equal(escapeHtml("a & b"), "a &amp; b");
  assert.equal(escapeHtml("it's"), "it&#39;s");
});

test("escapeHtml: coerces non-string input to a string", () => {
  assert.equal(escapeHtml(42), "42");
  assert.equal(escapeHtml(0), "0");
});

test("hashString is deterministic and non-negative", () => {
  assert.equal(hashString("Park"), hashString("Park"));
  assert.notEqual(hashString("Park"), hashString("Station"));
  assert.ok(hashString("anything") >= 0);
});

test("axisLevel: base value and empty resolve to zero", () => {
  assert.equal(axisLevel("Local", DEFAULTS.HubbleVolume), 0);
  assert.equal(axisLevel("Q0", DEFAULTS.Quantum), 0);
  assert.equal(axisLevel("", DEFAULTS.Universe), 0);
  assert.equal(axisLevel(undefined, DEFAULTS.Observer), 0);
  assert.equal(axisLevel(0, 0), 0);
});

test("axisLevel: numbers and trailing-number labels read as their level", () => {
  assert.equal(axisLevel("H1", DEFAULTS.HubbleVolume), 1);
  assert.equal(axisLevel("Q3", DEFAULTS.Quantum), 3);
  assert.equal(axisLevel(2, 0), 2); // simulation / consensus ints
});

test("axisLevel: arbitrary labels get a small stable non-zero offset", () => {
  const a = axisLevel("Dream", DEFAULTS.Universe);
  assert.equal(a, axisLevel("Dream", DEFAULTS.Universe));
  assert.ok(a >= 1 && a <= 3);
});

test("realityCenter: base reality sits at the origin", () => {
  const c = realityCenter({ HubbleVolume: "Local", Quantum: "Q0", Universe: "Origin", Mathematics: "Classical", Simulation: 0, Consensus: 0, Observer: "Human" });
  assert.equal(c.x, 0);
  assert.equal(c.y, 0);
});

test("realityCenter: each axis fans out in its own fixed direction and scales with level", () => {
  const t1 = realityCenter({ HubbleVolume: "H1" });
  assert.deepEqual([t1.x, t1.y], [AXIS_DIR.hubble[0] * REALITY_SPREAD, AXIS_DIR.hubble[1] * REALITY_SPREAD]);
  // A quantum shift leans left, a Hubble-volume move leans right.
  const q1 = realityCenter({ Quantum: "Q1" });
  assert.ok(q1.x < 0 && t1.x > 0);
  // Two steps out sits twice as far as one.
  const t2 = realityCenter({ HubbleVolume: "H2" });
  assert.equal(t2.x, t1.x * 2);
});

test("every axis direction points downward, so a new reality never appears above its parent", () => {
  for (const axis in AXIS_DIR) {
    const [, dy] = AXIS_DIR[axis];
    assert.ok(dy > 0, `${axis} must fan downward (dy > 0), got ${dy}`);
  }
});

test("realityCenter: every single-axis reality sits below base reality", () => {
  const cases = [
    { HubbleVolume: "H1" },
    { Quantum: "Q1" },
    { Universe: "Elsewhere" },
    { Mathematics: "Intuitionist" },
    { Simulation: 1 },
    { Consensus: 1 },
    { Observer: "Cat" },
  ];
  for (const node of cases) {
    assert.ok(realityCenter(node).y > 0, `expected a downward centre for ${JSON.stringify(node)}`);
  }
});

test("layoutTarget: even a non-home place in a new reality lands below base reality", () => {
  // The physical ring can nudge a node upward within its reality, but the
  // downward reality offset must always win so nodes are created downward.
  for (const place of ["Park", "Station", "City Centre", "Museum", "Harbour"]) {
    assert.ok(layoutTarget({ Location: place, HubbleVolume: "H1" }).y > 0, `${place} should sit below base`);
    assert.ok(layoutTarget({ Location: place, Quantum: "Q1" }).y > 0, `${place} should sit below base`);
  }
});

test("layoutTarget: a reality's Home sits dead centre on its reality centre", () => {
  const node = { Location: "Home", Quantum: "Q1" };
  assert.deepEqual(layoutTarget(node), realityCenter(node));
});

test("layoutTarget: the same place lands at the same relative offset in every reality", () => {
  const base = layoutTarget({ Location: "Park" });
  const q1 = layoutTarget({ Location: "Park", Quantum: "Q1" });
  const q1Center = realityCenter({ Quantum: "Q1" });
  // The offset from each reality's centre is identical for the same place.
  assert.ok(Math.abs((base.x - 0) - (q1.x - q1Center.x)) < 1e-9);
  assert.ok(Math.abs((base.y - 0) - (q1.y - q1Center.y)) < 1e-9);
});

test("layoutTarget: non-home places sit exactly PHYS_RADIUS from their reality centre", () => {
  const node = { Location: "Station", HubbleVolume: "H1" };
  const c = realityCenter(node);
  const p = layoutTarget(node);
  const r = Math.hypot(p.x - c.x, p.y - c.y);
  assert.ok(Math.abs(r - PHYS_RADIUS) < 1e-9);
});

test("layoutTarget is deterministic for the same node", () => {
  const node = { Location: "City Centre", Quantum: "Q2", HubbleVolume: "H1" };
  assert.deepEqual(layoutTarget(node), layoutTarget(node));
});

test("chainIndices: splits a generated ID into its anchor and numeric chain", () => {
  // A base-reality chain and a branched chain both keep the seed slug as anchor
  // (hyphenated slugs included) and expose only the pure-digit chain segments;
  // reality-axis suffixes (q1/t1) are neither anchor nor chain.
  assert.deepEqual(chainIndices("well-1-2-3"), { anchor: "well", indices: ["1", "2", "3"] });
  assert.deepEqual(chainIndices("well-1-1-q1-h1"), { anchor: "well", indices: ["1", "1"] });
  assert.deepEqual(chainIndices("kirkstall-abbey-1"), { anchor: "kirkstall-abbey", indices: ["1"] });
});

test("chainIndices: a named seed place (no chain, or a reality suffix only) has no indices", () => {
  // Empty indices is what marks a node as a non-generated seed place; the anchor
  // is only consumed when indices are present, so only the indices are asserted.
  assert.deepEqual(chainIndices("kirkstall-abbey").indices, []);
  assert.deepEqual(chainIndices("kirkstall-abbey-c1").indices, []);
});

test("layoutTarget: a generated chain node descends one CHAIN_STEP per depth", () => {
  // A chain is laid out as a strictly-downward tree: each step down the chain
  // drops the node exactly one CHAIN_STEP further down the screen (world +y), so
  // depth d sits at y = centre + PHYS_RADIUS + d*CHAIN_STEP. Because y only ever
  // increases with depth, a child is always below its parent — new nodes are
  // created downward and never come back up.
  const c = realityCenter({ Quantum: "Q1", HubbleVolume: "H1" });
  let lastY = -Infinity;
  for (let d = 1; d <= 4; d++) {
    const id = "well-" + Array(d).fill("1").join("-") + "-q1-h1";
    const p = layoutTarget({ ID: id, Location: "Node", Quantum: "Q1", HubbleVolume: "H1" });
    assert.ok(Math.abs((p.y - c.y) - (PHYS_RADIUS + d * CHAIN_STEP)) < 1e-9, `depth ${d} y offset`);
    assert.ok(p.y > lastY, `depth ${d} sits strictly below depth ${d - 1}`);
    lastY = p.y;
  }
});

test("layoutTarget: a generated chain child never rises above its parent", () => {
  // The core "new nodes come back up" regression: walking any chain from its
  // shallowest node to its deepest, y must be monotonically non-decreasing, for
  // several distinct anchors and branch indices — no step ever moves upward.
  const chains = [
    ["well-1-q1", "well-1-1-q1", "well-1-1-1-q1", "well-1-1-1-1-q1"],
    ["snicket-2-h1", "snicket-2-1-h1", "snicket-2-1-3-h1"],
    ["ginnel-3-2-q2-h1", "ginnel-3-2-1-q2-h1"],
  ];
  for (const chain of chains) {
    let lastY = -Infinity;
    for (const id of chain) {
      const p = layoutTarget({ ID: id, Location: "Node", Quantum: "Q1", HubbleVolume: "H1" });
      assert.ok(p.y >= lastY - 1e-9, `${id} must not rise above its parent (y ${p.y} < ${lastY})`);
      lastY = p.y;
    }
  }
});

test("layoutTarget: sibling generated nodes separate horizontally instead of stacking", () => {
  // Same anchor and depth but a different final chain index must fan apart across
  // x (at the same y row), so a cluster's siblings are individually clickable
  // rather than collapsed onto one point.
  const base = { Quantum: "Q1", HubbleVolume: "H1", Location: "Node" };
  const a = layoutTarget({ ...base, ID: "well-1-1-q1-h1" });
  const b = layoutTarget({ ...base, ID: "well-1-2-q1-h1" });
  // Siblings share a depth, so they share a row.
  assert.ok(Math.abs(a.y - b.y) < 1e-9, "siblings sit on the same downward row");
  // Adjacent indices fan a full CHAIN_FAN apart — enough to hit-test each one.
  assert.ok(Math.abs(a.x - b.x) >= CHAIN_FAN - 1e-9, `siblings should fan apart, got ${Math.abs(a.x - b.x)}`);
});

test("layoutTarget: a generated chain node is deterministic", () => {
  const node = { ID: "well-1-2-1-q1-h1", Location: "Node", Quantum: "Q1", HubbleVolume: "H1" };
  assert.deepEqual(layoutTarget(node), layoutTarget(node));
});

test("realityShells: an empty set yields no shells", () => {
  assert.deepEqual(realityShells([]), []);
});

test("realityShells: base-only nodes nest one shell per level, outermost first", () => {
  // All base (Classical/Origin/Local), so the three levels share the same member
  // cloud: one math shell (Level IV), one universe shell (Level II) and one
  // Hubble-volume shell (Level I). They arrive outermost-first (math, universe,
  // Hubble volume) so the caller paints big faint shells behind the nested ones.
  const shells = realityShells([
    { ID: "a", Location: "Alpha" },
    { ID: "b", Location: "Beta" },
    { ID: "c", Location: "Gamma" },
  ]);
  assert.deepEqual(shells.map((s) => s.kind), ["math", "universe", "hubble"]);
  for (const s of shells) assert.equal(s.count, 3);
});

test("realityShells: a nested shell's radius sits inside its parent's", () => {
  // One member cloud shared across all three levels, so the levels share a centroid
  // and raw radius. Each parent is then grown to enclose its child by SHELL_GAP
  // (encloseChildren), so math ⊃ universe ⊃ Hubble volume holds by exactly one gap each.
  const [math, universe, hubble] = realityShells([
    { ID: "a", Location: "Alpha" },
    { ID: "b", Location: "Beta" },
  ]);
  assert.ok(math.radius > universe.radius, "math shell encloses the universe shell");
  assert.ok(universe.radius > hubble.radius, "universe shell encloses the Hubble-volume shell");
  assert.ok(Math.abs((math.radius - universe.radius) - SHELL_GAP) < 1e-9);
  assert.ok(Math.abs((universe.radius - hubble.radius) - SHELL_GAP) < 1e-9);
});

test("realityShells: a shell's centre is the centroid of its members' homes", () => {
  const nodes = [{ ID: "a", Location: "Alpha" }, { ID: "b", Location: "Beta" }];
  const homes = nodes.map((n) => layoutTarget(n));
  const cx = (homes[0].x + homes[1].x) / 2;
  const cy = (homes[0].y + homes[1].y) / 2;
  const math = realityShells(nodes).find((s) => s.kind === "math");
  assert.ok(Math.abs(math.cx - cx) < 1e-9);
  assert.ok(Math.abs(math.cy - cy) < 1e-9);
});

test("realityShells: two universes under one structure share a math shell but split the universe shell", () => {
  // Both nodes keep Classical maths, so there is a single math shell enclosing
  // both; they differ by Universe, so each gets its own universe shell (and its
  // own Hubble-volume shell, since a Hubble volume is nested inside a universe).
  const shells = realityShells([
    { ID: "a", Location: "Home" },
    { ID: "b", Location: "Home", Universe: "U1" },
  ]);
  const math = shells.filter((s) => s.kind === "math");
  const universe = shells.filter((s) => s.kind === "universe");
  const hubble = shells.filter((s) => s.kind === "hubble");
  assert.equal(math.length, 1);
  assert.equal(math[0].count, 2);
  assert.equal(universe.length, 2);
  assert.equal(hubble.length, 2);
});

test("realityShells: a quantum branch adds no shell of its own", () => {
  // The quantum axis (Tegmark Level III) is deliberately not a shell level, so
  // two nodes differing only by Quantum still share one shell at every level —
  // exactly three shells, each enclosing both nodes.
  const shells = realityShells([
    { ID: "a", Location: "Home" },
    { ID: "b", Location: "Home", Quantum: "Q1" },
  ]);
  assert.deepEqual(shells.map((s) => s.kind), ["math", "universe", "hubble"]);
  for (const s of shells) assert.equal(s.count, 2);
});

test("realityShells: a distinct mathematical structure gets its own math shell", () => {
  const shells = realityShells([
    { ID: "a", Location: "Home" },
    { ID: "b", Location: "Home", Mathematics: "M1" },
  ]);
  const math = shells.filter((s) => s.kind === "math");
  assert.equal(math.length, 2);
  assert.deepEqual(math.map((s) => s.count).sort(), [1, 1]);
});

test("realityShells is deterministic for the same nodes", () => {
  const nodes = [
    { ID: "a", Location: "Alpha", Universe: "U1", HubbleVolume: "H1" },
    { ID: "b", Location: "Beta", Quantum: "Q2" },
  ];
  assert.deepEqual(realityShells(nodes), realityShells(nodes));
});

test("realityShells: grows a shell to enclose the live positions it is given", () => {
  // With a posOf that reports a node far from its layout home, the shell stretches
  // to wrap that live position (plus padding) rather than the static home — so a
  // shell grows to contain generated nodes wherever the layout settles them.
  const nodes = [{ ID: "a", Location: "Home" }, { ID: "b", Location: "Home" }];
  const live = { a: { x: 0, y: 0, z: 0 }, b: { x: 400, y: 0, z: 0 } };
  const math = realityShells(nodes, (n) => live[n.ID]).find((s) => s.kind === "math");
  // Centre is the midpoint (200,0); the far member sits 200 out, plus SHELL_PAD.
  // These base-only nodes also share a nested universe and Hubble-volume shell at the
  // same centroid, so the math shell is grown two SHELL_GAP steps to enclose them.
  assert.ok(Math.abs(math.cx - 200) < 1e-9);
  assert.ok(Math.abs(math.radius - (200 + SHELL_PAD + 2 * SHELL_GAP)) < 1e-9);
});

test("realityShells: an outlying universe stays inside its structure shell", () => {
  // Two universes under one structure, one far from the structure centroid. The
  // math shell is grown (encloseChildren) so it fully contains the distant universe
  // shell — nesting holds by construction, not by the clusters happening to align.
  const nodes = [{ ID: "a", Location: "Home" }, { ID: "b", Location: "Home", Universe: "U1" }];
  const live = { a: { x: 0, y: 0, z: 0 }, b: { x: 900, y: 0, z: 0 } };
  const shells = realityShells(nodes, (n) => live[n.ID]);
  const math = shells.find((s) => s.kind === "math");
  for (const u of shells.filter((s) => s.kind === "universe")) {
    const reach = Math.hypot(u.cx - math.cx, u.cy - math.cy) + u.radius;
    assert.ok(reach <= math.radius + 1e-9, "universe shell is fully inside the math shell");
  }
});

// ── Shell containment / nesting invariants ───────────────────────────────────
// The map's central promise is that no node ever renders outside its shell and no
// shell escapes its parent. render.js secures this by computing the shells from the
// nodes' already-projected screen positions (drawRealityShells passes a screen-
// space resolver into realityShells), so the ring is measured from exactly where
// the dots land. These tests exercise that contract directly: they hand
// realityShells arbitrary positions (standing in for force-settled / projected
// coordinates) and assert both invariants hold whatever those positions are.

// keyOf mirrors shellAxisValue in logic.js: an empty/missing axis groups with its
// base value, everything else by its own string.
function keyOf(value, base) {
  return value === undefined || value === null || value === "" ? String(base) : String(value);
}

// nodeShells finds the three shells a node belongs to (its math / universe /
// Hubble volume), matched by the same axis keys realityShells groups on.
function nodeShells(shells, n) {
  const m = keyOf(n.Mathematics, DEFAULTS.Mathematics);
  const u = keyOf(n.Universe, DEFAULTS.Universe);
  const t = keyOf(n.HubbleVolume, DEFAULTS.HubbleVolume);
  return {
    math: shells.find((s) => s.kind === "math" && s.math === m),
    universe: shells.find((s) => s.kind === "universe" && s.math === m && s.universe === u),
    hubble: shells.find((s) => s.kind === "hubble" && s.math === m && s.universe === u && s.hubble === t),
  };
}

// A spread of nodes across several structures, universes and Hubble volumes (plus a
// quantum branch that adds no shell), used by the containment/nesting tests.
const SHELL_NODES = [
  { ID: "n0", Location: "Home" },
  { ID: "n1", Location: "Home", Universe: "U1" },
  { ID: "n2", Location: "Home", Universe: "U1", HubbleVolume: "H1" },
  { ID: "n3", Location: "Home", Mathematics: "M1" },
  { ID: "n4", Location: "Home", Mathematics: "M1", Universe: "U2", HubbleVolume: "H2" },
  { ID: "n5", Location: "Home", Quantum: "Q1" },
];

// scatter maps an index to a deterministic, widely-spread position, standing in
// for wherever the force layout / projection happens to settle a node.
function scatter(i) {
  const a = (i * 2654435761) % 4096;
  const b = (i * 40503 + 977) % 4096;
  return { x: (a - 2048) * 0.5, y: (b - 2048) * 0.5, z: (i % 7) * 25 - 75 };
}

test("realityShells: every node sits inside each of its shells, wherever it is placed", () => {
  const pos = new Map(SHELL_NODES.map((n, i) => [n.ID, scatter(i)]));
  const shells = realityShells(SHELL_NODES, (n) => pos.get(n.ID));
  for (const n of SHELL_NODES) {
    const p = pos.get(n.ID);
    const own = nodeShells(shells, n);
    for (const kind of ["math", "universe", "hubble"]) {
      const s = own[kind];
      assert.ok(s, `node ${n.ID} has a ${kind} shell`);
      const d = Math.hypot(p.x - s.cx, p.y - s.cy);
      assert.ok(d <= s.radius + 1e-9, `node ${n.ID} is inside its ${kind} shell (d=${d}, r=${s.radius})`);
    }
  }
});

test("realityShells: every child shell is fully enclosed by its parent, wherever nodes are placed", () => {
  const pos = new Map(SHELL_NODES.map((n, i) => [n.ID, scatter(i)]));
  const shells = realityShells(SHELL_NODES, (n) => pos.get(n.ID));
  const maths = shells.filter((s) => s.kind === "math");
  const universes = shells.filter((s) => s.kind === "universe");
  for (const u of universes) {
    const parent = maths.find((s) => s.math === u.math);
    assert.ok(parent, `universe shell ${u.math}/${u.universe} has a math parent`);
    const reach = Math.hypot(u.cx - parent.cx, u.cy - parent.cy) + u.radius;
    assert.ok(reach <= parent.radius + 1e-9, "universe shell is inside its math shell");
  }
  for (const t of shells.filter((s) => s.kind === "hubble")) {
    const parent = universes.find((s) => s.math === t.math && s.universe === t.universe);
    assert.ok(parent, `Hubble-volume shell ${t.math}/${t.universe}/${t.hubble} has a universe parent`);
    const reach = Math.hypot(t.cx - parent.cx, t.cy - parent.cy) + t.radius;
    assert.ok(reach <= parent.radius + 1e-9, "Hubble-volume shell is inside its universe shell");
  }
});

// Canvas size for the shell outline tests.
const SW = 800, SH = 600;

// pointInPolygon is the even-odd test, for checking a point lies inside an outline.
function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

test("realityShells: spheres are measured in 3D, so depth spread grows the radius", () => {
  const nodes = [{ ID: "a", Location: "Home" }, { ID: "b", Location: "Home" }];
  const live = { a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 0, z: 300 } };
  const hubble = realityShells(nodes, (n) => live[n.ID]).find((s) => s.kind === "hubble");
  approx(hubble.cz, 150);
  approx(hubble.radius, 150 + SHELL_PAD);
});

test("shellSilhouette: every node inside a sphere projects inside its outline, at any angle", () => {
  const world = new Map([
    ["a", { x: 0, y: 0, z: 0 }],
    ["b", { x: 40, y: 20, z: 160 }],
    ["c", { x: 300, y: 10, z: -120 }],
    ["d", { x: 330, y: 60, z: 240 }],
  ]);
  const nodes = [
    { ID: "a", Location: "Home" },
    { ID: "b", Location: "Home" },
    { ID: "c", Location: "Home", Universe: "U1" },
    { ID: "d", Location: "Home", Universe: "U1" },
  ];
  const shells = realityShells(nodes, (n) => world.get(n.ID));
  for (const [yaw, pitch, dist] of [[0, -1.42, 1400], [1.1, -0.6, 900], [-2.3, 0, 1200], [0.4, -1.0, 700]]) {
    const cam = { target: { x: 150, y: 30, z: 60 }, yaw, pitch, dist };
    for (const n of nodes) {
      const p = project(world.get(n.ID), cam, SW, SH);
      for (const [kind, s] of Object.entries(nodeShells(shells, n))) {
        const sil = shellSilhouette({ x: s.cx, y: s.cy, z: s.cz }, s.radius, cam, SW, SH);
        assert.ok(sil, `${kind} sphere has an outline`);
        assert.ok(pointInPolygon(p, sil.points), `node ${n.ID} inside its ${kind} outline at yaw ${yaw}`);
      }
    }
  }
});

test("shellSilhouette: a sphere seen head-on outlines a circle of the expected size", () => {
  const cam = { target: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, dist: 1000 };
  const sil = shellSilhouette({ x: 0, y: 0, z: 0 }, 100, cam, SW, SH);
  approx(sil.cx, SW / 2);
  approx(sil.cy, SH / 2);
  // Angular radius asin(r/d) projected through the focal length.
  const expected = focalLength(SH) * Math.tan(Math.asin(100 / 1000));
  for (const p of sil.points) approx(Math.hypot(p.x - sil.cx, p.y - sil.cy), expected, 1e-6);
});

test("shellSilhouette: no outline when the camera is inside the sphere or it is behind", () => {
  const cam = { target: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, dist: 50 };
  assert.equal(shellSilhouette({ x: 0, y: 0, z: 0 }, 100, cam, SW, SH), null);
  assert.equal(shellSilhouette({ x: 0, y: 0, z: -400 }, 20, cam, SW, SH), null);
});

test("rimPoint: picks the outline point furthest in the requested direction", () => {
  const cam = { target: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, dist: 1000 };
  const sil = shellSilhouette({ x: 0, y: 0, z: 0 }, 100, cam, SW, SH);
  const top = rimPoint(sil, -Math.PI / 2);
  approx(top.x, sil.cx, 1e-6);
  assert.ok(top.y < sil.cy - sil.radius * 0.99);
});

test("labelsOverlap: touching or apart boxes are clear, intersecting ones overlap", () => {
  const a = { x: 0, y: 0, w: 10, h: 10 };
  assert.ok(labelsOverlap(a, { x: 5, y: 5, w: 10, h: 10 }));
  assert.ok(!labelsOverlap(a, { x: 10, y: 0, w: 10, h: 10 }));
  assert.ok(!labelsOverlap(a, { x: 0, y: 20, w: 10, h: 10 }));
});

test("shellKeys: match the keys realityShells gives each shell", () => {
  const n = { ID: "x", Location: "Home", Mathematics: "M1", Universe: "U2" };
  const keys = shellKeys(n);
  const shells = realityShells([n]);
  for (const s of shells) assert.equal(s.key, keys[s.kind]);
  assert.equal(shells.find((s) => s.kind === "universe").parentKey, keys.math);
  assert.equal(shells.find((s) => s.kind === "hubble").parentKey, keys.universe);
  assert.equal(shells.find((s) => s.kind === "math").parentKey, "");
});

// A map like a real session: base reality, a universe shift, a Hubble-volume move, then a new
// structure explored a little — enough for sibling spheres to collide.
const PLACES = ["Home", "Station", "Park", "Well", "City Centre"];
function realityNodes(axes, depth, suffix) {
  return PLACES.map((p) => ({ ID: `${p.toLowerCase().replace(/ /g, "-")}${suffix}`, Location: p, Depth: depth, ...axes }));
}
const SESSION = [
  ...realityNodes({}, 0, ""),
  ...realityNodes({ Universe: "U1" }, 1, "-u1"),
  ...realityNodes({ Universe: "U1", HubbleVolume: "H1" }, 2, "-u1-h1"),
  ...realityNodes({ Mathematics: "M1", Universe: "U1", HubbleVolume: "H1" }, 3, "-m1-u1-h1"),
  ...realityNodes({ Mathematics: "M1", Universe: "U2", HubbleVolume: "H1" }, 4, "-m1-u2-h1"),
  ...realityNodes({ Mathematics: "M1", Universe: "U2", HubbleVolume: "H1", Quantum: "Q1" }, 5, "-m1-u2-q1-h1"),
];
const offsetHomes = (offsets) => (n) => {
  const h = layoutTarget(n);
  return { x: h.x + shellOffsetX(shellKeys(n), offsets), y: h.y, z: layerZ(n.Depth) };
};

test("separateShells: sibling spheres that overlapped end up clear of one another", () => {
  const before = overlappingSiblings(realityShells(SESSION));
  assert.ok(before.length > 0, "the raw layout does overlap (else this test proves nothing)");
  const offsets = separateShells(SESSION);
  const after = overlappingSiblings(realityShells(SESSION, offsetHomes(offsets)), SHELL_SEPARATION - 1e-6);
  assert.equal(after.length, 0, "no sibling spheres overlap once separated");
});

test("separateShells: nesting still holds and nodes keep their depth layer", () => {
  const offsets = separateShells(SESSION);
  const shells = realityShells(SESSION, offsetHomes(offsets));
  const byKey = new Map(shells.map((s) => [s.key, s]));
  for (const s of shells) {
    if (!s.parentKey) continue;
    const p = byKey.get(s.parentKey);
    const reach = Math.hypot(s.cx - p.cx, s.cy - p.cy, s.cz - p.cz) + s.radius;
    assert.ok(reach <= p.radius + 1e-9, `${s.key} inside ${p.key}`);
  }
  for (const n of SESSION) approx(offsetHomes(offsets)(n).z, layerZ(n.Depth));
});

test("separateShells: is deterministic and leaves an already-clear layout alone", () => {
  assert.deepEqual([...separateShells(SESSION)], [...separateShells(SESSION)]);
  const offsets = separateShells(SESSION);
  const snapshot = [...offsets];
  separateShells(SESSION, offsets);
  assert.deepEqual([...offsets], snapshot, "a second pass has nothing left to move");
  assert.equal(separateShells(realityNodes({}, 0, "")).size, 0, "one reality needs no offsets");
});

test("realityShells: each shell is labelled with the reality version it denotes", () => {
  const shells = realityShells([
    { ID: "a", Location: "Home", Universe: "U1", HubbleVolume: "H1", Mathematics: "M1" },
  ]);
  const byKind = Object.fromEntries(shells.map((s) => [s.kind, s.label]));
  assert.equal(byKind.math, "M1");
  assert.equal(byKind.universe, "U1");
  assert.equal(byKind.hubble, "H1");
});

test("realityShells: a base shell's label falls back to the default reality name", () => {
  const shells = realityShells([{ ID: "a", Location: "Home" }]);
  const byKind = Object.fromEntries(shells.map((s) => [s.kind, s.label]));
  assert.equal(byKind.math, DEFAULTS.Mathematics);
  assert.equal(byKind.universe, DEFAULTS.Universe);
  assert.equal(byKind.hubble, DEFAULTS.HubbleVolume);
});

test("shellStyle: known kinds resolve, unknown falls back to math", () => {
  assert.equal(shellStyle("universe"), SHELL_STYLE.universe);
  assert.equal(shellStyle("hubble"), SHELL_STYLE.hubble);
  assert.equal(shellStyle("nope"), SHELL_STYLE.math);
});

test("shell colours match their reality transition's edge colour", () => {
  // A shell, the transition edges that cross it, and the legend all read the same
  // hue: SHELL_STYLE mirrors MODE_STYLE for math, universe and Hubble volume.
  assert.equal(SHELL_STYLE.math.rgb, modeStyle("math").rgb);
  assert.equal(SHELL_STYLE.universe.rgb, modeStyle("universe").rgb);
  assert.equal(SHELL_STYLE.hubble.rgb, modeStyle("hubble").rgb);
});

// ── Orbit camera ────────────────────────────────────────────────────────────

const W = 800, H = 600;
const approxPt = (p, q, eps = 1e-6) => {
  approx(p.x, q.x, eps);
  approx(p.y, q.y, eps);
  if ("z" in q) approx(p.z, q.z, eps);
};

test("project: the focus point lands at the canvas centre at depth dist", () => {
  const cam = topDown({ target: { x: 120, y: -40, z: 160 }, yaw: 0.7, pitch: -0.9, dist: 500 });
  const p = project(cam.target, cam, W, H);
  assert.ok(p.visible);
  approx(p.x, W / 2);
  approx(p.y, H / 2);
  approx(p.depth, 500);
  approx(p.k, focalLength(H) / 500);
});

test("project: top-down, x runs right and y runs down the screen", () => {
  const cam = topDown();
  const k = focalLength(H) / cam.dist;
  const right = project({ x: 10, y: 0, z: 0 }, cam, W, H);
  const down = project({ x: 0, y: 10, z: 0 }, cam, W, H);
  approx(right.x, W / 2 + 10 * k);
  approx(right.y, H / 2);
  approx(down.x, W / 2);
  approx(down.y, H / 2 + 10 * k);
});

test("project: top-down, base reality (lower z) is nearer than deeper realities", () => {
  const cam = topDown();
  const base = project({ x: 0, y: 0, z: 0 }, cam, W, H);
  const deep = project({ x: 0, y: 0, z: 160 }, cam, W, H);
  assert.ok(base.depth < deep.depth);
  assert.ok(base.k > deep.k, "nearer points draw larger");
});

test("project: in the Ladder view deeper realities sit lower on the screen", () => {
  const cam = topDown({ ...LADDER_VIEW });
  const base = project({ x: 0, y: 0, z: 0 }, cam, W, H);
  const deep = project({ x: 0, y: 0, z: 240 }, cam, W, H);
  assert.ok(deep.y > base.y + 100, "depth reads as a ladder running down the screen");
});

test("project: a point behind the camera is reported invisible, not mirrored", () => {
  const cam = topDown({ dist: 100 });
  const p = project({ x: 50, y: 50, z: -500 }, cam, W, H);
  assert.equal(p.visible, false);
  assert.ok(Number.isNaN(p.x) && Number.isNaN(p.y));
  assert.ok(p.depth < CAM_NEAR);
});

test("cameraAxes: the basis is orthonormal at any heading and tilt", () => {
  for (const [yaw, pitch] of [[0, 0], [0.7, -0.4], [-2.1, -1.4], [3, -0.01]]) {
    const { right, down, forward, ground } = cameraAxes({ yaw, pitch });
    const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
    for (const v of [right, down, forward, ground]) approx(dot(v, v), 1);
    approx(dot(right, down), 0);
    approx(dot(right, forward), 0);
    approx(dot(down, forward), 0);
    approx(ground.z, 0, 1e-12);
    approx(dot(ground, right), 0);
  }
});

test("toCamera: world → camera is a rigid motion (distances preserved)", () => {
  const cam = topDown({ target: { x: 3, y: 4, z: 5 }, yaw: 1.3, pitch: -0.8, dist: 250 });
  const a = { x: 10, y: -20, z: 30 }, b = { x: -40, y: 15, z: 90 };
  const ca = toCamera(a, cam), cb = toCamera(b, cam);
  approx(Math.hypot(ca.x - cb.x, ca.y - cb.y, ca.z - cb.z), Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
});

test("clipSegment: keeps a fully visible segment, drops a hidden one, trims a crossing one", () => {
  const a = { x: 0, y: 0, z: 10 }, b = { x: 10, y: 0, z: 20 };
  assert.deepEqual(clipSegment(a, b), [a, b]);
  assert.equal(clipSegment({ x: 0, y: 0, z: -5 }, { x: 1, y: 1, z: 0 }), null);
  const [p, q] = clipSegment({ x: 0, y: 0, z: -9 }, { x: 10, y: 0, z: 11 });
  approx(p.z, CAM_NEAR);
  approx(p.x, 5);
  assert.deepEqual(q, { x: 10, y: 0, z: 11 });
});

test("clampDist / clampPitch: keep the camera in range and survive junk input", () => {
  assert.equal(clampDist(1), CAM_MIN_DIST);
  assert.equal(clampDist(1e12), CAM_MAX_DIST);
  assert.equal(clampDist(1234), 1234);
  assert.equal(clampDist(NaN), CAM_MAX_DIST);
  assert.equal(clampPitch(1), CAM_PITCH_MAX);
  assert.equal(clampPitch(-3), CAM_PITCH_MIN);
  assert.equal(clampPitch(-0.5), -0.5);
  assert.equal(clampPitch(NaN), LADDER_VIEW.pitch);
});

test("panCamera: the content under the pointer follows it exactly, at any zoom", () => {
  for (const dist of [50, 900, 2e6]) {
    const cam = topDown({ target: { x: 7, y: -3, z: 40 }, yaw: 0.9, pitch: -1.1, dist });
    const grabbed = screenToFocusPlane(300, 250, cam, W, H);
    const moved = panCamera(cam, 37, -21, H);
    const p = project(grabbed, moved, W, H);
    approx(p.x, 337, 1e-6);
    approx(p.y, 229, 1e-6);
  }
});

test("panCamera: the same drag covers the same share of the screen at every zoom", () => {
  const near = panCamera(topDown({ dist: 100 }), 50, 0, H);
  const far = panCamera(topDown({ dist: 100000 }), 50, 0, H);
  approx(far.target.x / near.target.x, 1000, 1e-6);
  approx(near.target.x, -50 * worldPerPixel(topDown({ dist: 100 }), H));
});

test("zoomCamera: the world point under the cursor stays under the cursor", () => {
  const cam = topDown({ target: { x: 20, y: 10, z: 80 }, yaw: -0.5, pitch: -0.7, dist: 800 });
  const anchor = screenToFocusPlane(620, 140, cam, W, H);
  for (const f of [0.5, 0.9, 1.7]) {
    const z = zoomCamera(cam, f, 620, 140, W, H);
    approx(z.dist, 800 * f);
    const p = project(anchor, z, W, H);
    approx(p.x, 620, 1e-6);
    approx(p.y, 140, 1e-6);
  }
});

test("zoomCamera: zoom at the centre keeps the focus; clamped zoom doesn't drift", () => {
  const cam = topDown({ target: { x: 5, y: 6, z: 7 }, dist: CAM_MIN_DIST });
  const z = zoomCamera(cam, 0.5, W / 2, H / 2, W, H);
  approxPt(z.target, cam.target);
  const clamped = zoomCamera(cam, 0.5, 700, 100, W, H);
  assert.equal(clamped.dist, CAM_MIN_DIST);
  approxPt(clamped.target, cam.target);
});

test("zoomCamera: zoom-out reaches far enough to frame an enormous map", () => {
  let cam = topDown();
  for (let i = 0; i < 200; i++) cam = zoomCamera(cam, 1.25, W / 2, H / 2, W, H);
  assert.equal(cam.dist, CAM_MAX_DIST);
});

test("orbitCamera: turns the heading and clamps the tilt, leaving the focus alone", () => {
  const cam = topDown({ target: { x: 1, y: 2, z: 3 }, pitch: -0.5 });
  const o = orbitCamera(cam, 100, 0, 0.01);
  approx(o.yaw, 1);
  approx(o.pitch, -0.5);
  assert.deepEqual(o.target, cam.target);
  assert.equal(orbitCamera(cam, 0, 10000).pitch, CAM_PITCH_MAX);
  assert.equal(orbitCamera(cam, 0, -10000).pitch, CAM_PITCH_MIN);
});

test("orbitCamera: dragging right swings the near side of the map to the right", () => {
  const cam = topDown({ ...LADDER_VIEW });
  // In the Ladder view +y in the layout plane faces the camera.
  const front = { x: 0, y: 200, z: 0 };
  const before = project(front, cam, W, H);
  const after = project(front, orbitCamera(cam, 30, 0), W, H);
  assert.ok(after.x > before.x);
});

test("moveFocus: W heads up the screen, D heads right, R rises toward base reality", () => {
  for (const yaw of [0, 1, -2.5]) {
    const cam = topDown({ yaw, pitch: -0.6 });
    const fwd = moveFocus(cam, 1, 0, 0, 10);
    const centreOfOld = project(cam.target, fwd, W, H);
    assert.ok(centreOfOld.y > H / 2, "moving forward slides the old focus down the screen");
    approx(fwd.target.z, 0);
    const right = moveFocus(cam, 0, 1, 0, 10);
    assert.ok(project(cam.target, right, W, H).x < W / 2);
    const up = moveFocus(cam, 0, 0, 1, 10);
    approx(up.target.z, -10);
    approx(up.target.x, 0);
  }
});

test("frameSphere: an empty set has nothing to frame", () => {
  assert.equal(frameSphere([], W, H), null);
});

test("frameSphere: centres on the centroid and keeps every point on screen at any angle", () => {
  const pts = [
    { x: -400, y: 30, z: 0 }, { x: 900, y: -200, z: 80 }, { x: 100, y: 700, z: 400 },
    { x: 20, y: 40, z: 1600 }, { x: -50, y: -900, z: 240 },
  ];
  const fit = frameSphere(pts, W, H);
  approxPt(fit.target, { x: 114, y: -66, z: 464 });
  for (const [yaw, pitch] of [[0, 0], [0.8, -0.7], [2.4, -1.5], [-1.2, -0.2]]) {
    const cam = { target: fit.target, dist: fit.dist, yaw, pitch };
    for (const p of pts) {
      const s = project(p, cam, W, H);
      assert.ok(s.visible, "never behind the camera");
      assert.ok(s.x >= 0 && s.x <= W && s.y >= 0 && s.y <= H, `on screen at yaw ${yaw} pitch ${pitch}`);
    }
  }
});

test("frameSphere: a lone node frames at the minimum radius, a wider margin backs off", () => {
  const one = frameSphere([{ x: 5, y: 5, z: 0 }], W, H, FIT_GROUP_MARGIN, FIT_GROUP_MIN_RADIUS);
  const tight = frameSphere([{ x: 5, y: 5, z: 0 }, { x: 6, y: 5, z: 0 }], W, H, FIT_GROUP_MARGIN, FIT_GROUP_MIN_RADIUS);
  approx(one.dist, tight.dist);
  assert.ok(one.dist > CAM_MIN_DIST * 5, "a single node never dives all the way in");
  const pts = [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }];
  assert.ok(frameSphere(pts, W, H, FIT_GROUP_MARGIN).dist > frameSphere(pts, W, H, FIT_MARGIN).dist);
});

test("gridSpacing: a power of ten that keeps tens of cells across the view", () => {
  for (const d of [20, 900, 12345, 5e7]) {
    const s = gridSpacing(d);
    approx(Math.log10(s) % 1, 0, 1e-9);
    assert.ok(d / s >= 4 && d / s < 40, `dist ${d} → spacing ${s}`);
  }
});

test("angleLerp: takes the short way round", () => {
  approx(angleLerp(0.1, 2 * Math.PI - 0.1, 0.5), 0);
  approx(angleLerp(0, 1, 0.25), 0.25);
  approx(angleLerp(3, -3, 1), 3 + (2 * Math.PI - 6));
});

test("edgeIndicator: pins the marker to the border along the direction of travel", () => {
  const right = edgeIndicator(1000, 0, W, H, 20);
  approx(right.x, W - 20);
  approx(right.y, H / 2);
  approx(right.angle, 0);
  const corner = edgeIndicator(-10, -10, W, H, 20);
  approx(corner.y, 20);
  assert.ok(corner.x > 20, "a diagonal hits the nearer (top) border first on a wide canvas");
  assert.equal(edgeIndicator(0, 0, W, H), null);
});

test("searchNodes: exact beats prefix beats word-prefix beats substring", () => {
  const nodes = [
    { id: "station@Q1", name: "Station (Q1)" },
    { id: "park", name: "City Park" },
    { id: "parking", name: "Parking" },
    { id: "spark", name: "Spark" },
    { id: "park2", name: "Park" },
  ];
  // "Park" and the ID "park" are both exact; the shorter name wins the tie.
  assert.deepEqual(searchNodes(nodes, "park").map((n) => n.id), ["park2", "park", "parking", "spark"]);
  assert.deepEqual(searchNodes(nodes, "q1").map((n) => n.id), ["station@Q1"]);
  assert.deepEqual(searchNodes(nodes, "STAT").map((n) => n.id), ["station@Q1"]);
  assert.deepEqual(searchNodes(nodes, "   "), []);
  assert.equal(searchNodes(nodes, "a", 2).length, 2);
});

test("journeyStep: one hop of the required transition, then travel", () => {
  const sess = { Location: "home", Mathematics: "Classical", Universe: "Origin", HubbleVolume: "Local", Quantum: "Q0", Simulation: 0, Consensus: 0, Observer: "Human" };
  const q2 = { id: "home-q2", reachable: false, Mathematics: "Classical", Universe: "Origin", HubbleVolume: "Local", Quantum: "Q2", Simulation: 0, Consensus: 0, Observer: "Human" };
  assert.deepEqual(journeyStep(sess, q2), { command: "shift", mode: "quantum" });
  assert.deepEqual(journeyStep({ ...sess, Quantum: "Q3" }, q2), { command: "shift back", mode: "quantum" });
  assert.deepEqual(journeyStep({ ...sess, Quantum: "Q2" }, { ...q2, reachable: true }), { command: "travel home-q2", mode: "travel" });
  assert.equal(journeyStep({ ...sess, Quantum: "Q2" }, q2), null, "same reality but no route");
  assert.equal(journeyStep({ ...sess, Location: "home-q2" }, q2), null, "already there");
  assert.deepEqual(journeyStep(sess, { ...q2, Quantum: "Q0", Consensus: 0, Observer: "Bat" }), { command: "observe Bat", mode: "observer" });
});

test("forwardMoves: one ghost per transition, one level out and one layer down", () => {
  const cur = { ID: "home", Location: "Home", Mathematics: "Classical", Universe: "U1", HubbleVolume: "Local", Quantum: "Q2", Simulation: 1, Consensus: 0, Observer: "Human", Depth: 4 };
  const moves = forwardMoves(cur);
  assert.equal(moves.length, TRANSITIONS.length);
  const by = Object.fromEntries(moves.map((m) => [m.mode, m]));
  assert.equal(by.quantum.snapshot.Quantum, "Q3");
  assert.equal(by.universe.snapshot.Universe, "U2");
  assert.equal(by.hubble.snapshot.HubbleVolume, "H1");
  assert.equal(by.math.snapshot.Mathematics, "M1");
  assert.equal(by.simulation.snapshot.Simulation, 2);
  assert.equal(by.consensus.snapshot.Consensus, 1);
  assert.equal(by.quantum.depth, 5);
  assert.equal(by.quantum.command, "shift");
  assert.equal(by.quantum.icon, MOVE_ICON.quantum);
  assert.ok(by.observer.needsInput && by.time.needsInput && !by.quantum.needsInput);
  // The ghost lands where a real Q3 node would be laid out.
  assert.deepEqual(layoutTarget(by.quantum.snapshot), layoutTarget({ ...cur, Quantum: "Q3" }));
  // Only the bumped axis changes.
  assert.equal(by.quantum.snapshot.Universe, "U1");
  assert.deepEqual(forwardMoves(null), []);
});

test("ghostHidden: a real node at the ghost's home replaces it, parametric moves stay", () => {
  const ghost = { tx: 10, ty: 20, depth: 1, needsInput: false };
  assert.equal(ghostHidden(ghost, [{ tx: 10.2, ty: 19.9, depth: 1 }]), true);
  assert.equal(ghostHidden(ghost, [{ tx: 10, ty: 20, depth: 2 }]), false);
  assert.equal(ghostHidden(ghost, [{ tx: 40, ty: 20, depth: 1 }]), false);
  assert.equal(ghostHidden({ ...ghost, needsInput: true }, [{ tx: 10, ty: 20, depth: 1 }]), false);
});
