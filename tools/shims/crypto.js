// The browser build of the Xeris SDK only uses wallet signing (done by the wallet itself).
// Node's crypto is needed only for local keypairs and ZK proofs, which this site never uses.
module.exports = new Proxy({}, { get: (_, k) => () => { throw new Error(`crypto.${String(k)} is not available in the browser build`); } });
