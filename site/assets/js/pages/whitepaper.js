import { mountScene, pinHero, lenis, RM } from '../site.js';

mountScene('#stage', () => import('../scenes/whitepaper.js')).then((api) => api && pinHero(api, '+=50%'));

/* contents + scrollspy */
const doc = document.querySelector('#doc'), toc = document.querySelector('#toc'), wrap = toc.parentElement;
const hs = [...doc.querySelectorAll('h2[id]')];
toc.innerHTML = hs.map((h) => `<a href="#${h.id}">${h.textContent.replace(/\s+/g, ' ')}</a>`).join('');
const links = [...toc.children];
const cur = document.querySelector('#tocCur');
const spy = new IntersectionObserver((es) => {
  es.forEach((e) => { if (e.isIntersecting) { const i = hs.indexOf(e.target); links.forEach((l, k) => l.classList.toggle('on', k === i)); cur.textContent = links[i].textContent; } });
}, { rootMargin: '-20% 0px -70% 0px' });
hs.forEach((h) => spy.observe(h));
const btn = document.querySelector('#tocBtn');
btn.addEventListener('click', () => { const o = !wrap.hasAttribute('data-open'); o ? wrap.setAttribute('data-open', '') : wrap.removeAttribute('data-open'); btn.setAttribute('aria-expanded', o); });
toc.addEventListener('click', (e) => {
  const a = e.target.closest('a'); if (!a) return;
  e.preventDefault(); wrap.removeAttribute('data-open'); btn.setAttribute('aria-expanded', 'false');
  const t = document.querySelector(a.getAttribute('href'));
  lenis ? lenis.scrollTo(t, { offset: -90 }) : t.scrollIntoView({ behavior: RM ? 'auto' : 'smooth' });
});

/* summary flipbook with page curl */
const PAGES = [
  ['Executive summary', '<span class="big">$TWAX</span><p>A community coin on Xeris Mainnet Beta, hard-capped at 1,000,000,000 and traded against XRS.</p>', '#summary'],
  ['Supply', '<span class="big">1,000,000,000</span><p>Maximum supply, fixed at launch. 40% goes to the public launch and liquidity.</p>', '#s2'],
  ['Wallet cap', '<span class="big">10,000,000</span><p>The most any eligible wallet can buy through the official launch, across every phase.</p>', '#s3'],
  ['Staking baskets', '<span class="big">50/50</span><p>Every reward stream splits in half between buyback-and-burn and staking rewards or basket funding.</p>', '#s5'],
  ['Halving', '<span class="big">6 months</span><p>Community reward emissions halve every six months. After month 36, burns speed up.</p>', '#s6'],
  ['Disclosures', '<span class="big">No promises</span><p>No price, APY, liquidity or return is guaranteed. Digital assets can lose all their value.</p>', '#s17'],
];
const fb = document.querySelector('#flipbook');
fb.innerHTML = PAGES.map(([t, b, h], i) => `<div class="fpage" style="z-index:${PAGES.length - i}"><div class="fc"><span class="pg">${i + 1} / ${PAGES.length}</span><h3>${t}</h3>${b}<a href="${h}">Read the full section</a></div><div class="bc"></div></div>`).join('');
const pages = [...fb.children];
let at = 0;
const num = document.querySelector('#fbNum');
function setPage(n) {
  n = Math.max(0, Math.min(PAGES.length - 1, n));
  pages.forEach((p, i) => {
    const turned = i < n;
    if (turned !== p.classList.contains('turned')) { p.classList.add('turning'); setTimeout(() => p.classList.remove('turning'), 1000); }
    p.classList.toggle('turned', turned);
    p.style.zIndex = turned ? i + 1 : PAGES.length - i;
  });
  at = n; num.textContent = `${n + 1} / ${PAGES.length}`;
  pages.forEach((p, i) => p.querySelector('a').tabIndex = i === n ? 0 : -1);
}
document.querySelector('#fbPrev').addEventListener('click', () => setPage(at - 1));
document.querySelector('#fbNext').addEventListener('click', () => setPage(at + 1));
fb.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') setPage(at + 1); if (e.key === 'ArrowLeft') setPage(at - 1); });
fb.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (a) { e.preventDefault(); const t = document.querySelector(a.getAttribute('href')); lenis ? lenis.scrollTo(t, { offset: -90 }) : t.scrollIntoView(); return; }
  const r = fb.getBoundingClientRect(); setPage(e.clientX - r.left > r.width / 2 ? at + 1 : at - 1);
});
setPage(0);
