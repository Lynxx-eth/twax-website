// A small pretend Xeris for testing the creator economy: accounts, payments, history and the task
// escrow, following the rules in the Xeris white paper (section 6.3). No real money and no real keys.
// Tests import it. For a browser, run:  node tools/fake-chain.mjs   (port 8799)
import http from 'node:http';
import crypto from 'node:crypto';
import { routes, answer, PRODUCERS } from './fixtures.mjs';
const B = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz', X = 10n ** 9n, FEE = 1000000n, TWAX = 'lp_twax-0mjttf5aik';
export const b58 = (b) => { let n = BigInt('0x' + (b.toString('hex') || '0')), o = ''; while (n) { o = B[Number(n % 58n)] + o; n /= 58n; } for (const x of b) { if (x) break; o = '1' + o; } return o; };
export function wallet(seed) {
  const k = seed ? crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), crypto.createHash('sha256').update('twax-test-' + seed).digest()]), format: 'der', type: 'pkcs8' }) : crypto.generateKeyPairSync('ed25519').privateKey;
  const pub = crypto.createPublicKey(k).export({ format: 'der', type: 'spki' }).subarray(-32);
  return { a: b58(pub), pub, sign: (m) => crypto.sign(null, Buffer.from(m), k) };
}
const json = (v) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? `#${x}#` : x)).replace(/"#(\d+)#"/g, '$1');
export class Chain {
  constructor() { Object.assign(this, { t0: Date.now(), base: 780337, pace: 4000, xrs: new Map(), twax: new Map(), rows: [], txs: new Map(), tasks: new Map(), ids: new Set(), row: 1, mode: '', oldest: 0, holdersOk: true, pageSize: 200, keepBlocks: 1e9, subnets: new Map(), governor: null }); }
  slot(t = Date.now()) { return this.base + Math.floor((t - this.t0) / this.pace); }
  at(slot) { return this.t0 + (slot - this.base) * this.pace; }
  fund(a, xrs, twax = 0n) { this.xrs.set(a, (this.xrs.get(a) || 0n) + xrs); if (twax) this.twax.set(a, (this.twax.get(a) || 0n) + twax); }
  move(from, to, n) { const h = this.xrs.get(from) || 0n; if (h < n) throw new Error('insufficient'); this.xrs.set(from, h - n); this.xrs.set(to, (this.xrs.get(to) || 0n) + n); }
  expire() { const s = this.slot(); for (const t of this.tasks.values()) if (['open', 'claimed'].includes(t.status) && s > t.expires_at_slot) { t.status = 'expired'; this.xrs.set(t.poster, (this.xrs.get(t.poster) || 0n) + t.reward); } }
  run(d, me) {
    let o = 4; const u64 = () => { const v = d.readBigUInt64LE(o); o += 8; return v; }, str = () => { const n = Number(u64()), s = String(d.subarray(o, o + n)); o += n; return s; }, u32 = () => { const v = d.readUInt32LE(o); o += 4; return v; };
    const no = (ok, why) => { if (!ok) throw new Error(why); };
    switch (d.readUInt32LE(0)) {
      case 1: { const id = str(), f = str(), to = str(), n = u64(), h = this.twax.get(f) || 0n; no(id === TWAX && f === me && f !== to && n > 0n && o === d.length && h >= n, 'bad token transfer'); this.twax.set(f, h - n); this.twax.set(to, (this.twax.get(to) || 0n) + n); return { tx_type: 'token_transfer', from: f, to, amount: n, details: { token_id: TWAX } }; }
      case 11: { const f = str(), to = str(), n = u64(); no(f === me && f !== to && n > 0n, 'bad transfer'); this.move(f, to, n); return { tx_type: 'native_transfer', from: f, to, amount: n }; }
      case 18: { const p = str(); no(p === me, 'not you'); this.ids.add(p); return { tx_type: 'create_identity', from: me, to: p, amount: 0n }; }
      case 31: { const id = str(), title = str(), note = str(), cat = str(), tags = u64(), rep = d[o++], reward = u64(), exp = Number(u64()), max = u32(), ver = str(), oracle = str(), thr = u64(), s = this.slot();
        no(!this.tasks.has(id) && rep === 0 && exp > s && exp - s <= 648000 && ver === 'oracle' && oracle && o === d.length && tags === 0n && thr === 0n && cat === '' && max === 1 && title && note, 'bad task'); const h = this.xrs.get(me) || 0n; no(h >= reward, 'insufficient'); this.xrs.set(me, h - reward);
        this.tasks.set(id, { task_id: id, poster: me, reward, expires_at_slot: exp, verification_oracle: oracle, claimants: [], status: 'open', rejections: 0 }); return { tx_type: 'post_task', from: me, to: id, amount: reward }; }
      case 32: { const t = this.tasks.get(str()), c = str(); no(t?.status === 'open' && c === me && this.ids.has(me), 'cannot claim'); t.claimants = [me]; t.status = 'claimed'; return { tx_type: 'claim_task', from: me, to: t.task_id, amount: 0n }; }
      case 33: { const t = this.tasks.get(str()), w = str(); no(t, 'no task');
        if (w === 'complete') { no(t.status === 'claimed' && t.claimants[0] === me && this.slot() <= t.expires_at_slot, 'cannot complete'); t.status = 'completed'; }
        else if (w === 'verify') { no(t.status === 'completed' && me === t.verification_oracle, 'cannot verify'); t.status = 'verified'; this.xrs.set(t.claimants[0], (this.xrs.get(t.claimants[0]) || 0n) + t.reward); }
        else if (w === 'cancel') { no(t.status === 'open' && me === t.poster, 'cannot cancel'); t.status = 'cancelled'; this.xrs.set(me, this.xrs.get(me) + t.reward); } else no(false, 'bad step');
        return { tx_type: 'resolve_task', from: me, to: t.task_id, amount: 0n }; }
    }
    // What we asked Xeris for (docs/SUBNET-SPEC.md). Off unless a governor is set, as on the real network.
    if (this.governor && d.readUInt32LE(0) === 62) { const id = str(), name = str(), owner = str(), bps = u32(), fee = str(), proof = str(); no(o === d.length && me === this.governor && !this.subnets.has(id) && name && bps <= 1000 && fee && proof, 'cannot register'); this.subnets.set(id, { owner, bps, fee }); return { tx_type: 'register_subnet', from: me, to: id, amount: 0n }; }
    if (this.governor && d.readUInt32LE(0) === 63) { const id = str(), from = str(), n = u64(), t = this.subnets.get(id); no(o === d.length && t && from === me && n > 0n && from !== t.owner && (this.xrs.get(me) || 0n) >= n, 'cannot pay'); const tax = (n * BigInt(t.bps)) / 10000n; if (tax) this.move(me, t.fee, tax); this.move(me, t.owner, n - tax); return { tx_type: 'subnet_transfer', from: me, to: t.owner, amount: n }; }
    throw new Error('unknown instruction');
  }
  submit(raw) {
    this.expire(); const sigB = raw.subarray(1, 65), m = raw.subarray(65), pub = m.subarray(4, 36), me = b58(pub), signature = b58(sigB);
    const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pub]), format: 'der', type: 'spki' });
    if (raw[0] !== 1 || !crypto.verify(null, m, key, sigB)) throw new Error('bad signature');
    if (this.txs.has(signature)) throw new Error('already processed');
    let o = 100; const len = () => { let n = 0, s = 0, b; do { b = m[o++]; n |= (b & 127) << s; s += 7; } while (b & 128); return n; }, ixs = [];
    for (let n = len(); n; n--) { o++; const acc = len(); o += acc; const l = len(); ixs.push(m.subarray(o, o + l)); o += l; }
    const h = this.xrs.get(me) || 0n; if (h < FEE) throw new Error('cannot pay the fee'); this.xrs.set(me, h - FEE);
    const slot = this.slot() + 1, outs = ixs.map((d) => { try { return { ok: true, ...this.run(d, me) }; } catch (e) { return { ok: false, why: e.message }; } }), good = outs.filter((x) => x.ok), first = good[0] || { tx_type: 'unknown', from: me, to: '', amount: 0n };
    this.txs.set(signature, { signature, from: me, to: first.to, amount: first.amount, tx_type: first.tx_type, block_slot: slot, details: first.details || null, status: good.length === outs.length ? 'confirmed' : good.length ? 'partial' : 'failed', instructions: outs.map((x, index) => ({ index, status: x.ok ? 'confirmed' : 'failed' })) });
    for (const x of outs) this.rows.push({ id: ++this.row, signature, from: me, to: x.to || '', amount: x.amount || 0n, block_slot: slot, status: x.ok ? 'confirmed' : 'failed', tx_type: x.tx_type || 'unknown' });
    return signature;
  }
  history(a, q) {
    const size = Math.min(this.pageSize, Number(q.get('page_size')) || 25), before = Number(q.get('before')) || Infinity;
    const mine = this.rows.filter((r) => (r.from === a || r.to === a) && r.id < before && r.id > this.oldest).reverse(), page = mine.slice(0, size);
    return { cursor: page.length ? page.at(-1).id : null, data: page.map(({ id, ...r }) => ({ ...r, tx_type: `${r.from === a ? 'sent' : 'received'}:${r.tx_type}` })), pagination: { page: 1, page_size: size, total: mine.length }, success: true };
  }
  // the answer to one request, or null for 404
  get(url) {
    this.expire(); const u = new URL(url, 'http://x'), p = u.pathname, tip = this.slot(); let m;
    if (this.mode === 'down') return null;
    if (p === '/v2/blocks') return json({ success: true, data: Array.from({ length: 100 }, (_, i) => ({ slot: tip - i, hash: String(tip - i).padStart(64, '0'), proposer: PRODUCERS[i % 3], tx_count: 0, poh_timestamp: this.at(tip - i) })) });
    if ((m = p.match(/^\/v2\/block\/slot\/(\d+)$/))) { const s = Number(m[1]); return this.mode === 'noblocks' || s > tip || tip - s > this.keepBlocks ? null : json({ success: true, data: { slot: s, hash: String(s).padStart(64, '0'), poh_timestamp: this.at(s), transactions: [] } }); }
    if ((m = p.match(/^\/v2\/account\/([^/]+)\/transactions$/))) return this.mode === 'nohistory' ? null : this.mode === 'empty' ? '{"success":true,"data":[],"cursor":null}' : json(this.history(m[1], u.searchParams));
    if ((m = p.match(/^\/v2\/tx\/(.+)$/))) return this.mode !== 'lost' && this.txs.has(m[1]) ? json({ success: true, data: this.mode === 'vague' ? { ...this.txs.get(m[1]), status: 'partial', instructions: undefined } : this.txs.get(m[1]) }) : null;
    if ((m = p.match(/^\/token\/accounts\/(.+)$/))) return json({ address: m[1], native_xrs: this.xrs.get(m[1]) || 0n, token_accounts: [{ token_id: TWAX, balance: this.twax.get(m[1]) || 0n }] });
    if (p === `/v2/token/${TWAX}/holders`) { // 32 at a time, in address order, like the real one
      if (!this.holdersOk) return null; const l = [...this.twax].filter((h) => h[1] > 0n).sort((a, b) => (a[0] < b[0] ? -1 : 1)), after = u.searchParams.get('after') || '', rest = l.filter((h) => h[0] > after), page = rest.slice(0, 32); this.onHolders?.(after);
      return json({ holder_count: l.length, holders: page.map(([address, balance]) => ({ address, balance })), next_after: rest.length > 32 ? page.at(-1)[0] : null, success: true, token_id: TWAX }); }
    if (p === '/v2/contract/xeris_tasks') return this.tasks.size && this.mode !== 'notasks' ? json({ success: true, contract: { contract_id: 'xeris_tasks', state: { TaskBoard: { tasks: Object.fromEntries(this.tasks) } } } }) : null;
    if ((m = p.match(/^\/contract\/(coin-.+)$/))) return json({ contract: { contract_id: m[1], state: { Launchpad: { creator: this.coinBy, token_id: 'lp_' + m[1], symbol: 'COIN', name: 'A coin' } } } });
    return answer(url, routes());
  }
  async handle(req, res) {
    let b = ''; for await (const c of req) b += c;
    let code = 200, out;
    if (req.method === 'POST' && req.url === '/submit') {
      if (this.mode === 'refuse') out = '{"error":"Blockhash not found"}';
      else { try { const s = this.submit(Buffer.from(JSON.parse(b).tx_base64, 'base64')); if (this.mode === 'drop') { code = 502; out = 'bad gateway'; } else out = JSON.stringify({ status: 'accepted', signature: s }); } catch (e) { out = JSON.stringify({ error: e.message }); } }
    } else if (req.method === 'POST' && b.includes('getLatestBlockhash')) out = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value: { blockhash: String(this.slot()).padStart(64, '0') } } });
    else out = this.get(req.url);
    res.writeHead(out ? code : 404, { 'content-type': 'application/json' }); res.end(out || '{"success":false,"error":"Not found"}');
  }
}
if (process.argv[1]?.endsWith('fake-chain.mjs')) {
  const c = new Chain(), who = Object.fromEntries(['creator', 'voter', 'voter2', 'visitor', 'treasury', 'approver', 'ballot', 'dev'].map((n) => [n, wallet(n)]));
  for (const [n, w] of Object.entries(who)) c.fund(w.a, 20000n * X, { voter: 40000000n * X, voter2: 9000000n * X, creator: 1000n * X }[n] || 0n);
  http.createServer(async (q, s) => {
    if (!q.url.startsWith('/wallet/')) return c.handle(q, s);
    let b = ''; for await (const x of q) b += x; const j = JSON.parse(b || '{}'); let r = {};
    if (q.url === '/wallet/address') r = { address: who[j.w].a };
    if (q.url === '/wallet/sign') r = { sig: who[j.w].sign(Buffer.from(j.m, 'base64')).toString('base64') };
    if (q.url === '/wallet/skip') { c.base += j.n; r = { slot: c.slot() }; }
    if (q.url === '/wallet/mode') c.mode = j.mode;
    if (q.url === '/wallet/balance') r = { xrs: String(c.xrs.get(who[j.w].a) || 0n) };
    s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify(r));
  }).listen(8799, () => console.log('pretend Xeris on 8799'));
}
