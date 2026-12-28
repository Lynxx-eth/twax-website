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
| `tools/whitepaper_pdf.py` | Builds the white paper PDF from `src/whitepaper.html` (`npm run pdf`). |
| `tools/fake-node.mjs` | A stand-in Xeris node for testing the live market panel locally. |
| `tools/` | Also screenshot and test scripts used during development (Playwright). |

Files in `site/*.html` are generated. Change `src/` or `build.mjs` and run `node build.mjs`, otherwise your edits will be overwritten.

## The buy page (the Mint)

`buy.html` guides people through buying TWAX on the official Xeris apps: prepare, bridge USDC to xUSDC, get XRS, swap XRS for TWAX, check it arrived. People who already hold XRS can jump straight to the swap. The page also has a "Stuck? Common problems" section and the safety rules. Purchases happen on `dex.xerisweb.com` in the buyer's own wallets. This site never signs transactions or holds funds.

**Verified token facts** (read from the Xeris mainnet node on 18 Dec 2026):

| | |
| --- | --- |
| Token ID | `lp_twax-0mjttf5aik` |
| Launchpad coin | `twax-0mjttf5aik` |
| Name / symbol | Together We Are ※eris / TWAX |
| Max supply | 1,000,000,000 (9 decimals), minting managed by the Xeris Launchpad |
| Minted | all 1,000,000,000 (launchpad sale finished, checked 23 Dec 2026) |
| Trading pool | `lp_twax-0mjttf5aik_xrs_pool` (TWAX/XRS) |
| Look-alike to warn about | `lp_twax-15xqcbru2s` (also uses the symbol TWAX) |

## Live market data

`api/market.js` (a Vercel function) reads the official node at `https://mainnetrpc.xerisweb.com`:
- TWAX supply from `/tokens`, matched by token ID, symbol and name
- XRS in US dollars from the `xrs-xusdc-mainnet-v1` pool reserves
- the TWAX price from its TWAX/XRS pool reserves (the launchpad routes are only a fallback)

If a value can't be read it is returned as `null` and the page says so. Nothing is estimated or invented. `site/assets/js/market.js` shows the panel on the home and buy pages, refreshes every 30 seconds and draws the live chart from prices this browser has seen. Settings can be overridden with the variables in `.env.example`.

The live numbers only work on the deployed site (Vercel). The Claude preview can't reach outside servers, so there it shows a clear "unavailable here" state.

## Work on it locally

```
npm install          # only needed to rebuild icons
node build.mjs       # rebuild all pages (or: node build.mjs token burn)
npm run dev          # http://localhost:3000, works like Vercel (clean URLs, 404 page, /api functions)
```

Use a local server: opening the files directly with `file://` blocks the 3D modules.

To test the live market panel without the real node:

```
node tools/fake-node.mjs &
TWAX_ALLOW_LOCAL_NODE=1 XERIS_MAINNET_RPC=http://127.0.0.1:8799 npm run dev
```

Never set `TWAX_ALLOW_LOCAL_NODE` on Vercel.

## Operations dashboard

The private dashboard at `/ops` is described in [docs/OPERATIONS.md](docs/OPERATIONS.md). See also [where the project stands](docs/STATUS.md), [security](docs/SECURITY.md), [running a node](docs/NODE.md) [the subnet request to Xeris](docs/SUBNET-SPEC.md) and [the brief for security testers](docs/PENTEST.md). Run `npm test` before every push.

## White paper

The web edition in `src/whitepaper.html` is the source of truth. After editing it, run `npm run pdf` (needs `pip install reportlab`) to rebuild `site/assets/docs/TWAX-Protocol-White-Paper-v2.2.pdf`, so the PDF always matches. Version 2.2 labels every feature Live, Planned or Retired. When a planned feature goes live, update its label in the paper, remove the `notice` for that page in `build.mjs`, and rebuild.

## Security

- **Strict Content Security Policy.** Scripts load only from this site, and the only inline script (the import map) is allowed by its hash. The site can't be framed by other sites, and only talks to its own `/api`. The policy lives in `vercel.json` and is generated by `build.mjs`. If you change the import map, run `node build.mjs --write-csp`.
- **Other headers:** HSTS, no MIME sniffing, no framing, a locked-down Permissions-Policy, and same-origin isolation.
- **Build-time safety checks.** `node build.mjs` stops with an error if any page links to a site outside the allowlist (`LINK_HOSTS` in `build.mjs`: the official Xeris domains), uses an `http://` link, adds an inline script or `onclick`-style handler, or opens a new tab without `rel="noopener"`. A phishing link can't slip in through an edit or a pull request without failing the deploy.
- **The market API is read-only.** It only accepts an `https` node on `xerisweb.com`, checks the token by ID, symbol and name, refuses oversized or redirected answers, and returns `null` rather than guessing.
- **Wallets are used in three places only:** `/ops` for administrators, `/creators` for applying, voting and paying a project, and `/faucet` for signing a free message to claim. The site never holds a key. Every buy happens on the official Xeris apps.

## Deploy on Vercel

Import the GitHub repo on vercel.com/new. `vercel.json` already sets the build command (`node build.mjs`) and the output folder (`site`), so leave the defaults. Every push rebuilds the site. Add your domain later under Project → Settings → Domains.

## Still to do

- Social links are placeholders (`href="#"` with `data-soon`): update `SOCIALS` in `build.mjs` and the four cards in `src/community.html`.
- Confirm the TWAX price source once deployed: open `/api/market?probe=1` on the live site, or run `node tools/probe-xeris.mjs` on any computer. It lists which Xeris node routes answer. `/api/market` tries the launchpad quote, the launchpad contract state, `/launchpads` and `/contracts` (for a graduated TWAX/XRS pool) in that order.
- The notify form in `src/community.html` sends nothing yet. Connect a form service in `site/assets/js/pages/community.js`.
- The burn report on `burn.html` shows zeros until the burn program exists.
- Set `og:image` in `build.mjs` to an absolute URL once you have a domain.

## Credits and licences

- three.js (MIT), GSAP with ScrollTrigger, SplitText and ScrambleText (GSAP standard no-charge licence), Lenis (MIT)
- Fonts: Dela Gothic One, Manrope, JetBrains Mono (SIL Open Font Licence)
- Animated icons: Material Line Icons by Vjacheslav Trushkin (MIT), plus a few drawn in the same style
- Earth textures: NASA (public domain), via the three.js example textures
- Studio and warehouse light panoramas: Poly Haven (CC0)
- Lava photo and cloud noise: three.js example textures (MIT)
