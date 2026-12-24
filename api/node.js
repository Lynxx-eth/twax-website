// Receives the health report from our own Xeris node server. POST /api/node with its report key.
// The key is made on the dashboard, shown once, and only its fingerprint is stored.
const store = require('./_lib/store');
const auth = require('./_lib/auth');
const node = require('./_lib/node');
const end = (res, code, msg) => { res.statusCode = code; res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(msg + '\n'); };

module.exports = async (req, res) => {
  if (req.method !== 'POST') return end(res, 405, 'Use POST.');
  try {
    if (!store.ready()) return end(res, 503, 'Not set up yet.');
    const ip = String(req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown').slice(0, 64);
    if (!(await store.underLimit('node:' + ip, 20, 60))) return end(res, 429, 'Too many reports. Once every 2 minutes is enough.');
    const key = /^Bearer ([\w-]{32,64})$/.exec(req.headers.authorization || '')?.[1];
    const saved = await store.run('GET', 'nodekey');
    if (!key || !saved || !auth.same(auth.sha(key), saved)) return end(res, 401, 'That report key is wrong or was replaced.');
    if (Number(req.headers['content-length'] || 0) > 2048) return end(res, 413, 'Too large.');
    let b = null;
    try {
      b = req.body;
      if (b === undefined) { let s = ''; for await (const ch of req) { s += ch; if (s.length > 2048) return end(res, 413, 'Too large.'); } b = s; }
      if (typeof b === 'string') b = JSON.parse(b);
    } catch (_) { return end(res, 400, 'That report could not be read.'); }
    const r = node.clean(b, await store.getObj('node'));
    if (!r) return end(res, 400, 'That report could not be read.');
    await store.run('SET', 'node', JSON.stringify(r));
    return end(res, 200, 'Saved.');
  } catch (e) {
    console.error(JSON.stringify({ ops: 'node.failed', kind: e.name }));
    return end(res, 503, 'Could not save the report.');
  }
};
