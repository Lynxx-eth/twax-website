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
   Xeris hasn't published subnet instructions, so nothing here can be sent today. When they do, their
   layout goes into XERIS_SUBNET_IX in Vercel. No code has to change:
     {"register":{"ix":62,"fields":["id:str","name:str","owner:str","bps:u32","feeWallet:str","proposal:str"]},
      "transfer":{"ix":63,"fields":["id:str","from:str","amount:u64"]}}
   A bare number, like {"register":62,"transfer":63}, means our own proposal below. Check any layout
   against an example from Xeris first, with tools/subnet-check.mjs. CREATORS_NATIVE=on switches it on. */
const PROPOSED = { register: ['id:str', 'name:str', 'owner:str', 'bps:u32', 'feeWallet:str', 'proposal:str'], transfer: ['id:str', 'from:str', 'amount:u64'] };
// what each instruction may carry, and what it can't work without
const VALUES = { register: ['id', 'name', 'owner', 'bps', 'feeWallet', 'proposal', 'by'], transfer: ['id', 'from', 'amount', 'owner', 'feeWallet'] }, MUST = { register: ['id', 'owner', 'bps', 'feeWallet'], transfer: ['id', 'amount'] };
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function key32(a) { let n = 0n; for (const c of String(a)) { const d = B58.indexOf(c); if (d < 0) throw new RangeError('not an address'); n = n * 58n + BigInt(d); } const h = n.toString(16); if (h.length > 64) throw new RangeError('not an address'); return Buffer.from(h.padStart(64, '0'), 'hex'); }
const whole = (v, bits) => { const n = BigInt(v); if (n < 0n || n >> BigInt(bits)) throw new RangeError('that number doesn\'t fit'); return n; };
const TYPE = {
  str, key: key32, bool: (v) => Buffer.from([v ? 1 : 0]), u8: (v) => Buffer.from([Number(whole(v, 8))]), u32: (v) => u32(Number(whole(v, 32))), u64: (v) => u64(whole(v, 64)),
  u16: (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(Number(whole(v, 16))); return b; },
  str32: (v) => { const b = Buffer.from(String(v)); return Buffer.concat([u32(b.length), b]); }, // text with a 4-byte length
};
// { register: { ix, fields }, transfer: { ix, fields } }, or throws with the reason in plain words
function layout(text) {
  let j; try { j = JSON.parse(text || ''); } catch (_) { throw new Error('XERIS_SUBNET_IX is empty or isn\'t valid JSON'); }
  const out = {};
  for (const k of ['register', 'transfer']) {
    const v = typeof j?.[k] === 'number' ? { ix: j[k], fields: PROPOSED[k] } : j?.[k];
    if (!Number.isInteger(v?.ix) || v.ix <= 61 || v.ix > 99999) throw new Error(`${k}: the instruction number has to be above 61, because lower ones already mean something else`);
    if (!Array.isArray(v.fields) || !v.fields.length || v.fields.length > 12) throw new Error(`${k}: the list of fields is missing`);
    const fields = v.fields.map((f) => { const [name, type, more] = String(f).split(':'); if (more !== undefined || !VALUES[k].includes(name)) throw new Error(`${k}: "${f}" isn't a value we have. We have ${VALUES[k].join(', ')}`); if (!Object.hasOwn(TYPE, type || '')) throw new Error(`${k}: "${f}" needs a type: ${Object.keys(TYPE).join(', ')}`); return [name, type]; });
    if (new Set(fields.map((f) => f[0])).size !== fields.length) throw new Error(`${k}: a field is listed twice`);
    for (const m of MUST[k]) if (!fields.some((f) => f[0] === m)) throw new Error(`${k}: "${m}" is missing, and it isn't safe to send without it`);
    out[k] = { ix: v.ix, fields };
  }
  if (out.register.ix === out.transfer.ix) throw new Error('register and transfer can\'t have the same number');
  return out;
}
const encode = (l, values) => Buffer.concat([u32(l.ix), ...l.fields.map(([name, type]) => { if (values[name] === undefined || values[name] === null) throw new Error(`no value for ${name}`); return TYPE[type](values[name]); })]);
const current = () => { try { return layout(process.env.XERIS_SUBNET_IX); } catch (_) { return null; } };
const locked = () => { if (!native.ready()) throw new Error('Xeris has no subnets yet'); return current(); };
const native = {
  ready: () => process.env.CREATORS_NATIVE === 'on' && !!current(),
  register: (v) => { split(1n, v.bps); return encode(locked().register, v); },
  transfer: (v) => { split(v.amount, 0); return encode(locked().transfer, v); },
};
module.exports = { MAX_BPS, split, bpsOf, fresh, apply, layout, encode, native };
