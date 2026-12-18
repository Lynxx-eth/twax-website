import { mountScene, gsap, ST, RM, icon } from '../site.js';
import { PAGES } from '../pages-data.js';
import { mountMarket } from '../market.js';

mountMarket(document.querySelector('[data-market]'));

const hero = document.querySelector('#hero');
const copy = hero.querySelector('.copy');
const spark = hero.querySelector('.spark');
const hole = hero.querySelector('.hole');
const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

let api = null, cur = 0;
function portal(p) {
  if (p !== undefined && p !== cur) { cur = p; if (api) api.setProgress(p); }
  p = cur;
  const w = hero.clientWidth, h = hero.clientHeight;
  const pr = api ? api.probe() : { sx: w / 2, sy: h / 2, r: Math.min(w, h) * 0.35 };
  copy.style.opacity = 1 - sm(0, 0.22, p);
  copy.style.transform = `translateY(${-sm(0, 0.3, p) * 60}px)`;
  const W = pr.r * 0.508;
  const grow = 1 + Math.pow(sm(0.58, 1, p), 2.2) * 34;
  spark.style.width = spark.style.height = W + 'px';
  spark.style.transform = `translate(${pr.sx - W / 2}px,${pr.sy - W / 2}px) scale(${grow}) rotate(${sm(0.55, 1, p) * 95}deg)`;
  spark.style.opacity = sm(0.42, 0.56, p) * (1 - sm(0.88, 1, p));
  const rad = Math.pow(sm(0.6, 0.97, p), 2) * Math.hypot(w, h);
  hole.style.clipPath = `circle(${rad}px at ${pr.sx}px ${pr.sy}px)`;
}

mountScene('#stage', () => import('../scenes/home.js')).then((a) => {
  api = a;
  if (!gsap || !ST || RM) return;
  a?.onFrame(() => portal());
  ST.create({ trigger: hero, start: 'top top', end: '+=130%', pin: true, scrub: true, onUpdate: (s) => portal(s.progress), onRefresh: (s) => portal(s.progress) });
  portal(0);
});

/* ---- motion path through the five steps ---- */
const flow = document.querySelector('#flow');
const svg = flow.querySelector('.flow-path');
const trk = svg.querySelector('.trk'), ink = svg.querySelector('.ink');
const fcoin = flow.querySelector('.flow-coin');
let L = 0;
function buildPath() {
  const r = flow.getBoundingClientRect();
  const pts = [...flow.querySelectorAll('.pin')].map((p) => { const b = p.getBoundingClientRect(); return [b.left - r.left + b.width / 2, b.top - r.top + b.height / 2]; });
  svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const dy = (y1 - y0) * 0.55;
    d += ` C${x0},${y0 + dy} ${x1},${y1 - dy} ${x1},${y1}`;
  }
  trk.setAttribute('d', d); ink.setAttribute('d', d);
  L = ink.getTotalLength();
  ink.style.strokeDasharray = L;
  setFlow(flowP);
}
let flowP = 0;
function setFlow(p) {
  flowP = p;
  if (!L) return;
  ink.style.strokeDashoffset = L * (1 - p);
  const pt = ink.getPointAtLength(L * p);
  fcoin.style.transform = `translate(${pt.x}px,${pt.y}px) rotate(${p * 720}deg)`;
}
new ResizeObserver(buildPath).observe(flow);
if (ST && !RM) ST.create({ trigger: flow, start: 'top 65%', end: 'bottom 65%', scrub: 0.6, onUpdate: (s) => setFlow(s.progress) });
else setFlow(1);

/* ---- split screen: the two halves meet at the seam ---- */
if (gsap && ST && !RM) {
  gsap.from('.pair .twax .inner', { xPercent: -40, opacity: 0, ease: 'none', scrollTrigger: { trigger: '.pair', start: 'top 85%', end: 'top 25%', scrub: true } });
  gsap.from('.pair .xrs .inner', { xPercent: 40, opacity: 0, ease: 'none', scrollTrigger: { trigger: '.pair', start: 'top 85%', end: 'top 25%', scrub: true } });
  gsap.from('.seam span', { scale: 0, rotate: -90, ease: 'back.out(2)', duration: 0.8, scrollTrigger: { trigger: '.pair', start: 'top 45%' } });
}

/* ---- spatial browsing: fly through the pages ---- */
const world = document.querySelector('#spworld');
const list = PAGES.filter((p) => p.id !== 'index');
const GAP = 760;
world.innerHTML = list.map((p, i) => `<a class="sp-card" href="${p.id}.html" data-label="${p.name}"${p.id === 'buy' ? ' data-pt="mint"' : ''} style="--i:${i}"><span class="no">${String(i + 1).padStart(2, '0')} / ${list.length}</span><span class="art">${icon(p.icon)}</span><span><b>${p.name}</b><span>${p.blurb}</span></span></a>`).join('');
const cards = [...world.children];
function placeCards(depth) {
  const mob = innerWidth < 700;
  const sx = mob ? 70 : Math.min(420, innerWidth * 0.26);
  cards.forEach((c, i) => {
    const side = i % 2 ? 1 : -1;
    const x = side * (sx + (i % 3) * (mob ? 10 : 40));
    const y = ((i % 3) - 1) * (mob ? 70 : 110);
    const z = -i * GAP + depth;
    const near = Math.min(1, Math.max(0, 1 - (z - 120) / 380));
    const far = Math.min(1, Math.max(0, 1 + (z + 4200) / 1200));
    c.style.transform = `translate3d(${x}px,${y}px,${z}px) rotateY(${-side * 14}deg)`;
    c.style.opacity = (near * far).toFixed(3);
    c.style.pointerEvents = near * far > 0.3 ? 'auto' : 'none';
    c.tabIndex = near * far > 0.3 ? 0 : -1;
  });
}
placeCards(400);
addEventListener('resize', () => placeCards(lastDepth));
let lastDepth = 400;
if (ST && !RM) {
  ST.create({ trigger: '.spatial', start: 'top top', end: `+=${list.length * 45}%`, pin: true, scrub: 0.8, onUpdate: (s) => { lastDepth = 400 + s.progress * ((list.length - 1) * GAP - 220); placeCards(lastDepth); } });
} else {
  // static fallback: a plain grid
  const v = document.querySelector('.spatial');
  v.style.height = 'auto'; v.style.padding = '120px 0';
  document.querySelector('.sp-view').style.cssText = 'position:relative;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:16px;padding:120px 24px 0';
  world.style.cssText = 'display:contents';
  cards.forEach((c) => { c.style.cssText = 'position:relative;margin:0;width:auto;height:260px;opacity:1'; c.tabIndex = 0; });
}
