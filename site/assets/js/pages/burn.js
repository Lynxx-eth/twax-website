import { mountScene, pinHero, enhance, popNumber, toast, RM } from '../site.js';

mountScene('#stage', () => import('../scenes/burn.js')).then((api) => api && pinHero(api, '+=60%'));

const ITEMS = [['x-coin', 'TWAX bought back'], ['x-flame', 'TWAX permanently burned'], ['briefcase', 'TWAX held by the treasury'], ['account', 'TWAX paid out as rewards'], ['x-layers', 'TWAX left in each allocation'], ['x-chart', 'Gross and net emissions']];
const tr = document.querySelector('#tracker');
tr.innerHTML = ITEMS.map(([ic, n]) => `<div class="tk"><div class="top"><i data-i="${ic}"></i>${n}</div><div class="skel"></div><div class="skel s2"></div><span class="wait">Reported after launch</span></div>`).join('') + `<div class="tk"><div class="top"><i data-i="x-chart"></i>Circulating supply</div><div class="skel"></div><div class="skel s2"></div><span class="wait">Under a published definition</span></div><div class="tk"><div class="top"><i data-i="x-coin"></i>Total supply after burns</div><div class="skel"></div><div class="skel s2"></div><span class="wait">Reported after launch</span></div>`;
enhance(tr);

/* dust delete */
const card = document.querySelector('#bcard'), btn = document.querySelector('#burnBtn'), burnedEl = document.querySelector('#burned');
let burned = 0, busy = false;
const coinImg = new Image(); coinImg.src = 'assets/img/coin-512.png';
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function dust() {
  const r = card.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio, 2);
  const src = document.createElement('canvas'); src.width = r.width * dpr; src.height = r.height * dpr;
  const g = src.getContext('2d'); g.scale(dpr, dpr);
  // paint the card as it looks
  g.fillStyle = '#000'; rr(g, 0, 0, r.width, r.height, 24); g.fill();
  g.strokeStyle = 'rgba(198,200,202,.32)'; g.lineWidth = 1; rr(g, .5, .5, r.width - 1, r.height - 1, 24); g.stroke();
  const img = card.querySelector('img').getBoundingClientRect();
  g.drawImage(coinImg, img.left - r.left, img.top - r.top, img.width, img.height);
  card.querySelectorAll('b,span').forEach((el) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; g.fillStyle = cs.color; g.textBaseline = 'top'; if (!el.children.length) g.fillText(el.textContent, b.left - r.left, b.top - r.top + 2); });
  const d = g.getImageData(0, 0, src.width, src.height).data;
  const out = document.createElement('canvas');
  const pad = 220;
  out.width = (r.width + pad * 2) * dpr; out.height = (r.height + pad * 2) * dpr;
  out.style.cssText = `position:fixed;left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px;pointer-events:none;z-index:60`;
  document.body.append(out);
  const o = out.getContext('2d');
  const ps = [];
  const step = Math.round(3 * dpr);
  for (let y = 0; y < src.height; y += step) for (let x = 0; x < src.width; x += step) {
    const i = (y * src.width + x) * 4;
    if (d[i + 3] < 20) continue;
    ps.push({ x: x + pad * dpr, y: y + pad * dpr, c: `rgb(${d[i]},${d[i + 1]},${d[i + 2]})`, delay: (x / src.width) * 40 + Math.random() * 18, vx: 0, vy: 0 });
  }
  card.classList.add('gone');
  let f = 0;
  (function tick() {
    o.clearRect(0, 0, out.width, out.height);
    let alive = 0;
    for (const p of ps) {
      const age = f - p.delay;
      let a = 1;
      if (age > 0) {
        p.vx += (0.5 + Math.random() * 0.8) * dpr * 0.12; p.vy -= (Math.random() * 0.5) * dpr * 0.12;
        p.x += p.vx; p.y += p.vy; a = Math.max(0, 1 - age / 45);
      }
      if (a <= 0) continue;
      alive++;
      o.globalAlpha = a; o.fillStyle = age > 6 ? (Math.random() < 0.5 ? '#ff7a1a' : p.c) : p.c;
      o.fillRect(p.x, p.y, step, step);
    }
    f++;
    if (alive && f < 140) requestAnimationFrame(tick); else out.remove();
  })();
}
btn.addEventListener('click', () => {
  if (busy) return;
  busy = true;
  if (RM) card.classList.add('gone'); else dust();
  burned += 1000;
  setTimeout(() => { burnedEl.dataset.pop = burned.toLocaleString('en-US'); popNumber(burnedEl); toast('Demo batch burned: 1,000 TWAX', 'x-flame'); }, 500);
  setTimeout(() => { card.classList.remove('gone'); busy = false; }, 1900);
});

/* scratch reveal */
const sc = document.querySelector('#scratch'), cv = sc.querySelector('canvas');
const ctx = cv.getContext('2d');
let drawing = false, lastCheck = 0;
function paint() {
  const r = sc.getBoundingClientRect(), dpr = Math.min(devicePixelRatio, 2);
  cv.width = r.width * dpr; cv.height = r.height * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const gr = ctx.createLinearGradient(0, 0, r.width, r.height);
  gr.addColorStop(0, '#9da0a4'); gr.addColorStop(0.45, '#e6e8ea'); gr.addColorStop(0.55, '#c6c8ca'); gr.addColorStop(1, '#8e9195');
  ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = gr; ctx.fillRect(0, 0, r.width, r.height);
  for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.12})`; ctx.fillRect(Math.random() * r.width, Math.random() * r.height, 2, 2); }
  ctx.fillStyle = '#111'; ctx.font = '700 20px Manrope, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Scratch here to reveal the rule', r.width / 2, r.height / 2 + 7);
}
function scratchAt(e) {
  const r = cv.getBoundingClientRect();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath(); ctx.arc(e.clientX - r.left, e.clientY - r.top, 30, 0, Math.PI * 2); ctx.fill();
  const now = performance.now();
  if (now - lastCheck > 250) { lastCheck = now; check(); }
}
function check() {
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
  let clear = 0, n = 0;
  for (let i = 3; i < d.length; i += 64) { n++; if (d[i] < 10) clear++; }
  if (clear / n > 0.5) { sc.classList.add('clear'); toast('Rule revealed', 'confirm-circle'); }
}
cv.addEventListener('pointerdown', (e) => { drawing = true; cv.setPointerCapture(e.pointerId); scratchAt(e); });
cv.addEventListener('pointermove', (e) => { if (drawing || e.pointerType === 'mouse') scratchAt(e); });
cv.addEventListener('pointerup', () => (drawing = false));
(document.fonts?.ready || Promise.resolve()).then(paint);
let rw = 0; new ResizeObserver(() => { const w = sc.clientWidth; if (w !== rw && !sc.classList.contains('clear')) { rw = w; paint(); } }).observe(sc);
if (RM) sc.classList.add('clear');
