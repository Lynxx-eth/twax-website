import { mountScene, icon, RM, confetti, enhance } from '../site.js';
import { PAGES } from '../pages-data.js';

let api = null;
mountScene('#stage', () => import('../scenes/notfound.js'), { slot: '#zero' }).then((a) => { api = a; });

/* flip the coin, then open a random page through the circle transition */
let busy = false;
async function flip() {
  if (busy) return;
  busy = true;
  const pick = PAGES[Math.floor(Math.random() * PAGES.length)];
  const z = document.querySelector('#zero').getBoundingClientRect();
  if (api) await api.flip();
  confetti(z.left + z.width / 2, z.top + z.height / 2, 60);
  const a = document.createElement('a');
  a.href = pick.id === 'index' ? 'index.html' : `${pick.id}.html`;
  a.dataset.pt = 'iris'; a.dataset.label = pick.name;
  a.style.cssText = `position:fixed;left:${z.left}px;top:${z.top}px;width:${z.width}px;height:${z.height}px;opacity:0;pointer-events:none`;
  document.body.append(a);
  setTimeout(() => a.click(), RM ? 0 : 350);
}
document.querySelector('#flip').addEventListener('click', flip);
document.querySelector('#zero').addEventListener('click', flip);

/* every page, filterable */
const dest = document.querySelector('#dest');
dest.innerHTML = PAGES.map((p) => `<a class="dc" href="${p.id === 'index' ? 'index.html' : p.id + '.html'}" data-label="${p.name}"${p.id === 'buy' ? ' data-pt="mint"' : ''} data-k="${(p.name + ' ' + p.blurb).toLowerCase()}"><span class="ic">${icon(p.icon)}</span><span><b>${p.name}</b><span>${p.blurb}</span></span></a>`).join('');
enhance(dest);
const q = document.querySelector('#q'), empty = document.querySelector('#empty');
function filter() {
  const v = q.value.trim().toLowerCase();
  let n = 0;
  dest.querySelectorAll('.dc').forEach((c) => { const show = !v || c.dataset.k.includes(v); c.hidden = !show; n += show; });
  empty.textContent = n ? '' : `No page matches "${q.value.trim()}". Try token, burn or launch.`;
}
q.addEventListener('input', filter);
// the clear button empties the box after its dissolve animation
new MutationObserver(filter).observe(document.querySelector('#qField'), { attributes: true, attributeFilter: ['class'] });
q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const first = dest.querySelector('.dc:not([hidden])'); if (first) first.click(); } });
