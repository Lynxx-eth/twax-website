// GET /api/market → live TWAX market data, read from the official Xeris mainnet node.
// Every figure is computed from on-chain records; anything that can't be read is null, never guessed.
//
// GET /api/market?probe=1 → shows which Xeris node routes answered (status only, no data
// beyond what the node publishes). Use it once after deploying to confirm the price source.
const { ENV, getJSON, getTokens, probe, send, list, unwrap, num, pick, findNum } = require('./_lib/xeris');

// Price routes, best first. The launchpad sale is finished, so the DEX pool is the real market;
// the launchpad routes stay as fallbacks, in the order the official xeris-sdk uses them.
// TWAX's launchpad coin is twax-0mjttf5aik (launchpad.xerisweb.com/coin/twax-0mjttf5aik).
const ONE_XRS = 1_000_000_000; // lamports
function priceRoutes() {
  const ids = [...new Set([ENV.launchpadId, ENV.tokenId])];
  return [
    { kind: 'state', path: `/contract/${encodeURIComponent(ENV.twaxPool)}` },
    ...ids.map((id) => ({ kind: 'quote', path: `/launchpad/${encodeURIComponent(id)}/quote?xrs_amount=${ONE_XRS}` })),
    ...ids.map((id) => ({ kind: 'quote', path: `/contract/${encodeURIComponent(id)}/quote?xrs_amount=${ONE_XRS}` })),
    ...ids.map((id) => ({ kind: 'state', path: `/contract/${encodeURIComponent(id)}` })),
    { kind: 'list', path: '/launchpads' },
    { kind: 'list', path: '/contracts' },
  ];
}

// does this launchpad or pool record belong to TWAX?
function isTwax(o) {
  if (!o || typeof o !== 'object') return false;
  const s = JSON.stringify(o);
  return s.includes(`"${ENV.tokenId}"`) || s.includes(`"${ENV.launchpadId}"`);
}

// TWAX received for 1 XRS, from a quote answer
function fromQuote(q, dec) {
  const out = pick(q, ['tokens_out', 'token_amount', 'token_out', 'amount_out', 'output_amount', 'tokens', 'expected_tokens', 'out_amount', 'estimated_tokens'])
    || findNum(q, /^(tokens?_?out|amount_?out|out(put)?_?amount|expected_?tokens?|estimated_?tokens?)$/i);
  return out > 0 ? 1 / (out / 10 ** dec) : null;
}

// XRS per TWAX from a launchpad curve or pool state (constant-product reserves)
function fromState(st, dec) {
  const s = st?.state?.Launchpad || st?.state?.Swap || st?.state || st;
  if (!s || typeof s !== 'object') return null;
  if (s.finalized === true || s.is_active === false || st?.is_active === false) return null; // a closed sale keeps its last price forever
  // a swap pool: reserves are a/b, with token ids saying which side is which
  const ta = s.token_a || s.token_a_id, tb = s.token_b || s.token_b_id;
  if (ta && tb) {
    const ra = pick(s, ['reserve_a']), rb = pick(s, ['reserve_b']);
    if (ta === 'xrs_native' && tb === ENV.tokenId && ra > 0 && rb > 0) return (ra / 1e9) / (rb / 10 ** dec);
    if (tb === 'xrs_native' && ta === ENV.tokenId && ra > 0 && rb > 0) return (rb / 1e9) / (ra / 10 ** dec);
    return null;
  }
  // a launchpad curve: find its XRS and token reserves by name
  const x = pick(s, ['virtual_xrs_reserve', 'virtual_xrs_reserves', 'xrs_reserve', 'xrs_reserves', 'reserve_xrs'])
    || findNum(s, /^(virtual_)?xrs_?reserves?$|^reserve_?xrs$/i);
  const t = pick(s, ['virtual_token_reserve', 'virtual_token_reserves', 'token_reserve', 'token_reserves', 'reserve_token'])
    || findNum(s, /^(virtual_)?token_?reserves?$|^reserve_?token$/i);
  return x > 0 && t > 0 ? (x / 1e9) / (t / 10 ** dec) : null;
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET' });
  const url = new URL(req.url, 'http://x');

  if (url.searchParams.get('probe') === '1') {
    const paths = ['/health', '/tokens', `/contract/${ENV.xrsPool}`, ...priceRoutes().map((r) => r.path)];
    const results = await Promise.all(paths.map(probe));
    return send(res, 200, { node: ENV.rpc, at: new Date().toISOString(), results }, 'public, s-maxage=60');
  }

  // everything is fetched at once, so a slow or failing route can't push past the time limit
  const routes = priceRoutes();
  const [tokens, poolJ, ...routeJ] = await Promise.all([
    getTokens([ENV.tokenId, 'xeris_usdc']), getJSON(`/contract/${encodeURIComponent(ENV.xrsPool)}`),
    ...routes.map((r) => getJSON(r.path, 6000)),
  ]);
  const twax = tokens.get(ENV.tokenId);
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
    const usdc = tokens.get('xeris_usdc');
    const usdcDec = Number(usdc?.decimals ?? 6);
    const aIsXrs = (st.token_a || st.token_a_id) === 'xrs_native';
    const ra = pick(st, ['reserve_a']), rb = pick(st, ['reserve_b']);
    const xrsRaw = aIsXrs ? ra : rb, usdRaw = aIsXrs ? rb : ra;
    if (xrsRaw > 0 && usdRaw > 0) xrsUsd = (usdRaw / 10 ** usdcDec) / (xrsRaw / 1e9);
  }

  // TWAX price in XRS: try each route until one gives a sane answer
  let priceXrs = null, priceSource = null;
  for (const [i, r] of routes.entries()) {
    const j = routeJ[i];
    if (!j) continue;
    let p = null;
    if (r.kind === 'quote') p = fromQuote(unwrap(j), dec);
    else if (r.kind === 'state') p = isTwax(j) ? fromState(unwrap(j), dec) : null;
    else for (const item of list(j)) { if (isTwax(item)) { p = fromState(item, dec); if (p) break; } }
    if (p > 0 && p < 1e9) { priceXrs = p; priceSource = r.path.split('?')[0]; break; }
  }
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
