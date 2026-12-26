// Tests the creator economy from end to end against a pretend Xeris (tools/fake-chain.mjs).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { Chain, wallet } from './fake-chain.mjs';
const require = createRequire(import.meta.url), X = 10n ** 9n, MIN = 60000;
// time travel: everything reads the clock through Date.now
const clock = Date.now; let skew = 0; Date.now = () => clock() + skew; const later = (ms) => { skew += ms; };
let chain, srv, api, base, cr, gov, sub, store, net, txs, auth, ip = 0;
const log = console.log, quiet = () => { console.log = () => {}; console.error = () => {}; };
const W = Object.fromEntries(['ann', 'bob', 'cat', 'dan', 'eve', 'payer', 'treasury', 'approver', 'ballot', 'dev'].map((n) => [n, wallet(n)]));
const PLAN = { name: 'Block Racer', summary: 'A racing game where every lap is a payment.', scope: 'Phone game with a small server. Players pay entry in XRS and the winner is paid out.', audience: 'Xeris holders who play phone games', kind: 'game', link: 'https://example.com/racer' };

before(async () => {
  chain = new Chain(); srv = http.createServer((q, s) => chain.handle(q, s)); await new Promise((k) => srv.listen(0, '127.0.0.1', k));
  const N = `http://127.0.0.1:${srv.address().port}`; for (const k of ['VERCEL', 'VERCEL_ENV', 'CREATORS_MODE', 'CREATORS_ESCROW', 'CREATORS_PAY', 'CREATORS_SPLIT', 'CREATORS_NATIVE', 'XERIS_SUBNET_IX']) delete process.env[k];
  Object.assign(process.env, { TWAX_ALLOW_LOCAL_NODE: '1', XERIS_MAINNET_RPC: N, XERIS_EXPLORER_API: N, OPS_MEMORY_STORE: '1', OPS_SECRET: 'x'.repeat(40) });
  const h = require('../api/creators.js'); cr = require('../api/_lib/creators.js'); gov = require('../api/_lib/gov.js'); sub = require('../api/_lib/subnet.js'); store = require('../api/_lib/store.js'); net = require('../api/_lib/net.js'); txs = require('../api/_lib/tx.js'); auth = require('../api/_lib/auth.js');
  api = http.createServer((q, s) => h(q, s)); await new Promise((k) => api.listen(0, '127.0.0.1', k)); base = `http://127.0.0.1:${api.address().port}`; quiet();
});
after(() => { srv.close(); api.close(); console.log = log; });
async function reset(env = {}) {
  for (const k of ['VERCEL_ENV', 'CREATORS_MODE', 'CREATORS_ESCROW', 'CREATORS_PAY', 'CREATORS_SPLIT', 'CREATORS_NATIVE', 'XERIS_SUBNET_IX']) delete process.env[k];
  store._mem.clear(); net._clear(); const c = new Chain(); for (const k of Object.keys(c)) chain[k] = c[k];
  for (const w of Object.values(W)) chain.fund(w.a, 20000n * X);
  for (const [w, n] of [['ann', 1000n], ['bob', 40000n], ['cat', 30000n], ['dan', 5000n]]) chain.fund(W[w].a, 0n, n * X);
  Object.assign(process.env, env); // set first: the storage name depends on nothing here
  await store.run('SET', 'cr:addr', JSON.stringify({ ballot: W.ballot.a, approver: W.approver.a, dev: W.dev.a }));
  await store.run('SET', 'wallets', JSON.stringify({ treasury: W.treasury.a }));
}
beforeEach(() => { net._forget(); return reset(); });
const fresh = () => { for (const k of [...store._mem.keys()]) if (/:rl:|:cr:(touched|synced|look|marked)/.test(k)) store._mem.delete(k); net._clear(); };
async function call(method, act, b, q = '', headers = {}) {
  fresh(); const r = await fetch(`${base}/api/creators?do=${act}${q}`, { method, headers: { 'x-real-ip': `10.0.${ip >> 8}.${ip++ & 255}`, ...(method === 'POST' ? { 'content-type': 'application/json', 'x-twax': '1', origin: base } : {}), ...headers }, body: method === 'POST' ? (typeof b === 'string' ? b : JSON.stringify(b)) : undefined });
  return { status: r.status, h: r.headers, ...(await r.json()) };
}
const step = async () => { fresh(); await cr.touch(); }; // what an open page asks for in the background
const get = async (a, q) => { if (['project', 'overview'].includes(a)) await step(); return call('GET', a, null, q); }, post = (a, b, h) => call('POST', a, b, '', h);
const signed = (w, tx) => { const raw = Buffer.from(tx, 'base64'), m = raw.subarray(65); return Buffer.concat([Buffer.from([1]), w.sign(m), m]).toString('base64'); };
async function say(w, purpose, data) { const a = await post('ask', { purpose, address: w.a, data }); if (!a.ok) return a; return post('prove', { ask: a.ask, signature: w.sign(a.message).toString('base64') }); }
async function confirm(w, b) { const s = await post('start', { ...b, address: w.a }); if (!s.ok) return s; const r = await post('send', { job: s.job, signed: signed(w, s.tx) }); if (!r.ok || !r.sent) return { ...r, job: s.job }; return { ...(await post('check', { job: s.job })), job: s.job, part: s.part }; }
async function apply(w = W.ann, more = {}) { const r = await say(w, 'apply', { ...PLAN, ...more }); assert.equal(r.status, 200, r.error); return r; }
async function open(w, more) { const r = await apply(w, more); const d = await post('deposit', { token: r.token }); assert.equal(d.status, 200, d.error); await opens(); return r.n; }
// two readings of the holder list, with a random wait in between
const opens = async (ms = 50000) => { await step(); later(ms); await step(); };
const vote = (w, n, choice) => confirm(W[w], { kind: 'vote', n, choice });
const settle = async (n) => { later(16 * MIN); await get('project', `&n=${n}`); later(6 * MIN); for (let i = 0; i < 3; i++) await get('project', `&n=${n}`); return (await get('project', `&n=${n}`)).project; };

/* ---- the rules by themselves ---- */
test('a vote is an exact amount, and practice and real votes can never be mixed up', () => {
  assert.equal(gov.voteAmount('live', 12, 'yes'), 1000121n); assert.equal(gov.voteAmount('practice', 12, 'no'), 2000122n);
  for (const kind of ['live', 'practice']) for (const n of [1, 9, 10, 4321, 99999]) for (const c of ['yes', 'no', 'abstain']) { assert.deepEqual(gov.readVote(kind, gov.voteAmount(kind, n, c)), { n, choice: c }); assert.equal(gov.readVote(kind === 'live' ? 'practice' : 'live', gov.voteAmount(kind, n, c)), null); }
  for (const a of ['1000000', '1000010', '1000014', '1000120', '5', '999999999999', 'x', null, -5]) assert.equal(gov.readVote('live', a), null, String(a));
  for (const bad of [0, 1.5, 100000, NaN]) assert.throws(() => gov.voteAmount('live', bad, 'yes')); assert.throws(() => gov.voteAmount('live', 1, 'maybe'));
});
test('counting: last vote wins, late and early votes don\'t count, a tie is a No, quorum is rounded up', () => {
  const rules = { ...gov.PRESET, quorumPct: '10', minVoters: '1' }, powers = { a: '60', b: '60', c: '880' }, v = (c, s, g = 'g' + s) => ({ c, s, g });
  const t = (votes, o = {}) => gov.tally({ votes, powers, eligible: '1000', startSlot: 10, endSlot: 20, rules: { ...rules, ...o } });
  assert.equal(t({ a: [v('no', 11), v('yes', 15), v('no', 21)], b: [v('yes', 10)], c: [] }).outcome, 'expired', '60 of 1000 is under 10%');
  assert.equal(t({ a: [v('yes', 11)], b: [v('no', 12)] }).outcome, 'denied', 'a tie is a No');
  assert.equal(t({ a: [v('yes', 11)], b: [v('yes', 20)] }).outcome, 'approved', 'the last block counts');
  assert.equal(t({ a: [v('yes', 11)], b: [v('abstain', 12)] }).quorum, false, 'abstain is left out unless the rules say so'); assert.equal(t({ a: [v('yes', 11)], b: [v('abstain', 12)] }, { abstainCounts: true }).outcome, 'approved');
  assert.equal(t({ c: [v('yes', 12)] }, { minVoters: '2' }).outcome, 'expired', 'one big wallet isn\'t enough'); assert.equal(t({ zed: [v('yes', 12)], ['__proto__x']: [v('yes', 12)] }).voters, 0, 'wallets outside the snapshot don\'t count');
  assert.equal(t({}, { quorumPct: '0' }).outcome, 'expired', 'nobody voting is never a Yes');
  assert.equal(gov.tally({ votes: { a: [v('yes', 11)] }, powers: { a: '100' }, eligible: '1001', startSlot: 10, endSlot: 20, rules }).quorum, false, '100 of 1001 is just under 10%');
  assert.equal(t({ a: [v('yes', 15, 'x'), v('no', 15, 'y')] }).no, '60', 'two votes in one block always resolve the same way'); assert.equal(t({ a: [v('no', 15, 'y'), v('yes', 15, 'x')] }).no, '60');
});
test('the fee: exact split, never more than 10%, and a payment that can\'t pay the fee doesn\'t happen at all', () => {
  assert.deepEqual(sub.split(10000n, 100), { tax: 100n, net: 9900n }); assert.deepEqual(sub.split(99n, 100), { tax: 0n, net: 99n }); assert.deepEqual(sub.split(1000n * X, 0), { tax: 0n, net: 1000n * X });
  for (let i = 0; i < 400; i++) { const v = BigInt(1 + Math.floor(Math.random() * 1e15)), r = Math.floor(Math.random() * 1001), s = sub.split(v, r); assert.equal(s.tax + s.net, v); assert.ok(s.tax * 10000n <= v * BigInt(r)); }
  for (const [v, r] of [[0n, 1], [-1n, 1], [1n, 1001], [1n, -1], [1n, 1.5], [1n << 64n, 1]]) assert.throws(() => sub.split(v, r));
  let s = sub.fresh('dev'); s = sub.apply(s, { do: 'register', by: 'governance', id: 'a', owner: 'own', bps: 250 }); s = sub.apply(s, { do: 'fund', to: 'me', amount: 1000n });
  const ok = sub.apply(s, { do: 'transfer', subnet: 'a', from: 'me', value: 1000n }); assert.deepEqual([ok.accounts.me, ok.accounts.dev, ok.accounts.own], ['0', '25', '975']); assert.equal(ok.events[0].event, 'SubnetTaxCollected'); assert.equal(s.accounts.me, '1000', 'the old state is untouched');
  for (const [why, st, op] of [['no fee wallet', { ...s, devWallet: null }, {}], ['too poor', s, { value: 1001n }], ['unknown subnet', s, { subnet: 'constructor' }], ['paused', sub.apply(s, { do: 'active', id: 'a', on: false }), {}], ['pays itself', s, { from: 'own' }]]) { const was = JSON.stringify(st); assert.throws(() => sub.apply(st, { do: 'transfer', subnet: 'a', from: 'me', value: 1000n, ...op }), undefined, why); assert.equal(JSON.stringify(st), was, why); }
  assert.throws(() => sub.apply(s, { do: 'devWallet', by: ['one'], address: 'x' })); assert.throws(() => sub.apply(s, { do: 'devWallet', by: ['one', 'one'], address: 'x' })); assert.equal(sub.apply(s, { do: 'devWallet', by: ['one', 'two'], address: 'x' }).devWallet, 'x');
  assert.throws(() => sub.apply(s, { do: 'register', by: 'admin', id: 'b', owner: 'o', bps: 1 })); assert.throws(() => sub.apply(s, { do: 'register', by: 'governance', id: 'a', owner: 'o', bps: 1 }));
});
test('escrow transactions match Xeris\'s own developer kit, byte for byte', () => {
  const a = 'DnBSw4XoP21Yv55uTQMppPUvm1zmn3d3HVggPnHuNDtJ', b = '6duEFYFZmN1ouGjW7UrFf262ghPdtGj6AfFhk4gdSu8c', h = (x) => createHash('sha256').update(x).digest('hex').slice(0, 16);
  assert.equal(h(txs.pay(a, b, 1000121n)), '718fa08c2426d40c'); assert.equal(h(txs.lockTask({ id: 'twax-p-12', title: 'TWAX', note: 'n', amount: 10000000000000n, expires: 900000, approver: b })), '0c40253bc2fe1b04');
  assert.equal(h(txs.claimTask('twax-p-12', a)), 'e8db9f17e924500c'); assert.equal(h(txs.settleTask('twax-p-12', 'verify', 'abc')), '88a472e7185eb58a'); assert.equal(h(txs.identity(a, 'TWAX')), '328468cdbeda567f');
  assert.throws(() => txs.pay(a, a, 1n)); assert.throws(() => txs.settleTask('x', 'steal'));
});
test('rules can only be saved inside safe limits', () => {
  const ok = (r, p) => !gov.readRules({ ...gov.PRESET, ...r }, p).error;
  assert.ok(ok({})); assert.ok(ok(gov.PRACTICE, true)); assert.ok(!ok(gov.PRACTICE, false), 'practice rules can\'t be used for real');
  for (const r of [{ taxPct: '11' }, { taxPct: '-1' }, { taxPct: '1.234' }, { quorumPct: '0' }, { quorumPct: '101' }, { votingHours: '1' }, { votingHours: '480', graceDays: '8' }, { depositXrs: '0' }, { depositXrs: '1e4' }, { minVoters: '0' }, { disposition: 'me' }, { disposition: 'constructor' }, { quorumPct: '' }]) assert.ok(!ok(r), JSON.stringify(r));
});
test('application text is cleaned and checked', () => {
  const r = (o) => gov.readApplication({ ...PLAN, ...o });
  assert.equal(r({}).app.name, 'Block Racer'); assert.equal(r({ name: 'Safe\u202Egpj.exe\u200b Coin\u0007' }).app.name, 'Safegpj.exe Coin');
  for (const [k, v] of [['name', 'x'], ['name', 'x'.repeat(49)], ['summary', 'short'], ['scope', ''], ['kind', 'toString'], ['link', 'javascript:alert(1)'], ['link', 'http://a.com'], ['link', 'https://user:pw@a.com'], ['link', 'https://localhost']]) assert.equal(r({ [k]: v }).field, k, `${k} ${v}`);
  assert.equal(r({ link: '' }).app.link, ''); assert.equal(r({ name: undefined }).field, 'name');
});

/* ---- the whole journey ---- */
test('approved: apply, practice deposit, snapshot, votes on Xeris, result, and a subnet appears', async () => {
  const n = await open(W.ann); let d = await get('project', `&n=${n}`);
  assert.equal(d.project.status, 'voting'); assert.equal(d.project.vote.holders, 4); assert.equal(d.project.vote.eligible, String(76000n * X));
  assert.equal(d.amounts.yes, '0.002000011');
  assert.equal((await vote('bob', n, 'no')).state, 'done'); assert.equal((await vote('cat', n, 'yes')).state, 'done');
  d = await get('project', `&n=${n}`); assert.equal(d.tally.yes, String(30000n * X)); assert.equal(d.tally.no, String(40000n * X), 'new votes show straight away');
  later(MIN); assert.equal((await vote('bob', n, 'yes')).state, 'done'); assert.equal((await get('me', `&n=${n}&a=${W.bob.a}`)).choice, 'yes', 'changed their mind');
  const p = await settle(n); assert.equal(p.status, 'approved'); assert.equal(p.result.yes, String(70000n * X)); assert.equal(p.result.no, '0'); assert.equal(p.escrow.state, 'released'); assert.equal(p.subnet.id, `twax-${n}`); assert.equal(p.subnet.bps, 100);
  // anyone can recount it from the public snapshot and Xeris itself
  const s = await get('snapshot', `&n=${n}`); assert.equal(gov.snapHash(s.powers), s.hash); assert.equal(Object.values(s.powers).reduce((x, y) => x + BigInt(y), 0n), BigInt(s.eligible));
  const o = await get('overview'); assert.equal(o.turnout.approved, 1); assert.equal(o.projects[0].subnet.active, true);
});
test('denied: deposit goes back, and the same wallet has to wait', async () => {
  await store.run('SET', 'cr:rules', JSON.stringify({ version: 1, rules: { ...gov.PRACTICE, cooldownDays: '14' } }));
  const n = await open(W.ann); await vote('cat', n, 'yes'); await vote('bob', n, 'no');
  const p = await settle(n); assert.equal(p.status, 'denied'); assert.equal(p.escrow.state, 'refunded'); assert.equal(p.subnet, null);
  assert.match((await say(W.ann, 'apply', PLAN)).error, /can apply again/); later(15 * 864e5); assert.equal((await say(W.ann, 'apply', PLAN)).status, 200);
});
test('too few votes: marked as expired, deposit goes back, no waiting', async () => {
  await store.run('SET', 'cr:rules', JSON.stringify({ version: 1, rules: { ...gov.PRACTICE, quorumPct: '10', cooldownDays: '14' } }));
  const n = await open(W.ann); await vote('dan', n, 'yes'); const p = await settle(n);
  assert.equal(p.status, 'expired'); assert.equal(p.escrow.state, 'refunded'); assert.equal((await say(W.ann, 'apply', PLAN)).status, 200);
});
test('buying TWAX after voting opens gives no votes, and moving it doesn\'t double them', async () => {
  const n = await open(W.ann); chain.twax.set(W.eve.a, 900000n * X); chain.twax.set(W.eve.a, chain.twax.get(W.bob.a)); chain.twax.set(W.bob.a, 0n);
  assert.equal((await vote('eve', n, 'yes')).status, 403);
  // sending the payment by hand doesn't help either
  chain.move(W.eve.a, W.ballot.a, gov.voteAmount('practice', n, 'yes')); chain.rows.push({ id: ++chain.row, signature: '5'.repeat(88), from: W.eve.a, to: W.ballot.a, amount: gov.voteAmount('practice', n, 'yes'), block_slot: chain.slot() + 1, status: 'confirmed', tx_type: 'native_transfer' });
  await vote('bob', n, 'no'); const p = await settle(n); assert.equal(p.result.yes, '0'); assert.equal(p.result.no, String(40000n * X)); assert.equal(p.result.voters, 1);
});
test('a vote sent by hand from any wallet app counts the same', async () => {
  const n = await open(W.ann), s = signed(W.bob, txs.unsigned(txs.message(W.bob.a, [txs.pay(W.bob.a, W.ballot.a, gov.voteAmount('practice', n, 'yes'))], '0'.repeat(64))).toString('base64'));
  later(8000); chain.submit(Buffer.from(s, 'base64')); assert.equal((await settle(n)).status, 'approved');
});
test('votes after the end don\'t count, even if they are sent before the count', async () => {
  const n = await open(W.ann); await vote('cat', n, 'yes'); later(15 * MIN + 20000);
  chain.submit(Buffer.from(signed(W.bob, txs.unsigned(txs.message(W.bob.a, [txs.pay(W.bob.a, W.ballot.a, gov.voteAmount('practice', n, 'no'))], '1'.repeat(64))).toString('base64')), 'base64'));
  assert.equal((await vote('bob', n, 'no')).status, 409); later(6 * MIN); await get('project', `&n=${n}`); const p = (await get('project', `&n=${n}`)).project;
  assert.equal(p.status, 'approved'); assert.equal(p.result.no, '0');
});
test('the end block is worked out from block times, near, far back, or from noted times', async () => {
  const c = () => { net._clear(); return net.readChain(); }, t = Date.now() - 60000, right = chain.slot(t);
  assert.equal(await cr._.slotAt(t, await c()), right); assert.equal(await cr._.slotAt(Date.now() + 5000, await c()), null, 'the future isn\'t known');
  later(40 * 3600000); const far = Date.now() - 30 * 3600000; assert.equal(await cr._.slotAt(far, await c()), chain.slot(far)); assert.equal(await cr._.slotAt(t, await c()), right);
  chain.keepBlocks = 200; await store.run('LPUSH', 'cr:clock', JSON.stringify({ s: chain.slot(far - 3e5), a: chain.at(chain.slot(far - 3e5)) })); await store.run('LPUSH', 'cr:clock', JSON.stringify({ s: chain.slot(far + 3e5), a: chain.at(chain.slot(far + 3e5)) }));
  assert.ok(Math.abs((await cr._.slotAt(far, await c())) - chain.slot(far)) <= 1);
});
test('Xeris going quiet never decides a vote', async () => {
  const n = await open(W.ann); await vote('bob', n, 'yes'); later(16 * MIN); await get('project', `&n=${n}`); later(6 * MIN);
  store._mem.delete(`twax:local:cr:sync`); chain.mode = 'nohistory'; for (let i = 0; i < 3; i++) assert.equal((await get('project', `&n=${n}`)).project.status, 'voting'); chain.mode = '';
  await get('project', `&n=${n}`); assert.equal((await get('project', `&n=${n}`)).project.status, 'approved');
});
test('a flood of junk payments to the voting address can\'t hide or stop votes', async () => {
  const n = await open(W.ann); await vote('bob', n, 'yes'); chain.pageSize = 20; later(8000);
  for (let i = 0; i < 700; i++) chain.rows.push({ id: ++chain.row, signature: '4'.repeat(80) + b36(i), from: W.eve.a, to: W.ballot.a, amount: i % 2 ? gov.voteAmount('practice', n, 'no') : 1n, block_slot: chain.slot(), status: 'confirmed', tx_type: 'native_transfer' });
  later(16 * MIN); for (let i = 0; i < 14; i++) { later(MIN); await get('project', `&n=${n}`); } const p = (await get('project', `&n=${n}`)).project;
  assert.equal(p.status, 'approved'); assert.equal(p.result.voters, 1); chain.pageSize = 200;
});
const b36 = (i) => { const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZ'; return A[i % 33] + A[Math.floor(i / 33) % 33]; };
test('if the holder list can\'t be read in full, voting waits instead of opening with a wrong list', async () => {
  chain.holdersOk = false; const r = await apply(W.ann), d = await post('deposit', { token: r.token }); assert.equal(d.stage, 'pending'); assert.equal((await get('project', `&n=${r.n}`)).project.status, 'pending');
  chain.holdersOk = true; await opens(); assert.equal((await get('project', `&n=${r.n}`)).project.status, 'voting');
});

/* ---- attacks on applying and signing ---- */
test('nobody can apply, comment or deposit for someone else\'s wallet', async () => {
  const a = await post('ask', { purpose: 'apply', address: W.ann.a, data: PLAN });
  assert.match(a.message, /This is not a payment/); assert.ok(/^[\x20-\x7e\n]+$/.test(a.message), 'plain text, so the wallet will show it');
  assert.equal((await post('prove', { ask: a.ask, signature: W.eve.sign(a.message).toString('base64') })).status, 400); assert.equal((await post('prove', { ask: a.ask, signature: '' })).status, 400);
  const sig = W.ann.sign(a.message).toString('base64'); assert.equal((await post('prove', { ask: a.ask, signature: sig })).status, 200); assert.equal((await post('prove', { ask: a.ask, signature: sig })).status, 409, 'works once');
  assert.equal((await post('deposit', { token: 'x' })).status, 401); assert.equal((await post('deposit', { token: auth.seal({ n: 1, w: W.eve.a, exp: Date.now() + 1e6 }, 'creator') })).status, 409); assert.equal((await post('deposit', { token: auth.seal({ n: 1, w: W.ann.a, exp: Date.now() + 1e6 }, 'enroll') })).status, 401);
  assert.equal((await say(W.eve, 'own', { n: 1 })).status, 403); assert.equal((await say(W.ann, 'apply', PLAN)).status, 409, 'one at a time');
  const x = await post('ask', { purpose: 'own', address: W.ann.a, data: { n: 1 } }); later(11 * MIN); assert.equal((await post('prove', { ask: x.ask, signature: W.ann.sign(x.message).toString('base64') })).status, 409, 'too late');
});
test('text isn\'t published until the deposit is made', async () => { const r = await apply(W.ann); const d = await get('project', `&n=${r.n}`); assert.equal(d.project.scope, ''); assert.equal(d.project.proof, null); assert.equal((await get('overview')).projects.length, 0); });
test('if the rules change while someone is signing, they have to look again', async () => {
  const a = await post('ask', { purpose: 'apply', address: W.ann.a, data: PLAN }); await store.run('SET', 'cr:rules', JSON.stringify({ version: 5, rules: { ...gov.PRACTICE, taxPct: '9' } }));
  assert.match((await post('prove', { ask: a.ask, signature: W.ann.sign(a.message).toString('base64') })).error, /rules changed/);
  const n = await open(W.ann); await store.run('SET', 'cr:rules', JSON.stringify({ version: 6, rules: { ...gov.PRACTICE, taxPct: '10' } })); await vote('bob', n, 'yes'); assert.equal((await settle(n)).subnet.bps, 900, 'an application keeps the rules it started with');
});
test('comments: only holders, only while voting, hidden ones stay hidden', async () => {
  const n = await open(W.ann); assert.equal((await say(W.bob, 'note', { n, text: 'Looks good <img src=x onerror=alert(1)>' })).status, 200); assert.equal((await say(W.eve, 'note', { n, text: 'Hello there' })).status, 403); assert.equal((await say(W.cat, 'note', { n, text: 'x'.repeat(401) })).status, 400);
  await cr.admin.note({ n, wallet: W.bob.a, on: true }); assert.ok(!JSON.stringify((await get('project', `&n=${n}`)).notes).includes('Looks good')); assert.equal((await say(W.bob, 'note', { n, text: 'Again' })).status, 403);
  await vote('bob', n, 'yes'); await settle(n); assert.equal((await say(W.cat, 'note', { n, text: 'Too late' })).status, 409);
});
test('requests from other sites, broken requests and odd names are refused', async () => {
  assert.equal((await post('ask', {}, { origin: 'https://evil.example' })).status, 403); assert.equal((await post('ask', {}, { 'x-twax': '0' })).status, 403); assert.equal((await post('ask', 'a=b', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post('ask', '{')).status, 400); assert.equal((await post('ask', { a: 'x'.repeat(20000) })).status, 413); assert.equal((await post('ask', '[]')).status, 400);
  for (const a of ['constructor', '__proto__', 'toString']) { assert.equal((await get(a)).status, 404); assert.equal((await post(a, {})).status, 404); }
  for (const q of ['&n=0', '&n=-1', '&n=1e3', '&n=abc', '', '&n=999999', '&n[]=1']) assert.ok([400, 404].includes((await get('project', q)).status), q);
  for (const p of ['constructor', '__proto__', null, {}]) assert.equal((await post('ask', { purpose: p, address: W.ann.a })).status, 400); for (const k of ['constructor', 'toString', undefined]) assert.equal((await post('start', { kind: k, address: W.ann.a })).status, 400);
  for (const a of ['', 'x', 'not an address at all', W.ann.a + '1', null, {}, 'lp_twax-0mjttf5aik_xrs_pool']) assert.equal((await post('ask', { purpose: 'apply', address: a, data: PLAN })).status, 400, String(a));
});
test('limits stop one person from flooding the site', async () => { let last; for (let i = 0; i < 32; i++) { const r = await fetch(`${base}/api/creators?do=ask`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-twax': '1', origin: base, 'x-real-ip': '7.7.7.7' }, body: JSON.stringify({ purpose: 'apply', address: W.ann.a, data: PLAN }) }); last = r.status; await r.arrayBuffer(); } assert.equal(last, 429); });

/* ---- attacks on transactions ---- */
test('a wallet can only confirm exactly what was written', async () => {
  const n = await open(W.ann), s = await post('start', { kind: 'vote', n, choice: 'yes', address: W.bob.a }), raw = Buffer.from(s.tx, 'base64');
  const other = txs.unsigned(txs.message(W.bob.a, [txs.pay(W.bob.a, W.eve.a, 5n * X)], '0'.repeat(64))).toString('base64');
  assert.match((await post('send', { job: s.job, signed: signed(W.bob, other) })).error, /something different/); assert.match((await post('send', { job: s.job, signed: signed(W.eve, s.tx) })).error, /signature doesn't match/);
  for (const bad of ['', 'x', null, raw.toString('base64'), raw.subarray(0, 60).toString('base64')]) assert.equal((await post('send', { job: s.job, signed: bad })).status, 400);
  assert.equal((await post('send', { job: 'nope', signed: '' })).status, 404); const ok = signed(W.bob, s.tx); assert.equal((await post('send', { job: s.job, signed: ok })).sent, true); assert.equal((await post('send', { job: s.job, signed: ok })).status, 409, 'sent once');
  const late = await post('start', { kind: 'vote', n, choice: 'yes', address: W.bob.a }); later(16 * MIN); assert.equal((await post('send', { job: late.job, signed: signed(W.bob, late.tx) })).status, 409);
});
test('the wallet may use a newer block, a lost answer is found on Xeris, and a refusal can be retried', async () => {
  const n = await open(W.ann), s = await post('start', { kind: 'vote', n, choice: 'yes', address: W.bob.a }), raw = Buffer.from(s.tx, 'base64'); raw.fill(7, 65 + 68, 65 + 100); assert.equal((await post('send', { job: s.job, signed: signed(W.bob, raw.toString('base64')) })).sent, true);
  chain.mode = 'drop'; const c = await confirm(W.cat, { kind: 'vote', n, choice: 'yes' }); assert.equal(c.state, 'done'); chain.mode = 'refuse'; const r = await confirm(W.dan, { kind: 'vote', n, choice: 'yes' }); assert.equal(r.sent, false); assert.equal(r.said, 'Blockhash not found'); chain.mode = '';
  later(8000); assert.equal((await confirm(W.dan, { kind: 'vote', n, choice: 'yes' })).state, 'done');
});

/* ---- the real escrow, run on the pretend Xeris ---- */
const REAL = { VERCEL_ENV: 'production', CREATORS_MODE: 'live', CREATORS_ESCROW: 'on', CREATORS_PAY: 'on' }, LIVE = { ...gov_() };
function gov_() { return { depositXrs: '10000', votingHours: '24', quorumPct: '10', minVoters: '2', taxPct: '1', cooldownDays: '14', graceDays: '3', abstainCounts: false, disposition: 'treasury' }; }
async function goLive() { for (const k of Object.keys(REAL)) process.env[k] = REAL[k]; await store.run('SET', 'cr:rules', JSON.stringify({ version: 1, rules: LIVE })); }
const day = async (n) => { later(24 * 3600000 + 20000); await get('project', `&n=${n}`); later(6 * MIN); await get('project', `&n=${n}`); return (await get('project', `&n=${n}`)).project; };
test('real deposit, approved: locked, claimed, voted on, and paid to the treasury only after the result', async () => {
  await goLive(); const { n } = await apply(W.ann); let d = await get('project', `&n=${n}`); assert.equal(d.step.step, 'post'); assert.equal(d.step.who, W.ann.a);
  assert.equal((await post('deposit', { token: auth.seal({ n, w: W.ann.a, exp: Date.now() + 1e6 }, 'creator') })).status, 409, 'no practice deposits for real'); assert.equal((await confirm(W.eve, { kind: 'step', n })).status, 403);
  const was = chain.xrs.get(W.ann.a); assert.equal((await confirm(W.ann, { kind: 'step', n })).state, 'done'); assert.equal(was - chain.xrs.get(W.ann.a), 10000n * X + 1000000n); later(8000);
  await opens(); d = await get('project', `&n=${n}`); assert.equal(d.project.status, 'pending', 'no vote before TWAX holds the deposit'); assert.equal(d.step.step, 'identity'); assert.equal(d.step.who, W.treasury.a);
  assert.equal((await confirm(W.treasury, { kind: 'step', n })).state, 'done'); assert.equal((await confirm(W.treasury, { kind: 'step', n })).state, 'done'); assert.equal([...chain.tasks.values()][0].status, 'claimed');
  await opens(61 * MIN); d = await get('project', `&n=${n}`); assert.equal(d.project.status, 'voting'); assert.equal(d.amounts.yes, '0.001000011');
  assert.equal((await confirm(W.treasury, { kind: 'step', n })).status, 409, 'the team can\'t take the deposit while people vote'); assert.equal((await confirm(W.approver, { kind: 'step', n })).status, 409);
  await vote('bob', n, 'yes'); await vote('cat', n, 'yes'); let p = await day(n); assert.equal(p.status, 'approved'); assert.equal(p.escrow.state, 'claimed');
  const t = chain.xrs.get(W.treasury.a); assert.equal((await confirm(W.treasury, { kind: 'step', n })).state, 'done'); assert.equal((await confirm(W.treasury, { kind: 'step', n })).status, 403); assert.equal((await confirm(W.approver, { kind: 'step', n })).state, 'done');
  p = (await get('project', `&n=${n}`)).project; assert.equal(p.escrow.state, 'released'); assert.equal(chain.xrs.get(W.treasury.a) - t, 10000n * X - 1000000n); assert.equal((await get('project', `&n=${n}`)).step, null);
});
test('real deposit, denied: nobody at TWAX can touch it, and Xeris gives every XRS back', async () => {
  await goLive(); const { n } = await apply(W.ann), was = chain.xrs.get(W.ann.a); await confirm(W.ann, { kind: 'step', n }); later(8000); await get('overview'); await confirm(W.treasury, { kind: 'step', n }); await confirm(W.treasury, { kind: 'step', n }); await opens(61 * MIN);
  await vote('bob', n, 'no'); await vote('cat', n, 'yes'); const p = await day(n); assert.equal(p.status, 'denied'); assert.equal(p.escrow.state, 'refunding');
  for (const w of ['treasury', 'approver', 'ann']) assert.equal((await confirm(W[w], { kind: 'step', n })).status, 409);
  later(9 * 864e5); await get('project', `&n=${n}`); assert.equal((await get('project', `&n=${n}`)).project.escrow.state, 'refunded'); assert.equal(was - chain.xrs.get(W.ann.a), 1000000n, 'only the network fee is gone');
});
test('real deposit: a stranger claiming it first is noticed, and they can\'t be paid', async () => {
  await goLive(); const { n } = await apply(W.ann); await confirm(W.ann, { kind: 'step', n }); const id = [...chain.tasks.keys()][0]; chain.ids.add(W.eve.a);
  later(8000); chain.submit(Buffer.from(signed(W.eve, txs.unsigned(txs.message(W.eve.a, [txs.claimTask(id, W.eve.a)], '2'.repeat(64))).toString('base64')), 'base64')); await get('project', `&n=${n}`); const d = await get('project', `&n=${n}`); assert.equal(d.project.escrow.taken, true); assert.equal(d.step, null); assert.equal(d.project.status, 'void'); assert.match(d.project.why, /another wallet/);
});
test('real deposit: two taps can\'t lock it twice, and an unread escrow is never called refunded', async () => {
  await goLive(); const { n } = await apply(W.ann), a = await post('start', { kind: 'step', n, address: W.ann.a }); chain.fund(W.ann.a, 10000n * X); later(4000); const b = await post('start', { kind: 'step', n, address: W.ann.a });
  assert.equal((await post('send', { job: a.job, signed: signed(W.ann, a.tx) })).sent, true); assert.equal((await post('send', { job: b.job, signed: signed(W.ann, b.tx) })).status, 409); assert.equal(chain.tasks.size, 1); assert.equal((await post('check', { job: a.job })).state, 'done');
  chain.mode = 'notasks'; later(16 * 864e5); await get('project', `&n=${n}`); const e = (await get('project', `&n=${n}`)).project.escrow; assert.equal(e.overdue, true); assert.notEqual(e.state, 'refunded'); chain.mode = '';
});
test('real mode refuses to open with anything missing', async () => {
  process.env.VERCEL_ENV = 'production'; assert.equal((await get('overview')).mode, 'closed'); assert.equal((await say(W.ann, 'apply', PLAN)).status, 409); await goLive(); delete process.env.CREATORS_ESCROW; let o = await get('overview'); assert.equal(o.open, false); assert.match(o.why.join(), /waiting for Xeris/); assert.equal((await say(W.ann, 'apply', PLAN)).status, 409);
  await goLive(); await store.run('SET', 'cr:stop', '{"at":1}'); assert.equal((await say(W.ann, 'apply', PLAN)).status, 409); await store.run('DEL', 'cr:stop'); assert.equal((await get('overview')).open, true); assert.equal((await post('practice-pay', { n: 1, amountXrs: '1' })).status, 409);
});
test('on the test site a real deposit is never more than 1 XRS', async () => { process.env.CREATORS_ESCROW = 'on'; const { n } = await apply(W.ann); await confirm(W.ann, { kind: 'step', n }); assert.equal([...chain.tasks.values()][0].reward, X); });

/* ---- paying a project ---- */
async function shop(env = {}) { const n = await open(W.ann); await vote('bob', n, 'yes'); assert.equal((await settle(n)).status, 'approved'); Object.assign(process.env, { CREATORS_PAY: 'on', ...env }); return n; }
test('payments: the fee goes to the fee wallet first, then the rest to the creator, and it\'s published', async () => {
  const n = await shop(), y = await post('pay-new', { n, address: W.payer.a, amountXrs: '0.5' }); assert.deepEqual([y.fee, y.net, y.dev, y.to], ['0.005', '0.495', W.dev.a, W.ann.a]);
  const dev = chain.xrs.get(W.dev.a), ann = chain.xrs.get(W.ann.a); const a = await confirm(W.payer, { kind: 'pay', payment: y.payment }); assert.equal(a.part, 'tax'); assert.equal(a.state, 'done'); assert.equal(chain.xrs.get(W.ann.a), ann, 'the creator isn\'t paid before the fee is');
  const b = await confirm(W.payer, { kind: 'pay', payment: y.payment }); assert.equal(b.part, 'net'); assert.equal(chain.xrs.get(W.dev.a) - dev, 5000000n); assert.equal(chain.xrs.get(W.ann.a) - ann, 495000000n); assert.equal((await confirm(W.payer, { kind: 'pay', payment: y.payment })).status, 409, 'can\'t be paid twice');
  const o = await get('overview'); assert.equal(o.fees.total, '5000000'); assert.equal(o.fees.count, 1); assert.deepEqual([o.fees.events[0].event, o.fees.events[0].subnet, o.fees.events[0].value], ['SubnetTaxCollected', `twax-${n}`, '500000000']);
});
test('payments: refused when the wallet is short, wrong, paused, or over the test limit', async () => {
  const n = await shop(), pay = (o) => post('pay-new', { n, address: W.payer.a, amountXrs: '0.5', ...o });
  assert.equal((await pay({ amountXrs: '1.1' })).status, 409); for (const a of ['0', '-1', 'x', '0.0001', '1e3', '']) assert.equal((await pay({ amountXrs: a })).status, 400, a); assert.equal((await pay({ address: W.ann.a })).status, 409); assert.equal((await pay({ address: W.dev.a })).status, 409); assert.equal((await pay({ n: 77 })).status, 409);
  const y = await pay({}); assert.equal((await confirm(W.eve, { kind: 'pay', payment: y.payment })).status, 403); chain.xrs.set(W.payer.a, 100000000n); assert.match((await confirm(W.payer, { kind: 'pay', payment: y.payment })).error, /needs at least 0.502/, 'nobody pays only the fee'); chain.xrs.set(W.payer.a, 9n * X);
  await cr.admin.active({ n, on: false }); assert.equal((await pay({})).status, 409); assert.equal((await confirm(W.payer, { kind: 'pay', payment: y.payment })).status, 409); delete process.env.CREATORS_PAY; await cr.admin.active({ n, on: true }); assert.equal((await pay({})).status, 409);
});
test('payments: two taps can\'t charge the fee twice', async () => {
  const n = await shop(), y = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }), a = await post('start', { kind: 'pay', payment: y.payment, address: W.payer.a }); later(4000); const b = await post('start', { kind: 'pay', payment: y.payment, address: W.payer.a });
  assert.equal((await post('send', { job: a.job, signed: signed(W.payer, a.tx) })).sent, true); assert.equal((await post('send', { job: b.job, signed: signed(W.payer, b.tx) })).status, 409); await post('check', { job: a.job }); await post('check', { job: a.job }); assert.equal((await get('overview')).fees.count, 1);
  assert.equal((await post('send', { job: b.job, signed: signed(W.payer, b.tx) })).status, 409, 'an old one can\'t be used later');
});
test('payments: fee and payment together when the wallet allows it, and the native way once Xeris has it', async () => {
  const n = await shop({ CREATORS_SPLIT: 'on' }), y = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }), r = await confirm(W.payer, { kind: 'pay', payment: y.payment }); assert.equal(r.part, 'both'); assert.equal((await get('payment', `&id=${y.payment}`)).next, null);
  process.env.CREATORS_NATIVE = 'on'; assert.equal((await get('overview')).switches.native, false, 'the switch alone isn\'t enough'); for (const bad of ['{"register":11,"transfer":12}', '{"register":62}', 'x', '{"register":62,"transfer":62}']) { process.env.XERIS_SUBNET_IX = bad; assert.equal((await get('overview')).switches.native, false, bad); }
  process.env.XERIS_SUBNET_IX = '{"register":62,"transfer":63}'; const z = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }), s = await post('start', { kind: 'pay', payment: z.payment, address: W.payer.a }); assert.equal(s.part, 'both', 'not before the subnet is registered');
});
test('practice payments follow the exact subnet rules, including undoing everything when the fee fails', async () => {
  const n = await shop(); delete process.env.CREATORS_PAY; const a = await post('practice-pay', { n, amountXrs: '250' }); assert.deepEqual([a.went, a.fee, a.net], [true, '2.5', '247.5']); const b = await post('practice-pay', { n, amountXrs: '250', breakIt: true }); assert.equal(b.went, false);
  const o = await get('overview'); assert.equal(o.fees.practice.total, '2500000000'); assert.equal(o.fees.practice.events.length, 1); assert.equal(o.fees.total, '0', 'practice never shows up as real'); await cr.admin.active({ n, on: false }); assert.equal((await post('practice-pay', { n, amountXrs: '1' })).went, false);
});
test('linking a coin: only the creator, and only a coin their wallet or the fee wallet launched', async () => {
  const n = await shop(); chain.coinBy = W.eve.a; assert.equal((await say(W.ann, 'coin', { n, coin: 'coin-abc' })).status, 409); chain.coinBy = W.ann.a; assert.equal((await say(W.eve, 'coin', { n, coin: 'coin-abc' })).status, 403); assert.equal((await say(W.ann, 'coin', { n, coin: '../x' })).status, 400); assert.equal((await say(W.ann, 'coin', { n, coin: 'lp_coin-abc' })).status, 200); assert.equal((await get('project', `&n=${n}`)).project.subnet.coin.token, 'lp_coin-abc');
});

/* ---- the team's powers ---- */
test('the fee wallet needs two different administrators, and the voting address can\'t move mid-vote', async () => {
  const people = (...l) => store.tx(l.map((id) => ['HSET', 'users', id, JSON.stringify({ id, role: 'admin' })])), A = cr.admin; process.env.VERCEL_ENV = 'production'; await people('zach');
  assert.equal((await A.dev({ address: W.eve.a }, 'zach')).state, 'waiting', 'even alone, never by one person on the live site'); await assert.rejects(A.dev({ act: 'confirm', address: W.eve.a }, 'zach')); await people('lynxx');
  await assert.rejects(A.dev({ act: 'confirm', address: W.ann.a }, 'lynxx'), /changed/); assert.equal((await A.view()).addresses.dev, W.dev.a); assert.equal((await A.dev({ act: 'confirm', address: W.eve.a }, 'lynxx')).state, 'changed'); assert.equal((await A.view()).addresses.dev, W.eve.a);
  await assert.rejects(A.dev({ which: 'approver', address: W.treasury.a }, 'zach'), /other than the treasury/); assert.equal((await A.dev({ which: 'approver', address: W.eve.a }, 'zach')).state, 'waiting'); await assert.rejects(A.address({ which: 'approver', address: W.eve.a }), undefined, 'no short way');
  await store.run('HSET', 'users', 'fresh', JSON.stringify({ id: 'fresh', role: 'admin', createdAt: Date.now() - 2 * 864e5 })); await assert.rejects(A.dev({ which: 'approver', act: 'confirm', address: W.eve.a }, 'fresh'), /less than 3 days/); await store.run('HSET', 'users', 'fresh', JSON.stringify({ id: 'fresh', role: 'admin', createdAt: 1, roleAt: Date.now() })); await assert.rejects(A.dev({ which: 'approver', act: 'confirm', address: W.eve.a }, 'fresh'), /less than 3 days/);
  await assert.rejects(A.dev({ address: W.ballot.a }, 'zach'), /voting address/); await A.dev({ address: W.dev.a }, 'zach'); await store.run('HDEL', 'users', 'zach'); await assert.rejects(A.dev({ act: 'confirm', address: W.dev.a }, 'lynxx'), /no longer/); await assert.rejects(A.address({ which: 'dev', address: W.eve.a })); await assert.rejects(A.address({ which: 'ballot', address: W.treasury.a }));
  delete process.env.VERCEL_ENV; await open(W.ann); await assert.rejects(A.address({ which: 'ballot', address: W.eve.a }), /vote is open/); process.env.VERCEL_ENV = 'production'; await assert.rejects(async () => A.end({ n: 1 }), /test site/);
});
test('hiding a project never touches its vote or deposit', async () => { const n = await open(W.ann); await cr.admin.hide({ n, on: true }); assert.ok(!JSON.stringify(await get('project', `&n=${n}`)).includes('racing game')); await vote('bob', n, 'yes'); const p = await settle(n); assert.equal(p.status, 'approved'); });

/* ---- found by the independent review on 26 December 2026. Each of these used to work ---- */
const byHand = (w, list) => { for (let i = 0; i < list.length; i += 7) chain.submit(Buffer.from(signed(W[w], txs.unsigned(txs.message(W[w].a, list.slice(i, i + 7), String(i + 1).padStart(64, '3'))).toString('base64')), 'base64')); };
const ballotPay = (w, n, c) => txs.pay(W[w].a, W.ballot.a, gov.voteAmount('practice', n, c));
async function locked(w = 'ann') { const { n } = await apply(W[w]); assert.equal((await confirm(W[w], { kind: 'step', n })).state, 'done'); later(8000); return n; }
async function held(w) { const n = await locked(w); await confirm(W.treasury, { kind: 'step', n }); if ((await get('project', `&n=${n}`)).step?.step === 'claim') await confirm(W.treasury, { kind: 'step', n }); return n; }
test('a creator who takes the deposit back gets no vote, and can\'t use it for a second application', async () => {
  await goLive(); const n = await locked(), id = [...chain.tasks.keys()][0]; await opens(61 * MIN); byHand('ann', [txs.settleTask(id, 'cancel')]); await step(); later(MIN); const p = (await get('project', `&n=${n}`)).project;
  assert.equal(p.status, 'void'); assert.match(p.why, /went back/); assert.equal((await confirm(W.treasury, { kind: 'step', n })).status, 409); assert.equal((await get('overview')).turnout.votes, 0);
});
test('once TWAX holds the deposit it can\'t be taken back, and a deposit that is gone never leads to a yes', async () => {
  await goLive(); const n = await held(), t = [...chain.tasks.values()][0]; byHand('ann', [txs.settleTask(t.task_id, 'cancel')]); assert.equal(t.status, 'claimed'); await opens(61 * MIN); assert.equal((await get('project', `&n=${n}`)).project.status, 'voting');
  await vote('bob', n, 'yes'); await vote('cat', n, 'yes'); t.status = 'rejected'; await day(n); const p = (await get('project', `&n=${n}`)).project; assert.equal(p.status, 'void'); assert.equal(p.subnet, null);
});
test('a deposit that is about to run out can\'t open a vote', async () => {
  await goLive(); const n = await held(); chain.holdersOk = false; later(6 * 864e5); await step(); chain.holdersOk = true; await opens(61 * MIN); await step(); const p = (await get('project', `&n=${n}`)).project; assert.equal(p.status, 'void'); assert.match(p.why, /ran out|went back/);
});
test('nobody can bury their own vote under late ones to change a result', async () => {
  const n = await open(W.ann); await vote('bob', n, 'no'); await vote('cat', n, 'yes'); later(15 * MIN + 8000); byHand('bob', Array.from({ length: 28 }, (_, i) => ballotPay('bob', n, i % 2 ? 'yes' : 'abstain')));
  store._mem.delete('twax:local:cr:sync'); store._mem.delete('twax:local:cr:votes:' + n); later(6 * MIN); for (let i = 0; i < 5; i++) await step(); const p = (await get('project', `&n=${n}`)).project; assert.equal(p.status, 'denied'); assert.equal(p.result.no, String(40000n * X));
});
test('TWAX moved while the list is being read, or borrowed for a moment, never counts twice', async () => {
  for (let i = 0; i < 80; i++) chain.fund(wallet('filler' + i).a, 0n, 2n * X); const [a, z] = [W.bob, W.eve].sort((x, y) => (x.a < y.a ? -1 : 1)); chain.twax.set(W.bob.a, 0n); chain.twax.set(W.eve.a, 0n); chain.twax.set(a.a, 40000n * X); let moves = 0;
  // in both readings, TWAX goes from an early page to a later one, and back again afterwards
  chain.onHolders = (after) => { if (after > a.a && chain.twax.get(a.a) && moves < 6) { moves++; chain.twax.set(z.a, 40000n * X); chain.twax.set(a.a, 0n); later(4000); } else if (!after && chain.twax.get(z.a) && moves < 6) { chain.twax.set(a.a, 40000n * X); chain.twax.set(z.a, 0n); } };
  const { token } = await apply(W.ann); await post('deposit', { token }); for (let i = 0; i < 12 && moves < 6; i++) { await step(); later(8000); } assert.equal(moves, 6); chain.onHolders = null; await step(); later(50000); chain.fund(W.payer.a, 0n, 900000n * X); for (let i = 0; i < 3; i++) { await step(); later(50000); } const s = await get('snapshot', '&n=1'); chain.twax.delete(W.payer.a);
  assert.ok(s.powers, 'it opened in the end'); assert.ok(BigInt(s.powers[a.a] || 0) + BigInt(s.powers[z.a] || 0) <= 40000n * X);
});
test('thousands of dust wallets can\'t stop a vote from opening', async () => {
  const slow = chain.get; chain.get = function (u) { return Chain.prototype.get.call(this, u); }; for (let i = 0; i < 3000; i++) chain.twax.set(wallet('dust' + i).a, 1n);
  const { n, token } = await apply(W.ann); await post('deposit', { token }); for (let i = 0; i < 30 && (await get('project', `&n=${n}`)).project.status === 'pending'; i++) { fresh(); await cr.touch(Date.now() + 40).catch(() => {}); later(20000); }
  const d = (await get('project', `&n=${n}`)).project; assert.equal(d.status, 'voting'); assert.equal(d.vote.holders, 4, 'dust isn\'t listed'); chain.get = slow;
});
test('the app closing after signing never strands a deposit or a payment', async () => {
  await goLive(); const { n } = await apply(W.ann), s = await post('start', { kind: 'step', n, address: W.ann.a }); await post('send', { job: s.job, signed: signed(W.ann, s.tx) }); later(8000); await step(); const p = (await get('project', `&n=${n}`)).project; assert.equal(p.status, 'pending'); assert.equal(p.busy, false); assert.equal((await store.hashAll('cr:sent'))[s.job], undefined);
});
test('a storage failure while sending never locks a project for good', async () => {
  await goLive(); const { n } = await apply(W.ann), s = await post('start', { kind: 'step', n, address: W.ann.a }), key = 'twax:production:cr:job:' + s.job, j = JSON.parse((store._mem.get(key) || store._mem.get('twax:local:cr:job:' + s.job)).v);
  await cr._.change(n, (p) => { p.pending = j.id; return []; }); await store.run('HSET', 'cr:sent', j.id, '1'); assert.equal((await post('send', { job: s.job, signed: signed(W.ann, s.tx) })).sent, true, 'the same one can be sent again');
  const e = await apply(W.eve), t = await post('start', { kind: 'step', n: e.n, address: W.eve.a }); await cr._.change(e.n, (p) => { p.pending = t.job; return []; }); await store.run('HSET', 'cr:sent', t.job, '1'); later(16 * MIN); await step(); await step(); assert.equal((await get('project', `&n=${e.n}`)).project.busy, false); assert.equal((await confirm(W.eve, { kind: 'step', n: e.n })).state, 'done');
});
test('one bad, empty answer from Xeris can\'t lose votes', async () => {
  const n = await open(W.ann); await vote('bob', n, 'no'); await vote('cat', n, 'yes'); later(16 * MIN); await step(); later(6 * MIN); chain.mode = 'empty'; for (let i = 0; i < 4; i++) await step(); assert.equal((await get('project', `&n=${n}`)).project.status, 'voting'); chain.mode = ''; for (let i = 0; i < 4; i++) await step(); assert.equal((await get('project', `&n=${n}`)).project.status, 'denied');
});
test('a pause never stops a vote, and the treasury can\'t move while deposits are open', async () => {
  const n = await open(W.ann); await cr.admin.stop({ on: true, why: 'test' }, 'op'); assert.equal((await vote('bob', n, 'yes')).state, 'done'); assert.equal((await say(W.cat, 'apply', PLAN)).status, 409); assert.equal((await settle(n)).status, 'approved'); await cr.admin.stop({ on: false }, 'op');
  await goLive(); await locked('cat'); await assert.rejects(cr.admin.treasury(W.eve.a), /deposits are open/); await reset(); await assert.rejects(cr.admin.treasury(W.approver.a), /different wallet/);
});
test('a payment that half happened is never charged again, and dust can\'t hide one that didn\'t', async () => {
  const n = await shop({ CREATORS_SPLIT: 'on' }), y = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }); chain.mode = 'vague'; const s = await post('start', { kind: 'pay', payment: y.payment, address: W.payer.a }); await post('send', { job: s.job, signed: signed(W.payer, s.tx) }); assert.equal((await post('check', { job: s.job })).state, 'sent'); assert.equal((await post('start', { kind: 'pay', payment: y.payment, address: W.payer.a })).status, 409); chain.mode = ''; assert.equal((await post('check', { job: s.job })).state, 'done'); assert.equal((await get('overview')).fees.count, 1);
  const twin = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }), u = await post('start', { kind: 'pay', payment: twin.payment, address: W.payer.a }); if (u.tx === s.tx) assert.equal((await post('send', { job: u.job, signed: signed(W.payer, u.tx) })).status, 409, 'one transaction never counts as two payments'); later(9000);
  const z = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }), t = await post('start', { kind: 'pay', payment: z.payment, address: W.payer.a }), real = chain.submit; chain.submit = () => 'x'; await post('send', { job: t.job, signed: signed(W.payer, t.tx) }); chain.submit = real; chain.pageSize = 20; later(15 * MIN);
  for (let i = 0; i < 300; i++) chain.rows.push({ id: ++chain.row, signature: '6'.repeat(80) + b36(i), from: W.eve.a, to: W.payer.a, amount: 1n, block_slot: chain.slot(), status: 'confirmed', tx_type: 'native_transfer' }); let r; for (let i = 0; i < 9 && r !== 'gone'; i++) r = (await post('check', { job: t.job })).state; assert.equal(r, 'gone'); chain.pageSize = 200;
});
test('the end block is never guessed while Xeris can still be asked', async () => { net._clear(); const t = Date.now() - 20 * MIN; later(MIN); chain.mode = 'noblocks'; assert.equal(await cr._.slotAt(t, await net.readChain()), null); chain.mode = ''; });
test('unpaid applications stay private, make room for others, and special keys prove nothing', async () => {
  const { n } = await apply(W.ann); assert.equal((await get('project', `&n=${n}`)).project.name, 'Application 1'); later(7 * 3600000); await step(); assert.equal((await get('project', `&n=${n}`)).status, 404);
  for (const k of ['01' + '00'.repeat(31), '00'.repeat(32), 'ec' + 'ff'.repeat(30) + '7f', '01' + '00'.repeat(30) + '80']) { const a = txs.b58(Buffer.from(k, 'hex')); assert.equal(txs.signedBy(a, Buffer.from('x'), Buffer.concat([Buffer.from('01' + '00'.repeat(31), 'hex'), Buffer.alloc(32)])), false); }
});
test('a decimal comma is refused instead of being read as a much bigger amount', async () => {
  const n = await shop(), sim = require('../api/_lib/sim.js'); for (const a of ['0,001', '0,5', '1,5', '1,000', '1.000,5']) assert.equal((await post('pay-new', { n, address: W.payer.a, amountXrs: a })).status, 400, a);
  assert.equal(sim.parseUnits('0,5'), null); assert.equal(sim.parseUnits('0,001'), null); assert.equal(sim.parseUnits('1,50'), null); assert.equal(sim.parseUnits('10,000.5'), 10000500000000n); assert.equal(sim.parseUnits('1,000,000'), 1000000n * X); assert.ok(gov.readRules({ ...gov.PRESET, depositXrs: '1,5' }).error);
});
test('a payment whose fee was paid can be finished later from any phone, and is never charged a second fee', async () => {
  const n = await shop(), y = await post('pay-new', { n, address: W.payer.a, amountXrs: '0.5' }); assert.equal((await get('me', `&n=${n}&a=${W.payer.a}`)).half, null); await confirm(W.payer, { kind: 'pay', payment: y.payment });
  assert.equal((await get('me', `&n=${n}&a=${W.payer.a}`)).half.id, y.payment); const again = await post('pay-new', { n, address: W.payer.a, amountXrs: '0.5' }); assert.equal(again.status, 409); assert.equal(again.half.id, y.payment);
  await confirm(W.payer, { kind: 'pay', payment: y.payment }); assert.equal((await get('me', `&n=${n}&a=${W.payer.a}`)).half, null); assert.equal((await post('pay-new', { n, address: W.payer.a, amountXrs: '0.5' })).status, 200); assert.equal((await get('overview')).fees.count, 1);
});
test('what people sign says exactly what will be taken, and giving up is only confirmed when it is certain', async () => {
  let a = await post('ask', { purpose: 'apply', address: W.ann.a, data: PLAN }); assert.match(a.message, /10000 XRS \(practice, nothing is taken\)/); process.env.CREATORS_ESCROW = 'on'; a = await post('ask', { purpose: 'apply', address: W.ann.a, data: PLAN }); assert.match(a.message, /Deposit: 1 XRS, taken from this wallet/); assert.ok(!/practice/.test(a.message)); assert.equal((await get('overview')).takes, '1');
  const { n } = await apply(W.ann), s = await post('start', { kind: 'step', n, address: W.ann.a }); assert.equal((await say(W.ann, 'apply', PLAN)).n, n, 'it says which one is open'); assert.equal((await post('drop', { job: s.job })).dropped, true); assert.equal((await post('send', { job: s.job, signed: signed(W.ann, s.tx) })).status, 409);
  const t = await post('start', { kind: 'step', n, address: W.ann.a }); await post('send', { job: t.job, signed: signed(W.ann, t.tx) }); assert.equal((await post('drop', { job: t.job })).dropped, false);
});

/* ---- the second round of the review ---- */
test('an escrow whose shape we can\'t read is never taken as an answer', async () => {
  await goLive(); const n = await held(), real = chain.get; chain.get = function (u) { const r = Chain.prototype.get.call(this, u); return r && u.includes('xeris_tasks') ? r.replaceAll('"claimants"', '"workers"') : r; };
  await opens(61 * MIN); assert.equal((await get('project', `&n=${n}`)).project.status, 'voting'); await vote('bob', n, 'yes'); await vote('cat', n, 'yes'); assert.equal((await day(n)).status, 'approved'); chain.get = real;
});
test('a payment is only called lost after something older has been seen in the wallet\'s history', async () => {
  const n = await shop(), y = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }), s = await post('start', { kind: 'pay', payment: y.payment, address: W.payer.a }); await post('send', { job: s.job, signed: signed(W.payer, s.tx) }); chain.txs.clear(); later(20 * MIN); chain.mode = 'empty';
  for (let i = 0; i < 3; i++) assert.equal((await post('check', { job: s.job })).state, 'sent'); chain.mode = ''; assert.equal((await post('check', { job: s.job })).state, 'done');
});
test('a lost confirmation, a claim made elsewhere and an overdue deposit never leave anything stuck', async () => {
  await goLive(); const { n } = await apply(W.ann); await cr._.change(n, (p) => { p.pending = 'gonegonegonegone'; return []; }); await step(); assert.equal((await get('project', `&n=${n}`)).project.busy, false); assert.equal((await confirm(W.ann, { kind: 'step', n })).state, 'done'); later(8000);
  const id = [...chain.tasks.keys()][0]; chain.ids.add(W.treasury.a); byHand('treasury', [txs.claimTask(id, W.treasury.a)]); later(MIN); await step(); assert.equal((await get('project', `&n=${n}`)).project.escrow.state, 'claimed'); await assert.rejects(cr.admin.treasury(W.eve.a), /deposits are open/);
  chain.mode = 'notasks'; later(20 * 864e5); await step(); later(MIN); await step(); const p = (await get('project', `&n=${n}`)).project; assert.equal(p.status, 'void'); await cr.admin.treasury(W.eve.a); chain.mode = '';
});
test('a vote that can\'t be read for 3 days is called off in public, not guessed', async () => {
  const n = await open(W.ann); await vote('bob', n, 'yes'); chain.mode = 'nohistory'; later(2 * 864e5); await step(); assert.equal((await get('project', `&n=${n}`)).project.status, 'voting'); later(2 * 864e5); await step(); const p = (await get('project', `&n=${n}`)).project; assert.equal(p.status, 'void'); assert.match(p.why, /couldn't be read/); chain.mode = '';
});
test('the same wallet can\'t be treasury and approver, whenever it was saved', async () => { await goLive(); await store.run('SET', 'wallets', JSON.stringify({ treasury: W.approver.a })); assert.match((await get('overview')).why.join(), /different wallets/); });
test('the voting address is told plainly why it can\'t vote', async () => { chain.fund(W.ballot.a, 0n, 5000n * X); const n = await open(W.ann), r = await post('start', { kind: 'vote', n, choice: 'yes', address: W.ballot.a }); assert.equal(r.status, 403); assert.match(r.error, /voting address/); });

/* ---- the last review before going public ---- */
test('while closed, the public page never touches storage, shows nothing private and does nothing', async () => {
  await reset(); process.env.VERCEL_ENV = 'production'; delete process.env.CREATORS_MODE; await store.run('SET', 'pause', JSON.stringify({ at: 1, by: 'x', why: 'private words' })); await store.run('SET', 'wallets', JSON.stringify({ treasury: W.treasury.a })); const was = [...store._mem.keys()].sort().join();
  const o = await call('GET', 'overview'); assert.equal(o.mode, 'closed'); assert.ok(!JSON.stringify(o).includes('private words')); assert.ok(!JSON.stringify(o).includes(W.treasury.a)); assert.equal((await call('GET', 'tick')).status, 200); for (const a of ['project', 'snapshot', 'me', 'payment']) assert.equal((await call('GET', a, null, '&n=1&id=x')).status, 404);
  for (const a of ['ask', 'prove', 'deposit', 'start', 'send', 'check', 'drop', 'pay-new', 'practice-pay']) assert.equal((await post(a, { n: 1 })).status, 409, a); assert.equal([...store._mem.keys()].sort().join(), was);
});
test('the reason for a general pause stays private', async () => { await store.run('SET', 'pause', JSON.stringify({ at: 1, by: 'x', why: 'private words' })); const o = await get('overview'); assert.ok(o.stopped); assert.equal(o.stopped.why, ''); assert.ok(!JSON.stringify(o).includes('private words')); });
test('the treasury rules refuse a decimal comma instead of saving ten times more', () => {
  const sim = require('../api/_lib/sim.js'), P = sim.PRESET; for (const x of [{ maxSlippagePct: '0,5' }, { maxImpactPct: '0,25' }, { perTradeXrs: '500,5' }, { cooldownHours: '1,5' }]) assert.ok(sim.cleanPolicy({ ...P, ...x }).error, JSON.stringify(x)); assert.equal(sim.cleanPolicy({ ...P, perTradeXrs: '4,000' }).policy.perTradeXrs, '4000'); assert.equal(sim.cleanPolicy({ ...P, maxSlippagePct: '0.5' }).policy.maxSlippagePct, 0.5);
});
test('one block that can\'t be read near the end doesn\'t hold up a result', async () => {
  const n = await open(W.ann); await vote('bob', n, 'yes'); await vote('cat', n, 'yes'); const ends = (await get('project', `&n=${n}`)).project.vote.endsAt; later(ends - Date.now() + 40 * MIN); net._clear(); const c = await net.readChain(), right = await cr._.slotAt(ends, c), real = chain.get;
  for (const off of [0, 1]) { for (const k of [...store._mem.keys()]) if (k.includes('cr:end:')) store._mem.delete(k); net._forget(); chain.get = function (u) { return new RegExp(`/${right + off}(\\?|$)`).test(u) ? null : Chain.prototype.get.call(this, u); }; const s = await cr._.slotAt(ends, c); assert.ok(s !== null && Math.abs(s - right) <= 1, `${off}: ${s} for ${right}`); } chain.get = real;
});

/* ---- ready for the day Xeris has subnets ---- */
test('the whole way with real subnets: yes, register, pay in one step, and back to two steps if the fee wallet changes', async () => {
  const n = await shop({ CREATORS_NATIVE: 'on', XERIS_SUBNET_IX: '{"register":62,"transfer":63}' }); chain.governor = W.treasury.a; let d = await get('project', `&n=${n}`); assert.deepEqual([d.step.step, d.step.who], ['register', W.treasury.a]);
  assert.equal((await post('start', { kind: 'step', n, address: W.eve.a })).status, 403); assert.equal((await confirm(W.treasury, { kind: 'step', n })).state, 'done'); d = await get('project', `&n=${n}`); assert.equal(d.step, null); assert.equal(d.project.subnet.onChain.feeWallet, W.dev.a); assert.deepEqual(chain.subnets.get(`twax-${n}`), { owner: W.ann.a, bps: 100, fee: W.dev.a });
  const was = (w) => chain.xrs.get(W[w].a) || 0n, a = [was('dev'), was('ann')], y = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }), r = await confirm(W.payer, { kind: 'pay', payment: y.payment }); assert.equal(r.part, 'native'); assert.equal(r.state, 'done');
  assert.equal(was('dev') - a[0], 10000000n); assert.equal(was('ann') - a[1], 990000000n); assert.equal((await get('payment', `&id=${y.payment}`)).next, null); const o = await get('overview'); assert.equal(o.fees.total, '10000000'); assert.equal(o.fees.count, 1);
  await store.run('SET', 'cr:addr', JSON.stringify({ ...JSON.parse(await store.run('GET', 'cr:addr')), dev: W.eve.a })); const z = await post('pay-new', { n, address: W.payer.a, amountXrs: '1' }), s = await post('start', { kind: 'pay', payment: z.payment, address: W.payer.a }); assert.equal(s.part, 'tax', 'Xeris would still pay the old fee wallet');
});
test('a registration that fails on Xeris changes nothing and can be tried again', async () => {
  const n = await shop({ CREATORS_NATIVE: 'on', XERIS_SUBNET_IX: '{"register":62,"transfer":63}' }); assert.notEqual((await confirm(W.treasury, { kind: 'step', n })).state, 'done'); let d = await get('project', `&n=${n}`); assert.equal(d.project.subnet.onChain, undefined); assert.equal(d.step.step, 'register'); chain.governor = W.treasury.a; later(8000); assert.equal((await confirm(W.treasury, { kind: 'step', n })).state, 'done');
});
test('whatever layout Xeris picks can be set without changing code, and unsafe ones are refused', () => {
  const A = W.ann.a, L = (r, t) => JSON.stringify({ register: r, transfer: t }), T = { ix: 71, fields: ['amount:u64', 'id:str32', 'from:key'] }, R = { ix: 70, fields: ['owner:key', 'bps:u16', 'id:str', 'feeWallet:key'] };
  const l = sub.layout(L(R, T)), b = sub.encode(l.transfer, { id: 'ab', from: A, amount: 5n }); assert.equal(b.toString('hex'), '47000000' + '0500000000000000' + '02000000' + '6162' + W.ann.pub.toString('hex')); assert.equal(sub.encode(l.register, { owner: A, bps: 100, id: 'x', feeWallet: A }).length, 4 + 32 + 2 + 9 + 32);
  for (const [r, t, why] of [[{ ix: 11, fields: R.fields }, T, /above 61/], [{ ix: 70, fields: ['id:str', 'owner:str', 'bps:u32'] }, T, /feeWallet/], [R, { ix: 71, fields: ['id:str'] }, /amount/], [R, { ix: 70, fields: T.fields }, /same number/], [R, { ix: 71, fields: ['id:str', 'amount:f64'] }, /type/], [R, { ix: 71, fields: ['id:str', 'amount:u64', 'secret:str'] }, /isn't a value/], [R, { ix: 71, fields: ['id:str', 'id:str', 'amount:u64'] }, /twice/]]) assert.throws(() => sub.layout(L(r, t)), why);
  assert.throws(() => sub.encode(l.register, { owner: A, bps: 70000, id: 'x', feeWallet: A }), /fit/); assert.throws(() => sub.encode(l.transfer, { id: 'x', from: A }), /amount/); assert.throws(() => sub.layout('constructor'));
});
