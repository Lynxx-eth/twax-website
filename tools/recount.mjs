// Recount a creator vote yourself. The votes come straight from Xeris. The list of holders and the
// first and last block come from the TWAX site, so save the snapshot while voting is open to compare.
//   node tools/recount.mjs 12                 (project 12 on the live site)
//   node tools/recount.mjs 12 https://...     (another address)
// It takes the public snapshot, checks its fingerprint, reads every payment to the voting address
// straight from Xeris, and counts again with the published rules.
import { createRequire } from 'node:module';
const gov = createRequire(import.meta.url)('../api/_lib/gov.js');
const [n, site = 'https://twax-website.vercel.app', xeris = process.env.XERIS_EXPLORER_API || 'https://explorer-api.xerisweb.com'] = process.argv.slice(2);
if (!/^\d+$/.test(n || '')) { console.log('Give a project number, for example: node tools/recount.mjs 12'); process.exit(1); }
// big numbers are kept as text so no digits are lost
const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u} answered ${r.status}`); return JSON.parse((await r.text()).replace(/([:[,]\s*)(\d{16,})(?=\s*[,}\]])/g, '$1"$2"')); };
const s = await get(`${site}/api/creators?do=snapshot&n=${n}`), votes = {};
console.log('Snapshot fingerprint matches:', gov.snapHash(s.powers) === s.hash);
const T = (v) => (BigInt(v) / 10n ** 9n).toLocaleString('en');
console.log('Holders:', Object.keys(s.powers).length, ' TWAX:', T(Object.values(s.powers).reduce((a, b) => a + BigInt(b), 0n)));
for (let cursor = '', more = true; more;) {
  const p = await get(`${xeris}/v2/account/${s.ballot}/transactions?page=1&page_size=200${cursor && `&before=${cursor}`}`);
  for (const r of p.data) { const v = r.tx_type === 'received:native_transfer' && r.status === 'confirmed' && r.to === s.ballot ? gov.readVote(s.kind, r.amount) : null; if (v?.n === Number(n)) (votes[r.from] ||= []).push({ c: v.choice, s: Number(r.block_slot), g: r.signature }); }
  cursor = p.cursor; more = !!cursor && p.data.length > 0 && Number(p.data.at(-1).block_slot) > s.startSlot;
}
const { counted, ...t } = gov.tally({ votes, powers: s.powers, eligible: s.eligible, startSlot: s.startSlot, endSlot: s.endSlot ?? Infinity, rules: s.rules });
for (const v of counted) console.log(v.choice.padEnd(8), T(v.power).padStart(14), v.wallet);
console.log('\nYes', T(t.yes), ' No', T(t.no), ' Wallets', t.voters, ' Enough votes:', t.quorum, ' Outcome:', s.endSlot ? t.outcome : 'still open');
if (s.result) console.log('Same as published:', t.yes === s.result.yes && t.no === s.result.no && t.outcome === s.result.outcome);
