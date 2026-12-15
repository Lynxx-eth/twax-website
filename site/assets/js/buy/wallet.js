// Wallet adapters. The site never holds keys: the user's wallet signs everything.
import { LAUNCH } from './config.js';

export class WalletError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');
export { short };

/* Practice wallet: behaves like a wallet, touches nothing real. */
export class DemoWallet {
  kind = 'demo';
  address = null;
  async connect() {
    await wait(900);
    const abc = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    this.address = 'Demo' + Array.from({ length: 40 }, () => abc[(Math.random() * abc.length) | 0]).join('');
    return this.address;
  }
  async disconnect() { this.address = null; }
  async balanceXrs() { await wait(400); return LAUNCH.demo.balanceXrs; }
  async buy({ xrs }) {
    await wait(2200);
    if (xrs > LAUNCH.demo.balanceXrs) throw new WalletError('FUNDS', 'Not enough XRS in this wallet.');
    return { signature: 'practice_' + Math.random().toString(36).slice(2, 12), practice: true };
  }
  async confirm() { await wait(1200); return true; }
}

/* Real Xeris wallet through the official SDK (loaded only when needed). */
export class XerisWallet {
  kind = 'xeris';
  address = null;
  dapp = null;
  static provider() {
    if (typeof window === 'undefined') return null;
    if (window.xeris) return window.xeris;
    if (window.solana && window.solana.isXeris) return window.solana; // never fall back to other Solana wallets
    return null;
  }
  async connect() {
    let p = XerisWallet.provider();
    if (!p) { await wait(1500); p = XerisWallet.provider(); }
    if (!p) throw new WalletError('NO_WALLET', 'No Xeris wallet found in this browser.');
    const mod = await import('../../vendor/xeris-sdk.esm.js');
    const { XerisDApp } = mod.default || mod;
    const base = location.origin + LAUNCH.api + '/xeris';
    this.dapp = new XerisDApp({ rpcUrl: base + '/rpc', explorerUrl: base + '/explorer' });
    try {
      const r = await this.dapp.connect();
      this.address = r.publicKey;
    } catch (e) {
      throw new WalletError(isReject(e) ? 'REJECTED' : 'CONNECT', isReject(e) ? 'You declined the connection in your wallet.' : 'The wallet could not connect. Try again.');
    }
    return this.address;
  }
  async disconnect() { try { await this.dapp?.disconnect(); } catch (_) {} this.address = null; }
  async balanceXrs() { const l = await this.dapp.getBalance(); return Number(l) / 1e9; }
  async buy({ xrs, minTwax }) {
    if (!LAUNCH.saleContractId) throw new WalletError('NOT_CONFIGURED', 'The sale contract is not set yet.');
    try {
      // Argument names must match the audited sale contract.
      return await this.dapp.callContract(LAUNCH.saleContractId, LAUNCH.saleMethod, {
        xrs_amount: Math.round(xrs * 1e9),
        min_twax_out: Math.floor(minTwax),
      });
    } catch (e) {
      if (isReject(e)) throw new WalletError('REJECTED', 'You declined the transaction in your wallet. Nothing was sent.');
      throw new WalletError('SEND', 'The transaction could not be sent. Nothing was bought.');
    }
  }
  // poll the explorer until the transaction shows up as confirmed
  async confirm(signature, timeoutMs = 60000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try {
        const tx = await this.dapp.getTransaction(signature);
        if (tx && (tx.status === 'success' || tx.confirmed || tx.slot)) {
          if (tx.err || tx.status === 'failed') throw new WalletError('FAILED', 'The transaction failed on-chain. Nothing was bought.');
          return true;
        }
      } catch (e) { if (e instanceof WalletError) throw e; }
      await wait(2000);
    }
    throw new WalletError('TIMEOUT', 'No confirmation yet. Check your wallet history before trying again.');
  }
}

export function makeWallet() { return LAUNCH.mode === 'demo' ? new DemoWallet() : new XerisWallet(); }
function isReject(e) { return e && (e.code === 4001 || /reject|denied|declin|cancel/i.test(String(e.message || e))); }
function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
