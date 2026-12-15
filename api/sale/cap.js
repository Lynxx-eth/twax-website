// GET /api/sale/cap?address=... → how much of the 210,000 TWAX cap this wallet has used
const { ENV, fetchJSON, isAddress, purchasedBy, send } = require('../_lib/xeris');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET' });
  const address = new URL(req.url, 'http://x').searchParams.get('address');
  if (!isAddress(address)) return send(res, 400, { error: 'Send a valid wallet address' });
  if (!ENV.sale || !ENV.rpc) return send(res, 200, { configured: false, address, used: 0, cap: ENV.cap });
  try {
    const r = await fetchJSON(`${ENV.rpc}/contract/${encodeURIComponent(ENV.sale)}`);
    if (!r.ok) return send(res, 502, { error: 'Could not read the sale contract' });
    const used = purchasedBy(r.body, address);
    return send(res, 200, { configured: true, address, used, cap: ENV.cap, left: Math.max(0, ENV.cap - used) }, 'private, max-age=5');
  } catch (e) {
    return send(res, 504, { error: 'The Xeris network did not answer in time' });
  }
};
