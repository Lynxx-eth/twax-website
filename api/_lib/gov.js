// The rules of the creator economy. Pure functions only: no network, no storage, no clock.
// Anyone can run this file (or tools/recount.mjs) to check a result for themselves.
const c = require('node:crypto');

/* ---- which version of the system is running ----
   closed   production, until everything below is ready
   practice the preview site: deposits and fees are pretend, votes are real tiny payments on Xeris
   live     production only, and only when CREATORS_MODE is "live" in Vercel */
function mode() {
  if (process.env.VERCEL_ENV === 'production') return process.env.CREATORS_MODE === 'live' ? 'live' : 'closed';
  return 'practice';
}
// Set in Vercel only, so nobody can flip them from the dashboard.
const switches = () => ({
  escrow: process.env.CREATORS_ESCROW === 'on', // deposits really go into the Xeris task escrow
  pay: process.env.CREATORS_PAY === 'on', // taxed payments really move XRS
  split: process.env.CREATORS_SPLIT === 'on', // fee and payment in one transaction. The wallet must allow it
  native: process.env.CREATORS_NATIVE === 'on', // Xeris has subnets of its own
});

const LAMPORTS = 10n ** 9n;
const FIELDS = {
  depositXrs: { label: 'Deposit to apply', unit: 'XRS', min: 1, max: 1000000, dp: 0 },
  votingHours: { label: 'Voting time', unit: 'hours', min: 24, max: 480, dp: 2, practice: 0.1 },
  quorumPct: { label: 'Share of TWAX that must vote', unit: '%', min: 1, max: 100, dp: 6, practice: 0 },
  minVoters: { label: 'Wallets that must vote', unit: 'wallets', min: 1, max: 10000, dp: 0 },
  taxPct: { label: 'Fee on subnet payments', unit: '%', min: 0, max: 10, dp: 2 },
  cooldownDays: { label: 'Wait after a No', unit: 'days', min: 0, max: 365, dp: 0 },
  graceDays: { label: 'Time to settle after a vote', unit: 'days', min: 1, max: 8, dp: 0 },
};
const DISPOSITION = { treasury: 'Goes to the TWAX treasury', bond: 'Held by TWAX as a bond while the project runs', liquidity: 'Goes to the TWAX treasury, to be added to the trading pool' };
const PRESET = { depositXrs: '10000', votingHours: '120', quorumPct: '10', minVoters: '10', taxPct: '1', cooldownDays: '14', graceDays: '3', abstainCounts: false, disposition: 'treasury' };
// small enough that one person can try the whole thing in a few minutes
const PRACTICE = { ...PRESET, votingHours: '0.25', quorumPct: '0.00001', minVoters: '1', cooldownDays: '0' };
const preset = () => (mode() === 'practice' ? PRACTICE : PRESET);
function readRules(raw, practice) {
  const out = {};
  for (const [k, f] of Object.entries(FIELDS)) {
    const typed = String(raw?.[k] ?? '').trim(), s = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(typed) ? typed.replace(/,/g, '') : typed, n = Number(s), low = practice && f.practice !== undefined ? f.practice : f.min;
    if (!/^\d{1,7}(\.\d{1,6})?$/.test(s) || (s.split('.')[1] || '').length > f.dp) return { error: `Check "${f.label.toLowerCase()}".`, field: k };
    if (n < low || n > f.max) return { error: `"${f.label}" has to be between ${low} and ${f.max.toLocaleString('en-US')}.`, field: k };
    out[k] = String(n);
    if (/e/.test(out[k])) out[k] = s;
  }
  // Xeris's escrow gives the money back after about 30 days at the latest
  if (Number(out.votingHours) / 24 + Number(out.graceDays) > 24) return { error: 'Voting time plus settling time can\'t be more than 24 days, because Xeris returns deposits after about 30.', field: 'votingHours' };
  if (!Object.hasOwn(DISPOSITION, String(raw.disposition))) return { error: 'Choose what happens to the deposit after a Yes.', field: 'disposition' };
  return { rules: { ...out, abstainCounts: raw.abstainCounts === true || raw.abstainCounts === 'true', disposition: raw.disposition } };
}

/* ---- votes are tiny XRS payments, and the amount says what the vote is ----
   0.001 XRS + project number x 10 + choice. Project 12, Yes = 0.001000121 XRS.
   Practice votes start at 0.002, so they can never count as real ones. */
const CHOICES = { 1: 'yes', 2: 'no', 3: 'abstain' };
const BASE = { practice: 2000000n, live: 1000000n }, MAX_N = 99999;
function voteAmount(kind, n, choice) {
  const c = Number(Object.keys(CHOICES).find((k) => CHOICES[k] === choice));
  if (!BASE[kind] || !Number.isInteger(n) || n < 1 || n > MAX_N || !c) throw new RangeError('not a vote');
  return BASE[kind] + BigInt(n) * 10n + BigInt(c);
}
function readVote(kind, amount) {
  let a; try { a = BigInt(amount) - BASE[kind]; } catch (_) { return null; }
  if (a < 11n || a > BigInt(MAX_N) * 10n + 3n) return null;
  const choice = CHOICES[Number(a % 10n)];
  return choice ? { n: Number(a / 10n), choice } : null;
}

/* ---- counting ----
   votes:   { wallet: [{ c: choice, s: slot, g: signature }] }
   powers:  { wallet: "TWAX base units held in the snapshot" }
   A wallet's last vote after the start block and up to the end block is the one that counts. */
const lastVote = (list, from, to) => (list || []).filter((v) => v.s > from && v.s <= to).sort((a, b) => a.s - b.s || (a.g < b.g ? -1 : a.g > b.g ? 1 : a.c < b.c ? -1 : 1)).at(-1) || null;
const micro = (pct) => { const [a, b = ''] = String(pct).split('.'); return BigInt(a) * 1000000n + BigInt(b.padEnd(6, '0').slice(0, 6)); };
function tally({ votes, powers, eligible, startSlot, endSlot = Infinity, rules }) {
  const sum = { yes: 0n, no: 0n, abstain: 0n }, people = { yes: 0, no: 0, abstain: 0 }, counted = [];
  for (const [wallet, list] of Object.entries(votes)) {
    const power = Object.hasOwn(powers, wallet) ? BigInt(powers[wallet]) : 0n, v = lastVote(list, startSlot, endSlot);
    if (!v || power <= 0n || !Object.hasOwn(sum, v.c)) continue;
    sum[v.c] += power; people[v.c]++;
    counted.push({ wallet, choice: v.c, power: String(power), slot: v.s, sig: v.g });
  }
  const all = BigInt(eligible), took = sum.yes + sum.no + (rules.abstainCounts ? sum.abstain : 0n), voters = people.yes + people.no + (rules.abstainCounts ? people.abstain : 0);
  const need = (all * micro(rules.quorumPct) + 99999999n) / 100000000n; // rounded up
  const quorum = all > 0n && took > 0n && took >= need && voters >= Number(rules.minVoters);
  counted.sort((a, b) => (BigInt(b.power) > BigInt(a.power) ? 1 : -1));
  return { yes: String(sum.yes), no: String(sum.no), abstain: String(sum.abstain), people, took: String(took), need: String(need), eligible: String(all), voters, quorum,
    // more than half of Yes and No together. A tie is a No
    outcome: !quorum ? 'expired' : sum.yes > sum.no ? 'approved' : 'denied', counted };
}

/* ---- the application form ---- */
const TEXT = { name: [3, 48, 'project name'], summary: [20, 280, 'short description'], scope: [40, 2000, 'technical plan'], audience: [10, 600, 'audience'] };
const KINDS = { app: 'App', game: 'Game', finance: 'Finance', social: 'Social', tool: 'Tool' };
// drops control, invisible and direction-changing characters, which can be used to disguise text
const clean = (s, lines) => String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(lines ? /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g : /[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/[\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff0-\ufffb]|\udb40[\udc00-\udfff]/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
function readApplication(raw) {
  const out = {};
  for (const [k, [min, max, what]] of Object.entries(TEXT)) {
    const v = clean(raw?.[k], k === 'scope' || k === 'audience'), n = [...v].length;
    if (n < min) return { error: `Write a little more for the ${what} (at least ${min} characters).`, field: k };
    if (n > max) return { error: `Shorten the ${what} to ${max} characters.`, field: k };
    out[k] = v;
  }
  if (!Object.hasOwn(KINDS, String(raw?.kind))) return { error: 'Choose what kind of project it is.', field: 'kind' };
  out.kind = raw.kind;
  const link = clean(raw?.link);
  if (link) {
    let u = null; try { u = new URL(link); } catch (_) {}
    if (!u || u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.') || link.length > 200) return { error: 'The link has to start with https://', field: 'link' };
    out.link = u.href;
  } else out.link = '';
  return { app: out };
}
const appHash = (a) => c.createHash('sha256').update(JSON.stringify([a.name, a.summary, a.scope, a.audience, a.kind, a.link])).digest('hex');
// the same list always gives the same fingerprint
const snapHash = (powers) => c.createHash('sha256').update(Object.keys(powers).sort().map((k) => `${k}:${powers[k]}`).join('\n')).digest('hex');
module.exports = { mode, switches, LAMPORTS, FIELDS, DISPOSITION, PRESET, PRACTICE, preset, readRules, CHOICES, voteAmount, readVote, lastVote, tally, KINDS, clean, readApplication, appHash, snapHash };
