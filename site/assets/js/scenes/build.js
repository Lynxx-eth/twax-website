// Build: the TWAX coin and an orbit ring rendered live as ASCII characters,
// like code drawing itself. Uses three.js' AsciiEffect.
import { THREE, Stage, makeCoin, clamp } from '../three-kit.js';
import { AsciiEffect } from 'three/addons/effects/AsciiEffect.js';

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced, dpr: 1 });
  const { scene, camera } = st;
  camera.position.set(0, 0, 6);
  scene.background = new THREE.Color(0x000000);
  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const l1 = new THREE.DirectionalLight(0xffffff, 2.6); l1.position.set(3, 3, 4); scene.add(l1);
  const l2 = new THREE.DirectionalLight(0xffffff, 0.9); l2.position.set(-4, -2, 2); scene.add(l2);

  const root = new THREE.Group(); scene.add(root);
  const coin = makeCoin({ thickness: 0.2 });
  coin.traverse((o) => { if (o.material?.isShaderMaterial) o.visible = false; });
  coin.userData.edgeMat.color = new THREE.Color('#ffffff'); coin.userData.edgeMat.metalness = 0.3; coin.userData.edgeMat.roughness = 0.5;
  root.add(coin);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.09, 16, 120), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }));
  root.add(ring);
  const cube = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }));
  root.add(cube);

  const effect = new AsciiEffect(st.renderer, ' .:-=+*#%@', { invert: true, resolution: 0.16 });
  const host = canvas.parentElement;
  canvas.style.display = 'none';
  effect.domElement.className = 'ascii';
  host.append(effect.domElement);
  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { effect.setSize(w, h); lay = w / h > 1.05 ? { x: 1.55, y: -0.1, s: 0.74 } : { x: 0, y: 0.95, s: 0.6 }; };
  st.resize();
  st.render = () => effect.render(scene, camera);

  let acc = 0;
  const baseFrame = st.frame.bind(st);
  // ASCII rebuilds DOM text each frame; 30 fps is plenty
  st.frame = (dt) => { acc += dt; if (dt && acc < 1 / 30) return; acc = 0; baseFrame(dt); };
  st.onTick((dt, t) => {
    coin.rotation.y = t * 0.9 + st.pointer.x * 0.5;
    coin.rotation.x = Math.sin(t * 0.5) * 0.25 - st.pointer.y * 0.3;
    ring.rotation.x = 1.2 + Math.sin(t * 0.3) * 0.2; ring.rotation.y = t * 0.4;
    cube.position.set(Math.cos(t * 0.8) * 1.7, Math.sin(t * 0.8) * 0.5, Math.sin(t * 0.8) * 1.7);
    cube.rotation.set(t, t * 1.3, 0);
    root.position.set(lay.x, lay.y, 0); root.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
