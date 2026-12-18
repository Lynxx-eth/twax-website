// Assembles the static pages: shared head, nav, transitions, footer + page body.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

export const PAGES = [
  { id: 'index', name: 'Home', icon: 'x-coin', blurb: 'The whole protocol on one screen', title: 'TWAX — the community token for the Xeris economy', desc: 'TWAX is a community coin on Xeris Mainnet Beta, traded against XRS: 1,000,000,000 max supply, a 1% wallet launch cap, XRS-backed staking baskets, six-month halvings and verified burns.' },
  { id: 'token', name: 'Token', icon: 'x-layers', blurb: 'Supply, allocation and the 1% cap', title: 'Token — TWAX', desc: 'The 1,000,000,000 TWAX fixed supply, how it is allocated, and the rules that stop extra minting.' },
  { id: 'xeris', name: 'Xeris', icon: 'x-globe', blurb: 'How TWAX connects to XRS', title: 'Xeris and XRS — TWAX', desc: 'How TWAX connects to Xeris: the TWAX/XRS market, XRS native staking and what the Xeris chain provides.' },
  { id: 'staking', name: 'Staking', icon: 'x-basket', blurb: 'XRS-backed wallet baskets', title: 'Staking baskets — TWAX', desc: 'Wallet-level staking baskets backed by real XRS staking, how rewards are split, and the six-month halving schedule.' },
  { id: 'launch', name: 'Launch', icon: 'x-rocket', blurb: 'Fair launch and the wallet cap', title: 'Launch — TWAX', desc: 'The TWAX fair launch, the capped presale alternative, and the 10,000,000 TWAX cumulative purchase cap per wallet.' },
  { id: 'buy', name: 'Buy', icon: 'x-coin', blurb: 'How to buy, step by step', title: 'Buy TWAX — the Mint', desc: 'How to buy TWAX safely on the official Xeris DEX: bridge USDC, get XRS, swap for TWAX (ID lp_twax-0mjttf5aik). Live price and market cap.' },
  { id: 'burn', name: 'Burn', icon: 'x-flame', blurb: 'Buybacks, burns, Year 3', title: 'Buyback and burn — TWAX', desc: 'How TWAX buybacks become verified permanent burns, what funds them, and the post-Year-3 acceleration phase.' },
  { id: 'roadmap', name: 'Roadmap', icon: 'x-route', blurb: 'Five phases to launch and beyond', title: 'Roadmap — TWAX', desc: 'The five TWAX phases: specification, development, testing and security, community launch, ecosystem expansion.' },
  { id: 'whitepaper', name: 'Whitepaper', icon: 'document-list', blurb: 'Read Version 2.0 in full', title: 'Whitepaper — TWAX', desc: 'The TWAX Protocol white paper, Version 2.0 draft, to read online or download as a PDF.' },
  { id: 'build', name: 'Build', icon: 'x-terminal', blurb: 'Open code, APIs and grants', title: 'Build on TWAX', desc: 'Build on TWAX: protocol modules, the public API, open-economy app ideas and developer grants.' },
  { id: 'governance', name: 'Governance', icon: 'x-vote', blurb: 'Staked voting and its limits', title: 'Governance — TWAX', desc: 'How staked TWAX voting is meant to work, what it can decide, and what it can never do.' },
  { id: 'security', name: 'Security', icon: 'x-lock', blurb: 'Audits, testing, risks', title: 'Security and risks — TWAX', desc: 'How TWAX is meant to be tested and audited, the role of AI monitoring, and the risks you should know.' },
  { id: 'community', name: 'Community', icon: 'account-add', blurb: 'FAQ, socials and updates', title: 'Community and FAQ — TWAX', desc: 'Join the TWAX community, get launch updates and read answers to common questions.' },
];
const PRIMARY = ['token', 'xeris', 'staking', 'launch', 'burn'];
const href = (id) => (id === 'index' ? 'index.html' : `${id}.html`);
const SOCIALS = [
  ['twitter-x', 'X'], ['telegram', 'Telegram'], ['discord', 'Discord'], ['github-loop', 'GitHub'],
];

function head(p) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">${p.base ? `\n<base href="${p.base}">\n<meta name="robots" content="noindex">` : ''}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${p.title}</title>
<meta name="claude:search" content="${p.id === 'index' ? 'Multi-page website for the TWAX community token on the Xeris ecosystem. Visitors explore a 3D coin, tokenomics, staking, launch rules, burns, roadmap and the white paper. Black, silver and gold design with hand-drawn lines and live 3D scenes; a crypto project landing site.' : `${p.name} page of the TWAX token website. ${p.desc}`}">
<meta name="description" content="${p.desc}">
<meta name="theme-color" content="#000000">
<meta property="og:title" content="${p.title}">
<meta property="og:description" content="${p.desc}">
<meta property="og:image" content="assets/img/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="assets/img/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="assets/img/apple-touch-icon.png">
<link rel="preload" href="assets/fonts/dela.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="assets/fonts/manrope.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/css/site.css">
${existsSync(`src/${p.id}.css`) ? `<style>\n${readFileSync(`src/${p.id}.css`, 'utf8')}\n</style>` : ''}
<script>
document.documentElement.classList.add('js');
try{var t=sessionStorage.getItem('twax-pt');if(t&&!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('pt-in-'+t)}catch(e){}
</script>
<script type="importmap">{"imports":{"three":"./assets/vendor/three.module.min.js","three/addons/":"./assets/vendor/addons/"}}</script>
</head>`;
}

function svgDefs() {
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <defs>
    <filter id="goo"><feGaussianBlur in="SourceGraphic" stdDeviation="8" result="b"/><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" result="g"/><feComposite in="SourceGraphic" in2="g" operator="atop"/></filter>
    <filter id="boil" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="1" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3.2" xChannelSelector="R" yChannelSelector="G"/></filter>
  </defs>
</svg>`;
}

function nav(p) {
  const more = PAGES.filter((x) => x.id !== 'index' && x.id !== 'buy' && !PRIMARY.includes(x.id));
  return `<a class="skip" href="#main">Skip to content</a>
<header class="nav">
  <a class="brand" href="index.html" data-pt="iris" aria-label="TWAX home"><img class="boil" src="assets/img/coin-512.png" alt="" width="42" height="42"><span>TWAX</span></a>
  <nav class="nav-links" aria-label="Main">
    ${PRIMARY.map((id) => { const x = PAGES.find((q) => q.id === id); return `<a href="${href(id)}" data-label="${x.name}"${p.id === id ? ' aria-current="page"' : ''}>${x.name}</a>`; }).join('\n    ')}
    <div class="more">
      <button class="more-btn" aria-expanded="false" aria-haspopup="true">More <i data-i="chevron-down"></i></button>
      <div class="more-panel" role="menu">
        ${more.map((x) => `<a role="menuitem" href="${href(x.id)}" data-label="${x.name}"${p.id === x.id ? ' aria-current="page"' : ''}><span class="ic"><i data-i="${x.icon}"></i></span><span><b>${x.name}</b><span>${x.blurb}</span></span></a>`).join('\n        ')}
      </div>
    </div>
  </nav>
  <a class="btn venom btn-buy nav-cta" href="buy.html" data-pt="mint"${p.id === 'buy' ? ' aria-current="page"' : ''}><i data-i="x-coin"></i>Buy TWAX</a>
  <button class="burger" aria-label="Menu" aria-expanded="false"><i data-i="close-to-menu-transition"></i></button>
</header>
<div class="mmenu" aria-hidden="false"><i class="bl"></i><i class="bl"></i><i class="bl"></i><i class="bl"></i><i class="bl"></i><i class="bl"></i>
  <nav aria-label="Mobile">${PAGES.map((x, i) => `<a href="${href(x.id)}" style="--i:${i}" data-label="${x.name}"${x.id === 'buy' ? ' data-pt="mint"' : ''}><small>${String(i + 1).padStart(2, '0')}</small>${x.name}</a>`).join('')}</nav>
</div>`;
}

function next(p) {
  const i = PAGES.findIndex((x) => x.id === p.id);
  const n = PAGES[(i + 1) % PAGES.length];
  return `<a class="next" href="${href(n.id)}" data-pt="${n.id === 'buy' ? 'mint' : 'push'}">
  <div class="wrap">
    <div class="k"><i data-i="${n.icon}"></i>Next: ${n.blurb.toLowerCase()}</div>
    <div class="t">${n.name}<i data-i="arrow-right"></i></div>
  </div>
</a>`;
}

function footer() {
  const cols = [
    ['Protocol', ['token', 'xeris', 'staking', 'burn']],
    ['Launch', ['launch', 'buy', 'roadmap', 'whitepaper', 'governance']],
    ['Community', ['build', 'security', 'community']],
  ];
  return `<footer class="foot">
  <div class="wrap">
    <div class="foot-top">
      <div>
        <a class="brand" href="index.html" data-pt="iris"><img class="boil" src="assets/img/coin-512.png" alt="" width="42" height="42"><span>TWAX</span></a>
        <p class="muted small" style="margin-top:16px">Together We Are Xeris. A community coin on Xeris Mainnet Beta, hard-capped at 1,000,000,000.</p>
        <div class="socials">${SOCIALS.map(([ic, n]) => `<a href="#" aria-label="TWAX on ${n} (link coming soon)" data-soon>${`<i data-i="${ic}"></i>`}</a>`).join('')}</div>
        <p class="ph-note">Social links are placeholders until the official accounts are live.</p>
      </div>
      ${cols.map(([h, ids]) => `<div><h4>${h}</h4><ul>${ids.map((id) => `<li><a href="${href(id)}"${id === 'buy' ? ' data-pt="mint"' : ''}>${PAGES.find((x) => x.id === id).name}</a></li>`).join('')}</ul></div>`).join('\n      ')}
    </div>
    <div class="foot-legal">
      <p>TWAX trades on Xeris Mainnet Beta. Features in the Version 2.0 draft white paper, such as staking baskets, buybacks and burns, are plans until announced as live. Nothing on this site is a promise of price, liquidity, staking returns or adoption, and nothing here is financial advice. Digital assets can lose some or all of their value. TWAX is not an official Xeris Technologies product.</p>
      <span>&copy; <span data-year></span> TWAX community</span>
      <p class="credits">Earth at night: NASA. Studio and warehouse light: Poly Haven (CC0). Lava photo: three.js example textures. Icons: Material Line Icons. Built with three.js and GSAP.</p>
    </div>
  </div>
</footer>`;
}

function shell(p, body) {
  return `${head(p)}
<body data-page="${p.id}">
${svgDefs()}
${nav(p)}
<main id="main">
${body}
${p.noNext ? '' : next(p)}
</main>
${footer()}
<div class="pt" aria-hidden="true">${'<i></i>'.repeat(8)}</div><div class="pt-mint" aria-hidden="true"><div class="hole"></div><svg viewBox="-10 -10 120 120"><path d="M24 24L76 77M77 23L23 76M53 -2L51 13M48 87L50 102M-2 51L13 49M87 51L102 50"/></svg></div><div class="pt-push" aria-hidden="true"></div><div class="pt-iris" aria-hidden="true"></div><div class="pt-label" aria-hidden="true"></div>
<script defer src="assets/vendor/gsap.min.js"></script>
<script defer src="assets/vendor/ScrollTrigger.min.js"></script>
<script defer src="assets/vendor/SplitText.min.js"></script>
<script defer src="assets/vendor/ScrambleTextPlugin.min.js"></script>
<script defer src="assets/vendor/lenis.min.js"></script>
<script type="module" src="assets/js/site.js"></script>
${existsSync(`site/assets/js/pages/${p.id}.js`) ? `<script type="module" src="assets/js/pages/${p.id}.js"></script>` : ''}
</body>
</html>
`;
}

// pages that are built but kept out of the nav, footer and page lists
const EXTRA = [
  { id: '404', file: '404.html', name: 'Page not found', icon: 'x-coin', blurb: '', title: 'Page not found — TWAX', desc: 'This page is not on the TWAX site. Pick another page or flip the coin for a random one.', base: '/', noNext: true },
];
const only = process.argv.slice(2);
for (const p of [...PAGES, ...EXTRA]) {
  if (only.length && !only.includes(p.id)) continue;
  const src = `src/${p.id}.html`;
  if (!existsSync(src)) { console.log('skip', p.id); continue; }
  writeFileSync(`site/${href(p.id)}`, shell(p, readFileSync(src, 'utf8')));
  console.log('built', href(p.id));
}
writeFileSync('site/assets/js/pages-data.js', 'export const PAGES=' + JSON.stringify(PAGES.map(({ id, name, icon, blurb }) => ({ id, name, icon, blurb }))) + ';\n');
