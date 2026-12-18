// Launch: the 1,000,000,000 cap as 100 pillars, one for each 1% (10,000,000 TWAX).
// Pillars turn gold as the Xeris Launchpad mints TWAX for buyers, filling in order
// from the front row. The pillar being filled now rises with its own share.
// A wave follows the pointer across the field.
import { THREE, Stage, loadEnv, clamp, smooth } from '../three-kit.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const GREY = new THREE.Color('#55585d');
const GOLD = new THREE.Color('#e2c736');

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(6.5, 7.2, 9.5);
  camera.lookAt(0, 0, 0);
  await loadEnv(st, 'warehouse', { intensity: 1.5 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  const dl = new THREE.DirectionalLight(0xffffff, 1.4); dl.position.set(-4, 8, 5); scene.add(dl);

  const root = new THREE.Group(); scene.add(root);
  const N = 10, S = 0.42;
  const geo = new RoundedBoxGeometry(0.34, 1, 0.34, 3, 0.05);
  geo.translate(0, 0.5, 0);
  const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.9, roughness: 0.28 }), N * N);
  root.add(inst);
  // fill order: front row first (nearest the camera), left to right
  const cells = [];
  for (let j = N - 1; j >= 0; j--) for (let i = 0; i < N; i++) cells.push([i, j]);
  cells.forEach((_, k) => inst.setColorAt(k, GREY));
  // the pillar being minted right now
  const cur = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.2, emissive: '#5a4a00', emissiveIntensity: 0.5 }));
  root.add(cur);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  const off = ((N - 1) * S) / 2;
  const base = new THREE.Mesh(new THREE.PlaneGeometry(N * S + 0.6, N * S + 0.6), new THREE.MeshStandardMaterial({ color: '#0b0b0b', metalness: 0.5, roughness: 0.6 }));
  base.rotation.x = -Math.PI / 2; base.position.y = -0.01; root.add(base);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 2.3, y: -0.6, s: 1 } : { x: 0, y: 1.2, s: 0.7 }; };
  st.resize();

  let target = 0, shown = 0, painted = -1;
  st.onTick((dt, t) => {
    // count up to the live minted share, so the field visibly fills on arrival
    shown = reduced ? target : Math.min(target, shown + dt * 40);
    const whole = Math.floor(shown), part = shown - whole;
    if (whole !== painted) {
      cells.forEach((_, k) => inst.setColorAt(k, k < whole ? GOLD : GREY));
      inst.instanceColor.needsUpdate = true;
      painted = whole;
    }
    const px = st.pointer.x * 3 - 0.5, pz = -st.pointer.y * 3;
    cells.forEach(([i, j], k) => {
      const x = i * S - off, z = j * S - off;
      const d = Math.hypot(x - px, z - pz);
      let h = 0.3 + Math.sin(t * 1.6 - d * 2.2) * 0.12 + Math.exp(-d * d * 0.9) * 0.55 + Math.sin(i * 1.7 + j * 0.9) * 0.05;
      if (k < whole) h += 0.35;
      if (k === whole && whole < cells.length) h = 0.02; // hidden under the live pillar
      ps.set(x, 0, z); sc.set(1, Math.max(0.02, h), 1);
      m4.compose(ps, q, sc); inst.setMatrixAt(k, m4);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (whole < cells.length) {
      const [ci, cj] = cells[whole];
      const rise = reduced ? 1 : smooth(0, 1.2, t);
      cur.visible = true;
      cur.position.set(ci * S - off, 0, cj * S - off);
      cur.scale.set(1, Math.max(0.05, (0.3 + part * 2.2) * rise + Math.sin(t * 2.4) * 0.03), 1);
    } else cur.visible = false;
    root.rotation.y = -0.35 + st.pointer.x * 0.15 + st.progress * 0.5;
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return {
    start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)),
    // share of the cap already minted, 0..1
    setMinted: (f) => { target = clamp(f) * 100; if (!st.running) st.frame(0); },
  };
}
