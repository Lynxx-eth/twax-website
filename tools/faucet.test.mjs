// Tests the faucet from end to end against a pretend Xeris (tools/fake-chain.mjs): the public page's API,
// the dashboard's API and the wallets, the way they are used for real.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { Chain, wallet } from './fake-chain.mjs';
const require = createRequire(import.meta.url), X = 10n ** 9n, MIN = 6e4, DAY = 864e5, LAUNCH = '7DxiQGJWerDKtvzAuqtdCvrVXU6UhhNuoBmba96EBnTC';
const clock = Date.now; let skew = 0; Date.now = () => clock() + skew; const later = (ms) => { skew += ms; };
let chain, srv, api, base, fc, ops, store, net, auth, ip = 0, boss;
const log = console.log, err = console.error;
const W = Object.fromEntries(['ann', 'bob', 'cat', 'poor', 'treasury', 'faucet', 'other'].map((n) => [n, wallet('f-' + n)]));
const KEYS = ['VERCEL', 'VERCEL_ENV', 'FAUCET_MODE', 'OPS_REAL_PAYMENTS', 'CREATORS_MODE', 'KV_REST_API_URL', 'TELEGRAM_BOT_TOKEN'];

before(async () => {
  chain = new Chain(); srv = http.createServer((q, s) => chain.handle(q, s)); await new Promise((k) => srv.listen(0, '127.0.0.1', k));
  const N = `http://127.0.0.1:${srv.address().port}`; for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { TWAX_ALLOW_LOCAL_NODE: '1', XERIS_MAINNET_RPC: N, XERIS_EXPLORER_API: N, OPS_MEMORY_STORE: '1', OPS_SECRET: 'x'.repeat(40), OPS_SETUP_CODE: 'setup-code-for-tests-1' });
  const pub = require('../api/faucet.js'); ops = require('../api/ops.js'); fc = require('../api/_lib/faucet.js'); store = require('../api/_lib/store.js'); net = require('../api/_lib/net.js'); auth = require('../api/_lib/auth.js');
  api = http.createServer((q, s) => (q.url.startsWith('/api/ops') ? ops : pub)(q, s)); await new Promise((k) => api.listen(0, '127.0.0.1', k)); base = `http://127.0.0.1:${api.address().port}`;
  console.log = () => {}; console.error = () => {};
});
after(() => { srv.close(); api.close(); console.log = log; console.error = err; });

const fresh = () => { for (const k of [...store._mem.keys()]) if (/:rl:|:totp:|:fc:(due|look|follow)/.test(k)) store._mem.delete(k); net._clear(); };
async function pub(method, act, b, headers = {}) {
  fresh(); const r = await fetch(`${base}/api/faucet?do=${act}`, { method, headers: { 'x-real-ip': `10.1.${ip >> 8 & 255}.${ip++ & 255}`, ...(method === 'POST' ? { 'content-type': 'application/json', 'x-twax': '1', origin: base } : {}), ...headers }, body: method === 'POST' ? (typeof b === 'string' ? b : JSON.stringify(b)) : undefined });
  return { status: r.status, h: r.headers, ...(await r.json()) };
}
class Admin {
  async req(method, act, b) {
    fresh(); const r = await fetch(`${base}/api/ops?do=${act}`, { method, headers: { 'x-real-ip': '1.1.1.1', ...(this.jar ? { cookie: this.jar } : {}), ...(method === 'POST' ? { 'content-type': 'application/json', 'x-twax-ops': '1', origin: base } : {}) }, body: method === 'POST' ? JSON.stringify(b || {}) : undefined });
    const c = r.headers.getSetCookie(); if (c.length) this.jar = c.map((x) => x.split(';')[0]).join('; '); return { status: r.status, ...(await r.json()) };
  }
  get(a) { return this.req('GET', a); } post(a, b) { return this.req('POST', a, b); }
  code() { fresh(); return auth.totp(this.secret, Math.floor(Date.now() / 30000)); }
  async login(name) { const r = await this.post('login', { username: name, password: 'correct horse battery 9', code: this.code() }); assert.equal(r.status, 200, r.error); }
  async join(start, name, body) { const s = await this.post(start + '-start', body); this.secret = s.secret; const r = await this.post(start + '-finish', { ticket: s.ticket, username: name, password: 'correct horse battery 9', code: this.code() }); assert.equal(r.status, 200, r.error); return this; }
}
const invite = async (role, name) => { const { token } = await boss.post('invite', { role, code: boss.code() }); return new Admin().join('invite', name, { token }); };
const sign = (w, tx) => { const raw = Buffer.from(tx, 'base64'), m = raw.subarray(65); return Buffer.concat([Buffer.from([1]), w.sign(m), m]).toString('base64'); };
async function link(a = boss, w = W.faucet) { const q = await a.post('fc-ask', { address: w.a }); if (!q.ok) return q; return a.post('fc-prove', { signature: w.sign(q.message).toString('base64'), code: q.needsCode ? a.code() : undefined }); }
async function token(w) { const q = await pub('POST', 'ask', { address: w.a }); assert.equal(q.status, 200, q.error); return (await pub('POST', 'prove', { ask: q.ask, signature: w.sign(q.message).toString('base64') })).token; }
const claim = async (w) => pub('POST', 'claim', { token: await token(w) }), stand = async (w) => pub('POST', 'status', { token: await token(w) });
const has = (w) => chain.twax.get(w.a) || 0n;
async function payOut(id, a = boss) { const n = await a.post('fc-next', { id }); if (!n.ok || n.found) return n; const s = await a.post('fc-send', { id, pay: n.pay, signed: sign(W.faucet, n.tx) }); return s.ok && s.sent ? { ...(await a.post('fc-check', { id })), sent: true } : s; }
const record = () => { fresh(); return fc._.record(true); };

beforeEach(async () => {
  for (const k of KEYS) delete process.env[k];
  store._mem.clear(); net._forget(); const c = new Chain(); for (const k of Object.keys(c)) chain[k] = c[k]; chain.t0 = Date.now(); chain.base = 780337;
  for (const n of ['ann', 'bob', 'cat', 'treasury', 'faucet', 'other']) chain.fund(W[n].a, 100n * X);
  chain.fund(W.poor.a, 2n * X, 380000n * X); for (const n of ['ann', 'bob', 'cat']) chain.fund(W[n].a, 0n, 600000n * X); chain.fund(W.faucet.a, 0n, 9500n * X); chain.fund(LAUNCH, 100n * X, 900000n * X);
  chain.rows.push({ id: ++chain.row, signature: '1'.repeat(64), from: W.other.a, to: W.faucet.a, amount: 1n, block_slot: chain.slot() - 5, status: 'confirmed', tx_type: 'token_transfer' }); // it was filled at some point
  boss = await new Admin().join('setup', 'boss', { setupCode: 'setup-code-for-tests-1' });
  await store.run('SET', 'wallets', JSON.stringify({ treasury: W.treasury.a }));
  assert.equal((await link()).address, W.faucet.a);
});
const ready = async () => { await record(); later(11 * MIN); };

/* ---- closed, and the rules ---- */
test('the live site stays closed until Vercel says so, and never touches the storage for visitors', async () => {
  process.env.VERCEL_ENV = 'production'; const o = await pub('GET', 'overview'); assert.equal(o.mode, 'closed'); assert.equal(o.open, false); assert.match(o.h.get('cache-control'), /s-maxage=300/);
  for (const a of ['ask', 'prove', 'status', 'claim']) assert.equal((await pub('POST', a, {})).status, 409, a);
  const before = store._mem.size; await pub('GET', 'tick'); assert.equal([...store._mem.keys()].filter((k) => k.includes(':production:')).length, 0); assert.ok(store._mem.size <= before);
});
test('live rules are the agreed ones, and the preview\'s are small and quick', () => {
  assert.deepEqual(fc.PRESET, { claimTwax: '1000', everyDays: '7', holdTwax: '500000', holdDays: '7', holdXrs: '10', dailyTwax: '70000', lowTwax: '20000' });
  assert.equal(Math.round(fc.day() * 7), 6e5); assert.equal(fc.preset().dailyTwax, '10000');
  process.env.VERCEL_ENV = 'production'; process.env.FAUCET_MODE = 'live'; assert.equal(fc.mode(), 'live'); assert.equal(fc.day(), DAY); assert.equal(fc.preset().dailyTwax, '70000');
  for (const bad of [{ claimTwax: '0' }, { claimTwax: '1.5' }, { claimTwax: '-1' }, { claimTwax: 'x' }, { holdDays: '' }, { dailyTwax: '999' }, { everyDays: '0' }, { claimTwax: '200000' }]) assert.ok(fc.readRules({ ...fc.PRESET, ...bad }).error, JSON.stringify(bad));
  assert.equal(fc.readRules({ ...fc.PRESET, holdTwax: '1,000,000' }).rules.holdTwax, '1000000');
  delete process.env.VERCEL_ENV; assert.ok(fc.readRules({ ...fc.preset(), claimTwax: '1001', dailyTwax: '5000' }).error, 'the preview can\'t pay out more than 1,000 at a time');
});

/* ---- who qualifies ---- */
test('each wallet is told exactly what is missing', async () => {
  await record(); let s = await stand(W.poor); assert.equal(s.standing.moreTwax, String(120000n * X)); assert.equal(s.standing.moreXrs, String(8n * X)); assert.equal(s.can, false); assert.equal(s.standing.since, null);
  s = await stand(W.ann); assert.equal(s.standing.moreTwax, '0'); assert.equal(s.standing.ok, false); const left = s.standing.readyAt - Date.now(); assert.ok(left > 9 * MIN && left <= 10 * MIN, String(left));
  assert.match((await claim(W.ann)).error, /long enough/); later(11 * MIN); s = await stand(W.ann); assert.equal(s.standing.ok, true); assert.equal(s.can, true);
});
test('a wallet nobody recorded yet starts its days when it is first seen', async () => {
  const s = await stand(W.ann); assert.ok(Date.now() - s.standing.since < 5000); assert.equal(s.can, false); later(11 * MIN); assert.equal((await stand(W.ann)).can, true);
});
test('dropping below the amount starts the days again, even between two readings of the list', async () => {
  await ready(); chain.twax.set(W.ann.a, 499999n * X); await record(); assert.equal((await stand(W.ann)).standing.moreTwax, String(X)); chain.twax.set(W.ann.a, 600000n * X); assert.equal((await stand(W.ann)).can, false);
  chain.twax.set(W.bob.a, 1n); await stand(W.bob); chain.twax.set(W.bob.a, 600000n * X); assert.equal((await stand(W.bob)).can, false);
});
test('raising the amount restarts only wallets that had dipped below the new one', () => {
  const r = { since: 5, low: String(500n * X) }; assert.deepEqual(fc.merge(r, 900n * X, 600n * X, 99), { since: 99, low: String(900n * X) }); assert.equal(fc.merge(r, 900n * X, 400n * X, 99), r); assert.deepEqual(fc.merge(r, 450n * X, 400n * X, 99), { since: 5, low: String(450n * X) });
});
test('a broken or half-read holder list never costs anyone their days', async () => {
  await ready(); chain.holdersOk = false; assert.equal((await record()).ok, false); chain.holdersOk = true; assert.equal((await stand(W.ann)).can, true);
  const keep = new Map(chain.twax); chain.twax.delete(W.ann.a); const direct = chain.get.bind(chain); chain.get = (u) => (u.includes('/token/accounts/' + W.ann.a) ? null : direct(u)); await record(); delete chain.get; for (const [k, v] of keep) chain.twax.set(k, v);
  assert.equal((await stand(W.ann)).can, true, 'missing from the list and unreadable directly means unknown, not gone');
});
test('the launch, treasury and faucet wallets can\'t claim', async () => {
  for (const w of [W.treasury, W.faucet]) { chain.twax.set(w.a, 900000n * X); } await ready();
  for (const w of [W.treasury, W.faucet]) { const s = await stand(w); assert.ok(s.standing.blocked); assert.equal(s.can, false); assert.match((await claim(w)).error, /can't claim/); }
  const t = auth.seal({ w: LAUNCH, exp: Date.now() + 1e6 }, 'faucet'); assert.match((await pub('POST', 'claim', { token: t })).error, /launched TWAX/);
});

/* ---- proving a wallet ---- */
test('only the wallet itself can claim: signatures, one-time codes and other sites', async () => {
  await ready(); const q = await pub('POST', 'ask', { address: W.ann.a }); assert.match(q.message, /not a payment/);
  assert.equal((await pub('POST', 'prove', { ask: q.ask, signature: W.bob.sign(q.message).toString('base64') })).status, 400);
  const good = { ask: q.ask, signature: W.ann.sign(q.message).toString('base64') }; assert.equal((await pub('POST', 'prove', good)).status, 200); assert.equal((await pub('POST', 'prove', good)).status, 409);
  for (const t of [undefined, '', 'x', auth.seal({ w: W.ann.a, exp: Date.now() - 1 }, 'faucet'), auth.seal({ w: W.ann.a, exp: Date.now() + 1e6 }, 'creator')]) assert.equal((await pub('POST', 'claim', { token: t })).status, 401);
  assert.equal((await pub('POST', 'ask', { address: W.ann.a }, { origin: 'https://evil.example' })).status, 403); assert.equal((await pub('POST', 'ask', { address: W.ann.a }, { 'x-twax': '0' })).status, 403);
  for (const b of ['{', '[]', 'null', '"x"', '{"address":{}}', '{"ask":[1]}']) for (const a of ['ask', 'prove', 'status', 'claim']) { const r = await pub('POST', a, b); assert.ok(r.status >= 400 && r.status < 500, `${a} ${b} ${r.status}`); }
});

/* ---- the whole way ---- */
test('claim, wait for approval, get paid once, and come back after the wait', async () => {
  await ready(); const r = await claim(W.ann); assert.equal(r.status, 200, r.error); let s = await stand(W.ann); assert.equal(s.claim.status, 'waiting'); assert.equal(s.can, false); const had = has(W.ann); assert.equal(had, 600000n * X, 'nothing is sent by claiming');
  const v = await boss.get('faucet'); assert.equal(v.waiting.length, 1); assert.equal(v.waiting[0].wallet, W.ann.a); assert.equal(v.waiting[0].still, true); assert.equal(v.linked, true);
  const p = await payOut(r.n); assert.equal(p.state, 'paid', p.error); assert.equal(has(W.ann), had + 1000n * X); assert.equal(has(W.faucet), 8500n * X);
  s = await stand(W.ann); assert.equal(s.claim.status, 'paid'); assert.ok(s.claim.sig); assert.ok(s.nextAt > Date.now()); assert.match((await claim(W.ann)).error, /already claimed/);
  assert.match((await boss.post('fc-next', { id: r.n })).error, /already paid/); assert.equal((await boss.post('fc-decline', { id: r.n })).status, 409);
  const o = await pub('GET', 'overview'); assert.equal(o.latest[0].sig, s.claim.sig); assert.equal(o.paid.total, String(1000n * X)); assert.equal(o.paid.count, 1);
  later(11 * MIN); const r2 = await claim(W.ann); assert.equal(r2.status, 200, r2.error); assert.equal((await payOut(r2.n)).state, 'paid'); assert.equal(has(W.ann), had + 2000n * X);
});
test('two taps at the same moment make one claim', async () => {
  await ready(); const t = await token(W.ann), all = await Promise.all(Array.from({ length: 8 }, () => pub('POST', 'claim', { token: t }))); assert.equal(all.filter((r) => r.status === 200).length, 1); assert.equal((await boss.get('faucet')).waiting.length, 1);
});
test('two administrators tapping at once ask the wallet once', async () => {
  await ready(); const r = await claim(W.ann), all = await Promise.all(Array.from({ length: 5 }, () => boss.post('fc-next', { id: r.n }))); assert.equal(all.filter((x) => x.ok).length, 1, JSON.stringify(all.map((x) => x.error)));
  const n = all.find((x) => x.ok), body = { id: r.n, pay: n.pay, signed: sign(W.faucet, n.tx) }, sent = await Promise.all([1, 2, 3].map(() => boss.post('fc-send', body))); assert.equal(sent.filter((x) => x.ok).length, 1); await boss.post('fc-check', { id: r.n }); assert.equal(has(W.ann), 601000n * X);
});

/* ---- when things go wrong ---- */
test('Xeris took it but the answer got lost: found on the chain, never sent again', async () => {
  await ready(); const r = await claim(W.ann); const n = await boss.post('fc-next', { id: r.n }); chain.mode = 'drop'; assert.equal((await boss.post('fc-send', { id: r.n, pay: n.pay, signed: sign(W.faucet, n.tx) })).sent, true);
  chain.mode = 'nohistory'; const direct = chain.get.bind(chain); chain.get = (u) => (u.startsWith('/v2/tx/') ? null : direct(u)); assert.equal((await boss.post('fc-check', { id: r.n })).state, 'paying'); assert.equal((await stand(W.ann)).claim.status, 'sending');
  assert.match((await boss.post('fc-next', { id: r.n })).error, /still being checked/); assert.match((await boss.post('fc-no', { id: r.n, pay: n.pay })).error, /can't be taken back/);
  chain.base += 5000; assert.equal((await boss.post('fc-check', { id: r.n })).state, 'paying', 'hours later, silence is still not an answer'); delete chain.get; chain.mode = '';
  assert.equal((await boss.post('fc-check', { id: r.n })).state, 'paid'); assert.equal(has(W.ann), 601000n * X);
});
test('it never reached Xeris: offered again only once it is too old to go through', async () => {
  await ready(); const r = await claim(W.ann), n = await boss.post('fc-next', { id: r.n }), submit = chain.submit; chain.submit = () => { throw Object.assign(new Error('already processed')); }; // looks taken, isn't
  assert.equal((await boss.post('fc-send', { id: r.n, pay: n.pay, signed: sign(W.faucet, n.tx) })).sent, true); delete chain.submit; assert.equal(chain.submit, submit);
  chain.base += 200; assert.equal((await boss.post('fc-check', { id: r.n })).state, 'paying'); chain.base += 60; assert.equal((await boss.post('fc-check', { id: r.n })).state, 'waiting'); assert.equal((await stand(W.ann)).claim.status, 'waiting', 'they keep their turn');
  assert.equal((await payOut(r.n)).state, 'paid'); assert.equal(has(W.ann), 601000n * X);
});
test('a clear refusal puts the claim back on the list', async () => {
  await ready(); const r = await claim(W.ann); chain.mode = 'refuse'; const p = await payOut(r.n); assert.equal(p.sent, false); chain.mode = ''; const v = await boss.get('faucet'); assert.equal(v.waiting[0].status, 'waiting'); assert.match(v.waiting[0].said, /refused/); assert.equal((await payOut(r.n)).state, 'paid'); assert.equal(has(W.ann), 601000n * X);
});
test('rejected in the wallet: nothing moves and it can be tried again', async () => {
  await ready(); const r = await claim(W.ann), n = await boss.post('fc-next', { id: r.n }); assert.equal((await boss.post('fc-no', { id: r.n, pay: 'wrong' })).status, 409); assert.equal((await boss.post('fc-no', { id: r.n, pay: n.pay })).status, 200); assert.equal((await boss.post('fc-send', { id: r.n, pay: n.pay, signed: sign(W.faucet, n.tx) })).status, 409, 'an old signature is worthless after a no'); assert.equal((await payOut(r.n)).state, 'paid'); assert.equal(has(W.ann), 601000n * X);
});
test('the app closed while the wallet was asking: a payment made anyway is found and counted', async () => {
  await ready(); const r = await claim(W.ann), n = await boss.post('fc-next', { id: r.n }); assert.match((await boss.post('fc-next', { id: r.n })).error, /still being checked/);
  chain.submit(Buffer.from(sign(W.faucet, n.tx), 'base64')); assert.equal((await boss.post('fc-check', { id: r.n })).state, 'paid'); assert.equal(has(W.ann), 601000n * X);
});
test('someone already sent it by hand from the wallet: it is marked paid, not sent twice', async () => {
  await ready(); const r = await claim(W.ann), n = await boss.post('fc-next', { id: r.n }); chain.submit(Buffer.from(sign(W.faucet, n.tx), 'base64')); await boss.post('fc-no', { id: r.n, pay: n.pay }); assert.equal((await boss.post('fc-next', { id: r.n })).found, true); assert.equal((await stand(W.ann)).claim.status, 'paid'); assert.equal(has(W.ann), 601000n * X);
});
test('only the exact transaction, signed by the faucet wallet, is ever sent', async () => {
  await ready(); const r = await claim(W.ann), n = await boss.post('fc-next', { id: r.n }), raw = Buffer.from(n.tx, 'base64'); const m = Buffer.from(raw.subarray(65)); m[m.length - 3] ^= 1;
  assert.match((await boss.post('fc-send', { id: r.n, pay: n.pay, signed: Buffer.concat([Buffer.from([1]), W.faucet.sign(m), m]).toString('base64') })).error, /something different/); assert.match((await boss.post('fc-send', { id: r.n, pay: n.pay, signed: sign(W.treasury, n.tx) })).error, /doesn't match/);
  for (const s of [undefined, '', 'AAAA', {}]) assert.equal((await boss.post('fc-send', { id: r.n, pay: n.pay, signed: s })).status, 400); assert.equal(has(W.ann), 600000n * X);
});
test('Xeris down: nothing is approved, claimed or paid', async () => {
  await ready(); const t = await token(W.ann); chain.mode = 'down'; for (const a of ['status', 'claim']) assert.equal((await pub('POST', a, { token: t })).status, 503, a); chain.mode = ''; const r = await claim(W.ann); chain.mode = 'down'; assert.equal((await boss.post('fc-next', { id: r.n })).status, 503); chain.mode = ''; assert.equal((await payOut(r.n)).state, 'paid');
});

/* ---- limits, pause, empty ---- */
test('someone who sold before being paid isn\'t paid, and can be declined with a reason', async () => {
  await ready(); const r = await claim(W.ann); chain.twax.set(W.ann.a, 10n * X); assert.match((await payOut(r.n)).error, /doesn't qualify any more/); assert.equal((await boss.post('fc-decline', { id: r.n, why: 'You sold <b>before</b> we paid' })).status, 200);
  const s = await stand(W.ann); assert.equal(s.claim.status, 'declined'); assert.equal(s.claim.why, 'You sold <b>before</b> we paid'); assert.ok(s.nextAt > Date.now()); assert.match((await payOut(r.n)).error, /already finished/);
});
test('the daily limit stops claims, and stops payouts of older ones too', async () => {
  await ready(); assert.equal((await boss.post('fc-rules', { rules: { ...fc.preset(), dailyTwax: '2000' }, code: boss.code() })).status, 200); const a = await claim(W.ann), b = await claim(W.bob); assert.equal(b.status, 200); assert.match((await claim(W.cat)).error, /limit has been reached/); assert.equal((await pub('GET', 'overview')).reason, 'limit');
  await boss.post('fc-rules', { rules: { ...fc.preset(), dailyTwax: '1000' }, code: boss.code() }); assert.equal((await payOut(a.n)).state, 'paid'); assert.match((await payOut(b.n)).error, /over the daily limit/); later(DAY); await boss.login('boss'); chain.t0 = Date.now(); await link(); await record(); assert.equal((await payOut(b.n)).state, 'paid');
});
test('many people claiming at the last moment can\'t pass the daily limit together', async () => {
  await ready(); await boss.post('fc-rules', { rules: { ...fc.preset(), dailyTwax: '1000' }, code: boss.code() }); const t = [await token(W.ann), await token(W.bob), await token(W.cat)], r = await Promise.all(t.map((x) => pub('POST', 'claim', { token: x }))); assert.equal(r.filter((x) => x.status === 200).length, 1);
});
test('pause stops claims and payouts at once, and resuming needs a code', async () => {
  await ready(); const r = await claim(W.ann), n = await boss.post('fc-next', { id: r.n }); assert.equal((await boss.post('fc-stop', { on: true, why: 'Checking something' })).status, 200); assert.match((await boss.post('fc-send', { id: r.n, pay: n.pay, signed: sign(W.faucet, n.tx) })).error, /paused/); await boss.post('fc-no', { id: r.n, pay: n.pay });
  assert.match((await payOut(r.n)).error, /paused/); assert.match((await claim(W.bob)).error, /paused/); const o = await pub('GET', 'overview'); assert.equal(o.reason, 'paused'); assert.equal(o.stopped.why, 'Checking something');
  assert.equal((await boss.post('fc-stop', { on: false, code: '000000' })).status, 400); assert.equal((await boss.post('fc-stop', { on: false, code: boss.code() })).status, 200); assert.equal((await payOut(r.n)).state, 'paid');
  await boss.post('pause', { why: 'private reason' }); const p = await pub('GET', 'overview'); assert.equal(p.reason, 'paused'); assert.ok(!JSON.stringify(p).includes('private reason'));
});
test('an empty faucet says so, and TWAX already promised isn\'t promised again', async () => {
  await ready(); chain.twax.set(W.faucet.a, 1500n * X); const r = await claim(W.ann); assert.equal(r.status, 200); assert.equal((await pub('GET', 'overview')).reason, 'empty'); assert.match((await claim(W.bob)).error, /empty/); chain.twax.set(W.faucet.a, 0n); assert.match((await payOut(r.n)).error, /isn't enough TWAX/); chain.twax.set(W.faucet.a, 5000n * X); chain.xrs.set(W.faucet.a, 0n); assert.match((await payOut(r.n)).error, /network fee/);
});

/* ---- the faucet wallet and the treasury ---- */
test('the faucet wallet is never the treasury, whichever is set first, and only that wallet connects', async () => {
  assert.match((await link(boss, W.other)).error, /isn't the faucet wallet/); assert.match((await link(boss, W.treasury)).error, /That is the treasury/); assert.match((await boss.post('wallet', { which: 'treasury', address: W.faucet.a, code: boss.code() })).error, /faucet wallet/);
  await store.run('DEL', 'wallets'); const q = await boss.post('wallet-ask', { address: W.faucet.a }); assert.match((await boss.post('wallet-prove', { signature: W.faucet.sign(q.message).toString('base64'), code: boss.code() })).error, /faucet wallet/); await store.run('SET', 'wallets', JSON.stringify({ treasury: W.treasury.a }));
  assert.equal((await boss.post('fc-forget', { code: boss.code() })).status, 200); assert.equal((await boss.get('faucet')).linked, false); const a = await boss.post('fc-ask', { address: W.other.a }); assert.equal(a.needsCode, true); assert.equal((await boss.post('fc-prove', { signature: W.other.sign(a.message).toString('base64'), code: '000000' })).status, 400);
});
test('what\'s left goes back to the treasury and nowhere else, even while the faucet is paused', async () => {
  await ready(); assert.equal((await boss.post('fc-return', { code: '000000' })).status, 400); await boss.post('fc-stop', { on: true }); const r = await boss.post('fc-return', { code: boss.code() }); assert.equal(r.status, 200, r.error); const was = has(W.treasury), p = await payOut(r.id); assert.equal(p.state, 'paid', p.error); assert.equal(has(W.treasury), was + 9500n * X); assert.equal(has(W.faucet), 0n);
  const o = await pub('GET', 'overview'); assert.equal(o.latest.length, 0, 'a return isn\'t a payout'); assert.equal(o.paid.count, 0); await boss.post('pause', {}); const r2 = await boss.post('fc-return', { code: boss.code() }); assert.match((await payOut(r2.id)).error, /Everything is paused/);
});
test('a return and a payout never run at the same time, and a rejected return has to be started again', async () => {
  await ready(); const c = await claim(W.ann), n = await boss.post('fc-next', { id: c.n }); assert.match((await boss.post('fc-return', { code: boss.code() })).error, /still being checked/); await boss.post('fc-no', { id: c.n, pay: n.pay });
  const r = await boss.post('fc-return', { code: boss.code() }), k = await boss.post('fc-next', { id: r.id }); assert.equal(k.to, W.treasury.a); assert.match((await boss.post('fc-next', { id: c.n })).error, /being returned|isn't enough/); await boss.post('fc-no', { id: r.id, pay: k.pay }); assert.match((await boss.post('fc-next', { id: r.id })).error, /already finished/); assert.equal((await payOut(c.n)).state, 'paid');
});
test('each role can do only its part', async () => {
  await ready(); const r = await claim(W.ann), viewer = await invite('viewer', 'vera'), op = await invite('operator', 'otto'), fin = await invite('finance', 'fay'); assert.equal((await new Admin().get('faucet')).status, 401);
  const acts = { 'fc-ask': { address: W.faucet.a }, 'fc-prove': {}, 'fc-forget': {}, 'fc-rules': { rules: fc.preset() }, 'fc-return': {}, 'fc-next': { id: r.n }, 'fc-send': { id: r.n }, 'fc-no': { id: r.n }, 'fc-check': { id: r.n }, 'fc-outside': {} };
  for (const who of [viewer, op, fin]) { assert.equal((await who.get('faucet')).status, 200); for (const [a, b] of Object.entries(acts)) assert.equal((await who.post(a, b)).status, 403, a); } assert.equal((await viewer.post('fc-stop', { on: true })).status, 403); assert.equal((await viewer.post('fc-decline', { id: r.n })).status, 403); assert.equal((await op.post('fc-decline', { id: r.n })).status, 403);
  assert.equal((await op.post('fc-stop', { on: true })).status, 200); assert.equal((await op.post('fc-stop', { on: false, code: '1' })).status, 403); assert.equal((await fin.post('fc-stop', { on: false, code: fin.code() })).status, 200); assert.equal((await fin.post('fc-decline', { id: r.n })).status, 200);
  for (const [a, b] of Object.entries(acts)) for (const x of [{}, { id: 'x' }, { id: -1 }, { id: {} }, { rules: null }, { rules: [] }]) { const z = await boss.post(a, { ...b, ...x, code: '000000' }); assert.ok(z.status < 500, `${a} ${JSON.stringify(x)} ${z.status} ${z.error}`); }
});
test('payments are off on a preview unless Vercel says on, and another sign-in has to connect for itself', async () => {
  await ready(); const r = await claim(W.ann); Object.assign(process.env, { VERCEL: '1' }); process.env.OPS_MEMORY_STORE = '1'; assert.equal(fc.admin.payOn(), false); process.env.OPS_REAL_PAYMENTS = 'on'; assert.equal(fc.admin.payOn(), true); delete process.env.VERCEL; delete process.env.OPS_REAL_PAYMENTS;
  const two = await invite('admin', 'zach'); assert.match((await two.post('fc-next', { id: r.n })).error, /Connect the faucet wallet/); await link(two); assert.equal((await payOut(r.n, two)).state, 'paid');
});

/* ---- on its own ---- */
test('the scheduled check records holders while the live site is still closed, so 7 days can pass first', async () => {
  process.env.VERCEL_ENV = 'production'; const t0 = Date.now(); fresh(); await fc.touch(true); assert.equal((await fc._.record(true)).ok, true); process.env.FAUCET_MODE = 'live'; await store.run('SET', 'fc:wallet', JSON.stringify({ address: W.faucet.a, by: 'boss', at: t0 })); const live = async () => pub('POST', 'status', { token: auth.seal({ w: W.ann.a, exp: Date.now() + 36e5 }, 'faucet') });
  let s = await live(); assert.equal(s.can, false); assert.ok(Math.abs(s.standing.readyAt - t0 - 7 * DAY) < 5000); later(6.9 * DAY); chain.t0 = Date.now(); assert.equal((await live()).can, false); later(0.2 * DAY); chain.t0 = Date.now(); chain.twax.set(W.faucet.a, 90000n * X); assert.equal((await live()).can, true);
});
test('a payment left open is followed to its end by the scheduled check', async () => {
  await ready(); const r = await claim(W.ann), n = await boss.post('fc-next', { id: r.n }); await boss.post('fc-send', { id: r.n, pay: n.pay, signed: sign(W.faucet, n.tx) }); fresh(); await fc.touch(true); assert.equal((await fc._.get(r.n)).status, 'paid'); const log_ = await boss.get('activity'); assert.ok(log_.items.some((i) => i.act === 'faucet.paid' && i.who === 'boss'));
});
test('the team is warned when it runs low, and when claims wait too long', async () => {
  const ids = async () => { fresh(); return (await fc.alerts()).map((a) => a.id); }; assert.deepEqual(await ids(), []); chain.twax.set(W.faucet.a, 900n * X); chain.xrs.set(W.faucet.a, X / 100n); assert.deepEqual(await ids(), ['faucet:low', 'faucet:fees']); chain.twax.set(W.faucet.a, 9000n * X); chain.xrs.set(W.faucet.a, X); await ready(); await claim(W.ann); later(DAY + MIN); assert.deepEqual(await ids(), ['faucet:late']);
});
test('an old and a new claim paid in the same block can\'t share one payment', async () => {
  await ready(); const a = await claim(W.ann); later(11 * MIN); chain.t0 = Date.now(); chain.base += 160; const at = chain.slot(), slot = chain.slot; chain.slot = () => at; assert.equal((await payOut(a.n)).state, 'paid'); const b = await claim(W.ann); assert.equal(b.status, 200, b.error); const p = await payOut(b.n); assert.equal(p.sent, false); assert.match(p.said, /a moment ago/); assert.equal((await stand(W.ann)).claim.status, 'waiting');
  delete chain.slot; assert.equal(chain.slot, slot); chain.base += 2; assert.equal((await payOut(b.n)).state, 'paid'); assert.equal(has(W.ann), 602000n * X);
});
test('payments the dashboard didn\'t start are noticed once, and its own never are', async () => {
  await ready(); const look = async () => { fresh(); store._mem.forEach((_, k) => /fc:audited/.test(k) && store._mem.delete(k)); await fc._.audit(); return (await boss.get('faucet')).outside; }; assert.deepEqual(await look(), []); chain.base += 3;
  const r = await claim(W.ann); assert.equal((await payOut(r.n)).state, 'paid'); assert.deepEqual(await look(), [], 'its own payout is fine');
  const q = await claim(W.bob), n = await boss.post('fc-next', { id: q.n }); chain.submit(Buffer.from(sign(W.faucet, n.tx), 'base64')); let o = await look(); assert.equal(o.length, 1); assert.equal(o[0].to, W.bob.a); assert.equal((await look()).length, 1, 'told once'); assert.ok((await boss.get('activity')).items.some((i) => i.act === 'faucet.outside'));
  assert.equal((await boss.post('fc-outside', {})).status, 200); assert.deepEqual(await look(), []); chain.mode = 'nohistory'; await look(); chain.mode = '';
});
test('the public page only ever asks a wallet to connect and sign a message', () => { const s = require('node:fs').readFileSync(new URL('../site/assets/js/pages/faucet.js', import.meta.url), 'utf8'); assert.ok(!/signTransaction|signAndSend|sendTransaction|signAllTransactions|loadWeb3/.test(s)); assert.ok(/signMessage/.test(s)); });
test('signing in on a new phone is logged and told, a known one isn\'t', async () => {
  const a = new Admin(); a.secret = boss.secret; await a.login('boss'); const l = (await boss.get('activity')).items; assert.match(l[0].detail, /wasn't used before/); await a.login('boss'); assert.equal((await boss.get('activity')).items[0].detail, 'Signed in.');
});
test('chaos: random people, two administrators and a failing Xeris. Nobody is ever paid twice or too soon', async () => {
  for (const seed of (process.env.FAUCET_SEEDS || '11,29').split(',').map(Number)) {
    let z = seed; const rnd = (n) => (z = (z * 48271) % 2147483647) % n, pick = (l) => l[rnd(l.length)], P = [W.ann, W.bob, W.cat]; chain.mode = ''; chain.twax.set(W.faucet.a, 500000n * X); chain.xrs.set(W.faucet.a, 100n * X); for (const w of P) chain.twax.set(w.a, 600000n * X);
    later(DAY); chain.t0 = Date.now(); chain.base += 200; await record(); later(11 * MIN); const from0 = has(W.faucet), row0 = chain.rows.length, open = []; let paidMoves = 0;
    for (let i = 0; i < 170; i++) {
      chain.mode = pick(['', '', '', '', '', 'drop', 'refuse', 'nohistory', 'lost', 'down', 'empty']); let view = await boss.get('faucet'); if (view.status === 401 || !view.linked) { chain.mode = ''; await boss.login('boss'); await link(); view = await boss.get('faucet'); } const v = view.waiting || [], what = rnd(10), id = v.length ? pick(v).n : 1;
      if (what < 4) await claim(pick(P)).catch(() => {}); // Xeris may be down
      else if (what < 8) { const n = await boss.post('fc-next', { id }); if (n.ok && !n.found) { const k = rnd(6); if (k === 0) await boss.post('fc-no', { id, pay: n.pay }); else if (k === 1) open.push({ id, n }); /* the app was closed */ else { const b = { id, pay: n.pay, signed: sign(W.faucet, n.tx) }; await Promise.all([boss.post('fc-send', b), boss.post('fc-send', b)]); } } }
      else if (what === 8) { await boss.post('fc-check', { id }); if (open.length && rnd(2)) { const o = open.shift(); await boss.post('fc-send', { id: o.id, pay: o.n.pay, signed: sign(W.faucet, o.n.tx) }); } } // an old confirmation turns up late
      else later(pick([1, 3, 6, 11]) * MIN);
    }
    chain.mode = ''; for (let i = 0; i < 3; i++) { later(20 * MIN); fresh(); await fc.touch(true); } await boss.login('boss');
    const sent = chain.rows.slice(row0).filter((r) => r.from === W.faucet.a && r.status === 'confirmed' && r.tx_type === 'token_transfer'), cs = (await fc._.all()).filter((c) => c.kind === 'claim'), paid = cs.filter((c) => c.status === 'paid' && sent.some((r) => r.signature === c.sig)); paidMoves = sent.length;
    assert.ok(paidMoves > 3, `seed ${seed} paid ${paidMoves}`); assert.equal(new Set(sent.map((r) => r.signature)).size, sent.length); assert.equal(paid.length, sent.length, 'every payment belongs to exactly one claim'); assert.equal(from0 - has(W.faucet), BigInt(sent.length) * 1000n * X); assert.ok(!cs.some((c) => c.status === 'paying'), 'nothing is stuck');
    for (const w of P) { const mine = cs.filter((c) => c.wallet === w.a).sort((a, b) => a.at - b.at); for (let i = 1; i < mine.length; i++) assert.ok(mine[i].at - mine[i - 1].at >= 10 * MIN - 1, 'claims are at least the wait apart'); }
  }
});
test('no key: nothing in the faucet\'s code can sign', () => { const fs = require('node:fs'); for (const f of ['../api/faucet.js', '../api/_lib/faucet.js']) assert.ok(!/createPrivateKey|crypto\.sign|\.sign\(|PRIVATE|SECRET_KEY/.test(fs.readFileSync(new URL(f, import.meta.url), 'utf8')), f); });
