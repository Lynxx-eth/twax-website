// Builds the exact transactions the treasury wallet is asked to sign. Amounts are whole base units.
// This file can't sign or send anything: it has no key, no wallet and no network access.
// The bytes are checked against Xeris's own developer kit in tools/ops.test.mjs.
const c = require('node:crypto');
const { ENV } = require('./xeris');
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (v) => { if (typeof v !== 'bigint' || v <= 0n || v > 0xffffffffffffffffn) throw new RangeError('amount must be above zero and fit in 64 bits'); const b = Buffer.alloc(8); b.writeBigUInt64LE(v); return b; };
const bytes = (x) => { const b = Buffer.from(x), n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([n, b]); };
const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const who = (a) => { if (!ADDR.test(a)) throw new TypeError('not a Xeris address'); return bytes(a); };
const PER_TX = 16; // Xeris allows 16 instructions in one transaction
const MAX_BYTES = 1232; // the standard size limit wallets enforce, which is reached first

const wrap = (amount) => Buffer.concat([u32(13), u64(amount)]);
// Xeris takes swap numbers as 16 raw bytes or as text. Its wallet only signs the text form, spelled exactly like this.
const swap = (method, amount, minOut) => { u64(amount); u64(minOut); return Buffer.concat([u32(4), bytes(ENV.twaxPool), bytes(method), bytes(`{"amount":${amount},"min_output":${minOut}}`)]); };
const transfer = (from, to, amount) => Buffer.concat([u32(1), bytes(ENV.tokenId), who(from), who(to), u64(amount)]);

// Each function returns a list of transactions, and each transaction is a list of instructions.
// Xeris can finish part of a transaction, so results must be checked instruction by instruction.
// A buyback is two transactions, like on Xeris's own DEX: wrap the XRS, then swap it.
const wrapXrs = (amount) => [wrap(amount)];
const swapXrs = ({ amount, minOut, twaxIsA }) => [swap(twaxIsA ? 'swap_b_to_a' : 'swap_a_to_b', amount, minOut)];
const burn = ({ from, amount }) => [[Buffer.concat([u32(2), bytes(ENV.tokenId), who(from), u64(amount)])]];
function giveaway({ from, parts, each = PER_TX }) { // each: most holders in one transaction
  if (new Set(parts.map((p) => p.to)).size !== parts.length) throw new Error('someone is listed twice');
  const all = parts.map((p) => transfer(from, p.to, p.amount)), out = [];
  for (const ix of all) {
    const now = out.at(-1);
    if (now && now.length < Math.min(each, PER_TX) && sizeOf([...now, ix]) <= MAX_BYTES) now.push(ix); else out.push([ix]);
  }
  return out;
}

/* ---- the envelope: one signer, one program (all zeros), a recent block hash ---- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function unb58(s, len) {
  let n = 0n; for (const ch of String(s)) { const i = B58.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const h = n.toString(16), b = n === 0n ? Buffer.alloc(0) : Buffer.from(h.length % 2 ? '0' + h : h, 'hex'), z = String(s).match(/^1*/)[0].length;
  const out = Buffer.concat([Buffer.alloc(z), b]);
  return out.length === len ? out : null;
}
const short = (n) => { const o = []; do { let b = n & 127; n >>= 7; if (n) b |= 128; o.push(b); } while (n); return Buffer.from(o); };
const body = (list) => Buffer.concat([short(list.length), ...list.flatMap((d) => [Buffer.from([1]), short(1), Buffer.from([0]), short(d.length), d])]);
const sizeOf = (list) => 1 + 64 + 3 + 1 + 64 + 32 + body(list).length;
function message(from, list, blockHash) {
  const payer = unb58(from, 32), hash = /^[0-9a-f]{64}$/i.test(blockHash) ? Buffer.from(blockHash, 'hex') : null;
  if (!payer || !hash || !list.length || sizeOf(list) > MAX_BYTES) throw new Error('that transaction can\'t be built');
  return Buffer.concat([Buffer.from([1, 0, 1]), short(2), payer, Buffer.alloc(32), hash, body(list)]);
}
const unsigned = (msg) => Buffer.concat([short(1), Buffer.alloc(64), msg]);
// Was exactly this message signed by this wallet? True or false, with no trust in the browser.
function signedBy(address, msg, sig) {
  try {
    const raw = unb58(address, 32);
    return !!raw && sig?.length === 64 && c.verify(null, msg, c.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' }), sig);
  } catch (_) { return false; }
}
// Reads what the wallet signed. It must be the transaction we wrote. The only thing a wallet may
// change is the recent block hash (bytes 68 to 100), which has no effect on who is paid or how much.
function readSigned(raw, ours) {
  if (raw.length !== 65 + ours.length || raw[0] !== 1) return null;
  const msg = raw.subarray(65), plain = (m) => { const c = Buffer.from(m); c.fill(0, 68, 100); return c; };
  return plain(msg).equals(plain(ours)) ? { msg, sig: raw.subarray(1, 65), newHash: !msg.equals(ours) } : null;
}
function b58(b) { let n = BigInt('0x' + (b.toString('hex') || '0')), o = ''; while (n) { o = B58[Number(n % 58n)] + o; n /= 58n; } for (const x of b) { if (x) break; o = '1' + o; } return o; }
module.exports = { readSigned, b58, wrapXrs, swapXrs, burn, giveaway, message, unsigned, signedBy, unb58 };
