// A stand-in for the Xeris servers AND a wallet with pretend money, for local testing only.
// Run instead of fake-node.mjs. The browser side is in tools/wallet_e2e.py.
import http from 'node:http';
import crypto from 'node:crypto';
import { routes, answer, PRODUCERS } from './fixtures.mjs';
const B = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz', X = 10n ** 9n, TWAX = 'lp_twax-0mjttf5aik', POOL = TWAX + '_xrs_pool';
const b58 = (b) => { let n = BigInt('0x' + b.toString('hex')), o = ''; while (n) { o = B[Number(n % 58n)] + o; n /= 58n; } for (const x of b) { if (x) break; o = '1' + o; } return o; };
const wallets = [0, 1].map(() => { const k = crypto.generateKeyPairSync('ed25519'); return { a: b58(k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)), sign: (m) => crypto.sign(null, m, k.privateKey) }; });
const me = wallets[0]; let mode = '', xrs = 20000n * X, twax = 9000000n * X, wrapped = 0n, slot = 780337; const txs = new Map();
// reads one Xeris instruction and applies it to the pretend balances
function run(d) {
  let o = 4; const u64 = () => { const v = d.readBigUInt64LE(o); o += 8; return v; }, str = () => { const n = Number(u64()), s = d.subarray(o, o + n); o += n; return s; };
  switch (d.readUInt32LE(0)) {
    case 13: { const a = u64(); xrs -= a; wrapped += a; return { tx_type: 'wrap_xrs', amount: a, to: me.a }; }
    case 4: { const id = String(str()), m = String(str()), a = String(str()).match(/^\{"amount":([1-9]\d*),"min_output":([1-9]\d*)\}$/); if (!a) throw new Error('ambiguously encoded'); wrapped -= BigInt(a[1]); twax += BigInt(a[2]); return { tx_type: 'contract_call:' + m, amount: 0n, to: id, details: { contract_id: id, method: m } }; }
    case 2: { str(); str(); const a = u64(); twax -= a; return { tx_type: 'token_burn', amount: a, to: '', details: { token_id: TWAX } }; }
    case 1: { str(); str(); const to = String(str()), a = u64(); twax -= a; return { tx_type: 'token_transfer', amount: a, to, details: { token_id: TWAX } }; }
  }
  throw new Error('unknown instruction');
}
function send(raw) {
  const m = raw.subarray(65); let o = 4 + 64 + 32; const len = () => { let n = 0, s = 0, b; do { b = m[o++]; n |= (b & 127) << s; s += 7; } while (b & 128); return n; };
  const out = []; for (let n = len(); n; n--) { o++; const accounts = len(); o += accounts; const l = len(); out.push(run(m.subarray(o, o + l))); o += l; }
  xrs -= X / 1000n; const signature = b58(me.sign(m));
  txs.set(signature, { signature, from: me.a, block_slot: ++slot, status: 'included', born: Date.now(), ...out[0], instructions: out.map((_, index) => ({ index, status: 'confirmed' })) });
  return signature;
}
const json = (v) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? `#${x}#` : x)).replace(/"#(\d+)#"/g, '$1');
http.createServer(async (q, s) => {
  let b = ''; for await (const c of q) b += c;
  let r = null; const now = Date.now(); if (now % 4000 < 200) slot++;
  for (const t of txs.values()) if (now - t.born > 2500) t.status = 'confirmed';
  if (q.method === 'POST' && b.includes('getLatestBlockhash')) r = { jsonrpc: '2.0', id: 1, result: { value: { blockhash: b58(Buffer.from(String(slot).padStart(64, '0'), 'hex')) } } };
  else if (q.url === '/wallet/address') r = { address: wallets[Number(b)].a };
  else if (q.url === '/wallet/sign') { const x = JSON.parse(b); r = { sig: wallets[x.w].sign(Buffer.from(x.m, 'base64')).toString('base64') }; }
  else if (q.url === '/wallet/mode') { mode = b; r = {}; }
  else if (q.url === '/submit') { if (mode === 'refuse') r = { error: 'Blockhash not found' }; else { send(Buffer.from(JSON.parse(b).tx_base64, 'base64')); if (mode === 'lose') { s.writeHead(502); return s.end('bad gateway'); } r = { status: 'accepted' }; } }
  else if (q.url.startsWith('/token/accounts/')) r = { address: q.url.slice(16), native_xrs: xrs, token_accounts: [{ token_id: TWAX, balance: twax }, { token_id: 'xrs_native', balance: wrapped }] };
  else if (q.url.startsWith('/v2/tx/')) { const t = txs.get(q.url.slice(7)); if (t) r = { success: true, data: t }; }
  else if (q.url.startsWith(`/v2/account/${me.a}/transactions`)) r = { success: true, data: [...txs.values()].reverse() };
  else if (q.url.startsWith('/v2/blocks')) r = { success: true, data: Array.from({ length: 100 }, (_, i) => ({ slot: slot - i, hash: String(slot - i).padStart(64, '0'), proposer: PRODUCERS[i % 3], tx_count: 0, poh_timestamp: now - i * 4000 })) };
  const t = r ? json(r) : answer(q.url, routes()); s.writeHead(t ? 200 : 404, { 'content-type': 'application/json' }); s.end(t || '{"success":false}');
}).listen(8799, () => console.log('fake Xeris servers and wallet on 8799'));
