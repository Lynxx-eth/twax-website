// Server helpers for reading the official Xeris mainnet node (read-only).
const DEFAULT_RPC = 'https://mainnetrpc.xerisweb.com';
// only an https address on xerisweb.com is accepted, so a bad setting can't point the site at a fake node
function rpcFromEnv(v) {
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' && (u.hostname === 'xerisweb.com' || u.hostname.endsWith('.xerisweb.com'))) return u.origin;
    // a local test node, only when explicitly allowed (never set TWAX_ALLOW_LOCAL_NODE on Vercel)
    if (process.env.TWAX_ALLOW_LOCAL_NODE === '1' && ['localhost', '127.0.0.1'].includes(u.hostname)) return u.origin;
  } catch (_) {}
  if (v) console.warn('XERIS_MAINNET_RPC ignored: it must be an https address on xerisweb.com');
  return DEFAULT_RPC;
}
const ID = /^[a-z0-9_-]{3,64}$/i;
const safeId = (v, d) => (v && ID.test(v) ? v : d);
const ENV = {
  rpc: process.env.XERIS_MAINNET_RPC ? rpcFromEnv(process.env.XERIS_MAINNET_RPC) : DEFAULT_RPC,
  tokenId: safeId(process.env.TWAX_TOKEN_ID, 'lp_twax-0mjttf5aik'),
  launchpadId: safeId(process.env.TWAX_LAUNCHPAD_ID, 'twax-0mjttf5aik'),
  xrsPool: safeId(process.env.XRS_USD_POOL, 'xrs-xusdc-mainnet-v1'),
};

async function getJSON(path, ms = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(ENV.rpc + path, { signal: ctl.signal, redirect: 'error', headers: { accept: 'application/json' } });
    if (!r.ok) return null;
    const text = await r.text();
    if (text.length > 4e6) return null; // far bigger than any real answer: refuse it
    return JSON.parse(text);
  } catch (_) { return null; } finally { clearTimeout(t); }
}

function send(res, code, obj, cache = 'no-store') {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(obj));
}

// pull an array out of whatever envelope the node wraps it in
const list = (j) => (Array.isArray(j) ? j : ['tokens', 'launchpads', 'contracts', 'data', 'result', 'items'].map((k) => j?.[k]).find(Array.isArray) || []);
const unwrap = (j) => j?.contract || j?.data || j?.result || j;
const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
// first finite number among several possible field names
function pick(o, names) { for (const n of names) { const v = num(o?.[n]); if (Number.isFinite(v)) return v; } return NaN; }

// first positive number anywhere in a nested object whose key matches a pattern
function findNum(o, re, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 4) return NaN;
  for (const [k, v] of Object.entries(o)) {
    if (re.test(k)) { const n = num(v); if (n > 0) return n; }
  }
  for (const v of Object.values(o)) { const n = findNum(v, re, depth + 1); if (n > 0) return n; }
  return NaN;
}

// for /api/market?probe=1: did a node route answer, and with what shape?
async function probe(path) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(ENV.rpc + path, { signal: ctl.signal, redirect: 'error', headers: { accept: 'application/json' } });
    const text = (await r.text()).slice(0, 200000);
    let sample = text.slice(0, 400);
    try {
      const j = JSON.parse(text);
      const items = list(j);
      const hit = items.find((x) => JSON.stringify(x).includes(ENV.launchpadId));
      sample = JSON.stringify(hit || (items.length ? { count: items.length, first: items[0] } : j)).slice(0, 1500);
    } catch (_) {}
    return { path, status: r.status, sample };
  } catch (e) { return { path, status: 0, error: e.name }; } finally { clearTimeout(t); }
}

module.exports = { ENV, getJSON, probe, send, list, unwrap, num, pick, findNum };
