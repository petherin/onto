// @ts-check
// Onto Reality Map — pure, framework-free view logic.
//
// This module holds the parts of the front-end that have no dependency on the
// DOM, the canvas, or wall-clock time: the reality-axis defaults, per-mode edge
// styling, transition detection, node colouring, and the 3D projection maths.
// The browser modules (app.js and friends) import these and wire them up; logic.test.mjs imports the
// same functions and exercises them under Node's built-in test runner, so the
// interesting maths is covered without booting a browser.

// Per-mode edge appearance. All physical modes share a solid blue; each reality
// transition gets its own hue and dash signature, so a quantum hop reads
// differently from a Hubble-volume move or an observer shift. The same RGB triples
// tint the ripple animation played when you make that transition.
export const MODE_STYLE = {
  walk:       { rgb: "110,168,255", dash: [] },
  cycle:      { rgb: "110,168,255", dash: [] },
  drive:      { rgb: "110,168,255", dash: [] },
  rail:       { rgb: "110,168,255", dash: [] },
  flight:     { rgb: "110,168,255", dash: [] },
  orbit:      { rgb: "110,168,255", dash: [] },
  warp:       { rgb: "110,168,255", dash: [] },
  quantum:    { rgb: "255,95,176",  dash: [4, 4] },
  hubble:   { rgb: "255,176,64",  dash: [7, 4] },
  universe:   { rgb: "178,123,255", dash: [2, 5] },
  simulation: { rgb: "87,226,165",  dash: [9, 4] },
  observer:   { rgb: "94,214,255",  dash: [2, 3] },
  consensus:  { rgb: "255,99,99",   dash: [6, 3, 2, 3] },
  time:       { rgb: "240,208,96",  dash: [11, 4] },
  math:       { rgb: "120,220,200", dash: [3, 3] },
};
export const DEFAULT_MODE_STYLE = { rgb: "255,95,176", dash: [4, 4] };
export function modeStyle(mode) { return MODE_STYLE[mode] || DEFAULT_MODE_STYLE; }

// Edge-spring rest lengths for the force layout (graph.js layoutStep). Physical edges
// keep a short rest so same-reality locations cluster tightly; reality-transition
// edges get a much longer rest, so a shift/hubble/simulate visibly pushes its child
// sub-graph away from the parent and nesting emerges from the layout itself. A
// mode counts as a transition when its style is dashed (physical modes are the
// only solid ones in MODE_STYLE), so unknown modes fall on the transition side.
export const REST_PHYSICAL = 50;
export const REST_TRANSITION = 110;
export function edgeRestLength(mode) {
  return modeStyle(mode).dash.length ? REST_TRANSITION : REST_PHYSICAL;
}

// Edge cost weighting for the base map. Mode owns each edge's hue and dash (see
// MODE_STYLE); cost owns its heft, so an expensive exotic shift *looks* expensive
// at rest — thick and opaque — while a cheap step reads thin and faint. Costs
// span orders of magnitude (an observe shift is ~2 σ, a structure shift ~50000),
// so a linear scale would flatten everything; edgeWeight maps cost through a log
// curve clamped to [EDGE_COST_MIN, EDGE_COST_MAX], normalised to [0,1], then
// interpolated onto the width and alpha ranges below. Cost at or under the floor
// (including 0/undefined) sits at the thin, faint end; cost at or over the cap
// saturates at the thick, opaque end, so one runaway edge can't blow out the map.
export const EDGE_COST_MIN = 1;
export const EDGE_COST_MAX = 50000;
export const EDGE_WIDTH_MIN = 0.75;
export const EDGE_WIDTH_MAX = 4;
export const EDGE_ALPHA_MIN = 0.2;
export const EDGE_ALPHA_MAX = 0.6;
export function edgeWeight(cost) {
  const c = Math.min(EDGE_COST_MAX, Math.max(EDGE_COST_MIN, cost || 0));
  const t = Math.log(c / EDGE_COST_MIN) / Math.log(EDGE_COST_MAX / EDGE_COST_MIN);
  return {
    width: EDGE_WIDTH_MIN + t * (EDGE_WIDTH_MAX - EDGE_WIDTH_MIN),
    alpha: EDGE_ALPHA_MIN + t * (EDGE_ALPHA_MAX - EDGE_ALPHA_MIN),
  };
}

// Each reality transition plays its own character-matched animation rather than
// a single generic ripple, so the *feel* of crossing an axis matches its nature.
// kind selects the canvas renderer in effects.js (drawEffects); the colour still
// comes from modeStyle so the key, edges, and effect never drift apart. Physical
// travel and any unknown mode fall back to the plain expanding ripple.
export const EFFECT_KIND = {
  universe:   "fade",          // reality dissolves to black and re-forms as a new bubble
  quantum:    "superposition", // jittering, flickering probability ghosts collapse
  hubble:   "sweep",         // a bright bar sweeps sideways to the far region
  simulation: "glitch",        // the simulation re-renders in torn scanlines
  observer:   "blink",         // eyelids close and reopen — you wake as someone else
  consensus:  "shockwave",     // agreed-upon reality wobbles outward as it drifts
  time:       "clock",         // a clock hand sweeps the dial to the new moment
  math:       "grid",          // the underlying mathematical structure flashes into view
};
export const DEFAULT_EFFECT_KIND = "ripple";

// How long each kind runs (ms). The fade and blink are longer because they take
// over the whole screen; the ripple keeps its original 900ms so plain travel is
// unchanged.
export const EFFECT_DURATION = {
  fade: 1400,
  superposition: 1000,
  sweep: 850,
  glitch: 900,
  blink: 1100,
  shockwave: 1200,
  clock: 1300,
  grid: 1000,
  ripple: 900,
};

export function effectSpec(mode) {
  const kind = EFFECT_KIND[mode] || DEFAULT_EFFECT_KIND;
  return { kind, duration: EFFECT_DURATION[kind] || EFFECT_DURATION.ripple };
}

// Each reality transition also gets its own synthesised cue, sound-designed in the
// spirit of Star Wars / Alien — organic and grungy rather than clean and
// synthetic. The character comes from abused, inharmonic sources: ring modulation
// for clangorous metal, FM at non-integer ratios for struck-metal and creature
// timbres, per-voice distortion for grit, resonant band-passed noise for breath
// and wind, and a little random pitch jitter so no two plays are identical. The
// player (audio.js) adds the shared space: a convolution reverb with pre-delay,
// master saturation, and a compressor for glue. No audio assets.
//
// A voice is one source with an envelope:
//   type              "sine" | "triangle" | "sawtooth" | "square" | "noise"
//                     ("noise" is filtered white noise — whooshes, breath, air)
//   freq, freqEnd     pitch start and optional glide target (Hz); ignored for noise
//   gain              peak level 0–1 (scaled by the player's master gain)
//   attack, release   envelope times (s); a long attack makes a reverse-style swell
//   delay             optional start offset (s) so voices stack or arrive late
//   detune            optional detune (cents) for width/beating between layers
//   jitter            optional random detune (± cents), re-rolled each play, for
//                     organic imperfection (pitched voices only)
//   pan               optional stereo position (−1 left … +1 right)
//   drive             optional distortion 0–1 — grit/saturation ("grunge")
//   ring              optional ring modulation { freq, depth? } — metallic, alien
//                     sidebands; depth 1 is true ring mod, below 1 blends to tremolo
//   fm                optional frequency modulation { ratio, depth } — a modulator
//                     at freq×ratio bends pitch by ±depth Hz; non-integer ratios
//                     give inharmonic, struck-metal / creature timbres
//   filter            optional sweep { type?, freq, freqEnd, q } — type defaults to
//                     "lowpass"; "highpass"/"bandpass" shape noise into whooshes
//   lfo               optional modulation { target: "gain" | "pitch" | "filter",
//                     freq, depth } — gain depth 0–1 (tremolo/flicker), pitch depth
//                     in cents (wobble), filter depth in Hz (organic sweep)
// Physical/unknown modes never reach here (only detectTransition arms a sound),
// but DEFAULT_SOUND keeps it safe.
export const SOUND_SPEC = {
  // Reality dissolves and re-forms — the biggest cue. A driven noise swell tears
  // in, then a distorted, ring-modulated saw cluster booms like a groaning hull
  // under a gritty sub drop, and an FM'd shimmer clangs away into the reverb.
  universe: [
    { type: "noise", gain: 0.4, attack: 1.0, release: 0.6, drive: 0.5, filter: { type: "highpass", freq: 200, freqEnd: 5000, q: 0.7 } },
    { type: "sine",     freq: 120, freqEnd: 26, gain: 0.95, attack: 0.03, release: 2.8, drive: 0.4, filter: { freq: 500, freqEnd: 55, q: 6 }, delay: 0.85 },
    { type: "sawtooth", freq: 55,  freqEnd: 52, gain: 0.42, attack: 0.08, release: 2.7, detune: -8, jitter: 12, drive: 0.55, ring: { freq: 47, depth: 0.35 }, filter: { freq: 220, freqEnd: 1300, q: 4 }, delay: 0.85 },
    { type: "sawtooth", freq: 82.5, freqEnd: 80, gain: 0.3, attack: 0.08, release: 2.6, detune: 8, jitter: 12, drive: 0.5, delay: 0.88 },
    { type: "sine",     freq: 900, freqEnd: 240, gain: 0.2, attack: 0.2, release: 1.9, fm: { ratio: 2.7, depth: 220 }, delay: 0.95, pan: 0.3 },
  ],
  // Superposed probability ghosts flicker and collapse: two ring-modulated,
  // jittering voices beat against each other under a fast gain flicker, panned
  // wide, with an FM sparkle and a gritty band-passed noise hissing through.
  quantum: [
    { type: "sine", freq: 660, freqEnd: 990,  gain: 0.4, attack: 0.01, release: 0.9, detune: 11, jitter: 15, pan: -0.4, ring: { freq: 140, depth: 0.7 }, lfo: { target: "gain", freq: 19, depth: 0.6 } },
    { type: "sine", freq: 668, freqEnd: 1000, gain: 0.4, attack: 0.01, release: 0.9, detune: -11, jitter: 15, pan: 0.4, delay: 0.02, ring: { freq: 150, depth: 0.7 }, lfo: { target: "gain", freq: 23, depth: 0.6 } },
    { type: "sine", freq: 1320, freqEnd: 1980, gain: 0.16, attack: 0.02, release: 0.7, fm: { ratio: 3.3, depth: 400 }, delay: 0.05 },
    { type: "noise", gain: 0.12, attack: 0.02, release: 0.6, drive: 0.3, filter: { type: "bandpass", freq: 2600, freqEnd: 5200, q: 4 } },
  ],
  // A bright bar sweeps sideways: a driven band-passed noise whoosh rises and
  // sweeps, a gritty jittering saw riser climbs with it, then an FM'd sub thump
  // lands as the new Hubble volume arrives.
  hubble: [
    { type: "noise", gain: 0.34, attack: 0.28, release: 0.34, drive: 0.5, filter: { type: "bandpass", freq: 500, freqEnd: 6000, q: 1.4 } },
    { type: "sawtooth", freq: 200, freqEnd: 1200, gain: 0.4, attack: 0.02, release: 0.6, detune: 6, jitter: 10, drive: 0.55, filter: { freq: 300, freqEnd: 5000, q: 3 } },
    { type: "sine", freq: 170, freqEnd: 74, gain: 0.6, attack: 0.005, release: 0.55, drive: 0.4, fm: { ratio: 1.5, depth: 80 }, delay: 0.32 },
  ],
  // The simulation re-renders in torn scanlines: a heavily driven, ring-modulated
  // square stutters via a fast gain flicker, a hard-distorted square glitches
  // against it over a sub, and a gritty high-passed noise crackles like tearing.
  simulation: [
    { type: "square", freq: 140, freqEnd: 88, gain: 0.36, attack: 0.005, release: 0.6, drive: 0.6, ring: { freq: 90, depth: 0.5 }, filter: { freq: 900, freqEnd: 180, q: 4 }, lfo: { target: "gain", freq: 32, depth: 0.9 } },
    { type: "square", freq: 222, freqEnd: 176, gain: 0.24, attack: 0.005, release: 0.4, detune: 18, jitter: 20, drive: 0.7, delay: 0.06, pan: 0.25 },
    { type: "sine",   freq: 90,  freqEnd: 50, gain: 0.5, attack: 0.005, release: 0.55, drive: 0.35 },
    { type: "noise",  gain: 0.12, attack: 0.005, release: 0.5, drive: 0.4, filter: { type: "highpass", freq: 3000, freqEnd: 4200, q: 0.7 }, lfo: { target: "gain", freq: 60, depth: 0.9 } },
  ],
  // Eyelids close and reopen — you wake as someone else: a breathy noise formant
  // swells in with a slow resonant filter sweep, an FM'd, jittering, vibrato'd
  // body settles over a warm undertone, and an airy top drifts.
  observer: [
    { type: "noise", gain: 0.18, attack: 0.5, release: 0.7, drive: 0.25, filter: { type: "bandpass", freq: 700, freqEnd: 1600, q: 6 }, lfo: { target: "filter", freq: 0.7, depth: 500 } },
    { type: "sine", freq: 520, freqEnd: 300, gain: 0.5, attack: 0.06, release: 1.1, jitter: 14, fm: { ratio: 1.4, depth: 60 }, filter: { freq: 1200, freqEnd: 480, q: 2 }, delay: 0.25, lfo: { target: "pitch", freq: 5, depth: 14 } },
    { type: "triangle", freq: 260, freqEnd: 180, gain: 0.34, attack: 0.1, release: 1.2, jitter: 10, delay: 0.25 },
    { type: "sine", freq: 1040, freqEnd: 700, gain: 0.12, attack: 0.12, release: 0.9, delay: 0.3, pan: -0.3 },
  ],
  // Agreed reality wobbles outward as it drifts: a driven low noise shockwave
  // bursts, a ring-modulated, jittering body groans and wobbles over a gritty
  // sub, and an FM'd overtone rings out — a hull flexing.
  consensus: [
    { type: "noise", gain: 0.24, attack: 0.02, release: 0.95, drive: 0.45, filter: { type: "lowpass", freq: 1200, freqEnd: 200, q: 1 } },
    { type: "triangle", freq: 420, freqEnd: 210, gain: 0.46, attack: 0.03, release: 1.2, detune: -6, jitter: 16, drive: 0.4, ring: { freq: 63, depth: 0.5 }, lfo: { target: "pitch", freq: 6, depth: 30 } },
    { type: "sine", freq: 140, freqEnd: 64, gain: 0.6, attack: 0.02, release: 1.3, drive: 0.4 },
    { type: "triangle", freq: 630, freqEnd: 315, gain: 0.2, attack: 0.03, release: 1.0, fm: { ratio: 2.4, depth: 120 }, delay: 0.05, pan: 0.35 },
  ],
  // A clock hand sweeps the dial: a high reverse-swell rushes up to the strike,
  // two ring-modulated, FM'd metal clangs land (a struck mechanism, not clean
  // ticks), and an inharmonic chime blooms and rings out beneath.
  time: [
    { type: "noise", gain: 0.16, attack: 0.35, release: 0.16, filter: { type: "highpass", freq: 1500, freqEnd: 5000, q: 0.7 } },
    { type: "sine", freq: 1200, gain: 0.5, attack: 0.002, release: 0.18, drive: 0.4, ring: { freq: 430, depth: 0.6 }, fm: { ratio: 2.8, depth: 300 }, delay: 0.36 },
    { type: "sine", freq: 1200, gain: 0.5, attack: 0.002, release: 0.18, drive: 0.4, ring: { freq: 430, depth: 0.6 }, fm: { ratio: 2.8, depth: 300 }, delay: 0.54 },
    { type: "sine", freq: 600,  gain: 0.3, attack: 0.01, release: 1.7, fm: { ratio: 3.1, depth: 180 }, delay: 0.36 },
  ],
  // The underlying mathematical structure flashes into view: a noise swell lifts
  // into a struck-crystal bell chord made inharmonic by FM — sub root, root,
  // fifth, and a shimmering ring-modulated octave — ringing long into the reverb.
  // The player (playSound) also detonates a real recorded CC0 explosion under
  // this chord for the math shift alone, so the dearest move blows apart before
  // the crystal reassembles — the one recorded asset among the synthesised cues.
  math: [
    { type: "noise", gain: 0.14, attack: 0.4, release: 0.5, filter: { type: "highpass", freq: 2000, freqEnd: 7000, q: 0.7 } },
    { type: "sine", freq: 261,  gain: 0.4,  attack: 0.02, release: 1.8, fm: { ratio: 1.41, depth: 90 }, delay: 0.3 },
    { type: "sine", freq: 523,  gain: 0.5,  attack: 0.01, release: 1.9, fm: { ratio: 2.76, depth: 130 }, ring: { freq: 311, depth: 0.3 }, delay: 0.3 },
    { type: "sine", freq: 784,  gain: 0.4,  attack: 0.01, release: 1.9, fm: { ratio: 3.14, depth: 160 }, delay: 0.34, pan: 0.25 },
    { type: "sine", freq: 1046, gain: 0.22, attack: 0.02, release: 1.8, delay: 0.38, pan: -0.25, lfo: { target: "gain", freq: 7, depth: 0.4 } },
  ],
};
export const DEFAULT_SOUND = [
  { type: "sine", freq: 440, freqEnd: 330, gain: 0.4, attack: 0.01, release: 0.5, filter: { freq: 2000, freqEnd: 600, q: 1 } },
];

// BLOCKED_SOUND is the short, harsh cue played when an action is refused (a
// transition or travel that can't happen — out of energy, already at the base of
// an axis, no route). It is deliberately unlike the transition cues: a curt,
// driven, ring-modulated buzz that falls rather than blooms, so a blocked press
// reads instantly as "no". Kept out of SOUND_SPEC so it never counts as a
// reality transition; soundSpec serves it under the "blocked" mode.
export const BLOCKED_SOUND = [
  { type: "square", freq: 150, freqEnd: 90, gain: 0.5, attack: 0.005, release: 0.18, drive: 0.7, detune: 9, filter: { type: "lowpass", freq: 1200, freqEnd: 480, q: 3 } },
  { type: "square", freq: 72, gain: 0.4, attack: 0.005, release: 0.16, drive: 0.6, ring: { freq: 57, depth: 0.9 } },
];

// TRAVEL_SOUND is the soft cue for ordinary physical travel — a plain location
// change within one reality (the travel command, or clicking a reachable node),
// which detectTransition never arms as a reality transition. It is deliberately
// brief and understated next to the cinematic transition cues, since travel is by
// far the most common move: an airy band-passed noise whoosh (movement through
// space) over a short, gently driven low thump (a footfall landing). Kept out of
// SOUND_SPEC so it never counts as a reality transition; soundSpec serves it
// under the "travel" mode.
export const TRAVEL_SOUND = [
  { type: "noise", gain: 0.16, attack: 0.05, release: 0.24, filter: { type: "bandpass", freq: 650, freqEnd: 1900, q: 1.1 } },
  { type: "sine", freq: 190, freqEnd: 120, gain: 0.24, attack: 0.005, release: 0.2, drive: 0.25 },
];

// soundSpec returns the voices for a mode (falling back to DEFAULT_SOUND) plus
// the total duration (s) the sound occupies — the latest voice's delay + attack
// + release — so the player and any caller agree on when it has finished. The
// "blocked" and "travel" modes are special-cased to their own cues, kept out of
// the reality-transition palette.
export function soundSpec(mode) {
  const voices =
    mode === "blocked" ? BLOCKED_SOUND :
    mode === "travel" ? TRAVEL_SOUND :
    SOUND_SPEC[mode] || DEFAULT_SOUND;
  const duration = voices.reduce(
    (max, v) => Math.max(max, (v.delay || 0) + v.attack + v.release),
    0,
  );
  return { voices, duration };
}

// sessionMoved reports whether a command actually advanced the world: a genuine
// move changes the location or spends energy (every transition and travel costs
// something). When neither changes the action was refused, which the UI uses to
// flash the button and play the blocked cue. With no prior session (the first
// apply) it returns true so the opening state is never mistaken for a block.
export function sessionMoved(prev, next) {
  if (!prev || !next) return true;
  return prev.Location !== next.Location || prev.CumulativeCost !== next.CumulativeCost;
}

// A node that a reality transition has just revealed gets a brief faint halo, so
// the eye is drawn to what changed. spawnHalo turns the time elapsed since the
// node appeared (ms) into that halo for the current frame: alpha fades linearly
// from a faint peak to zero, and grow is the extra radius (in pixels) the sphere
// swells by as it fades. It returns null before the halo starts or once it has
// run its course, so render.js can drop the marker and the halo never lingers.
export const SPAWN_HALO_MS = 2200;
export const SPAWN_HALO_ALPHA = 0.28;
export const SPAWN_HALO_GROW = 26;
export function spawnHalo(elapsed, duration = SPAWN_HALO_MS) {
  if (!(elapsed >= 0) || elapsed >= duration) return null;
  const t = elapsed / duration;
  return { t, alpha: (1 - t) * SPAWN_HALO_ALPHA, grow: 4 + t * SPAWN_HALO_GROW };
}

// TRANSITIONS is the single source of truth for reality transitions: one entry
// per reality axis, and everything the front end knows about that axis lives in
// it. Each entry ties a coordinate field (`axis`) to its edge/effect `mode`, a
// human `label`, the `command` that traverses it, a plain-language `what`/`cost`,
// and any `refs` (authoritative further reading) for the help modal. It also
// carries the axis's rules:
//   base   the value at base reality (level 0); absent for time, which has none
//   step   the value one forward move away from a given value, for the ghost
//          moves (observe and time take a typed value, so theirs is a stand-in)
//   backCommand  the command that steps one level back down a level axis
//   icon   the glyph on the axis's ghost move
//   dir    the axis's fixed layout direction (see realityCenter); time has none
//   badge  the axis's chip in the header, and hud its position there
// The legend, the axis-diff detector, the "how to reach" hint, the ghost moves,
// the layout, the header and the in-app documentation all derive from this one
// list, so they can never drift apart. Order is most-exotic-first — the
// priority the detector and the hint resolve ties in. Physical (same-reality)
// travel is not a transition and is intentionally absent. The `cost` strings
// mirror the per-axis costs in internal/domain/universe (axis.go, edge.go), the
// Go side's one description per axis.
const stepLabel = (prefix, base) => (v) => prefix + (axisLevel(v, base) + 1);
const stepCount = (v) => (Number(v) || 0) + 1;
export const TRANSITIONS = [
  { mode: "universe",   axis: "Universe",    label: "universe",   command: "universe",  cost: "5,000 / hop",    costValue: 5000,
    base: "Origin", step: stepLabel("U", "Origin"), backCommand: "universe back", icon: "🌌", dir: [0, 1], badge: "universe", hud: 1,
    what: "A parallel bubble universe with different physical constants (Tegmark Level II).",
    refs: [{ label: "Tegmark multiverse", url: "https://en.wikipedia.org/wiki/Multiverse#Max_Tegmark's_four_levels" }] },
  { mode: "hubble",     axis: "HubbleVolume", label: "Hubble volume", command: "hubble",  cost: "800 / hop",      costValue: 800,
    base: "Local", step: stepLabel("H", "Local"), backCommand: "hubble back", icon: "⤴", dir: [0.866, 0.5], badge: "Hubble", hud: 2,
    what: "The same place in a distant Hubble volume (Tegmark Level I): a region of our own universe beyond the cosmic horizon, with the same physics but different initial conditions, so its history differs, subtly or catastrophically. In reality it is unreachable; here it is one move." },
  { mode: "quantum",    axis: "Quantum",     label: "quantum",    command: "shift",     cost: "20 / hop",       costValue: 20,
    base: "Q0", step: stepLabel("Q", "Q0"), backCommand: "shift back", icon: "⟳", dir: [-0.866, 0.5], badge: "quantum", hud: 3,
    what: "A neighbouring quantum branch: almost identical, but something is subtly different (Everett many-worlds).",
    refs: [{ label: "Many-worlds interpretation", url: "https://en.wikipedia.org/wiki/Many-worlds_interpretation" }] },
  { mode: "math",        axis: "Mathematics", label: "mathematical", command: "mathematical", cost: "50,000 / hop",   costValue: 50000,
    base: "Classical", step: stepLabel("M", "Classical"), backCommand: "mathematical back", icon: "📐", dir: [0.342, 0.940], badge: "math", hud: 0,
    what: "A different mathematical structure — dimensions, logic, or physical law need not match (Tegmark Level IV).",
    refs: [{ label: "Mathematical universe hypothesis", url: "https://en.wikipedia.org/wiki/Mathematical_universe_hypothesis" }] },
  { mode: "simulation", axis: "Simulation",  label: "simulation", command: "simulate",  cost: "10 in · 50 out", costValue: 10,
    base: 0, step: stepCount, backCommand: "simulate back", icon: "⤵", dir: [0.643, 0.766], badge: "sim", hud: 4,
    what: "A nested simulation whose rules can be rewritten. Entering is cheap; leaving means finding an exit.",
    refs: [{ label: "Simulation hypothesis", url: "https://en.wikipedia.org/wiki/Simulation_hypothesis" }] },
  { mode: "consensus",  axis: "Consensus",   label: "consensus",  command: "drift",     cost: "5 / level",      costValue: 5,
    base: 0, step: stepCount, backCommand: "align", icon: "🌀", dir: [-0.342, 0.940], badge: "cons", hud: 5,
    what: "A reality that has drifted from shared consensus; its rules may no longer match the world you left.",
    refs: [{ label: "Consensus reality", url: "https://en.wikipedia.org/wiki/Consensus_reality" }] },
  { mode: "observer",   axis: "Observer",    label: "observer",   command: "observe",   cost: "2 / shift",      costValue: 2,
    base: "Human", step: stepLabel("observer", "Human"), icon: "👁", dir: [-0.643, 0.766], badge: "observer", hud: 6,
    what: "The same reality perceived through another observer (e.g. Bat, Octopus, Machine).",
    refs: [{ label: "Umwelt", url: "https://en.wikipedia.org/wiki/Umwelt" },
           { label: "What Is It Like to Be a Bat?", url: "https://en.wikipedia.org/wiki/What_Is_It_Like_to_Be_a_Bat%3F" }] },
  { mode: "time",       axis: "Time",        label: "time",       command: "time",      cost: "100 / shift",    costValue: 100,
    icon: "⏱",
    what: "The same reality at another point in time." },
];

// DEFAULTS is each named axis's base-reality value (Mathematics: "Classical",
// …), from TRANSITIONS. The counted axes (simulation, consensus) sit at 0.
export const DEFAULTS = Object.fromEntries(
  TRANSITIONS.filter((t) => typeof t.base === "string").map((t) => [t.axis, t.base]),
);

// HUD_AXES lists the axes shown as header chips, in header order.
export const HUD_AXES = TRANSITIONS.filter((t) => t.badge).sort((a, b) => a.hud - b.hud);

// axisActive reports whether a session has left base reality on axis t: a
// counted axis above 0, or a named axis at anything but its base value.
export function axisActive(t, value) {
  return typeof t.base === "number" ? value > t.base : value !== t.base;
}

// TRANSITIONS_BY_COST is the display ordering: the same transitions sorted by
// ascending cost. The user-facing lists (legend and help modal) read from this
// so they always read cheapest-first, while TRANSITIONS keeps its most-exotic
// declaration order for the detector's tie-break.
export const TRANSITIONS_BY_COST = [...TRANSITIONS].sort(
  (a, b) => a.costValue - b.costValue,
);

// Reality-transition legend for the top-right key, derived from the cost-sorted
// view so every row consistently carries its mode, label, and traversal command
// and reads cheapest-first.
export const TRANSITION_LEGEND = TRANSITIONS_BY_COST.map((t) => ({
  mode: t.mode,
  label: t.label,
  command: t.command,
}));

// ── Cost-scaled transition drama ─────────────────────────────────────────────
// A transition's σ cost (TRANSITIONS.costValue) spans orders of magnitude, from
// an observer shift (2) to a mathematical-structure shift (50,000).
// transitionIntensity maps that cost onto a 0–1 "drama" scale on the same log
// curve the edges use (edgeWeight), so how hard a move hits — screen shake, the
// number-storm overlay, and the sound — tracks what it costs. Modes with no cost
// (physical travel, unknown) read as 0, so they get no extra drama.
export const TRANSITION_COST = Object.fromEntries(
  TRANSITIONS.map((t) => [t.mode, t.costValue]),
);
export const INTENSITY_COST_MIN = 2;      // cheapest transition (observer)
export const INTENSITY_COST_MAX = 50000;  // dearest transition (mathematical)
export function transitionIntensity(mode) {
  const c = TRANSITION_COST[mode];
  if (!c || c <= INTENSITY_COST_MIN) return 0;
  const capped = Math.min(INTENSITY_COST_MAX, c);
  return Math.log(capped / INTENSITY_COST_MIN) / Math.log(INTENSITY_COST_MAX / INTENSITY_COST_MIN);
}

// dramaSpec turns an intensity in [0,1] into the concrete animation parameters
// for a transition: how far the screen shakes and for how long, and — for the
// number storm — how many numeric glyphs the structure shatters into, how far
// they fly, and how long the burst-and-reassemble runs. Shake scales with cost
// for every transition, so a dearer move rattles the scene harder. The glyph
// storm is only the mathematical-structure shift's signature, though: the caller
// (triggerEffect) fires it for mode "math" alone, and math runs at full
// intensity, so its glyph fields sit at their maximum. dramaSpec still reports
// the storm eligibility (shatter) once the move is costly enough
// (SHATTER_MIN_INTENSITY); other big moves (Hubble volume, universe) keep the
// cost-scaled shake and their own character effect, with distinct flourishes
// still to be designed rather than borrowing the numbers.
export const SHATTER_MIN_INTENSITY = 0.35;
export const SHAKE_MAX_AMPLITUDE = 26;    // px at full intensity
export const SHATTER_MIN_GLYPHS = 24;     // glyphs at the shatter threshold
export const SHATTER_MAX_GLYPHS = 220;    // glyphs at full intensity (math showcase)
export const SHATTER_MIN_DURATION = 900;  // ms
export const SHATTER_MAX_DURATION = 2200; // ms
export function dramaSpec(intensity) {
  const i = Math.max(0, Math.min(1, intensity));
  const shatter = i >= SHATTER_MIN_INTENSITY;
  return {
    intensity: i,
    shakeAmp: i * SHAKE_MAX_AMPLITUDE,
    shakeDuration: 420 + i * 900,
    shatter,
    glyphs: shatter ? Math.round(SHATTER_MIN_GLYPHS + i * (SHATTER_MAX_GLYPHS - SHATTER_MIN_GLYPHS)) : 0,
    duration: SHATTER_MIN_DURATION + i * (SHATTER_MAX_DURATION - SHATTER_MIN_DURATION),
    spread: 200 + i * 820,   // px the number cloud flings out to
  };
}

// impactVoices is the extra low-end wallop a costly move gets on top of its
// character cue (playSound stacks it in past SHATTER_MIN_INTENSITY): a deep,
// driven sub boom and a short noise crack, both scaled by intensity, so a dear
// transition lands with a physical thud under the number storm. It reuses the
// ordinary voice schema, so the player renders it with no special case.
export function impactVoices(intensity) {
  const i = Math.max(0, Math.min(1, intensity));
  return [
    { type: "sine", freq: 90, freqEnd: 32, gain: 0.5 + i * 0.5, attack: 0.005, release: 0.9 + i * 0.8, drive: 0.4 + i * 0.3 },
    { type: "noise", gain: 0.18 + i * 0.22, attack: 0.005, release: 0.5 + i * 0.4, drive: 0.4, filter: { type: "highpass", freq: 1200, freqEnd: 4000, q: 0.7 } },
  ];
}

// [axis, mode] pairs for detectTransition, derived from TRANSITIONS. A
// transition is detected by diffing a reality axis between snapshots, so the
// ripple fires on the actual state change (button or typed command) and never
// on a failed command or on plain physical travel. Checked most-exotic-first.
export const AXIS_MODE = TRANSITIONS.map((t) => [t.axis, t.mode]);

export function detectTransition(prev, next) {
  if (!prev || !next) return null;
  for (const [axis, mode] of AXIS_MODE) {
    if (String(prev[axis]) !== String(next[axis])) return mode;
  }
  return null;
}

// BACK_COMMAND is the command that steps one level back down each level axis
// (mode → command), from TRANSITIONS.
export const BACK_COMMAND = Object.fromEntries(
  TRANSITIONS.filter((t) => t.backCommand).map((t) => [t.mode, t.backCommand]),
);

// requiredTransition reports which reality transition would move `session`'s
// reality to match a target `node`'s — the first axis that differs, checked
// most-exotic-first. Axes the node doesn't carry (e.g. a NodeSnapshot has no
// Time) are skipped, so they never register as a spurious difference. Returns
// the matching TRANSITIONS entry with `command` set to what you would actually
// type: the forward command when the node is further out along the axis, its
// back command (shift back, align, …) when it is nearer base, with "×N" when
// it takes N steps; for an observer, "observe <that observer>". Returns null
// when the realities already match (the node is reachable by ordinary travel).
export function requiredTransition(session, node) {
  if (!session || !node) return null;
  for (const t of TRANSITIONS) {
    const want = node[t.axis];
    if (want === undefined || want === null || want === "") continue;
    if (String(session[t.axis]) === String(want)) continue;
    if (t.mode === "observer") return { ...t, command: `observe ${want}`, back: false, steps: 1 };
    if (!t.backCommand) return { ...t, back: false, steps: 1 };
    const from = axisLevel(session[t.axis], t.base);
    const to = axisLevel(want, t.base);
    const back = to < from;
    const steps = Math.max(1, Math.abs(to - from));
    const cmd = back ? t.backCommand : t.command;
    return { ...t, command: steps > 1 ? `${cmd} ×${steps}` : cmd, back, steps };
  }
  return null;
}

// journeyStep is the single command that moves `session` one step closer to
// `node`: the reality transition requiredTransition names (one hop of it — a
// "shift ×2" is two "shift" steps), "travel <id>" once the realities match and
// ordinary travel reaches it, or null when there is nothing to do (already
// there) or no way to get there. A double-click on any node repeats it until the
// node is reached, so every "back" command is a click on the reality you left.
export function journeyStep(session, node) {
  if (!session || !node) return null;
  if (session.Location === node.id) return null;
  const t = requiredTransition(session, node);
  if (t) return { command: t.command.replace(/ ×\d+$/, ""), mode: t.mode };
  if (node.reachable) return { command: "travel " + node.id, mode: "travel" };
  return null;
}

// ── Forward moves (ghost nodes) ────────────────────────────────────────────
// Each forward reality transition lands in a place the layout already knows:
// the same location, one level further out along that transition's axis
// (AXIS_DIR), one nesting layer deeper. forwardMoves builds, for the current
// location's NodeSnapshot, a synthetic snapshot of where every forward move
// would land, so the map can draw a "ghost" node there before the reality
// exists. Double-clicking the ghost runs the command, and the real node appears
// in the same spot. Observe and time take a value (a perspective, a date), so
// they are flagged needsInput and placed at their axis's first step; time has
// no layout direction (it never moves a reality's centre), so its ghost sits
// directly behind the current node one layer down.
export const MOVE_ICON = Object.fromEntries(TRANSITIONS.map((t) => [t.mode, t.icon]));
export function forwardMoves(node) {
  if (!node) return [];
  return TRANSITIONS.map((t) => {
    const snap = { ...node };
    if (t.step) snap[t.axis] = t.step(node[t.axis]);
    return {
      mode: t.mode,
      label: t.label,
      command: t.command,
      cost: t.costValue,
      what: t.what,
      icon: MOVE_ICON[t.mode] || "•",
      needsInput: t.mode === "observer" || t.mode === "time",
      depth: (Number(node.Depth) || 0) + 1,
      snapshot: snap,
    };
  });
}

// ghostHidden reports whether a ghost should give way to a real node: a node
// already sits at the ghost's layout home on the same layer (that reality was
// visited before), so the real node — double-clickable via journeyStep — stands
// in for it. Parametric moves (observe, time) always stay, since each value
// leads somewhere different.
export function ghostHidden(ghost, nodes, eps = 1) {
  if (ghost.needsInput) return false;
  for (const n of nodes) {
    if ((n.depth || 0) === ghost.depth && Math.abs(n.tx - ghost.tx) < eps && Math.abs(n.ty - ghost.ty) < eps) return true;
  }
  return false;
}

// ── Physical route preview ─────────────────────────────────────────────────
// The set of travel modes the `travel` command permits — the solid-blue,
// same-reality edges. It mirrors universe.TravelModeVO.IsPhysical() in the Go
// domain, so the client previews exactly the routes the server would let you
// walk. Any other mode (a reality transition, or an unknown one) is not physical.
export const PHYSICAL_MODES = new Set(["walk", "cycle", "drive", "rail", "flight", "orbit", "warp"]);
export function isPhysical(mode) { return PHYSICAL_MODES.has(mode); }

// physicalRoute plans the fewest-hops physical route from `from` to `to` over the
// live EdgeSnapshot list, following only physical edges. It mirrors the domain's
// BFSPathfinder (navigation.FindRoute over physical edges), so the preview a
// hover shows is the same journey a click's `travel` would take. Returns the
// ordered edges of the path, or null when there is no physical route (including
// when from/to are missing or identical).
export function physicalRoute(from, to, edges) {
  if (!from || !to || from === to) return null;
  const adj = new Map();
  for (const e of edges || []) {
    if (!isPhysical(e.Mode)) continue;
    if (!adj.has(e.From)) adj.set(e.From, []);
    adj.get(e.From).push(e);
  }
  const visited = new Set([from]);
  const parentEdge = new Map();
  const queue = [from];
  while (queue.length) {
    const current = queue.shift();
    for (const e of adj.get(current) || []) {
      if (visited.has(e.To)) continue;
      visited.add(e.To);
      parentEdge.set(e.To, e);
      if (e.To === to) {
        const path = [];
        for (let n = to; n !== from; n = parentEdge.get(n).From) path.push(parentEdge.get(n));
        path.reverse();
        return path;
      }
      queue.push(e.To);
    }
  }
  return null;
}

// routeTotals sums a path's cost and distance and counts its hops, mirroring the
// domain's PathCost/PathDistance. A null/empty path totals to zero across the
// board, so callers can render it without a null check.
export function routeTotals(path) {
  const p = path || [];
  let cost = 0, distance = 0;
  for (const e of p) { cost += e.Cost || 0; distance += e.Distance || 0; }
  return { steps: p.length, cost, distance };
}

// Node fills, chosen so the map answers "where can I go?" at a glance:
//   green  — you are here (handled in draw)
//   blue   — reachable now by ordinary travel (click to go)
//   pink   — a different quantum branch (needs 'shift', not travel)
//   grey   — exists, but no travel route from here (needs a reality transition, or has no route)
export const NODE_REACHABLE = "#6ea8ff";
export const NODE_QUANTUM = "#ff5fb0";
export const NODE_UNREACHABLE = "#535d82";

// colorFor picks a node's dot colour: blue when ordinary travel reaches it;
// pink when the only thing in the way is the quantum branch (it is in your
// reality otherwise, so `shift` / `shift back` gets you there); grey for
// anything else out of reach. Pass the node's reality axes (NodeSnapshot
// fields, or the inspector's info object) as `axes` and the live session.
export function colorFor(node, session, axes = node.info || node) {
  if (node.reachable) return NODE_REACHABLE;
  const t = session ? requiredTransition(session, axes) : null;
  return t && t.mode === "quantum" ? NODE_QUANTUM : NODE_UNREACHABLE;
}

// A node's reality nesting depth (NodeSnapshot.Depth from the Go facade) maps to
// a fixed z-layer, so deeper-nested realities stack behind base reality instead
// of scattering. layerZ turns that integer depth into the world-space z the
// layout springs toward each frame (graph.js), while x/y stay force-directed —
// giving stacked shells of increasing depth. Base reality (depth 0) sits on the
// z = 0 plane; missing or non-finite depth falls back to base so a node is never
// flung out of view.
export const LAYER_GAP = 80;
export function layerZ(depth) {
  const d = Number(depth);
  if (!Number.isFinite(d)) return 0;
  return d * LAYER_GAP;
}

// ── Deterministic x/y layout ───────────────────────────────────────────────
//
// z stacks realities by nesting depth (layerZ); x/y used to be purely
// force-directed, which read as haphazard. layoutTarget gives every node a
// fixed home in the x/y plane so the map is ordered and repeatable: the force
// layout then only nudges nodes off that anchor to avoid overlap.
//
// The home has two parts. First a reality centre: each reality axis fans its
// sub-graph out along a fixed direction, scaled by how far that axis has moved
// from base reality, and a reality two steps out sits twice as far as one step.
// Every axis direction points *downward* (into a cone around straight-down), so
// a new reality is always created below its parent — never above it — while the
// horizontal spread keeps the axes apart (Hubble volume leans right, quantum leans
// left, universe goes straight down). Second a physical offset within that
// reality: each place is pinned to a stable angle on a ring around its reality
// centre (derived from the place name), so the *same* place lands in the *same*
// relative spot in every reality, and the reality's home sits dead centre. The
// result: base reality clusters at the origin and each nested reality is its own
// tidy satellite cluster, always fanning downward.

// hashString is a small deterministic FNV-1a hash → an unsigned 32-bit int, so
// the same string always yields the same layout angle/offset across sessions
// and machines. Kept tiny and dependency-free; it is not cryptographic.
export function hashString(value) {
  const s = String(value);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// axisLevel turns a reality-axis value into a signed distance from its base.
// The base value (and empty/undefined) is 0; a plain number or a trailing
// number ("Q1", "H2") is that number; any other label gets a small stable
// offset so distinct named realities still separate instead of colliding.
export function axisLevel(value, base) {
  if (value === undefined || value === null || value === "") return 0;
  if (value === base) return 0;
  const s = String(value);
  const n = Number(s);
  if (Number.isFinite(n)) return n;
  const m = /(\d+)$/.exec(s);
  if (m) return Number(m[1]);
  return 1 + (hashString(s) % 3);
}

// AXIS_DIR is each reality axis's fixed unit layout direction (mode → [dx, dy]),
// from TRANSITIONS. All point downward (world +y, which is screen-down in every
// view), spread evenly across a 30°–150° cone so a new reality always appears
// below its parent yet each axis stays visually distinct: Hubble volume at 30°
// (down and to the right), then simulation, math, universe (straight down),
// consensus, observer, and quantum at 150° (down and to the left). Time has no
// direction: it never moves a reality's centre. The axes are listed in that
// angle order.
export const AXIS_DIR = Object.fromEntries(
  TRANSITIONS.filter((t) => t.dir)
    .sort((a, b) => Math.atan2(a.dir[1], a.dir[0]) - Math.atan2(b.dir[1], b.dir[0]))
    .map((t) => [t.mode, t.dir]),
);
// AXIS_FIELD maps each laid-out axis's mode to its TRANSITIONS entry.
const AXIS_FIELD = Object.fromEntries(TRANSITIONS.map((t) => [t.mode, t]));
// REALITY_SPREAD sets the distance between adjacent reality group centres (each
// reality-transition edge spans one such step), so it is kept small to keep
// those edges short. Its floor is set by the ring on the shallowest downward
// axis (min downward component 0.5, Hubble volume/quantum): REALITY_SPREAD * 0.5 >
// PHYS_RADIUS (= 34), so a new reality always lands below its parent. Keeping
// the reality spheres from overlapping is not its job: separateShells pushes
// overlapping siblings apart sideways once their real sizes are known.
export const REALITY_SPREAD = 104;
export const PHYS_RADIUS = 34;
// CHAIN_STEP / CHAIN_FAN lay an auto-generated chain out as a downward tree from
// its reality centre. Infinite chaining (each generated node is a leaf that
// spawns the next) would otherwise pile every generated node in a reality onto
// the one PHYS_RADIUS ring — an unclickable heap. Instead each step down a chain
// drops the node CHAIN_STEP further down the screen (world +y) and siblings of
// one parent fan CHAIN_FAN world units apart across the x axis. Because y only
// ever *increases* with chain depth, a child never rises above its parent — new
// nodes are always created downward, matching how realities themselves fan down.
// Both are world-unit distances (unlike the reality-axis directions, which are
// unit vectors scaled by REALITY_SPREAD).
export const CHAIN_STEP = 30;
export const CHAIN_FAN = 40;

// realityCenter sums each axis's direction × its level × REALITY_SPREAD, giving
// the x/y anchor for a node's whole reality. Base reality resolves to {0,0}.
export function realityCenter(node) {
  let x = 0, y = 0;
  for (const mode in AXIS_DIR) {
    const t = AXIS_FIELD[mode];
    const level = axisLevel(node[t.axis], t.base);
    const [dx, dy] = AXIS_DIR[mode];
    x += dx * level * REALITY_SPREAD;
    y += dy * level * REALITY_SPREAD;
  }
  return { x, y };
}

// chainIndices splits a location ID into its stable anchor (the seed slug, e.g.
// "well" or "kirkstall-abbey") and the run of numeric chain indices an
// auto-generated expansion appends ("well-1-2-3" → indices ["1","2","3"]). Chain
// indices are the only pure-digit segments in an ID: the anchor slug carries no
// digit-only segment and every reality-axis suffix ("q1", "h1", "c1", …) starts
// with a letter, so a simple digit test cleanly separates the three. A node with
// no chain indices is a named seed place, not a generated chain node.
export function chainIndices(id) {
  const anchorSegs = [];
  const indices = [];
  let seenDigit = false;
  for (const seg of String(id).split("-")) {
    if (/^[0-9]+$/.test(seg)) { seenDigit = true; indices.push(seg); }
    else if (!seenDigit) anchorSegs.push(seg);
  }
  return { anchor: anchorSegs.join("-"), indices };
}

// layoutTarget is the node's full x/y home: its reality centre plus a physical
// offset. The reality's "Home" sits at the centre. A named place rings around it
// at a stable, name-derived angle so the same place occupies the same relative
// position in every reality. An auto-generated chain node instead descends as a
// tree from the centre: y grows one CHAIN_STEP per chain level (strictly
// downward, so a child never rises above its parent — new nodes are created
// downward), while x fans siblings CHAIN_FAN apart. A per-anchor x column and a
// small per-parent x meander keep distinct chains and distinct branches from
// overlapping, so a long chain reads as a spreading downward trail of
// individually clickable nodes rather than a heap on the ring.
export function layoutTarget(node) {
  const c = realityCenter(node);
  const { anchor, indices } = chainIndices(node.ID || "");
  if (indices.length > 0) {
    let dx = ((hashString(anchor) % 201) - 100);
    let dy = PHYS_RADIUS;
    let prefix = anchor;
    for (const idx of indices) {
      const meander = (((hashString(prefix) % 61) - 30) / 30) * (CHAIN_FAN * 0.25);
      dx += (Number(idx) - 1) * CHAIN_FAN + meander;
      dy += CHAIN_STEP;
      prefix += "-" + idx;
    }
    return { x: c.x + dx, y: c.y + dy };
  }
  const place = String(node.Location || node.Name || node.ID || "");
  if (place.trim().toLowerCase() === "home") return c;
  const angle = (hashString(place) % 360) * (Math.PI / 180);
  return { x: c.x + Math.cos(angle) * PHYS_RADIUS, y: c.y + Math.sin(angle) * PHYS_RADIUS };
}

// ── Reality shells (Tegmark nesting) ────────────────────────────────────────
//
// Every node belongs to a stack of nested realities; realityShells turns that
// nesting into translucent *spheres* in world space, which the canvas (render.js
// drawRealityShells) draws behind the graph as their exact projected outline,
// so the structure reads at rest rather than only from the edge colours. Being
// real 3D spheres, they keep a steady size and shape as the camera orbits
// (rather than re-fitting flat rings to the screen every frame). The nesting
// mirrors Tegmark's levels, outermost first:
//   math      — the mathematical structure (Level IV): the outermost sphere.
//   universe  — a bubble universe with different constants (Level II): nested
//               inside its math sphere.
//   hubble    — a distant Hubble volume (Level I): the innermost, drawn with a
//               thin dashed rim and the weakest weight.
// The quantum branch (Everett, Level III) deliberately gets no shell — its
// nodes stay tinted pink (colorFor) instead — so the shells don't drown the map.
//
// Colours match MODE_STYLE so a shell, the transition edges that cross it, and
// the legend never drift. fill is the strength of the sphere's rim glow, line the
// rim stroke alpha, width the stroke width, dash the rim dash pattern.
export const SHELL_STYLE = {
  math:     { rgb: "120,220,200", dash: [],     fill: 0.10, line: 0.42, width: 1.5 },
  universe: { rgb: "178,123,255", dash: [],     fill: 0.10, line: 0.42, width: 1.25 },
  hubble: { rgb: "255,176,64",  dash: [5, 5], fill: 0.04, line: 0.30, width: 1 },
};
// Labels sit centred just above their sphere; when that spot is already taken
// (nested spheres often share a top), each kind walks round the rim from its own
// preferred side — structures the top, universes up-left, Hubble volumes up-right —
// so the labels of shells nested inside one another fan out instead of stacking.
// Angles are screen angles from the sphere's centre.
export const SHELL_LABEL_ANGLE = {
  math: -Math.PI / 2,
  universe: (-3 * Math.PI) / 4,
  hubble: -Math.PI / 4,
};
// The word each kind's label leads with, so "M1" reads as a structure.
export const SHELL_LABEL_KIND = { math: "structure", universe: "universe", hubble: "Hubble volume" };
// SHELL_PAD is the world-unit breathing room between a sphere's rim and the
// centre of its outermost node — enough to clear the node's dot. SHELL_GAP is the
// clearance a parent sphere leaves around a nested child, so nested shells read
// as distinct concentric bands: realityShells grows each outer sphere to enclose
// its inner ones by this margin, so the Tegmark nesting (math ⊃ universe ⊃
// Hubble volume) holds by construction however far a cluster has drifted.
export const SHELL_PAD = 16;
export const SHELL_GAP = 12;
// SHELL_SEPARATION is the clear space separateShells keeps between sibling
// spheres (two structures, two universes in one structure, two Hubble volumes in
// one universe), so neighbours never overlap.
export const SHELL_SEPARATION = 48;
export function shellStyle(kind) { return SHELL_STYLE[kind] || SHELL_STYLE.math; }

// shellAxisValue normalises a reality-axis value into a stable grouping key: an
// empty/missing axis groups with its base value, everything else groups by its
// own string. Only distinctness matters here (unlike axisLevel, which needs a
// distance), so a plain string coercion is enough.
function shellAxisValue(value, base) {
  if (value === undefined || value === null || value === "") return String(base);
  return String(value);
}

// shellKeys returns the keys of the three shells a node belongs to (its math,
// universe and Hubble-volume shells), matching the shell.key realityShells assigns.
// Distinct values are joined with a NUL so they can never collide.
export function shellKeys(node) {
  const m = shellAxisValue(node.Mathematics, DEFAULTS.Mathematics);
  const u = shellAxisValue(node.Universe, DEFAULTS.Universe);
  const t = shellAxisValue(node.HubbleVolume, DEFAULTS.HubbleVolume);
  return { math: m, universe: m + "\u0000" + u, hubble: m + "\u0000" + u + "\u0000" + t };
}

// buildShell turns a group of member items (each carrying its world point p) into
// one sphere descriptor: the centroid centre (cx, cy, cz), an enclosing radius,
// and the nesting info the drawer and legend read. Radius is the 3D distance to
// the farthest member plus SHELL_PAD, so the sphere always encloses every member
// wherever it sits. realityShells then grows it further so it also encloses any
// nested child spheres. label is the reality version the shell denotes (its
// maths / universe / Hubble-volume name). key identifies the shell and parentKey its
// enclosing shell ("" for a structure, which has none).
function buildShell(kind, depth, members) {
  let cx = 0, cy = 0, cz = 0;
  for (const m of members) { cx += m.p.x; cy += m.p.y; cz += m.p.z; }
  cx /= members.length; cy /= members.length; cz /= members.length;
  let radius = 0;
  for (const m of members) {
    const d = Math.hypot(m.p.x - cx, m.p.y - cy, m.p.z - cz);
    if (d > radius) radius = d;
  }
  radius += SHELL_PAD;
  const first = members[0];
  const keys = first.keys;
  const label = kind === "math" ? first.math : kind === "universe" ? first.universe : first.hubble;
  return {
    kind, depth, cx, cy, cz, radius, count: members.length, label,
    key: keys[kind],
    parentKey: kind === "math" ? "" : kind === "universe" ? keys.math : keys.universe,
    math: first.math,
    universe: kind === "math" ? undefined : first.universe,
    hubble: kind === "hubble" ? first.hubble : undefined,
  };
}

// shellGroups buckets the items by their key for one level and returns one shell
// per bucket.
function shellGroups(items, kind, depth) {
  const groups = new Map();
  for (const it of items) {
    const key = it.keys[kind];
    let g = groups.get(key);
    if (!g) { g = []; groups.set(key, g); }
    g.push(it);
  }
  return [...groups.values()].map((members) => buildShell(kind, depth, members));
}

// encloseChildren grows every parent sphere's radius until it also contains each
// of its children with SHELL_GAP clearance, so a nested shell can never poke
// outside its parent however far the child's cluster sits from the parent's
// centroid. This is what makes math ⊃ universe ⊃ Hubble volume hold by construction.
function encloseChildren(parents, children) {
  const byKey = new Map();
  for (const p of parents) byKey.set(p.key, p);
  for (const c of children) {
    const p = byKey.get(c.parentKey);
    if (!p) continue;
    const need = Math.hypot(c.cx - p.cx, c.cy - p.cy, c.cz - p.cz) + c.radius + SHELL_GAP;
    if (need > p.radius) p.radius = need;
  }
}

// realityShells is the pure grouping behind the map's nested spheres: it takes
// the NodeSnapshot-shaped nodes and returns the sphere descriptors render.js draws.
// By default each node's position is its layout home (layoutTarget for x/y,
// layerZ(depth) for z); pass posOf(node) -> {x, y, z} to measure from live
// positions instead (render.js hands in each node's force-settled point), so a
// sphere grows to enclose the actual rendered nodes. Nodes are bucketed at three
// levels — by math (Level IV), by (math, universe) (Level II) and by
// (math, universe, Hubble volume) (Level I). The inner spheres are built first, then
// each outer sphere is grown to enclose its children (encloseChildren). The
// result is sorted outermost-first so the caller paints big faint spheres behind
// the nested ones. An empty input returns an empty list.
export function realityShells(nodes, posOf) {
  const arr = [...nodes];
  if (!arr.length) return [];
  const at = typeof posOf === "function" ? posOf : null;
  const items = arr.map((n) => {
    const p = at ? at(n) : layoutTarget(n);
    const z = at && Number.isFinite(p.z) ? p.z : layerZ(n.Depth);
    return {
      p: { x: p.x, y: p.y, z },
      keys: shellKeys(n),
      math: shellAxisValue(n.Mathematics, DEFAULTS.Mathematics),
      universe: shellAxisValue(n.Universe, DEFAULTS.Universe),
      hubble: shellAxisValue(n.HubbleVolume, DEFAULTS.HubbleVolume),
    };
  });
  const hubble = shellGroups(items, "hubble", 2);
  const universe = shellGroups(items, "universe", 1);
  const math = shellGroups(items, "math", 0);
  encloseChildren(universe, hubble);
  encloseChildren(math, universe);
  return [...math, ...universe, ...hubble].sort((a, b) => a.depth - b.depth);
}

// ── Shell spacing ─────────────────────────────────────────────────────────────
//
// The deterministic layout places each reality from its axis levels alone, so it
// can't know how big its neighbours have grown: two sibling structures (or two
// universes in one structure) end up with overlapping spheres once a few
// realities have been explored inside them. separateShells fixes that after the
// fact. It keeps a sideways (world x) offset per shell; a node's layout home is
// shifted by the sum of its three shells' offsets (shellOffsetX), so moving a
// shell carries everything nested inside it along. Each pass measures the
// spheres at the offset homes and pushes every overlapping pair of *siblings*
// apart along x, half each, until all siblings clear one another by
// SHELL_SEPARATION.
//
// Overlap is measured in the x/z plane — the plane the default Ladder view looks
// at (x across, nesting depth down) — and the push is purely along x, so siblings
// spread side by side like a family tree: separated on screen in the Ladder view
// and in the top-down view alike, and never shoved up or down out of their
// depth layer. Offsets persist between calls, so existing spheres stay put when a
// new reality appears and only move as far as needed to make room.

// shellOffsetX is the total sideways shift for a node from its shells' offsets.
export function shellOffsetX(keys, offsets) {
  return (offsets.get(keys.math) || 0) + (offsets.get(keys.universe) || 0) + (offsets.get(keys.hubble) || 0);
}

// overlappingSiblings returns each pair of sibling shells (same kind, same
// parent) whose spheres overlap in the x/z plane with less than gap clearance,
// with the extra separation each pair needs.
export function overlappingSiblings(shells, gap = SHELL_SEPARATION) {
  const byParent = new Map();
  for (const s of shells) {
    const k = s.kind + "\u0001" + s.parentKey;
    let g = byParent.get(k);
    if (!g) { g = []; byParent.set(k, g); }
    g.push(s);
  }
  const out = [];
  for (const g of byParent.values()) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const a = g[i], b = g[j];
        const d = Math.hypot(b.cx - a.cx, b.cz - a.cz);
        const need = a.radius + b.radius + gap - d;
        if (need > 1e-6) out.push({ a, b, need });
      }
    }
  }
  return out;
}

// separateShells nudges shell offsets (a Map of shell key → world-x offset,
// updated in place and returned) until no sibling spheres overlap, or maxIter
// passes have run. Pairs move apart along x in the direction they already lie
// (by key hash when they are level), so the arrangement is stable and repeatable.
export function separateShells(nodes, offsets = new Map(), maxIter = 80, gap = SHELL_SEPARATION) {
  const arr = [...nodes];
  if (!arr.length) return offsets;
  const homes = arr.map((n) => ({ n, h: layoutTarget(n), z: layerZ(n.Depth), keys: shellKeys(n) }));
  const byNode = new Map(homes.map((it) => [it.n, it]));
  const posOf = (n) => {
    const it = byNode.get(n);
    return { x: it.h.x + shellOffsetX(it.keys, offsets), y: it.h.y, z: it.z };
  };
  for (let iter = 0; iter < maxIter; iter++) {
    const pairs = overlappingSiblings(realityShells(arr, posOf), gap);
    if (!pairs.length) break;
    for (const { a, b, need } of pairs) {
      let dir = Math.sign(b.cx - a.cx);
      if (Math.abs(b.cx - a.cx) < 1e-6) dir = hashString(b.key) >= hashString(a.key) ? 1 : -1;
      // Push a little past what is needed so a pass that also widens a parent
      // doesn't leave the pair grazing; convergence then takes a few passes.
      const step = (need / 2) * 1.05 + 0.5;
      offsets.set(a.key, (offsets.get(a.key) || 0) - dir * step);
      offsets.set(b.key, (offsets.get(b.key) || 0) + dir * step);
    }
  }
  return offsets;
}

// shellSilhouette returns the exact on-screen outline of a sphere (centre c,
// radius r in world units) under the camera: the sphere's rim, the circle where
// lines of sight graze it, sampled into segments points and projected. Under
// perspective that outline is an ellipse rather than a circle; tracing it means
// every point inside the sphere projects inside the outline at any angle. Also
// returns the projected centre and the largest outline radius (for gradients and
// label sizing). Returns null when the camera is inside or nearly inside the
// sphere, or the rim crosses behind the camera, since no outline can be drawn.
export function shellSilhouette(c, r, cam, width, height, axes = cameraAxes(cam), segments = 48) {
  const C = toCamera(c, cam, axes);
  const d2 = C.x * C.x + C.y * C.y + C.z * C.z;
  const d = Math.sqrt(d2);
  if (!(d > r * 1.02)) return null;
  const s = 1 - (r * r) / d2;
  const Q = { x: C.x * s, y: C.y * s, z: C.z * s };
  const rho = r * Math.sqrt(s);
  // Orthonormal basis (u, v) for the rim's plane, perpendicular to C.
  const n = { x: C.x / d, y: C.y / d, z: C.z / d };
  const ref = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  let u = { x: ref.y * n.z - ref.z * n.y, y: ref.z * n.x - ref.x * n.z, z: ref.x * n.y - ref.y * n.x };
  const ul = Math.hypot(u.x, u.y, u.z);
  u = { x: u.x / ul, y: u.y / ul, z: u.z / ul };
  const v = { x: n.y * u.z - n.z * u.y, y: n.z * u.x - n.x * u.z, z: n.x * u.y - n.y * u.x };
  const f = focalLength(height);
  const points = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const ct = Math.cos(t) * rho, st = Math.sin(t) * rho;
    const P = { x: Q.x + u.x * ct + v.x * st, y: Q.y + u.y * ct + v.y * st, z: Q.z + u.z * ct + v.z * st };
    if (P.z < CAM_NEAR) return null;
    points.push({ x: width / 2 + (P.x * f) / P.z, y: height / 2 + (P.y * f) / P.z });
  }
  if (C.z < CAM_NEAR) return null;
  const cx = width / 2 + (C.x * f) / C.z, cy = height / 2 + (C.y * f) / C.z;
  let radius = 0;
  for (const p of points) radius = Math.max(radius, Math.hypot(p.x - cx, p.y - cy));
  return { points, cx, cy, radius };
}

// rimPoint picks the outline point that lies furthest in the screen direction
// angle from the centre — where a shell's label is anchored.
export function rimPoint(sil, angle) {
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let best = null, bestDot = -Infinity;
  for (const p of sil.points) {
    const dot = (p.x - sil.cx) * dx + (p.y - sil.cy) * dy;
    if (dot > bestDot) { bestDot = dot; best = p; }
  }
  return best;
}

// labelsOverlap reports whether two axis-aligned label boxes ({x, y, w, h})
// intersect, for the map's greedy label decluttering.
export function labelsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// ── Orbit camera (galaxy-map style navigation) ─────────────────────────────
//
// The map is viewed through a free orbit camera, modelled on space-sim galaxy
// maps: the camera always looks at a *focus point* (cam.target, drawn as the
// reticle at the canvas centre) from cam.dist away, at a heading (yaw, about the
// world z axis) and a tilt (pitch). Every interaction moves one of those four
// things:
//
//   - orbit  (left-drag, Q/E, Z/X)   spins yaw/pitch about the focus point
//   - pan    (right-drag, WASD, R/F) slides the focus point itself
//   - zoom   (wheel, +/-)            scales dist, anchored under the cursor
//   - focus  (click a node, search)  flies the focus point onto a node
//
// Because pan and keyboard speeds are proportional to dist, one drag or one
// second of W crosses the same fraction of the screen whether you are zoomed in
// on a single street or pulled out over thousands of realities, which is what
// keeps a rapidly-growing map navigable. dist ranges over many orders of
// magnitude (CAM_MIN_DIST..CAM_MAX_DIST), so zoom is applied multiplicatively.
//
// World axes: the layout lives in the x/y plane (the "ground" the keyboard moves
// across) and z is nesting depth (layerZ), so R/F rise toward base reality and
// fall into deeper realities. pitch 0 looks straight down the z axis (top-down
// onto the x/y plane, base reality nearest); pitch -π/2 looks along the plane
// with depth running down the screen (the Ladder view). Pitch is clamped inside
// that range so base reality always reads as "up".
//
// Camera-space coordinates: x right, y down the screen, z away from the camera.
// A world point at the focus projects to the canvas centre at depth cam.dist.

export const CAM_FOV = (50 * Math.PI) / 180; // vertical field of view
export const CAM_NEAR = 1;                   // camera-space depth clip plane
export const CAM_MIN_DIST = 20;
export const CAM_MAX_DIST = 5e7;
export const CAM_PITCH_MIN = -Math.PI / 2 + 0.03; // just short of edge-on
export const CAM_PITCH_MAX = 0;                    // straight down
export const ORBIT_SPEED = 0.006;            // radians per dragged pixel
// LADDER_VIEW is the opening angle: side-on, with nesting depth running down
// the screen and base reality at the top.
export const LADDER_VIEW = { yaw: 0, pitch: -1.42 };

// focalLength is the projection's focal length in CSS px for a canvas of the
// given height: a world unit at camera depth z spans focalLength/z pixels.
export function focalLength(height) {
  return height / (2 * Math.tan(CAM_FOV / 2));
}

export function clampDist(d) {
  if (!Number.isFinite(d)) return CAM_MAX_DIST;
  return Math.min(CAM_MAX_DIST, Math.max(CAM_MIN_DIST, d));
}

export function clampPitch(p) {
  if (!Number.isFinite(p)) return LADDER_VIEW.pitch;
  return Math.min(CAM_PITCH_MAX, Math.max(CAM_PITCH_MIN, p));
}

// cameraAxes returns the camera basis in world coordinates: right (screen +x),
// down (screen +y), forward (into the screen), and ground — the direction on the
// x/y plane that moves *up* the screen, which is what W/S travel along.
export function cameraAxes(cam) {
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  return {
    right: { x: cy, y: sy, z: 0 },
    down: { x: -sy * cp, y: cy * cp, z: -sp },
    forward: { x: -sy * sp, y: cy * sp, z: cp },
    ground: { x: sy, y: -cy, z: 0 },
  };
}

const dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

// toCamera maps a world point into camera space (x right, y down, z depth from
// the camera). Pass precomputed axes when projecting many points per frame.
export function toCamera(p, cam, axes = cameraAxes(cam)) {
  const t = cam.target;
  const rel = { x: (p.x || 0) - t.x, y: (p.y || 0) - t.y, z: (p.z || 0) - t.z };
  return {
    x: dot3(rel, axes.right),
    y: dot3(rel, axes.down),
    z: cam.dist + dot3(rel, axes.forward),
  };
}

// project maps a world point to the screen. It returns the screen position, the
// camera-space depth (used for painter's ordering and the depth fade), k — the
// on-screen pixels per world unit at that depth, which sizes dots and labels —
// and visible: false for a point at or behind the near plane, which callers skip
// (it has no meaningful screen position, so x/y are NaN).
export function project(p, cam, width, height, axes = cameraAxes(cam)) {
  const c = toCamera(p, cam, axes);
  if (!(c.z >= CAM_NEAR)) return { x: NaN, y: NaN, depth: c.z, k: 0, visible: false };
  const k = focalLength(height) / c.z;
  return { x: width / 2 + c.x * k, y: height / 2 + c.y * k, depth: c.z, k, visible: true };
}

// projectCameraPoint is project() for a point already in camera space (used by
// the clipped grid/stalk segments). The point must be in front of the near plane.
export function projectCameraPoint(c, width, height) {
  const k = focalLength(height) / c.z;
  return { x: width / 2 + c.x * k, y: height / 2 + c.y * k };
}

// clipSegment clips a camera-space segment against the near plane, returning
// the visible part as [a, b] or null when it lies wholly behind the camera, so
// long lines (the grid) can be drawn even when one end swings behind the eye.
export function clipSegment(a, b, near = CAM_NEAR) {
  const ina = a.z >= near, inb = b.z >= near;
  if (ina && inb) return [a, b];
  if (!ina && !inb) return null;
  const t = (near - a.z) / (b.z - a.z);
  const m = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: near };
  return ina ? [a, m] : [m, b];
}

// worldPerPixel is how many world units one screen pixel spans at the focus
// depth — the conversion behind distance-scaled panning.
export function worldPerPixel(cam, height) {
  return cam.dist / focalLength(height);
}

// screenToFocusPlane returns the world point under screen (sx, sy) on the plane
// through the focus point that faces the camera.
export function screenToFocusPlane(sx, sy, cam, width, height) {
  const u = worldPerPixel(cam, height);
  const dx = (sx - width / 2) * u, dy = (sy - height / 2) * u;
  const { right, down } = cameraAxes(cam);
  const t = cam.target;
  return {
    x: t.x + right.x * dx + down.x * dy,
    y: t.y + right.y * dx + down.y * dy,
    z: t.z + right.z * dx + down.z * dy,
  };
}

// panCamera drags the map by a screen delta: the focus point moves opposite the
// pointer in the camera plane, scaled so the content under the pointer tracks
// it exactly at the focus depth ("grab and drag"), at any zoom.
export function panCamera(cam, dx, dy, height) {
  const u = worldPerPixel(cam, height);
  const { right, down } = cameraAxes(cam);
  const t = cam.target;
  return {
    ...cam,
    target: {
      x: t.x - (right.x * dx + down.x * dy) * u,
      y: t.y - (right.y * dx + down.y * dy) * u,
      z: t.z - (right.z * dx + down.z * dy) * u,
    },
  };
}

// orbitCamera turns the camera about the focus point by a dragged screen delta:
// horizontal motion turns the heading (the near side of the map follows the
// pointer), vertical motion tilts between Ladder (edge-on) and top-down.
export function orbitCamera(cam, dx, dy, speed = ORBIT_SPEED) {
  return { ...cam, yaw: cam.yaw + dx * speed, pitch: clampPitch(cam.pitch + dy * speed) };
}

// zoomCamera scales the camera distance by factor (<1 zooms in), clamped to the
// dist range, and slides the focus so the world point under the cursor (sx, sy)
// stays under the cursor — the zoom homes in on whatever you are pointing at.
export function zoomCamera(cam, factor, sx, sy, width, height) {
  const dist = clampDist(cam.dist * factor);
  const applied = dist / cam.dist;
  const anchor = screenToFocusPlane(sx, sy, cam, width, height);
  const t = cam.target;
  return {
    ...cam,
    dist,
    target: {
      x: t.x + (anchor.x - t.x) * (1 - applied),
      y: t.y + (anchor.y - t.y) * (1 - applied),
      z: t.z + (anchor.z - t.z) * (1 - applied),
    },
  };
}

// moveFocus slides the focus point by keyboard intent: forward/strafe across the
// x/y ground plane relative to the current heading (so W always heads "up the
// screen"), rise along z (positive rises toward base reality, which sits at
// lower z). amount is in world units — callers pass speed × dist × dt so key
// movement is zoom-relative like panning.
export function moveFocus(cam, forward, strafe, rise, amount) {
  const { right, ground } = cameraAxes(cam);
  const t = cam.target;
  return {
    ...cam,
    target: {
      x: t.x + (ground.x * forward + right.x * strafe) * amount,
      y: t.y + (ground.y * forward + right.y * strafe) * amount,
      z: t.z - rise * amount,
    },
  };
}

// frameSphere returns the {target, dist} that fits every point within the view
// at *any* heading: the focus goes on the points' centroid and the distance is
// set so their bounding sphere fills the narrower field of view, less margin
// (the fraction of the screen left empty around it). minRadius floors the
// sphere so a single node or a tight cluster frames at a steady, moderate zoom
// instead of diving all the way in. Being view-independent, it can never be
// thrown by a perspective outlier, and the camera never ends up inside the
// content. An empty set returns null.
export const FIT_MARGIN = 0.1;
export const FIT_GROUP_MARGIN = 0.55;
export const FIT_GROUP_MIN_RADIUS = 128;
export function frameSphere(points, width, height, margin = FIT_MARGIN, minRadius = 0) {
  const arr = [...points];
  if (!arr.length) return null;
  let cx = 0, cy = 0, cz = 0;
  for (const p of arr) { cx += p.x || 0; cy += p.y || 0; cz += p.z || 0; }
  cx /= arr.length; cy /= arr.length; cz /= arr.length;
  let r = 0;
  for (const p of arr) {
    const d = Math.hypot((p.x || 0) - cx, (p.y || 0) - cy, (p.z || 0) - cz);
    if (d > r) r = d;
  }
  r = Math.max(r, minRadius, 1);
  const halfV = CAM_FOV / 2;
  const aspect = width > 0 && height > 0 ? width / height : 1;
  const halfH = Math.atan(Math.tan(halfV) * aspect);
  const half = Math.min(halfV, halfH);
  const dist = clampDist(r / (Math.sin(half) * Math.max(1 - margin, 0.05)));
  return { target: { x: cx, y: cy, z: cz }, dist };
}

// gridSpacing picks the reference grid's cell size for a camera distance: a
// power of ten in (dist/40, dist/4], so the grid keeps a similar on-screen
// density at every zoom and snaps between scales as you zoom.
export function gridSpacing(dist) {
  const d = Math.max(dist, 1e-6);
  return Math.pow(10, Math.floor(Math.log10(d * 0.25)));
}

// angleLerp interpolates between two angles along the shorter way round, so a
// camera flight never spins the long way to reach a preset heading.
export function angleLerp(a, b, t) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

// edgeIndicator places the off-screen "you are here" marker. Given a direction
// from the canvas centre (dx, dy — for a point behind the camera, its
// camera-space x/y), it returns the point on the canvas border, inset by pad,
// along that ray, plus the ray's angle. Callers only use it for points that are
// off screen; a zero direction returns null.
export function edgeIndicator(dx, dy, width, height, pad = 24) {
  if (!(Math.abs(dx) > 0 || Math.abs(dy) > 0)) return null;
  const ox = width / 2, oy = height / 2;
  const sx = dx !== 0 ? (width / 2 - pad) / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? (height / 2 - pad) / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: ox + dx * s, y: oy + dy * s, angle: Math.atan2(dy, dx) };
}

// searchNodes ranks nodes against a free-text query for the map's search box:
// an exact name or ID match first, then a name/ID prefix, then a word prefix
// inside the name, then any substring; ties go to the shorter (more specific)
// name. Case-insensitive. Each node needs {id, name}. Returns at most limit.
export function searchNodes(nodes, query, limit = 20) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const scored = [];
  for (const n of nodes) {
    const name = String(n.name || "").toLowerCase();
    const id = String(n.id || "").toLowerCase();
    let score;
    if (name === q || id === q) score = 0;
    else if (name.startsWith(q) || id.startsWith(q)) score = 1;
    else if (name.split(/[\s()\-_/.:@]+/).some((w) => w && w.startsWith(q))) score = 2;
    else if (name.includes(q) || id.includes(q)) score = 3;
    else continue;
    scored.push({ n, score, len: name.length });
  }
  scored.sort((a, b) => a.score - b.score || a.len - b.len);
  return scored.slice(0, limit).map((s) => s.n);
}

// depthAlpha maps a node's projected depth to an opacity so nodes further from
// the camera fade out, keeping a busy map readable. The fade is *relative* to
// the depth range currently on screen (min/max of the drawn nodes) rather than
// absolute: the raw perspective spread is tiny (the node cloud is shallow next
// to the focal length), so an absolute falloff is imperceptible. The nearest
// node is fully opaque and the farthest is floored at MIN_DEPTH_ALPHA — still
// visible, never gone — with a linear ramp between. A flat set (no spread)
// stays fully opaque.
export const MIN_DEPTH_ALPHA = 0.3;
export function depthAlpha(depth, minDepth, maxDepth) {
  if (!(maxDepth > minDepth)) return 1;
  let t = (depth - minDepth) / (maxDepth - minDepth); // 0 = nearest, 1 = farthest
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - t * (1 - MIN_DEPTH_ALPHA);
}

// abbreviateLabel shortens a node name for the map so labels stay compact until
// the node is hovered (render.js reveals the full name then). Names within the
// limit are returned unchanged; longer ones are cut to LABEL_MAX characters with
// a trailing ellipsis (which counts toward the limit) so the map doesn't clutter
// as names grow.
export const LABEL_MAX = 14;
export function abbreviateLabel(name, max = LABEL_MAX) {
  if (typeof name !== "string") return "";
  if (name.length <= max) return name;
  if (max <= 1) return name.slice(0, Math.max(max, 0));
  return name.slice(0, max - 1) + "\u2026";
}

// escapeHtml keeps values that end up in innerHTML — a free-form observer name
// the user typed, or any server-provided label — from being interpreted as
// markup. Non-string input is coerced to a string first.
export const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

// placeName drops the reality shells from a place's name ("Station (Q2)
// (sim:1)" → "Station"), for views whose notes already say which reality you
// are in. Parenthesised text that is not a shell is part of the name.
const SHELL = /^(?:[QHUM]\d+|consensus \d+|sim:\d+|observer .+|\d{4}-\d\d-\d\dT[\d:]+Z)$/;
export function placeName(name) {
  let s = String(name || "");
  for (let m; (m = / \(([^()]*)\)$/.exec(s)) && SHELL.test(m[1]);) s = s.slice(0, m.index);
  return s;
}
