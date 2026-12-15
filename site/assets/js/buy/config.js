// ─────────────────────────────────────────────────────────────────────────────
// TWAX launch settings: the one file to edit when the sale goes live.
//
//   mode 'demo'     Practice run. No wallet, no chain, nothing is bought.
//   mode 'testnet'  Real wallet + Xeris testnet + test XRS. Needs saleContractId.
//   mode 'mainnet'  Real money. Only switch on after the sale contract is
//                   deployed, independently audited and legally cleared.
//
// When saleContractId is set, the page reads the live sale status from the
// contract (through /api/sale/status) and these values become fallbacks.
// ─────────────────────────────────────────────────────────────────────────────
export const LAUNCH = {
  mode: 'demo',
  status: 'not-open',          // 'not-open' | 'live' | 'paused' | 'sold-out' | 'ended'
  opensAt: null,               // ISO time, e.g. '2027-03-01T15:00:00Z'. null = not announced
  capPerWallet: 210000,        // 1% of 21,000,000. Enforced by the sale contract, shown here.
  publicAllocation: 8400000,   // TWAX offered through the public launch
  acceptedAsset: 'XRS',
  priceXrsPerTwax: null,       // set when the price (or price formula) is announced
  saleContractId: null,        // Xeris contract id of the TWAX launch contract
  saleMethod: 'buy',           // contract method name; must match the audited contract
  twaxTokenId: null,
  slippageBps: 100,            // 1% default slippage limit
  explorerTxUrl: null,         // e.g. 'https://explorer.xerisweb.com/tx/{sig}'
  api: '/api',
  // practice-run values (demo mode only). The rate is made up and is NOT a launch price.
  demo: { rate: 100, balanceXrs: 5000, alreadyBought: 0 },
};
