// Buy page: a guided, five-step route to buying TWAX on the official Xeris apps,
// wired to the Mint scene and the live market data. Purchases happen on launchpad.xerisweb.com or dex.xerisweb.com
// in the buyer's own wallets; this page never signs or holds anything.
import { mountScene, gsap, RM, icon, enhance, toast, confetti, smartField, popNumber } from '../site.js';
import { mountMarket, subscribe, TOKEN_ID, MAX_SUPPLY, SNAPSHOT } from '../market.js';

const $ = (s, r = document) => r.querySelector(s);
const DEX = 'https://dex.xerisweb.com/?network=mainnet';
const LINKS = { bridge: DEX + '#bridge', swap: DEX + '#swap', twax: DEX + '&coin=twax-0mjttf5aik#swap', launchpad: 'https://launchpad.xerisweb.com/coin/twax-0mjttf5aik', explorer: 'https://explorer.xerisweb.com/?network=mainnet', xeris: 'https://xerisweb.com' };
const FAKE_ID = 'lp_twax-15xqcbru2s';
const SNAP_MINTED = SNAPSHOT.supply / MAX_SUPPLY;
const CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const SUCC = '<svg class="succ" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><path d="M20 33l8 8 16-17"/></svg>';
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });
const ext = (href, label, cls = 'btn btn-gold', ic = 'external-link') => `<a class="${cls}" href="${href}" target="_blank" rel="noopener noreferrer">${icon(ic)}${label}</a>`;

let world = null, market = null, step = 0;
const mint = $('#mint'), body = $('#cBody'), wrap = $('.c-body-wrap'), steps = $('#cSteps');

/* ---------------- the world ---------------- */
mountScene('#stage', () => import('../scenes/buy.js')).then((api) => { world = api; world?.setUsed(minted()); land(); });
const veil = $('#veil');
let landed = false;
function land() {
  if (landed) return; landed = true;
  if (gsap && !RM) {
    gsap.to(veil, { opacity: 0, duration: 0.7, ease: 'power2.out', onComplete: () => veil.remove() });
    setTimeout(() => mint.classList.add('landed'), 2100);
    gsap.fromTo('#console', { x: 40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.9, ease: 'expo.out', delay: 2.2 });
  } else { veil.remove(); mint.classList.add('landed'); }
}
setTimeout(land, 3500);

/* ---------------- live market ---------------- */
document.querySelectorAll('[data-market]').forEach(mountMarket);
const minted = () => (market ? market.token.supply / market.token.maxSupply : SNAP_MINTED);
subscribe((j) => { market = j; world?.setUsed(minted()); if (step === 2 || step === 3) refreshEst(); });

/* ---------------- copy buttons ---------------- */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); toast('Token ID copied. Paste it into the DEX search.', 'clipboard-check'); }
  catch (_) { toast('Copy is blocked here. Select the ID and copy it by hand.', 'alert-circle'); }
});

/* ---------------- common problems ---------------- */
const HELP = [
  ['My wallet says I can\'t pay the network fee', 'Fees on Xeris are paid in native XRS. Wrapped XRS and xUSDC can\'t pay them. Swap a little xUSDC for XRS, or keep about 0.01 XRS spare.'],
  ['My bridge or swap still says pending', 'Check <b>Activity</b> on the Xeris DEX before you try again. Paying twice won\'t make the first one faster.'],
  ['I can\'t find TWAX in the DEX swap list', 'Buy on TWAX\'s own page on the Xeris Launchpad, launchpad.xerisweb.com/coin/twax-0mjttf5aik. On the DEX, look under <b>Trade coins</b> and match the full token ID, because another coin uses the same name.'],
  ['I see two coins called TWAX', 'Only ' + TOKEN_ID + ' is this project. The other, ' + FAKE_ID + ', copies the symbol.'],
  ['The swap fails unless I raise the slippage a lot', 'There isn\'t enough liquidity for that size right now. Lower the amount instead of raising the limit.'],
  ['TWAX isn\'t showing in my wallet', 'Search your Xeris address on the Xeris Explorer. If the swap went through, the TWAX is there even if the wallet hasn\'t refreshed.'],
  ['I want to turn xUSDC back into USDC', 'Use <b>Withdraw</b> on the Xeris DEX. Never send xUSDC to the redemption address yourself. Withdrawals can take up to 10 minutes.'],
];
const helpAcc = $('#helpAcc');
if (helpAcc) {
  helpAcc.innerHTML = HELP.map(([q, a]) => `<details><summary>${q}<span class="pm">${icon('plus')}</span></summary><div class="ans">${a}</div></details>`).join('');
  enhance(helpAcc);
}

/* ---------------- steps ---------------- */
const VIEWS = [
  () => `
    <h3>Before you start</h3>
    <p class="g-lead">Tick both, then pick where your money is now.</p>
    <div class="acks">
      ${[['I have a Xeris mainnet wallet and can copy my Xeris address from <b>Receive</b>.'], ["I'm only using money I can afford to lose."]]
        .map(([t], i) => `<label class="cbx"><input type="checkbox" class="prep" id="p${i}"><span class="box">${CHECK}</span><span>${t}</span></label>`).join('')}
    </div>
    <div class="g-start">
      <button class="btn btn-gold" data-start="1" type="button" disabled>${icon('arrow-right')}I have USDC on Solana</button>
      <button class="btn btn-ghost" data-start="3" type="button" disabled>${icon('arrow-right')}I already have XRS</button>
    </div>
    <p class="g-tip" id="startTip">Starting from USDC? You'll also need a little SOL for Solana fees, in a wallet such as Solflare.</p>
    <p class="g-tip">No Xeris wallet yet? Get it through the official Xeris website, <a href="${LINKS.xeris}" target="_blank" rel="noopener noreferrer">xerisweb.com</a>.</p>`,
  () => `
    <h3>Bridge USDC into xUSDC</h3>
    <ul class="g-list">
      <li>On the DEX, open <b>Buy on Xeris</b> and choose <b>xUSDC</b>.</li>
      <li>Enter the USDC amount. Network must say <b>Solana</b>. Use only USDC on Solana.</li>
      <li>Connect your Solana wallet, then paste your <b>Xeris address</b>. Check every character.</li>
      <li>Press <b>Review xUSDC purchase</b>, then <b>Buy</b>. You get 1 xUSDC for each USDC, and the small Solana fee is shown before you sign.</li>
      <li>Wait for it to finish. If it still says pending, check <b>Activity</b> on the DEX before you try again.</li>
    </ul>
    <div class="g-warn">${icon('alert-circle')}<span>Your wallet will show a message from <b>dex.xerisweb.com</b>. If it names any other site, don't sign.</span></div>
    ${ext(LINKS.bridge, 'Open Buy on Xeris')}
    <div class="g-nav"><button class="btn btn-ghost" data-go="0" type="button">${icon('arrow-left')}Back</button><button class="btn btn-ghost" data-go="2" type="button">I have xUSDC${icon('arrow-right')}</button></div>`,
  () => `
    <h3>Swap some xUSDC for XRS</h3>
    <ul class="g-list">
      <li>On the DEX, open <b>Swap</b> and connect your Xeris wallet.</li>
      <li>Swap xUSDC for <b>XRS</b>. You'll spend XRS on TWAX, and keep a little to pay network fees, which xUSDC can't pay.</li>
      <li>Check what you'll receive and the 0.3% pool fee, then approve in your Xeris wallet.</li>
    </ul>
    <div class="g-warn ok">${icon('confirm-circle')}<span>Each wallet approval costs 0.001 XRS. Keep at least 0.01 XRS of <b>native</b> XRS spare, so you can always pay fees and sell later.</span></div>
    <p class="g-tip" id="xrsPx"></p>
    <p class="g-tip">Shortcut: on the bridge you can choose XRS instead of xUSDC and skip this step.</p>
    ${ext(LINKS.swap, 'Open the swap')}
    <div class="g-nav"><button class="btn btn-ghost" data-go="1" type="button">${icon('arrow-left')}Back</button><button class="btn btn-ghost" data-go="3" type="button">I have XRS${icon('arrow-right')}</button></div>`,
  () => `
    <h3>Buy TWAX with XRS</h3>
    <div class="idbox"><code>${TOKEN_ID}</code><button type="button" data-copy="${TOKEN_ID}">${icon('clipboard-check')}Copy</button></div>
    <ul class="g-list">
      <li>Open TWAX's own page on the <b>Xeris Launchpad</b>. All TWAX is already minted, so your buy comes from the TWAX/XRS pool.</li>
      <li>Check the page says <b>Together We Are ※eris</b> and <b>${TOKEN_ID}</b>, and the address bar says <b>launchpad.xerisweb.com</b>.</li>
      <li>Connect your Xeris wallet and enter how much XRS to spend.</li>
      <li>Check the TWAX you'll get, the fees and the price impact before you approve. Keep any slippage limit low.</li>
      <li>New here? Buy a small amount first, check it arrived, then buy the rest.</li>
    </ul>
    <div class="g-warn">${icon('alert-circle')}<span>Ignore <b>${FAKE_ID}</b>. It also calls itself TWAX, but it isn't this project.</span></div>
    <div class="g-est">
      <label class="small muted" for="est">Estimate: how much XRS will you spend?</label>
      <div class="field" id="estF"><input id="est" inputmode="decimal" autocomplete="off" placeholder="0"><span class="unit">XRS</span><button class="clr" type="button" aria-label="Clear">${icon('close')}</button></div>
      <div class="hint" id="estHint"></div>
      <p class="out" id="estOut"></p>
    </div>
    ${ext(LINKS.launchpad, 'Buy TWAX on the Xeris Launchpad')}
    <div class="g-nav"><button class="btn btn-ghost" data-go="2" type="button">${icon('arrow-left')}Back</button><button class="btn btn-ghost" data-go="4" type="button">I bought TWAX${icon('arrow-right')}</button></div>
    <p class="g-tip">You can also buy it from the same pool on the <a href="${LINKS.twax}" target="_blank" rel="noopener noreferrer">Xeris DEX</a>. Check the same token ID there.</p>`,
  () => `
    <div class="done">${SUCC}<h3>Check it arrived</h3></div>
    <ul class="g-list">
      <li>Open your Xeris wallet. TWAX shows under <b>Tokens</b>.</li>
      <li>Or search your Xeris address on the Xeris Explorer.</li>
      <li>Missing? Don't pay again. Check <b>Activity</b> on the DEX and your wallet history first.</li>
      <li>Wrong coin? If the ID isn't <b>${TOKEN_ID}</b>, it isn't this TWAX. You can sell it for XRS on the DEX.</li>
    </ul>
    ${ext(LINKS.explorer, 'Open the Xeris Explorer')}
    <button class="btn btn-ghost" data-go="0" type="button">${icon('rotate-90')}Start again</button>`,
];

function setSteps() {
  [...steps.children].forEach((li, i) => { li.classList.toggle('on', i === step); li.classList.toggle('done', i < step); li.tabIndex = 0; li.setAttribute('role', 'button'); li.setAttribute('aria-current', i === step ? 'step' : 'false'); });
}
function go(n) {
  step = Math.max(0, Math.min(4, n));
  setSteps();
  const h0 = wrap.offsetHeight;
  body.innerHTML = VIEWS[step]();
  enhance(body);
  const h1 = body.offsetHeight;
  if (gsap && !RM) {
    wrap.style.height = h0 + 'px';
    requestAnimationFrame(() => { wrap.style.height = h1 + 'px'; });
    setTimeout(() => { wrap.style.height = ''; }, 480);
    gsap.fromTo(body.children, { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out', stagger: 0.05 });
  }
  bind();
  world?.setPurchase(0);
  if (step === 4) { world?.celebrate(); const r = body.getBoundingClientRect(); setTimeout(() => confetti(r.left + r.width / 2, r.top + 60, 100), 500); }
  if (step === 3) world?.signing(true);
}
function bind() {
  body.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(+b.dataset.go)));
  // opening the DEX: a little spin in the world, and a reminder of the address to check
  body.querySelectorAll('a[target=_blank]').forEach((a) => a.addEventListener('click', () => { world?.signing(true); world?.pulse('good'); const h = new URL(a.href).hostname; if (h.endsWith('xerisweb.com')) toast(`Opening ${h}. Check the address bar before you sign.`, 'security'); }));
  if (step === 0) {
    const boxes = [...body.querySelectorAll('.prep')], starts = [...body.querySelectorAll('[data-start]')];
    const upd = () => { const ok = boxes.every((b) => b.checked); starts.forEach((s) => { s.disabled = !ok; }); };
    boxes.forEach((b) => b.addEventListener('change', upd));
    starts.forEach((s) => s.addEventListener('click', () => go(+s.dataset.start)));
    upd();
  }
  if (step === 2) refreshEst();
  if (step === 3) {
    const f = $('#estF'), inp = $('#est');
    smartField(f);
    inp.addEventListener('input', refreshEst);
    new MutationObserver(() => { if (!inp.value) refreshEst(); }).observe(f, { attributes: true, attributeFilter: ['class'] });
    refreshEst();
  }
}
let popT;
function refreshEst() {
  const px = $('#xrsPx');
  if (px) px.textContent = market?.xrsUsd ? `XRS right now: about $${market.xrsUsd.toLocaleString('en-US', { maximumSignificantDigits: 4 })}, from the official XRS/xUSDC pool.` : '';
  const inp = $('#est'), out = $('#estOut'), hint = $('#estHint');
  if (!inp) return;
  const raw = inp.value.replace(/[,\s_]/g, '');
  const x = Number(raw);
  hint.textContent = ''; hint.className = 'hint';
  if (raw && !(x > 0)) { hint.textContent = 'Enter an amount of XRS above zero.'; hint.className = 'hint bad'; out.textContent = ''; world?.setPurchase(0); return; }
  if (!x) { out.textContent = market?.priceXrs ? `Live price: ${market.priceXrs.toLocaleString('en-US', { maximumSignificantDigits: 4 })} XRS per TWAX.` : 'The live estimate shows on the published website. The launchpad always shows the exact amount before you approve.'; world?.setPurchase(0); return; }
  if (!market?.priceXrs) { out.textContent = 'No live price here. The launchpad shows the exact amount before you approve.'; world?.setPurchase(0); return; }
  const tw = x / market.priceXrs;
  clearTimeout(popT);
  popT = setTimeout(() => {
    out.innerHTML = `About <b id="estN"></b> TWAX${market.priceUsd ? `, worth about $${fmt(tw * market.priceUsd, 2)}` : ''}. Bigger buys get less per XRS, because each buy moves the price. The launchpad shows the exact amount before you approve.`;
    const n = $('#estN'); n.dataset.pop = fmt(tw); popNumber(n);
  }, 120);
  world?.setPurchase(Math.min(1, tw / (MAX_SUPPLY * 0.01)), tw / MAX_SUPPLY);
}
steps.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) go([...steps.children].indexOf(li)); });
steps.addEventListener('keydown', (e) => { const li = e.target.closest('li'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go([...steps.children].indexOf(li)); } });
go(0);
