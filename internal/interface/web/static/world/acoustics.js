// @ts-check
// Onto Reality Map — how footsteps and places sound (used by ambience.js):
// what a step is made of on each surface, and the echo of each kind of
// space. Plain data and one function, so tests can read them without a
// browser.

// STEPS are what a footstep is made of on each surface: bursts of noise,
// each [frequency, length (s), volume, delay (s), filter].
export const STEPS = {
  grass: [[700, 0.08, 0.1], [2600, 0.05, 0.03, 0.015, "highpass"]],
  "wet-grass": [[600, 0.1, 0.11], [2200, 0.07, 0.05, 0.01, "bandpass"]],
  leaves: [[3000, 0.03, 0.06, 0, "bandpass"], [2400, 0.03, 0.05, 0.025, "bandpass"], [3600, 0.03, 0.04, 0.05, "bandpass"], [600, 0.06, 0.06]],
  mud: [[300, 0.16, 0.16], [650, 0.1, 0.07, 0.06, "bandpass"]],
  paving: [[1800, 0.05, 0.15, 0, "bandpass"], [220, 0.06, 0.16]],
  "wet-paving": [[1800, 0.05, 0.13, 0, "bandpass"], [220, 0.06, 0.15], [2800, 0.09, 0.07, 0.01, "highpass"]],
  stone: [[2400, 0.04, 0.17, 0, "bandpass"], [260, 0.05, 0.2]],
  water: [[1400, 0.14, 0.18, 0, "bandpass"], [500, 0.22, 0.1, 0.03]],
  snow: [[500, 0.09, 0.2], [4200, 0.06, 0.035, 0.01, "highpass"]],
};

// GAITS change a step for the body taking it (bodies.js): how loud (vol),
// how high (pitch), and what it adds: a dog's claws ticking, a spider's
// many feet, a machine's clank. "foot" is a person's step, unchanged.
export const GAITS = {
  foot: { vol: 1, pitch: 1 },
  "small-foot": { vol: 0.7, pitch: 1.25 },
  paw: { vol: 0.6, pitch: 1.3, add: [[4200, 0.015, 0.035, 0.01, "highpass"], [4400, 0.015, 0.03, 0.05, "highpass"]] },
  "soft-paw": { vol: 0.25, pitch: 1.4 },
  skitter: { vol: 0, pitch: 1, add: [[5200, 0.012, 0.02, 0, "highpass"], [4800, 0.012, 0.018, 0.025, "highpass"], [5600, 0.012, 0.02, 0.05, "highpass"], [5000, 0.012, 0.016, 0.075, "highpass"]] },
  click: { vol: 0.2, pitch: 1.5, add: [[3800, 0.01, 0.05, 0, "bandpass"]] },
  squelch: { vol: 0.4, pitch: 0.6, add: [[450, 0.14, 0.08, 0.02, "bandpass"]] },
  clank: { vol: 0.8, pitch: 0.8, add: [[1200, 0.12, 0.08, 0, "bandpass"], [2400, 0.08, 0.05, 0.02, "bandpass"]] },
};

// SPACES are how a place sounds round what is made in it: how long its
// echo rings (decay, s: none out in the open), how loud the echo is
// against the sound itself (wet), a gap before it comes back (pre, s: the
// far wall), and how much of its brightness the walls take (dull, 0 to 1).
export const SPACES = {
  open: { decay: 0, wet: 0 },
  street: { decay: 0.45, wet: 0.12, pre: 0.03, dull: 0.4 },
  well: { decay: 1.8, wet: 0.55, pre: 0.012, dull: 0.2 },
  cellar: { decay: 0.7, wet: 0.3, pre: 0.008, dull: 0.5 },
  tunnels: { decay: 1.5, wet: 0.45, pre: 0.02, dull: 0.3 },
  cavern: { decay: 3.2, wet: 0.6, pre: 0.06, dull: 0.35 },
};

// echoOf makes the sound of a space ringing, for a convolver: noise dying
// away over its decay, after its gap, losing its brightness as it goes.
export function echoOf(ctx, s) {
  const rate = ctx.sampleRate, len = Math.ceil(rate * (s.decay + (s.pre || 0))), start = Math.floor(rate * (s.pre || 0));
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = start; i < len; i++) {
      const p = (i - start) / (len - start);
      const n = Math.random() * 2 - 1;
      const smooth = Math.min(0.95, (s.dull || 0) + p * 0.6); // darker as it dies
      lp = lp * smooth + n * (1 - smooth);
      d[i] = lp * Math.pow(1 - p, 2.2);
    }
  }
  return buf;
}
