// Server helpers for reading the official Xeris mainnet node (read-only).
const ENV = {
  rpc: (process.env.XERIS_MAINNET_RPC || 'https://mainnetrpc.xerisweb.com').replace(/\/$/, ''),
  tokenId: process.env.TWAX_TOKEN_ID || 'lp_twax-0mjttf5aik',
  launchpadId: process.env.TWAX_LAUNCHPAD_ID || 'twax-0mjttf5aik',
  xrsPool: process.env.XRS_USD_POOL || 'xrs-xusdc-mainnet-v1',
};

async function getJSON(path, ms = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(ENV.rpc + path, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) { return null; } finally { clearTimeout(t); }
}

function send(res, code, obj, cache = 'no-store') {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(JSON.stringify(obj));
}

// pull an array out of whatever envelope the node wraps it in
const list = (j) => (Array.isArray(j) ? j : Array.isArray(j?.tokens) ? j.tokens : Array.isArray(j?.launchpads) ? j.launchpads : Array.isArray(j?.data) ? j.data : Array.isArray(j?.result) ? j.result : []);
const unwrap = (j) => j?.contract || j?.data || j?.result || j;
const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
// first finite number among several possible field names
function pick(o, names) { for (const n of names) { const v = num(o?.[n]); if (Number.isFinite(v)) return v; } return NaN; }

module.exports = { ENV, getJSON, send, list, unwrap, num, pick };
