// Sends alerts to one Telegram chat. It never throws, so a Telegram problem can't break the dashboard,
// and it never logs the address it calls, because that address contains the bot token.
const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT = process.env.TELEGRAM_CHAT_ID || '';
const LOCAL = !process.env.VERCEL && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.TELEGRAM_TEST_API || '') ? process.env.TELEGRAM_TEST_API : '';
const ready = () => /^\d{5,}:[\w-]{30,}$/.test(TOKEN) && /^-?\d{3,}$/.test(CHAT);
async function send(lines) {
  if (!ready() || !lines.length) return false;
  const where = process.env.VERCEL_ENV === 'production' ? 'TWAX Operations' : 'TWAX Operations (preview)';
  const text = [where, ...lines.slice(0, 10), ...(lines.length > 10 ? [`And ${lines.length - 10} more. Open the dashboard.`] : [])].join('\n').slice(0, 3500);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(`${LOCAL || 'https://api.telegram.org'}/bot${TOKEN}/sendMessage`, { method: 'POST', signal: ctl.signal, redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: CHAT, text, disable_web_page_preview: true }) });
    if (!r.ok) console.error(JSON.stringify({ ops: 'telegram.failed', status: r.status }));
    return r.ok;
  } catch (_) { console.error(JSON.stringify({ ops: 'telegram.failed', status: 0 })); return false; } finally { clearTimeout(t); }
}
module.exports = { ready, send };
