// Rishab Food prototype: the 3D kitchen.
// Four procedurally modelled "fires" (clay tandoor, wok, shawarma spit, sealed dum handi) with real-time
// flames, smoke, sparks and steam. Everything is driven by the scroll state from main.js, so it plays both ways.
//
// Realism: every surface gets baked PBR maps (colour, AO/roughness/metalness, normal) from seeded noise,
// the models are displaced so nothing is machine-perfect, fire and smoke are noise-eroded sprites, and
// the frame goes through soft shadows, filmic tone mapping, bloom and a light film finish (grain, vignette).

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rand = (a, b) => a + Math.random() * (b - a);
const fract = (x) => x - Math.floor(x);
const mod = (a, n) => ((a % n) + n) % n;
const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ noise */

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const LAT = new Float32Array(256 * 256);
{ const r = mulberry32(11); for (let i = 0; i < LAT.length; i++) LAT[i] = r(); }
const fade = (t) => t * t * (3 - 2 * t);

// Tileable 2D value noise: periodic in px, py lattice cells.
function vnoise(x, y, px, py) {
  const xi = Math.floor(x), yi = Math.floor(y), u = fade(x - xi), v = fade(y - yi);
  const x0 = (xi % px) & 255, x1 = ((xi + 1) % px) & 255; // x, y are never negative here
  const y0 = ((yi % py) & 255) << 8, y1 = (((yi + 1) % py) & 255) << 8;
  const a = LAT[y0 + x0], b = LAT[y0 + x1], c = LAT[y1 + x0], d = LAT[y1 + x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// fbm over the unit square; fx, fy are whole numbers of cells, so the result tiles.
function fbm(u, v, fx, fy, oct = 4) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) { s += a * vnoise(u * fx + o * 31.7, v * fy + o * 17.3, fx, fy); n += a; a *= 0.5; fx *= 2; fy *= 2; }
  return s / n;
}
function ridged(u, v, fx, fy, oct = 3) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) {
    const r = 1 - Math.abs(vnoise(u * fx + o * 13.1, v * fy + o * 7.7, fx, fy) * 2 - 1);
    s += a * r * r; n += a; a *= 0.5; fx *= 2; fy *= 2;
  }
  return s / n;
}
// Tileable cellular noise: distance to the nearest feature point (hammer dimples).
function worley(nx, ny, seed) {
  const r = mulberry32(seed), P = new Float32Array(nx * ny * 2);
  for (let i = 0; i < P.length; i++) P[i] = 0.15 + 0.7 * r();
  return (u, v) => {
    const x = u * nx, y = v * ny, xi = Math.floor(x), yi = Math.floor(y);
    let d1 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const k = (mod(yi + j, ny) * nx + mod(xi + i, nx)) * 2;
      const dx = xi + i + P[k] - x, dy = yi + j + P[k + 1] - y, d = dx * dx + dy * dy;
      if (d < d1) d1 = d;
    }
    return Math.sqrt(d1);
  };
}

// 3D value noise, for displacing geometry (same position = same offset, so seams stay closed).
function hash3(x, y, z) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  return lerp(
    lerp(lerp(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), lerp(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    lerp(lerp(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), lerp(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v), w);
}
function fbm3(x, y, z, oct = 3) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) { s += a * noise3(x, y, z); n += a; a *= 0.5; x *= 2.03; y *= 2.03; z *= 2.03; }
  return s / n;
}

/* ------------------------------------------------------------------ baked PBR maps */

const C = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const b8 = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0);

function dataTex(data, size, srgb) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// fn(u, v, o) paints one texel: o.set/mix/mul the sRGB colour, and o.h (height), o.ao, o.rough, o.metal, o.emit().
// Returns { map, orm (R = AO, G = roughness, B = metalness), normal, emissive? }.
function bake(size, fn, { normal = 4, emissive = false } = {}) {
  const N = size * size;
  const col = new Uint8Array(N * 4), orm = new Uint8Array(N * 4), nor = new Uint8Array(N * 4);
  const emi = emissive ? new Uint8Array(N * 4) : null;
  const H = new Float32Array(N);
  const o = {
    r: 0, g: 0, b: 0, h: 0, ao: 1, rough: 1, metal: 0, er: 0, eg: 0, eb: 0,
    set(c) { this.r = c[0]; this.g = c[1]; this.b = c[2]; return this; },
    mix(c, t) { this.r += (c[0] - this.r) * t; this.g += (c[1] - this.g) * t; this.b += (c[2] - this.b) * t; return this; },
    mul(k) { this.r *= k; this.g *= k; this.b *= k; return this; },
    emit(c, k) { this.er = c[0] * k; this.eg = c[1] * k; this.eb = c[2] * k; return this; },
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, j = i * 4;
    o.h = 0; o.ao = 1; o.rough = 1; o.metal = 0; o.er = o.eg = o.eb = 0;
    fn((x + 0.5) / size, (y + 0.5) / size, o);
    col[j] = b8(o.r); col[j + 1] = b8(o.g); col[j + 2] = b8(o.b); col[j + 3] = 255;
    orm[j] = b8(o.ao); orm[j + 1] = b8(o.rough); orm[j + 2] = b8(o.metal); orm[j + 3] = 255;
    if (emi) { emi[j] = b8(o.er); emi[j + 1] = b8(o.eg); emi[j + 2] = b8(o.eb); emi[j + 3] = 255; }
    H[i] = o.h;
  }
  const s = normal * size / 512; // same tilt whatever the bake size
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const j = (y * size + x) * 4;
    const nx = -(H[y * size + ((x + 1) % size)] - H[y * size + ((x - 1 + size) % size)]) * s;
    const ny = -(H[((y + 1) % size) * size + x] - H[((y - 1 + size) % size) * size + x]) * s;
    const l = Math.hypot(nx, ny, 1);
    nor[j] = b8((nx / l) * 0.5 + 0.5); nor[j + 1] = b8((ny / l) * 0.5 + 0.5); nor[j + 2] = b8(0.5 / l + 0.5); nor[j + 3] = 255;
  }
  return {
    map: dataTex(col, size, true), orm: dataTex(orm, size, false), normal: dataTex(nor, size, false),
    emissive: emi ? dataTex(emi, size, true) : null,
  };
}

// Each map is baked the first time something asks for it, so the oven can appear before the other fires exist.
function bakeKit(S) {
  const half = S / 2;
  const kit = {};
  const lazy = (name, size, fn, opts) => {
    let v;
    Object.defineProperty(kit, name, { get: () => (v ??= bake(size, fn, opts)), enumerable: true });
  };

  // grey fbm for the fire and smoke sprites
  {
    const n = 128, d = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = b8(clamp((fbm(x / n, y / n, 4, 4, 5) - 0.5) * 2.2 + 0.5)), j = (y * n + x) * 4;
      d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255;
    }
    kit.noise = dataTex(d, n, false);
  }

  // weathered tandoor clay: pores, fine cracks, hand-built coils, soot rising from the mouth
  const CLAY_A = C(0x8f6247), CLAY_B = C(0x6c4532), DUST = C(0xb49580), SOOT = C(0x1d1613);
  lazy('clay', S, (u, v, o) => {
    const big = fbm(u, v, 3, 2, 4), mid = fbm(u, v, 12, 6, 4), fine = fbm(u, v, 64, 32, 2);
    const crack = Math.pow(ridged(u, v, 5, 3, 3), 9);
    const coil = Math.sin((v * 30 + big * 2.5) * TAU);
    const drip = smooth(0.58, 0.72, fbm(u, v * 0.25, 20, 1, 2)) * smooth(0.35, 0.85, v);
    const soot = clamp(smooth(0.74, 0.98, v + (mid - 0.5) * 0.3) + drip * 0.55);
    o.set(CLAY_A).mix(CLAY_B, smooth(0.35, 0.65, big)).mix(DUST, smooth(0.55, 0.78, mid) * 0.45);
    o.mul(0.82 + fine * 0.34).mix(SOOT, soot * 0.88).mul(1 - crack * 0.55);
    o.h = big * 0.3 + mid * 0.35 + fine * 0.18 - crack * 0.9 + coil * 0.02;
    o.rough = 0.93 - soot * 0.12;
    o.ao = 1 - crack * 0.7;
  }, { normal: 5 });

  // inside the oven: charred wall with patches still glowing near the coals (v = 0 is the bottom)
  const EMBER = C(0xff5a14), GOLD = C(0xffb04a);
  lazy('inner', half, (u, v, o) => {
    const n = fbm(u, v, 6, 4, 4), m = fbm(u, v, 24, 14, 3);
    o.set(C(0x1a110c)).mul(0.6 + m * 0.8);
    const heat = Math.pow(1 - v, 1.6) * (0.35 + 1.3 * smooth(0.42, 0.72, n));
    o.emit(heat > 0.5 ? [lerp(EMBER[0], GOLD[0], heat - 0.5), lerp(EMBER[1], GOLD[1], heat - 0.5), lerp(EMBER[2], GOLD[2], heat - 0.5)] : EMBER, clamp(heat));
    o.h = n * 0.5 + m * 0.5; o.rough = 1;
  }, { emissive: true });

  // lump charcoal: grey ash skin, glowing cracks
  lazy('coal', half, (u, v, o) => {
    const crack = Math.pow(ridged(u, v, 8, 6, 3), 5), ash = smooth(0.48, 0.72, fbm(u, v, 10, 8, 3));
    o.set(C(0x1b1918)).mix(C(0x6d6863), ash * 0.75).mul(0.8 + fbm(u, v, 48, 48, 2) * 0.4);
    const e = crack * (1 - ash * 0.8);
    o.emit(e > 0.5 ? GOLD : EMBER, e);
    o.h = fbm(u, v, 16, 12, 3) - crack * 0.8; o.rough = 0.95;
  }, { emissive: true, normal: 6 });

  // tandoori chicken: red masala, black char at the edges, oily shine
  lazy('tikka', half, (u, v, o) => {
    const n = fbm(u, v, 4, 4, 4), m = fbm(u, v, 16, 16, 3), char = smooth(0.56, 0.74, m);
    o.set(C(0x8e2f15)).mix(C(0xb4592a), smooth(0.3, 0.7, n)).mix(C(0xc98a3c), smooth(0.68, 0.8, fbm(u, v, 32, 32, 2)) * 0.35);
    o.mix(C(0x2a0f07), char * 0.9);
    o.h = m * 0.6 + fbm(u, v, 48, 48, 2) * 0.5 + char * 0.3;
    o.rough = 0.42 + char * 0.38 + (1 - n) * 0.1;
  }, { normal: 6 });

  // seasoned carbon-steel wok: spun rings, brown patina, blue heat tint
  lazy('wok', S, (u, v, o) => {
    const patina = smooth(0.45, 0.7, fbm(u, v, 4, 3, 4)), f = fbm(u, v, 8, 24, 3);
    const tint = Math.exp(-Math.pow((v - 0.58) / 0.1, 2)) * smooth(0.4, 0.6, fbm(u, v, 3, 2, 2));
    o.set(C(0x262321)).mix(C(0x3e2b1d), patina * 0.75).mix(C(0x2a3040), tint * 0.6).mul(0.85 + f * 0.3);
    o.h = Math.sin((v * 190 + f * 3) * TAU) * 0.05 + f * 0.25;
    o.rough = 0.3 + patina * 0.28 + f * 0.1;
    o.metal = 1 - patina * 0.45;
  }, { normal: 3 });

  // marinated chicken stacked on the spit: slice edges, browned and crisped outside, glistening fat
  lazy('doner', S, (u, v, o) => {
    const roast = fbm(u, v, 8, 6, 4), crisp = Math.pow(ridged(u, v, 12, 20, 3), 6);
    const char = smooth(0.6, 0.78, fbm(u, v, 12, 10, 3));
    const slice = fract(v * 30 + fbm(u, v, 4, 6, 3) * 6), seam = smooth(0.86, 1, slice) * smooth(0.4, 0.6, fbm(u, v, 10, 6, 2));
    const shaved = smooth(0.68, 0.82, fbm(u, v, 3, 6, 3));
    o.set(C(0x7a4020)).mix(C(0xb27a3e), smooth(0.3, 0.7, roast)).mix(C(0xdcae72), shaved * 0.55);
    o.mix(C(0x2c1209), clamp(char * 0.8 + seam * 0.3 + crisp * 0.12));
    o.h = roast * 0.5 + crisp * 0.25 - seam * 0.25 - shaved * 0.2 + fbm(u, v, 32, 32, 2) * 0.2;
    o.rough = clamp(0.58 - smooth(0.55, 0.75, roast) * 0.28 + char * 0.25);
  }, { normal: 6 });

  // infrared ceramic burner tiles: perforated, each glowing a little differently
  lazy('heater', S, (u, v, o) => {
    const tu = u * 3, tv = v * 4, fu = fract(tu), fv = fract(tv);
    const tile = LAT[((Math.floor(tu) * 7 + Math.floor(tv) * 3) & 255) + 4096];
    if (fu < 0.035 || fu > 0.965 || fv < 0.03 || fv > 0.97) {
      o.set(C(0x3a3633)); o.rough = 0.45; o.metal = 1; o.h = 0.6; return;
    }
    const du = fract(fu * 13) - 0.5, dv = fract(fv * 13) - 0.5, dot = smooth(0.42, 0.18, Math.hypot(du, dv));
    const e = clamp((0.45 + 0.55 * dot) * (0.7 + tile * 0.35) * (0.7 + 0.6 * fbm(u, v, 8, 8, 3)));
    o.set(C(0x2a211c)).mul(0.7 + dot * 0.5);
    o.emit(e > 0.6 ? GOLD : EMBER, e);
    o.h = dot * 0.3; o.rough = 0.9;
  }, { emissive: true, normal: 3 });

  // brushed stainless with kitchen grime
  lazy('steel', half, (u, v, o) => {
    const streak = fbm(u, v, 96, 2, 2), grime = smooth(0.58, 0.8, fbm(u, v, 4, 4, 3));
    o.set(C(0xaaa6a0)).mul(0.88 + streak * 0.18).mix(C(0x4a4038), grime * 0.55);
    o.h = streak * 0.25; o.rough = 0.26 + streak * 0.12 + grime * 0.32; o.metal = 1 - grime * 0.3;
  }, { normal: 2 });

  // hammered copper with tarnish (soot is added per vertex on the pot)
  const dimple = worley(30, 12, 5);
  lazy('copper', S, (u, v, o) => {
    const d = smooth(0, 0.6, dimple(u, v)), big = fbm(u, v, 4, 2, 4), fine = fbm(u, v, 64, 32, 2);
    const tarnish = smooth(0.5, 0.72, fbm(u, v, 6, 3, 4));
    o.set(C(0xc37a47)).mix(C(0x9a5230), smooth(0.3, 0.7, big)).mul(0.9 + d * 0.18).mix(C(0x4a291a), tarnish * 0.7);
    o.h = d * 0.7 + fine * 0.08; o.rough = 0.24 + tarnish * 0.3 + fine * 0.08; o.metal = 1;
  }, { normal: 5 });

  // atta dough seal, browned where the heat reaches it
  lazy('dough', half, (u, v, o) => {
    const n = fbm(u, v, 8, 4, 4), brown = smooth(0.55, 0.8, fbm(u, v, 16, 6, 3));
    o.set(C(0xdcc395)).mix(C(0xc4a067), smooth(0.3, 0.7, n)).mix(C(0x8a5a2c), brown * 0.6).mul(0.9 + fbm(u, v, 64, 32, 2) * 0.2);
    o.h = n + fbm(u, v, 48, 24, 2) * 0.5; o.rough = 0.9;
  }, { normal: 5 });

  // worn kota-stone floor
  lazy('stone', S, (u, v, o) => {
    const n = fbm(u, v, 4, 4, 5), m = fbm(u, v, 16, 16, 3), f = fbm(u, v, 64, 64, 2);
    o.set(C(0x2c2825)).mix(C(0x3b3632), smooth(0.35, 0.65, n)).mul(0.85 + f * 0.3).mix(C(0x161311), smooth(0.56, 0.76, m) * 0.5);
    o.h = n * 0.3 + f * 0.4; o.rough = clamp(0.66 + m * 0.2 - smooth(0.5, 0.7, n) * 0.3);
  }, { normal: 2 });

  // wood for the wok handle (grain runs along the handle)
  lazy('wood', 64, (u, v, o) => {
    const g = fbm(u, v, 24, 2, 3);
    o.set(C(0x4a2c18)).mix(C(0x6e4426), smooth(0.35, 0.65, g)).mul(0.85 + fbm(u, v, 8, 8, 2) * 0.3);
    o.h = g * 0.5; o.rough = 0.55;
  }, { normal: 3 });

  return kit;
}

function pbr(maps, extra = {}, repeat) {
  if (repeat) [maps.map, maps.orm, maps.normal, maps.emissive].forEach((t) => t && t.repeat.set(repeat[0], repeat[1]));
  return new THREE.MeshStandardMaterial({
    map: maps.map, aoMap: maps.orm, roughnessMap: maps.orm, metalnessMap: maps.orm, normalMap: maps.normal,
    roughness: 1, metalness: 0, ...extra,
  });
}

function glowGradient(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ geometry helpers */

// Average normals of vertices that share a position, so displaced seams and poles shade smoothly.
function weldNormals(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, map = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    let a = map.get(k);
    if (!a) map.set(k, (a = [0, 0, 0, []]));
    a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); a[3].push(i);
  }
  for (const [x, y, z, idx] of map.values()) {
    const l = Math.hypot(x, y, z) || 1;
    for (const i of idx) n.setXYZ(i, x / l, y / l, z / l);
  }
}

// Push vertices in and out with 3D noise: along the normal, or away from the origin (radial) for lumps.
function displace(geo, amp, freq, { radial = false, oct = 3, seed = 0 } = {}) {
  const p = geo.attributes.position, n = geo.attributes.normal, d3 = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = (fbm3(x * freq + seed * 17.3, y * freq, z * freq, oct) - 0.5) * 2 * amp;
    if (radial) d3.set(x, y, z).normalize(); else d3.set(n.getX(i), n.getY(i), n.getZ(i));
    p.setXYZ(i, x + d3.x * d, y + d3.y * d, z + d3.z * d);
  }
  geo.computeVertexNormals();
  weldNormals(geo);
  return geo;
}

// A lathe through a smooth curve, sampled evenly so the texture is not stretched.
function smoothLathe(pts, samples, segs) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  return new THREE.LatheGeometry(curve.getSpacedPoints(samples).map((p) => new THREE.Vector2(Math.max(0.001, p.x), p.y)), segs);
}

function lump(r, detail, amp, freq, seed) {
  return displace(new THREE.IcosahedronGeometry(r, detail), amp, freq, { radial: true, seed });
}

/* ------------------------------------------------------------------ particles */

const particleVert = /* glsl */`
  uniform float uScale;
  uniform float uGrow;
  uniform vec2 uNear;
  attribute float aLife;
  attribute float aSize;
  attribute float aSeed;
  varying float vLife;
  varying float vSeed;
  varying float vNear;
  void main() {
    vLife = aLife;
    vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNear = smoothstep(uNear.x, uNear.y, -mv.z); // fade out puffs that drift into the lens
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale * mix(1.0, uGrow, aLife) / -mv.z;
  }`;
// A soft sprite eroded by noise as it ages: young puffs are full and hot, old ones break into wisps.
const particleFrag = /* glsl */`
  uniform vec3 uHot; uniform vec3 uMid; uniform vec3 uCool;
  uniform float uOpacity; uniform float uGain; uniform float uWidth; uniform float uErode; uniform float uNoise;
  uniform sampler2D tNoise;
  varying float vLife;
  varying float vSeed;
  varying float vNear;
  void main() {
    if (vLife >= 1.0 || vNear <= 0.0) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(vec2(uv.x * uWidth, uv.y));
    float shape = 1.0 - smoothstep(0.0, 0.5, d);
    if (shape <= 0.0) discard;
    float a = vSeed * 6.2831;
    vec2 r = mat2(cos(a), sin(a), -sin(a), cos(a)) * uv;
    float n = texture2D(tNoise, r * 0.6 + vec2(vSeed * 7.13, vSeed * 3.71 + vLife * 0.45)).r;
    float m = shape * mix(1.0, n * 1.9, uNoise);
    float th = uErode * vLife;
    float alpha = smoothstep(th, th + 0.32, m);
    float heat = clamp(m * (1.0 - vLife) * 1.6, 0.0, 1.0);
    vec3 c = heat > 0.5 ? mix(uMid, uHot, heat * 2.0 - 1.0) : mix(uCool, uMid, heat * 2.0);
    float fade = smoothstep(0.0, 0.1, vLife) * (1.0 - smoothstep(0.6, 1.0, vLife));
    gl_FragColor = vec4(c * uGain, alpha * fade * uOpacity * vNear);
  }`;

class Emitter {
  static noise = null;
  constructor({ count, size = [10, 20], life = [0.6, 1.2], hot, mid, cool, gain = 1.6, opacity = 1,
    additive = true, spawn, gravity = 0.6, drag = 0.4, turbulence = 0.6, grow = 2.4, width = 1, erode = 0, noise = 0,
    near = additive ? [0.8, 2.6] : [3, 5.5] }) {
    this.n = count;
    this.cfg = { size, life, spawn, gravity, drag, turbulence };
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.lifeA = new Float32Array(count).fill(1);
    this.span = new Float32Array(count).fill(1);
    this.sizeA = new Float32Array(count);
    this.seedA = new Float32Array(count);
    this.cursor = 0; this.acc = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.lifeA, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeA, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seedA, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: particleVert,
      fragmentShader: particleFrag,
      uniforms: {
        uScale: { value: 300 }, uGrow: { value: grow }, uNear: { value: new THREE.Vector2(near[0], near[1]) },
        uHot: { value: new THREE.Color(hot) }, uMid: { value: new THREE.Color(mid) }, uCool: { value: new THREE.Color(cool) },
        uOpacity: { value: opacity }, uGain: { value: gain },
        uWidth: { value: width }, uErode: { value: erode }, uNoise: { value: noise }, tNoise: { value: Emitter.noise },
      },
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 1 : 2; // smoke draws over the flames it rises from
    this._p = new THREE.Vector3(); this._v = new THREE.Vector3();
  }
  update(dt, rate, t) {
    const { cfg } = this;
    this.acc += rate * dt;
    while (this.acc >= 1) {
      this.acc -= 1;
      const i = this.cursor; this.cursor = (this.cursor + 1) % this.n;
      cfg.spawn(this._p, this._v, t);
      this.pos.set([this._p.x, this._p.y, this._p.z], i * 3);
      this.vel.set([this._v.x, this._v.y, this._v.z], i * 3);
      this.lifeA[i] = 0;
      this.span[i] = rand(cfg.life[0], cfg.life[1]);
      this.sizeA[i] = rand(cfg.size[0], cfg.size[1]);
      this.seedA[i] = Math.random();
    }
    const damp = Math.exp(-cfg.drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.lifeA[i] >= 1) continue;
      const k = i * 3;
      this.lifeA[i] = Math.min(1, this.lifeA[i] + dt / this.span[i]);
      const y = this.pos[k + 1];
      this.vel[k] = this.vel[k] * damp + Math.sin(t * 2.3 + y * 3.1 + i) * cfg.turbulence * dt;
      this.vel[k + 2] = this.vel[k + 2] * damp + Math.cos(t * 1.9 + y * 2.7 + i * 1.3) * cfg.turbulence * dt;
      this.vel[k + 1] = this.vel[k + 1] * damp + cfg.gravity * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.aLife.needsUpdate = a.aSize.needsUpdate = a.aSeed.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ shared pieces */

function contactShadow(radius, opacity = 0.7) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: glowGradient([[0, `rgba(0,0,0,${opacity})`], [0.5, 'rgba(0,0,0,.3)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = -1.396;
  m.renderOrder = 0.5;
  m.userData.flat = true;
  return m;
}

// A pool of stone floor under each fire, fading into the dark at its edge.
function groundDisc(kit, radius) {
  const mat = pbr(kit.stone, {
    color: 0xb0a89e, transparent: true, depthWrite: false,
    alphaMap: kit.discAlpha, normalScale: new THREE.Vector2(0.6, 0.6),
  });
  const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 72), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = -1.4;
  m.receiveShadow = true;
  m.userData.flat = true;
  return m;
}

function coalBed(kit, n, rMin, rMax, y, coalMat) {
  const mesh = new THREE.InstancedMesh(lump(0.1, 1, 0.035, 9, 3), coalMat, n);
  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, r = lerp(rMin, rMax, Math.sqrt(Math.random()));
    e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3); quat.setFromEuler(e);
    const s = rand(0.65, 1.35);
    m4.compose(new THREE.Vector3(Math.cos(a) * r, y + Math.random() * 0.07, Math.sin(a) * r), quat, new THREE.Vector3(s, s * rand(0.6, 0.9), s * rand(0.8, 1.1)));
    mesh.setMatrixAt(i, m4);
    mesh.setColorAt(i, col.setScalar(rand(0.7, 1.15)));
  }
  return mesh;
}

/* ------------------------------------------------------------------ models */

function buildTandoor(q, kit) {
  const g = new THREE.Group();
  const clay = pbr(kit.clay, { normalScale: new THREE.Vector2(0.55, 0.55) }, [2, 1]);

  const outer = new THREE.Mesh(displace(smoothLathe([
    [0.8, -1.2], [0.96, -1.05], [1.08, -0.72], [1.14, -0.26], [1.13, 0.2], [1.05, 0.6],
    [0.92, 0.92], [0.8, 1.1], [0.74, 1.18], [0.72, 1.23], [0.66, 1.26], [0.6, 1.22],
  ], 110, 150), 0.022, 1.4), clay);
  g.add(outer);

  const innerMat = pbr(kit.inner, { emissive: 0xffffff, emissiveMap: kit.inner.emissive, emissiveIntensity: 2, side: THREE.BackSide }, [2, 1]);
  const inner = new THREE.Mesh(smoothLathe([
    [0.001, -0.95], [0.5, -0.95], [0.82, -0.85], [0.98, -0.5], [1.0, -0.1], [0.95, 0.4], [0.82, 0.8], [0.66, 1.08], [0.6, 1.22],
  ], 70, 120), innerMat);
  inner.userData.flat = true;
  g.add(inner);

  // a mud-plastered footing
  const footMat = clay.clone(); footMat.color = new THREE.Color(0x8a7c72);
  const foot = new THREE.Mesh(displace(new THREE.CylinderGeometry(1.24, 1.36, 0.22, 96, 3), 0.025, 2.2), footMat);
  foot.position.y = -1.29; g.add(foot);

  const coalMat = new THREE.MeshStandardMaterial({
    map: kit.coal.map, normalMap: kit.coal.normal, roughness: 0.95,
    emissive: 0xffffff, emissiveMap: kit.coal.emissive, emissiveIntensity: 1.6,
  });
  g.add(coalBed(kit, 36, 0, 0.66, -0.92, coalMat));

  // skewers of tikka standing in the oven
  const steel = pbr(kit.steel, { metalness: 1 });
  const tikka = pbr(kit.tikka, { normalScale: new THREE.Vector2(1.4, 1.4) });
  const chunkGeos = [0, 1, 2].map((s) => lump(0.085, 2, 0.022, 13, s + 5));
  const rodGeo = new THREE.CylinderGeometry(0.011, 0.011, 2.7, 8);
  const ringGeo = new THREE.TorusGeometry(0.055, 0.01, 8, 20);
  for (let i = 0; i < 4; i++) {
    const a = i * (TAU / 4) + 0.5;
    const skewer = new THREE.Group();
    skewer.add(new THREE.Mesh(rodGeo, steel));
    for (let j = 0; j < 5; j++) {
      const chunk = new THREE.Mesh(chunkGeos[(i + j) % 3], tikka);
      chunk.position.set(rand(-0.01, 0.01), 0.14 + j * 0.165, rand(-0.01, 0.01));
      chunk.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      chunk.scale.set(rand(0.9, 1.2), rand(0.85, 1.05), rand(0.85, 1.1));
      skewer.add(chunk);
    }
    const ring = new THREE.Mesh(ringGeo, steel);
    ring.position.y = 1.38; skewer.add(ring);
    skewer.position.set(Math.cos(a) * 0.3, 0.32, Math.sin(a) * 0.3);
    skewer.rotation.set(Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2);
    g.add(skewer);
  }

  g.add(groundDisc(kit, 4.2), contactShadow(2.2));

  const lightIn = new THREE.PointLight(0xff6a1f, 0, 1.9, 1.6); lightIn.position.y = 0.3; g.add(lightIn);
  const lightTop = new THREE.PointLight(0xff8a3a, 0, 7, 1.5); lightTop.position.y = 2.0; g.add(lightTop);

  const flames = new Emitter({
    count: q.flames, size: [50, 100], life: [0.55, 1.05], hot: 0xfff0c8, mid: 0xff7a1a, cool: 0x5a0c02, gain: 1.8, opacity: 0.9,
    gravity: 1.4, drag: 0.6, turbulence: 0.9, width: 1.35, erode: 0.75, noise: 1,
    spawn: (p, v) => { const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.55; p.set(Math.cos(a) * r, -0.85, Math.sin(a) * r); v.set(-p.x * 0.3, rand(0.8, 1.6), -p.z * 0.3); },
  });
  const smoke = new Emitter({
    count: q.smoke, size: [80, 150], life: [2.6, 4.4], hot: 0x9a6c4c, mid: 0x4c423c, cool: 0x2c2826, gain: 1, opacity: 0.13,
    additive: false, gravity: 0.22, drag: 0.6, turbulence: 0.5, grow: 3.4, erode: 0.4, noise: 1,
    spawn: (p, v) => { const a = Math.random() * TAU, r = Math.random() * 0.42; p.set(Math.cos(a) * r, 1.2, Math.sin(a) * r); v.set(rand(-0.05, 0.05), rand(0.35, 0.65), rand(-0.05, 0.05)); },
  });
  const sparks = new Emitter({
    count: q.sparks, size: [2, 4.5], life: [1.2, 2.6], hot: 0xffffff, mid: 0xffb347, cool: 0xff3a00, gain: 2.2, grow: 1,
    gravity: -0.15, drag: 0.25, turbulence: 1.6,
    spawn: (p, v) => { const a = Math.random() * TAU, r = Math.random() * 0.5; p.set(Math.cos(a) * r, 1.1, Math.sin(a) * r); v.set(rand(-0.4, 0.4), rand(1.4, 2.8), rand(-0.4, 0.4)); },
  });
  g.add(flames.points, smoke.points, sparks.points);

  let flick = 0;
  return {
    group: g, emitters: [[flames, 70], [smoke, 9], [sparks, 18]],
    tick(t, dt, pres, heat) {
      flick = lerp(flick, 0.75 + Math.sin(t * 13) * 0.12 + Math.sin(t * 29.7) * 0.08 + Math.random() * 0.1, 0.3);
      lightIn.intensity = 18 * flick * pres * heat;
      lightTop.intensity = 11 * flick * pres * (0.6 + heat * 0.4);
      innerMat.emissiveIntensity = 1.4 + flick * 1.1 * heat;
      coalMat.emissiveIntensity = 1.2 + flick * 1.2;
    },
  };
}

function buildWok(q, kit) {
  const g = new THREE.Group();
  const steel = pbr(kit.wok, { metalness: 1, side: THREE.DoubleSide });
  const wok = new THREE.Group();
  wok.add(new THREE.Mesh(smoothLathe([
    [0.001, -0.44], [0.35, -0.42], [0.7, -0.32], [1.0, -0.14], [1.22, 0.06], [1.33, 0.19], [1.36, 0.24], [1.34, 0.26],
  ], 90, 128), steel));

  const brushed = pbr(kit.steel, { metalness: 1 });
  const handle = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.9, 16), brushed);
  shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.45; handle.add(shaft);
  const grip = new THREE.Mesh(displace(new THREE.CylinderGeometry(0.075, 0.064, 0.75, 24, 6), 0.004, 8), pbr(kit.wood));
  grip.rotation.z = Math.PI / 2; grip.position.x = 1.25; handle.add(grip);
  handle.position.set(1.32, 0.2, 0); handle.rotation.z = 0.22; wok.add(handle);
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.026, 12, 32, Math.PI), brushed);
  loop.position.set(-1.42, 0.2, 0); loop.rotation.set(Math.PI / 2, 0, Math.PI / 2); wok.add(loop);

  // the toss: glazed chilli chicken, capsicum and onion petals in a dark, glossy sauce
  const glaze = { roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.25 };
  const sauce = new THREE.Mesh(displace(new THREE.SphereGeometry(0.78, 64, 24), 0.05, 3.5, { radial: true }),
    new THREE.MeshPhysicalMaterial({ color: 0x43140a, ...glaze }));
  sauce.scale.set(1, 0.2, 1); sauce.position.y = -0.27; wok.add(sauce);
  const chunks = new THREE.InstancedMesh(lump(0.07, 1, 0.022, 11, 9), new THREE.MeshPhysicalMaterial({ color: 0xffffff, ...glaze }), q.bits);
  const petals = new THREE.InstancedMesh(displace(new THREE.BoxGeometry(0.15, 0.016, 0.11, 4, 1, 4), 0.012, 9), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3 }), Math.round(q.bits * 0.8));
  const chunkCols = [0x5a1a0c, 0x6a2410, 0x4a160a, 0x7a3014];
  const petalCols = [0x2f5a1c, 0x3d6b22, 0x2a4a18, 0xcdbfa4, 0xb8a888, 0x8a1c0e];
  const bitData = [];
  const col = new THREE.Color();
  [[chunks, chunkCols], [petals, petalCols]].forEach(([mesh, cols]) => {
    for (let i = 0; i < mesh.count; i++) {
      mesh.setColorAt(i, col.set(cols[i % cols.length]).multiplyScalar(rand(0.85, 1.1)));
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.64;
      bitData.push({
        mesh, i, a, r, ph: Math.random() * 0.14, amp: rand(0.55, 1.25), spin: rand(-6, 6),
        rot: new THREE.Euler(Math.random() * 3, Math.random() * 3, Math.random() * 3),
        s: new THREE.Vector3(rand(0.8, 1.25), rand(0.75, 1.1), rand(0.8, 1.25)),
      });
    }
    wok.add(mesh);
  });
  g.add(wok);

  // the range: a cast-iron ring on three legs over a burner head
  const iron = pbr(kit.wok, { metalness: 0.6, color: 0x8a8580 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.045, 12, 72), iron);
  ring.rotation.x = Math.PI / 2; ring.position.y = -0.34; g.add(ring);
  for (let i = 0; i < 3; i++) {
    const a = i * (TAU / 3) + 0.4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.1, 10), iron);
    leg.position.set(Math.cos(a) * 0.88, -0.88, Math.sin(a) * 0.88);
    leg.rotation.set(Math.sin(a) * 0.14, 0, -Math.cos(a) * 0.14);
    g.add(leg);
  }
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.16, 48), iron);
  head.position.y = -0.98; g.add(head);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.36, 16), iron);
  pipe.position.y = -1.2; g.add(pipe);

  g.add(groundDisc(kit, 4), contactShadow(2));

  const lightUnder = new THREE.PointLight(0xff8a2a, 0, 5, 1.5); lightUnder.position.y = -0.7; g.add(lightUnder);
  const lightTop = new THREE.PointLight(0xffa040, 0, 5, 1.5); lightTop.position.y = 1.2; g.add(lightTop);

  const flames = new Emitter({
    count: q.flames, size: [40, 80], life: [0.3, 0.6], hot: 0x5a78ff, mid: 0xff8a28, cool: 0x5a1004, gain: 1.1, opacity: 0.6,
    gravity: 1.4, drag: 0.5, turbulence: 1.4, width: 1.7, erode: 0.85, noise: 1,
    spawn: (p, v) => { const a = Math.random() * TAU, r = rand(0.3, 0.45); p.set(Math.cos(a) * r, -0.9, Math.sin(a) * r); v.set(Math.cos(a) * rand(1.0, 1.8), rand(1.2, 2.0), Math.sin(a) * rand(1.0, 1.8)); },
  });
  let burst = 0;
  const hei = new Emitter({
    count: q.flames, size: [30, 65], life: [0.25, 0.5], hot: 0xffe0a0, mid: 0xff6a14, cool: 0x4a0c02, gain: 1.15, opacity: 0.6,
    gravity: 1.8, drag: 0.8, turbulence: 2.2, width: 1.6, erode: 0.85, noise: 1,
    spawn: (p, v) => { const a = Math.random() * TAU; const r = rand(0.9, 1.3); p.set(Math.cos(a) * r, 0.25, Math.sin(a) * r); v.set(Math.cos(a) * 0.3, rand(1.2, 2.6), Math.sin(a) * 0.3); },
  });
  const steam = new Emitter({
    count: q.smoke, size: [90, 160], life: [1.6, 2.8], hot: 0xc9b8a8, mid: 0x8a8078, cool: 0x4a4644, gain: 1, opacity: 0.1,
    additive: false, gravity: 0.3, drag: 0.6, turbulence: 0.7, grow: 3, erode: 0.4, noise: 1,
    spawn: (p, v) => { const a = Math.random() * TAU, r = Math.random() * 0.7; p.set(Math.cos(a) * r, 0, Math.sin(a) * r); v.set(rand(-0.1, 0.1), rand(0.5, 0.9), rand(-0.1, 0.1)); },
  });
  const sparks = new Emitter({
    count: q.sparks, size: [2, 4.5], life: [0.8, 1.8], hot: 0xffffff, mid: 0xffc060, cool: 0xff3a00, gain: 2.2, grow: 1,
    gravity: -1.2, drag: 0.3, turbulence: 1.4,
    spawn: (p, v) => { const a = Math.random() * TAU; p.set(Math.cos(a) * 1.1, 0.3, Math.sin(a) * 1.1); v.set(Math.cos(a) * rand(0.4, 1.4), rand(1.8, 3.6), Math.sin(a) * rand(0.4, 1.4)); },
  });
  g.add(flames.points, hei.points, steam.points, sparks.points);

  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), q2 = new THREE.Quaternion();
  const emitters = [[flames, 170], [hei, 0], [steam, 0], [sparks, 0]];
  return {
    group: g, emitters,
    tick(t, dt, pres) {
      const cycle = (t * 0.42) % 1;
      const main = clamp(cycle / 0.55);
      const flick = Math.sin(Math.PI * main);
      wok.rotation.z = -0.1 * flick;
      wok.position.y = 0.06 * flick;
      burst = lerp(burst, cycle < 0.6 ? 1 : 0, 0.2);
      emitters[1][1] = 80 * burst;
      emitters[2][1] = 4 + 10 * burst;
      emitters[3][1] = 45 * burst;
      for (const b of bitData) {
        const u = clamp((cycle - b.ph) / 0.52);
        const air = u > 0 && u < 1 ? 4 * u * (1 - u) : 0;
        const out = 1 + air * 0.35;
        v3.set(Math.cos(b.a) * b.r * out, -0.16 + air * b.amp, Math.sin(b.a) * b.r * out);
        e.set(t * b.spin * air, t * b.spin * 0.5 * air, 0); quat.setFromEuler(e).multiply(q2.setFromEuler(b.rot));
        m4.compose(v3, quat, b.s);
        b.mesh.setMatrixAt(b.i, m4);
      }
      chunks.instanceMatrix.needsUpdate = petals.instanceMatrix.needsUpdate = true;
      const fl = 0.8 + Math.sin(t * 17) * 0.1 + Math.random() * 0.15;
      lightUnder.intensity = 10 * fl * pres;
      lightTop.intensity = (2.5 + 6 * burst) * fl * pres;
    },
  };
}

function buildSpit(q, kit) {
  const g = new THREE.Group();
  const steel = pbr(kit.steel, { metalness: 1 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.1, 64), steel); base.position.y = -1.2; g.add(base);
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 48), steel); tray.position.y = -1.08; g.add(tray);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.4, 12), steel); rod.position.y = 0.4; g.add(rod);

  const pts = [[0.04, -1.02]];
  const N = 120;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = -0.98 + t * 2.3;
    let r = lerp(0.4, 0.8, Math.pow(t, 0.9)) + 0.01 * Math.sin(y * 13 + 0.7);
    if (t > 0.9) r *= 1 - smooth(0.9, 1, t) * 0.55;
    pts.push([r, y]);
  }
  pts.push([0.36, 1.36], [0.04, 1.4]);
  const coneGeo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 160);
  displace(coneGeo, 0.035, 2.2);
  displace(coneGeo, 0.012, 11, { seed: 2 });
  const meat = pbr(kit.doner, { normalScale: new THREE.Vector2(0.8, 0.8) }, [2, 1]);
  const cone = new THREE.Mesh(coneGeo, meat);
  g.add(cone);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 48), steel); top.position.y = 1.43; g.add(top);
  const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 16), steel); spike.position.y = 2.15; g.add(spike);

  const heaterMat = pbr(kit.heater, { emissive: 0xffffff, emissiveMap: kit.heater.emissive, emissiveIntensity: 2.4, side: THREE.DoubleSide });
  const heater = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 2.2, 48, 1, true, Math.PI - 0.75, 1.5), heaterMat);
  heater.position.y = 0.2; heater.userData.flat = true; g.add(heater);
  const hood = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.42, 2.4, 48, 1, true, Math.PI - 0.82, 1.64), pbr(kit.steel, { metalness: 1, side: THREE.DoubleSide }));
  hood.position.y = 0.2; g.add(hood);

  g.add(groundDisc(kit, 3.8), contactShadow(1.9));
  const heat = new THREE.PointLight(0xff7a24, 0, 5, 1.3); heat.position.set(0, 0.3, -0.95); g.add(heat);
  const heat2 = new THREE.PointLight(0xff9a40, 0, 5, 1.3); heat2.position.set(-0.9, 0.6, -0.3); g.add(heat2);

  const sparks = new Emitter({
    count: q.sparks, size: [2, 4], life: [1.4, 2.6], hot: 0xffffff, mid: 0xffb347, cool: 0xff3a00, gain: 2, grow: 1,
    gravity: 0.35, drag: 0.3, turbulence: 0.9,
    spawn: (p, v) => { const a = Math.PI + rand(-0.7, 0.7); p.set(Math.sin(a) * 1.25, rand(-0.8, 1.2), Math.cos(a) * 1.25); v.set(-Math.sin(a) * 0.15, rand(0.2, 0.6), -Math.cos(a) * 0.15); },
  });
  const haze = new Emitter({
    count: q.smoke, size: [70, 130], life: [2.2, 3.6], hot: 0x9a7058, mid: 0x5a4c44, cool: 0x2e2a28, gain: 1, opacity: 0.12,
    additive: false, gravity: 0.25, drag: 0.6, turbulence: 0.5, grow: 3, erode: 0.4, noise: 1,
    spawn: (p, v) => { const a = rand(0, TAU); p.set(Math.cos(a) * 0.6, rand(0.4, 1.3), Math.sin(a) * 0.6); v.set(0, rand(0.25, 0.5), 0); },
  });
  g.add(sparks.points, haze.points);

  return {
    group: g, emitters: [[sparks, 12], [haze, 4]],
    tick(t, dt, pres) {
      cone.rotation.y += dt * 0.55;
      const fl = 0.9 + Math.sin(t * 9) * 0.05 + Math.random() * 0.06;
      heat.intensity = 24 * fl * pres;
      heat2.intensity = 9 * fl * pres;
      heaterMat.emissiveIntensity = 2.1 + fl * 0.5;
    },
  };
}

function buildHandi(q, kit) {
  const g = new THREE.Group();
  const copper = pbr(kit.copper, { metalness: 1, vertexColors: true, normalScale: new THREE.Vector2(0.9, 0.9) });
  const bodyGeo = displace(smoothLathe([
    [0.001, -1.18], [0.5, -1.16], [0.86, -1.02], [1.08, -0.72], [1.16, -0.36], [1.1, 0.0],
    [0.93, 0.25], [0.78, 0.38], [0.79, 0.46], [0.88, 0.52], [0.9, 0.56],
  ], 90, 128), 0.006, 3);
  // soot climbing up from the coals
  const p = bodyGeo.attributes.position, cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = clamp(smooth(-0.45, -1.1, y + (fbm3(x * 3, y * 3, z * 3) - 0.5) * 0.35));
    cols.fill(1 - s * 0.88, i * 3, i * 3 + 3);
  }
  bodyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.add(new THREE.Mesh(bodyGeo, copper));
  const lidMat = copper.clone(); lidMat.vertexColors = false;
  const lid = new THREE.Mesh(smoothLathe([[0.001, 0.92], [0.32, 0.9], [0.62, 0.78], [0.84, 0.62], [0.9, 0.58]], 40, 128), lidMat);
  g.add(lid);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 24, 16), lidMat); knob.position.y = 0.98; g.add(knob);

  // the dough seal: a lumpy rope around the lid
  const sealGeo = new THREE.TorusGeometry(0.89, 0.075, 18, 160);
  const pos = sealGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ang = Math.atan2(y, x);
    const n = 1 + 0.1 * Math.sin(ang * 23) + 0.05 * Math.sin(ang * 57 + z * 9) + (fbm3(x * 6, y * 6, z * 6) - 0.5) * 0.5;
    const cx = Math.cos(ang) * 0.89, cy = Math.sin(ang) * 0.89;
    pos.setXYZ(i, cx + (x - cx) * n, cy + (y - cy) * n, z * n);
  }
  sealGeo.computeVertexNormals(); weldNormals(sealGeo);
  const seal = new THREE.Mesh(sealGeo, pbr(kit.dough, {}, [6, 1]));
  seal.rotation.x = Math.PI / 2; seal.position.y = 0.57; g.add(seal);

  // a shallow iron angithi of coals underneath
  const iron = pbr(kit.wok, { metalness: 0.6, color: 0x8a8580, side: THREE.DoubleSide });
  const brazier = new THREE.Mesh(smoothLathe([[0.001, -1.4], [0.7, -1.39], [0.95, -1.3], [1.0, -1.22]], 20, 72), iron);
  g.add(brazier);
  const coalMat = new THREE.MeshStandardMaterial({
    map: kit.coal.map, normalMap: kit.coal.normal, roughness: 0.95,
    emissive: 0xffffff, emissiveMap: kit.coal.emissive, emissiveIntensity: 1.4,
  });
  g.add(coalBed(kit, 30, 0.2, 0.82, -1.34, coalMat));
  g.add(groundDisc(kit, 4), contactShadow(2.1));
  const under = new THREE.PointLight(0xff6a1f, 0, 4, 1.5); under.position.y = -1.0; g.add(under);
  const key = new THREE.PointLight(0xffd2a0, 0, 6, 1.2); key.position.set(-1.6, 1.6, 1.6); g.add(key);

  const steam = new Emitter({
    count: q.steam, size: [110, 200], life: [2.2, 3.8], hot: 0xe8dccb, mid: 0xcfc2b0, cool: 0x9a8e80, gain: 1, opacity: 0.05,
    additive: false, gravity: 0.12, drag: 0.5, turbulence: 0.35, grow: 2.8, erode: 0.45, noise: 1,
    spawn: (p, v) => { const a = Math.random() * TAU; const r = Math.random() < 0.7 ? 0.9 : rand(0, 0.4); p.set(Math.cos(a) * r, Math.random() < 0.7 ? 0.62 : 1.0, Math.sin(a) * r); v.set(Math.cos(a) * 0.05, rand(0.25, 0.5), Math.sin(a) * 0.05); },
  });
  const flames = new Emitter({
    count: Math.round(q.flames / 2), size: [26, 52], life: [0.3, 0.6], hot: 0xfff0b0, mid: 0xff7a20, cool: 0x5a1004, gain: 1.6, opacity: 0.75,
    gravity: 0.9, drag: 0.6, turbulence: 0.8, width: 1.3, erode: 0.7, noise: 1,
    spawn: (p, v) => { const a = Math.random() * TAU, r = rand(0.5, 0.85); p.set(Math.cos(a) * r, -1.3, Math.sin(a) * r); v.set(-Math.cos(a) * 0.2, rand(0.4, 0.8), -Math.sin(a) * 0.2); },
  });
  g.add(steam.points, flames.points);
  return {
    group: g, emitters: [[steam, 9], [flames, 40]],
    tick(t, dt, pres) {
      const fl = Math.sin(t * 11) * 0.12 + Math.random() * 0.1;
      under.intensity = (11 + fl * 12) * pres;
      key.intensity = 5 * pres;
      coalMat.emissiveIntensity = 1.2 + fl * 1.5;
      lid.position.y = Math.max(0, Math.sin(t * 2.1)) * 0.006;
      knob.position.y = 0.98 + lid.position.y;
    },
  };
}

/* ------------------------------------------------------------------ environment + finish */

// A dim kitchen for reflections: dark walls, a warm fire glow low down, a warm overhead lamp, a cool window.
function kitchenEnvironment(renderer) {
  const s = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 20), new THREE.MeshBasicMaterial({ color: 0x0e0a08, side: THREE.BackSide }));
  s.add(room);
  const panel = (w, h, d, hex, k, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) }));
    m.position.set(x, y, z); s.add(m);
  };
  panel(8, 1.4, 0.2, 0xff6a20, 5, -2, -2.5, -9);
  panel(0.2, 1.2, 6, 0xff7a30, 3, -9, -2.6, 1);
  panel(5, 0.1, 2.5, 0xffe0bc, 4, 0, 4.9, 1);
  panel(0.2, 3, 4, 0xa8bcd8, 1.4, 9.8, 1.2, -2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(s, 0.03).texture;
  pmrem.dispose();
  return tex;
}

const FilmShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.05 }, uVignette: { value: 0.5 } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uGrain; uniform float uVignette;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      vec2 k = c * dot(c, c) * 0.012; // a touch of lens fringing toward the corners
      vec3 col = vec3(texture2D(tDiffuse, vUv + k).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - k).b);
      col *= mix(1.0, smoothstep(0.95, 0.25, length(c * vec2(1.0, 1.15))), uVignette);
      float n = hash(gl_FragCoord.xy * 0.731 + fract(floor(uTime * 24.0) * 0.137) * 97.0) - 0.5;
      col += n * uGrain * (1.0 - dot(col, vec3(0.3, 0.5, 0.2)) * 0.6);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/* ------------------------------------------------------------------ the kitchen */

const BASE_TURN = [-0.35, 0.95, 0.25, 0.25]; // the wok's handle points away from the photo card

export function createKitchen(canvas, state) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    console.warn('WebGL unavailable', err);
    return null;
  }
  const phone = state.phone;
  const q = phone
    ? { flames: 170, sparks: 70, steam: 60, smoke: 40, bits: 26, ambient: 50 }
    : { flames: 300, sparks: 120, steam: 100, smoke: 70, bits: 40, ambient: 90 };

  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.5 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // AgX turned the fire glow salmon-pink
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const debug = new URLSearchParams(location.search).has('debug');
  const kit = bakeKit(phone ? 256 : 384);
  kit.discAlpha = glowGradient([[0, '#fff'], [0.45, '#d8d8d8'], [0.8, '#3a3a3a'], [1, '#000']]);
  Emitter.noise = kit.noise;

  const scene = new THREE.Scene();
  const bg = new THREE.Color(0x120d0a);
  scene.background = bg;
  scene.fog = new THREE.Fog(0x120d0a, 9, 20);
  scene.environment = kitchenEnvironment(renderer);
  scene.environmentIntensity = 0.85;

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);

  scene.add(new THREE.HemisphereLight(0xffd9b0, 0x120a06, 0.22));
  const keyLight = new THREE.DirectionalLight(0xffe6cc, 1.5);
  keyLight.position.set(-4, 6, 5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.setScalar(phone ? 1024 : 2048);
  Object.assign(keyLight.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.03;
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0xffa868, 1.3); rimLight.position.set(5, 2.5, -4); scene.add(rimLight);

  const stage = new THREE.Group(); scene.add(stage);
  const fires = [null, null, null, null];
  const allEmitters = [];
  let particleScale = 1;

  // Every material's shader is built for a fixed number of lights; if that number changes, all of them are
  // rebuilt mid-scroll. So the light count never changes: spare lights hold the places of the fires not built
  // yet, and a fire that is off stage keeps its lights (at zero) while its meshes and particles are hidden.
  const spares = [];
  for (let i = 0; i < 6; i++) { const l = new THREE.PointLight(0x000000, 0, 1); scene.add(l); spares.push(l); }
  function show(fire, on) {
    if (fire.on === on) return;
    fire.on = on;
    fire.group.children.forEach((c) => { if (!c.isLight) c.visible = on; });
    if (!on) fire.lights.forEach((l) => (l.intensity = 0));
  }
  // Build the shaders (and the shadow-map variants) for a fire before it is scrolled to. The real frames are
  // drawn into the post-processing buffer, not the screen, so the warm-up draws into a buffer too: shaders for
  // the screen are a different variant (tone mapping, colour space) and would not be reused.
  const warmTarget = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType });
  function warm(fire) {
    show(fire, true);
    fire.group.traverse((o) => { // upload its textures now, not on the first frame it is seen
      if (!o.material) return;
      for (const v of Object.values(o.material)) if (v && v.isTexture) renderer.initTexture(v);
      for (const u of Object.values(o.material.uniforms || {})) if (u.value && u.value.isTexture) renderer.initTexture(u.value);
    });
    renderer.setRenderTarget(warmTarget);
    const done = renderer.compileAsync ? renderer.compileAsync(scene, camera) : renderer.compile(scene, camera);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    show(fire, false);
    return done;
  }

  function addFire(k, build) {
    const t0 = performance.now();
    const fire = build(q, kit);
    if (debug) console.info(`kitchen: fire ${k} built in ${Math.round(performance.now() - t0)} ms`);
    fire.lights = [];
    fire.group.traverse((o) => {
      if (o.isMesh && !o.userData.flat) o.castShadow = o.receiveShadow = true;
      if (o.isLight) fire.lights.push(o);
    });
    show(fire, false);
    fire.emitters.forEach(([e]) => { e.mat.uniforms.uScale.value = particleScale; allEmitters.push(e); });
    stage.add(fire.group);
    fire.lights.forEach(() => scene.remove(spares.pop()));
    fires[k] = fire;
    return fire;
  }
  // The oven is on screen first. The wok, spit and handi are made in idle time after it, one small step
  // at a time (each texture, then the model, then its shaders), so no single step stalls a scroll.
  addFire(0, buildTandoor);
  const steps = [
    () => kit.wok, () => kit.wood, () => warm(addFire(1, buildWok)),
    () => kit.doner, () => kit.heater, () => warm(addFire(2, buildSpit)),
    () => kit.copper, () => kit.dough, () => warm(addFire(3, buildHandi)),
  ];
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 50));
  const nextStep = async () => {
    await steps.shift()();
    if (steps.length) idle(nextStep, { timeout: 1200 });
  };
  setTimeout(() => idle(nextStep, { timeout: 1200 }), 400);

  // a few embers drifting through the kitchen
  const ambient = new Emitter({
    count: q.ambient, size: [1.5, 3.5], life: [4, 8], hot: 0xffe2a0, mid: 0xff9a3a, cool: 0xff4a10, gain: 1.8, grow: 1,
    gravity: 0.05, drag: 0.15, turbulence: 0.35,
    spawn: (p, v) => { p.set(rand(-4, 4), rand(-1.6, 1), rand(-3.5, 2)); v.set(rand(-0.1, 0.1), rand(0.15, 0.4), rand(-0.05, 0.05)); },
  });
  scene.add(ambient.points);
  allEmitters.push(ambient);
  for (let i = 0; i < 400; i++) ambient.update(0.05, 12, i * 0.05); // pre-warm

  // post: bloom for the fire, then tone mapping, then grain and vignette
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.55, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const film = new ShaderPass(FilmShader);
  composer.addPass(film);

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w / (phone ? 3 : 2), h / (phone ? 3 : 2));
    camera.aspect = w / h;
    // Push the subject off-centre without bending perspective: right side on wide screens, upper half on phones.
    if (w > 860) camera.setViewOffset(w * 1.36, h, 0, 0, w, h);
    else camera.setViewOffset(w, h * 1.5, 0, h * 0.47, w, h); // subject centred ~28% from the top
    camera.fov = w > 860 ? 34 : 44;
    scene.fog.near = w > 860 ? 9 : 17; // the phone camera sits further back
    scene.fog.far = w > 860 ? 20 : 36;
    camera.far = w > 860 ? 60 : 90;
    camera.updateProjectionMatrix();
    particleScale = h * renderer.getPixelRatio() * 0.0055; // aSize ~ pixels at 1 unit of depth / 100
    allEmitters.forEach((e) => (e.mat.uniforms.uScale.value = particleScale));
  }
  resize();
  addEventListener('resize', resize);

  /* ---- camera rig: keyframes along the scroll ---- */
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  const curPos = new THREE.Vector3(0, 1.1, 7.6), curLook = new THREE.Vector3(0, 0.15, 0);
  const H0 = { p: new THREE.Vector3(0.1, 2.9, 9.0), l: new THREE.Vector3(0, -0.1, 0) };
  const DIVE = { p: new THREE.Vector3(0.0, 4.4, 2.1), l: new THREE.Vector3(0, -0.5, 0) };
  const KILO = { p: new THREE.Vector3(0, 3.2, 8.5), l: new THREE.Vector3(0, 2.4, 0) };
  const tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3();

  function chapterCam(f, outP, outL) {
    const az = Math.sin(f * 0.9) * 0.32 - 0.1;
    const r = 10.2;
    outP.set(Math.sin(az) * r, 2.6 + Math.sin(f * 1.7) * 0.2, Math.cos(az) * r);
    outL.set(0, 0.05, 0);
  }

  function rig() {
    const f = state.fires;
    if (f <= 0) {
      const d = easeInOut(smooth(0.08, 1, state.hero));
      camPos.lerpVectors(H0.p, DIVE.p, d); camLook.lerpVectors(H0.l, DIVE.l, d);
    } else if (f < 4) {
      chapterCam(f, tmpP, tmpL);
      const back = easeInOut(smooth(0, 0.5, f));
      camPos.lerpVectors(DIVE.p, tmpP, back); camLook.lerpVectors(DIVE.l, tmpL, back);
    } else {
      chapterCam(4, tmpP, tmpL);
      const k = easeInOut(smooth(0, 0.6, state.kilo));
      camPos.lerpVectors(tmpP, KILO.p, k); camLook.lerpVectors(tmpL, KILO.l, k);
      if (state.visit > 0) {
        const v = easeInOut(smooth(0, 0.9, state.visit));
        camPos.lerp(H0.p, v); camLook.lerp(H0.l, v);
      }
    }
    if (state.phone) camPos.sub(camLook).multiplyScalar(1.85).add(camLook); // portrait screens need more room
    camPos.x += state.pointerX * 0.35;
    camPos.y += -state.pointerY * 0.2;
  }

  /* ---- which fire is on stage ---- */
  function presence(k) {
    const f = state.fires;
    const s = f - k;
    let enter = k === 0 ? 1 : smooth(-0.24, 0.14, s);
    let leave = k === 3 ? smooth(0.08, 0.4, state.kilo) : smooth(0.86, 1.24, s);
    let p = enter * (1 - leave);
    let dir = s < 0.5 ? -(1 - enter) : leave; // -1 coming up from below, +1 leaving upward
    if (k === 0 && f >= 4) { // the tandoor comes back for the visit section
      const v = smooth(0.15, 0.85, state.visit);
      p = v; dir = -(1 - v);
    }
    return { p, dir };
  }

  if (debug) window.__kitchen = { scene, renderer, bloom, camera, fires, film, keyLight };

  let last = 0;
  let heat = 1;
  return {
    render(ms) {
      const t = ms / 1000;
      const dt = Math.min(0.05, last ? t - last : 0.016);
      last = t;
      const hidden = state.menuCovers || state.tunnelCovers || document.hidden;
      canvas.style.visibility = state.menuCovers || state.tunnelCovers ? 'hidden' : 'visible';
      if (hidden) return;

      rig();
      const ease = state.reduced ? 1 : 1 - Math.pow(0.0002, dt); // the camera trails the (already smoothed) scroll only slightly
      curPos.lerp(camPos, ease); curLook.lerp(camLook, ease);
      camera.position.copy(curPos); camera.lookAt(curLook);

      // the dive into the oven turns up the heat
      const dive = state.fires <= 0 ? smooth(0.3, 1, state.hero) : 1 - smooth(0, 0.6, state.fires);
      heat = 1 + dive * 0.9;
      bloom.strength = 0.45 + dive * 0.5;
      renderer.toneMappingExposure = 1.12 + dive * 0.1;

      fires.forEach((fire, k) => {
        if (!fire) return;
        const { p, dir } = presence(k);
        const g = fire.group;
        show(fire, p > 0.003);
        if (!fire.on) { fire.emitters.forEach(([e]) => e.update(dt, 0, t)); return; }
        const s = 0.45 + 0.55 * easeInOut(clamp(p));
        g.scale.setScalar(s);
        g.position.y = dir * 2.8;
        g.rotation.y = BASE_TURN[k] + dir * 2.4 + Math.sin(t * 0.25 + k) * 0.06;
        g.rotation.x = dir * 0.25;
        fire.tick(t, dt, p, heat);
        fire.emitters.forEach(([e, rate]) => {
          e.baseOpacity ??= e.mat.uniforms.uOpacity.value;
          e.mat.uniforms.uOpacity.value = e.baseOpacity * p;
          e.update(dt, rate * p * (k === 0 ? heat : 1), t);
        });
      });

      ambient.update(dt, 10 + Math.abs(state.velocity) * 0.3, t);
      ambient.points.position.y = -state.fires * 0.25;

      film.uniforms.uTime.value = t;
      composer.render(dt);
    },
  };
}
