import { mountScene, pinHero, gsap, RM } from '../site.js';

mountScene('#stage', () => import('../scenes/xeris.js')).then((api) => api && pinHero(api, '+=60%'));

// image accordion with a liquid ripple on the opening panel
const panels = [...document.querySelectorAll('.ip')];
const disp = document.querySelector('#liquid feDisplacementMap');
function open(p) {
  if (p.classList.contains('on')) return;
  panels.forEach((x) => x.classList.toggle('on', x === p));
  if (RM || !gsap || !disp) return;
  panels.forEach((x) => x.classList.toggle('liq', x === p));
  gsap.fromTo(disp, { attr: { scale: 60 } }, { attr: { scale: 0 }, duration: 1.4, ease: 'power3.out', onComplete: () => p.classList.remove('liq') });
}
panels.forEach((p) => {
  p.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') open(p); });
  p.addEventListener('click', () => open(p));
  p.addEventListener('focus', () => open(p));
});
