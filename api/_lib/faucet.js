// The faucet: who qualifies, their claims, and the payments the team sends.
//
// It holds no key and can't pay anyone by itself. A claim only puts a wallet on a list. An administrator
// approves it on the dashboard, and the faucet wallet's owner confirms each payment on their own phone.
//
// How nobody is paid twice:
//  - A wallet can have one open claim, and the next one only after the wait. Both are checked under one lock.
//  - The server writes the transaction, checks the wallet signed exactly that, saves its signature, and
//    only then hands it to Xeris, once.
//  - If the answer gets lost, the payment is looked up on Xeris. It is offered again only when the chain
//    shows it failed, or it is too old to be accepted and the wallet's history has been read back past it.
//  - Before every payment, the faucet wallet's history is searched for one already sent for this claim.
const store = require('./store');
const auth = require('./auth');
const net = require('./net');
const sim = require('./sim');
const txs = require('./tx');
const pay = require('./pay');
const notify = require('./notify');
const { clean } = require('./gov');
const { ENV } = require('./xeris');
const { need, Refuse } = require('./http');

const X = 10n ** 9n, FEE = 1000000n, FINAL = 64, J = JSON.stringify, REAL_DAY = 864e5;

/* ---- which version is running ----
   closed    production, until FAUCET_MODE is "live" in Vercel. Holders are already being recorded
   practice  the preview: 7 days pass in 10 minutes and the limits are small, but payments are real
   live      production, open */
const mode = () => (process.env.VERCEL_ENV === 'production' ? (process.env.FAUCET_MODE === 'live' ? 'live' : 'closed') : 'practice');
const day = () => (mode() === 'practice' ? 6e5 / 7 : REAL_DAY);
const payOn = () => mode() === 'live' || (mode() === 'practice' && (pay.on() || !process.env.VERCEL));

/* ---- the rules ---- */
const FIELDS = {
  claimTwax: { label: 'Each claim', unit: 'TWAX', min: 1, max: 100000, practice: 1000 },
  everyDays: { label: 'Wait between claims', unit: 'days', min: 1, max: 365 },
  holdTwax: { label: 'TWAX to hold', unit: 'TWAX', min: 1, max: 100000000 },
  holdDays: { label: 'Held for', unit: 'days', min: 0, max: 90 },
  holdXrs: { label: 'XRS to hold', unit: 'XRS', min: 0, max: 1000000 },
  dailyTwax: { label: 'Daily limit', unit: 'TWAX', min: 1, max: 10000000, practice: 10000 },
  lowTwax: { label: 'Warn the team below', unit: 'TWAX', min: 0, max: 10000000 },
};
const PRESET = { claimTwax: '1000', everyDays: '7', holdTwax: '500000', holdDays: '7', holdXrs: '10', dailyTwax: '70000', lowTwax: '20000' };
const preset = () => (mode() === 'practice' ? { ...PRESET, dailyTwax: '10000', lowTwax: '2000' } : PRESET);
function readRules(raw) {
  const out = {};
  for (const [k, f] of Object.entries(FIELDS)) {
    const v = sim.parseUnits(raw?.[k]), max = mode() === 'practice' && f.practice ? f.practice : f.max;
    if (v === null || v % X) return { error: `"${f.label}" has to be a whole number.`, field: k };
    const n = v / X;
    if (n < BigInt(f.min) || n > BigInt(max)) return { error: `"${f.label}" has to be between ${f.min} and ${max.toLocaleString('en-US')}.`, field: k };
    out[k] = String(n);
  }
  if (BigInt(out.dailyTwax) < BigInt(out.claimTwax)) return { error: 'The daily limit can\'t be smaller than one claim.', field: 'dailyTwax' };
  return { rules: out };
}
const units = (n) => BigInt(n) * X;
const text = (v) => { const s = String(v).padStart(10, '0'); return `${BigInt(s.slice(0, -9)).toLocaleString('en-US')}.${s.slice(-9)}`.replace(/\.?0+$/, ''); };
const getRules = async () => (await store.getObj('fc:rules')) || { version: 0, rules: preset(), preset: true };
const getWallet = async () => (await store.getObj('fc:wallet'))?.address || null;
const getTreasury = async () => net.FIXED.treasury || (await store.getObj('wallets'))?.treasury || null;
// a reason given on the Faucet tab is written for the public. The reason for a general pause isn't
const stopped = async () => { const [own, all_] = await Promise.all([store.getObj('fc:stop'), store.getObj('pause')]); return own ? { at: own.at, why: own.why, own: true, everything: !!all_ } : all_ && { at: all_.at, why: '', own: false, everything: true }; };
// Pausing the faucet stops claims and payouts. Only a general pause also stops the TWAX going back to the treasury.
const holds = (s, c) => !!s && (isClaim(c) || s.everything);

/* ---- records ---- */
const today = (t = Date.now()) => Math.floor(t / REAL_DAY); // days start at midnight UTC
const all = async () => Object.values(await store.hashAll('fc:claims')).filter(Boolean).sort((a, b) => b.n - a.n);
const get = async (id) => { const s = /^[1-9]\d{0,8}$/.test(String(id)) ? await store.run('HGET', 'fc:claims', String(id)) : null; try { return s ? JSON.parse(s) : null; } catch (_) { return null; } };
const saveCmd = (c) => ['HSET', 'fc:claims', String(c.n), J(c)];
const act = (who, what, detail) => { console.log(J({ faucet: what })); return [['LPUSH', 'activity', J({ id: auth.newId(6), at: Date.now(), who, role: null, act: what, detail })], ['LTRIM', 'activity', 0, 4999]]; };
const isClaim = (c) => c.kind === 'claim', open = (c) => ['waiting', 'paying'].includes(c.status);
const sum = (l) => l.reduce((s, c) => s + BigInt(c.amount), 0n);
const claimedToday = (cs) => sum(cs.filter((c) => isClaim(c) && c.status !== 'declined' && today(c.at) === today()));
const paidToday = (cs, but) => sum(cs.filter((c) => isClaim(c) && c.n !== but && (c.status === 'paying' || (c.status === 'paid' && today(c.paidAt) === today()))));
// Every change to a claim happens under this one lock, a moment at a time. Two taps can't both pass a check.
async function locked(fn) {
  for (let i = 0; i < 16; i++) {
    const r = await store.withLock('fc', async () => ({ v: await fn() }));
    if (r) return r.v;
    await new Promise((k) => setTimeout(k, 90 + Math.random() * 90));
  }
  throw new Refuse(409, 'The faucet is busy. Try again in a few seconds.');
}

/* ---- who has held enough, and since when ----
   fc:holds keeps { since, low } for every wallet at or above the amount. low is the least it has held in
   that time, so raising the amount restarts the clock only for wallets that dipped below the new one. */
const merge = (rec, bal, min, now) => (!rec || BigInt(rec.low) < min ? { since: now, low: String(bal) } : bal < BigInt(rec.low) ? { ...rec, low: String(bal) } : rec);
async function record(force = false) {
  if (!(await store.run('SET', 'fc:due', '1', 'NX', 'EX', mode() === 'practice' ? 45 : 600)) && !force) return null;
  const [h, { rules }, was] = await Promise.all([net.readHolders(), getRules(), store.hashAll('fc:holds')]);
  // half a list would wrongly restart people's 7 days, so it is only used when it's complete
  if (!h.ok || !(h.count > 0) || h.list.length < h.count * 0.9) { await store.run('SET', 'fc:due', '1', 'EX', 30); console.log(J({ faucet: 'holders.unread', got: h.list.length, count: h.count })); return { ok: false }; }
  const min = units(rules.holdTwax), now = Date.now(), cmds = [], seen = new Set();
  for (const { address, balance } of h.list) if (balance >= min) {
    seen.add(address); const old = Object.hasOwn(was, address) ? was[address] : null, next = merge(old, balance, min, now);
    if (next !== old) cmds.push(['HSET', 'fc:holds', address, J(next)]);
  }
  // before anyone loses their days, their own balance is read directly
  const gone = Object.keys(was).filter((a) => !seen.has(a)).slice(0, 20), now2 = await Promise.all(gone.map((a) => net.readTreasury(a)));
  gone.forEach((a, i) => { if (now2[i].twax !== null && now2[i].twax < min) cmds.push(['HDEL', 'fc:holds', a]); });
  cmds.push(['SET', 'fc:seen', J({ at: now, wallets: seen.size })]);
  for (let i = 0; i < cmds.length; i += 200) await store.tx(cmds.slice(i, i + 200));
  console.log(J({ faucet: 'holders', ok: true, all: h.list.length, enough: seen.size }));
  return { ok: true, wallets: seen.size };
}
// Reads one wallet from Xeris and compares it with the rules. Unknown is never turned into yes or no.
async function standing(address, rules) {
  const [t, saved, faucet, treasury] = await Promise.all([net.readTreasury(address), store.run('HGET', 'fc:holds', address), getWallet(), getTreasury()]);
  need(t.twax !== null && t.xrs !== null, 503, 'Xeris isn\'t answering right now, so your balance can\'t be checked. Try again in a minute.');
  const min = units(rules.holdTwax), xrs = units(rules.holdXrs), now = Date.now(), old = saved ? JSON.parse(saved) : null;
  let since = null;
  if (t.twax >= min) { const next = merge(old, t.twax, min, now); if (next !== old) await store.run('HSET', 'fc:holds', address, J(next)); since = next.since; } else if (old) await store.run('HDEL', 'fc:holds', address);
  const readyAt = since === null ? null : since + Number(rules.holdDays) * day();
  const team = { [ENV.creator]: 'The wallet that launched TWAX can\'t claim.', ...(treasury ? { [treasury]: 'The TWAX treasury can\'t claim.' } : {}), ...(faucet ? { [faucet]: 'The faucet\'s own wallet can\'t claim.' } : {}) };
  const s = { twax: String(t.twax), xrs: String(t.xrs), moreTwax: String(t.twax < min ? min - t.twax : 0n), moreXrs: String(t.xrs < xrs ? xrs - t.xrs : 0n), since, readyAt, blocked: Object.hasOwn(team, address) ? team[address] : null };
  return { ...s, ok: !s.blocked && s.moreTwax === '0' && s.moreXrs === '0' && readyAt !== null && now >= readyAt };
}
const missing = (s) => s.blocked || (s.moreTwax !== '0' ? `It holds ${text(s.twax)} TWAX, which isn't enough.` : s.moreXrs !== '0' ? `It holds ${text(s.xrs)} XRS, which isn't enough.` : 'It hasn\'t held enough TWAX for long enough.');

/* ---- what everyone can see ---- */
async function state() {
  const [{ rules }, cs, stop, wallet, stats] = await Promise.all([getRules(), all(), stopped(), getWallet(), store.hashAll('fc:paid')]);
  const bal = wallet ? await net.readTreasury(wallet) : null, one = units(rules.claimTwax);
  const owed = sum(cs.filter((c) => isClaim(c) && open(c) && c.pay?.state !== 'sent'));
  const left = units(rules.dailyTwax) - claimedToday(cs);
  const why = mode() === 'closed' ? 'closed' : stop ? 'paused' : !wallet ? 'unset' : bal.twax !== null && bal.twax - owed < one ? 'empty' : left < one ? 'limit' : null;
  return { rules, cs, stop, wallet, bal, left: left > 0n ? left : 0n, why, stats };
}
const WHY = { closed: 'The faucet hasn\'t opened yet.', paused: 'The faucet is paused by the team.', unset: 'The faucet isn\'t ready yet.', empty: 'The faucet is empty right now. Come back once the team has filled it.', limit: 'Today\'s limit has been reached. It starts again at midnight UTC.' };
const closedView = () => ({ mode: 'closed', open: false, why: WHY.closed, rules: PRESET });
async function overview() {
  const [s, seen] = await Promise.all([state(), store.getObj('fc:seen')]);
  return { mode: mode(), holders: seen ? { at: seen.at, enough: seen.wallets } : null, open: !s.why, reason: s.why, why: s.why ? WHY[s.why] : null, stopped: s.stop ? { at: s.stop.at, why: s.stop.why } : null, rules: s.rules, day: day(),
    today: { left: String(s.left), resetsAt: (today() + 1) * REAL_DAY }, waiting: s.cs.filter((c) => isClaim(c) && open(c)).length, paid: { count: Number(s.stats.count ?? 0), total: String(s.stats.total ?? 0) },
    latest: s.cs.filter((c) => isClaim(c) && c.status === 'paid').sort((a, b) => b.paidAt - a.paidAt).slice(0, 8).map((c) => ({ wallet: c.wallet, amount: c.amount, at: c.paidAt, sig: c.sig })) };
}

/* ---- claiming ---- */
const asked = (v) => (/^[\w-]{16}$/.test(v || '') ? v : 'none');
// The wallet signs a message, which proves who holds it and moves nothing.
async function ask(ctx, b) {
  need(await store.underLimit('fc:ask:' + ctx.ip, 30, 900), 429, 'Too many tries. Wait 15 minutes.');
  const address = net.realAddress(b.address); need(address, 400, 'The wallet didn\'t give a valid Xeris address.');
  const id = auth.newId(12), message = ['TWAX Faucet', '', 'This is my wallet. Please check it for the TWAX faucet. This is not a payment.', '', `Wallet: ${address}`, `Site: ${ctx.req.headers.host}`, `One-time code: ${auth.newId(18)}`].join('\n');
  await store.run('SET', 'fc:ask:' + id, J({ address, message }), 'EX', 600);
  return { ask: id, message };
}
async function prove(ctx, b) {
  need(await store.underLimit('fc:prove:' + ctx.ip, 30, 900), 429, 'Too many tries. Wait 15 minutes.');
  const k = 'fc:ask:' + asked(b.ask), a = await store.getObj(k); need(a, 409, 'That took too long. Connect again.');
  const sig = Buffer.from(String(b.signature || '').slice(0, 200), 'base64');
  need(txs.signedBy(a.address, Buffer.from(a.message), sig), 400, 'The wallet\'s signature doesn\'t match. Try again.');
  need(await store.run('GETDEL', k), 409, 'That was already used. Connect again.');
  return { token: auth.seal({ w: a.address, exp: Date.now() + 36e5 }, 'faucet'), address: a.address };
}
const holder = (b) => { const t = auth.open(b.token, 'faucet'); need(t && t.exp > Date.now(), 401, 'Connect your wallet again.'); return t.w; };
const mine = (c) => c && { n: c.n, at: c.at, amount: c.amount, status: c.status === 'paying' ? (c.pay?.state === 'sent' ? 'sending' : 'waiting') : c.status, sig: c.status === 'paid' ? c.sig : null, paidAt: c.paidAt || null, why: c.why || null };
async function turnOf(address) { const s = await store.run('HGET', 'fc:turn', address), t = s ? JSON.parse(s) : null; return { turn: t, claim: t ? await get(t.n) : null }; }
async function status(ctx, b) {
  need(await store.underLimit('fc:status:' + ctx.ip, 200, 600), 429, 'Too many requests. Wait a few minutes.');
  const address = holder(b); let { turn, claim } = await turnOf(address);
  if (claim?.pay?.state === 'sent' && claim.status === 'paying' && (await store.run('SET', 'fc:look:' + claim.n, '1', 'NX', 'EX', 5))) { await settle(claim); claim = await get(claim.n); turn = (await turnOf(address)).turn; }
  const s = await state(), busy = !!claim && open(claim), next = !busy && turn && turn.next > Date.now() ? turn.next : null;
  const st = await standing(address, s.rules);
  return { address, standing: st, claim: mine(claim), nextAt: next, can: st.ok && !busy && !next && !s.why, reason: s.why, why: s.why ? WHY[s.why] : null };
}
async function claim(ctx, b) {
  need(await store.underLimit('fc:claim:' + ctx.ip, 20, 600), 429, 'Too many tries. Wait 10 minutes.');
  const address = holder(b); need(await store.underLimit('fc:claimw:' + address, 10, 600), 429, 'Too many tries. Wait 10 minutes.');
  net._clear(); // never decide on a saved balance
  const s = await state(); need(!s.why, 409, WHY[s.why]);
  const [st, chain] = await Promise.all([standing(address, s.rules), net.readChain()]);
  need(st.ok, 409, st.blocked || (st.moreTwax !== '0' ? `You need ${text(st.moreTwax)} more TWAX.` : st.moreXrs !== '0' ? `You need ${text(st.moreXrs)} more XRS.` : 'You haven\'t held enough TWAX for long enough yet.'));
  need(chain.slot, 503, 'Xeris isn\'t answering right now. Nothing was claimed. Try again in a minute.');
  const made = await locked(async () => {
    const [{ turn, claim: old }, cs, { rules }, stop] = await Promise.all([turnOf(address), all(), getRules(), stopped()]);
    need(!stop, 409, WHY.paused);
    need(!old || !open(old), 409, 'You already have a claim waiting.');
    need(!turn || turn.next <= Date.now(), 409, 'You\'ve already claimed. Come back when your next claim opens.');
    const amount = units(rules.claimTwax); need(claimedToday(cs) + amount <= units(rules.dailyTwax), 409, WHY.limit);
    const n = Number(await store.run('INCR', 'fc:no')), now = Date.now();
    const c = { n, kind: 'claim', at: now, wallet: address, amount: String(amount), status: 'waiting', slot: chain.slot, tries: 0, held: { twax: st.twax, xrs: st.xrs, since: st.since }, pay: null };
    await store.tx([saveCmd(c), ['HSET', 'fc:turn', address, J({ n, at: now, next: now + Number(rules.everyDays) * day() })], ...act('system', 'faucet.claim', `Claim ${n}: ${address} asked for ${text(amount)} TWAX.`)]);
    return { c, first: !cs.some((x) => isClaim(x) && x.status === 'waiting') };
  });
  if (made.first) await notify.send(['Faucet: a claim is waiting. Approve it on the dashboard.']);
  return { n: made.c.n };
}

/* ---- payments ---- */
// Reads the faucet wallet's history, newest first, back to `slot`. Returns what `match` picks, or whether
// it really got that far. Null means it can't be read. The place can be saved and carried on from, so
// thousands of dust payments to the wallet can't hide an answer.
async function search(from, slot, match, at = null, pages = 3) {
  for (let i = 0; i < pages; i++) {
    const pg = await net.readHistory(from, at); if (!pg) return null;
    const hit = pg.rows.find(match); if (hit) return { hit };
    if (pg.rows.length && Number(pg.rows.at(-1).block_slot) < slot) return { end: true };
    at = pg.cursor; if (!at) return { at: null };
  }
  return { at };
}
const sameWay = (from, to, amount, slot, used) => (r) => r.from === from && r.to === to && /(^|:)(token_transfer|other)$/.test(r.tx_type) && String(r.amount) === String(amount) && Number(r.block_slot) >= slot && r.status === 'confirmed' && !used.has(r.signature);
const usedBy = (cs, but) => new Set(cs.filter((c) => c.n !== but).flatMap((c) => [c.sig, c.pay?.sig]).filter(Boolean));
// What happened to a payment. Null means it isn't certain yet, and nothing may be decided from that.
async function look(c, cs) {
  const p = c.pay, word = (s) => (s === 'confirmed' ? 'done' : s === 'failed' ? 'failed' : null);
  if (p.sig) {
    const t = await net.readTx(p.sig);
    if (t.tx) { const v = t.tx.from === p.from ? word(t.tx.status) : null, ix = t.tx.instructions; return v === 'done' && Array.isArray(ix) && !ix.every((i) => i.status === 'confirmed') ? null : v && { state: v, sig: p.sig }; }
    if (!t.missing) return null;
  }
  const chain = await net.readChain(), over = !!chain.slot && chain.slot > Math.max(p.slot + pay.LIFE, p.until || 0) + FINAL;
  const like = sameWay(p.from, c.wallet, c.amount, p.slot, usedBy(cs, c.n)), r = await search(p.from, p.slot, (x) => (p.sig && x.signature === p.sig) || like(x), over ? p.scan || null : null, over ? 3 : 1);
  if (!r) return null;
  if (r.hit) { const v = word(r.hit.status); return v && { state: v, sig: r.hit.signature }; }
  if (!over) return null;
  if (r.end) return { state: 'gone' };
  await locked(async () => { const now = await get(c.n); if (now?.pay?.id === p.id && now.status === 'paying') { now.pay.scan = r.at; await store.tx([saveCmd(now)]); } });
  return null;
}
const what = (c) => (isClaim(c) ? `Claim ${c.n}` : 'The return to the treasury');
const landed = (c, sig) => { Object.assign(c, { status: 'paid', sig, paidAt: Date.now(), said: null }); const by = c.pay?.by || 'system'; c.pay = null;
  return [saveCmd(c), ...(isClaim(c) ? [['HINCRBY', 'fc:paid', 'count', '1'], ['HINCRBY', 'fc:paid', 'total', c.amount]] : []), ...act(by, isClaim(c) ? 'faucet.paid' : 'faucet.returned', `${what(c)}: ${text(c.amount)} TWAX reached ${c.wallet}, confirmed on Xeris.`)]; };
// Back on the list, so it can be approved again. A return isn't kept: it is started again with a new code.
const back = (c, said) => { const by = c.pay?.by || 'system'; Object.assign(c, { status: isClaim(c) ? 'waiting' : 'cancelled', pay: null, said }); return [saveCmd(c), ...act(by, 'faucet.unpaid', `${what(c)} wasn't paid. ${said}`)]; };
async function settle(c0) {
  if (c0?.status !== 'paying') return c0?.status;
  const v = await look(c0, await all()); if (!v) return 'paying';
  return locked(async () => {
    const c = await get(c0.n); if (c?.status !== 'paying' || c.pay.id !== c0.pay.id) return c?.status;
    await store.tx(v.state === 'done' ? landed(c, v.sig) : back(c, v.state === 'failed' ? 'Xeris ran it, but it failed. Only the network fee was spent.' : 'It never reached Xeris.'));
    return c.status;
  });
}

/* ---- the dashboard ---- */
const linkKey = (ctx) => 'flink:' + auth.sessionId(ctx.req);
async function linkOf(ctx) { const [l, w] = await Promise.all([store.getObj(linkKey(ctx)), getWallet()]); return l && l.u === ctx.user.id && w && l.address === w ? w : null; }
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
async function canBe(address) {
  need(address !== (await getTreasury()), 409, 'That is the treasury. The faucet needs a separate wallet. Switch to it in your wallet app.');
  need(address !== ENV.creator, 409, 'That wallet launched TWAX. The faucet needs a separate wallet. Switch to it in your wallet app.');
}
const admin = {
  mode, payOn, linkOf, getWallet,
  async view(ctx) {
    const [watch, s, r, seen, held, treasury, link, linked] = await Promise.all([store.getObj('fc:audit'), state(), getRules(), store.getObj('fc:seen'), store.hashAll('fc:holds'), getTreasury(), store.getObj('fc:wallet'), linkOf(ctx)]);
    const min = units(r.rules.holdTwax), ready = Object.values(held).filter((h) => h && BigInt(h.low) >= min && Date.now() - h.since >= Number(r.rules.holdDays) * day()).length;
    const row = (c) => ({ n: c.n, kind: c.kind, at: c.at, wallet: c.wallet, amount: c.amount, status: c.status, sending: c.pay?.state === 'sent', by: c.pay?.by || c.by || null, payAt: c.pay?.at || null, held: c.held || null, still: isClaim(c) && open(c) ? !!held[c.wallet] && BigInt(held[c.wallet].low) >= min : null, sig: c.sig || null, paidAt: c.paidAt || null, why: c.why || null, said: c.said || null });
    const claims = s.cs.filter(isClaim), back_ = s.cs.find((c) => !isClaim(c) && open(c));
    return { at: Date.now(), mode: mode(), real: payOn(), open: !s.why, reason: s.why, why: s.why ? WHY[s.why] : null, stopped: s.stop, day: day(), rules: r.rules, version: r.version, isPreset: !!r.preset, by: r.by || null, fields: FIELDS, preset: preset(),
      wallet: s.wallet ? { address: s.wallet, by: link.by, twax: s.bal.twax, xrs: s.bal.xrs } : null, linked: !!linked, treasury, outside: watch && watch.from === s.wallet ? watch.odd : [], recording: seen ? { ...seen, ready } : null,
      waiting: claims.filter(open).sort((a, b) => a.n - b.n).map(row), done: claims.filter((c) => !open(c)).slice(0, 60).map(row), returning: back_ ? row(back_) : null, lastReturn: s.cs.filter((c) => !isClaim(c) && c.status === 'paid').map(row)[0] || null,
      today: { claimed: String(claimedToday(s.cs)), paid: String(paidToday(s.cs)), limit: String(units(r.rules.dailyTwax)) }, owed: String(sum(claims.filter(open))), paid: { count: Number(s.stats.count ?? 0), total: String(s.stats.total ?? 0) } };
  },
  // The faucet wallet proves itself the same way the treasury does: a one-time message, then only that wallet.
  async walletAsk(ctx, b) {
    const address = net.realAddress(b.address), now = await getWallet(); need(address, 400, 'The wallet didn\'t give a valid Xeris address.');
    await canBe(address); need(!now || now === address, 409, now ? `That isn't the faucet wallet. Switch to ${short(now)} in your wallet app, or remove the faucet wallet first.` : '');
    const message = `TWAX Operations\n\nThis is the TWAX faucet wallet and I want to connect it to the dashboard. This is not a payment.\n\nWallet: ${address}\nSite: ${ctx.req.headers.host}\nAdministrator: ${ctx.user.id}\nOne-time code: ${auth.newId(18)}`;
    await store.run('SET', 'fask:' + auth.sessionId(ctx.req), J({ address, message }), 'EX', 300);
    return { message, needsCode: !now };
  },
  async walletProve(ctx, b, freshCode) {
    const k = 'fask:' + auth.sessionId(ctx.req), a = await store.getObj(k); need(a, 409, 'That took too long. Connect again.');
    need(txs.signedBy(a.address, Buffer.from(a.message), Buffer.from(String(b.signature || '').slice(0, 200), 'base64')), 400, 'The wallet\'s signature doesn\'t match. Connect again.');
    const first = !(await getWallet()); if (first) await freshCode(ctx, b.code);
    need(await store.run('GETDEL', k), 409, 'That was already used. Connect again.');
    return locked(async () => {
      const w = await getWallet(); need(w ? w === a.address : first, 409, 'The faucet wallet just changed. Connect again.'); await canBe(a.address);
      await store.tx([['SET', linkKey(ctx), J({ u: ctx.user.id, address: a.address }), 'EX', 8 * 3600], ...(w ? [] : [['SET', 'fc:wallet', J({ address: a.address, by: ctx.user.id, at: Date.now() })]])]);
      return { address: a.address, first: !w };
    });
  },
  walletOff: (ctx) => store.run('DEL', linkKey(ctx)),
  walletForget: () => locked(async () => { need(!(await all()).some((c) => c.status === 'paying'), 409, 'A payment is still being checked. Wait for its result first.'); await store.run('DEL', 'fc:wallet'); }),
  // The treasury can't be made the same wallet as the faucet, whichever of them is set first.
  async treasury(a) { need(!a || a !== (await getWallet()), 409, 'That is the faucet wallet. The treasury has to be a different one.'); },
  async rules(b, by) {
    const r = readRules(b.rules); if (r.error) throw new Refuse(400, r.error, { field: r.field });
    return locked(async () => { const old = await getRules(); await store.run('SET', 'fc:rules', J({ version: old.version + 1, rules: r.rules, by, at: Date.now() })); return Object.keys(FIELDS).filter((k) => old.rules[k] !== r.rules[k]).map((k) => `${FIELDS[k].label}: ${Number(r.rules[k]).toLocaleString('en-US')} ${FIELDS[k].unit}`); });
  },
  outsideOk: async () => { const a = await store.getObj('fc:audit'); if (a) await store.run('SET', 'fc:audit', J({ ...a, odd: [] })); },
  stop: (b, by) => (b.on === true ? store.run('SET', 'fc:stop', J({ by, at: Date.now(), why: clean(b.why).slice(0, 200) })) : store.run('DEL', 'fc:stop')),
  decline: (b, by) => locked(async () => {
    const c = await get(b.id); need(c && isClaim(c), 404, 'That claim no longer exists.'); need(c.status === 'waiting', 409, c.status === 'paying' ? 'It is being paid right now, so it can\'t be declined.' : 'That claim is already finished.');
    const why = clean(b.why).slice(0, 160); Object.assign(c, { status: 'declined', why, by, endedAt: Date.now() });
    await store.tx([saveCmd(c), ['HSET', 'fc:turn', c.wallet, J({ n: c.n, at: c.at, next: Date.now() + day() })]]); // they can try again after a day
    return c;
  }),
  // Starts sending what's left to the treasury. The wallet still has to confirm it.
  giveBack: (by) => locked(async () => {
    const [treasury, cs, w] = await Promise.all([getTreasury(), all(), getWallet()]);
    need(w, 409, 'The faucet wallet isn\'t set.'); need(treasury, 409, 'The treasury address isn\'t set. Add it on the Treasury page first.'); need(treasury !== w, 409, 'The treasury and the faucet have to be different wallets.');
    need(!cs.some((c) => c.status === 'paying'), 409, 'A payment is still being checked. Wait for its result first.');
    const n = Number(await store.run('INCR', 'fc:no')), chain = await net.readChain(); need(chain.slot, 503, 'Xeris isn\'t answering right now. Try again in a minute.');
    const c = { n, kind: 'return', at: Date.now(), wallet: treasury, amount: '0', status: 'waiting', slot: chain.slot, tries: 0, by, pay: null };
    await store.tx([...cs.filter((x) => !isClaim(x) && x.status === 'waiting').map((x) => saveCmd({ ...x, status: 'cancelled' })), saveCmd(c)]); return { id: n };
  }),
  // Checks everything once more and writes the transaction for the wallet to confirm.
  async next(ctx, b) {
    need(payOn(), 409, 'Real payments are switched off here.');
    const from = await linkOf(ctx); need(from, 409, 'Connect the faucet wallet first.');
    let c = await get(b.id); need(c, 404, 'That claim no longer exists.');
    if (c.status === 'paying') { await settle(c); c = await get(b.id); need(c.status !== 'paying', 409, 'The last confirmation is still being checked. This can take up to 20 minutes, and nothing is sent twice.'); }
    need(c.status === 'waiting', 409, c.status === 'paid' ? 'This one is already paid.' : 'This one is already finished.');
    const hold = async () => { const s = await stopped(); need(!holds(s, c), 409, s?.everything ? 'Everything is paused.' : 'The faucet is paused.'); }; await hold();
    if (!isClaim(c)) { need(Date.now() - c.at < 9e5, 409, 'That took too long. Start the return again.'); need(c.wallet === (await getTreasury()), 409, 'The treasury address just changed. Start again.'); }
    net._clear(); // never decide on a saved balance
    const { rules } = await getRules(), cs0 = await all(), slow = 'Xeris isn\'t answering properly, so nothing was sent. Try again in a minute.';
    const [block, t, st, before] = await Promise.all([net.latestBlock(true), net.readTreasury(from), isClaim(c) ? standing(c.wallet, rules) : null,
      isClaim(c) ? search(from, c.slot, sameWay(from, c.wallet, c.amount, c.slot, usedBy(cs0, c.n)), null, c.tries ? 6 : 2) : { end: true }]);
    need(block && t.twax !== null && t.xrs !== null && before, 503, slow);
    if (before.hit) { await locked(async () => { const now = await get(c.n); if (now?.status === 'waiting') await store.tx(landed(now, before.hit.signature)); }); return { found: true }; } // someone already sent it from the wallet
    need(before.end || !c.tries, 503, 'The faucet wallet\'s history can\'t be read far enough back to be sure this wasn\'t paid already. Try again in a minute.');
    if (st) need(st.ok, 409, `This wallet doesn't qualify any more. ${missing(st)} You can decline it.`);
    const amount = isClaim(c) ? BigInt(c.amount) : t.twax, flying = sum(cs0.filter((x) => x.status === 'paying'));
    need(amount > 0n, 409, 'There is no TWAX in the faucet wallet.');
    need(t.twax - (isClaim(c) ? flying : 0n) >= amount, 409, 'There isn\'t enough TWAX in the faucet wallet. Top it up first.');
    need(t.xrs >= FEE, 409, 'The faucet wallet needs a little XRS for the network fee.');
    const list = txs.giveaway({ from, parts: [{ to: c.wallet, amount }] })[0], msg = txs.message(from, list, block.hash);
    return locked(async () => {
      const now = await get(c.n), cs = await all(); need(now?.status === 'waiting', 409, 'Someone else is already paying this one.'); await hold();
      if (isClaim(c)) { need(paidToday(cs, c.n) + amount <= units((await getRules()).rules.dailyTwax), 409, 'This would go over the daily limit. It starts again at midnight UTC.'); need(!cs.some((x) => !isClaim(x) && x.status === 'paying'), 409, 'The TWAX is being returned to the treasury right now.'); }
      else need(!cs.some((x) => x.status === 'paying'), 409, 'A payment is still being checked. Wait for its result first.');
      Object.assign(now, { status: 'paying', amount: String(amount), tries: now.tries + 1, said: null, pay: { id: auth.newId(9), from, state: 'asked', msg: msg.toString('base64'), slot: block.slot, until: null, sig: null, scan: null, at: Date.now(), by: ctx.user.id } });
      await store.tx([saveCmd(now)]);
      return { pay: now.pay.id, tx: txs.unsigned(msg).toString('base64'), amount: String(amount), to: c.wallet };
    });
  },
  // The wallet signed it. Check it, save it, and only then hand it to Xeris, once.
  async send(ctx, b) {
    const from = await linkOf(ctx); need(from, 409, 'Connect the faucet wallet first.'); need(payOn(), 409, 'Real payments are switched off here.');
    const raw = Buffer.from(typeof b.signed === 'string' ? b.signed.slice(0, 4000) : '', 'base64'), tip = await net.latestBlock();
    const c = await locked(async () => {
      const c = await get(b.id); need(c?.status === 'paying' && c.pay.id === b.pay, 409, 'That confirmation is no longer waiting.'); need(!c.pay.sig, 409, 'That one was already sent.'); need(c.pay.from === from, 409, 'The faucet wallet just changed.');
      need(!holds(await stopped(), c), 409, 'It was paused before this was sent, so nothing was sent.');
      const got = txs.readSigned(raw, Buffer.from(c.pay.msg, 'base64'));
      need(got, 400, 'The wallet signed something different from what we asked, so nothing was sent.');
      need(txs.signedBy(from, got.msg, got.sig), 400, 'The wallet\'s signature doesn\'t match, so nothing was sent. Check that the faucet wallet is the one selected in your wallet app.');
      if (got.newHash) { need(tip, 503, 'Xeris isn\'t answering properly, so nothing was sent. Try again in a minute.'); c.pay.msg = got.msg.toString('base64'); c.pay.until = tip.slot + pay.LIFE; } // the wallet picked a newer block, so it can go through for longer
      // Two equal payments to one wallet in the same block are the same transaction to Xeris, so it would pay
      // once. A signature can settle only one claim, so the second one waits for the next block.
      const sig = txs.b58(got.sig); if (usedBy(await all(), c.n).has(sig)) { const said = 'This wallet was paid a moment ago. Wait a few seconds and approve it again.'; await store.tx(back(c, said)); return { again: said }; }
      c.pay.sig = sig; c.pay.state = 'sent'; await store.tx([saveCmd(c)]); return c;
    });
    if (c.again) return { sent: false, said: c.again };
    const out = await net.submit(raw);
    if (out.state === 'refused') {
      const t = await net.readTx(c.pay.sig);
      if (!t.tx && t.missing) { await locked(async () => { const now = await get(c.n); if (now?.status === 'paying' && now.pay.id === c.pay.id) await store.tx(back(now, `Xeris refused it: ${out.text}`)); }); return { sent: false, said: out.text }; }
    }
    return { sent: true };
  },
  // The owner said no in the wallet, or it couldn't sign. Only possible while nothing has been sent.
  no: (b) => locked(async () => {
    const c = await get(b.id); need(c?.status === 'paying' && c.pay.id === b.pay && !c.pay.sig, 409, 'That one can\'t be taken back. We\'ll check it on Xeris.');
    await store.tx(back(c, b.text ? `The wallet said: ${String(b.text).replace(/[^\x20-\x7e]/g, ' ').slice(0, 160)}` : 'It was rejected in the wallet.'));
  }),
  async check(b) { const c = await get(b.id); need(c, 404, 'That claim no longer exists.'); const s = await settle(c), now = await get(b.id); return { state: s, sig: now.sig || null, said: now.said || null }; },
};

/* ---- watching the wallet itself ----
   The site can't stop someone who has the faucet wallet's key. It can notice within minutes: anything the
   wallet sends that the dashboard didn't start is shown there and told to the team. */
async function audit() {
  const from = await getWallet(); if (!from || !(await store.run('SET', 'fc:audited', '1', 'NX', 'EX', mode() === 'practice' ? 60 : 240))) return;
  const [was, pg, cs] = await Promise.all([store.getObj('fc:audit'), net.readHistory(from), all()]); if (!pg) return;
  const top = Math.max(0, ...pg.rows.map((r) => Number(r.block_slot) || 0));
  if (!was || was.from !== from) return store.run('SET', 'fc:audit', J({ from, base: top, told: [], odd: [] })); // starts from now
  const known = usedBy(cs), found = pg.rows.filter((r) => r.from === from && r.status === 'confirmed' && Number(r.block_slot) > was.base && !known.has(r.signature) && !was.told.includes(r.signature));
  const fresh = [...new Map(found.map((r) => [r.signature, r])).values()]; if (!fresh.length) return;
  const now = { ...was, told: [...fresh.map((r) => r.signature), ...was.told].slice(0, 400), odd: [...fresh.map((r) => ({ sig: r.signature, to: String(r.to || ''), amount: String(r.amount ?? ''), type: String(r.tx_type || '').replace(/^sent:/, '').slice(0, 40), at: Date.now() })), ...was.odd].slice(0, 5) };
  const words = `The faucet wallet sent ${fresh.length === 1 ? 'something' : `${fresh.length} things`} the dashboard didn't start. If it wasn't your team, someone else has that wallet. Move what's left to safety now.`;
  await store.tx([['SET', 'fc:audit', J(now)], ...act('system', 'faucet.outside', words)]); await notify.send([words]);
}

/* ---- keeping up ---- */
// Asked for by open pages and by the scheduled check. The live site records holders before the faucet
// opens, because nobody can have held for 7 days until that has run for 7 days.
async function touch(scheduled = false) {
  if (!store.ready() || !auth.secretOk() || (mode() === 'closed' && !scheduled)) return;
  const safe = (n, fn) => fn().catch((e) => console.error(J({ faucet: 'step.failed', step: n, kind: e.name, msg: String(e.message).slice(0, 160) })));
  await Promise.all([safe('record', () => record(scheduled)), safe('settle', async () => {
    if (!(await store.run('SET', 'fc:follow', '1', 'NX', 'EX', 8))) return;
    for (const c of (await all()).filter((x) => x.status === 'paying').sort((a, b) => a.pay.at - b.pay.at).slice(0, 4)) await settle(c);
  })]);
  await safe('audit', audit);
  if (scheduled) await safe('tidy', tidy);
}
// Finished claims older than 90 days leave the list. The activity log and Xeris keep what happened.
async function tidy() {
  const old = Date.now() - 90 * REAL_DAY, cs = (await all()).filter((c, i) => i >= 300 && !open(c) && c.at < old).slice(-300), cmds = [];
  for (const c of cs) cmds.push(['HDEL', 'fc:claims', String(c.n)]);
  if (cmds.length) await locked(() => store.tx(cmds));
}
async function alerts() {
  const a = [], add = (id, level, title, body) => a.push({ id: 'faucet:' + id, level, title, text: body });
  if (mode() !== 'practice') { const seen = await store.getObj('fc:seen'); if (seen && Date.now() - seen.at > 2 * 36e5) add('record', 'high', 'Faucet stopped recording holders', 'The holder list hasn\'t been read in full for 2 hours. Nobody loses their days, but new holders aren\'t counted.'); }
  if (mode() === 'closed') return a;
  const [{ rules }, cs, wallet] = await Promise.all([getRules(), all(), getWallet()]); if (!wallet) return a;
  const t = await net.readTreasury(wallet);
  if (t.twax !== null && t.twax < units(rules.lowTwax)) add('low', 'medium', 'Faucet is running low', `${text(t.twax / X * X)} TWAX is left. Top up the faucet wallet.`);
  if (t.xrs !== null && t.xrs < X / 10n) add('fees', 'medium', 'Faucet needs XRS for fees', `${text(t.xrs)} XRS is left. Each payment costs 0.001 XRS.`);
  const late = cs.filter((c) => isClaim(c) && c.status === 'waiting' && Date.now() - c.at > REAL_DAY).length;
  if (late) add('late', 'medium', 'Faucet claims are waiting', `${late === 1 ? 'One claim has' : `${late} claims have`} waited more than a day.`);
  return a;
}
module.exports = { mode, day, FIELDS, PRESET, preset, readRules, merge, closedView, overview, ask, prove, status, claim, touch, alerts, admin, _: { audit, record, settle, get, all } };
