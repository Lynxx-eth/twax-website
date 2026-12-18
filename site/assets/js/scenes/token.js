// Token: the real supply as a stack of two discs. Gold is TWAX already minted
// through the Xeris Launchpad; dark glass is what the launchpad may still mint
// before the 1,000,000,000 cap. Thickness follows the live minted share.
// Scroll pulls the stack apart (exploded view) so each slice can be labelled.
import { THREE, Stage, loadEnv, tex, clamp, smooth, lerp } from '../three-kit.js';

export const SLICES = [
  { key: 'minted', name: 'Minted, bought through the launchpad', color: '#e2c736', metal: 1, rough: 0.25 },
  { key: 'open', name: 'Not minted yet, only the launchpad can mint it', color: '#1c1c1c', metal: 0.55, rough: 0.35 },
];
const HEIGHT = 1.15; // total stack height in scene units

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
  const rimMat = new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.2 });
  // unminted on top, minted below, so the stack "fills up" from the bottom as people buy
  const order = [SLICES[1], SLICES[0]];
  order.forEach((a) => {
    const mat = new THREE.MeshStandardMaterial({ color: a.color, metalness: a.metal, roughness: a.rough, transparent: a.key === 'open', opacity: a.key === 'open' ? 0.82 : 1 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 128), mat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.012, 8, 128), rimMat);
    ring.rotation.x = Math.PI / 2;
    const g = new THREE.Group(); g.add(body, ring);
    g.userData = { key: a.key, body, ring, base: 0, t: 0.5 };
    stack.add(g); discs.push(g);
  });
  // the logo sits on top of the stack
  const top = new THREE.Mesh(new THREE.CircleGeometry(0.985, 128), new THREE.MeshBasicMaterial({ map: tex('assets/img/coin-face.webp'), transparent: true, alphaTest: 0.5 }));
  top.rotation.x = -Math.PI / 2;
  discs[0].add(top);

  let want = 0.5, have = 0.5;
  function layout(f) {
    const tm = clamp(f, 0.03, 0.97) * HEIGHT, to = HEIGHT - tm;
    const [o, m] = discs;
    o.userData.t = to; m.userData.t = tm;
    o.userData.body.scale.y = to; m.userData.body.scale.y = tm;
    o.userData.ring.position.y = to / 2; m.userData.ring.position.y = tm / 2;
    top.position.y = to / 2 + 0.002;
    o.userData.base = HEIGHT / 2 - to / 2;
    m.userData.base = HEIGHT / 2 - to - tm / 2;
  }
  layout(have);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.45, y: 0, s: 0.95 } : { x: 0, y: 1.3, s: 0.66 }; };
  st.resize();

  st.onTick((dt, t) => {
    if (Math.abs(want - have) > 1e-4) { have = reduced ? want : lerp(have, want, 1 - Math.exp(-dt * 3)); layout(have); }
    const p = reduced ? 1 : st.progress;
    const e = smooth(0.05, 0.75, p);
    const gap = 0.55;
    discs.forEach((d, i) => {
      const off = (i - (discs.length - 1) / 2) * gap * e;
      d.position.y = d.userData.base - off;
      d.rotation.y = e * (i - 0.5) * 0.3 + Math.sin(t * 0.5 + i) * 0.02 * e;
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
    // share of the 1,000,000,000 cap already minted, 0..1
    setMinted: (f) => { want = clamp(f); if (!st.running) st.frame(0); },
    // right-hand edge of each slice in screen space, for labels
    anchors() {
      root.updateMatrixWorld(true);
      // minted first, to match SLICES
      return [discs[1], discs[0]].map((d) => { v.set(0, d.position.y, 0).applyMatrix4(stack.matrixWorld); v.x += 1.06 * root.scale.x; return st.toScreen(v); });
    },
  };
}
