// TWAX shared engine: icons, smooth scroll, nav, page transitions,
// reveals, micro-interactions and the 3D stage loader.
import { ICONS } from './icons.js';

const gsap = window.gsap;
const ST = window.ScrollTrigger;
if (gsap) gsap.registerPlugin(...[ST, window.SplitText, window.ScrambleTextPlugin].filter(Boolean));

export const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isTouch = matchMedia('(hover: none)').matches;
export { gsap, ST };

/* ---------------- icons ---------------- */
export function icon(name, cls = '') {
  const b = ICONS[name];
  if (!b) { console.warn('icon missing', name); return ''; }
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-n="${name}"${cls ? ` class="${cls}"` : ''}>${b}</svg>`;
}
const iconIO = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) { replay(e.target); iconIO.unobserve(e.target); }
});
function replay(svg) { try { svg.setCurrentTime(0); svg.unpauseAnimations(); } catch (_) {} }
export function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-i]').forEach((el) => {
    const t = document.createElement('template');
    t.innerHTML = icon(el.dataset.i, el.className);
    const svg = t.content.firstElementChild;
    if (!svg) return el.remove();
    el.replaceWith(svg);
    iconIO.observe(svg);
  });
}
function bindReplay() {
  document.addEventListener('pointerenter', (e) => {
    const host = e.target.closest?.('a,button,[data-replay],.panel,.more-link,summary');
    if (!host || host !== e.target) return;
    host.querySelectorAll('svg[data-n]').forEach(replay);
  }, true);
}

/* ---------------- smooth scroll ---------------- */
export let lenis = null;
function initScroll() {
  if (RM || !window.Lenis || !gsap) return;
  lenis = new window.Lenis({ lerp: 0.11, smoothWheel: true, wheelMultiplier: 0.95 });
  lenis.on('scroll', () => ST && ST.update());
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

/* in-page links (#id): scroll within this page. Needed on pages with a <base>, where
   the browser would otherwise resolve #id against the base address and leave the page. */
function hashLinks() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented) return;
    const id = a.getAttribute('href');
    if (id.length < 2) return;
    let t = null; try { t = document.querySelector(id); } catch (_) {}
    if (!t) return;
    e.preventDefault();
    // pages that react to the address (Creators) have to hear about it
    if (location.hash !== id && !a.classList.contains('skip')) { history.pushState(null, '', location.pathname + location.search + id); dispatchEvent(new HashChangeEvent('hashchange')); }
    if (lenis) lenis.scrollTo(t, { offset: -80 }); else t.scrollIntoView({ behavior: RM ? 'auto' : 'smooth' });
    if (a.classList.contains('skip')) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
  });
}

/* ---------------- nav ---------------- */
function initNav() {
  const nav = document.querySelector('.nav');
  const onS = () => nav && nav.classList.toggle('scrolled', scrollY > 30);
  addEventListener('scroll', onS, { passive: true }); onS();

  const more = document.querySelector('.more');
  if (more) {
    const btn = more.querySelector('.more-btn');
    const set = (o) => { o ? more.setAttribute('data-open', '') : more.removeAttribute('data-open'); btn.setAttribute('aria-expanded', o); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); set(!more.hasAttribute('data-open')); });
    if (!isTouch) {
      let tm; more.addEventListener('pointerenter', () => { clearTimeout(tm); set(true); });
      more.addEventListener('pointerleave', () => { tm = setTimeout(() => set(false), 220); });
    }
    document.addEventListener('click', (e) => { if (!more.contains(e.target)) set(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
  }

  const burger = document.querySelector('.burger');
  const mm = document.querySelector('.mmenu');
  if (burger && mm) {
    burger.addEventListener('click', () => {
      const open = !mm.hasAttribute('data-open');
      open ? mm.setAttribute('data-open', '') : mm.removeAttribute('data-open');
      burger.setAttribute('aria-expanded', open);
      // icon swap: menu morphs into close and back
      burger.innerHTML = icon(open ? 'menu-to-close-transition' : 'close-to-menu-transition');
      document.documentElement.style.overflow = open ? 'hidden' : '';
      open ? lenis?.stop() : lenis?.start();
    });
  }
}

/* ---------------- page transitions ---------------- */
const PT_KEY = 'twax-pt';
function ss(k, v) { try { return v === undefined ? sessionStorage.getItem(k) : (v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v)); } catch (_) { return null; } }
function initTransitions() {
  const blinds = [...document.querySelectorAll('.pt i')];
  const push = document.querySelector('.pt-push');
  const iris = document.querySelector('.pt-iris');
  const label = document.querySelector('.pt-label');
  const root = document.documentElement;
  const incoming = ss(PT_KEY);
  ss(PT_KEY, null);

  // reveal the new page
  if (incoming && gsap && !RM) {
    const done = () => root.classList.remove('pt-in-blinds', 'pt-in-push', 'pt-in-iris');
    if (incoming === 'blinds') {
      gsap.set(blinds, { scaleY: 1, transformOrigin: 'top' }); done();
      gsap.to(blinds, { scaleY: 0, duration: 0.55, ease: 'power3.inOut', stagger: 0.035, delay: 0.05 });
    } else if (incoming === 'push') {
      gsap.set(push, { xPercent: 0, x: 0 }); push.style.transform = ''; done();
      gsap.fromTo(push, { xPercent: 0 }, { xPercent: -100, duration: 0.7, ease: 'expo.inOut' });
      gsap.from('main', { x: 120, duration: 0.9, ease: 'expo.out' });
    } else {
      done();
      gsap.fromTo(iris, { clipPath: 'circle(150% at 50% 50%)' }, { clipPath: 'circle(0% at 50% 50%)', duration: 0.8, ease: 'expo.inOut' });
    }
  } else root.classList.remove('pt-in-blinds', 'pt-in-push', 'pt-in-iris');

  addEventListener('pageshow', (e) => {
    if (e.persisted && gsap) { document.querySelector('.pt-mint')?.classList.remove('on'); gsap.set(blinds, { scaleY: 0 }); gsap.set(push, { xPercent: 100 }); gsap.set(iris, { clipPath: 'circle(0% at 50% 50%)' }); gsap.set(label, { opacity: 0 }); document.querySelector('.pt')?.classList.remove('on'); }
  });

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    if (a.target === '_blank' || a.hasAttribute('download')) return;
    const href = a.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || /^https?:/i.test(href)) return;
    if (!/\.html(#.*)?$/.test(href) && href !== './' && href !== '/') return;
    if (RM || !gsap) return;
    e.preventDefault();
    const type = a.dataset.pt || 'blinds';
    ss(PT_KEY, type);
    document.querySelector('.pt').classList.add('on');
    label.textContent = a.dataset.label || '';
    const go = () => { location.href = href; };
    if (type === 'blinds') {
      gsap.set(blinds, { transformOrigin: 'bottom' });
      gsap.to(blinds, { scaleY: 1, duration: 0.5, ease: 'power3.inOut', stagger: 0.035, onComplete: go });
      if (label.textContent) gsap.to(label, { opacity: 1, duration: 0.3, delay: 0.3 });
    } else if (type === 'push') {
      gsap.to('main', { x: -120, duration: 0.7, ease: 'expo.inOut' });
      gsap.fromTo(push, { xPercent: 100 }, { xPercent: 0, duration: 0.7, ease: 'expo.inOut', onComplete: go });
    } else if (type === 'mint') {
      // step into the Mint: the sparkle from the logo opens at the link and swallows the screen
      const m = document.querySelector('.pt-mint');
      const r = a.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const spk = m.querySelector('svg'), hole = m.querySelector('.hole');
      m.classList.add('on');
      gsap.set(spk, { x: cx - 50, y: cy - 50, scale: 0, rotate: -90, opacity: 1 });
      gsap.set(hole, { clipPath: `circle(0px at ${cx}px ${cy}px)` });
      const tl = gsap.timeline({ onComplete: go });
      tl.to(spk, { scale: 1.6, rotate: 0, duration: 0.35, ease: 'back.out(2.2)' })
        .to(spk, { scale: 46, rotate: 120, duration: 0.75, ease: 'expo.in' }, '+=0.05')
        .to(hole, { clipPath: `circle(${Math.hypot(innerWidth, innerHeight)}px at ${cx}px ${cy}px)`, duration: 0.6, ease: 'expo.in' }, '-=0.6')
        .to(spk, { opacity: 0, duration: 0.15 }, '-=0.12');
    } else {
      const r = a.getBoundingClientRect();
      iris.style.setProperty('--ix', (r.left + r.width / 2) + 'px'); iris.style.setProperty('--iy', (r.top + r.height / 2) + 'px');
      gsap.fromTo(iris, { clipPath: `circle(0% at ${r.left + r.width / 2}px ${r.top + r.height / 2}px)` }, { clipPath: `circle(150% at ${r.left + r.width / 2}px ${r.top + r.height / 2}px)`, duration: 0.75, ease: 'expo.inOut', onComplete: go });
    }
    setTimeout(go, 1600); // never strand the visitor
  });
}

/* ---------------- reveals & micro-interactions ---------------- */
function onView(sel, fn, opts = {}) {
  const els = typeof sel === 'string' ? document.querySelectorAll(sel) : sel;
  if (!els.length) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { fn(e.target); if (!opts.repeat) io.unobserve(e.target); } }), { rootMargin: opts.margin || '0px 0px -12% 0px', threshold: opts.threshold || 0 });
  els.forEach((el) => io.observe(el));
}
export { onView };

function splitReveal() {
  if (!window.SplitText || !gsap) { document.querySelectorAll('[data-split]').forEach((el) => el.classList.add('split-ok')); return; }
  document.querySelectorAll('[data-split]').forEach((el) => {
    el.classList.add('split-ok');
    if (RM) return;
    const s = new window.SplitText(el, { type: 'lines', mask: 'lines', linesClass: 'sl' });
    gsap.set(s.lines, { yPercent: 110 });
    const play = () => gsap.to(s.lines, { yPercent: 0, duration: 1.1, ease: 'expo.out', stagger: 0.09, delay: +(el.dataset.split || 0) });
    if (el.closest('.phero') || el.hasAttribute('data-now')) play(); else onView([el], play);
  });
}

function scramble() {
  if (!gsap || !window.ScrambleTextPlugin) return;
  document.querySelectorAll('[data-scramble]').forEach((el) => {
    const txt = el.textContent;
    const run = () => !RM && gsap.to(el, { duration: 1.1, scrambleText: { text: txt, chars: '01TWAX$#%&*', speed: 0.6, revealDelay: 0.15 } });
    onView([el], run);
    el.addEventListener('pointerenter', run);
  });
}

export function popNumber(el) {
  const raw = el.dataset.pop || el.textContent;
  el.classList.add('pop');
  el.setAttribute('aria-label', raw);
  el.innerHTML = [...raw].map((c, i) => `<span class="d" aria-hidden="true" style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('');
  requestAnimationFrame(() => el.classList.add('go'));
}
function pops() { onView('[data-pop]', popNumber); }

const MARKS = {
  u: ['M4 14c40-6 90-9 140-6s100 4 150-2', 300],
  o: ['M150 8C80 4 12 18 8 52c-4 34 70 46 140 44s148-12 144-48C288 12 210 2 120 10', 760],
};
function marks() {
  document.querySelectorAll('.mark').forEach((m) => {
    const k = m.classList.contains('o') ? 'o' : 'u';
    const [d, len] = MARKS[k];
    m.insertAdjacentHTML('beforeend', `<svg class="boil" viewBox="0 0 ${k === 'o' ? '300 104' : '300 22'}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" style="--len:${len}"/></svg>`);
  });
  onView('.mark', (m) => m.classList.add('in'));
}

function rows(root = document) { onView(root.querySelectorAll('.row:not([data-ob])'), (r) => r.classList.add('in')); root.querySelectorAll('.row').forEach((r) => (r.dataset.ob = 1)); }
// call after injecting markup so new content gets icons, bars and number pops
export function enhance(root) {
  hydrateIcons(root);
  rows(root);
  onView(root.querySelectorAll('[data-pop]'), popNumber);
}

function speedLines() {
  if (!gsap) return;
  onView('.speed', (s) => gsap.from(s.querySelectorAll('i'), { scaleX: 0, duration: 1.2, ease: 'expo.out', stagger: 0.12 }));
}

function tilt() {
  if (isTouch) return;
  document.querySelectorAll('[data-tilt]').forEach((el) => {
    const max = +(el.dataset.tilt || 10);
    el.classList.add('tilt');
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      el.style.transform = `perspective(900px) rotateX(${-y * max}deg) rotateY(${x * max}deg)`;
    });
    el.addEventListener('pointerleave', () => { el.style.transform = ''; });
  });
  document.querySelectorAll('.holo').forEach((el) => {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', x * 100 + '%'); el.style.setProperty('--my', y * 100 + '%');
      el.style.setProperty('--rx', (0.5 - y) * 14 + 'deg'); el.style.setProperty('--ry', (x - 0.5) * 16 + 'deg');
    });
    el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
  });
}

function venom() {
  document.querySelectorAll('.venom').forEach((b) => {
    const lbl = b.innerHTML;
    b.innerHTML = `<span class="vn" aria-hidden="true"><span class="core"></span><span class="drop" style="--d:0s"></span><span class="drop" style="--d:.4s;margin-left:14px"></span><span class="drop" style="--d:.8s;margin-left:-16px"></span></span><span class="vlbl">${lbl}</span>`;
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect();
      b.style.setProperty('--x', e.clientX - r.left + 20 + 'px'); b.style.setProperty('--y', e.clientY - r.top + 20 + 'px');
    });
  });
}

function jelly() {
  document.querySelectorAll('.jelly').forEach((list) => {
    [...list.children].forEach((c, i) => c.style.setProperty('--i', i));
    onView([list], () => { list.classList.remove('wob'); void list.offsetWidth; list.classList.add('wob'); });
    list.addEventListener('toggle', () => { list.classList.remove('wob'); void list.offsetWidth; list.classList.add('wob'); }, true);
  });
}

/* line boil: re-seed the turbulence a few times a second so drawn lines wobble like hand animation */
function boil() {
  const t = document.querySelector('#boil feTurbulence');
  if (!t || RM) return;
  let s = 1;
  setInterval(() => { if (!document.hidden) { s = (s % 5) + 1; t.setAttribute('seed', s); } }, 120);
}

/* ---------------- toast ---------------- */
export function toast(msg, ic = 'confirm-circle') {
  let box = document.querySelector('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.append(box); }
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = icon(ic);
  const s = document.createElement('span'); s.textContent = msg; t.append(s);
  box.append(t);
  setTimeout(() => { t.classList.add('out'); t.addEventListener('animationend', () => t.remove(), { once: true }); }, 3200);
}

/* ---------------- confetti ---------------- */
export function confetti(x, y, n = 90) {
  if (RM) return;
  const c = document.createElement('canvas');
  c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:160';
  const dpr = Math.min(devicePixelRatio, 2);
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  document.body.append(c);
  const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
  const cols = ['#e2c736', '#f4f4ef', '#c6c8ca', '#a8931f'];
  const ps = Array.from({ length: n }, () => {
    const a = Math.random() * Math.PI * 2, v = 4 + Math.random() * 9;
    return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 6, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4, w: 5 + Math.random() * 7, h: 3 + Math.random() * 5, c: cols[(Math.random() * 4) | 0], round: Math.random() < 0.3 };
  });
  let f = 0;
  (function tick() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of ps) {
      p.vy += 0.32; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.globalAlpha = Math.max(0, 1 - f / 110);
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.h, 0, 6.28); ctx.fill(); } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 1);
      ctx.restore();
    }
    if (++f < 120) requestAnimationFrame(tick); else c.remove();
  })();
}

/* ---------------- input with dissolve-clear ---------------- */
export function smartField(field) {
  const input = field.querySelector('input');
  const clr = field.querySelector('.clr');
  const upd = () => field.classList.toggle('has', !!input.value);
  input.addEventListener('input', () => { upd(); field.classList.remove('err'); });
  clr?.addEventListener('click', () => {
    if (RM) { input.value = ''; input.dispatchEvent(new Event('input')); input.focus(); return; }
    // dissolve: overlay each character and let it blow away
    const r = input.getBoundingClientRect(); const cs = getComputedStyle(input);
    const ov = document.createElement('div');
    ov.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;height:${r.height}px;display:flex;align-items:center;font:${cs.font};letter-spacing:${cs.letterSpacing};pointer-events:none;z-index:50;white-space:pre;color:${cs.color}`;
    ov.innerHTML = [...input.value].map((ch, i) => `<span class="dissolve-char" style="animation-delay:${i * 18}ms">${ch.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]))}</span>`).join('');
    document.body.append(ov);
    input.style.color = 'transparent';
    setTimeout(() => { ov.remove(); input.value = ''; input.style.color = ''; input.dispatchEvent(new Event('input')); input.focus(); }, 520 + input.value.length * 18);
  });
  upd();
  return input;
}
export function shake(field) { field.classList.remove('err'); void field.offsetWidth; field.classList.add('err'); }

/* ---------------- 3D stage loader ---------------- */
function hasGL() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (_) { return false; } }
export function mountScene(host, loader, opts = {}) {
  host = typeof host === 'string' ? document.querySelector(host) : host;
  if (!host) return Promise.resolve(null);
  if (!hasGL()) { host.innerHTML = '<div class="nogl"><img src="assets/img/coin-512.png" alt=""></div>'; return Promise.resolve(null); }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  const ld = document.createElement('div'); ld.className = 'stage-load'; ld.innerHTML = icon('loading-loop'); host.append(ld);
  return new Promise((res) => {
    const io = new IntersectionObserver(async (es) => {
      if (!es[0].isIntersecting) return;
      io.disconnect();
      try {
        const mod = await loader();
        const api = await mod.mount(canvas, { ...opts, reduced: RM });
        ld.classList.add('gone');
        const vis = new IntersectionObserver((v) => { v[0].isIntersecting ? api.start() : api.stop(); });
        vis.observe(host);
        document.addEventListener('visibilitychange', () => (document.hidden ? api.stop() : api.start()));
        res(api);
      } catch (err) { console.error(err); ld.innerHTML = '<span>3D view could not load</span>'; res(null); }
    }, { rootMargin: '300px' });
    io.observe(host);
  });
}

/* pin a page hero while its 3D scene plays out; cb(progress) */
export function pinHero(api, end = '+=100%', cb) {
  const hero = document.querySelector('.phero');
  if (!hero) return;
  const run = (p) => { api?.setProgress(p); cb?.(p); };
  if (!ST || RM) { run(RM ? 1 : 0); return; }
  ST.create({ trigger: hero, start: 'top top', end, pin: true, scrub: true, onUpdate: (s) => run(s.progress) });
  run(0);
}
// run a callback per scroll progress across an element
export function scrub(el, cb, { start = 'top 80%', end = 'bottom 20%', smooth = true } = {}) {
  if (!ST || RM) { cb(1); return; }
  ST.create({ trigger: el, start, end, scrub: smooth ? 0.6 : true, onUpdate: (s) => cb(s.progress) });
  cb(0);
}

/* ---------------- boot ---------------- */
function boot() {
  hydrateIcons();
  bindReplay();
  initNav();
  initTransitions();
  initScroll();
  hashLinks();
  venom();
  tilt();
  pops();
  rows();
  marks();
  speedLines();
  jelly();
  boil();
  scramble();
  (document.fonts?.ready || Promise.resolve()).then(() => { splitReveal(); ST && ST.refresh(); });
  document.querySelectorAll('[data-year]').forEach((e) => (e.textContent = new Date().getFullYear()));
  document.querySelectorAll('.field').forEach(smartField);
  document.querySelectorAll('[data-soon]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); toast('Official accounts are coming soon', 'bell-alert-loop'); }));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
