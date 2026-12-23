// A stand-in for the Xeris servers, for local testing only. Its answers are copied from the real ones.
// Run:  node tools/fake-node.mjs            (port 8799)
// Then: TWAX_ALLOW_LOCAL_NODE=1 XERIS_MAINNET_RPC=http://127.0.0.1:8799 XERIS_EXPLORER_API=http://127.0.0.1:8799 npm run dev
// FAKE_MODE: ok (default), stalled (no new blocks) or down (nothing answers)
import http from 'node:http';
import { routes, answer } from './fixtures.mjs';
const PORT = Number(process.env.PORT || 8799), MODE = process.env.FAKE_MODE || 'ok';
http.createServer((req, res) => {
  const b = MODE === 'down' ? null : answer(req.url, routes({ blockAge: MODE === 'stalled' ? 200 : 3 }));
  res.writeHead(b ? 200 : 404, { 'Content-Type': 'application/json' });
  res.end(b || '{"error":"Not found"}');
}).listen(PORT, () => console.log('fake Xeris servers on', PORT));
