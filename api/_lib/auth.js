// Sign-in for the operations dashboard: password + authenticator code, server-side sessions,
// roles, single-use invites. Uses only Node's own crypto.
const c = require('node:crypto');
const { promisify } = require('node:util');
const store = require('./store');
const scrypt = promisify(c.scrypt);

const SECRET = process.env.OPS_SECRET || '';
const SETUP = process.env.OPS_SETUP_CODE || '';
const secretOk = () => SECRET.length >= 32;
const setupOk = () => SETUP.length >= 16;
const key = (use) => Buffer.from(c.hkdfSync('sha256', SECRET, 'twax-ops-v1', use, 32));
const sha = (s) => c.createHash('sha256').update(s).digest('hex');
const same = (a, b) => c.timingSafeEqual(c.createHash('sha256').update(String(a)).digest(), c.createHash('sha256').update(String(b)).digest());

const ROLES = {
  viewer: { name: 'Viewer', can: [] },
  operator: { name: 'Operator', can: ['propose', 'pause', 'activity'] },
  finance: { name: 'Finance approver', can: ['propose', 'approve', 'policy', 'pause', 'resume', 'activity'] },
  admin: { name: 'Administrator', can: ['propose', 'approve', 'policy', 'pause', 'resume', 'activity', 'team', 'solo'] }, // solo: acts without a second person
};
const can = (user, what) => !!ROLES[user?.role]?.can.includes(what);

/* ---- sealed values (AES-256-GCM) ---- */
function seal(obj, use) {
  const iv = c.randomBytes(12);
  const e = c.createCipheriv('aes-256-gcm', key(use), iv);
  const body = Buffer.concat([e.update(JSON.stringify(obj)), e.final()]);
  return Buffer.concat([iv, e.getAuthTag(), body]).toString('base64url');
}
function open(s, use) {
  try {
    const b = Buffer.from(String(s), 'base64url');
    const d = c.createDecipheriv('aes-256-gcm', key(use), b.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString());
  } catch (_) { return null; }
}

/* ---- passwords ---- */
const COST = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
// the server secret is mixed in, so a copy of the database alone can't be used to guess passwords
const pepper = (pw) => c.createHmac('sha256', key('password')).update(pw.normalize('NFKC')).digest();
async function hashPassword(pw) {
  const salt = c.randomBytes(16);
  return `${salt.toString('base64url')}.${(await scrypt(pepper(pw), salt, 32, COST)).toString('base64url')}`;
}
async function checkPassword(pw, saved) {
  const [s, h] = String(saved || `${'A'.repeat(22)}.${'A'.repeat(43)}`).split('.');
  const got = await scrypt(pepper(pw), Buffer.from(s, 'base64url'), 32, COST);
  const want = Buffer.from(h, 'base64url');
  return want.length === 32 && c.timingSafeEqual(got, want) && !!saved;
}
function passwordProblem(pw, username) {
  if (typeof pw !== 'string' || pw.length < 12) return 'Use at least 12 characters for the password.';
  if (pw.length > 200) return 'Keep the password under 200 characters.';
  if (username && pw.toLowerCase().includes(username)) return 'The password can\'t contain the username.';
  if (new Set(pw).size < 6 || /^(password|twax|qwerty|123456|letmein|admin)/i.test(pw)) return 'That password is too easy to guess.';
  return null;
}

/* ---- authenticator codes (TOTP, RFC 6238) ---- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32(buf) { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]; return out; }
function unb32(s) { let bits = ''; for (const ch of s) bits += B32.indexOf(ch).toString(2).padStart(5, '0'); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); }
function totp(secret, step) {
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step));
  const h = c.createHmac('sha1', unb32(secret)).update(m).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const newTotp = () => b32(c.randomBytes(20));
function matchStep(secret, code, now = Date.now()) {
  const s = Math.floor(now / 30000);
  if (!/^\d{6}$/.test(String(code || ''))) return null;
  for (const d of [0, -1, 1]) if (same(totp(secret, s + d), code)) return s + d;
  return null;
}
// each code works once
async function useCode(user, code) {
  const secret = open(user.totp, 'totp:' + user.id);
  const step = secret && matchStep(secret, code);
  if (!step) return false;
  return !!(await store.run('SET', `totp:${user.id}:${step}`, '1', 'NX', 'EX', 180));
}

/* ---- users ---- */
const cleanName = (s) => String(s || '').trim().toLowerCase();
const NAME = /^[a-z0-9][a-z0-9_.-]{2,31}$/;
const getUser = async (id) => { const s = await store.run('HGET', 'users', id); try { return s ? JSON.parse(s) : null; } catch (_) { return null; } };
const publicUser = (u) => ({ id: u.id, role: u.role, roleName: ROLES[u.role]?.name, can: ROLES[u.role]?.can || [], createdAt: u.createdAt });

/* ---- sessions ---- */
const COOKIE = '__Host-twax_ops';
const IDLE = 30 * 60, MAX = 8 * 3600;
// Remembers a browser that has signed in before. It can't sign anyone in. It only means strangers who
// keep guessing a username can't lock its real owner out.
const DEVICE = '__Host-twax_dev';
const knownDevice = (req, id) => { const d = readCookie(req, DEVICE), o = d && open(d, 'device'); return o?.u === id && Date.now() - o.at < 180 * 864e5 ? sha(d).slice(0, 32) : null; };
const cookie = (v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
function readCookie(req, name = COOKIE) {
  for (const p of String(req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === name) return p.slice(i + 1).trim(); }
  return null;
}
async function startSession(res, user) {
  const token = c.randomBytes(32).toString('base64url');
  await store.run('SET', 'sess:' + sha(token), JSON.stringify({ u: user.id, v: user.ver, at: Date.now(), seen: Date.now() }), 'EX', IDLE);
  res.setHeader('Set-Cookie', [cookie(token, MAX), `${DEVICE}=${seal({ u: user.id, at: Date.now() }, 'device')}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${180 * 86400}`]);
}
async function currentUser(req, touch = true) {
  const token = readCookie(req);
  if (!token || token.length !== 43) return null;
  const k = 'sess:' + sha(token);
  const s = await store.getObj(k);
  if (!s) return null;
  if (Date.now() - s.at > MAX * 1000) { await store.run('DEL', k); return null; }
  const user = await getUser(s.u);
  if (!user || user.ver !== s.v) { await store.run('DEL', k); return null; } // role changed, removed or signed out everywhere
  if (touch && Date.now() - s.seen > 60000) await store.run('SET', k, JSON.stringify({ ...s, seen: Date.now() }), 'EX', IDLE);
  return user;
}
async function endSession(req, res) {
  const token = readCookie(req);
  if (token) await store.run('DEL', 'sess:' + sha(token));
  res.setHeader('Set-Cookie', cookie('', 0));
}

// names the current sign-in without revealing its token
const sessionId = (req) => sha('link:' + readCookie(req)).slice(0, 40);

module.exports = { knownDevice, hasCookie: (req) => !!readCookie(req), sessionId, ROLES, can, seal, open, sha, same, secretOk, setupOk, setupMatches: (v) => setupOk() && same(v, SETUP), hashPassword, checkPassword, passwordProblem, newTotp, totp, matchStep, useCode, cleanName, NAME, getUser, publicUser, startSession, currentUser, endSession, newId: (n = 9) => c.randomBytes(n).toString('base64url') };
