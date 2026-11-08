// Onto Reality Map — the synthesised transition sounds (Web Audio), the
// first-gesture audio unlock and the mute toggle.

import { impactVoices, SHATTER_MIN_INTENSITY, soundSpec } from "./logic.js";

// ── Transition sound ─────────────────────────────────────────────────────────
// Each reality transition plays its own layered, cinematic cue (soundSpec picks
// the voices in logic.js). The Web Audio context is created lazily — primed on
// the first user gesture (see unlockAudio) so the browser's autoplay policy is
// satisfied without a separate "click to enable" step, and lazily created by
// playSound too if a cue somehow fires first. A muted preference persists in
// localStorage and gates playback entirely.
//
// Each cue is sound-designed in a Star Wars / Alien spirit — organic and grungy
// rather than clean, so voices carry per-voice distortion (drive), ring
// modulation, FM at inharmonic ratios, and random pitch jitter (see logic.js).
// The graph gives every cue a shared, scored space. Each voice fans into a dry
// bus and a reverb send; the reverb is a ConvolverNode fed a synthesised
// decaying-noise impulse (no asset) after a short pre-delay, so tails bloom like
// a film score. Both buses pass through a gentle WaveShaper (analog-style warmth)
// and a DynamicsCompressor (glue + peak taming) before the destination.
// MASTER_GAIN keeps the mix gentle so a move never startles.
//
// One exception to the all-synthesised rule: the mathematical-structure shift
// also layers a single real recorded explosion (a CC0 sample, see
// MATH_EXPLOSION_URL) under its crystal chord, so the dearest move detonates.
const MASTER_GAIN = 0.12;
const REVERB_SECONDS = 3.4;   // impulse length — how long the tail rings
const REVERB_DECAY = 2.2;     // higher = faster decay (steeper tail)
const REVERB_WET = 0.38;      // reverb send level relative to the dry bus
const REVERB_PREDELAY = 0.03; // gap before the tail — pushes the space back
// The mathematical-structure shift layers a real recorded explosion under its
// synthesised crystal chord — the one audio asset in the app: a CC0 "weird
// explosion" (freesound.org/s/336009, public domain, no attribution required),
// embedded and served with the SPA. MATH_EXPLOSION_GAIN is its level relative to
// MASTER_GAIN, before the intensity lift in playSound.
const MATH_EXPLOSION_URL = "sounds/math-explosion.mp3";
const MATH_EXPLOSION_GAIN = 5.0;
let audioCtx = null;
let dryBus = null;    // voices → here (dry) → saturation
let wetSend = null;   // voices → here → pre-delay → convolver → saturation
let noiseBuffer = null; // shared white-noise source buffer for noise voices
let mathExplosionBuffer = null; // decoded math-only explosion sample (loadMathExplosion)
let muted = localStorage.getItem("onto.muted") === "1";

// makeImpulse builds a stereo impulse response as exponentially-decaying white
// noise — a cheap, dependency-free convolution reverb that sounds like a large,
// soft hall rather than a specific room.
function makeImpulse(ctx) {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * REVERB_SECONDS);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, REVERB_DECAY);
    }
  }
  return buf;
}

// makeNoise builds a couple of seconds of stereo white noise, looped by every
// "noise" voice to synthesise whooshes, risers, and air.
function makeNoise(ctx) {
  const len = Math.floor(ctx.sampleRate * 2);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

// saturationCurve is a soft tanh-style shaping curve: near-linear at low level,
// gently rounding peaks, so the mix reads as warm rather than clipped.
function saturationCurve() {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = 1.6;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x);
  }
  return curve;
}

// makeDriveCurve builds a per-voice distortion curve — the "grunge". amount 0 is
// clean; higher values fold peaks over into gritty, saturated harmonics so a
// voice reads as an abused analog source (metal, tape, blown speaker) rather than
// a clean oscillator. Uses the classic k-parameter soft-clip shape.
function makeDriveCurve(amount) {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = amount * 60;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

// ensureAudio lazily builds the context and the shared master chain on the first
// transition. Returns false if the browser has no Web Audio support.
function ensureAudio() {
  if (audioCtx) return true;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return false;
  audioCtx = new Ctor();
  const master = audioCtx.createDynamicsCompressor();
  const shaper = audioCtx.createWaveShaper();
  shaper.curve = saturationCurve();
  shaper.oversample = "2x";
  shaper.connect(master);
  master.connect(audioCtx.destination);
  dryBus = audioCtx.createGain();
  dryBus.gain.value = 1;
  dryBus.connect(shaper);
  const reverb = audioCtx.createConvolver();
  reverb.buffer = makeImpulse(audioCtx);
  const preDelay = audioCtx.createDelay(1);
  preDelay.delayTime.value = REVERB_PREDELAY;
  wetSend = audioCtx.createGain();
  wetSend.gain.value = REVERB_WET;
  wetSend.connect(preDelay).connect(reverb).connect(shaper);
  noiseBuffer = makeNoise(audioCtx);
  loadMathExplosion();
  return true;
}

// loadMathExplosion fetches and decodes the one real audio asset in the app — a
// CC0 "weird explosion" layered under the mathematical-structure cue (playSound).
// It's fired once from ensureAudio and cached, so the sample is decoded before a
// transition fires; a failure just leaves the synthesised cue to play alone. The
// URL is relative, served from the embedded static bundle like the page itself.
async function loadMathExplosion() {
  if (mathExplosionBuffer) return;
  try {
    const res = await fetch(MATH_EXPLOSION_URL);
    mathExplosionBuffer = await audioCtx.decodeAudioData(await res.arrayBuffer());
  } catch (err) {
    console.error("math explosion sample load failed", err);
  }
}

// playSample fires a decoded audio buffer through the same dry + reverb buses
// every synthesised voice uses, so a recorded sample sits in the same scored
// space (saturation, glue compression, and the shared tail) as the rest of the cue.
function playSample(buffer, gainValue, when) {
  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  const gain = audioCtx.createGain();
  gain.gain.value = gainValue * MASTER_GAIN;
  src.connect(gain);
  gain.connect(dryBus);
  gain.connect(wetSend);
  src.start(when);
}

// applyRing ring-modulates a voice: the signal passes through a gain node whose
// gain is swung by a sine at ring.freq. At depth 1 the gain crosses zero — true
// ring modulation, the clangorous metallic sidebands of classic sci-fi robots
// and alien voices; below 1 it stays partly open, blending toward tremolo.
// Returns the ring node so the caller keeps building the chain.
function applyRing(v, inNode, t0, t2) {
  const depth = v.ring.depth === undefined ? 1 : v.ring.depth;
  const ring = audioCtx.createGain();
  ring.gain.value = 1 - depth; // base offset; the modulator swings ±depth around it
  const mod = audioCtx.createOscillator();
  mod.frequency.value = v.ring.freq;
  const md = audioCtx.createGain();
  md.gain.value = depth;
  mod.connect(md).connect(ring.gain);
  mod.start(t0);
  mod.stop(t2 + 0.05);
  inNode.connect(ring);
  return ring;
}

// applyFM frequency-modulates an oscillator carrier: a modulator at freq×ratio
// bends the carrier's frequency by ±depth Hz. Non-integer ratios give inharmonic
// partials — struck metal, groaning hulls, organic "clang" — instead of a clean
// pitch, which is what pulls the timbre away from a synthesiser.
function applyFM(v, carrier, t0, t2) {
  const mod = audioCtx.createOscillator();
  mod.frequency.value = v.freq * v.fm.ratio;
  const md = audioCtx.createGain();
  md.gain.value = v.fm.depth;
  mod.connect(md).connect(carrier.frequency);
  mod.start(t0);
  mod.stop(t2 + 0.05);
}

// applyLFO wires a modulation oscillator onto a voice: a gain target multiplies
// the envelope (tremolo/flicker) via an inserted node; a pitch target sways the
// source's detune (vibrato/wobble); a filter target sweeps the filter cutoff
// (organic movement). Returns the (possibly new) output node so the caller can
// keep building the chain. The modulator runs for the voice's whole life.
function applyLFO(v, source, filter, envOut, t0, t2) {
  const mod = audioCtx.createOscillator();
  mod.frequency.value = v.lfo.freq;
  const depth = audioCtx.createGain();
  depth.gain.value = v.lfo.depth;
  mod.connect(depth);
  mod.start(t0);
  mod.stop(t2 + 0.05);
  if (v.lfo.target === "pitch" && source.detune) {
    depth.connect(source.detune); // cents
    return envOut;
  }
  if (v.lfo.target === "filter" && filter) {
    depth.connect(filter.frequency); // Hz
    return envOut;
  }
  // gain flicker: a node whose gain oscillates about 1 by ±depth.
  const trem = audioCtx.createGain();
  trem.gain.value = 1;
  depth.connect(trem.gain);
  envOut.connect(trem);
  return trem;
}

export function playSound(mode, intensity = 0) {
  if (muted) return;
  try {
    if (!ensureAudio()) return;
    if (audioCtx.state === "suspended") audioCtx.resume();
    const now = audioCtx.currentTime;
    // Big moves hit harder: a costly transition (transitionIntensity) both lifts
    // every voice's level and, past the shatter threshold, adds a low-end impact
    // (impactVoices) under the character cue, so the sound scales with the σ cost
    // the same way the shake and the number storm do.
    const i = Math.max(0, Math.min(1, intensity));
    const gainScale = 0.75 + i * 0.6;
    const spec = soundSpec(mode);
    const voices = i >= SHATTER_MIN_INTENSITY ? [...spec.voices, ...impactVoices(i)] : spec.voices;
    for (const v of voices) {
      const t0 = now + (v.delay || 0);
      const t1 = t0 + v.attack;
      const t2 = t1 + v.release;

      // Source: filtered white noise for "noise" voices, otherwise an oscillator
      // (optionally FM'd for inharmonic, organic timbres).
      let source;
      if (v.type === "noise") {
        source = audioCtx.createBufferSource();
        source.buffer = noiseBuffer;
        source.loop = true;
      } else {
        source = audioCtx.createOscillator();
        source.type = v.type;
        source.frequency.setValueAtTime(v.freq, t0);
        if (v.freqEnd) source.frequency.exponentialRampToValueAtTime(v.freqEnd, t2);
        // detune + a random per-play jitter so repeats never sound identical.
        const jitter = v.jitter ? (Math.random() * 2 - 1) * v.jitter : 0;
        if (v.detune || jitter) source.detune.setValueAtTime((v.detune || 0) + jitter, t0);
        if (v.fm) applyFM(v, source, t0, t2);
      }

      // Per-voice chain:
      //   source → [ring mod] → [drive] → [filter sweep] → gain(env) → [LFO] → [pan]
      let node = source;
      if (v.ring) node = applyRing(v, node, t0, t2);
      if (v.drive) {
        const shaper = audioCtx.createWaveShaper();
        shaper.curve = makeDriveCurve(v.drive);
        shaper.oversample = "4x";
        node.connect(shaper);
        node = shaper;
      }
      let filter = null;
      if (v.filter) {
        filter = audioCtx.createBiquadFilter();
        filter.type = v.filter.type || "lowpass";
        filter.Q.value = v.filter.q || 1;
        filter.frequency.setValueAtTime(v.filter.freq, t0);
        if (v.filter.freqEnd) filter.frequency.exponentialRampToValueAtTime(v.filter.freqEnd, t2);
        node.connect(filter);
        node = filter;
      }
      const gain = audioCtx.createGain();
      // Linear attack up to the voice's peak, then an exponential decay to near
      // silence (exponential ramps can't reach exactly 0).
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(v.gain * MASTER_GAIN * gainScale, t1);
      gain.gain.exponentialRampToValueAtTime(0.0001, t2);
      node.connect(gain);
      let out = gain;
      if (v.lfo) out = applyLFO(v, source, filter, out, t0, t2);
      if (v.pan !== undefined && audioCtx.createStereoPanner) {
        const panner = audioCtx.createStereoPanner();
        panner.pan.value = v.pan;
        out.connect(panner);
        out = panner;
      }
      // Send each voice to both the dry bus and the reverb, so every layer sits
      // in the same scored space.
      out.connect(dryBus);
      out.connect(wetSend);
      source.start(t0);
      source.stop(t2 + 0.05);
    }
    // The mathematical-structure shift's signature: a real recorded explosion
    // fired at the top of the cue, beneath the synthesised crystal chord, so the
    // dearest move actually detonates instead of only chiming. Math-only, scaled
    // by the same intensity lift as the voices, and skipped silently if the
    // sample hasn't finished decoding yet.
    if (mode === "math" && mathExplosionBuffer) {
      playSample(mathExplosionBuffer, MATH_EXPLOSION_GAIN * gainScale, now);
    }
  } catch (err) {
    console.error("sound failed", err);
  }
}

// audioOut is the shared audio context and the bus to play into, for a
// view's own sounds (the walkable world's ambience), or null where there is
// no Web Audio. isMuted reports the header's mute toggle, which those sounds
// follow too.
export function audioOut() {
  if (!ensureAudio()) return null;
  return { ctx: audioCtx, bus: dryBus, noise: noiseBuffer };
}
export function isMuted() { return muted; }

// First-gesture audio unlock. A browser only lets an AudioContext start (or
// resume from "suspended") inside a real user gesture. Every cue is played after
// an await (the /api/execute round-trip), which on WebKit (Safari, iOS) falls
// outside the gesture window and would leave the context suspended, so no sound
// ever reaches the speakers. Chromium and Firefox use "sticky" activation and
// forgive this; Safari does not. Priming the context on the first pointer/key/
// touch anywhere — synchronously, inside that gesture — means every later
// playSound just works. It runs regardless of mute so unmuting mid-session needs
// no special case: a muted context simply sits idle (playSound short-circuits).
// The listeners are one-shot.
export function unlockAudio() {
  if (!ensureAudio()) return;
  if (audioCtx.state === "suspended") audioCtx.resume();
}
for (const ev of ["pointerdown", "keydown", "touchstart"]) {
  window.addEventListener(ev, unlockAudio, { once: true });
}

// Mute toggle: flips the preference, persists it, and reflects state in the
// button glyph/title. Muting never touches the audio graph — playSound simply
// short-circuits — so an in-flight sound is left to finish naturally.
const muteBtn = document.getElementById("mute");
function renderMute() {
  if (!muteBtn) return;
  muteBtn.textContent = muted ? "🔕" : "🔔";
  muteBtn.title = muted ? "Transition sounds off — click to unmute" : "Transition sounds on — click to mute";
  muteBtn.classList.toggle("muted", muted);
}
if (muteBtn) {
  muteBtn.addEventListener("click", () => {
    muted = !muted;
    localStorage.setItem("onto.muted", muted ? "1" : "0");
    renderMute();
  });
  renderMute();
}
