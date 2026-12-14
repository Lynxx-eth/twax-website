// Community: a holographic TWAX community pass. Its foil shifts colour with the angle
// you see it from; it turns toward the pointer while small coins orbit.
import { THREE, Stage, loadEnv, makeCoin, clamp } from '../three-kit.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function cardTex(img) {
  const c = document.createElement('canvas'); c.width = 640; c.height = 1000;
  const g = c.getContext('2d');
  g.fillStyle = '#0c0c0c'; g.fillRect(0, 0, 640, 1000);
  g.strokeStyle = 'rgba(226,199,54,.5)'; g.lineWidth = 2;
  for (let y = 60; y < 1000; y += 46) { g.beginPath(); g.moveTo(40, y); g.lineTo(600, y - 30); g.stroke(); }
  g.drawImage(img, 120, 200, 400, 400);
  g.fillStyle = '#f4f4ef'; g.font = '64px Dela, sans-serif'; g.fillText('TWAX', 48, 110);
  g.font = '700 30px Manrope, sans-serif'; g.fillStyle = '#e2c736'; g.fillText('Community pass', 48, 160);
  g.fillStyle = '#f4f4ef'; g.font = '600 26px Manrope, sans-serif'; g.fillText('Holder', 48, 820);
  g.fillStyle = '#a3a6aa'; g.font = '400 24px Manrope, sans-serif'; g.fillText('Built by the community', 48, 860);
  g.fillStyle = '#e2c736'; g.font = '400 22px JBM, monospace'; g.fillText('$TWAX / XRS', 48, 940);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 0, 7);
  await loadEnv(st, 'studio', { intensity: 1.5 });
  await (document.fonts?.ready || Promise.resolve());
  const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = 'assets/img/coin-512.png'; });
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));

  const root = new THREE.Group(); scene.add(root);
  const card = new THREE.Group(); root.add(card);
  const body = new THREE.Mesh(new RoundedBoxGeometry(1.6, 2.5, 0.04, 4, 0.08), new THREE.MeshStandardMaterial({ color: '#c6c8ca', metalness: 1, roughness: 0.2 }));
  card.add(body);
  const U = { uMap: { value: cardTex(img) }, uT: { value: 0 } };
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.4), new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: `uniform sampler2D uMap; uniform float uT; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      vec3 hue(float h){ return clamp(abs(mod(h*6.0+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.); }
      void main(){ vec3 base = texture2D(uMap, vUv).rgb;
        float f = dot(vN, vV);
        float band = vUv.x*1.3 + vUv.y*0.7 + vN.x*2.2 + vN.y*1.6 + uT*0.05;
        vec3 foil = hue(fract(band));
        float lines = 0.5 + 0.5*sin((vUv.x + vUv.y)*120.0);
        float m = smoothstep(0.02, 0.4, 1.0 - f) * 0.32 + 0.05;
        vec3 c = base + foil * m * (0.35 + 0.25*lines) * (1.0 - smoothstep(0.6, 1.0, length(base)));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  face.position.z = 0.021; card.add(face);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.4), new THREE.MeshStandardMaterial({ color: '#141414', metalness: 0.6, roughness: 0.4 }));
  back.position.z = -0.021; back.rotation.y = Math.PI; card.add(back);

  const orbiters = [0, 1, 2, 3].map((i) => { const c = makeCoin(); c.scale.setScalar(0.22); root.add(c); return c; });

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.7, y: 0, s: 1 } : { x: 0, y: 0.85, s: 0.56 }; };
  st.resize();
  st.onTick((dt, t) => {
    U.uT.value = t;
    card.rotation.y = st.pointer.x * 0.6 + Math.sin(t * 0.6) * 0.18 + st.progress * 0.8;
    card.rotation.x = -st.pointer.y * 0.35 + Math.sin(t * 0.45) * 0.06;
    card.position.y = Math.sin(t * 0.9) * 0.06;
    orbiters.forEach((c, i) => { const a = t * 0.5 + (i * Math.PI) / 2; c.position.set(Math.cos(a) * 1.55, Math.sin(a * 1.3) * 0.9, Math.sin(a) * 1.55); c.rotation.y = t * 1.5 + i; });
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
