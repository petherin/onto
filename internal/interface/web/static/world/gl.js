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

const FLOATS = 17; // position 3, normal 3, colour 3, alpha 1, bary 3, edge mask 3, flags 1
const WIRE = 1, HORIZON = 2;
const NEAR = 0.05, FAR = 420;
const SHADOW_SIZE = 2048, SHADOW_SPAN = 46;

const WORLD_VS = `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec3 aCol; in float aAlpha; in vec3 aBary; in vec3 aMask; in float aFlags;
uniform mat4 uViewProj; uniform mat4 uLight; uniform vec3 uOffset;
out vec3 vWorld; out vec3 vNrm; out vec3 vCol; out float vAlpha; out vec3 vBary; out vec3 vMask; out float vFlags; out vec4 vLight;
void main() {
  vec3 p = aPos + uOffset;
  vWorld = p; vNrm = aNrm; vCol = aCol; vAlpha = aAlpha; vBary = aBary; vMask = aMask; vFlags = aFlags;
  vLight = uLight * vec4(p, 1.0);
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

const WORLD_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorld; in vec3 vNrm; in vec3 vCol; in float vAlpha; in vec3 vBary; in vec3 vMask; in float vFlags; in vec4 vLight;
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSkyAmb; uniform vec3 uGroundAmb;
uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform vec3 uEye;
uniform float uWireFar; uniform float uFlatFar; uniform sampler2DShadow uShadow;
out vec4 outColour;
float lightAt(vec3 n) {
  vec3 l = vLight.xyz / vLight.w * 0.5 + 0.5;
  if (l.x < 0.0 || l.x > 1.0 || l.y < 0.0 || l.y > 1.0 || l.z > 1.0) return 1.0;
  float bias = 0.0015 + 0.002 * (1.0 - abs(dot(n, uSun)));
  float s = 0.0;
  vec2 texel = vec2(1.0 / ${SHADOW_SIZE}.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
    s += texture(uShadow, vec3(l.xy + vec2(x, y) * texel, l.z - bias));
  return s / 9.0;
}
void main() {
  float dist = distance(vWorld, uEye);
  int flags = int(vFlags + 0.5);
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
  vec3 base = vCol / 255.0;
  if (uFlatFar > 0.0 && dist > uFlatFar) base = vec3(0.5);
  float sun = max(dot(n, uSun), 0.0);
  float shade = sun > 0.0 ? lightAt(n) : 1.0;
  vec3 ambient = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
  vec3 c = base * (ambient + uSunCol * sun * shade);
  float f = (flags & ${HORIZON}) != 0 ? 0.4 : clamp((dist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  outColour = vec4(mix(c, uFog, f), vAlpha);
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
uniform float uTime; uniform float uWeird; uniform float uGrid;
out vec4 outColour;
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
// polygon's own (so a wireframe shows the polygon, not the fan).
export function fan(polys, { solid }) {
  let count = 0;
  for (const p of polys) count += Math.max(0, p.pts.length - 2) * 3;
  const out = new Float32Array(count * FLOATS);
  let o = 0;
  const bary = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const p of polys) {
    const pts = p.pts, n = pts.length;
    if (n < 3) continue;
    const nrm = newell(pts);
    const c = p.base || p.rgb;
    const alpha = p.alpha ?? 1;
    const flags = (p.wire ? WIRE : 0) | (p.horizon ? HORIZON : 0);
    for (let i = 1; i < n - 1; i++) {
      const tri = [pts[0], pts[i], pts[i + 1]];
      const mask = [1, i + 1 === n - 1 ? 1 : 0, i === 1 ? 1 : 0];
      for (let k = 0; k < 3; k++) {
        const v = tri[k];
        out.set([v[0], v[1], v[2], nrm[0], nrm[1], nrm[2], c[0], c[1], c[2], alpha, ...bary[k], ...mask, flags], o);
        o += FLOATS;
      }
    }
  }
  void solid;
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
  try { gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false }); } catch { gl = null; }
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
  // The shadow map: a depth texture the sun's view is drawn into.
  depthTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, depthTex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  depthFb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, depthFb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const skyBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  // Vertex arrays for the world's solid, translucent and shadow-casting
  // triangles, rebuilt when the world (or what is hidden in it) changes.
  const layers = { solid: mkLayer(), clear: mkLayer(), cast: mkLayer() };
  function mkLayer() { return { buf: gl.createBuffer(), count: 0, vao: null, svao: null }; }
  function upload(layer, data) {
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    layer.count = data.length / FLOATS;
    if (!layer.vao) {
      layer.vao = gl.createVertexArray();
      gl.bindVertexArray(layer.vao);
      const attrs = [["aPos", 3, 0], ["aNrm", 3, 3], ["aCol", 3, 6], ["aAlpha", 1, 9], ["aBary", 3, 10], ["aMask", 3, 13], ["aFlags", 1, 16]];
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
  function prepare(w) {
    // What can come and go: counted windows, the unobserved statue.
    const sig = w.anim.windows.map((p) => (p.hidden ? 1 : 0)).join("") + "|" + w.anim.unobserved.map((u) => (u.polys[0] && u.polys[0].hidden ? 1 : 0)).join("");
    if (current === w && sig === signature) return;
    current = w; signature = sig;
    // Painted shadows are for the canvas renderer: here the sun casts them.
    const visible = (p) => !p.hidden && !p.painted;
    const all = [...w.ground, ...w.polys].filter(visible);
    const solid = all.filter((p) => (p.alpha ?? 1) >= 1);
    const clear = all.filter((p) => (p.alpha ?? 1) < 1);
    upload(layers.solid, fan(solid, { solid: true }));
    upload(layers.clear, fan(clear, { solid: false }));
    // Only standing things cast shadows: not the ground, the water or the hills.
    upload(layers.cast, fan(w.polys.filter((p) => visible(p) && (p.alpha ?? 1) >= 1 && !p.horizon && !p.wire), { solid: true }));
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

      // 1. The shadow map, from the sun.
      gl.bindFramebuffer(gl.FRAMEBUFFER, depthFb);
      gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.colorMask(false, false, false, false);
      gl.useProgram(shadow.prog);
      gl.uniformMatrix4fv(shadow.u.uLight, false, light);
      gl.bindVertexArray(layers.cast.svao);
      for (const off of offsets) {
        gl.uniform3f(shadow.u.uOffset, off[0], 0, off[1]);
        gl.drawArrays(gl.TRIANGLES, 0, layers.cast.count);
      }
      gl.colorMask(true, true, true, true);

      // 2. The sky.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const vp = viewProj(cam);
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
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
      const sl = gl.getAttribLocation(sky.prog, "aPos");
      gl.enableVertexAttribArray(sl);
      gl.vertexAttribPointer(sl, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(sl);

      // 3. The world: solid, then translucent over it. The camera looks along
      // +z with y up, which mirrors the screen, so faces turned to the camera
      // wind clockwise there.
      gl.frontFace(gl.CW);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(world.prog);
      const u = world.u;
      gl.uniformMatrix4fv(u.uViewProj, false, vp);
      gl.uniformMatrix4fv(u.uLight, false, light);
      gl.uniform3fv(u.uSun, sunDir);
      const night = w.sky.night ? 0.35 : 1;
      gl.uniform3f(u.uSunCol, 0.62 * night, 0.6 * night, 0.55 * night);
      gl.uniform3f(u.uSkyAmb, 0.55, 0.58, 0.64);
      gl.uniform3f(u.uGroundAmb, 0.36, 0.34, 0.3);
      gl.uniform3fv(u.uFog, w.fog.rgb.map((v) => v / 255));
      gl.uniform1f(u.uFogNear, w.fog.near);
      gl.uniform1f(u.uFogFar, w.fog.far);
      gl.uniform3fv(u.uEye, cam.pos);
      gl.uniform1f(u.uWireFar, opts.wireFar || 0);
      gl.uniform1f(u.uFlatFar, opts.flatFar || 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, depthTex);
      gl.uniform1i(u.uShadow, 0);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(layers.solid.vao);
      for (const off of offsets) { gl.uniform3f(u.uOffset, off[0], 0, off[1]); gl.drawArrays(gl.TRIANGLES, 0, layers.solid.count); }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.bindVertexArray(layers.clear.vao);
      for (const off of offsets) { gl.uniform3f(u.uOffset, off[0], 0, off[1]); gl.drawArrays(gl.TRIANGLES, 0, layers.clear.count); }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      return true;
    },
  };
}
