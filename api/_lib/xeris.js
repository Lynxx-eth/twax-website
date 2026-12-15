// Shared server helpers for the Xeris chain. Settings come from Vercel environment variables.
const ENV = {
  network: process.env.XERIS_NETWORK || 'testnet',
  rpc: (process.env.XERIS_RPC_URL || '').replace(/\/$/, ''),           // e.g. http://138.197.116.81:56001 (testnet)
  explorer: (process.env.XERIS_EXPLORER_URL || '').replace(/\/$/, ''), // e.g. http://138.197.116.81:50008 (testnet)
  sale: process.env.SALE_CONTRACT_ID || '',
  opensAt: process.env.SALE_OPENS_AT || null,
  cap: Number(process.env.SALE_CAP_PER_WALLET || 210000),
};

async function fetchJSON(url, init = {}, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    const text = await r.text();
    let body; try { body = JSON.parse(text); } catch (_) { body = { raw: text }; }
    return { ok: r.ok, status: r.status, body };
  } finally { clearTimeout(t); }
}

// Base58 Xeris/Solana-style address
const isAddress = (a) => typeof a === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);

/**
 * Map the sale contract's on-chain state to what the page needs.
 * UPDATE the field names here once the TWAX sale contract is written.
 */
function fromContractState(state = {}) {
  const s = state.Sale || state.state || state;
  return {
    status: s.status || (s.paused ? 'paused' : s.open ? 'live' : 'not-open'),
    opensAt: s.opens_at || ENV.opensAt,
    priceXrsPerTwax: s.price_xrs_per_twax ?? null,
    sold: s.sold ?? null,
    allocation: s.allocation ?? 8400000,
  };
}
function purchasedBy(state = {}, address) {
  const s = state.Sale || state.state || state;
  const book = s.purchases || s.cap_registry || {};
  return Number(book[address] || 0);
}

function send(res, code, obj, cache = 'no-store') {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(JSON.stringify(obj));
}

module.exports = { ENV, fetchJSON, isAddress, fromContractState, purchasedBy, send };
