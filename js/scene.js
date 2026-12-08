// Rishab Food prototype: the 3D kitchen.
// Four procedurally modelled "fires" (clay tandoor, wok, shawarma spit, sealed dum handi) with real-time
// flames, sparks and steam. Everything is driven by the scroll state from main.js, so it plays both ways.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ textures */

function canvasTex(w, h, draw, { srgb = true, wrap = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function speckle(ctx, w, h, n, colours, rMin, rMax) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colours[(Math.random() * colours.length) | 0];
    ctx.beginPath();
    ctx.arc(Math.random() * w, Math.random() * h, rand(rMin, rMax), 0, TAU);
    ctx.fill();
  }
}
const clayTex = () => canvasTex(512, 512, (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, 0, 0, h); // top of image = the lip
  g.addColorStop(0, '#2e1309'); g.addColorStop(0.1, '#6a2e16'); g.addColorStop(0.28, '#9c5532');
  g.addColorStop(0.7, '#94502e'); g.addColorStop(1, '#6b3420');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  for (let y = 8; y < h; y += rand(14, 26)) { // hand-built coils
    ctx.fillStyle = `rgba(60,20,6,${rand(0.05, 0.12)})`;
    ctx.fillRect(0, y + rand(-2, 2), w, rand(1.5, 3.5));
  }
  for (let i = 0; i < 26; i++) { // smudges
    const x = Math.random() * w, y = Math.random() * h, r = rand(30, 90);
    const s = ctx.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, Math.random() < 0.5 ? 'rgba(230,150,100,.16)' : 'rgba(50,18,6,.16)');
    s.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = s; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  speckle(ctx, w, h, 14000, ['rgba(222,150,110,.14)', 'rgba(70,26,8,.16)', 'rgba(255,220,180,.07)'], 0.3, 0.9);
}, { wrap: true });

const glowGradient = (stops) => canvasTex(256, 256, (ctx, w, h) => {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
});

const innerFireTex = () => canvasTex(64, 256, (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, h, 0, 0); // bottom of image = bottom of the oven
  g.addColorStop(0, '#ffd27a'); g.addColorStop(0.25, '#ff7a24'); g.addColorStop(0.6, '#5a1606'); g.addColorStop(1, '#120402');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
});

const meatTex = () => canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#8c4a1d'; ctx.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += rand(3, 9)) { // vertical roast streaks
    ctx.fillStyle = Math.random() < 0.25 ? `rgba(40,14,4,${rand(0.25, 0.6)})` : `rgba(214,148,70,${rand(0.15, 0.45)})`;
    ctx.fillRect(x, 0, rand(1, 5), h);
  }
  for (let y = 0; y < h; y += rand(5, 11)) { // stacked slices
    ctx.fillStyle = `rgba(50,18,5,${rand(0.15, 0.35)})`;
    ctx.fillRect(0, y, w, rand(1, 2.5));
    ctx.fillStyle = `rgba(245,190,120,${rand(0.05, 0.18)})`;
    ctx.fillRect(0, y + 2.5, w, 1);
  }
  speckle(ctx, w, h, 2500, ['rgba(30,10,3,.5)', 'rgba(255,214,150,.25)'], 0.5, 2.2);
}, { wrap: true });

const copperTex = () => canvasTex(512, 512, (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0, '#20140e'); g.addColorStop(0.18, '#5b3019'); g.addColorStop(0.4, '#b06a3a');
  g.addColorStop(0.8, '#d0905a'); g.addColorStop(1, '#a8683a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, 1800, ['rgba(255,220,170,.10)', 'rgba(60,25,10,.12)'], 3, 9); // hammer marks
}, { wrap: true });

const heaterTex = () => canvasTex(256, 512, (ctx, w, h) => {
  ctx.fillStyle = '#0d0605'; ctx.fillRect(0, 0, w, h);
  const bars = 9;
  for (let i = 0; i < bars; i++) {
    const y = (i + 0.5) * (h / bars);
    const g = ctx.createLinearGradient(0, y - 14, 0, y + 14);
    g.addColorStop(0, 'rgba(255,90,20,0)'); g.addColorStop(0.5, '#ffb347'); g.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = g; ctx.fillRect(10, y - 14, w - 20, 28);
    ctx.fillStyle = '#fff0c8'; ctx.fillRect(14, y - 1.5, w - 28, 3);
  }
});

const doughTex = () => canvasTex(256, 64, (ctx, w, h) => {
  ctx.fillStyle = '#e8cf9f'; ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, 900, ['rgba(160,110,60,.35)', 'rgba(255,245,220,.5)', 'rgba(120,70,30,.4)'], 0.4, 1.4);
}, { wrap: true });

/* ------------------------------------------------------------------ particles */

const particleVert = /* glsl */`
  uniform float uScale;
  attribute float aLife;
  attribute float aSize;
  varying float vLife;
  void main() {
    vLife = aLife;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float grow = mix(1.0, 2.4, aLife);
    gl_PointSize = aSize * uScale * grow / -mv.z;
  }`;
const fireFrag = /* glsl */`
  uniform vec3 uHot; uniform vec3 uMid; uniform vec3 uCool; uniform float uOpacity; uniform float uGain;
  varying float vLife;
  void main() {
    if (vLife >= 1.0) discard;
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d); a *= a;
    vec3 c = vLife < 0.4 ? mix(uHot, uMid, vLife / 0.4) : mix(uMid, uCool, (vLife - 0.4) / 0.6);
    float fade = smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));
    gl_FragColor = vec4(c * uGain, a * fade * uOpacity);
  }`;

class Emitter {
  constructor({ count, size = [10, 20], life = [0.6, 1.2], hot, mid, cool, gain = 1.6, opacity = 1,
    additive = true, spawn, gravity = 0.6, drag = 0.4, turbulence = 0.6, grow = true }) {
    this.n = count;
    this.cfg = { size, life, spawn, gravity, drag, turbulence };
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.lifeA = new Float32Array(count).fill(1);
    this.span = new Float32Array(count).fill(1);
    this.sizeA = new Float32Array(count);
    this.cursor = 0; this.acc = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.lifeA, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeA, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: grow ? particleVert : particleVert.replace('mix(1.0, 2.4, aLife)', '1.0'),
      fragmentShader: fireFrag,
      uniforms: {
        uScale: { value: 300 },
        uHot: { value: new THREE.Color(hot) }, uMid: { value: new THREE.Color(mid) }, uCool: { value: new THREE.Color(cool) },
        uOpacity: { value: opacity }, uGain: { value: gain },
      },
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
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
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aLife.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ models */

const lathe = (pts, segs = 72) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segs);

function contactShadow(radius, opacity = 0.75) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: glowGradient([[0, `rgba(0,0,0,${opacity})`], [0.55, 'rgba(0,0,0,.35)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

function buildTandoor(q) {
  const g = new THREE.Group();
  const clay = new THREE.MeshStandardMaterial({ map: clayTex(), roughness: 0.92, metalness: 0 });
  clay.bumpMap = clay.map; clay.bumpScale = 3;

  const outer = new THREE.Mesh(lathe([
    [0.8, -1.2], [0.96, -1.05], [1.08, -0.72], [1.14, -0.26], [1.13, 0.2], [1.05, 0.6],
    [0.92, 0.92], [0.8, 1.1], [0.74, 1.18], [0.72, 1.23], [0.66, 1.26], [0.6, 1.22],
  ]), clay);
  g.add(outer);

  const innerMat = new THREE.MeshStandardMaterial({
    color: 0x2a0d05, roughness: 1, emissive: 0xff6a1f, emissiveMap: innerFireTex(), emissiveIntensity: 2.2, side: THREE.BackSide,
  });
  const inner = new THREE.Mesh(lathe([
    [0.001, -0.95], [0.5, -0.95], [0.82, -0.85], [0.98, -0.5], [1.0, -0.1], [0.95, 0.4], [0.82, 0.8], [0.66, 1.08], [0.6, 1.22],
  ]), innerMat);
  g.add(inner);

  const strapMat = new THREE.MeshStandardMaterial({ color: 0x2a211c, metalness: 0.85, roughness: 0.45 });
  [[0.2, 1.137], [-0.62, 1.118]].forEach(([y, r]) => {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 8, 96), strapMat);
    strap.rotation.x = Math.PI / 2; strap.position.y = y; g.add(strap);
  });

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.38, 1.5, 0.2, 64),
    new THREE.MeshStandardMaterial({ color: 0x2e2019, roughness: 1 })
  );
  plinth.position.y = -1.3; g.add(plinth);

  // coal bed
  const coalMat = new THREE.MeshStandardMaterial({ color: 0x140805, roughness: 1, emissive: 0xff4510, emissiveIntensity: 1.4 });
  const coals = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.11, 0), coalMat, 28);
  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < coals.count; i++) {
    const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.62;
    e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3); quat.setFromEuler(e);
    const s = rand(0.7, 1.4);
    m4.compose(new THREE.Vector3(Math.cos(a) * r, -0.9 + Math.random() * 0.08, Math.sin(a) * r), quat, new THREE.Vector3(s, s * 0.8, s));
    coals.setMatrixAt(i, m4);
  }
  g.add(coals);

  // skewers of tikka standing in the oven
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x9a9894, metalness: 1, roughness: 0.3 });
  const tikkaMat = new THREE.MeshStandardMaterial({ color: 0xb8461d, roughness: 0.55, emissive: 0x5a1200, emissiveIntensity: 0.6 });
  const charMat = new THREE.MeshStandardMaterial({ color: 0x4a1a08, roughness: 0.8 });
  const rodGeo = new THREE.CylinderGeometry(0.013, 0.013, 2.7, 6);
  const chunkGeo = new THREE.CapsuleGeometry(0.085, 0.07, 4, 10);
  for (let i = 0; i < 4; i++) {
    const a = i * (TAU / 4) + 0.5;
    const skewer = new THREE.Group();
    const rod = new THREE.Mesh(rodGeo, rodMat);
    skewer.add(rod);
    for (let j = 0; j < 5; j++) {
      const chunk = new THREE.Mesh(chunkGeo, j % 2 ? tikkaMat : charMat.clone());
      if (j % 2 === 0) chunk.material.color.set(0x9a3a16);
      chunk.position.y = 0.15 + j * 0.17;
      chunk.rotation.set(rand(-0.4, 0.4), Math.random() * 3, rand(-0.3, 0.3));
      chunk.scale.set(rand(0.9, 1.15), 1, rand(0.85, 1.1));
      skewer.add(chunk);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 16), rodMat);
    ring.position.y = 1.38; skewer.add(ring);
    skewer.position.set(Math.cos(a) * 0.3, 0.32, Math.sin(a) * 0.3);
    skewer.rotation.set(Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2);
    g.add(skewer);
  }

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowGradient([[0, 'rgba(255,170,80,.9)'], [0.35, 'rgba(255,90,20,.35)'], [1, 'rgba(255,60,10,0)']]),
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  glow.position.y = 1.45; glow.scale.set(2.6, 2.0, 1); g.add(glow);

  const shadow = contactShadow(2.4); shadow.position.y = -1.399; g.add(shadow);

  const lightIn = new THREE.PointLight(0xff6a1f, 0, 6, 1.6); lightIn.position.y = -0.3; g.add(lightIn);
  const lightTop = new THREE.PointLight(0xff8a3a, 0, 6, 1.4); lightTop.position.y = 2.0; g.add(lightTop);

  const flames = new Emitter({
    count: q.flames, size: [55, 110], life: [0.55, 1.05], hot: 0xfff2c0, mid: 0xff8a24, cool: 0x6a1004, gain: 1.7, opacity: 0.85,
    gravity: 1.4, drag: 0.6, turbulence: 0.9,
    spawn: (p, v) => { const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.55; p.set(Math.cos(a) * r, -0.85, Math.sin(a) * r); v.set(-p.x * 0.3, rand(0.8, 1.6), -p.z * 0.3); },
  });
  const sparks = new Emitter({
    count: q.sparks, size: [2.5, 6], life: [1.2, 2.6], hot: 0xffffff, mid: 0xffb347, cool: 0xff3a00, gain: 2.2, opacity: 1, grow: false,
    gravity: -0.15, drag: 0.25, turbulence: 1.6,
    spawn: (p, v) => { const a = Math.random() * TAU, r = Math.random() * 0.5; p.set(Math.cos(a) * r, 1.1, Math.sin(a) * r); v.set(rand(-0.4, 0.4), rand(1.4, 2.8), rand(-0.4, 0.4)); },
  });
  g.add(flames.points, sparks.points);

  let flick = 0;
  return {
    group: g, emitters: [[flames, 70], [sparks, 26]],
    tick(t, dt, pres, heat) {
      flick = lerp(flick, 0.75 + Math.sin(t * 13) * 0.12 + Math.sin(t * 29.7) * 0.08 + Math.random() * 0.1, 0.3);
      lightIn.intensity = 26 * flick * pres * heat;
      lightTop.intensity = 9 * flick * pres * (0.6 + heat * 0.4);
      innerMat.emissiveIntensity = 1.6 + flick * 1.2 * heat;
      coalMat.emissiveIntensity = 1 + flick * 1.1;
      glow.material.opacity = 0.55 * flick * pres * heat;
    },
  };
}

function buildWok(q) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x23201e, metalness: 0.9, roughness: 0.36, side: THREE.DoubleSide });
  const wok = new THREE.Group();
  wok.add(new THREE.Mesh(lathe([
    [0.001, -0.44], [0.35, -0.42], [0.7, -0.32], [1.0, -0.14], [1.22, 0.06], [1.33, 0.19], [1.36, 0.24], [1.34, 0.26],
  ]), steel));

  const handleMat = new THREE.MeshStandardMaterial({ color: 0x5a3418, roughness: 0.75 });
  const handle = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.9, 10), steel);
  shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.45; handle.add(shaft);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.75, 14), handleMat);
  grip.rotation.z = Math.PI / 2; grip.position.x = 1.25; handle.add(grip);
  handle.position.set(1.32, 0.2, 0); handle.rotation.z = 0.22; wok.add(handle);
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.028, 8, 24, Math.PI), steel);
  loop.position.set(-1.42, 0.2, 0); loop.rotation.set(Math.PI / 2, 0, Math.PI / 2); wok.add(loop);

  // the toss: a saucy mound plus pieces that fly
  const sauce = new THREE.Mesh(new THREE.SphereGeometry(0.78, 32, 16), new THREE.MeshStandardMaterial({ color: 0x6e2410, roughness: 0.35, metalness: 0.1 }));
  sauce.scale.set(1, 0.2, 1); sauce.position.y = -0.27; wok.add(sauce);
  const bits = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.065, 0), new THREE.MeshStandardMaterial({ roughness: 0.5 }), q.bits);
  const palette = [0x3f8a2a, 0xd8361b, 0xf08a24, 0xe9dcc0, 0x7a3012, 0x9cc04a];
  const bitData = [];
  for (let i = 0; i < bits.count; i++) {
    bits.setColorAt(i, new THREE.Color(palette[i % palette.length]));
    const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.62;
    bitData.push({ a, r, ph: Math.random() * 0.14, amp: rand(0.55, 1.25), spin: rand(-6, 6), s: rand(0.7, 1.35) });
  }
  wok.add(bits);
  g.add(wok);

  const burner = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.07, 10, 48), new THREE.MeshStandardMaterial({ color: 0x1a1715, metalness: 0.8, roughness: 0.5 }));
  burner.rotation.x = Math.PI / 2; burner.position.y = -0.92; g.add(burner);
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.8, 0.5, 6, 1, true), new THREE.MeshStandardMaterial({ color: 0x151210, metalness: 0.7, roughness: 0.6, side: THREE.DoubleSide }));
  stand.position.y = -1.15; g.add(stand);
  const shadow = contactShadow(2.2); shadow.position.y = -1.399; g.add(shadow);

  const lightUnder = new THREE.PointLight(0xff7a1a, 0, 5, 1.5); lightUnder.position.y = -0.7; g.add(lightUnder);
  const lightTop = new THREE.PointLight(0xffa040, 0, 5, 1.5); lightTop.position.y = 1.2; g.add(lightTop);

  const flames = new Emitter({
    count: q.flames, size: [90, 170], life: [0.4, 0.75], hot: 0xd8e8ff, mid: 0xffa030, cool: 0x7a1404, gain: 2.0, opacity: 0.95,
    gravity: 1.2, drag: 0.5, turbulence: 1.2,
    spawn: (p, v) => { const a = Math.random() * TAU, r = rand(0.45, 0.65); p.set(Math.cos(a) * r, -0.88, Math.sin(a) * r); v.set(Math.cos(a) * rand(1.0, 1.8), rand(1.2, 2.0), Math.sin(a) * rand(1.0, 1.8)); },
  });
  let burst = 0;
  const hei = new Emitter({
    count: q.flames, size: [45, 100], life: [0.25, 0.55], hot: 0xfff4c8, mid: 0xff7a1a, cool: 0x5a0e02, gain: 1.8, opacity: 0.8,
    gravity: 1.6, drag: 0.8, turbulence: 2.2,
    spawn: (p, v) => { const a = Math.random() * TAU; const r = rand(0.9, 1.3); p.set(Math.cos(a) * r, 0.25, Math.sin(a) * r); v.set(Math.cos(a) * 0.3, rand(1.2, 2.6), Math.sin(a) * 0.3); },
  });
  const sparks = new Emitter({
    count: q.sparks, size: [2.5, 6], life: [0.8, 1.8], hot: 0xffffff, mid: 0xffc060, cool: 0xff3a00, gain: 2.2, grow: false,
    gravity: -1.2, drag: 0.3, turbulence: 1.4,
    spawn: (p, v) => { const a = Math.random() * TAU; p.set(Math.cos(a) * 1.1, 0.3, Math.sin(a) * 1.1); v.set(Math.cos(a) * rand(0.4, 1.4), rand(1.8, 3.6), Math.sin(a) * rand(0.4, 1.4)); },
  });
  g.add(flames.points, hei.points, sparks.points);

  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  const emitters = [[flames, 230], [hei, 0], [sparks, 0]];
  return {
    group: g, emitters,
    tick(t, dt, pres) {
      const cycle = (t * 0.42) % 1;
      const main = clamp(cycle / 0.55);
      const flick = Math.sin(Math.PI * main);
      wok.rotation.z = -0.1 * flick;
      wok.position.y = 0.06 * flick;
      burst = lerp(burst, cycle < 0.6 ? 1 : 0, 0.2);
      emitters[1][1] = 130 * burst;
      emitters[2][1] = 60 * burst;
      for (let i = 0; i < bits.count; i++) {
        const b = bitData[i];
        const u = clamp((cycle - b.ph) / 0.52);
        const air = u > 0 && u < 1 ? 4 * u * (1 - u) : 0;
        const out = 1 + air * 0.35;
        v3.set(Math.cos(b.a) * b.r * out, -0.15 + air * b.amp, Math.sin(b.a) * b.r * out);
        e.set(t * b.spin * air, t * b.spin * 0.5 * air, 0); quat.setFromEuler(e);
        s3.setScalar(b.s);
        m4.compose(v3, quat, s3);
        bits.setMatrixAt(i, m4);
      }
      bits.instanceMatrix.needsUpdate = true;
      const fl = 0.8 + Math.sin(t * 17) * 0.1 + Math.random() * 0.15;
      lightUnder.intensity = 18 * fl * pres;
      lightTop.intensity = (4 + 14 * burst) * fl * pres;
    },
  };
}

function buildSpit(q) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9b6b0, metalness: 1, roughness: 0.28 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.1, 48), steel); base.position.y = -1.2; g.add(base);
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 40), steel); tray.position.y = -1.08; g.add(tray);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.4, 8), steel); rod.position.y = 0.4; g.add(rod);

  const pts = [[0.04, -1.02]];
  const N = 120;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = -0.98 + t * 2.3;
    let r = lerp(0.4, 0.8, Math.pow(t, 0.9)) + 0.014 * Math.sin(y * 41) + 0.008 * Math.sin(y * 97 + 1.3) + 0.01 * Math.sin(y * 13 + 0.7);
    if (t > 0.9) r *= 1 - smooth(0.9, 1, t) * 0.55;
    pts.push([r, y]);
  }
  pts.push([0.36, 1.36], [0.04, 1.4]);
  const meatMat = new THREE.MeshStandardMaterial({ map: meatTex(), roughness: 0.58, metalness: 0.05, emissive: 0x3a0e00, emissiveIntensity: 0.4 });
  meatMat.bumpMap = meatMat.map; meatMat.bumpScale = 4;
  const cone = new THREE.Mesh(lathe(pts, 96), meatMat);
  g.add(cone);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 32), steel); top.position.y = 1.43; g.add(top);
  const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 12), steel); spike.position.y = 2.15; g.add(spike);

  const heaterMat = new THREE.MeshBasicMaterial({ map: heaterTex(), side: THREE.DoubleSide, toneMapped: false });
  const heater = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 2.2, 32, 1, true, Math.PI - 0.75, 1.5), heaterMat);
  heater.position.y = 0.2; g.add(heater);
  const hood = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.42, 2.4, 32, 1, true, Math.PI - 0.82, 1.64),
    new THREE.MeshStandardMaterial({ color: 0x2b2724, metalness: 0.9, roughness: 0.4, side: THREE.DoubleSide }));
  hood.position.y = 0.2; g.add(hood);

  const shadow = contactShadow(2); shadow.position.y = -1.399; g.add(shadow);
  const heat = new THREE.PointLight(0xff7a24, 0, 5, 1.3); heat.position.set(0, 0.3, -0.95); g.add(heat);
  const heat2 = new THREE.PointLight(0xff9a40, 0, 5, 1.3); heat2.position.set(-0.9, 0.6, -0.3); g.add(heat2);

  const sparks = new Emitter({
    count: q.sparks, size: [2.5, 5.5], life: [1.4, 2.6], hot: 0xffffff, mid: 0xffb347, cool: 0xff3a00, gain: 2, grow: false,
    gravity: 0.35, drag: 0.3, turbulence: 0.9,
    spawn: (p, v) => { const a = Math.PI + rand(-0.7, 0.7); p.set(Math.sin(a) * 1.25, rand(-0.8, 1.2), Math.cos(a) * 1.25); v.set(-Math.sin(a) * 0.15, rand(0.2, 0.6), -Math.cos(a) * 0.15); },
  });
  g.add(sparks.points);

  return {
    group: g, emitters: [[sparks, 18]],
    tick(t, dt, pres) {
      cone.rotation.y += dt * 0.55;
      const fl = 0.9 + Math.sin(t * 9) * 0.05 + Math.random() * 0.06;
      heat.intensity = 26 * fl * pres;
      heat2.intensity = 10 * fl * pres;
    },
  };
}

function buildHandi(q) {
  const g = new THREE.Group();
  const cMap = copperTex();
  const copper = new THREE.MeshStandardMaterial({ map: cMap, metalness: 1, roughness: 0.34 });
  copper.bumpMap = cMap; copper.bumpScale = 1.5;
  g.add(new THREE.Mesh(lathe([
    [0.001, -1.18], [0.5, -1.16], [0.86, -1.02], [1.08, -0.72], [1.16, -0.36], [1.1, 0.0],
    [0.93, 0.25], [0.78, 0.38], [0.79, 0.46], [0.88, 0.52], [0.9, 0.56],
  ], 96), copper));
  const lid = new THREE.Mesh(lathe([[0.001, 0.92], [0.32, 0.9], [0.62, 0.78], [0.84, 0.62], [0.9, 0.58]], 96), copper);
  g.add(lid);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 12), copper); knob.position.y = 0.98; g.add(knob);

  // the dough seal: a lumpy rope around the lid
  const sealGeo = new THREE.TorusGeometry(0.89, 0.075, 14, 120);
  const pos = sealGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = 1 + 0.12 * Math.sin(Math.atan2(y, x) * 23) + 0.06 * Math.sin(Math.atan2(y, x) * 57 + z * 9);
    const cx = Math.cos(Math.atan2(y, x)) * 0.89, cy = Math.sin(Math.atan2(y, x)) * 0.89;
    pos.setXYZ(i, cx + (x - cx) * n, cy + (y - cy) * n, z * n);
  }
  sealGeo.computeVertexNormals();
  const seal = new THREE.Mesh(sealGeo, new THREE.MeshStandardMaterial({ map: doughTex(), roughness: 0.95 }));
  seal.rotation.x = Math.PI / 2; seal.position.y = 0.57; g.add(seal);

  const coalRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.11, 10, 48),
    new THREE.MeshStandardMaterial({ color: 0x140805, roughness: 1, emissive: 0xff4a10, emissiveIntensity: 1.2 }));
  coalRing.rotation.x = Math.PI / 2; coalRing.position.y = -1.3; g.add(coalRing);
  const shadow = contactShadow(2.3); shadow.position.y = -1.399; g.add(shadow);
  const under = new THREE.PointLight(0xff6a1f, 0, 4, 1.5); under.position.y = -1.0; g.add(under);
  const key = new THREE.PointLight(0xffd2a0, 0, 6, 1.2); key.position.set(-1.6, 1.6, 1.6); g.add(key);

  const steam = new Emitter({
    count: q.steam, size: [120, 220], life: [2.2, 3.8], hot: 0xfff4e2, mid: 0xf2e2cc, cool: 0xd9c8b2, gain: 1, opacity: 0.16, additive: false,
    gravity: 0.12, drag: 0.5, turbulence: 0.35,
    spawn: (p, v) => { const a = Math.random() * TAU; const r = Math.random() < 0.7 ? 0.9 : rand(0, 0.4); p.set(Math.cos(a) * r, Math.random() < 0.7 ? 0.62 : 1.0, Math.sin(a) * r); v.set(Math.cos(a) * 0.05, rand(0.25, 0.5), Math.sin(a) * 0.05); },
  });
  const flames = new Emitter({
    count: Math.round(q.flames / 2), size: [30, 60], life: [0.3, 0.6], hot: 0xfff0b0, mid: 0xff7a20, cool: 0x5a1004, gain: 1.6, opacity: 0.7,
    gravity: 0.9, drag: 0.6, turbulence: 0.8,
    spawn: (p, v) => { const a = Math.random() * TAU; p.set(Math.cos(a) * 0.62, -1.28, Math.sin(a) * 0.62); v.set(-Math.cos(a) * 0.2, rand(0.4, 0.8), -Math.sin(a) * 0.2); },
  });
  g.add(steam.points, flames.points);
  return {
    group: g, emitters: [[steam, 14], [flames, 50]],
    tick(t, dt, pres) {
      under.intensity = (12 + Math.sin(t * 11) * 2) * pres;
      key.intensity = 6 * pres;
      lid.position.y = Math.max(0, Math.sin(t * 2.1)) * 0.006;
    },
  };
}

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
    ? { flames: 180, sparks: 90, steam: 70, bits: 30, ambient: 120 }
    : { flames: 320, sparks: 160, steam: 110, bits: 46, ambient: 260 };

  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.5 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const bg = new THREE.Color(0x120d0a);
  scene.background = bg;
  scene.fog = new THREE.Fog(0x120d0a, 9, 20);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.22;

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);

  scene.add(new THREE.HemisphereLight(0xffd9a8, 0x1a0f08, 0.55));
  const keyLight = new THREE.DirectionalLight(0xffe2c0, 1.1); keyLight.position.set(-4, 6, 5); scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0xff8a3d, 1.6); rimLight.position.set(5, 2.5, -4); scene.add(rimLight);

  // warm floor glow
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshBasicMaterial({
    map: glowGradient([[0, 'rgba(120,52,20,.55)'], [0.4, 'rgba(60,26,12,.35)'], [1, 'rgba(18,13,10,0)']]), transparent: true, depthWrite: false,
  }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.41; scene.add(floor);

  const stage = new THREE.Group(); scene.add(stage);
  const fires = [buildTandoor(q), buildWok(q), buildSpit(q), buildHandi(q)];
  fires.forEach((f) => stage.add(f.group));

  // ambient embers drifting through the whole kitchen
  const ambient = new Emitter({
    count: q.ambient, size: [2, 5], life: [4, 8], hot: 0xffe2a0, mid: 0xff9a3a, cool: 0xff4a10, gain: 1.8, grow: false,
    gravity: 0.05, drag: 0.15, turbulence: 0.35,
    spawn: (p, v) => { p.set(rand(-6, 6), rand(-2, 1), rand(-5, 2.5)); v.set(rand(-0.1, 0.1), rand(0.15, 0.4), rand(-0.05, 0.05)); },
  });
  scene.add(ambient.points);
  for (let i = 0; i < 400; i++) ambient.update(0.05, 40, i * 0.05); // pre-warm

  // post: bloom for the fire
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.4, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const allEmitters = [ambient, ...fires.flatMap((f) => f.emitters.map((e) => e[0]))];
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
    const scale = h * renderer.getPixelRatio() * 0.0055; // aSize ~ pixels at 1 unit of depth / 100
    allEmitters.forEach((e) => (e.mat.uniforms.uScale.value = scale));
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

  if (new URLSearchParams(location.search).has('debug')) window.__kitchen = { scene, renderer, bloom, camera, fires };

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
      const ease = state.reduced ? 1 : 1 - Math.pow(0.0008, dt);
      curPos.lerp(camPos, ease); curLook.lerp(camLook, ease);
      camera.position.copy(curPos); camera.lookAt(curLook);

      // the dive into the oven turns up the heat
      const dive = state.fires <= 0 ? smooth(0.3, 1, state.hero) : 1 - smooth(0, 0.6, state.fires);
      heat = 1 + dive * 0.9;
      bloom.strength = 0.6 + dive * 0.6;
      renderer.toneMappingExposure = 1.05 + dive * 0.12;

      fires.forEach((fire, k) => {
        const { p, dir } = presence(k);
        const g = fire.group;
        g.visible = p > 0.003;
        if (!g.visible) { fire.emitters.forEach(([e]) => e.update(dt, 0, t)); return; }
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

      ambient.update(dt, 22 + Math.abs(state.velocity) * 0.4, t);
      ambient.points.position.y = -state.fires * 0.25;

      composer.render(dt);
    },
  };
}
