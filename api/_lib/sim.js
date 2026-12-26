// Buyback simulator. Works in whole base units (BigInt), so nothing is lost to rounding.
// It only calculates.
const tx = require('./tx');
const { ENV } = require('./xeris');
const NET_FEE = 1_000_000n; // 0.001 XRS, the flat Xeris network fee
const BPS = 10_000n;

function parseUnits(v, dec = 9) {
  // a comma is only accepted between thousands. "0,5" is refused, because reading it as 5 would be ten times too much
  let s = String(v ?? '').replace(/\s/g, ''); if (s.includes(',')) { if (!/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) return null; s = s.replace(/,/g, ''); }
  if (!new RegExp(`^\\d{1,12}(\\.\\d{1,${dec}})?$`).test(s)) return null;
  const [a, b = ''] = s.split('.');
  return BigInt(a) * 10n ** BigInt(dec) + BigInt(b.padEnd(dec, '0'));
}
function fmt(v, dec = 9) {
  const s = v.toString().padStart(dec + 1, '0');
  return `${s.slice(0, -dec)}.${s.slice(-dec)}`.replace(/\.?0+$/, '');
}
const pctToBps = (p) => { const n = Number(p); return Number.isFinite(n) && n >= 0 && n <= 100 ? BigInt(Math.round(n * 100)) : null; };

// The constant-product formula the Xeris pool uses. rx = XRS in the pool, rt = TWAX in the pool.
function quote({ amount, rx, rt, feeBps }) {
  const fee = (amount * BigInt(feeBps)) / BPS;
  const net = amount - fee;
  const out = (rt * net) / (rx + net);
  const spot = Number(rx) / Number(rt);
  return {
    fee, out,
    effectivePrice: Number(amount) / Number(out),
    spotPrice: spot,
    impactPct: (Number(net) / Number(rx + net)) * 100,
    priceMovePct: ((Number(rx + amount) / Number(rt - out)) / spot - 1) * 100,
  };
}

const POLICY = {
  perTradeXrs: { label: 'Most to spend in one buyback', unit: 'XRS' },
  dailyXrs: { label: 'Most to spend in 24 hours', unit: 'XRS' },
  weeklyXrs: { label: 'Most to spend in 7 days', unit: 'XRS' },
  maxSlippagePct: { label: 'Highest slippage allowed', unit: '%' },
  maxImpactPct: { label: 'Highest price impact allowed', unit: '%' },
  minPoolXrs: { label: 'Pool must hold at least', unit: 'XRS' },
  cooldownHours: { label: 'Wait between buybacks', unit: 'hours' },
  maxTwaxMove: { label: 'Most to burn or give away at once', unit: 'TWAX' },
};
// The preset rules. They apply until someone saves their own. The owner decides the real ones.
const PRESET = { perTradeXrs: '5000', dailyXrs: '10000', weeklyXrs: '30000', maxSlippagePct: 1, maxImpactPct: 0.5, minPoolXrs: '1000000', cooldownHours: 12, maxTwaxMove: '5000000' };
function cleanPolicy(p) {
  const out = {};
  for (const [k, d] of Object.entries(POLICY)) {
    const raw = String(p?.[k] ?? '').replace(/\s/g, ''); // commas are judged below: "0,5" must never become 5
    if (d.unit === 'XRS' || d.unit === 'TWAX') { const v = parseUnits(raw); if (v === null || (v === 0n && k !== 'minPoolXrs')) return { error: `${d.label}: enter an amount of ${d.unit} above zero.` }; out[k] = fmt(v); }
    else { const n = Number(raw); const max = d.unit === '%' ? 50 : 720; if (raw === '' || !Number.isFinite(n) || n < 0 || n > max) return { error: `${d.label}: enter a number from 0 to ${max}.` }; out[k] = n; }
  }
  const [t, d, w] = ['perTradeXrs', 'dailyXrs', 'weeklyXrs'].map((k) => parseUnits(out[k]));
  if (t > d || d > w) return { error: 'One buyback can\'t be above the 24-hour limit, and the 24-hour limit can\'t be above the 7-day limit.' };
  return { policy: out };
}

// history: approved simulations, [{ amountXrs, at }]
function simulate({ amountXrs, slippagePct, pool, official, policy, history = [], treasury, paused, now = Date.now() }) {
  const amount = parseUnits(amountXrs);
  const slip = pctToBps(slippagePct);
  if (amount === null || amount === 0n) return { error: 'Enter how much XRS to spend, like 1,000.' };
  if (slip === null || slip > 5000n) return { error: 'Enter a slippage from 0 to 50%.' };
  if (!pool?.ok) return { error: 'The TWAX pool can\'t be read right now, so there is no safe quote. Try again in a minute.' };
  const q = quote({ amount, rx: pool.rx, rt: pool.rt, feeBps: pool.feeBps });
  if (q.out <= 0n) return { error: 'That amount is too small to buy any TWAX.' };
  const minOut = (q.out * (BPS - slip)) / BPS;
  const checks = [];
  const add = (id, label, state, detail) => checks.push({ id, label, state, detail });
  const X = (v) => `${Number(fmt(v)).toLocaleString('en-US', { maximumFractionDigits: Number(fmt(v)) >= 1000 ? 0 : 4 })} XRS`;

  add('pause', 'Buybacks are not paused', paused ? 'fail' : 'pass', paused ? 'Someone paused buybacks.' : 'No pause is active.');
  add('pool', 'Right token and pool', 'pass', 'Token and pool IDs match TWAX exactly.');
  if (official?.out) {
    const diff = Math.abs(Number(q.out - official.out) / Number(official.out)) * 100;
    add('quote', 'Matches the official Xeris quote', diff <= 0.1 ? 'pass' : 'fail', diff <= 0.1 ? 'Our result and the Xeris node agree.' : `Our result is ${diff.toFixed(2)}% away from the Xeris node.`);
  } else add('quote', 'Matches the official Xeris quote', 'unknown', 'The Xeris node gave no quote to compare with.');

  if (!policy) add('policy', 'Rules approved', 'unknown', 'No spending rules have been saved yet, so limits can\'t be checked.');
  else {
    const P = Object.fromEntries(['perTradeXrs', 'dailyXrs', 'weeklyXrs', 'minPoolXrs'].map((k) => [k, parseUnits(policy[k])]));
    const spent = (ms) => history.filter((h) => now - h.at < ms).reduce((s, h) => s + parseUnits(h.amountXrs), 0n);
    const d = spent(864e5) + amount, w = spent(7 * 864e5) + amount;
    const t = (id, label, ok, detail) => add(id, label, ok ? 'pass' : 'fail', detail);
    t('perTrade', 'Size of this buyback', amount <= P.perTradeXrs, `${X(amount)} of ${X(P.perTradeXrs)} allowed`);
    t('daily', 'Last 24 hours', d <= P.dailyXrs, `${X(d)} of ${X(P.dailyXrs)} with this one`);
    t('weekly', 'Last 7 days', w <= P.weeklyXrs, `${X(w)} of ${X(P.weeklyXrs)} with this one`);
    t('slippage', 'Slippage', slip <= pctToBps(policy.maxSlippagePct), `${Number(slip) / 100}% of ${policy.maxSlippagePct}% allowed`);
    t('impact', 'Price impact', q.impactPct <= policy.maxImpactPct, `${q.impactPct.toFixed(2)}% of ${policy.maxImpactPct}% allowed`);
    t('liquidity', 'Pool size', pool.rx >= P.minPoolXrs, `Pool holds ${X(pool.rx)}, minimum ${X(P.minPoolXrs)}`);
    const last = Math.max(0, ...history.map((h) => h.at)), wait = last + policy.cooldownHours * 36e5 - now;
    t('cooldown', 'Time since the last one', !last || wait <= 0, !last ? 'No earlier buyback.' : wait > 0 ? `Wait ${Math.ceil(wait / 6e4)} more minutes.` : 'Enough time has passed.');
  }
  if (!treasury?.set) add('treasury', 'Treasury can pay', 'unknown', 'No treasury wallet has been set.');
  else if (treasury.xrs == null) add('treasury', 'Treasury can pay', 'unknown', 'The treasury balance can\'t be read right now.');
  else {
    const wrapped = treasury.wrapped ?? 0n, toWrap = amount > wrapped ? amount - wrapped : 0n;
    add('treasury', 'Treasury can pay', treasury.xrs >= toWrap + NET_FEE ? 'pass' : 'fail', `Treasury holds ${X(treasury.xrs)}${wrapped ? `, plus ${X(wrapped)} wrapped` : ''}`);
  }

  const verdict = checks.some((k) => k.state === 'fail') ? 'blocked' : checks.some((k) => k.state === 'unknown') ? 'incomplete' : 'clear';
  return {
    result: {
      amountXrs: fmt(amount), slippagePct: Number(slip) / 100,
      twaxOut: fmt(q.out), minTwaxOut: fmt(minOut), poolFeeXrs: fmt(q.fee), networkFeeXrs: fmt(NET_FEE), totalXrs: fmt(amount + NET_FEE),
      spotPriceXrs: q.spotPrice, effectivePriceXrs: q.effectivePrice, impactPct: q.impactPct, priceMovePct: q.priceMovePct,
      usd: pool.xrsUsd ? Number(fmt(amount)) * pool.xrsUsd : null,
      supplyPct: (Number(q.out) / 1e18) * 100,
      checks, verdict, quotedAt: now, validForSec: 30, live: false,
    },
  };
}

const MOST = 200; // holders in one giveaway
const verdictOf = (checks) => (checks.some((k) => k.state === 'fail') ? 'blocked' : checks.some((k) => k.state === 'unknown') ? 'incomplete' : 'clear');
const T = (v) => `${Number(fmt(v)).toLocaleString('en-US', { maximumFractionDigits: 0 })} TWAX`;
// checks shared by burning and giving away
function moveChecks({ amount, policy, treasury, paused, word, fees }) {
  const c = [{ id: 'pause', label: 'Nothing is paused', state: paused ? 'fail' : 'pass', detail: paused ? 'Someone pressed pause.' : 'No pause is active.' }];
  const cap = policy?.maxTwaxMove == null ? null : parseUnits(policy.maxTwaxMove);
  c.push(cap === null ? { id: 'cap', label: `Limit for one ${word}`, state: 'unknown', detail: 'No limit has been saved yet.' }
    : { id: 'cap', label: `Limit for one ${word}`, state: amount <= cap ? 'pass' : 'fail', detail: `${T(amount)} of ${T(cap)} allowed` });
  if (!treasury?.set) c.push({ id: 'treasury', label: 'Treasury holds enough TWAX', state: 'unknown', detail: 'No treasury wallet has been set.' });
  else if (treasury.twax == null) c.push({ id: 'treasury', label: 'Treasury holds enough TWAX', state: 'unknown', detail: 'The treasury balance can\'t be read right now.' });
  else c.push({ id: 'treasury', label: 'Treasury holds enough TWAX', state: treasury.twax >= amount ? 'pass' : 'fail', detail: `Treasury holds ${T(treasury.twax)}` });
  if (treasury?.set && treasury.xrs != null) c.push({ id: 'fees', label: 'Treasury can pay the network fee', state: treasury.xrs >= fees ? 'pass' : 'fail', detail: `Needs ${fmt(fees)} XRS, holds ${fmt(treasury.xrs)} XRS` });
  return c;
}
function burn({ amountTwax, supply, now = Date.now(), ...x }) {
  const amount = parseUnits(amountTwax);
  if (amount === null || amount === 0n) return { error: 'Enter how much TWAX to burn, like 100,000.' };
  if (supply == null) return { error: 'The TWAX supply can\'t be read right now. Try again in a minute.' };
  if (amount >= supply) return { error: 'That is more TWAX than exists.' };
  const checks = moveChecks({ amount, word: 'burn', fees: NET_FEE, ...x });
  return { result: { kind: 'burn', amountTwax: fmt(amount), supplyBefore: fmt(supply), supplyAfter: fmt(supply - amount), supplyPct: (Number(amount) / Number(supply)) * 100, networkFeeXrs: fmt(NET_FEE), checks, verdict: verdictOf(checks), quotedAt: now, live: false } };
}
function giveaway({ amountTwax, mode, minHold, batch, holders, exclude = [], now = Date.now(), ...x }) {
  const amount = parseUnits(amountTwax), min = parseUnits(String(minHold ?? '').trim() || '0');
  if (amount === null || amount === 0n) return { error: 'Enter how much TWAX to give away, like 100,000.' };
  if (min === null) return { error: 'Enter the smallest holding that counts, or leave it empty.' };
  if (!['equal', 'share'].includes(mode)) return { error: 'Choose how to split it.' };
  if (!holders?.ok) return { error: 'The full holder list can\'t be read right now. Try again in a minute.' };
  const skip = new Set(exclude.filter(Boolean));
  const list = holders.list.filter((h) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(h.address) && !skip.has(h.address) && h.balance > 0n && h.balance >= min);
  if (!list.length) return { error: 'No holder has that much TWAX. Lower the smallest holding.' };
  const total = list.reduce((s, h) => s + h.balance, 0n), n = BigInt(list.length);
  const out = list.map((h) => ({ address: h.address, amount: mode === 'equal' ? amount / n : (amount * h.balance) / total })).filter((h) => h.amount > 0n);
  if (!out.length) return { error: 'That amount is too small to split between everyone.' };
  if (out.length > MOST) return { error: `That's ${out.length.toLocaleString('en-US')} holders, and the wallet has to confirm each one. Raise the smallest holding to get to ${MOST} or fewer.` };
  const sent = out.reduce((s, h) => s + h.amount, 0n);
  const sorted = [...out].sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : a.address < b.address ? -1 : 1));
  const parts = sorted.map((h) => ({ to: h.address, amount: h.amount }));
  const each = Number(batch) === 7 ? 7 : 1; // one holder per confirmation is what Xeris's own kit does
  const txs = BigInt(tx.giveaway({ from: ENV.creator, parts, each }).length); // how many times the wallet has to confirm
  const checks = moveChecks({ amount, word: 'giveaway', fees: txs * NET_FEE, ...x });
  const top = Number((sorted.slice(0, 5).reduce((s, h) => s + h.amount, 0n) * 10000n) / sent) / 100;
  return { parts, result: { kind: 'give', amountTwax: fmt(amount), mode, batch: String(each), minHold: fmt(min), holders: holders.list.length, people: out.length, skipped: holders.list.length - out.length, sentTwax: fmt(sent), leftTwax: fmt(amount - sent), biggest: fmt(sorted[0].amount), smallest: fmt(sorted[sorted.length - 1].amount), top5Pct: top,
    sample: sorted.slice(0, 5).map((h) => ({ address: h.address, amount: fmt(h.amount) })), listHash: require('node:crypto').createHash('sha256').update(out.map((h) => `${h.address}:${h.amount}`).sort().join('\n')).digest('hex'),
    transactions: Number(txs), networkFeeXrs: fmt(txs * NET_FEE), checks, verdict: verdictOf(checks), quotedAt: now, live: false } };
}
module.exports = { parseUnits, fmt, quote, simulate, burn, giveaway, cleanPolicy, POLICY, PRESET };
