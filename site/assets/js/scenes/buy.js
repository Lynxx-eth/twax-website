// Buy: "The Mint". You fall through a gold portal into a vast dark vault:
// a black glass floor that mirrors everything, towers of coins turning in the dark,
// gold dust in the air, and the TWAX coin floating over a plinth under a beam of light.
// The page drives it: setPurchase() grows your coin stack, setUsed() fills the ring with the share of the cap minted,
// signing() spins the coin up, celebrate() sends coins flying from the towers to you.
import { THREE, Stage, loadEnv, makeCoin, coinGeometry, clamp, smooth, lerp } from '../three-kit.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const ease = (t) => 1 - Math.pow(1 - t, 3);

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 40, reduced, dpr: 1.5, far: 260 });
  const { scene, camera, renderer } = st;
  scene.fog = new THREE.FogExp2(0x000000, 0.032);
  await loadEnv(st, 'warehouse', { intensity: 0.9 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.12));
  const beamLight = new THREE.SpotLight(0xfff1c0, 60, 30, 0.42, 0.6, 1.4);
  beamLight.position.set(0, 14, 0); beamLight.target.position.set(0, 0, 0);
  scene.add(beamLight, beamLight.target);
  const fill = new THREE.PointLight(0xe2c736, 6, 14); fill.position.set(-3, 2.5, 4); scene.add(fill);

  /* ---------- black glass floor (true reflections, dimmed) ---------- */
  const mirror = new Reflector(new THREE.CircleGeometry(60, 64), { textureWidth: 1024, textureHeight: 1024, color: 0x2a2a2a, clipBias: 0.003 });
  mirror.rotation.x = -Math.PI / 2;
  scene.add(mirror);
  const tint = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false }));
  tint.rotation.x = -Math.PI / 2; tint.position.y = 0.002; scene.add(tint);
  // gold inlay rings on the floor
  const inlayMat = new THREE.MeshBasicMaterial({ color: 0xe2c736, transparent: true, opacity: 0.55 });
  [3.2, 3.32, 8.5, 15].forEach((r, i) => { const m = new THREE.Mesh(new THREE.RingGeometry(r, r + (i < 2 ? 0.02 : 0.035), 128), inlayMat); m.rotation.x = -Math.PI / 2; m.position.y = 0.004; scene.add(m); });
  // shockwave ring used by celebrate()
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 128), new THREE.MeshBasicMaterial({ color: 0xfff1a0, transparent: true, opacity: 0, depthWrite: false }));
  wave.rotation.x = -Math.PI / 2; wave.position.y = 0.006; scene.add(wave);

  /* ---------- towers of coins in two slow rings ---------- */
  const towerGeo = coinGeometry(0.11, 40); towerGeo.rotateX(Math.PI / 2); // flat coins
  const gold = new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.24 });
  const silver = new THREE.MeshStandardMaterial({ color: '#cfd1d3', metalness: 1, roughness: 0.22 });
  const rings = [];
  const towerTops = [];
  [[10, 14, 1], [17, 20, -1]].forEach(([R, n, dir], ri) => {
    const grp = new THREE.Group(); grp.userData.dir = dir; scene.add(grp); rings.push(grp);
    const counts = [];
    for (let i = 0; i < n; i++) counts.push(18 + Math.floor(Math.abs(Math.sin(i * 12.9898 + ri * 3.1) * 43758.5453) % 1 * 46));
    const total = counts.reduce((a, b) => a + b, 0);
    const gIn = new THREE.InstancedMesh(towerGeo, gold, total), sIn = new THREE.InstancedMesh(towerGeo, silver, total);
    let gi = 0, si = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(0.7, 1, 0.7), p = new THREE.Vector3();
    counts.forEach((c, i) => {
      const a = (i / n) * Math.PI * 2 + ri * 0.4;
      const x = Math.cos(a) * R, z = Math.sin(a) * R;
      for (let k = 0; k < c; k++) {
        p.set(x + (Math.random() - 0.5) * 0.04, 0.06 + k * 0.115, z + (Math.random() - 0.5) * 0.04);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28);
        m4.compose(p, q, s);
        if ((i + ri) % 3 === 0) sIn.setMatrixAt(si++, m4); else gIn.setMatrixAt(gi++, m4);
      }
      towerTops.push({ grp, local: new THREE.Vector3(x, 0.06 + c * 0.115, z) });
    });
    gIn.count = gi; sIn.count = si;
    grp.add(gIn, sIn);
  });

  /* ---------- plinth, beam and the coin ---------- */
  const plinth = new THREE.Group(); scene.add(plinth);
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#0d0d0d', metalness: 0.7, roughness: 0.35 });
  [[2.4, 0.22, 0.11], [1.9, 0.22, 0.33], [1.45, 0.3, 0.59]].forEach(([r, h, y]) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.02, h, 96), stoneMat); m.position.y = y; plinth.add(m);
    const e = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 128), gold); e.rotation.x = Math.PI / 2; e.position.y = y + h / 2; plinth.add(e);
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.2, 14, 64, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uI: { value: 1 }, uC: { value: new THREE.Color('#fff0b8') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 vUv; uniform float uT, uI; uniform vec3 uC; void main(){ float v = smoothstep(0.0,0.35,vUv.y)*smoothstep(1.0,0.55,vUv.y); float rays = 0.6+0.4*sin(vUv.x*60.0+uT*0.8)*sin(vUv.x*23.0-uT*0.5); gl_FragColor = vec4(uC, v*0.085*rays*uI); }',
  }));
  beam.position.y = 7; scene.add(beam);

  const coin = makeCoin(); coin.scale.setScalar(1.05);
  const coinHolder = new THREE.Group(); coinHolder.position.set(0, 2.55, 0); coinHolder.add(coin); scene.add(coinHolder);

  // cap ring: silver track, gold fill for what this wallet has used + is buying
  const ringU = { uUsed: { value: 0 }, uBuy: { value: 0 }, uT: { value: 0 } };
  const capRing = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.035, 12, 256), new THREE.ShaderMaterial({
    transparent: true, uniforms: ringU,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vUv; uniform float uUsed, uBuy, uT;
      void main(){ float a = fract(0.25 - vUv.x);            // start at 12 o'clock, go clockwise
        vec3 track = vec3(0.32); vec3 used = vec3(0.89,0.78,0.21); vec3 buy = vec3(1.0,0.95,0.7);
        vec3 c = track; float al = 0.55;
        if (a < uUsed) { c = used; al = 1.0; }
        else if (a < uUsed + uBuy) { c = buy * (0.75 + 0.25*sin(uT*5.0)); al = 1.0; }
        gl_FragColor = vec4(c, al); }`,
  }));
  coinHolder.add(capRing);

  /* ---------- your stack (grows with the amount) ---------- */
  const MAXS = 42;
  const stackGeo = coinGeometry(0.075, 40); stackGeo.rotateX(Math.PI / 2);
  const stack = new THREE.InstancedMesh(stackGeo, gold, MAXS);
  const stackBase = new THREE.Vector3(2.35, 0.73, 1.35);
  stack.count = 0; scene.add(stack);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 0.06, 64), stoneMat); plate.position.set(stackBase.x, 0.7, stackBase.z); scene.add(plate);
  const plateRim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.01, 6, 96), gold); plateRim.rotation.x = Math.PI / 2; plateRim.position.set(stackBase.x, 0.73, stackBase.z); scene.add(plateRim);
  const slots = Array.from({ length: MAXS }, (_, i) => ({ y: 0, t: 1, spin: Math.random() * 6.28 }));
  let shown = 0, targetCount = 0;

  /* ---------- gold dust ---------- */
  const DN = reduced ? 400 : 1600;
  const dp = new Float32Array(DN * 3), dsp = new Float32Array(DN);
  for (let i = 0; i < DN; i++) { const r = 2 + Math.random() * 22, a = Math.random() * 6.28; dp[i * 3] = Math.cos(a) * r; dp[i * 3 + 1] = Math.random() * 12; dp[i * 3 + 2] = Math.sin(a) * r; dsp[i] = 0.1 + Math.random() * 0.4; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xe2c736, size: 0.05, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending });
  const dust = new THREE.Points(dg, dustMat); scene.add(dust);

  /* ---------- falling-in streaks (intro) ---------- */
  const SN = 700, sp = new Float32Array(SN * 6);
  for (let i = 0; i < SN; i++) { const r = 1.5 + Math.random() * 14, a = Math.random() * 6.28, y = Math.random() * 60; const x = Math.cos(a) * r, z = Math.sin(a) * r; sp.set([x, y, z, x, y + 1.2, z], i * 6); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const streaks = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: 0xe2c736, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(streaks);
  // portal rings you fall through
  const portals = [34, 26, 18].map((y, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(5 - i * 0.8, 0.05, 8, 160), new THREE.MeshBasicMaterial({ color: 0xe2c736, transparent: true, opacity: 0 })); m.rotation.x = Math.PI / 2; m.position.y = y; scene.add(m); return m; });

  /* ---------- flying coins for celebrate() ---------- */
  const FN = 36;
  const flyers = Array.from({ length: FN }, () => { const m = new THREE.Mesh(stackGeo, gold); m.visible = false; m.scale.setScalar(0.22); scene.add(m); return m; });
  let celebrateAt = -1;

  /* ---------- camera + layout ---------- */
  const look = new THREE.Vector3(), camRest = new THREE.Vector3(), lookRest = new THREE.Vector3();
  let wide = true;
  st.onResize = (w, h) => {
    wide = w / h > 1.05;
    // desktop: world sits left of the console; phone: plinth in the top half
    if (wide) { camRest.set(1.6, 3.1, 9.4); lookRest.set(1.75, 1.9, 0); }
    else { camRest.set(1.0, 3.0, 10.8); lookRest.set(1.05, 1.45, 0); }
  };
  st.resize();

  const INTRO = reduced ? 0 : 2.8;
  let t0 = null, spinBoost = 0, pulse = 0, pulseColor = new THREE.Color('#fff0b8');
  const baseBeam = new THREE.Color('#fff0b8');
  const tmp = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(0.62, 1, 0.62);

  st.onTick((dt, t) => {
    if (t0 === null) t0 = t;
    const T = t - t0;
    const k = INTRO ? clamp(T / INTRO) : 1;
    const e = ease(k);
    // intro: fall from high above, through the portals, and level out
    camera.position.set(
      lerp(0.2, camRest.x, e) + st.pointer.x * 0.35 * e,
      lerp(46, camRest.y, e) + st.pointer.y * 0.2 * e,
      lerp(0.6, camRest.z, ease(clamp((k - 0.25) / 0.75)))
    );
    look.set(lerp(0, lookRest.x, e), lerp(30, lookRest.y, Math.pow(e, 0.7)), lerp(0, lookRest.z, e));
    camera.lookAt(look);
    const fallV = (1 - k) * (k > 0 ? 1 : 0);
    streaks.material.opacity = fallV * 0.8;
    streaks.position.y = (T * 40) % 30 * fallV;
    portals.forEach((p, i) => { p.material.opacity = (1 - smooth(0.3 + i * 0.15, 0.6 + i * 0.15, k)) * fallV * 2; p.rotation.z = t * (0.3 + i * 0.2); });

    rings.forEach((g) => (g.rotation.y = t * 0.02 * g.userData.dir));
    dust.rotation.y = t * 0.01;
    for (let i = 0; i < DN; i++) { dp[i * 3 + 1] += dsp[i] * dt * 0.25; if (dp[i * 3 + 1] > 12) dp[i * 3 + 1] = 0; }
    dg.attributes.position.needsUpdate = true;

    // the coin: slow turn, faster while signing
    spinBoost = Math.max(0, spinBoost - dt * 0.6);
    coin.rotation.y += dt * (0.35 + spinBoost * 6);
    coinHolder.position.y = 2.55 + Math.sin(t * 1.1) * 0.06;
    capRing.rotation.z = 0;
    capRing.lookAt(camera.position);
    ringU.uT.value = t;
    beam.material.uniforms.uT.value = t;

    // beam pulses (gold for good news, red for errors)
    pulse = Math.max(0, pulse - dt * 1.2);
    beam.material.uniforms.uC.value.copy(baseBeam).lerp(pulseColor, pulse);
    beam.material.uniforms.uI.value = 1 + pulse * 2.5 + spinBoost * 1.5;
    beamLight.color.copy(baseBeam).lerp(pulseColor, pulse);

    // stack: coins drop in one by one, or lift away when the amount goes down
    if (shown < targetCount) { slots[shown].t = 0; shown++; }
    else if (shown > targetCount) shown--;
    stack.count = shown;
    for (let i = 0; i < shown; i++) {
      const s = slots[i]; s.t = Math.min(1, s.t + dt * 3.2);
      const y = stackBase.y + 0.04 + i * 0.078 + (1 - ease(s.t)) * 2.2;
      tmp.set(stackBase.x + Math.sin(i * 2.1) * 0.02, y, stackBase.z + Math.cos(i * 1.7) * 0.02);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.spin + (1 - s.t) * 4);
      m4.compose(tmp, q, sc); stack.setMatrixAt(i, m4);
    }
    stack.instanceMatrix.needsUpdate = true;

    // celebration: coins fly from tower tops to your stack, then a shockwave
    if (celebrateAt >= 0) {
      const ct = t - celebrateAt;
      flyers.forEach((f, i) => {
        const tt = clamp((ct - i * 0.035) / 1.3);
        f.visible = tt > 0 && tt < 1;
        if (!f.visible) return;
        const src = f.userData.src;
        const a = src.local.clone().applyMatrix4(src.grp.matrixWorld);
        const mid = a.clone().lerp(stackBase, 0.5); mid.y += 3.2; mid.z -= 2.5; // arc up and behind, away from the camera
        const u = ease(tt);
        tmp.copy(a).multiplyScalar((1 - u) * (1 - u)).add(mid.clone().multiplyScalar(2 * (1 - u) * u)).add(stackBase.clone().multiplyScalar(u * u));
        f.position.copy(tmp); f.rotation.set(tt * 12, tt * 7, 0);
      });
      const wv = clamp((ct - 1.2) / 1.4);
      wave.material.opacity = wv > 0 && wv < 1 ? (1 - wv) * 0.9 : 0;
      wave.scale.setScalar(1 + wv * 18);
      if (ct > 3) celebrateAt = -1;
    }
  });

  let introDone = null;
  const intro = new Promise((r) => (introDone = r));
  setTimeout(() => introDone(), INTRO * 1000 + 100);

  return {
    start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)),
    intro,
    /** share of the 1,000,000,000 cap minted so far (0..1) */
    setUsed(used) { ringU.uUsed.value = clamp(used); },
    /** stack: 0..1 fill of the plate; ring: share of the total cap this purchase adds */
    setPurchase(stack, ring = 0) { ringU.uBuy.value = clamp(ring, 0, 1 - ringU.uUsed.value); targetCount = stack > 0 ? Math.max(1, Math.round(clamp(stack) * MAXS)) : 0; },
    signing(on = true) { if (on) spinBoost = 1.4; },
    pulse(kind = 'good') { pulse = 1; pulseColor.set(kind === 'bad' ? '#ff4b3a' : '#ffd84a'); },
    celebrate() {
      flyers.forEach((f) => (f.userData.src = towerTops[(Math.random() * towerTops.length) | 0]));
      celebrateAt = st.time; pulse = 1; pulseColor.set('#ffd84a');
    },
  };
}
