// @ts-check
// What an observer notices, drawn over the street at time t (seconds). g
// already holds the picture as that observer's eyes filter it, src is that
// same still, and raw the unfiltered picture. Nothing moves the picture
// itself, so what there is to find stays where it can be tapped.
import { FLOWERS, H, W } from "./layout.js";

const wrap = (v) => v - Math.floor(v);

function glow(g, x, y, r, colour) {
  const fill = g.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, `rgba(${colour},0.9)`);
  fill.addColorStop(1, `rgba(${colour},0)`);
  g.fillStyle = fill;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

function rings(g, t, at, colour, reach, width) {
  g.lineWidth = width;
  at.forEach(([x, y], i) => {
    for (let n = 0; n < 3; n++) {
      const k = wrap(t * 0.35 + n / 3 + i * 0.17);
      g.strokeStyle = `rgba(${colour},${(1 - k) * 0.85})`;
      g.beginPath();
      g.ellipse(x, y, k * reach, k * reach * 0.45, 0, 0, Math.PI * 2);
      g.stroke();
    }
  });
}

// Scent: coloured trails rising from whatever smells.
/** @type {[number, number, string][]} */
const SCENTS = [[80, 1010, "255,200,60"], [105, 915, "150,255,90"], [340, 935, "255,150,40"], [548, 945, "255,110,190"], [712, 950, "90,200,255"]];
function smell(g, src, t) {
  SCENTS.forEach(([x, y, colour], i) => {
    for (let n = 0; n < 26; n++) {
      const k = wrap(t * 0.07 + n / 26 + i * 0.3);
      g.globalAlpha = (1 - k) * 0.75;
      glow(g, x + k * 230 + Math.sin(k * 11 + i + t) * 34, y - k * 300, 14 + k * 46, colour);
    }
  });
  g.globalAlpha = 1;
}

// Ledges: everything that can be climbed lights up.
const LEDGES = [
  [0, 340, 150, 408], [50, 282, 640, 488], [638, 508, 842, 570], [842, 578, 900, 596],
  [0, 622, 82, 640], [215, 627, 322, 642], [386, 647, 476, 660], [526, 666, 598, 676],
  [165, 645, 622, 705], [170, 720, 628, 752], [208, 940, 486, 930], [668, 708, 712, 714], [768, 718, 804, 724],
  [56, 908, 148, 906], [168, 941, 244, 940], [717, 652, 752, 652], [0, 930, 52, 927], [105, 228, 196, 252],
];
function ledges(g, src, t) {
  g.fillStyle = "rgba(10,4,30,0.62)";
  g.fillRect(0, 0, W, H);
  g.lineCap = "round";
  for (const [width, alpha] of [[16, 0.22], [5, 1]]) {
    g.lineWidth = width;
    LEDGES.forEach(([a, b, c, d], i) => {
      g.strokeStyle = `rgba(255,214,70,${alpha * (0.65 + 0.35 * Math.sin(t * 2 + i))})`;
      g.beginPath();
      g.moveTo(a, b);
      g.lineTo(c, d);
      g.stroke();
    });
  }
  // Something small keeps moving.
  [0, 5, 8].forEach((i) => {
    const [a, b, c, d] = LEDGES[(i + Math.floor(t / 4)) % LEDGES.length];
    const k = wrap(t / 4);
    glow(g, a + (c - a) * k, b + (d - b) * k - 8, 20, "120,255,230");
  });
}

// Far sight: one distant thing at a time, very large.
function farSight(g, src, t) {
  g.fillStyle = "rgba(0,0,0,0.4)";
  g.fillRect(0, 0, W, H);
  const x = 450 + Math.sin(t * 0.21) * 270, y = 720 + Math.sin(t * 0.34) * 250, r = 200, zoom = 3;
  g.save();
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.clip();
  g.drawImage(src, x - r / zoom, y - r / zoom, (2 * r) / zoom, (2 * r) / zoom, x - r, y - r, 2 * r, 2 * r);
  g.restore();
  g.strokeStyle = "rgba(255,230,160,0.95)";
  g.lineWidth = 6;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x - r, y); g.lineTo(x - 30, y); g.moveTo(x + 30, y); g.lineTo(x + r, y);
  g.moveTo(x, y - r); g.lineTo(x, y - 30); g.moveTo(x, y + 30); g.lineTo(x, y + r);
  g.stroke();
}

// Nectar guides, and runways leading down to them.
function ultraviolet(g, src, t) {
  g.lineWidth = 4;
  g.setLineDash([14, 18]);
  g.lineDashOffset = -t * 60;
  g.strokeStyle = "rgba(255,240,90,0.75)";
  g.beginPath();
  for (const [x, y] of [[0, 300], [450, 0], [900, 380], [900, 1150], [0, 1180]]) {
    g.moveTo(x, y);
    g.lineTo(255, 950);
  }
  g.stroke();
  g.setLineDash([]);
  [...FLOWERS, [95, 850], [733, 685]].forEach(([x, y], i) => {
    const r = 34 + Math.sin(t * 3 + i) * 10;
    glow(g, x, y, r * 1.8, "255,246,120");
    g.fillStyle = "rgba(190,80,255,0.9)";
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2 + t * 0.4;
      g.beginPath();
      g.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.42, r * 0.16, a, 0, Math.PI * 2);
      g.fill();
    }
  });
}

// Feet on the floor, felt from far off.
function vibration(g, src, t) {
  rings(g, t, [[548, 975], [110, 1040], [735, 985], [330, 1100], [800, 1060]], "255,90,60", 230, 5);
}

// Colour and detail only where it is being touched.
function touch(g, src, t, raw) {
  [0, 1, 2].forEach((i) => {
    const x = 450 + Math.sin(t * 0.3 + i * 2.1) * 330, y = 800 + Math.sin(t * 0.47 + i * 4) * 240, r = 110;
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.clip();
    g.drawImage(raw, 0, 0, W, H);
    g.restore();
    rings(g, t, [[x, y]], "255,225,190", r * 1.5, 4);
  });
}

// A ping, and what rings back.
function sonar(g, src, t) {
  const k = wrap(t * 0.3);
  g.strokeStyle = `rgba(140,240,255,${1 - k})`;
  g.lineWidth = 26;
  g.beginPath();
  g.arc(450, H, k * 1300, 0, Math.PI * 2);
  g.stroke();
  rings(g, t, [[340, 850], [548, 880], [733, 690]], "140,240,255", 120, 3);
}

// Heat coming off chimneys, windows and the oven.
function thermal(g, src, t) {
  [[150, 215, 60], [488, 345, 50], [760, 500, 40], [340, 850, 200], [262, 550, 80], [560, 600, 60]].forEach(([x, y, r], i) => {
    g.globalAlpha = 0.45 + 0.2 * Math.sin(t * 2 + i);
    glow(g, x, y, r, "255,235,90");
  });
  g.globalAlpha = 1;
}

// The radio chatter.
function signals(g, src, t) {
  rings(g, t, [[628, 432], [837, 505], [212, 468]], "90,255,170", 260, 4);
}

// Bigger, brighter, and floating with possibility.
function child(g, src, t) {
  g.globalCompositeOperation = "soft-light";
  g.fillStyle = "#ff9a30";
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = "source-over";
  const colours = ["255,80,80", "80,170,255", "255,215,50", "120,230,110", "220,110,255"];
  for (let i = 0; i < 9; i++) {
    const k = wrap(t * (0.03 + (i % 3) * 0.008) + i * 0.137);
    const x = 70 + ((i * 263) % 780) + Math.sin(t + i) * 25, y = H - k * (H + 200) + 100;
    g.strokeStyle = "rgba(255,255,255,0.7)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y + 42);
    g.quadraticCurveTo(x + 18, y + 80, x - 4, y + 125);
    g.stroke();
    g.fillStyle = `rgba(${colours[i % colours.length]},0.92)`;
    g.beginPath();
    g.ellipse(x, y, 34, 42, 0, 0, Math.PI * 2);
    g.fill();
  }
}

// SENSES maps an observer visual to what that observer notices.
export const SENSES = {
  smell, ledges, "far-sight": farSight, ultraviolet, vibration, touch, sonar, thermal, signals, child,
};
