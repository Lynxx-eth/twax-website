// Tests /api/market against answers copied from the real node on 23 Dec 2026.
// Run: npm test
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const T = (token_id, symbol, name, current_supply, max_supply = '1000000000000000000', decimals = 9) =>
  `{"token_id":"${token_id}","symbol":"${symbol}","name":"${name}","decimals":${decimals},"current_supply":${current_supply},"max_supply":${max_supply},"mint_policy":"LaunchpadManaged"}`;
const REAL = T('lp_twax-0mjttf5aik', 'TWAX', 'Together We Are ※eris', '1000000000000000000');
const LOOKALIKE = T('lp_twax-15xqcbru2s', 'TWAX', 'TWAX', '0');
const USDC = T('xeris_usdc', 'xUSDC', 'Xeris USD Coin', '101413747085', '1000000000000000', 6);
const page = (tokens, next) => `{"count":43,"next_after":${next ? `"${next}"` : 'null'},"tokens":[${tokens}]}`;
const good = () => ({
  '/tokens': page(T('lp_5to1-px27lxm8gr', '5TO1', '5 too 1', '4905338402390453'), 'lp_grass-triqx0xb1n'),
  '/tokens?after=lp_grass-triqx0xb1n': page(T('lp_shep-rb91fyjq78', 'SHEP', 'SHEP', '99093638651753112'), 'lp_son-inqeghot94'),
  '/tokens?after=lp_son-inqeghot94': page([REAL, LOOKALIKE, USDC], null),
  '/contract/xrs-xusdc-mainnet-v1': '{"contract":{"is_active":true,"state":{"Swap":{"fee_bps":30,"reserve_a":6160983245693092,"reserve_b":99903744358,"token_a":"xrs_native","token_b":"xeris_usdc"}}},"success":true}',
  '/contract/lp_twax-0mjttf5aik_xrs_pool': '{"contract":{"contract_type":"Swap","is_active":true,"state":{"Swap":{"fee_bps":30,"reserve_a":539039329782263085,"reserve_b":1491377045450976,"token_a":"lp_twax-0mjttf5aik","token_b":"xrs_native"}}},"success":true}',
  '/contract/twax-0mjttf5aik': '{"contract":{"contract_type":"Launchpad","is_active":true,"state":{"Launchpad":{"finalized":true,"token_id":"lp_twax-0mjttf5aik","virtual_token_reserve":1200000000000000000,"virtual_xrs_reserve":4000000000000000}}},"success":true}',
});

let routes, hits, server, market;
before(async () => {
  server = http.createServer((q, r) => { hits.push(q.url); const b = routes[q.url]; r.writeHead(b ? 200 : 404); r.end(b || 'nope'); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  process.env.TWAX_ALLOW_LOCAL_NODE = '1';
  process.env.XERIS_MAINNET_RPC = `http://127.0.0.1:${server.address().port}`;
  market = createRequire(import.meta.url)('../api/market.js');
});
after(() => server.close());
beforeEach(() => { routes = good(); hits = []; market._forget(); });
async function call(method = 'GET') {
  const res = { setHeader() {}, end(b) { this.body = JSON.parse(b); } };
  await market({ method, url: '/api/market' }, res);
  return res;
}
const near = (a, b) => assert.ok(Math.abs(a / b - 1) < 1e-9, `${a} is not ${b}`);

test('finds TWAX on a later page and prices it from the DEX pool', async () => {
  const { statusCode, body } = await call();
  assert.equal(statusCode, 200);
  assert.equal(body.token.id, 'lp_twax-0mjttf5aik');
  assert.equal(body.token.supply, 1e9);
  assert.equal(body.priceSource, '/contract/lp_twax-0mjttf5aik_xrs_pool');
  near(body.priceXrs, 1491377.045450976 / 539039329.782263085);
  near(body.xrsUsd, 99903.744358 / 6160983.245693092);
  near(body.marketCapUsd, body.priceUsd * 1e9);
});
test('the finished launchpad sale is never used as a price', async () => {
  delete routes['/contract/lp_twax-0mjttf5aik_xrs_pool'];
  const { statusCode, body } = await call();
  assert.equal(statusCode, 200);
  assert.equal(body.priceXrs, null);
  assert.equal(body.marketCapUsd, null);
});
test('a pool for the look-alike token is rejected', async () => {
  const k = '/contract/lp_twax-0mjttf5aik_xrs_pool';
  routes[k] = routes[k].replace('"token_a":"lp_twax-0mjttf5aik"', '"token_a":"lp_twax-15xqcbru2s"');
  assert.equal((await call()).body.priceXrs, null);
});
test('the look-alike is never served as TWAX', async () => {
  routes['/tokens?after=lp_son-inqeghot94'] = page([LOOKALIKE, USDC], null);
  assert.equal((await call()).statusCode, 502);
});
test('a cursor that repeats does not loop forever', async () => {
  routes['/tokens?after=lp_grass-triqx0xb1n'] = page([], 'lp_grass-triqx0xb1n');
  assert.equal((await call()).statusCode, 502);
  assert.ok(hits.filter((u) => u.startsWith('/tokens')).length <= 3);
});
test('a dead node gives an error, not a made-up number', async () => {
  routes = {};
  const { statusCode, body } = await call();
  assert.equal(statusCode, 502);
  assert.equal(body.ok, false);
});
test('only GET is allowed', async () => assert.equal((await call('POST')).statusCode, 405));
test('strange addresses share one reading, and the probe is off on the live site', async () => {
  const many = await Promise.all(Array.from({ length: 20 }, (_, i) => new Promise((ok) => market({ method: 'GET', url: '/api/market?x=' + i }, { setHeader() {}, end(b) { ok(JSON.parse(b)); } }))));
  assert.ok(many.every((m) => m.ok)); const n = hits.length; assert.ok(n < 20, `${n} requests for 20 visitors`);
  process.env.VERCEL_ENV = 'production'; const p = await new Promise((ok) => market({ method: 'GET', url: '/api/market?probe=1' }, { setHeader() {}, end(b) { ok(JSON.parse(b)); } })); delete process.env.VERCEL_ENV;
  assert.equal(p.results, undefined); assert.equal(p.ok, true); assert.equal(hits.length, n);
});
test('a very long coin list can\'t slow the price down', async () => {
  routes['/tokens?after=lp_twax-0mjttf5ai'] = routes['/tokens?after=x1'] || Object.entries(routes).find(([k, v]) => k.startsWith('/tokens') && v.includes('"lp_twax-0mjttf5aik"'))[1];
  assert.equal((await call()).body.token.id, 'lp_twax-0mjttf5aik'); assert.ok(!hits.includes('/tokens'), 'opens the list right at TWAX');
});
