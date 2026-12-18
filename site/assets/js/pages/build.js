import { mountScene, pinHero, ST, RM, gsap, icon, toast, enhance } from '../site.js';

mountScene('#stage', () => import('../scenes/build.js')).then((api) => api && pinHero(api, '+=50%'));

/* spiral gallery */
const LAYERS = [
  ['x-coin', 'Wallets and portfolio tools', 'See TWAX/XRS balances, baskets and rewards in one place.'],
  ['briefcase', 'Marketplaces and commerce', 'Let merchants and creators accept or exchange ecosystem assets.'],
  ['x-split', 'Payments and settlement', 'New ways to pay, and new routes into Xeris.'],
  ['cog-loop', 'AI agents and automation', 'Trading, treasury monitoring and support agents with explicit permissions.'],
  ['x-chart', 'Analytics and data', 'Public dashboards for supply, staking, fees, burns and liquidity.'],
  ['star-pulsating-loop', 'Games and community apps', 'Optional fun, participation programs and community distribution.'],
  ['document-code', 'Grants and APIs', 'Lower the cost of building Xeris-connected apps.'],
  ['x-cube', 'Subnets and infrastructure', 'Xeris subnet-compatible services, where interfaces and governance allow.'],
];
const helix = document.querySelector('#helix');
helix.innerHTML = LAYERS.map(([ic, t, d]) => `<div class="hx">${icon(ic)}<b>${t}</b><span>${d}</span></div>`).join('');
const hx = [...helix.children];
function turn(p) {
  const mob = innerWidth < 700;
  const R = mob ? 230 : 430, STEP = 42, RISE = mob ? 60 : 78;
  const rot = p * (LAYERS.length - 1) * STEP;
  hx.forEach((el, i) => {
    const a = i * STEP - rot;
    const y = (i - p * (LAYERS.length - 1)) * RISE;
    const vis = Math.max(0, Math.cos((a * Math.PI) / 180));
    el.style.transform = `rotateY(${a}deg) translateZ(${R}px) translateY(${y}px)`;
    el.style.opacity = (0.1 + vis * 0.9).toFixed(3);
    el.style.zIndex = Math.round(vis * 100);
  });
  helix.style.transform = `translateZ(${-R}px)`;
}
turn(0);
addEventListener('resize', () => turn(last));
let last = 0;
if (ST && !RM) ST.create({ trigger: '#spiral', start: 'top top', end: '+=260%', pin: true, scrub: 0.8, onUpdate: (s) => { last = s.progress; turn(last); } });
else { last = 0; }

/* modules with text scramble on hover */
const MODS = [['token_core', 'Live: the Xeris native token, fixed cap, balances, transfers'], ['xeris_launchpad', 'Live, run by Xeris: mints TWAX as people buy'], ['staking_basket', 'Wallet-level XRS principal and reward accounting'], ['xeris_adapter', 'Integration with native Xeris staking'], ['developer_stake', 'Principal, reward accounting and authorization'], ['treasury', 'Community treasury principal and rewards'], ['creator_fees', 'Fee collection and the 50/50 split'], ['rewards', 'Holder reward calculations and payouts'], ['buyback', 'Transparent TWAX purchases using XRS'], ['burn', 'Permanent TWAX destruction and proof'], ['halving', 'The six-month reward schedule'], ['year3_accelerator', 'Post-month-36 buyback cadence'], ['public_api', 'Public data and app interfaces'], ['verification', 'Invariant tests, monitoring and audit reports']];
const mods = document.querySelector('#mods');
mods.innerHTML = MODS.map(([n, d]) => `<div class="mod"><code>${n}</code><span>${d}</span></div>`).join('');
mods.querySelectorAll('.mod').forEach((m) => {
  const c = m.querySelector('code'), txt = c.textContent;
  m.addEventListener('pointerenter', () => { if (!RM && gsap) gsap.to(c, { duration: 0.8, scrambleText: { text: txt, chars: 'abcdefghijklmnopqrstuvwxyz_01', speed: 0.7 } }); });
});

/* copy */
document.querySelector('#copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(document.querySelector('#codeTxt').textContent); toast('Example copied'); }
  catch (_) { toast('Copy is blocked here. Select the text instead.', 'alert-circle'); }
});
