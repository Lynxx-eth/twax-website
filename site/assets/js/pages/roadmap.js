import { mountScene, pinHero, gsap, RM, popNumber, toast } from '../site.js';

const PH = [
  ['I', 'Specification', 'Finalize the allocation, wallet cap, launch format, basket formula, reward definitions, Year-3 accelerator and governance limits.'],
  ['II', 'Development', 'Build the token, launch manager, baskets, Xeris adapter, fees, rewards, buybacks, burns, halving, API and dashboard.'],
  ['III', 'Testing and security', 'Run economic simulations, cap and accounting tests, native staking integration tests, independent audits and reproducible builds.'],
  ['IV', 'Community launch', 'Deploy the fixed-supply token, launch mechanism, TWAX/XRS pair, XRS staking, public code, API and dashboard.'],
  ['V', 'Ecosystem expansion', 'Support open applications, developer grants, integrations, staked voting and funded four-year distributions.'],
];
const esc = (s) => s.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
document.querySelector('#phases').innerHTML = PH.map(([n, t, d]) => `<li><span class="n">${n}</span><h3>${t}</h3><p>${d}</p></li>`).join('');

const hud = document.querySelector('#hud'), copy = document.querySelector('#rmCopy'), hero = document.querySelector('.rm');
const dots = document.querySelector('#hudDots');
dots.innerHTML = PH.map(() => '<span><i></i></span>').join('');
const fa = document.querySelector('#faceA'), fb = document.querySelector('#faceB');
const faceHTML = (i) => `<span class="ph">Phase ${PH[i][0]} of V</span><h3>${PH[i][1]}</h3><p>${PH[i][2]}</p>`;
let cur = -1, front = fa, back = fb;
fa.innerHTML = faceHTML(0); gsap?.set(fb, { rotateX: -90 });
function show(i) {
  if (i === cur) return;
  const dir = i > cur ? 1 : -1;
  const first = cur < 0;
  cur = i;
  if (first || RM || !gsap) { front.innerHTML = faceHTML(i); return; }
  // cube transition: the current face rolls away as the next rolls in
  back.innerHTML = faceHTML(i);
  gsap.fromTo(back, { rotateX: -90 * dir }, { rotateX: 0, duration: 0.7, ease: 'power3.inOut' });
  gsap.to(front, { rotateX: 90 * dir, duration: 0.7, ease: 'power3.inOut' });
  [front, back] = [back, front];
}

mountScene('#stage', () => import('../scenes/roadmap.js')).then((api) => {
  if (!api) return;
  pinHero(api, '+=420%', (p) => {
    const on = p > 0.04;
    hud.classList.toggle('on', on); hero.classList.toggle('hud-on', on);
    copy.style.opacity = Math.max(0, 1 - p * 8);
    // map progress to the nearest stop the camera is approaching
    const u = 0.02 + p * 0.9;
    let idx = 0; api.stops.forEach((s, k) => { if (u >= s - 0.09) idx = k; });
    show(idx);
    [...dots.children].forEach((d, k) => { const a = (u - (api.stops[k] - 0.1)) / 0.2; d.firstChild.style.transform = `scaleX(${Math.min(1, Math.max(0, a))})`; });
  });
});

/* Appendix A checklist (kept in this browser only) */
const DEC = [
  ['Launch allocation', 'Exact sub-allocations, custody, vesting and liquidity control'],
  ['Wallet cap scope', 'Official launch routes, cumulative accounting, eligibility approach'],
  ['Fair launch or presale', 'Price discovery, sale window, refunds, proceeds custody, allocation rules'],
  ['Basket funding', 'Amount and source of XRS principal for each basket'],
  ['Native staking', 'Account, signer, minimum, validator, reward, unbonding and contract rules'],
  ['Holder rewards', 'Reward asset, calculation, eligibility and funding limits'],
  ['Treasury buybacks', 'How much is burned versus kept for staking support'],
  ['Year-3 accelerator', 'Buyback cadence, eligible reserves, execution limits, reporting'],
  ['Airdrop', 'Separate funding, or a disclosed carve-out from reward allocations'],
  ['Creator fees', 'Fee rate, covered activity, collection and net-revenue calculation'],
  ['Governance', 'Vote weight, snapshots, quorum, proposal scope and boundaries'],
  ['Immutability', 'Upgrade authority, key removal, deployment checks and emergency limits'],
];
const KEY = 'twax-decisions';
let saved = []; try { saved = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (_) {}
const box = document.querySelector('#decisions');
box.innerHTML = DEC.map(([t, d], i) => `<label class="dec"><span class="cbx"><input type="checkbox" data-k="${i}"${saved.includes(i) ? ' checked' : ''}><span class="box"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><span><b>${esc(t)}</b><small>${esc(d)}</small></span></span></label>`).join('');
const cnt = document.querySelector('#dCount');
function upd(announce) {
  const on = [...box.querySelectorAll('input:checked')].map((x) => +x.dataset.k);
  try { localStorage.setItem(KEY, JSON.stringify(on)); } catch (_) {}
  cnt.dataset.pop = String(on.length); popNumber(cnt);
  if (announce && on.length === DEC.length) toast('All 12 decisions reviewed');
}
box.addEventListener('change', () => upd(true));
upd(false);
