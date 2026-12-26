// Read-only monitoring of Xeris mainnet, plus TWAX's own validator status.
// Every value carries where it came from. Anything that can't be read is null, never guessed.
const { ENV, guardHost, getTokens } = require('./xeris');
const { unb58 } = require('./tx');
const EXPLORER = guardHost(process.env.XERIS_EXPLORER_API, 'https://explorer-api.xerisweb.com', 'XERIS_EXPLORER_API');
const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const addr = (v) => (v && ADDR.test(v.trim()) ? v.trim() : null);
// Public addresses can be saved on the dashboard. One set in Vercel wins and can't be changed there.
const FIXED = { treasury: addr(process.env.TWAX_TREASURY_ADDRESS), validator: addr(process.env.TWAX_VALIDATOR_ADDRESS) };
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
// a real address is exactly 32 bytes, which catches most missing or extra letters
function realAddress(v) {
  const a = addr(String(v || '')); if (!a) return null;
  let n = 0n; for (const ch of a) n = n * 58n + BigInt(B58.indexOf(ch));
  const zeros = a.match(/^1*/)[0].length, len = n === 0n ? 0 : Math.ceil(n.toString(16).length / 2);
  return zeros + len === 32 ? a : null;
}
const ROSTER_SIZE = 3; // Xeris mainnet runs three fixed producers during its federated beta

// Big integers are kept as text so no digits are lost.
const exact = (t) => JSON.parse(t.replace(/([:[,]\s*)(\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));
async function read(base, path, ms = 6000) {
  const ctl = new AbortController(), t0 = Date.now();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(base + path, { signal: ctl.signal, redirect: 'error', headers: { accept: 'application/json' } });
    const text = await r.text();
    if (!r.ok || text.length > 4e6) return { ok: false, status: r.status, ms: Date.now() - t0 };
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
  return { ok, twaxIsA: aT, at: Date.now(), id: ENV.twaxPool, tokenId: ENV.tokenId, active: c?.is_active ?? null, rx: ok ? rx : null, rt: ok ? rt : null, feeBps: ok ? s.fee_bps : null, priceXrs: ok ? Number(rx) / Number(rt) : null, xrsUsd };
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

// Every TWAX holder, read page by page. ok only when the list is complete.
const readHolders = () => shared('holders', 60000, async () => {
  const found = new Map(), seen = new Set();
  let after = null, done = false, count = null;
  const until = Date.now() + 6000; // the whole request has to finish within 10 seconds
  for (let i = 0; i < 200 && !done && Date.now() < until; i++) {
    const r = await read(EXPLORER, `/v2/token/${ENV.tokenId}/holders${after ? `?after=${encodeURIComponent(after)}` : ''}`, 5000);
    if (!r.ok || r.j?.token_id !== ENV.tokenId || !Array.isArray(r.j.holders)) break;
    count = Number(r.j.holder_count);
    for (const h of r.j.holders) if (ADDR.test(h.address) && big(h.balance) !== null) found.set(h.address, big(h.balance));
    after = r.j.next_after || null;
    done = !after;
    if (after && seen.has(after)) break;
    seen.add(after);
  }
  return { ok: done && found.size > 0, count, list: [...found].map(([address, balance]) => ({ address, balance })), at: Date.now() };
});
// One page of holders in address order, for lists too long to read in one go. Null means it can't be read.
async function readHolderPage(after) {
  const r = await read(EXPLORER, `/v2/token/${ENV.tokenId}/holders${after ? `?after=${encodeURIComponent(after)}` : ''}`, 5000);
  if (!r.ok || r.j?.token_id !== ENV.tokenId || !Array.isArray(r.j.holders)) return null;
  const list = r.j.holders.map((h) => [String(h.address), big(h.balance)]), next = r.j.next_after || null;
  if (list.some((h) => h[1] === null) || (next && (next === after || !list.length))) return null;
  return { list, next, count: Number(r.j.holder_count) };
}
const readTip = async () => { const r = await read(EXPLORER, '/v2/blocks?page=1&page_size=1', 4000), n = Number(r.j?.data?.[0]?.slot); return Number.isSafeInteger(n) && n > 0 ? n : null; };
const readReserve = async () => { const r = await read(ENV.rpc, `/contract/${ENV.twaxPool}`, 4000), s = r.j?.contract?.state?.Swap; return s ? big(s.token_a === ENV.tokenId ? s.reserve_a : s.token_b === ENV.tokenId ? s.reserve_b : null) : null; };
// The whole holder list as it was in one single block. All pages are asked for at the same moment, using
// addresses noted earlier as starting points, and the block number is read before and after. If it is
// the same, nothing can have moved in between. Null means something couldn't be read.
async function holderShot(marks) {
  const part = async (from, to) => {
    const out = [], starts = []; let at = from, count = 0;
    for (let i = 0; i < 8; i++) {
      const pg = await readHolderPage(at); if (!pg) return null;
      starts.push(at); count = pg.count; for (const h of pg.list) if (!to || h[0] <= to) out.push(h);
      if (!pg.next || (to && pg.next >= to)) return { out, starts, count };
      at = pg.next;
    }
    return null;
  };
  const [before, r1] = await Promise.all([readTip(), readReserve()]), parts = [];
  for (let i = 0; i < marks.length; i += 80) parts.push(...await Promise.all(marks.slice(i, i + 80).map((m, k) => part(m, marks[i + k + 1] || null))));
  const [after, r2] = await Promise.all([readTip(), readReserve()]);
  if (!before || !after || r1 === null || r2 === null || parts.some((x) => !x)) { console.log(JSON.stringify({ creators: 'holders.unread', before, after, pool: r1 !== null && r2 !== null, pages: marks.length, failed: parts.filter((x) => !x).length })); return null; }
  const list = parts.flatMap((x) => x.out), total = list.reduce((s, h) => s + h[1], 0n);
  return { list, marks: parts.flatMap((x) => x.starts), slot: after, span: after - before, count: parts.at(-1).count, total, pool: r1 < r2 ? r1 : r2 };
}
async function readSupply() {
  const t = (await getTokens([ENV.tokenId], 5000, ENV.tokenId)).get(ENV.tokenId);
  return t && t.current_supply != null ? big(t.current_supply) : null;
}
// Latest trades in the TWAX pool. The list says who and when; the block record says how much.
const blockCache = new Map();
async function readBlock(slot) {
  if (blockCache.has(slot)) return blockCache.get(slot);
  const r = await read(EXPLORER, `/v2/block/slot/${slot}`, 5000);
  const d = r.ok && Number(r.j?.data?.slot) === slot ? r.j.data : null;
  if (d) { if (blockCache.size > 300) blockCache.clear(); blockCache.set(slot, d); }
  return d;
}
const readTrades = () => shared('trades', 30000, async () => {
  const [r, pool] = await Promise.all([read(EXPLORER, `/v2/account/${ENV.twaxPool}/transactions?page=1&page_size=12`), readPool()]);
  if (!r.ok || !Array.isArray(r.j?.data)) return { ok: false, list: [] };
  const rows = r.j.data.filter((t) => t.to === ENV.twaxPool && t.status === 'confirmed' && /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(t.signature) && Number.isSafeInteger(Number(t.block_slot)));
  const list = await Promise.all(rows.map(async (t) => {
    const b = await readBlock(Number(t.block_slot));
    const d = b?.transactions?.find((x) => x.signature === t.signature)?.details;
    const side = !pool.ok || d?.contract_id !== ENV.twaxPool ? null : d.method === 'swap_a_to_b' ? (pool.twaxIsA ? 'sell' : 'buy') : d.method === 'swap_b_to_a' ? (pool.twaxIsA ? 'buy' : 'sell') : null;
    return { sig: t.signature, who: String(t.from), slot: Number(t.block_slot), at: b ? Number(b.poh_timestamp) : null, side, paid: side ? xrs(d.args?.amount) : null, atLeast: side ? xrs(d.args?.min_output) : null };
  }));
  return { ok: true, list, total: Number(r.j.pagination?.total) || null };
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

function alertsFor({ node = [], chain, state, pool, treasury, baseline, oldPoolXrs, oldPrice, priceAt, fails, lastTick }) {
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
  if (pool.ok && oldPrice && pool.priceXrs < oldPrice * 0.85) add('price', 'high', 'TWAX price dropped', `Down ${Math.round((1 - pool.priceXrs / oldPrice) * 100)}% in a day.`);
  if (priceAt && Date.now() - priceAt > 30 * 6e4) add('stale', 'medium', 'Price history is out of date', `The newest point is ${Math.round((Date.now() - priceAt) / 6e4)} minutes old.`);
  if (fails >= 5) add('signin', 'high', 'Repeated failed sign-ins', `${fails} wrong sign-ins in 15 minutes. If it wasn't your team, someone may be guessing passwords.`);
  if (lastTick && Date.now() - lastTick > 45 * 6e4) add('watch', 'medium', 'Automatic checks stopped', `The last one ran ${Math.round((Date.now() - lastTick) / 6e4)} minutes ago. Look at Schedules in Vercel.`);
  if (treasury.set && treasury.xrs === null) add('treasury', 'medium', 'Treasury can\'t be read', 'The treasury balance is unknown right now.');
  return [...a, ...node];
}

const readTreasury = (address) => (!address ? Promise.resolve({ set: false, xrs: null }) : shared('treasury:' + address, 15000, async () => {
  const r = await read(ENV.rpc, `/token/accounts/${address}`);
  const ok = r.ok && r.j?.address === address;
  const has = (id) => (r.j.token_accounts || []).find((x) => x.token_id === id)?.balance ?? 0;
  return { set: true, address, xrs: ok ? big(r.j.native_xrs) : null, twax: ok ? big(has(ENV.tokenId)) : null, wrapped: ok ? big(has('xrs_native')) : null, at: Date.now() };
}));

// The way Xeris's own kit asks for the block hash. It may come back in either of two spellings.
async function officialHash() {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(EXPLORER, { method: 'POST', signal: ctl.signal, redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [] }) });
    const h = String((await r.json())?.result?.value?.blockhash || '');
    return /^[0-9a-f]{64}$/i.test(h) ? h.toLowerCase() : unb58(h, 32)?.toString('hex') || null;
  } catch (_) { return null; } finally { clearTimeout(t); }
}
// For payments, always read fresh. Null means unknown, never "no".
async function latestBlock(forTx = false) {
  const [blocks, hash] = await Promise.all([read(EXPLORER, '/v2/blocks?page=1&page_size=100'), forTx ? officialHash() : null]);
  const b = blocks.j?.data?.[0];
  if (b && forTx) console.log(JSON.stringify({ ops: 'blockhash', official: !!hash, known: !!hash && blocks.j.data.slice(0, 5).some((x) => x.hash === hash) }));
  if (b && hash) b.hash = hash;
  return b && /^[0-9a-f]{64}$/i.test(b.hash) && Date.now() - Number(b.poh_timestamp) < 60000 ? { hash: b.hash, slot: Number(b.slot) } : null;
}
// Hands one signed transaction to Xeris, once. Only a clear "no" counts as refused. No answer, or a
// strange one, means it may have arrived, so the chain decides.
async function submit(raw) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(ENV.rpc + '/submit', { method: 'POST', signal: ctl.signal, redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tx_base64: raw.toString('base64') }) });
    const body = (await r.text()).slice(0, 2000); let j = null; try { j = JSON.parse(body); } catch (_) {}
    const no = j?.error || (/^rejected/i.test(j?.status || '') ? j.status : null), text = String(no && typeof no === 'object' ? no?.message || JSON.stringify(no) : no || body.replace(/<[^>]*>/g, ' ')).replace(/[^\x20-\x7e]/g, ' ').replace(/ +/g, ' ').trim().slice(0, 200);
    console.log(JSON.stringify({ ops: 'submit', status: r.status, text }));
    if (/already|duplicate/i.test(text)) return { state: 'sent' };
    if (no ? r.status < 500 : r.status >= 400 && r.status < 500 && ![408, 425, 429].includes(r.status)) return { state: 'refused', text: text || `Error ${r.status}` };
    return { state: r.ok ? 'sent' : 'unsure', text };
  } catch (e) { console.log(JSON.stringify({ ops: 'submit', status: null, text: String(e?.name || 'error') })); return { state: 'unsure' }; } finally { clearTimeout(t); }
}
async function readTx(sig) { const r = await read(EXPLORER, `/v2/tx/${sig}`); return { tx: r.j?.success ? r.j.data : null, missing: r.status === 404 || r.j?.error === 'Transaction not found' }; } // missing isn't proof: Xeris only keeps full details for about an hour
async function recentFrom(address) { const r = await read(EXPLORER, `/v2/account/${address}/transactions?page=1&page_size=50`); return Array.isArray(r.j?.data) ? Object.assign(r.j.data.filter((t) => t.from === address), { full: r.j.data.length >= 50 ? Math.min(...r.j.data.map((t) => Number(t.block_slot))) : 0 }) : null; }

/* ---- creator economy ---- */
// One page of an account's history, newest first. `before` is the cursor the last page gave.
async function readHistory(address, before = null) {
  const r = await read(EXPLORER, `/v2/account/${address}/transactions?page=1&page_size=200${before ? `&before=${before}` : ''}`, 5000);
  if (!r.ok || r.j?.success !== true || !Array.isArray(r.j.data)) return null;
  return { rows: r.j.data, cursor: /^\d{1,18}$/.test(String(r.j.cursor ?? '')) && r.j.data.length ? String(r.j.cursor) : null };
}
// The Xeris task escrow. Its exact shape isn't documented, so this only looks for our task by name.
// Null means "can't be read", which is never taken as an answer.
async function readTask(id) {
  const r = await read(EXPLORER, `/v2/contract/xeris_tasks?after=${encodeURIComponent(id.slice(0, -1))}`, 5000);
  if (!r.ok) return null;
  const find = (o, d = 0) => {
    if (!o || typeof o !== 'object' || d > 7) return null;
    if (o.task_id === id) return o;
    if (Object.hasOwn(o, id) && o[id] && typeof o[id] === 'object') return { task_id: id, ...o[id] };
    for (const v of Object.values(o)) { const f = find(v, d + 1); if (f) return f; }
    return null;
  };
  const t = find(r.j); if (!t) return null;
  const status = String(typeof t.status === 'object' ? Object.keys(t.status || {})[0] : t.status || '').toLowerCase();
  return { status, claimants: [t.claimants, t.claimant, t.claimed_by].flat().filter((x) => typeof x === 'string' && ADDR.test(x)), amount: big(t.reward) };
}
async function readLaunchpad(id) { const r = await read(ENV.rpc, `/contract/${id}`); const l = r.j?.contract?.state?.Launchpad; return r.ok && r.j?.contract?.contract_id === id && l ? { creator: String(l.creator), token: String(l.token_id), symbol: String(l.symbol || '').slice(0, 16), name: String(l.name || '').slice(0, 48) } : null; }

// Seven separate facts. A running process is never treated as proof of the later ones.
// `first` holds the three facts our own server reports; the other four come from the chain.
async function twaxValidator(chain, address, first) {
  const step = (id, label, state, evidence) => ({ id, label, state, evidence });
  const running = first[0].state === 'yes';
  if (!address) return { address: null, headline: running ? 'Node running, not registered' : 'Not registered', steps: [...first,
    step('registered', 'Registered', 'no', 'TWAX has no validator address yet.'),
    step('eligible', 'Allowed to produce blocks', chain.roster ? 'no' : 'unknown', chain.roster ? `Xeris lists ${chain.roster.length} producers. TWAX is not one of them.` : 'The Xeris producer list can\'t be read right now.'),
    step('active', 'Active', 'no', 'Needs a registered validator first.'), step('producer', 'Producing blocks', 'no', 'Needs a registered validator first.')] };
  const acc = (await read(EXPLORER, `/v2/account/${address}`)).j?.data;
  const inRoster = chain.roster?.find((v) => v.address === address);
  const recent = chain.blocks.filter((b) => b.by === address).length;
  const known = !!acc;
  const yn = (b) => (b ? 'yes' : 'no');
  const steps = [...first,
    step('registered', 'Registered', known ? yn(acc.is_validator) : 'unknown', known ? `The explorer reports ${xrs(acc.stake)?.toLocaleString('en-US')} XRS staked.` : 'The explorer didn\'t answer.'),
    step('eligible', 'Allowed to produce blocks', chain.roster ? yn(inRoster) : 'unknown', chain.roster ? (inRoster ? 'TWAX is on the Xeris producer list.' : 'TWAX is not on the Xeris producer list.') : 'The producer list can\'t be read.'),
    step('active', 'Active', chain.blocks.length ? yn(recent) : 'unknown', `${recent} of the last ${chain.blocks.length} blocks.`),
    step('producer', 'Producing blocks', known ? yn(Number(acc.blocks_proposed) > 0) : 'unknown', known ? `${Number(acc.blocks_proposed).toLocaleString('en-US')} blocks made in total.` : 'The explorer didn\'t answer.')];
  const headline = recent ? 'Producing blocks' : inRoster ? 'Approved, not producing' : known ? (acc.is_validator ? 'Registered, not approved' : running ? 'Node running, not registered' : 'Not registered') : 'Unknown';
  return { address, headline, steps };
}
module.exports = { readHolderPage, holderShot, readBlock, readHistory, readTask, readLaunchpad, submit, latestBlock, readTx, recentFrom, FIXED, realAddress, readHolders, readSupply, readTrades, readChain, readPool, readPrices, readTreasury, officialQuote, networkState, alertsFor, twaxValidator, exact, _clear: () => cache.clear(), _forget: () => { cache.clear(); blockCache.clear(); } };
