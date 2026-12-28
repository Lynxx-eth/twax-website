// Faucet: a silver tap with the TWAX coin as its handle. As the handle turns, gold TWAX coins pour out,
// tumble down and land in a basin that is already heaped with them.
import { THREE, Stage, loadEnv, makeCoin, coinGeometry, metal, tex, clamp, smooth } from '../three-kit.js';

const FLOOR = -1.78, MOUTH = 0.3, G = 5.4;
// the same heap every time, so it never jumps
const rnd = ((s) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(4271);
const heap = (r) => FLOOR + 0.25 + 0.46 * Math.pow(Math.max(0, 1 - (r / 1.16) ** 2), 0.8);

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st, small = innerWidth < 760;
  camera.position.set(0, 1.35, 9.4); camera.lookAt(0, 0, 0);
  await loadEnv(st, 'studio', { intensity: 1.45 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(-3, 6, 5); scene.add(key);
  const root = new THREE.Group(); scene.add(root);
  const glow = new THREE.PointLight('#ffe680', 14, 6, 2); glow.position.set(0.1, 0.1, 2); root.add(glow);

  /* the tap: one bent pipe that runs off the right of the screen */
  const silver = metal('#d3d5d8', 0.17), dark = metal('#8b8e92', 0.32), gold = metal('#e2c736', 0.22);
  const path = new THREE.CatmullRomCurve3([[7.5, 1.05], [3, 1.05], [1.2, 1.05], [0.55, 1.05], [0.16, 0.93], [0.01, 0.66], [0, MOUTH]].map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  root.add(new THREE.Mesh(new THREE.TubeGeometry(path, 140, 0.2, 28), silver));
  const ring = (y, r, h, m) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 48), m); c.position.set(0, y, 0); root.add(c); return c; };
  ring(MOUTH + 0.05, 0.255, 0.17, silver); ring(MOUTH + 0.17, 0.27, 0.05, gold);
  const inside = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32), new THREE.MeshBasicMaterial({ color: '#050505' })); inside.rotation.x = Math.PI / 2; inside.position.y = MOUTH - 0.037; root.add(inside);
  const at = (x, y, r1, r2, h, m) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 48), m); c.position.set(x, y, 0); root.add(c); };
  at(1.28, 1.05, 0.33, 0.33, 0.5, silver); at(1.28, 1.35, 0.2, 0.33, 0.12, dark); at(1.28, 1.52, 0.09, 0.09, 0.3, silver); at(1.28, 1.42, 0.24, 0.24, 0.05, gold);
  for (const x of [2.15, 2.27]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.07, 48), x < 2.2 ? gold : silver); c.rotation.z = Math.PI / 2; c.position.set(x, 1.05, 0); root.add(c); }
  const handle = makeCoin(); handle.scale.setScalar(0.46); handle.position.set(1.28, 2.06, 0); root.add(handle);

  /* the basin */
  const bowl = new THREE.Mesh(new THREE.LatheGeometry([[0, -2.12], [0.5, -2.12], [0.58, -2.02], [0.95, -1.9], [1.3, -1.64], [1.42, -1.4], [1.47, -1.37], [1.44, -1.34], [1.36, -1.4], [1.22, -1.62], [0.9, -1.82], [0, -1.86]].map(([x, y]) => new THREE.Vector2(x, y)), 110), metal('#c6c8ca', 0.2, { side: THREE.DoubleSide })); root.add(bowl);

  /* the coins: real TWAX faces, all drawn in two calls */
  const face = new THREE.MeshStandardMaterial({ map: tex('assets/img/coin-face.webp'), color: '#f6dc57', metalness: 0.45, roughness: 0.36, emissive: '#6b5a08', emissiveIntensity: 0.55 });
  const geo = coinGeometry(0.17, 36), mats = [gold, face, face], many = small ? 90 : 130, N = small ? 22 : 30;
  const pile = new THREE.InstancedMesh(geo, mats, many), rain = new THREE.InstancedMesh(geo, mats, N), o = new THREE.Object3D(); rain.frustumCulled = pile.frustumCulled = false; root.add(pile, rain);
  for (let i = 0; i < many; i++) {
    const r = Math.sqrt((i + 0.5) / many) * 1.02, a = i * 2.39996; o.position.set(Math.cos(a) * r, heap(r) + (rnd() - 0.5) * 0.05, Math.sin(a) * r);
    o.rotation.set(-Math.PI / 2 + (rnd() - 0.5) * (1.1 - r * 0.6), (rnd() - 0.5) * (0.9 - r * 0.5), rnd() * 6.28); o.scale.setScalar(0.215 + rnd() * 0.03); o.updateMatrix(); pile.setMatrixAt(i, o.matrix);
  }
  const drops = Array.from({ length: N }, (_, i) => ({ off: i / N, a: rnd() * 6.28, r: 0.25 + rnd() * 0.6, sx: 3 + rnd() * 5, sy: 2 + rnd() * 4, p: rnd() * 6.28 }));

  const T = 2.3, land = Math.sqrt((2 * (MOUTH - heap(0.3))) / G); // seconds to fall
  let lay = { x: 0, y: 0, s: 1 }, clock = 0;
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.5, y: -0.16, s: 0.84 } : { x: -0.24, y: 1.0, s: 0.4 }; };
  st.resize();
  st.onTick((dt, t) => {
    const open = reduced ? 1 : clamp(0.72 + 0.28 * Math.sin(t * 0.55) + st.progress * 0.4); // how far the tap is turned
    clock += dt * (0.75 + open * 0.45);
    drops.forEach((d, i) => {
      const u = reduced ? ((d.off * 0.62) % 1) * T : ((clock / T + d.off) % 1) * T, f = Math.min(u, land), k = f / land, after = clamp((u - land) / 0.42);
      const out = d.r * (k * k * 0.75 + after * 0.25), y = u < land ? MOUTH - 0.1 - 0.5 * G * f * f : heap(out) + 0.05 + Math.sin(after * Math.PI) * 0.16 * (1 - after * 0.4);
      const on = smooth(0, 0.07, u) * (1 - smooth(land + 0.5, land + 0.75, u)) * (i / N < open ? 1 : 0), spin = u < land ? f : land + after * 0.12;
      o.position.set(Math.cos(d.a) * out, Math.max(y, heap(out) + 0.03), Math.sin(d.a) * out); o.rotation.set(d.p + spin * d.sx, d.p * 2 + spin * d.sy, 0); o.scale.setScalar(Math.max(0.0001, 0.17 * on)); o.updateMatrix(); rain.setMatrixAt(i, o.matrix);
    });
    rain.instanceMatrix.needsUpdate = true;
    handle.rotation.y = reduced ? 0.35 : Math.sin(t * 0.55) * 0.75 + st.progress * Math.PI * 2; glow.intensity = 12 + open * 6;
    root.rotation.set(st.pointer.y * 0.05, st.pointer.x * 0.14 + (reduced ? 0 : Math.sin(t * 0.3) * 0.05) - st.progress * 0.25, 0);
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
