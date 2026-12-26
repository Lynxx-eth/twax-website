# The whole creator economy in a real browser, on a phone screen, with pretend wallets and a pretend Xeris.
# Needs tools/fake-chain.mjs, a test Redis and the dev server. Run by /tmp/upc.sh creators.
import base64, hashlib, hmac, json, os, struct, sys, time, urllib.request
from playwright.sync_api import sync_playwright
BASE, OUT = os.environ.get('BASE', 'http://localhost:3000'), os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
def call(path, body): return json.loads(urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request('http://127.0.0.1:8799/wallet/' + path, data=json.dumps(body).encode())).read())
def code(s):
    m = struct.pack('>Q', int(time.time() // 30)); h = hmac.new(base64.b32decode(s), m, hashlib.sha1).digest(); o = h[19] & 15; return str((struct.unpack('>I', h[o:o + 4])[0] & 0x7fffffff) % 10**6).zfill(6)
last = [0]
def fresh(s): # each code works once
    while int(time.time() // 30) == last[0]: time.sleep(1)
    last[0] = int(time.time() // 30); return code(s)
errs = []
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    def page(who=None, size=(390, 844)):
        c = b.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2, has_touch=True, is_mobile=size[0] < 700, reduced_motion='reduce'); p = c.new_page(); p.who = {'w': who, 'no': False}
        p.on('pageerror', lambda e: errs.append(str(e)[:300])); p.on('console', lambda m: errs.append(m.text[:300]) if m.type == 'error' and 'status of 4' not in m.text else None)
        if who:
            def f(kind, arg):
                w = p.who['w']
                if kind == 'address': return call('address', {'w': w})['address']
                if kind == 'sign': return call('sign', {'w': w, 'm': arg})['sig']
                if p.who.get('left') == 0 or p.who['no']: return 'REJECT'
                if 'left' in p.who: p.who['left'] -= 1
                raw = base64.b64decode(arg); sig = call('sign', {'w': w, 'm': base64.b64encode(raw[65:]).decode()})['sig']; return base64.b64encode(raw[:1] + base64.b64decode(sig) + raw[65:]).decode()
            c.expose_function('__w', f)
            p.add_init_script("const e=(u)=>btoa(String.fromCharCode(...u));window.xeris={isXeris:true,isConnected:false,publicKey:null,async connect(){const a=await __w('address','');this.isConnected=true;return{publicKey:this.publicKey={toString:()=>a}}},async disconnect(){this.isConnected=false},async signMessage(m){return{signature:Uint8Array.from(atob(await __w('sign',e(m))),c=>c.charCodeAt(0))}},async signTransaction(t){const r=await __w('send',e(t.serialize({requireAllSignatures:false,verifySignatures:false})));if(r==='REJECT')throw Object.assign(new Error('User rejected the request'),{code:4001});return{signedTransaction:r}}}")
        return p
    n = [0]
    def shot(p, name, full=True): n[0] += 1; p.wait_for_timeout(350); p.screenshot(path=f'{OUT}/{n[0]:02}-{name}.png', full_page=full)
    def fits(p, what):
        w = p.evaluate("()=>{const W=document.documentElement.clientWidth;return [...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width&&r.right>W+1&&s.position!=='fixed'&&!e.closest('.cfil,.stage,svg,[hidden]')}).slice(0,4).map(e=>e.tagName+'.'+e.className+' '+Math.round(e.getBoundingClientRect().right))}")
        x = p.evaluate('()=>document.documentElement.scrollWidth-document.documentElement.clientWidth')
        if w or x > 1: errs.append(f'too wide at {what}: {w} by {x}')
    def go(p, hash=''): p.goto(BASE + '/creators' + hash); p.wait_for_selector('#rules div')
    def toast(p, text, t=30000):
        try: p.wait_for_function("(x)=>[...document.querySelectorAll('.toasts,[data-bad]:not([hidden])')].some(e=>e.innerText.includes(x))", arg=text, timeout=t, polling=100)
        except Exception: shot(p, 'STUCK', False); print('stuck waiting for:', text, '| page says:', p.evaluate("()=>[...document.querySelectorAll('.toasts,.cbox.go')].map(e=>e.innerText).join(' / ')")[:400]); raise SystemExit(1)
    v = page(); go(v); shot(v, 'closed-until-set-up'); fits(v, 'start'); print('before setup:', v.inner_text('#cstat').replace('\n', ' '))
    # the dashboard: first account, then the wallets
    a = page(); a.goto(BASE + '/ops'); a.wait_for_selector('[name=setupCode]'); a.fill('[name=setupCode]', os.environ['OPS_SETUP_CODE']); a.click('button[type=submit]'); a.wait_for_selector('.linkbox'); S = a.inner_text('.linkbox').replace(' ', '')
    a.fill('[name=username]', 'lynxx'); a.fill('[name=password]', 'correct horse battery 9'); a.fill('[name=code]', fresh(S)); a.click('button[type=submit]'); a.wait_for_selector('.stw'); a.click('[data-p=creators]'); a.wait_for_selector('[data-w=dev]'); shot(a, 'dash-empty'); fits(a, 'dashboard')
    for sel, w in (('#bal', 'ballot'), ('[data-w=approver]', 'approver'), ('[data-w=dev]', 'dev')):
        a.click(sel); a.fill('dialog [name=address]', call('address', {'w': w})['address']); 
        if w == 'ballot': shot(a, 'dash-address', False)
        a.fill('dialog [name=code]', fresh(S)); a.click('dialog [type=submit]'); a.wait_for_selector('dialog', state='hidden'); a.wait_for_timeout(500)
    a.click('#crr'); a.wait_for_selector('dialog [name=quorumPct]'); shot(a, 'dash-rules', False); a.click('dialog [data-close]'); print('dashboard:', a.inner_text('h1'), '|', a.inner_text('.why'))
    # someone in Safari, without a wallet
    v.reload(); v.wait_for_selector('.cf'); v.fill('[name=name]', 'x'); v.click('#applybox [type=submit]'); v.wait_for_selector('#cdlg[open]'); shot(v, 'no-wallet', False); v.click('#cdlg [data-close]')
    c = page('creator'); go(c); c.wait_for_selector('.cf'); c.fill('[name=name]', 'x'); c.click('#applybox [type=submit]'); c.wait_for_selector('.err'); shot(c, 'form-error', False)
    c.fill('[name=name]', 'Block Racer'); c.select_option('[name=kind]', 'game'); c.fill('[name=summary]', 'A racing game where every lap is a payment on Xeris.'); c.fill('[name=scope]', 'A phone game with a small server.\n\nPlayers pay their entry in XRS and the winner is paid out from it.'); c.fill('[name=audience]', 'Xeris holders who play phone games.'); c.fill('[name=link]', 'https://example.com/racer'); shot(c, 'form-filled', False)
    c.click('#applybox [type=submit]'); c.wait_for_selector('[data-act=deposit]'); shot(c, 'deposit'); fits(c, 'deposit'); c.click('[data-act=deposit]'); toast(c, 'Voting opens in about a minute'); c.wait_for_timeout(500); shot(c, 'opening'); T0 = time.time(); c.wait_for_selector('[data-act=yes]', timeout=120000); print('opened by itself after', round(time.time() - T0), 's'); print('state:', c.inner_text('.dh .st'))
    d = page('voter'); go(d, '#project-1'); d.wait_for_selector('[data-act=yes]'); fits(d, 'voting'); d.who['no'] = True; d.click('[data-act=no]'); toast(d, 'You rejected it'); d.who['no'] = False
    d.wait_for_timeout(600); d.click('[data-act=no]'); toast(d, 'Your vote is on Xeris', 60000); d.wait_for_function("()=>/You voted No/.test(document.querySelector('.cbox.go').innerText)"); print('voted no:', d.inner_text('.vk').replace('\n', ' '))
    call('skip', {'n': 3}); d.click('[data-act=yes]'); d.wait_for_function("()=>/You voted Yes/.test(document.querySelector('.cbox.go').innerText)", timeout=60000); shot(d, 'voted'); print('changed to yes:', d.inner_text('.vk').replace('\n', ' '))
    d.fill('[name=text]', 'half written'); d.evaluate('()=>document.activeElement.blur()'); d.wait_for_timeout(14000); print('draft kept:', d.input_value('[name=text]'))
    d.click('.dback'); d.wait_for_selector('.plist a'); print('all projects works:', d.evaluate('()=>location.hash')); d.click('.plist a'); d.wait_for_selector('[name=text]'); d.wait_for_selector('[data-act=yes]')
    d.fill('[name=text]', 'Good idea. <b>When can we play?</b>'); d.click('[data-form=note] [type=submit]'); toast(d, 'Comment posted'); d.wait_for_selector('.cms'); print('comment is text:', d.locator('.cms b').count() == 0)
    d.click('details.cman >> nth=0 >> summary'); shot(d, 'by-hand', False); e = page('visitor'); go(e, '#project-1'); e.wait_for_selector('[data-act=yes]'); e.click('[data-act=yes]'); toast(e, 'held less than 1 TWAX'); go(v); fits(v, 'after log'); shot(e, 'cannot-vote', False)
    go(v); v.wait_for_selector('.plist a'); shot(v, 'list'); fits(v, 'list')
    # end the test vote early, then let the pretend chain move on
    a.click('[data-p=overview]'); a.wait_for_selector('.stw'); a.click('[data-p=creators]'); a.wait_for_selector('[data-c=end]'); shot(a, 'dash-voting'); fits(a, 'dash voting'); a.click('[data-c=end]'); a.wait_for_timeout(800); d.reload(); d.wait_for_selector('.dh'); d.wait_for_timeout(1500); shot(d, 'counting', False); call('skip', {'n': 90})
    for _ in range(12):
        d.wait_for_timeout(9000); call('skip', {'n': 90}); d.reload(); d.wait_for_selector('.dh .st'); d.wait_for_timeout(700)
        if 'Approved' in d.inner_text('.dh .st'): break
    print('result:', d.inner_text('.dh .st')); shot(d, 'approved'); fits(d, 'approved')
    import subprocess; print(subprocess.run(['node', 'tools/recount.mjs', '1', BASE, 'http://127.0.0.1:8799'], capture_output=True, text=True))
    # the fee goes through, the second step is refused, and a new tab can finish it
    h = page('visitor'); go(h, '#project-1'); h.wait_for_selector('[data-form=real]'); h.fill('#p-real', '0,5'); print('comma:', h.inner_text('[data-form=real] [data-split-text]')); h.fill('#p-real', '0.2'); print('line says:', h.inner_text('[data-form=real] [data-split-text]'))
    d0 = int(call('balance', {'w': 'dev'})['xrs']); h.who['left'] = 1; h.click('[data-form=real] [type=submit]'); toast(h, 'fee was already sent', 90000); h.wait_for_selector('[data-act=resume]'); shot(h, 'half-paid', False); print('half paid:', h.inner_text('.cbox.go .cnote').replace('\n', ' ')[:140], '| still there:', h.inner_text('[data-bad]')[:200])
    h2 = page('visitor'); go(h2, '#project-1'); h2.wait_for_selector('[data-form=real]'); h2.fill('#p-real', '0.2'); h2.click('[data-form=real] [type=submit]'); toast(h2, 'Finish that one first'); h2.wait_for_selector('[data-act=resume]'); h2.click('[data-act=resume]'); toast(h2, 'Paid. Confirmed', 90000); print('finished in a new browser, fee taken once:', int(call('balance', {'w': 'dev'})['xrs']) - d0 == 2000000)
    # someone applies with endless words, to break the page for everyone
    m = page('voter2'); go(m); m.wait_for_selector('.cf'); m.fill('[name=name]', 'W' * 48); m.fill('[name=summary]', 'W' * 280); m.fill('[name=scope]', 'W' * 900); m.fill('[name=audience]', 'W' * 300); m.fill('[name=link]', 'https://example.com/' + 'w' * 170); m.click('#applybox [type=submit]'); m.wait_for_selector('[data-act=deposit]'); m.click('[data-act=deposit]'); toast(m, 'Voting opens in about'); m.wait_for_timeout(800); fits(m, 'endless words'); go(v); v.wait_for_selector('.plist a'); fits(v, 'list with endless words'); shot(v, 'endless-words'); a.click('[data-p=overview]'); a.wait_for_selector('.stw'); a.click('[data-p=creators]'); a.wait_for_selector('#crst'); fits(a, 'dashboard with endless words')
    a.click('[data-n-notes] >> nth=-1'); a.wait_for_selector('dialog [data-cw]'); a.click('dialog [data-cw]'); a.wait_for_selector('dialog >> text=Show again'); shot(a, 'dash-comments', False); a.click('dialog [data-close]'); d.reload(); d.wait_for_selector('.cms'); print('comment hidden:', d.inner_text('.cms p'))
    # pretend payment, then a broken one, then a real one (with pretend money)
    e.reload(); e.wait_for_selector('[data-form=pretend]', state='attached'); e.click('text=Try it with pretend XRS'); e.fill('#p-pretend', '250'); shot(e, 'pretend', False); e.click('[data-form=pretend] [type=submit]'); e.wait_for_function("()=>/went to TWAX/.test(document.querySelector('#pp')?.innerText)"); print('pretend:', e.inner_text('#pp')); e.click('[data-act=break]'); e.wait_for_function("()=>/undone/.test(document.querySelector('#pp')?.innerText)"); print('broken:', e.inner_text('#pp')); e.wait_for_timeout(400)
    if e.locator('#p-real').count():
        dev0 = int(call('balance', {'w': 'dev'})['xrs']); e.fill('#p-real', '0.5'); e.click('[data-form=real] [type=submit]'); toast(e, 'Paid. Confirmed', 90000); print('real: fee wallet got', int(call('balance', {'w': 'dev'})['xrs']) - dev0); shot(e, 'paid')
    go(v); v.wait_for_timeout(800); shot(v, 'public-after'); print('fees:', v.inner_text('#feebox').replace('\n', ' ')[:160])
    k = page('creator', (1280, 860)); go(k, '#project-1'); k.wait_for_selector('.dg'); k.wait_for_timeout(600); shot(k, 'desktop-project'); fits(k, 'desktop'); go(k); k.wait_for_timeout(900); shot(k, 'desktop')
    s = page('creator', (320, 640)); go(s, '#project-1'); s.wait_for_selector('.dg'); fits(s, '320 project'); go(s); fits(s, '320 list')
    # pausing shows the reason to everyone, as text
    a.click('[data-p=overview]'); a.wait_for_selector('.stw'); a.click('[data-p=creators]'); a.wait_for_selector('#crst'); shot(a, 'dash-after'); a.set_viewport_size({'width': 320, 'height': 640}); fits(a, 'dash 320'); a.set_viewport_size({'width': 390, 'height': 844}); a.click('#crst'); a.fill('dialog [name=why]', 'Testing <img src=x>'); a.click('dialog [type=submit]'); a.wait_for_selector('#crgo'); go(v); v.wait_for_function("()=>/Paused/.test(document.querySelector('#cstat').innerText)", timeout=20000); print('paused:', v.inner_text('#cstat').replace('\n', ' ')[:110], '| image made:', v.locator('#cstat img').count()); shot(v, 'paused', False)
    print('errors:', errs); b.close(); sys.exit(1 if errs else 0)
