// Staking: a woven silver basket (one wallet's basket). XRS coins and gold reward
// coins travel along a curved motion path and stack inside, then the basket resets.
import { THREE, Stage, loadEnv, coinGeometry, clamp, smooth, lerp } from '../three-kit.js';

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 2.6, 8.4);
  camera.lookAt(0, 0, 0);
  await loadEnv(st, 'studio', { intensity: 1.6 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.2));
  const dl = new THREE.DirectionalLight(0xffffff, 1.3); dl.position.set(3, 6, 4); scene.add(dl);

  const root = new THREE.Group(); scene.add(root);
  const basket = new THREE.Group(); root.add(basket);
  const silver = new THREE.MeshStandardMaterial({ color: '#cfd1d3', metalness: 1, roughness: 0.25 });
  const gold = new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.22 });
  const prof = (y) => 0.95 + (y + 0.8) * 0.3; // radius by height
  // horizontal weave rings
  for (let i = 0; i <= 6; i++) {
    const y = -0.8 + i * 0.25;
    const r = new THREE.Mesh(new THREE.TorusGeometry(prof(y), i === 6 ? 0.045 : 0.018, 10, 120), i === 6 ? gold : silver);
    r.rotation.x = Math.PI / 2; r.position.y = y; basket.add(r);
  }
  // ribs: slanted, slightly woven
  const ribGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.6, 6);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const rib = new THREE.Mesh(ribGeo, silver);
    const rm = (prof(-0.8) + prof(0.7)) / 2;
    rib.position.set(Math.cos(a) * rm, -0.05, Math.sin(a) * rm);
    rib.lookAt(Math.cos(a) * prof(0.7) * 1.0, 0.7 + 10, Math.sin(a) * prof(0.7));
    rib.rotateX(Math.PI / 2);
    // tilt outward to follow the flare
    const dir = new THREE.Vector3(Math.cos(a) * (prof(0.7) - prof(-0.8)), 1.5, Math.sin(a) * (prof(0.7) - prof(-0.8))).normalize();
    rib.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    basket.add(rib);
  }
  const floor = new THREE.Mesh(new THREE.CircleGeometry(prof(-0.8), 64), new THREE.MeshStandardMaterial({ color: '#141414', metalness: 0.6, roughness: 0.5 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.8; basket.add(floor);

  // coins on a motion path
  const geo = coinGeometry(0.07, 48);
  const xrsMat = new THREE.MeshStandardMaterial({ color: '#4a63e0', metalness: 0.75, roughness: 0.25, emissive: '#1a2a90', emissiveIntensity: 0.5 });
  const N = 30;
  const coins = [];
  for (let i = 0; i < N; i++) {
    const isReward = i % 3 === 2;
    const m = new THREE.Mesh(geo, isReward ? gold : xrsMat);
    m.scale.setScalar(0.26);
    // pile position: spiral inside the basket floor
    const k = i, ang = k * 2.4, rad = 0.12 + (k % 7) * 0.085;
    const layer = Math.floor(k / 7);
    m.userData = {
      t0: i * 0.42,
      end: new THREE.Vector3(Math.cos(ang) * rad, -0.76 + layer * 0.055 + (k % 2) * 0.01, Math.sin(ang) * rad),
      start: new THREE.Vector3(-3.2 + Math.random() * 0.5, 2.6 + Math.random() * 0.6, -0.5 + Math.random()),
      spin: (Math.random() - 0.5) * 8,
    };
    m.visible = false;
    root.add(m); coins.push(m);
  }
  // visible guide of the path
  const guide = new THREE.CatmullRomCurve3([new THREE.Vector3(-3.1, 2.8, 0), new THREE.Vector3(-1.6, 3.1, 0.2), new THREE.Vector3(-0.2, 2.0, 0.1), new THREE.Vector3(0, 0.2, 0)]);
  const dots = new THREE.Points(new THREE.BufferGeometry().setFromPoints(guide.getPoints(60)), new THREE.PointsMaterial({ color: 0xe2c736, size: 0.03, transparent: true, opacity: 0.6 }));
  root.add(dots);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.85, y: -0.75, s: 0.95 } : { x: 0, y: 0.6, s: 0.72 }; };
  st.resize();
  const CYCLE = N * 0.42 + 3.5;
  const tmp = new THREE.Vector3();

  st.onTick((dt, t) => {
    const ct = reduced ? CYCLE - 2 : t % CYCLE;
    const drain = smooth(CYCLE - 1.6, CYCLE, ct);
    coins.forEach((c) => {
      const u = clamp((ct - c.userData.t0) / 1.5);
      c.visible = u > 0;
      if (!c.visible) return;
      const e = u < 1 ? 1 - Math.pow(1 - u, 2) : 1;
      // curve: start -> guide -> into pile
      if (e < 1) {
        const g = guide.getPoint(Math.min(1, e * 1.05));
        tmp.copy(g).lerp(c.userData.end, smooth(0.75, 1, e));
        c.position.copy(tmp);
        c.rotation.set(c.userData.spin * (1 - e), e * 3, 0);
      } else {
        c.position.copy(c.userData.end);
        c.rotation.set(Math.PI / 2, 0, 0);
      }
      c.position.y -= drain * 1.2;
      c.scale.setScalar(0.26 * (1 - drain));
    });
    basket.rotation.y = t * 0.12;
    root.rotation.y = st.pointer.x * 0.3 + st.progress * 0.6;
    root.rotation.x = -st.pointer.y * 0.1;
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
