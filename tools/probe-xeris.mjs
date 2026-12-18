// Checks which Xeris mainnet node routes answer for TWAX, and what /api/market would show.
// Run on any computer with Node 18+:   node tools/probe-xeris.mjs
// Read-only: it only sends GET requests to the official node.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { probe, ENV } = require('../api/_lib/xeris.js');
const market = require('../api/market.js');

const paths = ['/health', '/tokens', `/contract/${ENV.xrsPool}`,
  `/launchpad/${ENV.launchpadId}/quote?xrs_amount=1000000000`, `/contract/${ENV.launchpadId}`,
  `/contract/${ENV.launchpadId}/quote?xrs_amount=1000000000`, `/launchpad/${ENV.tokenId}/quote?xrs_amount=1000000000`,
  `/contract/${ENV.tokenId}`, '/launchpads', '/contracts'];
console.log('Node:', ENV.rpc, '\n');
for (const r of await Promise.all(paths.map(probe))) console.log(String(r.status).padEnd(4), r.path, '\n     ', (r.sample || r.error || '').slice(0, 300), '\n');

// run the real function once and print what the site would show
const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
await market({ method: 'GET', url: '/api/market' }, res);
console.log('What /api/market returns:\n', JSON.stringify(JSON.parse(res.body), null, 2));
