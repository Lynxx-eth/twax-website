// Builds the exact instructions the treasury wallet will sign one day. Amounts are whole base units.
// This file can't sign or send anything: it has no key, no wallet and no network access, and nothing
// calls it yet. The bytes are checked against Xeris's own developer kit in tools/ops.test.mjs.
const { ENV } = require('./xeris');
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (v) => { if (typeof v !== 'bigint' || v <= 0n || v > 0xffffffffffffffffn) throw new RangeError('amount must be above zero and fit in 64 bits'); const b = Buffer.alloc(8); b.writeBigUInt64LE(v); return b; };
const bytes = (x) => { const b = Buffer.from(x), n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([n, b]); };
const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const who = (a) => { if (!ADDR.test(a)) throw new TypeError('not a Xeris address'); return bytes(a); };
const PER_TX = 16; // Xeris allows 16 instructions in one transaction

const wrap = (amount) => Buffer.concat([u32(13), u64(amount)]);
const swap = (method, amount, minOut) => Buffer.concat([u32(4), bytes(ENV.twaxPool), bytes(method), bytes(Buffer.concat([u64(amount), u64(minOut)]))]);
const transfer = (from, to, amount) => Buffer.concat([u32(1), bytes(ENV.tokenId), who(from), who(to), u64(amount)]);

// Each function returns a list of transactions, and each transaction is a list of instructions.
// Xeris can finish part of a transaction, so results must be checked instruction by instruction.
const buyback = ({ amount, minOut, twaxIsA }) => [[wrap(amount), swap(twaxIsA ? 'swap_b_to_a' : 'swap_a_to_b', amount, minOut)]];
const burn = ({ from, amount }) => [[Buffer.concat([u32(2), bytes(ENV.tokenId), who(from), u64(amount)])]];
function giveaway({ from, parts }) {
  if (new Set(parts.map((p) => p.to)).size !== parts.length) throw new Error('someone is listed twice');
  const all = parts.map((p) => transfer(from, p.to, p.amount)), out = [];
  for (let i = 0; i < all.length; i += PER_TX) out.push(all.slice(i, i + PER_TX));
  return out;
}
module.exports = { buyback, burn, giveaway };
