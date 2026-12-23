// Tests the operations dashboard API: sign-in, roles, protection, monitoring and the simulator.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { routes, answer, PRODUCERS } from './fixtures.mjs';
const require = createRequire(import.meta.url);
let R, opt = {}, node, api, base, ops, auth, store, net, sim;
const SETUP = 'setup-code-for-tests-1';

before(async () => {
  node = http.createServer((q, s) => { const b = answer(q.url, R, opt); s.writeHead(b ? 200 : 404); s.end(b || ''); });
  await new Promise((k) => node.listen(0, '127.0.0.1', k));
  const N = `http://127.0.0.1:${node.address().port}`;
  Object.assign(process.env, { TWAX_ALLOW_LOCAL_NODE: '1', XERIS_MAINNET_RPC: N, XERIS_EXPLORER_API: N, OPS_MEMORY_STORE: '1', OPS_SECRET: 'x'.repeat(40), OPS_SETUP_CODE: SETUP, CRON_SECRET: 'cron-secret-for-tests' });
  delete process.env.VERCEL;
  ops = require('../api/ops.js'); auth = require('../api/_lib/auth.js'); store = require('../api/_lib/store.js'); net = require('../api/_lib/net.js'); sim = require('../api/_lib/sim.js');
  console.log = () => {}; console.error = () => {};
  api = http.createServer((q, s) => ops(q, s));
  await new Promise((k) => api.listen(0, '127.0.0.1', k));
  base = `http://127.0.0.1:${api.address().port}`;
});
after(() => { node.close(); api.close(); });
beforeEach(() => { opt = {}; R = routes(); net._clear(); });

const people = {};
class Client {
  constructor(ip = '1.1.1.1') { this.ip = ip; }
  async req(method, act, body, headers = {}) {
    const h = { 'x-real-ip': this.ip, ...(this.cookie ? { cookie: this.cookie } : {}), ...(method === 'POST' ? { 'content-type': 'application/json', 'x-twax-ops': '1', origin: base } : {}), ...headers };
    for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    const r = await fetch(`${base}/api/ops?do=${act}`, { method, headers: h, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body || {})) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) { this.lastSet = r.headers.getSetCookie(); this.cookie = this.lastSet.at(-1).split(';')[0]; }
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
const RULES = { perTradeXrs: '5,000', dailyXrs: '10000', weeklyXrs: '20000', maxSlippagePct: 2, maxImpactPct: 1, minPoolXrs: '500000', cooldownHours: 0 };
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
  const set = c.lastSet.at(-1);
  for (const f of ['__Host-', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(set.includes(f), f);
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
  const denied = { vera: ['propose', 'decide', 'policy', 'pause', 'resume', 'invite', 'role', 'remove', 'uninvite'], otto: ['policy', 'resume', 'invite', 'role', 'remove', 'uninvite'], fina: ['invite', 'role', 'remove', 'uninvite'] };
  for (const [n, acts] of Object.entries(denied)) for (const a of acts) assert.equal((await people[n].c.post(a, { decision: 'approve', id: 'x', key: 'abcdefgh1', rules: RULES, role: 'admin', code: '000000' })).status, 403, `${n} ${a}`);
  assert.equal((await people.vera.c.get('activity')).status, 403);
  assert.equal((await people.fina.c.get('team')).status, 403);
  assert.equal((await people.vera.c.get('overview')).status, 200);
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
  let o = await c.get('overview');
  assert.equal(o.state.state, 'ONLINE'); assert.equal(o.chain.height, 780337); assert.deepEqual(o.chain.producers, { total: 3, active: 3 }); assert.equal(o.alerts.length, 0);
  assert.ok(Math.abs(o.pool.priceXrs - 0.002766731410959188) < 1e-15); assert.equal(o.node.connected, false); assert.equal(o.prices.length, 2);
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
test('without approved rules the result is incomplete and can\'t be proposed', async () => {
  const r = await people.otto.c.post('simulate', { amountXrs: '1,000', slippagePct: 1 });
  assert.equal(r.sim.verdict, 'incomplete'); assert.equal(r.sim.live, false);
  assert.equal((await people.otto.c.post('propose', { amountXrs: '1000', slippagePct: 1, key: key() })).status, 409);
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
  const c = people.boss.c, k = [...store._mem.keys()].find((x) => x.endsWith(':sess:' + auth.sha(c.cookie.split('=')[1])));
  const s = JSON.parse(store._mem.get(k).v), old = JSON.stringify({ ...s, seen: Date.now() - 120000 }), exp = Date.now() + 5000;
  store._mem.set(k, { v: old, exp }); await c.req('GET', 'overview&auto=1'); assert.equal(store._mem.get(k).exp, exp);
  await c.get('overview'); assert.ok(store._mem.get(k).exp > exp);
  store._mem.set(k, { v: JSON.stringify({ ...s, at: Date.now() - 9 * 3600e3 }), exp: Date.now() + 9e6 }); assert.equal((await c.get('overview')).status, 401, '8 hours is the limit');
});
test('scheduled checks need the secret', async () => {
  const c = new Client();
  assert.equal((await c.get('tick')).status, 401);
  assert.equal((await c.req('GET', 'tick', null, { authorization: 'Bearer cron-secret-for-tests' })).status, 200);
});
test('signing out ends the session on the server', async () => {
  const c = people.vera.c, old = c.cookie; await c.post('logout'); c.cookie = old;
  assert.equal((await c.get('overview')).status, 401);
});
test('authenticator codes follow the RFC 6238 examples', () => {
  const s = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(auth.totp(s, Math.floor(59 / 30)), '287082'); assert.equal(auth.totp(s, Math.floor(1111111109 / 30)), '081804'); assert.equal(auth.totp(s, Math.floor(2000000000 / 30)), '279037');
});
