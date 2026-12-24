// Real payments, one wallet confirmation at a time. Pure rules only: no network, no storage.
//
// How it stays honest:
//  - The server writes the exact transaction. The wallet's owner confirms it on their own device.
//  - The wallet only signs. We check it signed exactly what we wrote, save that, then send it once.
//  - A step is finished only when the Xeris explorer says so, never because the browser said so.
//  - A step that might still go through is never offered again. A block hash works for about 150
//    blocks, so an unsent transaction is only given up on after that.
const tx = require('./tx');
const { ENV } = require('./xeris');
const LIFE = 170; // blocks
const on = () => process.env.OPS_REAL_PAYMENTS === 'on'; // set in Vercel, so nobody can switch it on from the dashboard

// The preview is for trying things out, so a real payment there can only ever be small.
const TEST_XRS = 5n * 10n ** 9n, TEST_TWAX = 10000n * 10n ** 9n;
const testLimit = (kind, amount) => (process.env.VERCEL_ENV === 'preview' && amount > (kind === 'buyback' ? TEST_XRS : TEST_TWAX) ? 'This is the test site, so real payments stop at 5 XRS or 10,000 TWAX.' : null);

const words = (l) => l.map((x) => ({ ...x, amount: BigInt(x.amount) }));
// what the explorer should show for the first instruction of each kind
function plan(kind, a) {
  if (kind === 'burn') return { list: tx.burn({ from: a.from, amount: BigInt(a.amount) })[0], first: { type: 'token_burn', amount: a.amount, token: ENV.tokenId } };
  if (kind === 'give') return { list: tx.giveaway({ from: a.from, parts: words(a.parts), each: a.parts.length })[0], first: { type: 'token_transfer', amount: a.parts[0].amount, to: a.parts[0].to, token: ENV.tokenId } };
  if (a.part === 'wrap') return { list: tx.wrapXrs(BigInt(a.amount)), first: { type: 'wrap_xrs', amount: a.amount } };
  return { list: tx.swapXrs({ amount: BigInt(a.amount), minOut: BigInt(a.minOut), twaxIsA: a.twaxIsA }), first: { type: a.twaxIsA ? 'contract_call:swap_b_to_a' : 'contract_call:swap_a_to_b', pool: ENV.twaxPool, args: { amount: a.amount, min_output: a.minOut } } };
}
// groups of holders that fit in one transaction each
function groups(from, parts, each) {
  const sizes = tx.giveaway({ from, parts: words(parts), each }).map((t) => t.length), out = [];
  let i = 0; for (const n of sizes) out.push(parts.slice(i, i += n));
  return out;
}
// Reads the explorer's answer about one transaction. Unknown is never turned into yes or no.
function judge(row, { from, n, first, exact }) {
  if (!row) return { state: 'unknown' };
  const same = row.from === from && Array.isArray(row.instructions) && row.instructions.length === n && row.tx_type === first.type
    && (first.amount === undefined || String(row.amount) === String(first.amount)) && (first.to === undefined || row.to === first.to)
    && (first.token === undefined || row.details?.token_id === first.token) && (first.pool === undefined || row.details?.contract_id === first.pool)
    && (!first.args || Object.entries(first.args).every(([k, v]) => String(row.details?.args?.[k]) === v));
  if (row.from !== from || (!exact && !same)) return { state: 'wrong' };
  if (!['confirmed', 'failed', 'partial'].includes(row.status)) return { state: 'unknown' }; // "included" only means it's in a block
  const ix = Array.isArray(row.instructions) ? row.instructions : [];
  const good = ix.filter((x) => x.status === 'confirmed').map((x) => Number(x.index));
  if (row.status === 'confirmed' && good.length === n) return { state: 'done', good };
  if (row.status === 'failed' && !good.length) return { state: 'failed', good };
  return ix.length === n && ix.every((x) => ['confirmed', 'failed'].includes(x.status)) ? { state: 'partial', good } : { state: 'unknown' };
}
module.exports = { on, testLimit, plan, groups, judge, LIFE };
