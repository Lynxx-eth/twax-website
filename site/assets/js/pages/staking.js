import { enhance, mountScene, pinHero, onView } from '../site.js';

mountScene('#stage', () => import('../scenes/staking.js')).then((api) => api && pinHero(api, '+=60%'));

const STREAMS = [
  { n: 'Developer stake', s: 'Starts with a proposed 1,000 XRS staked. Net realized rewards:', a: 'TWAX buyback and permanent burn', b: 'XRS purchases that fund baskets' },
  { n: 'Creator fees', s: 'Net fees from apps that charge one:', a: 'TWAX buyback and permanent burn', b: 'Rewards for eligible stakers' },
  { n: 'Community treasury', s: 'A separate proposed 1,000 XRS. Net realized rewards:', a: 'TWAX buybacks and staking support', b: 'Rewards for eligible stakers' },
];
const box = document.querySelector('#streams');
box.innerHTML = STREAMS.map((x) => `<div class="stream"><div><h3>${x.n}</h3><p class="src">${x.s}</p></div><div><div class="gs" aria-hidden="true"><i class="a"></i><i class="b"></i></div><div class="gl"><div><b>50%</b>${x.a}</div><div><b>50%</b>${x.b}</div></div></div></div>`).join('');
onView('.stream', (s) => s.classList.add('in'));

const H = [['0–6', 100], ['6–12', 50], ['12–18', 25], ['18–24', 12.5], ['24–30', 6.25], ['30–36', 3.125], ['36–42', 1.5625], ['42–48', 0.78125]];
document.querySelector('#halving').innerHTML = H.map(([m, v], i) => `<div class="row" style="--i:${i}"><div><b>Months ${m}</b></div><div class="bar"><i style="--w:${Math.max(v, 0.6)}%"></i></div><div class="v">${v}%</div></div>`).join('') + '<div class="row" style="--i:8"><div><b>After 48</b></div><div class="bar"><i style="--w:0.4%"></i></div><div class="v">keeps halving</div></div>';
enhance(document.querySelector('#halving'));
