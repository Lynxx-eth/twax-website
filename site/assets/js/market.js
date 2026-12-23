// Live TWAX market panel: price, market cap, fully diluted value, supply minted, live chart.
// Reads /api/market (which reads the official Xeris mainnet node) every 30 seconds.
// The chart is built from prices this browser has seen; it never invents points.
import { icon, popNumber, RM } from './site.js';

export const TOKEN_ID = 'lp_twax-0mjttf5aik';
export const MAX_SUPPLY = 1_000_000_000;
// last value read by hand from the Xeris mainnet node, shown only if live data can't load
export const SNAPSHOT = { supply: 1000000000, when: '23 Dec 2026' };
const KEY = 'twax-px-v1';
const subs = new Set();
let last = null;

const usd = (v) => {
  if (v == null) return '—';
  if (v >= 1e4) return '$' + Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v);
  if (v >= 1) return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return '$' + v.toLocaleString('en-US', { maximumSignificantDigits: 4 });
};
const int = (v) => Math.round(v).toLocaleString('en-US');
const xrs = (v) => (v == null ? '' : v.toLocaleString('en-US', { maximumSignificantDigits: 4 }) + ' XRS');

function loadSeries() { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); const cut = Date.now() - 864e5; return a.filter((p) => p[0] > cut); } catch (_) { return []; } }
function saveSeries(a) { try { localStorage.setItem(KEY, JSON.stringify(a.slice(-600))); } catch (_) {} }

let series = loadSeries();
let got = false, timer = null, polling = false;

// One poller per page, shared by every panel and scene that wants market data.
// Subscribers get the latest reading, or null when live data can't be loaded.
export function subscribe(fn) { subs.add(fn); if (got) fn(last); poll(); return () => subs.delete(fn); }

async function tick() {
  try {
    const j = await fetchMarket();
    last = j;
    if (j.priceUsd > 0) { series.push([Date.now(), j.priceUsd]); saveSeries(series); }
  } catch (_) { last = null; }
  got = true;
  subs.forEach((f) => f(last));
}
function poll() {
  if (polling) return;
  polling = true;
  tick();
  const start = () => { if (!timer) timer = setInterval(tick, 30000); };
  const stop = () => { clearInterval(timer); timer = null; };
  start();
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : (tick(), start())));
}

async function fetchMarket() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch('/api/market', { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (!j.ok || j.token?.id !== TOKEN_ID) throw new Error('bad data');
    return j;
  } finally { clearTimeout(t); }
}

function shell() {
  return `
  <div class="mkt-top"><span class="mkt-st" data-st><span class="dot"></span><span data-stt>Connecting to Xeris</span></span><span class="mkt-upd" data-upd></span></div>
  <div class="mkt-grid">
    <div class="mkt-c"><span>Price</span><b data-k="price">—</b><small data-k="pxrs">&nbsp;</small></div>
    <div class="mkt-c"><span>Market cap</span><b data-k="mcap">—</b><small>Price × TWAX minted</small></div>
    <div class="mkt-c"><span>Fully diluted</span><b data-k="fdv">—</b><small>Price × 1,000,000,000</small></div>
    <div class="mkt-c"><span>Minted so far</span><b data-k="supply">—</b><div class="mkt-bar"><i data-k="bar"></i></div><small data-k="pct">&nbsp;</small></div>
  </div>
  <div class="mkt-chart"><svg data-chart preserveAspectRatio="none" aria-label="TWAX price chart"></svg><p class="mkt-msg" data-msg></p></div>
  <div class="mkt-foot"><p class="src">Read from the official Xeris mainnet node. XRS is priced from the XRS/xUSDC pool. New coins can move fast: these numbers are information, not advice.</p>
  <a class="btn btn-ghost" href="https://launchpad.xerisweb.com/coin/twax-0mjttf5aik" target="_blank" rel="noopener noreferrer">${icon('external-link')}Live chart on the Xeris Launchpad</a></div>`;
}

function draw(box, series) {
  const svg = box.querySelector('[data-chart]'), msg = box.querySelector('[data-msg]');
  const w = svg.clientWidth || 600, h = svg.clientHeight || 180;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const pts = series.filter((p) => p[1] > 0);
  if (pts.length < 2) {
    svg.innerHTML = '';
    msg.textContent = pts.length ? 'Live price recorded. The line grows every 30 seconds while this page is open.' : 'The chart starts once a live price loads.';
    return;
  }
  msg.textContent = '';
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
  let lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  if (hi === lo) { hi *= 1.01; lo *= 0.99; }
  const X = (t) => 8 + ((t - t0) / Math.max(1, t1 - t0)) * (w - 16);
  const Y = (v) => 14 + (1 - (v - lo) / (hi - lo)) * (h - 34);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const up = pts[pts.length - 1][1] >= pts[0][1];
  const col = up ? '#8fd694' : '#ff6b5b';
  const mins = Math.round((t1 - t0) / 60000);
  svg.innerHTML = `<defs><linearGradient id="mg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".28"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    <path d="${d}L${X(t1)},${h - 20}L${X(t0)},${h - 20}Z" fill="url(#mg)"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${X(t1)}" cy="${Y(pts[pts.length - 1][1])}" r="4" fill="${col}"><animate attributeName="r" values="4;7;4" dur="2s" repeatCount="indefinite"/></circle>
    <text x="8" y="${h - 4}" fill="#a3a6aa" font-size="11">${mins < 1 ? 'Last minute' : mins < 120 ? `Last ${mins} min` : `Last ${Math.round(mins / 60)} h`} seen by this browser</text>
    <text x="${w - 8}" y="12" fill="#a3a6aa" font-size="11" text-anchor="end">High ${usd(hi)}</text>`;
}

function render(box, j, series) {
  const set = (k, v) => { const el = box.querySelector(`[data-k="${k}"]`); if (el) el.textContent = v; };
  const st = box.querySelector('[data-st]');
  if (!j) {
    st.className = 'mkt-st off'; box.querySelector('[data-stt]').textContent = 'Live data unavailable here';
    set('supply', int(SNAPSHOT.supply)); set('pct', `${(SNAPSHOT.supply / MAX_SUPPLY * 100).toFixed(1)}% of the cap, read on ${SNAPSHOT.when}`);
    box.querySelector('[data-k="bar"]').style.width = (SNAPSHOT.supply / MAX_SUPPLY * 100) + '%';
    box.querySelector('[data-msg]').textContent = 'Live prices load on the published website, where they update every 30 seconds. Open TWAX on the Xeris Launchpad for the current price.';
    return;
  }
  st.className = 'mkt-st live'; box.querySelector('[data-stt]').textContent = 'Live from Xeris mainnet';
  box.querySelector('[data-upd]').textContent = 'Updated ' + new Date(j.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const first = box.dataset.done !== '1';
  const put = (k, v) => { const el = box.querySelector(`[data-k="${k}"]`); if (!el) return; el.classList.toggle('long', v.length > 9); el.title = v; if (first && !RM) { el.dataset.pop = v; popNumber(el); } else el.textContent = v; };
  put('price', j.priceUsd != null ? usd(j.priceUsd) : 'Not available');
  set('pxrs', j.priceXrs != null ? xrs(j.priceXrs) + ' per TWAX' : 'Check the price on the Xeris Launchpad');
  put('mcap', usd(j.marketCapUsd));
  put('fdv', usd(j.fdvUsd));
  put('supply', int(j.token.supply));
  const pct = (j.token.supply / j.token.maxSupply) * 100;
  set('pct', `${pct.toFixed(1)}% of the 1,000,000,000 cap`);
  box.querySelector('[data-k="bar"]').style.width = pct + '%';
  box.dataset.done = '1';
  draw(box, series);
}

export function mountMarket(box) {
  if (!box) return;
  box.classList.add('mkt');
  box.innerHTML = shell();
  subscribe((j) => render(box, j, series));
  new ResizeObserver(() => draw(box, series)).observe(box.querySelector('.mkt-chart'));
}
