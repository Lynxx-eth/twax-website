import { enhance, mountScene, pinHero } from '../site.js';
import { ALLOC } from '../scenes/token.js';

const rows = document.querySelector('#alloc');
rows.innerHTML = ALLOC.map((a) => `<div class="row"><div class="nm"><b><span class="sw" style="background:${a.color}"></span>${a.name}</b></div><div class="bar"><i style="--w:${a.pct / 40 * 100}%"></i></div><div class="v">${a.amt} <span class="muted">${a.pct}%</span></div></div>`).join('');
enhance(rows);

const ov = document.querySelector('#labels');
ov.innerHTML = ALLOC.map((a) => `<div class="lbl"><i></i><b>${a.name}</b><span>${a.pct}%</span></div>`).join('');
const lbls = [...ov.children];
let prog = 0;

mountScene('#stage', () => import('../scenes/token.js')).then((api) => {
  if (!api) return;
  api.onFrame(() => {
    const pts = api.anchors();
    const show = Math.min(1, Math.max(0, (prog - 0.45) / 0.25));
    pts.forEach((p, i) => { lbls[i].style.transform = `translate(${p.x}px,${p.y - 10}px)`; lbls[i].style.opacity = show; });
  });
  pinHero(api, '+=110%', (p) => { prog = p; });
});
