// @ts-check
// The day's weather, drawn over the street: the light in the picture and its
// cut-outs stays as rendered, so every change still fits under it.
import { rng } from "../look.js";
import { H, W } from "./layout.js";

const noise = rng(20261226);
const FALLING = Array.from({ length: 420 }, () => [noise() * (W + 200), noise() * H, 0.5 + noise()]);

function wash(g, mode, colour, alpha) {
  g.globalCompositeOperation = mode;
  g.globalAlpha = alpha;
  g.fillStyle = colour;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
}

function rain(g, t) {
  wash(g, "saturation", "#808080", 0.45);
  wash(g, "multiply", "#8b98b4", 0.6);
  g.strokeStyle = "rgba(200,214,240,0.3)";
  g.lineWidth = 1.3;
  g.beginPath();
  for (const [dx, dy, k] of FALLING) {
    const x = ((dx + t * 90 * k) % (W + 200)) - 100, y = (dy + t * 1300 * k) % H;
    g.moveTo(x, y);
    g.lineTo(x - 7 * k, y + 30 * k);
  }
  g.stroke();
}

function fog(g, t) {
  wash(g, "saturation", "#808080", 0.35);
  // Thickest along the far end of the terrace, thin at the near kerb.
  const haze = g.createLinearGradient(W, H * 0.3, 0, H);
  haze.addColorStop(0, "rgba(176,180,192,0.78)");
  haze.addColorStop(0.55, "rgba(166,170,182,0.4)");
  haze.addColorStop(1, "rgba(150,154,166,0.16)");
  g.fillStyle = haze;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 6; i++) {
    const x = ((i * 233 + t * (7 + i * 2)) % (W + 600)) - 300, y = 620 + ((i * 137) % 420);
    const wisp = g.createRadialGradient(x, y, 0, x, y, 280);
    wisp.addColorStop(0, "rgba(196,200,212,0.2)");
    wisp.addColorStop(1, "rgba(196,200,212,0)");
    g.fillStyle = wisp;
    g.fillRect(x - 280, y - 280, 560, 560);
  }
}

function snow(g, t) {
  wash(g, "saturation", "#808080", 0.3);
  wash(g, "screen", "#2c3750", 0.6);
  g.fillStyle = "rgba(244,248,255,0.85)";
  g.beginPath();
  for (const [dx, dy, k] of FALLING) {
    const x = ((dx + Math.sin(t * 0.8 + dy) * 26 * k) % (W + 200)) - 100, y = (dy + t * 80 * k) % H;
    g.moveTo(x + 3 * k, y);
    g.arc(x, y, 3 * k, 0, Math.PI * 2);
  }
  g.fill();
}

const SKIES = { rain, fog, snow };

// drawWeather draws the weather at time t (seconds) onto g, a W×H surface.
export function drawWeather(g, weather, t) {
  SKIES[weather]?.(g, t);
}
