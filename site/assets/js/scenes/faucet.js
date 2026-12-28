// Faucet: the TWAX coin hangs above while small gold coins drip from it, one after another, and land in
// a silver ring below that ripples each time.
import { THREE, Stage, loadEnv, makeCoin, coinGeometry, metal, clamp, smooth } from '../three-kit.js';

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 1.5, 9.4); camera.lookAt(0, 0, 0);
  await loadEnv(st, 'studio', { intensity: 1.5 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(3, 6, 5); scene.add(key);
  const root = new THREE.Group(); scene.add(root);
  const coin = makeCoin(); coin.position.y = 1.25; root.add(coin);

  const geo = coinGeometry(0.12, 40), gold = metal('#e2c736', 0.24), N = 6, T = 3.6, drops = [];
  for (let i = 0; i < N; i++) { const m = new THREE.Mesh(geo, gold); m.scale.setScalar(0.17); root.add(m); drops.push({ m, off: (i / N) * T, x: Math.sin(i * 2.4) * 0.42, z: Math.cos(i * 1.7) * 0.3, spin: 1.6 + (i % 3) * 0.5 }); }
  const FLOOR = -1.75, rings = [];
  const dish = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.055, 20, 120), metal('#c6c8ca', 0.22)); dish.rotation.x = Math.PI / 2; dish.position.y = FLOOR; root.add(dish);
  for (let i = 0; i < N; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 90), new THREE.MeshBasicMaterial({ color: '#e2c736', transparent: true, opacity: 0 })); r.rotation.x = Math.PI / 2; r.position.y = FLOOR; root.add(r); rings.push(r); }

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.9, y: 0.1, s: 0.92 } : { x: 0, y: 1.05, s: 0.46 }; };
  st.resize();
  st.onTick((dt, t) => {
    drops.forEach((d, i) => {
      const u = reduced ? (i + 0.5) / N * 0.7 : ((t + d.off) % T) / T, fall = clamp(u / 0.62), y = 0.35 + (FLOOR - 0.35) * fall * fall;
      d.m.position.set(d.x, y, d.z); d.m.rotation.set(t * d.spin + i, i, t * 0.7); d.m.scale.setScalar(0.17 * smooth(0, 0.08, u) * (1 - smooth(0.62, 0.68, u)));
      const w = clamp((u - 0.62) / 0.34); rings[i].position.x = d.x; rings[i].position.z = d.z; rings[i].scale.setScalar(0.08 + w * 0.95); rings[i].material.opacity = reduced ? 0 : 0.8 * smooth(0, 0.08, w) * (1 - w);
    });
    coin.rotation.y = Math.sin(t * 0.5) * 0.55; if (!reduced) coin.position.y = 1.25 + Math.sin(t * 0.9) * 0.05;
    root.rotation.set(0.1 + st.pointer.y * 0.08, st.pointer.x * 0.2 + st.progress * 0.7, 0);
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
