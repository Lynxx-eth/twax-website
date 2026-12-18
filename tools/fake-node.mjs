// A stand-in for the Xeris mainnet node, for local testing only.
// Run:  node tools/fake-node.mjs            (port 8799)
// Then: TWAX_ALLOW_LOCAL_NODE=1 XERIS_MAINNET_RPC=http://127.0.0.1:8799 npm run dev
// Shapes copy the real node's /tokens and pool answers; the TWAX quote is made up.
import http from 'node:http';
const PORT = Number(process.env.PORT || 8799);
const tokens = [
  { token_id: 'xrs_native', symbol: 'XRS', decimals: 9 },
  { token_id: 'xeris_usdc', symbol: 'xUSDC', decimals: 6 },
  { token_id: 'lp_twax-0mjttf5aik', name: 'Together We Are ※eris', symbol: 'TWAX', decimals: 9, max_supply: '1000000000000000000', current_supply: '504597116209725438', mint_authority: '__launchpad_managed__', mint_policy: 'LaunchpadManaged' },
  { token_id: 'lp_twax-15xqcbru2s', name: 'TWAX', symbol: 'TWAX', decimals: 9, max_supply: '1000000000000000000', current_supply: '1000000000000' },
];
const routes = {
  '/tokens': () => ({ tokens }),
  '/contract/xrs-xusdc-mainnet-v1': () => ({ contract: { state: { Swap: { token_a: 'xrs_native', token_b: 'xeris_usdc', reserve_a: '6091817825539254', reserve_b: '89233610446', fee_bps: 30 } } } }),
  '/launchpad/twax-0mjttf5aik/quote': () => ({ tokens_out: String(2500 * 1e9) }), // 1 XRS buys 2,500 TWAX
};
http.createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const r = routes[path];
  res.writeHead(r ? 200 : 404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(r ? r() : { error: 'Not found', success: false }));
}).listen(PORT, () => console.log('fake Xeris node on', PORT));
