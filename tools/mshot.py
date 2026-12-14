import asyncio
from playwright.async_api import async_playwright
PAGES=['index','token','xeris','staking','launch','burn','roadmap','whitepaper','build','governance','security','community']
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server'])
    ctx=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    for n in PAGES:
      pg=await ctx.new_page(); await pg.goto(f'http://localhost:8080/{n}.html'); await pg.wait_for_timeout(4500)
      await pg.screenshot(path=f'/tmp/s/m_{n}.jpg',type='jpeg',quality=60); await pg.close()
    await b.close()
asyncio.run(main())
