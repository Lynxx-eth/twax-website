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
  ok.innerHTML = '<div class="nok"><svg class="succ" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><path d="M20 33l8 8 16-17"/></svg><span>Email sign-ups aren\'t open yet, so nothing was sent or saved. They open with the official channels. Watch this page.</span></div>';
  const r = document.querySelector('#nbtn').getBoundingClientRect();
  confetti(r.left + r.width / 2, r.top);
  toast('Sign-ups open soon');
});

/* FAQ */
const FAQ = [
  ['What is TWAX?', 'Together We Are Xeris: a community coin on Xeris Mainnet Beta with a hard cap of 1,000,000,000. It trades against XRS. The token ID is lp_twax-0mjttf5aik.'],
  ['Is TWAX made by Xeris?', 'No. TWAX is a community coin that launched on the Xeris Launchpad. Xeris runs the chain and the apps you buy through, but it does not run or endorse TWAX.'],
  ['How many TWAX will exist?', 'At most 1,000,000,000, enforced on-chain. New TWAX is minted only by the Xeris Launchpad when someone buys, and never past the cap.'],
  ['Is there a presale or a wallet cap?', 'No. There is no presale, private sale or reserved allocation, and there never will be. There is also no per-wallet cap: the Version 2.0 plan for one was retired when TWAX launched on the launchpad.'],
  ['How do I buy TWAX?', 'With XRS, on TWAX\'s own page on the Xeris Launchpad: launchpad.xerisweb.com/coin/twax-0mjttf5aik. To get XRS, use the official Xeris DEX at dex.xerisweb.com. The Buy page walks you through every step.'],
  ['Which TWAX is the real one?', 'The real TWAX has the token ID lp_twax-0mjttf5aik and the name “Together We Are ※eris”. Another token on Xeris also uses the symbol TWAX (lp_twax-15xqcbru2s). It is not this project. Always match the full ID.'],
  ['Will my tokens be locked?', 'No. TWAX you buy is yours to hold, send or sell straight away.'],
  ['Someone messaged me offering help or a deal. Is it real?', 'No. The TWAX community never messages first, never asks for a seed phrase or private key, and never asks you to send coins to be swapped for you. Block and report them.'],
  ['Can I stake TWAX?', 'Not yet. Staking baskets are planned, not live. Anyone offering TWAX staking today is not part of this project.'],
  ['Is TWAX live?', 'Yes. TWAX is live on Xeris Mainnet Beta as a launchpad coin and trades against XRS. Planned features from the white paper, such as staking baskets and burns, start only when announced.'],
  ['How do burns work?', 'Burns are planned. Part of staking rewards and creator fees would buy TWAX on the TWAX/XRS market, and those tokens count as burned only once their destruction is verified on-chain. None has happened yet.'],
  ['Can I build something with TWAX?', 'Yes. The protocol is meant to be open source with a public API, and anyone can build apps on it.'],
];
const faq = document.querySelector('#faq');
faq.innerHTML = FAQ.map(([q, a]) => `<details><summary>${q}<span class="pm"><i data-i="plus"></i></span></summary><div class="ans">${a}</div></details>`).join('');
[...faq.children].forEach((c, i) => c.style.setProperty('--i', i));
enhance(faq);
