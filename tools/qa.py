import asyncio, sys
from playwright.async_api import async_playwright
PAGES=['index','token','xeris','staking','launch','buy','burn','roadmap','whitepaper','build','governance','security','community']
W,H=int(sys.argv[1]),int(sys.argv[2])
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server'])
    for name in PAGES:
      ctx=await b.new_context(viewport={'width':W,'height':H},is_mobile=W<700,has_touch=W<700)
      pg=await ctx.new_page(); errs=[]
      pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None)
      pg.on('pageerror',lambda e: errs.append('PAGEERROR '+str(e)))
      pg.on('requestfailed',lambda r: errs.append('REQFAIL '+r.url))
      pg.on('response',lambda r: errs.append(f'HTTP{r.status} '+r.url) if r.status>=400 else None)
      await pg.goto(f'http://localhost:8080/{name}.html'); await pg.wait_for_timeout(3500)
      h=await pg.evaluate('document.documentElement.scrollHeight')
      for y in range(0,h,700):
        await pg.evaluate(f'window.scrollTo(0,{y})'); await pg.wait_for_timeout(120)
      await pg.wait_for_timeout(800)
      ow=await pg.evaluate('''(()=>{const w=document.documentElement.clientWidth;const bad=[];document.querySelectorAll('body *').forEach(e=>{const r=e.getBoundingClientRect();if(r.right>w+2&&r.width>0&&getComputedStyle(e).position!=='fixed'&&!e.closest('.spatial,.helix-view,.flav,.stage,.scroll,.sp-view,.toc,.more-panel,.mmenu,pre')) bad.push(e.tagName+'.'+e.className+':'+Math.round(r.right))});return [document.documentElement.scrollWidth,w,bad.slice(0,6)]})()''')
      if name=='index' and W>=700: await pg.screenshot(path=f'/tmp/s/qa_{name}_{W}.jpg',type='jpeg',quality=60)
      print(name, 'h',h, 'scrollW/clientW',ow[0],ow[1], ow[2], '| ERR:', [e for e in errs if 'GL Driver' not in e and 'willReadFrequently' not in e][:5])
      await ctx.close()
    await b.close()
asyncio.run(main())
