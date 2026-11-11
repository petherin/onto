// @ts-check
// Onto Reality Map — the per-transition canvas animations and the screen shake a
// costly transition sets off.

import { dramaSpec, effectSpec, modeStyle } from "../logic.js";
import { canvas, ctx } from "./dom.js";
import { nodes } from "./graph.js";
import { fxScale, screenOf } from "./camera.js";

// ── Transition animation ─────────────────────────────────────────────────────
// detectTransition (logic.js) diffs a reality axis between snapshots; when it
// reports a change we queue an effect. Each transition plays its own
// character-matched animation (effectSpec picks the kind + duration): a universe
// shift fades reality to black and back, a quantum shift flickers through
// superposed ghosts, an observer shift blinks new eyes open, and so on. The
// colour always comes from that transition's modeStyle, so the effect matches
// the edges and the legend.
const effects = [];

// triggerEffect queues a transition's animation. Every transition plays its own
// character-matched effect (effectSpec), and a costly one — scaled by its σ cost
// via transitionIntensity/dramaSpec — also shakes the screen, harder the dearer
// the move, so cheap shifts get a near-zero shake and keep their quiet character.
// The number-storm overlay that bursts the old structure apart and reassembles
// it as the new one is the mathematical-structure shift's signature alone: it
// fires only for mode "math" (at full intensity), so other big moves (Hubble volume,
// universe) still shake with cost but don't borrow the numbers — their own
// dramatic flourishes are still to be designed.
export function triggerEffect(mode, intensity = 0) {
  const now = performance.now();
  const { kind, duration } = effectSpec(mode);
  effects.push({ mode, kind, duration, start: now });
  const drama = dramaSpec(intensity);
  triggerShake(drama.shakeAmp, drama.shakeDuration);
  if (mode === "math" && drama.shatter) {
    effects.push({ mode, kind: "shatter", duration: drama.duration, start: now, drama, particles: null });
  }
}

// ── Screen shake ─────────────────────────────────────────────────────────────
// A costly transition rattles the canvas. triggerShake arms a decaying jitter
// scaled by the move's intensity (dramaSpec); shakeOffset returns the current
// frame's offset (or null once spent) for draw() to translate the whole scene
// by. The amplitude eases out (squared decay) so the world settles rather than
// stopping dead. A near-zero amplitude (a cheap shift) arms nothing.
let shake = null;

function triggerShake(amp, duration) {
  if (amp <= 0.1) return;
  shake = { start: performance.now(), duration, amp };
}

export function shakeOffset() {
  if (!shake) return null;
  const p = (performance.now() - shake.start) / shake.duration;
  if (p >= 1) { shake = null; return null; }
  const a = shake.amp * (1 - p) * (1 - p);
  return { x: (Math.random() * 2 - 1) * a, y: (Math.random() * 2 - 1) * a };
}

// ── Transition effects: per-frame renderers ──────────────────────────────────

// drawEffects advances each active transition and hands it to the renderer for
// its kind (EFFECT_RENDERERS), passing normalised progress t in [0,1), the
// transition's rgb, the screen-space origin (the current location), and the
// canvas size. Finished effects are dropped. Called every frame from draw().
export function drawEffects(curId) {
  if (!effects.length) return;
  const now = performance.now();
  const node = curId ? nodes.get(curId) : null;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const origin = screenOf(node);
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    const t = (now - e.start) / e.duration;
    if (t >= 1) { effects.splice(i, 1); continue; }
    const render = EFFECT_RENDERERS[e.kind] || EFFECT_RENDERERS.ripple;
    ctx.save();
    render(t, modeStyle(e.mode).rgb, origin, w, h, e);
    ctx.restore();
  }
}

// Each renderer draws one transition for progress t in [0,1). They run inside a
// ctx.save()/restore() so they can set alpha, line styles, and clips freely.
//
// buildShatter creates the one-off cloud of glyphs the mathematical-structure
// shift shatters into: each glyph gets a random outward direction and distance
// (scaled by the move's spread), a spin, a size (bigger at full intensity, which
// is where the math shift runs), a short numeric-or-symbolic token, and a target
// node on the new structure — sampled from the live graph with a small
// offset — to reassemble onto. A per-glyph launch delay staggers the burst so
// the explosion ripples out rather than leaving all at once. With no nodes yet
// it falls back to the origin, so the storm still resolves to where you are.
function buildShatter(drama) {
  const ids = [...nodes.keys()];
  const out = [];
  for (let k = 0; k < drama.glyphs; k++) {
    out.push({
      angle: Math.random() * Math.PI * 2,
      dist: drama.spread * (0.35 + Math.random() * 0.65),
      spin: (Math.random() * 2 - 1) * Math.PI * 2,
      size: 14 + Math.random() * (14 + drama.intensity * 30),
      delay: Math.random() * 0.12,
      glyph: shatterGlyph(),
      nodeId: ids.length ? ids[Math.floor(Math.random() * ids.length)] : null,
      offX: (Math.random() * 2 - 1) * 10,
      offY: (Math.random() * 2 - 1) * 10,
    });
  }
  return out;
}

// SHATTER_SYMBOLS is the palette of esoteric mathematical notation the structure
// shatters into alongside the digits — integrals and contour integrals, del and
// partials, n-ary sums/products, set and logic operators, tensor/direct sums,
// aleph and beth numbers, the Weierstrass ℘, blackboard-bold number sets, Greek,
// and a few arcane relations (bowtie, multimap, pitchfork). All are BMP code
// points (single UTF-16 units) so plain string indexing samples them cleanly,
// and the renderer uses a symbol-capable font fallback so none render as tofu.
const SHATTER_SYMBOLS =
  "∫∮∯∇∂∑∏∐√∞∅∈∋⊂⊃∪∩⋃⋂∀∃∴∵≡≅≈⊕⊗⊙⊢⊨⋀⋁⨁⨂⨆⨅⨌⟨⟩↦⇒⇔ℵℶℷ℘ℝℂℤℕℚλπφψΩΓΔΘΛΞΣΦΨ≺≻⋈⋔⊸⅋";

// shatterGlyph returns one token the structure shatters into: about half the time
// an esoteric mathematical symbol (occasionally a short cluster), otherwise a
// short run of digits, so raw numbers and notation spill out together rather than
// a uniform digit rain.
function shatterGlyph() {
  if (Math.random() < 0.5) {
    const n = Math.random() < 0.3 ? 2 : 1;
    let s = "";
    for (let i = 0; i < n; i++) s += SHATTER_SYMBOLS[Math.floor(Math.random() * SHATTER_SYMBOLS.length)];
    return s;
  }
  const len = 1 + Math.floor(Math.random() * 3);
  let s = "";
  for (let i = 0; i < len; i++) s += Math.floor(Math.random() * 10);
  return s;
}

const EFFECT_RENDERERS = {
  // Plain travel and unknown modes: staggered expanding rings from the origin.
  ripple(t, rgb, o) {
    for (let k = 0; k < 3; k++) {
      const tt = t - k * 0.12;
      if (tt <= 0) continue;
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${rgb},${(1 - tt) * 0.9})`;
      ctx.lineWidth = 2.5 * (1 - tt) + 0.5;
      ctx.arc(o.x, o.y, 12 + tt * 130 * fxScale(), 0, Math.PI * 2);
      ctx.stroke();
    }
  },

  // Universe shift: the whole screen dissolves to a dark tinted void at the
  // midpoint, then the new bubble universe fades back in.
  fade(t, rgb, o, w, h) {
    const a = Math.sin(t * Math.PI);            // 0 → 1 → 0
    ctx.fillStyle = `rgba(6,4,14,${Math.min(1, a * 1.6)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `rgba(${rgb},${a * 0.25})`; // a wash of the universe's hue
    ctx.fillRect(0, 0, w, h);
  },

  // Quantum shift: several jittered, flickering ghost rings — superposed
  // possibilities collapsing to one.
  superposition(t, rgb, o) {
    const fade = 1 - t;
    for (let k = 0; k < 6; k++) {
      const jx = (Math.random() - 0.5) * 26 * fade;
      const jy = (Math.random() - 0.5) * 26 * fade;
      const r = 10 + t * 120 * fxScale() + Math.random() * 22;
      ctx.beginPath();
      ctx.strokeStyle = `rgba(${rgb},${(0.15 + Math.random() * 0.5) * fade})`;
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.arc(o.x + jx, o.y + jy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  },

  // Hubble-volume move: a bright bar sweeps sideways across the map with a trailing
  // wake, like scrubbing along a filmstrip.
  sweep(t, rgb, o, w, h) {
    const x = t * (w + 160) - 80;
    const g = ctx.createLinearGradient(x - 90, 0, x + 30, 0);
    g.addColorStop(0, `rgba(${rgb},0)`);
    g.addColorStop(0.85, `rgba(${rgb},${0.45 * (1 - t * 0.4)})`);
    g.addColorStop(1, `rgba(${rgb},${0.85 * (1 - t * 0.4)})`);
    ctx.fillStyle = g;
    ctx.fillRect(x - 90, 0, 120, h);
    ctx.strokeStyle = `rgba(235,240,255,${0.55 * (1 - t)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  },

  // Simulation shift: the frame tears into horizontally-displaced scanline
  // bands, as if the world is being re-rendered.
  glitch(t, rgb, o, w, h) {
    const fade = 1 - t;
    for (let b = 0; b < 16; b++) {
      if (Math.random() > 0.55) continue;
      const by = Math.random() * h;
      const bh = 3 + Math.random() * 18;
      const off = (Math.random() - 0.5) * 70 * fade;
      ctx.fillStyle = `rgba(${rgb},${(0.08 + Math.random() * 0.3) * fade})`;
      ctx.fillRect(off, by, w, bh);
    }
  },

  // Observer shift: eyelids close from top and bottom and reopen — waking as a
  // different observer.
  blink(t, rgb, o, w, h) {
    const a = Math.sin(t * Math.PI);           // fully shut at the midpoint
    const lid = a * (h / 2 + 2);
    ctx.fillStyle = "rgba(3,4,11,0.97)";
    ctx.fillRect(0, 0, w, lid);
    ctx.fillRect(0, h - lid, w, lid);
    ctx.fillStyle = `rgba(${rgb},${0.6 * a})`; // glowing rim on each lid edge
    ctx.fillRect(0, lid - 2, w, 2);
    ctx.fillRect(0, h - lid, w, 2);
  },

  // Consensus drift: a heavy, wobbling shockwave rolls outward as agreed reality
  // settles into a new shape.
  shockwave(t, rgb, o) {
    const fade = 1 - t;
    const base = 10 + t * 200 * fxScale();
    ctx.strokeStyle = `rgba(${rgb},${0.9 * fade})`;
    ctx.lineWidth = 3 * fade + 0.5;
    ctx.beginPath();
    for (let ang = 0; ang <= Math.PI * 2 + 0.16; ang += 0.16) {
      const r = base + Math.sin(ang * 6 + t * 18) * 12 * fade;
      const px = o.x + Math.cos(ang) * r, py = o.y + Math.sin(ang) * r;
      if (ang === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  },

  // Time shift: a clock hand sweeps a full turn around the origin, tracing a
  // dial as it goes.
  clock(t, rgb, o) {
    const R = 130 * fxScale();
    const fade = 1 - t;
    ctx.strokeStyle = `rgba(${rgb},${0.35 * fade})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(o.x, o.y, R, 0, Math.PI * 2);
    ctx.stroke();
    const ang = -Math.PI / 2 + t * Math.PI * 2;
    ctx.strokeStyle = `rgba(${rgb},${0.9 * fade})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(o.x, o.y);
    ctx.lineTo(o.x + Math.cos(ang) * R, o.y + Math.sin(ang) * R);
    ctx.stroke();
    ctx.strokeStyle = `rgba(${rgb},${0.55 * fade})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(o.x, o.y, R, -Math.PI / 2, ang);
    ctx.stroke();
  },

  // Mathematical shift: the underlying grid of structure flashes into view and
  // fades, exposing the maths beneath the world.
  grid(t, rgb, o, w, h) {
    const a = Math.sin(t * Math.PI);
    ctx.strokeStyle = `rgba(${rgb},${0.35 * a})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const gap = 40;
    for (let x = 0; x <= w; x += gap) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = 0; y <= h; y += gap) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
  },

  // The mathematical-structure shift's signature (armed for mode "math" only in
  // triggerEffect): the old structure detonates into a storm of numbers that
  // shoots out from where you are — fast, on an ease-out burst so it explodes
  // then coasts — before reassembling onto the new structure's node positions.
  // Particles are built once (stored on the effect) then re-targeted to the live
  // nodes every frame, so they land on the new structure even as the camera
  // reframes and the layout settles. Each glyph draws a short motion-blur trail
  // (a few dimmer copies at earlier times) so the explosion and the gather both
  // streak, and a per-glyph launch delay ripples the blast outward.
  shatter(t, rgb, o, w, h, e) {
    if (!e.particles) e.particles = buildShatter(e.drama);
    const easeOut = (x) => 1 - Math.pow(1 - x, 3);          // fast then coasting
    const smooth = (x) => x * x * (3 - 2 * x);
    // posAt places a glyph at animation time tt: an ease-out fling apart for the
    // first half, then a smooth draw-back to its target node over the second.
    const posAt = (p, tt) => {
      const lt = Math.max(0, Math.min(1, (tt - p.delay) / (1 - p.delay)));
      const burst = easeOut(Math.min(1, lt / 0.5));
      const gather = smooth(Math.max(0, (lt - 0.45) / 0.55));
      const ex = o.x + Math.cos(p.angle) * p.dist * burst;
      const ey = o.y + Math.sin(p.angle) * p.dist * burst;
      const tgt = p.nodeId && nodes.has(p.nodeId) ? screenOf(nodes.get(p.nodeId)) : o;
      return {
        x: ex + (tgt.x + p.offX - ex) * gather,
        y: ey + (tgt.y + p.offY - ey) * gather,
        gather,
      };
    };
    const fadeIn = Math.min(1, t / 0.1);
    const fadeOut = 1 - Math.max(0, (t - 0.9) / 0.1);
    const trails = [0, 0.035, 0.07];   // trailing copies at earlier times
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const p of e.particles) {
      // ui-monospace keeps the digits crisp; the symbol fonts cover any esoteric
      // glyph the mono face lacks (per-glyph fallback), so notation never tofus.
      ctx.font = `${p.size}px ui-monospace, "Apple Symbols", "Segoe UI Symbol", "STIX Two Math", monospace`;
      for (let ti = trails.length - 1; ti >= 0; ti--) {
        const { x, y, gather } = posAt(p, t - trails[ti]);
        const alpha = fadeIn * fadeOut * (1 - gather * 0.8) * (1 - ti * 0.32);
        if (alpha <= 0) continue;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.spin * (t - trails[ti]));
        ctx.fillStyle = `rgba(${rgb},${alpha})`;
        ctx.fillText(p.glyph, 0, 0);
        ctx.restore();
      }
    }
  },
};
