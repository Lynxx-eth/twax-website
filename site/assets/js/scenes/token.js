// Token: the supply as a stack of seven discs, one per allocation, thickness by share.
// Scroll pulls the stack apart (exploded view) so each slice can be labelled.
import { THREE, Stage, loadEnv, tex, clamp, smooth, lerp } from '../three-kit.js';

export const ALLOC = [
  { name: 'Public launch and liquidity', amt: '400,000,000', pct: 40, color: '#e2c736', metal: 1, rough: 0.25 },
  { name: 'Community rewards', amt: '200,000,000', pct: 20, color: '#c6c8ca', metal: 1, rough: 0.22 },
  { name: 'Ecosystem development', amt: '150,000,000', pct: 15, color: '#2a2a2a', metal: 0.6, rough: 0.35 },
  { name: 'Treasury', amt: '100,000,000', pct: 10, color: '#a8931f', metal: 1, rough: 0.3 },
  { name: 'Founder and team', amt: '50,000,000', pct: 5, color: '#8d9094', metal: 1, rough: 0.3 },
  { name: 'Strategic partnerships', amt: '50,000,000', pct: 5, color: '#e9eaeb', metal: 1, rough: 0.18 },
  { name: 'Reserve', amt: '50,000,000', pct: 5, color: '#151515', metal: 0.5, rough: 0.4 },
];

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 1.9, 9.2);
  camera.lookAt(0, 0, 0);
  await loadEnv(st, 'studio', { intensity: 1.6 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.15));
  const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(4, 6, 3); scene.add(dl);

  const root = new THREE.Group(); scene.add(root);
  const stack = new THREE.Group(); root.add(stack);
  stack.rotation.x = 0.12;
  const discs = [];
  let y = 0;
  const thick = ALLOC.map((a) => 0.07 + a.pct * 0.0105);
  const total = thick.reduce((s, t) => s + t, 0);
  ALLOC.forEach((a, i) => {
    const t = thick[i];
    const geo = new THREE.CylinderGeometry(1, 1, t, 128);
    const mat = new THREE.MeshStandardMaterial({ color: a.color, metalness: a.metal, roughness: a.rough });
    const m = new THREE.Mesh(geo, mat);
    // gold rim line on every slice edge
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.012, 8, 128), new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.2 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = t / 2; m.add(ring);
    const g = new THREE.Group(); g.add(m);
    const base = total / 2 - y - t / 2; y += t;
    g.userData = { base, t };
    stack.add(g); discs.push(g);
  });
  // the logo sits on top of the stack
  const top = new THREE.Mesh(new THREE.CircleGeometry(0.985, 128), new THREE.MeshBasicMaterial({ map: tex('assets/img/coin-face.webp'), transparent: true, alphaTest: 0.5 }));
  top.rotation.x = -Math.PI / 2; top.position.y = discs[0].userData.t / 2 + 0.002;
  discs[0].add(top);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.45, y: 0, s: 0.95 } : { x: 0, y: 1.3, s: 0.66 }; };
  st.resize();

  st.onTick((dt, t) => {
    const p = reduced ? 1 : st.progress;
    const e = smooth(0.05, 0.75, p);
    const gap = 0.3;
    discs.forEach((d, i) => {
      const off = (i - (discs.length - 1) / 2) * gap * e;
      d.position.y = d.userData.base - off;
      d.rotation.y = e * (i - 3) * 0.12 + Math.sin(t * 0.5 + i) * 0.02 * e;
    });
    root.rotation.y = t * 0.15 + st.pointer.x * 0.35;
    root.rotation.x = -st.pointer.y * 0.12;
    root.position.set(lay.x, lay.y + Math.sin(t * 0.7) * 0.04, 0);
    root.scale.setScalar(lay.s * lerp(1, 0.92, e));
  });

  const v = new THREE.Vector3();
  return {
    start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)),
    onFrame: (fn) => { st.afterFrame = fn; },
    // right-hand edge of each slice in screen space, for labels
    anchors() {
      root.updateMatrixWorld(true);
      return discs.map((d) => { v.set(0, d.position.y, 0).applyMatrix4(stack.matrixWorld); v.x += 1.06 * root.scale.x; return st.toScreen(v); });
    },
  };
}
