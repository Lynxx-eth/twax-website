// The Faucet page. The faucet isn't open, so this page only explains it. The check below is plain
// arithmetic on what someone types: it connects to nothing and sends nothing.
import { mountScene, pinHero } from '../site.js';
mountScene('#stage', () => import('../scenes/faucet.js')).then((api) => api && pinHero(api, '+=40%'));

const NEED = { twax: 500000, xrs: 10 }, form = document.querySelector('#fform'), out = document.querySelector('#fout'), start = out.innerHTML;
const nf = (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
// "500,000" and "500000.5" are fine. "0,5" isn't, because it could mean two different things.
const read = (s) => { const t = s.replace(/\s/g, ''); return t === '' ? null : /^(\d+|\d{1,3}(,\d{3})+)(\.\d*)?$/.test(t) ? Number(t.replace(/,/g, '')) : NaN; };
function show(cls, title, rows, note = '') {
  out.className = `fout ${cls}`; out.replaceChildren();
  const h = document.createElement('h3'), ul = document.createElement('ul'); h.textContent = title;
  for (const [a, b] of rows) { const li = document.createElement('li'), x = document.createElement('b'), y = document.createElement('span'); x.textContent = a; y.textContent = b; li.append(x, y); ul.append(li); }
  out.append(h, ul); if (note) { const p = document.createElement('p'); p.textContent = note; out.append(p); }
}
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('input', () => {
  const t = read(form.twax.value), x = read(form.xrs.value);
  if (t === null && x === null) { out.className = 'fout'; out.innerHTML = start; return; }
  if (Number.isNaN(t) || Number.isNaN(x)) return show('', 'Check the number', [['Use digits only', 'Like 500,000 or 12.5']]);
  const row = (v, need, name, extra) => (v === null ? [`${nf(need)} ${name} needed`, 'Type how much you hold'] : v >= need ? [`${name}: enough`, extra] : [`${nf(Math.ceil((need - v) * 100) / 100)} more ${name}`, `You need ${nf(need)} in total`]);
  const all = t !== null && x !== null && t >= NEED.twax && x >= NEED.xrs, some = (t !== null && t < NEED.twax) || (x !== null && x < NEED.xrs);
  show(all ? 'yes' : '', all ? 'You hold enough' : some ? 'Not enough yet' : 'So far, so good', [row(t, NEED.twax, 'TWAX', 'You also need to have held it for 7 days'), row(x, NEED.xrs, 'XRS', 'It has to be native XRS on Xeris')], all ? 'The real check happens on Xeris when the faucet opens.' : '');
});
