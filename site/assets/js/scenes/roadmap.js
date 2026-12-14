// Roadmap: a gold route through space with a TWAX coin at each of the five phases.
// Scroll flies the camera along the route; the page shows the phase you're passing.
import { THREE, Stage, loadEnv, makeCoin, clamp, smooth, lerp } from '../three-kit.js';

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 50, reduced, far: 400 });
  const { scene, camera } = st;
  await loadEnv(st, 'studio', { intensity: 1.6 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  scene.fog = new THREE.Fog(0x000000, 6, 34);

  const P = [];
  for (let i = 0; i < 9; i++) P.push(new THREE.Vector3(Math.sin(i * 1.3) * 3.2, Math.cos(i * 0.9) * 1.6, -i * 7));
  const curve = new THREE.CatmullRomCurve3(P, false, 'catmullrom', 0.5);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 0.035, 8, false), new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.2, emissive: '#6b5a00', emissiveIntensity: 0.6 }));
  scene.add(tube);
  // dashed silver rails either side
  const railPts = curve.getSpacedPoints(500);
  const rail = new THREE.Points(new THREE.BufferGeometry().setFromPoints(railPts.map((p, i) => p.clone().add(new THREE.Vector3(0, i % 2 ? 0.35 : -0.35, 0)))), new THREE.PointsMaterial({ color: 0xc6c8ca, size: 0.03, transparent: true, opacity: 0.5 }));
  scene.add(rail);
  // star dust
  const sn = 1400, sp = new Float32Array(sn * 3);
  for (let i = 0; i < sn; i++) { sp[i * 3] = (Math.random() - 0.5) * 40; sp[i * 3 + 1] = (Math.random() - 0.5) * 24; sp[i * 3 + 2] = -Math.random() * 64 + 6; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xe2c736, size: 0.035, transparent: true, opacity: 0.6 })));

  // five phase coins along the route
  const STOPS = [0.1, 0.3, 0.5, 0.7, 0.9];
  const coins = STOPS.map((u) => {
    const c = makeCoin(); c.scale.setScalar(0.62);
    const p = curve.getPointAt(u); c.position.copy(p).add(new THREE.Vector3(0, 0.95, 0));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.01, 8, 100), new THREE.MeshBasicMaterial({ color: '#e2c736', transparent: true, opacity: 0.5 }));
    c.add(ring);
    scene.add(c); return c;
  });

  const look = new THREE.Vector3();
  st.onTick((dt, t) => {
    const p = reduced ? 0.1 : st.progress;
    const u = clamp(0.02 + p * 0.9, 0, 0.96);
    const pos = curve.getPointAt(u);
    camera.position.set(pos.x + 0.2 + st.pointer.x * 0.4, pos.y + 1.35 + st.pointer.y * 0.25, pos.z + 4.2);
    look.copy(curve.getPointAt(Math.min(1, u + 0.06))).add(new THREE.Vector3(0, 0.7, 0));
    camera.lookAt(look);
    coins.forEach((c, i) => { c.rotation.y = t * 0.8 + i; c.position.y += Math.sin(t * 1.4 + i) * 0.002; });
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)), stops: STOPS };
}
