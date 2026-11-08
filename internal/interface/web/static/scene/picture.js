// Onto Reality Map — the scene picture: a painting of the place you are in, as
// this reality has changed it.
//
// Each place has a base drawing (paintPlace), built from simple shapes. Every
// change a scene note describes arrives tagged with a visual name (look.js),
// and each name changes the drawing: a still change (a door painted another
// colour, two moons, a flooded street) is painted once per state into the
// base; a moving one (clock hands, a repeating passer-by, a rolling scan
// line) is drawn every frame on top. An observer's way of seeing is a filter
// over the whole base. Everything is seeded from the place and its address,
// so a reality looks the same each time you come back to it.
//
// createPicture(canvas) returns { update(session), start(), stop() }.
// scene.js calls update on every state and start/stop as the view shows and
// hides, so nothing animates while the scene is out of sight.

import { lookFor, rng } from "./look.js";

const W = 960, H = 400;
const G = 300; // the ground line: where buildings stand
const TAU = Math.PI * 2;

const canvasOf = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
};

// scratch returns a reusable canvas of the given size, for the per-frame
// effects that shrink the picture, so a frame allocates nothing.
const scratches = new Map();
function scratch(w, h) {
  const key = w + "x" + h;
  if (!scratches.has(key)) scratches.set(key, canvasOf(w, h));
  const c = scratches.get(key);
  c.getContext("2d").clearRect(0, 0, w, h);
  return c;
}

// ── Palettes ─────────────────────────────────────────────────────────────────

// Each era has its own light; the rest of the picture is drawn in it.
const PALETTES = {
  prehistory: { sky: ["#88bde6", "#eef3dc"], hills: "#557a4f", ground: "#5d7f3e", stone: "#9b8f78", brick: "#7d6a55", road: "#7a6a4f", glass: "#9cc3d8", wood: "#6b4a2f", ink: "#2a2a2a", lit: "#ffd27a" },
  candlelight: { sky: ["#e49a5e", "#f8dcaf"], hills: "#6f6a4a", ground: "#6b6a3c", stone: "#a89678", brick: "#7f5a42", road: "#6e5a3e", glass: "#4a3a2c", wood: "#5b3e26", ink: "#2b2118", lit: "#ffb347" },
  gaslight: { sky: ["#a99d82", "#ddd2b4"], hills: "#6c6a58", ground: "#5f5e48", stone: "#968b76", brick: "#6e4a3a", road: "#4c4740", glass: "#3c3a34", wood: "#4a3626", ink: "#221d18", lit: "#ffcf73" },
  trams: { sky: ["#a3b7c7", "#e3e7e3"], hills: "#6d8170", ground: "#66755a", stone: "#aca394", brick: "#85574a", road: "#55585c", glass: "#7f95a3", wood: "#6a4e38", ink: "#25282b", lit: "#ffe39a" },
  present: { sky: ["#7fb8ea", "#dcecf8"], hills: "#6b8e66", ground: "#6a8a4b", stone: "#b8a88e", brick: "#9b5945", road: "#5a5e66", glass: "#a6cbe3", wood: "#7a5236", ink: "#1f2329", lit: "#fff2b0" },
  "green-future": { sky: ["#73cdf0", "#e9fbf4"], hills: "#5f9a6a", ground: "#5fa257", stone: "#d6d1c4", brick: "#b8866c", road: "#7d8b8a", glass: "#b9ecff", wood: "#7d6a4a", ink: "#1d2a28", lit: "#e8fff6" },
  "far-future": { sky: ["#2a1b5a", "#f08cb8"], hills: "#4b3b6e", ground: "#3d4a63", stone: "#c9c3e6", brick: "#8a7ab8", road: "#2f3550", glass: "#8ff2ff", wood: "#5b4f80", ink: "#f2eeff", lit: "#9ff7ff" },
};

// ── Small drawing helpers ────────────────────────────────────────────────────

function rect(c, x, y, w, h, fill) { c.fillStyle = fill; c.fillRect(x, y, w, h); }
function circle(c, x, y, r, fill) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = fill; c.fill(); }
function poly(c, pts, fill) {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath(); c.fillStyle = fill; c.fill();
}
// shade darkens (f < 1) or lightens (f > 1) a "#rrggbb" or "rgb(r,g,b)" colour.
function shade(colour, f) {
  let rgb;
  if (colour.startsWith("#")) {
    const n = parseInt(colour.slice(1), 16);
    rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  } else rgb = colour.match(/\d+/g).map(Number);
  const [r, g, b] = rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  return `rgb(${r},${g},${b})`;
}

// The things a picture knows about itself as it is drawn, for the changes
// that act on one thing (the door, the clock, the sign) and for the frame.
function newAnchors() {
  return { windows: [], roofs: [], figures: [], lamps: [], door: null, clock: null, sign: null, water: null, far: null, object: null };
}

// ── The parts of a place ─────────────────────────────────────────────────────

// Text on a sign as this reality spells it.
const OTHER_NAMES = { home: "HEARTH ROW", station: "LOIDIS CENTRAL", park: "THE GREEN", "city-centre": "MIDDLETON", "kirkstall-abbey": "KIRKSTEAD PRIORY", well: "THE DEEP" };
function signText(L, text) {
  if (L.vis.has("placeholder")) return "PLACEHOLDER";
  if (L.vis.has("renamed")) text = OTHER_NAMES[L.name] || "ELSEWHERE";
  if (L.vis.has("sign-misspelt") && text.length > 3) {
    const i = 1 + (L.seed % (text.length - 2));
    text = text.slice(0, i) + text[i + 1] + text[i] + text.slice(i + 2);
  }
  if (L.vis.has("foreign-script")) {
    const glyphs = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
    text = [...text].reverse().map((ch, i) => (ch === " " ? " " : glyphs[(ch.charCodeAt(0) + i) % glyphs.length])).join("");
  }
  return text;
}

function sign(c, L, A, x, y, text, { bg = "#1d3b6e", fg = "#fff", size = 18 } = {}) {
  const t = signText(L, text);
  c.font = `700 ${size}px ui-sans-serif, system-ui, sans-serif`;
  const w = c.measureText(t).width + 18;
  rect(c, x - w / 2, y - size, w, size + 10, L.vis.has("placeholder") ? "#ff00dc" : bg);
  c.fillStyle = L.vis.has("placeholder") ? "#000" : fg;
  c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText(t, x, y - size / 2 + 5);
  A.sign = { x, y, w };
}

function door(c, L, A, x, y, w, h, colour) {
  const odd = L.vis.has("door-colour") ? `hsl(${L.seed % 360},85%,52%)` : colour;
  if (L.vis.has("missing-doors")) {
    c.save(); c.setLineDash([6, 5]); c.strokeStyle = "rgba(0,255,170,0.9)"; c.lineWidth = 2;
    c.strokeRect(x, y, w, h); c.beginPath(); c.moveTo(x, y); c.lineTo(x + w, y + h); c.moveTo(x + w, y); c.lineTo(x, y + h); c.stroke();
    c.restore();
  } else {
    rect(c, x, y, w, h, odd);
    rect(c, x + w * 0.75, y + h * 0.5, 3, 3, "#e8d48a");
  }
  if (!A.door) A.door = { x, y, w, h };
}

function windowAt(c, L, A, P, x, y, w, h, lit) {
  let fill = lit ? P.lit : P.glass;
  if (L.vis.has("abandoned")) fill = "#151515";
  rect(c, x, y, w, h, fill);
  if (L.vis.has("abandoned") && (x * 7 + y) % 3 === 0) {
    c.strokeStyle = "#bbb"; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x + 2, y + 2); c.lineTo(x + w * 0.6, y + h * 0.5); c.lineTo(x + w - 2, y + h - 3); c.stroke();
  }
  A.windows.push({ x, y, w, h });
}

// building draws a block with rows of windows, standing on the ground line.
function building(c, L, A, P, R, x, w, h, colour, { cols = 3, rows = 3, roof = "flat" } = {}) {
  const y = G - h;
  rect(c, x, y, w, h, colour);
  if (roof === "pitched") poly(c, [x - 6, y, x + w / 2, y - h * 0.28, x + w + 6, y], shade(colour, 0.6));
  if (roof === "flat") rect(c, x - 3, y - 6, w + 6, 6, shade(colour, 0.75));
  A.roofs.push(roof === "pitched" ? { x, y: y - h * 0.28, w, eave: y } : { x, y: y - 6, w });
  const ww = (w / cols) * 0.45, wh = (h / (rows + 1)) * 0.45;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const wx = x + (w / cols) * (k + 0.5) - ww / 2;
      const wy = y + (h / (rows + 1)) * (r + 0.55);
      windowAt(c, L, A, P, wx, wy, ww, wh, R() < 0.25);
    }
  }
  if (L.vis.has("extra-window") && !A.extraWindow) {
    // One window where no window should go: between two others.
    A.extraWindow = true;
    windowAt(c, L, A, P, x + w / cols - ww / 2, y + (h / (rows + 1)) * 1.05, ww * 0.8, wh * 0.8, true);
  }
}

function tree(c, P, x, s, { ground = G } = {}) {
  rect(c, x - 4 * s, ground - 40 * s, 8 * s, 40 * s, P.wood);
  circle(c, x, ground - 52 * s, 26 * s, shade(P.ground, 0.75));
  circle(c, x - 16 * s, ground - 40 * s, 18 * s, shade(P.ground, 0.85));
  circle(c, x + 16 * s, ground - 42 * s, 19 * s, shade(P.ground, 0.7));
}

function lamp(c, L, A, P, x, ground = G + 40) {
  const era = L.era;
  if (era === "prehistory") return;
  const soft = L.vis.has("soft-iron");
  c.strokeStyle = era === "far-future" ? P.glass : "#2b2b2b"; c.lineWidth = 4;
  c.beginPath(); c.moveTo(x, ground);
  if (soft) c.bezierCurveTo(x, ground - 60, x + 30, ground - 70, x + 34, ground - 40);
  else c.lineTo(x, ground - 80);
  c.stroke();
  const [hx, hy] = soft ? [x + 34, ground - 36] : [x, ground - 86];
  const glow = era === "candlelight" || era === "gaslight" ? P.lit : era === "far-future" ? P.glass : "#f5f1d8";
  circle(c, hx, hy, 7, glow);
  A.lamps.push({ x: hx, y: hy });
}

function person(c, L, A, P, x, ground, s = 1, colour = "#3b4a6b") {
  if (L.vis.has("abandoned")) return;
  const lift = L.vis.has("low-gravity") && A.figures.length === 0 ? 22 : 0;
  shadow(c, L, x, ground, 10 * s);
  const y = ground - lift;
  rect(c, x - 5 * s, y - 30 * s, 10 * s, 22 * s, colour);
  rect(c, x - 4 * s, y - 9 * s, 3 * s, 9 * s, "#222");
  rect(c, x + 1 * s, y - 9 * s, 3 * s, 9 * s, "#222");
  circle(c, x, y - 36 * s, 6 * s, "#e0b994");
  if (L.era === "trams" || L.era === "gaslight") rect(c, x - 7 * s, y - 43 * s, 14 * s, 4 * s, "#222");
  A.figures.push({ x, y: ground, s });
}

// shadow is the shadow of something standing at x; in a universe where
// everything casts two, it casts two.
function shadow(c, L, x, ground, r) {
  c.save(); c.fillStyle = "rgba(0,0,0,0.22)";
  const one = (dx) => { c.beginPath(); c.ellipse(x + dx, ground + 1, r * 1.6, r * 0.35, 0, 0, TAU); c.fill(); };
  one(r * 0.9);
  if (L.vis.has("two-shadows")) { c.fillStyle = "rgba(40,0,80,0.22)"; one(-r * 1.1); }
  c.restore();
}

function clockFace(c, A, x, y, r) {
  circle(c, x, y, r + 3, "#2b2b2b");
  circle(c, x, y, r, "#f4f0e2");
  A.clock = { x, y, r };
}

// ── Places ───────────────────────────────────────────────────────────────────

const PLACE_PAINTERS = {
  home(c, L, A, P, R) {
    const colours = [P.brick, shade(P.brick, 1.1), shade(P.brick, 0.9), P.brick];
    for (let i = 0; i < 4; i++) {
      const x = 150 + i * 170;
      building(c, L, A, P, R, x, 160, 150, colours[i], { cols: 2, rows: 2, roof: "pitched" });
      rect(c, x + 120, G - 210, 14, 30, shade(colours[i], 0.7)); // chimney
      door(c, L, A, P, x + 62, G - 58, 34, 58, ["#2d4f7c", "#6b2b2b", "#2f5a3a", "#3a3a3a"][i]);
    }
    sign(c, L, A, 90, G - 60, "HOME ROW", { bg: "#f3f3f3", fg: "#222", size: 13 });
  },
  station(c, L, A, P, R) {
    building(c, L, A, P, R, 40, 200, 120, P.stone, { cols: 3, rows: 2 });
    building(c, L, A, P, R, 720, 200, 140, P.stone, { cols: 3, rows: 3 });
    const x0 = 250, x1 = 710;
    rect(c, x0, G - 170, x1 - x0, 170, shade(P.stone, 1.08));
    c.beginPath(); c.moveTo(x0 + 40, G - 30); c.lineTo(x0 + 40, G - 120);
    c.arc((x0 + x1) / 2, G - 120, (x1 - x0) / 2 - 40, Math.PI, 0); c.lineTo(x1 - 40, G - 30); c.closePath();
    c.fillStyle = P.glass; c.fill();
    c.strokeStyle = shade(P.stone, 0.7); c.lineWidth = 3;
    for (let i = 1; i < 8; i++) { const x = x0 + 40 + ((x1 - x0 - 80) / 8) * i; c.beginPath(); c.moveTo(x, G - 30); c.lineTo(x, G - 250); c.stroke(); }
    rect(c, x0 + 60, G - 80, x1 - x0 - 120, 34, "#5b2a2a"); // the train through the glass
    for (let i = 0; i < 8; i++) rect(c, x0 + 74 + i * 42, G - 74, 26, 14, P.lit);
    rect(c, x0 - 10, G - 30, x1 - x0 + 20, 30, shade(P.stone, 0.85));
    door(c, L, A, P, 455, G - 70, 50, 70, "#2a2a2a");
    clockFace(c, A, 480, G - 196, 22);
    sign(c, L, A, 480, G - 150, "LEEDS", { bg: "#123a7a" });
  },
  park(c, L, A, P, R) {
    c.save(); c.fillStyle = shade(P.ground, 1.05);
    c.beginPath(); c.moveTo(380, H); c.quadraticCurveTo(470, G + 20, 520, G); c.lineTo(560, G); c.quadraticCurveTo(560, G + 40, 640, H); c.fill();
    c.restore();
    c.fillStyle = "#c9b98f"; c.beginPath(); c.moveTo(420, H); c.quadraticCurveTo(500, G + 30, 530, G); c.lineTo(548, G); c.quadraticCurveTo(540, G + 50, 600, H); c.fill();
    c.beginPath(); c.ellipse(220, G + 50, 130, 26, 0, 0, TAU); c.fillStyle = P.glass; c.fill();
    A.water = { x: 220, y: G + 50, rx: 130, ry: 26 };
    for (const [x, s] of [[90, 1.6], [330, 1.2], [700, 1.8], [860, 1.3], [610, 1.0]]) tree(c, P, x, s);
    rect(c, 640, G + 30, 70, 6, P.wood); rect(c, 645, G + 36, 4, 12, "#333"); rect(c, 700, G + 36, 4, 12, "#333");
    A.bench = { x: 640, y: G + 30, w: 70 };
    rect(c, 470, G - 50, 4, 50, "#333");
    sign(c, L, A, 472, G - 52, "PARK", { bg: "#2f5a2f", size: 14 });
  },
  "city-centre"(c, L, A, P, R) {
    building(c, L, A, P, R, 20, 160, 220, shade(P.stone, 0.9), { cols: 3, rows: 6 });
    building(c, L, A, P, R, 190, 130, 180, P.brick, { cols: 2, rows: 5 });
    // The town hall: a pillared front under a clock tower.
    rect(c, 340, G - 150, 280, 150, P.stone);
    poly(c, [330, G - 150, 480, G - 200, 630, G - 150], shade(P.stone, 0.85));
    rect(c, 445, G - 300, 70, 110, P.stone);
    poly(c, [440, G - 300, 480, G - 350, 520, G - 300], shade(P.stone, 0.7));
    A.roofs.push({ x: 445, y: G - 350, w: 70 });
    for (let i = 0; i < 7; i++) rect(c, 356 + i * 38, G - 140, 14, 120, shade(P.stone, 1.12));
    clockFace(c, A, 480, G - 262, 20);
    door(c, L, A, P, 458, G - 64, 44, 64, "#3a2a1a");
    building(c, L, A, P, R, 640, 140, 200, shade(P.brick, 1.1), { cols: 2, rows: 5 });
    building(c, L, A, P, R, 790, 160, 240, shade(P.stone, 0.8), { cols: 3, rows: 7 });
    sign(c, L, A, 160, G + 20, "THE HEADROW", { bg: "#1e1e1e", size: 13 });
  },
  "kirkstall-abbey"(c, L, A, P, R) {
    const stone = shade(P.stone, 0.92);
    rect(c, 230, G - 170, 420, 170, stone);
    // Broken tops: the ruin's outline against the sky.
    c.save(); c.globalCompositeOperation = "destination-out";
    poly(c, [230, G - 170, 300, G - 170, 280, G - 140, 250, G - 150], "#000");
    poly(c, [560, G - 170, 650, G - 170, 650, G - 120, 600, G - 150], "#000");
    c.restore();
    for (let i = 0; i < 5; i++) { // Pointed arches open to the sky.
      const x = 262 + i * 78;
      c.beginPath(); c.moveTo(x, G); c.lineTo(x, G - 90); c.quadraticCurveTo(x + 22, G - 140, x + 44, G - 90); c.lineTo(x + 44, G); c.closePath();
      c.save(); c.globalCompositeOperation = "destination-out"; c.fill(); c.restore();
    }
    rect(c, 650, G - 260, 90, 260, shade(stone, 0.95)); // the tower
    c.save(); c.globalCompositeOperation = "destination-out";
    poly(c, [650, G - 260, 700, G - 260, 740, G - 230, 740, G - 260], "#000");
    c.beginPath(); c.moveTo(680, G - 120); c.lineTo(680, G - 190); c.quadraticCurveTo(695, G - 215, 710, G - 190); c.lineTo(710, G - 120); c.fill();
    c.restore();
    A.roofs.push({ x: 230, y: G - 170, w: 420 }, { x: 650, y: G - 260, w: 90 });
    A.door = { x: 418, y: G - 90, w: 44, h: 90 };
    c.beginPath(); c.moveTo(0, H - 40); c.quadraticCurveTo(480, H - 75, W, H - 30); c.lineTo(W, H); c.lineTo(0, H); c.closePath();
    c.fillStyle = P.glass; c.fill();
    A.water = { x: 480, y: H - 30, rx: 480, ry: 20 };
    for (const [x, s] of [[110, 1.5], [860, 1.7]]) tree(c, P, x, s);
    sign(c, L, A, 820, G + 26, "KIRKSTALL ABBEY", { bg: "#4b3a22", size: 12 });
  },
  well(c, L, A, P) {
    // Looking up from the bottom of the shaft: a ring of stone round a disc of sky.
    c.save();
    c.beginPath(); c.rect(0, 0, W, H); c.ellipse(W / 2, 150, 150, 110, 0, 0, TAU);
    c.fillStyle = shade(P.stone, 0.45); c.fill("evenodd");
    c.restore();
    for (let ring = 0; ring < 4; ring++) {
      c.strokeStyle = shade(P.stone, 0.35 + ring * 0.05); c.lineWidth = 3;
      c.beginPath(); c.ellipse(W / 2, 150, 150 + ring * 70, 110 + ring * 60, 0, 0, TAU); c.stroke();
    }
    c.strokeStyle = "#6b5a3a"; c.lineWidth = 3; c.beginPath(); c.moveTo(W / 2 + 40, 40); c.lineTo(W / 2 + 40, 230); c.stroke();
    rect(c, W / 2 + 28, 230, 24, 20, P.wood);
    A.far = { x: W / 2, y: 120 };
    c.font = "italic 16px Georgia, serif"; c.fillStyle = "rgba(255,255,255,0.35)"; c.textAlign = "center";
    c.fillText(signText(L, "NO WAY UP"), 170, 340);
    A.sign = { x: 170, y: 340, w: 120 };
  },
  street(c, L, A, P, R) {
    let x = 30;
    while (x < W - 60) {
      const w = 110 + Math.floor(R() * 90), h = 110 + Math.floor(R() * 120);
      const col = R() < 0.5 ? P.brick : P.stone;
      building(c, L, A, P, R, x, w, h, shade(col, 0.85 + R() * 0.3), { cols: 2, rows: Math.max(2, Math.round(h / 60)), roof: R() < 0.5 ? "pitched" : "flat" });
      door(c, L, A, P, x + w / 2 - 15, G - 50, 30, 50, "#3a3a3a");
      x += w + 16;
    }
    sign(c, L, A, 110, G + 24, (L.name || "STREET").replace(/-/g, " ").toUpperCase(), { size: 13 });
  },
};

// wilderness is the place before it was built, or where it never was:
// moorland, a track, and the same hills.
function wilderness(c, L, A, P, R) {
  for (let i = 0; i < 9; i++) tree(c, P, 40 + R() * 880, 0.6 + R() * 0.8);
  c.strokeStyle = shade(P.ground, 0.7); c.lineWidth = 1.5;
  for (let i = 0; i < 120; i++) {
    const x = R() * W, y = G + 10 + R() * 90;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 3, y - 8, x + 9, y - 12); c.stroke();
  }
  if (L.era === "prehistory") { // A hut and its smoke.
    poly(c, [600, G, 640, G - 60, 680, G], P.wood);
    c.fillStyle = "rgba(200,200,200,0.5)";
    for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(640 + i * 6, G - 70 - i * 18, 8 + i * 3, 0, TAU); c.fill(); }
  }
  A.far = { x: 820, y: G - 10 };
}

// farFuture redraws the place so far ahead that only the hills remain: domes
// and towers where it stood.
function farFuture(c, L, A, P, R) {
  for (let i = 0; i < 7; i++) {
    const x = 60 + i * 135 + R() * 30, h = 120 + R() * 200, w = 40 + R() * 40;
    c.fillStyle = shade(P.stone, 0.7 + R() * 0.4);
    c.beginPath(); c.moveTo(x, G); c.lineTo(x + w * 0.3, G - h); c.lineTo(x + w * 0.7, G - h); c.lineTo(x + w, G); c.fill();
    for (let k = 0; k < 6; k++) windowAt(c, L, A, P, x + w * 0.45, G - h + 14 + k * (h / 7), 5, 8, true);
    A.roofs.push({ x: x + w * 0.3, y: G - h, w: w * 0.4 });
  }
  c.beginPath(); c.arc(480, G, 110, Math.PI, 0); c.fillStyle = "rgba(160,240,255,0.35)"; c.fill();
  c.strokeStyle = P.glass; c.lineWidth = 2; c.stroke();
  door(c, L, A, P, 466, G - 40, 28, 40, "#122");
}

// ── Painting the still picture ───────────────────────────────────────────────

function paintSky(c, L, P, R) {
  const v = (k) => L.vis.has(k);
  const g = c.createLinearGradient(0, 0, 0, G);
  if (v("unnamed-colours")) {
    g.addColorStop(0, "#00ffb3"); g.addColorStop(0.35, "#ff3df2"); g.addColorStop(0.7, "#c8ff00"); g.addColorStop(1, "#6a00ff");
  } else if (v("war-ruins")) {
    g.addColorStop(0, "#5b5550"); g.addColorStop(1, "#c9a27a");
  } else {
    g.addColorStop(0, P.sky[0]); g.addColorStop(1, P.sky[1]);
  }
  rect(c, 0, 0, W, G + 2, g);
  if (L.era === "far-future") { circle(c, 760, 70, 46, "rgba(255,200,240,0.55)"); circle(c, 140, 50, 3, "#fff"); circle(c, 300, 90, 2, "#fff"); }
  if (!v("unnamed-colours") && L.era !== "far-future") { // Clouds.
    c.fillStyle = "rgba(255,255,255,0.7)";
    for (let i = 0; i < 4; i++) {
      const x = R() * W, y = 30 + R() * 90;
      for (let k = 0; k < 4; k++) { c.beginPath(); c.arc(x + k * 22, y + (k % 2) * 6, 18 + R() * 8, 0, TAU); c.fill(); }
    }
  }
  if (v("two-moons")) { // In the well, the moons are where the sky is.
    const [mx, my] = L.place === "well" ? [W / 2 - 60, 140] : [220, 70];
    circle(c, mx, my, 26, "#f2efe2"); circle(c, mx + 70, my - 20, 13, "#e8d9c4"); circle(c, mx - 8, my - 6, 6, "rgba(0,0,0,0.08)");
  }
  if (v("electric-air")) rect(c, 0, 0, W, G, "rgba(140,90,255,0.12)");
  // The same hills, in every era.
  c.fillStyle = P.hills;
  c.beginPath(); c.moveTo(0, G - 40);
  for (let x = 0; x <= W; x += 40) c.lineTo(x, G - 40 - Math.sin(x / 140) * 22 - Math.sin(x / 57) * 8);
  c.lineTo(W, G); c.lineTo(0, G); c.fill();
  // The ground.
  rect(c, 0, G, W, H - G, P.ground);
  if (L.era !== "prehistory" && !v("never-built")) rect(c, 0, G, W, 40, L.era === "candlelight" ? P.road : shade(P.road, 1.25));
}

// paintLayer draws the place itself on its own transparent layer, so the
// mathematical changes can repeat, skew or reflect it.
function paintLayer(c, L, A, P, R) {
  if (L.vis.has("never-built") || L.era === "prehistory") wilderness(c, L, A, P, R);
  else if (L.era === "far-future") farFuture(c, L, A, P, R);
  else PLACE_PAINTERS[L.place](c, L, A, P, R);
  const v = (k) => L.vis.has(k);
  if (v("war-ruins")) { // Shell holes bitten out of the roofline.
    c.save(); c.globalCompositeOperation = "destination-out";
    for (const r of A.roofs) poly(c, [r.x + r.w * 0.2, r.y - 4, r.x + r.w * 0.55, r.y + 40 + R() * 40, r.x + r.w * 0.8, r.y - 4], "#000");
    c.restore();
  }
  if (v("ancient-stone")) { // Moss and wear on every stone.
    c.save(); c.globalCompositeOperation = "source-atop";
    rect(c, 0, 0, W, H, "rgba(120,100,40,0.18)");
    c.fillStyle = "rgba(70,110,40,0.55)";
    for (let i = 0; i < 260; i++) { c.beginPath(); c.arc(R() * W, G - R() * R() * 260, 2 + R() * 4, 0, TAU); c.fill(); }
    c.restore();
  }
  if (v("brick-repeat") && A.windows.length) { // One patch of wall, stamped over and over.
    const w = A.windows[0];
    const patch = canvasOf(48, 36);
    patch.getContext("2d").drawImage(c.canvas, w.x - 8, w.y - 6, 48, 36, 0, 0, 48, 36);
    c.save(); c.globalCompositeOperation = "source-atop"; c.globalAlpha = 0.6;
    for (let y = G - 220; y < G; y += 36) for (let x = 0; x < W; x += 48) c.drawImage(patch, x, y);
    c.restore();
  }
}

// compose puts the place layer into the picture, as this reality's
// mathematics allows.
function compose(c, layer, L, A) {
  const v = (k) => L.vis.has(k);
  if (v("long-corridor")) { // The place again, further away, and again.
    for (const s of [0.35, 0.5, 0.7]) {
      c.save(); c.globalAlpha = 0.55 + s * 0.4;
      c.translate(W / 2, G); c.scale(s, s); c.translate(-W / 2, -G);
      c.drawImage(layer, 0, 0); c.restore();
    }
  }
  c.save();
  if (v("five-angles")) c.setTransform(1, 0, -0.24, 1, 0.24 * G, 0); // corners that don't add up
  c.drawImage(layer, 0, 0);
  c.restore();
  if (v("near-far")) { // The far wall, also right beside you.
    c.save(); c.beginPath(); c.rect(W * 0.72, 0, W * 0.28, H); c.clip();
    c.globalAlpha = 0.45; c.translate(W * 1.35, -G * 0.6); c.scale(-1.6, 1.6); c.drawImage(layer, 0, 0);
    c.restore();
  }
  if (v("fractal") && A.door) { // Each thing made of smaller copies of itself.
    for (let k = 0; k < 2; k++) {
      const d = A.door;
      c.save(); c.beginPath(); c.rect(d.x, d.y, d.w, d.h); c.clip();
      c.drawImage(c.canvas, 0, 0, W, H, d.x - d.w * 0.4, d.y, d.w * 1.8, d.h * 1.3);
      c.restore();
    }
  }
}

// paintThings adds what stands in the place: people, lamps, era props and the
// still changes of each reality.
function paintThings(c, L, A, P, R) {
  const v = (k) => L.vis.has(k);
  const outdoors = L.place !== "well";
  if (outdoors) {
    if (L.era !== "prehistory" && !v("never-built")) for (const x of [120, 600, 880]) lamp(c, L, A, P, x);
    if (!v("never-built")) {
      person(c, L, A, P, 330 + R() * 60, G + 52, 1.1, "#7a3b3b");
      person(c, L, A, P, 560 + R() * 80, G + 70, 1.25, "#3b5a7a");
      if (R() < 0.6) person(c, L, A, P, 780, G + 48, 1.0, "#5a5a3b");
    }
    if (!v("never-built")) eraProps(c, L, A, P);
  }
  if (v("extra-tree")) tree(c, P, outdoors ? 500 : 480, 1.3, { ground: outdoors ? G + 60 : 260 });
  if (v("chairs-shifted")) {
    const b = A.bench || { x: 250, y: G + 52, w: 60 };
    c.save(); c.setLineDash([4, 4]); c.strokeStyle = "rgba(255,255,255,0.6)"; c.strokeRect(b.x, b.y, b.w, 18); c.restore();
    rect(c, b.x - 26, b.y, b.w, 6, P.wood); rect(c, b.x - 22, b.y + 6, 4, 12, "#333"); rect(c, b.x + b.w - 30, b.y + 6, 4, 12, "#333");
  }
  if (v("strange-dog")) {
    const x = 420, y = G + 82;
    shadow(c, L, x, y, 12);
    rect(c, x - 16, y - 18, 30, 12, "#a0703f"); rect(c, x - 14, y - 8, 4, 8, "#7a5530"); rect(c, x + 8, y - 8, 4, 8, "#7a5530");
    circle(c, x + 18, y - 22, 8, "#a0703f"); circle(c, x + 20, y - 24, 1.6, "#000");
    c.font = "12px system-ui"; c.fillStyle = "#fff"; c.textAlign = "left"; c.fillText("!", x + 28, y - 34);
  }
  if (v("shrine") && A.door) {
    const d = A.door;
    for (let i = 0; i < 5; i++) {
      const x = d.x - 14 + i * ((d.w + 28) / 4);
      rect(c, x - 2, d.y + d.h - 12, 4, 10, "#f3ead0"); circle(c, x, d.y + d.h - 15, 3, "#ffb84a");
    }
    for (let i = 0; i < 6; i++) circle(c, d.x - 30 + i * ((d.w + 60) / 5), d.y - 14 + Math.sin(i) * 4, 5, i % 2 ? "#d8323c" : "#f2c14e");
  }
  if (v("abandoned")) { // Weeds up every wall.
    c.strokeStyle = "#4f6b2f"; c.lineWidth = 2;
    for (let i = 0; i < 70; i++) { const x = R() * W; c.beginPath(); c.moveTo(x, G); c.lineTo(x + R() * 8 - 4, G - 10 - R() * 24); c.stroke(); }
  }
  if (v("war-ruins")) for (let i = 0; i < 5; i++) poly(c, [100 + i * 190, G + 40, 140 + i * 190, G + 8, 190 + i * 190, G + 40], shade(P.stone, 0.6));
  if (v("parallel-meet")) { // Two lines that meet just past the door.
    const meet = A.door ? [A.door.x + A.door.w / 2, A.door.y + A.door.h + 4] : [W / 2, G];
    c.strokeStyle = "rgba(255,255,255,0.85)"; c.lineWidth = 4;
    for (const x of [340, 620]) { c.beginPath(); c.moveTo(x, H); c.lineTo(meet[0], meet[1]); c.stroke(); }
  }
  if (v("placeholder")) { // A texture that never loaded.
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) rect(c, 820 + x * 14, G + 10 + y * 14, 14, 14, (x + y) % 2 ? "#000" : "#ff00dc");
  }
  if (v("fountain")) { // There for you; not for them.
    c.save(); c.globalAlpha = 0.6;
    c.beginPath(); c.ellipse(250, G + 74, 60, 12, 0, 0, TAU); c.fillStyle = shade(P.stone, 0.9); c.fill();
    rect(c, 244, G + 30, 12, 44, shade(P.stone, 0.8));
    c.restore();
    A.fountain = { x: 250, y: G + 30 };
  }
  if (v("map-wrong")) {
    rect(c, 860, G + 4, 70, 50, "#f2ead0"); rect(c, 893, G + 54, 4, 30, "#333");
    c.strokeStyle = "#c23"; c.lineWidth = 2; c.beginPath(); c.moveTo(866, G + 14); c.bezierCurveTo(920, G + 10, 870, G + 50, 922, G + 46); c.stroke();
    c.strokeStyle = "#236"; c.beginPath(); c.moveTo(870, G + 46); c.lineTo(924, G + 12); c.stroke();
    c.font = "bold 9px system-ui"; c.fillStyle = "#000"; c.textAlign = "center"; c.fillText("YOU ARE HERE?", 895, G + 32);
  }
  if (v("mismatched-exit")) { // A way out onto somewhere else's night.
    const ex = 900;
    c.save(); c.beginPath(); c.moveTo(ex, G + 50); c.lineTo(ex, G - 40); c.arc(ex + 30, G - 40, 30, Math.PI, 0); c.lineTo(ex + 60, G + 50); c.closePath();
    c.clip(); rect(c, ex - 10, G - 80, 80, 140, "#0b0f2b");
    for (let i = 0; i < 12; i++) circle(c, ex + 2 + R() * 56, G - 70 + R() * 100, 1.2, "#fff");
    c.restore();
    c.strokeStyle = "#b9a"; c.lineWidth = 3; c.strokeRect(ex - 2, G - 70, 64, 120);
  }
  if (v("always-been")) { // A monolith nobody else finds strange.
    poly(c, [690, G + 70, 700, G - 70, 732, G - 70, 742, G + 70], "#151515");
    A.object = A.object || { x: 716, y: G };
  }
  if (v("plaque")) {
    circle(c, 200, G - 90, 18, "#2a4f9a"); circle(c, 200, G - 90, 15, "#2f5bb0");
    c.font = "bold 6px system-ui"; c.fillStyle = "#fff"; c.textAlign = "center";
    c.fillText("ON THIS SPOT", 200, G - 93); c.fillText("IT HAPPENED", 200, G - 85);
  }
  if (v("unobserved")) A.object = { x: 160, y: G + 60 };
  if (v("flooded")) flood(c, L, A, P);
  if (v("ledges")) { // Every ledge a perch.
    c.strokeStyle = "rgba(255,240,150,0.95)"; c.lineWidth = 3;
    for (const r of A.roofs) { c.beginPath(); c.moveTo(r.x, roofY(r, r.x)); if (r.eave) c.lineTo(r.x + r.w / 2, r.y); c.lineTo(r.x + r.w, roofY(r, r.x + r.w)); c.stroke(); }
    for (const w of A.windows) { c.beginPath(); c.moveTo(w.x - 2, w.y + w.h + 2); c.lineTo(w.x + w.w + 2, w.y + w.h + 2); c.stroke(); }
  }
}

// roofY is the height of a roof at x: level for a flat roof, on the slope for
// a pitched one.
function roofY(r, x) {
  if (!r.eave) return r.y;
  return r.y + (Math.abs(x - (r.x + r.w / 2)) / (r.w / 2)) * (r.eave - r.y);
}

function eraProps(c, L, A, P) {
  const era = L.era;
  if (era === "candlelight" || era === "gaslight") { // A horse and cart.
    rect(c, 700, G + 22, 90, 28, P.wood); circle(c, 715, G + 52, 12, "#3a2a1a"); circle(c, 775, G + 52, 12, "#3a2a1a");
    rect(c, 800, G + 18, 44, 18, "#6b4a2f"); rect(c, 836, G + 4, 12, 20, "#6b4a2f");
    for (const x of [804, 812, 830, 838]) rect(c, x, G + 36, 4, 18, "#5a3a20");
    if (era === "gaslight") { // Coal smoke over the roofs.
      c.fillStyle = "rgba(60,55,50,0.35)";
      for (const r of A.roofs) for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(r.x + r.w * 0.8 + i * 8, r.y - 12 - i * 16, 8 + i * 4, 0, TAU); c.fill(); }
    }
  }
  if (era === "trams") {
    rect(c, 560, G + 2, 220, 46, "#a8322d"); rect(c, 560, G + 2, 220, 8, "#e9d9a8");
    for (let i = 0; i < 6; i++) rect(c, 574 + i * 34, G + 14, 22, 16, P.glass);
    c.strokeStyle = "#222"; c.lineWidth = 2; c.beginPath(); c.moveTo(670, G + 2); c.lineTo(690, G - 50); c.moveTo(0, G - 50); c.lineTo(W, G - 50); c.stroke();
  }
  if (era === "present" && L.place !== "park" && L.place !== "kirkstall-abbey") {
    rect(c, 640, G + 14, 100, 26, "#3d6fb0"); rect(c, 660, G + 2, 56, 16, "#3d6fb0"); rect(c, 666, G + 5, 44, 10, P.glass);
    circle(c, 662, G + 40, 9, "#222"); circle(c, 718, G + 40, 9, "#222");
  }
  if (era === "green-future") { // Plants on every roof, and a quiet pod.
    for (const r of A.roofs) for (let x = r.x; x <= r.x + r.w; x += 12) circle(c, x, roofY(r, x) - 4, 8, "#3f9a4a");
    c.beginPath(); c.ellipse(700, G + 10, 60, 18, 0, 0, TAU); c.fillStyle = "#f2f6f5"; c.fill();
    c.beginPath(); c.ellipse(700, G + 4, 34, 10, 0, 0, TAU); c.fillStyle = P.glass; c.fill();
  }
}

// flood puts the street under water, with the place reflected in it and a
// boat to cross by.
function flood(c, L, A, P) {
  const top = G + 18;
  c.save();
  c.beginPath(); c.rect(0, top, W, H - top); c.clip();
  c.globalAlpha = 0.35; c.translate(0, top * 2); c.scale(1, -1); c.drawImage(c.canvas, 0, 0);
  c.restore();
  rect(c, 0, top, W, H - top, "rgba(40,90,130,0.55)");
  c.strokeStyle = "rgba(255,255,255,0.35)"; c.lineWidth = 1.5;
  for (let y = top + 10; y < H; y += 14) { c.beginPath(); c.moveTo(0, y); for (let x = 0; x <= W; x += 30) c.lineTo(x, y + Math.sin(x / 40 + y) * 2); c.stroke(); }
  poly(c, [300, G + 60, 420, G + 60, 400, G + 78, 320, G + 78], P.wood);
  A.water = { x: W / 2, y: top + 30, rx: W / 2, ry: 30 };
}

// ── Ways of seeing ───────────────────────────────────────────────────────────

// eachPixel runs fn over every pixel of the picture, with luminance l and an
// edge strength e (how sharply the brightness changes), for the observers
// who see the world differently.
function eachPixel(c, fn) {
  const img = c.getImageData(0, 0, W, H);
  const d = img.data;
  const lum = new Float32Array(W * H);
  for (let i = 0, p = 0; p < lum.length; i += 4, p++) lum[p] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  for (let y = 0, p = 0; y < H; y++) {
    for (let x = 0; x < W; x++, p++) {
      const e = x < W - 1 && y < H - 1 ? Math.abs(lum[p] - lum[p + 1]) + Math.abs(lum[p] - lum[p + W]) : 0;
      const i = p * 4;
      const out = fn(d[i], d[i + 1], d[i + 2], lum[p], e, x, y);
      d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2];
    }
  }
  c.putImageData(img, 0, 0);
}

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
function thermalRamp(t) { // black → purple → red → yellow → white
  const stops = [[0, 0, 20], [90, 0, 140], [230, 30, 40], [255, 210, 0], [255, 255, 240]];
  const f = Math.min(0.999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(f), k = f - i, a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

const SEEING = {
  echo: (r, g, b, l, e) => { const v = clamp(e * 3); return [v * 0.5, v * 0.7, clamp(v + 18)]; },
  smell: (r, g, b) => { const y = (r + g) / 2; return [y, y, b * 0.9 + 20]; },
  ultraviolet: (r, g, b, l) => [clamp(r * 0.5 + b * 0.5 + 30), g * 0.35, clamp(b * 1.2 + 50 + (g > 120 && r < 140 ? 60 : 0))],
  "night-sight": (r, g, b, l) => { const v = clamp(l * 1.5 + 25); return [v * 0.55, v, v * 0.6]; },
  thermal: (r, g, b, l) => thermalRamp(l / 400),
  touch: (r, g, b, l, e, x, y) => { const n = ((x * 73856093) ^ (y * 19349663)) & 31; const v = clamp(l * 0.8 + n + e); return [v, v * 0.9, v * 0.8]; },
  sonar: (r, g, b, l, e) => [clamp(l * 0.15 + e * 1.5), clamp(l * 0.4 + e * 2), clamp(l * 0.7 + 60 + e * 2)],
  "hyper-colour": (r, g, b, l, e, x) => { const q = (v) => Math.round(v / 64) * 64; const s = Math.sin(x / 40) * 60; return [clamp(q(r) + s), clamp(q(g) - s), clamp(q(b) + s * 0.5)]; },
  vibration: (r, g, b, l) => { const v = l * 0.5 + 60; return [v, v, v]; },
  signals: (r, g, b, l, e) => { const v = clamp(e * 3); return [v * 0.2, v, v * 0.45]; },
  alien: (r, g, b) => [255 - g, 255 - b, 255 - r],
  "other-senses": (r, g, b, l, e, x, y) => { const dx = x / W - 0.5, dy = y / H - 0.5; const vig = 1 - (dx * dx + dy * dy) * 1.4; return [clamp(g * vig), clamp(b * vig + 20), clamp(r * vig)]; },
};

function see(c, L, A) {
  const o = L.observer;
  if (!o) return;
  if (o === "child") { // Everything taller: the eye is nearer the ground.
    const copy = canvasOf(W, H); copy.getContext("2d").drawImage(c.canvas, 0, 0);
    c.save(); c.translate(W / 2, H); c.scale(1.3, 1.3); c.translate(-W / 2, -H); c.drawImage(copy, 0, 0); c.restore();
    c.save(); c.globalCompositeOperation = "saturation"; c.globalAlpha = 0.3; rect(c, 0, 0, W, H, "hsl(0,100%,50%)"); c.restore();
    // The moving parts follow the zoom.
    const zx = (x) => W / 2 + (x - W / 2) * 1.3, zy = (y) => H + (y - H) * 1.3;
    if (A.clock) A.clock = { x: zx(A.clock.x), y: zy(A.clock.y), r: A.clock.r * 1.3 };
    A.windows = A.windows.map((w) => ({ x: zx(w.x), y: zy(w.y), w: w.w * 1.3, h: w.h * 1.3 }));
    A.figures = A.figures.map((f) => ({ x: zx(f.x), y: zy(f.y), s: f.s * 1.3 }));
    A.lamps = A.lamps.map((l) => ({ x: zx(l.x), y: zy(l.y) }));
    if (A.fountain) A.fountain = { x: zx(A.fountain.x), y: zy(A.fountain.y) };
    if (A.object) A.object = { x: zx(A.object.x), y: zy(A.object.y) };
    return;
  }
  if (o === "far-sight") { // A mouse in a far field, seen as if close.
    const f = A.far || { x: 860, y: G + 4 };
    rect(c, f.x - 2, f.y - 2, 4, 2, "#6b5a4a");
    const r = 70, zoom = 5, cx = 120, cy = 110;
    c.save(); c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.clip();
    c.imageSmoothingEnabled = false;
    c.drawImage(c.canvas, f.x - r / zoom, f.y - r / zoom, (2 * r) / zoom, (2 * r) / zoom, cx - r, cy - r, 2 * r, 2 * r);
    c.restore();
    c.strokeStyle = "#fff"; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke();
    return;
  }
  if (SEEING[o]) eachPixel(c, SEEING[o]);
  if (o === "thermal") for (const f of A.figures) { c.save(); c.globalCompositeOperation = "lighter"; circle(c, f.x, f.y - 26 * f.s, 18 * f.s, "rgba(255,200,60,0.5)"); c.restore(); }
  if (o === "smell") { // Scent trails: who passed, and which way.
    c.strokeStyle = "rgba(230,220,90,0.55)"; c.lineWidth = 3;
    for (let k = 0; k < 4; k++) { c.beginPath(); c.moveTo(0, G + 30 + k * 18); for (let x = 0; x <= W; x += 20) c.lineTo(x, G + 30 + k * 18 + Math.sin(x / 50 + k) * 8); c.stroke(); }
  }
}

// paintBase paints everything still about the picture into c and returns the
// anchors the moving parts are drawn against.
function paintBase(c, layer, L) {
  const P = PALETTES[L.era] || PALETTES.present;
  const R = rng(L.seed);
  const A = newAnchors();
  c.clearRect(0, 0, W, H);
  paintSky(c, L, P, R);
  const lc = layer.getContext("2d");
  lc.clearRect(0, 0, W, H);
  paintLayer(lc, L, A, P, R);
  compose(c, layer, L, A);
  paintThings(c, L, A, P, R);
  see(c, L, A);
  return A;
}

// ── The moving parts ─────────────────────────────────────────────────────────

function drawWalker(c, x, y, t, colour) {
  const swing = Math.sin(t / 140) * 4;
  rect(c, x - 5, y - 30, 10, 22, colour);
  rect(c, x - 4 + swing, y - 9, 3, 9, "#222"); rect(c, x + 1 - swing, y - 9, 3, 9, "#222");
  circle(c, x, y - 36, 6, "#e0b994");
}

function drawFrame(ctx, base, L, A, t) {
  const v = (k) => L.vis.has(k);
  const S = L.strength;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  // A consensus that is slipping jolts now and then.
  if (S.consensus && Math.sin(t / 900) > 0.985 - S.consensus * 0.004) ctx.translate((Math.sin(t) * 6) | 0, 0);
  if (v("loop")) { // Walk straight on and you come back round.
    const off = (t * 0.03) % W;
    ctx.drawImage(base, -off, 0); ctx.drawImage(base, W - off, 0);
  } else ctx.drawImage(base, 0, 0);

  if (S.quantum) { // A neighbouring branch shows through.
    ctx.globalAlpha = 0.08 + 0.05 * S.quantum;
    ctx.drawImage(base, Math.sin(t / 700) * (4 + S.quantum * 2), Math.cos(t / 900) * 2);
    ctx.globalAlpha = 1;
  }
  if (v("heat-shimmer")) for (let y = G - 60; y < H; y += 4) ctx.drawImage(base, 0, y, W, 4, Math.sin(y / 9 + t / 160) * 2.5, y, W, 4);
  if (v("extra-direction")) {
    ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = 0.22;
    ctx.translate(W / 2, H / 2); ctx.rotate(Math.sin(t / 2000) * 0.08); ctx.scale(1.04, 1.04); ctx.translate(-W / 2, -H / 2);
    ctx.filter = "hue-rotate(160deg)"; ctx.drawImage(base, 0, 0); ctx.restore();
  }
  if (v("reflection-lag")) { ctx.save(); ctx.globalAlpha = 0.3; ctx.globalCompositeOperation = "screen"; ctx.drawImage(base, 4 + Math.sin(t / 300) * 2, 0); ctx.restore(); }
  if (v("texture-pop") && (t / 1600) % 1 < 0.45) { // Far textures load late.
    const small = scratch(W / 12, (G - 20) / 12);
    small.getContext("2d").drawImage(ctx.canvas, 0, 0, W, G - 20, 0, 0, small.width, small.height);
    ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, W, G - 20); ctx.restore();
  }

  if (A.clock) { // The hands, keeping this reality's time.
    const d = new Date(Date.now() + (v("clock-fast") ? 60000 : 0));
    const hand = (ang, len, w) => {
      ctx.strokeStyle = "#111"; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(A.clock.x, A.clock.y);
      ctx.lineTo(A.clock.x + Math.sin(ang) * len, A.clock.y - Math.cos(ang) * len); ctx.stroke();
    };
    hand(((d.getHours() % 12) + d.getMinutes() / 60) / 12 * TAU, A.clock.r * 0.5, 3);
    hand(d.getMinutes() / 60 * TAU, A.clock.r * 0.8, 2);
    hand((d.getSeconds() + d.getMilliseconds() / 1000) / 60 * TAU, A.clock.r * 0.85, 1);
  }
  if (v("window-count")) { // Count them again: a different answer.
    const tick = Math.floor(t / 700);
    A.windows.forEach((w, i) => { if (((i * 2654435761 + tick * 40503) >>> 0) % 5 === 0) rect(ctx, w.x - 1, w.y - 1, w.w + 2, w.h + 2, "rgba(30,30,30,0.95)"); });
  }
  if (v("repeat-walker")) { // The same passer-by, again and again.
    for (let k = 0; k < 3; k++) drawWalker(ctx, ((t * 0.06 + k * 320) % (W + 60)) - 30, G + 92, t, "#6b3b7a");
  }
  if (v("music")) {
    ctx.font = "20px serif"; ctx.textAlign = "center";
    for (let k = 0; k < 5; k++) {
      const p = ((t / 3000 + k / 5) % 1);
      ctx.fillStyle = `rgba(255,255,255,${0.9 - p})`;
      ctx.fillText(k % 2 ? "♪" : "♫", 760 + Math.sin(p * 9 + k) * 20, G - p * 140);
    }
  }
  if (v("low-gravity")) { // Dropped things drift down like leaves.
    for (let k = 0; k < 10; k++) {
      const p = (t / 9000 + k / 10) % 1;
      const x = (k * 97) % W + Math.sin(p * 12 + k) * 30;
      ctx.save(); ctx.translate(x, p * (G + 60)); ctx.rotate(p * 6 + k);
      rect(ctx, -6, -3, 12, 6, k % 2 ? "#d9a441" : "#c44");
      ctx.restore();
    }
  }
  if (v("water-uphill")) { // Silver threads climbing the walls.
    ctx.strokeStyle = "rgba(220,240,255,0.85)"; ctx.lineWidth = 2;
    for (let k = 0; k < 8; k++) {
      const x = 80 + k * 110, p = (t / 2500 + k * 0.13) % 1;
      ctx.beginPath(); ctx.moveTo(x, G + 40);
      for (let y = 0; y < 160 * p; y += 8) ctx.lineTo(x + Math.sin((y + t / 30) / 14) * 4, G + 40 - y);
      ctx.stroke();
    }
  }
  if (v("slow-sound") && A.figures.length) { // Footsteps heard a second late.
    const f = A.figures[0];
    for (let k = 0; k < 3; k++) {
      const p = ((t / 1800) + k / 3) % 1;
      ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - p)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(f.x, f.y, 10 + p * 90, 3 + p * 22, 0, 0, TAU); ctx.stroke();
    }
  }
  if (v("electric-air") && Math.sin(t / 130) > 0.7) {
    const a = A.lamps[Math.floor(t / 400) % Math.max(1, A.lamps.length)] || { x: 480, y: 120 };
    ctx.strokeStyle = "rgba(200,170,255,0.95)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(a.x, a.y);
    for (let k = 1; k < 7; k++) ctx.lineTo(a.x + Math.sin(t / 50 + k * 3) * 18, a.y - k * 12);
    ctx.stroke();
  }
  if (v("unnamed-colours")) { ctx.save(); ctx.globalCompositeOperation = "hue"; ctx.globalAlpha = 0.25; rect(ctx, 0, 0, W, G, `hsl(${(t / 30) % 360},100%,50%)`); ctx.restore(); }
  if (A.object && v("unobserved")) { // Only there while someone looks.
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t / 600);
    rect(ctx, A.object.x - 8, A.object.y - 70, 16, 70, "#8a8a8a"); circle(ctx, A.object.x, A.object.y - 80, 14, "#9a9a9a");
    ctx.globalAlpha = 1;
  }
  if (A.fountain) {
    ctx.strokeStyle = "rgba(200,230,255,0.75)"; ctx.lineWidth = 2;
    for (let k = -3; k <= 3; k++) {
      const h = 40 + Math.sin(t / 200 + k) * 6;
      ctx.beginPath(); ctx.moveTo(A.fountain.x, A.fountain.y); ctx.quadraticCurveTo(A.fountain.x + k * 12, A.fountain.y - h, A.fountain.x + k * 22, A.fountain.y + 40); ctx.stroke();
    }
  }
  if (v("sky-grid") && (t / 2600) % 1 < 0.18) { // For an instant, the grid.
    ctx.strokeStyle = "rgba(0,255,200,0.55)"; ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, G - 40); ctx.stroke(); }
    for (let y = 0; y <= G - 40; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  }
  if (L.observer === "echo" || L.observer === "sonar") { // Calls ringing out and back.
    for (let k = 0; k < 3; k++) {
      const p = ((t / 2200) + k / 3) % 1;
      ctx.strokeStyle = `rgba(150,200,255,${0.7 * (1 - p)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(W / 2, H + 20, 40 + p * 520, Math.PI, TAU); ctx.stroke();
    }
  }
  if (L.observer === "vibration") {
    for (const f of A.figures) {
      const p = (t / 900 + f.x / 300) % 1;
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - p)})`; ctx.beginPath(); ctx.ellipse(f.x, f.y, 6 + p * 60, 2 + p * 14, 0, 0, TAU); ctx.stroke();
    }
  }
  if (L.observer === "signals") {
    ctx.fillStyle = "rgba(80,255,140,0.9)";
    for (let k = 0; k < 14; k++) rect(ctx, (k * 131 + t * 0.2 * (1 + (k % 3))) % W, 40 + ((k * 53) % 200), 4, 4, "rgba(80,255,140,0.9)");
  }

  // Simulation: the deeper you are, the more the rendering shows.
  if (S.simulation) {
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
    if (S.simulation >= 3) {
      const small = scratch(W / 3, H / 3);
      small.getContext("2d").drawImage(ctx.canvas, 0, 0, small.width, small.height);
      ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, W, H); ctx.restore();
    }
  }
  if (v("fan-hum")) { const y = (t * 0.08) % (H + 60) - 30; rect(ctx, 0, y, W, 24, "rgba(255,255,255,0.07)"); }
  ctx.restore();
}

// ── The picture ──────────────────────────────────────────────────────────────

const FADE_MS = 700;

export function createPicture(canvas) {
  const ctx = canvas.getContext("2d");
  canvas.width = W; canvas.height = H;
  const base = canvasOf(W, H), layer = canvasOf(W, H), prev = canvasOf(W, H);
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let look = null, anchors = null, fadeFrom = 0, raf = 0, running = false;

  const frame = (now) => {
    raf = 0;
    if (!look) return;
    drawFrame(ctx, base, look, anchors, reduced ? 0 : now);
    const fade = (now - fadeFrom) / FADE_MS;
    const fading = fadeFrom && fade < 1;
    if (fading) { ctx.globalAlpha = 1 - fade; ctx.drawImage(prev, 0, 0); ctx.globalAlpha = 1; }
    if ((running || fading) && !reduced) raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  return {
    // update repaints the picture for a new session state, fading from the
    // last one.
    update(sess) {
      const next = lookFor(sess);
      if (look && running && !reduced) { prev.getContext("2d").clearRect(0, 0, W, H); prev.getContext("2d").drawImage(canvas, 0, 0); fadeFrom = performance.now(); }
      else fadeFrom = 0;
      look = next;
      anchors = paintBase(base.getContext("2d"), layer, look);
      canvas.dataset.place = look.place;
      canvas.dataset.visuals = [...look.vis].join(" ");
      kick();
    },
    start() { running = true; kick(); },
    stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
  };
}
