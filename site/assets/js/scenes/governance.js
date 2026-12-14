// Governance: a hemicycle of seats. Waves of votes sweep across it;
// gold seats vote for, silver against, dark seats sit out.
import { THREE, Stage, loadEnv, makeCoin, clamp, smooth } from '../three-kit.js';

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 5.2, 7.6);
  camera.lookAt(0, 0.2, 0);
  await loadEnv(st, 'studio', { intensity: 1.5 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(2, 6, 4); scene.add(dl);

  const root = new THREE.Group(); scene.add(root);
  const seats = [];
  for (let r = 0; r < 9; r++) {
    const R = 1.3 + r * 0.3, n = Math.round(12 + r * 4.2);
    for (let k = 0; k < n; k++) { const a = Math.PI * (k / (n - 1)); seats.push({ x: -Math.cos(a) * R, z: -Math.sin(a) * R, a, r }); }
  }
  const geo = new THREE.SphereGeometry(0.1, 18, 12);
  const mat = new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.25 });
  const inst = new THREE.InstancedMesh(geo, mat, seats.length);
  root.add(inst);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  const GOLD = new THREE.Color('#e2c736'), SIL = new THREE.Color('#c6c8ca'), OFF = new THREE.Color('#2a2a2a');
  // each seat's eventual choice, fixed per round
  let round = -1, choice = [];
  const reroll = (seed) => { let s = seed * 7919 + 1; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647); const forShare = 0.45 + rnd() * 0.25; choice = seats.map(() => { const v = rnd(); return v < forShare ? 1 : v < forShare + 0.3 ? 2 : 0; }); };
  // podium coin in the middle
  const coin = makeCoin(); coin.scale.setScalar(0.55); coin.position.set(0, 0.55, 0.2); root.add(coin);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(4.3, 4.3, 0.06, 96, 1, false, Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({ color: '#0d0d0d', metalness: 0.6, roughness: 0.5 }));
  base.position.y = -0.14; root.add(base);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.6, y: -0.75, s: 0.82 } : { x: 0, y: 0.75, s: 0.55 }; };
  st.resize();

  st.onTick((dt, t) => {
    const T = 6;
    const n = reduced ? 0 : Math.floor(t / T);
    if (n !== round) { round = n; reroll(n + 3); }
    const ph = reduced ? 0.7 : (t % T) / T;
    seats.forEach((s, i) => {
      const sweep = smooth(s.a / Math.PI * 0.5, s.a / Math.PI * 0.5 + 0.12, ph * 1.3);
      const fade = 1 - smooth(0.85, 1, ph);
      const c = choice[i] === 1 ? GOLD : choice[i] === 2 ? SIL : OFF;
      col.copy(OFF).lerp(c, sweep * fade);
      inst.setColorAt(i, col);
      const lift = sweep * fade * (choice[i] === 1 ? 0.12 : 0.04);
      m4.makeTranslation(s.x, s.r * 0.1 + lift, s.z); inst.setMatrixAt(i, m4);
    });
    inst.instanceMatrix.needsUpdate = true; inst.instanceColor.needsUpdate = true;
    coin.rotation.y = t * 0.6;
    root.rotation.y = st.pointer.x * 0.25 + st.progress * 0.4;
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
