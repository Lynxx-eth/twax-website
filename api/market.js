// GET /api/market → live TWAX market data, read from the official Xeris mainnet node.
// Every figure is computed from on-chain records; anything that can't be read is null, never guessed.
const { ENV, getJSON, send, list, unwrap, num, pick } = require('./_lib/xeris');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET' });
  const [tokensJ, poolJ, quoteJ, padsJ] = await Promise.all([
    getJSON('/tokens'),
    getJSON(`/contract/${encodeURIComponent(ENV.xrsPool)}`),
    getJSON(`/launchpad/${encodeURIComponent(ENV.launchpadId)}/quote?xrs_amount=1000000000`),
    getJSON('/launchpads'),
  ]);
  const tokens = list(tokensJ);
  const twax = tokens.find((t) => t.token_id === ENV.tokenId);
  if (!twax) return send(res, 502, { ok: false, error: 'Could not read TWAX from the Xeris node' });
  // guard against a look-alike: the real TWAX must match id, symbol and name
  if (twax.symbol !== 'TWAX' || !/^Together We Are/i.test(twax.name || '')) return send(res, 502, { ok: false, error: 'Token record did not match TWAX' });

  const dec = Number(twax.decimals ?? 9);
  const supply = num(twax.current_supply) / 10 ** dec;
  const maxSupply = num(twax.max_supply) / 10 ** dec;

  // XRS in USD from the official XRS/xUSDC pool reserves
  let xrsUsd = null;
  const pool = unwrap(poolJ);
  const st = pool?.state?.Swap || pool?.state || pool;
  if (st) {
    const usdc = tokens.find((t) => t.token_id === 'xeris_usdc');
    const usdcDec = Number(usdc?.decimals ?? 6);
    const aIsXrs = (st.token_a || st.token_a_id) === 'xrs_native';
    const ra = pick(st, ['reserve_a']), rb = pick(st, ['reserve_b']);
    const xrsRaw = aIsXrs ? ra : rb, usdRaw = aIsXrs ? rb : ra;
    if (xrsRaw > 0 && usdRaw > 0) xrsUsd = (usdRaw / 10 ** usdcDec) / (xrsRaw / 1e9);
  }

  // TWAX price in XRS: launchpad quote first, then the launchpad's reserves
  let priceXrs = null, priceSource = null;
  const q = unwrap(quoteJ);
  const out = pick(q, ['tokens_out', 'token_amount', 'token_out', 'amount_out', 'output_amount', 'tokens', 'expected_tokens']);
  if (out > 0) { priceXrs = 1 / (out / 10 ** dec); priceSource = 'launchpad quote for 1 XRS (fees included)'; }
  if (!priceXrs) {
    const pad = list(padsJ).find((p) => [p.token_id, p.mint, p.token, p.id, p.contract_id].includes(ENV.tokenId) || [p.id, p.contract_id].includes(ENV.launchpadId));
    if (pad) {
      const s = pad.state?.Launchpad || pad.state || pad;
      const x = pick(s, ['virtual_xrs_reserve', 'xrs_reserve', 'reserve_xrs', 'virtual_sol_reserves', 'xrs_reserves']);
      const t = pick(s, ['virtual_token_reserve', 'token_reserve', 'reserve_token', 'virtual_token_reserves', 'token_reserves']);
      if (x > 0 && t > 0) { priceXrs = (x / 1e9) / (t / 10 ** dec); priceSource = 'launchpad curve reserves'; }
    }
  }
  // sanity: refuse absurd values rather than show them
  if (!(priceXrs > 0 && priceXrs < 1e9)) priceXrs = null;
  const priceUsd = priceXrs && xrsUsd ? priceXrs * xrsUsd : null;

  send(res, 200, {
    ok: true,
    at: new Date().toISOString(),
    token: { id: twax.token_id, name: twax.name, symbol: twax.symbol, decimals: dec, supply, maxSupply, mintPolicy: twax.mint_policy || null },
    xrsUsd,
    priceXrs,
    priceUsd,
    marketCapUsd: priceUsd ? priceUsd * supply : null,
    fdvUsd: priceUsd ? priceUsd * maxSupply : null,
    priceSource,
    node: ENV.rpc,
  }, 'public, s-maxage=20, stale-while-revalidate=40');
};
