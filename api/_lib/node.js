// What our own node server tells the dashboard, and how that is judged.
// The server sends a small report every 2 minutes (tools/node/report.sh). It can only report: the key
// it holds can't sign in, read anything or change anything else.
const FRESH = 10 * 6e4; // silent for longer than this means we no longer know
const BEHIND = 30; // blocks
const int = (v, max = 1e12) => (Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null);

// Keeps only the known fields, in range. Anything else becomes null, never a guess.
function clean(b, old, now = Date.now()) {
  if (b?.net !== 'testnet' && b?.net !== 'mainnet') return null;
  const height = int(b.height), same = old && old.net === b.net;
  const moved = height !== null && same && old.height !== null && height > old.height;
  return { at: now, net: b.net, running: b.running === true, rpc: b.rpc === true, height, ref: int(b.ref),
    cpu: int(b.cpu, 100), mem: int(b.mem, 100), disk: int(b.disk, 100), up: int(b.up), keysPrivate: typeof b.keys === 'boolean' ? b.keys : null,
    movedAt: moved ? now : same ? old.movedAt : null };
}
const lag = (n) => (n.height === null || n.ref === null ? null : Math.max(0, n.ref - n.height));

function steps(n, hasKey, now = Date.now()) {
  const s = (id, label, state, evidence) => ({ id, label, state, evidence });
  const L = ['Node running', 'Connected to the network', 'Caught up with the chain'];
  if (!n) { const t = hasKey ? 'Waiting for the server\'s first report.' : 'No node server is connected yet.'; return [s('process', L[0], 'none', t), s('connected', L[1], 'none', 'Starts once the node is running.'), s('synced', L[2], 'none', 'Starts once the node is connected.')]; }
  const mins = Math.round((now - n.at) / 6e4);
  if (now - n.at > FRESH) return ['process', 'connected', 'synced'].map((id, i) => s(id, L[i], 'unknown', `The server last reported ${mins} minutes ago.`));
  const where = n.net === 'testnet' ? 'Xeris testnet, for practice.' : 'Xeris mainnet.';
  if (!n.running) return [s('process', L[0], 'no', 'The server is on, but the node program is stopped.'), s('connected', L[1], 'no', 'The node isn\'t running.'), s('synced', L[2], 'no', 'The node isn\'t running.')];
  const l = lag(n), growing = n.movedAt && now - n.movedAt < FRESH;
  return [s('process', L[0], 'yes', where),
    s('connected', L[1], !n.rpc ? 'no' : n.movedAt === null ? 'unknown' : growing ? 'yes' : 'no', !n.rpc ? 'The node isn\'t answering.' : n.movedAt === null ? 'Needs a second report to see new blocks arrive.' : growing ? 'New blocks are arriving.' : 'No new block has arrived for over 10 minutes.'),
    s('synced', L[2], l === null ? 'unknown' : l <= BEHIND ? 'yes' : 'no', l === null ? 'The block height can\'t be compared with the network.' : l <= BEHIND ? `At block ${n.height.toLocaleString('en-US')}.` : `${l.toLocaleString('en-US')} blocks behind.`)];
}
function alerts(n, now = Date.now()) {
  const a = [], add = (id, level, title, text) => a.push({ id: 'node:' + id, level, title, text });
  if (!n) return a;
  if (now - n.at > FRESH) { add('silent', 'high', 'Node server went quiet', `No report for ${Math.round((now - n.at) / 6e4)} minutes. The server may be off or offline.`); return a; }
  if (!n.running) add('stopped', 'high', 'Node program stopped', 'The server is on, but the Xeris node isn\'t running.');
  else if (!n.rpc) add('rpc', 'high', 'Node not answering', 'The node program is running but doesn\'t answer.');
  if (n.running && lag(n) > BEHIND) add('behind', 'medium', 'Node is behind', `${lag(n).toLocaleString('en-US')} blocks behind the network.`);
  if (n.disk >= 85) add('disk', 'high', 'Node disk is filling up', `${n.disk}% full. Add space before it fills.`);
  if (n.mem >= 90) add('memory', 'medium', 'Node memory is high', `${n.mem}% used.`);
  if (n.keysPrivate === false) add('keys', 'high', 'Node key files are exposed', 'Other programs on the server can read them. Run health.sh there.');
  return a;
}
const view = (n, now = Date.now()) => (n ? { at: n.at, net: n.net, fresh: now - n.at <= FRESH, running: n.running, height: n.height, behind: lag(n), cpu: n.cpu, mem: n.mem, disk: n.disk, up: n.up } : null);
module.exports = { clean, steps, alerts, view };
