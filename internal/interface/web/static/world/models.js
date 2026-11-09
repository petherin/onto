// models.js: the things a place is furnished with that have a shape of
// their own (people, cars, trees), made of low-poly parts in their own
// space, standing at the origin and facing +z. Builder.model (build.js)
// sets one down in a world; the three.js view (gl-three.js) also turns a
// person's parts into a figure whose arms and legs swing as they walk.
//
// A part is a list of polygons, each { pts, rgb, mat, from }: from is a
// point inside the solid, so the face can be turned to face away from it.

const TAU = Math.PI * 2;

// A Kit collects one part's polygons.
class Kit {
  constructor() { this.polys = []; }

  face(pts, rgb, from, mat) { this.polys.push({ pts, rgb, from, mat }); }

  box(x0, x1, y0, y1, z0, z1, rgb, mat) {
    const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    this.face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], rgb, c, mat);
    this.face([[x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0]], rgb, c, mat);
    this.face([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], rgb, c, mat);
    this.face([[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]], rgb, c, mat);
    this.face([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], rgb, c, mat);
    this.face([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], rgb, c, mat);
  }

  // limb is a tapering tube from a to b (radius r0 to r1), its section
  // squashed by flat (front to back) when it stands upright; caps closes
  // its ends.
  limb(a, b, r0, r1, sides, rgb, { mat, flat = 1, caps = true, capRgb } = {}) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(...d) || 1;
    const k = d.map((v) => v / len);
    // Two directions across the tube: u (sideways) and w (front to back).
    let u = Math.abs(k[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const dot = u[0] * k[0] + u[1] * k[1] + u[2] * k[2];
    u = norm([u[0] - k[0] * dot, u[1] - k[1] * dot, u[2] - k[2] * dot]);
    const w = cross(k, u);
    const ring = (p, r) => Array.from({ length: sides }, (_, i) => {
      const t = (i / sides) * TAU, cu = Math.cos(t) * r, cw = Math.sin(t) * r * flat;
      return [p[0] + u[0] * cu + w[0] * cw, p[1] + u[1] * cu + w[1] * cw, p[2] + u[2] * cu + w[2] * cw];
    });
    const A = ring(a, r0), B = ring(b, r1);
    const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.face([A[i], A[j], B[j], B[i]], rgb, c, mat);
    }
    if (caps) {
      if (r0 > 0) this.face(A.slice().reverse(), capRgb || rgb, b, mat);
      if (r1 > 0) this.face(B, capRgb || rgb, a, mat);
    }
  }

  // blob is a lumpy round mass (a crown of leaves, a head, a bush): an
  // icosahedron (subdivided once with fine) stretched to radii r, its
  // corners pushed in or out by up to jag of the radius.
  blob(c, r, rgb, { jag = 0, seed = 1, fine = false, mat, shade = 0 } = {}) {
    const { verts, faces } = fine ? ICO_FINE : ICO;
    let s = seed >>> 0 || 1;
    const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const pts = verts.map((v) => {
      const k = 1 + (rand() * 2 - 1) * jag;
      return [c[0] + v[0] * r[0] * k, c[1] + v[1] * r[1] * k, c[2] + v[2] * r[2] * k];
    });
    for (const f of faces) {
      const p = f.map((i) => pts[i]);
      // The underside a little darker (light through leaves, not off them).
      const y = (verts[f[0]][1] + verts[f[1]][1] + verts[f[2]][1]) / 3;
      this.face(p, shade ? scaleRgb(rgb, 1 + y * shade) : rgb, c, mat);
    }
  }

  // extrude is a convex outline in (z, y) given thickness across x, from
  // x0 to x1 (narrowing to inset at the top for a car's cabin).
  extrude(outline, x0, x1, rgb, { mat, inset = 0, top = Infinity } = {}) {
    const xs = (y, side) => (y >= top ? (side ? x1 - inset : x0 + inset) : side ? x1 : x0);
    const L = outline.map(([z, y]) => [xs(y, 0), y, z]), Rr = outline.map(([z, y]) => [xs(y, 1), y, z]);
    const cy = outline.reduce((s, p) => s + p[1], 0) / outline.length, cz = outline.reduce((s, p) => s + p[0], 0) / outline.length;
    const c = [(x0 + x1) / 2, cy, cz];
    this.face(L, rgb, c, mat);
    this.face(Rr.slice().reverse(), rgb, c, mat);
    const sides = [];
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      sides.push([L[i], L[j], Rr[j], Rr[i]]);
    }
    return { sides: sides.map((pts) => ({ pts, c })), left: L, right: Rr, c };
  }
}

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scaleRgb = (rgb, k) => rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * k))));
const mixRgb = (a, b, t) => a.map((c, i) => Math.round(c + (b[i] - c) * t));

// The icosahedron, and once subdivided, on the unit sphere.
function icosahedron() {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  return { verts, faces };
}
function subdivide({ verts, faces }) {
  const out = verts.slice(), memo = new Map(), nf = [];
  const mid = (a, b) => {
    const key = a < b ? a + "," + b : b + "," + a;
    if (!memo.has(key)) { out.push(norm([(out[a][0] + out[b][0]) / 2, (out[a][1] + out[b][1]) / 2, (out[a][2] + out[b][2]) / 2])); memo.set(key, out.length - 1); }
    return memo.get(key);
  };
  for (const [a, b, c] of faces) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  return { verts: out, faces: nf };
}
const ICO = icosahedron();
const ICO_FINE = subdivide(ICO);

// pick is one of list, by r in [0, 1).
const pick = (list, r) => list[Math.floor(r * list.length) % list.length];

// ── People ──────────────────────────────────────────────────────────────────

const SKIN = [[241, 204, 172], [224, 185, 148], [198, 150, 110], [160, 108, 74], [112, 74, 50], [84, 56, 40]];
const HAIR = [[40, 28, 20], [24, 20, 18], [92, 60, 34], [190, 150, 90], [150, 70, 40], [150, 146, 140]];
const LEGS = [[40, 46, 66], [34, 34, 36], [60, 74, 110], [96, 84, 66], [70, 70, 74]];

// personLook is how someone is dressed: coat the colour given, the rest
// chosen by seed (any number), with a hat in eras that wore them and an
// umbrella in the wet.
export function personLook(coat, seed, { hat = false, umbrella = false } = {}) {
  let s = (Math.abs(Math.floor(seed * 9973)) + 7) >>> 0;
  const r = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 16777216; };
  return {
    coat, skin: pick(SKIN, r()), hair: pick(HAIR, r()), legs: pick(LEGS, r()),
    long: r() < 0.3, // a long coat or a dress
    build: 0.92 + r() * 0.16,
    hat, umbrella,
  };
}

// person is someone standing: their parts, each round its own pivot (the
// hips for the legs, the shoulders for the arms), and where those pivots
// are on the body. Scale s; 1 is about 1.75m tall.
export function person(look, s = 1) {
  const b = look.build * s;
  const hipY = 0.9 * s, shoulderY = 1.42 * s, hipX = 0.095 * b, shoulderX = 0.205 * b;
  const shoes = [28, 26, 26];
  const leg = () => {
    const k = new Kit();
    k.limb([0, 0, 0], [0, -0.82 * s, 0], 0.085 * b, 0.058 * b, 6, look.legs);
    k.box(-0.06 * b, 0.06 * b, -0.9 * s, -0.82 * s, -0.07 * s, 0.13 * s, shoes);
    return k.polys;
  };
  const arm = (side) => {
    const k = new Kit();
    const hand = [side * 0.02 * b, -0.6 * s, 0.02 * s];
    k.limb([0, 0, 0], hand, 0.062 * b, 0.048 * b, 6, look.coat);
    k.blob([hand[0], hand[1] - 0.06 * s, hand[2]], [0.045 * b, 0.065 * s, 0.045 * b], look.skin, { seed: 3 });
    return k.polys;
  };
  const body = new Kit();
  // Hips and body, tapering out to the shoulders; a long coat flares to the knee.
  body.limb([0, hipY - 0.06 * s, 0], [0, hipY + 0.12 * s, 0], 0.16 * b, 0.165 * b, 8, look.long ? look.coat : look.legs, { flat: 0.68 });
  body.limb([0, hipY + 0.12 * s, 0], [0, shoulderY + 0.04 * s, 0], 0.165 * b, 0.215 * b, 8, look.coat, { flat: 0.6 });
  if (look.long) body.limb([0, hipY - 0.42 * s, 0], [0, hipY + 0.02 * s, 0], 0.24 * b, 0.165 * b, 8, scaleRgb(look.coat, 0.92), { flat: 0.75, caps: false });
  body.limb([0, shoulderY + 0.04 * s, 0], [0, 1.53 * s, 0], 0.05 * b, 0.05 * b, 5, look.skin);
  const head = [0, 1.64 * s, 0.01 * s];
  body.blob(head, [0.1 * s, 0.125 * s, 0.11 * s], look.skin, { fine: true, seed: 5 });
  // Hair over the crown and the back of the head; the face shows in front.
  body.blob([0, head[1] + 0.025 * s, head[2] - 0.032 * s], [0.108 * s, 0.118 * s, 0.118 * s], look.hair, { fine: true, seed: 7 });
  // A nose, so you can tell which way they face.
  body.box(-0.015 * s, 0.015 * s, head[1] - 0.03 * s, head[1] + 0.01 * s, head[2] + 0.1 * s, head[2] + 0.125 * s, scaleRgb(look.skin, 0.95));
  if (look.hat) {
    const hy = head[1] + 0.09 * s, dark = [30, 28, 28];
    body.limb([0, hy, 0], [0, hy + 0.012 * s, 0], 0.17 * s, 0.17 * s, 10, dark);
    body.limb([0, hy, 0], [0, hy + 0.13 * s, 0], 0.1 * s, 0.095 * s, 10, dark);
  }
  if (look.umbrella) {
    const top = [0.06 * s, 2.15 * s, 0.12 * s];
    body.limb([0.06 * s, 1.2 * s, 0.2 * s], top, 0.012 * s, 0.012 * s, 4, [20, 20, 20]);
    const canopy = [31, 42, 68], n = 8;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU, rr = 0.58 * s, y = top[1] - 0.22 * s;
      body.face([[top[0] + Math.cos(a0) * rr, y, top[2] + Math.sin(a0) * rr], [top[0] + Math.cos(a1) * rr, y, top[2] + Math.sin(a1) * rr], top], canopy, [top[0], y - 0.3 * s, top[2]]);
    }
  }
  return {
    body: body.polys,
    legL: leg(), legR: leg(), armL: arm(-1), armR: arm(1),
    pivots: { legL: [-hipX, hipY, 0], legR: [hipX, hipY, 0], armL: [-shoulderX, shoulderY, 0], armR: [shoulderX, shoulderY, 0] },
    height: 1.8 * s,
  };
}

// posed is a person's parts put together, the arms and legs turned about
// their pivots by swing (radians; + is the left leg back), for a figure
// that stands still in the world.
export function posed(p, swing = 0) {
  const turn = (polys, pivot, a) => polys.map((q) => ({ ...q, pts: q.pts.map((v) => rotX(v, a, pivot)), from: rotX(q.from, a, pivot) }));
  return [
    ...p.body,
    ...turn(p.legL, p.pivots.legL, swing), ...turn(p.legR, p.pivots.legR, -swing),
    ...turn(p.armL, p.pivots.armL, -swing * 0.8), ...turn(p.armR, p.pivots.armR, swing * 0.8),
  ];
}
// rotX turns a point of a part about the x axis (as three.js's rotation.x:
// positive swings a hanging limb back, to -z) and moves it to its pivot.
function rotX(v, a, pivot) {
  const c = Math.cos(a), s = Math.sin(a);
  return [v[0] + pivot[0], v[1] * c - v[2] * s + pivot[1], v[1] * s + v[2] * c + pivot[2]];
}

// ── Cars ────────────────────────────────────────────────────────────────────

export const CAR_COLOURS = [[180, 40, 40], [40, 70, 150], [230, 230, 225], [30, 30, 32], [120, 120, 125], [60, 120, 70], [210, 170, 40], [150, 155, 160], [90, 30, 40]];
export const CAR_SIZE = { hatch: [0.85, 1.95], saloon: [0.9, 2.3], van: [1.0, 2.5] }; // half width, half length

// car is a car of a kind (hatch, saloon or van) and colour, its length
// along z, its bonnet to +z.
export function car(kind, rgb, glass) {
  const k = new Kit();
  const [hw, hl] = CAR_SIZE[kind] || CAR_SIZE.hatch;
  const tyre = [24, 24, 26], hub = [150, 150, 155], trim = [30, 30, 32];
  const wz = hl - 0.65, wr = 0.32;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.limb([sx * (hw - 0.22), wr, sz * wz], [sx * (hw + 0.02), wr, sz * wz], wr, wr, 10, tyre);
    k.limb([sx * (hw - 0.02), wr, sz * wz], [sx * (hw + 0.035), wr, sz * wz], wr * 0.55, wr * 0.5, 8, hub, { mat: "metal" });
  }
  // The body's side view: low at the bumpers, the bonnet sloping down to the front.
  const low = 0.32, belt = kind === "van" ? 1.0 : 0.92;
  k.extrude([[-hl, low], [hl, low], [hl + 0.04, 0.62], [hl - 0.25, belt - 0.12], [-hl + 0.1, belt], [-hl - 0.04, 0.62]], -hw, hw, rgb, { mat: "metal" });
  // The cabin: a van's all the way back, a saloon's with a boot behind.
  const roof = kind === "van" ? 2.0 : 1.42;
  const cab = kind === "van"
    ? [[-hl + 0.08, belt], [hl - 0.35, belt - 0.1], [hl - 0.95, roof], [-hl + 0.12, roof]]
    : kind === "saloon"
      ? [[-hl + 0.75, belt], [hl - 0.95, belt - 0.07], [hl - 1.75, roof], [-hl + 1.25, roof]]
      : [[-hl + 0.12, belt], [hl - 0.9, belt - 0.07], [hl - 1.6, roof], [-hl + 0.3, roof]];
  const inset = kind === "van" ? 0.04 : 0.1;
  const c = k.extrude(cab, -hw + 0.04, hw - 0.04, rgb, { mat: "metal", inset, top: roof - 0.01 });
  // The windscreen and back window are glass; the roof is the body's colour.
  c.sides.forEach((s, i) => {
    const glassy = i === 1 || i === 3;
    if (kind === "van" && i === 3) return k.face(s.pts, rgb, s.c, "metal");
    k.face(s.pts, glassy ? glass : rgb, s.c, glassy ? "glass" : "metal");
  });
  // Side windows, set just proud of the cabin's sides.
  // (Across, the cabin's side leans in from the belt to the roof.)
  for (const dir of [-1, 1]) {
    const pts = dir < 0 ? c.left : c.right;
    const cz = pts.reduce((s, p) => s + p[2], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const win = pts.map((p) => {
      const y = cy + (p[1] - cy) * 0.72, f = Math.max(0, Math.min(1, (y - belt + 0.07) / (roof - belt + 0.07)));
      const z = cz + (p[2] - cz) * (kind === "van" ? 0.45 : 0.84) + (kind === "van" ? hl * 0.35 : 0);
      return [dir * (hw - 0.04 - inset * f + 0.015), y, z];
    });
    k.face(win, glass, [0, cy, cz], "glass");
  }
  // Lights front and back, a grille, the bumpers.
  for (const sx of [-1, 1]) {
    k.box(sx * (hw - 0.32) - 0.16, sx * (hw - 0.32) + 0.16, 0.6, 0.72, hl - 0.02, hl + 0.05, [245, 242, 225], "glass");
    k.box(sx * (hw - 0.22) - 0.12, sx * (hw - 0.22) + 0.12, 0.62, 0.76, -hl - 0.06, -hl + 0.02, [190, 20, 20]);
  }
  k.box(-0.35, 0.35, 0.45, 0.6, hl, hl + 0.05, trim);
  k.box(-hw, hw, 0.28, 0.42, hl - 0.05, hl + 0.08, trim);
  k.box(-hw, hw, 0.28, 0.42, -hl - 0.08, -hl + 0.05, trim);
  return k.polys;
}

// carFor picks a car's kind and colour by r1 and r2 in [0, 1).
export function carFor(r1, r2) {
  return { kind: r1 < 0.5 ? "hatch" : r1 < 0.85 ? "saloon" : "van", rgb: pick(CAR_COLOURS, r2) };
}

// ── Trees ───────────────────────────────────────────────────────────────────

// SPECIES are the trees: broad-leaved (oak, lime, birch, poplar) or
// conifers (spruce, pine).
export const BROAD = ["oak", "oak", "lime", "lime", "birch", "poplar"];
export const CONIFER = ["spruce", "spruce", "pine"];

// tree is a tree of a species at scale s, its leaves the colour given,
// seeded so no two are alike. Returns its polygons and how far its crown
// spreads (for its shadow).
export function tree(species, s, leaf, bark, seed) {
  const k = new Kit();
  let n = (seed >>> 0) || 1;
  const r = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const crown = (c, rad, shadeLeaf) => k.blob(c, rad, shadeLeaf || leaf, { jag: 0.18, seed: Math.floor(r() * 4294967296), mat: "leaf", shade: 0.25 });
  if (species === "spruce") {
    k.limb([0, 0, 0], [0, 1.2 * s, 0], 0.2 * s, 0.16 * s, 6, bark, { mat: "wood" });
    const tiers = 4;
    for (let i = 0; i < tiers; i++) {
      const y0 = (1.0 + i * 1.15) * s, rr = (1.75 - i * 0.36) * s, sides = 8;
      const tip = [0, y0 + 1.9 * s, 0], twist = r() * TAU;
      const shade = scaleRgb(leaf, 0.85 + i * 0.07);
      for (let j = 0; j < sides; j++) {
        const a0 = twist + (j / sides) * TAU, a1 = twist + ((j + 1) / sides) * TAU;
        const droop = 0.18 * s * (j % 2);
        k.face([[Math.cos(a0) * rr, y0 - droop, Math.sin(a0) * rr], [Math.cos(a1) * rr, y0 - 0.18 * s + droop, Math.sin(a1) * rr], tip], shade, [0, y0 + 0.4 * s, 0], "leaf");
      }
      k.face(Array.from({ length: sides }, (_, j) => [Math.cos(twist + (j / sides) * TAU) * rr, y0 - 0.09 * s, Math.sin(twist + (j / sides) * TAU) * rr]).reverse(), scaleRgb(leaf, 0.6), [0, y0 + 1, 0], "leaf");
    }
    return { polys: k.polys, spread: 1.7 * s };
  }
  if (species === "pine") { // A tall bare trunk with a flat, broken crown.
    const h = 5.2 * s, lean = (r() - 0.5) * 0.5 * s;
    k.limb([0, 0, 0], [lean, h, 0], 0.22 * s, 0.13 * s, 6, scaleRgb(bark, 1.15), { mat: "wood" });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + r(), y = h - 0.4 * s + r() * 0.9 * s, d = (0.6 + r() * 0.5) * s;
      const end = [lean + Math.cos(a) * d, y + 0.3 * s, Math.sin(a) * d];
      k.limb([lean, y - 0.3 * s, 0], end, 0.07 * s, 0.04 * s, 4, bark, { mat: "wood" });
      crown(end, [0.95 * s, 0.6 * s, 0.95 * s]);
    }
    crown([lean, h + 0.4 * s, 0], [1.15 * s, 0.75 * s, 1.15 * s]);
    return { polys: k.polys, spread: 1.8 * s };
  }
  if (species === "birch") { // A slender white trunk, a light, open crown.
    const h = 3.4 * s;
    k.limb([0, 0, 0], [0.1 * s, h, 0], 0.13 * s, 0.07 * s, 6, [222, 220, 210]);
    k.limb([0, 0.3 * s, 0], [0, 0.32 * s, 0], 0.135 * s, 0.135 * s, 6, [50, 48, 46]);
    const light = mixRgb(leaf, [150, 180, 70], 0.3);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + r();
      crown([Math.cos(a) * 0.5 * s, h + (i % 2) * 0.6 * s - 0.3 * s, Math.sin(a) * 0.5 * s], [0.75 * s, 1.1 * s, 0.75 * s], light);
    }
    crown([0.1 * s, h + 0.9 * s, 0], [0.6 * s, 0.8 * s, 0.6 * s], light);
    return { polys: k.polys, spread: 1.2 * s };
  }
  if (species === "poplar") { // Tall and narrow.
    k.limb([0, 0, 0], [0, 2.0 * s, 0], 0.18 * s, 0.14 * s, 6, bark, { mat: "wood" });
    crown([0, 3.0 * s, 0], [1.0 * s, 1.5 * s, 1.0 * s]);
    crown([0, 4.6 * s, 0], [0.85 * s, 1.5 * s, 0.85 * s]);
    crown([0, 5.9 * s, 0], [0.5 * s, 0.9 * s, 0.5 * s], scaleRgb(leaf, 1.1));
    return { polys: k.polys, spread: 1.0 * s };
  }
  // Oak or lime: a stout trunk forking into boughs, a rounded crown of clumps.
  const oak = species === "oak";
  const h = (oak ? 2.0 : 2.4) * s;
  k.limb([0, 0, 0], [0, h, 0], (oak ? 0.32 : 0.26) * s, (oak ? 0.24 : 0.2) * s, 7, bark, { mat: "wood" });
  const clumps = oak ? 5 : 4;
  for (let i = 0; i < clumps; i++) {
    const a = (i / clumps) * TAU + r() * 0.8, d = (oak ? 1.3 : 1.0) * s * (0.8 + r() * 0.4);
    const end = [Math.cos(a) * d * 0.7, h + (1.0 + r() * 0.6) * s, Math.sin(a) * d * 0.7];
    k.limb([0, h - 0.2 * s, 0], end, 0.12 * s, 0.06 * s, 5, bark, { mat: "wood", caps: false });
    crown([Math.cos(a) * d, h + (1.4 + r() * 0.8) * s, Math.sin(a) * d], [(1.2 + r() * 0.3) * s, (1.0 + r() * 0.2) * s, (1.2 + r() * 0.3) * s], scaleRgb(leaf, 0.92 + r() * 0.14));
  }
  crown([0, h + (oak ? 2.7 : 3.0) * s, 0], [(oak ? 1.5 : 1.3) * s, (oak ? 1.2 : 1.5) * s, (oak ? 1.5 : 1.3) * s], scaleRgb(leaf, 1.1));
  return { polys: k.polys, spread: (oak ? 2.4 : 2.0) * s };
}

// ── Artefacts ───────────────────────────────────────────────────────────────

const BRASS = [200, 158, 62], GOLD = [222, 182, 74], PAPER = [232, 220, 188], IRON = [70, 70, 76];

// artefact is a thing an expedition sends you for, by its kind (game.Artefact
// in the server), about a hand's span to a forearm's, standing at the origin
// on a weathered stone plinth (so it shows above the grass) with its glowing
// part lit (mat "glow").
export function artefact(kind) {
  const k = new Kit();
  // The plinth: a squat, worn column.
  k.limb([0, 0, 0], [0, 0.62, 0], 0.24, 0.2, 7, [128, 124, 116], { mat: "stone" });
  k.limb([0, 0.62, 0], [0, 0.68, 0], 0.27, 0.27, 7, [140, 136, 128], { mat: "stone" });
  const y = 0.68, plinth = k.polys.length;
  switch (kind) {
    case "key":
      k.limb([-0.16, y + 0.05, 0], [0.12, y + 0.05, 0], 0.025, 0.025, 6, BRASS, { mat: "metal" });
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * TAU, a1 = ((i + 1) / 8) * TAU, r = 0.07;
        k.limb([0.19 + Math.cos(a0) * r, y + 0.05, Math.sin(a0) * r], [0.19 + Math.cos(a1) * r, y + 0.05, Math.sin(a1) * r], 0.018, 0.018, 5, BRASS, { mat: "metal", caps: false });
      }
      k.box(-0.15, -0.12, y + 0.0, y + 0.05, -0.02, 0.06, BRASS, "metal");
      k.box(-0.1, -0.07, y + 0.0, y + 0.05, -0.02, 0.05, BRASS, "metal");
      k.blob([0.19, y + 0.05, 0], [0.035, 0.035, 0.035], [120, 230, 200], { mat: "glow", seed: 8 });
      break;
    case "jar":
      k.limb([0, y, 0], [0, y + 0.3, 0], 0.1, 0.1, 10, [170, 200, 230], { mat: "glass" });
      k.limb([0, y + 0.3, 0], [0, y + 0.35, 0], 0.08, 0.08, 10, [120, 90, 60], { mat: "wood" });
      k.blob([0, y + 0.14, 0], [0.06, 0.08, 0.06], [255, 244, 190], { mat: "glow", seed: 9 });
      break;
    case "cog": {
      const n = 10;
      k.limb([0, y + 0.2, -0.03], [0, y + 0.2, 0.03], 0.16, 0.16, 20, IRON, { mat: "metal" });
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU, cx = Math.cos(a) * 0.19, cy = y + 0.2 + Math.sin(a) * 0.19;
        k.box(cx - 0.03, cx + 0.03, cy - 0.03, cy + 0.03, -0.03, 0.03, IRON, "metal");
      }
      k.limb([0, y + 0.2, -0.04], [0, y + 0.2, 0.04], 0.04, 0.04, 8, GOLD, { mat: "glow" });
      k.box(-0.03, 0.03, y, y + 0.03, -0.05, 0.05, IRON, "metal");
      break;
    }
    case "map":
      k.limb([-0.18, y + 0.04, 0], [0.18, y + 0.04, 0], 0.04, 0.04, 8, PAPER);
      k.face([[-0.16, y + 0.005, 0.03], [0.16, y + 0.005, 0.03], [0.16, y + 0.005, 0.24], [-0.16, y + 0.005, 0.24]], [216, 196, 150], [0, y - 1, 0.1]);
      k.face([[-0.1, y + 0.008, 0.08], [0.06, y + 0.008, 0.12], [-0.02, y + 0.008, 0.2]], [150, 70, 60], [0, y - 1, 0.1], "glow");
      break;
    case "stone":
      k.blob([0, y + 0.13, 0], [0.16, 0.13, 0.13], [110, 100, 140], { jag: 0.25, seed: 4, mat: "stone" });
      k.blob([0, y + 0.13, 0], [0.12, 0.1, 0.1], [150, 120, 255], { jag: 0.3, seed: 11, mat: "glow" });
      break;
    case "lantern":
      k.box(-0.1, 0.1, y, y + 0.04, -0.1, 0.1, IRON, "metal");
      k.box(-0.1, 0.1, y + 0.3, y + 0.34, -0.1, 0.1, IRON, "metal");
      for (const [x, z] of [[-0.09, -0.09], [0.09, -0.09], [-0.09, 0.09], [0.09, 0.09]]) k.box(x - 0.012, x + 0.012, y, y + 0.32, z - 0.012, z + 0.012, IRON, "metal");
      k.limb([0, y + 0.34, 0], [0, y + 0.42, 0], 0.03, 0.02, 6, IRON, { mat: "metal" });
      k.blob([0, y + 0.17, 0], [0.06, 0.1, 0.06], [255, 200, 110], { mat: "glow", seed: 6 });
      break;
    case "ticket":
      k.box(-0.14, 0.14, y, y + 0.012, -0.07, 0.07, [214, 196, 120]);
      k.box(-0.14, 0.14, y + 0.012, y + 0.016, -0.02, 0.02, [170, 50, 40]);
      k.box(0.06, 0.1, y + 0.012, y + 0.017, -0.05, 0.05, [255, 220, 140], "glow");
      break;
    case "book":
      k.box(-0.15, 0.15, y, y + 0.07, -0.11, 0.11, [110, 40, 46], "wood");
      k.box(-0.14, 0.15, y + 0.01, y + 0.06, -0.1, 0.1, PAPER);
      k.box(-0.04, 0.04, y + 0.07, y + 0.075, -0.06, 0.06, GOLD, "glow");
      break;
    case "bell":
      k.limb([0, y + 0.02, 0], [0, y + 0.3, 0], 0.15, 0.06, 12, BRASS, { mat: "metal" });
      k.limb([0, y + 0.3, 0], [0, y + 0.36, 0], 0.025, 0.025, 6, BRASS, { mat: "metal" });
      k.blob([0, y + 0.05, 0], [0.04, 0.04, 0.04], [160, 220, 255], { mat: "glow", seed: 2 });
      break;
    case "compass":
      k.limb([0, y, 0], [0, y + 0.05, 0], 0.13, 0.13, 16, BRASS, { mat: "metal" });
      k.limb([0, y + 0.05, 0], [0, y + 0.052, 0], 0.11, 0.11, 16, [240, 236, 220]);
      k.face([[0, y + 0.056, 0.1], [0.02, y + 0.056, 0], [-0.02, y + 0.056, 0]], [220, 40, 40], [0, y - 1, 0], "glow");
      k.face([[0, y + 0.056, -0.1], [-0.02, y + 0.056, 0], [0.02, y + 0.056, 0]], [60, 60, 70], [0, y - 1, 0]);
      break;
    case "feather":
      k.limb([0, y + 0.01, -0.2], [0, y + 0.03, 0.2], 0.008, 0.004, 4, [230, 230, 220]);
      k.blob([0, y + 0.03, 0.03], [0.07, 0.015, 0.17], [90, 200, 220], { mat: "glow", seed: 3 });
      break;
    default: // a pocket watch
      k.limb([0, y, 0], [0, y + 0.04, 0], 0.11, 0.11, 16, GOLD, { mat: "metal" });
      k.limb([0, y + 0.04, 0], [0, y + 0.042, 0], 0.095, 0.095, 16, [245, 240, 225]);
      k.box(-0.004, 0.004, y + 0.043, y + 0.046, 0, 0.08, [30, 30, 30]);
      k.box(0, 0.06, y + 0.043, y + 0.046, -0.004, 0.004, [30, 30, 30]);
      k.limb([0, y + 0.02, 0.11], [0, y + 0.02, 0.15], 0.02, 0.02, 6, GOLD, { mat: "metal" });
      k.blob([0, y + 0.05, 0], [0.02, 0.01, 0.02], [255, 230, 150], { mat: "glow", seed: 5 });
  }
  // Half as big again as life, and tipped up to face you: a thing to spot
  // from across the place.
  const big = (v) => {
    const ly = (v[1] - y) * 1.5, lz = v[2] * 1.5, tip = 0.35;
    return [v[0] * 1.5, y + ly * Math.cos(tip) + lz * Math.sin(tip) + 0.04, -ly * Math.sin(tip) + lz * Math.cos(tip)];
  };
  return k.polys.map((q, i) => (i < plinth ? q : { ...q, pts: q.pts.map(big), from: big(q.from) }));
}

// shard is a splinter of a rift: a cluster of crystals in the rift's colour,
// glowing, hanging over the ground (seeded, so each is its own).
export function shard(rgb, seed = 1) {
  const k = new Kit();
  let n = seed >>> 0 || 1;
  const r = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const crystal = (base, tip, w) => {
    // A long, six-sided point.
    k.limb(base, tip, w, 0, 6, rgb, { mat: "glow", caps: false });
    k.limb(base, [base[0] - (tip[0] - base[0]) * 0.25, base[1] - (tip[1] - base[1]) * 0.25, base[2] - (tip[2] - base[2]) * 0.25], w, 0, 6, scaleRgb(rgb, 0.7), { mat: "glow", caps: false });
  };
  crystal([0, 0.95, 0], [0, 1.75, 0], 0.11);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + r(), lean = 0.35 + r() * 0.25;
    crystal([Math.cos(a) * 0.05, 1.0, Math.sin(a) * 0.05], [Math.cos(a) * lean * 0.6, 1.0 + 0.4 + r() * 0.2, Math.sin(a) * lean * 0.6], 0.06);
  }
  return k.polys;
}
