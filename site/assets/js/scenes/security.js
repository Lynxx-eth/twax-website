// Security: a chrome core inside a gold geodesic shield. A scan ring sweeps it;
// incoming red sparks are caught at the shield and turn gold.
import { THREE, Stage, loadEnv, clamp } from '../three-kit.js';

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 0.6, 7.2);
  camera.lookAt(0, 0, 0);
  await loadEnv(st, 'warehouse', { intensity: 1.8 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.2));

  const root = new THREE.Group(); scene.add(root);
  const R = 1.45;
  const shellGeo = new THREE.IcosahedronGeometry(R, 2);
  const shell = new THREE.LineSegments(new THREE.EdgesGeometry(shellGeo), new THREE.LineBasicMaterial({ color: '#e2c736', transparent: true, opacity: 0.55 }));
  root.add(shell);
  const glass = new THREE.Mesh(shellGeo, new THREE.MeshPhysicalMaterial({ color: '#111', metalness: 0, roughness: 0.1, transparent: true, opacity: 0.18, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }));
  root.add(glass);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 0), new THREE.MeshStandardMaterial({ color: '#d9dbdd', metalness: 1, roughness: 0.08, flatShading: true }));
  root.add(core);
  const core2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.15, flatShading: true }));
  root.add(core2);
  const scan = new THREE.Mesh(new THREE.TorusGeometry(R, 0.012, 8, 160), new THREE.MeshBasicMaterial({ color: '#fff4b0' }));
  scan.rotation.x = Math.PI / 2; root.add(scan);
  const scanDisc = new THREE.Mesh(new THREE.CircleGeometry(R, 96), new THREE.MeshBasicMaterial({ color: '#e2c736', transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false }));
  scanDisc.rotation.x = Math.PI / 2; root.add(scanDisc);

  // sparks
  const N = 24;
  const sparks = Array.from({ length: N }, (_, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), new THREE.MeshBasicMaterial({ color: '#ff6b5b' }));
    const dir = new THREE.Vector3().randomDirection();
    m.userData = { dir, d: 3 + Math.random() * 3, v: 0.9 + Math.random() * 0.8, hit: 0 };
    root.add(m); return m;
  });

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.75, y: -0.1, s: 0.9 } : { x: 0, y: 1.05, s: 0.66 }; };
  st.resize();
  const RED = new THREE.Color('#ff6b5b'), GOLD = new THREE.Color('#e2c736');

  st.onTick((dt, t) => {
    shell.rotation.y = t * 0.12; glass.rotation.y = shell.rotation.y;
    core.rotation.set(t * 0.5, t * 0.7, 0); core2.rotation.set(-t, t * 0.4, 0);
    const y = Math.sin(t * 0.9) * R * 0.92;
    scan.position.y = scanDisc.position.y = y;
    const rr = Math.sqrt(Math.max(0.0001, R * R - y * y)) / R;
    scan.scale.setScalar(rr); scanDisc.scale.setScalar(rr);
    for (const s of sparks) {
      const u = s.userData;
      if (u.hit > 0) { u.hit -= dt; s.material.color.copy(GOLD); s.scale.setScalar(1 + (0.6 - u.hit) * 2); if (u.hit <= 0) { u.dir.randomDirection(); u.d = 4 + Math.random() * 2; s.scale.setScalar(1); } }
      else { u.d -= u.v * dt; s.material.color.copy(RED); if (u.d <= R + 0.02) { u.d = R + 0.02; u.hit = 0.6; } }
      s.position.copy(u.dir).multiplyScalar(u.d);
    }
    root.rotation.y = st.pointer.x * 0.4; root.rotation.x = -st.pointer.y * 0.2;
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
