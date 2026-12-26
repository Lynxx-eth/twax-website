// The public API of the creator economy: /api/creators?do=<action>
// Nobody signs in here. Whoever does something proves it with their wallet, either by signing a
// message or by confirming a transaction, and the server checks that signature.
const store = require('./_lib/store');
const auth = require('./_lib/auth');
const cr = require('./_lib/creators');
const http = require('./_lib/http');
const { mode } = require('./_lib/gov');
const { Refuse, need } = http;
const { randomUUID } = require('node:crypto');
const calm = http.calmer(process.env.VERCEL ? 120 : Infinity);

function reply(res, code, obj, cache = 'no-store') {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
}
const num = (u, k = 'n') => { const s = u.searchParams.get(k) || ''; need(/^[1-9]\d{0,4}$/.test(s), 400, 'That request could not be read.'); return Number(s); };
const GET = {
  // Open pages ask for this by themselves, so nobody waits for Xeris to see the page. The answer comes at
  // once and says nothing, because its timing could give away when the holder list is being read.
  tick: async () => { const work = cr.touch().catch((e) => console.error(JSON.stringify({ creators: 'touch.failed', kind: e.name, msg: String(e.message).slice(0, 200) }))), later = globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil; if (later) later(work); else await work; return {}; },
  overview: () => cr.overview(),
  project: (u) => cr.project(num(u)),
  snapshot: (u) => cr.snapshot(num(u)),
  me: (u) => cr.me(num(u), u.searchParams.get('a')),
  payment: (u) => cr.payment(u.searchParams.get('id')),
};
const SHARED = new Set(['overview', 'project', 'snapshot']); // the same for everyone, so it can be kept for a few seconds
const POST = { ask: cr.ask, prove: cr.prove, deposit: cr.practiceDeposit, start: cr.start, send: cr.sendJob, check: cr.checkJob, drop: cr.dropJob, 'pay-new': cr.payNew, 'practice-pay': cr.practicePay };

module.exports = async (req, res) => {
  const rid = randomUUID(), ip = http.ipOf(req); let act = '';
  res.setHeader('X-Request-Id', rid);
  try {
    const u = URL.canParse(req.url, 'http://x') ? new URL(req.url, 'http://x') : new URL('http://x/');
    act = u.searchParams.get('do') || ''; calm(ip);
    if (req.method === 'GET') {
      need(Object.hasOwn(GET, act), 404, 'No such page.');
      if (mode() === 'closed') { need(act === 'overview' || act === 'tick', 404, 'This hasn\'t opened yet.'); return reply(res, 200, { ok: true, ...(act === 'tick' ? {} : cr.closedView()) }, 'public, max-age=0, s-maxage=300'); }
      need(store.ready() && auth.secretOk(), 503, 'This isn\'t set up yet.');
      need(await store.underLimit('cr:get:' + ip, 300, 60), 429, 'Too many requests. Wait a minute.');
      return reply(res, 200, { ok: true, ...(await GET[act](u)) }, SHARED.has(act) ? 'public, max-age=0, s-maxage=4' : 'no-store');
    }
    need(req.method === 'POST', 405, 'Use GET or POST.');
    need(Object.hasOwn(POST, act), 404, 'No such action.');
    http.sameSite(req, 'x-twax', 'This request didn\'t come from the TWAX site.');
    need(mode() !== 'closed', 409, 'This hasn\'t opened yet.');
    need(store.ready() && auth.secretOk(), 503, 'This isn\'t set up yet.');
    return reply(res, 200, { ok: true, ...(await POST[act]({ req, ip }, await http.body(req))) });
  } catch (e) {
    if (e instanceof Refuse) return reply(res, e.code, { ok: false, error: e.message, ...(e.extra || {}) });
    console.error(JSON.stringify({ creators: 'error', do: act.slice(0, 20), rid, kind: e.name, msg: e instanceof store.StoreError ? e.message : String(e.stack || e).slice(0, 400) }));
    return reply(res, e instanceof store.StoreError ? 503 : 500, { ok: false, error: e instanceof store.StoreError ? 'The site\'s storage isn\'t answering. Try again shortly.' : 'Something went wrong. Nothing was confirmed.', rid });
  }
};
