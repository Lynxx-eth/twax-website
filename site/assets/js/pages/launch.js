import { mountScene, pinHero } from '../site.js';
import { subscribe, SNAPSHOT, MAX_SUPPLY } from '../market.js';

mountScene('#stage', () => import('../scenes/launch.js')).then((api) => {
  if (!api) return;
  scene = api; api.setMinted(supply / MAX_SUPPLY);
  pinHero(api, '+=60%');
});

/* before / after slider */
const ba = document.querySelector('#ba'), rng = document.querySelector('#baRange');
rng.addEventListener('input', () => ba.style.setProperty('--p', rng.value + '%'));

/* share calculator, using the live minted supply */
let supply = SNAPSHOT.supply, live = false, scene = null;
const inp = document.querySelector('#amt'), f = document.querySelector('#amtField'), hint = document.querySelector('#hint');
const ofMinted = document.querySelector('#ofMinted'), ofCap = document.querySelector('#ofCap');
const barMinted = document.querySelector('#barMinted'), barCap = document.querySelector('#barCap'), src = document.querySelector('#simSrc');
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const pct = (v) => (v === 0 ? '0%' : v < 0.0001 ? 'under 0.0001%' : v < 1 ? v.toPrecision(2) + '%' : v.toFixed(2) + '%');
function calc() {
  const raw = inp.value.replace(/[,\s_]/g, '');
  hint.textContent = ''; hint.className = 'hint';
  let n = 0;
  if (raw) {
    n = Number(raw);
    if (!/^\d+(\.\d+)?$/.test(raw) || !Number.isFinite(n)) { f.classList.add('err'); hint.textContent = 'Enter a number of TWAX, like 1,000,000.'; hint.className = 'hint bad'; n = 0; }
    else if (n > supply) { hint.textContent = `That is more than all ${fmt(supply)} TWAX minted so far.`; hint.className = 'hint bad'; }
  }
  const a = Math.min(100, (n / supply) * 100), c = Math.min(100, (n / MAX_SUPPLY) * 100);
  ofMinted.textContent = pct(a); ofCap.textContent = pct(c);
  barMinted.style.width = a + '%'; barCap.style.width = c + '%';
  if (!hint.textContent && a >= 1) { hint.textContent = 'A wallet this size could move the price a lot if it sold. Check the biggest holders on the Xeris explorer.'; hint.className = 'hint'; }
  src.textContent = live ? `Uses ${fmt(supply)} TWAX minted, live from the Xeris mainnet node.` : `Uses ${fmt(supply)} TWAX minted, read from the Xeris mainnet node on ${SNAPSHOT.when}. Live figures load on the published website.`;
}
inp.addEventListener('input', calc);
function setSupply(s, isLive) {
  supply = s; live = isLive;
  const fr = s / MAX_SUPPLY;
  scene?.setMinted(fr);
  const line = document.querySelector('[data-minted-line]');
  if (line) line.textContent = `${Math.floor(fr * 100)} of 100 pillars are gold: ${fmt(s)} TWAX minted${isLive ? '' : ` as of ${SNAPSHOT.when}`}.`;
  calc();
}
setSupply(SNAPSHOT.supply, false);
subscribe((j) => (j ? setSupply(j.token.supply, true) : setSupply(SNAPSHOT.supply, false)));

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
