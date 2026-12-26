// Local preview that behaves like Vercel: clean URLs, the 404 page and the /api functions.
// Run: npm run dev   → http://localhost:3000
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = new URL('../site/', import.meta.url).pathname;
const PORT = Number(process.env.PORT || 3000);
if (existsSync('.env')) for (const l of readFileSync('.env', 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2]; }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.mp4': 'video/mp4' };
const file = (p) => existsSync(p) && statSync(p).isFile();
const HEADERS = JSON.parse(readFileSync('vercel.json', 'utf8')).headers.find((h) => h.source === '/(.*)').headers
  .filter((h) => h.key !== "Strict-Transport-Security")
  .map((h) => (h.key === 'Content-Security-Policy' ? { ...h, value: h.value.replace('; upgrade-insecure-requests', '') } : h));

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  let p = decodeURIComponent(u.pathname);
  // the same security headers Vercel sends, so the CSP is tested locally too
  for (const h of HEADERS) res.setHeader(h.key, h.value);
  if (globalThis.twaxLab && p.startsWith('/__lab/')) return globalThis.twaxLab.handle(p, u, req, res); // only in tools/lab.mjs
  // functions
  if (p.startsWith('/api/')) {
    const f = join(process.cwd(), p + '.js');
    if (!file(f)) { res.statusCode = 404; return res.end('{"error":"No such function"}'); }
    delete require.cache[require.resolve(f)];
    try { return await require(f)(req, res); } catch (e) { console.error(e); res.statusCode = 500; return res.end('{"error":"Function crashed"}'); }
  }
  if (p.endsWith('.html') && p !== '/404.html') { res.writeHead(308, { Location: p === '/index.html' ? '/' : p.slice(0, -5) }); return res.end(); }
  let f = normalize(join(ROOT, p === '/' ? 'index.html' : p));
  if (!f.startsWith(ROOT) || p.includes('\0')) { res.statusCode = 400; return res.end(); }
  if (!file(f) && file(f + '.html')) f += '.html';
  if (!file(f)) { res.writeHead(404, { 'Content-Type': TYPES['.html'] }); return res.end(readFileSync(join(ROOT, '404.html'))); }
  res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' });
  if (globalThis.twaxLab && f.endsWith('.html')) return res.end(readFileSync(f, 'utf8').replace('<head>', '<head><script src="/__lab/wallet.js"></script>'));
  res.end(readFileSync(f));
}).listen(PORT, globalThis.twaxLab ? '127.0.0.1' : undefined, () => console.log(`TWAX dev server: http://localhost:${PORT}`));
