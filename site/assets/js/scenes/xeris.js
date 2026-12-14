// Xeris: NASA's Earth-at-night photo on a globe, gold arcs carrying value between
// cities, with a TWAX coin and an XRS orb orbiting as the two sides of one market.
import { THREE, Stage, loadEnv, makeCoin, tex, clamp, smooth, lerp } from '../three-kit.js';

const CITIES = [[6.5, 3.4], [51.5, -0.1], [40.7, -74], [35.7, 139.7], [1.35, 103.8], [-23.5, -46.6], [25.2, 55.3], [34, -118.2], [-26.2, 28], [19, 72.8], [-33.9, 151.2], [50.1, 8.7], [-1.3, 36.8], [37.5, 127], [5.6, -0.2], [9.05, 7.5]];
function ll(lat, lon, r) {
  const phi = ((90 - lat) * Math.PI) / 180, th = ((lon + 180) * Math.PI) / 180;
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
}

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 32, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 0.4, 7.6);
  camera.lookAt(0, 0, 0);
  await loadEnv(st, 'studio', { intensity: 1.4 });

  const world = new THREE.Group(); scene.add(world);
  const globe = new THREE.Group(); world.add(globe);
  globe.rotation.z = 0.32;
  const R = 1.55;
  const lights = tex('assets/tex/earth_lights.jpg');
  const day = tex('assets/tex/earth_atmos.jpg');
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(R, 96, 64),
    new THREE.MeshStandardMaterial({ map: day, color: '#2a3463', emissive: '#ffd27a', emissiveMap: lights, emissiveIntensity: 1.7, roughness: 0.85, metalness: 0 })
  );
  globe.add(earth);
  // atmosphere rim
  const atm = new THREE.Mesh(new THREE.SphereGeometry(R * 1.035, 64, 48), new THREE.ShaderMaterial({
    transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.2); gl_FragColor = vec4(mix(vec3(0.25,0.35,1.0), vec3(0.89,0.78,0.21), 0.25), f*0.9); }',
  }));
  globe.add(atm);
  scene.add(new THREE.AmbientLight(0x8090ff, 0.35));
  const sun = new THREE.DirectionalLight(0xffffff, 0.9); sun.position.set(-5, 2, 4); scene.add(sun);

  // arcs + pulses
  const arcs = [], pulses = [];
  const pulseGeo = new THREE.SphereGeometry(0.018, 8, 8);
  const pulseMat = new THREE.MeshBasicMaterial({ color: '#fff2a8' });
  const lineMat = new THREE.LineBasicMaterial({ color: '#e2c736', transparent: true, opacity: 0.55 });
  const pairs = [[0, 1], [0, 2], [0, 6], [0, 12], [1, 11], [2, 7], [3, 13], [4, 9], [5, 2], [6, 9], [8, 12], [10, 4], [11, 3], [14, 0], [15, 1], [7, 3], [9, 4], [12, 6]];
  for (const [a, b] of pairs) {
    const A = ll(...CITIES[a], R), B = ll(...CITIES[b], R);
    const mid = A.clone().add(B).multiplyScalar(0.5);
    const h = 0.25 + A.distanceTo(B) * 0.32;
    mid.setLength(R + h);
    const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(64)), lineMat);
    globe.add(line); arcs.push(curve);
    for (let k = 0; k < 2; k++) { const m = new THREE.Mesh(pulseGeo, pulseMat); m.userData = { c: curve, o: Math.random(), s: 0.12 + Math.random() * 0.12 }; globe.add(m); pulses.push(m); }
  }
  // city dots
  const dotGeo = new THREE.SphereGeometry(0.022, 10, 10), dotMat = new THREE.MeshBasicMaterial({ color: '#e2c736' });
  CITIES.forEach((c) => { const d = new THREE.Mesh(dotGeo, dotMat); d.position.copy(ll(...c, R * 1.003)); globe.add(d); });

  // orbiting TWAX coin + XRS orb
  const orbit = new THREE.Group(); world.add(orbit); orbit.rotation.x = 0.35; orbit.rotation.z = -0.15;
  const coin = makeCoin(); coin.scale.setScalar(0.36); orbit.add(coin);
  const xrs = new THREE.Group(); orbit.add(xrs);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 48, 32), new THREE.MeshPhysicalMaterial({ color: '#1b2a7a', metalness: 0.2, roughness: 0.08, transmission: 0, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#0a1450', emissiveIntensity: 0.6 }));
  xrs.add(orb);
  const ringM = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.012, 8, 96), new THREE.MeshStandardMaterial({ color: '#a9b8ff', metalness: 1, roughness: 0.2 }));
  ringM.rotation.x = 1.2; xrs.add(ringM);
  const orbitLine = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.004, 6, 200), new THREE.MeshBasicMaterial({ color: '#c6c8ca', transparent: true, opacity: 0.25 }));
  orbitLine.rotation.x = Math.PI / 2; orbit.add(orbitLine);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.75, y: -0.05, s: 0.8 } : { x: 0, y: 1.25, s: 0.47 }; };
  st.resize();

  st.onTick((dt, t) => {
    globe.rotation.y = t * 0.06 + st.pointer.x * 0.25 + st.progress * 1.2;
    globe.rotation.x = -st.pointer.y * 0.12;
    for (const p of pulses) { const u = (p.userData.o + t * p.userData.s) % 1; p.position.copy(p.userData.c.getPoint(u)); p.scale.setScalar(0.6 + Math.sin(u * Math.PI) * 0.8); }
    const a = t * 0.35;
    coin.position.set(Math.cos(a) * 2.45, 0, Math.sin(a) * 2.45);
    coin.rotation.y = t * 0.9; coin.rotation.x = 0.3;
    xrs.position.set(Math.cos(a + Math.PI) * 2.45, 0, Math.sin(a + Math.PI) * 2.45);
    ringM.rotation.z = t * 0.6;
    world.position.set(lay.x, lay.y, 0); world.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
