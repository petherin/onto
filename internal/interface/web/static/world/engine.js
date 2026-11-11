// @ts-check
// Onto Reality Map — a small 3D renderer for the walkable world (world/),
// drawing flat-shaded low-poly worlds on a 2D canvas, so the page still needs
// no libraries and no build step. The world is normally drawn by WebGL
// (gl.js); this renderer draws it where WebGL2 is missing, and its camera
// maths, sprites and picking serve both.
//
// A world is a list of polygons, each a few points in metres (x east, y up,
// z north) with a colour already lit by the sun (build.js does the lighting).
// Each frame every polygon is moved into the camera's frame, clipped at the
// near plane, projected, fogged by distance and drawn back to front (the
// painter's algorithm), which is plenty for a few thousand polygons. The
// ground is drawn first, apart, so nothing standing on it can sort under it.
// Sprites (signs, clocks, notes) are drawn last, over the polygons.
//
// Pure maths apart from the drawing, so the camera and projection are
// unit-tested in Node (../../world.test.mjs).

export const NEAR = 0.05;

// camera turns a position, yaw (0 looks north, +z; positive turns east) and
// pitch (positive looks up) into the camera's basis, for toCamera.
export function camera(pos, yaw, pitch, fov, w, h) {
  return {
    pos, yaw, pitch, w, h,
    f: (h / 2) / Math.tan(fov / 2),
    cy: Math.cos(yaw), sy: Math.sin(yaw), cp: Math.cos(pitch), sp: Math.sin(pitch),
  };
}

// toCamera moves a world point into camera space: x right, y up, z ahead.
export function toCamera(cam, x, y, z) {
  const dx = x - cam.pos[0], dy = y - cam.pos[1], dz = z - cam.pos[2];
  const xr = dx * cam.cy - dz * cam.sy;
  const zf = dx * cam.sy + dz * cam.cy;
  return [xr, dy * cam.cp - zf * cam.sp, dy * cam.sp + zf * cam.cp];
}

// project turns a camera-space point in front of the camera into screen pixels.
export function project(cam, p) {
  return [cam.w / 2 + (p[0] * cam.f) / p[2], cam.h / 2 - (p[1] * cam.f) / p[2]];
}

// clipNear cuts a camera-space polygon at the near plane (Sutherland–Hodgman
// against z = NEAR), so polygons that pass beside or under the camera still
// draw correctly.
export function clipNear(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ain = a[2] >= NEAR, bin = b[2] >= NEAR;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (NEAR - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
    }
  }
  return out;
}

// pointInPolygon reports whether screen point (x, y) is inside a projected
// polygon, for picking what was clicked.
export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const mix = (a, b, t) => a + (b - a) * t;
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// prepare transforms, culls, clips and projects polys into draw items.
function prepare(cam, polys, fog, offsets, opts, out) {
  for (const off of offsets) {
    // Where the camera looks along the ground, for a cheap first cull.
    const fx = cam.sy, fz = cam.cy, reach = fog.far + 40;
    for (const poly of polys) {
      if (poly.hidden) continue;
      const pts = poly.pts;
      // Before any projecting: skip what lies wholly beyond the fog, or
      // wholly behind you (its bounding circle, worked out once).
      if (!poly.horizon && !opts.warp) {
        if (poly.bc === undefined) {
          let cx = 0, cz0 = 0;
          for (const q of pts) { cx += q[0]; cz0 += q[2]; }
          cx /= pts.length; cz0 /= pts.length;
          let r = 0;
          for (const q of pts) r = Math.max(r, Math.hypot(q[0] - cx, q[2] - cz0, q[1]));
          poly.bc = [cx, cz0, r];
        }
        const dx = poly.bc[0] + off[0] - cam.pos[0], dz = poly.bc[1] + off[1] - cam.pos[2];
        if (Math.hypot(dx, dz) - poly.bc[2] > reach) continue;
        if (dx * fx + dz * fz < -poly.bc[2] - 1) continue;
      }
      // Back faces of solids face away from the camera: skip them (unless
      // space is bent, when facing is no longer what it was).
      if (poly.n && !opts.warp) {
        const vx = cam.pos[0] - (pts[0][0] + off[0]), vy = cam.pos[1] - pts[0][1], vz = cam.pos[2] - (pts[0][2] + off[1]);
        if (vx * poly.n[0] + vy * poly.n[1] + vz * poly.n[2] <= 0) continue;
      }
      let cz = 0;
      const camPts = new Array(pts.length);
      for (let i = 0; i < pts.length; i++) {
        const at = [pts[i][0] + off[0], pts[i][1], pts[i][2] + off[1]];
        const q = opts.warp && !poly.horizon ? opts.warp(at) : at;
        const p = toCamera(cam, q[0], q[1], q[2]);
        camPts[i] = p;
        cz += p[2];
      }
      cz /= pts.length;
      if (cz > fog.far + 40 && !poly.horizon) continue;
      const clipped = clipNear(camPts);
      if (clipped.length < 3) continue;
      const screen = clipped.map((p) => project(cam, p));
      // A rough screen-bounds check skips what is wholly off to one side.
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [x, y] of screen) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      if (maxX < 0 || minX > cam.w || maxY < 0 || minY > cam.h) continue;
      const depth = poly.depthBias ? cz + poly.depthBias : cz;
      out.push({ poly, screen, depth, dist: cz });
    }
  }
  return out;
}

// fogged is a polygon's colour blended into the fog by its distance.
function fogged(poly, dist, fog, opts) {
  let c = poly.rgb;
  if (opts.flatFar && dist > opts.flatFar) c = [128, 128, 128];
  // The horizon (the hills) is always seen, through a haze.
  const t = poly.horizon ? 0.4 : Math.max(0, Math.min(1, (dist - fog.near) / (fog.far - fog.near)));
  return [mix(c[0], fog.rgb[0], t), mix(c[1], fog.rgb[1], t), mix(c[2], fog.rgb[2], t)];
}

function drawItem(ctx, item, fog, opts) {
  const { poly, screen, dist } = item;
  const c = fogged(poly, dist, fog, opts);
  ctx.beginPath();
  ctx.moveTo(screen[0][0], screen[0][1]);
  for (let i = 1; i < screen.length; i++) ctx.lineTo(screen[i][0], screen[i][1]);
  ctx.closePath();
  const wire = poly.wire || (opts.wireFar && dist > opts.wireFar);
  if (wire) {
    ctx.strokeStyle = rgba(poly.wireRgb || [0, 255, 170], 0.85);
    ctx.lineWidth = 1;
    ctx.stroke();
    return;
  }
  ctx.fillStyle = rgba(c, poly.alpha ?? 1);
  ctx.fill();
  // A hairline in the same colour hides the seams between neighbours.
  if ((poly.alpha ?? 1) === 1) { ctx.strokeStyle = rgba(c, 1); ctx.lineWidth = 0.6; ctx.stroke(); }
}

// render draws world (see build.js) from cam onto ctx. offsets repeats the
// world sideways (for a reality that loops); opts tunes how it draws
// (wireFar, flatFar). It returns the screen polygons of everything tagged,
// last drawn last, for picking.
export function render(ctx, world, cam, opts = {}) {
  const { w, h } = cam;
  const fog = world.fog;
  // Sky: a gradient down to the horizon, then the fog colour below it.
  const horizon = h / 2 + Math.tan(cam.pitch) * cam.f;
  const g = ctx.createLinearGradient(0, horizon - cam.f * 0.9, 0, horizon);
  g.addColorStop(0, world.sky.top);
  g.addColorStop(1, world.sky.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = rgba(fog.rgb, 1);
  ctx.fillRect(0, Math.max(0, horizon), w, h);
  for (const b of world.sky.bodies || []) drawBody(ctx, cam, b);
  if (opts.sky) opts.sky(ctx, cam, horizon);

  const offsets = opts.offsets || [[0, 0]];
  const ground = prepare(cam, world.ground, fog, offsets, opts, []);
  ground.sort((a, b) => b.depth - a.depth);
  for (const item of ground) drawItem(ctx, item, fog, opts);

  const items = prepare(cam, world.polys, fog, offsets, opts, []);
  items.sort((a, b) => b.depth - a.depth);
  const hits = [];
  for (const item of items) {
    drawItem(ctx, item, fog, opts);
    if (item.poly.tag) hits.push({ tag: item.poly.tag, screen: item.screen, dist: item.dist });
  }
  drawSprites(ctx, world, cam, offsets, opts.warp);
  return hits;
}

// pickables projects just the tagged polygons (the portals' surfaces) for
// picking, nearest last, for a renderer that draws everything else itself
// (gl.js).
export function pickables(world, cam, offsets = [[0, 0]], warp = null) {
  const items = prepare(cam, world.polys.filter((p) => p.tag), world.fog, offsets, { warp }, []);
  items.sort((a, b) => b.depth - a.depth);
  return items.map((item) => ({ tag: item.poly.tag, screen: item.screen, dist: item.dist }));
}

// drawSprites draws the world's sprites (signs, clocks, lamps' glow) over
// whatever is drawn, the farthest first, leaving out labels that would cover
// a nearer one.
export function drawSprites(ctx, world, cam, offsets = [[0, 0]], warp = null) {
  const { w, h } = cam;
  const fog = world.fog;
  const sprites = [];
  for (const s of world.sprites) {
    if (s.hidden) continue;
    for (const off of offsets) {
      const at = [s.pos[0] + off[0], s.pos[1], s.pos[2] + off[1]];
      const q = warp ? warp(at) : at;
      const p = toCamera(cam, q[0], q[1], q[2]);
      if (p[2] < 0.3 || p[2] > (s.range || fog.far)) continue;
      const [x, y] = project(cam, p);
      if (x < -200 || x > w + 200 || y < -200 || y > h + 200) continue;
      sprites.push({ s, x, y, scale: cam.f / p[2], dist: p[2], skip: false });
    }
  }
  declutter(ctx, sprites, w, h);
  sprites.sort((a, b) => b.dist - a.dist);
  for (const sp of sprites) {
    if (sp.skip) continue;
    ctx.save();
    const fade = Math.max(0, Math.min(1, ((sp.s.range || fog.far) - sp.dist) / 6));
    ctx.globalAlpha = fade;
    sp.s.draw(ctx, sp.x, sp.y, sp.scale, sp.dist);
    ctx.restore();
  }
}

// declutter hides labels that would cover a nearer one, so a row of signs
// seen end on doesn't become a pile of text. The label in the middle of the
// view (what you are looking at) always shows; then the nearest win. Sprites
// that can be measured (s.box) take part; others always draw.
export function declutter(ctx, sprites, w, h) {
  const boxes = [];
  for (const sp of sprites) {
    if (!sp.s.box) continue;
    const [bw, bh] = sp.s.box(ctx, sp.scale, sp.dist);
    const r = { x0: sp.x - bw / 2, x1: sp.x + bw / 2, y0: sp.y - bh / 2, y1: sp.y + bh / 2 };
    const centred = w / 2 >= r.x0 && w / 2 <= r.x1 && Math.abs(sp.y - h / 2) < h * 0.25;
    boxes.push({ sp, r, rank: (centred ? 0 : 1e6) + sp.dist });
  }
  boxes.sort((a, b) => a.rank - b.rank);
  const kept = [];
  for (const b of boxes) {
    const pad = 3;
    const hit = kept.some((k) => b.r.x0 < k.x1 + pad && b.r.x1 > k.x0 - pad && b.r.y0 < k.y1 + pad && b.r.y1 > k.y0 - pad);
    b.sp.skip = hit;
    if (!hit) kept.push(b.r);
  }
}

// drawBody draws a sun or moon at its direction in the sky.
function drawBody(ctx, cam, b) {
  const d = b.dir;
  const p = toCamera({ ...cam, pos: [0, 0, 0] }, d[0], d[1], d[2]);
  if (p[2] <= 0) return;
  const [x, y] = project(cam, p);
  const r = b.size * cam.f;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = b.colour;
  ctx.shadowColor = b.glow || "transparent";
  ctx.shadowBlur = b.glow ? r : 0;
  ctx.fill();
  ctx.shadowBlur = 0;
}
