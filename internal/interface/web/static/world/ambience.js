// Onto Reality Map — what you hear in the walkable world (world/).
//
// Each place has its sound, made on the spot with Web Audio (no recordings):
// wind, always, stronger in rain and mist; rain hissing when it rains; the
// shimmering hum of a rift close by, louder the nearer it is; the chime of
// an artefact lying about the place, quicker and louder as you near it;
// below ground,
// only a draught and water dripping;
// birdsong by day in the park and the streets, crickets at night; trains
// rumbling at the station, a tram's bell in the 1950s, hooves and cart
// wheels in the 1800s; a hum under everything inside a simulation, deeper
// the deeper you are; and your own footsteps, by what is underfoot. Every
// short sound echoes as the place's space does (acoustics.js). It follows
// the header's mute button (audio.js), and is silent while another view is
// showing.

import { audioOut, isMuted } from "../audio.js";
import { echoOf, GAITS, SPACES, STEPS } from "./acoustics.js";

// createAmbience returns { set(world), step(), start(), stop() }: set gives it
// the world to sound like, step plays a footstep, start and stop follow the
// view being shown.
export function createAmbience() {
  let out = null, master = null, wind = null, rain = null, hum = null, riftHum = null, riftLevel = 0, riftAt = 0;
  let world = null, running = false, timer = 0, chimeLevel = 0, chimeAt = 0, quakeAt = 0, alarmAt = 0, bodyAt = 0;
  // The steady sounds of bodies (buzz, hiss, servo, drone), made the first
  // time each is wanted.
  const loops = {};
  // voice carries the short sounds made in a place (steps, drips, bells),
  // straight out and through room, the echo of the place's space (SPACES).
  let voice = null, room = null, roomWet = null, roomSpace = "";

  function init() {
    if (out) return true;
    out = audioOut();
    if (!out) return false;
    const { ctx, bus, noise } = out;
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(bus);
    const loop = (freq, type, q) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(master);
      src.start();
      return g;
    };
    wind = loop(380, "lowpass", 0.7);
    rain = loop(3200, "bandpass", 0.6);
    // The hum of the machine a simulation runs on.
    hum = ctx.createGain();
    hum.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 240;
    for (const [f, a] of [[55, 1], [110, 0.5], [165, 0.25]]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth"; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = a;
      o.connect(g).connect(lp);
      o.start();
    }
    lp.connect(hum).connect(master);
    // A rift's hum: two tones a fifth apart, beating slowly, under a shimmer.
    riftHum = ctx.createGain();
    riftHum.gain.value = 0;
    const trem = ctx.createGain(); trem.gain.value = 0.6;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 3.2;
    const depth = ctx.createGain(); depth.gain.value = 0.4;
    lfo.connect(depth).connect(trem.gain); lfo.start();
    for (const [f, a, type] of [[196, 0.5, "sine"], [294.5, 0.35, "sine"], [1176, 0.06, "triangle"]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = a;
      o.connect(g).connect(trem);
      o.start();
    }
    trem.connect(riftHum).connect(master);
    voice = ctx.createGain();
    voice.connect(master);
    room = ctx.createConvolver();
    roomWet = ctx.createGain();
    roomWet.gain.value = 0;
    voice.connect(room).connect(roomWet).connect(master);
    return true;
  }

  // bodyLoops sets the steady body sounds: kind's on (louder moving), the
  // rest off.
  function bodyLoops(kind, moving) {
    const want = { buzz: moving ? 0.05 : 0.032, slither: moving ? 0.045 : 0, servo: moving ? 0.03 : 0.006, drone: 0.03 };
    if (want[kind] !== undefined && !loops[kind]) loops[kind] = makeLoop(kind);
    for (const k of Object.keys(loops)) ramp(loops[k].gain, k === kind ? want[k] : 0, 0.25);
    if (kind === "servo" && loops.servo) ramp(loops.servo.pitch.frequency, moving ? 190 : 120, 0.4);
  }
  function makeLoop(kind) {
    const { ctx, noise } = out;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(voice);
    const osc = (type, f, to) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(); return o; };
    if (kind === "slither") { // a dry hiss along the ground
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 3200;
      src.connect(f).connect(gain); src.start();
      return { gain };
    }
    const f = ctx.createBiquadFilter();
    f.connect(gain);
    if (kind === "buzz") { // wings at 230 a second, two a little apart, wavering
      f.type = "bandpass"; f.frequency.value = 900; f.Q.value = 0.8;
      osc("sawtooth", 228, f); osc("sawtooth", 233, f);
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = 7; depth.gain.value = 0.012;
      lfo.connect(depth).connect(gain.gain); lfo.start();
      return { gain };
    }
    if (kind === "servo") { // a motor whining up as it goes
      f.type = "lowpass"; f.frequency.value = 1400;
      return { gain, pitch: osc("square", 120, f) };
    }
    f.type = "lowpass"; f.frequency.value = 400; // drone: a low, unearthly chord
    osc("sine", 70, f); osc("sine", 105.3, f); osc("triangle", 52.5, f);
    return { gain };
  }

  // hearSpace gives the short sounds the echo of the space they are made in.
  function hearSpace(space) {
    const s = SPACES[space] || SPACES.open;
    if (space !== roomSpace) {
      roomSpace = space;
      if (s.decay > 0) room.buffer = echoOf(out.ctx, s);
    }
    ramp(roomWet.gain, s.decay > 0 ? s.wet : 0, 0.3);
  }

  const now = () => out.ctx.currentTime;
  const ramp = (param, v, secs = 1.5) => { param.cancelScheduledValues(now()); param.setTargetAtTime(v, now(), secs / 3); };

  // Short sounds, made as they are needed.
  function chirp(start, end, len, vol, at = 0) {
    const { ctx } = out;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine";
    const t = now() + at;
    o.frequency.setValueAtTime(start, t);
    o.frequency.exponentialRampToValueAtTime(end, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(voice);
    o.start(t); o.stop(t + len + 0.05);
  }
  function thud(freq, len, vol, at = 0, type = "lowpass") {
    const { ctx, noise } = out;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise;
    f.type = type; f.frequency.value = freq;
    const t = now() + at;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(voice);
    src.start(t, Math.random() * 1.5); src.stop(t + len + 0.05);
  }
  function swell(freq, len, vol) { // a train going by: a long low rumble
    const { ctx, noise } = out;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise; src.loop = true;
    f.type = "lowpass"; f.frequency.value = freq;
    const t = now();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + len * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(master);
    src.start(t); src.stop(t + len + 0.1);
  }

  // What happens now and then: a bird, a train, a cart, a bell.
  function tick() {
    timer = 0;
    if (!running || !world) return;
    const L = world.look, day = world.light ? world.light.day : 1, wx = world.weather ? world.weather.kind : "clear";
    const wet = wx === "rain" || wx === "snow";
    const outdoors = L.place !== "well" && !world.indoor;
    if (outdoors && day > 0.4 && !wet && L.place !== "station" && L.place !== "city-centre" && Math.random() < 0.7) {
      const base = 2400 + Math.random() * 2200; // a few notes of song
      for (let i = 0; i < 2 + Math.floor(Math.random() * 4); i++) chirp(base * (1 + Math.random() * 0.3), base * (0.7 + Math.random() * 0.6), 0.07 + Math.random() * 0.06, 0.05, i * 0.11);
    }
    if (outdoors && day < 0.3 && !wet) { // crickets
      for (let i = 0; i < 6; i++) chirp(4600, 4500, 0.025, 0.018, i * 0.06);
    }
    if ((L.place === "station" || world.kind === "railway") && Math.random() < 0.12) swell(110, 7, 0.22);
    if (world.indoor && Math.random() < 0.5) { // Water dripping somewhere in the dark.
      const f = 900 + Math.random() * 900;
      chirp(f, f * 0.55, 0.09, 0.05);
    }
    if (L.era === "trams" && Math.random() < 0.08) { chirp(1650, 1640, 0.5, 0.06); chirp(1650, 1640, 0.5, 0.06, 0.35); }
    if ((L.era === "gaslight" || L.era === "candlelight") && Math.random() < 0.12) {
      for (let i = 0; i < 10; i++) { thud(900, 0.05, 0.25, i * 0.27); thud(700, 0.05, 0.2, i * 0.27 + 0.11); }
    }
    timer = setTimeout(tick, 1200 + Math.random() * 2600);
  }

  // level sets the steady layers for the world, quietly, or silence when
  // muted.
  function level() {
    if (!out || !world) return;
    const muted = isMuted() || !running;
    const wx = world.weather ? world.weather.kind : "clear";
    ramp(master.gain, muted ? 0 : 0.55, 0.6);
    ramp(wind.gain, world.indoor ? 0.015 : wx === "clear" ? 0.06 : wx === "cloudy" ? 0.1 : 0.16);
    ramp(rain.gain, wx === "rain" ? 0.12 : 0);
    const sim = (world.look.strength && world.look.strength.simulation) || 0;
    ramp(hum.gain, sim ? 0.012 + 0.01 * Math.min(4, sim) : 0);
    ramp(riftHum.gain, 0.09 * riftLevel * riftLevel, 0.4);
  }

  // A browser lets sound start only after the page is first touched, clicked
  // or typed in; until then the ambience waits for that.
  let waiting = false;
  const touched = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;
  function begin() {
    if (!running) return;
    if (!touched()) {
      if (!waiting) {
        waiting = true;
        const go = () => { waiting = false; begin(); };
        for (const ev of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(ev, go, { once: true });
      }
      return;
    }
    if (!init()) return;
    level();
    if (world) hearSpace(world.space);
    if (!timer) timer = setTimeout(tick, 800);
  }

  return {
    set(w) { world = w; if (running && out) { level(); hearSpace(w.space); } },
    start() {
      running = true;
      begin();
    },
    stop() {
      running = false;
      if (timer) { clearTimeout(timer); timer = 0; }
      if (out) level();
    },
    // step plays one footstep, by what is underfoot (STEPS), each a little
    // different from the last, echoing as the place does. Deep in a
    // simulation a step now and then stutters.
    step(surface, gait = "foot") {
      if (!running || !out || isMuted()) return;
      const g = GAITS[gait] || GAITS.foot;
      const voices = STEPS[surface] || STEPS.grass, k = 0.9 + Math.random() * 0.2;
      if (g.vol > 0) for (const [freq, len, vol, at, type] of voices) thud(freq * k * g.pitch, len, vol * k * g.vol, at, type);
      for (const [freq, len, vol, at, type] of g.add || []) thud(freq * k, len, vol, at, type);
      const sim = (world && world.look.strength && world.look.strength.simulation) || 0;
      if (sim >= 2 && Math.random() < 0.15 * sim) {
        for (const [freq, len, vol, at, type] of voices) thud(freq * k, len, vol * 0.7, at + 0.055, type);
        chirp(1760, 1760, 0.02, 0.02, 0.05);
      }
    },
    // quake is a reality coming apart: a low rumble, more often and louder
    // as the end nears (level 0 to 1).
    quake(level) {
      if (!running || !out || isMuted() || level <= 0) return;
      const t = performance.now(), every = 1600 - 1100 * level;
      if (t - quakeAt < every) return;
      quakeAt = t;
      thud(90 + 60 * Math.random(), 0.7, 0.12 + 0.3 * level);
    },
    // alarm is the last seconds of a collapse: two-note beeps, quicker as
    // the end nears (level 0 to 1). Made of pure tones, it cuts through the
    // rumble and every other sound of a place.
    alarm(level) {
      if (!running || !out || isMuted() || level <= 0) return;
      const t = performance.now(), every = 900 - 600 * level;
      if (t - alarmAt < every) return;
      alarmAt = t;
      chirp(988, 988, 0.12, 0.06);
      chirp(740, 740, 0.12, 0.06, 0.14);
    },
    // body is the sound of the body you are in going about (bodies.js):
    // kind names it ("" for none), moving whether you are. Steady sounds (a
    // bee's buzz, a snake's hiss, a machine's whine, an alien drone) rise
    // as you go; wingbeats, flutters, clicks and panting come now and then.
    body(kind, moving) {
      if (!out) return;
      const on = running && !isMuted();
      bodyLoops(on ? kind : "", moving);
      if (!on || !kind) return;
      const t = performance.now();
      const every = { wings: moving ? 1300 : 3200, hush: moving ? 1100 : 0, flutter: moving ? 330 : 900, pant: 2400, whistle: 4200 }[kind];
      if (!every || t - bodyAt < every * (0.85 + Math.random() * 0.3)) return;
      bodyAt = t;
      if (kind === "wings") { thud(170, 0.32, 0.14); thud(320, 0.2, 0.05, 0.05); }
      else if (kind === "hush") thud(380, 0.35, 0.025);
      else if (kind === "flutter") {
        for (let i = 0; i < 3; i++) thud(650, 0.04, 0.05, i * 0.07);
        chirp(9000, 7000, 0.012, 0.02, 0.05); chirp(9000, 7000, 0.012, 0.018, 0.12);
      } else if (kind === "pant") { thud(1700, 0.12, 0.035, 0, "bandpass"); thud(1500, 0.12, 0.03, 0.22, "bandpass"); }
      else if (kind === "whistle") { chirp(1800, 2700, 0.28, 0.035); chirp(2600, 1900, 0.2, 0.03, 0.32); }
    },
    // shutter is a camera's click.
    shutter() {
      if (!running || !out || isMuted()) return;
      thud(3200, 0.04, 0.22);
      thud(1600, 0.05, 0.16, 0.07);
    },
    // artefact sets how close the artefact lying here is, 0 (none, or far)
    // to 1 (here): a glassy chime, quicker and louder as you near it, so it
    // can be found by ear.
    artefact(level) {
      chimeLevel = level;
      if (!running || !out || isMuted() || level <= 0) return;
      const t = performance.now(), every = 2600 - 1900 * level;
      if (t - chimeAt < every) return;
      chimeAt = t;
      const vol = 0.012 + 0.05 * level * level;
      chirp(1568, 1560, 0.9, vol);
      chirp(2350, 2340, 0.6, vol * 0.5, 0.04);
    },
    // rift sets how close the nearest rift is, 0 (none near) to 1 (here).
    rift(level) {
      riftLevel = level;
      if (!running || !out) return;
      const t = performance.now();
      if (t - riftAt < 150) return; // a few times a second is plenty
      riftAt = t;
      ramp(riftHum.gain, isMuted() ? 0 : 0.09 * level * level, 0.4);
    },
    // follow keeps the steady layers in step with the mute button.
    follow() { if (running) level(); },
  };
}

