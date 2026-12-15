# TWAX website

A 12-page website for the TWAX community token, with a live 3D scene on every page. Plain HTML, CSS and JavaScript.

## How the project is laid out

| Folder / file | What it is |
| --- | --- |
| `src/<page>.html` | The body content of each page. **Edit page content here.** |
| `src/<page>.css` | Styles used only by that page. |
| `build.mjs` | Wraps each `src` page in the shared head, nav, transitions and footer and writes `site/<page>.html`. Also holds the page list, nav and footer. |
| `site/` | The finished website that gets deployed. |
| `site/assets/css/site.css` | Shared design system: colours, type, buttons, effects. |
| `site/assets/js/site.js` | Shared engine: smooth scroll, nav, page transitions, reveals, toasts, confetti, 3D loader. |
| `site/assets/js/three-kit.js` | Shared 3D tools, including the TWAX coin built from the logo. |
| `site/assets/js/scenes/` | One 3D scene per page. |
| `src/404.html` | The page Vercel shows for any wrong address. It uses `<base href="/">` so it works at any depth, like `/token/abc`. |
| `site/assets/js/pages/` | One script per page for its interactions. |
| `gen-icons.cjs` | Rebuilds `site/assets/js/icons.js` from the animated icon set (needs `npm install`). |
| `tools/` | Screenshot and test scripts used during development (Playwright). |

Files in `site/*.html` are generated. Change `src/` or `build.mjs` and run `node build.mjs`, otherwise your edits will be overwritten.

## The buy page (the Mint)

`buy.html` is where TWAX will be bought at launch. Until then it shows "Sale not open yet" and offers a practice run that touches nothing real.

| Piece | File |
| --- | --- |
| Launch settings (the switch) | `site/assets/js/buy/config.js` |
| Wallet connection (Xeris wallet via the official SDK, or the practice wallet) | `site/assets/js/buy/wallet.js` |
| Sale status, cap lookups, price | `site/assets/js/buy/sale.js` |
| The purchase flow on the page | `site/assets/js/pages/buy.js` |
| The 3D vault | `site/assets/js/scenes/buy.js` |
| Server functions on Vercel | `api/sale/status.js`, `api/sale/cap.js`, `api/xeris.js` (secure relay to the Xeris node) |
| Server settings | Vercel environment variables, listed in `.env.example` |
| Browser build of the Xeris SDK | `site/assets/vendor/xeris-sdk.esm.js` (rebuild with `npm run bundle-sdk`) |

**Going live, in order:**
1. Write the sale contract. It must enforce the 210,000 per-wallet cap and refunds. Deploy it on the Xeris **testnet**.
2. In Vercel, set `XERIS_RPC_URL`, `XERIS_EXPLORER_URL` and `SALE_CONTRACT_ID` (see `.env.example`).
3. Update `fromContractState` and `purchasedBy` in `api/_lib/xeris.js`, and `saleMethod` plus the arguments in `wallet.js`, to match the contract's real field and method names.
4. In `config.js`, set `mode: 'testnet'`, `saleContractId`, `explorerTxUrl`, then test real purchases with test XRS.
5. After an independent audit and legal review, deploy on mainnet and switch the settings to `mode: 'mainnet'` and the mainnet node.

The site never holds keys or funds. Every purchase is signed in the buyer's own wallet, and the contract enforces the rules.

## Work on it locally

```
npm install          # only needed to rebuild icons
node build.mjs       # rebuild all pages (or: node build.mjs token burn)
npm run dev          # http://localhost:3000, works like Vercel (clean URLs, 404 page, /api functions)
```

Use a local server: opening the files directly with `file://` blocks the 3D modules.

## Deploy on Vercel

Import the GitHub repo on vercel.com/new. `vercel.json` already sets the build command (`node build.mjs`) and the output folder (`site`), so leave the defaults. Every push rebuilds the site. Add your domain later under Project → Settings → Domains.

## Before launch

- Social links are placeholders (`href="#"` with `data-soon`): update `SOCIALS` in `build.mjs` and the four cards in `src/community.html`.
- The notify form in `src/community.html` sends nothing yet. Connect a form service in `site/assets/js/pages/community.js`.
- The burn report on `burn.html` shows loading placeholders until there is on-chain data.
- Set `og:image` in `build.mjs` to an absolute URL once you have a domain.

## Credits and licences

- three.js (MIT), GSAP with ScrollTrigger, SplitText and ScrambleText (GSAP standard no-charge licence), Lenis (MIT)
- Fonts: Dela Gothic One, Manrope, JetBrains Mono (SIL Open Font Licence)
- Animated icons: Material Line Icons by Vjacheslav Trushkin (MIT), plus a few drawn in the same style
- Earth textures: NASA (public domain), via the three.js example textures
- Studio and warehouse light panoramas: Poly Haven (CC0)
- Lava photo and cloud noise: three.js example textures (MIT)
