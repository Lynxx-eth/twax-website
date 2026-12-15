// 404: the lost coin. It rolls in on its edge, spins down like a dropped coin
// (wobbling faster as it falls flat), settles face-up as the "0" in 404,
// then follows the pointer. flip() tosses it before a random page opens.
import { THREE, Stage, loadEnv, makeCoin, clamp, smooth } from '../three-kit.js';

export async function mount(canvas, { reduced, slot } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 0, 8);
  await loadEnv(st, 'studio', { intensity: 1.7 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.2));
  const key = new THREE.DirectionalLight(0xffffff, 1.3); key.position.set(3, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xe2c736, 1.1); rim.position.set(-4, -2, -2); scene.add(rim);

  const holder = new THREE.Group(); scene.add(holder);
  const coin = makeCoin(); holder.add(coin);
  // soft gold shadow under the coin while it rolls and spins
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xe2c736, transparent: true, opacity: 0, depthWrite: false }));
  scene.add(shadow);

  // where the "0" sits on screen, in world units on the z = 0 plane
  const target = { x: 0, y: 0, r: 1 };
  const halfH = () => camera.position.z * Math.tan((camera.fov * Math.PI) / 360);
  function measure() {
    const el = slot && document.querySelector(slot);
    if (!el || !st.w) return;
    const c = canvas.getBoundingClientRect(), r = el.getBoundingClientRect();
    const hh = halfH(), hw = hh * (st.w / st.h);
    target.x = ((r.left + r.width / 2 - c.left) / st.w * 2 - 1) * hw;
    target.y = -((r.top + r.height / 2 - c.top) / st.h * 2 - 1) * hh;
    target.r = (Math.min(r.width, r.height) / 2 / st.h) * 2 * hh;
  }
  st.onResize = measure;
  st.resize();
  addEventListener('scroll', measure, { passive: true });

  const ROLL = 1.25, WOBBLE = 2.6;   // seconds for each act
  let t0 = null, flipAt = -1, flipDone = null;
  const nrm = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), spinQ = new THREE.Quaternion();
  let phi = 0;

  st.onTick((dt, t) => {
    if (t0 === null) t0 = t;
    measure();
    const T = reduced ? ROLL + WOBBLE + 1 : t - t0;
    const R = target.r;
    holder.scale.setScalar(R);
    let x = target.x, y = target.y, z = 0;
    let rx = 0, ry = 0;

    if (T < ROLL) {
      // act 1: roll in from the left, upright on its edge, turning like a wheel
      const u = smooth(0, 1, T / ROLL);
      const startX = target.x - halfH() * (st.w / st.h) - R * 2;
      x = startX + (target.x - startX) * u;
      // whole number of turns, so it arrives with the logo upright
      const turns = Math.max(1, Math.round((target.x - startX) / (Math.PI * 2 * R)));
      q.setFromAxisAngle(Z, -u * turns * Math.PI * 2);
      coin.quaternion.copy(q);
      y = target.y + Math.abs(Math.sin(u * Math.PI * 3)) * R * 0.12 * (1 - u);
      shadow.material.opacity = 0.18;
    } else if (T < ROLL + WOBBLE) {
      // act 2: spin down. The tilt shrinks while the wobble gets faster (like Euler's disk)
      const u = (T - ROLL) / WOBBLE;
      const tilt = 1.15 * smooth(0, 0.14, u) * Math.pow(1 - u, 1.6);
      phi += dt * (5 + 22 * u * u);
      nrm.set(Math.sin(tilt) * Math.cos(phi), Math.sin(tilt) * Math.sin(phi) * 0.55, Math.cos(tilt)).normalize();
      q.setFromUnitVectors(Z, nrm);
      spinQ.setFromAxisAngle(Z, -1.8 * Math.sin(Math.PI * u));
      coin.quaternion.copy(q).multiply(spinQ);
      x += Math.cos(phi) * R * 0.04 * (1 - u);
      shadow.material.opacity = 0.18 * (1 - u);
    } else {
      // act 3: settled. Follow the pointer, breathe a little
      const live = smooth(0, 0.8, T - ROLL - WOBBLE);
      rx = (-st.pointer.y * 0.3 + Math.sin(t * 0.5) * 0.05) * live;
      ry = (st.pointer.x * 0.45 + Math.sin(t * 0.4) * 0.12) * live;
      coin.quaternion.slerp(q.setFromEuler(new THREE.Euler(rx, ry, 0)), 0.12);
      y += Math.sin(t * 0.9) * R * 0.03 * live;
      shadow.material.opacity = 0;
    }

    // the flip: up, three full turns, back down
    if (flipAt >= 0) {
      const u = clamp((t - flipAt) / 1.15);
      const lift = Math.sin(u * Math.PI) * R * 1.6;
      y += lift; z += lift * 0.6;
      q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), u * Math.PI * 6);
      coin.quaternion.copy(q);
      if (u >= 1 && flipDone) { const f = flipDone; flipDone = null; flipAt = -1; f(); }
    }
    holder.position.set(x, y, z);
    shadow.position.set(x, target.y - R * 1.05, -0.5);
    shadow.scale.set(R * 0.9, R * 0.12, 1);
  });

  return {
    start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)),
    settled: () => reduced || (t0 !== null && st.time - t0 > ROLL + WOBBLE),
    flip: () => new Promise((res) => { if (reduced) return res(); flipAt = st.time; flipDone = res; }),
  };
}
