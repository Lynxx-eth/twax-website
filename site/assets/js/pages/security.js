import { mountScene, pinHero, onView, popNumber, enhance, toast } from '../site.js';

mountScene('#stage', () => import('../scenes/security.js')).then((api) => api && pinHero(api, '+=50%'));

const CH = ['The cap and mint policy, rechecked on-chain after every Xeris upgrade', 'Every community wallet published before use, every movement reported', 'Any TWAX contract audited independently, with its code published', 'Baskets reconciled to real XRS principal and staking records', 'Native Xeris staking: signers, rewards, unbonding, slashing', 'Reward and fee accounting, treasury authorization, buyback routing, slippage and burns', 'Halving epochs, the Year-3 switch, reserve eligibility, no double-counting', 'Independent contract and infrastructure audits, with reproducible builds'];
const checks = document.querySelector('#checks');
checks.innerHTML = CH.map((c) => `<li><span class="box"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><span>${c}</span></li>`).join('');
const n = document.querySelector('#chkN');
let shown = 0;
onView(checks.querySelectorAll('li'), (li) => { li.classList.add('in'); shown++; n.dataset.pop = String(shown); popNumber(n); }, { margin: '0px 0px -35% 0px' });

const FAILS = ['Validator downtime', 'Unbonding delays', 'Not enough XRS', 'Low liquidity', 'Failed swaps', 'Extreme slippage', 'Reward shortfalls', 'Duplicate claims', 'Compromised app integrations', 'Network interruptions'];
const fails = document.querySelector('#fails');
fails.innerHTML = FAILS.map((f) => `<span><i data-i="alert-circle"></i>${f}</span>`).join('');
enhance(fails);

const RISKS = [
  ['Value can fall to zero', 'Digital assets can lose substantial or all of their value. Nothing guarantees price, liquidity, staking returns, adoption, security or regulatory treatment.'],
  ['Holdings can be concentrated', 'There is no per-wallet cap. One wallet, or one person with many wallets, can hold a large share and move the price by selling.'],
  ['Look-alike tokens and fake sites', 'Anyone can copy the TWAX name and symbol, or build a site that looks like Xeris. Match the token ID lp_twax-0mjttf5aik and check the address bar before you sign.'],
  ['A network in beta', 'Xeris Mainnet Beta is still in beta. Apps can pause, and bridged xUSDC is issued by the Xeris treasury, not by Circle.'],
  ['Buybacks can fail', 'In thin markets buybacks can be costly or ineffective.'],
  ['Burns may not win', 'Burns can be outweighed by emissions or unlocks.'],
  ['Staking can disappoint', 'Staking rewards vary, validators may fail, and unbonding may delay withdrawals. Fees and rewards may not fund targets.'],
  ['Legal and tax', 'Token distribution, fees, staking, voting and airdrops may have legal and tax consequences where you live.'],
  ['Xeris claims need checking', 'Claims about Xeris capabilities, post-quantum security, staking and compatibility must be checked against official documentation and audits.'],
];
const rk = document.querySelector('#risks');
rk.innerHTML = RISKS.map(([q, a]) => `<details><summary>${q}<span class="pm"><i data-i="plus"></i></span></summary><div class="ans">${a}</div></details>`).join('');
enhance(rk);
[...rk.children].forEach((c, i) => c.style.setProperty('--i', i));

const RULES = ['Never count liquidity principal as earned revenue', 'Never count the same XRS principal or reward in more than one basket', 'Keep staking principal separate from realized rewards', 'Keep XRS purchases separate from XRS burns', 'Keep TWAX purchased separate from TWAX burned', 'Report gross rewards, fees, costs, net amounts, emissions and burns', 'Never promise a fixed APY without enforceable funding', 'Never call a buyback a burn until tokens are destroyed', 'Never use a community wallet before its address is published', 'Never call a network feature live until it is deployed and verified'];
document.querySelector('#rules').innerHTML = RULES.map((r) => `<li>${r}</li>`).join('');

const ack = document.querySelector('#ackRisk'), ok = document.querySelector('#ackOk');
ack.addEventListener('change', () => {
  ok.innerHTML = ack.checked ? '<div class="ackok"><svg class="succ" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><path d="M20 33l8 8 16-17"/></svg>Thanks for reading. That is the right starting point.</div>' : '';
  if (ack.checked) toast('Risks acknowledged', 'confirm-circle');
});
