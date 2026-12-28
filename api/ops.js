// The operations dashboard API: /api/ops?do=<action>
// Everything except sign-in and first-time setup needs a session, and every action checks the
// role on the server. Nothing here can sign or spend: for a real payment it writes the transaction,
// and the owner's wallet has to confirm it (api/_lib/pay.js). Real payments are off unless
// OPS_REAL_PAYMENTS is "on" in Vercel.
// Administrators act alone. Everyone else needs someone with the right role to approve.
const store = require('./_lib/store');
const auth = require('./_lib/auth');
const net = require('./_lib/net');
const sim = require('./_lib/sim');
const notify = require('./_lib/notify');
const node = require('./_lib/node');
const pay = require('./_lib/pay');
const txs = require('./_lib/tx');
const { ENV } = require('./_lib/xeris');
const http = require('./_lib/http');
const { Refuse, need, body, ipOf, calmer } = http;
const cr = require('./_lib/creators');
const fc = require('./_lib/faucet');
const { randomUUID } = require('node:crypto');

// Lets an open dashboard notice that a newer one has been published.
const BUILD = (process.env.VERCEL_GIT_COMMIT_SHA || 'local').slice(0, 7);
const DAY = 864e5;

function reply(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Vary', 'Cookie');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
}
const sameSite = (req) => http.sameSite(req, 'x-twax-ops', 'This request didn\'t come from the dashboard.');
const calm = calmer(process.env.VERCEL ? 40 : Number(process.env.OPS_TEST_ANON) || Infinity);
let claimed = false; // once set up, it stays set up

/* ---- activity log: saved together with the change it describes ---- */
const entry = (ctx, act, detail) => JSON.stringify({ id: ctx.rid, at: Date.now(), who: ctx.user?.id || ctx.who || 'system', role: ctx.user?.role || null, act, detail });
// these also go to the team's Telegram chat, if one is set up
const TELL = /^(faucet\.(wallet|rules|stop|return)|creators\.|alert\.|buyback\.|burn\.|give\.|policy\.|pause|resume|team\.|setup|signin\.burst)/;
const logCmds = (ctx, act, detail) => {
  if (TELL.test(act)) (ctx.notes ||= []).push(`${ctx.user?.id ? ctx.user.id + ': ' : ''}${detail}`);
  console.log(JSON.stringify({ ops: act, rid: ctx.rid, who: ctx.user?.id || ctx.who || 'system' }));
  return [['LPUSH', 'activity', entry(ctx, act, detail)], ['LTRIM', 'activity', 0, 4999]];
};
const tell = async (ctx) => { const n = ctx.notes || []; ctx.notes = []; if (n.length) await notify.send(n); };
const log = (ctx, act, detail) => store.tx(logCmds(ctx, act, detail));

// Sensitive actions ask for a fresh authenticator code, even when already signed in.
async function freshCode(ctx, code) {
  need(await store.underLimit(`code:${ctx.user.id}`, 8, 900), 429, 'Too many codes tried. Wait 15 minutes.');
  if (!(await auth.useCode(ctx.user, code))) { await log(ctx, 'code.wrong', 'A confirmation code was wrong or already used.'); throw new Refuse(400, 'That code is wrong or was already used. Wait for the next one.', { field: 'code' }); }
}
const allow = (ctx, what) => need(auth.can(ctx.user, what), 403, 'Your role can\'t do this.');

/* ---- shared reads ---- */
const getWallets = async () => { const s = (await store.getObj('wallets')) || {}; return { treasury: net.FIXED.treasury || s.treasury || null, validator: net.FIXED.validator || s.validator || null }; };
const readTreasury = async () => net.readTreasury((await getWallets()).treasury);
const getPause = () => store.getObj('pause');
const getPolicy = async () => (await store.getObj('policy')) || { version: 0, rules: sim.PRESET, preset: true };
const proposals = async () => Object.values(await store.hashAll('proposals')).filter(Boolean).sort((a, b) => b.at - a.at);
const withExpiry = (p) => (p.status === 'proposed' && Date.now() - p.at > DAY ? { ...p, status: 'expired' } : p);
const kindOf = (p) => p.kind || 'buyback';
// Practice and real buybacks are counted apart. A real one counts from the moment it might go through.
const approvedHistory = (ps, live) => ps.filter((p) => kindOf(p) === 'buyback' && !!p.live === !!live && (live ? p.status === 'paid' || p.unsure || p.steps?.some((s) => s.state === 'asked') : p.status === 'approved')).map((p) => ({ amountXrs: p.sim.amountXrs, at: p.decidedAt || p.at }));

const SOFT = new Set(['rpc', 'explorer', 'pool', 'treasury', 'stale']);
async function monitor() {
  const [chain, pool, treasury] = await Promise.all([net.readChain(), net.readPool(), readTreasury()]);
  const state = net.networkState(chain);
  let samples = [], open = {}, baseline = null;
  samples = await store.list('samples', 288);
  baseline = (await store.getObj('roster'))?.list || null;
  if (!baseline && chain.roster?.length) { baseline = chain.roster.map((v) => v.address); await store.run('SET', 'roster', JSON.stringify({ list: baseline, at: Date.now() }), 'NX'); }
  const old = [...samples].reverse().find((s) => s.pool && Date.now() - s.at <= DAY * 1.1);
  const oldP = [...samples].reverse().find((s) => s.price && Date.now() - s.at <= DAY * 1.1);
  const [prices, fails, lastTick, server, faucet] = await Promise.all([net.readPrices(), store.run('GET', 'fails'), store.run('GET', 'tick'), store.getObj('node'), fc.alerts()]);
  const alerts = net.alertsFor({ node: [...node.alerts(server), ...faucet], chain, state, pool, treasury, baseline, oldPoolXrs: old?.pool, oldPrice: oldP?.price, priceAt: prices.at(-1)?.[0], fails: Number(fails) || 0, lastTick: Number(lastTick) || 0 });
  // At most one saved reading every 5 minutes, whoever triggers it.
  if (await store.run('SET', 'sampled', '1', 'NX', 'EX', 290)) {
    open = await store.hashAll('alerts');
    const cmds = [['LPUSH', 'samples', JSON.stringify({ at: Date.now(), state: state.state, height: chain.height, age: chain.blockAgeSec, ms: chain.rpc.ok ? chain.rpc.ms : null, pool: pool.ok ? Number(pool.rx) / 1e9 : null, price: pool.priceXrs })], ['LTRIM', 'samples', 0, 2015]];
    const ctx = { who: 'system', rid: randomUUID() };
    for (const a of alerts) {
      const o = open[a.id];
      if (o?.told) continue;
      // a single missed answer is common, so these wait for a second bad check before anyone is told
      const told = !!o || !SOFT.has(a.id);
      open[a.id] = { since: o?.since || Date.now(), title: a.title, told };
      cmds.push(['HSET', 'alerts', a.id, JSON.stringify(open[a.id])], ...(told ? logCmds(ctx, 'alert.start', `${a.title}. ${a.text}`) : []));
    }
    for (const id of Object.keys(open)) if (!alerts.some((a) => a.id === id)) { cmds.push(['HDEL', 'alerts', id], ...(open[id]?.told ? logCmds(ctx, 'alert.end', `${open[id].title}: back to normal.`) : [])); delete open[id]; }
    await store.tx(cmds);
    await tell(ctx);
  } else open = await store.hashAll('alerts');
  return { server, chain, pool, treasury, state, samples, prices, lastTick: Number(lastTick) || null, alerts: alerts.map((a) => ({ ...a, since: open[a.id]?.since || Date.now() })) };
}
const poolView = (p) => ({ ok: p.ok, id: p.id, tokenId: p.tokenId, xrs: p.ok ? Number(p.rx) / 1e9 : null, twax: p.ok ? Number(p.rt) / 1e9 : null, feePct: p.ok ? p.feeBps / 100 : null, priceXrs: p.priceXrs, xrsUsd: p.xrsUsd, at: p.at });
const treasuryView = (t) => ({ set: t.set, address: t.address || null, xrs: t.xrs == null ? null : Number(t.xrs) / 1e9, twax: t.twax == null ? null : Number(t.twax) / 1e9 });

/* ---- the connected wallet, for this sign-in only ---- */
const linkKey = (ctx) => 'link:' + auth.sessionId(ctx.req);
async function linkOf(ctx) {
  const [l, w] = await Promise.all([store.getObj(linkKey(ctx)), getWallets()]);
  return l && l.u === ctx.user.id && w.treasury && l.address === w.treasury ? l.address : null; // stops counting if the treasury changes
}
const publicPay = (p) => (!p.live ? p : { ...p, steps: p.steps.map((s) => ({ n: s.n, state: s.state, part: s.part || null, sig: s.sig || null, said: s.said || null, by: s.by || null, good: s.good ?? null })) });

const KINDS = { buyback: 'buyback', burn: 'burn', give: 'giveaway' };
const AFTER = { later: 'Decide later', hold: 'Hold it', burn: 'Burn it', give: 'Give it away' };
async function runSim(input, live = false, more = {}) {
  const kind = input.kind || 'buyback';
  need(Object.hasOwn(KINDS, kind), 400, 'That request could not be read.');
  if (kind !== 'buyback') {
    const [treasury, policy, pause, extra] = await Promise.all([readTreasury(), getPolicy(), getPause(), kind === 'burn' ? net.readSupply() : net.readHolders()]);
    const base = { amountTwax: input.amountTwax, treasury, policy: policy.rules, paused: !!pause };
    const r = kind === 'burn' ? sim.burn({ ...base, supply: extra }) : sim.giveaway({ ...base, mode: input.mode, minHold: input.minHold, batch: input.batch, holders: extra, exclude: [treasury.address, ENV.creator] });
    need(!r.error, 400, r.error);
    if (r.parts) more.parts = r.parts;
    return { ...r.result, live, policyVersion: policy.version };
  }
  const amount = sim.parseUnits(input.amountXrs);
  const [pool, treasury, policy, pause, ps, official] = await Promise.all([net.readPool(), readTreasury(), getPolicy(), getPause(), proposals(), amount ? net.officialQuote(amount) : null]);
  const r = sim.simulate({ amountXrs: input.amountXrs, slippagePct: input.slippagePct, pool, treasury, policy: policy.rules, paused: !!pause, history: approvedHistory(ps, live), official });
  need(!r.error, 400, r.error);
  return { ...r.result, live, kind, after: Object.hasOwn(AFTER, String(input.after)) ? input.after : 'later', policyVersion: policy.version };
}
const gist = (s) => (s.kind === 'burn' ? `burn ${s.amountTwax} TWAX` : s.kind === 'give' ? `give ${s.amountTwax} TWAX to ${s.people} holders` : `spend ${s.amountXrs} XRS${s.after && s.after !== 'later' ? `, then ${AFTER[s.after].toLowerCase()}` : ''}`);

/* ---- one careful change to one real payment ---- */
const tally = (p) => (p.kind === 'give' ? `${p.steps.reduce((n, x) => n + (x.good?.length || 0), 0)} of ${p.sim.people} holders were paid` : p.steps.some((x) => x.good?.length && !x.skipped) ? 'The XRS is wrapped but not swapped. It is still in the wallet' : 'Nothing moved');
// true while a rejected or lost confirmation leaves nothing half done
const untouched = (p) => (p.steps.length === 1 || p.kind === 'buyback') && !p.steps.some((x) => x.good?.length && !x.skipped);
function end(ctx, p, status, words) { p.status = status; p.endedAt = Date.now(); (ctx.ended ||= []).push(...logCmds(ctx, `${p.kind}.${status}`, `REAL ${KINDS[p.kind]} ${p.id} ${words}.`)); }
// Looks for a step's transaction on the chain: by its signature if we have one, otherwise among the
// wallet's latest. Returns null when Xeris can't be read, so nothing is concluded from silence.
async function findPayment(p, i) {
  const s = p.steps[i], want = { from: p.wallet, n: s.n, first: s.first, exact: s.exact };
  const others = await proposals();
  if (s.sig && !others.some((q) => q.id !== p.id && q.steps?.some((x) => x.sig === s.sig))) {
    const t = await net.readTx(s.sig); if (!t.tx && !t.missing) return null;
    const v = t.tx && pay.judge(t.tx, want); if (v && v.state !== 'wrong') return v;
  }
  const seen = await net.recentFrom(p.wallet);
  if (!seen) return null;
  const msg = Buffer.from(s.msg, 'base64'), base = (t) => String(t).replace(/^(sent|received):/, '').split(':')[0];
  // a transaction that already belongs to another step or payment is never counted twice
  const used = new Set(others.flatMap((q) => (q.steps || []).filter((_, k) => q.id !== p.id || k !== i).map((x) => x.sig)));
  const all = seen.filter((r) => Number(r.block_slot) > s.slot && !used.has(r.signature))
    .map((r) => { const raw = txs.unb58(r.signature, 64); return { ...r, sig: r.signature, exact: !!raw && txs.signedBy(p.wallet, msg, raw) }; })
    .filter((r) => r.exact || base(r.tx_type) === base(s.first.type)).sort((a, b) => b.exact - a.exact);
  let maybe = all.length > 6 || seen.full > s.slot; // something we couldn't look at might be ours
  for (const r of all.slice(0, 6)) {
    const t = await net.readTx(r.sig);
    if (!t.tx && !t.missing) return null;
    if (!t.tx) { // too old for full details, so the wallet's own list is all that's left
      if (r.exact && s.n === 1 && ['confirmed', 'failed'].includes(r.status)) { s.sig = r.sig; s.exact = true; return r.status === 'confirmed' ? { state: 'done', good: [0] } : { state: 'failed', good: [] }; }
      maybe = true; continue;
    }
    const v = pay.judge(t.tx, { ...want, exact: r.exact });
    if (r.exact || !['unknown', 'wrong'].includes(v.state)) { s.sig = r.sig; s.exact = r.exact; return v.state === 'wrong' ? { state: 'unknown', maybe: true } : v; }
    if (v.state === 'unknown') maybe = true;
  }
  return { state: 'unknown', maybe };
}
async function payStep(ctx, b, change, anyWallet = false) {
  allow(ctx, 'solo');
  const id = String(b.id || ''), wallet = anyWallet ? null : await linkOf(ctx);
  const r = await store.withLock('proposals', async () => {
    const p = JSON.parse((await store.run('HGET', 'proposals', id)) || 'null');
    need(p?.live, 404, 'That payment no longer exists.');
    need(p.status === 'paying', 409, 'This payment is already finished.');
    need(anyWallet || wallet === p.wallet, 409, 'Connect the treasury wallet first.');
    const out = await change(p);
    await store.tx([['HSET', 'proposals', id, JSON.stringify(p)], ...(ctx.extra || []), ...(ctx.ended || [])]);
    return { ...out, payment: p.status };
  });
  need(r, 409, 'Still working on the last step. Try again.');
  return r;
}

/* ---- creating an account: used by first-time setup and by invites ---- */
function begin(kind, extra = {}) {
  const secret = auth.newTotp();
  return { secret, ticket: auth.seal({ kind, secret, exp: Date.now() + 15 * 60e3, ...extra }, 'enroll') };
}
async function finish(b, kind) {
  const t = auth.open(b.ticket, 'enroll');
  need(t && t.kind === kind && t.exp > Date.now(), 400, 'This page timed out. Start again.');
  const id = auth.cleanName(b.username);
  if (!auth.NAME.test(id)) throw new Refuse(400, 'Use 3 to 32 letters, numbers, dots or dashes for the username.', { field: 'username' });
  const bad = auth.passwordProblem(b.password, id);
  if (bad) throw new Refuse(400, bad, { field: 'password' });
  const step = auth.matchStep(t.secret, b.code);
  if (!step) throw new Refuse(400, 'That code doesn\'t match. Check that your phone sets its time automatically.', { field: 'code' });
  return { t, step, make: async (role) => ({ id, role, hash: await auth.hashPassword(b.password), totp: auth.seal(t.secret, 'totp:' + id), ver: 1, createdAt: Date.now() }) };
}

const GET = {
  async session(ctx) {
    const missing = [];
    if (!store.ready()) missing.push('storage');
    if (!auth.secretOk()) missing.push('OPS_SECRET');
    if (missing.length) return { ready: false, missing };
    claimed ||= !!(await store.run('GET', 'claimed'));
    return { ready: true, needsSetup: !claimed, setupCode: claimed ? undefined : auth.setupOk(), user: ctx.user ? auth.publicUser(ctx.user) : null, env: process.env.VERCEL_ENV || 'local' };
  },
  async overview() {
    const m = await monitor();
    const { roster, blocks, ...c } = m.chain;
    return { at: m.chain.at, state: m.state, alerts: m.alerts, chain: { ...c, producers: roster ? { total: roster.length, active: roster.filter((v) => v.recent).length } : null },
      blocks: blocks.slice(0, 48).map((b) => ({ slot: b.slot, at: b.at, by: roster ? roster.findIndex((v) => v.address === b.by) : -1, tx: b.tx })),
      pool: poolView(m.pool), prices: m.prices, watch: { telegram: notify.ready(), lastTick: m.lastTick }, history: m.samples.map(({ at, state, ms }) => ({ at, state, ms })), node: node.view(m.server) };
  },
  async trades() { const t = await net.readTrades(); return { at: Date.now(), known: t.ok, total: t.total || null, trades: t.list }; },
  async validator() {
    const [chain, server, hasKey, w] = await Promise.all([net.readChain(), store.getObj('node'), store.run('GET', 'nodekey'), getWallets()]);
    return { at: chain.at, twax: await net.twaxValidator(chain, w.validator, node.steps(server, !!hasKey)), server: node.view(server), hasKey: !!hasKey, fixed: !!net.FIXED.validator, roster: chain.roster, window: chain.blocks.length };
  },
  async buybacks(ctx) {
    const [pool, treasury, policy, pause, ps, linked] = await Promise.all([net.readPool(), readTreasury(), getPolicy(), getPause(), proposals(), linkOf(ctx)]);
    const proof = await store.getObj('proof');
    return { at: Date.now(), pool: poolView(pool), treasury: treasuryView(treasury), policy, pause, fields: sim.POLICY, preset: sim.PRESET, fixed: !!net.FIXED.treasury, proposals: ps.slice(0, 50).map(withExpiry).map(publicPay), real: pay.on(), linked: !!linked, live: false,
      gate: [
        { label: 'Token and pool confirmed on Xeris mainnet', done: pool.ok, note: pool.ok ? 'Checked live just now.' : 'The pool can\'t be read right now.' },
        { label: 'Spending rules saved', done: !policy.preset, note: policy.preset ? 'The preset rules are on. The owner still has to agree them.' : `Version ${policy.version}, saved by ${policy.by}.` },
        { label: 'Treasury wallet chosen', done: treasury.set, note: treasury.set ? 'The address is saved.' : 'The owner decides which wallet pays.' },
        { label: 'Owner proved it\'s their wallet', done: !!proof && proof.address === treasury.address, note: proof && proof.address === treasury.address ? `Proved by ${proof.by}, by signing with the wallet.` : 'Press Connect wallet in the Xeris Wallet app.' },
        { label: 'Who can act is decided', done: true, note: 'Administrators act alone, within the rules. Everyone else needs an approval.' },
        { label: 'What happens to bought TWAX', done: false, note: 'Hold, burn or give away can be picked on each buyback. The owner still has to agree the plan.' },
        { label: 'Independent security check', done: false, note: 'Someone who didn\'t build this has to test it.' },
        { label: 'Real payments switched on', done: pay.on(), note: pay.on() ? 'On. The wallet still has to confirm every payment.' : 'Off. This can only be changed in Vercel.' },
      ] };
  },
  creators: () => cr.admin.view(),
  faucet: (ctx) => fc.admin.view(ctx),
  async activity(ctx) { allow(ctx, 'activity'); return { items: await store.list('activity', 100, Math.min(4900, Math.max(0, Number(ctx.url.searchParams.get('from')) || 0))) }; },
  async team(ctx) {
    allow(ctx, 'team');
    const inv = Object.values(await store.hashAll('invites')).filter((i) => i && i.exp > Date.now());
    const seen = await store.hashAll('seen');
    return { users: Object.values(await store.hashAll('users')).filter(Boolean).map((u) => ({ ...auth.publicUser(u), lastSeen: seen[u.id] || null })).sort((a, b) => a.createdAt - b.createdAt), invites: inv.map(({ id, role, exp, by }) => ({ id, role, roleName: auth.ROLES[role].name, exp, by })), roles: Object.entries(auth.ROLES).map(([id, r]) => ({ id, name: r.name })) };
  },
};

const OPEN_POST = {
  async 'setup-start'(ctx, b) {
    need(await store.underLimit('setup:' + ctx.ip, 6, 900), 429, 'Too many tries. Wait 15 minutes.');
    need(await store.underLimit('setup:all', 30, 3600), 429, 'Too many tries. Wait an hour.');
    need(!(await store.run('GET', 'claimed')), 409, 'The dashboard is already set up. Sign in instead.');
    if (!auth.setupMatches(b.setupCode)) throw new Refuse(400, 'That setup code doesn\'t match the one saved in Vercel.', { field: 'setupCode' });
    return begin('setup');
  },
  async 'setup-finish'(ctx, b, res) {
    const f = await finish(b, 'setup');
    const user = await f.make('admin');
    need(await store.run('SET', 'claimed', user.id, 'NX'), 409, 'The dashboard is already set up. Sign in instead.');
    ctx.user = user;
    try { await store.tx([['HSET', 'users', user.id, JSON.stringify(user)], ['SET', `totp:${user.id}:${f.step}`, '1', 'EX', 180], ...logCmds(ctx, 'setup', 'Dashboard set up. First administrator created.')]); } catch (e) { await store.run('DEL', 'claimed').catch(() => {}); throw e; }
    await auth.startSession(res, user);
    return { user: auth.publicUser(user) };
  },
  async 'invite-start'(ctx, b) {
    need(await store.underLimit('inv:' + ctx.ip, 20, 900), 429, 'Too many tries. Wait 15 minutes.');
    const id = auth.sha(String(b.token || '')).slice(0, 24);
    const inv = JSON.parse((await store.run('HGET', 'invites', id)) || 'null');
    need(inv && inv.exp > Date.now(), 400, 'This invite has expired or was already used. Ask for a new one.');
    return { ...begin('invite', { inv: id }), role: auth.ROLES[inv.role].name };
  },
  async 'invite-finish'(ctx, b, res) {
    const f = await finish(b, 'invite');
    const made = await store.withLock('users', async () => {
      const inv = JSON.parse((await store.run('HGET', 'invites', f.t.inv)) || 'null');
      need(inv && inv.exp > Date.now(), 400, 'This invite has expired or was already used. Ask for a new one.');
      const id = auth.cleanName(b.username);
      if (await auth.getUser(id)) throw new Refuse(409, 'That username is taken.', { field: 'username' });
      const user = await f.make(inv.role);
      ctx.user = user;
      await store.tx([['HDEL', 'invites', f.t.inv], ['HSET', 'users', id, JSON.stringify(user)], ['SET', `totp:${id}:${f.step}`, '1', 'EX', 180], ...logCmds(ctx, 'team.joined', `${id} joined as ${auth.ROLES[inv.role].name}.`)]);
      return user;
    });
    need(made, 409, 'Someone else is changing the team. Try again.');
    await auth.startSession(res, made);
    return { user: auth.publicUser(made) };
  },
  async login(ctx, b, res) {
    const id = auth.cleanName(b.username).slice(0, 64);
    const known = auth.knownDevice(ctx.req, id), wait = 'Too many tries. Wait 15 minutes, then try again.';
    need(await store.underLimit('login:ip:' + ctx.ip, 20, 900), 429, wait);
    need(await store.underLimit(`login:${id}:${ctx.ip}`, 8, 900), 429, wait);
    need(await store.underLimit(known ? 'login:d:' + known : 'login:u:' + id, known ? 15 : 40, 900), 429, wait);
    const user = auth.NAME.test(id) ? await auth.getUser(id) : null;
    const pass = await auth.checkPassword(typeof b.password === 'string' ? b.password.slice(0, 200) : '', user?.hash); // takes the same time for unknown names
    const good = pass && (await auth.useCode(user, b.code));
    ctx.who = user ? id : 'unknown';
    if (!good) {
      const [n] = await store.tx([['INCR', 'fails'], ['EXPIRE', 'fails', 900, 'NX']]);
      if (Number(n) === 5) await log(ctx, 'signin.burst', '5 failed sign-ins in 15 minutes. If it wasn\'t your team, someone may be guessing passwords.');
      await log(ctx, 'signin.failed', `Failed sign-in${user ? ` for ${id}` : ' with an unknown username'}.`); throw new Refuse(401, 'The username, password or code is wrong. Codes work once, so wait for a new one.'); }
    ctx.user = user;
    if (!known) (ctx.notes ||= []).push(`${id} signed in on a phone or browser that wasn't used before. If it wasn't them, remove their account now.`);
    await auth.endSession(ctx.req, res);
    await auth.startSession(res, user);
    await store.tx([['HSET', 'seen', id, String(Date.now())], ...logCmds(ctx, 'signin', known ? 'Signed in.' : 'Signed in on a phone or browser that wasn\'t used before.')]);
    return { user: auth.publicUser(user) };
  },
};

// changes one user under a lock, and signs them out everywhere
const changeUser = async (ctx, id, act, detail, fn) => {
  const r = await store.withLock('users', async () => {
    const all = await store.hashAll('users');
    const u = Object.hasOwn(all, id) ? all[id] : null;
    need(u, 404, 'That person isn\'t on the team.');
    const next = fn(u);
    const admins = Object.values({ ...all, [id]: next }).filter((x) => x?.role === 'admin').length;
    need(admins >= 1, 409, 'Keep at least one administrator.');
    // someone who is removed or stops being an administrator can't leave a way back in
    const theirs = next?.role === 'admin' ? [] : Object.values(await store.hashAll('invites')).filter((i) => i?.by === id).map((i) => ['HDEL', 'invites', i.id]);
    await store.tx([next ? ['HSET', 'users', id, JSON.stringify({ ...next, ver: u.ver + 1 })] : ['HDEL', 'users', id], ...theirs, ...logCmds(ctx, act, detail)]);
    return true;
  });
  need(r, 409, 'Someone else is changing the team. Try again.');
};

const POST = {
  async logout(ctx, b, res) { await auth.endSession(ctx.req, res); await log(ctx, 'signout', 'Signed out.'); return {}; },
  async 'logout-all'(ctx, b, res) { await changeUser(ctx, ctx.user.id, 'signout.all', 'Signed out on every device.', (u) => u); await auth.endSession(ctx.req, res); return {}; },
  async password(ctx, b, res) {
    need(await store.underLimit('pw:' + ctx.user.id, 6, 900), 429, 'Too many tries. Wait 15 minutes.');
    if (!(await auth.checkPassword(typeof b.current === 'string' ? b.current.slice(0, 200) : '', ctx.user.hash))) { await log(ctx, 'password.wrong', 'Tried to change their password, but the current one was wrong.'); throw new Refuse(400, 'That isn\'t your current password.', { field: 'current' }); }
    const bad = auth.passwordProblem(b.password, ctx.user.id) || (b.password === b.current ? 'Pick a password you haven\'t used here.' : null);
    if (bad) throw new Refuse(400, bad, { field: 'password' });
    await freshCode(ctx, b.code);
    const hash = await auth.hashPassword(b.password);
    await changeUser(ctx, ctx.user.id, 'team.password', 'Changed their password. Every other device was signed out.', (u) => ({ ...u, hash }));
    await auth.startSession(res, await auth.getUser(ctx.user.id));
    return {};
  },
  async simulate(ctx, b) { return { sim: await runSim(b) }; },
  async propose(ctx, b) {
    allow(ctx, 'propose');
    need(!(await getPause()), 409, 'Everything is paused.');
    need(/^[A-Za-z0-9_-]{8,64}$/.test(b.key || ''), 400, 'That request could not be read.');
    const note = String(b.note || '').trim().slice(0, 280);
    // the same tap sent twice makes one proposal
    const id = auth.newId(6);
    if (!(await store.run('SET', `idem:${ctx.user.id}:${b.key}`, id, 'NX', 'EX', 86400))) return { id: await store.run('GET', `idem:${ctx.user.id}:${b.key}`), repeated: true };
    const solo = auth.can(ctx.user, 'solo'); // administrators don't wait for anyone, but the rules still apply
    const save = async () => {
      const s = await runSim(b); // worked out again here, never taken from the browser
      if (s.verdict === 'blocked') { await log(ctx, `${s.kind}.blocked`, `Tried to ${gist(s)}, but a rule blocked it: ${s.checks.filter((c) => c.state === 'fail').map((c) => c.label.toLowerCase()).join(', ')}.`); throw new Refuse(409, 'A rule blocks this. Change the amount and try again.'); }
      const now = Date.now();
      const p = { id, at: now, by: ctx.user.id, kind: s.kind, status: solo ? 'approved' : 'proposed', live: false, note, sim: s, txHash: null, ...(solo ? { decidedBy: ctx.user.id, decidedAt: now } : {}) };
      await store.tx([['HSET', 'proposals', id, JSON.stringify(p)], ...(solo ? logCmds(ctx, `${s.kind}.approved`, `Practice ${KINDS[s.kind]} ${id} done: ${gist(s)}. Nothing moved.`) : logCmds(ctx, `${s.kind}.proposed`, `Practice ${KINDS[s.kind]} ${id} is waiting for approval: ${gist(s)}.`))]);
      return { id, done: solo };
    };
    try {
      if (!solo) return await save();
      const r = await store.withLock('proposals', save); // one at a time, so the daily limits can't be passed by tapping twice
      need(r, 409, 'Another one is being saved. Try again.');
      return r;
    } catch (e) { await store.run('DEL', `idem:${ctx.user.id}:${b.key}`).catch(() => {}); throw e; }
  },
  async decide(ctx, b) {
    const id = String(b.id || ''), d = b.decision;
    need(['approve', 'reject', 'cancel'].includes(d), 400, 'That request could not be read.');
    if (d === 'cancel') allow(ctx, 'propose'); else allow(ctx, 'approve');
    const read = async () => { const p = JSON.parse((await store.run('HGET', 'proposals', id)) || 'null'); need(p, 404, 'That simulation no longer exists.'); return withExpiry(p); };
    const p0 = await read();
    need(p0.status === 'proposed', 409, `This one is already ${p0.status}.`);
    if (d === 'cancel') need(p0.by === ctx.user.id, 403, 'Only the person who proposed it can cancel it.');
    else need(p0.by !== ctx.user.id || auth.can(ctx.user, 'solo'), 403, 'You proposed this, so someone else has to decide.');
    if (d === 'approve') { need(!(await getPause()), 409, 'Everything is paused.'); if (!auth.can(ctx.user, 'solo')) await freshCode(ctx, b.code); }
    const ok = await store.withLock('proposals', async () => {
      const p = await read();
      need(p.status === 'proposed', 409, `This one is already ${p.status}.`);
      const next = { ...p, status: { approve: 'approved', reject: 'rejected', cancel: 'cancelled' }[d], decidedBy: ctx.user.id, decidedAt: Date.now() };
      if (d === 'approve') {
        const s = await runSim(p.sim); // prices and limits may have changed since it was proposed
        need(s.verdict !== 'blocked', 409, 'The market or the limits changed, and a rule now blocks this. Ask for a new simulation.');
        need(kindOf(p) !== 'buyback' || Number(s.twaxOut) >= Number(p.sim.minTwaxOut), 409, 'The price moved past the slippage limit. Ask for a new simulation.');
        next.simAtApproval = s;
      }
      await store.tx([['HSET', 'proposals', id, JSON.stringify(next)], ...logCmds(ctx, `${kindOf(p)}.${next.status}`, `Practice ${KINDS[kindOf(p)]} ${id}: ${next.status}. Nothing moved.`)]);
      return true;
    });
    need(ok, 409, 'Someone else is deciding right now. Try again.');
    return {};
  },
  async 'test-alert'(ctx) {
    allow(ctx, 'team');
    need(notify.ready(), 409, 'Telegram isn\'t set up in Vercel yet.');
    need(await store.underLimit('testalert', 5, 600), 429, 'Too many tests. Wait 10 minutes.');
    need(await notify.send([`Test alert from ${ctx.user.id}. If you can read this, alerts work.`]), 502, 'Telegram refused the message. Check the bot token and chat ID, and that you pressed Start in the bot.');
    await log(ctx, 'alerts.test', 'Sent a test alert to Telegram.');
    return {};
  },
  /* ---- the creator economy: settings and safety only. Nobody here can change a vote or a deposit ---- */
  async 'cr-rules'(ctx, b) { allow(ctx, 'policy'); await freshCode(ctx, b.code); await cr.admin.rules(b, ctx.user.id); await log(ctx, 'creators.rules', 'Changed the rules for new creator applications.'); return {}; },
  async 'cr-address'(ctx, b) { allow(ctx, 'team'); await freshCode(ctx, b.code); const a = await cr.admin.address(b); await log(ctx, 'creators.address', `The voting address is now ${a}.`); return {}; },
  async 'cr-dev'(ctx, b) {
    allow(ctx, 'solo'); await freshCode(ctx, b.code);
    const r = await cr.admin.dev(b, ctx.user.id);
    await log(ctx, 'creators.dev', { waiting: `Asked to make ${r.address} the ${r.what}. A different administrator has to confirm it.`, changed: `The ${r.what} is now ${r.address}.`, cancelled: `Cancelled the ${r.what} change.` }[r.state]);
    return { state: r.state };
  },
  async 'cr-hide'(ctx, b) { allow(ctx, 'solo'); await cr.admin.hide(b); await log(ctx, 'creators.hide', `${b.on === true ? 'Hid' : 'Showed'} the text of project ${Number(b.n)}.`); return {}; },
  async 'cr-note'(ctx, b) { allow(ctx, 'solo'); await cr.admin.note(b); await log(ctx, 'creators.hide', `${b.on === true ? 'Hid' : 'Showed'} a comment on project ${Number(b.n)}.`); return {}; },
  async 'cr-active'(ctx, b) { allow(ctx, 'solo'); await cr.admin.active(b); await log(ctx, 'creators.active', `${b.on === true ? 'Resumed' : 'Paused'} payments to project ${Number(b.n)}.`); return {}; },
  async 'cr-stop'(ctx, b) { allow(ctx, b.on === true ? 'pause' : 'resume'); if (b.on !== true) await freshCode(ctx, b.code); await cr.admin.stop(b, ctx.user.id); await log(ctx, 'creators.stop', b.on === true ? 'Paused the creator economy.' : 'Resumed the creator economy.'); return {}; },
  async 'cr-end'(ctx, b) { allow(ctx, 'solo'); await cr.admin.end(b); await log(ctx, 'creators.end', `Ended the test vote on project ${Number(b.n)} early.`); return {}; },
  /* ---- the faucet: claims wait here until an administrator pays them from the faucet wallet ---- */
  async 'fc-ask'(ctx, b) { allow(ctx, 'solo'); return fc.admin.walletAsk(ctx, b); },
  async 'fc-prove'(ctx, b) { allow(ctx, 'solo'); const r = await fc.admin.walletProve(ctx, b, freshCode); await log(ctx, 'faucet.wallet', r.first ? `Connected ${r.address}. It is now the faucet wallet.` : 'Connected the faucet wallet and proved they hold it.'); return { address: r.address }; },
  async 'fc-off'(ctx) { await fc.admin.walletOff(ctx); return {}; },
  async 'fc-forget'(ctx, b) { allow(ctx, 'solo'); await freshCode(ctx, b.code); await fc.admin.walletForget(); await log(ctx, 'faucet.wallet', 'Removed the faucet wallet.'); return {}; },
  async 'fc-rules'(ctx, b) { allow(ctx, 'solo'); await freshCode(ctx, b.code); const l = await fc.admin.rules(b, ctx.user.id); await log(ctx, 'faucet.rules', `Saved the faucet settings. ${l.join('; ') || 'Nothing changed'}.`); return {}; },
  async 'fc-stop'(ctx, b) { allow(ctx, b.on === true ? 'pause' : 'resume'); if (b.on !== true) await freshCode(ctx, b.code); await fc.admin.stop(b, ctx.user.id); await log(ctx, 'faucet.stop', b.on === true ? 'Paused the faucet.' : 'Resumed the faucet.'); return {}; },
  async 'fc-decline'(ctx, b) { allow(ctx, 'approve'); const c = await fc.admin.decline(b, ctx.user.id); await log(ctx, 'faucet.declined', `Declined claim ${c.n}.${c.why ? ` Reason: ${c.why}` : ''}`); return {}; },
  async 'fc-return'(ctx, b) { allow(ctx, 'solo'); need(await fc.admin.linkOf(ctx), 409, 'Connect the faucet wallet first.'); need(fc.admin.payOn(), 409, 'Real payments are switched off here.'); await freshCode(ctx, b.code); const r = await fc.admin.giveBack(ctx.user.id); await log(ctx, 'faucet.return', 'Started returning what\'s left in the faucet to the treasury. Waiting for the wallet.'); return r; },
  async 'fc-outside'(ctx) { allow(ctx, 'solo'); await fc.admin.outsideOk(); await log(ctx, 'faucet.outside', 'Said the payments made outside the dashboard were the team\'s own.'); return {}; },
  async 'fc-next'(ctx, b) { allow(ctx, 'solo'); return fc.admin.next(ctx, b); },
  async 'fc-send'(ctx, b) { allow(ctx, 'solo'); return fc.admin.send(ctx, b); },
  async 'fc-no'(ctx, b) { allow(ctx, 'solo'); await fc.admin.no(b); return {}; },
  async 'fc-check'(ctx, b) { allow(ctx, 'solo'); return fc.admin.check(b); },
  // Saves a public address only. A private key or seed phrase is never asked for and would be refused.
  async wallet(ctx, b) {
    allow(ctx, 'team');
    need(b.which === 'treasury' || b.which === 'validator', 400, 'That request could not be read.');
    need(!net.FIXED[b.which], 409, 'This address is set in Vercel. Change it there.');
    const raw = String(b.address || '').trim(), address = raw ? net.realAddress(raw) : null;
    if (raw && !address) throw new Refuse(400, /\s/.test(raw) || raw.length > 60 ? 'That isn\'t a public address. Never paste a seed phrase or private key here.' : 'That isn\'t a valid Xeris address. Copy it again from the wallet.', { field: 'address' });
    if (b.which === 'treasury') { await cr.admin.treasury(address); await fc.admin.treasury(address); }
    await freshCode(ctx, b.code);
    const ok = await store.withLock('wallets', async () => {
      const old = (await store.getObj('wallets')) || {};
      await store.tx([['SET', 'wallets', JSON.stringify({ ...old, [b.which]: address })], ...logCmds(ctx, 'team.wallet', address ? `The ${b.which} address is now ${address}.` : `The ${b.which} address was removed.`)]);
      return true;
    });
    need(ok, 409, 'Someone else is changing this. Try again.');
    return {};
  },
  // Connect wallet, step 1: check it's the right wallet and give it a one-time message to sign.
  async 'wallet-ask'(ctx, b) {
    allow(ctx, 'solo');
    const address = net.realAddress(b.address), { treasury } = await getWallets();
    need(address, 400, 'The wallet didn\'t give a valid Xeris address.');
    if (treasury && treasury !== address) { await log(ctx, 'team.wallet', `Refused a wallet that isn't the treasury: ${address}.`); throw new Refuse(409, `That isn't the treasury wallet. Switch to ${treasury.slice(0, 4)}…${treasury.slice(-4)} in your wallet app, or change the treasury address first.`); }
    const message = `TWAX Operations\n\nI control this wallet and want to connect it to the TWAX dashboard. This is not a payment.\n\nWallet: ${address}\nSite: ${ctx.req.headers.host}\nAdministrator: ${ctx.user.id}\nOne-time code: ${auth.newId(18)}`;
    await store.run('SET', 'ask:' + auth.sessionId(ctx.req), JSON.stringify({ address, message }), 'EX', 300);
    return { message, needsCode: !treasury };
  },
  // Step 2: the signature proves who holds the wallet. The first wallet connected becomes the treasury.
  async 'wallet-prove'(ctx, b) {
    allow(ctx, 'solo');
    const k = 'ask:' + auth.sessionId(ctx.req), a = await store.getObj(k);
    need(a, 409, 'That took too long. Connect again.');
    const sig = Buffer.from(String(b.signature || '').slice(0, 200), 'base64');
    need(txs.signedBy(a.address, Buffer.from(a.message), sig), 400, 'The wallet\'s signature doesn\'t match. Connect again.');
    console.log(JSON.stringify({ ops: 'wallet.can', methods: (Array.isArray(b.methods) ? b.methods : []).slice(0, 40).map((x) => String(x).replace(/[^\w.]/g, '').slice(0, 40)) }));
    const first = !(await getWallets()).treasury;
    if (first) { await cr.admin.treasury(a.address); await fc.admin.treasury(a.address); await freshCode(ctx, b.code); }
    need(await store.run('GETDEL', k), 409, 'That was already used. Connect again.');
    const ok = await store.withLock('wallets', async () => {
      const w = await getWallets(), old = (await store.getObj('wallets')) || {};
      need(w.treasury ? w.treasury === a.address : first, 409, 'The treasury address just changed. Connect again.');
      const c = [['SET', linkKey(ctx), JSON.stringify({ u: ctx.user.id, address: a.address }), 'EX', 8 * 3600], ['SET', 'proof', JSON.stringify({ address: a.address, by: ctx.user.id, at: Date.now() })]];
      if (!w.treasury) c.push(['SET', 'wallets', JSON.stringify({ ...old, treasury: a.address })]);
      await store.tx([...c, ...logCmds(ctx, 'team.wallet', w.treasury ? 'Connected the treasury wallet and proved they hold it.' : `Connected ${a.address}. It is now the treasury wallet.`)]);
      return true;
    });
    need(ok, 409, 'Someone else is changing this. Try again.');
    return { address: a.address };
  },
  async 'wallet-off'(ctx) { await store.run('DEL', linkKey(ctx)); return {}; },

  /* ---- real payments ---- */
  async 'pay-start'(ctx, b) {
    allow(ctx, 'solo');
    need(pay.on(), 409, 'Real payments are switched off.');
    need(!(await getPause()), 409, 'Everything is paused.');
    need(/^[A-Za-z0-9_-]{8,64}$/.test(b.key || ''), 400, 'That request could not be read.');
    const wallet = await linkOf(ctx);
    need(wallet, 409, 'Connect the treasury wallet first.');
    const r = await store.withLock('proposals', async () => {
      const ps = await proposals();
      const again = ps.find((p) => p.live && p.key === b.key && p.by === ctx.user.id);
      if (again) return { id: again.id };
      need(!ps.some((p) => p.live && p.status === 'paying'), 409, 'Another payment isn\'t finished yet. Finish or stop it first.');
      const small = pay.testLimit(b.kind || 'buyback', sim.parseUnits((b.kind || 'buyback') === 'buyback' ? b.amountXrs : b.amountTwax) ?? 0n);
      need(!small, 409, small);
      net._clear(); // never decide on a saved balance or price
      const more = {}, s = await runSim(b, true, more);
      if (s.verdict !== 'clear') { await log(ctx, `${s.kind}.blocked`, `Tried a real ${KINDS[s.kind]} (${gist(s)}), but it was refused: ${s.checks.filter((c) => c.state !== 'pass').map((c) => c.label.toLowerCase()).join(', ')}.`); throw new Refuse(409, 'Not every rule passes, so nothing was sent.'); }
      const id = auth.newId(6), now = Date.now(), cmds = [];
      let steps = s.kind === 'buyback' ? [{ state: 'todo', n: 1, part: 'wrap' }, { state: 'todo', n: 1, part: 'swap' }] : [{ state: 'todo' }];
      if (s.kind === 'give') {
        const g = pay.groups(wallet, more.parts.map((x) => ({ to: x.to, amount: String(x.amount) })), Number(s.batch));
        steps = g.map((x) => ({ state: 'todo', n: x.length }));
        cmds.push(['SET', 'pay:' + id, JSON.stringify(g), 'EX', 90 * 86400]);
      }
      const p = { id, key: b.key, at: now, by: ctx.user.id, kind: s.kind, status: 'paying', live: true, note: '', sim: s, wallet, steps, decidedBy: ctx.user.id, decidedAt: now };
      await store.tx([['HSET', 'proposals', id, JSON.stringify(p)], ...cmds, ...logCmds(ctx, `${s.kind}.started`, `REAL ${KINDS[s.kind]} ${id} started: ${gist(s)}. Waiting for the wallet.`)]);
      return { id };
    });
    need(r, 409, 'Another payment is being saved. Try again.');
    return r;
  },
  // Writes the next transaction for the wallet to confirm.
  async 'pay-next'(ctx, b) {
    return payStep(ctx, b, async (p) => {
      need(pay.on(), 409, 'Real payments are switched off.');
      need(!(await getPause()), 409, 'Everything is paused.');
      need(!p.steps.some((s) => s.state === 'asked'), 409, 'The last confirmation is still being checked.');
      const i = p.steps.findIndex((s) => s.state === 'todo');
      need(i >= 0, 409, 'Nothing is left to confirm.');
      if (p.steps[i].was) { // it timed out before: make sure it didn't go through late
        const { was, ...rest } = p.steps[i];
        p.steps[i] = { ...rest, ...was, state: 'asked' };
        const late = await findPayment(p, i);
        need(late, 503, 'Xeris isn\'t answering properly, so nothing was sent. Try again in a minute.');
        if (late.state !== 'unknown' || late.maybe || p.steps[i].sig) return { found: true }; // saved as "being checked"
        p.steps[i] = { ...rest };
      }
      net._clear();
      const [block, t] = await Promise.all([net.latestBlock(true), net.readTreasury(p.wallet)]);
      need(block && t.xrs != null, 503, 'Xeris isn\'t answering properly, so nothing was sent. Try again in a minute.');
      const a = { from: p.wallet };
      if (p.kind === 'buyback') {
        const amount = sim.parseUnits(p.sim.amountXrs), pool = await net.readPool();
        const minOut = sim.parseUnits(p.sim.minTwaxOut);
        need(pool.ok && sim.quote({ amount, rx: pool.rx, rt: pool.rt, feeBps: pool.feeBps }).out >= minOut, 409, 'The price moved past your slippage limit. Stop this one and start again.');
        const have = t.wrapped ?? 0n;
        if (p.steps[i].part === 'wrap' && have >= amount) { p.steps[i] = { state: 'done', n: 1, part: 'wrap', good: [0], skipped: true }; return { skipped: true }; } // enough is wrapped already
        if (p.steps[i].part !== 'wrap') need(have >= amount, 409, 'The wrapped XRS hasn\'t arrived yet. Wait a few seconds and press Continue.');
        Object.assign(a, { part: p.steps[i].part || 'swap', amount: String(p.steps[i].part === 'wrap' ? amount - have : amount), minOut: String(minOut), twaxIsA: pool.twaxIsA });
      } else if (p.kind === 'burn') a.amount = String(sim.parseUnits(p.sim.amountTwax));
      else a.parts = (await store.getObj('pay:' + p.id))[i];
      const { list, first } = pay.plan(p.kind, a), msg = txs.message(p.wallet, list, block.hash);
      p.steps[i] = { ...p.steps[i], state: 'asked', n: list.length, first, msg: msg.toString('base64'), slot: block.slot, askedAt: Date.now(), sig: null, said: null, until: null };
      return { tx: txs.unsigned(msg).toString('base64'), index: i, total: p.steps.length, part: p.steps[i].part || null };
    });
  },
  // The wallet signed it. Check it, save it, and only then hand it to Xeris, once.
  async 'pay-send'(ctx, b) {
    let raw;
    const live = (p) => { const s = p.steps[b.index]; need(s?.state === 'asked', 409, 'That step isn\'t waiting for an answer.'); return s; };
    await payStep(ctx, b, async (p) => {
      const s = live(p);
      need(pay.on(), 409, 'Real payments are switched off.');
      need(!(await getPause()), 409, 'Everything is paused.');
      need(!s.sig, 409, 'That one was already sent.');
      raw = Buffer.from(typeof b.signed === 'string' ? b.signed.slice(0, 4000) : '', 'base64');
      const got = txs.readSigned(raw, Buffer.from(s.msg, 'base64'));
      need(got, 400, 'The wallet signed something different from what we asked, so nothing was sent.');
      need(txs.signedBy(p.wallet, got.msg, got.sig), 400, 'The wallet\'s signature doesn\'t match, so nothing was sent.');
      if (got.newHash) { // the wallet picked a newer block, so it can go through for longer
        const now = await net.latestBlock(); need(now, 503, 'Xeris isn\'t answering properly, so nothing was sent. Try again in a minute.');
        s.msg = got.msg.toString('base64'); s.until = now.slot + pay.LIFE;
      }
      s.sig = txs.b58(got.sig); s.exact = true;
      return {};
    });
    const out = await net.submit(raw);
    if (out.state === 'refused') return { sent: false, said: out.text, ...(await payStep(ctx, b, async (p) => {
      const s = live(p); s.said = out.text;
      const t = await net.readTx(s.sig); if (t.tx || !t.missing) return { sent: true }; // it may be there after all, so the normal check decides
      p.steps[b.index] = { state: 'todo', n: s.n, retry: s.retry, part: s.part, said: out.text, by: 'Xeris', was: { n: s.n, first: s.first, slot: s.slot, until: s.until, msg: s.msg } };
      if (untouched(p)) end(ctx, p, 'cancelled', 'was refused by Xeris. Nothing moved');
      return {};
    }, true)) };
    // Xeris took it, so from here only the chain can say it didn't happen
    if (out.state === 'sent') await payStep(ctx, b, async (p) => { live(p).accepted = true; return {}; }, true).catch(() => {});
    return { sent: true };
  },
  // For wallets that send by themselves. The signature is checked here, and the result is read from the chain.
  async 'pay-sent'(ctx, b) {
    return payStep(ctx, b, async (p) => {
      const s = p.steps[b.index]; need(s?.state === 'asked', 409, 'That step isn\'t waiting for an answer.');
      const raw = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(b.signature || '') ? txs.unb58(b.signature, 64) : null;
      need(raw, 400, 'The wallet gave an answer we can\'t read. We\'ll look for the payment on Xeris instead.');
      s.sig = b.signature; s.exact = txs.signedBy(p.wallet, Buffer.from(s.msg, 'base64'), raw);
      return {};
    }, true);
  },
  // Keeps what the wallet app said when something went wrong, so it can be read later.
  async 'pay-said'(ctx, b) {
    return payStep(ctx, b, async (p) => {
      const s = p.steps[b.index]; need(s?.state === 'asked', 409, 'That step isn\'t waiting for an answer.');
      s.said = String(b.text || '').replace(/[^\x20-\x7e]/g, ' ').slice(0, 200);
      console.log(JSON.stringify({ ops: 'wallet.said', kind: p.kind, part: s.part || null, text: s.said }));
      return {};
    }, true);
  },
  // The owner rejected it, or the wallet couldn't sign it. Either way nothing was sent.
  async 'pay-no'(ctx, b) {
    return payStep(ctx, b, async (p) => {
      const s = p.steps[b.index]; need(s?.state === 'asked' && !s.sig, 409, 'That step can\'t be taken back. We\'ll check it on Xeris.');
      p.steps[b.index] = { state: 'todo', n: s.n, retry: s.retry, part: s.part };
      const text = typeof b.text === 'string' ? b.text.replace(/[^\x20-\x7e]/g, ' ').slice(0, 200) : '';
      if (text) { p.steps[b.index].said = text; console.log(JSON.stringify({ ops: 'wallet.said', kind: p.kind, part: s.part || null, text })); }
      if (untouched(p)) end(ctx, p, 'cancelled', text ? 'wasn\'t signed by the wallet. Nothing moved' : 'was rejected in the wallet. Nothing moved');
      return {};
    }, true);
  },
  async 'pay-stop'(ctx, b) {
    return payStep(ctx, b, async (p) => {
      need(!p.steps.some((s) => s.state === 'asked'), 409, 'A confirmation is still being checked. Wait for the result first.');
      end(ctx, p, p.steps.some((s) => s.good?.length) ? 'stopped' : 'cancelled', `stopped. ${tally(p)}`);
      return {};
    }, true);
  },
  async 'pay-check'(ctx, b) {
    return payStep(ctx, b, async (p) => {
      const i = p.steps.findIndex((s) => s.state === 'asked');
      if (i < 0) return { state: 'idle' };
      const s = p.steps[i], v = await findPayment(p, i);
      if (!v) return { state: 'waiting' };
      if (v.state === 'unknown') {
        const now = await net.latestBlock();
        if (!now || now.slot <= (s.until || s.slot + pay.LIFE)) return { state: 'waiting' };
        if (s.sig && s.exact) { const t = await net.readTx(s.sig); if (t.tx || !t.missing) return { state: 'waiting' }; } // it's in a block, just not settled
        if (v.maybe || s.accepted) { // it may have gone through, so it is never offered again
          p.steps[i] = { state: 'unsure', n: s.n, part: s.part, sig: s.sig, said: s.said, good: [] }; p.unsure = true;
          if (p.kind === 'give' && p.steps.some((x) => x.state === 'todo')) return { state: 'unsure' }; // the other holders can still be paid
          end(ctx, p, 'stopped', 'ended because one confirmation couldn\'t be checked. Look at the wallet in the Xeris explorer before paying again');
          return { state: 'unsure' };
        }
        p.steps[i] = { state: 'todo', n: s.n, retry: s.retry, part: s.part, said: s.said, was: { n: s.n, first: s.first, slot: s.slot, until: s.until, msg: s.msg } }; // too old for Xeris to accept, so it can never go through
        if (untouched(p)) end(ctx, p, 'cancelled', 'never reached Xeris. Nothing moved');
        return { state: 'gone' };
      }
      p.steps[i] = { state: v.state, n: s.n, part: s.part, sig: s.sig, good: v.good };
      net._clear(); // so the new balance shows straight away
      if (v.state !== 'done') {
        if (p.kind === 'give') { // only the holders who weren't paid are offered again, once
          const lists = await store.getObj('pay:' + p.id), left = lists[i].filter((_, k) => !v.good.includes(k));
          if (!s.retry && left.length) { p.steps.push({ state: 'todo', n: left.length, retry: true }); lists.push(left); ctx.extra = [['SET', 'pay:' + p.id, JSON.stringify(lists), 'EX', 90 * 86400]]; }
        } else end(ctx, p, 'failed', p.kind === 'buyback' && p.steps.some((x) => x.good?.length) ? 'didn\'t finish: the swap failed after the XRS was wrapped. The XRS is still in the wallet and the next buyback uses it first' : 'failed on Xeris. Only the network fee was spent');
      }
      if (p.status === 'paying' && !p.steps.some((x) => ['todo', 'asked'].includes(x.state))) {
        const all = p.steps.reduce((n, x) => n + (x.good?.length || 0), 0) >= (p.kind === 'give' ? p.sim.people : p.steps.reduce((n, x) => n + x.n, 0));
        end(ctx, p, all ? 'paid' : 'stopped', all ? `finished and confirmed on Xeris: ${gist(p.sim)}` : `ended early. ${tally(p)}`);
      }
      return { state: v.state };
    }, true);
  },
  async 'node-key'(ctx, b) {
    allow(ctx, 'team');
    await freshCode(ctx, b.code);
    const key = auth.newId(32);
    await store.tx([['SET', 'nodekey', auth.sha(key)], ['DEL', 'node'], ...logCmds(ctx, 'team.node', 'Made a new report key for the node server. Any older key stopped working.')]);
    return { key };
  },
  async 'node-off'(ctx, b) {
    allow(ctx, 'team');
    await freshCode(ctx, b.code);
    await store.tx([['DEL', 'nodekey'], ['DEL', 'node'], ...logCmds(ctx, 'team.node', 'Disconnected the node server.')]);
    return {};
  },
  async policy(ctx, b) {
    allow(ctx, 'policy');
    const r = sim.cleanPolicy(b.rules);
    need(!r.error, 400, r.error);
    await freshCode(ctx, b.code);
    const ok = await store.withLock('policy', async () => {
      const old = await getPolicy();
      const changed = Object.keys(r.policy).filter((k) => String(old.rules[k]) !== String(r.policy[k])).map((k) => `${sim.POLICY[k].label}: ${r.policy[k]} ${sim.POLICY[k].unit}`);
      need(changed.length || old.preset, 400, 'Nothing changed.');
      const next = { version: old.version + 1, rules: r.policy, by: ctx.user.id, at: Date.now() };
      await store.tx([['SET', 'policy', JSON.stringify(next)], ...logCmds(ctx, 'policy.saved', `Rules version ${next.version}. ${changed.join('; ') || 'The preset rules, unchanged'}.`)]);
      return true;
    });
    need(ok, 409, 'Someone else is changing the rules. Try again.');
    return {};
  },
  async pause(ctx, b) {
    allow(ctx, 'pause'); // pausing is instant: no code, so nobody loses time in an emergency
    const why = String(b.why || '').trim().slice(0, 200);
    await store.tx([['SET', 'pause', JSON.stringify({ by: ctx.user.id, at: Date.now(), why })], ...logCmds(ctx, 'pause', `Everything paused.${why ? ` Reason: ${why}` : ''}`)]);
    return {};
  },
  async resume(ctx, b) { allow(ctx, 'resume'); await freshCode(ctx, b.code); await store.tx([['DEL', 'pause'], ...logCmds(ctx, 'resume', 'No longer paused.')]); return {}; },
  async invite(ctx, b) {
    allow(ctx, 'team');
    need(Object.hasOwn(auth.ROLES, String(b.role)), 400, 'Pick a role.');
    await freshCode(ctx, b.code);
    const token = auth.newId(24), id = auth.sha(token).slice(0, 24);
    await store.tx([['HSET', 'invites', id, JSON.stringify({ id, role: b.role, by: ctx.user.id, exp: Date.now() + 2 * DAY })], ...logCmds(ctx, 'team.invited', `Invite made for a ${auth.ROLES[b.role].name}.`)]);
    return { token };
  },
  async uninvite(ctx, b) { allow(ctx, 'team'); await store.tx([['HDEL', 'invites', String(b.id || '')], ...logCmds(ctx, 'team.uninvited', 'An invite was cancelled.')]); return {}; },
  async role(ctx, b) {
    allow(ctx, 'team');
    need(Object.hasOwn(auth.ROLES, String(b.role)), 400, 'Pick a role.');
    need(b.id !== ctx.user.id, 409, 'You can\'t change your own role.');
    await freshCode(ctx, b.code);
    await changeUser(ctx, String(b.id), 'team.role', `${b.id} is now ${auth.ROLES[b.role].name}.`, (u) => ({ ...u, role: b.role, roleAt: Date.now() }));
    return {};
  },
  async remove(ctx, b) {
    allow(ctx, 'team');
    need(b.id !== ctx.user.id, 409, 'You can\'t remove yourself.');
    await freshCode(ctx, b.code);
    await changeUser(ctx, String(b.id), 'team.removed', `${b.id} was removed.`, () => null);
    return {};
  },
};

module.exports = async (req, res) => {
  const ctx = { req, rid: randomUUID(), ip: ipOf(req), user: null };
  let act = '';
  res.setHeader('X-Request-Id', ctx.rid);
  try {
    ctx.url = URL.canParse(req.url, 'http://x') ? new URL(req.url, 'http://x') : new URL('http://x/');
    act = ctx.url.searchParams.get('do') || '';
    if (!auth.hasCookie(req)) calm(ctx.ip);
    if (req.method === 'GET') {
      need(Object.hasOwn(GET, act), 404, 'No such page.');
      const live = store.ready() && auth.secretOk();
      if (live) ctx.user = await auth.currentUser(req, ctx.url.searchParams.get('auto') !== '1'); // automatic refreshes don't count as activity
      if (live && !ctx.user && auth.hasCookie(req)) calm(ctx.ip); // a made-up session counts too
      if (act !== 'session') { need(live, 503, 'The dashboard isn\'t set up yet.'); need(ctx.user, 401, 'Sign in to continue.'); need(await store.underLimit('get:' + ctx.user.id, 240, 60), 429, 'Too many requests. Wait a minute.'); }
      return reply(res, 200, { ok: true, ...(await GET[act](ctx)), ...(ctx.user ? { build: BUILD } : {}) });
    }
    need(req.method === 'POST', 405, 'Use GET or POST.');
    need(Object.hasOwn(POST, act) || Object.hasOwn(OPEN_POST, act), 404, 'No such action.');
    sameSite(req);
    need(store.ready() && auth.secretOk(), 503, 'The dashboard isn\'t set up yet.');
    const b = await body(req);
    if (Object.hasOwn(OPEN_POST, act)) { const r = await OPEN_POST[act](ctx, b, res); await tell(ctx); return reply(res, 200, { ok: true, ...r }); }
    ctx.user = await auth.currentUser(req);
    if (!ctx.user) calm(ctx.ip);
    need(ctx.user, 401, 'Sign in to continue.');
    need(await store.underLimit('post:' + ctx.user.id, 60, 60), 429, 'Too many requests. Wait a minute.');
    const r = await POST[act](ctx, b, res);
    await tell(ctx);
    return reply(res, 200, { ok: true, ...r });
  } catch (e) {
    if (e instanceof Refuse) { await tell(ctx); return reply(res, e.code, { ok: false, error: e.message, ...(e.extra || {}) }); }
    console.error(JSON.stringify({ ops: 'error', do: act.slice(0, 20), rid: ctx.rid, kind: e.name, msg: e instanceof store.StoreError ? e.message : String(e.stack || e).slice(0, 400) }));
    return reply(res, e instanceof store.StoreError ? 503 : 500, { ok: false, error: e instanceof store.StoreError ? 'The dashboard\'s storage isn\'t answering. Nothing was changed. Try again shortly.' : 'Something went wrong. Nothing was confirmed.', rid: ctx.rid });
  }
};

// Once a day, clears out old practice runs and expired invites, so the dashboard stays fast. The
// activity log keeps what happened. Real payments are kept much longer, and open ones always.
async function tidy() {
  if (!(await store.run('SET', 'tidied', '1', 'NX', 'EX', 86000))) return;
  const now = Date.now(), gone = Object.values(await store.hashAll('invites')).filter((i) => i && i.exp < now).map((i) => ['HDEL', 'invites', i.id]);
  await store.withLock('proposals', async () => {
    const old = (await proposals()).filter((p, i) => i >= 300 && p.status !== 'paying' && now - p.at > (p.live ? 365 : 8) * DAY).slice(-300);
    for (const p of old) gone.push(['HDEL', 'proposals', p.id], ...(p.live ? [['DEL', 'pay:' + p.id]] : []));
    if (gone.length) await store.tx(gone);
  });
}
// The scheduled check, used by api/watch.js.
module.exports.check = async () => {
  if (!store.ready() || !auth.secretOk()) return null;
  await store.run('SET', 'tick', String(Date.now()));
  const [m] = await Promise.all([monitor(), fc.touch(true)]);
  await cr.touch(Date.now() + 12000).catch((e) => console.error(JSON.stringify({ creators: 'touch.failed', kind: e.name })));
  await tidy().catch((e) => console.error(JSON.stringify({ ops: 'tidy.failed', kind: e.name })));
  return { state: m.state.state, alerts: m.alerts.length };
};
