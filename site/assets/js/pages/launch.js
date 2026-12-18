import { mountScene, pinHero, toast, confetti, shake, popNumber, icon } from '../site.js';

mountScene('#stage', () => import('../scenes/launch.js')).then((api) => api && pinHero(api, '+=60%'));

/* before / after slider */
const ba = document.querySelector('#ba'), rng = document.querySelector('#baRange');
rng.addEventListener('input', () => ba.style.setProperty('--p', rng.value + '%'));

/* wallet cap simulator */
const CAP = 10000000;
let used = 0;
const f = document.querySelector('#amtField'), inp = document.querySelector('#amt'), hint = document.querySelector('#hint');
const usedEl = document.querySelector('#used'), bar = document.querySelector('#usedBar'), log = document.querySelector('#log'), ack = document.querySelector('#ack');
const fmt = (n) => n.toLocaleString('en-US');
function setHint(t, cls = '') { hint.textContent = t; hint.className = 'hint ' + cls; }
function render() {
  usedEl.dataset.pop = fmt(used); popNumber(usedEl);
  bar.style.width = (used / CAP) * 100 + '%';
  document.querySelector('.meter').classList.toggle('full', used >= CAP);
}
function add() {
  if (!ack.checked) { shake(ack.closest('.cbx')); setHint('Tick the box below to confirm you understand the cap first.', 'bad'); return; }
  const n = Math.round(Number(inp.value.replace(/[,\s_]/g, '')));
  if (!Number.isFinite(n) || n <= 0) { shake(f); setHint('Enter a whole number of TWAX above zero.', 'bad'); return; }
  if (used + n > CAP) { shake(f); setHint(`That would bring this wallet to ${fmt(used + n)} TWAX. The launch would reject it. This wallet can buy ${fmt(CAP - used)} more.`, 'bad'); return; }
  used += n;
  const li = document.createElement('li');
  li.innerHTML = `<span>Purchase ${log.children.length + 1}</span><span>+${fmt(n)}</span>`;
  log.prepend(li);
  render();
  inp.value = ''; f.classList.remove('has');
  if (used === CAP) {
    setHint('', 'ok');
    hint.insertAdjacentHTML('beforeend', `<div class="done"><svg class="succ" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><path d="M20 33l8 8 16-17"/></svg>This wallet has reached the 10,000,000 TWAX cap.</div>`);
    const r = document.querySelector('#add').getBoundingClientRect();
    confetti(r.left + r.width / 2, r.top);
    toast('Cap reached: 10,000,000 TWAX');
  } else {
    setHint(`${fmt(CAP - used)} TWAX left under the cap.`, 'ok');
    toast(`Purchase added: ${fmt(n)} TWAX`, 'plus');
  }
}
document.querySelector('#add').addEventListener('click', add);
inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
ack.addEventListener('change', () => { if (ack.checked) setHint(''); });
document.querySelector('#reset').addEventListener('click', () => { used = 0; log.innerHTML = ''; setHint(''); render(); toast('Simulator reset', 'rotate-90'); });
render();

/* flavor swipe */
const flav = document.querySelector('#flav');
const sec = flav.closest('section'); sec.id = 'flavSec';
const cards = [...flav.children];
const TINT = { '#e2c736': '#16140a', '#c6c8ca': '#121314', '#05081a': '#05081a' };
cards.forEach((c) => { c.style.background = c.dataset.bg; c.style.color = c.dataset.fg; });
function active() {
  const mid = flav.scrollLeft + flav.clientWidth / 2;
  let best = cards[0], bd = 1e9;
  cards.forEach((c) => { const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = c; } });
  cards.forEach((c) => c.classList.toggle('act', c === best));
  sec.style.backgroundColor = TINT[best.dataset.bg] || '#000';
  return best;
}
flav.addEventListener('scroll', () => requestAnimationFrame(active), { passive: true });
const go = (d) => { const i = cards.indexOf(active()); const n = cards[Math.max(0, Math.min(cards.length - 1, i + d))]; flav.scrollTo({ left: n.offsetLeft - (flav.clientWidth - n.offsetWidth) / 2, behavior: 'smooth' }); };
document.querySelector('#flPrev').addEventListener('click', () => go(-1));
document.querySelector('#flNext').addEventListener('click', () => go(1));
flav.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); go(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); } });
active();
