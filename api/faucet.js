// The public API of the faucet: /api/faucet?do=<action>
// Nobody signs in here. A wallet signs a free message to prove who holds it, and can then see where it
// stands and claim. A claim only joins a list: nothing on this address can send anything to anyone.
const store = require('./_lib/store');
const auth = require('./_lib/auth');
const fc = require('./_lib/faucet');
const http = require('./_lib/http');
const { Refuse, need } = http;
const { randomUUID } = require('node:crypto');
const calm = http.calmer(process.env.VERCEL ? 120 : Infinity);

function reply(res, code, obj, cache = 'no-store') {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
}
const GET = {
  // open pages ask for this by themselves, so nobody waits for Xeris to see the page
  tick: async () => { const work = fc.touch(), later = globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil; if (later) later(work); else await work; return {}; },
  overview: fc.overview,
};
const POST = { ask: fc.ask, prove: fc.prove, status: fc.status, claim: fc.claim };

module.exports = async (req, res) => {
  const rid = randomUUID(), ip = http.ipOf(req); let act = '';
  res.setHeader('X-Request-Id', rid);
  try {
    const u = URL.canParse(req.url, 'http://x') ? new URL(req.url, 'http://x') : new URL('http://x/');
    act = u.searchParams.get('do') || ''; calm(ip);
    const closed = fc.mode() === 'closed'; // while it's closed, this never touches the storage
    if (req.method === 'GET') {
      need(Object.hasOwn(GET, act), 404, 'No such page.');
      if (closed) return reply(res, 200, { ok: true, ...(act === 'tick' ? {} : fc.closedView()) }, 'public, max-age=0, s-maxage=300');
      need(store.ready() && auth.secretOk(), 503, 'This isn\'t set up yet.');
      need(await store.underLimit('fc:get:' + ip, 200, 60), 429, 'Too many requests. Wait a minute.');
      return reply(res, 200, { ok: true, ...(await GET[act]()) }, act === 'overview' ? 'public, max-age=0, s-maxage=5' : 'no-store');
    }
    need(req.method === 'POST', 405, 'Use GET or POST.');
    need(Object.hasOwn(POST, act), 404, 'No such action.');
    http.sameSite(req, 'x-twax', 'This request didn\'t come from the TWAX site.');
    need(!closed, 409, 'The faucet hasn\'t opened yet.');
    need(store.ready() && auth.secretOk(), 503, 'This isn\'t set up yet.');
    return reply(res, 200, { ok: true, ...(await POST[act]({ req, ip }, await http.body(req))) });
  } catch (e) {
    if (e instanceof Refuse) return reply(res, e.code, { ok: false, error: e.message, ...(e.extra || {}) });
    console.error(JSON.stringify({ faucet: 'error', do: act.slice(0, 20), rid, kind: e.name, msg: e instanceof store.StoreError ? e.message : String(e.stack || e).slice(0, 400) }));
    return reply(res, e instanceof store.StoreError ? 503 : 500, { ok: false, error: e instanceof store.StoreError ? 'The site\'s storage isn\'t answering. Try again shortly.' : 'Something went wrong. Nothing was claimed.', rid });
  }
};
