// Talking to the Xeris Wallet app. It adds `window.xeris` to pages opened in its own browser.
// Its key never reaches our pages: we hand it a message or a transaction, and the owner confirms or
// rejects it in the wallet. Used by the dashboard and the Creators page.
export const findWallet = () => window.xeris || (window.solana?.isXeris ? window.solana : null);
export const isNo = (e) => { const t = String(e?.message || e); return !/never signs|unsupported|nothing was signed|not supported/i.test(t) && (e?.code === 4001 || /user (rejected|denied|declined|cancel)|cancel/i.test(t)); };
export function toBytes(v) { // wallets answer in a few shapes
  let x = v?.signature ?? v; if (x?.type === 'Buffer') x = x.data;
  if (typeof x === 'string') { const t = B58.test(x) ? unb58(x) : Uint8Array.from(atob(x), (c) => c.charCodeAt(0)); return t; }
  return x?.length === 64 ? Uint8Array.from(x) : x && typeof x === 'object' && Object.keys(x).length === 64 ? Uint8Array.from(Object.values(x)) : new Uint8Array();
}
const B58 = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/, ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function unb58(t) { let n = 0n; for (const c of t) n = n * 58n + BigInt(ALPHA.indexOf(c)); const o = []; while (n) { o.unshift(Number(n & 255n)); n >>= 8n; } for (const c of t) { if (c !== '1') break; o.unshift(0); } return Uint8Array.from(o); }
export function toB58(b) { let n = 0n; for (const x of b) n = n * 256n + BigInt(x); let o = ''; while (n) { o = ALPHA[Number(n % 58n)] + o; n /= 58n; } for (const x of b) { if (x) break; o = '1' + o; } return o; }
export const b64 = (u) => btoa(String.fromCharCode(...u));
let web3;
export const loadWeb3 = () => (web3 ||= new Promise((ok, no) => { const t = document.createElement('script'); t.src = '/assets/vendor/solana-web3-1.98.4.min.js'; t.onload = () => ok(window.solanaWeb3); t.onerror = () => { web3 = null; no(new Error('A needed file didn\'t load. Nothing was sent. Try again.')); }; document.head.append(t); }));
export const shape = (v) => { try { return v && typeof v === 'object' ? `object with ${Object.keys(v).slice(0, 12).join(', ')}` : typeof v; } catch (_) { return 'unreadable'; } };
// Wallets hand back a signed transaction in different forms. Returns its bytes, or null.
export function signedBytes(v, tx) {
  const list = (x) => { if (x?.type === 'Buffer') x = x.data; const u = x instanceof Uint8Array || Array.isArray(x) ? Uint8Array.from(x) : x && typeof x === 'object' && '0' in x ? Uint8Array.from(Object.values(x)) : null; return u; };
  const size = 65 + tx.serializeMessage().length; // we know how long the right answer is
  const whole = (u) => (u && u.length === size && u[0] === 1 && u.subarray(1, 65).some(Boolean) ? u : null);
  const text = (t) => { // base64, hex or base58: whichever gives a transaction of the right size
    for (const read of [() => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), () => Uint8Array.from(t.match(/../g), (h) => parseInt(h, 16)), () => (/^[1-9A-HJ-NP-Za-km-z]+$/.test(t) ? unb58(t) : null)]) { try { const u = whole(read()); if (u) return u; } catch (_) {} }
    return null;
  };
  const join = (sig) => { const m = tx.serializeMessage(), u = new Uint8Array(65 + m.length); u[0] = 1; u.set(sig, 1); u.set(m, 65); return u; };
  for (const c of [v, v?.signedTransaction, v?.signedTx, v?.transaction, v?.rawTransaction, v?.serializedTransaction, v?.tx, v?.tx_base64, v?.result]) {
    if (!c) continue;
    let u = null;
    if (typeof c === 'string') u = text(c);
    else if (typeof c.serialize === 'function') { try { u = whole(Uint8Array.from(c.serialize({ requireAllSignatures: false, verifySignatures: false }))); } catch (_) {} }
    else u = whole(list(c));
    if (u) return u;
  }
  for (const c of [v?.signature, v?.signatures?.[0]?.signature, v?.signatures?.[0], v, tx.signature]) { // only the signature
    if (!c) continue;
    try { const u = toBytes(c); if (u.length === 64 && u.some(Boolean)) return join(u); } catch (_) {}
  }
  return null;
}
