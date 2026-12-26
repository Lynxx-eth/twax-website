// The Creators page: apply, vote, follow the deposit and pay approved projects.
// Everything shown comes from /api/creators. Anything that moves XRS is confirmed in the visitor's wallet.
import { mountScene, pinHero, confetti, toast, icon, lenis } from '../site.js';
import { findWallet, isNo, toBytes, b64, loadWeb3, signedBytes, shape } from '../wallet.js';
mountScene('#stage', () => import('../scenes/creators.js')).then((api) => api && pinHero(api, '+=40%'));

const $ = (s, r = document) => r.querySelector(s), esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const X = 10n ** 9n, nf = (v, d = 0) => Number(v).toLocaleString('en-US', { maximumFractionDigits: d }), twax = (l) => nf(Number(BigInt(l) / X)), xrs = (l) => nf(Number(l) / 1e9, 6);
const short = (a) => `${a.slice(0, 5)}…${a.slice(-4)}`, when = (t) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const span = (ms) => { const m = Math.max(1, Math.round(ms / 6e4)); return m < 90 ? `${m} minute${m === 1 ? '' : 's'}` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`; };
const hours = (h) => span(Number(h) * 36e5);
const pc = (a, b) => { const x = BigInt(b) > 0n ? Number((BigInt(a) * 1000000n) / BigInt(b)) / 10000 : 0; return x; }, pct = (v) => `${v > 0 && v < 0.01 ? 'under 0.01' : nf(v, 2)}%`;
const tx = (sig, t = 'See it on Xeris') => `<a class="xl2" href="https://explorer.xerisweb.com/tx/${encodeURIComponent(sig)}?network=mainnet" target="_blank" rel="noopener noreferrer">${t}</a>`;
const STATE = { deposit: 'Waiting for the deposit', pending: 'Voting opens soon', voting: 'Voting is open', approved: 'Approved', denied: 'Not approved', expired: 'Too few votes', void: 'Called off' };
let O = null, D = null, filter = 'all', me = null, mine = null, busy = '', working = false, token = null, timer = null, pay = null, ppNote = '', bad = '', stop = null, drawn = '';

class ApiError extends Error { constructor(m, j, s) { super(m); this.field = j?.field; this.n = j?.n; this.half = j?.half; this.status = s; } }
async function api(act, body, q = '') {
  let r, j;
  try { r = await fetch(`/api/creators?do=${act}${q}`, body === undefined ? { signal: AbortSignal.timeout(15000), headers: { accept: 'application/json' } } : { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', 'x-twax': '1' }, body: JSON.stringify(body) }); j = await r.json(); } catch (_) { throw new ApiError('Can\'t reach the site. Check your connection and try again.', null, 0); }
  if (!r.ok || !j.ok) throw new ApiError(j.error || 'Something went wrong.', j, r.status);
  return j;
}
const wait = (ms) => new Promise((k) => setTimeout(k, ms));

/* ---------------- the wallet ---------------- */
const HERE = () => `${location.host}/creators`;
async function wallet() {
  const w = findWallet();
  if (!w) { noWallet(); return null; }
  const c = !w.isConnected || !w.publicKey ? await w.connect() : w; me = String(c?.publicKey || w.publicKey || ''); return w;
}
function noWallet() {
  sheet(`<h2 id="cdlg-t">Open this in the Xeris Wallet</h2><p>In the Xeris Wallet app, tap <b>Browser</b> and go to this address:</p><code class="addr" style="background:#000">${esc(HERE())}${esc(location.hash)}</code><button class="btn btn-gold wide" data-copy="https://${esc(HERE())}${esc(location.hash)}">Copy address</button><button class="btn btn-ghost wide" data-close>Close</button>`);
}
const say = (t) => { busy = t; document.querySelectorAll('[data-busy]').forEach((e) => { e.textContent = t; e.hidden = !t; }); document.querySelectorAll('[data-stop]').forEach((e) => { e.hidden = !stop; }); };
// Waits for the wallet, but lets the person give up if it never answers.
const answer = (p) => { let done; const quit = new Promise((_, no) => { done = no; stop = () => no(Object.assign(new Error('You stopped waiting for the wallet.'), { quit: true })); }); say(busy); return Promise.race([p, quit]).finally(() => { stop = null; say(busy); }); };
// Signs a message, which proves the wallet is theirs and moves nothing.
async function prove(purpose, data) {
  const w = await wallet(); if (!w) return null;
  if (!w.signMessage) throw new Error('This wallet app can\'t sign messages. Update it and try again.');
  say('Sign the message in your wallet. It isn\'t a payment.');
  const a = await api('ask', { purpose, address: me, data });
  const signature = b64(toBytes(await answer(w.signMessage(new TextEncoder().encode(a.message)))));
  return api('prove', { ask: a.ask, signature });
}
// Asks the wallet to confirm one transaction, then waits for Xeris to say what happened.
async function confirmTx(body, text) {
  const w = await wallet(); if (!w) return null;
  const s = await api('start', { ...body, address: me }), { Transaction } = await loadWeb3();
  say(`${text} It costs ${s.cost} XRS, network fee included.`);
  const t = Transaction.from(Uint8Array.from(atob(s.tx), (c) => c.charCodeAt(0))); let raw = null, said = '';
  try { const got = await answer(w.signTransaction(t)); raw = signedBytes(got, t); if (!raw) said = `The wallet answered in a form we don't know: ${shape(got)}`; } catch (e) { said = String(e?.message || e || 'No reason given').slice(0, 200); if (isNo(e)) said = ''; if (e.quit) { await api('drop', { job: s.job, text: 'stopped waiting' }).catch(() => {}); throw new Error('You stopped waiting, so nothing was sent.'); } }
  if (!raw) { await api('drop', { job: s.job, text: said }).catch(() => {}); throw new Error(said ? `Nothing was sent. The wallet said: "${said}"` : 'You rejected it in the wallet. Nothing was sent.'); }
  say('Signed. Sending it to Xeris.');
  const c = await api('send', { job: s.job, signed: b64(raw) }).catch((e) => { if (e.status) throw e; return { sent: true }; }); // if the answer got lost, ask Xeris
  if (!c.sent) throw new Error(`Xeris refused it: ${c.said}`);
  say('Sent. Waiting for Xeris to confirm.');
  let none = 0;
  for (let i = 0; i < 260; i++) {
    await wait(i < 10 ? 2000 : 4000); const r = await api('check', { job: s.job }).catch(() => ({ state: 'sent' }));
    if (r.state === 'asked') { // the site may still be sending it. Only say it wasn't sent once that is certain
      if (++none < 15) continue; const d = await api('drop', { job: s.job, text: 'no answer' }).catch(() => ({})); if (!d.dropped) { none = 0; continue; }
      throw new Error('The connection dropped before it was sent, so nothing was taken. Try again.');
    }
    if (r.state === 'sent') { if (i === 20) say('Still waiting for Xeris. This can take up to 12 minutes. Nothing is sent twice.'); continue; }
    if (r.state === 'done') return { ...s, ...r };
    throw new Error(r.state === 'failed' ? 'Xeris ran it, but it failed. Only the network fee was taken.' : 'It never reached Xeris, so nothing was taken. Try again.');
  }
  throw new Error('Xeris still hasn\'t answered. Come back later, and don\'t send it again yet.');
}
async function run(fn) {
  if (working) return; working = true; bad = ''; document.querySelectorAll('[data-bad]').forEach((e) => { e.hidden = true; }); document.querySelectorAll('[data-act]').forEach((b) => (b.disabled = true));
  try { await fn(); } catch (e) { if (e.half) { keep({ ...e.half, n: D.project.n, fee: true }); } if (e.n) location.hash = `project-${e.n}`; if (!e.field || !fieldError(e)) { bad = e.n ? '' : e.message || 'Something went wrong.'; const spot = $('#detail:not([hidden]) [data-bad]'); if (bad && spot) { spot.textContent = bad; spot.hidden = false; spot.scrollIntoView({ block: 'nearest' }); } else { toast(e.message || 'Something went wrong.', 'alert-circle'); bad = ''; } } } finally { working = false; say(''); document.querySelectorAll('[data-act]:not([data-off])').forEach((b) => (b.disabled = false)); await refresh(true); }
}
function fieldError(e) { const i = document.querySelector(`.cf [name="${CSS.escape(e.field)}"]`); if (!i) return false; const box = i.closest('div'); box.classList.add('bad'); i.setAttribute('aria-invalid', 'true'); const p = document.createElement('p'); p.className = 'err'; p.setAttribute('role', 'alert'); p.textContent = e.message; box.append(p); i.focus(); return true; }
const clearErrors = (f) => { f.querySelectorAll('.err').forEach((x) => x.remove()); f.querySelectorAll('.bad').forEach((x) => x.classList.remove('bad')); f.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid')); };

/* ---------------- dialog and copying ---------------- */
const dlg = $('#cdlg');
function sheet(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); lenis?.stop(); }
dlg.addEventListener('close', () => lenis?.start());
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-stop]')) { stop?.(); return; }
  if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  const c = e.target.closest('[data-copy]'); if (c) navigator.clipboard.writeText(c.dataset.copy).then(() => toast('Copied'), () => toast('Press and hold the text to copy it', 'alert-circle'));
});

/* ---------------- the page ---------------- */
const kv = (rows) => rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
const usd = (l) => (O.xrsUsd && (Number(l) / 1e9) * O.xrsUsd >= 0.01 ? ` (about $${nf((Number(l) / 1e9) * O.xrsUsd, 2)})` : '');
function bar(t, rules) {
  const el = t.eligible, need = pc(t.need, el), seen = pc(BigInt(t.yes) + BigInt(t.no) + BigInt(t.abstain), el), scale = 100 / Math.max(need * 1.6, seen * 1.15, 0.0000001), w = (x) => Math.min(100, pc(x, el) * scale);
  return `<div class="vb" role="img" aria-label="Yes ${twax(t.yes)} TWAX, No ${twax(t.no)} TWAX. ${pct(seen)} of TWAX has voted, ${rules.quorumPct}% is needed."><i class="y" style="width:${w(t.yes)}%"></i><i class="n" style="width:${w(t.no)}%"></i><i class="a" style="width:${w(t.abstain)}%"></i><u style="left:${Math.min(99, need * scale)}%"></u></div>
  <div class="vk"><span><em class="y"></em>Yes ${twax(t.yes)}</span><span><em class="n"></em>No ${twax(t.no)}</span><span><em class="q"></em>Needed to count</span></div>`;
}
function drawAll() {
  const s = $('.cstat'), P = O.mode === 'practice';
  s.className = `cstat${O.stopped ? ' bad' : O.mode === 'closed' ? ' off' : ''}`;
  $('#cstat').innerHTML = O.stopped ? `<b>Paused</b><p>The team paused this on ${when(O.stopped.at)}.${O.stopped.why ? ` ${esc(O.stopped.why)}` : ''} Votes carry on and still count.</p>` : O.mode === 'closed' ? '<b>Not open yet</b><p>Applications and voting open once Xeris supports the deposit. Nobody from TWAX will ask you to send one before then.</p>' : P ? `<b>Test site</b><p>Deposits are ${O.switches.escrow ? 'real, but never more than 1 XRS' : 'pretend'}. Votes are real and cost about 0.003 XRS each.${O.switches.pay ? ' Payments to projects are real too, up to 1 XRS.' : ''}</p>${O.open ? '' : `<p>${esc(O.why[0])}</p>`}` : O.open ? '<b>Open</b><p>Applications and voting are live on Xeris.</p>' : `<b>Not taking applications</b><p>${esc(O.why[0])}</p>`;
  const F = { all: 'All', voting: 'Voting', approved: 'Approved', done: 'Not approved' }, has = (p, f) => f === 'all' || (f === 'done' ? ['denied', 'expired', 'void'].includes(p.status) : f === 'voting' ? ['voting', 'pending'].includes(p.status) : p.status === f), rows = O.projects.filter((p) => has(p, filter));
  $('#cfil').innerHTML = O.projects.length ? Object.entries(F).map(([k, v]) => `<button type="button" data-f="${k}" aria-pressed="${filter === k}">${v}</button>`).join('') : '';
  $('#plist').innerHTML = rows.map((p) => `<a href="#project-${p.n}"><div><h3>${esc(p.name)}</h3><p>${esc(p.summary)}</p></div><div><span class="st st-${p.status}">${STATE[p.status]}</span><br><small>${p.status === 'voting' ? (p.votes.endsAt > Date.now() ? `Ends in ${span(p.votes.endsAt - Date.now())}` : 'Counting the votes') : p.result ? `${pct(pc(p.result.took, p.result.eligible))} of TWAX voted` : esc(O.kinds[p.kind])}${p.subnet && !p.subnet.active ? '. Payments paused' : ''}</small></div></a>`).join('') || `<p class="cempty">${O.projects.length ? 'None here right now.' : O.open ? 'No projects yet. Yours could be the first.' : 'No projects yet. They will show up here once applications open.'}</p>`;
  const r = O.mode === 'closed' ? O.preset : O.rules;
  $('#rules').innerHTML = kv([['Deposit', O.mode === 'practice' && O.switches.escrow ? `${esc(O.takes)} XRS on this test site` : `${nf(r.depositXrs)} XRS${usd(BigInt(r.depositXrs) * X)}`], ['Voting lasts', hours(r.votingHours)], ['Must vote', `${r.quorumPct}% of TWAX and ${r.minVoters} wallet${r.minVoters === '1' ? '' : 's'}`], ['To pass', 'More Yes than No'], ['Fee on your payments', `${r.taxPct}%`], ['Deposit after a yes', esc(O.disposition[r.disposition])], ['Apply again after a no', Number(r.cooldownDays) ? `After ${r.cooldownDays} days` : 'Straight away']]);
  drawApply(); drawFees();
  const a = O.addresses, ad = (x, what) => (x ? `<code>${esc(short(x))}</code> <button type="button" class="xl2" data-copy="${esc(x)}" aria-label="Copy the ${what} address">Copy</button>` : 'Not set yet');
  $('#addrs').innerHTML = kv([['Votes go to', ad(a.ballot, 'voting')], ['Fees go to', ad(a.dev, 'fee wallet')], ['Confirms results', ad(a.approver, 'approver')]]);
  $('#cant').innerHTML = ['Change a vote. Votes are payments on Xeris', 'Change a published result', 'Release a deposit alone. The approver\'s wallet has to agree', 'Change the fee wallet or the approver alone. It takes two administrators', 'Stop a vote. A pause stops new applications and payments only', 'Change the rules of an application that has already started'].map((x) => `<li>${x}</li>`).join('');
  $('#cwait').innerHTML = [['Real deposits', O.switches.escrow, 'Xeris has the escrow. Its wallet has to allow it.'], ['Fee and payment in one confirmation', O.switches.split || O.switches.native, 'For now the wallet asks twice: the fee first, then the payment.'], ['Real subnets', O.switches.native, 'Xeris doesn\'t have subnets yet. Projects run as part of TWAX until it does.']].map(([t, on, why]) => `<li><b>${t}</b>${on ? 'Ready.' : why}</li>`).join('');
  $('#clog').innerHTML = O.log.slice(0, 8).map((l) => `<li>${esc(l.text)}<small>${when(l.at)}</small></li>`).join('') || '<li>Nothing yet.</li>';
}
function drawFees() {
  const f = O.fees, p = f.practice, dev = O.addresses.dev;
  $('#feebox').innerHTML = `<p class="big">${xrs(f.total)} XRS</p><p class="sub">collected so far${usd(f.total)}, from ${nf(f.count)} payment${f.count === 1 ? '' : 's'} worth ${xrs(f.volume)} XRS</p>
  <dl class="ckv">${kv([['Fee wallet', dev ? `<code>${esc(short(dev))}</code>` : 'Not set yet'], ['Votes held', `${O.turnout.votes}, ${O.turnout.approved} approved`], ['Average turnout', O.turnout.average == null ? 'No votes yet' : pct(O.turnout.average)], ...(p ? [['Practice fees', `${xrs(p.total)} pretend XRS`]] : [])])}</dl>
  ${f.events.length ? `<ul class="cev">${f.events.slice(0, 10).map((e) => `<li><span>Project ${esc(e.subnet.replace('twax-', ''))}: fee of ${xrs(e.tax)} XRS on ${xrs(e.value)}</span>${tx(e.sig, 'View')}</li>`).join('')}</ul>` : ''}`;
}
let applyDrawn = '';
function drawApply() {
  const box = $('#applybox'), key = `${O.mode}${O.open}${O.why.join()}`; if (applyDrawn === key || [...box.querySelectorAll('input,textarea')].some((i) => i.value)) return; applyDrawn = key; // never redraw over what someone wrote
  if (!O.open) { box.innerHTML = `<div class="cbox"><h3 class="h-sub" style="margin-bottom:12px">Applications are closed</h3>${O.why.map((w) => `<p>${esc(w)}</p>`).join('')}${O.mode === 'closed' ? '<p class="muted">Never send XRS to anyone who says they can apply for you.</p>' : ''}</div>`; return; }
  const f = (label, name, max, more = '', area) => `<div><label for="a-${name}">${label}</label>${area ? `<textarea id="a-${name}" name="${name}" maxlength="${max}" rows="${area}" required></textarea>` : `<input id="a-${name}" name="${name}" maxlength="${max}" ${more}>`}<p class="help"><span>${{ scope: 'What you\'ll build, how it works, and how payments are used.', summary: 'One or two sentences.', link: 'A site, demo or code. Shown as text, not a link.' }[name] || ''}</span><span data-n="${name}"></span></p></div>`;
  box.innerHTML = `<form class="cf cbox" novalidate>${f('Project name', 'name', 48, 'required autocomplete="off"')}
  <div><label for="a-kind">Kind of project</label><select id="a-kind" name="kind">${Object.entries(O.kinds).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
  ${f('Short description', 'summary', 280, '', 3)}${f('Technical plan', 'scope', 2000, '', 7)}${f('Who is it for?', 'audience', 600, '', 3)}${f('Link (optional)', 'link', 200, 'type="url" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="https://"')}
  <p class="cnote" data-busy role="status" hidden></p><button type="button" data-stop hidden>Stop waiting</button><button class="btn btn-gold wide" type="submit" data-act>Sign and apply</button><p class="help">Signing is free. The deposit comes next.</p></form>`;
  const form = $('form', box);
  form.addEventListener('input', (e) => { const n = $(`[data-n="${e.target.name}"]`, form); if (n) n.textContent = `${[...e.target.value].length} of ${e.target.maxLength}`; });
  form.addEventListener('submit', (e) => { e.preventDefault(); clearErrors(form); const data = Object.fromEntries(new FormData(form)); run(async () => { const r = await prove('apply', data); if (!r) return; token = { n: r.n, t: r.token }; form.reset(); toast('Application signed'); location.hash = `project-${r.n}`; }); });
}
/* ---------------- one project ---------------- */
const openN = () => Number(location.hash.match(/^#project-(\d{1,5})$/)?.[1]) || null;
function depositSteps(p) {
  const e = p.escrow, L = (on, t, d = '') => `<li class="${on ? 'on' : ''}"><b>${t}</b>${d ? `<p>${d}</p>` : ''}</li>`, voted = ['approved', 'denied', 'expired', 'void'].includes(p.status), A = p.status === 'approved', amount = e ? `${xrs(e.amount)} XRS${e.practice ? ' (pretend)' : ''}` : `${nf(p.rules.depositXrs)} XRS`;
  const end = !voted ? L(false, 'Returned, or released after a yes') : A ? L(e?.state === 'released', 'Released', esc(O?.disposition[p.rules.disposition] || '')) : L(e?.state === 'refunded', 'Returned to the creator', e?.state === 'refunding' ? `Xeris returns all of it by itself at block ${nf(e.expires)}.` : '');
  return `<ol class="esc">${L(!!e, `${amount} locked`, e?.sigs?.post ? tx(e.sigs.post) : e?.practice ? 'Practice deposit. Nothing was taken.' : '')}${L(voted, 'Holders vote')}${end}</ol>${e?.taken ? '<p>Another wallet took charge of this deposit first. It can\'t be paid out, so Xeris returns it to the creator. Apply again after that.</p>' : ''}${e?.overdue ? `<p>The deposit's time ran out at block ${nf(e.expires)}, so Xeris should have returned it by itself. We can't confirm that from here. Check the creator's wallet.</p>` : ''}`;
}
function actions(p) {
  const real = O?.switches, out = [], own = D.step && me === D.step.who, none = mine?.power === '0' ? ' data-off disabled' : '';
  const busyLine = `<p class="cnote" data-busy role="status" ${busy ? '' : 'hidden'}>${esc(busy)}</p><button type="button" data-stop ${stop ? '' : 'hidden'}>Stop waiting</button><p class="cbad" data-bad role="alert" ${bad ? '' : 'hidden'}>${esc(bad)}</p>`;
  if (p.status === 'deposit') out.push(D.switches.escrow ? `<div class="cbox go"><h3>Lock your deposit</h3><p>Your wallet locks <b>${esc(D.takes)} XRS</b> in the Xeris escrow. Voting opens once TWAX takes charge of it. After a no, all of it comes back by itself. It can be paid to TWAX only if two wallets agree, the TWAX treasury and the approver. Xeris doesn't check the vote itself, so read the result here.</p><div class="vbtns"><button class="btn yes" data-act="step">Lock deposit</button></div>${busyLine}</div>` : `<div class="cbox go"><h3>Make the practice deposit</h3><p>On the real site your wallet would lock ${nf(p.rules.depositXrs)} XRS. Here it's pretend and nothing is taken. Voting opens about a minute later.</p><div class="vbtns"><button class="btn yes" data-act="deposit">Make practice deposit</button></div>${busyLine}</div>`);
  else if (p.status === 'pending') out.push(p.escrow && !p.escrow.practice && p.escrow.state !== 'claimed' ? '<div class="cbox"><h3>Waiting for TWAX</h3><p>Voting opens after TWAX takes charge of the deposit. If that doesn\'t happen, Xeris returns it.</p></div>' : `<div class="cbox"><h3>Voting opens soon</h3><p>We save who holds TWAX twice, at times nobody knows in advance, and use the lower number. ${D.mode === 'practice' ? 'It takes about a minute. Keep this page open.' : 'It can take an hour or more.'}</p></div>`);
  else if (p.status === 'void') out.push(`<div class="cbox"><h3>Called off</h3><p>There is no result because ${esc(p.why)}.</p></div>`);
  else if (p.status === 'voting' && D.counting) out.push(`<div class="cbox"><h3>Counting</h3><p>Voting ended ${when(p.vote.endsAt)}. We wait about 5 minutes, until Xeris can no longer change its last blocks, and then publish the result.</p></div>`);
  else if (p.status === 'voting') out.push(`<div class="cbox go"><h3>Your vote</h3>${mine ? (mine.power === '0' ? `<p>${esc(short(me))} ${me === p.vote.ballot ? 'is the voting address. It receives the votes, so it can\'t vote itself. Use a different wallet.' : 'held less than 1 TWAX when voting opened, so it can\'t vote on this one.'}</p>` : `<p>${esc(short(me))} has <b>${twax(mine.power)} votes</b>.${mine.choice ? ` You voted <b>${{ yes: 'Yes', no: 'No', abstain: 'Abstain' }[mine.choice]}</b>. Vote again to change it.` : ''}</p>`) : `<p>Voting sends a tiny payment from your wallet, about ${nf(Number(D.amounts.yes) + 0.001, 4)} XRS with the network fee.</p>`}
    <div class="vbtns"><button class="btn yes" data-act="yes"${none}>Yes</button><button class="btn" data-act="no"${none}>No</button>${p.rules.abstainCounts ? `<button class="btn btn-ghost" data-act="abstain"${none}>Abstain</button>` : ''}</div>${busyLine}
    <details class="cman"><summary>Vote by hand from any Xeris wallet</summary><p>Send this exact amount to the voting address. Every digit matters.</p>${[['Yes', D.amounts.yes], ['No', D.amounts.no], ...(p.rules.abstainCounts ? [['Abstain', D.amounts.abstain]] : [])].map(([t, a]) => `<b>${t}</b><span class="addr">${a} XRS <button type="button" class="xl2" data-copy="${a}" aria-label="Copy the amount for ${t}">Copy</button></span>`).join('')}<b>Voting address</b><span class="addr">${esc(p.vote.ballot)} <button type="button" class="xl2" data-copy="${esc(p.vote.ballot)}" aria-label="Copy the voting address">Copy</button></span></details></div>`);
  else if (p.status === 'approved') out.push(payBox(p, busyLine));
  if (D.step && p.status !== 'deposit') out.push(`<div class="cbox" style="margin-top:18px"><h3>${esc(D.step.text)}</h3><p>${own ? 'Your wallet can do this.' : `Only ${esc(short(D.step.who))} can confirm this step.`}</p><div class="vbtns"><button class="btn btn-gold" data-act="step">Confirm in wallet</button></div>${busyLine}</div>`);
  return out.join('');
}
function payBox(p, busyLine) {
  const practice = D.mode === 'practice', on = D.switches.pay;
  if (!p.subnet.active) return '<div class="cbox"><h3>Payments are paused</h3><p>The TWAX team paused payments to this project.</p></div>';
  const f = (id, btn, extra = '') => `<form class="cf" data-form="${id}" novalidate><div><label for="p-${id}">Amount in XRS</label><input id="p-${id}" name="amountXrs" inputmode="decimal" autocomplete="off" maxlength="20" placeholder="0.5"><p class="help"><span data-split-text></span></p></div><button class="btn yes wide" type="submit" data-act>${btn}</button>${extra}</form>`;
  const resume = pay ? `<div class="cnote">${pay.fee ? `The TWAX fee for your payment of ${esc(pay.value)} XRS was already sent. The creator hasn't been paid yet.` : `You started a payment of ${esc(pay.value)} XRS.`}<div class="vbtns"><button class="btn yes" data-act="resume">Finish it</button>${pay.fee ? '' : '<button class="btn btn-ghost" data-act="forget">Forget it</button>'}</div></div>` : '';
  return `<div class="cbox go"><h3>Pay this project</h3>${on ? `<p>${p.rules.taxPct}% goes to TWAX first, then the rest to the creator.${D.switches.split || D.switches.native ? '' : ' Your wallet asks twice.'}${practice ? ' Real XRS, up to 1 on this test site.' : ''}</p>${resume || f('real', 'Pay')}` : practice ? '' : '<p>Payments aren\'t switched on yet.</p>'}${busyLine}
  ${practice ? `<details class="cman"${on ? '' : ' open'}><summary>Try it with pretend XRS</summary><p>This runs the subnet rules we're asking Xeris to add: the fee and the payment happen together, or not at all.</p>${f('pretend', 'Pay with pretend XRS', '<button class="btn btn-ghost wide" type="button" data-act="break">Try it with a broken fee wallet</button>')}<p class="cnote" id="pp" role="status">${esc(ppNote)}</p></details>` : ''}</div>`;
}
function drawProject() {
  const p = D.project, r = D.tally || p.result, el = $('#detail'), kind = D.kinds[p.kind];
  $('#listing').hidden = true; el.hidden = false;
  const opened = [...el.querySelectorAll('details')].map((d) => d.open), same = el.dataset.n === String(p.n); el.dataset.n = p.n;
  const html = `<a class="dback" href="#projects">${icon('arrow-left')}All projects</a><div class="dh"><h2 class="h-sec">${esc(p.name)}</h2><span class="st st-${p.status}">${p.status === 'voting' && D.counting ? 'Counting the votes' : STATE[p.status]}</span>${p.summary ? `<p class="lead" style="margin-top:16px">${esc(p.summary)}</p>` : ''}</div>
  <div class="dg"><div>
    ${r ? `<section><h3>${p.result ? 'Result' : 'So far'}</h3>${bar(r, p.rules)}<dl class="ckv" style="margin-top:14px">${kv([['Voted', `${pct(pc(r.took, r.eligible))} of ${twax(r.eligible)} TWAX`], ['Needed', `${p.rules.quorumPct}% and ${p.rules.minVoters} wallet${p.rules.minVoters === '1' ? '' : 's'}`], ['Wallets', nf(r.voters)], [p.result ? 'Ended' : 'Ends', when(p.vote.endsAt)]])}</dl></section>` : ''}
    ${p.scope ? `<section><h3>The plan</h3><p class="dtxt">${esc(p.scope)}</p></section><section><h3>Who it's for</h3><p class="dtxt">${esc(p.audience)}</p>${p.link ? `<p class="muted" style="overflow-wrap:anywhere">Creator's link, not checked by TWAX: ${esc(p.link)}</p>` : ''}</section>` : ''}
    ${p.vote ? `<section><h3>Comments</h3>${D.notes.length ? `<ul class="cms">${D.notes.map((n) => `<li><p>${esc(n.text)}</p><small>${esc(short(n.wallet))}${n.wallet === p.wallet ? ', the creator' : ''}, ${when(n.at)}</small></li>`).join('')}</ul>` : '<p class="muted">No comments yet.</p>'}${p.status === 'voting' && !D.counting ? '<form class="cf" data-form="note" novalidate><div><label for="n-text">Add yours</label><textarea id="n-text" name="text" maxlength="400" rows="3"></textarea><p class="help"><span>For the creator and wallets that held TWAX when voting opened.</span></p></div><button class="btn btn-ghost" type="submit" data-act>Sign and post</button></form>' : ''}</section>
    <section><h3>Who voted</h3>${D.voters.length ? `<table class="vtab">${D.voters.slice(0, 20).map((v) => `<tr><td><code>${esc(short(v.wallet))}</code></td><td>${{ yes: 'Yes', no: 'No', abstain: 'Abstain' }[v.choice]}</td><td>${twax(v.power)}</td></tr>`).join('')}</table>${D.voterCount > 20 ? `<p class="muted" style="margin-top:12px">The 20 biggest of ${nf(D.voterCount)}.</p>` : ''}` : '<p class="muted">Nobody yet.</p>'}
      <details class="cman" style="border-color:var(--line-2)"><summary>Recount it yourself</summary><p>Count payments to the voting address after block ${nf(p.vote.startSlot)}${p.vote.endSlot ? ` and up to block ${nf(p.vote.endSlot)}` : ''}. Each wallet's last vote counts. Its weight is in the snapshot.</p><p><a class="xl2" href="/api/creators?do=snapshot&n=${p.n}" target="_blank" rel="noopener">Open the snapshot</a></p><p class="muted">Snapshot fingerprint</p><code class="addr">${esc(p.vote.snapHash)}</code></details></section>` : ''}
  </div><div>${actions(p)}<section style="margin-top:34px"><h3>The deposit</h3>${depositSteps(p)}</section>
    <section><h3>Details</h3><dl class="ckv">${kv([['Number', p.n], ['Kind', esc(kind)], ['Creator', `<code>${esc(short(p.wallet))}</code>`], ['Applied', when(p.at)], ...(p.subnet ? [['Fee on payments', `${p.subnet.bps / 100}%`], ['Fees collected', D.tax ? `${xrs(D.tax.total)} XRS` : '0 XRS'], ['Coin', p.subnet.coin ? `${esc(p.subnet.coin.symbol)}, <code>${esc(p.subnet.coin.token)}</code>` : 'None linked']] : [])])}</dl>
    ${p.status === 'approved' && me === p.wallet ? '<form class="cf" data-form="coin" style="margin-top:18px" novalidate><div><label for="c-coin">Link your launchpad coin</label><input id="c-coin" name="coin" maxlength="110" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="mycoin-ab12cd34ef"></div><button class="btn btn-ghost" type="submit" data-act>Sign and link</button></form>' : ''}</section></div></div>`;
  if (same && html === drawn) return; // nothing new, so leave the page alone
  // keep what people typed, and where they were
  const typed = same ? [...el.querySelectorAll('form[data-form]')].flatMap((f) => [...f.elements].filter((i) => i.name && i.value).map((i) => [f.dataset.form, i.name, i.value])) : [], was = same && el.contains(document.activeElement) ? document.activeElement : null, path = was && (was.id ? `#${CSS.escape(was.id)}` : was.dataset.act ? `[data-act="${was.dataset.act}"]` : was.dataset.copy ? `[data-copy="${CSS.escape(was.dataset.copy)}"]` : null), caret = was?.selectionStart;
  drawn = html; el.innerHTML = html;
  for (const [f, k, v] of typed) { const i = $(`form[data-form="${f}"] [name="${k}"]`, el); if (i) { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } }
  if (path) { const f = $(path, el); f?.focus({ preventScroll: true }); if (caret != null && f?.setSelectionRange) f.setSelectionRange(caret, caret); }
  if (same) el.querySelectorAll('details').forEach((d, i) => { if (opened[i] !== undefined) d.open = opened[i]; });
  el.querySelectorAll('[data-act]').forEach((b) => (b.disabled = working || 'off' in b.dataset)); say(busy);
}
$('#detail').addEventListener('input', (e) => {
  const f = e.target.closest('[data-form=real],[data-form=pretend]'); if (!f) return; const m = e.target.value.trim().match(/^(\d{1,7})(?:\.(\d{1,9}))?$/), o = $('[data-split-text]', f); let v = m ? BigInt(m[1]) * X + BigInt((m[2] || '').padEnd(9, '0')) : 0n; const t = (v * BigInt(D.project.subnet.bps)) / 10000n;
  o.textContent = v > 0n ? `You pay ${xrs(v)} XRS: ${xrs(t)} to TWAX, ${xrs(v - t)} to the creator` : /,/.test(e.target.value) ? 'Use a point for decimals, like 0.5' : '';
});
const keep = (v) => { try { v ? localStorage.setItem('twax-pay', JSON.stringify(v)) : localStorage.removeItem('twax-pay'); } catch (_) {} pay = v; };
async function finishPay(id, n) {
  for (let i = 0, looks = 0; i < 3;) {
    const y = await api('payment', undefined, `&id=${encodeURIComponent(id)}`).catch((e) => { if (e.status === 404) keep(null); throw e; });
    if (!y.next) { keep(null); toast('Paid. Confirmed on Xeris.'); return; }
    keep({ ...pay, id, n, value: xrs(y.value), fee: y.tax.done && BigInt(y.fee) > 0n });
    if (y.pending) { if (++looks > 20) throw new Error('The last confirmation is still being checked. Come back in a few minutes. Nothing is sent twice.'); say('The last confirmation is still being checked.'); await api('check', { job: y.pending }).catch(() => {}); await wait(4000); continue; }
    const text = { tax: `Step 1 of 2. Confirm the TWAX fee: ${xrs(y.fee)} XRS to ${y.dev}.`, net: `${BigInt(y.fee) > 0n ? 'Step 2 of 2. ' : ''}Confirm the payment to the creator: ${xrs(y.net)} XRS to ${y.to}.` }[y.next] || `Confirm ${xrs(y.fee)} XRS to TWAX and ${xrs(y.net)} XRS to the creator, ${y.to}.`;
    try { if (!(await confirmTx({ kind: 'pay', payment: id }, text))) return; } catch (e) { if (y.tax.done && BigInt(y.fee) > 0n) e.message = `The TWAX fee was already sent, but the creator hasn't been paid yet. ${e.message.replace('Nothing was sent.', '').trim()} Press Finish it to try again.`; throw e; }
    i++;
  }
}
$('#detail').addEventListener('submit', (e) => {
  e.preventDefault(); const f = e.target, n = D.project.n, v = Object.fromEntries(new FormData(f)); clearErrors(f); document.activeElement?.blur();
  if (f.dataset.form === 'note') run(async () => { if (await prove('note', { n, text: v.text })) { f.reset(); toast('Comment posted'); } });
  if (f.dataset.form === 'coin') run(async () => { if (await prove('coin', { n, coin: v.coin })) toast('Coin linked'); });
  if (f.dataset.form === 'real') run(async () => { if (!(await wallet())) return; const y = await api('pay-new', { n, address: me, amountXrs: v.amountXrs }); f.reset(); keep({ id: y.payment, n, value: y.value }); await finishPay(y.payment, n); });
  if (f.dataset.form === 'pretend') pretend(n, v.amountXrs, false);
});
function pretend(n, amountXrs, breakIt) { run(async () => { const r = await api('practice-pay', { n, amountXrs, breakIt }); ppNote = r.went ? `Done. ${r.fee} went to TWAX and ${r.net} to the creator.` : `Nothing moved, because ${r.why.replace('the fee has nowhere to go', 'the fee couldn\'t be paid')}. Everything was undone.`; }); }
$('#detail').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'), a = b?.dataset.act; if (!a || (b.form && b.type === 'submit')) return; const n = D.project.n;
  if (['yes', 'no', 'abstain'].includes(a)) run(async () => { const r = await confirmTx({ kind: 'vote', n, choice: a }, `Confirm your ${{ yes: 'Yes', no: 'No', abstain: 'Abstain' }[a]} vote in your wallet.`); if (!r) return; mine = null; toast('Your vote is on Xeris'); const q = $('#detail .cbox')?.getBoundingClientRect(); if (q) confetti(q.left + q.width / 2, q.top + 60, 70); });
  if (a === 'deposit') run(async () => { if (token?.n !== n) { const r = await prove('own', { n }); if (!r) return; token = { n, t: r.token }; } const r = await api('deposit', { token: token.t }); toast(r.stage === 'voting' ? 'Voting is open' : 'Deposit made. Voting opens in about a minute'); });
  if (a === 'step') run(async () => { const r = await confirmTx({ kind: 'step', n }, 'Confirm it in your wallet.'); if (r) toast('Done. Confirmed on Xeris.'); });
  if (a === 'resume') run(() => finishPay(pay.id, pay.n)); if (a === 'forget') { keep(null); drawProject(); }
  if (a === 'break') pretend(n, $('#p-pretend').value || '10', true);
});
$('#cfil').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; drawAll(); $(`[data-f="${filter}"]`).focus(); } });

/* ---------------- keeping it fresh ---------------- */
let loadedN = null;
let now = null, last = 0;
const refresh = (force) => { if (now && !force) return now; const p = (now || Promise.resolve()).then(() => load(force)).finally(() => { if (now === p) now = null; }); return (now = p); }; // one at a time
function stale(on) { let e = $('#stale'); if (!on) { e?.remove(); return; } if (!e) { e = document.createElement('p'); e.id = 'stale'; $('#cstat').after(e); e.className = 'wrap'; e.style.cssText = 'padding-block:0 16px;font-weight:700'; } e.textContent = `Not updating right now. This was read at ${new Date(last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`; }
async function load(force) {
  const n = openN(), bust = force ? `&t=${Date.now()}` : '', w = findWallet(), at = w?.isConnected && w.publicKey ? String(w.publicKey) : null;
  if (at && me && at !== me) { me = at; mine = null; force = true; } // they switched wallets in the app
  try {
    const [o, d] = await Promise.all([api('overview', undefined, bust), n ? api('project', undefined, `&n=${n}${bust}`) : null]);
    O = o; last = o.at; stale(false); if (openN() !== n) return load(force); D = d; drawAll();
    if (!d) { $('#detail').hidden = true; $('#listing').hidden = false; loadedN = null; bad = ''; return; }
    if (loadedN !== n) { mine = null; ppNote = ''; if (loadedN !== null) bad = ''; } if (pay && pay.n !== n) pay = null; if (!pay) { try { const s = JSON.parse(localStorage.getItem('twax-pay')); if (s?.n === n) pay = s; } catch (_) {} }
    drawProject();
    if (me && d.project.vote && (loadedN !== n || force || !mine)) { mine = await api('me', undefined, `&n=${n}&a=${me}`).catch(() => null); if (mine?.half && (!pay || pay.id !== mine.half.id)) pay = { ...mine.half, n, fee: true }; drawProject(); }
    loadedN = n;
  } catch (e) {
    if (n && e.status === 404) { location.hash = 'projects'; toast('That project doesn\'t exist.', 'alert-circle'); return; }
    if (O) { stale(true); if (n !== loadedN && n) toast(e.message, 'alert-circle'); return; }
    $('#cstat').innerHTML = `<b>Not loading</b><p>${esc(e.message)}</p>`; $('#applybox').innerHTML = `<p class="muted">${esc(e.message)}</p>`; $('#plist').innerHTML = `<p class="cempty">Projects can't be loaded right now.</p>`;
  }
}
const goTo = (el) => (lenis ? lenis.scrollTo(el, { offset: -70, immediate: matchMedia('(prefers-reduced-motion: reduce)').matches }) : el.scrollIntoView());
addEventListener('hashchange', () => { refresh().then(() => { if (openN() || location.hash === '#projects') goTo($('#projects')); }); });
refresh().then(async () => {
  tick();
  if (openN()) goTo($('#projects'));
  const w = findWallet(); if (w?.isConnected && w.publicKey) { me = String(w.publicKey); refresh(true); } // already connected: show their votes without asking
});
// Moves votes and confirmations forward on the server, in the background.
const tick = () => { if (!document.hidden && O?.mode !== 'closed') fetch('/api/creators?do=tick').catch(() => {}); };
const live = () => !document.hidden && !working && O?.mode !== 'closed'; // nothing changes while it's closed
timer = setInterval(() => { if (live()) refresh(); tick(); }, 12000);
document.addEventListener('visibilitychange', () => { if (live()) refresh(); });
