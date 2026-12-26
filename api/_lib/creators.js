// The creator economy: applications, deposits, votes and taxed payments. The rules are in gov.js and
// subnet.js. This file reads Xeris, keeps the records and writes the transactions wallets confirm.
// It holds no key and can't move anything by itself.
const { randomUUID, randomInt } = require('node:crypto');
const zlib = require('node:zlib');
const store = require('./store');
const auth = require('./auth');
const net = require('./net');
const sim = require('./sim');
const txs = require('./tx');
const gov = require('./gov');
const subnet = require('./subnet');
const { LIFE } = require('./pay');
const { need, Refuse } = require('./http');

const FINAL = 64; // blocks after which Xeris can no longer change its mind
const FEE = 1000000n, X = 10n ** 9n, DAY = 864e5;
const TEST_MAX = X; // the most any real payment or deposit can be on the preview: 1 XRS
const practice = () => gov.mode() === 'practice';
const depositOf = (r) => { const full = BigInt(r.depositXrs) * X; return practice() && full > TEST_MAX ? TEST_MAX : full; }; // what a real deposit takes
const xrsText = (l) => { const s = String(l).padStart(10, '0'); return `${s.slice(0, -9)}.${s.slice(-9)}`.replace(/\.?0+$/, ''); };
const real = (a) => { const r = net.realAddress(a); need(r, 400, 'The wallet didn\'t give a valid Xeris address.'); return r; };
const J = JSON.stringify;

/* ---- settings ---- */
const getRules = async () => (await store.getObj('cr:rules')) || { version: 0, rules: gov.preset(), preset: true };
const getAddr = async () => ({ ballot: null, approver: null, dev: null, ...((await store.getObj('cr:addr')) || {}) });
const getTreasury = async () => net.FIXED.treasury || (await store.getObj('wallets'))?.treasury || null;
// The reason is shown to everyone only for a pause made on the Creators tab, whose form says so. The
// reason for a general pause was written for the team, so it stays private.
const stopped = async () => { const own = await store.getObj('cr:stop'); return own ? { ...own, shown: true } : (await store.getObj('pause')) || null; };
const all = async () => Object.values(await store.hashAll('cr:projects')).filter(Boolean).sort((a, b) => b.n - a.n);
const getProject = async (n) => { const p = Number.isInteger(n) && n > 0 ? await store.run('HGET', 'cr:projects', String(n)) : null; try { return p ? JSON.parse(p) : null; } catch (_) { return null; } };
const saveCmd = (p) => ['HSET', 'cr:projects', String(p.n), J(p)];
const note = (what, text) => { console.log(J({ creators: what })); return [['LPUSH', 'cr:log', J({ at: Date.now(), what, text })], ['LTRIM', 'cr:log', 0, 499]]; };
// One careful change to one project. fn returns extra storage commands to save with it.
async function change(n, fn) {
  const r = await store.withLock('cr:' + n, async () => {
    const p = await getProject(n); need(p, 404, 'That project doesn\'t exist.');
    const extra = (await fn(p)) || [];
    await store.tx([saveCmd(p), ...extra]);
    return p;
  });
  need(r, 409, 'Someone else is changing this right now. Try again in a few seconds.');
  return r;
}
// What still stops people from applying, in plain words. Empty means it's open.
async function blockers() {
  const [addr, treasury, stop] = await Promise.all([getAddr(), getTreasury(), stopped()]), m = gov.mode(), sw = gov.switches(), out = [];
  if (m === 'closed') out.push('Applications haven\'t opened yet.');
  if (!addr.ballot) out.push('The voting address isn\'t set.');
  if (!addr.dev) out.push('The fee wallet isn\'t set.');
  if (m === 'live' && !sw.escrow) out.push('Deposits are waiting for Xeris.');
  if (sw.escrow && (!addr.approver || !treasury)) out.push('The deposit wallets aren\'t set.');
  else if (sw.escrow && [addr.approver, addr.ballot].includes(treasury)) out.push('The treasury, the approver and the voting address have to be different wallets.');
  if (stop) out.push('Everything is paused by the team.');
  return out;
}

/* ---- snapshots of who holds TWAX ---- */
const pack = (o) => zlib.gzipSync(J(o)).toString('base64');
const unpack = (s) => JSON.parse(zlib.gunzipSync(Buffer.from(s, 'base64'), { maxOutputLength: 3e7 }));
const powersOf = async (n) => { const s = await store.run('GET', 'cr:snap:' + n); return s ? unpack(s) : null; };

// Saves who holds TWAX and opens the vote. The list is taken twice, a random time apart, and each
// wallet gets the lower of its two balances, so TWAX borrowed for a moment doesn't count. Each list has
// to come from one single block, so TWAX that moves can't be seen in two wallets. A first walk through
// the pages notes where they start, so the real readings can ask for all of them at once.
const TINY = X; // wallets with less than 1 TWAX aren't listed, so thousands of dust wallets can't clog it
async function openVote(n, until = Date.now() + 4500) {
  const p0 = await getProject(n); if (p0?.status !== 'pending') return false;
  const [stop, addr] = await Promise.all([stopped(), getAddr()]); if (stop || !addr.ballot) return false; // tried again later
  if (!p0.escrow.practice && p0.escrow.state !== 'claimed') return false; // TWAX takes charge of the deposit first, so it can't be taken back
  const check = async () => {
    if (p0.escrow.practice) return false; const chain = await net.readChain(), bad = chain.slot && (await escrowTrouble(p0, chain, Number(p0.rules.votingHours) * 3600 + 86400)); if (bad) { await change(n, (p) => (p.status === 'pending' ? cancel(p, bad) : [])); } return !!bad;
  };
  return store.withLock('cr:take:' + n, async () => {
    const key = 'cr:take:' + n, saved = await store.run('GET', key), s = saved ? unpack(saved) : { next: null, marks: [null], ready: false, first: null, from: 0, tries: 0 };
    const save = () => store.run('SET', key, pack(s), 'EX', 30 * 86400);
    if (Date.now() < s.from) return false;
    while (!s.ready) {
      if (Date.now() > until) { await save(); return false; }
      const pg = await net.readHolderPage(s.next); if (!pg) { await save(); return false; }
      if (pg.next) { s.marks.push(pg.next); s.next = pg.next; } else s.ready = true;
    }
    if (!s.supply) { const all = await net.readSupply(); s.supply = all === null ? null : String(all); await save(); if (!s.supply || Date.now() > until) return false; } // read once: it can only go down
    if (until - Date.now() < 2500) { await save(); return 'late'; } // a reading takes a few seconds, so it goes first next time
    const [shot, off] = await Promise.all([holders(s), check()]); if (off) return true; if (!shot) { await save(); return false; }
    if (!s.first) { // nobody is told when the second reading happens
      Object.assign(s, { first: shot.list, tries: 0, from: Date.now() + (practice() ? randomInt(15, 45) : randomInt(300, 3600)) * 1000 }); await save(); return false;
    }
    const treasury = await getTreasury();
    // the voting address can't vote, and neither can TWAX the team has bought back
    const out = new Set([addr.ballot, ...(practice() ? [] : [treasury])]), powers = {}; let eligible = 0n;
    for (const [a, b] of Object.entries(shot.list)) if (!out.has(a) && Object.hasOwn(s.first, a)) { const low = BigInt(b) < BigInt(s.first[a]) ? BigInt(b) : BigInt(s.first[a]); powers[a] = String(low); eligible += low; }
    need(eligible > 0n, 503, 'The holder list is empty.');
    await change(n, async (p) => {
      if (p.status !== 'pending') return [];
      if (p.escrow.slot && shot.slot < p.escrow.slot) return []; // the snapshot can't be older than the deposit
      const now = Date.now();
      p.status = 'voting';
      p.vote = { ballot: addr.ballot, startSlot: shot.slot, opensAt: now, endsAt: now + Math.round(Number(p.rules.votingHours) * 36e5), eligible: String(eligible), holders: Object.keys(powers).length, snapHash: gov.snapHash(powers) };
      return [['SET', 'cr:snap:' + n, pack(powers)], ['DEL', key], ...note('vote.open', `Voting opened on ${label(p)}.`)];
    });
    return true;
  });
}
// One reading of the list, or null to try again on the next visit. If blocks keep changing during the
// reading, a slightly wider one is accepted after many tries, so nobody can block votes by making the
// list long. TWAX counted twice would still show, because everything together can't be more than exists.
async function holders(s) {
  const h = await net.holderShot(s.marks); if (!h) { if (++s.tries % 5 === 0) Object.assign(s, { next: null, marks: [null], ready: false, supply: null }); return null; }
  s.marks = h.marks; s.tries++;
  const ok = h.list.length > 0 && h.list.length >= h.count * 0.9 && h.total + h.pool <= BigInt(s.supply) && (h.span === 0 || (s.tries > 20 && h.span <= 4));
  console.log(J({ creators: 'holders', ok, tries: s.tries, wallets: h.list.length, count: h.count, pages: h.marks.length, blocks: h.span, held: String(h.total), pool: String(h.pool), supply: s.supply }));
  return ok ? { slot: h.slot, list: Object.fromEntries(h.list.filter(([a, b]) => b >= TINY && net.realAddress(a)).map(([a, b]) => [a, String(b)])) } : null;
}
// Why a real deposit can no longer be relied on, or null. An unreadable escrow isn't a reason: once
// TWAX has taken charge of it, the creator can't take it back.
async function escrowTrouble(p, chain, secs) {
  const e = p.escrow; if (e.practice) return null;
  if (['refunded', 'refunding'].includes(e.state)) return 'the deposit went back to the creator';
  if (e.taken) return 'another wallet took charge of the deposit';
  if (!e.claimant) return 'TWAX never took charge of the deposit';
  if (chain.slot + Math.ceil(secs / Math.min(4, Math.max(2, chain.blockTimeSec || 4))) >= e.expires) return 'the deposit\'s time ran out';
  const t = await net.readTask(e.taskId); if (!t) return null;
  if (['expired', 'rejected', 'cancelled'].includes(t.status)) return 'the deposit went back to the creator';
  if (t.claimants.length && !t.claimants.includes(e.claimant)) return 'another wallet took charge of the deposit';
  return t.amount !== null && String(t.amount) !== e.amount ? 'the deposit isn\'t the agreed amount' : null;
}
// Without a deposit there is no vote. It is called off in public, with the reason.
function cancel(p, why) { p.status = 'void'; p.why = why; p.endedAt = Date.now(); if (p.escrow.practice) p.escrow.state = 'refunded'; else if (['locked', 'claimed'].includes(p.escrow.state)) p.escrow.state = 'refunding'; return note('vote.void', `${label(p, true)} was called off because ${why}.`); }
const label = (p, start) => `${start ? 'Project' : 'project'} ${p.n}`;

/* ---- reading votes from Xeris ---- */
// The last block made at or before a moment. Null means it can't be known yet.
async function slotAt(t, chain, until = Date.now() + 4500) {
  const b = chain.blocks; if (!b.length || b[0].at <= t) return null;
  const hit = b.find((x) => x.at <= t); if (hit) return hit.slot;
  const key = 'cr:end:' + t, was = await store.getObj(key); let hi = was?.hi || { slot: b.at(-1).slot, at: b.at(-1).at }, lo = was?.lo || null; // carries on from last time
  const pace = Math.min(8000, Math.max(2000, (chain.blockTimeSec || 4) * 1000));
  for (let i = 0, step = 1.02; i < 14; i++) {
    if (lo && hi.slot - lo.slot <= 1) return lo.slot;
    let g = lo ? lo.slot + Math.round(((t - lo.at) / (hi.at - lo.at)) * (hi.slot - lo.slot)) : hi.slot - Math.ceil(((hi.at - t) / pace) * (step *= 1.15)) - 2;
    if (lo) g = Math.min(hi.slot - 1, Math.max(lo.slot + 1, g));
    if (g < 1) break;
    if (Date.now() > until) { await store.run('SET', key, J({ hi, lo }), 'EX', 86400); return null; }
    let at = Number((await net.readBlock(g))?.poh_timestamp);
    if (!(at > 0) && lo) for (const near of [g - 1, g + 1]) if (!(at > 0) && near > lo.slot && near < hi.slot) { at = Number((await net.readBlock(near))?.poh_timestamp); if (at > 0) g = near; } // one block can't be read, so ask for the one beside it
    if (!(at > 0)) { if (lo && hi.slot - lo.slot <= 4 && Date.now() - t > 18e5) return lo.slot; break; } // the last block known to be before the end
    if (at <= t) lo = { slot: g, at }; else hi = { slot: g, at };
  }
  if (lo && hi.slot - lo.slot <= 1) return lo.slot;
  // Xeris drops old blocks after some hours. Only then, and only if it is answering, use the times we
  // noted along the way. Otherwise wait, because a wrong end block could change a result.
  if (Date.now() - t < 6 * 36e5 || !(await net.readBlock(b.at(-1).slot))) return null;
  const marks = (await store.list('cr:clock', 4000)).concat([{ s: hi.slot, a: hi.at }, ...(lo ? [{ s: lo.slot, a: lo.at }] : [])]).sort((x, y) => x.s - y.s);
  const a = marks.filter((m) => m.a <= t).at(-1), z = marks.find((m) => m.a > t);
  return a && z ? a.s + Math.floor(((t - a.a) / (z.a - a.a)) * (z.s - a.s)) : null;
}
// Reads every payment to the voting address and files the ones that are votes. Votes older than 64
// blocks are kept for good. Newer ones are shown, but read again next time. It reads a page at a time
// and remembers its place, so a flood of payments only makes it take longer.
async function sync(force = false, until = Date.now() + 4500) {
  if (!(await store.run('SET', 'cr:synced', '1', 'NX', 'EX', 8)) && !force) return;
  await store.withLock('cr:sync', async () => {
    const chain = await net.readChain(), tip = chain.slot; if (!tip) return;
    if (await store.run('SET', 'cr:marked', '1', 'NX', 'EX', 280)) await store.tx([['LPUSH', 'cr:clock', J({ s: tip, a: chain.blocks[0].at })], ['LTRIM', 'cr:clock', 0, 3999]]);
    const open = (await all()).filter((p) => p.status === 'voting'); if (!open.length) return;
    const ballot = open[0].vote.ballot, kind = practice() ? 'practice' : 'live', byN = new Map(open.map((p) => [p.n, p])), powers = {};
    let st = await store.getObj('cr:sync'); if (!st || st.ballot !== ballot) st = { ballot, upTo: 0, walk: null, oldest: null, short: null, any: false };
    const first = Math.min(...open.map((p) => p.vote.startSlot)), low = Math.max(st.upTo, first); if (st.oldest <= first) st.oldest = null; // the oldest payment seen since then
    let w = st.walk || { top: tip - FINAL, cursor: null, last: null, fresh: {} };
    for (let done = false; !done;) {
      const pg = await net.readHistory(ballot, w.cursor); if (!pg) return; // can't be read: change nothing
      const found = {}, cmds = [];
      for (const r of pg.rows) {
        const slot = Number(r.block_slot); if (!Number.isSafeInteger(slot)) continue;
        w.last = slot; st.any = true; if (slot > first) st.oldest = Math.min(st.oldest ?? slot, slot);
        if (r.tx_type !== 'received:native_transfer' || r.status !== 'confirmed' || r.to !== ballot || !net.realAddress(r.from) || !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(r.signature)) continue;
        const v = gov.readVote(kind, r.amount), p = v && byN.get(v.n); if (!p || slot <= p.vote.startSlot) continue;
        powers[v.n] ||= (await powersOf(v.n)) || {}; if (!Object.hasOwn(powers[v.n], r.from)) continue; // no TWAX in the snapshot, so it isn't a vote
        ((((slot <= w.top ? found : w.fresh)[v.n] ||= {})[r.from]) ||= []).push({ c: v.choice, s: slot, g: r.signature });
      }
      for (const [n, people] of Object.entries(found)) {
        const old = await store.hashAll('cr:votes:' + n);
        for (const [who, list] of Object.entries(people)) {
          const had = Object.hasOwn(old, who) ? old[who] : [], add = list.filter((v) => !had.some((o) => o.g === v.g && o.c === v.c));
          if (add.length) cmds.push(['HSET', 'cr:votes:' + n, who, J(trim([...had, ...add], byN.get(Number(n)).vote))]);
        }
      }
      w.cursor = pg.cursor;
      let next = { ...st, walk: w };
      if (w.last !== null && w.last <= low) next = { ...st, upTo: Math.max(st.upTo, w.top), walk: null };
      else if (!pg.cursor) {
        // The history ended early. That is normal for a new voting address, but it could also be a bad
        // answer. Believe it only if it goes back as far as ever before, and two readings agree.
        const end = String(w.last), sure = st.short === end && (w.last === null ? !st.any : st.oldest === null || w.last <= st.oldest);
        next = { ...st, upTo: sure ? Math.max(st.upTo, w.top) : st.upTo, walk: null, short: end };
      }
      done = !next.walk;
      if (done || w.last === null || w.last <= w.top) cmds.push(['SET', 'cr:fresh', J(w.fresh)]);
      cmds.push(['SET', 'cr:sync', J(next)]);
      for (let i = 0; i < cmds.length; i += 200) await store.tx(cmds.slice(i, i + 200));
      st = next; w = next.walk || w;
      if (Date.now() > until) return;
    }
  });
}
// Someone can vote as often as they like, so only what could matter is kept: the newest 20, plus the
// newest one from before the vote's end.
const trim = (list, vote) => { const s = list.sort((a, b) => a.s - b.s), keep = s.slice(-20), before = vote.endSlot ? s.filter((v) => v.s <= vote.endSlot).at(-1) : null; return before && !keep.includes(before) ? [before, ...keep] : keep; };
async function votesOf(p, withFresh) {
  const v = { ...(await store.hashAll('cr:votes:' + p.n)) };
  if (withFresh) { const f = ((await store.getObj('cr:fresh')) || {})[p.n] || {}; for (const [w, l] of Object.entries(f)) v[w] = [...(Object.hasOwn(v, w) ? v[w] : []), ...l.filter((x) => !(Object.hasOwn(v, w) ? v[w] : []).some((o) => o.g === x.g && o.c === x.c))]; }
  return v;
}
const count = async (p, endSlot, withFresh) => gov.tally({ votes: await votesOf(p, withFresh), powers: (await powersOf(p.n)) || {}, eligible: p.vote.eligible, startSlot: p.vote.startSlot, endSlot, rules: p.rules });

/* ---- ending a vote ---- */
async function finish(p0, until = Date.now() + 4500) {
  if (Date.now() - p0.vote.endsAt > 3 * DAY) { await change(p0.n, (p) => (p.status === 'voting' ? cancel(p, 'the votes couldn\'t be read in full from Xeris within 3 days') : [])); return; } // never a guess
  net._clear(); const chain = await net.readChain();
  let end = p0.vote.endSlot;
  if (!end) {
    end = await slotAt(p0.vote.endsAt, chain, until); if (!end) return;
    await change(p0.n, (p) => { if (p.status === 'voting' && !p.vote.endSlot) p.vote.endSlot = Math.max(end, p.vote.startSlot); return []; });
  }
  if (!chain.slot || chain.slot < end + FINAL + 2 || Date.now() > until) return;
  // Before the count, every payment since the vote opened is read once more. Whatever was missed or
  // dropped along the way is found again.
  if (!p0.vote.reread) {
    const ok = await store.withLock('cr:sync', async () => { const st = await store.getObj('cr:sync'); if (st) await store.run('SET', 'cr:sync', J({ ...st, upTo: Math.min(st.upTo, p0.vote.startSlot), walk: null })); return true; });
    if (!ok) return;
    await change(p0.n, (p) => { p.vote.reread = true; return []; });
    await sync(true, until);
  }
  const st = await store.getObj('cr:sync');
  // every vote must be read, and old enough that Xeris can't undo it
  if (!chain.slot || chain.slot < end + FINAL + 2 || !st || st.ballot !== p0.vote.ballot || st.upTo < end) return;
  if (!(await store.run('EXISTS', 'cr:snap:' + p0.n))) return;
  await change(p0.n, async (p) => {
    if (p.status !== 'voting' || !p.vote.endSlot) return [];
    const { counted, ...r } = await count(p, p.vote.endSlot, false);
    const bad = r.outcome === 'approved' ? await escrowTrouble(p, chain, 0) : null; if (bad) return cancel(p, bad);
    p.result = { ...r, at: Date.now() };
    p.status = r.outcome;
    const cmds = [['SET', 'cr:count:' + p.n, pack(counted)], ...note('vote.end', `Voting ended on ${label(p)}: ${{ approved: 'approved', denied: 'not approved', expired: 'too few votes' }[r.outcome]}.`)];
    if (r.outcome === 'approved') p.subnet = { id: `twax-${p.n}`, bps: subnet.bpsOf(p.rules.taxPct), active: true, at: Date.now(), coin: null };
    if (r.outcome === 'denied' && Number(p.rules.cooldownDays) > 0) cmds.push(['SET', 'cr:cool:' + p.wallet, String(Date.now() + Number(p.rules.cooldownDays) * DAY), 'EX', Number(p.rules.cooldownDays) * 86400]);
    p.escrow.state = p.escrow.practice ? (r.outcome === 'approved' ? 'released' : 'refunded') : r.outcome === 'approved' ? p.escrow.state : 'refunding';
    return cmds;
  });
}
// Watches real deposits until Xeris has paid them out or given them back.
async function watchEscrow(p0) {
  const e = p0.escrow; if (e.practice || !e.taskId || ['released', 'refunded'].includes(e.state)) return;
  if (!(await store.run('SET', 'cr:look:' + p0.n, '1', 'NX', 'EX', 60))) return;
  const [t, chain, treasury] = await Promise.all([net.readTask(e.taskId), net.readChain(), getTreasury()]);
  const past = chain.slot > e.expires + FINAL;
  let next = null, taken = false;
  if (t) {
    if (['expired', 'rejected', 'cancelled'].includes(t.status)) next = 'refunded';
    else if (t.status === 'verified') next = 'released';
    else if (t.claimants.length && !t.claimants.includes(e.claimant || treasury)) taken = true;
  } else if (past && !e.overdue && e.state !== 'submitted') next = 'overdue'; // Xeris returns it by itself, but we can't see that it did
  if (t && e.state === 'locked' && t.claimants.includes(treasury)) await change(p0.n, (p) => { if (p.escrow.state !== 'locked') return []; p.escrow.state = 'claimed'; p.escrow.claimant = treasury; return note('deposit', `${STEP_TEXT.claim}: done for ${label(p)}.`); }); // it was done outside this site
  if (next || taken !== !!e.taken) await change(p0.n, (p) => { if (next === 'overdue') p.escrow.overdue = true; else if (next) p.escrow.state = next; p.escrow.taken = taken;
    if (['pending', 'voting'].includes(p.status) && (next === 'refunded' || next === 'overdue' || taken)) return cancel(p, taken ? 'another wallet took charge of the deposit' : 'the deposit went back to the creator');
    if (next === 'released' && p.status !== 'approved') return note('deposit', `Warning: the deposit for ${label(p)} was paid out without a yes from holders.`);
    return next && next !== 'overdue' ? note('deposit', `The deposit for ${label(p)} was ${next === 'refunded' ? 'returned to the creator' : 'paid out after approval'}.`) : []; });
}

// Moves everything forward that can move. Called in the background by open pages, and by the scheduled
// check. It stops in time for Vercel's 10 seconds and carries on where it left off next time.
async function touch(until = Date.now() + 6000) {
  if (gov.mode() === 'closed' || !store.ready()) return false;
  if (!(await store.run('SET', 'cr:touched', '1', 'NX', 'EX', 6))) return false;
  const ps = await all(), was = J(ps.map((p) => [p.n, p.status, p.escrow?.state])), time = () => Date.now() < until;
  // each step is on its own, so trouble with one project never holds up the others
  const safe = (what, fn) => fn().catch((e) => console.error(J({ creators: 'step.failed', what, kind: e.name, msg: String(e.message).slice(0, 160) })));
  const each = async (list, max, fn) => { const k = list.length > max ? Math.floor(Date.now() / 7000) % list.length : 0; for (const p of [...list.slice(k), ...list.slice(0, k)].slice(0, max)) if (time()) await safe(p.n, () => fn(p)); }; // everyone gets a turn
  // If Xeris is slow and time runs out, the next visit starts with the step that didn't get its turn.
  let late = false; const steps = [
    async () => { if ((await all()).some((p) => p.status === 'voting')) await safe('sync', () => sync(false, until)); },
    async () => each((await all()).filter((x) => x.status === 'voting' && Date.now() >= x.vote.endsAt), 3, (p) => finish(p, until)),
    async () => {
      await each(Object.keys(await store.hashAll('cr:sent')), 2, (id) => followJob(id, until));
      for (const p of ps.filter((x) => x.pending)) if (time() && !(await getJob(p.pending))) await safe(p.n, () => change(p.n, (x) => { if (x.pending === p.pending) delete x.pending; return []; })); // its confirmation was never sent, and has expired
    },
    async () => each((await all()).filter((x) => x.escrow && !x.escrow.practice && x.escrow.taskId && !['released', 'refunded'].includes(x.escrow.state)), 3, watchEscrow),
    async () => each((await all()).filter((x) => x.status === 'pending'), 2, async (p) => { if ((await openVote(p.n, until)) === 'late') late = true; }),
  ];
  const first = Number(await store.run('GET', 'cr:turn')) || 0; let missed = null;
  for (let i = 0; i < steps.length; i++) { const k = (first + i) % steps.length; if (!time()) { missed = k; break; } await steps[k](); }
  if (late) missed = steps.length - 1;
  if ((missed ?? 0) !== first) await store.run('SET', 'cr:turn', String(missed ?? 0));
  if (time() && ps.length === 0 && (await store.run('SET', 'cr:tried', '1', 'NX', 'EX', 21600))) await safe('health', async () => { const s = { marks: [null], tries: 0 }; for (let pg, at = null, i = 0; i < 40 && time() && (pg = await net.readHolderPage(at)) && pg.next; i++) s.marks.push((at = pg.next)); s.supply = String((await net.readSupply()) ?? 0); if (!(await holders(s))) await store.run('SET', 'cr:tried', '1', 'EX', 60); }); // tries the holder reading, so trouble shows in the logs before a vote needs it
  // applications nobody paid the deposit for are removed after a few hours
  for (const p of ps.filter((x) => x.status === 'deposit' && !x.pending && Date.now() - x.at > UNPAID)) await store.withLock('cr:' + p.n, async () => { const now = await getProject(p.n); if (now?.status === 'deposit' && !now.pending) await store.run('HDEL', 'cr:projects', String(p.n)); });
  return J((await all()).map((p) => [p.n, p.status, p.escrow?.state])) !== was;
}
const UNPAID = 6 * 36e5;
// A confirmation is followed to the end even if the person closed the app.
async function followJob(id, until) {
  const j = await getJob(id);
  if (j?.state === 'sent' && (await settleJob(j, until)) === 'sent') return;
  if (j?.state === 'asked' && Date.now() - j.at < 9e5) return; // the wallet may still answer
  if (j) await store.withLock('cr:job:' + id, async () => { const now = await getJob(id); if (now.state === 'asked') { now.state = 'dropped'; await saveJob(now); } if (now.state !== 'sent') await detach(now); });
  await store.run('HDEL', 'cr:sent', id);
}

/* ---- proving who holds a wallet: they sign a message, which isn't a payment ---- */
const PURPOSE = {
  async apply(address, d) {
    const why = await blockers(); need(!why.length, 409, why[0]);
    const { app, error, field } = gov.readApplication(d); if (error) throw new Refuse(400, error, { field });
    const ps = await all(), addr = await getAddr();
    const mine = ps.find((p) => p.wallet === address && ['deposit', 'pending', 'voting'].includes(p.status)); if (mine) throw new Refuse(409, `This wallet already has application ${mine.n} open. Finish that one first.`, { n: mine.n });
    need(ps.filter((p) => p.status === 'deposit').length < 500, 429, 'Too many applications are waiting right now. Try again in a few hours.');
    need(address !== addr.ballot && address !== addr.dev && address !== addr.approver, 409, 'That wallet is used by TWAX itself, so it can\'t apply.');
    const cool = Number(await store.run('GET', 'cr:cool:' + address)); need(!(cool > Date.now()), 409, `This wallet can apply again on ${new Date(cool).toISOString().slice(0, 10)}.`);
    const r = await getRules(), hash = gov.appHash(app);
    return { data: { app, hash, version: r.version }, lines: [`I am applying to TWAX Creators. This is not a payment.`, '', `Deposit: ${practice() && !gov.switches().escrow ? `${r.rules.depositXrs} XRS (practice, nothing is taken)` : `${xrsText(depositOf(r.rules))} XRS, taken from this wallet in the next step`}`, `After a Yes, the deposit: ${gov.DISPOSITION[r.rules.disposition].toLowerCase()}`, 'After a No, or too few votes: returned to this wallet', `Fee on my project's payments: ${r.rules.taxPct}%`, `Application fingerprint: ${hash}`] };
  },
  async own(address, d) { const p = await getProject(Number(d?.n)); need(p && p.wallet === address, 403, 'That project belongs to another wallet.'); return { data: { n: p.n }, lines: [`This is my TWAX application, number ${p.n}. This is not a payment.`] }; },
  async note(address, d) {
    const p = await getProject(Number(d?.n)); need(p?.status === 'voting', 409, 'Comments are open only while people are voting.');
    const powers = (await powersOf(p.n)) || {}; need(Object.hasOwn(powers, address) || address === p.wallet, 403, 'Only the creator and wallets that held TWAX when voting opened can comment.');
    const text = gov.clean(d.text, true), n = [...text].length; if (n < 2 || n > 400) throw new Refuse(400, 'Write between 2 and 400 characters.', { field: 'text' });
    return { data: { n: p.n, text }, lines: [`My comment on TWAX application ${p.n}. This is not a payment.`, `Fingerprint: ${auth.sha(text)}`] };
  },
  async coin(address, d) {
    const p = await getProject(Number(d?.n)); need(p && p.wallet === address, 403, 'That project belongs to another wallet.'); need(p.status === 'approved', 409, 'Only approved projects can add a coin.');
    const id = String(d.coin || '').trim().replace(/^lp_/, ''); need(/^[a-z0-9_-]{3,110}$/i.test(id), 400, 'That isn\'t a launchpad coin ID.');
    const l = await net.readLaunchpad(id), addr = await getAddr(); if (!l) throw new Refuse(404, 'Xeris has no launchpad coin with that ID.', { field: 'coin' });
    need(l.creator === address || l.creator === addr.dev, 409, 'That coin was launched by a different wallet.');
    return { data: { n: p.n, coin: { id, token: l.token, symbol: gov.clean(l.symbol), name: gov.clean(l.name), byDev: l.creator === addr.dev } }, lines: [`Link the coin ${id} to my TWAX project, number ${p.n}. This is not a payment.`] };
  },
};
async function ask(ctx, b) {
  need(await store.underLimit('cr:ask:' + ctx.ip, 30, 900), 429, 'Too many tries. Wait 15 minutes.');
  need(Object.hasOwn(PURPOSE, String(b.purpose)), 400, 'That request could not be read.');
  need(gov.mode() !== 'closed', 409, 'This hasn\'t opened yet.'); need(!(await stopped()), 409, 'Everything is paused by the team.');
  const address = real(b.address), { data, lines } = await PURPOSE[b.purpose](address, b.data || {});
  const id = auth.newId(12), message = ['TWAX Creators', '', ...lines, '', `Wallet: ${address}`, `Site: ${ctx.req.headers.host}`, `One-time code: ${auth.newId(18)}`].join('\n');
  await store.run('SET', 'cr:ask:' + id, J({ purpose: b.purpose, address, data, message }), 'EX', 600);
  return { ask: id, message };
}
const token = (p) => auth.seal({ n: p.n, w: p.wallet, exp: Date.now() + 36e5 }, 'creator');
async function prove(ctx, b) {
  need(await store.underLimit('cr:prove:' + ctx.ip, 30, 900), 429, 'Too many tries. Wait 15 minutes.');
  const k = 'cr:ask:' + (/^[\w-]{16}$/.test(b.ask || '') ? b.ask : 'none'), a = await store.getObj(k);
  need(a, 409, 'That took too long. Start again.');
  const sig = Buffer.from(String(b.signature || '').slice(0, 200), 'base64');
  need(txs.signedBy(a.address, Buffer.from(a.message), sig), 400, 'The wallet\'s signature doesn\'t match. Try again.');
  need(!(await stopped()), 409, 'Everything is paused by the team.');
  need(await store.run('GETDEL', k), 409, 'That was already used. Start again.');
  const d = a.data, proof = { message: a.message, sig: txs.b58(sig) };
  if (a.purpose === 'apply') {
    need(await store.underLimit('cr:apply:' + ctx.ip, 6, 86400), 429, 'That\'s enough applications for one day. Try again tomorrow.');
    const made = await store.withLock('cr:new', async () => {
      const r = await getRules(); need(r.version === d.version, 409, 'The rules changed while you were signing. Check them and apply again.');
      need(!(await all()).some((p) => p.wallet === a.address && ['deposit', 'pending', 'voting'].includes(p.status)), 409, 'This wallet already has an application open.');
      const n = Number(await store.run('INCR', 'cr:no')); need(n <= 99999, 503, 'No more applications can be taken.');
      const p = { n, at: Date.now(), wallet: a.address, ...d.app, hash: d.hash, proof, rules: r.rules, status: 'deposit', escrow: null, vote: null, result: null, subnet: null };
      await store.tx([saveCmd(p), ...note('apply', `Application ${n} received. Waiting for its deposit.`)]);
      return p;
    });
    need(made, 409, 'Someone else is applying right now. Try again in a few seconds.');
    return { n: made.n, token: token(made) };
  }
  if (a.purpose === 'own') { const p = await getProject(d.n); need(p && p.wallet === a.address, 403, 'That project belongs to another wallet.'); return { n: p.n, token: token(p) }; }
  if (a.purpose === 'note') {
    const p = await getProject(d.n); need(p?.status === 'voting', 409, 'Voting has ended, so comments are closed.');
    const old = await store.hashAll('cr:notes:' + d.n); need(Object.hasOwn(old, a.address) || Object.keys(old).length < 500, 429, 'This project has enough comments.');
    need(!old[a.address]?.hidden, 403, 'The team hid your comment on this project, so you can\'t post another one.');
    await store.run('HSET', 'cr:notes:' + d.n, a.address, J({ t: d.text, at: Date.now(), proof })); return { n: d.n };
  }
  await change(d.n, (p) => { need(p.wallet === a.address && p.status === 'approved', 409, 'That can\'t be changed any more.'); p.subnet.coin = d.coin; return note('coin', `${label(p)} linked its coin ${d.coin.id}.`); });
  return { n: d.n };
}
// The practice deposit: nothing is taken, but every step after it is the same as the real one.
async function practiceDeposit(ctx, b) {
  need(practice() && !gov.switches().escrow, 409, 'Practice deposits only exist on the test site.');
  need(!(await stopped()), 409, 'Everything is paused by the team.');
  const t = auth.open(b.token, 'creator'); need(t && t.exp > Date.now(), 401, 'Prove it\'s your application again.');
  await change(t.n, (p) => { need(p.wallet === t.w && p.status === 'deposit', 409, 'The deposit was already made.'); p.escrow = { practice: true, state: 'locked', amount: String(BigInt(p.rules.depositXrs) * X), at: Date.now() }; p.status = 'pending'; return note('deposit', `Practice deposit made for ${label(p)}.`); });
  await openVote(t.n).catch((e) => { if (!(e instanceof Refuse)) throw e; });
  return { n: t.n, stage: (await getProject(t.n)).status };
}

/* ---- the next step of a real deposit, and whose wallet has to confirm it ---- */
// After a yes and once the deposit is settled, the subnet is registered on Xeris. Until then, and
// whenever the fee wallet has changed since, payments go the ordinary way in two steps.
const governor = async () => net.realAddress(process.env.XERIS_SUBNET_GOVERNOR || '') || (await getTreasury());
async function nextStep(p) {
  const s = await depositStep(p); if (s || p.status !== 'approved' || !p.subnet?.active || p.subnet.onChain || !subnet.native.ready()) return s;
  const [addr, who] = await Promise.all([getAddr(), governor()]); return addr.dev && who ? { step: 'register', who } : null;
}
async function depositStep(p) {
  const e = p.escrow, sw = gov.switches(); if (!sw.escrow || (e && e.practice)) return null;
  const [addr, treasury] = await Promise.all([getAddr(), getTreasury()]);
  if (p.status === 'deposit') return { step: 'post', who: p.wallet };
  if (!e || e.overdue || e.taken) return null;
  if (e.state === 'locked' && p.status === 'pending') return { step: (await store.run('GET', 'cr:identity:' + treasury)) ? 'claim' : 'identity', who: treasury };
  if (p.status !== 'approved') return null; // after a No the money comes back by itself
  if (e.state === 'claimed') return { step: 'complete', who: e.claimant };
  if (e.state === 'submitted') return { step: 'verify', who: e.approver };
  return null;
}
const STEP_TEXT = { post: 'Lock the deposit', identity: 'Register the TWAX treasury on Xeris', claim: 'Take charge of the deposit so voting can open', complete: 'Report the result', verify: 'Confirm the result and release the deposit', register: 'Register the subnet on Xeris' };

/* ---- transactions wallets confirm ---- */
const jobKey = (id) => 'cr:job:' + id;
const getJob = async (id) => (/^[\w-]{16}$/.test(id || '') ? store.getObj(jobKey(id)) : null);
async function build(kind, from, list, cost, ref) {
  net._clear();
  const [block, t] = await Promise.all([net.latestBlock(true), net.readTreasury(from)]);
  need(block && t.xrs != null, 503, 'Xeris isn\'t answering properly, so nothing was sent. Try again in a minute.');
  need(t.xrs >= cost + FEE, 409, `This wallet needs at least ${xrsText(cost + FEE)} XRS for this. It has ${xrsText(t.xrs)}.`);
  const msg = txs.message(from, list, block.hash), id = auth.newId(12);
  const job = { id, kind, from, n: list.length, msg: msg.toString('base64'), slot: block.slot, until: null, ref, state: 'asked', at: Date.now(), sig: null, said: null };
  await store.run('SET', jobKey(id), J(job), 'EX', 1800);
  return { job: id, tx: txs.unsigned(msg).toString('base64'), cost: xrsText(cost + FEE) };
}
const cap = (v) => need(!practice() || v <= TEST_MAX, 409, 'This is the test site, so real payments stop at 1 XRS.');
const JOBS = {
  async vote(b, from) {
    const p = await getProject(Number(b.n)); need(p?.status === 'voting' && Date.now() < p.vote.endsAt, 409, 'Voting on this has ended.');
    need(from !== p.vote.ballot, 403, 'This is the voting address. It receives the votes, so it can\'t vote itself. Use a different wallet.');
    const powers = (await powersOf(p.n)) || {}; need(Object.hasOwn(powers, from), 403, 'This wallet held less than 1 TWAX when voting opened, so it can\'t vote on this one.');
    need(Object.values(gov.CHOICES).includes(b.choice), 400, 'Choose Yes, No or Abstain.');
    const amount = gov.voteAmount(practice() ? 'practice' : 'live', p.n, b.choice);
    return build('vote', from, [txs.pay(from, p.vote.ballot, amount)], amount, { n: p.n, choice: b.choice });
  },
  async step(b, from) {
    const p = await getProject(Number(b.n)); need(p, 404, 'That project doesn\'t exist.');
    const s = await nextStep(p); need(s, 409, 'There is nothing to confirm right now.');
    need(s.who === from, 403, 'A different wallet has to confirm this step.');
    need(!p.pending, 409, 'The last confirmation is still being checked.');
    const ref = { n: p.n, step: s.step }; let ix, cost = 0n;
    if (s.step === 'post') {
      const why = await blockers(); need(!why.length, 409, why[0]);
      const [addr, chain] = await Promise.all([getAddr(), net.readChain()]); need(chain.slot, 503, 'Xeris isn\'t answering properly. Try again in a minute.');
      cost = depositOf(p.rules);
      // blocks may come a little faster than now, so there is room to spare
      const secs = Number(p.rules.votingHours) * 3600 + (Number(p.rules.graceDays) + 3) * 86400; // 3 days for TWAX to take charge of it
      Object.assign(ref, { taskId: `twax-${p.n}-${auth.sha(randomUUID()).slice(0, 8)}`, amount: String(cost), approver: addr.approver, expires: chain.slot + Math.min(645000, Math.ceil((secs / Math.min(4, Math.max(2, chain.blockTimeSec || 4))) * 1.05)) });
      ix = txs.lockTask({ id: ref.taskId, title: `TWAX application ${p.n}`, note: `Deposit. Returned unless TWAX holders approve. ${p.hash}`, amount: cost, expires: ref.expires, approver: addr.approver });
    } else if (s.step === 'identity') ix = txs.identity(from, 'TWAX');
    else if (s.step === 'claim') ix = txs.claimTask(p.escrow.taskId, from);
    else if (s.step === 'register') {
      Object.assign(ref, { feeWallet: (await getAddr()).dev, bps: p.subnet.bps, sid: p.subnet.id });
      ix = subnet.native.register({ id: ref.sid, name: p.name.slice(0, 60), owner: p.wallet, bps: ref.bps, feeWallet: ref.feeWallet, proposal: p.vote.snapHash, by: from });
    }
    else ix = txs.settleTask(p.escrow.taskId, s.step, s.step === 'complete' ? `approved ${p.vote.snapHash.slice(0, 32)} block ${p.vote.endSlot}` : '');
    return build('step', from, [ix], cost, ref);
  },
  async pay(b, from) {
    const y = await getPayment(b.payment); need(y, 404, 'That payment has expired. Start again.'); need(y.from === from, 403, 'A different wallet started this payment.');
    const s = await payState(y); need(!s.pending, 409, 'The last confirmation is still being checked.'); need(s.next, 409, 'This payment is finished.');
    const p = await getProject(y.n); need(p?.subnet?.active || y.tax.done, 409, 'This project is paused, so it can\'t be paid right now.');
    need(y.tax.done || Date.now() - y.at < 36e5, 409, 'That payment is too old. Start again.');
    const list = [], fee = BigInt(y.fee), net_ = BigInt(y.net); let cost = 0n;
    if (s.next === 'native') { list.push(subnet.native.transfer({ id: p.subnet.id, from, amount: y.value, owner: y.to, feeWallet: y.dev })); cost = BigInt(y.value); }
    else { if (s.next !== 'net') { list.push(txs.pay(from, y.dev, fee)); cost += fee; } if (s.next !== 'tax') { list.push(txs.pay(from, y.to, net_)); cost += net_; } }
    // the first step also checks there is enough for the second, so nobody pays only the fee
    if (s.next === 'tax') { const t = await net.readTreasury(from); need(t.xrs == null || t.xrs >= fee + net_ + FEE * 2n, 409, `This wallet needs at least ${xrsText(fee + net_ + FEE * 2n)} XRS for this.`); }
    return { ...(await build('pay', from, list, cost, { payment: y.id, part: s.next, n: y.n })), part: s.next };
  },
};
async function start(ctx, b) {
  need(await store.underLimit('cr:start:' + ctx.ip, 40, 600), 429, 'Too many tries. Wait 10 minutes.');
  need(Object.hasOwn(JOBS, String(b.kind)), 400, 'That request could not be read.'); need(gov.mode() !== 'closed', 409, 'This hasn\'t opened yet.');
  need(b.kind === 'vote' || !(await stopped()), 409, 'Everything is paused by the team.'); // a pause never stops anyone voting
  return JOBS[b.kind](b, real(b.address));
}
// What a job is attached to, so two confirmations for the same step can never both be sent.
async function attach(job) {
  if (job.kind === 'step') return change(job.ref.n, async (p) => { need(!p.pending || p.pending === job.id || !(await getJob(p.pending)), 409, 'The last confirmation is still being checked.'); const s = await nextStep(p); need(s && s.step === job.ref.step && s.who === job.from, 409, 'This step has already moved on.'); p.pending = job.id; return []; });
  if (job.kind === 'pay') return payChange(job.ref.payment, async (y) => { need(!y.pending || y.pending === job.id || !(await getJob(y.pending)), 409, 'The last confirmation is still being checked.'); need((await payState(y)).next === job.ref.part, 409, 'This step has already moved on.'); y.pending = job.id; });
  const p = await getProject(job.ref.n); need(p?.status === 'voting' && Date.now() < p.vote.endsAt, 409, 'Voting on this has ended.');
}
async function detach(job) {
  if (job.kind === 'step') await change(job.ref.n, (p) => { if (p.pending === job.id) delete p.pending; return []; });
  if (job.kind === 'pay') await payChange(job.ref.payment, (y) => { if (y.pending === job.id) y.pending = null; });
}
const saveJob = (j) => store.run('SET', jobKey(j.id), J(j), 'EX', 14 * 86400);
// The wallet signed it. Check it, save it, and only then hand it to Xeris, once.
async function sendJob(ctx, b) {
  need(await store.underLimit('cr:send:' + ctx.ip, 40, 600), 429, 'Too many tries. Wait 10 minutes.');
  const raw = Buffer.from(typeof b.signed === 'string' ? b.signed.slice(0, 4000) : '', 'base64');
  const job = await store.withLock('cr:job:' + String(b.job).slice(0, 16), async () => {
    const j = await getJob(b.job); need(j, 404, 'That took too long. Start again.'); need(j.state === 'asked' && !j.sig, 409, 'That one was already sent.');
    need(j.kind === 'vote' || !(await stopped()), 409, 'Everything is paused by the team.'); need(Date.now() - j.at < 9e5, 409, 'That took too long. Start again.');
    const got = txs.readSigned(raw, Buffer.from(j.msg, 'base64'));
    need(got, 400, 'The wallet signed something different from what we asked, so nothing was sent.');
    need(txs.signedBy(j.from, got.msg, got.sig), 400, 'The wallet\'s signature doesn\'t match, so nothing was sent.');
    if (got.newHash) { const now = await net.latestBlock(); need(now, 503, 'Xeris isn\'t answering properly, so nothing was sent. Try again in a minute.'); j.msg = got.msg.toString('base64'); j.until = now.slot + LIFE; }
    // Two equal payments written in the same block are the same transaction to Xeris, so it would pay once.
    // Each signature can settle only one job.
    const mark = 'cr:sig:' + txs.b58(got.sig); need((await store.run('SET', mark, j.id, 'NX', 'EX', 30 * 86400)) || (await store.run('GET', mark)) === j.id, 409, 'That is the same transaction as the last one. Wait a few seconds and start again.');
    if (j.kind !== 'vote') await store.run('HSET', 'cr:sent', j.id, String(Date.now())); // noted first, so nothing can get stuck halfway
    await attach(j);
    j.sig = txs.b58(got.sig); j.state = 'sent';
    await saveJob(j); return j;
  });
  need(job, 409, 'Still working on that. Try again.');
  const out = await net.submit(raw);
  if (out.state === 'refused') {
    const t = await net.readTx(job.sig);
    if (!t.tx && t.missing) { job.state = 'refused'; job.said = out.text; await saveJob(job); await detach(job); return { sent: false, said: out.text }; }
  }
  return { sent: true };
}
// Asks Xeris what happened. Silence is never turned into a yes or a no.
async function look(job, until = Date.now() + 4500) {
  const t = await net.readTx(job.sig), judge = (x) => {
    const ix = Array.isArray(x.instructions) ? x.instructions : null; if (x.from !== job.from) return null;
    if (x.status === 'partial' && !ix) return null; // part of it went through, but not which part
    return { status: x.status, good: ix ? ix.filter((i) => i.status === 'confirmed').map((i) => Number(i.index)) : x.status === 'confirmed' ? [...Array(job.n).keys()] : [], slot: Number(x.block_slot) };
  };
  if (t.tx) { const v = judge(t.tx); return v && ['confirmed', 'failed', 'partial'].includes(v.status) ? v : null; }
  if (!t.missing) return null;
  const chain = await net.readChain(), limit = Math.max(job.slot + LIFE, job.until || 0), over = !!chain.slot && chain.slot > limit;
  // Look through the wallet's history back to when this was written. The place is saved, so someone
  // sending the wallet thousands of tiny payments can't hide the answer.
  let at = over ? job.scan || null : null;
  for (let i = 0; i < (over ? 3 : 1) && Date.now() < until; i++) {
    const pg = await net.readHistory(job.from, at); if (!pg) return null;
    const r = pg.rows.find((x) => x.signature === job.sig && x.from === job.from);
    if (r) return ['confirmed', 'failed'].includes(r.status) && job.n === 1 ? judge(r) : null;
    if (!over) return null;
    if (pg.rows.length && Number(pg.rows.at(-1).block_slot) < job.slot) return { status: 'gone', good: [] }; // only once something older has been seen
    at = pg.cursor; if (!at) break; // the list ended too early, so start over next time
  }
  job.scan = at; await store.withLock('cr:job:' + job.id, async () => { const j = await getJob(job.id); if (j?.state === 'sent') await saveJob({ ...j, scan: at }); });
  return null;
}
const AFTER = { identity: null, claim: 'claimed', complete: 'submitted', verify: 'released' };
async function effect(job, v) {
  const ok = v.good.length === job.n;
  if (job.kind === 'vote') { if (ok) await sync(true, Date.now() + 2500).catch(() => {}); return; }
  if (job.kind === 'pay') return payDone(job, v.good);
  await change(job.ref.n, (p) => {
    if (p.pending !== job.id) return [];
    delete p.pending; if (!ok) return [];
    const s = job.ref.step;
    if (s === 'post') { p.escrow = { practice: false, state: 'locked', amount: job.ref.amount, taskId: job.ref.taskId, expires: job.ref.expires, approver: job.ref.approver, slot: v.slot || job.slot, sigs: { post: job.sig }, at: Date.now() }; p.status = 'pending'; return note('deposit', `Deposit locked on Xeris for ${label(p)}.`); }
    if (s === 'register') { if (p.subnet) p.subnet.onChain = { feeWallet: job.ref.feeWallet, bps: job.ref.bps, sig: job.sig, slot: v.slot || job.slot, at: Date.now() }; return note('subnet', `The subnet for ${label(p)} is now registered on Xeris.`); }
    if (p.escrow) (p.escrow.sigs ||= {})[s] = job.sig;
    if (AFTER[s] && p.escrow) p.escrow.state = AFTER[s];
    if (s === 'claim') p.escrow.claimant = job.from;
    return s === 'identity' ? [['SET', 'cr:identity:' + job.from, '1']] : note('deposit', `${STEP_TEXT[s]}: done for ${label(p)}.`);
  });
}
async function checkJob(ctx, b) {
  need(await store.underLimit('cr:check:' + ctx.ip, 400, 600), 429, 'Too many requests. Wait a few minutes.');
  const j0 = await getJob(b.job); need(j0, 404, 'That has expired.');
  if (j0.state === 'asked' && Date.now() - j0.at > 9e5) { await followJob(j0.id); return { state: 'dropped' }; } // it was never sent
  return j0.state === 'sent' ? { state: await settleJob(j0) } : { state: j0.state, said: j0.said };
}
async function settleJob(j0, until) {
  const v = await look(j0, until); if (!v) return 'sent';
  const r = await store.withLock('cr:job:' + j0.id, async () => {
    const j = await getJob(j0.id); if (j.state !== 'sent') return j;
    await effect(j, v); // safe to repeat if saving below fails
    if (v.status === 'gone') await detach(j);
    j.state = v.status === 'gone' ? 'gone' : v.good.length === j.n ? 'done' : 'failed';
    await saveJob(j); return j;
  });
  return r ? r.state : 'sent';
}
// The owner said no in the wallet, or it couldn't sign. Nothing was sent.
async function dropJob(ctx, b) {
  need(await store.underLimit('cr:start:' + ctx.ip, 40, 600), 429, 'Too many tries. Wait 10 minutes.');
  // true only when it's certain that nothing was sent and nothing will be
  const dropped = await store.withLock('cr:job:' + String(b.job).slice(0, 16), async () => { const j = await getJob(b.job); if (j?.state === 'asked') { j.state = 'dropped'; j.said = String(b.text || '').replace(/[^\x20-\x7e]/g, ' ').slice(0, 200); console.log(J({ creators: 'wallet.said', kind: j.kind, step: j.ref.step || j.ref.part || null, text: j.said })); await saveJob(j); await detach(j); return true; } return !j || ['dropped', 'refused', 'gone'].includes(j.state); });
  return { dropped: dropped === true };
}

/* ---- payments to approved projects: the fee always goes first ---- */
const getPayment = async (id) => (/^[\w-]{16}$/.test(id || '') ? store.getObj('cr:payment:' + id) : null);
async function payChange(id, fn) {
  const r = await store.withLock('cr:pay:' + id, async () => { const y = await getPayment(id); need(y, 404, 'That payment has expired. Start again.'); const extra = (await fn(y)) || []; await store.tx([['SET', 'cr:payment:' + id, J(y), 'EX', 14 * 86400], ...extra]); return y; });
  need(r, 409, 'Still working on that. Try again.'); return r;
}
async function payState(y) {
  if (y.tax.done && y.sent.done) return { next: null, pending: null };
  const both = !y.tax.done && !y.sent.done, on = both && subnet.native.ready() ? (await getProject(y.n))?.subnet?.onChain : null, native = !!on && on.feeWallet === y.dev && on.bps === y.bps; // only when Xeris would split it exactly as we said
  return { pending: y.pending && (await getJob(y.pending)) ? y.pending : null, next: native ? 'native' : both && gov.switches().split && BigInt(y.fee) > 0n ? 'both' : !y.tax.done ? 'tax' : 'net' };
}
// A payment whose fee was paid but whose second step wasn't, so it can be finished from any device.
const owed = async (from, n) => { for (const id of Object.keys(await store.hashAll(`cr:half:${n}:${from}`)).slice(0, 10)) { const y = await getPayment(id); if (y && y.tax.done && !y.sent.done) return { id, value: xrsText(y.value) }; } return null; };
async function payNew(ctx, b) {
  need(await store.underLimit('cr:paynew:' + ctx.ip, 20, 600), 429, 'Too many tries. Wait 10 minutes.');
  need(gov.mode() !== 'closed' && gov.switches().pay, 409, 'Real payments aren\'t switched on yet.'); need(!(await stopped()), 409, 'Everything is paused by the team.');
  const from = real(b.address), p = await getProject(Number(b.n)), addr = await getAddr();
  need(p?.status === 'approved' && p.subnet.active, 409, 'This project can\'t be paid right now.'); need(addr.dev, 409, 'The fee wallet isn\'t set.');
  need(from !== p.wallet && from !== addr.dev, 409, 'This wallet can\'t pay itself.');
  const half = await owed(from, p.n); if (half) throw new Refuse(409, 'You already paid the TWAX fee for an earlier payment to this project, but the creator hasn\'t been paid. Finish that one first.', { half });
  if (/,/.test(String(b.amountXrs))) throw new Refuse(400, 'Use a point for decimals, like 0.5.', { field: 'amountXrs' });
  const value = sim.parseUnits(b.amountXrs); if (!value || value < X / 1000n) throw new Refuse(400, 'Enter at least 0.001 XRS.', { field: 'amountXrs' });
  cap(value);
  const { tax, net: rest } = subnet.split(value, p.subnet.bps), id = auth.newId(12);
  const y = { id, n: p.n, from, to: p.wallet, dev: addr.dev, value: String(value), fee: String(tax), net: String(rest), bps: p.subnet.bps, tax: { done: tax === 0n }, sent: { done: false }, pending: null, counted: false, at: Date.now() };
  await store.run('SET', 'cr:payment:' + id, J(y), 'EX', 14 * 86400);
  return { payment: id, value: xrsText(value), fee: xrsText(tax), net: xrsText(rest), dev: addr.dev, to: p.wallet };
}
async function payDone(job, good) {
  await payChange(job.ref.payment, (y) => {
    if (y.pending !== job.id) return []; y.pending = null;
    const part = job.ref.part, has = (i) => good.includes(i);
    if (part === 'native' && has(0)) { y.tax = { done: true, sig: job.sig }; y.sent = { done: true, sig: job.sig }; }
    if ((part === 'tax' || part === 'both') && has(0)) y.tax = { done: true, sig: job.sig };
    if ((part === 'net' && has(0)) || (part === 'both' && has(1))) y.sent = { done: true, sig: job.sig };
    const half = `cr:half:${y.n}:${y.from}`, later = y.sent.done ? [['HDEL', half, y.id]] : y.tax.done ? [['HSET', half, y.id, '1'], ['EXPIRE', half, 14 * 86400]] : [];
    if (!y.tax.done || !y.tax.sig || y.counted) return later;
    y.counted = true; const add = (k, v) => ['HINCRBY', 'cr:fees', k, v]; // saved together with the payment, so a fee is counted exactly once
    return [...later, ...['all', String(y.n)].flatMap((k) => [add(k + ':total', y.fee), add(k + ':volume', y.value), add(k + ':count', '1')]), ['LPUSH', 'cr:events', J({ event: 'SubnetTaxCollected', subnet: `twax-${y.n}`, value: y.value, tax: y.fee, to: y.dev, sig: y.tax.sig, at: Date.now() })], ['LTRIM', 'cr:events', 0, 999]];
  });
}
// { total, volume, count, by: { project: the same } }, with amounts as text so no digits are lost
async function fees() {
  const r = await store.run('HGETALL', 'cr:fees'), h = Array.isArray(r) ? Object.fromEntries(r.flatMap((k, i) => (i % 2 ? [] : [[k, String(r[i + 1])]]))) : r || {}, by = {};
  const of = (k) => ({ total: String(h[k + ':total'] || '0'), volume: String(h[k + ':volume'] || '0'), count: Number(h[k + ':count'] || 0) });
  for (const k of Object.keys(h)) { const n = k.split(':')[0]; if (/^\d+$/.test(n)) by[n] = of(n); }
  return { ...of('all'), by };
}
// Practice payments run on the subnet engine with pretend XRS. This is how Xeris subnets should behave.
async function practicePay(ctx, b) {
  need(practice(), 409, 'Practice payments only exist on the test site.'); need(await store.underLimit('cr:pp:' + ctx.ip, 60, 600), 429, 'Too many tries. Wait 10 minutes.');
  const p = await getProject(Number(b.n)); need(p?.status === 'approved', 409, 'Only approved projects can be paid.');
  const value = sim.parseUnits(b.amountXrs); if (!value || value > 1000000n * X) throw new Refuse(400, 'Enter an amount up to 1,000,000.', { field: 'amountXrs' });
  const addr = await getAddr(), who = 'visitor';
  const r = await store.withLock('cr:engine', async () => {
    let s = (await store.getObj('cr:engine')) || subnet.fresh(addr.dev);
    s.devWallet = addr.dev;
    if (!Object.hasOwn(s.subnets, p.subnet.id)) s = subnet.apply(s, { do: 'register', by: 'governance', id: p.subnet.id, owner: p.wallet, bps: p.subnet.bps });
    if (s.subnets[p.subnet.id].active !== p.subnet.active) s = subnet.apply(s, { do: 'active', id: p.subnet.id, on: p.subnet.active });
    s = subnet.apply(s, { do: 'fund', to: who, amount: value }); // pretend money for this one payment
    const broken = b.breakIt === true ? { ...s, devWallet: null } : s; let next, why = null;
    try { next = subnet.apply(broken, { do: 'transfer', subnet: p.subnet.id, from: who, value }); } catch (e) { why = e.message; }
    if (next) { next.events[0].at = Date.now(); next.accounts[who] = '0'; await store.run('SET', 'cr:engine', J(next)); }
    const { tax, net: rest } = subnet.split(value, p.subnet.bps);
    return why ? { ok2: false, why } : { ok2: true, fee: xrsText(tax), net: xrsText(rest) };
  });
  need(r, 409, 'Someone else is paying right now. Try again.');
  return { went: r.ok2, why: r.why || null, fee: r.fee || null, net: r.net || null };
}

/* ---- what the public can see ---- */
const HIDDEN = 'Hidden by the TWAX team.';
const brief = (p) => ({ n: p.n, at: p.at, name: p.hidden ? HIDDEN : p.name, summary: p.hidden ? '' : p.summary, kind: p.kind, wallet: p.wallet, status: p.status, why: p.why || null, hidden: !!p.hidden, votes: p.vote ? { opensAt: p.vote.opensAt, endsAt: p.vote.endsAt } : null, result: p.result, subnet: p.subnet, deposit: p.escrow ? { practice: p.escrow.practice, state: p.escrow.state, amount: p.escrow.amount } : null });
async function usd() { const pool = await net.readPool().catch(() => null); return pool?.xrsUsd ?? null; }
// What everyone sees until Creators opens. It is always the same and never touches the storage, so
// visitors can't use up what the team's dashboard needs, and nothing private can slip out.
const closedView = () => ({ at: Date.now(), mode: 'closed', open: false, why: ['Applications haven\'t opened yet.'], stopped: null, rules: gov.PRESET, takes: gov.PRESET.depositXrs, preset: gov.PRESET, addresses: { ballot: null, approver: null, dev: null, treasury: null }, switches: { escrow: false, pay: false, split: false, native: false }, kinds: gov.KINDS, disposition: gov.DISPOSITION, xrsUsd: null, projects: [], fees: { total: '0', volume: '0', count: 0, by: {}, events: [], practice: null }, turnout: { votes: 0, approved: 0, average: null }, log: [] });
async function overview() {
  const [ps, r, addr, treasury, tax, events, engine, log, why, stop, xrsUsd] = await Promise.all([all(), getRules(), getAddr(), getTreasury(), fees(), store.list('cr:events', 30), practice() ? store.getObj('cr:engine') : null, store.list('cr:log', 20), blockers(), stopped(), usd()]);
  const done = ps.filter((p) => p.result);
  return { at: Date.now(), mode: gov.mode(), open: !why.length, why, stopped: stop ? { at: stop.at, why: stop.shown ? stop.why || '' : '' } : null, rules: r.rules, takes: xrsText(depositOf(r.rules)), preset: gov.PRESET, addresses: { ...addr, treasury }, switches: { ...gov.switches(), native: subnet.native.ready() }, kinds: gov.KINDS, disposition: gov.DISPOSITION, xrsUsd,
    projects: ps.filter((p) => p.status !== 'deposit').slice(0, 200).map(brief),
    fees: { ...tax, events, practice: engine ? { total: engine.accounts[addr.dev] || '0', events: engine.events.filter((e) => e.event === 'SubnetTaxCollected').slice(0, 20) } : null },
    turnout: { votes: done.length, approved: done.filter((p) => p.status === 'approved').length, average: done.length ? done.reduce((s, p) => s + Number((BigInt(p.result.took) * 10000n) / BigInt(p.result.eligible)) / 100, 0) / done.length : null }, log };
}
async function project(n) {
  const p = await getProject(n); need(p, 404, 'That project doesn\'t exist.');
  const live = p.status === 'voting' ? await count(p, Infinity, true) : null, counted = live ? live.counted : p.result ? unpack((await store.run('GET', 'cr:count:' + n)) || pack([])) : [];
  const notes = Object.entries(await store.hashAll('cr:notes:' + n)).map(([w, x]) => ({ wallet: w, text: x.hidden ? HIDDEN : x.t, at: x.at, hidden: !!x.hidden })).sort((a, b) => b.at - a.at).slice(0, 200);
  const step = await nextStep(p), { proof, pending, ...pub } = p, tax = (await fees()).by[n] || null, chain = p.status === 'voting' ? await net.readChain() : null;
  if (p.status === 'deposit') Object.assign(pub, { name: `Application ${n}`, summary: '', scope: '', audience: '', link: '' }); // nothing is published before the deposit
  if (p.hidden) Object.assign(pub, { name: HIDDEN, summary: '', scope: '', audience: '', link: '' });
  if (live) delete live.counted;
  return { at: Date.now(), mode: gov.mode(), switches: { ...gov.switches(), native: subnet.native.ready() }, takes: xrsText(depositOf(p.rules)), project: { ...pub, proof: p.hidden || p.status === 'deposit' ? null : proof, busy: !!pending }, tally: live, voters: counted.slice(0, 100), voterCount: counted.length, notes, kinds: gov.KINDS, disposition: gov.DISPOSITION, step: step ? { ...step, text: STEP_TEXT[step.step] } : null, tax,
    amounts: p.vote ? Object.fromEntries(Object.values(gov.CHOICES).map((c) => [c, xrsText(gov.voteAmount(practice() ? 'practice' : 'live', n, c))])) : null, counting: p.status === 'voting' && Date.now() >= p.vote.endsAt ? { endSlot: p.vote.endSlot || null, slot: chain.slot } : null };
}
async function snapshot(n) {
  const p = await getProject(n), powers = p?.vote && (await powersOf(n)); need(powers, 404, 'There is no snapshot for that project.');
  return { n, startSlot: p.vote.startSlot, endSlot: p.vote.endSlot || null, ballot: p.vote.ballot, eligible: p.vote.eligible, hash: p.vote.snapHash, rules: p.rules, kind: practice() ? 'practice' : 'live', result: p.result, powers };
}
async function me(n, address) {
  const p = await getProject(n), a = real(address); need(p?.vote, 404, 'Voting hasn\'t opened on that project.');
  const powers = (await powersOf(n)) || {}, v = await votesOf(p, true), last = gov.lastVote(Object.hasOwn(v, a) ? v[a] : [], p.vote.startSlot, p.vote.endSlot || Infinity);
  return { power: Object.hasOwn(powers, a) ? powers[a] : '0', choice: last?.c || null, sig: last?.g || null, note: Object.hasOwn(await store.hashAll('cr:notes:' + n), a), half: await owed(a, n) };
}

/* ---- what the team can do, from the dashboard ----
   Nobody can change a vote, a result or where a deposit goes. */
const pasted = (v) => { const a = net.realAddress(String(v || '').trim()); if (!a) throw new Refuse(400, 'That isn\'t a valid Xeris address. Copy it again from the wallet. Never paste a seed phrase or private key.', { field: 'address' }); return a; };
const admin = {
  async view() {
    const [o, ps, next, users, waiting] = await Promise.all([overview(), all(), Promise.all(['dev', 'approver'].map(async (which) => { const x = await store.getObj('cr:next:' + which); return x && { which, ...x }; })).then((l) => l.filter(Boolean)), store.hashAll('users'), getRules()]);
    const admins = Object.values(users).filter((u) => u?.role === 'admin').length;
    return { ...o, practiceRules: gov.PRACTICE, version: waiting.version, isPreset: !!waiting.preset, by: waiting.by || null, savedAt: waiting.at || null, fields: gov.FIELDS, projects: ps.slice(0, 200).map((p) => ({ ...brief(p), name: p.name, summary: p.summary, busy: !!p.pending })), waiting: next, admins, voting: ps.some((p) => p.status === 'voting' || p.status === 'pending') };
  },
  async rules(b, by) {
    const r = gov.readRules(b.rules, practice()); if (r.error) throw new Refuse(400, r.error, { field: r.field });
    const ok = await store.withLock('cr:new', async () => { const old = await getRules(); await store.tx([['SET', 'cr:rules', J({ version: old.version + 1, rules: r.rules, by, at: Date.now() })], ...note('rules', 'The rules for new applications were changed.')]); return true; });
    need(ok, 409, 'Someone is applying right now. Try again.');
  },
  async address(b) {
    need(b.which === 'ballot', 400, 'That request could not be read.'); const a = pasted(b.address), addr = await getAddr();
    need(!(await all()).some((p) => ['voting', 'pending'].includes(p.status)), 409, 'A vote is open, so the voting address can\'t change until it ends.');
    need(a !== addr.dev && a !== addr.approver && (practice() || a !== (await getTreasury())), 409, 'Use a wallet that does nothing else for votes.');
    const ok = await store.withLock('cr:addr', async () => { await store.tx([['SET', 'cr:addr', J({ ...(await getAddr()), ballot: a })], ...note('address', `The voting address is now ${a}.`)]); return true; });
    need(ok, 409, 'Someone else is changing this. Try again.'); return a;
  },
  // The treasury takes charge of deposits, so it has to stay put while any are open.
  async treasury(a) {
    if (gov.mode() === 'closed') return; const addr = await getAddr();
    need(!a || (a !== addr.approver && (practice() || a !== addr.ballot)), 409, 'The treasury has to be a different wallet from the approver and the voting address.');
    need(!(await all()).some((p) => p.escrow && !p.escrow.practice && !p.escrow.overdue && !['released', 'refunded'].includes(p.escrow.state)), 409, 'Creators\' deposits are open, so the treasury address can\'t change until they are settled.');
  },
  // The fee wallet and the approver: one administrator asks, a different one confirms. On the live site
  // the second one has to have been an administrator for 3 days, so nobody can invite a stand-in.
  async dev(b, by) {
    const which = b.which === 'approver' ? 'approver' : 'dev', what = which === 'dev' ? 'fee wallet' : 'approver wallet', key = 'cr:next:' + which;
    const users = Object.values(await store.hashAll('users')).filter((u) => u?.role === 'admin'), ids = users.map((u) => u.id);
    const alone = practice() && users.length === 1; // the test site may have only one person
    return (await store.withLock('cr:addr', async () => {
      const next = await store.getObj(key), addr = await getAddr();
      if (b.act === 'cancel') { await store.run('DEL', key); return { state: 'cancelled', what }; }
      if (b.act === 'confirm') {
        need(next && Date.now() - next.at < 7 * DAY, 409, 'Nothing is waiting to be confirmed.'); need(b.address === next.address, 409, 'The address changed. Look at it again.');
        need(next.by !== by, 403, 'A different administrator has to confirm this.'); need(ids.includes(next.by), 409, 'The person who asked is no longer an administrator. Start again.');
        const u = users.find((x) => x.id === by); need(practice() || (u && Date.now() - Math.max(u.createdAt || 0, u.roleAt || 0) >= 3 * DAY), 403, 'You became an administrator less than 3 days ago, so you can\'t confirm this yet.');
      }
      const a = b.act === 'confirm' ? next.address : pasted(b.address);
      need(a !== addr[which], 409, `That is already the ${what}.`); need(a !== addr.ballot, 409, 'That is the voting address. Use a different wallet.');
      if (which === 'approver') need(a !== (await getTreasury()), 409, 'The approver has to be someone other than the treasury.');
      if (b.act !== 'confirm' && !alone) { await store.run('SET', key, J({ address: a, by, at: Date.now() }), 'EX', 7 * 86400); return { state: 'waiting', address: a, what }; }
      await store.tx([['SET', 'cr:addr', J({ ...addr, [which]: a })], ['DEL', key], ...note('address', `The ${what} is now ${a}.`)]);
      return { state: 'changed', address: a, what };
    })) || (() => { throw new Refuse(409, 'Someone else is changing this. Try again.'); })();
  },
  hide: (b) => change(Number(b.n), (p) => { p.hidden = b.on === true; return note('hidden', `The text of ${label(p)} was ${p.hidden ? 'hidden' : 'shown again'}. Its vote and deposit aren't affected.`); }),
  async note(b) { const n = Number(b.n), w = String(b.wallet), all_ = await store.hashAll('cr:notes:' + n); need(Object.hasOwn(all_, w), 404, 'That comment doesn\'t exist.'); await store.tx([['HSET', 'cr:notes:' + n, w, J({ ...all_[w], hidden: b.on === true })], ...note('hidden', `A comment on project ${n} was ${b.on === true ? 'hidden' : 'shown again'}.`)]); },
  active: (b) => change(Number(b.n), (p) => { need(p.subnet, 409, 'That project isn\'t approved.'); p.subnet.active = b.on === true; return note('active', `Payments to ${label(p)} were ${p.subnet.active ? 'resumed' : 'paused'}.`); }),
  async stop(b, by) { if (b.on === true) await store.tx([['SET', 'cr:stop', J({ by, at: Date.now(), why: gov.clean(b.why).slice(0, 200) })], ...note('stop', 'The creator economy was paused. Votes carry on.')]); else await store.tx([['DEL', 'cr:stop'], ...note('stop', 'The creator economy was resumed.')]); },
  // Only on the test site, so nobody has to wait for a vote to run out.
  end: (b) => { need(practice(), 409, 'Votes can only be ended early on the test site.'); return change(Number(b.n), (p) => { need(p.status === 'voting', 409, 'That vote has already ended.'); p.vote.endsAt = Math.min(p.vote.endsAt, Date.now()); return note('vote.end', `Voting on ${label(p)} was ended early for testing.`); }); },
};
module.exports = { closedView, touch, ask, prove, practiceDeposit, start, sendJob, checkJob, dropJob, payNew, practicePay, payment: async (id) => { const y = await getPayment(id); need(y, 404, 'That payment has expired.'); return { ...y, ...(await payState(y)) }; }, overview, project, snapshot, me, admin, _: { sync, slotAt, openVote, finish, getProject, change } };
