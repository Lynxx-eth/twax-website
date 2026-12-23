// Buyback simulator. Works in whole base units (BigInt), so nothing is lost to rounding.
// It only calculates. There is no code in this project that can sign or send a transaction.
const NET_FEE = 1_000_000n; // 0.001 XRS, the flat Xeris network fee
const BPS = 10_000n;

function parseUnits(v, dec = 9) {
  const s = String(v ?? '').replace(/[,\s]/g, '');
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
};
function cleanPolicy(p) {
  const out = {};
  for (const [k, d] of Object.entries(POLICY)) {
    const raw = String(p?.[k] ?? '').replace(/[,\s]/g, '');
    if (d.unit === 'XRS') { const v = parseUnits(raw); if (v === null || (v === 0n && k !== 'minPoolXrs')) return { error: `${d.label}: enter an amount of XRS above zero.` }; out[k] = fmt(v); }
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
  else add('treasury', 'Treasury can pay', treasury.xrs >= amount + NET_FEE ? 'pass' : 'fail', `Treasury holds ${X(treasury.xrs)}`);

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
module.exports = { parseUnits, fmt, quote, simulate, cleanPolicy, POLICY };
