// The pixel-art picture: the scene is drawn small, outlined from depth and normals, given a low-res glow,
// then every pixel is snapped to the concept's palette with an ordered dither. The canvas itself is the
// small picture; CSS scales it up by a whole number.
import * as THREE from 'three';

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const OUTLINE_FS = /* glsl */`
uniform sampler2D tColor, tDepth, tNormal;
uniform vec2 uTexel; uniform float uRange;
varying vec2 vUv;
float ld(vec2 uv){ return texture2D(tDepth, uv).r * uRange; }
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  float d = ld(vUv);
  vec3 n = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
  float de = 0.0;
  // the line goes on the far side of an edge, so thin things (rails, masts, ropes) keep their own colour
  de = max(de, d - ld(vUv + vec2( uTexel.x, 0.0)));
  de = max(de, d - ld(vUv + vec2(-uTexel.x, 0.0)));
  de = max(de, d - ld(vUv + vec2(0.0,  uTexel.y)));
  de = max(de, d - ld(vUv + vec2(0.0, -uTexel.y)));
  float sil = step(0.42, de);
  float ne = 0.0;
  vec2 o1 = vec2(-uTexel.x, 0.0), o2 = vec2(0.0, uTexel.y);
  float d1 = ld(vUv + o1), d2 = ld(vUv + o2);
  if (abs(d1 - d) < 0.3) ne = max(ne, 1.0 - dot(n, texture2D(tNormal, vUv + o1).xyz * 2.0 - 1.0));
  if (abs(d2 - d) < 0.3) ne = max(ne, 1.0 - dot(n, texture2D(tNormal, vUv + o2).xyz * 2.0 - 1.0));
  float crease = step(0.4, ne) * (1.0 - sil);
  float lum = max(c.r, max(c.g, c.b));
  float keep = 1.0 - smoothstep(1.2, 2.4, lum);
  vec3 col = mix(c, c * vec3(0.22, 0.18, 0.34), sil * keep);
  col = mix(col, col * vec3(0.55, 0.5, 0.65), crease * keep);
  gl_FragColor = vec4(col, 1.0);
  gl_FragDepth = texture2D(tDepth, vUv).r;
}`;

const BRIGHT_FS = /* glsl */`
uniform sampler2D tColor; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(0.75, 1.7, m), 1.0);
}`;

const BLUR_FS = /* glsl */`
uniform sampler2D tColor; uniform vec2 uDir; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb * 0.227;
  c += (texture2D(tColor, vUv + uDir * 1.385).rgb + texture2D(tColor, vUv - uDir * 1.385).rgb) * 0.316;
  c += (texture2D(tColor, vUv + uDir * 3.231).rgb + texture2D(tColor, vUv - uDir * 3.231).rgb) * 0.0703;
  gl_FragColor = vec4(c, 1.0);
}`;

const finalFS = (n) => /* glsl */`
uniform sampler2D tColor, tBloom;
uniform vec3 uPal[${n}];
uniform float uBloom, uExposure, uDither, uRaw, uSat;
uniform vec2 uGlowAt; uniform float uGlowAmt;
varying vec2 vUv;
float bayer(vec2 p){
  int x = int(mod(p.x, 4.0)), y = int(mod(p.y, 4.0));
  float m[16] = float[16](0.,8.,2.,10., 12.,4.,14.,6., 3.,11.,1.,9., 15.,7.,13.,5.);
  return (m[x + y * 4] + 0.5) / 16.0;
}
void main(){
  vec3 c = texture2D(tColor, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
  // a faint pool of storm light behind the cloud, so the island is not cut out of flat black
  vec2 g = (vUv - uGlowAt) * vec2(1.0, 1.35);
  c += vec3(0.05, 0.03, 0.14) * uGlowAmt * smoothstep(0.55, 0.0, length(g));
  c = 1.0 - exp(-c * uExposure);
  c = pow(c, vec3(1.0 / 2.2));
  c = clamp(mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, uSat), 0.0, 1.0);
  if (uRaw > 0.5) { gl_FragColor = vec4(c, 1.0); return; }
  float d1 = 1e9, d2 = 1e9; vec3 c1 = uPal[0], c2 = uPal[0];
  for (int i = 0; i < ${n}; i++) {
    vec3 dv = (c - uPal[i]) * vec3(0.9, 1.2, 0.8);
    float d = dot(dv, dv);
    if (d < d1) { d2 = d1; c2 = c1; d1 = d; c1 = uPal[i]; }
    else if (d < d2) { d2 = d; c2 = uPal[i]; }
  }
  float a = sqrt(d1), b = sqrt(d2);
  float t = a / (a + b + 1e-6);
  float amt = smoothstep(0.33, 0.5, t) * 0.5 * uDither;
  gl_FragColor = vec4(bayer(gl_FragCoord.xy) < amt ? c2 : c1, 1.0);
}`;

export class PixelPipeline {
  constructor(renderer, palette) {
    this.r = renderer;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(tri, null);
    this.quad.frustumCulled = false;
    this.qs = new THREE.Scene();
    this.qs.add(this.quad);
    this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    // layer 2 = scanned props: their surface is too busy for crease lines, so they go into the normal pass flat
    this.flatMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.5, 0.5, 1.0, THREE.LinearSRGBColorSpace), side: THREE.DoubleSide });
    const sm = (fs, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...extra });
    this.outline = sm(OUTLINE_FS, { tColor: { value: null }, tDepth: { value: null }, tNormal: { value: null }, uTexel: { value: new THREE.Vector2() }, uRange: { value: 100 } },
      { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    this.bright = sm(BRIGHT_FS, { tColor: { value: null } });
    this.blur = sm(BLUR_FS, { tColor: { value: null }, uDir: { value: new THREE.Vector2() } });
    const pal = palette.map((h) => { const c = new THREE.Color(); c.setStyle(h, THREE.SRGBColorSpace); const s = c.clone().convertLinearToSRGB(); return new THREE.Vector3(s.r, s.g, s.b); });
    this.final = sm(finalFS(pal.length), {
      tColor: { value: null }, tBloom: { value: null }, uPal: { value: pal }, uBloom: { value: 0.55 }, uExposure: { value: 1.35 },
      uDither: { value: 1.0 }, uRaw: { value: 0 }, uSat: { value: 1.25 }, uGlowAt: { value: new THREE.Vector2(0.5, 0.62) }, uGlowAmt: { value: 0.0 },
    });
    this.bg = new THREE.Color(0x0b0a23);
    this.setSize(8, 8);
  }

  setSize(w, h) {
    this.w = w; this.h = h;
    for (const k of ['rtScene', 'rtNormal', 'rtComp', 'rtB1', 'rtB2']) this[k]?.dispose();
    const mk = (W, H, depth, filter) => {
      const o = { type: THREE.HalfFloatType, minFilter: filter, magFilter: filter, depthBuffer: depth, generateMipmaps: false };
      if (depth) o.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
      return new THREE.WebGLRenderTarget(W, H, o);
    };
    this.rtScene = mk(w, h, true, THREE.NearestFilter);
    this.rtNormal = mk(w, h, true, THREE.NearestFilter);
    this.rtComp = mk(w, h, true, THREE.NearestFilter);
    const bw = Math.ceil(w / 2), bh = Math.ceil(h / 2);
    this.rtB1 = mk(bw, bh, false, THREE.LinearFilter);
    this.rtB2 = mk(bw, bh, false, THREE.LinearFilter);
    this.outline.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.qs, this.qc);
  }

  render(scene, camera) {
    const r = this.r;
    r.shadowMap.needsUpdate = true;          // once a frame, in the solids pass; the later passes reuse it
    // 1. solids, lit
    camera.layers.set(0); camera.layers.enable(2);
    r.setRenderTarget(this.rtScene);
    r.setClearColor(this.bg, 1);
    r.clear();
    r.render(scene, camera);
    // 2. their normals
    const bgWas = scene.background;
    camera.layers.set(0);
    scene.overrideMaterial = this.normalMat;
    r.setRenderTarget(this.rtNormal);
    r.setClearColor(0x8080ff, 1);
    r.clear();
    r.render(scene, camera);
    camera.layers.set(2);
    scene.overrideMaterial = this.flatMat;
    r.render(scene, camera);
    scene.overrideMaterial = null;
    scene.background = bgWas;
    // 3. outlines; depth carried across so effects can hide behind things
    const o = this.outline.uniforms;
    o.tColor.value = this.rtScene.texture; o.tDepth.value = this.rtScene.depthTexture; o.tNormal.value = this.rtNormal.texture;
    o.uRange.value = camera.far - camera.near;
    r.setRenderTarget(this.rtComp);
    r.clear();
    this.pass(this.outline, this.rtComp);
    // 4. grass (layer 3: lit, but a line round every blade would turn it black), then effects (bolts, rain, sparks)
    r.setRenderTarget(this.rtComp);
    camera.layers.set(3);
    r.render(scene, camera);
    camera.layers.set(1);
    r.render(scene, camera);
    camera.layers.set(0);
    // 5. glow
    this.bright.uniforms.tColor.value = this.rtComp.texture;
    this.pass(this.bright, this.rtB1);
    const tx = 1 / this.rtB1.width, ty = 1 / this.rtB1.height;
    for (const k of [1, 1.7]) {
      this.blur.uniforms.tColor.value = this.rtB1.texture; this.blur.uniforms.uDir.value.set(tx * k, 0);
      this.pass(this.blur, this.rtB2);
      this.blur.uniforms.tColor.value = this.rtB2.texture; this.blur.uniforms.uDir.value.set(0, ty * k);
      this.pass(this.blur, this.rtB1);
    }
    // 6. palette
    this.final.uniforms.tColor.value = this.rtComp.texture;
    this.final.uniforms.tBloom.value = this.rtB1.texture;
    this.pass(this.final, null);
  }
}
