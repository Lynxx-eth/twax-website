// Read-only monitoring of Xeris mainnet, plus TWAX's own validator status.
// Every value carries where it came from. Anything that can't be read is null, never guessed.
const { ENV, guardHost } = require('./xeris');
const EXPLORER = guardHost(process.env.XERIS_EXPLORER_API, 'https://explorer-api.xerisweb.com', 'XERIS_EXPLORER_API');
const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const addr = (v) => (v && ADDR.test(v.trim()) ? v.trim() : null);
const VALIDATOR = addr(process.env.TWAX_VALIDATOR_ADDRESS);
const TREASURY = addr(process.env.TWAX_TREASURY_ADDRESS);
const ROSTER_SIZE = 3; // Xeris mainnet runs three fixed producers during its federated beta

// Big integers are kept as text so no digits are lost.
const exact = (t) => JSON.parse(t.replace(/([:[,]\s*)(\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));
async function read(base, path, ms = 6000) {
  const ctl = new AbortController(), t0 = Date.now();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(base + path, { signal: ctl.signal, redirect: 'error', headers: { accept: 'application/json' } });
    const text = await r.text();
    if (!r.ok || text.length > 4e6) return { ok: false, ms: Date.now() - t0 };
    return { ok: true, ms: Date.now() - t0, j: exact(text) };
  } catch (_) { return { ok: false, ms: Date.now() - t0 }; } finally { clearTimeout(t); }
}
// One reading is shared for a few seconds, so many open dashboards don't hammer the public node.
const cache = new Map();
function shared(name, ms, fn) {
  const h = cache.get(name);
  if (h && Date.now() - h.at < ms) return h.p;
  const p = fn(); cache.set(name, { at: Date.now(), p });
  p.catch(() => cache.delete(name));
  return p;
}
const big = (v) => { try { return v == null || v === '' ? null : BigInt(v); } catch (_) { return null; } };
const xrs = (v) => (big(v) === null ? null : Number(big(v)) / 1e9);

const readPool = () => shared('pool', 5000, async () => {
  const [p, u] = await Promise.all([read(ENV.rpc, `/contract/${ENV.twaxPool}`), read(ENV.rpc, `/contract/${ENV.xrsPool}`)]);
  const c = p.j?.contract, s = c?.state?.Swap;
  const aT = s?.token_a === ENV.tokenId && s?.token_b === 'xrs_native', bT = s?.token_b === ENV.tokenId && s?.token_a === 'xrs_native';
  const rt = big(aT ? s.reserve_a : bT ? s.reserve_b : null), rx = big(aT ? s.reserve_b : bT ? s.reserve_a : null);
  const x = u.j?.contract?.state?.Swap;
  const xOk = x?.token_a === 'xrs_native' && x?.token_b === 'xeris_usdc' && Number(x.reserve_a) > 0;
  const xrsUsd = xOk ? (Number(x.reserve_b) / 1e6) / (Number(x.reserve_a) / 1e9) : null;
  const ok = !!(p.ok && c.contract_id === ENV.twaxPool && c.is_active === true && rt > 0n && rx > 0n && Number.isInteger(s.fee_bps) && s.fee_bps >= 0 && s.fee_bps < 1000);
  return { ok, at: Date.now(), id: ENV.twaxPool, tokenId: ENV.tokenId, active: c?.is_active ?? null, rx: ok ? rx : null, rt: ok ? rt : null, feeBps: ok ? s.fee_bps : null, priceXrs: ok ? Number(rx) / Number(rt) : null, xrsUsd };
});
async function officialQuote(amount) {
  const r = await read(ENV.rpc, `/contract/${ENV.twaxPool}/quote?input_token=xrs_native&amount=${amount}`, 5000);
  const q = r.j?.quote;
  return q && q.output_token === ENV.tokenId && q.input_token === 'xrs_native' && big(q.input_amount) === amount ? { out: big(q.output_amount) } : null;
}
const readPrices = () => shared('prices', 60000, async () => {
  const [r, pool] = await Promise.all([read(ENV.rpc, `/price-history?pool_id=${ENV.twaxPool}&limit=240`), readPool()]);
  const pts = (r.j?.history || []).filter((h) => h.token_a === ENV.tokenId && Number(h.price) > 0 && h.timestamp_ms).map((h) => [Number(h.timestamp_ms), Number(h.price) * 1000]);
  // The node reports this series 1,000 times too small. Only use it if, once scaled, it lands on the live pool price.
  const last = pts[pts.length - 1];
  if (!pool.ok || !last || Math.abs(last[1] / pool.priceXrs - 1) > 0.25) return [];
  return pts;
});

const readChain = () => shared('chain', 5000, async () => {
  const [health, stats, blocks, vals] = await Promise.all([read(ENV.rpc, '/health'), read(EXPLORER, '/v2/stats'), read(EXPLORER, '/v2/blocks?page=1&page_size=100'), read(EXPLORER, '/v2/validators')]);
  const now = Date.now();
  const bl = (Array.isArray(blocks.j?.data) ? blocks.j.data : []).filter((b) => Number(b.slot) >= 0 && Number(b.poh_timestamp) > 0).map((b) => ({ slot: Number(b.slot), at: Number(b.poh_timestamp), by: String(b.proposer), tx: Number(b.tx_count) || 0 }));
  const roster = Array.isArray(vals.j?.data) ? vals.j.data.map((v) => ({ address: String(v.address), stakeXrs: xrs(v.stake), stakePct: Number(v.stake_percentage), blocks: Number(v.blocks_proposed), recent: bl.filter((b) => b.by === v.address).length })) : null;
  const s = stats.j?.data;
  return {
    at: now, rpc: { ok: health.ok && health.j?.status === 'ok', ms: health.ms }, explorer: { ok: stats.ok && blocks.ok, ms: stats.ms },
    height: s ? Number(s.block_height) : null, slot: bl[0]?.slot ?? null, totalTx: s ? Number(s.total_transactions) : null, stakedXrs: s ? xrs(s.total_staked) : null, accounts: s ? Number(s.total_accounts) : null,
    blockAgeSec: bl.length ? Math.max(0, (now - bl[0].at) / 1000) : null,
    blockTimeSec: bl.length > 10 ? (bl[0].at - bl[bl.length - 1].at) / 1000 / (bl[0].slot - bl[bl.length - 1].slot) : null,
    blocks: bl, roster,
  };
});

// ONLINE, DEGRADED, OFFLINE or UNKNOWN, always with the reason in plain words.
function networkState(n) {
  if (!n.rpc.ok && !n.explorer.ok) return { state: 'UNKNOWN', why: 'Neither Xeris server answered, so the network can\'t be judged from here.' };
  if (n.blockAgeSec === null) return { state: 'UNKNOWN', why: 'The latest block can\'t be read right now.' };
  if (n.blockAgeSec > 600) return { state: 'OFFLINE', why: `No new block for ${Math.round(n.blockAgeSec / 60)} minutes.` };
  if (n.blockAgeSec > 45) return { state: 'DEGRADED', why: `No new block for ${Math.round(n.blockAgeSec)} seconds. One is normal every 4 seconds.` };
  if (!n.rpc.ok) return { state: 'DEGRADED', why: 'Blocks are being made, but the main Xeris server isn\'t answering.' };
  const quiet = (n.roster || []).filter((v) => !v.recent).length;
  if (quiet) return { state: 'DEGRADED', why: `${quiet} of ${n.roster.length} producers made no block in the last ${n.blocks.length}.` };
  return { state: 'ONLINE', why: n.roster ? `All ${n.roster.length} producers are making blocks.` : 'Blocks are being made normally.' };
}

function alertsFor({ chain, state, pool, treasury, baseline, oldPoolXrs }) {
  const a = [];
  const add = (id, level, title, text) => a.push({ id, level, title, text });
  if (!chain.rpc.ok) add('rpc', 'high', 'Xeris server not answering', 'The main Xeris server didn\'t answer the last check.');
  if (!chain.explorer.ok) add('explorer', 'medium', 'Explorer not answering', 'Block and producer details may be missing.');
  if (chain.blockAgeSec > 45) add('stall', 'high', 'Blocks have stopped', state.why);
  if (chain.roster && chain.roster.length !== ROSTER_SIZE) add('count', 'medium', 'Producer count changed', `Xeris now lists ${chain.roster.length} producers instead of ${ROSTER_SIZE}. The roster may be opening up.`);
  if (chain.roster && baseline && [...baseline].sort().join() !== chain.roster.map((v) => v.address).sort().join()) add('roster', 'medium', 'Producer list changed', 'The producers are not the same as when monitoring started.');
  if (chain.blocks.length >= 50) for (const v of chain.roster || []) if (!v.recent) add('quiet:' + v.address.slice(0, 6), 'medium', 'A producer went quiet', `${v.address.slice(0, 6)}… made none of the last ${chain.blocks.length} blocks.`);
  if (!pool.ok) add('pool', 'high', 'TWAX pool can\'t be read', 'Prices and buyback quotes are off until it answers.');
  else if (oldPoolXrs && Number(pool.rx) / 1e9 < oldPoolXrs * 0.8) add('drain', 'high', 'Pool got much smaller', `XRS in the TWAX pool fell ${Math.round((1 - Number(pool.rx) / 1e9 / oldPoolXrs) * 100)}% in a day.`);
  if (treasury.set && treasury.xrs === null) add('treasury', 'medium', 'Treasury can\'t be read', 'The treasury balance is unknown right now.');
  return a;
}

const readTreasury = () => (!TREASURY ? Promise.resolve({ set: false, xrs: null }) : shared('treasury', 15000, async () => {
  const r = await read(ENV.rpc, `/token/accounts/${TREASURY}`);
  const ok = r.ok && r.j?.address === TREASURY;
  const t = ok ? (r.j.token_accounts || []).find((x) => x.token_id === ENV.tokenId) : null;
  return { set: true, address: TREASURY, xrs: ok ? big(r.j.native_xrs) : null, twax: ok ? big(t?.balance ?? 0) : null, at: Date.now() };
}));

// Seven separate facts. A running process is never treated as proof of the later ones.
async function twaxValidator(chain) {
  const step = (id, label, state, evidence) => ({ id, label, state, evidence });
  const noNode = 'No node server is connected yet.';
  if (!VALIDATOR) return { address: null, headline: 'Not registered', steps: [
    step('process', 'Node running', 'none', noNode), step('connected', 'Connected to the network', 'none', 'Starts once the node is running.'), step('synced', 'Caught up with the chain', 'none', 'Starts once the node is connected.'),
    step('registered', 'Registered', 'no', 'TWAX has no validator address yet.'),
    step('eligible', 'Allowed to produce blocks', chain.roster ? 'no' : 'unknown', chain.roster ? `Xeris lists ${chain.roster.length} producers. TWAX is not one of them.` : 'The Xeris producer list can\'t be read right now.'),
    step('active', 'Active', 'no', 'Needs a registered validator first.'), step('producer', 'Producing blocks', 'no', 'Needs a registered validator first.')] };
  const acc = (await read(EXPLORER, `/v2/account/${VALIDATOR}`)).j?.data;
  const inRoster = chain.roster?.find((v) => v.address === VALIDATOR);
  const recent = chain.blocks.filter((b) => b.by === VALIDATOR).length;
  const known = !!acc;
  const yn = (b) => (b ? 'yes' : 'no');
  const steps = [step('process', 'Node running', 'unknown', noNode), step('connected', 'Connected to the network', 'unknown', noNode), step('synced', 'Caught up with the chain', 'unknown', noNode),
    step('registered', 'Registered', known ? yn(acc.is_validator) : 'unknown', known ? `The explorer reports ${xrs(acc.stake)?.toLocaleString('en-US')} XRS staked.` : 'The explorer didn\'t answer.'),
    step('eligible', 'Allowed to produce blocks', chain.roster ? yn(inRoster) : 'unknown', chain.roster ? (inRoster ? 'TWAX is on the Xeris producer list.' : 'TWAX is not on the Xeris producer list.') : 'The producer list can\'t be read.'),
    step('active', 'Active', chain.blocks.length ? yn(recent) : 'unknown', `${recent} of the last ${chain.blocks.length} blocks.`),
    step('producer', 'Producing blocks', known ? yn(Number(acc.blocks_proposed) > 0) : 'unknown', known ? `${Number(acc.blocks_proposed).toLocaleString('en-US')} blocks made in total.` : 'The explorer didn\'t answer.')];
  const headline = recent ? 'Producing blocks' : inRoster ? 'Approved, not producing' : known ? (acc.is_validator ? 'Registered, not approved' : 'Not registered') : 'Unknown';
  return { address: VALIDATOR, headline, steps };
}
module.exports = { readChain, readPool, readPrices, readTreasury, officialQuote, networkState, alertsFor, twaxValidator, exact, _clear: () => cache.clear() };
