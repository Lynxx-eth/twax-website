// The Faucet page. While it's closed, this only explains the rules and does plain arithmetic on what
// someone types. Once it's open, a wallet signs a free message, the server reads its balance from Xeris,
// and a claim joins the team's list. Nothing on this page can take anything from a wallet.
import { mountScene, pinHero, toast, icon } from '../site.js';
import { findWallet, isNo, toBytes, b64 } from '../wallet.js';
mountScene('#stage', () => import('../scenes/faucet.js')).then((api) => api && pinHero(api, '+=40%'));

const $ = (s) => document.querySelector(s), esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const nf = (v, d = 2) => Number(v).toLocaleString('en-US', { maximumFractionDigits: d }), up = (v) => nf(Math.ceil(Number(BigInt(v)) / 1e7) / 100), coins = (v) => nf(Math.floor(Number(BigInt(v)) / 1e7) / 100);
const short = (a) => `${a.slice(0, 5)}…${a.slice(-4)}`;
const out = $('#fout'), askBox = $('#fask');

/* ---------------- closed: a calculator ---------------- */
const form = $('#fform'), NEED = { twax: 500000, xrs: 10 }, start = out.innerHTML;
// "500,000" and "500000.5" are fine. "0,5" isn't, because it could mean two different things.
const read = (s) => { const t = s.replace(/\s/g, ''); return t === '' ? null : /^(\d+|\d{1,3}(,\d{3})+)(\.\d*)?$/.test(t) ? Number(t.replace(/,/g, '')) : NaN; };
function show(cls, title, rows, note = '') {
  out.className = `fout ${cls}`; out.innerHTML = `<h3>${esc(title)}</h3><ul>${rows.map(([a, b]) => `<li><b>${esc(a)}</b><span>${esc(b)}</span></li>`).join('')}</ul>${note ? `<p>${esc(note)}</p>` : ''}`;
}
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('input', () => {
  const t = read(form.twax.value), x = read(form.xrs.value);
  if (t === null && x === null) { out.className = 'fout'; out.innerHTML = start; return; }
  if (Number.isNaN(t) || Number.isNaN(x)) return show('', 'Check the number', [['Use digits only', 'Like 500,000 or 12.5']]);
  const row = (v, need, name, extra) => (v === null ? [`${nf(need)} ${name} needed`, 'Type how much you hold'] : v >= need ? [`${name}: enough`, extra] : [`${nf(Math.ceil((need - v) * 100) / 100)} more ${name}`, `You need ${nf(need)} in total`]);
  const all = t !== null && x !== null && t >= NEED.twax && x >= NEED.xrs, some = (t !== null && t < NEED.twax) || (x !== null && x < NEED.xrs);
  show(all ? 'yes' : '', all ? 'You hold enough' : some ? 'Not enough yet' : 'So far, so good', [row(t, NEED.twax, 'TWAX', 'You also need to have held it for 7 days'), row(x, NEED.xrs, 'XRS', 'It has to be native XRS on Xeris')], all ? 'The real check happens on Xeris when the faucet opens.' : '');
});

/* ---------------- open: talking to the server ---------------- */
let O = null, S = null, token = null, busy = '', bad = '', working = false, timer = null;
const KEY = 'twax-faucet', keep = (t) => { token = t; try { if (t) sessionStorage.setItem(KEY, t); else sessionStorage.removeItem(KEY); } catch (_) {} };
try { token = sessionStorage.getItem(KEY); } catch (_) {}
async function api(act, body) {
  let r, j;
  try { r = await fetch(`/api/faucet?do=${act}`, body === undefined ? { signal: AbortSignal.timeout(15000), headers: { accept: 'application/json' } } : { method: 'POST', signal: AbortSignal.timeout(25000), headers: { 'content-type': 'application/json', 'x-twax': '1' }, body: JSON.stringify(body) }); j = await r.json(); } catch (_) { throw Object.assign(new Error('Can\'t reach the site. Check your connection and try again.'), { status: 0 }); }
  if (!r.ok || !j.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status });
  return j;
}
// "3 days", "5 hours", "9 minutes", always rounded up so nobody comes back too early
const span = (ms) => { const m = Math.max(1, Math.ceil(ms / 6e4)), h = Math.ceil(m / 60), d = Math.ceil(h / 24), s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`; return m < 90 ? s(m, 'minute') : h < 48 ? s(h, 'hour') : s(d, 'day'); };
const when = (t) => new Date(t).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const days = (n) => `${n} day${String(n) === '1' ? '' : 's'}`;

/* ---------------- open: what's on screen ---------------- */
const line = (ok, a, b) => `<li class="row ${ok ? 'yes' : 'no'}">${icon(ok ? 'confirm-circle' : 'alert-circle')}<div><b>${a}</b><span>${b}</span></div></li>`;
const card = (cls, title, body) => { const html = `<h3>${title}</h3>${body}`; if (out.dataset.html === cls + html) return; out.dataset.html = cls + html; out.className = `fout ${cls}`; out.innerHTML = html; };
const seen = (sig, t) => `<a class="fl" href="https://explorer.xerisweb.com/tx/${encodeURIComponent(sig)}?network=mainnet" target="_blank" rel="noopener noreferrer">${t}</a>`;
function drawCard() {
  const r = O.rules;
  if (!S) return card('', 'What you need', `<ul><li><b>${nf(r.holdTwax)} TWAX</b><span>held for at least ${days(r.holdDays)}</span></li><li><b>${nf(r.holdXrs)} XRS</b><span>native XRS on Xeris</span></li></ul>`);
  const s = S.standing, c = S.claim, amount = `${nf(r.claimTwax)} TWAX`;
  const checks = `<ul>${line(s.moreTwax === '0', s.moreTwax === '0' ? `${coins(s.twax)} TWAX` : `You need ${up(s.moreTwax)} more TWAX`, s.moreTwax === '0' ? 'Enough' : `You hold ${coins(s.twax)} of ${nf(r.holdTwax)}`)}${line(s.readyAt !== null && s.readyAt <= Date.now(), s.readyAt === null ? `Hold it for ${days(r.holdDays)}` : s.readyAt <= Date.now() ? `Held for ${days(r.holdDays)}` : `${span(s.readyAt - Date.now())} more to go`, s.readyAt === null ? 'This starts once you hold enough' : s.readyAt <= Date.now() ? 'Long enough' : 'Keep at least that much until then')}${line(s.moreXrs === '0', s.moreXrs === '0' ? `${coins(s.xrs)} XRS` : `You need ${up(s.moreXrs)} more XRS`, s.moreXrs === '0' ? 'Enough' : `You hold ${coins(s.xrs)} of ${nf(r.holdXrs)}`)}</ul>`;
  if (s.blocked) return card('', 'This wallet can\'t claim', `<p>${esc(s.blocked)}</p>`);
  if (c?.status === 'waiting') return card('wait', 'Waiting for approval', `<ul><li><b>${coins(c.amount)} TWAX</b><span>Claimed ${esc(when(c.at))}</span></li></ul><p>The team checks every claim and sends it from the faucet wallet. Keep at least ${nf(r.holdTwax)} TWAX and ${nf(r.holdXrs)} XRS until it arrives, because your balance is checked again first.</p>`);
  if (c?.status === 'sending') return card('wait', 'Sending', `<ul><li><b>${coins(c.amount)} TWAX</b><span>On its way. Waiting for Xeris to confirm it.</span></li></ul>`);
  if (S.nextAt) return card(c?.status === 'paid' ? 'yes' : '', c?.status === 'paid' ? 'Paid' : 'Not approved this time', `<ul>${c?.status === 'paid' ? `<li><b>${coins(c.amount)} TWAX</b><span>Sent ${esc(when(c.paidAt))}</span></li>` : c ? `<li><b>The team declined this claim</b><span>${esc(c.why || 'No reason was given.')}</span></li>` : ''}<li><b>${c?.status === 'paid' ? 'Next claim' : 'You can claim again'} in ${span(S.nextAt - Date.now())}</b><span>${esc(when(S.nextAt))}</span></li></ul>${c?.sig ? seen(c.sig, 'See the payment on Xeris') : ''}`);
  if (s.ok) return card('yes', 'Approved to claim', `${checks}${S.can ? `<button class="btn" data-act="claim"${working ? ' disabled' : ''}>Claim ${amount}</button>` : `<p>${esc(S.why || '')}</p>`}`);
  card('', s.moreTwax !== '0' || s.moreXrs !== '0' ? 'Not enough yet' : 'Almost there', checks);
}
function drawAsk() {
  const w = findWallet(), msg = `<p class="fbusy" role="status"${busy ? '' : ' hidden'}>${esc(busy)}</p><p class="ferr" role="alert"${bad ? '' : ' hidden'}>${esc(bad)}</p>`;
  const html = token && S ? `<h2 class="h-sec">Your wallet</h2><div class="fme"><code>${esc(short(S.address))}</code><button type="button" data-act="again">Check again</button><button type="button" data-act="off">Disconnect</button></div><p class="lead">Your balance is read straight from Xeris.</p>${msg}`
    : `<h2 class="h-sec">Claim your TWAX</h2><p class="lead">Connect your Xeris wallet and sign a free message. It isn't a payment, and it can't move anything.</p>${w ? `<div><button class="btn btn-gold" type="button" data-act="connect"${working ? ' disabled' : ''}>Connect wallet</button></div>` : `<div class="fbox"><p>Open this page in the <b>Xeris Wallet</b> app. Tap <b>Browser</b> and go to:</p><code>${esc(location.host)}/faucet</code><button class="btn btn-ghost" type="button" data-act="copy">Copy address</button></div>`}${msg}`;
  if (askBox.dataset.html !== html) { askBox.dataset.html = html; askBox.innerHTML = html; }
}
function drawPage() {
  const r = O.rules, P = O.mode === 'practice', head = O.reason === 'paused' ? 'Paused' : O.reason === 'empty' ? 'Empty' : O.reason === 'limit' ? 'Done for today' : O.reason ? 'Not ready yet' : P ? 'Test site' : 'Open';
  $('#fstat').className = `fstat ${O.reason === 'paused' ? 'bad' : O.open ? 'on' : ''}`;
  $('#fstat .wrap').innerHTML = `<b>${head}</b><p>${O.reason ? esc(O.reason === 'paused' && O.stopped?.why ? `The team paused the faucet. ${O.stopped.why.replace(/[^.!?]$/, '$&.')}` : O.why) : `${coins(O.today.left)} TWAX left to claim today.${O.waiting ? ` ${O.waiting === 1 ? '1 claim is' : `${nf(O.waiting)} claims are`} waiting for approval.` : ''}`}${P ? ' On this test site, 7 days pass in 10 minutes. Payouts are real.' : ''}</p>`;
  document.querySelectorAll('[data-r]').forEach((e) => { e.textContent = nf(r[e.dataset.r]); }); $('#fcta').textContent = 'Check my wallet';
  $('#frnote').textContent = 'The same for every wallet. Limits start again at midnight UTC.';
  $('#frules').innerHTML = [['Each claim', `${nf(r.claimTwax)} TWAX`], ['How often', `Every ${days(r.everyDays)} per wallet`], ['TWAX to hold', `${nf(r.holdTwax)} for ${days(r.holdDays)}`], ['XRS to hold', `${nf(r.holdXrs)} or more`], ['Daily limit for everyone', `${nf(r.dailyTwax)} TWAX`]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  $('#latest').hidden = !O.latest.length; $('#flast').innerHTML = O.latest.map((p) => `<li><b>${coins(p.amount)} TWAX</b><code>${esc(short(p.wallet))}</code>${seen(p.sig, esc(new Date(p.at).toLocaleDateString([], { day: 'numeric', month: 'short' })) + ', on Xeris')}</li>`).join('');
}
const draw = () => { drawPage(); drawAsk(); drawCard(); };

/* ---------------- open: what people do ---------------- */
const say = (t) => { busy = t; drawAsk(); };
const answer = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('The wallet didn\'t answer. Try again.')), 120000))]);
async function check() { try { S = await api('status', { token }); } catch (e) { if (e.status === 401) { keep(null); S = null; } else throw e; } }
async function run(fn) {
  if (working) return; working = true; bad = ''; draw(); document.querySelectorAll('[data-act]').forEach((b) => { b.disabled = true; });
  try { await fn(); } catch (e) { bad = isNo(e) ? 'You rejected it in the wallet. Nothing happened.' : e.message || 'Something went wrong.'; } finally { working = false; busy = ''; askBox.dataset.html = out.dataset.html = ''; draw(); if (bad) askBox.querySelector('.ferr').scrollIntoView({ block: 'nearest' }); plan(); }
}
const ACT = {
  async connect() {
    const w = findWallet(); if (!w) return drawAsk();
    say('Approve the connection in your wallet.'); const c = await answer(w.connect()), address = String(c?.publicKey || w.publicKey || '');
    if (!w.signMessage) throw new Error('This wallet app can\'t sign messages. Update it and try again.');
    const a = await api('ask', { address }); say('Now sign the message in your wallet. It isn\'t a payment.');
    const signature = b64(toBytes(await answer(w.signMessage(new TextEncoder().encode(a.message))))); say('Reading your balance from Xeris.');
    keep((await api('prove', { ask: a.ask, signature })).token); await check();
  },
  async claim() { say('Checking your balance on Xeris once more.'); try { await api('claim', { token }); toast('Claimed. The team has to approve it now.'); } finally { await check().catch(() => {}); O = await api('overview').catch(() => O); } },
  again: async () => { say('Reading your balance from Xeris.'); await check(); },
  async off() { keep(null); S = null; try { await findWallet()?.disconnect?.(); } catch (_) {} },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.dataset.act === 'copy') return navigator.clipboard.writeText(`https://${location.host}/faucet`).then(() => toast('Copied'), () => toast('Press and hold the address to copy it', 'alert-circle'));
  run(ACT[b.dataset.act]);
});
// keeps up while a claim is on its way, without anyone having to refresh
function plan() {
  clearTimeout(timer); const c = S?.claim?.status, ms = c === 'sending' ? 6000 : c === 'waiting' ? 20000 : 60000;
  timer = setTimeout(async () => { if (!document.hidden && !working) { try { fetch('/api/faucet?do=tick').catch(() => {}); O = await api('overview'); if (token) await check(); if (!working) draw(); } catch (_) {} } plan(); }, ms);
}
(async () => {
  try { O = await api('overview'); } catch (_) { return; } // the explanation above stays as it is
  if (O.mode === 'closed') return; fetch('/api/faucet?do=tick').catch(() => {});
  if (token) await check().catch((e) => { bad = e.message; }); draw(); plan(); setTimeout(() => { if (!working) drawAsk(); }, 1500); // some wallets add themselves a moment late
})();
