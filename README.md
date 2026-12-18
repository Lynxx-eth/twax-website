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

`buy.html` guides people through buying TWAX on the official Xeris DEX in five steps: prepare, bridge USDC to xUSDC, get XRS, swap XRS for TWAX, check it arrived. Purchases happen on `dex.xerisweb.com` in the buyer's own wallets. This site never signs transactions or holds funds.

**Verified token facts** (read from the Xeris mainnet node on 18 Dec 2026):

| | |
| --- | --- |
| Token ID | `lp_twax-0mjttf5aik` |
| Launchpad coin | `twax-0mjttf5aik` |
| Name / symbol | Together We Are ※eris / TWAX |
| Max supply | 1,000,000,000 (9 decimals), minting managed by the Xeris launchpad |
| Look-alike to warn about | `lp_twax-15xqcbru2s` (also uses the symbol TWAX) |

## Live market data

`api/market.js` (a Vercel function) reads the official node at `https://mainnetrpc.xerisweb.com`:
- TWAX supply from `/tokens`, matched by token ID, symbol and name
- XRS in US dollars from the `xrs-xusdc-mainnet-v1` pool reserves
- the TWAX price from the launchpad quote, or from the launchpad curve reserves

If a value can't be read it is returned as `null` and the page says so. Nothing is estimated or invented. `site/assets/js/market.js` shows the panel on the home and buy pages, refreshes every 30 seconds and draws the live chart from prices this browser has seen. Settings can be overridden with the variables in `.env.example`.

The live numbers only work on the deployed site (Vercel). The Claude preview can't reach outside servers, so there it shows a clear "unavailable here" state.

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
