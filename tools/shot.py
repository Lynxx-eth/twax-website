import sys, asyncio, json
from playwright.async_api import async_playwright

# usage: shot.py page.html out_prefix "0,1200,2400" [w] [h] [wait_ms]
page_name, prefix, ys = sys.argv[1], sys.argv[2], [int(y) for y in sys.argv[3].split(',')]
W = int(sys.argv[4]) if len(sys.argv) > 4 else 1440
H = int(sys.argv[5]) if len(sys.argv) > 5 else 900
WAIT = int(sys.argv[6]) if len(sys.argv) > 6 else 3500

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'])
        ctx = await b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=1, has_touch=W < 700, is_mobile=W < 700)
        pg = await ctx.new_page()
        errs = []
        pg.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
        pg.on('requestfailed', lambda r: errs.append(f'reqfail: {r.url}'))
        await pg.goto(f'http://localhost:8080/{page_name}', wait_until='load')
        await pg.wait_for_timeout(WAIT)
        for i, y in enumerate(ys):
            await pg.evaluate(f'window.__lenis ? 0 : 0; window.scrollTo(0,{y})')
            await pg.wait_for_timeout(1400)
            await pg.screenshot(path=f'{prefix}_{i}.jpg', type='jpeg', quality=70)
        h = await pg.evaluate('document.documentElement.scrollHeight')
        print('scrollHeight', h)
        print('\n'.join(errs[:30]) or 'no errors')
        await b.close()

asyncio.run(main())
