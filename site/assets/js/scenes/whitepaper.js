// Whitepaper: an open paper book on a dark desk. Pages curl over the spine one by one.
import { THREE, Stage, loadEnv, clamp, smooth } from '../three-kit.js';

function pageTex(seed, title) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 680;
  const g = c.getContext('2d');
  g.fillStyle = '#f2f1ec'; g.fillRect(0, 0, 512, 680);
  g.fillStyle = '#9a9a96'; g.font = '600 13px Manrope, sans-serif'; g.fillText('THE TWAX PROTOCOL  ·  VERSION 2.0 DRAFT', 40, 44);
  g.fillRect(40, 56, 432, 1);
  g.fillStyle = '#111'; g.font = '26px Dela, sans-serif'; g.fillText(title, 40, 104);
  let y = 140, r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  while (y < 640) {
    if (rnd() < 0.12) { y += 14; g.fillStyle = '#222'; g.fillRect(40, y, 160 + rnd() * 120, 9); y += 26; continue; }
    if (rnd() < 0.08) { g.fillStyle = '#e2c736'; g.fillRect(40, y, 432, 54); g.fillStyle = 'rgba(0,0,0,.35)'; for (let k = 0; k < 3; k++) g.fillRect(52, y + 12 + k * 14, 300 + rnd() * 100, 5); y += 72; continue; }
    g.fillStyle = '#a7a7a2';
    g.fillRect(40, y, 432 * (y % 5 === 0 ? 0.6 : 0.88 + rnd() * 0.12), 5);
    y += 15;
  }
  g.fillStyle = '#9a9a96'; g.font = '600 12px Manrope, sans-serif'; g.fillText(`Page ${seed}`, 432, 660);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const TITLES = ['Executive summary', 'Token supply', '1% wallet cap', 'Fair launch', 'Staking baskets', 'Halving schedule', 'Year-3 phase', 'Buybacks and burns', 'Open economy', 'Security', 'Roadmap', 'Disclosures'];

export async function mount(canvas, { reduced } = {}) {
  const st = new Stage(canvas, { fov: 30, reduced });
  const { scene, camera } = st;
  camera.position.set(0, 4.6, 6.2);
  camera.lookAt(0, 0, 0);
  await loadEnv(st, 'studio', { intensity: 1.2 });
  await (document.fonts?.ready || Promise.resolve());
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const dl = new THREE.DirectionalLight(0xffffff, 1.4); dl.position.set(-2, 6, 3); scene.add(dl);

  const book = new THREE.Group(); scene.add(book);
  const W = 1.5, H = 2.0;
  const texs = TITLES.map((t, i) => pageTex(i + 1, t));
  // block of pages on each side
  const blockMat = new THREE.MeshStandardMaterial({ color: '#e9e8e2', roughness: 0.9 });
  const coverMat = new THREE.MeshStandardMaterial({ color: '#111', metalness: 0.4, roughness: 0.45 });
  const mkSide = (sx) => {
    const g = new THREE.Group();
    const cover = new THREE.Mesh(new THREE.BoxGeometry(W + 0.08, 0.04, H + 0.12), coverMat); cover.position.set(sx * (W / 2 + 0.02), -0.12, 0); g.add(cover);
    const blk = new THREE.Mesh(new THREE.BoxGeometry(W, 0.16, H), blockMat); blk.position.set(sx * W / 2, -0.02, 0); g.add(blk);
    return g;
  };
  book.add(mkSide(1), mkSide(-1));
  const topL = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: texs[0], roughness: 0.85 }));
  topL.rotation.x = -Math.PI / 2; topL.position.set(-W / 2, 0.062, 0); book.add(topL);
  const topR = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: texs[1], roughness: 0.85 }));
  topR.rotation.x = -Math.PI / 2; topR.position.set(W / 2, 0.062, 0); book.add(topR);
  // gold ribbon
  const rib = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.005, H + 0.5), new THREE.MeshStandardMaterial({ color: '#e2c736', metalness: 1, roughness: 0.3 }));
  rib.position.set(0.02, 0.07, 0.2); book.add(rib);

  // the turning page: bends around the spine (x = 0) as it flips
  const geo = new THREE.PlaneGeometry(W, H, 48, 1); geo.translate(W / 2, 0, 0);
  const pu = { uFlip: { value: 0 }, uFront: { value: texs[1] }, uBack: { value: texs[2] }, uW: { value: W } };
  const pm = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: pu,
    vertexShader: `uniform float uFlip, uW; varying vec2 vUv; varying float vShade;
      void main(){ vUv = uv; vec3 p = position; float a = uFlip*3.14159265;
        float bend = sin(uFlip*3.14159265)*0.85; float k = p.x/uW;
        float ang = a + bend*k*k*1.2; float r = p.x;
        vec3 q = vec3(cos(ang)*r, sin(ang)*r*0.95 + 0.07, -p.y);
        vShade = 0.72 + 0.28*abs(cos(ang));
        gl_Position = projectionMatrix*modelViewMatrix*vec4(q,1.0); }`,
    fragmentShader: `uniform sampler2D uFront, uBack; varying vec2 vUv; varying float vShade;
      void main(){ vec4 c = gl_FrontFacing ? texture2D(uFront, vUv) : texture2D(uBack, vec2(1.0-vUv.x, vUv.y));
        gl_FragColor = vec4(c.rgb*vShade, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const page = new THREE.Mesh(geo, pm);
  page.rotation.x = 0; // geometry y maps to world z via shader
  book.add(page);

  let lay = { x: 0, y: 0, s: 1 };
  st.onResize = (w, h) => { lay = w / h > 1.05 ? { x: 1.8, y: 0.1, s: 0.98 } : { x: 0, y: 0.75, s: 0.6 }; };
  st.resize();

  let idx = 1;
  st.onTick((dt, t) => {
    const T = 2.2;
    const ph = reduced ? 0.45 : (t % T) / T;
    const f = smooth(0.15, 0.85, ph);
    const n = reduced ? 1 : Math.floor(t / T);
    if (n !== idx) { idx = n; const i = (n * 2 + 1) % texs.length; pu.uFront.value = texs[i]; pu.uBack.value = texs[(i + 1) % texs.length]; topR.material.map = texs[(i + 2) % texs.length]; topL.material.map = texs[(i - 1 + texs.length) % texs.length]; }
    if (f > 0.98) topL.material.map = pu.uBack.value;
    pu.uFlip.value = f;
    book.rotation.y = -0.25 + st.pointer.x * 0.25 + st.progress * 0.4;
    book.rotation.x = st.pointer.y * 0.1;
    book.position.set(lay.x, lay.y + Math.sin(t * 0.8) * 0.03, 0); book.scale.setScalar(lay.s);
  });
  return { start: () => st.start(), stop: () => st.stop(), setProgress: (p) => st.setProgress(clamp(p)) };
}
