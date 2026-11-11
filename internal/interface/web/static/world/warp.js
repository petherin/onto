// @ts-check
// Onto Reality Map — how space bends in another mathematics (world/).
//
// In a mathematical reality space is not the flat, Euclidean space of home,
// so the walkable world bends round wherever you stand. The visuals a
// reality's scene notes carry (look.js) choose how:
//
//   any mathematics   the ground curves up round you into a bowl, more
//                     the deeper the level
//   five-angles       space twists with height: buildings corkscrew round
//                     you, and their corners no longer add up
//   long-corridor     distance stretches: the further off, the further still
//   near-far          distance folds back: the far wall crowds in beside you
//   parallel-meet     the world curves away like a small planet, where
//                     parallel lines meet
//   loop              space rolls into a cylinder: walk straight on and the
//                     place comes round over your head
//   extra-direction   space breathes slowly into a direction there is no
//                     word for
//
// warpPoint is the bend in JavaScript, for the canvas renderer, the sprites
// and picking; WARP_GLSL is the same bend for the GPU (gl.js). The two must
// agree: world.test.mjs checks the JavaScript, and the GLSL is a line-for-
// line copy of it.

// warpParams is how space bends in a reality (look.js), at time t (ms), or
// null where it doesn't.
export function warpParams(look, t = 0) {
  const level = (look.strength && look.strength.math) || 0;
  if (!level) return null;
  const v = (k) => look.vis.has(k);
  const w = { curve: 0.0022 * level, twist: 0, stretch: 0, bend: 0, breath: 0 };
  if (v("five-angles")) w.twist = 0.045;
  if (v("long-corridor")) w.stretch = 0.022;
  if (v("near-far")) w.stretch = -0.011;
  if (v("parallel-meet")) w.curve = -0.0065;
  if (v("loop")) w.bend = 1 / 34;
  if (v("extra-direction")) w.breath = 0.16 * Math.sin(t / 2600);
  return w;
}

// warpPoint bends point p ([x, y, z]) round the eye ([x, y, z]) by w.
export function warpPoint(w, eye, p) {
  let dx = p[0] - eye[0], dy = p[1], dz = p[2] - eye[2];
  // Twist: turn round the eye by an angle that grows with height.
  if (w.twist) {
    const a = w.twist * dy, c = Math.cos(a), s = Math.sin(a);
    [dx, dz] = [dx * c - dz * s, dx * s + dz * c];
  }
  const r = Math.hypot(dx, dz);
  // Stretch or fold distance along the ground.
  if (w.stretch) {
    const k = Math.max(0.15, 1 + w.stretch * r);
    dx *= k; dz *= k;
  }
  // Curve the ground up into a bowl (or down into a small planet).
  dy += w.curve * r * r;
  // Roll space into a cylinder along the east–west axis.
  if (w.bend) {
    const a = dx * w.bend;
    const ny = dy + (1 - Math.cos(a)) / w.bend;
    dx = Math.sin(a) / w.bend;
    dy = ny;
  }
  // Breathe into another direction: lean with distance.
  if (w.breath) {
    const a = w.breath * Math.min(1, r / 20);
    [dx, dy] = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
  }
  return [eye[0] + dx, dy, eye[2] + dz];
}

// WARP_GLSL is warpPoint for the vertex shader: uWarp is (curve, twist,
// stretch, bend), uBreath the breath, uWarpEye the eye.
export const WARP_GLSL = `
uniform vec4 uWarp; uniform float uBreath; uniform vec3 uWarpEye;
vec3 warp(vec3 p) {
  float dx = p.x - uWarpEye.x, dy = p.y, dz = p.z - uWarpEye.z;
  if (uWarp.y != 0.0) {
    float a = uWarp.y * dy, c = cos(a), s = sin(a);
    float nx = dx * c - dz * s; dz = dx * s + dz * c; dx = nx;
  }
  float r = length(vec2(dx, dz));
  if (uWarp.z != 0.0) { float k = max(0.15, 1.0 + uWarp.z * r); dx *= k; dz *= k; }
  dy += uWarp.x * r * r;
  if (uWarp.w != 0.0) {
    float a = dx * uWarp.w;
    dy += (1.0 - cos(a)) / uWarp.w;
    dx = sin(a) / uWarp.w;
  }
  if (uBreath != 0.0) {
    float a = uBreath * min(1.0, r / 20.0), c = cos(a), s = sin(a);
    float nx = dx * c - dy * s; dy = dx * s + dy * c; dx = nx;
  }
  return vec3(uWarpEye.x + dx, dy, uWarpEye.z + dz);
}`;
