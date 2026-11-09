// Onto Reality Map — the walkable world drawn with WebGL2 (world/).
//
// The same worlds as engine.js (build.js makes them), drawn by the GPU: a
// real depth buffer, so nothing sorts wrongly; lighting from the sun, with
// shadows (a shadow map rendered from the sun each frame) and a sky-and-
// ground ambient; distance fog; a sky shader with the sun and any moons; and
// a wireframe that shows through deep in a simulation. Polygons are fanned
// into triangles once per world; translucent ones (portal surfaces, glass,
// water) draw after the solid ones.
//
// world.js composites this canvas into its 2D one, then draws the sprites,
// the observers' ways of seeing and the transitions over it. Where WebGL2 is
// missing, world.js falls back to engine.js.

const FLOATS = 18; // position 3, normal 3, colour 3, alpha 1, bary 3, edge mask 3, flags 1, material 1
const WIRE = 1, HORIZON = 2;
const LAMPS = 12;

// MATERIALS numbers the surfaces build.js names, for the world shader's
// patterns: brick courses, stone blocks, slate, grass, paving slabs, rippling
// water, windows that glow at night, glowing rift rings and swirling rift
// surfaces.
export const MATERIALS = {
  brick: 1, stone: 2, roof: 3, grass: 4, paving: 5, water: 6, "window-lit": 7, glass: 8,
  wood: 9, leaf: 10, glow: 11, portal: 12, metal: 13, gate: 14, render: 15, sheet: 16, concrete: 17,
};
const NEAR = 0.05, FAR = 420;
const SHADOW_SPAN = 46;

import { WARP_GLSL } from "./warp.js";

const WORLD_VS = `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec3 aCol; in float aAlpha; in vec3 aBary; in vec3 aMask; in float aFlags; in float aMat;
uniform mat4 uViewProj; uniform mat4 uLight; uniform vec3 uOffset;
out vec3 vWorld; out vec3 vNrm; out vec3 vCol; out float vAlpha; out vec3 vBary; out vec3 vMask; out float vFlags; out vec4 vLight; out float vMat;
${WARP_GLSL}
void main() {
  vec3 p = aPos + uOffset;
  vWorld = p; vNrm = aNrm; vCol = aCol; vAlpha = aAlpha; vBary = aBary; vMask = aMask; vFlags = aFlags; vMat = aMat;
  vLight = uLight * vec4(p, 1.0);
  // Space as this reality's mathematics bends it (warp.js); everything else
  // (light, shadow, pattern) stays in the place's own, unbent space.
  // The far hills stay where they are, a still horizon to the bent world.
  gl_Position = uViewProj * vec4((int(aFlags + 0.5) & ${HORIZON}) != 0 ? p : warp(p), 1.0);
}`;

const WORLD_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorld; in vec3 vNrm; in vec3 vCol; in float vAlpha; in vec3 vBary; in vec3 vMask; in float vFlags; in vec4 vLight; in float vMat;
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSkyAmb; uniform vec3 uGroundAmb;
uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform vec3 uEye;
uniform float uWireFar; uniform float uFlatFar; uniform sampler2DShadow uShadow; uniform float uShadowSize;
uniform float uTime; uniform float uNight; uniform vec3 uSkyTop; uniform vec3 uSkyBottom;
uniform vec4 uLamp[${LAMPS}]; uniform int uLamps; uniform vec3 uLampCol;
uniform float uClipOn; uniform float uClipY; uniform float uHasReflect; uniform sampler2D uReflect; uniform vec2 uViewport;
out vec4 outColour;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// line is 1 on a thin line where x crosses a whole number (width w), smoothed
// by the pixel's footprint so it never shimmers.
float line(float x, float w) {
  float d = abs(fract(x + 0.5) - 0.5);
  float fw = fwidth(x);
  return 1.0 - smoothstep(w, w + fw * 1.2, d);
}

float lightAt(vec3 n) {
  if (uShadowSize < 1.0) return 1.0; // shadows off (a slow device)
  vec3 l = vLight.xyz / vLight.w * 0.5 + 0.5;
  if (l.x < 0.0 || l.x > 1.0 || l.y < 0.0 || l.y > 1.0 || l.z > 1.0) return 1.0;
  float bias = 0.0015 + 0.002 * (1.0 - abs(dot(n, uSun)));
  float s = 0.0;
  vec2 texel = vec2(1.0 / uShadowSize);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
    s += texture(uShadow, vec3(l.xy + vec2(x, y) * texel, l.z - bias));
  return s / 9.0;
}

void main() {
  float dist = distance(vWorld, uEye);
  int flags = int(vFlags + 0.5);
  int mat = int(vMat + 0.5);
  // Drawing the reflection: only what stands above the water, and never the
  // water itself.
  if (uClipOn > 0.5 && (vWorld.y <= uClipY + 0.005 || mat == 6)) discard;
  bool wire = (flags & ${WIRE}) != 0 || (uWireFar > 0.0 && dist > uWireFar);
  if (wire) {
    // Only the polygon's own edges, as lines.
    float e = min(min(vMask.x > 0.5 ? vBary.x : 1.0, vMask.y > 0.5 ? vBary.y : 1.0), vMask.z > 0.5 ? vBary.z : 1.0);
    if (e > fwidth(e) * 1.4) discard;
    outColour = vec4(0.0, 1.0, 0.67, 0.9);
    return;
  }
  vec3 n = normalize(vNrm);
  if (!gl_FrontFacing) n = -n;
  vec3 view = normalize(uEye - vWorld);
  vec3 base = vCol / 255.0;
  float alpha = vAlpha;

  // Where on the surface: across and up a wall, or over the ground.
  vec2 uv;
  if (abs(n.y) > 0.7) uv = vWorld.xz;
  else { vec2 t = normalize(vec2(-n.z, n.x)); uv = vec2(dot(vWorld.xz, t), vWorld.y); }
  float detail = 1.0 - smoothstep(22.0, 45.0, dist);
  float glow = 0.0;   // light of its own, seen whatever the sun
  float shine = 0.0;  // how glossy

  if (mat == 1) { // brick: courses of 0.25 m, bricks of 0.5 m, staggered
    float row = floor(uv.y / 0.25);
    float u = uv.x / 0.5 + 0.5 * mod(row, 2.0);
    float mortar = max(line(uv.y / 0.25, 0.06), line(u, 0.035));
    base *= mix(1.0, 0.86 + 0.28 * hash(vec2(floor(u), row)), detail);
    base = mix(base, vec3(0.78, 0.74, 0.68), mortar * detail * 0.85);
  } else if (mat == 2) { // stone: larger blocks
    float row = floor(uv.y / 0.45);
    float u = uv.x / 0.9 + 0.37 * mod(row, 3.0);
    float joint = max(line(uv.y / 0.45, 0.03), line(u, 0.02));
    base *= mix(1.0, 0.88 + 0.22 * hash(vec2(floor(u), row)) + 0.08 * noise(uv * 3.0), detail);
    base *= 1.0 - joint * detail * 0.3;
  } else if (mat == 3) { // slate: overlapping rows
    float r = line(vWorld.y / 0.22, 0.05);
    base *= mix(1.0, 0.85 + 0.2 * hash(vec2(floor(uv.x / 0.35), floor(vWorld.y / 0.22))), detail);
    base *= 1.0 - r * 0.35 * detail;
  } else if (mat == 4) { // grass: patches of light and dark, tinged with yellow
    float g = noise(uv * 0.35) * 0.6 + noise(uv * 2.1) * 0.4;
    base *= 0.82 + 0.36 * g;
    base = mix(base, base * vec3(1.15, 1.08, 0.7), noise(uv * 0.12) * 0.35);
  } else if (mat == 5) { // paving: slabs
    float j = max(line(uv.x / 1.2, 0.025), line(uv.y / 1.2, 0.025));
    base *= mix(1.0, 0.9 + 0.18 * hash(floor(uv / 1.2)), detail);
    base *= 1.0 - j * 0.35 * detail;
  } else if (mat == 6) { // water: ripples that move, the sky in it, a glint of sun
    vec2 w = vWorld.xz;
    float t = uTime * 0.0012;
    vec3 rn = normalize(vec3(
      0.06 * sin(w.x * 1.7 + t * 2.0) + 0.04 * sin(w.y * 2.3 - t * 1.4 + w.x),
      1.0,
      0.06 * cos(w.y * 1.9 + t * 1.7) + 0.04 * cos(w.x * 2.9 + t)));
    vec3 r = reflect(-view, rn);
    vec3 skyC = mix(uSkyBottom, uSkyTop, clamp(r.y * 1.6, 0.0, 1.0));
    // What stands over the water, mirrored in it and broken up by the ripples.
    if (uHasReflect > 0.5) skyC = texture(uReflect, gl_FragCoord.xy / uViewport + rn.xz * 0.35).rgb;
    float fres = 0.3 + 0.7 * pow(1.0 - max(dot(view, rn), 0.0), 3.0);
    vec3 c = mix(base * 0.7, skyC, fres);
    float spec = pow(max(dot(r, uSun), 0.0), 120.0) * (1.0 - uNight);
    outColour = vec4(mix(c + spec * vec3(1.0, 0.95, 0.85), uFog, clamp((dist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0)), max(alpha, 0.85));
    return;
  } else if (mat == 7) { // a lit window: a warm glow, brightest at night
    glow = 0.25 + 0.95 * uNight;
    shine = 0.4;
  } else if (mat == 8) { // glass: the sky reflected
    vec3 r = reflect(-view, n);
    base = mix(base, mix(uSkyBottom, uSkyTop, clamp(r.y, 0.0, 1.0)), 0.45);
    shine = 0.6;
  } else if (mat == 9) { // wood: grain
    base *= 0.88 + 0.2 * noise(vec2(uv.x * 12.0, uv.y * 1.5));
  } else if (mat == 10) { // leaves
    base *= 0.78 + 0.4 * noise(vWorld.xz * 2.5 + vWorld.y * 1.7);
  } else if (mat == 11) { // a rift's ring: its own light, pulsing
    glow = 0.7 + 0.3 * sin(uTime * 0.003 + vWorld.x + vWorld.z);
  } else if (mat == 12 || mat == 14) { // the surface you step through
    float swirl = mat == 12 ? sin(atan(vWorld.y - 1.6, dot(vWorld.xz, vec2(0.7))) * 3.0 + uTime * 0.002 + dist * 0.2) : 0.0;
    glow = 0.55 + 0.25 * swirl;
    alpha = vAlpha * (0.8 + 0.4 * swirl);
  } else if (mat == 13) { // iron
    shine = 0.8;
  }

  float sun = max(dot(n, uSun), 0.0);
  float shade = sun > 0.0 ? lightAt(n) : 1.0;
  vec3 ambient = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
  vec3 lightSum = ambient + uSunCol * sun * shade;
  // The lamps, lit as it gets dark.
  for (int i = 0; i < ${LAMPS}; i++) {
    if (i >= uLamps) break;
    vec3 L = uLamp[i].xyz - vWorld;
    float d = length(L);
    float fall = uLamp[i].w / (1.0 + 0.09 * d * d);
    lightSum += uLampCol * fall * (0.3 + 0.7 * max(dot(n, L / d), 0.0));
  }
  vec3 c = base * lightSum;
  if (shine > 0.0) {
    vec3 h = normalize(uSun + view);
    c += uSunCol * pow(max(dot(n, h), 0.0), 40.0) * shine * shade;
  }
  c += base * glow;
  float f = (flags & ${HORIZON}) != 0 ? 0.4 : clamp((dist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  outColour = vec4(mix(c, uFog, f * (glow > 0.5 ? 0.6 : 1.0)), alpha);
}`;

const SHADOW_VS = `#version 300 es
in vec3 aPos; uniform mat4 uLight; uniform vec3 uOffset;
void main() { gl_Position = uLight * vec4(aPos + uOffset, 1.0); }`;
const SHADOW_FS = `#version 300 es
precision mediump float; out vec4 o; void main() { o = vec4(1.0); }`;

const SKY_VS = `#version 300 es
in vec2 aPos; out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.9999, 1.0); }`;
const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvViewProj; uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uFog;
uniform vec4 uBody[4]; uniform vec4 uBodyCol[4]; uniform int uBodies;
uniform float uTime; uniform float uWeird; uniform float uGrid; uniform float uStars;
uniform float uClouds; uniform float uCloudLight; uniform vec3 uCloudWarm;
out vec4 outColour;
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise2(p); p *= 2.03; a *= 0.5; }
  return s;
}
vec3 hue(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}
void main() {
  vec4 a = uInvViewProj * vec4(vNdc, -1.0, 1.0), b = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(b.xyz / b.w - a.xyz / a.w);
  float up = dir.y;
  vec3 c = up < 0.0 ? uFog : mix(uBottom, uTop, smoothstep(0.0, 0.55, up));
  if (uWeird > 0.0) c = hue(c, uTime * 0.0004);
  if (uClouds > 0.0 && up > 0.0) { // Clouds drifting over, as many as the weather brings.
    vec2 q = dir.xz / (up + 0.12) * 0.55 + vec2(uTime * 0.000018, uTime * 0.000007);
    float n = fbm(q);
    float cover = smoothstep(1.05 - uClouds, 1.4 - uClouds, n) * smoothstep(0.0, 0.1, up);
    vec3 cloud = mix(vec3(0.07, 0.08, 0.11), vec3(0.93, 0.94, 0.96), uCloudLight);
    cloud = mix(cloud, uCloudWarm, 0.35) * (0.82 + 0.18 * fbm(q * 2.7 + 3.1));
    c = mix(c, cloud, cover * 0.92);
  }
  if (uStars > 0.0 && up > 0.02) { // Stars, twinkling.
    vec3 cell = floor(dir * 260.0);
    float s = hash3(cell);
    if (s > 0.9965) c = mix(c, vec3(1.0), uStars * (0.55 + 0.45 * sin(uTime * 0.004 + s * 300.0)) * smoothstep(0.02, 0.15, up));
  }
  for (int i = 0; i < 4; i++) {
    if (i >= uBodies) break;
    float d = acos(clamp(dot(dir, normalize(uBody[i].xyz)), -1.0, 1.0));
    float r = uBody[i].w;
    float disc = 1.0 - smoothstep(r * 0.92, r, d);
    float glow = uBodyCol[i].a > 0.99 ? exp(-max(d - r, 0.0) * 18.0) * 0.35 : 0.0;
    c = mix(c, uBodyCol[i].rgb, clamp(disc + glow, 0.0, 1.0));
  }
  if (uGrid > 0.0 && up > 0.0) {
    vec2 g = abs(fract(vec2(atan(dir.x, dir.z) * 6.0, up * 10.0)) - 0.5);
    if (min(g.x, g.y) < 0.02) c = mix(c, vec3(0.0, 1.0, 0.78), 0.55);
  }
  outColour = vec4(c, 1.0);
}`;

// ── Small matrix helpers (column-major, as WebGL wants) ─────────────────────

// fromRows builds a column-major matrix from four rows.
function fromRows(r) {
  return new Float32Array([r[0][0], r[1][0], r[2][0], r[3][0], r[0][1], r[1][1], r[2][1], r[3][1], r[0][2], r[1][2], r[2][2], r[3][2], r[0][3], r[1][3], r[2][3], r[3][3]]);
}
export function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
export function invert(m) {
  const inv = new Float32Array(16);
  const a = m;
  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
  const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  for (let i = 0; i < 16; i++) inv[i] /= det || 1;
  return inv;
}

// viewProj is the camera of engine.js (its toCamera and project) as one
// matrix: the same picture, with depth.
export function viewProj(cam) {
  const { cy, sy, cp, sp, pos, f, w, h } = cam;
  const R = [[cy, 0, -sy], [-sy * sp, cp, -cy * sp], [sy * cp, sp, cy * cp]];
  const t = R.map((r) => -(r[0] * pos[0] + r[1] * pos[1] + r[2] * pos[2]));
  const view = fromRows([[...R[0], t[0]], [...R[1], t[1]], [...R[2], t[2]], [0, 0, 0, 1]]);
  const A = (FAR + NEAR) / (FAR - NEAR), B = (-2 * FAR * NEAR) / (FAR - NEAR);
  const proj = fromRows([[(2 * f) / w, 0, 0, 0], [0, (2 * f) / h, 0, 0], [0, 0, A, B], [0, 0, 1, 0]]);
  return mul(proj, view);
}

// lightProj looks down the sun's direction at the ground round centre, for
// the shadow map.
function lightProj(sun, centre) {
  const z = sun.map((v) => -v); // looking along the light
  const up = Math.abs(z[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
  const x = norm(cross(up, z)), y = cross(z, x);
  const eye = [centre[0] + sun[0] * 80, centre[1] + sun[1] * 80, centre[2] + sun[2] * 80];
  const view = fromRows([
    [...x, -dot(x, eye)], [...y, -dot(y, eye)], [...z, -dot(z, eye)], [0, 0, 0, 1],
  ]);
  const s = SHADOW_SPAN, n = 1, fz = 200;
  const proj = fromRows([[1 / s, 0, 0, 0], [0, 1 / s, 0, 0], [0, 0, 2 / (fz - n), -(fz + n) / (fz - n)], [0, 0, 0, 1]]);
  return mul(proj, view);
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

function newell(pts) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return norm([x, y, z]);
}

// colour parses "#rrggbb", "rgb(...)" or "rgba(...)" into [r, g, b, a] (0–1).
export function colour(css) {
  if (Array.isArray(css)) return [css[0] / 255, css[1] / 255, css[2] / 255, 1];
  if (css.startsWith("#")) {
    const n = parseInt(css.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  const v = css.match(/[\d.]+/g).map(Number);
  return [v[0] / 255, v[1] / 255, v[2] / 255, v.length > 3 ? v[3] : 1];
}

// ── Geometry ─────────────────────────────────────────────────────────────────

// fan turns polygons into triangles in one vertex array, each corner with its
// barycentric coordinate and which of the triangle's edges are the
// polygon's own (so a wireframe shows the polygon, not the fan). With
// maxEdge, triangles are split until no edge is longer, so bent space bends
// walls and ground smoothly rather than only at their corners; the pieces
// keep their place in the original triangle, so the wireframe still shows
// only the polygon's edges.
export function fan(polys, { maxEdge = 0 } = {}) {
  const tris = [];
  const corner = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (const p of polys) {
    const pts = p.pts, n = pts.length;
    if (n < 3) continue;
    const nrm = newell(pts);
    const c = p.base || p.rgb;
    const alpha = p.alpha ?? 1;
    const flags = (p.wire ? WIRE : 0) | (p.horizon ? HORIZON : 0);
    const mat = MATERIALS[p.mat] || 0;
    const split = maxEdge > 0 && !p.horizon;
    for (let i = 1; i < n - 1; i++) {
      const mask = [1, i + 1 === n - 1 ? 1 : 0, i === 1 ? 1 : 0];
      const emit = (v, b, depth) => {
        if (split && depth < 6) {
          const e = [len(v[0], v[1]), len(v[1], v[2]), len(v[2], v[0])];
          // Finely near the middle of the place, coarser far out, where the
          // bend is smooth and every triangle costs the same.
          const far = Math.hypot((v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3);
          if (Math.max(...e) > maxEdge * Math.max(1, far / 12)) {
            const m01 = mid(v[0], v[1]), m12 = mid(v[1], v[2]), m20 = mid(v[2], v[0]);
            const b01 = mid(b[0], b[1]), b12 = mid(b[1], b[2]), b20 = mid(b[2], b[0]);
            emit([v[0], m01, m20], [b[0], b01, b20], depth + 1);
            emit([m01, v[1], m12], [b01, b[1], b12], depth + 1);
            emit([m20, m12, v[2]], [b20, b12, b[2]], depth + 1);
            emit([m01, m12, m20], [b01, b12, b20], depth + 1);
            return;
          }
        }
        tris.push([v, b, nrm, c, alpha, mask, flags, mat]);
      };
      emit([pts[0], pts[i], pts[i + 1]], corner, 0);
    }
  }
  const out = new Float32Array(tris.length * 3 * FLOATS);
  let o = 0;
  for (const [v, b, nrm, c, alpha, mask, flags, mat] of tris) {
    for (let k = 0; k < 3; k++) {
      out.set([v[k][0], v[k][1], v[k][2], nrm[0], nrm[1], nrm[2], c[0], c[1], c[2], alpha, ...b[k], ...mask, flags, mat], o);
      o += FLOATS;
    }
  }
  return out;
}

// ── The renderer ─────────────────────────────────────────────────────────────

function compile(gl, vs, fs) {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const u = {};
  const nu = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(prog, i); u[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(prog, info.name); }
  return { prog, u };
}

// createRenderer sets up WebGL2 on canvas, or returns null if it can't.
export function createRenderer(canvas) {
  let gl;
  try { gl = canvas.getContext("webgl2", { antialias: true, premultipliedAlpha: false }); } catch { gl = null; }
  if (!gl) return null;
  let world, shadow, sky, depthTex, depthFb;
  try {
    world = compile(gl, WORLD_VS, WORLD_FS);
    shadow = compile(gl, SHADOW_VS, SHADOW_FS);
    sky = compile(gl, SKY_VS, SKY_FS);
  } catch (err) {
    console.warn("WebGL world unavailable:", err);
    return null;
  }
  // The shadow map: a depth texture the sun's view is drawn into, as big as
  // the quality asks (made again when that changes; none with shadows off).
  let shadowSize = 0;
  function shadowMap(size) {
    if (size === shadowSize) return;
    if (depthTex) gl.deleteTexture(depthTex);
    shadowSize = size;
    depthTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, Math.max(1, size), Math.max(1, size));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (!depthFb) depthFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, depthFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  shadowMap(2048);

  const skyBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  // Vertex arrays for the world's solid, translucent and shadow-casting
  // triangles, rebuilt when the world (or what is hidden in it) changes.
  const layers = { solid: mkLayer(), clear: mkLayer(), cast: mkLayer(), toggle: mkLayer() };
  function mkLayer() { return { buf: gl.createBuffer(), count: 0, vao: null, svao: null }; }
  function upload(layer, data) {
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    layer.count = data.length / FLOATS;
    if (!layer.vao) {
      layer.vao = gl.createVertexArray();
      gl.bindVertexArray(layer.vao);
      const attrs = [["aPos", 3, 0], ["aNrm", 3, 3], ["aCol", 3, 6], ["aAlpha", 1, 9], ["aBary", 3, 10], ["aMask", 3, 13], ["aFlags", 1, 16], ["aMat", 1, 17]];
      for (const [name, size, off] of attrs) {
        const loc = gl.getAttribLocation(world.prog, name);
        if (loc < 0) continue;
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, off * 4);
      }
      layer.svao = gl.createVertexArray();
      gl.bindVertexArray(layer.svao);
      const loc = gl.getAttribLocation(shadow.prog, "aPos");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, FLOATS * 4, 0);
      gl.bindVertexArray(null);
    }
  }

  let current = null, signature = "";
  // prepare uploads a world's triangles once; the few things that come and
  // go (counted windows, the unobserved statue) are a small layer of their
  // own, uploaded again only when one of them does.
  let toggles = new Set();
  function prepare(w) {
    // Painted shadows are for the canvas renderer: here the sun casts them.
    const visible = (p) => !p.hidden && !p.painted;
    if (current !== w) {
      current = w;
      signature = null;
      toggles = new Set([...w.anim.windows, ...w.anim.unobserved.flatMap((u) => u.polys)]);
      // Bent space needs walls and ground in pieces small enough to bend.
      const maxEdge = w.warped ? 2.5 : 0;
      const all = [...w.ground, ...w.polys].filter((p) => !p.painted && !toggles.has(p));
      upload(layers.solid, fan(all.filter((p) => (p.alpha ?? 1) >= 1), { maxEdge }));
      upload(layers.clear, fan(all.filter((p) => (p.alpha ?? 1) < 1), { maxEdge }));
      // Only standing things cast shadows: not the ground, the water or the hills.
      upload(layers.cast, fan(w.polys.filter((p) => !p.painted && (p.alpha ?? 1) >= 1 && !p.horizon && !p.wire)));
    }
    const sig = [...toggles].map((p) => (p.hidden ? 1 : 0)).join("");
    if (sig === signature) return;
    signature = sig;
    upload(layers.toggle, fan([...toggles].filter(visible), { maxEdge: w.warped ? 2.5 : 0 }));
  }

  // The reflection's target: a colour texture with a depth buffer, half the
  // view's size, made (or resized) as needed.
  let reflTex = null, reflDepth = null, reflFb = null, reflW = 0, reflH = 0;
  const dummy = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, dummy);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  function reflectionTarget(rw, rh) {
    if (reflFb && reflW === rw && reflH === rh) return;
    if (!reflFb) { reflFb = gl.createFramebuffer(); reflTex = gl.createTexture(); reflDepth = gl.createRenderbuffer(); }
    gl.bindTexture(gl.TEXTURE_2D, reflTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, rw, rh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, reflDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, rw, rh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, reflFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, reflDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    reflW = rw; reflH = rh;
  }

  // scene draws the sky and the world through the view-projection vp into
  // whatever framebuffer is bound, with the eye at eye. as.clipY draws only
  // what stands above that height, mirrored (the reflection pass); as.reflect
  // lets the water sample the reflection.
  function scene(w, vp, eye, offsets, opts, light, sunDir, cam, as) {
    const mirrored = as.clipY !== undefined;
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(sky.prog);
    gl.uniformMatrix4fv(sky.u.uInvViewProj, false, invert(vp));
    gl.uniform3fv(sky.u.uTop, colour(w.sky.top).slice(0, 3));
    gl.uniform3fv(sky.u.uBottom, colour(w.sky.bottom).slice(0, 3));
    gl.uniform3fv(sky.u.uFog, w.fog.rgb.map((v) => v / 255));
    const bodies = (w.sky.bodies || []).slice(0, 4);
    const bd = new Float32Array(16), bc = new Float32Array(16);
    bodies.forEach((b, i) => { bd.set([...b.dir, b.size], i * 4); const c = colour(b.colour); bc.set([c[0], c[1], c[2], b.glow ? 1 : c[3] * 0.98], i * 4); });
    gl.uniform4fv(sky.u.uBody, bd);
    gl.uniform4fv(sky.u.uBodyCol, bc);
    gl.uniform1i(sky.u.uBodies, bodies.length);
    gl.uniform1f(sky.u.uTime, opts.time || 0);
    gl.uniform1f(sky.u.uWeird, opts.skyWeird ? 1 : 0);
    gl.uniform1f(sky.u.uGrid, opts.skyGrid ? 1 : 0);
    gl.uniform1f(sky.u.uStars, (w.sky.stars || 0) * (1 - (w.sky.clouds || 0) * 0.7));
    gl.uniform1f(sky.u.uClouds, w.sky.clouds || 0);
    const Lc = w.light || { day: 1, dusk: 0 };
    gl.uniform1f(sky.u.uCloudLight, Math.max(Lc.day, Lc.dusk * 0.7));
    gl.uniform3fv(sky.u.uCloudWarm, Lc.dusk > 0.2 ? [1.0, 0.62, 0.45] : colour(w.sky.bottom).slice(0, 3));
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    const sl = gl.getAttribLocation(sky.prog, "aPos");
    gl.enableVertexAttribArray(sl);
    gl.vertexAttribPointer(sl, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(sl);

    // The world: solid, then translucent over it. The camera looks along +z
    // with y up, which mirrors the screen, so faces turned to the camera wind
    // clockwise there; in the mirrored pass, anticlockwise again.
    gl.frontFace(mirrored ? gl.CCW : gl.CW);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(world.prog);
    const u = world.u;
    gl.uniformMatrix4fv(u.uViewProj, false, vp);
    gl.uniformMatrix4fv(u.uLight, false, light);
    gl.uniform3fv(u.uSun, sunDir);
    const L = w.light || { day: 1, dusk: 0, sunCol: [0.62, 0.6, 0.55], ambient: [0.55, 0.58, 0.64], lamps: 0 };
    gl.uniform3fv(u.uSunCol, L.sunCol);
    gl.uniform3fv(u.uSkyAmb, L.ambient);
    gl.uniform3fv(u.uGroundAmb, L.ambient.map((c) => c * 0.62));
    gl.uniform1f(u.uNight, 1 - L.day);
    gl.uniform1f(u.uTime, opts.time || 0);
    gl.uniform3fv(u.uSkyTop, colour(w.sky.top).slice(0, 3));
    gl.uniform3fv(u.uSkyBottom, colour(w.sky.bottom).slice(0, 3));
    // The nearest lamps light the street as it gets dark.
    const lamps = (w.anim.lamps || []).slice().sort((a, b) => Math.hypot(a[0] - cam.pos[0], a[2] - cam.pos[2]) - Math.hypot(b[0] - cam.pos[0], b[2] - cam.pos[2])).slice(0, LAMPS);
    const ld = new Float32Array(LAMPS * 4);
    lamps.forEach((l, i) => ld.set([l[0], l[1] - 0.2, l[2], 2.4 * L.lamps], i * 4));
    gl.uniform4fv(u.uLamp, ld);
    gl.uniform1i(u.uLamps, L.lamps > 0.02 ? lamps.length : 0);
    gl.uniform3f(u.uLampCol, 1.0, 0.78, 0.45);
    gl.uniform3fv(u.uFog, w.fog.rgb.map((v) => v / 255));
    gl.uniform1f(u.uFogNear, w.fog.near);
    gl.uniform1f(u.uFogFar, w.fog.far);
    gl.uniform3fv(u.uEye, eye);
    gl.uniform1f(u.uWireFar, opts.wireFar || 0);
    gl.uniform1f(u.uFlatFar, opts.flatFar || 0);
    gl.uniform1f(u.uClipOn, mirrored ? 1 : 0);
    gl.uniform1f(u.uClipY, mirrored ? as.clipY : 0);
    gl.uniform1f(u.uHasReflect, as.reflect ? 1 : 0);
    gl.uniform2f(u.uViewport, canvas.width, canvas.height);
    // Bent space, round where you stand (the real eye, in the reflection too).
    const W = opts.warpParams;
    gl.uniform4f(u.uWarp, W ? W.curve : 0, W ? W.twist : 0, W ? W.stretch : 0, W ? W.bend : 0);
    gl.uniform1f(u.uBreath, W ? W.breath : 0);
    gl.uniform3fv(u.uWarpEye, cam.pos);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.uniform1i(u.uShadow, 0);
    gl.uniform1f(u.uShadowSize, shadowSize);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, as.reflect && reflTex ? reflTex : dummy);
    gl.uniform1i(u.uReflect, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    for (const layer of [layers.solid, layers.toggle]) {
      if (!layer.count) continue;
      gl.bindVertexArray(layer.vao);
      for (const off of offsets) { gl.uniform3f(u.uOffset, off[0], 0, off[1]); gl.drawArrays(gl.TRIANGLES, 0, layer.count); }
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(layers.clear.vao);
    for (const off of offsets) { gl.uniform3f(u.uOffset, off[0], 0, off[1]); gl.drawArrays(gl.TRIANGLES, 0, layers.clear.count); }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  return {
    canvas,
    // draw renders w from cam (engine.camera) at time t. opts as engine.render:
    // offsets, wireFar, flatFar; plus skyGrid and skyWeird for the sky shader.
    draw(w, cam, opts = {}) {
      if (gl.isContextLost()) return false;
      prepare(w);
      const offsets = opts.offsets || [[0, 0]];
      const sunDir = norm(w.sun || [-0.5, 0.55, -0.62]);
      const light = lightProj(sunDir, [cam.pos[0], 0, cam.pos[2]]);

      // How much the device can afford (world.js lowers it when frames are
      // slow): the shadow map's size (0: none) and whether water reflects.
      const quality = opts.quality || { shadows: 2048, reflections: true };
      shadowMap(quality.shadows || 0);

      // 1. The shadow map, from the sun.
      gl.bindFramebuffer(gl.FRAMEBUFFER, depthFb);
      gl.viewport(0, 0, Math.max(1, shadowSize), Math.max(1, shadowSize));
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.colorMask(false, false, false, false);
      gl.useProgram(shadow.prog);
      gl.uniformMatrix4fv(shadow.u.uLight, false, light);
      if (shadowSize) {
        gl.bindVertexArray(layers.cast.svao);
        for (const off of offsets) {
          gl.uniform3f(shadow.u.uOffset, off[0], 0, off[1]);
          gl.drawArrays(gl.TRIANGLES, 0, layers.cast.count);
        }
      }
      gl.colorMask(true, true, true, true);

      // 2. Water mirrors what stands over it: the world drawn upside down in
      // the water's surface, into a texture the water samples.
      const vp = viewProj(cam);
      const waterY = quality.reflections ? w.waterY : null;
      if (waterY !== undefined && waterY !== null) {
        const rw = Math.max(2, Math.round(canvas.width / 2)), rh = Math.max(2, Math.round(canvas.height / 2));
        reflectionTarget(rw, rh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, reflFb);
        gl.viewport(0, 0, rw, rh);
        const mirror = fromRows([[1, 0, 0, 0], [0, -1, 0, 2 * waterY], [0, 0, 1, 0], [0, 0, 0, 1]]);
        const eye = [cam.pos[0], 2 * waterY - cam.pos[1], cam.pos[2]];
        scene(w, mul(vp, mirror), eye, offsets, opts, light, sunDir, cam, { clipY: waterY });
      }

      // 3. The view itself.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      scene(w, vp, cam.pos, offsets, opts, light, sunDir, cam, { reflect: waterY !== undefined && waterY !== null });
      return true;
    },
  };
}
