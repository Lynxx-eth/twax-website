import asyncio
from playwright.async_api import async_playwright
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server'])
    ctx=await b.new_context(viewport={'width':1440,'height':900}); pg=await ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e))); pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None)
    await pg.goto('http://localhost:8080/token.html'); await pg.wait_for_timeout(2500)
    await pg.hover('.more-btn'); await pg.wait_for_timeout(800); await pg.screenshot(path='/tmp/s/i_more.jpg',type='jpeg',quality=60)
    # page transition
    await pg.click('.nav-links a[href="launch.html"]'); await pg.wait_for_timeout(250)
    try: await pg.screenshot(path='/tmp/s/i_trans.jpg',type='jpeg',quality=60,timeout=4000)
    except Exception as e: print('trans shot skipped')
    await pg.wait_for_url('**/launch.html', timeout=8000)
    await pg.wait_for_load_state('load'); await pg.wait_for_timeout(1800); print('now at', pg.url)
    # simulator
    await pg.evaluate("document.querySelector('#sim').scrollIntoView()"); await pg.wait_for_timeout(800)
    await pg.fill('#amt','50000'); await pg.click('#add'); await pg.wait_for_timeout(300); print('hint no ack:', await pg.inner_text('#hint'))
    await pg.click('.sim-foot .cbx'); await pg.fill('#amt','150000'); await pg.click('#add'); await pg.wait_for_timeout(500)
    await pg.fill('#amt','90000'); await pg.click('#add'); await pg.wait_for_timeout(400); print('hint over:', await pg.inner_text('#hint'))
    await pg.fill('#amt','60,000'); await pg.click('#add'); await pg.wait_for_timeout(1200); print('used:', await pg.get_attribute('#used','aria-label'), '|', await pg.inner_text('#hint'))
    await pg.screenshot(path='/tmp/s/i_sim.jpg',type='jpeg',quality=60)
    # burn
    await pg.goto('http://localhost:8080/burn.html'); await pg.wait_for_timeout(2500)
    await pg.evaluate("document.querySelector('#burnBtn').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(800)
    await pg.click('#burnBtn'); await pg.wait_for_timeout(450); await pg.screenshot(path='/tmp/s/i_dust.jpg',type='jpeg',quality=60)
    await pg.wait_for_timeout(1200); print('burned:', await pg.get_attribute('#burned','aria-label'))
    await pg.evaluate("document.querySelector('#scratch').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(800)
    bb=await pg.locator('#scratch canvas').bounding_box()
    for k in range(14):
      y=bb['y']+12+k*(bb['height']-24)/13
      await pg.mouse.move(bb['x']+5,y); await pg.mouse.down(); await pg.mouse.move(bb['x']+bb['width']-5,y,steps=12); await pg.mouse.up()
    await pg.wait_for_timeout(1200); print('scratch cleared:', await pg.evaluate("document.querySelector('#scratch').classList.contains('clear')"))
    await pg.screenshot(path='/tmp/s/i_scratch.jpg',type='jpeg',quality=60)
    # whitepaper flip + governance vote + community form
    await pg.goto('http://localhost:8080/whitepaper.html'); await pg.wait_for_timeout(2500)
    await pg.evaluate("document.querySelector('#flipbook').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(600)
    await pg.click('#fbNext'); await pg.wait_for_timeout(450); await pg.screenshot(path='/tmp/s/i_flip.jpg',type='jpeg',quality=60); await pg.wait_for_timeout(700); print('flip:', await pg.inner_text('#fbNum'))
    await pg.goto('http://localhost:8080/governance.html'); await pg.wait_for_timeout(2000)
    await pg.evaluate("document.querySelector('#prop').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(1200)
    await pg.click('.vbtn[data-v=for]'); await pg.wait_for_timeout(900); print('vote:', await pg.inner_text('#pFor'), await pg.inner_text('#vmsg'))
    await pg.goto('http://localhost:8080/community.html'); await pg.wait_for_timeout(2000)
    await pg.evaluate("document.querySelector('#nform').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(600)
    await pg.fill('#email','bad'); await pg.click('#nbtn'); await pg.wait_for_timeout(300); print('form bad:', await pg.inner_text('#nhint'))
    await pg.fill('#email','me@example.com'); await pg.click('#nbtn'); await pg.wait_for_timeout(900); print('form ok:', await pg.inner_text('#nok'))
    await pg.click('#emailField .clr'); await pg.wait_for_timeout(120); await pg.screenshot(path='/tmp/s/i_dissolve.jpg',type='jpeg',quality=60); await pg.wait_for_timeout(900); print('cleared:', repr(await pg.input_value('#email')))
    # mobile menu
    m=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); mp=await m.new_page(); mp.on('pageerror',lambda e: errs.append(str(e)))
    await mp.goto('http://localhost:8080/index.html'); await mp.wait_for_timeout(2000); await mp.tap('.burger'); await mp.wait_for_timeout(900); await mp.screenshot(path='/tmp/s/i_mmenu.jpg',type='jpeg',quality=60)
    print('errors:', errs[:8]); await b.close()
asyncio.run(main())
