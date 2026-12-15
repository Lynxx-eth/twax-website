// Buy page: the console's step-by-step flow, wired to the Mint scene.
// Real buying only happens in 'testnet' or 'mainnet' mode with a sale contract set
// (see assets/js/buy/config.js). In 'demo' mode everything is a practice run.
import { mountScene, gsap, RM, icon, enhance, toast, confetti, shake, popNumber, smartField } from '../site.js';
import { LAUNCH } from '../buy/config.js';
import { makeWallet, DemoWallet, WalletError, short } from '../buy/wallet.js';
import { saleStatus, capUsed, price, minOut, txUrl } from '../buy/sale.js';

const $ = (s, r = document) => r.querySelector(s);
const CAP = LAUNCH.capPerWallet;
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const SUCC = '<svg class="succ" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><path d="M20 33l8 8 16-17"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

const S = { phase: 'boot', practice: LAUNCH.mode === 'demo', wallet: null, address: null, balance: 0, used: 0, amount: 0, status: null, px: null, sig: null };
let world = null;
const mint = $('#mint'), body = $('#cBody'), wrap = $('.c-body-wrap'), steps = $('#cSteps');

/* ---------------- the world ---------------- */
mountScene('#stage', () => import('../scenes/buy.js')).then((api) => {
  world = api;
  land();
});
// whether or not 3D loads, the visitor lands
const veil = $('#veil');
let landed = false;
function land() {
  if (landed) return; landed = true;
  if (gsap && !RM) {
    gsap.to(veil, { opacity: 0, duration: 0.7, ease: 'power2.out', onComplete: () => veil.remove() });
    setTimeout(() => mint.classList.add('landed'), RM ? 0 : 2100);
    gsap.fromTo('#console', { x: 40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.9, ease: 'expo.out', delay: 2.2 });
  } else { veil.remove(); mint.classList.add('landed'); }
}
setTimeout(land, 3500);

/* ---------------- header ---------------- */
const modeEl = $('#cMode');
modeEl.textContent = LAUNCH.mode === 'mainnet' ? 'Live sale' : LAUNCH.mode === 'testnet' ? 'Testnet: test XRS only' : 'Practice mode';
modeEl.className = 'c-mode' + (LAUNCH.mode === 'mainnet' ? ' live' : LAUNCH.mode === 'testnet' ? ' test' : '');
function setStatus(st) {
  const el = $('#cStatus'), t = $('#cStatusTxt');
  const map = { live: 'Sale is live', 'not-open': 'Sale not open yet', paused: 'Sale paused', 'sold-out': 'Sold out', ended: 'Sale ended' };
  t.textContent = map[st] || 'Sale not open yet';
  el.className = 'c-status ' + (st === 'live' ? 'live' : 'closed');
}
function setWalletChip() {
  const w = $('#cWallet');
  if (!S.address) { w.hidden = true; w.innerHTML = ''; return; }
  w.hidden = false;
  w.innerHTML = `<span class="av"></span><span id="wAddr">${esc(short(S.address))}</span><button type="button" aria-label="Disconnect wallet">${icon('close')}</button>`;
  if (gsap && window.ScrambleTextPlugin && !RM) gsap.from('#wAddr', { duration: 0.8, scrambleText: { text: short(S.address), chars: '123456789ABCDEFGHJKLMNPQRSTUVWXYZ' } });
  w.querySelector('button').addEventListener('click', disconnect);
}
const ORDER = ['connect', 'check', 'amount', 'review', 'sign'];
function setSteps(phase) {
  const idx = phase === 'done' ? 5 : ORDER.indexOf(phase);
  steps.classList.toggle('hide', idx < 0 && phase !== 'done');
  [...steps.children].forEach((li, i) => { li.classList.toggle('on', i === idx); li.classList.toggle('done', i < idx); });
}

/* ---------------- view switching with a height morph ---------------- */
function show(phase, html, after) {
  S.phase = phase;
  setSteps(phase);
  const h0 = wrap.offsetHeight;
  body.innerHTML = html;
  enhance(body);
  const h1 = body.offsetHeight;
  if (gsap && !RM) {
    wrap.style.height = h0 + 'px';
    requestAnimationFrame(() => { wrap.style.height = h1 + 'px'; });
    setTimeout(() => { wrap.style.height = ''; }, 480);
    gsap.fromTo(body.children, { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out', stagger: 0.05 });
  }
  after?.();
}

/* ---------------- views ---------------- */
function viewClosed() {
  const when = S.status?.opensAt ? new Date(S.status.opensAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'To be announced';
  const canPractice = LAUNCH.mode === 'demo';
  const st = S.status?.status || 'not-open';
  const head = { 'not-open': 'The sale isn’t open yet', paused: 'The sale is paused', 'sold-out': 'The launch allocation is sold out', ended: 'The launch sale has ended' }[st] || 'The sale isn’t open yet';
  show('closed', `
    <h3>${head}</h3>
    <div class="sum"><div><span>Opens</span><b>${esc(st === 'not-open' ? when : '—')}</b></div><div><span>Offered in the launch</span><b>${fmt(LAUNCH.publicAllocation)} TWAX</b></div><div><span>Most per wallet</span><b>${fmt(CAP)} TWAX</b></div><div><span>Pay with</span><b>${esc(LAUNCH.acceptedAsset)}</b></div></div>
    ${canPractice ? `<p>Walk through the whole purchase with a practice wallet. Nothing is bought and no wallet is needed.</p><button class="btn btn-gold" id="practice" type="button">${icon('play')}Try a practice run</button>` : ''}
    <a class="btn btn-ghost" href="community.html#notify">${icon('bell-alert-loop')}Get notified when it opens</a>`, () => {
    $('#practice')?.addEventListener('click', () => { S.practice = true; S.wallet = new DemoWallet(); viewConnect(); });
  });
}

function viewConnect() {
  const practice = S.wallet?.kind === 'demo';
  show('connect', `
    <h3>${practice ? 'Connect a practice wallet' : 'Connect your Xeris wallet'}</h3>
    <p>${practice ? 'A pretend wallet with 5,000 practice XRS. It can’t touch real funds.' : 'Your wallet will ask you to approve the connection. The site never sees your keys.'}</p>
    <button class="btn btn-gold" id="connect" type="button">${icon('x-coin')}<span>${practice ? 'Connect practice wallet' : 'Connect wallet'}</span></button>
    ${practice ? '' : '<p class="c-note">No Xeris wallet yet? <a href="https://xeris.netlify.app/" target="_blank" rel="noopener">See Xeris for wallet options</a>.</p>'}`, () => {
    $('#connect').addEventListener('click', connect);
  });
}

async function connect() {
  const b = $('#connect');
  b.disabled = true; b.querySelector('span').textContent = 'Waiting for your wallet…';
  b.insertAdjacentHTML('afterbegin', '<span class="mini-ring" aria-hidden="true"></span>'); b.querySelector('svg')?.remove();
  try {
    S.wallet = S.wallet || makeWallet();
    S.address = await S.wallet.connect();
    setWalletChip();
    world?.pulse('good');
    toast(S.wallet.kind === 'demo' ? 'Practice wallet connected' : 'Wallet connected', 'confirm-circle');
    viewCheck();
  } catch (e) { fail(e, viewConnect); }
}

async function viewCheck() {
  const row = (id, label) => `<li id="${id}"><span class="ic"><span class="mini-ring"></span></span><span>${label}</span><span class="skel sk"></span></li>`;
  show('check', `<h3>Checking this wallet</h3><ul class="checks2">${row('ck1', 'Wallet connected')}${row('ck2', 'Network')}${row('ck3', 'XRS balance')}${row('ck4', 'Launch cap used')}</ul>`);
  const done = (id, value, ok = true) => { const li = $('#' + id); if (!li) return; li.querySelector('.ic').innerHTML = ok ? SUCC : icon('alert-circle', 'bad'); li.querySelector('.sk').outerHTML = `<b>${esc(value)}</b>`; };
  const pause = (ms) => new Promise((r) => setTimeout(r, RM ? 0 : ms));
  try {
    await pause(350); done('ck1', short(S.address));
    await pause(350); done('ck2', S.wallet.kind === 'demo' ? 'Practice' : `Xeris ${LAUNCH.mode}`);
    S.balance = await S.wallet.balanceXrs(); done('ck3', `${fmt(S.balance, 2)} XRS`, S.balance > 0);
    S.used = await capUsed(S.address); done('ck4', `${fmt(S.used)} of ${fmt(CAP)}`, S.used < CAP);
    world?.setUsed(S.used / CAP);
    await pause(700);
    if (S.used >= CAP) return viewCapFull();
    if (S.balance <= 0) return fail(new WalletError('FUNDS', 'This wallet has no XRS. Add XRS to it, then try again.'), viewCheck);
    viewAmount();
  } catch (e) { fail(e, viewCheck); }
}

function viewCapFull() {
  show('capfull', `<div class="done">${SUCC}<h3>This wallet has reached its 210,000 TWAX cap</h3><p>The launch cap is per wallet and never resets. You can still trade on the TWAX/XRS market after the launch.</p></div>`);
}

function viewAmount() {
  const left = CAP - S.used;
  const px = S.px;
  const affordable = px ? Math.floor(S.balance / px) : left;
  const max = Math.max(0, Math.min(left, affordable));
  show('amount', `
    <h3>How much TWAX?</h3>
    <div class="amt"><div class="field" id="amtF"><input id="amt" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="Amount of TWAX" value="${S.amount ? fmt(S.amount) : ''}"><span class="unit">TWAX</span><button class="clr" type="button" aria-label="Clear amount">${icon('close')}</button></div></div>
    <div class="hint" id="amtHint"></div>
    <div class="chips">${[10000, 50000, 100000].filter((v) => v <= max).map((v) => `<button type="button" data-v="${v}">${fmt(v)}</button>`).join('')}<button type="button" data-v="${max}">Max ${fmt(max)}</button></div>
    <div class="sum"><div class="big"><span>You pay</span><b id="cost">0 XRS</b></div><div><span>Cap left after this</span><b id="left">${fmt(left)} TWAX</b></div>${S.practice ? `<div><span>Practice rate</span><b>1 XRS = ${LAUNCH.demo.rate} TWAX</b></div>` : ''}</div>
    ${S.practice ? '<p class="c-note">The practice rate is made up. The real launch price will be announced before the sale.</p>' : ''}
    <button class="btn btn-gold" id="toReview" type="button" disabled>${icon('arrow-right')}Review purchase</button>`, () => {
    const f = $('#amtF'), inp = $('#amt'), hint = $('#amtHint'), go = $('#toReview');
    const read = () => Math.floor(Number(inp.value.replace(/[,\s_]/g, '')) || 0);
    let popT;
    function update(fromUser) {
      const n = read();
      const cost = px ? n * px : 0;
      let msg = '', bad = false;
      if (n > left) { msg = `That’s over this wallet’s cap. You can buy up to ${fmt(left)} TWAX.`; bad = true; }
      else if (px && cost > S.balance) { msg = `Not enough XRS. This costs ${fmt(cost, 2)} XRS and the wallet holds ${fmt(S.balance, 2)}.`; bad = true; }
      hint.textContent = msg; hint.className = 'hint' + (bad ? ' bad' : '');
      if (bad && fromUser) shake(f);
      go.disabled = bad || n <= 0;
      S.amount = bad ? 0 : n;
      const costEl = $('#cost');
      clearTimeout(popT);
      popT = setTimeout(() => { costEl.dataset.pop = `${fmt(cost, 2)} XRS`; popNumber(costEl); }, 120);
      $('#left').textContent = `${fmt(Math.max(0, left - (bad ? 0 : n)))} TWAX`;
      world?.setPurchase(bad ? 0 : n / CAP);
    }
    inp.addEventListener('input', () => update(true));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go.disabled) review(); });
    $('.chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; inp.value = fmt(+b.dataset.v); f.classList.add('has'); update(false); });
    // the clear button dissolves the text, then empties the box
    new MutationObserver(() => { if (!inp.value) update(false); }).observe(f, { attributes: true, attributeFilter: ['class'] });
    smartField(f);
    go.addEventListener('click', review);
    update(false);
    setTimeout(() => inp.focus({ preventScroll: true }), 300);
  });
}

function review() {
  const n = S.amount, cost = n * (S.px || 0), min = minOut(n);
  show('review', `
    <h3>Review your purchase</h3>
    <div class="sum">
      <div class="big"><span>You get about</span><b>${fmt(n)} TWAX</b></div>
      <div><span>At least (1% slippage limit)</span><b>${fmt(min)} TWAX</b></div>
      <div><span>You pay</span><b>${fmt(cost, 2)} XRS</b></div>
      <div><span>Network fee</span><b>Shown in your wallet</b></div>
      <div><span>Cap left after</span><b>${fmt(CAP - S.used - n)} TWAX</b></div>
    </div>
    <div class="acks">
      <label class="cbx"><input type="checkbox" id="ack1"><span class="box">${CHECK}</span><span>I’ve read the <a href="security.html" target="_blank" rel="noopener">risks</a>. Nothing about price or returns is guaranteed.</span></label>
      <label class="cbx"><input type="checkbox" id="ack2"><span class="box">${CHECK}</span><span>I’m allowed to take part in token sales where I live.</span></label>
    </div>
    <button class="btn btn-gold" id="confirm" type="button" disabled>${icon('x-coin')}${S.practice ? 'Confirm practice purchase' : 'Confirm in wallet'}</button>
    <button class="btn btn-ghost" id="back" type="button">${icon('arrow-left')}Change amount</button>`, () => {
    const c = $('#confirm');
    const upd = () => { c.disabled = !($('#ack1').checked && $('#ack2').checked); };
    $('#ack1').addEventListener('change', upd); $('#ack2').addEventListener('change', upd);
    c.addEventListener('click', buy);
    $('#back').addEventListener('click', viewAmount);
  });
}

async function buy() {
  const n = S.amount, xrs = n * (S.px || 0);
  show('sign', `<div class="sign"><div class="sign-ring"><img src="assets/img/coin-512.png" alt=""></div><h3 id="signH">${S.practice ? 'Signing with the practice wallet' : 'Approve the purchase in your wallet'}</h3><p id="signP">${S.practice ? 'This takes a moment, like a real wallet would.' : 'Check the amount in the wallet popup before you approve.'}</p></div>`);
  world?.signing(true);
  try {
    const r = await S.wallet.buy({ xrs, minTwax: minOut(n) });
    S.sig = r.signature;
    $('#signH').textContent = 'Confirming on Xeris';
    $('#signP').textContent = S.practice ? 'Waiting for the practice confirmation.' : 'Your transaction was sent. Waiting for the network to confirm it.';
    world?.signing(true);
    await S.wallet.confirm(S.sig);
    S.used += n;
    S.balance -= xrs;
    world?.setUsed(S.used / CAP); world?.setPurchase(0); world?.celebrate();
    viewDone(n);
  } catch (e) { fail(e, review); }
}

function viewDone(n) {
  const url = S.practice ? null : txUrl(S.sig);
  const left = CAP - S.used;
  show('done', `<div class="done">${SUCC}<b class="big-num" id="gotN">${fmt(n)}</b><h3>${S.practice ? 'Practice purchase complete' : 'TWAX on its way to your wallet'}</h3>
    <p>${S.practice ? 'Nothing was bought and no XRS moved. This is how the real launch will feel.' : 'The purchase is confirmed on Xeris.'}</p>
    ${url ? `<a class="tx" href="${esc(url)}" target="_blank" rel="noopener">View the transaction</a>` : ''}</div>
    <div class="sum"><div><span>Cap used</span><b>${fmt(S.used)} of ${fmt(CAP)}</b></div></div>
    ${left > 0 ? `<button class="btn btn-gold" id="more" type="button">${icon('plus')}Buy more</button>` : ''}
    <button class="btn btn-ghost" id="dis" type="button">${icon('close')}Disconnect</button>`, () => {
    const g = $('#gotN'); g.dataset.pop = fmt(n); popNumber(g);
    const r = $('.done').getBoundingClientRect();
    setTimeout(() => confetti(r.left + r.width / 2, r.top + 40, 110), 900);
    toast(S.practice ? `Practice: ${fmt(n)} TWAX` : `Bought ${fmt(n)} TWAX`, 'confirm-circle');
    $('#more')?.addEventListener('click', () => { S.amount = 0; viewAmount(); });
    $('#dis').addEventListener('click', disconnect);
  });
}

const ERR = {
  NO_WALLET: ['No Xeris wallet found', 'Install or open a Xeris-compatible wallet, then try again.'],
  REJECTED: ['Request declined', null],
  FUNDS: ['Not enough XRS', null],
  NOT_CONFIGURED: ['The sale isn’t set up yet', 'The sale contract hasn’t been published. Nothing was sent.'],
  TIMEOUT: ['Still waiting for confirmation', null],
  FAILED: ['The transaction failed', null],
};
function fail(e, retry) {
  console.warn(e);
  const [h, m] = ERR[e.code] || ['Something went wrong', null];
  world?.pulse('bad');
  world?.setPurchase(0);
  show('error', `<div class="err"><div class="eh">${icon('alert-circle')}<span>${esc(h)}</span></div><p>${esc(m || e.message || 'Please try again.')}</p></div>
    <button class="btn btn-gold" id="retry" type="button">${icon('rotate-90')}Try again</button>
    ${S.address ? `<button class="btn btn-ghost" id="dis" type="button">${icon('close')}Disconnect</button>` : ''}`, () => {
    if (gsap && !RM) gsap.fromTo('#console', { x: 0 }, { keyframes: { x: [-10, 9, -6, 4, 0] }, duration: 0.45, ease: 'none' });
    $('#retry').addEventListener('click', () => (e.code === 'NO_WALLET' || !S.address ? viewConnect() : retry()));
    $('#dis')?.addEventListener('click', disconnect);
  });
}

async function disconnect() {
  try { await S.wallet?.disconnect(); } catch (_) {}
  S.address = null; S.used = 0; S.amount = 0; S.balance = 0;
  setWalletChip(); world?.setUsed(0); world?.setPurchase(0);
  toast('Wallet disconnected', 'close');
  start();
}

/* ---------------- start ---------------- */
async function start() {
  S.status = await saleStatus();
  S.px = price(S.status);
  setStatus(S.status.status);
  const live = S.status.status === 'live' && LAUNCH.mode !== 'demo' && S.status.configured !== false;
  if (live) { S.practice = false; S.wallet = makeWallet(); viewConnect(); }
  else { S.wallet = null; viewClosed(); }
}
start();

/* ---------------- below the world ---------------- */
if (LAUNCH.saleContractId) {
  $('#addrVal').textContent = LAUNCH.saleContractId;
  const b = $('#addrCopy'); b.disabled = false;
  b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(LAUNCH.saleContractId); toast('Contract address copied'); } catch (_) { toast('Copy is blocked here. Select the address instead.', 'alert-circle'); } });
}
