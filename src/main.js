import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loader } from './ta-loader.js';
import { PixelPipeline } from './pixel.js';
import { Sound } from './audio.js';
import layout from './layout.json';
import palette from './palette.json';

const Q = new URLSearchParams(location.search);
if (window.self !== window.top) document.documentElement.classList.add('framed');   // room for the site's menu button
if (Q.has('noui')) document.body.classList.add('noui');                               // for stills
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
renderer.autoClear = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.setPixelRatio(1);
const pipe = new PixelPipeline(renderer, palette);
const sound = new Sound();

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 90);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;   // no sky flash, no camera kick
const FX = 1;                                   // layer for unoutlined effects

// ------------------------------------------------------------------ view
const view = { look: null, yaw: 45, yawTo: 45, elev: 32, zoom: 1, upp: 0.05, W: 8, H: 8, s: 2, shake: 0 };
const VIEW_W = 18.8, VIEW_H = 18.4, TARGET = new THREE.Vector3(0, 2.8, 0);
const camR = new THREE.Vector3(), camU = new THREE.Vector3(), camF = new THREE.Vector3(), camH = new THREE.Vector3();

function resize() {
  const iw = innerWidth, ih = innerHeight, dpr = Math.min(3, window.devicePixelRatio || 1);
  const sd = Math.max(1, Math.round((Math.min(iw, ih) * dpr) / (+Q.get('px') || 330)));   // screen pixels per art pixel
  const s = sd / dpr;
  const W = Math.ceil(iw / s - 1e-4), H = Math.ceil(ih / s - 1e-4);
  Object.assign(view, { s, W, H });
  renderer.setSize(W, H, false);
  canvas.style.width = W * s + 'px';
  canvas.style.height = H * s + 'px';
  pipe.setSize(W, H);
  view.upp = Math.max(VIEW_W / W, VIEW_H / H);
}

function placeCamera() {
  const u = view.upp / view.zoom;
  camera.left = (-view.W / 2) * u; camera.right = (view.W / 2) * u;
  camera.top = (view.H / 2) * u; camera.bottom = (-view.H / 2) * u;
  camera.updateProjectionMatrix();
  const a = THREE.MathUtils.degToRad(view.yaw), e = THREE.MathUtils.degToRad(view.elev);
  const d = new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
  const tgt = view.look || TARGET;
  camera.position.copy(tgt).addScaledVector(d, 40);
  camera.lookAt(tgt);
  camera.updateMatrixWorld();
  camR.setFromMatrixColumn(camera.matrixWorld, 0);
  camU.setFromMatrixColumn(camera.matrixWorld, 1);
  camF.setFromMatrixColumn(camera.matrixWorld, 2);
  if (tethers.length) { let best = null, bd = -1e9; for (const t of tethers) { const d = t.peg.x * camF.x + t.peg.z * camF.z; t.mesh.visible = true; if (d > bd) { bd = d; best = t; } } best.mesh.visible = false; }
  // the key and rim lights turn with the view, so the picture is lit the same way from every side
  camH.set(camF.x, 0, camF.z).normalize();
  key.position.set(0, 13, 0).addScaledVector(camR, -9.9).addScaledVector(camH, 2.8);
  rim.position.set(0, 8, 0).addScaledVector(camR, 1.4).addScaledVector(camH, -11.3);
  cloudMat.uniforms.uView.value.copy(camF);
  cloudMat.uniforms.uRimDir.value.set(0, 0.45, 0).addScaledVector(camR, -0.8).addScaledVector(camF, -0.35);
  cloudMat.uniforms.uKeyDir.value.set(0, 0.7, 0).addScaledVector(camR, -0.45).addScaledVector(camF, 0.55);
  if (view.shake > 0) {
    // a kick of whole pixels on a strike
    camera.position.addScaledVector(camR, Math.round(rand(-1.5, 1.5)) * u).addScaledVector(camU, Math.round(rand(-1.5, 1.5)) * u);
    camera.updateMatrixWorld();
  }
}

// ------------------------------------------------------------------ lights
const hemi = new THREE.HemisphereLight(0x5a5ec0, 0x3a2030, 0.75);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff0f4, 2.4);
key.position.set(-5, 13, 9);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 });
key.shadow.bias = -0.0015; key.shadow.normalBias = 0.04;
scene.add(key);
const rim = new THREE.DirectionalLight(0x35b8ff, 0.8);
rim.position.set(-7, 8, -9);
scene.add(rim);
const HEMI = 0.75;
const flashLight = new THREE.PointLight(0xd6c4ff, 0, 16, 1.4);
scene.add(flashLight);
const lamp = new THREE.PointLight(0xffa850, 0, 6.5, 1.6);
scene.add(lamp);
const transLight = new THREE.PointLight(0xa672ff, 0, 4.2, 1.7);
scene.add(transLight);
const inside = new THREE.PointLight(0xff8a30, 0, 2.3, 1.3);
scene.add(inside);

// ------------------------------------------------------------------ shared shader bits
const U = {
  uTime: { value: 0 }, uTimeQ: { value: 0 }, uFlash: { value: 0 }, uFlashPos: { value: new THREE.Vector3() },
  uGlow: { value: new THREE.Vector4(0, 0, 0, 0) },
  uWet: { value: new THREE.Vector3(0.018, 0.032, 0.17) }, uRing: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector3(0, 0, 1)) }, uPool: { value: new THREE.Vector3(0.30, 0.08, 0.95) },
  uJars: { value: layout.jars.map((j) => new THREE.Vector4(j.pos[0], j.pos[1], j.pos[2], 0.4)) },
};
const NJ = layout.jars.length;
const NOISE = /* glsl */`
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`;

const cloudMat = new THREE.ShaderMaterial({
  uniforms: {
    uTime: U.uTime, uFlash: U.uFlash, uFlashPos: U.uFlashPos, uGlow: U.uGlow,
    uView: { value: new THREE.Vector3(0, 0, 1) }, uRimDir: { value: new THREE.Vector3(-1, 0.5, 0) }, uKeyDir: { value: new THREE.Vector3(-0.4, 0.75, 0.5) },
    uSky: { value: layout.rods.map((r) => new THREE.Vector4(r.sky[0], r.sky[1] + 0.6, r.sky[2], 0)) },
  },
  vertexShader: /* glsl */`
    attribute vec4 aAO; uniform float uTime; varying vec3 vN, vW; varying float vAO;
    void main(){
      vec3 p = position + normal * 0.06 * sin(uTime * 0.7 + dot(position, vec3(0.9, 0.4, 0.6)) * 1.4);
      vec4 w = modelMatrix * vec4(p, 1.0);
      vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vAO = aAO.r;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */`
    uniform float uTime, uFlash; uniform vec3 uFlashPos, uView, uRimDir, uKeyDir; uniform vec4 uGlow; uniform vec4 uSky[4];
    varying vec3 vN, vW; varying float vAO;
    ${NOISE}
    void main(){
      vec3 n = normalize(vN); float up = n.y; float ao = smoothstep(0.15, 0.95, vAO);
      // charcoal-violet body, three flat tones
      vec3 deep = vec3(0.003, 0.002, 0.009), dark = vec3(0.009, 0.007, 0.024), mid = vec3(0.019, 0.016, 0.048), lit = vec3(0.036, 0.032, 0.090);
      float kd = dot(n, normalize(uKeyDir));
      vec3 col = mix(deep, dark, smoothstep(0.1, 0.6, ao));
      col = mix(col, mid, smoothstep(-0.05, 0.3, kd) * ao);
      col = mix(col, lit, smoothstep(0.55, 0.8, kd) * ao);
      // cyan rim along the edges that face the back light
      float fres = 1.0 - abs(dot(n, normalize(uView)));
      float rd = dot(n, normalize(uRimDir));
      float rim = smoothstep(0.44, 0.58, fres) * smoothstep(0.1, 0.5, rd);
      col = mix(col, vec3(0.015, 0.11, 0.38), rim * 0.9);
      col += vec3(0.04, 0.55, 1.0) * smoothstep(0.64, 0.76, fres) * smoothstep(0.2, 0.6, rd);
      // violet charge glowing through the belly
      float under = smoothstep(0.25, -0.7, up);
      float nz = vnoise(vW * 0.45 + vec3(0.0, uTime * 0.1, uTime * 0.05));
      vec3 violet = vec3(0.30, 0.09, 0.95);
      col += violet * under * (0.45 + 1.0 * smoothstep(0.4, 0.75, nz)) * (0.35 + 0.65 * ao);
      float hot = 0.0;
      for (int i = 0; i < 4; i++) { vec3 d = vW - uSky[i].xyz; hot += (0.10 + 0.8 * uSky[i].w) * exp(-dot(d, d) / 1.3); }
      col += (violet * 1.5 + vec3(0.35, 0.28, 0.4) * smoothstep(0.7, 1.2, hot)) * hot * (0.25 + 0.75 * under);
      vec2 dg = vW.xz - uGlow.xz;
      col += vec3(0.55, 0.30, 1.2) * uGlow.w * exp(-dot(dg, dg) / 5.0) * (0.15 + under + 0.5 * (1.0 - ao));
      vec2 df = vW.xz - uFlashPos.xz;
      col += vec3(0.40, 0.16, 1.1) * uFlash * exp(-dot(df, df) / 9.0) * (0.08 + 0.8 * under);
      gl_FragColor = vec4(col, 1.0);
    }`,
});

const puddleMat = new THREE.ShaderMaterial({
  uniforms: { uTimeQ: U.uTimeQ, uFlash: U.uFlash, uFlashPos: U.uFlashPos, uJars: U.uJars },
  vertexShader: /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */`
    uniform float uTimeQ, uFlash; uniform vec3 uFlashPos; uniform vec4 uJars[${NJ}]; varying vec3 vW;
    ${NOISE}
    float rings(vec2 p){
      float r = 0.0; vec2 g = floor(p / 0.62);
      for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
        vec2 c = g + vec2(float(i), float(j));
        vec2 o = (c + vec2(h21(c + 1.3), h21(c + 2.9))) * 0.62;
        float per = 0.8 + h21(c) * 0.9;
        float age = fract(uTimeQ / per + h21(c + 7.7));
        float d = length(p - o);
        r = max(r, smoothstep(0.075, 0.02, abs(d - age * 0.42)) * (1.0 - age) * step(0.02, d));
        r = max(r, smoothstep(0.075, 0.02, abs(d - (age - 0.3) * 0.42)) * (1.0 - age) * 0.6 * step(0.3, age));
      }
      return r;
    }
    void main(){
      vec3 glow = vec3(0.0);
      for (int k = 0; k < ${NJ}; k++) { vec2 dj = vW.xz - uJars[k].xz; glow += vec3(0.30, 0.13, 0.95) * uJars[k].w * exp(-dot(dj, dj) / 2.4); }
      vec2 df = vW.xz - uFlashPos.xz;
      vec3 fl = vec3(0.9, 0.8, 1.2) * uFlash * exp(-dot(df, df) / 40.0);
      vec3 col = vec3(0.016, 0.026, 0.115) + glow * 0.45 + fl * 0.5;
      float r = rings(vW.xz);
      col += r * (vec3(0.10, 0.12, 0.50) + glow * 1.6 + fl * 2.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
});

function jarMaterial(seed) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uCharge: { value: 0.5 }, uZap: { value: 0 }, uSeed: { value: seed } },
    vertexShader: /* glsl */`varying vec3 vN; varying float vH; void main(){ vN = normalize(normalMatrix * normal); vH = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uCharge, uZap, uSeed; varying vec3 vN; varying float vH;
      void main(){
        vec3 n = normalize(vN);
        float core = pow(clamp(n.z, 0.0, 1.0), 1.6);
        float fl = 0.9 + 0.1 * sin(uTime * 23.0 + uSeed * 17.0) * sin(uTime * 7.3 + uSeed * 3.0);
        float c = uCharge * fl;
        vec3 edge = vec3(0.05, 0.02, 0.30), mid = vec3(0.26, 0.06, 1.15), hot = vec3(0.95, 0.62, 1.3);
        vec3 col = mix(edge * (0.5 + 0.8 * c), mid * (0.45 + 1.3 * c), core);
        col = mix(col, hot * (0.9 + 1.2 * c), smoothstep(0.78, 1.0, core) * smoothstep(0.25, 0.9, c));
        col *= 0.7 + 0.3 * smoothstep(0.9, 0.25, vH);
        // the glass itself: a streak of sky down the left, a dimmer one on the right
        col += vec3(0.35, 0.45, 1.0) * smoothstep(0.50, 0.58, -n.x) * smoothstep(0.80, 0.72, -n.x) * 0.9;
        col += vec3(0.12, 0.10, 0.45) * smoothstep(0.66, 0.74, n.x) * smoothstep(0.92, 0.84, n.x);
        col += hot * uZap * 2.5;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

// wet ground: the low furrows hold a skin of water that carries the jar light, as in the concept
function wetGround(mat) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uJars: U.uJars, uFlash: U.uFlash, uFlashPos: U.uFlashPos, uWet: U.uWet, uPool: U.uPool, uTimeQ: U.uTimeQ, uRing: U.uRing });
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `uniform vec4 uJars[${NJ}]; uniform float uFlash, uTimeQ; uniform vec3 uFlashPos, uWet, uPool; uniform vec3 uRing[5]; varying vec3 vWp;
      float lfH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      // rings where the rain lands on standing water, stepped at 12 a second
      float lfRings(vec2 p){
        float r = 0.0; vec2 g = floor(p / 0.7);
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
          vec2 c = g + vec2(float(i), float(j));
          vec2 o = (c + vec2(lfH(c + 1.3), lfH(c + 2.9))) * 0.7;
          float per = 0.9 + lfH(c) * 1.1;
          float age = fract(uTimeQ / per + lfH(c + 7.7));
          r = max(r, smoothstep(0.075, 0.02, abs(length(p - o) - age * 0.36)) * (1.0 - age) * step(age, 0.8));
        }
        return r;
      }\n` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb *= mix(1.3, 1.0, step(diffuseColor.r, diffuseColor.g));
      { vec2 mc = floor(vWp.xz * 7.0); float mh = fract(sin(dot(mc, vec2(127.1, 311.7))) * 43758.5453);
        float moss = smoothstep(0.125, 0.19, vWp.y) * step(0.35, mh) * step(max(abs(vWp.x), abs(vWp.z)), 5.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.075, 0.15, 0.02), vec3(0.20, 0.30, 0.05), step(0.8, mh)), moss * 0.85); }`).replace('#include <opaque_fragment>', `
      float top = step(-0.3, vWp.y);
      float wet = smoothstep(0.05, -0.07, vWp.y) * top;
      float pool = 0.0;
      for (int k = 0; k < ${NJ}; k++) { vec3 dj = vWp - uJars[k].xyz; pool += uJars[k].w * exp(-(dot(dj.xz, dj.xz) + dj.y * dj.y * 0.7) / 0.85); }
      vec2 dfl = vWp.xz - uFlashPos.xz;
      outgoingLight += top * uPool * pool * (0.22 + 0.9 * wet) + wet * uWet * (1.0 + 6.0 * uFlash * exp(-dot(dfl, dfl) / 30.0));
      outgoingLight += wet * lfRings(vWp.xz) * (vec3(0.09, 0.12, 0.50) + uPool * pool * 1.3);
      outgoingLight += wet * step(0.992, fract(lfH(floor(vWp.xz * 8.0)) + floor(uTimeQ * 4.0) * 0.173)) * vec3(1.0, 0.95, 1.6);
      for (int k = 0; k < 5; k++) { float a = uRing[k].z; float dr = length(vWp.xz - uRing[k].xy);
        outgoingLight += top * smoothstep(0.17, 0.05, abs(dr - 0.3 - a * 2.4)) * (1.0 - a) * (1.0 - a) * step(a, 0.999) * vec3(1.0, 0.5, 2.1); }
      #include <opaque_fragment>`);
    if (!sh.fragmentShader.includes('float wet')) console.error('wet ground: shader chunk not found');
  };
}

// ------------------------------------------------------------------ state
const ROD_K = 0.8, CLOUD_UP = 0.6;     // rods a little shorter, cloud a little higher than the Blender layout: room for the bolts
layout.cloud.center[1] += CLOUD_UP;
for (const b of layout.belly) b[1] += CLOUD_UP;
const rods = layout.rods.map((r, i) => ({ i, base: V(r.base), tip: V(r.base).lerp(V(r.tip), ROD_K), sky: V(r.sky).add(new THREE.Vector3(0, CLOUD_UP, 0)), heat: 0, mats: [] }));
const jars = layout.jars.map((j, k) => ({ k, pos: V(j.pos), scale: j.scale || 1, chain: j.chain, charge: j.chain < 0 ? 0.42 : rand(0.3, 0.7), zap: 0, mat: null, light: null }));
const chainJars = [0, 1, 2, 3].map((c) => jars.filter((j) => j.chain === c));
const paths = layout.paths.map((p) => p.pts.map(V));
const scare = { tip: V(layout.scarecrow.pos).add(new THREE.Vector3(0, 3.0, 0)), heat: 0 };
const state = { flash: 0, t: 0, kv: 0, trans: 0.5, lamp: 0.6, next: 1.2, glowNext: 0.6, strikes: 0, auto: !Q.has('noauto') };
const later = [];
const after = (dt, fn) => later.push({ t: state.t + dt, fn });
const mats = {};
const tethers = [];
let insulatorMats = [], transGlowMat = null, cloud = null, lampBulb = null, doorGlow = null;

// ------------------------------------------------------------------ effects
// lightning: jagged lines one pixel wide, drawn twice for the core and with violet beside them
class Bolt {
  constructor() {
    const mk = (hex, order) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2400 * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.LineBasicMaterial({ color: hex, depthWrite: false, depthTest: false, transparent: true });
      const l = new THREE.LineSegments(g, m);
      l.frustumCulled = false; l.layers.set(FX); l.renderOrder = order; l.visible = false;
      scene.add(l);
      return l;
    };
    this.fringe = mk(0xffffff, 10);
    this.core = mk(0xffffff, 11);
    this.fringe.material.color.setRGB(0.75, 0.22, 1.9);
    this.core.material.color.setRGB(2.3, 2.05, 2.7);
    this.t = 9; this.a = new THREE.Vector3(); this.b = new THREE.Vector3(); this.power = 1;
  }
  static path(a, b, rough, iters) {
    let pts = [a.clone(), b.clone()], disp = a.distanceTo(b) * rough;
    for (let it = 0; it < iters; it++) {
      const n = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const m = pts[i].clone().lerp(pts[i + 1], rand(0.4, 0.6));
        m.addScaledVector(camR, (rand() < 0.5 ? -1 : 1) * rand(0.45, 1) * disp).addScaledVector(camU, rand(-1, 1) * disp * 0.25);
        n.push(m, pts[i + 1]);
      }
      pts = n; disp *= 0.55;
    }
    return pts;
  }
  build(thin) {
    const u = view.upp / view.zoom;
    const main = Bolt.path(this.a, this.b, 0.13, 3);
    const lines = [{ pts: main, core: thin ? [[0, 0]] : [[0, 0], [1, 0]], fringe: thin ? [[1, 0]] : [[-1, 0], [2, 0], [0, 1], [1, -1]] }];
    if (!thin) {
      const nb = this.a.distanceTo(this.b) > 2.4 ? 1 + Math.floor(rand(1.6)) : 0;
      for (let k = 0; k < nb; k++) {
        const s = main[2 + Math.floor(rand(main.length - 4))];
        const e = s.clone().addScaledVector(camR, rand(0.45, 1.1) * (rand() < 0.5 ? -1 : 1)).addScaledVector(camU, -rand(0.7, 1.5));
        lines.push({ pts: Bolt.path(s, e, 0.25, 2), core: [[0, 0]], fringe: [[1, 0], [0, 1]] });
      }
    }
    const fill = (obj, key) => {
      const arr = obj.geometry.attributes.position.array; let n = 0;
      for (const ln of lines) for (const [ox, oy] of ln[key]) for (let i = 0; i < ln.pts.length - 1; i++) {
        for (const p of [ln.pts[i], ln.pts[i + 1]]) {
          arr[n++] = p.x + (camR.x * ox + camU.x * oy) * u; arr[n++] = p.y + (camR.y * ox + camU.y * oy) * u; arr[n++] = p.z + (camR.z * ox + camU.z * oy) * u;
        }
      }
      obj.geometry.setDrawRange(0, n / 3);
      obj.geometry.attributes.position.needsUpdate = true;
    };
    fill(this.fringe, 'fringe'); fill(this.core, 'core');
  }
  fire(a, b, power = 1) { this.a.copy(a); this.b.copy(b); this.t = 0; this.power = power; this.frame = -1; }
  update(dt) {
    this.t += dt;
    const f = Math.floor(this.t / 0.05);                     // redrawn every 1/20 s for the flicker
    const on = this.t < 0.24 && f !== 2;
    this.core.visible = this.fringe.visible = on;
    if (!on) return;
    if (f !== this.frame) { this.frame = f; this.build(f >= 3); }
    const k = f >= 3 ? 0.55 : 1;
    this.core.material.color.setRGB(2.3 * k, 2.05 * k, 2.7 * k);
    this.fringe.material.color.setRGB(0.75 * k, 0.22 * k, 1.9 * k);
  }
}
const bolts = [new Bolt(), new Bolt(), new Bolt()];
let boltIx = 0;

// sparks and pipe pulses: single-pixel points
const SP = 420;
const spGeo = new THREE.BufferGeometry();
spGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SP * 3), 3).setUsage(THREE.DynamicDrawUsage));
spGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SP * 3), 3).setUsage(THREE.DynamicDrawUsage));
spGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(SP), 1).setUsage(THREE.DynamicDrawUsage));
const spMat = new THREE.ShaderMaterial({
  vertexShader: /* glsl */`attribute float aSize; attribute vec3 color; varying vec3 vC; void main(){ vC = color; gl_PointSize = aSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }`,
  depthWrite: false,
});
const spPoints = new THREE.Points(spGeo, spMat);
spPoints.frustumCulled = false; spPoints.layers.set(FX); spPoints.renderOrder = 12;
scene.add(spPoints);
const sparks = [];
function burst(p, n, col, speed = 5, up = 0.6) {
  for (let i = 0; i < n && sparks.length < SP - 40; i++) {
    const a = rand(Math.PI * 2), e = rand(-0.2, 1);
    const v = new THREE.Vector3(Math.cos(a) * (1 - Math.abs(e) * 0.5), e + up, Math.sin(a) * (1 - Math.abs(e) * 0.5)).multiplyScalar(rand(0.35, 1) * speed);
    sparks.push({ p: p.clone(), v, life: rand(0.25, 0.7), age: 0, col, g: 13, size: rand() < 0.25 ? 2 : 1 });
  }
}
const smokeAt = new THREE.Vector3(), lampAt = new THREE.Vector3();
let smokeT = 0, tipT = 1;
function puff() {
  sparks.push({ p: smokeAt.clone().add(new THREE.Vector3(rand(-0.05, 0.05), 0, rand(-0.05, 0.05))), v: new THREE.Vector3(rand(0.12, 0.3), rand(0.5, 0.8), rand(-0.12, 0.05)),
    life: rand(1.6, 2.6), age: 0, col: rand() < 0.5 ? [0.050, 0.046, 0.095] : [0.085, 0.075, 0.14], g: -0.12, size: 3, smoke: true });
}
const pulses = [];
function pulse(pts, done, speed = 9) {
  const len = []; let L = 0;
  for (let i = 0; i < pts.length - 1; i++) { len.push(pts[i].distanceTo(pts[i + 1])); L += len[i]; }
  pulses.push({ pts, len, L, d: 0, speed, done });
}
function pulseAt(pl, d, out) {
  let i = 0;
  while (i < pl.len.length - 1 && d > pl.len[i]) { d -= pl.len[i]; i++; }
  return out.copy(pl.pts[i]).lerp(pl.pts[i + 1], Math.min(1, d / pl.len[i]));
}

// rain: streaks that only fall where the cloud is overhead
const RN = 460;
const rainGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(RN * 6), seed = new Float32Array(RN * 8), end = new Float32Array(RN * 2);
  for (let i = 0; i < RN; i++) {
    const b = layout.belly[Math.floor(rand(layout.belly.length))];
    const x = b[0] + rand(-0.4, 0.4), z = b[2] + rand(-0.4, 0.4), top = b[1] + 0.5, ph = rand(), sp = rand(11, 17);
    for (let e = 0; e < 2; e++) { seed.set([x, z, top, ph + sp * 0.001], (i * 2 + e) * 4); end[i * 2 + e] = e; }
    void pos;
  }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  rainGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
}
const rainMat = new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uFlash: U.uFlash },
  vertexShader: /* glsl */`
    attribute vec4 aSeed; attribute float aEnd; uniform float uTime; varying float vA;
    void main(){
      float span = aSeed.z + 0.3;
      float sp = 11.0 + fract(aSeed.w * 91.7) * 6.0;
      float fall = mod(aSeed.w * span * 3.0 + uTime * sp, span);
      float y = aSeed.z - fall + aEnd * (0.28 + fract(aSeed.w * 37.3) * 0.3);
      vec3 p = vec3(aSeed.x - (aSeed.z - y) * 0.05, y, aSeed.y);
      vA = 0.35 + 0.65 * fract(aSeed.w * 13.1);
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */`uniform float uFlash; varying float vA; void main(){ gl_FragColor = vec4(vec3(0.07, 0.15, 0.55) * vA * (1.0 + uFlash * 3.0), 1.0); }`,
  blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
});
const rain = new THREE.LineSegments(rainGeo, rainMat);
rain.frustumCulled = false; rain.layers.set(FX); rain.renderOrder = 5;
scene.add(rain);

// splashes where drops land: a pixel that hops up for a few frames
const SN = 150;
const splGeo = new THREE.BufferGeometry();
{
  const seed = new Float32Array(SN * 2);
  for (let i = 0; i < SN; i++) { seed[i * 2] = rand(100); seed[i * 2 + 1] = rand(); }
  splGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SN * 3), 3));
  splGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
}
const splMat = new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uFlash: U.uFlash },
  vertexShader: /* glsl */`
    attribute vec2 aSeed; uniform float uTime; varying float vA;
    float h(float n){ return fract(sin(n) * 43758.5453); }
    void main(){
      float t = uTime * 2.2 + aSeed.y;
      float cyc = floor(t), age = fract(t);
      vec2 xz = vec2(h(aSeed.x + cyc * 1.7), h(aSeed.x * 1.3 + cyc * 3.1)) * 11.2 - 5.6;
      vA = step(age, 0.28);
      gl_PointSize = 1.0;
      gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, 0.14 + age * 0.9, xz.y, 1.0);
    }`,
  fragmentShader: /* glsl */`uniform float uFlash; varying float vA; void main(){ if (vA < 0.5) discard; gl_FragColor = vec4(vec3(0.22, 0.34, 0.85) * (1.0 + uFlash * 3.0), 1.0); }`,
  depthWrite: false,
});
const splash = new THREE.Points(splGeo, splMat);
splash.frustumCulled = false; splash.layers.set(FX); splash.renderOrder = 6;
scene.add(splash);

const STN = 64;
const starGeo = new THREE.BufferGeometry();
{
  const a = new Float32Array(STN * 4);
  for (let i = 0; i < STN; i++) a.set([rand(), rand(-1, 1), rand(), rand() < 0.2 ? 1 : rand(0.25, 0.6)], i * 4);
  starGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STN * 3), 3));
  starGeo.setAttribute('aStar', new THREE.BufferAttribute(a, 4));
}
const stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
  uniforms: { uTimeQ: U.uTimeQ, uFlash: U.uFlash, uYaw: { value: 0 } },
  vertexShader: /* glsl */`
    attribute vec4 aStar; uniform float uTimeQ, uYaw, uFlash; varying float vB;
    void main(){
      float tw = 0.6 + 0.4 * sin(uTimeQ * (0.8 + aStar.z * 2.5) + aStar.z * 40.0);
      vB = aStar.w * tw * (1.0 - min(1.0, uFlash * 2.0));
      gl_PointSize = 1.0;
      gl_Position = vec4(fract(aStar.x + uYaw) * 2.0 - 1.0, aStar.y, 0.9995, 1.0);
    }`,
  fragmentShader: /* glsl */`varying float vB; void main(){ if (vB < 0.12) discard; gl_FragColor = vec4(vec3(0.15, 0.18, 0.46) * vB, 1.0); }`,
  depthWrite: false,
}));
stars.frustumCulled = false; stars.layers.set(FX); stars.renderOrder = 1;
scene.add(stars);

// the little arcs alive inside each jar
const ARC = 6;
const arcGeo = new THREE.BufferGeometry();
arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NJ * ARC * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
const arcs = new THREE.LineSegments(arcGeo, new THREE.LineBasicMaterial({ color: 0xffffff, depthWrite: false }));
arcs.material.color.setRGB(2.2, 1.8, 2.6);
arcs.frustumCulled = false; arcs.layers.set(FX); arcs.renderOrder = 8;
scene.add(arcs);
function buildArcs() {
  const arr = arcGeo.attributes.position.array; let n = 0;
  const p = new THREE.Vector3(), q = new THREE.Vector3(), c = new THREE.Vector3();
  const fh = new THREE.Vector3(camF.x, 0, camF.z).normalize();
  for (const j of jars) {
    if (j.charge < 0.28 && j.zap < 0.1) continue;
    const s = j.scale;
    c.copy(j.pos).addScaledVector(fh, 0.42 * s);
    const amp = 0.15 * s * Math.min(1, 0.4 + j.charge);
    q.copy(c).addScaledVector(camR, rand(-1, 1) * amp); q.y += 0.24 * s;
    for (let i = 1; i <= ARC; i++) {
      p.copy(q);
      q.copy(c).addScaledVector(camR, (i % 2 ? 1 : -1) * rand(0.3, 1) * amp); q.y += (0.24 + i * 0.095) * s;
      arr[n++] = p.x; arr[n++] = p.y; arr[n++] = p.z; arr[n++] = q.x; arr[n++] = q.y; arr[n++] = q.z;
    }
  }
  arcGeo.setDrawRange(0, n / 3);
  arcGeo.attributes.position.needsUpdate = true;
}

// ------------------------------------------------------------------ the strike
const skyRay = new THREE.Raycaster();
const skyDir = new THREE.Vector3(), skyP = new THREE.Vector3();
// Where a bolt to `tip` leaves the cloud: straight up the screen from the tip to the first place the cloud covers.
function skyPoint(tip, out) {
  const off = rand(-0.45, 0.45);
  skyDir.copy(camF).negate();
  for (let h = 0.5; h < 10; h += 0.2) {
    skyP.copy(tip).addScaledVector(camU, h).addScaledVector(camR, off * Math.min(1, h / 2.5)).addScaledVector(camF, 30);
    skyRay.set(skyP, skyDir);
    const hit = cloud && skyRay.intersectObject(cloud, false)[0];
    if (hit) return out.copy(hit.point).addScaledVector(camU, 0.55).addScaledVector(camF, 0.4);
  }
  return out.copy(tip).addScaledVector(camU, 5);
}

function fillJar(j, k) {
  j.charge = Math.min(1.35, j.charge + 0.42);
  j.zap = 1;
  state.kv += 40 + Math.floor(rand(60));
  burst(j.pos.clone().add(new THREE.Vector3(0, 1.05 * j.scale, 0)), 7, [1.6, 0.8, 3.2], 2.4, 0.9);
  sound.zap(k);
}

function strike(i, power = 1) {
  const rod = rods[i];
  const sky = skyPoint(rod.tip, new THREE.Vector3());
  cloudMat.uniforms.uSky.value[i].set(sky.x, sky.y, sky.z, 1);
  bolts[boltIx++ % bolts.length].fire(sky, rod.tip, power);
  state.flash = Math.max(state.flash, power);
  U.uFlashPos.value.copy(rod.tip);
  flashLight.position.copy(rod.tip).add(new THREE.Vector3(0.4, 1.4, 0.4));
  view.shake = 0.12;
  rod.heat = 1;
  state.strikes++;
  U.uRing.value[i].set(rod.base.x, rod.base.z, 0);
  burst(rod.tip, 26, [4, 2.6, 1.2], 5.5);
  burst(rod.tip, 10, [3, 2.6, 4], 3.5);
  sound.thunder(power);
  after(0.09, () => { state.flash = Math.max(state.flash, 0.7 * power); });
  const cj = chainJars[i];
  after(0.1, () => pulse(paths[i], () => {
    fillJar(cj[0], 0);
    if (i < 3) pulse(paths[4 + i], () => {
      fillJar(cj[1], 1);
      if (i < 2) pulse(paths[7 + i], () => fillJar(cj[2], 2));
    });
  }));
  if (i === 3) after(0.1, () => pulse(paths[9], () => {
    state.trans = 2.2; sound.surge();
    burst(V(layout.transformer.glow), 10, [1.6, 0.8, 3.2], 2.5);
    pulse(paths[10], () => { state.lamp = 2.4; });
  }));
}

function strikeScarecrow() {
  bolts[boltIx++ % bolts.length].fire(skyPoint(scare.tip, new THREE.Vector3()), scare.tip, 0.8);
  state.flash = Math.max(state.flash, 0.8);
  U.uFlashPos.value.copy(scare.tip);
  flashLight.position.copy(scare.tip).add(new THREE.Vector3(0.5, 1.0, 0.5));
  view.shake = 0.1; scare.heat = 1;
  U.uRing.value[4].set(scare.tip.x, scare.tip.z, 0);
  burst(scare.tip, 22, [4, 2.6, 1.2], 5);
  sound.thunder(0.8);
}

// ------------------------------------------------------------------ load
const gl = new GLTFLoader();
loader.progress(0.05);
gl.load('farm.glb?v=' + __FARM_V__, (g) => {
  const root = g.scene;
  scene.add(root);
  root.updateMatrixWorld(true);
  // [roughness, tint]: nothing is metal (there is no sky to reflect); the tints lift the bake to the concept's values
  const tune = { Ground: [0.8, 3.4], Grass: [0.9, 4.0], Wood: [0.85, 2.4], WoodDark: [0.9, 2.2], Copper: [0.45, 2.3], CopperDark: [0.55, 2.0], Iron: [0.5, 1.5], Pipe: [0.5, 1.5], TransBody: [0.55, 1.4], Rock: [0.9, 1.5] };
  root.traverse((o) => {
    if (/^Rod_\d$/.test(o.name)) o.scale.set(1.25, ROD_K, 1.25);
    if (!o.isMesh) return;
    const top = o.parent && o.parent !== root ? o.parent.name : o.name;
    const mn = o.material.name;
    o.castShadow = true; o.receiveShadow = true;
    if (o.name === 'Cloud') {
      o.geometry.setAttribute('aAO', o.geometry.attributes.color);
      o.material = cloudMat; o.castShadow = o.receiveShadow = false; cloud = o; o.position.y += CLOUD_UP;
    } else if (o.name === 'Puddles') {
      o.material = puddleMat; o.castShadow = false; o.receiveShadow = false;
    } else if (o.name === 'Grass') {
      o.material.side = THREE.DoubleSide; o.castShadow = false; o.material.metalness = 0; o.material.roughness = 0.9;
      o.material.color.multiplyScalar(tune.Grass[1]); mats.Grass = o.material; o.layers.set(3);
      o.material.onBeforeCompile = (sh) => {
        sh.uniforms.uTimeQ = U.uTimeQ;
        sh.vertexShader = 'uniform float uTimeQ;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n float gw = smoothstep(0.03, 0.16, color.g);\n transformed.x += sin(uTimeQ * 2.3 + position.x * 1.7 + position.z * 1.3) * 0.05 * gw;\n transformed.z += cos(uTimeQ * 1.9 + position.x * 1.1) * 0.03 * gw;');
        // every blade takes the light as if it faced straight up, whichever way its triangle happens to face
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
        if (!sh.vertexShader.includes('gw =') || !sh.fragmentShader.includes('vec4(0.0, 1.0, 0.0, 0.0)')) console.error('grass: shader chunk not found');
      };
    } else if (mn === 'JarGlass') {
      const j = jars.find((q) => layout.jars[q.k].name === top);
      o.material = jarMaterial(j.k * 1.37);
      o.castShadow = false;
      j.mat = o.material;
    } else if (mn === 'Insulator') {
      o.material = o.material.clone();
      o.material.emissive.setRGB(0.02, 0.26, 0.52); o.material.emissiveIntensity = 1; o.material.color.setRGB(0.02, 0.12, 0.2); o.scale.set(0.8, 1, 0.8); o.material.metalness = 0; o.material.roughness = 0.25;
      const r = rods.find((q) => layout.rods[q.i].name === top);
      if (r) r.mats.push(o.material);
      insulatorMats.push(o.material);
    } else if (mn === 'TransGlow') {
      transGlowMat = o.material; o.material.emissive.setRGB(0.5, 0.26, 1.0); o.material.color.setRGB(0.2, 0.1, 0.4); o.castShadow = false;
    } else if (tune[mn]) {
      if (!mats[mn]) { o.material.roughness = tune[mn][0]; o.material.metalness = 0; o.material.color.multiplyScalar(tune[mn][1]); mats[mn] = o.material; if (mn === 'Ground') wetGround(o.material); }
      if (mn === 'Copper' && top.startsWith('Rod_')) {
        o.material = o.material.clone();
        const r = rods.find((q) => layout.rods[q.i].name === top);
        r.copper = o.material;
      }
    } else {
      // the scanned props: keep their painted maps, tame the metal so point lights can colour them
      o.material.metalness = 0; o.material.roughness = 0.85; mats[top] = o.material; o.layers.set(2); o.material.color.multiplyScalar({ Truck: 2.5, Shed: 1.8, Scarecrow: 2.3 }[top] || 1);
      if (o.material.normalMap) o.material.normalScale.set(0.8, 0.8);
      if (top === 'Scarecrow') scare.mat = o.material;
    }
  });

  // jar lights
  for (const j of jars) {
    if (j.chain < 0 && j.k !== NJ - 1) continue;             // one light for the whole truck load
    const l = new THREE.PointLight(0x9a5cff, 0, j.chain < 0 ? 3.6 : 3.4, 1.5);
    l.position.copy(j.pos).add(new THREE.Vector3(0, 0.75, 0));
    scene.add(l); j.light = l;
  }
  // shed: a lamp by the door and a lit doorway
  const sp = V(layout.shed.pos);
  lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  lampBulb.position.set(sp.x - 0.59, 1.34, sp.z + 1.44);          // under the gooseneck shade over the door
  lampAt.copy(lampBulb.position);
  // the chimney is the highest point of the shed
  root.traverse((o) => {
    if (!o.isMesh || (o.name !== 'Shed' && o.parent?.name !== 'Shed')) return;
    const pa = o.geometry.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); if (v.y > smokeAt.y) smokeAt.copy(v); }
  });
  smokeAt.y += 0.08;
  scene.add(lampBulb);
  lamp.position.set(sp.x - 0.6, 1.25, sp.z + 1.75);
  inside.position.set(sp.x - 0.6, 0.95, sp.z + 0.45);             // and the room behind the doorway
  transLight.position.copy(V(layout.transformer.glow)).add(new THREE.Vector3(0, 0, 0.5));

  buildRopes(root);
  scene.traverse((o) => { if (o.isLight) o.layers.enableAll(); });
  loader.progress(1);
  resize(); placeCamera();
  renderer.compile(scene, camera);
  started = true;
  loader.ready((withSound) => { if (withSound) { sound.start(); setMute(true); } hintOff(9); });
}, (e) => { if (e.total) loader.progress(0.05 + 0.9 * e.loaded / e.total); }, (err) => { console.error(err); loader.message('Could not load the farm.'); });

// ropes: a band cinched round the cloud, three over the top, and a tether to each corner peg
function buildRopes(root) {
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const [cx, cy, cz] = layout.cloud.center, [ra, rb] = layout.cloud.radii;
  const mat = new THREE.MeshStandardMaterial({ color: 0xc8703c, roughness: 0.9, emissive: 0x4a2010 });
  const add = (pts, r = 0.055, closed = false) => {
    if (pts.length < 2) return;
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', 0.3), Math.max(8, pts.length * 3), r, 5, closed), mat);
    m.castShadow = false; scene.add(m);
    return m;
  };
  const toWorld = (u, w, y) => new THREE.Vector3(cx + (u + w) * 0.7071, y, cz + (-u + w) * 0.7071);
  // band
  const band = [];
  const N = 44, by = cy - 0.55;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const out = toWorld((ra + 4) * Math.cos(a), (rb + 4) * Math.sin(a), by);
    const dir = new THREE.Vector3(cx, by, cz).sub(out).normalize();
    ray.set(out, dir);
    const h = ray.intersectObject(cloud, false)[0];
    if (h) band.push(h.point.clone().addScaledVector(dir, -0.07));
  }
  add(band, 0.06, true);
  // two over the top, crossing; laid along the plot's own axes so they read as arcs from the corner view
  const down = new THREE.Vector3(0, -1, 0);
  const near = (p) => band.reduce((m, q) => (q.distanceTo(p) < m.distanceTo(p) ? q : m));
  const knot = new THREE.SphereGeometry(0.14, 6, 5);
  const knotAt = (p) => { const k = new THREE.Mesh(knot, mat); k.position.copy(p); scene.add(k); };
  for (const [dx, dz, ox, oz] of [[1, 0, 0, -0.5], [0, 1, -0.6, 0]]) {
    const pts = [];
    for (let k = -30; k <= 30; k++) {
      const w = (k / 30) * (ra + 1.5);
      ray.set(new THREE.Vector3(cx + ox + dx * w, cy + 9, cz + oz + dz * w), down);
      const h = ray.intersectObject(cloud, false)[0];
      if (h && h.point.y > by + 0.2) pts.push(h.point.clone().add(new THREE.Vector3(0, 0.07, 0)));
    }
    if (pts.length > 3) {
      const a0 = near(pts[0]), a1 = near(pts[pts.length - 1]);
      pts.unshift(a0); pts.push(a1);
      add(pts, 0.055); knotAt(a0); knotAt(a1);
    }
  }
  // tethers
  for (const pg of layout.pegs) {
    const p = V(pg);
    const k = band.reduce((m, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(m.x - p.x, m.z - p.z) ? b : m));
    tethers.push({ peg: p, mesh: add([p, p.clone().lerp(k, 0.5), k], 0.05) });
    knotAt(k);
  }
}

// ------------------------------------------------------------------ input
let started = false;
const hint = document.getElementById('hint');
if (matchMedia('(pointer: coarse)').matches) hint.textContent = 'TAP A ROD TO CALL A STRIKE \u00b7 DRAG TO TURN';
let hintTimer = 0;
function hintOff(sec) { clearTimeout(hintTimer); hintTimer = setTimeout(() => hint.classList.add('off'), sec * 1000); }
const muteBtn = document.getElementById('mute');
function setMute(on) { muteBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); muteBtn.textContent = on ? 'SOUND ON' : 'SOUND OFF'; }
muteBtn.addEventListener('click', () => {
  const on = muteBtn.getAttribute('aria-pressed') !== 'true';
  if (on) sound.start(); else sound.setOn(false);
  setMute(on);
});
document.getElementById('turnL').addEventListener('click', () => { view.yawTo = Math.round(view.yawTo / 45) * 45 - 45; });
document.getElementById('turnR').addEventListener('click', () => { view.yawTo = Math.round(view.yawTo / 45) * 45 + 45; });
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') view.yawTo = Math.round(view.yawTo / 45) * 45 - 45;
  if (e.key === 'ArrowRight') view.yawTo = Math.round(view.yawTo / 45) * 45 + 45;
  if (e.key === ' ') { e.preventDefault(); strike(Math.floor(rand(4))); }
  if (e.key >= '1' && e.key <= '4') strike(+e.key - 1);
});

const ptr = { down: false, x: 0, y: 0, moved: 0 };
const ndc = new THREE.Vector3();
function screenOf(p) { ndc.copy(p).project(camera); return [(ndc.x * 0.5 + 0.5) * view.W * view.s, (0.5 - ndc.y * 0.5) * view.H * view.s]; }
function nearestRod(x, y) {
  let best = -1, bd = 1e9;
  rods.forEach((r, i) => {
    for (const f of [0.15, 0.5, 0.85, 1]) {
      const [sx, sy] = screenOf(r.base.clone().lerp(r.tip, f));
      const d = Math.hypot(sx - x, sy - y);
      if (d < bd) { bd = d; best = i; }
    }
  });
  const [sx, sy] = screenOf(scare.tip.clone().add(new THREE.Vector3(0, -0.8, 0)));
  if (Math.hypot(sx - x, sy - y) < Math.min(bd, 46)) return -2;
  return best;
}
canvas.addEventListener('pointerdown', (e) => { ptr.down = true; ptr.x = e.clientX; ptr.y = e.clientY; ptr.moved = 0; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!ptr.down) return;
  const dx = e.clientX - ptr.x;
  ptr.moved += Math.abs(dx) + Math.abs(e.clientY - ptr.y);
  if (ptr.moved > 6) { view.yawTo -= dx * 0.35; view.yaw = view.yawTo; }
  ptr.x = e.clientX; ptr.y = e.clientY;
});
canvas.addEventListener('pointerup', (e) => {
  if (!ptr.down) return;
  ptr.down = false;
  if (ptr.moved <= 6 && started) {
    const i = nearestRod(e.clientX, e.clientY);
    if (i === -2) strikeScarecrow(); else if (i >= 0) strike(i);
    state.next = Math.max(state.next, state.t + 1.2);
    hintOff(0.5);
  }
});
canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom = THREE.MathUtils.clamp(view.zoom + (e.deltaY < 0 ? 1 : -1), 1, 3); }, { passive: false });
addEventListener('resize', () => { resize(); });

// ------------------------------------------------------------------ frame
const timer = new THREE.Timer();
timer.connect(document);
const voltsEl = document.getElementById('volts');
let arcT = 0, kvShown = -1;
const tmp = new THREE.Vector3();

function update(dt) {
  state.t += dt;
  const t = state.t;
  U.uTime.value = t;
  U.uTimeQ.value = Math.floor(t * 12) / 12;
  for (let i = later.length - 1; i >= 0; i--) if (later[i].t <= t) { const f = later[i].fn; later.splice(i, 1); f(); }

  // the storm keeps itself busy
  if (state.auto && t > state.next) {
    const r = rand();
    if (r < 0.1) strikeScarecrow();
    else { const i = Math.floor(rand(4)); strike(i); if (rand() < 0.22) after(rand(0.12, 0.3), () => strike((i + 1 + Math.floor(rand(3))) % 4, 0.85)); }
    state.next = t + rand(1.6, 4.2);
  }
  if (t > state.glowNext) {
    const b = layout.belly[Math.floor(rand(layout.belly.length))];
    U.uGlow.value.set(b[0], 0, b[2], rand(0.5, 1.2));
    state.glowNext = t + rand(0.35, 1.5);
    if (rand() < 0.18) sound.rumble();
  }
  U.uGlow.value.w *= Math.exp(-dt / 0.16);
  U.uGlow.value.y = 0;
  // uGlow is (x, _, z, strength) for the shader's .xz / .w
  state.flash *= Math.exp(-dt / 0.1);
  if (state.flash < 0.002) state.flash = 0;
  U.uFlash.value = state.flash;
  flashLight.intensity = state.flash * 28;
  hemi.intensity = HEMI + state.flash * 1.6;
  view.shake = Math.max(0, view.shake - dt);

  for (let i = 0; i < 4; i++) cloudMat.uniforms.uSky.value[i].w = rods[i].heat * rods[i].heat;
  for (const b of bolts) b.update(dt);

  // jars
  let ji = 0;
  for (const j of jars) {
    if (j.chain >= 0) j.charge = Math.max(0.22, j.charge - dt * 0.028);
    else j.charge = 0.42 + 0.06 * Math.sin(t * 1.7 + j.k);
    j.zap *= Math.exp(-dt / 0.12);
    if (j.mat) { j.mat.uniforms.uCharge.value = j.charge; j.mat.uniforms.uZap.value = j.zap; }
    if (j.light) j.light.intensity = (j.chain < 0 ? 4.5 : 4.2) * (0.25 + j.charge) * (1 + j.zap * 1.5) * (0.94 + 0.06 * Math.sin(t * 19 + j.k * 2.1));
    U.uJars.value[ji++].w = j.charge + j.zap;
  }
  arcT -= dt;
  if (arcT <= 0) { arcT = 1 / 14; buildArcs(); }

  // rods cool down
  for (const r of rods) {
    r.heat *= Math.exp(-dt / 0.5);
    if (r.copper) r.copper.emissive.setRGB(0.5 * r.heat, 0.16 * r.heat, 0.04 * r.heat);
    for (const m of r.mats) m.emissiveIntensity = 1 + r.heat * 1.6;
  }
  scare.heat *= Math.exp(-dt / 0.45);
  if (scare.mat) { scare.mat.emissive.setRGB(0.9 * scare.heat, 0.45 * scare.heat, 0.25 * scare.heat); }

  // transformer and lamp
  state.trans += (0.55 - state.trans) * (1 - Math.exp(-dt / 0.9));
  state.lamp += (0.75 - state.lamp) * (1 - Math.exp(-dt / 1.3));
  const hum = 0.9 + 0.1 * Math.sin(t * 31) * Math.sin(t * 2.3);
  if (transGlowMat) transGlowMat.emissiveIntensity = 2.6 * state.trans * hum;
  transLight.intensity = 9 * state.trans * hum;
  const lf = 0.92 + 0.08 * Math.sin(t * 13.7) * Math.sin(t * 5.1);
  lamp.intensity = 20 * state.lamp * lf;
  inside.intensity = 16 * state.lamp * lf;
  if (lampBulb) lampBulb.material.color.setRGB(4.5 * state.lamp * lf, 2.6 * state.lamp * lf, 0.9 * state.lamp);

  // chimney smoke, a crackle at an idle rod tip now and then
  smokeT -= dt;
  if (smokeT <= 0 && smokeAt.y > 0) { smokeT = rand(0.14, 0.26); puff(); }
  tipT -= dt;
  if (tipT <= 0) { tipT = rand(0.25, 0.9); const r = rods[Math.floor(rand(4))]; burst(r.tip, 2, [0.5, 1.8, 2.6], 1.6, 0.3); }
  for (const r of U.uRing.value) r.z = Math.min(1, r.z + dt / 0.55);
  // the sky jumps a step or two on a strike (whole palette steps, so it never dithers)
  if (CALM) view.shake = 0;
  if (!CALM && state.flash > 0.5) pipe.bg.setRGB(0.0082, 0.0058, 0.0986); else if (!CALM && state.flash > 0.16) pipe.bg.setRGB(0.0037, 0.0037, 0.0376); else pipe.bg.setHex(0x0b0a23);
  stars.material.uniforms.uYaw.value = view.yaw / 720;

  // sparks and pulses share one point cloud
  const pos = spGeo.attributes.position.array, col = spGeo.attributes.color.array, siz = spGeo.attributes.aSize.array;
  let n = 0;
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.age += dt;
    if (s.age > s.life || s.p.y < -0.1) { sparks.splice(i, 1); continue; }
    s.v.y -= s.g * dt; s.p.addScaledVector(s.v, dt);
    if (s.smoke) { s.size = s.age / s.life < 0.35 ? 2 : s.age / s.life < 0.75 ? 3 : 1; s.v.x += dt * 0.25; }
    const k = s.smoke ? 1 : 1 - s.age / s.life;
    pos[n * 3] = s.p.x; pos[n * 3 + 1] = s.p.y; pos[n * 3 + 2] = s.p.z;
    col[n * 3] = s.col[0] * k; col[n * 3 + 1] = s.col[1] * k; col[n * 3 + 2] = s.col[2] * k;
    siz[n++] = s.size;
  }
  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i];
    p.d += p.speed * dt;
    if (p.d >= p.L) { pulses.splice(i, 1); p.done && p.done(); continue; }
    for (let k = 0; k < 4 && n < SP; k++) {
      pulseAt(p, Math.max(0, p.d - k * 0.16), tmp);
      pos[n * 3] = tmp.x; pos[n * 3 + 1] = tmp.y + 0.1; pos[n * 3 + 2] = tmp.z;
      const f = 1 - k * 0.24;
      col[n * 3] = 3.2 * f; col[n * 3 + 1] = 2.4 * f; col[n * 3 + 2] = 4.6 * f;
      siz[n++] = k === 0 ? 3 : 2;
    }
  }
  if (lampAt.y > 0) for (let m = 0; m < 3 && n < SP; m++) {
    const a = state.t * (2.1 + m * 0.7) + m * 2.1, rr = 0.22 + 0.1 * Math.sin(state.t * 1.3 + m);
    pos[n * 3] = lampAt.x + Math.cos(a) * rr; pos[n * 3 + 1] = lampAt.y - 0.05 + 0.14 * Math.sin(a * 1.7 + m); pos[n * 3 + 2] = lampAt.z + 0.12 + Math.sin(a) * rr * 0.6;
    col[n * 3] = 1.5; col[n * 3 + 1] = 1.15; col[n * 3 + 2] = 0.6; siz[n++] = 1;
  }
  spGeo.setDrawRange(0, n);
  spGeo.attributes.position.needsUpdate = spGeo.attributes.color.needsUpdate = spGeo.attributes.aSize.needsUpdate = true;

  // camera
  if (!ptr.down) view.yaw += (view.yawTo - view.yaw) * (1 - Math.exp(-dt / 0.14));
  const kv = Math.round(state.kv);
  if (kv !== kvShown) { kvShown = kv; voltsEl.textContent = kv.toLocaleString('en-US'); }
}

function frame(ts) {
  timer.update(ts);
  if (!started) return;
  const dt = Math.min(0.05, timer.getDelta());
  if (!hold) update(dt);
  placeCamera();
  pipe.render(scene, camera);
}
let hold = false;
resize();
renderer.setAnimationLoop(frame);

// test hooks: step the sim by hand, strike on demand
window.__farm = {
  state, view, strike, strikeScarecrow, sound, scare, hintOff, pipe, jars, rods, scene, camera, renderer, lamp, key, hemi, rim, cloudMat, puddleMat, U, mats, TARGET, THREE, flashLight, transLight, inside,
  hold(v) { hold = v; },
  step(dt, n = 1) { for (let i = 0; i < n; i++) update(dt); placeCamera(); pipe.render(scene, camera); },
};
