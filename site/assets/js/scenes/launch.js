// Launch: 100 pillars, one for each 1% of supply. A wave follows the pointer;
// one gold pillar rises out of the field: the most any single wallet can buy.
import { THREE, Stage, loadEnv, clamp, smooth, lerp } from '../three-kit.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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
  const mat = new THREE.MeshStandardMaterial({ color: '#55585d', metalness: 0.9, roughness: 0.3 });
  const inst = new THREE.InstancedMesh(geo, mat, N * N - 1);
  root.add(inst);
  const gold = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.2, emissive: '#5a4a00', emissiveIntensity: 0.4 }));
  root.add(gold);
  const GI = 4, GJ = 5; // gold pillar cell
  const cells = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (!(i === GI && j === GJ)) cells.push([i, j]);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  const off = ((N - 1) * S) / 2;
  // floor glow under the grid
  const base = new THREE.Mesh(new THREE.PlaneGeometry(N * S + 0.6, N * S + 0.6), new THREE.MeshStandardMaterial({ color: '#0b0b0b', metalness: 0.5, roughness: 0.6 }));
  base.rotation.x = -Math.PI / 2; base.position.y = -0.01; root.add(base);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 2.3, y: -0.6, s: 1 } : { x: 0, y: 1.2, s: 0.7 }; };
  st.resize();

  st.onTick((dt, t) => {
    // pointer in grid space
    const px = st.pointer.x * 3 - 0.5, pz = -st.pointer.y * 3;
    cells.forEach(([i, j], k) => {
      const x = i * S - off, z = j * S - off;
      const d = Math.hypot(x - px, z - pz);
      const h = 0.3 + Math.sin(t * 1.6 - d * 2.2) * 0.12 + Math.exp(-d * d * 0.9) * 0.55 + Math.sin(i * 1.7 + j * 0.9) * 0.05;
      ps.set(x, 0, z); sc.set(1, Math.max(0.08, h), 1);
      m4.compose(ps, q, sc); inst.setMatrixAt(k, m4);
    });
    inst.instanceMatrix.needsUpdate = true;
    const rise = reduced ? 1 : Math.max(smooth(0, 1.8, t), st.progress);
    gold.position.set(GI * S - off, 0, GJ * S - off);
    gold.scale.set(1, 0.35 + rise * 2.0 + Math.sin(t * 2) * 0.04, 1);
    root.rotation.y = -0.35 + st.pointer.x * 0.15 + st.progress * 0.5;
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
