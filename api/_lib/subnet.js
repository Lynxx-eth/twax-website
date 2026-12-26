// The subnet engine: a registry of approved subnets, a fee on every payment, and a public event for
// each fee. This is the exact behaviour we want from Xeris, written as a small, testable program.
//
// Today it does two jobs: it runs the practice payments on the preview, and it is the reference that
// Xeris can build from (docs/SUBNET-SPEC.md, with test cases in tools/creators.test.mjs).
// Amounts are whole base units held as text, so no digits are lost.
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const str = (x) => { const b = Buffer.from(String(x)); return Buffer.concat([u64(b.length), b]); };
const MAX_BPS = 1000; // 10%: the most any subnet can ever charge

// Tax = V x r / 10,000, rounded down. The two parts always add up to exactly V.
function split(value, bps) {
  const v = BigInt(value);
  if (v <= 0n || v > 0xffffffffffffffffn) throw new RangeError('the amount has to be above zero');
  if (!Number.isInteger(bps) || bps < 0 || bps > MAX_BPS) throw new RangeError('the fee has to be between 0 and 10%');
  const tax = (v * BigInt(bps)) / 10000n;
  return { tax, net: v - tax };
}
const bpsOf = (pct) => Math.round(Number(pct) * 100);

const fresh = (devWallet) => ({ devWallet, accounts: {}, subnets: {}, events: [], seq: 0 });
// Every change is made on a copy. If any step fails, the copy is thrown away, so nothing half-happens.
function apply(state, op) {
  const s = structuredClone(state);
  const need = (ok, why) => { if (!ok) throw new Error(why); };
  const move = (from, to, n) => { const have = BigInt(s.accounts[from] ?? 0); need(have >= n, 'not enough XRS'); s.accounts[from] = String(have - n); s.accounts[to] = String(BigInt(s.accounts[to] ?? 0) + n); };
  const emit = (e) => { s.events.unshift({ seq: ++s.seq, ...e }); s.events.length = Math.min(s.events.length, 50); };
  if (op.do === 'register') {
    need(op.by === 'governance', 'only an approved vote can add a subnet');
    need(!Object.hasOwn(s.subnets, op.id), 'that subnet already exists');
    split(1n, op.bps);
    s.subnets[op.id] = { owner: op.owner, bps: op.bps, active: true };
    emit({ event: 'SubnetRegistered', subnet: op.id });
  } else if (op.do === 'transfer') {
    const n = Object.hasOwn(s.subnets, op.subnet) ? s.subnets[op.subnet] : null;
    need(n, 'no such subnet'); need(n.active, 'that subnet is paused'); need(s.devWallet, 'the fee has nowhere to go');
    need(op.from !== n.owner, 'a subnet can\'t pay itself');
    const { tax, net } = split(op.value, n.bps);
    if (tax > 0n) move(op.from, s.devWallet, tax);
    move(op.from, n.owner, net);
    emit({ event: 'SubnetTaxCollected', subnet: op.subnet, value: String(op.value), tax: String(tax), to: s.devWallet });
  } else if (op.do === 'devWallet') {
    need(op.by === 'governance' || (Array.isArray(op.by) && new Set(op.by).size >= 2), 'the fee wallet needs two people or a vote');
    need(op.address, 'no address given'); s.devWallet = op.address; emit({ event: 'DevWalletChanged', to: op.address });
  } else if (op.do === 'active') {
    need(Object.hasOwn(s.subnets, op.id), 'no such subnet'); s.subnets[op.id].active = !!op.on; emit({ event: op.on ? 'SubnetResumed' : 'SubnetPaused', subnet: op.id });
  } else if (op.do === 'fund') s.accounts[op.to] = String(BigInt(s.accounts[op.to] ?? 0) + BigInt(op.amount));
  else throw new Error('unknown action');
  return s;
}

/* ---- the real thing, once Xeris has it ----
   Xeris hasn't published subnet instructions, so their numbers aren't known and nothing here can be
   sent. When Xeris gives them to us, they go into XERIS_SUBNET_IX in Vercel, for example
   {"register":62,"transfer":63}, and CREATORS_NATIVE is set to "on". The field order below is our
   proposal, so it must be checked against theirs first. */
function numbers() {
  try { const j = JSON.parse(process.env.XERIS_SUBNET_IX || ''); return ['register', 'transfer'].every((k) => Number.isInteger(j[k]) && j[k] > 61 && j[k] < 100000) && j.register !== j.transfer ? j : null; } catch (_) { return null; }
}
const native = {
  ready: () => process.env.CREATORS_NATIVE === 'on' && !!numbers(),
  register: ({ id, name, owner, bps, devWallet, proposal }) => { const n = numbers(); if (!native.ready()) throw new Error('Xeris has no subnets yet'); return Buffer.concat([u32(n.register), str(id), str(name), str(owner), u32(bps), str(devWallet), str(proposal)]); },
  transfer: ({ id, from, amount }) => { const n = numbers(); if (!native.ready()) throw new Error('Xeris has no subnets yet'); return Buffer.concat([u32(n.transfer), str(id), str(from), u64(amount)]); },
};
module.exports = { MAX_BPS, split, bpsOf, fresh, apply, native };
