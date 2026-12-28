// A complete private copy of the TWAX site for security testing: the real server code, a pretend Xeris,
// pretend wallets and one account for every role. Nothing here can reach the real site, the real
// storage or real money, so it can be attacked as hard as you like. Everything is gone when it stops.
//   npm run lab                          practice mode, as on the test site
//   npm run lab -- escrow                real-style deposits and escrow, on the pretend chain
//   npm run lab -- subnets               real-style subnets as well, as proposed to Xeris
//   npm run lab -- closed                exactly what the live site does today
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { Chain, wallet } from './fake-chain.mjs';
const require = createRequire(import.meta.url), X = 10n ** 9n, kind = process.argv[2] || 'practice', PORT = 3000;
if (process.env.VERCEL || process.env.KV_REST_API_URL) { console.log('The lab only runs on your own computer, without any real storage settings.'); process.exit(1); }
if (!['practice', 'escrow', 'subnets', 'closed'].includes(kind)) { console.log('Choose practice, escrow, subnets or closed.'); process.exit(1); }

// the pretend chain and its wallets
const chain = new Chain(), NAMES = ['creator', 'holder1', 'holder2', 'holder3', 'visitor', 'attacker', 'treasury', 'approver', 'ballot', 'dev', 'faucet'], W = Object.fromEntries(NAMES.map((n) => [n, wallet('lab-' + n)]));
const TW = { holder1: 40000000n, holder2: 9000000n, holder3: 3000000n, creator: 1000n, attacker: 50000n, faucet: 9000n };
chain.pace = 2500; for (const n of NAMES) chain.fund(W[n].a, 20000n * X, (TW[n] || 0n) * X);
chain.rows.push({ id: ++chain.row, signature: '1'.repeat(64), from: W.treasury.a, to: W.faucet.a, amount: 9000n * X, block_slot: chain.slot() - 9, status: 'confirmed', tx_type: 'token_transfer' });
if (kind === 'subnets') chain.governor = W.treasury.a;
const node = http.createServer((q, s) => chain.handle(q, s)); await new Promise((k) => node.listen(0, '127.0.0.1', k));
const N = `http://127.0.0.1:${node.address().port}`, SETUP = randomBytes(12).toString('hex');
Object.assign(process.env, { PORT: String(PORT), TWAX_ALLOW_LOCAL_NODE: '1', XERIS_MAINNET_RPC: N, XERIS_EXPLORER_API: N, OPS_MEMORY_STORE: '1', OPS_SECRET: randomBytes(32).toString('hex'), OPS_SETUP_CODE: SETUP, CRON_SECRET: randomBytes(16).toString('hex') });
if (kind === 'closed') process.env.VERCEL_ENV = 'production';
else { process.env.CREATORS_PAY = 'on'; if (kind !== 'practice') process.env.CREATORS_ESCROW = 'on'; if (kind === 'subnets') Object.assign(process.env, { CREATORS_NATIVE: 'on', XERIS_SUBNET_IX: '{"register":62,"transfer":63}' }); }

// a wallet for ordinary browsers, with a box to switch between the pretend people
const SCRIPT = `(() => {
  const names = ${JSON.stringify(NAMES)}, get = () => { try { return localStorage.getItem('lab-wallet') || 'creator'; } catch (_) { return 'creator'; } }, b64 = (u) => btoa(String.fromCharCode(...u)), raw = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const ask = (a, m) => fetch('/__lab/' + a, { method: 'POST', body: JSON.stringify({ w: get(), m }) }).then((r) => r.json()), yes = (t) => { if (!confirm('LAB WALLET: ' + get() + '\\n\\n' + t)) throw Object.assign(new Error('User rejected the request'), { code: 4001 }); };
  window.xeris = { isXeris: true, isConnected: false, publicKey: null,
    async connect() { const { address } = await ask('address'); this.isConnected = true; return { publicKey: (this.publicKey = { toString: () => address }) }; },
    async disconnect() { this.isConnected = false; this.publicKey = null; },
    async signMessage(m) { yes(new TextDecoder().decode(m)); return { signature: raw((await ask('sign', b64(m))).sig) }; },
    async signTransaction(t) { const s = t.serialize({ requireAllSignatures: false, verifySignatures: false }); yes('Sign this transaction?'); const out = new Uint8Array(s); out.set(raw((await ask('sign', b64(s.slice(65)))).sig), 1); return { signedTransaction: b64(out) }; } };
  addEventListener('DOMContentLoaded', () => { const s = document.createElement('select'); s.setAttribute('aria-label', 'Lab wallet'); s.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;background:#fff;color:#000;border:3px solid #d00;padding:8px;font:700 14px system-ui'; for (const n of names) s.add(new Option('LAB: ' + n, n, false, n === get())); s.onchange = () => { try { localStorage.setItem('lab-wallet', s.value); } catch (_) {} location.reload(); }; document.body.append(s); });
})();`;
globalThis.twaxLab = { async handle(p, u, req, res) {
  const out = (v, t = 'application/json') => { res.writeHead(200, { 'content-type': t, 'cache-control': 'no-store' }); res.end(typeof v === 'string' ? v : JSON.stringify(v)); };
  if (p === '/__lab/wallet.js') return out(SCRIPT, 'text/javascript');
  let b = ''; for await (const c of req) b += c; let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) {}
  const w = Object.hasOwn(W, j.w || '') ? W[j.w] : null;
  if (p === '/__lab/address' && w) return out({ address: w.a });
  if (p === '/__lab/sign' && w) return out({ sig: w.sign(Buffer.from(String(j.m || ''), 'base64')).toString('base64') });
  if (p === '/__lab/blocks') { chain.base += Math.min(5000, Math.max(1, Number(u.searchParams.get('n')) || 70)); return out({ slot: chain.slot() }); }
  if (p === '/__lab/held') { for (const [a, h] of Object.entries(await store.hashAll('fc:holds'))) await store.run('HSET', 'fc:holds', a, JSON.stringify({ ...h, since: h.since - 6e5 })); return out({}); } // pretends every holder has held for 10 minutes longer
  if (p === '/__lab/mode') { chain.mode = u.searchParams.get('m') || ''; return out({ mode: chain.mode }); }
  if (p === '/__lab/chain') return out({ slot: chain.slot(), xrs: Object.fromEntries(NAMES.map((n) => [n, String(chain.xrs.get(W[n].a) || 0n)])), twax: Object.fromEntries(NAMES.map((n) => [n, String(chain.twax.get(W[n].a) || 0n)])), tasks: [...chain.tasks.values()].map((t) => ({ ...t, reward: String(t.reward) })), subnets: Object.fromEntries(chain.subnets) });
  res.writeHead(404); res.end('{}');
} };
await import('./dev-server.mjs'); await new Promise((k) => setTimeout(k, 300));

// one account for every role, made through the same steps a person would use
const auth = require('../api/_lib/auth.js'), store = require('../api/_lib/store.js'), quiet = console.log, B = `http://localhost:${PORT}`;
console.log = (...a) => (String(a[0]).startsWith('{') ? undefined : quiet(...a)); const people = [];
class Person {
  async post(act, body) { const r = await fetch(`${B}/api/ops?do=${act}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-twax-ops': '1', origin: B, ...(this.jar ? { cookie: this.jar } : {}) }, body: JSON.stringify(body) }), j = await r.json(), c = r.headers.getSetCookie(); if (c.length) this.jar = c.map((x) => x.split(';')[0]).join('; '); if (!j.ok) throw new Error(`${act}: ${j.error}`); return j; }
  code() { for (const k of [...store._mem.keys()]) if (/:totp:|:rl:/.test(k)) store._mem.delete(k); return auth.totp(this.secret, Math.floor(Date.now() / 30000)); }
  async join(name, role, start, body) { const s = await this.post(start + '-start', body); this.secret = s.secret; this.name = name; this.role = role; this.pw = randomBytes(9).toString('base64url') + ' lab pass'; await this.post(start + '-finish', { ticket: s.ticket, username: name, password: this.pw, code: this.code() }); people.push(this); return this; }
}
const boss = await new Person().join('lab-admin', 'admin', 'setup', { setupCode: SETUP });
for (const role of ['admin', 'finance', 'operator', 'viewer']) { const { token } = await boss.post('invite', { role, code: boss.code() }); await new Person().join(role === 'admin' ? 'lab-admin2' : `lab-${role}`, role, 'invite', { token }); }
await store.run('SET', 'wallets', JSON.stringify({ treasury: W.treasury.a })); await store.run('SET', 'cr:addr', JSON.stringify({ ballot: W.ballot.a, dev: W.dev.a, approver: W.approver.a })); boss.code();

console.log(`
TWAX SECURITY LAB, ${kind} mode. Everything here is pretend.

  Site        ${B}/creators
  Faucet      ${B}/faucet    (connect the 'faucet' wallet on the dashboard's Faucet tab first)
  Dashboard   ${B}/ops       (use Chrome or Firefox: the sign-in cookie needs a secure address or localhost)

  Accounts    username         password                 authenticator key
${people.map((p) => `              ${p.name.padEnd(16)} ${p.pw.padEnd(24)} ${p.secret}`).join('\n')}

  Pretend wallets: use the red box at the bottom left of any page to switch between them.
  Move the chain on:       ${B}/__lab/blocks?n=70
  Skip the 7 days:         ${B}/__lab/held
  Look at the chain:       ${B}/__lab/chain
  Break the chain:         ${B}/__lab/mode?m=down   (also nohistory, noblocks, lost, vague, drop, refuse, empty. Leave m empty to mend it)

  /__lab/ and the red box exist only here, not on the real site, so findings about them don't count.
  Stop with Ctrl+C.
`);
