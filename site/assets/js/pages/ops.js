// TWAX Operations: the private dashboard. Shows only what /api/ops returns; it holds no keys
// and stores nothing in the browser.
import { ICONS } from '../icons.js';
import { findWallet, isNo, toBytes, toB58, b64, loadWeb3, shape, signedBytes } from '../wallet.js';

const $ = (s, r = document) => r.querySelector(s);
const view = $('#view'), dlg = $('#dlg'), tabs = $('#tabs'), bar = $('#bar'), me = $('#me');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const ic = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[n] || ''}</svg>`;
const nf = (v, d = 0) => (v == null ? null : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));
const sig = (v, d = 4) => (v == null ? null : Number(v).toLocaleString('en-US', { maximumSignificantDigits: d }));
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const time = (t) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function ago(t) { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 172800 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} days ago`; }
const kv = (rows) => `<dl class="kv">${rows.map(([k, v, c = '']) => `<div><dt>${k}</dt><dd class="${v == null ? 'na' : c}">${v ?? 'Not available'}</dd></div>`).join('')}</dl>`;
function toast(msg, i = 'confirm-circle') { const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `${ic(i)}<span>${esc(msg)}</span>`; $('#toasts').append(t); while ($('#toasts').children.length > 2) $('#toasts').firstChild.remove(); setTimeout(() => t.remove(), 3600); }

let build = null, outdated = false; // the version this page was opened with, and whether a newer one is out
let user = null, timer = null, lastTop = 0, simState = { kind: 'buyback', amountXrs: '', slippagePct: '1', after: 'later', amountTwax: '', mode: 'share', minHold: '', batch: '1' }, simResult = null, data = null, run = 0;
const can = (w) => !!user?.can.includes(w);
const EXP = 'https://explorer.xerisweb.com';
const out = (path, text) => `<a class="xl" href="${EXP}${path}?network=mainnet" target="_blank" rel="noopener noreferrer">${text}${ic('external-link')}</a>`;
const AFTER = { later: 'Decide later', hold: 'Hold', burn: 'Burn', give: 'Give away' };
const chips = (name, opts, cur) => `<div class="chips" role="group" aria-label="${name}">${(Array.isArray(opts) ? opts : Object.entries(opts)).map(([v, t]) => `<button type="button" data-set="${name}" data-v="${v}" aria-pressed="${cur === v}">${t}</button>`).join('')}</div>`;

/* ---------------- talking to the server ---------------- */
class ApiError extends Error { constructor(m, j, s) { super(m); this.field = j?.field; this.status = s; } }
async function api(act, body, query = '') {
  let r, j;
  try {
    r = await fetch(`/api/ops?do=${act}${query}`, body === undefined ? { headers: { accept: 'application/json' }, cache: 'no-store' }
      : { method: 'POST', headers: { 'content-type': 'application/json', 'x-twax-ops': '1' }, body: JSON.stringify(body) });
    j = await r.json();
  } catch (_) { throw new ApiError('Can\'t reach the dashboard. Check your connection and try again.', null, 0); }
  if (r.status === 401 && user) { user = null; clearInterval(timer); if (dlg.open) dlg.close(); toast('You were signed out', 'x-lock'); signIn(); }
  if (j.build) { build ||= j.build; outdated = j.build !== build; }
  if (!r.ok || !j.ok) throw new ApiError(j.error || 'Something went wrong.', j, r.status);
  return j;
}
// Handles any form: shows errors next to the right field, and stops double taps.
function onForm(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    if (btn.disabled) return;
    form.querySelectorAll('.err').forEach((x) => x.remove()); form.querySelectorAll('.bad').forEach((x) => { x.classList.remove('bad'); $('input', x)?.removeAttribute('aria-invalid'); });
    btn.disabled = true;
    try { await fn(Object.fromEntries(new FormData(form))); } catch (x) {
      const inp = x.field && form.elements[x.field];
      const p = document.createElement('p'); p.className = 'err'; p.setAttribute('role', 'alert'); p.textContent = x.message || 'Something went wrong.';
      if (inp) { const box = inp.closest('.in'); box.classList.add('bad'); inp.setAttribute('aria-invalid', 'true'); box.after(p); inp.focus(); inp.select?.(); } else btn.before(p);
    } finally { btn.disabled = false; }
  });
}
const field = (label, name, o = {}) => `<div><label for="f-${name}">${label}</label><div class="in"><input id="f-${name}" name="${name}" type="${o.type || 'text'}" class="${o.cls || ''}" ${o.attrs || ''} value="${esc(o.value ?? '')}" ${o.optional ? '' : 'required'}>${o.after || ''}</div>${o.help ? `<p class="help">${o.help}</p>` : ''}</div>`;
const codeField = (help = 'The 6 digits in your authenticator app. Each code works once.') => field('Authenticator code', 'code', { cls: 'code', attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"', help });
const userField = (v = '') => field('Username', 'username', { value: v, attrs: 'autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="32"' });
const passField = (fresh) => field('Password', 'password', { type: 'password', attrs: `autocomplete="${fresh ? 'new-password' : 'current-password'}" maxlength="200"${fresh ? ' minlength="12"' : ''}`, after: '<button type="button" data-show>Show</button>', help: fresh ? 'At least 12 characters. Save it in a password manager.' : '' });
document.addEventListener('click', (e) => {
  const s = e.target.closest('[data-show]');
  if (s) { const i = $('input', s.parentElement); const on = i.type === 'password'; i.type = on ? 'text' : 'password'; s.textContent = on ? 'Hide' : 'Show'; }
  const c = e.target.closest('[data-copy]');
  if (c) navigator.clipboard.writeText(c.dataset.copy).then(() => toast('Copied'), () => toast('Press and hold the text to copy it', 'alert-circle'));
});

/* ---------------- dialogs ---------------- */
function sheet(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
dlg.addEventListener('close', () => { dlg.innerHTML = ''; });
function confirmCode({ title, text, button, red, extra = '' }, go) {
  sheet(`<form class="f"><h2 id="dlg-t">${title}</h2>${text ? `<p>${text}</p>` : ''}${extra}${codeField()}<button class="btn ${red ? 'btn-red' : 'btn-gold'} wide" type="submit">${button}</button><button class="btn btn-ghost wide" type="button" data-close>Go back</button></form>`);
  onForm($('form', dlg), async (v) => { const r = await go(v); if (r !== 'keep') dlg.close(); });
}

/* ---------------- before sign-in ---------------- */
function gate(html) { document.body.classList.add('gated'); bar.hidden = true; tabs.hidden = true; clearInterval(timer); view.innerHTML = `<div class="gate"><img src="assets/img/coin-512.png" alt="TWAX coin" width="84" height="84">${html}</div>`; scrollTo(0, 0); }
function notReady(missing) {
  gate(`<h1>Finish setting up</h1><p class="why">The dashboard is locked until its private storage and keys are added in Vercel.</p>
  <ol class="stepn">
    ${missing.includes('storage') ? '<li><p>In your Vercel project, open <b>Storage</b>, add <b>Upstash for Redis</b> on the free plan, and connect it to this project for Production and Preview.</p></li>' : ''}
    ${missing.includes('OPS_SECRET') ? '<li><p>In <b>Settings, Environment Variables</b>, add <code>OPS_SECRET</code>: 40 or more random characters from a password manager.</p></li>' : ''}
    <li><p>Add <code>OPS_SETUP_CODE</code>: another random code, 16 or more characters. You type it here once.</p></li>
    <li><p>Redeploy, then open this page again.</p></li>
  </ol><p class="when" style="margin-top:22px!important">Never send these values to anyone, in chat or by email.</p>`);
}
let test = false; // the test site has its own accounts, so say so wherever someone could mix them up
function signIn() {
  gate(`<h1>TWAX Operations${test ? ' test site' : ''}</h1><p class="why">${test ? 'This is the test site. It has its own account, with a different password and authenticator entry from the live dashboard.' : 'Private dashboard for the TWAX team.'}</p><form class="f">${userField()}${passField()}${codeField()}<button class="btn btn-gold wide" type="submit">Sign in</button></form>`);
  onForm($('form', view), async (v) => { user = (await api('login', v)).user; enter(); });
}
function setup(hasCode) {
  if (!hasCode) return gate('<h1>One thing left</h1><p class="why">Add <code>OPS_SETUP_CODE</code> in your Vercel project\'s environment variables, 16 or more random characters. Then redeploy and open this page again.</p>');
  gate(`<h1>Set up the dashboard</h1><p class="why">You'll be the first administrator. Enter the setup code you saved in Vercel.</p><form class="f">${field('Setup code', 'setupCode', { type: 'password', attrs: 'autocomplete="off"', after: '<button type="button" data-show>Show</button>' })}<button class="btn btn-gold wide" type="submit">Continue</button></form>`);
  onForm($('form', view), async (v) => account(await api('setup-start', v), 'setup-finish', 'Administrator'));
}
async function invited(token) {
  gate('<h1>Checking your invite</h1>');
  try { const s = await api('invite-start', { token }); account(s, 'invite-finish', s.role); } catch (e) { gate(`<h1>Invite not valid</h1><p class="why">${esc(e.message)}</p><div class="acts"><a class="btn btn-ghost" href="#overview" data-home>Go to sign-in</a></div>`); $('[data-home]').addEventListener('click', () => start()); }
}
function account(s, act, role) {
  const link = `otpauth://totp/${encodeURIComponent(test ? 'TWAX TEST site' : 'TWAX Operations')}?secret=${s.secret}&issuer=${test ? 'TWAX%20TEST' : 'TWAX'}`;
  gate(`<h1>Create your account</h1><p class="why">Your role: ${esc(role)}.</p>
  <form class="f"><div><span class="lab">Add TWAX to an authenticator app</span><p class="help" style="margin:0 0 12px">Google Authenticator, Microsoft Authenticator and 1Password all work. This key is shown once.</p>
  <div class="linkbox">${s.secret.match(/.{1,4}/g).join(' ')}</div><div class="acts"><button class="btn btn-ghost" type="button" data-copy="${s.secret}">Copy key</button><a class="btn btn-ghost" href="${esc(link)}">Open in app</a></div></div>
  ${userField()}${passField(true)}${codeField('Type the 6 digits the app shows for TWAX.')}<button class="btn btn-gold wide" type="submit">Create account</button></form>`);
  onForm($('form', view), async (v) => { user = (await api(act, { ...v, ticket: s.ticket })).user; history.replaceState(null, '', '#overview'); enter(); toast('Account created'); });
}

/* ---------------- frame ---------------- */
const PAGES = { overview: ['Overview', 'speedometer-loop'], validator: ['Validator', 'x-cube'], buybacks: ['Treasury', 'x-coin'], creators: ['Creators', 'x-layers'], faucet: ['Faucet', 'water'], activity: ['Activity', 'document-list', 'activity'], team: ['Team', 'account', 'team'] };
const page = () => { const p = location.hash.slice(1); return PAGES[p] && (!PAGES[p][2] || can(PAGES[p][2])) ? p : 'overview'; };
function enter() {
  document.body.classList.remove('gated'); bar.hidden = false; tabs.hidden = false;
  me.innerHTML = `${ic('account')}<span>${esc(user.id)}</span>`; me.setAttribute('aria-label', `Account: ${user.id}, ${user.roleName}`);
  tabs.innerHTML = Object.entries(PAGES).filter(([, p]) => !p[2] || can(p[2])).map(([id, p]) => `<a href="#${id}" data-p="${id}">${ic(p[1])}<span>${p[0]}</span></a>`).join('');
  open();
}
me.addEventListener('click', () => {
  sheet(`<div class="bx"><h2 id="dlg-t">${esc(user.id)}</h2><p>${esc(user.roleName)}. You're signed out after 30 minutes without activity.</p><button class="btn btn-ghost wide" id="pw">Change password</button><button class="btn btn-ghost wide" data-out="logout">Sign out</button><button class="btn btn-red wide" data-out="logout-all">Sign out on every device</button><button class="btn wide" data-close>Close</button></div>`);
  $('#pw').addEventListener('click', () => confirmCode({ title: 'Change password', text: 'You stay signed in here. Every other device is signed out.', button: 'Save password', extra: field('Current password', 'current', { type: 'password', attrs: 'autocomplete="current-password" maxlength="200"' }) + passField(true).replace('>Password<', '>New password<') }, async (v) => { await api('password', v); toast('Password changed'); }));
  dlg.querySelectorAll('[data-out]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { await api(b.dataset.out, {}); user = null; dlg.close(); signIn(); } catch (e) { toast(e.message, 'alert-circle'); b.disabled = false; } }));
});
async function open() {
  const p = page(), mine = ++run;
  clearInterval(timer); data = null;
  tabs.querySelectorAll('a').forEach((a) => (a.dataset.p === p ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = `${PAGES[p][0]} | TWAX Operations`;
  view.innerHTML = `<p class="ov-load">Loading ${PAGES[p][0].toLowerCase()}</p>`; scrollTo(0, 0);
  await load(p, mine);
  if (mine === run && user && ['overview', 'validator'].includes(p)) timer = setInterval(() => { if (!document.hidden) load(p, mine, true); }, 10000);
  if (mine === run && user && p === 'faucet') timer = setInterval(() => { if (!document.hidden && !paying && !dlg.open) load(p, mine, true); }, 20000);
}
async function load(p, mine = run, auto = false) {
  try { const d = await api(p, undefined, auto ? '&auto=1' : ''); if (mine !== run || !user) return; if (outdated && !dlg.open && !paying) return location.reload(); data = d; DRAW[p](d); } catch (e) {
    if (mine !== run || !user) return;
    // never leave old numbers on screen looking live
    if (data) { const w = $('.when'); if (w) w.innerHTML = `<b class="st-UNKNOWN">Not updating.</b> ${esc(e.message)}`; $('.stw')?.setAttribute('class', 'stw st-UNKNOWN'); }
    else { view.innerHTML = `<h1>Can't load this</h1><p class="why">${esc(e.message)}</p><div class="acts"><button class="btn btn-gold" data-again>Try again</button></div>`; $('[data-again]').addEventListener('click', open); }
  }
}
addEventListener('hashchange', () => { if (user) { open(); view.focus({ preventScroll: true }); } else if (/^#invite=/.test(location.hash)) start(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && user && timer) load(page(), run, true); });

/* ---------------- screens ---------------- */
const poolRows = (p) => [
  ['Price', p.ok ? `${sig(p.priceXrs)} XRS` : null, 'big'], ['In dollars', p.ok && p.xrsUsd ? `$${sig(p.priceXrs * p.xrsUsd)}` : null],
  ['XRS in the pool', p.ok ? nf(p.xrs) : null], ['TWAX in the pool', p.ok ? nf(p.twax) : null], ['Pool fee', p.ok ? `${p.feePct}%` : null]];
function line(pts) {
  if (pts.length < 2) return '<p class="empty">No price history available right now.</p>';
  const w = 600, h = 150, v = pts.map((p) => p[1]); let lo = Math.min(...v), hi = Math.max(...v); const pad = (hi - lo || hi * .01) * .12; lo -= pad; hi += pad;
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0], X = (t) => ((t - t0) / (t1 - t0 || 1)) * w, Y = (y) => (1 - (y - lo) / (hi - lo)) * h;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="TWAX price from ${sig(v[0])} to ${sig(v[v.length - 1])} XRS. Low ${sig(Math.min(...v))}, high ${sig(Math.max(...v))}."><path d="${d}L${w},${h}L0,${h}Z" fill="rgba(226,199,54,.12)"/><path d="${d}" fill="none" stroke="#e2c736" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg><div class="chart-x"><span>${time(t0)}</span><span>Low ${sig(Math.min(...v))}, high ${sig(Math.max(...v))}</span></div>`;
}
const up = (s) => (s == null ? null : s < 3600 ? `${Math.floor(s / 60)} min` : s < 172800 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} days`);
const serverRows = (n) => kv([['Last report', `${ago(n.at)}${n.fresh ? '' : ', too old to trust'}`, n.fresh ? 't' : 'na'], ['Network', n.net === 'mainnet' ? 'Mainnet' : 'Testnet', 't'], ...(n.fresh ? [['Node program', n.running ? 'Running' : 'Stopped', 't'], ['Block height', nf(n.height)], ['Blocks behind', nf(n.behind)], ['Processor', n.cpu == null ? null : `${n.cpu}%`], ['Memory', n.mem == null ? null : `${n.mem}%`], ['Disk', n.disk == null ? null : `${n.disk}% full`], ['Running for', up(n.up)]] : [])]);
// Public addresses only. The server refuses anything that looks like a secret.
function walletSheet(which, now, page) {
  confirmCode({ title: which === 'treasury' ? 'Treasury wallet' : 'Validator address', text: 'Paste the public address only. Never paste a seed phrase or private key.', button: 'Save address', extra: field('Public address', 'address', { value: now || '', optional: true, attrs: 'autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="200"', help: now ? 'Leave it empty to remove it.' : '' }) }, async (v) => {
    const a = v.address.trim(); if (/\s/.test(a) || a.length > 50) throw new ApiError('That isn\'t a public address. Never paste a seed phrase or private key here. It was not sent anywhere.', { field: 'address' }); // stopped on this device
    await api('wallet', { which, ...v }); toast(v.address ? 'Address saved' : 'Address removed'); load(page); });
}
let tradesHtml = '', tradesAt = 0;
async function loadTrades() {
  tradesAt = Date.now();
  try {
    const d = await api('trades', undefined, '&auto=1');
    tradesHtml = !d.known ? '<p class="empty">The trade list can\'t be read right now.</p>' : `<ul class="trd">${d.trades.map((t) => `<li class="${t.side || 'na'}"><div><b>${t.side === 'buy' ? 'Buy' : t.side === 'sell' ? 'Sell' : 'Pool activity'}</b><p>${t.side === 'buy' ? `Paid ${nf(t.paid, 2)} XRS for at least ${nf(t.atLeast)} TWAX` : t.side === 'sell' ? `Sold ${nf(t.paid)} TWAX for at least ${nf(t.atLeast, 2)} XRS` : 'Details not available'}</p><small>${esc(short(t.who))}, ${t.at ? time(t.at) : `block ${nf(t.slot)}`}</small></div>${out(`/tx/${encodeURIComponent(t.sig)}`, 'View')}</li>`).join('')}</ul>${d.total ? `<p class="when">${nf(d.total)} pool transactions in total, from the Xeris explorer.</p>` : ''}`;
  } catch (e) { tradesHtml = `<p class="empty">${esc(e.message)}</p>`; }
  const el = $('#tr'); if (el) el.innerHTML = tradesHtml;
}
/* ---------------- the treasury wallet ----------------
   The wallet app adds `window.xeris` to pages opened in its own browser. Its key never reaches this page:
   we hand it a message or a transaction, and the owner confirms or rejects it in the wallet. */
let walletBusy = '', payNote = '';
const setBusy = (t) => { walletBusy = t; const e = $('#wbusy'); if (e) { e.textContent = t; e.hidden = !t; } };
async function connectWallet() {
  const w = findWallet(); if (!w) return;
  try {
    setBusy('Approve the connection in your wallet.');
    const c = await w.connect(), address = String(c?.publicKey || w.publicKey || '');
    const ask = await api('wallet-ask', { address });
    if (!w.signMessage) throw new Error('This wallet app can\'t sign messages, so it can\'t prove who owns it. Update the app and try again.');
    setBusy('Now sign the message in your wallet. It isn\'t a payment.');
    const signature = b64(toBytes(await w.signMessage(new TextEncoder().encode(ask.message))));
    const done = () => { toast('Treasury wallet connected'); load('buybacks'); };
    setBusy('');
    // names of what this wallet app can do, to help us support it
    const methods = [...new Set([...Object.keys(w), ...Object.getOwnPropertyNames(Object.getPrototypeOf(w) || {})])].filter((k) => typeof w[k] === 'function' && !(k in Object.prototype));
    if (!ask.needsCode) { await api('wallet-prove', { signature, methods }); return done(); }
    confirmCode({ title: 'Make this the treasury wallet?', text: `<code>${esc(address)}</code>`, button: 'Use this wallet' }, async (v) => { await api('wallet-prove', { signature, methods, code: v.code }); done(); });
  } catch (e) { setBusy(''); toast(isNo(e) ? 'You rejected it in the wallet' : e.message || 'The wallet didn\'t answer', 'alert-circle'); }
}
const wait = (ms) => new Promise((k) => setTimeout(k, ms));
const say = (t) => { payNote = t; const e = $('#paynote'); if (e) e.textContent = t; };
let paying = false, waitText = 'Checking Xeris.';
// Some wallets send the payment themselves instead of only signing it.
async function letWalletSend(w, tx, id, n) {
  let sent = null, said = '';
  try { sent = await w.signAndSendTransaction(tx); }
  catch (e) { said = String(e?.message || e || 'No reason given').slice(0, 200); }
  const raw = sent?.signature ?? sent, signature = typeof raw === 'string' ? raw : raw ? toB58(toBytes(raw)) : '';
  if (signature) await api('pay-sent', { id, index: n.index, signature }).catch((e) => { said = e.message; });
  else said ||= 'The wallet answered without a signature: ' + shape(sent);
  if (said) await api('pay-said', { id, index: n.index, text: said }).catch(() => {});
  waitText = said ? `The wallet said: "${said}" Checking Xeris to be sure nothing was sent.` : 'Sent. Waiting for Xeris to confirm.';
}
// Asks the wallet to confirm each transaction in turn, then waits for Xeris to say what happened.
async function runPayment(id) {
  if (paying) return; paying = true;
  try {
    const w = findWallet(); if (!w) throw new Error('Open this page in the Xeris Wallet app to confirm.');
    const { Transaction } = await loadWeb3();
    if (!w.isConnected || !w.publicKey) await w.connect({ onlyIfTrusted: true }).catch(() => w.connect());
    for (;;) {
      const n = await api('pay-next', { id });
      if (n.skipped) continue;
      if (!n.found) {
        say(n.total > 1 ? `Confirm in your wallet: ${n.index + 1} of ${n.total}.${n.part ? { wrap: ' This one wraps the XRS so it can be traded.', swap: ' This one buys the TWAX.' }[n.part] : ''}` : 'Confirm it in your wallet.');
        const tx = Transaction.from(Uint8Array.from(atob(n.tx), (c) => c.charCodeAt(0)));
        if (typeof w.signTransaction === 'function') { // the wallet signs, then our server checks it and sends it
          let raw = null, said = '';
          try { const got = await w.signTransaction(tx); raw = signedBytes(got, tx); if (!raw) said = 'It answered in a form we don\'t know: ' + shape(got); }
          catch (e) { said = String(e?.message || e || 'No reason given').slice(0, 200); if (isNo(e)) { await api('pay-no', { id, index: n.index, text: said }); toast('You rejected it in the wallet. Nothing moved.'); return; } }
          if (raw) {
            say('Signed. Sending it to Xeris.');
            try { const c = await api('pay-send', { id, index: n.index, signed: b64(raw) }); if (!c.sent) { toast(`Xeris refused it: ${c.said}`, 'alert-circle'); return; } waitText = 'Sent. Waiting for Xeris to confirm.'; }
            catch (e) { said = e.message; }
          }
          if (said) { // taking it back only works if it was never sent, and the server checks that
            const back = await api('pay-no', { id, index: n.index, text: said }).then(() => true, () => false);
            if (back) { toast(`Nothing was sent. ${said}`, 'alert-circle'); return; }
            waitText = 'The answer got lost. Checking Xeris before anything else happens.';
          }
        } else await letWalletSend(w, tx, id, n);
      }
      if (!(await settle(id))) return;
    }
  } catch (e) { toast(e.message, 'alert-circle'); } finally { paying = false; payNote = ''; if (user && page() === 'buybacks') load('buybacks'); }
}
// True when there is another transaction to confirm.
async function settle(id) {
  say(waitText);
  for (let i = 0; i < 260; i++) {
    let c; try { c = await api('pay-check', { id }); } catch (e) { if (e.status === 401 || e.status === 403 || e.status === 404) throw e; if (e.status === 409 && /finished/.test(e.message)) return false; await wait(4000); continue; }
    if (c.state === 'waiting') { if (i === 15) say(`${waitText} If the wallet is still asking, reject it there. This can take up to 12 minutes, and nothing is sent twice.`); await wait(3000); continue; }
    if (c.payment !== 'paying') { toast({ paid: 'Done. Confirmed on Xeris.', failed: 'It failed on Xeris. See History.', stopped: 'It ended early. See History.', cancelled: 'Nothing was sent.' }[c.payment] || 'Finished', c.payment === 'paid' ? undefined : 'alert-circle'); return false; }
    if (c.state === 'gone') { toast('That one never reached Xeris. Press Continue to try again.', 'alert-circle'); return false; }
    return true;
  }
  return false;
}
function walletCard(d) {
  if (!can('solo')) return '';
  const w = findWallet(), t = d.treasury;
  return `<section class="wal"><div class="wal-h"><h2>Treasury wallet</h2><span class="${d.linked && w ? 's-approved' : 's-expired'}">${d.linked && w ? 'Connected' : 'Not connected'}</span></div>
  ${t.set ? `<p><code>${esc(short(t.address))}</code> holds ${t.xrs == null ? 'an unknown amount' : `${nf(t.xrs, 2)} XRS and ${nf(t.twax)} TWAX`}.</p>` : `<p>${w ? 'The first wallet you connect becomes the treasury.' : 'No wallet has been chosen yet.'}</p>`}
  ${w ? `<div class="acts">${d.linked ? '<button class="btn btn-ghost" id="woff">Disconnect</button>' : '<button class="btn btn-gold" id="won">Connect wallet</button>'}</div>` : `<p>To connect it, open the Xeris Wallet app, tap <b>Browser</b>, and go to this address:</p><div class="linkbox">${esc(location.host)}/ops</div><div class="acts"><button class="btn btn-ghost" data-copy="${esc(location.origin)}/ops">Copy address</button></div>`}
  <p class="wbusy" id="wbusy" role="status"${walletBusy ? '' : ' hidden'}>${esc(walletBusy)}</p></section>`;
}
/* ---------------- the faucet wallet ----------------
   A separate wallet that only holds what the faucet gives away. Each payment is confirmed on its owner's phone. */
let fNote = '', fBad = {};
const fsay = (t) => { fNote = t; const e = $('#fnote'); if (e) { e.textContent = t; e.hidden = !t; } };
const coins = (v, d = 0) => (v == null ? null : nf(Number(v) / 1e9, d));
async function connectFaucet() {
  const w = findWallet(); if (!w) return;
  try {
    fsay('Approve the connection in your wallet.');
    const c = await w.connect(), address = String(c?.publicKey || w.publicKey || ''), ask = await api('fc-ask', { address });
    if (!w.signMessage) throw new Error('This wallet app can\'t sign messages, so it can\'t prove who owns it. Update the app and try again.');
    fsay('Now sign the message in your wallet. It isn\'t a payment.');
    const signature = b64(toBytes(await w.signMessage(new TextEncoder().encode(ask.message)))), done = () => { toast('Faucet wallet connected'); load('faucet'); };
    fsay('');
    if (!ask.needsCode) { await api('fc-prove', { signature }); return done(); }
    confirmCode({ title: 'Make this the faucet wallet?', text: `<code>${esc(address)}</code><br>Only this wallet will pay claims. Keep about a week of rewards in it, plus a little XRS for fees.`, button: 'Use this wallet' }, async (v) => { await api('fc-prove', { signature, code: v.code }); done(); });
  } catch (e) { fsay(''); toast(isNo(e) ? 'You rejected it in the wallet' : e.message || 'The wallet didn\'t answer', 'alert-circle'); }
}
// One payment, from the last checks to Xeris's answer. Returns 'paid', 'paying' if Xeris is slow, or 'no'.
async function payOne(id, prefix = '') {
  const w = findWallet(); if (!w) throw new Error('Open this page in the Xeris Wallet app to pay.');
  if (typeof w.signTransaction !== 'function') throw new Error('This wallet app can\'t sign a payment for the site to check. Update it and try again.');
  const { Transaction } = await loadWeb3(); if (!w.isConnected || !w.publicKey) await w.connect({ onlyIfTrusted: true }).catch(() => w.connect());
  const is = String(w.publicKey || ''), want = data?.wallet?.address; if (is && want && is !== want) throw new Error(`Your wallet app has a different wallet selected. Switch to the faucet wallet, ${short(want)}, and try again.`);
  fsay(`${prefix}Checking the balance on Xeris.`);
  const n = await api('fc-next', { id }); if (n.found) { toast('Xeris shows this was already paid, so it\'s marked as paid.'); return 'paid'; }
  fsay(`${prefix}Confirm in your wallet: ${coins(n.amount, 9)} TWAX to ${short(n.to)}.`);
  const tx = Transaction.from(Uint8Array.from(atob(n.tx), (c) => c.charCodeAt(0))); let raw = null, why = '', no = false;
  try { const got = await w.signTransaction(tx); raw = signedBytes(got, tx); if (!raw) why = 'It answered in a form we don\'t know: ' + shape(got); } catch (e) { no = isNo(e); why = no ? '' : String(e?.message || e || 'No reason given').slice(0, 160); }
  if (!raw) { await api('fc-no', { id, pay: n.pay, text: why }); if (no) { toast('You rejected it in the wallet. Nothing moved.'); return 'no'; } throw new Error(`Nothing was sent. The wallet said: ${why}`); }
  fsay(`${prefix}Signed. Sending it to Xeris.`);
  try { const c = await api('fc-send', { id, pay: n.pay, signed: b64(raw) }); if (!c.sent) throw Object.assign(new Error(/^This wallet/.test(c.said) ? c.said : `Xeris refused it: ${c.said}`), { final: true }); }
  catch (e) { if (e.final) throw e; if (await api('fc-no', { id, pay: n.pay, text: e.message }).then(() => true, () => false)) throw new Error(`Nothing was sent. ${e.message}`); } // taking it back only works if it was never sent
  fsay(`${prefix}Sent. Waiting for Xeris to confirm.`);
  for (let i = 0; i < 16; i++) { await wait(i < 5 ? 2000 : 4000); const c = await api('fc-check', { id }).catch(() => null); if (c && c.state !== 'paying') { if (c.state === 'paid') return 'paid'; throw new Error(c.said || 'It wasn\'t paid.'); } }
  return 'paying';
}
async function payClaims(ids) {
  if (paying) return; paying = true; let paid = 0, slow = 0; view.querySelectorAll('[data-fp],[data-fd],#fall,#fret,#fwf').forEach((b) => { b.disabled = true; });
  try {
    for (const [i, id] of ids.entries()) {
      delete fBad[id];
      try { const r = await payOne(id, ids.length > 1 ? `${i + 1} of ${ids.length}. ` : ''); if (r === 'no') break; if (r === 'paid') paid++; else slow++; }
      catch (e) { fBad[id] = e.message; if (ids.length === 1) toast(e.message, 'alert-circle'); if (![409].includes(e.status) || /paused|limit|Connect|enough TWAX|network fee|switched off/.test(e.message)) { if (ids.length > 1) toast(e.message, 'alert-circle'); break; } } // one wallet that no longer qualifies doesn't stop the rest
    }
  } finally { paying = false; fsay(''); }
  if (paid) toast(paid === 1 ? 'Paid. Confirmed on Xeris.' : `${paid} paid. Confirmed on Xeris.`); if (slow) toast('Xeris is slow. It\'s being checked, and nothing is sent twice.', 'alert-circle');
  if (user && page() === 'faucet') load('faucet');
}
function faucetWallet(d) {
  const w = findWallet(), t = d.wallet, on = d.linked && w;
  return `<section class="wal"><div class="wal-h"><h2>Faucet wallet</h2><span class="${on ? 's-approved' : 's-expired'}">${on ? 'Connected' : 'Not connected'}</span></div>
  ${t ? `<p><code>${esc(short(t.address))}</code> <button class="lk" type="button" data-copy="${esc(t.address)}" aria-label="Copy the faucet wallet address">Copy</button></p>${kv([['TWAX in it', coins(t.twax), 'big'], ['XRS for fees', coins(t.xrs, 3)], ['Promised to waiting claims', `${coins(d.owed)} TWAX`]])}` : `<p>${w ? 'Use a new wallet that isn\'t the treasury. Select it in the wallet app, then connect.' : 'No wallet has been chosen yet. Make a new one that isn\'t the treasury.'}</p>`}
  ${!can('solo') ? '' : w ? `<div class="acts">${on ? '<button class="btn btn-ghost" id="fwoff">Disconnect</button>' : '<button class="btn btn-gold" id="fwon">Connect faucet wallet</button>'}${t ? '<button class="btn btn-ghost" id="fwf">Use a different wallet</button>' : ''}</div>` : `<p>To pay claims, open the Xeris Wallet app, tap <b>Browser</b>, and go to this address:</p><div class="linkbox">${esc(location.host)}/ops</div><div class="acts"><button class="btn btn-ghost" data-copy="${esc(location.origin)}/ops#faucet">Copy address</button></div>`}</section>`;
}
const said = (p) => { const x = p.steps.findLast((s) => s.said); return x ? ` ${x.by || 'The wallet'} said: "${x.said}"` : ''; };
const isReal = (d) => d.real && d.linked && can('solo') && !!findWallet();
const DRAW = {
  overview(d) {
    const c = d.chain, top = d.blocks[0]?.slot || 0, prev = lastTop; lastTop = top;
    view.innerHTML = `<p class="muted">Xeris mainnet</p><h1 class="stw st-${esc(d.state.state)}">${d.state.state[0] + d.state.state.slice(1).toLowerCase()}</h1><p class="why">${esc(d.state.why)}</p><p class="when">Checked at ${clock(d.at)}. Updates every 10 seconds.</p>
    ${d.blocks.length ? `<div class="strip" role="img" aria-label="The last ${d.blocks.length} blocks, coloured by producer">${[...d.blocks].reverse().map((b) => `<i class="p${b.by}${b.tx ? ' tx' : ''}${prev && b.slot > prev ? ' new' : ''}"></i>`).join('')}</div>
    <div class="strip-k"><span><b class="p0"></b>Producer 1</span><span><b class="p1"></b>Producer 2</span><span><b class="p2"></b>Producer 3</span><span>Tall bars hold transactions</span></div>` : ''}
    <section class="os"><h2>${d.alerts.length ? 'Needs attention' : 'Alerts'}</h2><ul class="al">${d.alerts.map((a) => `<li class="${a.level}">${ic('alert-circle')}<div><b>${esc(a.title)}</b><p>${esc(a.text)} Since ${time(a.since)}.</p></div></li>`).join('') || `<li class="none">${ic('confirm-circle')}<div><b>Nothing to report</b><p>Every check passed.</p></div></li>`}</ul>
      ${kv([['Automatic checks', d.watch.lastTick ? ago(d.watch.lastTick) : 'Only while this page is open', 't'], ['Alerts to Telegram', d.watch.telegram ? 'On' : 'Not set up', 't']])}${can('team') && d.watch.telegram ? '<div class="acts"><button class="btn btn-ghost" id="tg">Send a test alert</button></div>' : ''}</section>
    <section class="os cols"><div><h2>Network</h2>${kv([['Block height', nf(c.height), 'big'], ['Last block', c.blockAgeSec == null ? null : `${nf(c.blockAgeSec)} s ago`], ['Time per block', c.blockTimeSec ? `${c.blockTimeSec.toFixed(1)} s` : null], ['Producers active', c.producers ? `${c.producers.active} of ${c.producers.total}` : null], ['Server response', c.rpc.ok ? `${nf(c.rpc.ms)} ms` : null], ['XRS staked', nf(c.stakedXrs)], ['Transactions so far', nf(c.totalTx)]])}</div>
    <div><h2>TWAX market</h2>${line(d.prices)}${kv(poolRows(d.pool))}</div></section>
    <section class="os"><h2>Latest TWAX trades</h2><div id="tr">${tradesHtml || '<p class="empty">Loading trades</p>'}</div></section>
    <section class="os"><h2>TWAX node server</h2>${d.node ? serverRows(d.node) : '<p class="empty">No server is connected yet. Processor, memory and disk appear here once one is.</p>'}<div class="acts"><a class="btn btn-ghost" href="#validator">See validator status</a></div></section>`;
    $('#tg')?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { await api('test-alert', {}); toast('Sent. Check Telegram.'); } catch (x) { toast(x.message, 'alert-circle'); } b.disabled = false; });
    if (Date.now() - tradesAt > 30000) loadTrades();
  },
  validator(d) {
    const word = { yes: 'Yes', no: 'No', unknown: 'Unknown', none: 'Not set up' };
    const ask = 'Hi, we run TWAX (lp_twax-0mjttf5aik) on Xeris mainnet and want to run a validator. Our server setup and monitoring are ready. Can you approve us and send these?\n1. Approval to join the mainnet producer list, the date, and what you need from us (public key, server IP)\n2. The node program: access to the source (github.com/ZZachWWins/xeriscointestnet isn\'t public) or a release, its version, and the SHA-256 checksums for xrs-node and wallet\n3. The full XRS_FEDERATED_PRODUCERS list with our entry in it\n4. How much XRS we must stake on mainnet\n5. The server you recommend: CPU, RAM, disk and bandwidth\n6. 1,010 testnet XRS, so we can run a testnet validator first\n7. What "52 GB" referred to: disk, RAM or something else';
    view.innerHTML = `<p class="muted">TWAX validator</p><h1>${esc(d.twax.headline)}</h1><p class="why">${d.twax.address ? `<code>${esc(d.twax.address)}</code>` : 'Xeris mainnet is limited to a fixed list of producers for now. TWAX needs to be added by Xeris.'}</p><p class="when">Checked at ${clock(d.at)}.</p>
    <ol class="lad">${d.twax.steps.map((s, i) => `<li class="${s.state}"><span class="pin">${s.state === 'yes' ? ic('confirm') : i + 1}</span><div><b>${esc(s.label)}</b><p>${esc(s.evidence)}</p></div><span class="v">${word[s.state]}</span></li>`).join('')}</ol>
    <section class="os cols"><div><h2>Who makes blocks now</h2>${d.roster ? `<div class="pr">${d.roster.map((v, i) => `<div><div class="a"><code>${esc(short(v.address))}</code><span class="n">${nf(v.stakeXrs)} XRS</span></div><div class="m"><i class="p${i % 3}" style="width:${Math.min(100, d.window ? (v.recent / d.window) * 100 : 0)}%"></i></div><small>${v.recent} of the last ${d.window} blocks. ${nf(v.blocks)} in total.</small></div>`).join('')}</div>` : '<p class="empty">The producer list can\'t be read right now.</p>'}<div class="acts">${out('/validators', 'See them on the Xeris explorer')}</div></div>
    <div><h2>Our node server</h2>${d.server ? serverRows(d.server) : `<p class="empty">${d.hasKey ? 'Waiting for the first report. It comes within 2 minutes of finishing the setup on the server.' : 'Not connected. When the server exists, make a key here and give it to the setup script. The key can only send health reports.'}</p>`}${can('team') ? `<div class="acts"><button class="btn btn-ghost" id="nk">${d.hasKey ? 'Make a new key' : 'Make a server key'}</button>${d.hasKey ? '<button class="btn btn-ghost" id="nx">Disconnect</button>' : ''}${d.fixed ? '' : `<button class="btn btn-ghost" id="va">${d.twax.address ? 'Change validator address' : 'Add validator address'}</button>`}</div>` : ''}</div></section><section class="os cols">
    <div><h2>Message for Xeris</h2><div class="say">${esc(ask)}</div><div class="acts"><button class="btn btn-gold" data-copy="${esc(ask)}">Copy message</button></div></div></section>`;
    $('#va')?.addEventListener('click', () => walletSheet('validator', d.twax.address, 'validator'));
    $('#nk')?.addEventListener('click', () => confirmCode({ title: d.hasKey ? 'Make a new key?' : 'Make a server key', text: d.hasKey ? 'The old key stops working straight away.' : 'The server uses it to send its health to this dashboard. It can\'t sign in or move anything.', button: 'Make key' }, async (v) => {
      const { key } = await api('node-key', v);
      sheet(`<div class="bx"><h2 id="dlg-t">Server key</h2><p>Shown once. The setup script asks for it on the server.</p><div class="linkbox">${esc(key)}</div><button class="btn btn-gold wide" data-copy="${esc(key)}">Copy key</button><button class="btn btn-ghost wide" data-close>Done</button></div>`); load('validator'); return 'keep';
    }));
    $('#nx')?.addEventListener('click', () => confirmCode({ title: 'Disconnect the server?', text: 'Its reports stop being accepted. The server itself keeps running.', button: 'Disconnect', red: true }, async (v) => { await api('node-off', v); toast('Disconnected'); load('validator'); }));
  },
  buybacks(d) {
    const p = d.policy, t = d.treasury;
    const rule = (f, v) => (v == null ? null : `${/XRS|TWAX/.test(f.unit) ? nf(v, 9) : esc(v)}${f.unit === '%' ? '%' : ' ' + f.unit}`);
    const diff = Object.keys(d.fields).filter((k) => String(p.rules[k]) !== String(d.preset[k]));
    const saveRules = async (rules, code, msg) => { await api('policy', { rules, code }); toast(msg); simResult = null; load('buybacks'); };
    const k = simState.kind, H = { buyback: ['Try a buyback', 'See what a buyback would cost and get, using the live pool.'], burn: ['Try a burn', 'See what destroying TWAX would do to the supply. A real burn can never be undone.'], give: ['Try a giveaway', 'See who would get TWAX and how much, using the live holder list.'] }[k];
    const real = isReal(d), open = d.proposals.find((x) => x.live && x.status === 'paying');
    if (real) H[0] = { buyback: 'Buy back TWAX', burn: 'Burn TWAX', give: 'Give away TWAX' }[k];
    if (real) H[1] = { buyback: 'Check the price, then confirm in your wallet.', burn: 'Check it, then confirm in your wallet. A burn can never be undone.', give: 'Check who gets TWAX, then confirm in your wallet.' }[k];
    const twax = field(k === 'burn' ? 'TWAX to burn' : 'TWAX to give away', 'amountTwax', { cls: 'n', value: simState.amountTwax, attrs: 'inputmode="decimal" autocomplete="off" placeholder="100,000"', after: '<span>TWAX</span>' });
    const F = {
      buyback: () => `${field('XRS to spend', 'amountXrs', { cls: 'n', value: simState.amountXrs, attrs: 'inputmode="decimal" autocomplete="off" placeholder="1,000"', after: '<span>XRS</span>' })}
      <div><span class="lab">Slippage you'd accept</span>${chips('slippagePct', ['0.5', '1', '2', '3'].map((x) => [x, `${x}%`]), simState.slippagePct)}<p class="help">If the price moves more than this, the buyback would be cancelled.</p></div>
      <div><span class="lab">Then do this with the TWAX</span>${chips('after', AFTER, simState.after)}</div>`,
      burn: () => `${real ? '<p class="note">The Xeris Wallet doesn\'t allow burning from websites yet, so it will refuse this. Nothing is lost if you try.</p>' : ''}${twax}`,
      give: () => `${twax}<div><span class="lab">How to split it</span>${chips('mode', { share: 'By how much they hold', equal: 'Same for everyone' }, simState.mode)}</div>
      ${field('Smallest holding that counts (optional)', 'minHold', { cls: 'n', optional: true, value: simState.minHold, attrs: 'inputmode="decimal" autocomplete="off" placeholder="0"', after: '<span>TWAX</span>', help: 'Leaves out wallets holding less than this.' })}`,
    }[k]();
    view.innerHTML = `<div class="seg" role="group" aria-label="What to practise">${Object.entries({ buyback: 'Buy back', burn: 'Burn', give: 'Give away' }).map(([v, t]) => `<button type="button" data-kind="${v}" aria-pressed="${k === v}">${t}</button>`).join('')}</div><h1>${H[0]}</h1><p class="why">${H[1]}</p>
    ${d.pause ? `<div class="only stop">${ic('x-lock')}<div><b>Everything is paused</b><p>By ${esc(d.pause.by)}, ${time(d.pause.at)}.${d.pause.why ? ` ${esc(d.pause.why)}` : ''}</p></div></div>` : ''}
    ${walletCard(d)}
    ${open ? `<div class="only live">${ic('x-coin')}<div><b>${{ buyback: 'Buyback', burn: 'Burn', give: 'Giveaway' }[open.kind]} in progress</b><p id="paynote" role="status">${esc(payNote || (open.steps.some((x) => x.state === 'asked') ? `A confirmation is still being checked on Xeris.${said(open)}` : `Ready for the next confirmation.${said(open)}`))}</p>${paying ? '' : `<div class="acts">${open.steps.some((x) => x.state === 'asked') ? '<button class="btn btn-gold" id="pchk">Check now</button>' : `${real ? '<button class="btn btn-gold" id="pgo">Continue</button>' : ''}<button class="btn btn-ghost" id="pstop">Stop</button>`}</div>`}</div></div>` : ''}
    ${real ? `<div class="only live">${ic('x-coin')}<div><b>Real payments are on</b><p>The gold buttons ask your wallet to pay for real. Nothing moves until you confirm in the wallet.</p></div></div>` : `<div class="only">${ic('security')}<div><b>Practice only</b><p>${d.real ? 'Connect the treasury wallet to do it for real.' : 'Nothing on this page can spend, burn or send anything, even with the wallet connected.'}</p></div></div>`}
    <section class="os cols"><form class="f" id="sim">${F}<button class="btn btn-gold wide" type="submit">${real ? 'Check it first' : 'Run simulation'}</button></form><div id="out">${simResult && !paying ? result(simResult) : '<p class="empty">Enter an amount to see the result and which rules pass.</p>'}</div></section>
    <section class="os"><h2>${can('solo') ? 'History' : 'Approvals'}</h2><div class="q">${d.proposals.map(proposal).join('') || '<p class="empty">Nothing here yet.</p>'}</div></section>
    <section class="os cols"><div><h2>Spending rules</h2>${kv(Object.entries(d.fields).map(([k, f]) => [esc(f.label), rule(f, p.rules[k])]))}<p class="when">${p.preset ? 'These are the preset rules. They\'re on for everyone until someone changes them.' : `${diff.length ? '' : 'Same as the preset rules. '}Version ${p.version}, saved by ${esc(p.by)}, ${time(p.at)}.`}</p>${can('policy') ? `<div class="acts">${diff.length ? '<button class="btn btn-gold" id="preset">Use preset rules</button>' : ''}<button class="btn btn-ghost" id="rules">Change rules</button></div>` : ''}</div>
      <div><h2>Treasury and pool</h2>${kv([['Treasury wallet', t.set ? `<code>${esc(short(t.address))}</code>` : 'Not set', t.set ? '' : 't'], ['Treasury XRS', t.set ? nf(t.xrs, 2) : null], ['Treasury TWAX', t.set ? nf(t.twax) : null], ...poolRows(d.pool)])}${can('team') && !d.fixed ? `<div class="acts"><button class="btn btn-ghost" id="tw">${t.set ? 'Change treasury wallet' : 'Add treasury wallet'}</button></div>` : ''}</div></section>
    <section class="os"><h2>Before real buybacks can start</h2><ul class="ck">${d.gate.map((g) => `<li class="${g.done ? 'pass' : 'unknown'}">${ic(g.done ? 'confirm-circle' : 'minus')}<div><b>${esc(g.label)}</b><p>${esc(g.note)}</p></div></li>`).join('')}</ul></section>
    ${can('pause') || can('resume') ? `<section class="os"><h2>Emergency pause</h2><p class="empty">${d.pause ? 'Nobody can propose or approve while this is on.' : 'Stops all proposals and approvals straight away.'}</p><div class="acts">${d.pause ? (can('resume') ? '<button class="btn btn-gold" id="resume">Resume</button>' : '') : can('pause') ? '<button class="btn btn-red" id="pause">Pause everything</button>' : ''}</div></section>` : ''}`;
    view.querySelectorAll('[data-kind]').forEach((x) => x.addEventListener('click', () => { simState.kind = x.dataset.kind; simResult = null; DRAW.buybacks(d); $(`[data-kind="${simState.kind}"]`).focus({ preventScroll: true }); }));
    const f = $('#sim');
    f.querySelectorAll('input').forEach((i) => i.addEventListener('input', () => { simState[i.name] = i.value; stale(); }));
    f.querySelectorAll('[data-set]').forEach((x) => x.addEventListener('click', () => { simState[x.dataset.set] = x.dataset.v; f.querySelectorAll(`[data-set="${x.dataset.set}"]`).forEach((y) => y.setAttribute('aria-pressed', y === x)); stale(); }));
    onForm(f, async () => { simResult = (await api('simulate', simState)).sim; simState.key = crypto.randomUUID(); $('#out').innerHTML = result(simResult); bindOut(); if (innerWidth < 900) $('#out').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); });
    bindOut();
    $('#won')?.addEventListener('click', (e) => { e.currentTarget.disabled = true; connectWallet().finally(() => { const b = $('#won'); if (b) b.disabled = false; }); });
    $('#woff')?.addEventListener('click', async () => { try { await api('wallet-off', {}); await findWallet()?.disconnect?.(); } catch (_) {} toast('Wallet disconnected'); load('buybacks'); });
    $('#pgo')?.addEventListener('click', () => { runPayment(open.id); load('buybacks'); });
    $('#pchk')?.addEventListener('click', async (e) => { e.currentTarget.disabled = true; paying = true; try { const more = await settle(open.id); paying = false; if (more && isReal(data)) return runPayment(open.id); } catch (x) { toast(x.message, 'alert-circle'); } paying = false; payNote = ''; load('buybacks'); });
    $('#pstop')?.addEventListener('click', async (e) => { e.currentTarget.disabled = true; try { await api('pay-stop', { id: open.id }); toast('Stopped'); } catch (x) { toast(x.message, 'alert-circle'); } load('buybacks'); });
    $('#tw')?.addEventListener('click', () => walletSheet('treasury', t.address, 'buybacks'));
    $('#preset')?.addEventListener('click', () => confirmCode({ title: 'Use the preset rules?', text: 'These lines change. You can change them back any time.', button: 'Use preset rules', extra: kv(diff.map((k) => [esc(d.fields[k].label), `${rule(d.fields[k], p.rules[k]) ?? 'Not set'} to ${rule(d.fields[k], d.preset[k])}`])) }, (v) => saveRules(d.preset, v.code, 'Preset rules are on')));
    $('#rules')?.addEventListener('click', () => confirmCode({ title: 'Spending rules', text: 'These are safety limits. Every change is logged.', button: 'Save rules', extra: Object.entries(d.fields).map(([k, x]) => field(esc(x.label), k, { cls: 'n', value: p.rules[k] ?? '', attrs: 'inputmode="decimal" autocomplete="off"', after: `<span>${x.unit}</span>` })).join('') }, ({ code, ...rules }) => saveRules(rules, code, 'Rules saved')));
    $('#pause')?.addEventListener('click', () => { sheet(`<form class="f"><h2 id="dlg-t">Pause everything?</h2><p>This takes effect straight away for everyone.</p>${field('Reason (optional)', 'why', { optional: true, attrs: 'maxlength="200"' })}<button class="btn btn-red wide" type="submit">Pause now</button><button class="btn btn-ghost wide" type="button" data-close>Go back</button></form>`); onForm($('form', dlg), async (v) => { await api('pause', v); dlg.close(); toast('Everything is paused', 'x-lock'); simResult = null; load('buybacks'); }); });
    $('#resume')?.addEventListener('click', () => confirmCode({ title: 'Resume?', text: 'Check that the reason for the pause is fixed.', button: 'Resume' }, async (v) => { await api('resume', v); toast('Resumed'); load('buybacks'); }));
    view.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
      const id = b.closest('article').dataset.id, dec = b.dataset.d, pr = d.proposals.find((x) => x.id === id);
      const done = async (v) => { await api('decide', { id, decision: dec, code: v?.code }); toast({ approve: 'Approved. Nothing moved.', reject: 'Rejected', cancel: 'Cancelled' }[dec]); load('buybacks'); };
      if (dec === 'approve' && !can('solo')) confirmCode({ title: 'Approve this simulation?', text: { buyback: () => `Spend ${nf(pr.sim.amountXrs, 4)} XRS for at least ${nf(pr.sim.minTwaxOut)} TWAX. The price is checked again now. No money moves.`, burn: () => `Burn ${nf(pr.sim.amountTwax, 2)} TWAX. This is practice, so nothing is destroyed.`, give: () => `Give ${nf(pr.sim.amountTwax, 2)} TWAX to ${nf(pr.sim.people)} holders. The holder list is read again now. Nothing is sent.` }[pr.kind || 'buyback'](), button: 'Approve' }, done);
      else { b.disabled = true; done().catch((e) => { toast(e.message, 'alert-circle'); b.disabled = false; }); }
    }));
  },
  faucet(d) {
    if (d.mode !== 'closed') fetch('/api/faucet?do=tick').catch(() => {}); // records holders and follows payments while this is open
    const P = d.mode === 'practice', N = d.waiting.length, pays = can('solo') && d.linked && d.real && !!findWallet() && !d.stopped, reload = () => load('faucet');
    const title = d.stopped ? 'Paused' : d.mode === 'closed' ? 'Not open yet' : { unset: 'Needs a wallet', empty: 'Empty', limit: 'Limit reached' }[d.reason] || 'Open';
    const why = d.stopped ? d.stopped.why || (d.stopped.own ? 'Nobody can claim or be paid until it\'s resumed.' : 'Everything is paused from the Treasury page.') : d.mode === 'closed' ? 'Holders are being recorded so their 7 days can start. Nobody can claim yet.' : { unset: 'Connect a separate wallet that only pays the faucet.', empty: 'Nobody can claim until you top up the faucet wallet.', limit: 'New claims start again at midnight UTC. You can still pay the ones below.' }[d.reason] || 'Holders can claim. Nothing is sent until you approve it here.';
    const rule = (k) => `${nf(d.rules[k])} ${d.rules[k] === '1' ? d.fields[k].unit.replace(/s$/, '') : d.fields[k].unit}`, who = (a) => `<code>${esc(short(a))}</code> <button class="lk" type="button" data-copy="${esc(a)}" aria-label="Copy this wallet's address">Copy</button>`;
    const row = (c) => { const wait_ = c.status === 'waiting', bad = fBad[c.n] || c.said;
      return `<article><div class="h"><b>${coins(c.amount)} TWAX</b><span class="s-${{ waiting: 'proposed', paying: 'paying', paid: 'paid', declined: 'rejected' }[c.status]}">${{ waiting: 'Waiting', paying: c.sending ? 'Checking Xeris' : 'In the wallet', paid: 'Paid', declined: 'Declined' }[c.status]}</span></div>
      <p>${who(c.wallet)}</p><p>Claim ${c.n}, ${time(c.at)}.${c.held ? ` Held ${coins(c.held.twax)} TWAX and ${coins(c.held.xrs, 2)} XRS.` : ''}</p>${c.still === false ? '<p class="fwarn">Doesn\'t hold enough TWAX any more.</p>' : ''}${c.status === 'paying' ? `<p>${esc(c.by)} started paying this ${ago(c.payAt)}. It\'s checked on Xeris, and nothing is sent twice.</p>` : ''}${bad && wait_ ? `<p class="fwarn">${esc(bad)}</p>` : ''}${c.status === 'declined' ? `<p class="note">${esc(c.why || 'No reason given.')}</p>` : ''}${c.sig ? `<p>${out('/tx/' + encodeURIComponent(c.sig), 'See it on Xeris')}</p>` : ''}
      ${wait_ && (pays || can('approve')) ? `<div class="acts">${pays ? `<button class="btn btn-gold" data-fp="${c.n}">Approve and pay</button>` : ''}${can('approve') ? `<button class="btn btn-ghost" data-fd="${c.n}">Decline</button>` : ''}</div>` : ''}</article>`; };
    const payable = d.waiting.filter((c) => c.status === 'waiting');
    view.innerHTML = `<p class="muted">TWAX faucet</p><h1>${title}</h1><p class="why">${esc(why)}</p><div class="acts"><a class="btn btn-ghost" href="/faucet" target="_blank" rel="noopener">Open the public page</a></div>
    ${P ? `<div class="only live">${ic('x-coin')}<div><b>Test site</b><p>7 days pass in 10 minutes here. ${d.real ? 'Payments are real, up to 1,000 TWAX each and 10,000 a day.' : 'Payments are switched off.'}</p></div></div>` : ''}
    ${d.outside.length ? `<div class="only stop">${ic('alert-circle')}<div><b>Payments made outside this dashboard</b><p>The faucet wallet sent these by itself. If it wasn't your team, someone else has that wallet: move what's left to safety now.</p>${d.outside.map((x) => `<p>${x.type === 'token_transfer' ? `${coins(x.amount)} TWAX` : esc(x.type || 'Something')}${x.to ? ` to <code>${esc(short(x.to))}</code>` : ''}, seen ${time(x.at)}. ${out('/tx/' + encodeURIComponent(x.sig), 'See it on Xeris')}</p>`).join('')}${can('solo') ? '<div class="acts"><button class="btn btn-ghost" id="fout">That was us</button></div>' : ''}</div></div>` : ''}
    <p class="fnote" id="fnote" role="status"${fNote ? '' : ' hidden'}>${esc(fNote)}</p>
    ${pays && N ? '' : faucetWallet(d)}
    <section class="os"><h2>${N ? `${N} waiting for approval` : 'Waiting for approval'}</h2>
      ${N && !pays && can('solo') && !d.stopped ? `<p class="empty fgap">${d.real ? 'Connect the faucet wallet to pay these.' : 'Payments are switched off, so these can only be declined.'}</p>` : ''}
      ${pays && payable.length > 1 ? `<div class="acts fgap"><button class="btn btn-gold" id="fall">Approve and pay all ${payable.length}</button></div><p class="when fgap">Your wallet asks once for each of them.</p>` : ''}
      <div class="q">${d.waiting.map(row).join('') || '<p class="empty">Nobody is waiting. New claims show up here.</p>'}</div></section>
    ${pays && N ? `<section class="os">${faucetWallet(d)}</section>` : ''}
    <section class="os cols"><div><h2>Today</h2>${kv([['Claimed', `${coins(d.today.claimed)} of ${coins(d.today.limit)} TWAX`], ['Paid', `${coins(d.today.paid)} TWAX`], ['Paid since the start', `${coins(d.paid.total)} TWAX`], ['Payments', nf(d.paid.count)]])}
      <h2 class="ftop">Holders</h2>${kv([['Hold enough TWAX', d.recording ? nf(d.recording.wallets) : 'Not read yet', d.recording ? '' : 't'], ['And for long enough', d.recording ? nf(d.recording.ready) : 'Not read yet', d.recording ? '' : 't'], ['Last read from Xeris', d.recording ? ago(d.recording.at) : 'Not read yet', 't']])}</div>
    <div><h2>Settings</h2>${kv(Object.keys(d.fields).map((k) => [esc(d.fields[k].label), rule(k)]))}<p class="when">${d.isPreset ? 'The starting settings are on.' : `Saved by ${esc(d.by)}.`} A claim keeps the amount it was made with.</p>${can('solo') ? '<div class="acts"><button class="btn btn-ghost" id="fru">Change settings</button></div>' : ''}</div></section>
    <section class="os"><h2>Finished claims</h2><div class="q">${d.done.map(row).join('') || '<p class="empty">None yet.</p>'}</div></section>
    ${can('solo') && d.wallet ? `<section class="os"><h2>Return to the treasury</h2><p class="empty">${d.returning ? 'A return is waiting for the wallet or being checked on Xeris.' : `Sends all the TWAX in the faucet wallet to the treasury${d.treasury ? '' : '. Add the treasury address on the Treasury page first'}.`}${d.lastReturn ? ` Last one: ${coins(d.lastReturn.amount)} TWAX, ${time(d.lastReturn.paidAt)}.` : ''}</p>${d.linked && d.real && d.treasury && findWallet() && d.returning?.status !== 'paying' ? '<div class="acts"><button class="btn btn-ghost" id="fret">Return what\'s left</button></div>' : d.returning ? '' : d.treasury ? '<p class="when">Connect the faucet wallet first.</p>' : ''}</section>` : ''}
    ${can('pause') || can('resume') ? `<section class="os"><h2>Pause</h2><p class="empty">${d.stopped ? 'No claims and no payouts while this is on.' : 'Stops new claims and payouts straight away. Holders keep their days.'}</p><div class="acts">${d.stopped ? (d.stopped.own && can('resume') ? '<button class="btn btn-gold" id="fgo">Resume</button>' : '') : can('pause') ? '<button class="btn btn-red" id="fst">Pause the faucet</button>' : ''}</div></section>` : ''}`;
    $('#fwon')?.addEventListener('click', connectFaucet);
    $('#fwoff')?.addEventListener('click', async () => { try { await api('fc-off', {}); await findWallet()?.disconnect?.(); } catch (_) {} toast('Wallet disconnected'); reload(); });
    $('#fwf')?.addEventListener('click', () => confirmCode({ title: 'Use a different wallet?', text: 'This removes the faucet wallet. Its TWAX stays in it, so return that to the treasury first. Then connect the new one.', button: 'Remove it', red: true }, async (v) => { await api('fc-forget', v); try { await findWallet()?.disconnect?.(); } catch (_) {} toast('Faucet wallet removed'); reload(); }));
    view.querySelectorAll('[data-fp]').forEach((b) => b.addEventListener('click', () => payClaims([Number(b.dataset.fp)])));
    $('#fall')?.addEventListener('click', () => payClaims(payable.map((c) => c.n)));
    view.querySelectorAll('[data-fd]').forEach((b) => b.addEventListener('click', () => { sheet(`<form class="f"><h2 id="dlg-t">Decline claim ${b.dataset.fd}?</h2><p>Nothing is sent. They can claim again after a day.</p>${field('Reason, shown to them (optional)', 'why', { optional: true, attrs: 'maxlength="160"' })}<button class="btn btn-red wide" type="submit">Decline</button><button class="btn btn-ghost wide" type="button" data-close>Go back</button></form>`); onForm($('form', dlg), async (v) => { await api('fc-decline', { id: Number(b.dataset.fd), ...v }); dlg.close(); toast('Declined'); reload(); }); }));
    $('#fru')?.addEventListener('click', () => confirmCode({ title: 'Faucet settings', button: 'Save settings', extra: Object.entries(d.fields).map(([k, x]) => field(esc(x.label), k, { cls: 'n', value: nf(d.rules[k]), attrs: 'inputmode="numeric" autocomplete="off"', after: `<span>${x.unit}</span>` })).join('') }, async ({ code, ...rules }) => { await api('fc-rules', { rules, code }); toast('Settings saved'); reload(); }));
    $('#fret')?.addEventListener('click', () => confirmCode({ title: 'Return what\'s left?', text: `All the TWAX in the faucet wallet goes to the treasury. Check that your wallet shows exactly this address:<br><code>${esc(d.treasury)}</code>${N ? '<br>' : ''}${N ? ` ${N === 1 ? '1 claim is' : `${N} claims are`} still waiting and can\'t be paid until you top it up again.` : ''}`, button: 'Continue in the wallet' }, async (v) => { const { id } = await api('fc-return', v); dlg.close(); payClaims([id]); }));
    $('#fout')?.addEventListener('click', async () => { try { await api('fc-outside', {}); } catch (e) { toast(e.message, 'alert-circle'); } reload(); });
    $('#fst')?.addEventListener('click', () => { sheet(`<form class="f"><h2 id="dlg-t">Pause the faucet?</h2><p>This takes effect straight away for everyone.</p>${field('Reason, shown to the public (optional)', 'why', { optional: true, attrs: 'maxlength="200"' })}<button class="btn btn-red wide" type="submit">Pause now</button><button class="btn btn-ghost wide" type="button" data-close>Go back</button></form>`); onForm($('form', dlg), async (v) => { await api('fc-stop', { on: true, ...v }); dlg.close(); toast('Faucet paused', 'x-lock'); reload(); }); });
    $('#fgo')?.addEventListener('click', () => confirmCode({ title: 'Resume the faucet?', text: 'Check that the reason for the pause is fixed.', button: 'Resume' }, async (v) => { await api('fc-stop', { on: false, ...v }); toast('Resumed'); reload(); }));
  },
  creators(d) {
    if (d.mode !== 'closed') fetch('/api/creators?do=tick').catch(() => {}); // moves votes forward while this is open
    const a = d.addresses, P = d.mode === 'practice', ad = (x) => (x ? `<code>${esc(short(x))}</code>` : 'Not set'), rule = (k, r) => `${nf(r[k], 6)}${d.fields[k].unit === '%' ? '%' : ' ' + (r[k] === '1' ? d.fields[k].unit.replace(/s$/, '') : d.fields[k].unit)}`;
    const word = { deposit: 'Waiting for deposit', pending: 'Opening', voting: 'Voting', approved: 'Approved', denied: 'Not approved', expired: 'Too few votes', void: 'Called off' };
    const list = d.projects, reload = () => load('creators'), code = (o, act, msg) => confirmCode(o, async (v) => { await api(act.do, { ...act, ...v, do: undefined }); toast(msg); reload(); });
    const gate = [['Voting address', !!a.ballot, 'An empty wallet that only receives votes. It can\'t vote itself.'], ['Fee wallet', !!a.dev, 'Where project fees go. Changing it takes two administrators.'], ['Approver wallet', !!a.approver, 'Confirms results so deposits can be released. Use someone who isn\'t on the team. Changing it takes two administrators.'], ['Treasury wallet', !!a.treasury, 'Set on the Treasury page. Takes charge of deposits.'], ['Rules agreed', !d.isPreset, d.isPreset ? 'The starting rules are on. Save them once you and the owner agree.' : `Version ${d.version}, saved by ${esc(d.by)}.`],
      ['Real deposits', d.switches.escrow, d.switches.escrow ? 'On.' : 'Off. The Xeris Wallet has to allow the task escrow first.'], ['Real payments', d.switches.pay, d.switches.pay ? 'On.' : 'Off.'], ['Real subnets', d.switches.native, d.switches.native ? 'On.' : 'Xeris doesn\'t have subnets yet.'], ['Independent security check', false, 'Someone who didn\'t build this has to test it before it opens for real.']];
    view.innerHTML = `<p class="muted">Creator economy</p><h1>${d.stopped ? 'Paused' : d.mode === 'closed' ? 'Not open yet' : P ? 'Practice' : d.open ? 'Open' : 'Closed'}</h1><p class="why">${d.stopped ? esc(d.stopped.why || 'The team paused everything here.') : d.why.length ? esc(d.why[0]) : P ? `Deposits are ${d.switches.escrow ? 'real here, up to 1 XRS' : 'pretend here'}. Votes ${d.switches.pay ? 'and payments are' : 'are'} real, but tiny.` : 'People can apply and vote.'}</p><div class="acts"><a class="btn btn-ghost" href="/creators" target="_blank" rel="noopener">Open the public page</a></div>
    ${d.waiting.map((x) => `<div class="only stop">${ic('alert-circle')}<div><b>New ${x.which === 'dev' ? 'fee' : 'approver'} wallet waiting</b><p>${esc(x.by)} asked for <code>${esc(x.address)}</code> on ${time(x.at)}.${x.by === user.id ? ' A different administrator has to confirm it.' : ' Check it with them another way, such as a call, before you confirm.'}</p>${can('solo') ? `<div class="acts">${x.by === user.id ? '' : `<button class="btn btn-gold" data-nok="${x.which}">Confirm it</button>`}<button class="btn btn-ghost" data-nno="${x.which}">Cancel it</button></div>` : ''}</div></div>`).join('')}
    <section class="os"><h2>Projects</h2><div class="q">${list.map((p) => `<article data-n="${p.n}"><div class="h"><b>${esc(p.name)}</b><span class="s-${{ approved: 'approved', voting: 'proposed', pending: 'proposed', deposit: 'expired' }[p.status] || 'expired'}">${word[p.status]}</span></div><p>${p.hidden ? 'Text is hidden from the public. ' : ''}${esc(p.summary)}</p><p>${p.result ? `Yes ${nf(Number(p.result.yes) / 1e9)}, No ${nf(Number(p.result.no) / 1e9)} TWAX, ${nf(p.result.voters)} wallet${p.result.voters === 1 ? '' : 's'}.` : p.votes ? `Ends ${time(p.votes.endsAt)}.` : `Applied ${time(p.at)}.`}${p.subnet && !p.subnet.active ? ' Payments are paused.' : ''}</p>${can('solo') ? `<div class="acts"><a class="btn btn-ghost" href="/creators#project-${p.n}" target="_blank" rel="noopener">Open</a>${P && p.status === 'voting' && p.votes.endsAt > Date.now() ? '<button class="btn btn-gold" data-c="end">End vote now</button>' : ''}${p.subnet ? `<button class="btn btn-ghost" data-c="active">${p.subnet.active ? 'Pause payments' : 'Resume payments'}</button>` : ''}${p.votes ? '<button class="btn btn-ghost" data-n-notes>Comments</button>' : ''}<button class="btn btn-ghost" data-c="hide">${p.hidden ? 'Show text' : 'Hide text'}</button></div>` : ''}</article>`).join('') || '<p class="empty">Nobody has applied yet.</p>'}</div></section>
    <section class="os cols"><div><h2>Wallets</h2>${kv([['Votes go to', ad(a.ballot)], ['Fees go to', ad(a.dev)], ['Approver', ad(a.approver)], ['Treasury', ad(a.treasury)]])}${can('team') ? `<div class="acts"><button class="btn btn-ghost" id="bal">${a.ballot ? 'Change' : 'Set'} voting address</button><button class="btn btn-ghost" data-w="approver">${a.approver ? 'Change' : 'Set'} approver</button><button class="btn btn-ghost" data-w="dev">${a.dev ? 'Change' : 'Set'} fee wallet</button></div>` : ''}</div>
    <div><h2>Rules for new applications</h2>${kv([...Object.entries(d.fields).map(([k, f]) => [esc(f.label), rule(k, d.rules)]), ['Abstain counts', d.rules.abstainCounts ? 'Yes' : 'No', 't'], ['Deposit after a yes', esc(d.disposition[d.rules.disposition]), 't']])}<p class="when">${P ? 'Small numbers, so you can test alone. ' : ''}Applications already open keep the rules they started with.</p>${can('policy') ? '<div class="acts"><button class="btn btn-ghost" id="crr">Change rules</button></div>' : ''}</div></section>
    <section class="os"><h2>Fees collected</h2>${kv([['Total', `${nf(Number(d.fees.total) / 1e9, 6)} XRS`, 'big'], ['Payments', nf(d.fees.count)], ['Average turnout', d.turnout.average == null ? 'No votes yet' : `${nf(d.turnout.average, 2)}%`, 't']])}</section>
    <section class="os"><h2>Before it can open for real</h2><ul class="ck">${gate.map(([t, ok, n]) => `<li class="${ok ? 'pass' : 'unknown'}">${ic(ok ? 'confirm-circle' : 'minus')}<div><b>${t}</b><p>${n}</p></div></li>`).join('')}</ul></section>
    ${can('pause') || can('resume') ? `<section class="os"><h2>Pause</h2><p class="empty">${d.stopped ? 'No applications or payments can start while this is on. Voting carries on.' : 'Stops new applications and payments. Voting carries on, and nobody can use this to take a deposit.'}</p><div class="acts">${d.stopped ? (can('resume') ? '<button class="btn btn-gold" id="crgo">Resume</button>' : '') : can('pause') ? '<button class="btn btn-red" id="crst">Pause creators</button>' : ''}</div></section>` : ''}`;
    const addr = (title, text) => ({ title, text, button: 'Save address', extra: field('Public address', 'address', { attrs: 'autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="60"' }) });
    $('#bal')?.addEventListener('click', () => code(addr('Voting address', 'Use an empty wallet that does nothing else. Every vote sends it a tiny amount of XRS. This wallet can never vote, so don\'t use one that holds your TWAX.'), { do: 'cr-address', which: 'ballot' }, 'Address saved'));
    view.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => { const which = b.dataset.w; confirmCode(addr(which === 'dev' ? 'Fee wallet' : 'Approver wallet', `${which === 'dev' ? 'Project fees go here.' : 'This person confirms results after a vote.'} ${d.admins > 1 || !P ? 'Another administrator has to confirm it before it changes.' : 'You\'re the only administrator on this test site, so it changes straight away.'}`), async (v) => { const r = await api('cr-dev', { ...v, which }); toast(r.state === 'waiting' ? 'Waiting for another administrator' : 'Address changed'); reload(); }); }));
    view.querySelectorAll('[data-nok]').forEach((b) => b.addEventListener('click', () => { const x = d.waiting.find((w) => w.which === b.dataset.nok); code({ title: `Confirm the ${x.which === 'dev' ? 'fee' : 'approver'} wallet?`, text: `<code>${esc(x.address)}</code>`, button: 'Confirm it' }, { do: 'cr-dev', which: x.which, act: 'confirm', address: x.address }, 'Address changed'); }));
    view.querySelectorAll('[data-nno]').forEach((b) => b.addEventListener('click', () => code({ title: 'Cancel the change?', button: 'Cancel the change', red: true }, { do: 'cr-dev', which: b.dataset.nno, act: 'cancel' }, 'Cancelled')));
    $('#crr')?.addEventListener('click', () => confirmCode({ title: 'Rules for new applications', button: 'Save rules', extra: Object.entries(d.fields).map(([k, x]) => field(esc(x.label), k, { cls: 'n', value: d.rules[k], attrs: 'inputmode="decimal" autocomplete="off"', after: `<span>${x.unit}</span>` })).join('') + `<div><label for="f-dis">Deposit after a yes</label><div class="in"><select id="f-dis" name="disposition">${Object.entries(d.disposition).map(([k, t]) => `<option value="${k}"${k === d.rules.disposition ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div></div><div><label for="f-abs">Abstain counts toward the share needed</label><div class="in"><select id="f-abs" name="abstainCounts"><option value="false">No</option><option value="true"${d.rules.abstainCounts ? ' selected' : ''}>Yes</option></select></div></div>` }, async ({ code: c, ...rules }) => { await api('cr-rules', { rules, code: c }); toast('Rules saved'); reload(); }));
    $('#crst')?.addEventListener('click', () => { sheet(`<form class="f"><h2 id="dlg-t">Pause creators?</h2><p>This takes effect straight away for everyone.</p>${field('Reason, shown to the public (optional)', 'why', { optional: true, attrs: 'maxlength="200"' })}<button class="btn btn-red wide" type="submit">Pause now</button><button class="btn btn-ghost wide" type="button" data-close>Go back</button></form>`); onForm($('form', dlg), async (v) => { await api('cr-stop', { on: true, ...v }); dlg.close(); toast('Paused', 'x-lock'); reload(); }); });
    $('#crgo')?.addEventListener('click', () => code({ title: 'Resume?', text: 'Check that the reason for the pause is fixed.', button: 'Resume' }, { do: 'cr-stop', on: false }, 'Resumed'));
    const comments = async (n) => {
      const r = await fetch(`/api/creators?do=project&n=${n}&t=${Date.now()}`).then((x) => x.json()); if (!r.ok) throw new Error(r.error || 'Can\'t load the comments.');
      sheet(`<div class="bx"><h2 id="dlg-t">Comments</h2><div class="q">${r.notes.map((c) => `<article><p class="note">${esc(c.text)}</p><p>${esc(short(c.wallet))}, ${time(c.at)}</p><div class="acts"><button class="btn btn-ghost" type="button" data-cw="${esc(c.wallet)}" data-on="${c.hidden ? '' : 1}">${c.hidden ? 'Show again' : 'Hide'}</button></div></article>`).join('') || '<p class="empty">No comments yet.</p>'}</div><button class="btn btn-ghost wide" type="button" data-close>Close</button></div>`);
      dlg.querySelectorAll('[data-cw]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { await api('cr-note', { n, wallet: b.dataset.cw, on: !!b.dataset.on }); await comments(n); } catch (e) { toast(e.message, 'alert-circle'); b.disabled = false; } }));
    };
    view.querySelectorAll('[data-n-notes]').forEach((b) => b.addEventListener('click', () => comments(Number(b.closest('article').dataset.n)).catch((e) => toast(e.message, 'alert-circle'))));
    view.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', async () => { const n = Number(b.closest('article').dataset.n), p = list.find((x) => x.n === n), w = b.dataset.c; b.disabled = true; try { await api('cr-' + w, { n, on: w === 'hide' ? !p.hidden : w === 'active' ? !p.subnet.active : undefined }); toast({ end: 'Ended. The result comes in about 5 minutes', hide: p.hidden ? 'Text is public again' : 'Text hidden', active: p.subnet?.active ? 'Payments paused' : 'Payments resumed' }[w]); reload(); } catch (e) { toast(e.message, 'alert-circle'); b.disabled = false; } }));
  },
  activity(d) {
    let items = d.items;
    const row = (i) => `<li><p>${esc(i.detail)}</p><small>${esc(i.who === 'system' ? 'Automatic' : i.who)}, ${time(i.at)}</small></li>`;
    view.innerHTML = `<h1>Activity</h1><p class="why">Every sign-in, change, decision and alert.</p>${items.length ? `<ol class="log">${items.map(row).join('')}</ol>` : '<p class="empty">Nothing has happened yet.</p>'}<div class="acts">${items.length === 100 ? '<button class="btn btn-ghost" id="more">Show older</button>' : ''}</div>`;
    $('#more')?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api('activity', undefined, `&from=${items.length}`); items = items.concat(r.items); $('.log').insertAdjacentHTML('beforeend', r.items.map(row).join('')); if (r.items.length < 100) b.remove(); } catch (x) { toast(x.message, 'alert-circle'); } b.disabled = false; });
  },
  team(d) {
    const roles = (cur) => `<div><label for="f-role">Role</label><div class="in"><select id="f-role" name="role">${d.roles.map((r) => `<option value="${r.id}"${r.id === cur ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div></div>`;
    view.innerHTML = `<h1>Team</h1><p class="why">Administrators act alone. Operators need an administrator or finance approver to approve.</p>
    <div class="tm">${d.users.map((u) => `<div><div><b>${esc(u.id)}${u.id === user.id ? ' (you)' : ''}</b><small>${esc(u.roleName)}. ${u.lastSeen ? `Signed in ${ago(u.lastSeen)}.` : `Joined ${ago(u.createdAt)}.`}</small></div>${u.id === user.id ? '' : `<button class="lk" data-u="${esc(u.id)}">Change</button>`}</div>`).join('')}
    ${d.invites.map((i) => `<div><div><b>Open invite</b><small>${esc(i.roleName)}. Ends ${time(i.exp)}.</small></div><button class="lk" data-x="${esc(i.id)}">Cancel</button></div>`).join('')}</div>
    <div class="acts"><button class="btn btn-gold" id="inv">Invite someone</button></div>
    <section class="os"><h2>What each role can do</h2>${kv([['Viewer', 'See the dashboard', 't'], ['Operator', 'Propose, pause', 't'], ['Finance approver', 'Approve, set rules, resume', 't'], ['Administrator', 'All of it, plus the team', 't']])}</section>`;
    $('#inv').addEventListener('click', () => confirmCode({ title: 'Invite someone', button: 'Make invite link', extra: roles('viewer') }, async (v) => {
      const { token } = await api('invite', v); const link = `${location.origin}/ops#invite=${token}`;
      sheet(`<div class="bx"><h2 id="dlg-t">Send them this link</h2><p>It works once and ends in 48 hours. Send it privately: whoever opens it first gets the account.</p><div class="linkbox">${esc(link)}</div><button class="btn btn-gold wide" data-copy="${esc(link)}">Copy link</button><button class="btn btn-ghost wide" data-close>Done</button></div>`);
      load('team'); return 'keep';
    }));
    view.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { await api('uninvite', { id: b.dataset.x }); toast('Invite cancelled'); load('team'); } catch (e) { toast(e.message, 'alert-circle'); b.disabled = false; } }));
    view.querySelectorAll('[data-u]').forEach((b) => b.addEventListener('click', () => {
      const u = d.users.find((x) => x.id === b.dataset.u);
      confirmCode({ title: esc(u.id), text: 'Changing the role signs them out everywhere.', button: 'Save role', extra: roles(u.role) }, async (v) => { await api('role', { id: u.id, ...v }); toast('Role changed'); load('team'); });
      const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'btn btn-red wide'; rm.textContent = 'Remove from team'; $('form', dlg).append(rm);
      rm.addEventListener('click', () => confirmCode({ title: `Remove ${esc(u.id)}?`, text: 'They lose access straight away. You can invite them again later.', button: 'Remove', red: true }, async (v) => { await api('remove', { id: u.id, ...v }); toast('Removed'); load('team'); }));
    }));
  },
};
function stale() { if (simResult) { simResult = null; $('#out').innerHTML = '<p class="empty">Something changed. Run the simulation again.</p>'; } }
const checksHtml = (s) => `<h2 style="margin:26px 0 4px">${{ clear: 'Every rule passes', incomplete: 'Some checks can\'t be done yet', blocked: 'A rule blocks this' }[s.verdict]}</h2><ul class="ck">${s.checks.map((c) => `<li class="${c.state}">${ic({ pass: 'confirm-circle', fail: 'close', unknown: 'question-circle' }[c.state])}<div><b>${esc(c.label)}</b><p>${esc(c.detail)}</p></div></li>`).join('')}</ul>
  ${can('propose') && s.verdict !== 'blocked' ? `<div class="acts"><button class="btn btn-gold wide" id="send">${can('solo') ? { buyback: 'Buy back now', burn: 'Burn now', give: 'Give away now' }[s.kind || 'buyback'] : 'Send for approval'}</button></div>` : ''}`;
function result(s) {
  if (s.kind === 'burn') return `<div class="get"><p class="muted">TWAX left after the burn</p><div class="o">${nf(s.supplyAfter)}</div><p>${sig(s.supplyPct, 3)}% of all TWAX would be gone for good</p></div>
  ${kv([['Burned', `${nf(s.amountTwax, 2)} TWAX`], ['TWAX today', nf(s.supplyBefore)], ['Network fee', `${s.networkFeeXrs} XRS`]])}<p class="when">Burning makes TWAX scarcer. It doesn't promise a higher price.</p>${checksHtml(s)}`;
  if (s.kind === 'give') return `<div class="get"><p class="muted">${s.people === 1 ? 'Holder' : 'Holders'} who'd get TWAX</p><div class="o">${nf(s.people)}</div><p>${s.mode === 'equal' ? `${nf(s.biggest, 2)} TWAX each` : `From ${sig(s.smallest, 3)} to ${nf(s.biggest)} TWAX each`}</p></div>
  ${kv([['Sent in total', `${nf(s.sentTwax)} TWAX`], ['Wallets left out', nf(s.skipped)], ['Going to the top 5', `${s.top5Pct}%`], ['Times to confirm in the wallet', nf(s.transactions)], ['Network fees', `${s.networkFeeXrs} XRS`]])}
  <p class="lab" style="margin:22px 0 0">Who gets the most</p>${kv(s.sample.map((h) => [`<code>${esc(short(h.address))}</code>`, `${Number(h.amount) < 1 ? sig(h.amount, 3) : nf(h.amount)} TWAX`]))}
  <p class="when">The treasury and the wallet that launched TWAX are left out. ${s.top5Pct > 40 ? 'Splitting by holdings sends most of it to a few big wallets.' : ''}</p>${checksHtml(s)}`;
  return `<div class="get"><p class="muted">You'd get about</p><div class="o">${nf(s.twaxOut)}</div><p>TWAX, and never less than ${nf(s.minTwaxOut)}</p></div>
  ${kv([['Total cost', `${nf(s.totalXrs, 4)} XRS`], ['In dollars', s.usd == null ? null : `$${nf(s.usd, 2)}`], ['Pool fee', `${nf(s.poolFeeXrs, 4)} XRS`], ['Network fee', `${s.networkFeeXrs} XRS`], ['Price you\'d pay', `${sig(s.effectivePriceXrs)} XRS`], ['Price impact', `${s.impactPct.toFixed(2)}%`], ['Price would rise', `${s.priceMovePct.toFixed(2)}%`], ['Share of all TWAX', `${sig(s.supplyPct, 2)}%`]])}
  <p class="when">Quote from ${clock(s.quotedAt)}. Prices move, so run it again before deciding.</p>
  ${s.after && s.after !== 'later' ? `<p class="when">Afterwards: ${AFTER[s.after].toLowerCase()}.</p>` : ''}${checksHtml(s)}`;
}
function bindOut() {
  $('#send')?.addEventListener('click', async (e) => {
    if (can('solo')) { // administrators: one tap and it's recorded
      const b = e.currentTarget; b.disabled = true;
      if (isReal(data)) { try { const { id } = await api('pay-start', simState); simResult = null; const go = runPayment(id); await load('buybacks'); scrollTo({ top: 0 }); await go; } catch (x) { toast(x.message, 'alert-circle'); b.disabled = false; } return; }
      try { await api('propose', simState); simResult = null; toast('Done. Practice only, nothing moved.'); load('buybacks'); } catch (x) { toast(x.message, 'alert-circle'); b.disabled = false; }
      return;
    }
    sheet(`<form class="f"><h2 id="dlg-t">Send for approval</h2><p>Someone else has to approve it within 24 hours. It's still practice.</p>${field('Note (optional)', 'note', { optional: true, attrs: 'maxlength="280"' })}<button class="btn btn-gold wide" type="submit">Send</button><button class="btn btn-ghost wide" type="button" data-close>Go back</button></form>`);
    onForm($('form', dlg), async (v) => { await api('propose', { ...simState, ...v }); dlg.close(); simResult = null; toast('Sent for approval'); load('buybacks'); });
  });
}
function proposal(p) {
  const s = p.sim, word = { proposed: 'Waiting', approved: p.decidedBy === p.by ? 'Done' : 'Approved', rejected: 'Rejected', cancelled: 'Cancelled', expired: 'Expired', paying: 'In progress', paid: 'Confirmed', failed: 'Failed', stopped: 'Ended early' }[p.status];
  const mine = p.by === user.id;
  return `<article data-id="${esc(p.id)}"><div class="h"><b>${{ buyback: () => `Buy back with ${nf(s.amountXrs, 4)} XRS`, burn: () => `Burn ${nf(s.amountTwax, 2)} TWAX`, give: () => `Give away ${nf(s.amountTwax, 2)} TWAX` }[p.kind || 'buyback']()}</b><span class="s-${p.status}">${word}</span></div><p>${{ buyback: () => `About ${nf(s.twaxOut)} TWAX, ${s.impactPct.toFixed(2)}% price impact.${s.after && s.after !== 'later' ? ` Then: ${AFTER[s.after].toLowerCase()}.` : ''}`, burn: () => `Leaves ${nf(s.supplyAfter)} TWAX.`, give: () => `${s.people === 1 ? '1 holder' : `${nf(s.people)} holders`}, ${s.mode === 'equal' ? 'the same each' : 'by how much they hold'}.` }[p.kind || 'buyback']()} ${p.live ? `<b>Real payment.</b>${p.kind === 'give' && p.status !== 'paid' ? ` ${nf(p.steps.reduce((n, x) => n + (x.good?.length || 0), 0))} of ${nf(s.people)} paid.` : ''}` : 'Practice, nothing moved.'}</p>${p.live && p.kind !== 'give' && p.status === 'failed' ? `<p>${p.steps.some((x) => x.good?.length) ? 'The swap failed after the XRS was wrapped. It\'s still in the wallet, and the next buyback uses it first.' : 'Nothing moved except the network fee.'}</p>` : ''}${p.unsure ? '<p>One confirmation couldn\'t be checked, so it may have gone through. Look at the wallet on the Xeris explorer before you pay again.</p>' : p.live && p.kind === 'buyback' && ['stopped', 'cancelled'].includes(p.status) && p.steps.some((x) => x.sig && x.good?.length) ? '<p>The XRS was wrapped but not swapped. It\'s still in the wallet, and the next buyback uses it first.</p>' : ''}${p.live && p.status !== 'paid' && said(p) ? `<p class="note">${esc(said(p).trim())}</p>` : ''}${p.live ? `<p class="txl">${p.steps.filter((x) => x.sig && x.state !== 'asked').map((x, i, l) => out(`/tx/${encodeURIComponent(x.sig)}`, l.length > 1 ? `Transaction ${i + 1}` : 'See it on Xeris')).join(' ')}</p>` : ''}${p.note ? `<p class="note">${esc(p.note)}</p>` : ''}<p>From ${esc(p.by)}, ${time(p.at)}.${p.decidedBy && p.decidedBy !== p.by ? ` ${word} by ${esc(p.decidedBy)}.` : ''}</p>
  ${p.status === 'proposed' ? `<div class="acts">${can('approve') && (!mine || can('solo')) ? '<button class="btn btn-gold" data-d="approve">Approve</button>' : ''}${mine ? '<button class="btn btn-ghost" data-d="cancel">Cancel</button>' : can('approve') ? '<button class="btn btn-ghost" data-d="reject">Reject</button>' : ''}</div>${mine && !can('solo') ? '<p>Someone else has to approve this.</p>' : ''}` : ''}</article>`;
}

/* ---------------- start ---------------- */
async function start() {
  try {
    const s = await api('session'); test = s.env !== 'production';
    if (!s.ready) return notReady(s.missing);
    if (s.needsSetup) return setup(s.setupCode);
    if (s.user) { user = s.user; return enter(); }
    const inv = location.hash.match(/^#invite=([\w-]{20,64})$/);
    if (inv) return invited(inv[1]);
    signIn();
  } catch (e) { gate(`<h1>Can't open the dashboard</h1><p class="why">${esc(e.message)}</p><div class="acts"><button class="btn btn-gold" id="retry">Try again</button></div>`); $('#retry').addEventListener('click', start); }
}
start();
