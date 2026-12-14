// Home: the TWAX coin assembles from gold particles sampled from the real logo,
// then becomes a solid enamel-and-silver coin that follows the pointer.
// Scroll progress pulls the coin face-on and dives the camera toward the sparkle.
import { THREE, Stage, loadEnv, makeCoin, sampleImage, clamp, smooth, lerp } from '../three-kit.js';

const VERT = `
attribute vec3 aStart; attribute vec3 aColor; attribute float aRand;
uniform float uProg, uTime, uScale, uWorld;
varying vec3 vColor; varying float vLand;
void main(){
  float p = clamp(uProg*1.55 - aRand*0.55, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - p, 3.0);
  vec3 pos = mix(aStart, position, e);
  float sw = 1.0 - e;
  pos.x += sin(uTime*1.3 + aRand*40.0)*0.18*sw;
  pos.y += cos(uTime*1.1 + aRand*31.0)*0.18*sw;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uWorld * uScale * (1.0 + sw*1.6) / -mv.z;
  vColor = mix(vec3(0.89,0.78,0.21), aColor, smoothstep(0.7,1.0,e));
  vLand = e;
}`;
const FRAG = `
uniform float uFade;
varying vec3 vColor; varying float vLand;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.2, d);
  gl_FragColor = vec4(vColor, a * uFade);
}`;

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced, exposure: 1.05 });
  const { scene, camera } = st;
  camera.position.set(0, 0, 5.2);
  await loadEnv(st, 'studio', { intensity: 1.7 });

  scene.add(new THREE.AmbientLight(0xffffff, 0.2));
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(3, 4, 5); scene.add(key);
  const rimL = new THREE.DirectionalLight(0xe2c736, 1.2); rimL.position.set(-4, -1, -2); scene.add(rimL);

  const holder = new THREE.Group(); scene.add(holder);
  const spin = new THREE.Group(); holder.add(spin);
  const coin = makeCoin();
  coin.visible = false;
  spin.add(coin);
  const T = coin.userData.thickness;

  // particles from the logo
  const { pts, cols } = await sampleImage('assets/img/coin-512.png', 2, 300);
  const n = pts.length / 2;
  const pos = new Float32Array(n * 3), start = new Float32Array(n * 3), col = new Float32Array(n * 3), rnd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = pts[i * 2]; pos[i * 3 + 1] = pts[i * 2 + 1]; pos[i * 3 + 2] = T / 2 + 0.004;
    const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1), r = 2.4 + Math.random() * 3.2;
    start[i * 3] = r * Math.sin(b) * Math.cos(a); start[i * 3 + 1] = r * Math.sin(b) * Math.sin(a) * 0.7; start[i * 3 + 2] = r * Math.cos(b) - 1;
    col.set([cols[i * 3], cols[i * 3 + 1], cols[i * 3 + 2]], i * 3);
    rnd[i] = Math.random();
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pg.setAttribute('aStart', new THREE.BufferAttribute(start, 3));
  pg.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  pg.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
  const pu = { uProg: { value: reduced ? 1 : 0 }, uTime: { value: 0 }, uScale: { value: 600 }, uWorld: { value: 0.017 }, uFade: { value: 1 } };
  const pm = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: pu, transparent: true, depthWrite: false });
  const points = new THREE.Points(pg, pm);
  points.frustumCulled = false;
  spin.add(points);

  // ambient gold dust
  const dn = 260, dpos = new Float32Array(dn * 3);
  for (let i = 0; i < dn; i++) { dpos[i * 3] = (Math.random() - 0.5) * 9; dpos[i * 3 + 1] = (Math.random() - 0.5) * 5; dpos[i * 3 + 2] = (Math.random() - 0.5) * 4 - 1; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xe2c736, size: 0.018, transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(dust);

  let layout = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => {
    pu.uScale.value = (h * st.renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const visH = 2 * 5.2 * Math.tan((camera.fov * Math.PI) / 360), visW = visH * (w / h);
    layout = w / h > 1.05 ? { x: visW * 0.25, y: 0.02, s: 0.86 } : { x: 0, y: visH * 0.27, s: Math.min(0.66, visW / 3.4) };
  };
  st.resize();

  let born = reduced ? 1 : 0, live = reduced ? 1 : 0, fade = reduced ? 0 : 1;
  if (reduced) { coin.visible = true; points.visible = false; }
  const sparkleLocal = new THREE.Vector3(0.543, 0.012, T / 2);

  st.onTick((dt, t) => {
    pu.uTime.value = t;
    if (born < 1) { born = Math.min(1, born + dt / 2.8); pu.uProg.value = born; }
    if (born >= 1 && !coin.visible) coin.visible = true;
    if (born >= 1 && fade > 0) { fade = Math.max(0, fade - dt / 0.7); pu.uFade.value = fade; if (!fade) points.visible = false; }
    if (born >= 1) live = Math.min(1, live + dt / 1.6);
    const p = st.progress; // 0..1 dive
    const settle = smooth(0, 0.45, p);
    const idle = live * (1 - settle);
    spin.rotation.y = lerp(spin.rotation.y, (Math.sin(t * 0.45) * 0.32 + st.pointer.x * 0.5) * idle, 0.08);
    spin.rotation.x = lerp(spin.rotation.x, (-st.pointer.y * 0.28 + Math.sin(t * 0.33) * 0.07) * idle, 0.08);
    holder.position.x = lerp(layout.x, -0.54 * smooth(0.25, 1, p), settle);
    holder.position.y = lerp(layout.y + Math.sin(t * 0.8) * 0.04 * (1 - settle), -0.012 * smooth(0.25, 1, p), settle);
    holder.scale.setScalar(lerp(layout.s, 1, settle));
    camera.position.z = lerp(5.2, 1.15, smooth(0.2, 1, p) ** 1.4);
    dust.rotation.y = t * 0.02; dust.position.y = Math.sin(t * 0.2) * 0.1;
  });

  const v = new THREE.Vector3();
  return {
    start: () => st.start(),
    stop: () => st.stop(),
    setProgress: (p) => st.setProgress(clamp(p)),
    // where the sparkle and coin are on screen, for the HTML portal overlay
    probe() {
      holder.updateMatrixWorld(true);
      const sp = st.toScreen(v.copy(sparkleLocal).applyMatrix4(spin.matrixWorld));
      const c = st.toScreen(v.set(0, 0, T / 2).applyMatrix4(spin.matrixWorld));
      const e = st.toScreen(v.set(1, 0, T / 2).applyMatrix4(spin.matrixWorld));
      return { sx: sp.x, sy: sp.y, cx: c.x, cy: c.y, r: Math.hypot(e.x - c.x, e.y - c.y) };
    },
    born: () => born,
    onFrame: (fn) => { st.afterFrame = fn; },
  };
}
