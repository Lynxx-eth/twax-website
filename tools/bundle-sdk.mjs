// Bundles the Xeris SDK's browser wallet class (XerisDApp) into one ES module.
// Run: node tools/bundle-sdk.mjs  (needs npm install first)
import { build } from 'esbuild';
await build({
  entryPoints: ['tools/shims/entry.js'],
  bundle: true, format: 'esm', platform: 'browser', target: 'es2020', minify: true,
  outfile: 'site/assets/vendor/xeris-sdk.esm.js',
  alias: { crypto: './tools/shims/crypto.js', fs: './tools/shims/empty.js' },
  inject: ['tools/shims/buffer-global.js'],
  define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  logLevel: 'warning',
});
console.log('bundled site/assets/vendor/xeris-sdk.esm.js');
