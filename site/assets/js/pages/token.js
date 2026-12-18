import { enhance, mountScene, pinHero } from '../site.js';
import { SLICES } from '../scenes/token.js';
import { subscribe, SNAPSHOT, MAX_SUPPLY } from '../market.js';

const fmt = (n) => Math.round(n).toLocaleString('en-US');
const rows = document.querySelector('#alloc');
rows.innerHTML = SLICES.map((a) => `<div class="row" data-slice="${a.key}"><div class="nm"><b><span class="sw" style="background:${a.color}"></span>${a.name}</b></div><div class="bar"><i style="--w:50%"></i></div><div class="v"><span data-amt>—</span> <span class="muted" data-pct></span></div></div>`).join('')
  + '<div class="row"><div class="nm"><b><span class="sw"></span>Reserved for a team, treasury or presale</b></div><div class="bar"><i style="--w:0%"></i></div><div class="v">0 <span class="muted">0%</span></div></div>';
enhance(rows);

const ov = document.querySelector('#labels');
ov.innerHTML = SLICES.map((a) => `<div class="lbl"><i></i><b>${a.key === 'minted' ? 'Minted' : 'Not minted yet'}</b><span data-lp>—</span></div>`).join('');
const lbls = [...ov.children];
let prog = 0, scene = null, frac = SNAPSHOT.supply / MAX_SUPPLY;

function show(supply, live) {
  frac = Math.min(1, supply / MAX_SUPPLY);
  const parts = { minted: supply, open: MAX_SUPPLY - supply };
  for (const r of rows.querySelectorAll('[data-slice]')) {
    const v = parts[r.dataset.slice], pct = v / MAX_SUPPLY * 100;
    r.querySelector('[data-amt]').textContent = fmt(v);
    r.querySelector('[data-pct]').textContent = pct.toFixed(1) + '%';
    r.querySelector('.bar i').style.setProperty('--w', pct + '%');
  }
  lbls[0].querySelector('[data-lp]').textContent = (frac * 100).toFixed(1) + '%';
  lbls[1].querySelector('[data-lp]').textContent = ((1 - frac) * 100).toFixed(1) + '%';
  const m = document.querySelector('[data-minted]');
  if (m) m.textContent = fmt(supply);
  const src = document.querySelector('[data-src]');
  if (src && !live) src.firstChild.textContent = `Read by hand from the Xeris mainnet node on ${SNAPSHOT.when}. Live figures load on the published website. Check it yourself on the `;
  scene?.setMinted(frac);
}
show(SNAPSHOT.supply, false);
subscribe((j) => (j ? show(j.token.supply, true) : show(SNAPSHOT.supply, false)));

mountScene('#stage', () => import('../scenes/token.js')).then((api) => {
  if (!api) return;
  scene = api;
  api.setMinted(frac);
  api.onFrame(() => {
    const pts = api.anchors();
    const vis = Math.min(1, Math.max(0, (prog - 0.45) / 0.25));
    pts.forEach((p, i) => { lbls[i].style.transform = `translate(${p.x}px,${p.y - 10}px)`; lbls[i].style.opacity = vis; });
  });
  pinHero(api, '+=110%', (p) => { prog = p; });
});
