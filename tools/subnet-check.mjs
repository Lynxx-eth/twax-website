// Checks a subnet layout against examples from Xeris, before it goes anywhere near real money.
//   node tools/subnet-check.mjs layout.json
// layout.json: { "layout": { "register": {...}, "transfer": {...} },      the same text as XERIS_SUBNET_IX
//   "examples": [ { "do": "transfer", "values": { "id": "twax-1", "from": "...", "amount": "1000" }, "hex": "3f00..." } ] }
// Ask Xeris for the hex. It is the instruction exactly as their own developer kit writes it.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const sub = createRequire(import.meta.url)('../api/_lib/subnet.js'), stop = (why) => { console.log(why); process.exit(1); };
if (!process.argv[2]) stop('Give a file, for example: node tools/subnet-check.mjs layout.json');
let l, j; try { j = JSON.parse(readFileSync(process.argv[2], 'utf8')); l = sub.layout(JSON.stringify(j.layout)); } catch (e) { stop(`The layout can't be used. ${e.message}`); }
const done = new Set(); let bad = 0;
for (const [i, x] of (j.examples || []).entries()) {
  if (!Object.hasOwn(l, x.do || '')) stop(`Example ${i + 1}: "do" has to be register or transfer.`);
  let ours; try { ours = sub.encode(l[x.do], x.values || {}).toString('hex'); } catch (e) { stop(`Example ${i + 1}: ${e.message}`); }
  const theirs = String(x.hex || '').replace(/^0x|\s/g, '').toLowerCase();
  if (theirs && ours === theirs) { done.add(x.do); console.log(`Example ${i + 1} (${x.do}): identical, ${ours.length / 2} bytes`); continue; }
  bad++; let k = 0; while (k < ours.length && ours[k] === theirs[k]) k++;
  console.log(`Example ${i + 1} (${x.do}): DIFFERENT from byte ${Math.floor(k / 2)}\n  ours   ${ours}\n  theirs ${theirs || '(missing)'}`);
}
if (bad || done.size < 2) stop(bad ? '\nDo not switch it on. The layout is wrong.' : '\nNot proven yet. It needs at least one matching example of register and one of transfer.');
console.log(`\nThe layout is right. Set this in Vercel, for the preview first:\nXERIS_SUBNET_IX=${JSON.stringify(j.layout)}`);
