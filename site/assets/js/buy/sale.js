// Reads the sale's state. In demo mode it answers from config; otherwise from /api.
import { LAUNCH } from './config.js';

async function getJSON(url) {
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

export async function saleStatus() {
  const base = { status: LAUNCH.status, opensAt: LAUNCH.opensAt, priceXrsPerTwax: LAUNCH.priceXrsPerTwax, sold: null, allocation: LAUNCH.publicAllocation, configured: !!LAUNCH.saleContractId };
  if (LAUNCH.mode === 'demo') return base;
  try { return { ...base, ...(await getJSON(`${LAUNCH.api}/sale/status`)) }; } catch (_) { return base; }
}

export async function capUsed(address) {
  if (LAUNCH.mode === 'demo') return LAUNCH.demo.alreadyBought;
  const j = await getJSON(`${LAUNCH.api}/sale/cap?address=${encodeURIComponent(address)}`);
  return Number(j.used) || 0;
}

/** price per TWAX in XRS for this mode, or null when not announced */
export function price(status) {
  if (LAUNCH.mode === 'demo') return 1 / LAUNCH.demo.rate;
  return status?.priceXrsPerTwax ?? LAUNCH.priceXrsPerTwax ?? null;
}
export const minOut = (twax) => twax * (1 - LAUNCH.slippageBps / 10000);
export const txUrl = (sig) => (LAUNCH.explorerTxUrl && sig ? LAUNCH.explorerTxUrl.replace('{sig}', encodeURIComponent(sig)) : null);
