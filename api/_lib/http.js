// Shared by the dashboard and the creators API: refusing politely, reading requests safely.
class Refuse extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra; } }
const need = (ok, code, msg) => { if (!ok) throw new Refuse(code, msg); };
async function body(req, max = 16384) {
  need(/^application\/json\b/i.test(req.headers['content-type'] || ''), 415, 'Send JSON.');
  need(Number(req.headers['content-length'] || 0) <= max, 413, 'That request is too large.');
  let b;
  try {
    b = req.body; // Vercel has already read it; reading throws if the JSON is broken
    if (b === undefined) {
      let s = '';
      for await (const ch of req) { s += ch; if (s.length > max) throw new Refuse(413, 'That request is too large.'); }
      b = JSON.parse(s || '{}');
    } else if (JSON.stringify(b).length > max * 2) throw new Refuse(413, 'That request is too large.');
  } catch (e) { throw e instanceof Refuse ? e : new Refuse(400, 'That request could not be read.'); }
  need(b && typeof b === 'object' && !Array.isArray(b), 400, 'That request could not be read.');
  return b;
}
// Blocks requests started by other websites: a header other sites can't send, plus a same-site Origin.
function sameSite(req, header, msg) {
  need(req.headers[header] === '1', 403, msg);
  let host = ''; try { host = new URL(req.headers.origin).host; } catch (_) {}
  need(host && host === req.headers.host, 403, msg);
}
const ipOf = (req) => String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || 'unknown').trim().slice(0, 64);
// A first, very cheap limit kept in memory, so a flood of strangers is turned away before it can use
// up the storage plan. The real limits, shared by every server, are in the storage.
function calmer(max) {
  const hits = new Map();
  return (ip) => {
    const now = Date.now(), h = hits.get(ip);
    if (h && now - h.at < 60000) { h.n++; need(h.n <= max, 429, 'Too many requests. Wait a minute.'); return; }
    if (hits.size > 5000) hits.clear();
    hits.set(ip, { at: now, n: 1 });
  };
}
module.exports = { Refuse, need, body, sameSite, ipOf, calmer };
