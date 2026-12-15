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

## Work on it locally

```
npm install          # only needed to rebuild icons
node build.mjs       # rebuild all pages (or: node build.mjs token burn)
npm run serve        # open http://localhost:8080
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
