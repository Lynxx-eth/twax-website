// Burn: a bought-back coin slides in, then burns away from the bottom up.
// The burn front uses a cloud-noise texture; its glow is coloured by a real lava photo.
import { THREE, Stage, loadEnv, makeCoin, tex, clamp, smooth, lerp } from '../three-kit.js';

function burnify(mat, U) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPL;\nuniform vec3 uCenter; uniform float uScale;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPL = ((modelMatrix * vec4(transformed, 1.0)).xyz - uCenter) / uScale;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPL; uniform float uBurn; uniform sampler2D uCloud; uniform sampler2D uLava;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float n = texture2D(uCloud, vPL.xy * 0.42 + 0.5).r * 0.7 + texture2D(uCloud, vPL.xy * 1.4 + 0.27).r * 0.3;
        float h = clamp((vPL.y + 1.05) * 0.48, 0.0, 1.0);
        float v = n * 0.55 + h * 0.45;
        float th = uBurn * 1.25 - 0.12;
        if (v < th) discard;
        float edge = smoothstep(th + 0.075, th, v);
        vec3 lava = texture2D(uLava, vPL.xy * 0.5 + 0.5).rgb;
        vec3 hot = mix(vec3(1.0, 0.36, 0.04), vec3(1.0, 0.86, 0.35), lava.r);
        float char = smoothstep(th + 0.22, th + 0.02, v) * (1.0 - edge);
        gl_FragColor.rgb = mix(gl_FragColor.rgb * (1.0 - char * 0.75), hot * 2.4, edge);`);
  };
  mat.needsUpdate = true;
}

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 0, 6.4);
  await loadEnv(st, 'studio', { intensity: 1.5 });
  scene.add(new THREE.AmbientLight(0xffffff, 0.2));
  const fire = new THREE.PointLight(0xff7a1a, 0, 6); fire.position.set(0, -0.6, 1.2); scene.add(fire);

  const root = new THREE.Group(); scene.add(root);
  const U = { uBurn: { value: 0 }, uCloud: { value: tex('assets/tex/lava_cloud.png', { srgb: false, repeat: true }) }, uLava: { value: tex('assets/tex/lavatile.jpg', { repeat: true }) }, uCenter: { value: new THREE.Vector3() }, uScale: { value: 1 } };
  const coin = makeCoin();
  coin.traverse((o) => { if (o.isMesh && o.material && !o.material.isShaderMaterial) { o.material = o.material.clone(); burnify(o.material, U); } if (o.material?.isShaderMaterial) o.visible = false; });
  root.add(coin);

  // smouldering backdrop: the lava photo, very dim, brightening as the coin burns
  const back = new THREE.Mesh(new THREE.CircleGeometry(2.4, 64), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uLava: U.uLava, uI: { value: 0 }, uT: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 vUv; uniform sampler2D uLava; uniform float uI, uT; void main(){ vec2 p = vUv-0.5; float m = smoothstep(0.5,0.0,length(p)); vec3 c = texture2D(uLava, vUv*1.4 + vec2(0.0,-uT*0.03)).rgb; gl_FragColor = vec4(c*vec3(1.0,0.55,0.2), m*m*uI); }',
  }));
  back.position.z = -1.2; root.add(back);

  // embers
  const EN = 420;
  const ep = new Float32Array(EN * 3), el = new Float32Array(EN), ev = new Float32Array(EN * 3);
  for (let i = 0; i < EN; i++) el[i] = -1;
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.BufferAttribute(ep, 3));
  eg.setAttribute('aLife', new THREE.BufferAttribute(el, 1));
  const em = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uS: { value: 300 } },
    vertexShader: 'attribute float aLife; varying float vL; uniform float uS; void main(){ vL = aLife; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv; gl_PointSize = (aLife < 0.0 ? 0.0 : (0.03 + 0.04*aLife)) * uS / -mv.z; }',
    fragmentShader: 'varying float vL; void main(){ float d = length(gl_PointCoord-0.5); if (d>0.5 || vL<0.0) discard; vec3 c = mix(vec3(1.0,0.3,0.05), vec3(1.0,0.9,0.5), vL); gl_FragColor = vec4(c, smoothstep(0.5,0.0,d)*vL); }',
  });
  const embers = new THREE.Points(eg, em); embers.frustumCulled = false; root.add(embers);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => {
    lay = w / h > 1.05 ? { x: 1.7, y: -0.2, s: 0.95 } : { x: 0, y: 0.8, s: 0.58 };
    em.uniforms.uS.value = (h * st.renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  };
  st.resize();

  const CYCLE = 7.5;
  let spawn = 0;
  st.onTick((dt, t) => {
    const ct = reduced ? 2.2 : t % CYCLE;
    const enter = smooth(0, 1.2, ct);
    const burn = reduced ? 0.35 : smooth(1.6, 5.8, ct);
    U.uBurn.value = burn;
    coin.position.x = (1 - enter) * 4;
    coin.rotation.y = (1 - enter) * -2.4 + Math.sin(t * 0.6) * 0.18 + st.pointer.x * 0.3;
    coin.rotation.x = -st.pointer.y * 0.2;
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
    root.updateMatrixWorld(true);
    coin.getWorldPosition(U.uCenter.value);
    U.uScale.value = lay.s;
    const active = burn > 0.01 && burn < 0.97;
    fire.intensity = active ? 6 * Math.sin(burn * Math.PI) : 0;
    back.material.uniforms.uI.value = (active ? 0.25 + 0.5 * Math.sin(burn * Math.PI) : 0.08);
    back.material.uniforms.uT.value = t;
    // embers rise from the burn front
    const frontY = (burn * 1.25 - 0.12 - 0.3) / 0.45 * 2 - 1.05;
    spawn += active ? dt * 160 : 0;
    for (let i = 0; i < EN; i++) {
      if (el[i] < 0) {
        if (spawn >= 1) {
          spawn -= 1;
          const y = clamp(frontY + (Math.random() - 0.3) * 0.5, -1, 1);
          const xr = Math.sqrt(Math.max(0, 1 - y * y));
          ep[i * 3] = coin.position.x + (Math.random() * 2 - 1) * xr; ep[i * 3 + 1] = y; ep[i * 3 + 2] = 0.1;
          ev[i * 3] = (Math.random() - 0.5) * 0.3; ev[i * 3 + 1] = 0.5 + Math.random() * 0.9; ev[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
          el[i] = 1;
        }
        continue;
      }
      el[i] -= dt / 1.7;
      ev[i * 3] += Math.sin(t * 3 + i) * dt * 0.6;
      ep[i * 3] += ev[i * 3] * dt; ep[i * 3 + 1] += ev[i * 3 + 1] * dt; ep[i * 3 + 2] += ev[i * 3 + 2] * dt;
      if (el[i] <= 0) el[i] = -1;
    }
    eg.attributes.position.needsUpdate = true; eg.attributes.aLife.needsUpdate = true;
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
