// Tests the operations dashboard API: sign-in, roles, protection, monitoring and the simulator.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { routes, answer, PRODUCERS, HOLDERS, SIG } from './fixtures.mjs';
const require = createRequire(import.meta.url);
const tg = []; let tgOk = true, tgSrv;
const subs = []; let reply = [200, '{"status":"accepted"}'];
let R, opt = {}, node, api, base, ops, auth, store, net, sim;
const SETUP = 'setup-code-for-tests-1';

before(async () => {
  node = http.createServer(async (q, s) => {
    if (q.method === 'POST' && q.url === '/submit') { let x = ''; for await (const c of q) x += c; subs.push(JSON.parse(x).tx_base64); if (reply === 'drop') return q.socket.destroy(); s.writeHead(reply[0]); return s.end(reply[1]); }
    const b = answer(q.url, R, opt); s.writeHead(b ? 200 : 404); s.end(b || ''); });
  await new Promise((k) => node.listen(0, '127.0.0.1', k));
  tgSrv = http.createServer(async (q, s) => { let b = ''; for await (const c of q) b += c; tg.push({ url: q.url, ...JSON.parse(b) }); s.writeHead(tgOk ? 200 : 403); s.end('{}'); });
  await new Promise((k) => tgSrv.listen(0, '127.0.0.1', k));
  const N = `http://127.0.0.1:${node.address().port}`;
  Object.assign(process.env, { TELEGRAM_TEST_API: `http://127.0.0.1:${tgSrv.address().port}`, TELEGRAM_BOT_TOKEN: `123456:${'t'.repeat(35)}`, TELEGRAM_CHAT_ID: '99887766' });
  Object.assign(process.env, { TWAX_ALLOW_LOCAL_NODE: '1', XERIS_MAINNET_RPC: N, XERIS_EXPLORER_API: N, OPS_MEMORY_STORE: '1', OPS_SECRET: 'x'.repeat(40), OPS_SETUP_CODE: SETUP });
  delete process.env.VERCEL;
  ops = require('../api/ops.js'); auth = require('../api/_lib/auth.js'); store = require('../api/_lib/store.js'); net = require('../api/_lib/net.js'); sim = require('../api/_lib/sim.js');
  console.log = () => {}; console.error = () => {};
  api = http.createServer((q, s) => ops(q, s));
  await new Promise((k) => api.listen(0, '127.0.0.1', k));
  base = `http://127.0.0.1:${api.address().port}`;
});
after(() => { node.close(); api.close(); tgSrv.close(); });
beforeEach(() => { opt = {}; R = routes(); net._clear(); });

const people = {};
class Client {
  constructor(ip = '1.1.1.1') { this.ip = ip; }
  async req(method, act, body, headers = {}) {
    const h = { 'x-real-ip': this.ip, ...(this.cookie ? { cookie: this.cookie } : {}), ...(method === 'POST' ? { 'content-type': 'application/json', 'x-twax-ops': '1', origin: base } : {}), ...headers };
    for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    const r = await fetch(`${base}/api/ops?do=${act}`, { method, headers: h, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body || {})) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { this.lastSet = r.headers.getSetCookie(); this.jar ||= {}; for (const c of this.lastSet) { const [kv] = c.split(';'), i = kv.indexOf('='); this.jar[kv.slice(0, i)] = kv.slice(i + 1); } this.cookie = Object.entries(this.jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; '); }
    return { status: r.status, h: r.headers, ...(await r.json()) };
  }
  get(a) { return this.req('GET', a); }
  post(a, b, h) { return this.req('POST', a, b, h); }
}
// codes work once, so tests forget used ones instead of waiting 30 seconds
const forget = () => { for (const k of store._mem.keys()) if (/:totp:|:rl:/.test(k)) store._mem.delete(k); };
const code = (p) => { forget(); return auth.totp(p.secret, Math.floor(Date.now() / 30000)); };
async function join(admin, role, name) {
  const { token } = await admin.post('invite', { role, code: code(people.boss) });
  const c = new Client(); const s = await c.post('invite-start', { token });
  people[name] = { secret: s.secret, c };
  const r = await c.post('invite-finish', { ticket: s.ticket, username: name, password: 'correct horse battery 9', code: code(people[name]) });
  assert.equal(r.status, 200, r.error);
  return c;
}
const RULES = { perTradeXrs: '5,000', dailyXrs: '10000', weeklyXrs: '20000', maxSlippagePct: 2, maxImpactPct: 1, minPoolXrs: '500000', cooldownHours: 0, maxTwaxMove: '1000000' };
const key = () => 'key-' + Math.random().toString(36).slice(2, 12);

test('before setup: nothing is readable, and a wrong setup code is refused', async () => {
  const c = new Client();
  assert.equal((await c.get('session')).needsSetup, true);
  for (const a of ['overview', 'validator', 'buybacks', 'activity', 'team']) assert.equal((await c.get(a)).status, 401, a);
  assert.equal((await c.post('setup-start', { setupCode: 'wrong' })).status, 400);
  assert.equal((await c.post('setup-finish', { ticket: 'made-up', username: 'eve', password: 'correct horse battery 9', code: '000000' })).status, 400);
});
test('setup makes one administrator, once', async () => {
  const c = new Client(); const s = await c.post('setup-start', { setupCode: SETUP });
  people.boss = { secret: s.secret, c };
  assert.equal((await c.post('setup-finish', { ticket: s.ticket, username: 'boss', password: 'short', code: code(people.boss) })).field, 'password');
  assert.equal((await c.post('setup-finish', { ticket: s.ticket, username: 'boss', password: 'correct horse battery 9', code: '12' })).field, 'code');
  const r = await c.post('setup-finish', { ticket: s.ticket, username: 'Boss', password: 'correct horse battery 9', code: code(people.boss) });
  assert.equal(r.user.role, 'admin');
  assert.equal(c.lastSet.length, 2);
  for (const set of c.lastSet) for (const f of ['__Host-', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(set.includes(f), f);
  assert.equal((await new Client().post('setup-start', { setupCode: SETUP })).status, 409);
  assert.equal((await new Client().post('setup-finish', { ticket: s.ticket, username: 'eve', password: 'correct horse battery 9', code: code(people.boss) })).status, 409);
});
test('sign-in: right details work, wrong ones and reused codes don\'t', async () => {
  const c = new Client(); const pw = 'correct horse battery 9'; const k = code(people.boss);
  assert.equal((await c.post('login', { username: 'boss', password: pw, code: k })).status, 200);
  assert.equal((await new Client().post('login', { username: 'boss', password: pw, code: k })).status, 401, 'reused code');
  const a = await new Client().post('login', { username: 'boss', password: 'nope nope nope', code: code(people.boss) });
  const b = await new Client().post('login', { username: 'ghost', password: 'nope nope nope', code: '123456' });
  assert.equal(a.status, 401); assert.equal(a.error, b.error, 'does not reveal which usernames exist');
});
test('too many wrong sign-ins get locked out', async () => {
  forget(); const c = new Client('9.9.9.9'); let last;
  for (let i = 0; i < 9; i++) last = await c.post('login', { username: 'nobody', password: 'x', code: '000000' });
  assert.equal(last.status, 429); forget();
});
test('requests from other websites are blocked', async () => {
  const { c } = people.boss;
  assert.equal((await c.post('pause', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.post('pause', {}, { origin: null })).status, 403);
  assert.equal((await c.post('pause', {}, { 'x-twax-ops': null })).status, 403);
  assert.equal((await c.post('pause', 'a=b', { 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await c.post('pause', '{broken')).status, 400);
  assert.equal((await c.post('pause', JSON.stringify({ a: 'x'.repeat(20000) }))).status, 413);
  assert.equal((await c.req('GET', 'pause')).status, 404, 'changes can\'t be made with a link');
  assert.equal((await c.get('buybacks')).pause, null);
});
test('odd action names are refused', async () => {
  for (const a of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) { assert.equal((await people.boss.c.get(a)).status, 404); assert.equal((await people.boss.c.post(a, {})).status, 404); }
  assert.equal((await people.boss.c.post('invite', { role: 'constructor', code: code(people.boss) })).status, 400);
});
test('each role can do only its own actions', async () => {
  const boss = people.boss.c;
  await join(boss, 'viewer', 'vera'); await join(boss, 'operator', 'otto'); await join(boss, 'finance', 'fina');
  const denied = { vera: ['propose', 'decide', 'policy', 'pause', 'resume', 'invite', 'role', 'remove', 'uninvite', 'wallet', 'node-key', 'node-off'], otto: ['policy', 'resume', 'invite', 'role', 'remove', 'uninvite', 'wallet', 'node-key', 'node-off'], fina: ['invite', 'role', 'remove', 'uninvite', 'wallet', 'node-key', 'node-off'] };
  for (const [n, acts] of Object.entries(denied)) for (const a of acts) assert.equal((await people[n].c.post(a, { decision: 'approve', id: 'x', key: 'abcdefgh1', rules: RULES, role: 'admin', code: '000000' })).status, 403, `${n} ${a}`);
  assert.equal((await people.vera.c.get('activity')).status, 403);
  assert.equal((await people.fina.c.get('team')).status, 403);
  assert.equal((await people.vera.c.get('overview')).status, 200);
});
test('creators: each role can do only its own actions, and settings need a code', async () => {
  const boss = people.boss.c, A = '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1', B = '4fYNw3dojWmQ4dXtSGE9epjRGy9pFSx62YypT7avPYvA', PRE = require('../api/_lib/gov.js').PRACTICE;
  const denied = { vera: ['cr-rules', 'cr-address', 'cr-dev', 'cr-hide', 'cr-note', 'cr-active', 'cr-stop', 'cr-end'], otto: ['cr-rules', 'cr-address', 'cr-dev', 'cr-hide', 'cr-note', 'cr-active', 'cr-end'], fina: ['cr-address', 'cr-dev', 'cr-hide', 'cr-note', 'cr-active', 'cr-end'] };
  for (const [n, acts] of Object.entries(denied)) for (const a of acts) assert.equal((await people[n].c.post(a, { n: 1, on: true, which: 'ballot', address: A, wallet: A, rules: PRE, code: people[n] && code(people[n]) })).status, 403, `${n} ${a}`);
  assert.equal((await people.otto.c.post('cr-stop', { on: false, code: code(people.otto) })).status, 403, 'an operator can pause but not resume');
  assert.equal((await new Client('8.8.8.8').post('cr-stop', { on: true })).status, 401);
  for (const [a, b] of [['cr-rules', { rules: PRE }], ['cr-address', { which: 'ballot', address: A }], ['cr-dev', { address: A }], ['cr-stop', { on: false }]]) assert.equal((await boss.post(a, { ...b, code: '000000' })).status, 400, `${a} needs a code`);
  assert.equal((await boss.post('cr-address', { which: 'ballot', address: A, code: code(people.boss) })).status, 200);
  assert.equal((await boss.post('cr-address', { which: 'dev', address: B, code: code(people.boss) })).status, 400, 'the fee wallet can\'t be set the short way');
  assert.equal((await boss.post('cr-dev', { address: 'abandon ability able about above absent absorb abstract absurd abuse access accident', code: code(people.boss) })).status, 400);
  assert.equal((await boss.get('creators')).addresses.ballot, A);
  assert.equal((await people.fina.c.post('cr-rules', { rules: { ...PRE, taxPct: '11' }, code: code(people.fina) })).status, 400);
  assert.equal((await people.otto.c.post('cr-stop', { on: true, why: 'test' })).status, 200);
  assert.equal((await boss.get('creators')).stopped.why, 'test');
  assert.equal((await people.fina.c.post('cr-stop', { on: false, code: code(people.fina) })).status, 200);
});
test('an invite works once', async () => {
  const { token } = await people.boss.c.post('invite', { role: 'viewer', code: code(people.boss) });
  const a = new Client(), s1 = await a.post('invite-start', { token }), s2 = await new Client().post('invite-start', { token });
  people.tmp = { secret: s1.secret, c: a };
  assert.equal((await a.post('invite-finish', { ticket: s1.ticket, username: 'tmp', password: 'correct horse battery 9', code: code(people.tmp) })).status, 200);
  assert.equal((await new Client().post('invite-finish', { ticket: s2.ticket, username: 'two', password: 'correct horse battery 9', code: code({ secret: s2.secret }) })).status, 400);
});
test('changing a role signs that person out; the last administrator can\'t be lost', async () => {
  const boss = people.boss.c;
  assert.equal((await boss.post('role', { id: 'tmp', role: 'operator', code: '000000' })).status, 400, 'needs a code');
  assert.equal((await boss.post('role', { id: 'tmp', role: 'operator', code: code(people.boss) })).status, 200);
  assert.equal((await people.tmp.c.get('overview')).status, 401);
  assert.equal((await boss.post('remove', { id: 'tmp', code: code(people.boss) })).status, 200);
  assert.equal((await boss.post('remove', { id: 'boss', code: code(people.boss) })).status, 409);
});
test('monitoring shows live values, and says so when it can\'t', async () => {
  const c = people.vera.c;
  store._mem.delete([...store._mem.keys()].find((k) => k.endsWith(':fails')));
  let o = await c.get('overview');
  assert.equal(o.state.state, 'ONLINE'); assert.equal(o.chain.height, 780337); assert.deepEqual(o.chain.producers, { total: 3, active: 3 }); assert.equal(o.alerts.length, 0);
  assert.ok(Math.abs(o.pool.priceXrs - 0.002766731410959188) < 1e-15); assert.equal(o.node, null); assert.equal(o.prices.length, 2);
  store._mem.delete([...store._mem.keys()].find((k) => k.endsWith(':sampled')));
  net._clear(); R = routes({ blockAge: 90 }); o = await c.get('overview');
  assert.equal(o.state.state, 'DEGRADED'); assert.ok(o.alerts.some((a) => a.id === 'stall'));
  net._clear(); R = routes({ blockAge: 900 }); assert.equal((await c.get('overview')).state.state, 'OFFLINE');
  net._clear(); R = routes({ quiet: PRODUCERS[1] }); assert.equal((await c.get('overview')).state.state, 'DEGRADED');
  net._clear(); R = routes({ roster: [...PRODUCERS, '7DxiQGJWerDKtvzAuqtdCvrVXU6UhhNuoBmba96EBnTC'] }); o = await c.get('overview');
  assert.ok(o.alerts.some((a) => a.id === 'count') && o.alerts.some((a) => a.id === 'roster'));
  net._clear(); R = {}; o = await c.get('overview');
  assert.equal(o.state.state, 'UNKNOWN'); assert.equal(o.chain.height, null); assert.equal(o.pool.priceXrs, null); assert.equal(o.chain.producers, null);
});
test('TWAX is reported as not registered, with a reason for every step', async () => {
  const v = await people.vera.c.get('validator');
  assert.equal(v.twax.headline, 'Not registered'); assert.equal(v.twax.steps.length, 7); assert.ok(v.twax.steps.every((s) => s.state !== 'yes' && s.evidence)); assert.equal(v.roster.length, 3);
});
test('the simulator matches a real quote from the Xeris node', () => {
  const q = sim.quote({ amount: 1000000000000n, rx: 1491377045450976n, rt: 539039329782263085n, feeBps: 30 });
  assert.equal(q.out, 360112274420126n); assert.equal(q.fee, 3000000000n); assert.equal(q.impactPct.toFixed(2), '0.07');
});
test('the simulator refuses bad input and unreadable or fake pools', async () => {
  const c = people.otto.c;
  for (const a of ['', '0', '-5', 'abc', '1e9', '1.1234567891', '99999999999999']) assert.equal((await c.post('simulate', { amountXrs: a, slippagePct: 1 })).status, 400, a);
  for (const s of ['x', -1, 51]) assert.equal((await c.post('simulate', { amountXrs: '10', slippagePct: s })).status, 400);
  net._clear(); R = routes({ tokenA: 'lp_twax-15xqcbru2s' }); assert.equal((await c.post('simulate', { amountXrs: '10', slippagePct: 1 })).status, 400);
});
test('the preset rules are on and enforced before anyone saves rules', async () => {
  const c = people.otto.c, d = await c.get('buybacks');
  assert.equal(d.policy.preset, true); assert.deepEqual(d.policy.rules, sim.PRESET); assert.equal(d.gate[1].done, false);
  const r = await c.post('simulate', { amountXrs: sim.PRESET.perTradeXrs, slippagePct: 1 });
  assert.equal(r.sim.verdict, 'incomplete'); assert.equal(r.sim.live, false); // only the wallet is missing
  assert.deepEqual(r.sim.checks.filter((k) => k.state !== 'pass').map((k) => k.id), ['treasury']);
  assert.equal((await c.post('propose', { amountXrs: '5001', slippagePct: 1, key: key() })).status, 409);
});
test('rules: checked, need a code, and are enforced', async () => {
  const f = people.fina.c;
  assert.equal((await f.post('policy', { rules: { ...RULES, dailyXrs: '1' }, code: code(people.fina) })).status, 400);
  assert.equal((await f.post('policy', { rules: RULES, code: '000000' })).status, 400);
  assert.equal((await f.post('policy', { rules: RULES, code: code(people.fina) })).status, 200);
  const over = await people.otto.c.post('simulate', { amountXrs: '5000.000000001', slippagePct: 1 });
  assert.equal(over.sim.verdict, 'blocked');
  assert.equal((await people.otto.c.post('propose', { amountXrs: '5000.000000001', slippagePct: 1, key: key() })).status, 409);
  assert.equal((await people.otto.c.post('simulate', { amountXrs: '100', slippagePct: 3 })).sim.verdict, 'blocked');
});
test('approval: two people, a code, no doubles, and the daily limit counts', async () => {
  const o = people.otto.c, f = people.fina.c, k = key(), ask = { amountXrs: '5000', slippagePct: 1, key: k };
  const [a, b] = [await o.post('propose', ask), await o.post('propose', ask)];
  assert.equal(a.id, b.id); assert.equal((await f.get('buybacks')).proposals.length, 1);
  assert.equal((await f.post('decide', { id: a.id, decision: 'approve', code: '000000' })).status, 400);
  assert.equal((await f.post('decide', { id: a.id, decision: 'approve', code: code(people.fina) })).status, 200);
  assert.equal((await f.post('decide', { id: a.id, decision: 'reject' })).status, 409);
  const own = await f.post('propose', { ...ask, key: key() });
  assert.equal((await f.post('decide', { id: own.id, decision: 'approve', code: code(people.fina) })).status, 403, 'own proposal');
  assert.equal((await people.boss.c.post('decide', { id: own.id, decision: 'approve', code: code(people.boss) })).status, 200);
  assert.equal((await o.post('propose', { ...ask, amountXrs: '1', key: key() })).status, 409, 'over the daily limit');
  const p = (await f.get('buybacks')).proposals.find((x) => x.id === a.id);
  assert.equal(p.status, 'approved'); assert.equal(p.live, false); assert.equal(p.txHash, null);
});
test('approval is refused if the price moved too far', async () => {
  for (const k of store._mem.keys()) if (k.endsWith(':proposals')) store._mem.delete(k);
  const p = await people.otto.c.post('propose', { amountXrs: '1000', slippagePct: 1, key: key() });
  net._clear(); opt = { rx: 1700000000000000n }; R = routes(opt);
  const r = await people.fina.c.post('decide', { id: p.id, decision: 'approve', code: code(people.fina) });
  assert.equal(r.status, 409); assert.match(r.error, /price moved/);
});
test('an administrator acts alone in one step, but the rules still hold', async () => {
  for (const k of store._mem.keys()) if (k.endsWith(':proposals')) store._mem.delete(k);
  net._clear(); opt = {}; R = routes();
  const b = people.boss.c, k = key(), ask = { amountXrs: '4000', slippagePct: 1, key: k };
  const one = await b.post('propose', ask); assert.equal(one.status, 200, one.error); assert.equal(one.done, true);
  assert.equal((await b.post('propose', ask)).id, one.id, 'a double tap is one action');
  const p = (await b.get('buybacks')).proposals; assert.equal(p.length, 1);
  assert.equal(p[0].status, 'approved'); assert.equal(p[0].decidedBy, 'boss'); assert.equal(p[0].live, false); assert.equal(p[0].txHash, null);
  assert.equal((await b.post('propose', { ...ask, amountXrs: '5001', key: key() })).status, 409, 'over the limit');
  const many = await Promise.all([1, 2, 3].map(() => b.post('propose', { ...ask, amountXrs: '5000', key: key() })));
  assert.equal(many.filter((x) => x.status === 200).length, 1, 'tapping fast can\'t pass the 24-hour limit');
  for (const kind of ['burn', 'give']) assert.equal((await b.post('propose', { kind, amountTwax: '1000', mode: 'equal', key: key() })).done, true);
  const w = await people.otto.c.post('propose', { amountXrs: '1', slippagePct: 1, key: key() }); assert.equal(w.done, false);
  assert.equal((await b.post('decide', { id: w.id, decision: 'approve' })).status, 200, 'no code needed');
  await people.otto.c.post('pause', {}); assert.equal((await b.post('propose', { kind: 'burn', amountTwax: '1', key: key() })).status, 409);
  await b.post('resume', { code: code(people.boss) });
  for (const x of store._mem.keys()) if (x.endsWith(':proposals')) store._mem.delete(x);
});
test('the transaction builder matches Xeris\'s own developer kit, byte for byte', () => {
  const tx = createRequire(import.meta.url)('../api/_lib/tx.js'), sha = (b) => auth.sha(b).slice(0, 24);
  const A = '7DxiQGJWerDKtvzAuqtdCvrVXU6UhhNuoBmba96EBnTC', B = 'C9NLxqAWmvKDqL1hcYjnpyjRAqx4M1K1wm5t9mAv2dws';
  // fingerprints made with github.com/ZZachWWins/xeris-sdk, src/instructions/core.js, on 24 December 2026
  const [w] = tx.wrapXrs(1000000000000n), [s] = tx.swapXrs({ amount: 1000000000000n, minOut: 356511151676215n, twaxIsA: true });
  assert.equal(sha(w), '8561742a329affa757b8685d'); assert.equal(sha(s), 'b99514265a8d82482bbc12a0');
  assert.ok(s.toString().endsWith('{"amount":1000000000000,"min_output":356511151676215}'), 'the only spelling the Xeris wallet signs');
  assert.equal(sha(tx.burn({ from: A, amount: 250000000000000n })[0][0]), '0f68650b9ed3001c08945ce8');
  assert.equal(sha(tx.giveaway({ from: A, parts: [{ to: B, amount: 4670001n }] })[0][0]), '0abb375f851514580fce7a43');
  const parts = Array.from({ length: 33 }, (_, i) => ({ to: B.slice(0, -1) + '123456789ABCDEFGHJKLMNPQRSTUVWXYZ'[i], amount: 1n }));
  assert.deepEqual(tx.giveaway({ from: A, parts }).map((t) => t.length), [7, 7, 7, 7, 5], 'the most that fits in a wallet-sized transaction');
  assert.throws(() => tx.giveaway({ from: A, parts: [parts[0], parts[0]] })); assert.throws(() => tx.burn({ from: A, amount: 0n })); assert.throws(() => tx.burn({ from: 'x', amount: 1n }));
});
test('wallet addresses: public ones only, admin only, with a code', async () => {
  const b = people.boss.c, A = '7DxiQGJWerDKtvzAuqtdCvrVXU6UhhNuoBmba96EBnTC', set = (address, which = 'treasury') => b.post('wallet', { which, address, code: code(people.boss) });
  for (const x of ['abandon ability able about above absent absorb abstract absurd abuse access accident', A.slice(0, -2), A + 'a', 'x'.repeat(88), '1'.repeat(44)]) assert.equal((await set(x)).status, 400, x);
  assert.match((await set('one two three four')).error, /Never paste/);
  assert.equal((await b.post('wallet', { which: 'treasury', address: A, code: '000000' })).status, 400);
  assert.equal((await set(A)).status, 200); assert.equal((await b.get('buybacks')).treasury.address, A);
  assert.equal((await set(PRODUCERS[0], 'validator')).status, 200); assert.equal((await b.get('validator')).twax.address, PRODUCERS[0]);
  assert.equal((await b.get('buybacks')).treasury.address, A, 'saving one keeps the other');
  await set(''); await set('', 'validator'); assert.equal((await b.get('buybacks')).treasury.set, false); assert.equal((await b.get('validator')).twax.address, null);
});
test('node server: only the right key can report, and the reports are judged honestly', async () => {
  const b = people.boss.c, h = createRequire(import.meta.url)('../api/node.js'), srv = http.createServer((q, s) => h(q, s)); await new Promise((k) => srv.listen(0, '127.0.0.1', k));
  const send = async (k, body, method = 'POST') => { forget(); return (await fetch(`http://127.0.0.1:${srv.address().port}/`, { method, headers: { authorization: 'Bearer ' + k }, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined })).status; };
  const good = { net: 'testnet', running: true, rpc: true, height: 1000, ref: 1005, cpu: 12, mem: 40, disk: 50, up: 3600, keys: true };
  const row = [...store._mem.keys()].find((k) => k.endsWith(':users')).replace('users', 'node'), state = async () => Object.fromEntries((await b.get('validator')).twax.steps.map((s) => [s.id, s.state]));
  assert.equal(await send('a'.repeat(43), good), 401, 'before any key exists');
  const { key: K } = await b.post('node-key', { code: code(people.boss) }); assert.ok(K.length >= 40); assert.ok(![...store._mem.values()].some((v) => JSON.stringify(v.v).includes(K)), 'the key itself is never stored');
  assert.equal(await send('b'.repeat(43), good), 401); assert.equal(await send(K, '{bad'), 400); assert.equal(await send(K, { ...good, net: 'x' }), 400); assert.equal(await send(K, 'x'.repeat(3000)), 413); assert.equal(await send(K, null, 'GET'), 405);
  assert.equal(await send(K, good), 200); let s = await state(); assert.deepEqual([s.process, s.connected, s.synced], ['yes', 'unknown', 'yes'], 'one report can\'t prove blocks are arriving');
  assert.equal(await send(K, { ...good, height: 1010, ref: 1012, cpu: 999, disk: '<img>' }), 200); s = await state(); assert.equal(s.connected, 'yes'); assert.notEqual(s.registered, 'yes'); assert.notEqual(s.eligible, 'yes');
  const v = (await b.get('validator')).server; assert.equal(v.cpu, null); assert.equal(v.disk, null); assert.equal(v.behind, 2);
  assert.equal(await send(K, { ...good, height: 1011, ref: 1500, disk: 91 }), 200); assert.equal((await state()).synced, 'no');
  let ids = (await b.get('overview')).alerts.map((a) => a.id); assert.ok(ids.includes('node:behind') && ids.includes('node:disk'));
  await send(K, { ...good, running: false }); s = await state(); assert.equal(s.process, 'no'); assert.equal(s.synced, 'no');
  await send(K, good); store._mem.set(row, { v: JSON.stringify({ ...JSON.parse(store._mem.get(row).v), at: Date.now() - 11 * 6e4 }), exp: 0 });
  assert.equal((await state()).process, 'unknown', 'an old report proves nothing'); assert.ok((await b.get('overview')).alerts.some((a) => a.id === 'node:silent'));
  const { key: K2 } = await b.post('node-key', { code: code(people.boss) }); assert.equal(await send(K, good), 401, 'the old key stops'); assert.equal(await send(K2, good), 200);
  assert.equal((await b.post('node-off', { code: code(people.boss) })).status, 200); assert.equal(await send(K2, good), 401); assert.equal((await state()).process, 'none');
  srv.close();
});
const last = () => tg.at(-1)?.text || '';
const sample = () => { store._mem.delete([...store._mem.keys()].find((k) => k.endsWith(':sampled'))); net._clear(); };
test('burn: exact numbers, limits and approval by a second person', async () => {
  const o = people.otto.c, f = people.fina.c;
  const s = (await o.post('simulate', { kind: 'burn', amountTwax: '250,000.5' })).sim;
  assert.equal(s.supplyAfter, '999749999.5'); assert.equal(s.live, false); assert.equal(s.verdict, 'incomplete');
  assert.equal((await o.post('simulate', { kind: 'burn', amountTwax: '1000001' })).sim.verdict, 'blocked');
  for (const a of ['', '0', '-1', '1e6', '1000000000']) assert.equal((await o.post('simulate', { kind: 'burn', amountTwax: a })).status, 400, a);
  const p = await o.post('propose', { kind: 'burn', amountTwax: '1000', key: key() });
  assert.equal(p.status, 200, p.error); assert.match(last(), /burn .* waiting for approval: burn 1000 TWAX/);
  assert.equal((await o.post('decide', { id: p.id, decision: 'approve' })).status, 403);
  assert.equal((await f.post('decide', { id: p.id, decision: 'approve', code: code(people.fina) })).status, 200); assert.match(last(), /Nothing moved/);
  net._clear(); R = routes(); delete R['/tokens?after=x1']; assert.equal((await o.post('simulate', { kind: 'burn', amountTwax: '10' })).status, 400, 'no supply, no answer');
});
test('giveaway: fair split, nothing over-sent, right people left out', async () => {
  const o = people.otto.c, U = sim.parseUnits;
  const e = (await o.post('simulate', { kind: 'give', amountTwax: '1000', mode: 'equal' })).sim;
  assert.equal(e.people, 4, 'the launch wallet is left out'); assert.equal(e.biggest, '250'); assert.equal(e.smallest, '250'); assert.equal(e.transactions, 4, 'one holder in each confirmation');
  assert.equal((await o.post('simulate', { kind: 'give', amountTwax: '1000', mode: 'equal', batch: '7' })).sim.transactions, 1);
  const h = (await o.post('simulate', { kind: 'give', amountTwax: '1000', mode: 'share' })).sim;
  assert.ok(U(h.sentTwax) <= U('1000') && U(h.sentTwax) + U(h.leftTwax) === U('1000')); assert.equal(h.sample[0].address, HOLDERS[3][0]);
  assert.equal((await o.post('simulate', { kind: 'give', amountTwax: '1000', mode: 'equal', minHold: '5000000' })).sim.people, 2);
  for (const x of [{ mode: 'x' }, { mode: 'equal', minHold: 'abc' }, { mode: 'equal', minHold: '900000000' }, { mode: 'equal', amountTwax: '0' }]) assert.equal((await o.post('simulate', { kind: 'give', amountTwax: '1000', ...x })).status, 400);
  assert.equal(sim.giveaway({ amountTwax: '100', mode: 'equal', batch: '7', holders: { ok: true, list: Array.from({ length: 33 }, (_, i) => ({ address: HOLDERS[0][0].slice(0, -1) + '123456789ABCDEFGHJKLMNPQRSTUVWXYZ'[i], balance: 5n })) } }).result.transactions, 5);
  net._clear(); delete R[`/v2/token/lp_twax-0mjttf5aik/holders?after=${HOLDERS[2][0]}`];
  assert.equal((await o.post('simulate', { kind: 'give', amountTwax: '1000', mode: 'equal' })).status, 400, 'an incomplete holder list is never used');
  assert.equal((await o.post('simulate', { kind: 'constructor', amountTwax: '1' })).status, 400);
});
test('burns and giveaways don\'t use up the buyback limit', async () => {
  for (const k of store._mem.keys()) if (k.endsWith(':proposals')) store._mem.delete(k);
  const p = await people.otto.c.post('propose', { kind: 'give', amountTwax: '1000', mode: 'equal', key: key() });
  assert.equal((await people.fina.c.post('decide', { id: p.id, decision: 'approve', code: code(people.fina) })).status, 200);
  const s = (await people.otto.c.post('simulate', { amountXrs: '10', slippagePct: 1, after: 'burn' })).sim;
  assert.match(s.checks.find((c) => c.id === 'daily').detail, /^10 XRS/); assert.equal(s.after, 'burn');
});
test('the preset rules are valid', () => assert.deepEqual(sim.cleanPolicy(sim.PRESET).policy, sim.PRESET));
test('trades show the right side, amount and time, and admit what is unknown', async () => {
  const t = await people.vera.c.get('trades');
  assert.equal(t.known, true); assert.equal(t.trades[0].side, 'sell'); assert.equal(t.trades[0].paid, 250000); assert.equal(t.trades[0].sig, SIG);
  assert.equal(t.trades[1].side, 'buy'); assert.equal(t.trades[1].paid, 1000); assert.equal(t.trades[2].side, null); assert.equal(t.trades[2].at, null);
  net._clear(); R = {}; assert.equal((await people.vera.c.get('trades')).known, false);
});
test('a blocked attempt is logged and sent to Telegram', async () => {
  assert.equal((await people.otto.c.post('propose', { amountXrs: '5001', slippagePct: 1, key: key() })).status, 409);
  assert.match(last(), /rule blocked it: size of this buyback/); assert.equal(tg.at(-1).chat_id, '99887766');
});
test('alerts: one bad answer waits, a second one is told once, and recovery is told', async () => {
  const c = people.vera.c, n = () => tg.filter((m) => /Xeris server not answering/.test(m.text)).length;
  sample(); R = routes(); await c.get('overview');
  sample(); delete R['/health']; await c.get('overview'); assert.equal(n(), 0);
  sample(); await c.get('overview'); assert.equal(n(), 1);
  sample(); await c.get('overview'); assert.equal(n(), 1);
  sample(); R = routes(); await c.get('overview'); assert.match(last(), /Xeris server not answering: back to normal/);
});
test('failed sign-ins raise an alert', async () => {
  for (let i = 0; i < 5; i++) await new Client('8.8.8.' + i).post('login', { username: 'boss', password: 'wrong wrong', code: '000000' });
  assert.ok(tg.some((m) => /5 failed sign-ins/.test(m.text)));
  sample(); assert.ok((await people.vera.c.get('overview')).alerts.some((a) => a.id === 'signin'));
  store._mem.delete([...store._mem.keys()].find((k) => k.endsWith(':fails')));
});
test('a price drop and a stopped scheduler raise alerts', async () => {
  const pre = [...store._mem.keys()].find((k) => k.endsWith(':samples')).replace('samples', '');
  store._mem.get(pre + 'samples').v.push(JSON.stringify({ at: Date.now() - 20 * 36e5, price: 0.004 })); store._mem.set(pre + 'tick', { v: String(Date.now() - 36e5), exp: 0 });
  sample(); const ids = (await people.vera.c.get('overview')).alerts.map((a) => a.id); assert.ok(ids.includes('price') && ids.includes('watch'));
  store._mem.get(pre + 'samples').v.pop(); store._mem.delete(pre + 'tick');
});
test('Telegram: only admins can test it, and a failure breaks nothing', async () => {
  assert.equal((await people.fina.c.post('test-alert')).status, 403);
  assert.equal((await people.boss.c.post('test-alert')).status, 200);
  tgOk = false; assert.equal((await people.boss.c.post('test-alert')).status, 502);
  assert.equal((await people.otto.c.post('pause', {})).status, 200); assert.equal((await people.fina.c.post('resume', { code: code(people.fina) })).status, 200); tgOk = true;
  assert.ok(!tg.some((m) => Object.values(people).some((p) => m.text.includes(p.secret))));
});
test('pause stops proposals at once; resuming needs the right role and a code', async () => {
  assert.equal((await people.otto.c.post('pause', { why: 'test' })).status, 200);
  assert.equal((await people.otto.c.post('propose', { amountXrs: '10', slippagePct: 1, key: key() })).status, 409);
  assert.equal((await people.otto.c.post('simulate', { amountXrs: '10', slippagePct: 1 })).sim.verdict, 'blocked');
  assert.equal((await people.fina.c.post('resume', { code: '000000' })).status, 400);
  assert.equal((await people.fina.c.post('resume', { code: code(people.fina) })).status, 200);
});
test('the activity log has the actions and no secrets', async () => {
  const { items } = await people.boss.c.get('activity');
  const acts = new Set(items.map((i) => i.act));
  for (const a of ['setup', 'signin', 'signin.failed', 'policy.saved', 'buyback.proposed', 'buyback.approved', 'pause', 'resume', 'team.joined', 'team.removed', 'alert.start']) assert.ok(acts.has(a), a);
  const all = JSON.stringify(items); for (const p of Object.values(people)) assert.ok(!all.includes(p.secret)); assert.ok(!all.includes('correct horse'));
  const users = JSON.stringify([...store._mem.entries()].filter(([k]) => k.endsWith(':users'))); for (const p of Object.values(people)) assert.ok(!users.includes(p.secret));
  assert.ok(!JSON.stringify(await people.boss.c.get('team')).match(/hash|totp/));
});
test('automatic refreshes don\'t keep someone signed in', async () => {
  const c = people.boss.c, k = [...store._mem.keys()].find((x) => x.endsWith(':sess:' + auth.sha(c.jar['__Host-twax_ops'])));
  const s = JSON.parse(store._mem.get(k).v), old = JSON.stringify({ ...s, seen: Date.now() - 120000 }), exp = Date.now() + 5000;
  store._mem.set(k, { v: old, exp }); await c.req('GET', 'overview&auto=1'); assert.equal(store._mem.get(k).exp, exp);
  await c.get('overview'); assert.ok(store._mem.get(k).exp > exp);
  store._mem.set(k, { v: JSON.stringify({ ...s, at: Date.now() - 9 * 3600e3 }), exp: Date.now() + 9e6 }); assert.equal((await c.get('overview')).status, 401, '8 hours is the limit');
});
test('the scheduled check runs only for the scheduler and records its time', async () => {
  const watch = createRequire(import.meta.url)('../api/watch.js');
  const go = async (method, headers) => { const res = { setHeader() {}, end() {} }; await watch({ method, headers }, res); return res.statusCode; };
  assert.equal(await go('GET', {}), 404); assert.equal(await go('POST', {}), 404);
  assert.equal(await go('POST', { 'ce-type': 'com.vercel.schedule.v1beta' }), 200);
  assert.ok(Date.now() - Number(store._mem.get([...store._mem.keys()].find((k) => k.endsWith(':tick'))).v) < 5000);
  assert.equal((await new Client().get('tick')).status, 404);
});
test('signing out ends the session on the server', async () => {
  const c = people.vera.c, old = c.cookie; await c.post('logout'); c.cookie = old;
  assert.equal((await c.get('overview')).status, 401);
});
test('authenticator codes follow the RFC 6238 examples', () => {
  const s = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(auth.totp(s, Math.floor(59 / 30)), '287082'); assert.equal(auth.totp(s, Math.floor(1111111109 / 30)), '081804'); assert.equal(auth.totp(s, Math.floor(2000000000 / 30)), '279037');
});

/* ---- the connected wallet and real payments, with a stand-in wallet and chain ---- */
const crypto = require('node:crypto');
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (b) => { let n = BigInt('0x' + (b.toString('hex') || '0')), o = ''; while (n) { o = B58[Number(n % 58n)] + o; n /= 58n; } for (const x of b) { if (x) break; o = '1' + o; } return o; };
function makeWallet() { const k = crypto.generateKeyPairSync('ed25519'); return { address: b58(k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)), sign: (m) => crypto.sign(null, m, k.privateKey) }; }
const W = makeWallet(), OTHER = makeWallet(), X9 = 10n ** 9n;
let slot = 780337;
const rows = new Map();
function chain({ xrs = 20000n * X9, twax = 9000000n * X9, wrapped = 0n } = {}) { // puts the wallet's money and history on the stand-in chain
  const at = Date.now();
  R[`/token/accounts/${W.address}`] = `{"address":"${W.address}","native_xrs":${xrs},"token_accounts":[{"token_id":"lp_twax-0mjttf5aik","balance":${twax}},{"token_id":"xrs_native","balance":${wrapped}}]}`;
  R['/v2/blocks?page=1&page_size=100'] = JSON.stringify({ success: true, data: Array.from({ length: 100 }, (_, i) => ({ slot: slot - i, hash: String(slot - i).padStart(64, '0'), proposer: PRODUCERS[i % 3], tx_count: 0, poh_timestamp: at - i * 4000 })) });
  R[`/v2/account/${W.address}/transactions?page=1&page_size=50`] = JSON.stringify({ data: [...rows.values()].reverse().map(({ instructions, ...x }) => x) });
  for (const [sig, x] of rows) R['/v2/tx/' + sig] = JSON.stringify({ success: true, data: x });
}
// what a real wallet does: sign exactly what it was given
function signTx(t, w = W) { const raw = Buffer.from(t, 'base64'), m = raw.subarray(65); return { m, sig: b58(w.sign(m)) }; }
function land(sig, first, n, status = 'confirmed', bad = [], from = W.address) {
  rows.set(sig, { signature: sig, block_slot: ++slot, from, to: first.to ?? '', amount: first.amount ?? 0, status, tx_type: first.type, details: first.details, instructions: Array.from({ length: n }, (_, index) => ({ index, status: bad.includes(index) || status === 'failed' ? 'failed' : 'confirmed' })) });
}
const WRAP = (xrs) => ({ type: 'wrap_xrs', amount: Number(xrs) * 1e9, to: W.address });
const BURN = (t) => ({ type: 'token_burn', amount: Number(t) * 1e9, details: { token_id: 'lp_twax-0mjttf5aik' } });
const row = async (id) => (await people.boss.c.get('buybacks')).proposals.find((p) => p.id === id);
const P = (a, b) => { forget(); return people.boss.c.post(a, b); };
const wipe = () => { for (const k of store._mem.keys()) if (k.endsWith(':proposals')) store._mem.delete(k); };

test('connect wallet: administrators only, one message, one use, and it must be the treasury', async () => {
  const b = people.boss.c; forget();
  assert.equal((await b.post('login', { username: 'boss', password: 'correct horse battery 9', code: code(people.boss) })).status, 200);
  await P('resume', { code: code(people.boss) }); for (const [r, n] of [['operator', 'pat'], ['finance', 'finn'], ['viewer', 'vic']]) await join(b, r, n);
  await P('wallet', { which: 'treasury', address: '', code: code(people.boss) });
  for (const who of ['pat', 'finn', 'vic']) for (const a of ['wallet-ask', 'wallet-prove', 'pay-start', 'pay-next', 'pay-sent', 'pay-no', 'pay-check', 'pay-stop', 'pay-said', 'pay-send']) assert.equal((await people[who].c.post(a, { address: W.address, id: 'x' })).status, 403, `${who} ${a}`);
  assert.equal((await P('wallet-ask', { address: 'not-an-address' })).status, 400);
  const a = await P('wallet-ask', { address: W.address }); assert.equal(a.needsCode, true); assert.match(a.message, /not a payment/);
  const sign = (w, m) => w.sign(Buffer.from(m)).toString('base64');
  assert.equal((await P('wallet-prove', { signature: sign(OTHER, a.message), code: code(people.boss) })).status, 400, 'signed by another wallet');
  assert.equal((await P('wallet-prove', { signature: sign(W, a.message + ' '), code: code(people.boss) })).status, 400, 'a different message');
  assert.equal((await P('wallet-prove', { signature: sign(W, a.message), code: '000000' })).status, 400, 'the first wallet needs a code');
  assert.equal((await b.get('buybacks')).treasury.set, false);
  const ok = { signature: sign(W, a.message), code: code(people.boss) };
  assert.equal((await b.post('wallet-prove', ok)).status, 200); assert.equal((await P('wallet-prove', ok)).status, 409, 'used once');
  const d = await b.get('buybacks'); assert.equal(d.treasury.address, W.address); assert.equal(d.linked, true);
  const no = await P('wallet-ask', { address: OTHER.address }); assert.equal(no.status, 409); assert.match(no.error, /isn't the treasury wallet/);
  // a second sign-in isn't connected just because the first one is
  const c2 = new Client('7.7.7.7'); await c2.post('login', { username: 'boss', password: 'correct horse battery 9', code: code(people.boss) }); assert.equal((await c2.get('buybacks')).linked, false);
  // changing the treasury disconnects the wallet
  await P('wallet', { which: 'treasury', address: OTHER.address, code: code(people.boss) }); assert.equal((await b.get('buybacks')).linked, false);
  await P('wallet', { which: 'treasury', address: W.address, code: code(people.boss) }); assert.equal((await b.get('buybacks')).linked, true);
});
test('real payments stay off unless Vercel says "on"', async () => {
  chain(); assert.equal((await people.boss.c.get('buybacks')).real, false);
  assert.equal((await P('pay-start', { kind: 'burn', amountTwax: '100', key: key() })).status, 409);
  process.env.OPS_REAL_PAYMENTS = 'true'; assert.equal((await people.boss.c.get('buybacks')).real, false); process.env.OPS_REAL_PAYMENTS = 'on';
  assert.equal((await people.boss.c.get('buybacks')).real, true);
});
test('a real burn: the wallet signs exactly what we wrote, and only the chain can finish it', async () => {
  chain(); wipe(); await P('policy', { rules: RULES, code: code(people.boss) });
  const k = key(), s = await P('pay-start', { kind: 'burn', amountTwax: '1000', key: k }); assert.equal(s.status, 200, s.error);
  assert.equal((await P('pay-start', { kind: 'burn', amountTwax: '1000', key: k })).id, s.id, 'a double tap is one payment');
  assert.equal((await P('pay-start', { kind: 'burn', amountTwax: '5', key: key() })).status, 409, 'one at a time');
  const n = await P('pay-next', { id: s.id }); assert.equal(n.status, 200, n.error);
  // the standard wallet library reads our bytes and gets the same transaction back
  const box = { TextEncoder, TextDecoder, Uint8Array, crypto: globalThis.crypto, console, setTimeout, clearTimeout, URL, fetch }; box.globalThis = box.window = box.self = box;
  require('node:vm').runInNewContext(require('node:fs').readFileSync('site/assets/vendor/solana-web3-1.98.4.min.js', 'utf8') + ';globalThis.L=solanaWeb3', box);
  const T = box.L.Transaction.from(new Uint8Array(Buffer.from(n.tx, 'base64'))), { m, sig } = signTx(n.tx);
  assert.deepEqual(Buffer.from(T.serializeMessage()), m); assert.equal(T.feePayer.toBase58(), W.address); assert.equal(T.instructions.length, 1); assert.ok(m.includes(Buffer.from(String(slot).padStart(64, '0'), 'hex')));
  assert.equal((await P('pay-next', { id: s.id })).status, 409, 'never offered twice while it might go through');
  assert.equal((await P('pay-stop', { id: s.id })).status, 409);
  assert.equal((await P('pay-sent', { id: s.id, index: 0, signature: 'zz' })).status, 400);
  await P('pay-sent', { id: s.id, index: 0, signature: sig });
  assert.equal((await P('pay-check', { id: s.id })).state, 'waiting'); assert.equal((await row(s.id)).status, 'paying');
  land(sig, BURN(1000), 1, 'included'); chain(); assert.equal((await P('pay-check', { id: s.id })).state, 'waiting', '"included" is not success');
  rows.get(sig).status = 'confirmed'; chain(); assert.equal((await P('pay-check', { id: s.id })).payment, 'paid');
  const p = await row(s.id); assert.equal(p.status, 'paid'); assert.equal(p.steps[0].sig, sig); assert.equal(p.steps[0].msg, undefined);
});
test('a browser can\'t fake a result with someone else\'s transaction', async () => {
  chain(); const s = await P('pay-start', { kind: 'burn', amountTwax: '2000', key: key() }); await P('pay-next', { id: s.id });
  const f = b58(crypto.randomBytes(64)); land(f, BURN(2000), 1, 'confirmed', [], OTHER.address); chain();
  await P('pay-sent', { id: s.id, index: 0, signature: f }); assert.equal((await P('pay-check', { id: s.id })).state, 'waiting');
  const g = b58(crypto.randomBytes(64)); land(g, BURN(1), 1); chain(); // the right wallet, the wrong amount
  await P('pay-sent', { id: s.id, index: 0, signature: g }); assert.equal((await P('pay-check', { id: s.id })).state, 'waiting');
  slot += 200; chain(); assert.equal((await P('pay-check', { id: s.id })).state, 'gone'); assert.equal((await row(s.id)).status, 'cancelled');
});
test('if the phone loses the answer, the payment is found on the chain and never repeated', async () => {
  chain(); const s = await P('pay-start', { kind: 'burn', amountTwax: '3000', key: key() }), n = await P('pay-next', { id: s.id }), { sig } = signTx(n.tx);
  land(sig, BURN(3000), 1); chain(); assert.equal((await P('pay-check', { id: s.id })).payment, 'paid'); assert.equal((await row(s.id)).steps[0].sig, sig);
  const t = await P('pay-start', { kind: 'burn', amountTwax: '3000', key: key() }); await P('pay-next', { id: t.id });
  chain(); assert.equal((await P('pay-check', { id: t.id })).state, 'waiting', 'the earlier burn of the same size isn\'t counted again');
  R = {}; slot += 500; assert.equal((await P('pay-check', { id: t.id })).state, 'waiting', 'silence from Xeris proves nothing'); chain();
  R = routes(); chain(); assert.equal((await P('pay-no', { id: t.id, index: 0 })).status, 200); assert.equal((await row(t.id)).status, 'cancelled');
});
test('the wallet signs and we send: only our own transaction, once, and a clear refusal ends it', async () => {
  const start = async (amt) => { wipe(); rows.clear(); chain(); const s = await P('pay-start', { kind: 'burn', amountTwax: String(amt), key: key() }); assert.equal(s.status, 200, s.error); return { id: s.id, n: await P('pay-next', { id: s.id }) }; };
  const signed = (m, w = W) => Buffer.concat([Buffer.from([1]), w.sign(m), m]).toString('base64'), send = (id, tx) => P('pay-send', { id, index: 0, signed: tx });
  subs.length = 0; let s = await start(100); const m = signTx(s.n.tx).m, evil = Buffer.from(m); evil[evil.length - 3] ^= 1;
  for (const [x, why] of [['', 'nothing'], [s.n.tx, 'not signed'], [signed(m, OTHER), 'another wallet'], [signed(evil), 'a changed amount'], [signed(Buffer.concat([m, Buffer.from([0])])), 'extra bytes']]) assert.equal((await send(s.id, x)).status, 400, why);
  assert.equal(subs.length, 0, 'none of those reached Xeris');
  const two = await Promise.all([send(s.id, signed(m)), send(s.id, signed(m))]); assert.equal(two.filter((x) => x.sent).length, 1); assert.deepEqual(subs, [signed(m)], 'sent once, exactly as signed');
  assert.equal((await P('pay-no', { id: s.id, index: 0 })).status, 409, 'can\'t be taken back once sent');
  land(signTx(s.n.tx).sig, BURN(100), 1); chain(); assert.equal((await P('pay-check', { id: s.id })).payment, 'paid');
  // a clear no
  s = await start(101); reply = [200, '{"error":"insufficient funds <b>"}']; let r = await send(s.id, signed(signTx(s.n.tx).m)); assert.equal(r.sent, false); assert.match(r.said, /insufficient/); assert.equal((await row(s.id)).status, 'cancelled');
  // no clear answer: it may have arrived, so only the chain decides
  for (const x of ['drop', [502, 'Bad gateway'], [429, 'slow down'], [400, '{"error":"already in pool"}']]) { s = await start(102); reply = x; r = await send(s.id, signed(signTx(s.n.tx).m)); assert.equal(r.sent, true); assert.equal((await row(s.id)).status, 'paying'); assert.equal((await P('pay-check', { id: s.id })).state, 'waiting'); }
  reply = [200, '{"status":"accepted"}'];
  // a wallet may use a newer block hash, and nothing else. The waiting time then starts from now.
  s = await start(103); slot += 60; chain(); const fresh = Buffer.from(signTx(s.n.tx).m); Buffer.from(String(slot).padStart(64, '0'), 'hex').copy(fresh, 68); r = await send(s.id, signed(fresh)); assert.equal(r.sent, true, r.error);
  slot += 150; chain(); assert.equal((await P('pay-check', { id: s.id })).state, 'waiting'); slot += 30; chain(); assert.equal((await P('pay-check', { id: s.id })).payment, 'stopped');
  // the wallet couldn't sign: ends straight away, with its reason kept
  s = await start(104); await P('pay-no', { id: s.id, index: 0, text: 'Unsupported' }); const p = await row(s.id); assert.equal(p.status, 'cancelled'); assert.equal(p.steps[0].said, 'Unsupported');
  s = await start(105); await P('pause', {}); assert.equal((await send(s.id, signed(signTx(s.n.tx).m))).status, 409); await P('resume', { code: code(people.boss) });
});
test('coming back hours later never repeats a payment that went through', async () => {
  // Xeris forgets a transaction's details after about an hour, but still lists it for the wallet
  const start = async (amt) => { wipe(); chain(); const s = await P('pay-start', { kind: 'burn', amountTwax: String(amt), key: key() }); assert.equal(s.status, 200, s.error); return { id: s.id, n: await P('pay-next', { id: s.id }) }; };
  const forgetDetails = (sig) => { slot += 5000; chain(); R['/v2/tx/' + sig] = JSON.stringify({ success: false, error: 'Transaction not found' }); };
  let s = await start(4000), { sig } = signTx(s.n.tx); land(sig, BURN(4000), 1); await P('pay-sent', { id: s.id, index: 0, signature: sig }); forgetDetails(sig);
  assert.equal((await P('pay-check', { id: s.id })).payment, 'paid');
  s = await start(4100); const other = b58(crypto.randomBytes(64)); land(other, BURN(4100), 1); forgetDetails(other); // the wallet signed it differently, so we can't be sure
  assert.equal((await P('pay-check', { id: s.id })).payment, 'stopped'); assert.equal((await row(s.id)).unsure, true); assert.equal((await P('pay-next', { id: s.id })).status, 409);
  s = await start(4200); sig = signTx(s.n.tx).sig; await P('pay-sent', { id: s.id, index: 0, signature: sig }); slot += 5000; chain(); delete R[`/v2/account/${W.address}/transactions?page=1&page_size=50`];
  assert.equal((await P('pay-check', { id: s.id })).state, 'waiting', 'no list, no conclusion'); chain(); assert.equal((await P('pay-check', { id: s.id })).payment, 'cancelled');
});
test('a real buyback: limits, wrapped XRS, slippage and a half-finished swap', async () => {
  wipe(); rows.clear(); chain(); const buy = (x) => P('pay-start', { amountXrs: x, slippagePct: 1, key: key() });
  assert.equal((await buy('5001')).status, 409); chain({ xrs: 100n * X9 }); assert.equal((await buy('1000')).status, 409, 'not enough XRS'); chain();
  const s = await buy('1000'); assert.equal(s.status, 200, s.error); assert.match((await row(s.id)).sim.after, /later/);
  opt = { rx: 1700000n * X9 }; R = routes(opt); chain(); assert.equal((await P('pay-next', { id: s.id })).status, 409, 'the price moved past the limit');
  opt = {}; R = routes(); chain();
  const POOL = 'lp_twax-0mjttf5aik_xrs_pool', SWAP = (sim) => ({ type: 'contract_call:swap_b_to_a', to: POOL, details: { contract_id: POOL, args: { amount: Number(sim.amountXrs) * 1e9, min_output: Number(String(sim.minTwaxOut).replace('.', '')) } } });
  const has = (m, id) => m.includes(Buffer.from(id, 'hex'));
  // first confirmation: only the wrap. Second: only the swap. Never both in one.
  const n = await P('pay-next', { id: s.id }), a = signTx(n.tx); assert.equal(n.part, 'wrap'); assert.equal(n.total, 2); assert.ok(!a.m.includes('swap_b_to_a'));
  await P('pay-sent', { id: s.id, index: 0, signature: a.sig }); land(a.sig, WRAP(1000), 1); chain({ xrs: 19000n * X9 });
  assert.equal((await P('pay-check', { id: s.id })).payment, 'paying'); assert.equal((await P('pay-next', { id: s.id })).status, 409, 'no swap until the wrapped XRS shows up');
  chain({ xrs: 19000n * X9, wrapped: 1000n * X9 }); const c = await P('pay-next', { id: s.id }), z = signTx(c.tx); assert.equal(c.part, 'swap'); assert.ok(z.m.includes('swap_b_to_a'));
  await P('pay-said', { id: s.id, index: 1, text: 'Bad thing <b>\u0000' + 'x'.repeat(900) }); assert.equal((await row(s.id)).steps[1].said.length, 200);
  await P('pay-sent', { id: s.id, index: 1, signature: z.sig }); land(z.sig, SWAP((await row(s.id)).sim), 1, 'failed'); chain({ xrs: 19000n * X9, wrapped: 1000n * X9 });
  assert.equal((await P('pay-check', { id: s.id })).payment, 'failed', 'never called a success'); assert.equal((await row(s.id)).status, 'failed');
  // the next one uses the XRS that is already wrapped, and is found on the chain even if the phone loses the answer
  const u = await buy('1000'); assert.equal((await P('pay-next', { id: u.id })).skipped, true); const m = await P('pay-next', { id: u.id }); assert.equal(m.part, 'swap', m.error);
  land(b58(crypto.randomBytes(64)), { ...SWAP((await row(u.id)).sim), details: { contract_id: POOL, args: { amount: 5, min_output: 1 } } }, 1); chain(); assert.equal((await P('pay-check', { id: u.id })).state, 'waiting', 'another trade from the same wallet isn\'t ours');
  land(signTx(m.tx).sig, SWAP((await row(u.id)).sim), 1); chain(); assert.equal((await P('pay-check', { id: u.id })).payment, 'paid');
  const v = await buy('2'); await P('pay-next', { id: v.id }); await P('pay-no', { id: v.id, index: 0 }); assert.equal((await row(v.id)).status, 'cancelled', 'rejecting the first one ends it');
  const day = (await P('simulate', { amountXrs: '10', slippagePct: 1 })).sim.checks.find((c) => c.id === 'daily').detail; assert.match(day, /^10 XRS/, 'practice and real are counted apart');
  assert.equal((await buy('4500')).status, 200); assert.equal((await P('pay-stop', { id: (await people.boss.c.get('buybacks')).proposals.find((p) => p.status === 'paying').id })).status, 200);
  await P('policy', { rules: { ...RULES, dailyXrs: '5000' }, code: code(people.boss) }); assert.equal((await buy('4500')).status, 409, 'the finished real buyback counts');
  await P('policy', { rules: RULES, code: code(people.boss) });
});
test('a real giveaway: several confirmations, and only unpaid holders are tried again', async () => {
  wipe(); rows.clear(); R = routes(); const many = Array.from({ length: 17 }, (_, i) => [HOLDERS[0][0].slice(0, -1) + '123456789ABCDEFGHJKLMNPQRSTUVWXYZ'[i], 5n * X9]);
  R['/v2/token/lp_twax-0mjttf5aik/holders'] = JSON.stringify({ holder_count: 17, holders: many.map(([a, b]) => ({ address: a, balance: Number(b) })), next_after: null, success: true, token_id: 'lp_twax-0mjttf5aik' }); chain();
  const s = await P('pay-start', { kind: 'give', amountTwax: '1700', mode: 'equal', batch: '7', key: key() }); assert.equal(s.status, 200, s.error);
  assert.deepEqual((await row(s.id)).steps.map((x) => x.n), [7, 7, 3]);
  const paid = [], go = async (status = 'confirmed', bad = []) => {
    const n = await P('pay-next', { id: s.id }); assert.equal(n.status, 200, n.error); const { m, sig } = signTx(n.tx);
    const to = many.map(([a]) => a).filter((a) => m.includes(Buffer.from(a))).sort((a, b) => m.indexOf(a) - m.indexOf(b));
    if (status !== 'failed') paid.push(...to.filter((_, i) => !bad.includes(i)));
    await P('pay-sent', { id: s.id, index: n.index, signature: sig }); land(sig, { type: 'token_transfer', to: to[0], amount: 100e9, details: { token_id: 'lp_twax-0mjttf5aik' } }, to.length, status, bad); chain();
    return P('pay-check', { id: s.id });
  };
  assert.equal((await go()).state, 'done'); assert.equal((await go('partial', [2, 5])).state, 'partial'); assert.equal((await go()).payment, 'paying');
  assert.equal((await row(s.id)).steps[3].n, 2); assert.equal((await go()).payment, 'paid');
  assert.equal(paid.length, 17); assert.equal(new Set(paid).size, 17, 'nobody is paid twice');
});
test('pause and disconnect stop a real payment, and history shows real apart from practice', async () => {
  wipe(); rows.clear(); chain(); const s = await P('pay-start', { kind: 'burn', amountTwax: '10', key: key() });
  await P('pause', {}); assert.equal((await P('pay-next', { id: s.id })).status, 409); assert.equal((await P('pay-start', { kind: 'burn', amountTwax: '1', key: key() })).status, 409); await P('resume', { code: code(people.boss) });
  await P('wallet-off', {}); assert.equal((await P('pay-next', { id: s.id })).status, 409); assert.equal((await P('pay-stop', { id: s.id })).status, 200); assert.equal((await row(s.id)).status, 'cancelled');
  assert.equal((await P('decide', { id: s.id, decision: 'approve' })).status, 409); delete process.env.OPS_REAL_PAYMENTS;
});
test('on the preview, real payments can only be small', async () => {
  process.env.OPS_REAL_PAYMENTS = 'on'; wipe(); rows.clear(); chain(); const a = await P('wallet-ask', { address: W.address }); await P('wallet-prove', { signature: W.sign(Buffer.from(a.message)).toString('base64') });
  process.env.VERCEL_ENV = 'preview';
  for (const x of [{ kind: 'burn', amountTwax: '10001' }, { kind: 'give', mode: 'equal', amountTwax: '10001' }, { amountXrs: '5.000000001', slippagePct: 1 }]) assert.match((await P('pay-start', { ...x, key: key() })).error, /test site/);
  const s = await P('pay-start', { amountXrs: '1', slippagePct: 1, key: key() }); assert.equal(s.status, 200, s.error); await P('pay-stop', { id: s.id });
  delete process.env.VERCEL_ENV; delete process.env.OPS_REAL_PAYMENTS;
});
test('nonsense sent to every action is refused cleanly, never a crash', async () => {
  process.env.OPS_REAL_PAYMENTS = 'on'; wipe(); chain();
  const src = require('node:fs').readFileSync('api/ops.js', 'utf8'), acts = [...new Set([...src.matchAll(/^  async '?([a-z-]+)'?\(ctx, b/gm)].map((m) => m[1]))]; assert.ok(acts.length > 25);
  const junk = [null, '', '0', -1, 1e99, true, [], [[]], {}, { a: 1 }, 'x'.repeat(5000), '__proto__', '<script>', '\u0000', '../..', '1; DROP'];
  const fields = ['id', 'index', 'signature', 'address', 'which', 'code', 'kind', 'amountTwax', 'amountXrs', 'slippagePct', 'mode', 'minHold', 'key', 'decision', 'rules', 'role', 'token', 'ticket', 'username', 'password', 'why', 'note', 'after', 'text', 'methods', 'batch', 'signed'];
  for (const a of acts) if (!['logout', 'logout-all'].includes(a)) for (const j of junk) {
    const r = await P(a, Object.fromEntries(fields.map((f) => [f, j]))); assert.ok(r.status < 500, `${a} with ${JSON.stringify(j)?.slice(0, 20)} gave ${r.status}`);
  }
  delete process.env.OPS_REAL_PAYMENTS;
});
test('the wallet library is the exact file published by its makers', () => assert.equal(crypto.createHash('sha256').update(require('node:fs').readFileSync('site/assets/vendor/solana-web3-1.98.4.min.js')).digest('hex'), '09cdbea951b2ed0e11bcbe3aeb1ee9f035f9fb51ed212aca645475ae82688cc3'));

/* ---- added in the security check before launch ---- */
const PW = 'correct horse battery 9';
test('strangers guessing a username can\'t lock its owner out', async () => {
  forget(); await join(people.boss.c, 'viewer', 'lena'); const mine = people.lena.c; await mine.post('logout', {}); forget();
  store._mem.set('twax:local:rl:login:u:lena', { v: '40', exp: Date.now() + 9e5 }); // 40 wrong tries from all over
  const k = auth.totp(people.lena.secret, Math.floor(Date.now() / 30000));
  assert.equal((await new Client('5.5.5.5').post('login', { username: 'lena', password: PW, code: k })).status, 429, 'an unknown device waits');
  assert.equal((await mine.post('login', { username: 'lena', password: PW, code: k })).status, 200, 'her own phone still gets in');
  const thief = new Client('6.6.6.6'); thief.cookie = mine.cookie.split('; ').find((c) => c.includes('twax_dev')); forget();
  assert.equal((await thief.get('overview')).status, 401, 'that cookie alone opens nothing');
  assert.equal((await thief.post('login', { username: 'boss', password: PW, code: '000000' })).status, 401);
});
test('changing a password needs the old one and a code, and signs out other devices', async () => {
  forget(); const c = people.lena.c, other = new Client(); await other.post('login', { username: 'lena', password: PW, code: code(people.lena) });
  assert.equal((await other.get('overview')).status, 200);
  assert.equal((await c.post('password', { current: 'wrong', password: 'a new long password 1', code: code(people.lena) })).field, 'current');
  assert.equal((await c.post('password', { current: PW, password: 'short', code: code(people.lena) })).field, 'password');
  assert.equal((await c.post('password', { current: PW, password: 'a new long password 1', code: '000000' })).status, 400);
  assert.equal((await c.post('password', { current: PW, password: 'a new long password 1', code: code(people.lena) })).status, 200);
  assert.equal((await c.get('overview')).status, 200, 'still signed in here'); assert.equal((await other.get('overview')).status, 401);
  assert.equal((await new Client().post('login', { username: 'lena', password: PW, code: code(people.lena) })).status, 401);
  assert.equal((await new Client().post('login', { username: 'lena', password: 'a new long password 1', code: code(people.lena) })).status, 200);
});
test('a removed administrator leaves no way back in', async () => {
  forget(); const bad = await join(people.boss.c, 'admin', 'mallory');
  const { token } = await bad.post('invite', { role: 'admin', code: code(people.mallory) }); assert.ok(token);
  assert.equal((await people.boss.c.post('remove', { id: 'mallory', code: code(people.boss) })).status, 200);
  assert.equal((await bad.get('overview')).status, 401); assert.equal((await new Client().post('invite-start', { token })).status, 400, 'their invite died with them');
  for (const id of ['__proto__', 'constructor']) assert.equal((await people.boss.c.post('role', { id, role: 'admin', code: code(people.boss) })).status, 404);
});
test('broken addresses never crash it', async () => {
  for (const url of ['//', '/api/ops?do=%', '/\\', '']) { const r = await new Promise((ok) => ops({ method: 'GET', url, headers: {} }, { setHeader() {}, end(b) { ok({ c: this.statusCode, b }); } })); assert.equal(r.c, 404, url); }
});
test('Xeris took a payment but it can\'t be found: never offered again', async () => {
  process.env.OPS_REAL_PAYMENTS = 'on'; wipe(); rows.clear(); chain(); reply = [200, '{"status":"ok"}'];
  if (await store.getObj('pause')) await P('resume', { code: code(people.boss) });
  const a = await P('wallet-ask', { address: W.address }); await P('wallet-prove', { signature: W.sign(Buffer.from(a.message)).toString('base64'), code: code(people.boss) });
  const s = await P('pay-start', { kind: 'burn', amountTwax: '77', key: key() }), n = await P('pay-next', { id: s.id }); assert.ok(n.tx, `${s.error} ${n.error}`); const m = signTx(n.tx).m;
  assert.equal((await P('pay-send', { id: s.id, index: 0, signed: Buffer.concat([Buffer.from([1]), W.sign(m), m]).toString('base64') })).sent, true);
  slot += 400; chain(); assert.equal((await P('pay-check', { id: s.id })).payment, 'stopped'); assert.equal((await row(s.id)).unsure, true); delete process.env.OPS_REAL_PAYMENTS;
});
test('old practice runs are cleared, real and open payments are kept', async () => {
  const old = Date.now() - 30 * 864e5, put = (id, x) => store.run('HSET', 'proposals', id, JSON.stringify({ id, at: old, by: 'boss', kind: 'burn', status: 'approved', sim: { amountTwax: '1' }, ...x }));
  for (let i = 0; i < 320; i++) await put('new' + i, { at: Date.now() - i });
  await put('oldpractice', {}); await put('oldreal', { live: true, status: 'paid', steps: [] }); await put('oldopen', { live: true, status: 'paying', steps: [] });
  await store.run('HSET', 'invites', 'dead', JSON.stringify({ id: 'dead', role: 'admin', by: 'boss', exp: 1 })); await store.run('DEL', 'tidied');
  await ops.check(); const all = await store.hashAll('proposals'), inv = await store.hashAll('invites');
  assert.ok(!all.oldpractice); assert.ok(all.oldreal && all.oldopen && all.new0); assert.ok(!inv.dead); await store.run('DEL', 'proposals');
});
test('a giveaway too big to confirm by hand is refused with a clear reason', () => {
  const list = Array.from({ length: 201 }, (_, i) => ({ address: 'A'.repeat(40) + '123456789ABCDEFGH'[i % 17] + '123456789ABCDEFGH'[(i / 17) | 0], balance: 10n ** 12n }));
  assert.match(sim.giveaway({ amountTwax: '1000', mode: 'equal', holders: { ok: true, list }, policy: RULES, treasury: { set: false } }).error, /201 holders.*200 or fewer/);
});
