// Shared Three.js toolkit: stage (renderer + loop + resize + pointer),
// HDRI environment, and the TWAX coin built from the real logo.
import * as THREE from 'three';
export { THREE };

export const GOLD = new THREE.Color('#e2c736');
export const SILVER = new THREE.Color('#c6c8ca');

export class Stage {
  constructor(canvas, { fov = 35, near = 0.05, far = 200, dpr = 1.75, alpha = true, reduced = false, exposure = 1 } = {}) {
    this.canvas = canvas;
    this.reduced = reduced;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, dpr));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(fov, 1, near, far);
    this.clock = new THREE.Clock(false);
    this.time = 0;
    this.ticks = [];
    this.running = false;
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.progress = 0;
    this._onPM = (e) => { this.pointer.tx = (e.clientX / innerWidth) * 2 - 1; this.pointer.ty = -((e.clientY / innerHeight) * 2 - 1); };
    addEventListener('pointermove', this._onPM, { passive: true });
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas.parentElement);
    this.resize();
  }
  resize() {
    const p = this.canvas.parentElement;
    const w = Math.max(1, p.clientWidth), h = Math.max(1, p.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.w = w; this.h = h;
    this.onResize?.(w, h);
    if (!this.running) this.render();
  }
  onTick(fn) { this.ticks.push(fn); }
  render() { this.renderer.render(this.scene, this.camera); }
  frame(dt) {
    const k = 1 - Math.pow(0.001, dt);
    this.pointer.x += (this.pointer.tx - this.pointer.x) * k * 0.9;
    this.pointer.y += (this.pointer.ty - this.pointer.y) * k * 0.9;
    for (const f of this.ticks) f(dt, this.time);
    this.camera.updateMatrixWorld();
    this.render();
    this.afterFrame?.();
  }
  start() {
    if (this.reduced) { this.frame(0); return; }
    if (this.running) return;
    this.running = true; this.clock.start();
    const loop = () => {
      if (!this.running) return;
      const dt = Math.min(this.clock.getDelta(), 1 / 20);
      this.time += dt;
      this.frame(dt);
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }
  stop() { this.running = false; cancelAnimationFrame(this._raf); this.clock.stop(); }
  setProgress(p) { this.progress = p; if (!this.running) this.frame(0); }
  // screen position (css px, relative to canvas) of a world point
  toScreen(v3) {
    const v = v3.clone().project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, z: v.z };
  }
}

const envCache = new Map();
export function loadEnv(stage, name = 'studio', { background = false, intensity = 1.6 } = {}) {
  const key = name;
  let p = envCache.get(key);
  if (!p) {
    // real photographed studio/warehouse panoramas (Poly Haven, CC0), stored as JPG
    p = new THREE.TextureLoader().loadAsync(`assets/hdri/${name}.jpg`).then((tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    });
    envCache.set(key, p);
  }
  return p.then((tex) => {
    const pm = new THREE.PMREMGenerator(stage.renderer);
    const rt = pm.fromEquirectangular(tex);
    stage.scene.environment = rt.texture;
    stage.scene.environmentIntensity = intensity;
    if (background) stage.scene.background = rt.texture;
    pm.dispose();
    return rt.texture;
  });
}

const texLoader = new THREE.TextureLoader();
const texCache = new Map();
export function tex(url, { srgb = true, repeat = false } = {}) {
  if (texCache.has(url)) return texCache.get(url);
  const t = texLoader.load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  texCache.set(url, t);
  return t;
}
export function texAsync(url, opts) {
  return new Promise((res, rej) => {
    const t = texLoader.load(url, (tt) => { if (opts?.srgb !== false) tt.colorSpace = THREE.SRGBColorSpace; tt.anisotropy = 8; res(tt); }, undefined, rej);
  });
}

// reeded silver edge with gold tick marks, like the drawn rim
function edgeTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 64);
  grd.addColorStop(0, '#9da0a4'); grd.addColorStop(0.5, '#e6e8ea'); grd.addColorStop(1, '#8e9195');
  g.fillStyle = grd; g.fillRect(0, 0, 2048, 64);
  for (let x = 0; x < 2048; x += 8) { g.fillStyle = x % 16 ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.25)'; g.fillRect(x, 0, 2, 64); }
  for (let x = 4; x < 2048; x += 32) { g.fillStyle = '#e2c736'; g.fillRect(x, 14, 3, 36); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

/**
 * The TWAX coin. Faces carry the real logo; edge is reeded silver with gold ticks.
 * Faces point along +Z / -Z. Radius 1.
 */
export function makeCoin({ thickness = 0.14, faceUrl = 'assets/img/coin-face.webp', segments = 160 } = {}) {
  const g = new THREE.Group();
  const face = tex(faceUrl);
  // faces show the logo exactly as drawn; a moving gloss layer gives the enamel its shine
  const faceMat = new THREE.MeshBasicMaterial({ map: face, transparent: true, alphaTest: 0.5, color: 0xeeeeee });
  const sheenU = { uTime: { value: 0 }, uAng: { value: 0 } };
  const sheenMat = new THREE.ShaderMaterial({
    uniforms: sheenU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uTime, uAng;
      void main(){ vec2 p = vUv - 0.5; if (length(p) > 0.49) discard;
        vec2 d = normalize(vec2(cos(0.7), sin(0.7)));
        float off = sin(uTime*0.35)*0.35 + uAng*0.9;
        float band = exp(-pow((dot(p, d) - off) * 7.0, 2.0));
        float soft = exp(-pow(length(p - vec2(-0.18, 0.2)) * 2.6, 2.0)) * 0.35;
        gl_FragColor = vec4(vec3(1.0), (band * 0.16 + soft * 0.12)); }`,
  });
  const edgeMat = new THREE.MeshStandardMaterial({ map: edgeTexture(), metalness: 1, roughness: 0.3, envMapIntensity: 1.25 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#d4d6d8', metalness: 1, roughness: 0.22, envMapIntensity: 1.4 });
  const R = 0.985;
  const side = new THREE.Mesh(new THREE.CylinderGeometry(R, R, thickness, segments, 1, true), edgeMat);
  side.rotation.x = Math.PI / 2;
  g.add(side);
  const fg = new THREE.CircleGeometry(1, segments);
  const front = new THREE.Mesh(fg, faceMat); front.position.z = thickness / 2 + 0.001; g.add(front);
  const back = new THREE.Mesh(fg, faceMat); back.position.z = -thickness / 2 - 0.001; back.rotation.y = Math.PI; g.add(back);
  const sh1 = new THREE.Mesh(fg, sheenMat); sh1.position.z = thickness / 2 + 0.003; sh1.renderOrder = 2; g.add(sh1);
  const sh2 = new THREE.Mesh(fg, sheenMat); sh2.position.z = -thickness / 2 - 0.003; sh2.rotation.y = Math.PI; sh2.renderOrder = 2; g.add(sh2);
  // keep the gloss moving with time and with how the coin is turned
  sh1.onBeforeRender = () => { sheenU.uTime.value = performance.now() / 1000; const e = new THREE.Euler().setFromQuaternion(g.getWorldQuaternion(new THREE.Quaternion())); sheenU.uAng.value = e.y * 0.6 + e.x * 0.4; };
  // inner caps so the coin never looks hollow through the alpha edge
  const capMat = new THREE.MeshStandardMaterial({ color: '#111', metalness: 0.4, roughness: 0.6 });
  const cap = new THREE.Mesh(new THREE.CircleGeometry(R - 0.004, segments), capMat); cap.position.z = thickness / 2 - 0.002; g.add(cap);
  const cap2 = cap.clone(); cap2.position.z = -thickness / 2 + 0.002; cap2.rotation.y = Math.PI; g.add(cap2);
  const rimGeo = new THREE.TorusGeometry(R, 0.022, 12, segments);
  const r1 = new THREE.Mesh(rimGeo, rimMat); r1.position.z = thickness / 2; g.add(r1);
  const r2 = new THREE.Mesh(rimGeo, rimMat); r2.position.z = -thickness / 2; g.add(r2);
  g.userData = { thickness, faceMat, edgeMat, rimMat, front, back };
  return g;
}

// plain metal disc (no logo) — for stacks, baskets, piles
export function coinGeometry(thickness = 0.12, seg = 64) {
  const geo = new THREE.CylinderGeometry(1, 1, thickness, seg);
  geo.rotateX(Math.PI / 2);
  return geo;
}
export const metal = (color = '#c6c8ca', rough = 0.28, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: rough, ...extra });

// sample the coin logo into points (for particle builds)
export function sampleImage(url, step = 4, size = 360) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = size;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, size, size);
      const d = g.getImageData(0, 0, size, size).data;
      const pts = [], cols = [];
      for (let y = 0; y < size; y += step) for (let x = 0; x < size; x += step) {
        const i = (y * size + x) * 4;
        if (d[i + 3] < 140) continue;
        pts.push((x / size) * 2 - 1, -((y / size) * 2 - 1));
        cols.push(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
      }
      res({ pts, cols });
    };
    img.onerror = rej;
    img.src = url;
  });
}

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
