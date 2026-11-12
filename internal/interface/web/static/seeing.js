// @ts-check
// Onto Reality Map — how other observers see: per-pixel filters for the
// observer visuals (look.js), shared by the views that picture a place (the
// scene's picture and the walkable world). No DOM beyond a 2D canvas context.

// seePixels runs fn over every pixel of the canvas c draws on, with luminance
// l and an edge strength e (how sharply the brightness changes), and the
// canvas size w × h, for the observers who see the world differently. A big
// canvas (a phone's sharp screen) is filtered at a smaller size and drawn
// back up, so an observer's eyes cost a frame no more than SEE_PIXELS do.
export const SEE_PIXELS = 90000;
let small = null;
export function seePixels(c, fn) {
  const W = c.canvas.width, H = c.canvas.height;
  const k = Math.sqrt(SEE_PIXELS / (W * H));
  if (k >= 1) { filterPixels(c, fn); return; }
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  if (!small) {
    const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
    small = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (small.canvas.width !== w || small.canvas.height !== h) { small.canvas.width = w; small.canvas.height = h; }
  small.drawImage(c.canvas, 0, 0, W, H, 0, 0, w, h);
  filterPixels(small, fn);
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1; c.globalCompositeOperation = "copy"; c.filter = "none"; c.imageSmoothingEnabled = true;
  c.drawImage(small.canvas, 0, 0, w, h, 0, 0, W, H);
  c.restore();
}

function filterPixels(c, fn) {
  const W = c.canvas.width, H = c.canvas.height;
  const img = c.getImageData(0, 0, W, H);
  const d = img.data;
  const lum = new Float32Array(W * H);
  for (let i = 0, p = 0; p < lum.length; i += 4, p++) lum[p] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  for (let y = 0, p = 0; y < H; y++) {
    for (let x = 0; x < W; x++, p++) {
      const e = x < W - 1 && y < H - 1 ? Math.abs(lum[p] - lum[p + 1]) + Math.abs(lum[p] - lum[p + W]) : 0;
      const i = p * 4;
      const out = fn(d[i], d[i + 1], d[i + 2], lum[p], e, x, y, W, H);
      d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2];
    }
  }
  c.putImageData(img, 0, 0);
}

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
export function thermalRamp(t) { // black → purple → red → yellow → white
  const stops = [[0, 0, 20], [90, 0, 140], [230, 30, 40], [255, 210, 0], [255, 255, 240]];
  const f = Math.min(0.999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(f), k = f - i, a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// SEEING maps an observer visual to how that observer sees each pixel.
export const SEEING = {
  echo: (r, g, b, l, e) => { const v = clamp(e * 3); return [v * 0.5, v * 0.7, clamp(v + 18)]; },
  smell: (r, g, b) => { const y = (r + g) / 2; return [y, y, b * 0.9 + 20]; },
  ultraviolet: (r, g, b) => [clamp(r * 0.5 + b * 0.5 + 30), g * 0.35, clamp(b * 1.2 + 50 + (g > 120 && r < 140 ? 60 : 0))],
  "night-sight": (r, g, b, l) => { const v = clamp(l * 1.5 + 25); return [v * 0.55, v, v * 0.6]; },
  thermal: (r, g, b, l) => thermalRamp(l / 400),
  touch: (r, g, b, l, e, x, y) => { const n = ((x * 73856093) ^ (y * 19349663)) & 31; const v = clamp(l * 0.8 + n + e); return [v, v * 0.9, v * 0.8]; },
  sonar: (r, g, b, l, e) => [clamp(l * 0.15 + e * 1.5), clamp(l * 0.4 + e * 2), clamp(l * 0.7 + 60 + e * 2)],
  "hyper-colour": (r, g, b, l, e, x) => { const q = (v) => Math.round(v / 64) * 64; const s = Math.sin(x / 40) * 60; return [clamp(q(r) + s), clamp(q(g) - s), clamp(q(b) + s * 0.5)]; },
  vibration: (r, g, b, l) => { const v = l * 0.5 + 60; return [v, v, v]; },
  signals: (r, g, b, l, e) => { const v = clamp(e * 3); return [v * 0.2, v, v * 0.45]; },
  alien: (r, g, b) => [255 - g, 255 - b, 255 - r],
  "other-senses": (r, g, b, l, e, x, y, W, H) => { const dx = x / W - 0.5, dy = y / H - 0.5; const vig = 1 - (dx * dx + dy * dy) * 1.4; return [clamp(g * vig), clamp(b * vig + 20), clamp(r * vig)]; },
};
