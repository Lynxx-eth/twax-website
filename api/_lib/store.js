// Small Redis client for the operations dashboard (Upstash REST, no dependencies).
// Preview and production use separate keys, so testing can never touch live records.
const { randomUUID } = require('node:crypto');
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const PREFIX = `twax:${process.env.VERCEL_ENV || 'local'}:`;
// In-memory storage is for tests and local work only. It is refused on Vercel.
const MEMORY = process.env.OPS_MEMORY_STORE === '1' && !process.env.VERCEL;

class StoreError extends Error {}
// https only; plain http is allowed just for a Redis running on this computer
const urlOk = /^https:\/\//.test(URL_) || (!process.env.VERCEL && /^http:\/\/127\.0\.0\.1:/.test(URL_));
const ready = () => MEMORY || (urlOk && TOKEN.length > 10);

async function rest(path, body) {
  if (!ready()) throw new StoreError('Storage is not connected');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(URL_.replace(/\/$/, '') + path, {
      method: 'POST', signal: ctl.signal, redirect: 'error',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new StoreError(`Storage answered ${r.status}`);
    return await r.json();
  } catch (e) {
    throw e instanceof StoreError ? e : new StoreError('Storage did not answer');
  } finally { clearTimeout(t); }
}

/* ---- memory version of the few commands used, for tests ---- */
const mem = new Map(); // key -> { v, exp }
function memRun([cmd, key, ...a]) {
  const live = (k) => { const e = mem.get(k); if (e && e.exp && e.exp <= Date.now()) { mem.delete(k); return undefined; } return e; };
  const e = live(key);
  switch (cmd) {
    case 'GET': return e ? e.v : null;
    case 'GETDEL': mem.delete(key); return e ? e.v : null;
    case 'SET': {
      const o = a.slice(1).map(String);
      if (o.includes('NX') && e) return null;
      const i = o.indexOf('EX');
      mem.set(key, { v: String(a[0]), exp: i >= 0 ? Date.now() + Number(o[i + 1]) * 1000 : 0 });
      return 'OK';
    }
    case 'EXISTS': return e ? 1 : 0;
    case 'DEL': return mem.delete(key) ? 1 : 0;
    case 'INCR': { const n = Number(e?.v || 0) + 1; mem.set(key, { v: String(n), exp: e?.exp || 0 }); return n; }
    case 'HINCRBY': { const h = e?.v || {}; h[a[0]] = String(BigInt(h[a[0]] || 0) + BigInt(a[1])); mem.set(key, { v: h, exp: 0 }); return h[a[0]]; }
    case 'EXPIRE': if (!e || (a[1] === 'NX' && e.exp)) return 0; e.exp = Date.now() + Number(a[0]) * 1000; return 1;
    case 'HSET': { const h = e?.v || {}; for (let i = 0; i < a.length; i += 2) h[a[i]] = String(a[i + 1]); mem.set(key, { v: h, exp: 0 }); return 1; }
    case 'HGET': return e?.v?.[a[0]] ?? null;
    case 'HDEL': if (e) delete e.v[a[0]]; return 1;
    case 'HGETALL': return e ? Object.entries(e.v).flat() : [];
    case 'LPUSH': { const l = e?.v || []; l.unshift(String(a[0])); mem.set(key, { v: l, exp: 0 }); return l.length; }
    case 'LTRIM': if (e) e.v = e.v.slice(Number(a[0]), Number(a[1]) + 1); return 'OK';
    case 'LRANGE': return (e?.v || []).slice(Number(a[0]), Number(a[1]) + 1);
    default: throw new Error('memory store: ' + cmd);
  }
}

const pre = (c) => [c[0], PREFIX + c[1], ...c.slice(2)];
async function run(...cmd) {
  if (MEMORY) return memRun(pre(cmd));
  const j = await rest('', pre(cmd));
  if (j.error) throw new StoreError('Storage refused the request');
  return j.result;
}
// All or nothing: a change and its activity record are saved together.
async function tx(cmds) {
  if (MEMORY) return cmds.map((c) => memRun(pre(c)));
  const j = await rest('/multi-exec', cmds.map(pre));
  if (!Array.isArray(j) || j.some((x) => x.error)) throw new StoreError('Storage refused the request');
  return j.map((x) => x.result);
}
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch (_) { return null; } };
const getObj = async (k) => parse(await run('GET', k));
async function hashAll(k) {
  const r = await run('HGETALL', k);
  const out = {};
  if (Array.isArray(r)) for (let i = 0; i < r.length; i += 2) out[r[i]] = parse(r[i + 1]);
  else if (r) for (const [f, v] of Object.entries(r)) out[f] = parse(v);
  return out;
}
const list = async (k, n = 100, from = 0) => (await run('LRANGE', k, from, from + n - 1) || []).map(parse).filter(Boolean);

// Counts hits in a time window. Returns true while under the limit.
async function underLimit(key, max, seconds) {
  const [n] = await tx([['INCR', 'rl:' + key], ['EXPIRE', 'rl:' + key, seconds, 'NX']]);
  return Number(n) <= max;
}
// Runs fn while holding a short lock, so two people can't change one record at once.
async function withLock(name, fn) {
  const k = 'lock:' + name, mine = randomUUID(), got = await run('SET', k, mine, 'NX', 'EX', 35); // longer than any request can run, so it can't end while still in use
  if (!got) return null;
  try { return await fn(); } finally { try { if ((await run('GET', k)) === mine) await run('DEL', k); } catch (_) {} } // never removes someone else's lock
}

module.exports = { ready, run, tx, getObj, hashAll, list, underLimit, withLock, StoreError, _mem: mem };
