// Checks Xeris and TWAX every 15 minutes, even when nobody has the dashboard open.
// vercel.json makes this function private: it has no public address and only Vercel's scheduler can start it.
const { check } = require('./ops');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' || req.headers['ce-type'] !== 'com.vercel.schedule.v1beta') { res.statusCode = 404; return res.end(); }
  try {
    const r = await check();
    console.log(JSON.stringify({ ops: 'watch', ...(r || { skipped: 'not set up' }) }));
    res.statusCode = 200;
  } catch (e) { console.error(JSON.stringify({ ops: 'watch.failed', kind: e.name })); res.statusCode = 500; }
  res.end();
};
