import { mountScene, pinHero, enhance, shake, toast, confetti } from '../site.js';

mountScene('#stage', () => import('../scenes/community.js')).then((api) => api && pinHero(api, '+=50%'));

/* notify form (no mailing service is connected yet, so nothing is sent) */
const form = document.querySelector('#nform'), f = document.querySelector('#emailField'), em = document.querySelector('#email'), hint = document.querySelector('#nhint'), ok = document.querySelector('#nok');
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const v = em.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { shake(f); hint.className = 'hint bad'; hint.textContent = 'Enter an email address like name@example.com.'; return; }
  if (!document.querySelector('#nlaunch').checked && !document.querySelector('#naudit').checked) { hint.className = 'hint bad'; hint.textContent = 'Pick at least one update to hear about.'; return; }
  hint.textContent = '';
  ok.innerHTML = '<div class="nok"><svg class="succ" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><path d="M20 33l8 8 16-17"/></svg><span>Got it. Email sign-ups open with the official channels, so watch this page for the launch.</span></div>';
  const r = document.querySelector('#nbtn').getBoundingClientRect();
  confetti(r.left + r.width / 2, r.top);
  toast('Update preferences noted');
});

/* FAQ */
const FAQ = [
  ['What is TWAX?', 'A proposed fixed-supply community token for the Xeris ecosystem, paired with XRS. It is described in a Version 2.0 draft white paper and has not launched.'],
  ['Is TWAX made by Xeris?', 'No. TWAX is a community proposal built around Xeris. Nothing here says Xeris supports or endorses it.'],
  ['How many TWAX will exist?', 'At most 21,000,000. No tokens can be minted after launch.'],
  ['How much can I buy at launch?', 'Up to 210,000 TWAX per eligible wallet in total, across every phase of the official launch. That is a ceiling, not a promised amount.'],
  ['Will my tokens be locked?', 'Not automatically. Version 2.0 removed the 50/50 split and the 365-day lock.'],
  ['Is there a 7% APY?', '7% can be used as a model, but it is not guaranteed. Rewards come only from what staking and fees actually earn.'],
  ['When is the launch?', 'No date has been set. The launch is Phase IV of the roadmap, after specification, development and security testing.'],
  ['How do burns work?', 'Part of staking rewards and creator fees buys TWAX on the TWAX/XRS market. Those tokens only count as burned once their destruction is verified on-chain.'],
  ['Can I build something with TWAX?', 'Yes. The protocol is meant to be open source with a public API, and anyone can build apps on it.'],
];
const faq = document.querySelector('#faq');
faq.innerHTML = FAQ.map(([q, a]) => `<details><summary>${q}<span class="pm"><i data-i="plus"></i></span></summary><div class="ans">${a}</div></details>`).join('');
[...faq.children].forEach((c, i) => c.style.setProperty('--i', i));
enhance(faq);
