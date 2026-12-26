// Creators: the TWAX coin as a hub. Each block is a project in orbit. Every few seconds one gets paid,
// and a small gold spark, the fee, travels back to the coin.
import { THREE, Stage, loadEnv, makeCoin, metal, clamp, smooth } from '../three-kit.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 2.6, 9); camera.lookAt(0, 0, 0);
  await loadEnv(st, 'studio', { intensity: 1.5 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(3, 6, 5); scene.add(key);
  const root = new THREE.Group(); scene.add(root);
  const coin = makeCoin(); coin.scale.setScalar(0.95); root.add(coin);

  const box = new RoundedBoxGeometry(0.42, 0.42, 0.42, 4, 0.07), nodes = [];
  const wire = new THREE.LineBasicMaterial({ color: '#8d9094', transparent: true, opacity: 0.35 });
  for (let i = 0; i < 9; i++) {
    const ring = i < 4 ? 0 : 1, R = ring ? 3.05 : 1.95, a = (i < 4 ? i / 4 : (i - 4) / 5) * Math.PI * 2 + ring * 0.4;
    const mesh = new THREE.Mesh(box, metal(i % 3 === 0 ? '#e2c736' : i % 3 === 1 ? '#c6c8ca' : '#2c2c2c', 0.3)); root.add(mesh);
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), l = new THREE.Line(g, wire); l.frustumCulled = false; root.add(l);
    nodes.push({ mesh, l, R, a, sp: ring ? 0.11 : -0.17, tilt: ring ? 0.5 : -0.35, ph: i * 1.3 });
  }
  const spark = (color, r) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color })); m.visible = false; root.add(m); return m; };
  const paid = spark('#f4f4ef', 0.085), fee = spark('#ffe25a', 0.065), from = new THREE.Vector3();

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.9, y: -0.1, s: 0.86 } : { x: 0, y: 1.05, s: 0.56 }; };
  st.resize();
  st.onTick((dt, t) => {
    nodes.forEach((n) => {
      const a = n.a + (reduced ? 0 : t * n.sp), y = Math.sin(a + n.ph) * n.tilt;
      n.mesh.position.set(Math.cos(a) * n.R, y, Math.sin(a) * n.R); n.mesh.rotation.set(t * 0.2 + n.ph, t * 0.26, 0);
      const p = n.l.geometry.attributes.position; p.setXYZ(1, n.mesh.position.x, n.mesh.position.y, n.mesh.position.z); const q = 0.98 / n.mesh.position.length(); p.setXYZ(0, n.mesh.position.x * q, n.mesh.position.y * q, n.mesh.position.z * q); p.needsUpdate = true; // starts at the coin's edge
    });
    const T = 2.8, k = Math.floor(t / T) * 5 % nodes.length, u = (t % T) / T, n = nodes[k].mesh.position;
    paid.visible = !reduced && u < 0.45; fee.visible = !reduced && u > 0.45 && u < 0.95;
    from.set(n.x * 2.4, n.y + 2.2, n.z * 2.4); if (paid.visible) paid.position.lerpVectors(from, n, smooth(0, 0.45, u)); // money arrives from outside
    if (fee.visible) fee.position.copy(n).multiplyScalar(1 - smooth(0.45, 0.95, u)); // and the fee goes to the hub
    nodes[k].mesh.scale.setScalar(1 + (reduced ? 0 : 0.28 * smooth(0.36, 0.45, u) * (1 - smooth(0.5, 0.75, u))));
    nodes.forEach((x, i) => { if (i !== k) x.mesh.scale.setScalar(1); });
    coin.rotation.y = Math.sin(t * 0.5) * 0.6; coin.scale.setScalar(0.95 + (reduced ? 0 : 0.05 * smooth(0.88, 0.95, u) * (1 - smooth(0.96, 1, u))));
    root.rotation.set(0.12 + st.pointer.y * 0.08, st.pointer.x * 0.2 + st.progress * 0.8, 0);
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
