// GET /api/sale/status → the live state of the TWAX sale
const { ENV, fetchJSON, fromContractState, send } = require('../_lib/xeris');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET' });
  if (!ENV.sale || !ENV.rpc) {
    return send(res, 200, { configured: false, network: ENV.network, status: 'not-open', opensAt: ENV.opensAt }, 'public, s-maxage=30');
  }
  try {
    const r = await fetchJSON(`${ENV.rpc}/contract/${encodeURIComponent(ENV.sale)}`);
    if (!r.ok) return send(res, 502, { error: 'Could not read the sale contract', upstream: r.status });
    return send(res, 200, { configured: true, network: ENV.network, ...fromContractState(r.body) }, 'public, s-maxage=10, stale-while-revalidate=20');
  } catch (e) {
    return send(res, 504, { error: 'The Xeris network did not answer in time' });
  }
};
