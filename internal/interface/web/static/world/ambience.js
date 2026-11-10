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
// the deeper you are; and your own footsteps. It follows the header's mute
// button (audio.js), and is silent while another view is showing.

import { audioOut, isMuted } from "../audio.js";

// createAmbience returns { set(world), step(), start(), stop() }: set gives it
// the world to sound like, step plays a footstep, start and stop follow the
// view being shown.
export function createAmbience() {
  let out = null, master = null, wind = null, rain = null, hum = null, riftHum = null, riftLevel = 0, riftAt = 0;
  let world = null, running = false, timer = 0, chimeLevel = 0, chimeAt = 0, quakeAt = 0;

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
    return true;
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
    o.connect(g).connect(master);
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
    src.connect(f).connect(g).connect(master);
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
    if (!timer) timer = setTimeout(tick, 800);
  }

  return {
    set(w) { world = w; if (running && out) level(); },
    start() {
      running = true;
      begin();
    },
    stop() {
      running = false;
      if (timer) { clearTimeout(timer); timer = 0; }
      if (out) level();
    },
    // step plays one footstep: gravel, flagstone or a splash, by what is
    // underfoot.
    step(surface) {
      if (!running || !out || isMuted()) return;
      if (surface === "water") thud(1400, 0.12, 0.18, 0, "bandpass");
      else if (surface === "snow") thud(500, 0.09, 0.2);
      else thud(surface === "paving" ? 1800 : 900, 0.06, 0.16);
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
