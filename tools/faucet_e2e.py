# Walks the faucet in a phone-sized browser: connect, get checked, claim, approve and pay, get declined, pause.
#   npm run lab > lab.txt &     then     python3 tools/faucet_e2e.py lab.txt [screenshots]
import sys, re, time, hmac, base64, hashlib, struct
from playwright.sync_api import sync_playwright
B = 'http://localhost:3000'; L = open(sys.argv[1]).read(); OUT = sys.argv[2] if len(sys.argv) > 2 else None; errs = []; used = set()
def acc(n): m = re.search(rf'{n}\s+(\S+ lab pass)\s+(\S+)', L); return m.group(1), m.group(2)
def code(k):
    while int(time.time()) // 30 in used: time.sleep(1)
    used.add(int(time.time()) // 30); h = hmac.new(base64.b32decode(k + '=' * (-len(k) % 8)), struct.pack('>Q', int(time.time()) // 30), hashlib.sha1).digest(); o = h[-1] & 15; return f"{(struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 10**6:06}"
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=swiftshader', '--no-sandbox']); new = lambda: b.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce', device_scale_factor=2).new_page(); p = new(); a = new(); yes = {'v': True}
    for x in (p, a): x.on('pageerror', lambda e: errs.append(str(e)[:300])); x.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None); x.on('dialog', lambda d: d.accept() if yes['v'] else d.dismiss())
    def shot(pg, n, sel=None):
        if not OUT: return
        pg.evaluate("()=>document.querySelector('select[aria-label=\"Lab wallet\"]')?.remove()")
        if sel: pg.locator(sel).scroll_into_view_if_needed(); pg.wait_for_timeout(500)
        pg.screenshot(path=f'{OUT}/{n}.png')
    def as_(w): p.goto(B + '/faucet'); p.evaluate("(w)=>{localStorage.setItem('lab-wallet',w);sessionStorage.clear()}", w); p.reload(); p.wait_for_selector('[data-act=connect]')
    def connect(w): as_(w); p.click('[data-act=connect]'); p.wait_for_selector('[data-act=off]')
    head = lambda: p.inner_text('#fout h3')
    wide = lambda pg: pg.evaluate("()=>document.documentElement.scrollWidth-innerWidth")
    pass_, key = acc('lab-admin2'); a.goto(B + '/ops'); a.evaluate("()=>localStorage.setItem('lab-wallet','faucet')"); a.wait_for_selector('[name=username]')
    a.fill('[name=username]', 'lab-admin2'); a.fill('[name=password]', pass_); a.fill('[name=code]', code(key)); a.click('button[type=submit]'); a.wait_for_selector('.stw')
    a.goto(B + '/ops#faucet'); a.reload(); a.wait_for_selector('#fwon'); print('dashboard before:', a.inner_text('h1')); shot(a, 'ops-1-needs-wallet')
    a.click('#fwon'); a.wait_for_selector('dialog [name=code]'); a.fill('dialog [name=code]', code(key)); a.click('dialog [type=submit]'); a.wait_for_selector('#fwoff'); print('faucet wallet connected:', a.inner_text('h1'))
    as_('visitor'); shot(p, 'page-1-connect', '#check'); connect('visitor'); print('visitor:', head()); assert 'Not enough' in head(); shot(p, 'page-2-missing', '#fout')
    connect('holder1'); print('holder1:', head(), '|', p.inner_text('#fout').split('\n')[3:4]); assert 'Almost' in head(); shot(p, 'page-3-almost', '#fout')
    p.request.get(B + '/__lab/held'); p.click('[data-act=again]'); p.wait_for_selector('[data-act=claim]'); print('after 7 days:', head()); shot(p, 'page-4-approved', '#fout'); shot(p, 'page-0-hero', '.crumb')
    p.click('[data-act=claim]'); p.wait_for_function("()=>document.querySelector('#fout h3').textContent.includes('Waiting')"); print('claimed:', head()); shot(p, 'page-5-waiting', '#fout')
    connect('holder2'); p.click('[data-act=claim]'); p.wait_for_function("()=>document.querySelector('#fout h3').textContent.includes('Waiting')"); connect('holder3'); p.click('[data-act=claim]'); p.wait_for_function("()=>document.querySelector('#fout h3').textContent.includes('Waiting')")
    a.reload(); a.wait_for_selector('#fall'); print('dashboard:', a.inner_text('.os h2')); shot(a, 'ops-2-top'); shot(a, 'ops-3-waiting', '[data-fp="1"]')
    yes['v'] = False; a.click('[data-fp="1"]'); a.wait_for_function("()=>document.querySelector('#toasts').innerText.includes('rejected')"); a.wait_for_selector('[data-fp="1"]:not([disabled])'); print('ok: rejected in the wallet, still waiting'); yes['v'] = True
    a.click('[data-fd="3"]'); a.fill('dialog [name=why]', 'Test of a decline'); a.click('dialog [type=submit]'); a.wait_for_function("()=>!document.querySelector('[data-fd=\"3\"]')"); print('ok: declined one')
    before = a.request.get(B + '/__lab/chain').json()['twax']; a.wait_for_selector('#fall'); a.click('#fall'); a.wait_for_function("()=>document.querySelector('#toasts').innerText.includes('2 paid')", timeout=60000); now = a.request.get(B + '/__lab/chain').json()['twax']
    d = {k: (int(now[k]) - int(before[k])) // 10**9 for k in now if now[k] != before[k]}; print('moved:', d); assert d == {'faucet': -2000, 'holder1': 1000, 'holder2': 1000}
    a.wait_for_timeout(800); shot(a, 'ops-4-paid', '.os:nth-of-type(4)'); shot(a, 'ops-5-settings', '#fru')
    p.wait_for_function("()=>document.querySelector('#fout h3').textContent.includes('Not approved')", timeout=40000); print('holder3 sees:', p.inner_text('#fout')[:120].replace('\n', ' | ')); shot(p, 'page-6-declined', '#fout')
    connect('holder1'); p.wait_for_function("()=>document.querySelector('#fout h3').textContent==='Paid'"); print('holder1 sees:', p.inner_text('#fout')[:160].replace('\n', ' | ')); shot(p, 'page-7-paid', '#fout'); shot(p, 'page-8-latest', '#latest'); shot(p, 'page-9-rules', '#rules')
    a.click('#fst'); a.fill('dialog [name=why]', 'Checking something'); a.click('dialog [type=submit]'); a.wait_for_function("()=>document.querySelector('h1').textContent==='Paused'"); p.wait_for_timeout(5500); p.reload(); p.wait_for_selector('.fstat.bad'); print('paused:', p.inner_text('#fstat')); shot(p, 'page-10-paused', '#fstat')
    for w in (320, 390, 1280):
        for pg in (p, a): pg.set_viewport_size({'width': w, 'height': 844}); pg.wait_for_timeout(400); x = wide(pg); print('sideways scroll at', w, x); assert x <= 0
    shot(a, 'ops-wide'); shot(p, 'page-wide', '#check'); b.close()
print('errors:', errs)
