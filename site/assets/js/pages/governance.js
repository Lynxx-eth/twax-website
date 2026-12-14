import { mountScene, pinHero, confetti, toast } from '../site.js';

mountScene('#stage', () => import('../scenes/governance.js')).then((api) => api && pinHero(api, '+=50%'));

// sample tallies (illustrative only)
let forV = 6120, agV = 2890, voted = null;
const $ = (s) => document.querySelector(s);
function show() {
  const tot = forV + agV;
  const pf = Math.round((forV / tot) * 100), pa = 100 - pf;
  $('#rFor').style.width = pf + '%'; $('#rAg').style.width = pa + '%';
  $('#pFor').textContent = pf + '%'; $('#pAg').textContent = pa + '%';
}
const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { show(); io.disconnect(); } });
io.observe($('#prop'));
document.querySelectorAll('.vbtn').forEach((b) => b.addEventListener('click', () => {
  if (voted) return;
  voted = b.dataset.v;
  if (voted === 'for') forV += 400; else agV += 400;
  b.setAttribute('aria-pressed', 'true'); b.classList.add('pulse');
  document.querySelectorAll('.vbtn').forEach((x) => { if (x !== b) x.disabled = true; });
  show();
  const r = b.getBoundingClientRect();
  if (voted === 'for') confetti(r.left + r.width / 2, r.top + r.height / 2, 70);
  $('#vmsg').textContent = `You voted ${voted} in this example. Real voting rules will be published before any live vote.`;
  toast(voted === 'for' ? 'Example vote cast: for' : 'Example vote cast: against', 'x-vote');
}));
