// /api/xeris/{rpc|explorer}/... → forwards safe read requests to the Xeris node.
// Why: the node speaks plain http, and browsers block http calls from an https site.
// Only an allow-list of read paths and JSON-RPC methods passes through.
const { ENV, fetchJSON, send } = require('./_lib/xeris');

const GET_PATHS = [/^\/contract\/[\w-]{1,80}$/, /^\/contract\/[\w-]{1,80}\/quote$/, /^\/token\/balance\/[1-9A-HJ-NP-Za-km-z]{32,44}\/[\w-]{1,80}$/, /^\/token\/accounts\/[1-9A-HJ-NP-Za-km-z]{32,44}$/, /^\/tokens$/, /^\/v2\/tx\/[1-9A-HJ-NP-Za-km-z]{32,100}$/, /^\/v2\/account\/[1-9A-HJ-NP-Za-km-z]{32,44}$/, /^\/v2\/stats$/];
const RPC_METHODS = new Set(['getLatestBlockhash', 'getBalance', 'getSignatureStatuses', 'getSlot', 'getBlockHeight', 'getTransaction']);

module.exports = async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const target = u.searchParams.get('target');
  const path = '/' + (u.searchParams.get('path') || '').replace(/^\/+/, '');
  const base = target === 'rpc' ? ENV.rpc : target === 'explorer' ? ENV.explorer : null;
  if (base === null) return send(res, 400, { error: 'Unknown target. Use /api/xeris/rpc or /api/xeris/explorer' });
  if (!base) return send(res, 503, { error: 'Xeris node address is not configured' });

  if (req.method === 'GET') {
    if (!GET_PATHS.some((r) => r.test(path))) return send(res, 403, { error: 'Path not allowed' });
    const qs = new URLSearchParams(u.searchParams); qs.delete('target'); qs.delete('path');
    const r = await fetchJSON(`${base}${path}${[...qs].length ? '?' + qs : ''}`).catch(() => null);
    return r ? send(res, r.status, r.body, 'public, s-maxage=3') : send(res, 504, { error: 'The Xeris node did not answer' });
  }
  if (req.method === 'POST') {
    const body = typeof req.body === 'object' && req.body ? req.body : await readJSON(req);
    if (!body || !RPC_METHODS.has(body.method)) return send(res, 403, { error: 'RPC method not allowed' });
    const r = await fetchJSON(base + (path === '/' ? '' : path), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: body.id ?? 1, method: body.method, params: Array.isArray(body.params) ? body.params : [] }) }).catch(() => null);
    return r ? send(res, r.status, r.body) : send(res, 504, { error: 'The Xeris node did not answer' });
  }
  return send(res, 405, { error: 'Use GET or POST' });
};

function readJSON(req) {
  return new Promise((resolve) => {
    let d = ''; req.on('data', (c) => { d += c; if (d.length > 10000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d)); } catch (_) { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}
