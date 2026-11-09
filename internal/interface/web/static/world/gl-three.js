// Onto Reality Map — the walkable world drawn with three.js (world/).
//
// The same worlds as gl.js and engine.js (build.js makes them), drawn the way
// a modern game engine draws them: physically based materials (rough brick,
// glossy glass, iron that reflects the sky), the sky itself lighting the
// place (image-based light, made from the sky shader whenever the world
// changes), soft shadows from the sun, an HDR picture tone-mapped like film,
// light that blooms round the sun, lit windows and the rifts, and soft
// contact shadows in corners (ambient occlusion). Water mirrors what stands
// over it, as in gl.js.
//
// It answers to the same draw(world, cam, opts) as gl.js, so world.js uses
// whichever it has: this when three.js loads and WebGL2 works, gl.js while
// it loads or if it fails, the canvas renderer (engine.js) without WebGL2.
//
// The game's world is left-handed (x east, y up, z north, east on your right
// as you face north); three.js is right-handed. So x is mirrored on the way
// in (and every triangle's winding with it), and everything drawn comes out
// exactly where the other renderers put it: the signs, picking and effects
// world.js draws over the picture line up.

import * as THREE from "../vendor/three/three.module.js";
import { EffectComposer } from "../vendor/three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/three/addons/postprocessing/UnrealBloomPass.js";
import { GTAOPass } from "../vendor/three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "../vendor/three/addons/postprocessing/OutputPass.js";
import { colour, fan } from "./gl.js";
import { WARP_GLSL } from "./warp.js";
import { person } from "./models.js";

const FLOATS = 18; // fan's layout: position 3, normal 3, colour 3, alpha 1, bary 3, edge mask 3, flags 1, material 1
const WIRE = 1, HORIZON = 2;
const NEAR = 0.05, FAR = 420;
const SHADOW_SPAN = 46;
const LAMPS = 4;

// sRGB (0–255) to linear light, as three.js works in.
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linRgb = (rgb) => new THREE.Color(lin(rgb[0]), lin(rgb[1]), lin(rgb[2]));

// mirror turns fan's triangles (the game's left-handed space) into three.js's:
// x negated in positions and normals, the second and third corner of every
// triangle swapped so it still faces the way its normal points, and the
// colours made linear.
export function mirror(data) {
  const v = new Float32Array(FLOATS);
  for (let t = 0; t < data.length; t += FLOATS * 3) {
    for (let k = 0; k < 3; k++) {
      const o = t + k * FLOATS;
      data[o] = -data[o];
      data[o + 3] = -data[o + 3];
      for (let c = 6; c < 9; c++) data[o + c] = LINEAR[Math.max(0, Math.min(255, Math.round(data[o + c])))];
    }
    const a = t + FLOATS, b = t + 2 * FLOATS;
    v.set(data.subarray(a, a + FLOATS));
    data.copyWithin(a, b, b + FLOATS);
    data.set(v, b);
  }
  return data;
}

function geometry(polys, maxEdge) {
  const data = mirror(fan(polys, { maxEdge }));
  const g = new THREE.BufferGeometry();
  const ib = new THREE.InterleavedBuffer(data, FLOATS);
  g.setAttribute("position", new THREE.InterleavedBufferAttribute(ib, 3, 0));
  g.setAttribute("normal", new THREE.InterleavedBufferAttribute(ib, 3, 3));
  g.setAttribute("color", new THREE.InterleavedBufferAttribute(ib, 3, 6));
  g.setAttribute("aAlpha", new THREE.InterleavedBufferAttribute(ib, 1, 9));
  g.setAttribute("aBary", new THREE.InterleavedBufferAttribute(ib, 3, 10));
  g.setAttribute("aMask", new THREE.InterleavedBufferAttribute(ib, 3, 13));
  g.setAttribute("aFlags", new THREE.InterleavedBufferAttribute(ib, 1, 16));
  g.setAttribute("aMat", new THREE.InterleavedBufferAttribute(ib, 1, 17));
  g.computeBoundingSphere();
  return g;
}

// ── The world's material ─────────────────────────────────────────────────────

// The uniforms every world material shares, set once a frame.
function sharedUniforms() {
  return {
    uTime: { value: 0 }, uNight: { value: 0 },
    uWarp: { value: new THREE.Vector4() }, uBreath: { value: 0 }, uWarpEye: { value: new THREE.Vector3() },
    uWireFar: { value: 0 }, uFlatFar: { value: 0 },
    uSkyTop: { value: new THREE.Color() }, uSkyBottom: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uClipOn: { value: 0 }, uClipY: { value: 0 },
    uWet: { value: 0 }, uRain: { value: 0 }, uSnow: { value: 0 },
    uReflect: { value: null }, uHasReflect: { value: 0 }, uViewport: { value: new THREE.Vector2(1, 1) },
    uDetail: { value: null }, uSurface: { value: null }, uTexOn: { value: 0 },
  };
}

const VERT_PARS = `
attribute float aAlpha; attribute vec3 aBary; attribute vec3 aMask; attribute float aFlags; attribute float aMat;
varying vec3 vWorldG; varying vec3 vWNrm; varying float vAlpha; varying vec3 vBary; varying vec3 vMask; varying float vFlags; varying float vMat;
${WARP_GLSL}
`;

// Light, shadow and pattern stay in the place's own, unbent space; only
// where it is drawn bends (warp.js), round the eye, in the game's space.
const VERT_PROJECT = `
  vec4 placeP = modelMatrix * vec4(transformed, 1.0);
  vWorldG = placeP.xyz; vWNrm = mat3(modelMatrix) * normal; vAlpha = aAlpha; vBary = aBary; vMask = aMask; vFlags = aFlags; vMat = aMat;
  vec3 drawnP = placeP.xyz;
  if ((int(aFlags + 0.5) & ${HORIZON}) == 0) {
    vec3 bent = warp(vec3(-placeP.x, placeP.y, placeP.z));
    drawnP = vec3(-bent.x, bent.y, bent.z);
  }
  vec4 mvPosition = viewMatrix * vec4(drawnP, 1.0);
  gl_Position = projectionMatrix * mvPosition;
`;

const FRAG_PARS = `
varying vec3 vWorldG; varying vec3 vWNrm; varying float vAlpha; varying vec3 vBary; varying vec3 vMask; varying float vFlags; varying float vMat;
uniform float uTime; uniform float uNight; uniform float uWireFar; uniform float uFlatFar;
uniform vec3 uSkyTop; uniform vec3 uSkyBottom; uniform vec3 uSunDir;
uniform float uClipOn; uniform float uClipY; uniform sampler2D uReflect; uniform float uHasReflect; uniform vec2 uViewport;
uniform sampler2DArray uDetail; uniform sampler2DArray uSurface; uniform float uTexOn;
uniform float uWet; uniform float uRain; uniform float uSnow;
// The real surfaces (TEXTURES): which layer each material uses (-1: none),
// and how many metres each texture spans: about twice the scans' real size,
// to suit the world's chunky proportions (its doors and windows are large,
// and gl.js's bricks half a metre long), so the detail still reads from
// across the plaza.
int oLayer(int mat) {
  if (mat == 1) return 0; if (mat == 2) return 1; if (mat == 3) return 2;
  if (mat == 4) return 3; if (mat == 5) return 4; if (mat == 9) return 5;
  if (mat == 15) return 6; if (mat == 16) return 7; if (mat == 17) return 8;
  return -1;
}
float oSpan(int layer) {
  if (layer == 0) return 2.2; if (layer == 1) return 4.0; if (layer == 2) return 4.5;
  if (layer == 3) return 3.0; if (layer == 4) return 4.5; if (layer == 5) return 3.0;
  if (layer == 6) return 3.5; if (layer == 7) return 3.0; return 9.0;
}
// Set by the surface, used for the normal: the texture's relief and the
// surface's frame.
vec2 oBump = vec2(0.0); vec3 oT = vec3(1.0, 0.0, 0.0); vec3 oB = vec3(0.0, 0.0, 1.0); vec3 oNf = vec3(0.0, 1.0, 0.0);
bool oTextured = false;
float oPuddle = 0.0;
float oHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float oNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(oHash(i), oHash(i + vec2(1, 0)), f.x), mix(oHash(i + vec2(0, 1)), oHash(i + vec2(1, 1)), f.x), f.y);
}
float oLine(float x, float w) {
  float d = abs(fract(x + 0.5) - 0.5);
  float fw = fwidth(x);
  return 1.0 - smoothstep(w, w + fw * 1.2, d);
}
`;

// Before anything is lit: the reflection pass draws only what stands above
// the water, and a wireframe draws only the polygon's own edges.
const FRAG_START = `
  int oFlags = int(vFlags + 0.5);
  int oMat = int(vMat + 0.5);
  float oDist = distance(vWorldG, cameraPosition);
  if (uClipOn > 0.5 && oMat == 6) discard; // the mirror pass: never the water itself
  bool oWire = (oFlags & ${WIRE}) != 0 || (uWireFar > 0.0 && oDist > uWireFar);
  if (oWire) {
    float e = min(min(vMask.x > 0.5 ? vBary.x : 1.0, vMask.y > 0.5 ? vBary.y : 1.0), vMask.z > 0.5 ? vBary.z : 1.0);
    if (e > fwidth(e) * 1.4) discard;
  }
`;

// Each surface's pattern (as gl.js draws it), and how rough, metallic and
// self-lit it is.
const FRAG_SURFACE = `
  diffuseColor.a = vAlpha;
  vec3 oN = normalize(vWNrm);
  vec2 puv;
  if (abs(oN.y) > 0.7) puv = vWorldG.xz;
  else { vec2 t = normalize(vec2(-oN.z, oN.x)); puv = vec2(dot(vWorldG.xz, t), vWorldG.y); }
  float detail = 1.0 - smoothstep(22.0, 45.0, oDist);
  float oGlow = 0.0, oRough = 0.85, oMetal = 0.0, oSheen = 0.12;
  vec3 base = diffuseColor.rgb;
  bool oFlat = uFlatFar > 0.0 && oDist > uFlatFar;
  int layer = oLayer(oMat);
  // Where on a real surface, laid along the wall, roof or ground; worked
  // out (with its rate of change across the screen) for every pixel, since
  // inside the branches below that rate is undefined and the GPU would pick
  // the blurriest mipmap.
  oNf = oN * (gl_FrontFacing ? 1.0 : -1.0);
  oT = abs(oNf.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), oNf));
  oB = cross(oNf, oT);
  vec2 tuv = vec2(dot(vWorldG, oT), dot(vWorldG, oB));
  vec2 tdx = dFdx(tuv), tdy = dFdy(tuv);
  if (oFlat) { base = vec3(0.216); detail = 0.0; }
  else if (uTexOn > 0.5 && layer >= 0) {
    // A real surface: the photo's detail round the reality's own colour,
    // its relief and roughness.
    oTextured = true;
    float span = oSpan(layer);
    vec3 at = vec3(tuv / span, float(layer));
    vec3 d = textureGrad(uDetail, at, tdx / span, tdy / span).rgb;
    vec4 sf = textureGrad(uSurface, at, tdx / span, tdy / span);
    base *= pow(max(vec3(0.0), 1.0 + (d * 2.0 - 1.0) * 1.3), vec3(2.2));
    // Broad patches, so wide lawns and pavements don't repeat.
    if (layer == 3 || layer == 4) base *= 0.82 + 0.36 * oNoise(puv * 0.13);
    if (layer == 3) base = mix(base, base * vec3(1.3, 1.17, 0.48), oNoise(puv * 0.05) * 0.3);
    oRough = sf.b;
    oBump = (sf.rg * 2.0 - 1.0) * (0.35 + 0.65 * detail);
    if (layer == 2) oSheen = 0.3;
    if (layer == 7) { oMetal = 0.6; oSheen = 0.6; }
  }
  else if (oMat == 1) {
    float row = floor(puv.y / 0.25);
    float u = puv.x / 0.5 + 0.5 * mod(row, 2.0);
    float mortar = max(oLine(puv.y / 0.25, 0.06), oLine(u, 0.035));
    base *= mix(1.0, 0.78 + 0.45 * oHash(vec2(floor(u), row)), detail);
    base = mix(base, vec3(0.57, 0.51, 0.42), mortar * detail * 0.85);
    oRough = mix(0.9, 1.0, mortar);
  } else if (oMat == 2) {
    float row = floor(puv.y / 0.45);
    float u = puv.x / 0.9 + 0.37 * mod(row, 3.0);
    float joint = max(oLine(puv.y / 0.45, 0.03), oLine(u, 0.02));
    base *= mix(1.0, 0.8 + 0.35 * oHash(vec2(floor(u), row)) + 0.14 * oNoise(puv * 3.0), detail);
    base *= 1.0 - joint * detail * 0.5;
    oRough = 0.88;
  } else if (oMat == 3) {
    float r = oLine(vWorldG.y / 0.22, 0.05);
    base *= mix(1.0, 0.75 + 0.35 * oHash(vec2(floor(puv.x / 0.35), floor(vWorldG.y / 0.22))), detail);
    base *= 1.0 - r * 0.55 * detail;
    oRough = 0.5 + 0.25 * oNoise(puv * 4.0);
    oSheen = 0.3;
  } else if (oMat == 4) {
    float g = oNoise(puv * 0.35) * 0.6 + oNoise(puv * 2.1) * 0.4;
    base *= 0.68 + 0.6 * g;
    base = mix(base, base * vec3(1.3, 1.17, 0.48), oNoise(puv * 0.12) * 0.35);
    oRough = 0.97;
  } else if (oMat == 5) {
    float j = max(oLine(puv.x / 1.2, 0.025), oLine(puv.y / 1.2, 0.025));
    base *= mix(1.0, 0.82 + 0.3 * oHash(floor(puv / 1.2)), detail);
    base *= 1.0 - j * 0.55 * detail;
    oRough = mix(0.78, 0.95, j) - 0.1 * oNoise(puv * 0.6);
  } else if (oMat == 7) {
    oGlow = 0.3 + 1.6 * uNight;
    oRough = 0.25; oSheen = 0.6;
  } else if (oMat == 8) {
    oRough = 0.06; oSheen = 1.0;
  } else if (oMat == 9) {
    base *= 0.78 + 0.35 * oNoise(vec2(puv.x * 12.0, puv.y * 1.5));
    oRough = 0.75;
  } else if (oMat == 10) {
    base *= 0.6 + 0.7 * oNoise(vWorldG.xz * 2.5 + vWorldG.y * 1.7);
    oRough = 0.8;
  } else if (oMat == 11) {
    oGlow = 0.9 + 0.4 * sin(uTime * 0.003 - vWorldG.x + vWorldG.z);
    oRough = 0.4;
  } else if (oMat == 12 || oMat == 14) {
    float swirl = oMat == 12 ? sin(atan(vWorldG.y - 1.6, dot(vWorldG.xz, vec2(0.7))) * 3.0 + uTime * 0.002 + oDist * 0.2) : 0.0;
    oGlow = 0.35 + 0.2 * swirl;
    base *= 0.45; // a veil you see through, not a lit wall
    diffuseColor.a = vAlpha * (0.8 + 0.4 * swirl);
  } else if (oMat == 13) {
    oRough = 0.35; oMetal = 0.85; oSheen = 1.0;
  }
  // The weather on the ground. Snow lies on whatever faces up: roofs,
  // branches, car roofs, the tops of walls. Rain darkens and glosses
  // everything (the tops most), and pools in puddles on level paving.
  bool oWeathers = !oFlat && oMat != 6 && oMat != 7 && oMat != 8 && oMat != 11 && oMat != 12 && oMat != 14;
  float oLie = 0.0;
  if (uSnow > 0.0 && oWeathers) {
    oLie = smoothstep(0.42, 0.78, oNf.y + (oNoise(vWorldG.xz * 1.7) - 0.5) * 0.35) * uSnow;
    base = mix(base, vec3(0.74, 0.77, 0.83), oLie);
    oRough = mix(oRough, 0.8, oLie); oSheen = mix(oSheen, 0.2, oLie); oMetal *= 1.0 - oLie;
    oBump *= 1.0 - 0.8 * oLie;
  }
  if (uWet > 0.0 && oWeathers) {
    float wet = uWet * mix(0.5, 1.0, smoothstep(-0.2, 0.6, oNf.y)) * (1.0 - oLie);
    float soaks = oMat == 13 || oMat == 16 ? 0.0 : oMat == 4 || oMat == 10 ? 0.4 : 1.0;
    base *= mix(1.0, 0.62, wet * soaks);
    oRough = mix(oRough, oMat == 4 || oMat == 10 ? 0.55 : 0.26, wet);
    oSheen = mix(oSheen, 0.7, wet);
    if (oNf.y > 0.97 && (oMat == 5 || oMat == 2 || oMat == 17 || oMat == 0)) {
      float n = oNoise(puv * 0.45) * 0.7 + oNoise(puv * 1.9 + 3.1) * 0.3;
      oPuddle = smoothstep(0.6, 0.66, n + (uWet - 1.0) * 0.3) * uWet;
      base = mix(base, base * 0.3, oPuddle);
      oRough = mix(oRough, 0.02, oPuddle);
      oSheen = mix(oSheen, 1.0, oPuddle);
      oBump *= 1.0 - oPuddle;
    }
  }
  diffuseColor.rgb = base;
`;

// The texture's relief bends the normal (in the surface's frame; the image's
// rows run down, so the map's y points along -oB).
const FRAG_NORMAL = `
  if (oTextured) {
    vec3 nm = vec3(oBump, sqrt(max(0.0, 1.0 - dot(oBump, oBump))));
    vec3 bent = normalize(oT * nm.x - oB * nm.y + oNf * nm.z);
    normal = normalize((viewMatrix * vec4(bent, 0.0)).xyz);
  }
  // Rain rings spreading in the puddles.
  if (oPuddle > 0.01 && uRain > 0.0) {
    vec2 g = vec2(0.0);
    for (int i = 0; i < 2; i++) {
      vec2 p = vWorldG.xz * 2.2 + float(i) * 0.37;
      vec2 cell = floor(p);
      vec2 d = fract(p) - 0.5 - (vec2(oHash(cell + 3.3), oHash(cell + 5.7)) - 0.5) * 0.5;
      float t = fract(uTime * 0.0011 + oHash(cell + float(i) * 7.1));
      float r = length(d), front = t * 0.45;
      g += d / max(r, 1e-3) * sin((r - front) * 60.0) * smoothstep(0.08, 0.0, abs(r - front)) * (1.0 - t);
    }
    vec3 bent = normalize(vec3(g.x * 0.25 * uRain, 1.0, g.y * 0.25 * uRain));
    normal = normalize((viewMatrix * vec4(bent, 0.0)).xyz);
  }
`;

// The water: ripples that move, what stands over it mirrored in them (or
// the sky), a glint of sun. A wireframe is a plain bright line.
const FRAG_END = `
  if (oMat == 6 && !oWire) {
    vec2 w = vWorldG.xz;
    float t = uTime * 0.0012;
    vec3 rn = normalize(vec3(
      0.06 * sin(w.x * 1.7 + t * 2.0) + 0.04 * sin(w.y * 2.3 - t * 1.4 + w.x),
      1.0,
      0.06 * cos(w.y * 1.9 + t * 1.7) + 0.04 * cos(w.x * 2.9 + t)));
    vec3 view = normalize(cameraPosition - vWorldG);
    vec3 r = reflect(-view, rn);
    vec3 skyC = mix(uSkyBottom, uSkyTop, clamp(r.y * 1.6, 0.0, 1.0));
    if (uHasReflect > 0.5) skyC = texture2D(uReflect, gl_FragCoord.xy / uViewport + rn.xz * vec2(-0.35, 0.35)).rgb;
    float fres = 0.3 + 0.7 * pow(1.0 - max(dot(view, rn), 0.0), 3.0);
    vec3 c = mix(diffuseColor.rgb * 0.35, skyC, fres);
    c += pow(max(dot(r, uSunDir), 0.0), 120.0) * (1.0 - uNight) * vec3(4.0, 3.7, 3.2);
    outgoingLight = c;
    diffuseColor.a = max(vAlpha, 0.85);
  }
  // A puddle mirrors what stands over it (when the mirror is drawn).
  if (oPuddle > 0.01 && uHasReflect > 0.5 && !oWire) {
    vec3 view = normalize(cameraPosition - vWorldG);
    vec3 pn = normalize((inverse(viewMatrix) * vec4(normal, 0.0)).xyz);
    float fres = 0.55 + 0.45 * pow(1.0 - max(dot(view, pn), 0.0), 3.0);
    vec3 seen = texture2D(uReflect, gl_FragCoord.xy / uViewport + pn.xz * vec2(-0.3, 0.3)).rgb;
    outgoingLight = mix(outgoingLight, seen * 0.9, oPuddle * fres);
  }
  if (oWire) { outgoingLight = vec3(0.0, 1.0, 0.45) * 1.6; diffuseColor.a = 0.9; }
`;

// The sky's own light (image-based): the sky and ground light (the
// hemisphere light) does the diffuse part, as in the other renderers; the
// sky's reflection is strong in glass, iron and lit windows, a sheen on
// slate, and faint on rough brick, stone and grass, where in linear light
// it would wash the dark colours out.
const FRAG_SKYLIGHT = `
  #if defined( RE_IndirectSpecular )
    iblIrradiance *= 0.0;
    radiance *= oSheen;
  #endif
`;

// Fog by distance, rising evenly as in the other renderers, except the far
// hills keep their shape (a fixed haze) and what glows shows through it.
const FRAG_FOG = `
#ifdef USE_FOG
  float fogFactor = (oFlags & ${HORIZON}) != 0 ? 0.4 : clamp((oDist - fogNear) / (fogFar - fogNear), 0.0, 1.0);
  if (oGlow > 0.5) fogFactor *= 0.6;
  // Mixed as the eye sees it (in sRGB), as the other renderers do: in
  // linear light the haze would wash everything out.
  vec3 oSeen = pow(max(gl_FragColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor.rgb = pow(mix(oSeen, pow(fogColor, vec3(1.0 / 2.2)), fogFactor), vec3(2.2));
#endif
`;

function worldMaterial(U, transparent) {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 1, metalness: 0,
    transparent, depthWrite: !transparent, envMapIntensity: 1,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + VERT_PARS)
      .replace("#include <project_vertex>", VERT_PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + FRAG_PARS)
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n" + FRAG_START)
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + FRAG_SURFACE)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + FRAG_NORMAL)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = oRough;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = oMetal;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * oGlow * 1.6;")
      .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\n" + FRAG_SKYLIGHT)
      .replace("#include <opaque_fragment>", FRAG_END + "#include <opaque_fragment>")
      .replace("#include <fog_fragment>", FRAG_FOG);
  };
  m.customProgramCacheKey = () => "onto-world-" + (transparent ? "clear" : "solid");
  return m;
}

// ── A rift's window ──────────────────────────────────────────────────────────

// windowMaterial fills a rift's opening with the picture of the reality it
// leads to (uPreview, drawn from where you stand, so it is sampled where it
// lands on the screen), bending as the world bends, its rim shimmering in
// the rift's colour.
function windowMaterial(U, rgb) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPreview: { value: null }, uViewport: U.uViewport, uTime: U.uTime,
      uWarp: U.uWarp, uBreath: U.uBreath, uWarpEye: U.uWarpEye,
      uTint: { value: new THREE.Vector3(lin(rgb[0] / 255), lin(rgb[1] / 255), lin(rgb[2] / 255)) },
    },
    vertexShader: `
attribute float aRim;
varying float vRim;
${WARP_GLSL}
void main() {
  vRim = aRim;
  vec4 p = modelMatrix * vec4(position, 1.0);
  vec3 bent = warp(vec3(-p.x, p.y, p.z));
  gl_Position = projectionMatrix * viewMatrix * vec4(-bent.x, bent.y, bent.z, 1.0);
}`,
    fragmentShader: `
uniform sampler2D uPreview; uniform vec2 uViewport; uniform float uTime; uniform vec3 uTint;
varying float vRim;
void main() {
  vec2 at = gl_FragCoord.xy / uViewport;
  // The far reality, rippling a little as if seen through water.
  at += vec2(sin(at.y * 40.0 + uTime * 0.003), cos(at.x * 40.0 + uTime * 0.0027)) * 0.002 * vRim;
  vec3 c = texture2D(uPreview, at).rgb;
  float edge = smoothstep(0.7, 1.0, vRim);
  c = mix(c, uTint * 1.6, edge * (0.55 + 0.25 * sin(uTime * 0.004 + vRim * 9.0)));
  gl_FragColor = vec4(c, mix(0.96, 0.75, edge));
}`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
}

// ── The sky ──────────────────────────────────────────────────────────────────

// The sky of gl.js on a sphere round the camera, in linear light, with the
// sun bright enough to bloom. It also lights the place: the same sphere,
// seen from the middle, becomes the image-based light.
const SKY_VS = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w;
}`;
const SKY_FS = `
varying vec3 vDir;
uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uFog;
uniform vec4 uBody[4]; uniform vec4 uBodyCol[4]; uniform int uBodies;
uniform float uTime; uniform float uWeird; uniform float uGrid; uniform float uStars;
uniform float uClouds; uniform float uCloudLight; uniform vec3 uCloudWarm; uniform float uMirror;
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
  vec3 dir = normalize(vDir);
  dir.x = -dir.x; // back into the game's space
  if (uMirror > 0.5) dir.y = -dir.y;
  float up = dir.y;
  vec3 c = up < 0.0 ? uFog : mix(uBottom, uTop, smoothstep(0.0, 0.55, up));
  if (uWeird > 0.0) c = hue(c, uTime * 0.0004);
  if (uClouds > 0.0 && up > 0.0) {
    vec2 q = dir.xz / (up + 0.12) * 0.55 + vec2(uTime * 0.000018, uTime * 0.000007);
    float n = fbm(q);
    float cover = smoothstep(1.05 - uClouds, 1.4 - uClouds, n) * smoothstep(0.0, 0.1, up);
    vec3 cloud = mix(vec3(0.07, 0.08, 0.11), vec3(0.93, 0.94, 0.96), uCloudLight);
    cloud = mix(cloud, uCloudWarm, 0.35) * (0.82 + 0.18 * fbm(q * 2.7 + 3.1));
    c = mix(c, cloud, cover * 0.92);
  }
  if (uStars > 0.0 && up > 0.02) {
    vec3 cell = floor(dir * 260.0);
    float s = hash3(cell);
    if (s > 0.9965) c = mix(c, vec3(1.0), uStars * (0.55 + 0.45 * sin(uTime * 0.004 + s * 300.0)) * smoothstep(0.02, 0.15, up));
  }
  vec3 hot = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (i >= uBodies) break;
    float d = acos(clamp(dot(dir, normalize(uBody[i].xyz)), -1.0, 1.0));
    float r = uBody[i].w;
    float disc = 1.0 - smoothstep(r * 0.92, r, d);
    bool sun = uBodyCol[i].a > 0.99;
    float glow = sun ? exp(-max(d - r, 0.0) * 18.0) * 0.35 : 0.0;
    c = mix(c, uBodyCol[i].rgb, clamp(disc + glow, 0.0, 1.0));
    if (sun) hot += uBodyCol[i].rgb * disc * 6.0;
  }
  if (uGrid > 0.0 && up > 0.0) {
    vec2 g = abs(fract(vec2(atan(dir.x, dir.z) * 6.0, up * 10.0)) - 0.5);
    if (min(g.x, g.y) < 0.02) c = mix(c, vec3(0.0, 1.0, 0.78), 0.55);
  }
  gl_FragColor = vec4(pow(c, vec3(2.2)) + hot, 1.0);
}`;

function skyMaterial() {
  const v4 = () => Array.from({ length: 4 }, () => new THREE.Vector4());
  return new THREE.ShaderMaterial({
    vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Vector3() }, uBottom: { value: new THREE.Vector3() }, uFog: { value: new THREE.Vector3() },
      uBody: { value: v4() }, uBodyCol: { value: v4() }, uBodies: { value: 0 },
      uTime: { value: 0 }, uWeird: { value: 0 }, uGrid: { value: 0 }, uStars: { value: 0 },
      uClouds: { value: 0 }, uCloudLight: { value: 1 }, uCloudWarm: { value: new THREE.Vector3(1, 1, 1) }, uMirror: { value: 0 },
    },
  });
}

function setSky(m, w, opts) {
  const u = m.uniforms;
  u.uTop.value.fromArray(colour(w.sky.top));
  u.uBottom.value.fromArray(colour(w.sky.bottom));
  u.uFog.value.set(w.fog.rgb[0] / 255, w.fog.rgb[1] / 255, w.fog.rgb[2] / 255);
  const bodies = (w.sky.bodies || []).slice(0, 4);
  bodies.forEach((b, i) => {
    u.uBody.value[i].set(b.dir[0], b.dir[1], b.dir[2], b.size);
    const c = colour(b.colour);
    u.uBodyCol.value[i].set(c[0], c[1], c[2], b.glow ? 1 : c[3] * 0.98);
  });
  u.uBodies.value = bodies.length;
  u.uTime.value = opts.time || 0;
  u.uWeird.value = opts.skyWeird ? 1 : 0;
  u.uGrid.value = opts.skyGrid ? 1 : 0;
  u.uStars.value = (w.sky.stars || 0) * (1 - (w.sky.clouds || 0) * 0.7);
  u.uClouds.value = w.sky.clouds || 0;
  const L = w.light || { day: 1, dusk: 0 };
  u.uCloudLight.value = Math.max(L.day, L.dusk * 0.7);
  u.uCloudWarm.value.fromArray(L.dusk > 0.2 ? [1.0, 0.62, 0.45] : colour(w.sky.bottom).slice(0, 3));
}

// ── Textures ─────────────────────────────────────────────────────────────────

// TEXTURES are the real surfaces (scripts/textures.py bakes them from Poly
// Haven's CC0 scans), in the shader's layer order: each a detail map (the
// colour round its mean) and a surface map (normal x, y; roughness).
export const TEXTURES = ["brick", "stone", "roof", "grass", "paving", "wood", "plaster", "sheet", "concrete"];
const TEX_SIZE = 512;

// loadTextures fetches them all into two texture arrays, or rejects.
async function loadTextures(renderer) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TEX_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const layer = TEX_SIZE * TEX_SIZE * 4;
  const arrays = { detail: new Uint8Array(layer * TEXTURES.length), surface: new Uint8Array(layer * TEXTURES.length) };
  await Promise.all(TEXTURES.flatMap((name, i) => ["detail", "surface"].map(async (kind) => {
    const res = await fetch(new URL(`./textures/${name}.${kind}.jpg`, import.meta.url));
    if (!res.ok) throw new Error(`texture ${name}.${kind}: ${res.status}`);
    const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    // One canvas, so draw and read in turn.
    await (loadTextures.queue = (loadTextures.queue || Promise.resolve()).then(() => {
      ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
      ctx.drawImage(bitmap, 0, 0, TEX_SIZE, TEX_SIZE);
      arrays[kind].set(ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data, i * layer);
      bitmap.close();
    }));
  })));
  const make = (data) => {
    const t = new THREE.DataArrayTexture(data, TEX_SIZE, TEX_SIZE, TEXTURES.length);
    t.format = THREE.RGBAFormat;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    return t;
  };
  return { detail: make(arrays.detail), surface: make(arrays.surface) };
}

// ── The renderer ─────────────────────────────────────────────────────────────

// Tone mapping: the picture is lit in HDR (the sun, lit windows and the rifts
// go far past white); this brings it to the screen. It is Khronos's PBR
// Neutral curve without its toe: colours below the highlights stay exactly
// as the other renderers show them (the toe would crush shadows and night to
// black), and only what is brighter than white is rolled off, desaturating
// gently as a film does.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  "vec3 CustomToneMapping( vec3 color ) { return color; }",
  `vec3 CustomToneMapping( vec3 color ) {
  const float StartCompression = 0.8;
  const float Desaturation = 0.15;
  color *= toneMappingExposure;
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < StartCompression ) return color;
  float d = 1. - StartCompression;
  float newPeak = 1. - d * d / ( peak + d - StartCompression );
  color *= newPeak / peak;
  float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
  return mix( color, vec3( newPeak ), g );
}`,
);

// aim points a three.js camera as engine.camera points the game's (the same
// field of view, from the same place, the same way), in three.js's space.
export function aim(camera, cam) {
  const { cy, sy, cp, sp, pos, f, w, h } = cam;
  camera.aspect = w / h;
  camera.fov = (2 * Math.atan(h / 2 / f) * 180) / Math.PI;
  camera.updateProjectionMatrix();
  camera.position.set(-pos[0], pos[1], pos[2]);
  camera.up.set(0, 1, 0);
  camera.lookAt(-pos[0] - sy * cp, pos[1] + sp, pos[2] + cy * cp);
  camera.updateMatrixWorld();
}

// createRenderer sets up three.js on canvas, or returns null if it can't.
export function createRenderer(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
  } catch (err) {
    console.warn("three.js world unavailable:", err);
    return null;
  }
  if (!renderer.capabilities.isWebGL2) { renderer.dispose(); return null; }
  let shaderError = null;
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    shaderError = (gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(program) || "shader error").trim();
  };
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const camera = new THREE.PerspectiveCamera(60, 1, NEAR, FAR);
  const U = sharedUniforms();
  const solidMat = worldMaterial(U, false), clearMat = worldMaterial(U, true);
  // The real surfaces arrive in the background; until then (or if they
  // can't load) the patterns of gl.js stand in.
  let textures = null;
  loadTextures(renderer).then((t) => {
    textures = t;
    U.uDetail.value = t.detail;
    U.uSurface.value = t.surface;
    U.uTexOn.value = 1;
  }).catch((err) => console.warn("The 3D view's textures didn't load; using patterns.", err));
  // The shadows: only standing things cast them (a copy of those that
  // writes nothing to the picture; the shadow map draws it with its own).
  const castMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const skyGeometry = new THREE.SphereGeometry(300, 32, 16);
  const pmrem = new THREE.PMREMGenerator(renderer);

  // A stage is one world ready to draw: its scene (sky, sun, sky light,
  // lamps, fog) and its meshes. The world you stand in has one; so does each
  // reality seen through a rift. The materials and textures are shared.
  function makeStage() {
    const scene = new THREE.Scene();
    const sky = new THREE.Mesh(skyGeometry, skyMaterial());
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    scene.add(sky);
    // The sky again, alone, for the image-based light.
    const skyScene = new THREE.Scene();
    const skyEnv = new THREE.Mesh(skyGeometry, sky.material);
    skyScene.add(skyEnv);
    const sunLight = new THREE.DirectionalLight(0xffffff, Math.PI);
    sunLight.shadow.camera.left = -SHADOW_SPAN; sunLight.shadow.camera.right = SHADOW_SPAN;
    sunLight.shadow.camera.top = SHADOW_SPAN; sunLight.shadow.camera.bottom = -SHADOW_SPAN;
    sunLight.shadow.camera.near = 1; sunLight.shadow.camera.far = 200;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    sunLight.shadow.radius = 3;
    scene.add(sunLight, sunLight.target);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, Math.PI);
    scene.add(hemi);
    const lamps = Array.from({ length: LAMPS }, () => {
      const l = new THREE.PointLight(0xffc773, 0, 28, 1.3);
      scene.add(l);
      return l;
    });
    scene.fog = new THREE.Fog(0xffffff, 10, 100);
    // The world, once for each copy space shows of it (opts.offsets).
    const root = new THREE.Group();
    scene.add(root);
    return {
      scene, sky, skyScene, skyEnv, sunLight, hemi, lamps, root, copies: [],
      geoms: { solid: null, clear: null, cast: null, toggle: null },
      current: null, signature: "", toggles: new Set(), envFor: null, envRT: null,
      release() {
        for (const g of Object.values(this.geoms)) if (g) g.dispose();
        if (this.envRT) this.envRT.dispose();
        sky.material.dispose();
      },
    };
  }
  const main = makeStage();

  // The picture is drawn into an HDR buffer (multisampled, for smooth
  // edges), then soft shadows in corners, bloom, and tone mapping to the
  // screen.
  const hdr = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
  // Multisampling costs a phone dearly in memory (four copies of the
  // picture); a phone's small, dense screen does without.
  const phone = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const samples = phone ? 0 : 4;
  const target = new THREE.WebGLRenderTarget(1, 1, hdr ? { type: THREE.HalfFloatType, samples } : { samples });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(1);
  const renderPass = new RenderPass(main.scene, camera);
  const gtao = new GTAOPass(main.scene, camera, 1, 1);
  gtao.blendIntensity = 0.85;
  gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.2, scale: 1.0, samples: 12 });
  gtao.updatePdMaterial({ radius: 6, rings: 2, samples: 12 });
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.35, 1.0);
  const output = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(gtao);
  composer.addPass(bloom);
  composer.addPass(output);

  // The water's mirror: what stands over it, drawn upside down at half size.
  const mirrorRT = new THREE.WebGLRenderTarget(1, 1, hdr ? { type: THREE.HalfFloatType } : {});
  const below = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)];

  let width = 0, height = 0;

  function rebuild(st, w) {
    st.current = w;
    st.signature = null;
    for (const g of Object.values(st.geoms)) if (g) g.dispose();
    st.toggles = new Set([...w.anim.windows, ...w.anim.unobserved.flatMap((u) => u.polys)]);
    const maxEdge = w.warped ? 2.5 : 0;
    const all = [...w.ground, ...w.polys].filter((p) => !p.painted && !st.toggles.has(p));
    st.geoms = {
      solid: geometry(all.filter((p) => (p.alpha ?? 1) >= 1), maxEdge),
      clear: geometry(all.filter((p) => (p.alpha ?? 1) < 1), maxEdge),
      cast: geometry(w.polys.filter((p) => !p.painted && (p.alpha ?? 1) >= 1 && !p.horizon && !p.wire), 0),
      toggle: null,
    };
    st.copies = [];
    st.root.clear();
  }

  function prepare(st, w, offsets) {
    if (st.current !== w) rebuild(st, w);
    const sig = [...st.toggles].map((p) => (p.hidden ? 1 : 0)).join("");
    if (sig !== st.signature) {
      st.signature = sig;
      if (st.geoms.toggle) st.geoms.toggle.dispose();
      st.geoms.toggle = geometry([...st.toggles].filter((p) => !p.hidden && !p.painted), w.warped ? 2.5 : 0);
      for (const c of st.copies) c.toggle.geometry = st.geoms.toggle;
    }
    // One copy of the world for each offset.
    while (st.copies.length < offsets.length) {
      const g = new THREE.Group();
      const solid = new THREE.Mesh(st.geoms.solid, solidMat);
      const toggle = new THREE.Mesh(st.geoms.toggle, solidMat);
      const clear = new THREE.Mesh(st.geoms.clear, clearMat);
      const cast = new THREE.Mesh(st.geoms.cast, castMat);
      solid.receiveShadow = toggle.receiveShadow = clear.receiveShadow = true;
      cast.castShadow = true;
      clear.renderOrder = 1;
      for (const m of [solid, toggle, clear, cast]) m.frustumCulled = !w.warped;
      g.add(solid, toggle, clear, cast);
      st.root.add(g);
      st.copies.push({ group: g, toggle, cast });
    }
    st.copies.forEach((c, i) => {
      c.group.visible = i < offsets.length;
      if (i < offsets.length) c.group.position.set(-offsets[i][0], 0, offsets[i][1]);
      // Only the first copy casts shadows (the others are far off anyway).
      c.cast.visible = i === 0;
    });
  }

  // light sets the sun, sky light, lamps and fog for w, seen from eye.
  function light(st, w, eye, quality) {
    const { sunLight, hemi, lamps, scene } = st;
    const L = w.light || { day: 1, dusk: 0, sunCol: [0.62, 0.6, 0.55], ambient: [0.55, 0.58, 0.64], lamps: 0 };
    const s = w.sun || [-0.5, 0.55, -0.62];
    const len = Math.hypot(s[0], s[1], s[2]) || 1;
    const sun = new THREE.Vector3(-s[0] / len, s[1] / len, s[2] / len);
    U.uSunDir.value.copy(sun);
    sunLight.color.copy(linRgb(L.sunCol));
    sunLight.intensity = Math.PI * (sun.y > -0.05 ? 1 : 0);
    const centre = new THREE.Vector3(-eye[0], 0, eye[2]);
    sunLight.target.position.copy(centre);
    sunLight.position.copy(centre).addScaledVector(sun, 80);
    const size = quality.shadows || 0;
    sunLight.castShadow = size > 0;
    if (size && sunLight.shadow.mapSize.x !== size) {
      sunLight.shadow.mapSize.set(size, size);
      if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
    }
    hemi.color.copy(linRgb(L.ambient));
    hemi.groundColor.copy(linRgb(L.ambient.map((c) => c * 0.62)));
    hemi.intensity = Math.PI;
    // The nearest lamps light the street as it gets dark.
    const near = (w.anim.lamps || []).slice()
      .sort((a, b) => Math.hypot(a[0] - eye[0], a[2] - eye[2]) - Math.hypot(b[0] - eye[0], b[2] - eye[2]))
      .slice(0, LAMPS);
    lamps.forEach((l, i) => {
      const p = near[i];
      l.intensity = p && L.lamps > 0.02 ? 16 * L.lamps : 0;
      if (p) l.position.set(-p[0], p[1] - 0.2, p[2]);
    });
    scene.fog.color.setRGB(lin(w.fog.rgb[0] / 255), lin(w.fog.rgb[1] / 255), lin(w.fog.rgb[2] / 255));
    scene.fog.near = w.fog.near;
    scene.fog.far = w.fog.far;
    U.uNight.value = 1 - L.day;
    const wx = (w.weather && w.weather.kind) || "clear";
    U.uWet.value = wx === "rain" ? 1 : wx === "mist" ? 0.35 : 0;
    U.uRain.value = wx === "rain" ? 1 : 0;
    U.uSnow.value = wx === "snow" ? 1 : 0;
    const top = colour(w.sky.top), bottom = colour(w.sky.bottom);
    U.uSkyTop.value.setRGB(lin(top[0]), lin(top[1]), lin(top[2]));
    U.uSkyBottom.value.setRGB(lin(bottom[0]), lin(bottom[1]), lin(bottom[2]));
  }

  // environment makes the sky's light for a new world (the sky barely
  // changes while you stand in one).
  function environment(st, w, opts) {
    if (st.envFor === w) return;
    st.envFor = w;
    setSky(st.sky.material, w, { ...opts, skyGrid: false, skyWeird: false });
    st.skyEnv.position.set(0, 0, 0);
    const rt = pmrem.fromScene(st.skyScene, 0, 0.1, 1000);
    if (st.envRT) st.envRT.dispose();
    st.envRT = rt;
    st.scene.environment = rt.texture;
  }

  // setUniforms sets what the world's materials read for a world drawn with
  // opts, seen from cam.
  function setUniforms(cam, opts) {
    U.uTime.value = opts.time || 0;
    U.uWireFar.value = opts.wireFar || 0;
    U.uFlatFar.value = opts.flatFar || 0;
    const W = opts.warpParams;
    U.uWarp.value.set(W ? W.curve : 0, W ? W.twist : 0, W ? W.stretch : 0, W ? W.bend : 0);
    U.uBreath.value = W ? W.breath : 0;
    U.uWarpEye.value.fromArray(cam.pos);
  }

  function resize(w, h) {
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    gtao.setSize(w, h);
    mirrorRT.setSize(Math.max(2, Math.round(w / 2)), Math.max(2, Math.round(h / 2)));
    for (const rt of previewRTs) { rt.setSize(Math.max(2, Math.round(w * PREVIEW_SCALE)), Math.max(2, Math.round(h * PREVIEW_SCALE))); rt.drawnFor = null; }
    U.uViewport.value.set(w, h);
  }

  // reflect draws the world mirrored in the water at waterY into mirrorRT:
  // the world turned upside down about the water, and its lights with it,
  // keeping only what was above the water.
  function reflect(waterY) {
    const { root, sunLight, lamps, hemi, sky, scene } = main;
    const flip = (o) => { o.position.y = 2 * waterY - o.position.y; };
    root.scale.y = -1;
    root.position.y = 2 * waterY;
    actorGroup.scale.y = -1;
    actorGroup.position.y = 2 * waterY;
    const lights = [sunLight, sunLight.target, ...lamps];
    lights.forEach(flip);
    hemi.position.y = -hemi.position.y;
    below[0].constant = waterY;
    renderer.clippingPlanes = below;
    sky.material.uniforms.uMirror.value = 1;
    U.uClipOn.value = 1; // the clipping plane keeps what was above; the shader drops the water
    U.uHasReflect.value = 0;
    U.uReflect.value = null; // never sample the picture being drawn
    renderer.setRenderTarget(mirrorRT);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    sky.material.uniforms.uMirror.value = 0;
    U.uClipOn.value = 0;
    renderer.clippingPlanes = [];
    lights.forEach(flip);
    hemi.position.y = -hemi.position.y;
    root.scale.y = 1;
    root.position.y = 0;
    actorGroup.scale.y = 1;
    actorGroup.position.y = 0;
  }

  // ── Through the rifts ──────────────────────────────────────────────────────

  // Each rift worth showing (opts.previews: the nearest few ahead of you)
  // has the reality it leads to drawn from where you stand into a picture,
  // and its opening shows that picture, lined up with the screen, as a
  // window onto it. Through a rift you come out where you went in, so it is
  // just what you would see there.
  const PREVIEW_SCALE = phone ? 0.4 : 0.6;
  const previewRTs = [0, 1].map(() => new THREE.WebGLRenderTarget(2, 2, hdr ? { type: THREE.HalfFloatType } : {}));
  const previewCamera = new THREE.PerspectiveCamera(60, 1, NEAR, FAR);
  const stages = new Map(); // preview world → its stage
  const windows = new Map(); // portal → its window mesh
  const windowGroup = new THREE.Group();
  main.scene.add(windowGroup);

  // The people out walking (opts.actors): each a figure whose arms and
  // legs turn at the hips and shoulders, made once and kept while they're
  // about.
  const actorGroup = new THREE.Group();
  main.scene.add(actorGroup);
  const actors = new Map(); // actor's key → { group, limbs, geoms }
  const asPolys = (list) => list.map((q) => ({ pts: q.pts, rgb: q.rgb, mat: q.mat }));
  function figureFor(a) {
    let f = actors.get(a.key);
    if (f) return f;
    const p = person(a.look, a.scale || 1);
    const group = new THREE.Group(), geoms = [];
    const mesh = (polys) => {
      const g = geometry(asPolys(polys), 0);
      geoms.push(g);
      const m = new THREE.Mesh(g, solidMat);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    group.add(mesh(p.body));
    const limbs = {};
    for (const k of ["legL", "legR", "armL", "armR"]) {
      const pivot = new THREE.Group();
      const [x, y, z] = p.pivots[k];
      pivot.position.set(-x, y, z);
      pivot.add(mesh(p[k]));
      group.add(pivot);
      limbs[k] = pivot;
    }
    f = { group, limbs, geoms };
    actors.set(a.key, f);
    actorGroup.add(group);
    return f;
  }
  function placeActors(list) {
    const seen = new Set();
    for (const a of list || []) {
      const f = figureFor(a);
      seen.add(a.key);
      f.group.position.set(-a.x, a.y, a.z);
      f.group.rotation.y = -a.yaw;
      const sw = a.swing || 0;
      f.limbs.legL.rotation.x = sw;
      f.limbs.legR.rotation.x = -sw;
      f.limbs.armL.rotation.x = -sw * 0.8;
      f.limbs.armR.rotation.x = sw * 0.8;
    }
    for (const [key, f] of actors) {
      if (seen.has(key)) continue;
      actorGroup.remove(f.group);
      for (const g of f.geoms) g.dispose();
      actors.delete(key);
    }
  }
  let frame = 0, windowsFor = null;

  // stageFor is the stage for a preview world, made once; the oldest are let
  // go beyond a few.
  function stageFor(w) {
    let st = stages.get(w);
    if (st) { stages.delete(w); stages.set(w, st); return st; }
    st = makeStage();
    stages.set(w, st);
    while (stages.size > 3) {
      const [oldW, old] = stages.entries().next().value;
      old.release();
      stages.delete(oldW);
    }
    return st;
  }

  // windowFor is the mesh that fills a rift's opening with its picture: its
  // surface polygon, fanned from the middle (so the rim can shimmer).
  function windowFor(w, portal) {
    if (windowsFor !== w) {
      for (const m of windows.values()) { m.geometry.dispose(); m.material.dispose(); }
      placeActors([]);
      windows.clear();
      windowGroup.clear();
      windowsFor = w;
    }
    let m = windows.get(portal);
    if (m) return m;
    const poly = w.polys.find((p) => p.tag === portal.tag && p.surface);
    if (!poly) return null;
    const n = poly.pts.length;
    const c = poly.pts.reduce((a, q) => [a[0] + q[0] / n, a[1] + q[1] / n, a[2] + q[2] / n], [0, 0, 0]);
    const pos = [], rim = [];
    for (let i = 0; i < n; i++) {
      const a = poly.pts[i], b = poly.pts[(i + 1) % n];
      pos.push(-c[0], c[1], c[2], -a[0], a[1], a[2], -b[0], b[1], b[2]);
      rim.push(0, 1, 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aRim", new THREE.Float32BufferAttribute(rim, 1));
    m = new THREE.Mesh(g, windowMaterial(U, portal.rgb));
    m.renderOrder = 2;
    m.frustumCulled = !w.warped;
    windows.set(portal, m);
    windowGroup.add(m);
    return m;
  }

  // drawPreviews draws each preview into its picture (the nearest every
  // frame on a computer; on a phone, every third), and shows them.
  function drawPreviews(w, cam, opts) {
    const list = (opts.previews || []).slice(0, previewRTs.length);
    for (const m of windows.values()) m.visible = false;
    frame++;
    list.forEach((pv, i) => {
      const win = windowFor(w, pv.portal);
      if (!win) return;
      const rt = previewRTs[i];
      const due = rt.drawnFor !== pv.world || frame % (phone ? 3 : i + 1) === 0;
      if (due) {
        const st = stageFor(pv.world);
        const o = { ...pv.opts, time: opts.time, quality: { shadows: 0, reflections: false } };
        prepare(st, pv.world, [[0, 0]]);
        light(st, pv.world, cam.pos, o.quality);
        environment(st, pv.world, o);
        setSky(st.sky.material, pv.world, o);
        setUniforms(cam, o);
        U.uHasReflect.value = 0;
        U.uReflect.value = null;
        // Only what lies beyond the rift: nothing between you and it.
        previewCamera.copy(camera);
        previewCamera.near = Math.max(NEAR, Math.hypot(pv.portal.x - cam.pos[0], pv.portal.z - cam.pos[2]) - 0.6);
        previewCamera.updateProjectionMatrix();
        st.sky.position.copy(camera.position);
        renderer.setRenderTarget(rt);
        renderer.render(st.scene, previewCamera);
        renderer.setRenderTarget(null);
        rt.drawnFor = pv.world;
      }
      win.material.uniforms.uPreview.value = rt.texture;
      win.visible = true;
    });
  }

  return {
    canvas,
    kind: "three",
    // draw renders w from cam (engine.camera) at time t, as gl.js does.
    draw(w, cam, opts = {}) {
      if (renderer.getContext().isContextLost()) return false;
      const quality = opts.quality || { shadows: 2048, reflections: true, bloom: true, ao: true };
      const offsets = opts.offsets || [[0, 0]];
      resize(canvas.width, canvas.height);
      aim(camera, cam);
      // The realities through the rifts first, into their pictures.
      drawPreviews(w, cam, opts);

      prepare(main, w, offsets);
      placeActors(opts.actors);
      main.sky.position.copy(camera.position);
      light(main, w, cam.pos, quality);
      environment(main, w, opts);
      setSky(main.sky.material, w, opts);
      setUniforms(cam, opts);

      // Water mirrors what stands over it (and the rifts' swirl, not their windows).
      // Water mirrors; in the rain, so do the puddles (a mirror just over
      // the ground where you stand, so the ground itself drops out of it).
      let waterY = quality.reflections ? w.waterY : null;
      if (quality.reflections && (waterY === null || waterY === undefined) && w.weather && w.weather.kind === "rain" && !w.indoor && w.heightAt) {
        waterY = w.heightAt(cam.pos[0], cam.pos[2]) + 0.01;
      }
      const reflecting = waterY !== undefined && waterY !== null;
      windowGroup.visible = false;
      if (reflecting) reflect(waterY);
      windowGroup.visible = true;
      U.uHasReflect.value = reflecting ? 1 : 0;
      U.uReflect.value = reflecting ? mirrorRT.texture : null;

      // Soft shadows in corners, where the place keeps its shape (bent
      // space would leave them behind) and the device can afford them.
      gtao.enabled = !!quality.ao && !opts.warpParams && offsets.length === 1;
      bloom.enabled = quality.bloom !== false;
      composer.render();
      if (shaderError) throw new Error("three.js shader: " + shaderError);
      return true;
    },
    dispose() {
      main.release();
      for (const st of stages.values()) st.release();
      for (const m of windows.values()) { m.geometry.dispose(); m.material.dispose(); }
      placeActors([]);
      if (textures) { textures.detail.dispose(); textures.surface.dispose(); }
      pmrem.dispose();
      composer.dispose();
      mirrorRT.dispose();
      for (const rt of previewRTs) rt.dispose();
      renderer.dispose();
    },
  };
}
