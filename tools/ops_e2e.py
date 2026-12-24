# Walks through the whole dashboard in a real browser. Start the fake servers and `npm run dev` first (see README).
import base64, hashlib, hmac, os, re, shutil, struct, sys, time
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:3000'); OUT = os.environ.get('OUT', '/tmp/ops'); os.makedirs(OUT, exist_ok=True)
used = set()
def code(sec):
    while True:
        s = int(time.time() // 30)
        for d in (-1, 0, 1):
            if (sec, s + d) not in used and time.time() % 30 < 27:
                used.add((sec, s + d)); h = hmac.new(base64.b32decode(sec), struct.pack('>Q', s + d), hashlib.sha1).digest(); o = h[19] & 15
                return str((struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 10**6).zfill(6)
        time.sleep(1)
def shot(pg, n, full=True): pg.wait_for_timeout(700); pg.screenshot(path=f'{OUT}/{n}.png', full_page=full)
def fits(pg, n):
    w = pg.evaluate("document.documentElement.scrollWidth") - pg.viewport_size["width"]; cut = pg.evaluate("[...document.querySelectorAll('main *,nav *,header *')].filter(e=>e.children.length==0&&e.scrollWidth>e.clientWidth+1&&e.clientWidth>0&&!['CODE','OPTION'].includes(e.tagName)&&getComputedStyle(e).display!='inline'&&getComputedStyle(e).overflowX!='visible').map(e=>e.textContent.slice(0,40))")
    small = pg.evaluate("[...document.querySelectorAll('button,a')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&!e.closest('.skip')&&!e.matches('.skip')&&r.height<43}).map(e=>e.textContent.trim().slice(0,30))")
    print(f'{n}: sideways {w}, cut off {cut}, small targets {small}')
def account(pg, user):
    sec = pg.inner_text('.linkbox').replace(' ', '').strip()
    pg.fill('[name=username]', user); pg.fill('[name=password]', 'correct horse battery 9'); pg.fill('[name=code]', code(sec)); pg.click('button[type=submit]'); pg.wait_for_selector('.stw'); return sec
with sync_playwright() as p:
    exe = shutil.which('google-chrome') or shutil.which('chromium'); b = p.chromium.launch(args=['--no-proxy-server'], **({'executable_path': exe} if exe else {}))
    phone = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True); errs = []
    def page(**k):
        c = b.new_context(**k); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and '40' not in m.text else None); return pg
    a = page(**phone); a.goto(BASE + '/ops'); a.wait_for_selector('[name=setupCode]')
    a.fill('[name=setupCode]', 'wrong code'); a.click('button[type=submit]'); a.wait_for_selector('.err'); print('wrong setup code:', a.inner_text('.err')); shot(a, '01-setup'); fits(a, 'setup')
    a.fill('[name=setupCode]', os.environ['OPS_SETUP_CODE']); a.click('button[type=submit]'); a.wait_for_selector('.linkbox'); shot(a, '02-account'); fits(a, 'account')
    A = account(a, 'lynxx'); shot(a, '03-overview'); fits(a, 'overview')
    a.click('[data-p=validator]'); a.wait_for_selector('.lad'); shot(a, '04-validator'); fits(a, 'validator')
    a.click('[data-p=team]'); a.wait_for_selector('#inv'); a.click('#inv'); a.select_option('#f-role', 'finance'); a.fill('dialog [name=code]', code(A)); a.click('dialog [type=submit]'); a.wait_for_selector('dialog .linkbox'); link = a.inner_text('dialog .linkbox').strip(); shot(a, '05-invite', False); a.click('dialog [data-close]')
    a.click('[data-p=buybacks]'); a.wait_for_selector('#sim'); print('preset on from the start:', a.locator('#rules').count() == 1 and a.locator('#preset').count() == 0); a.click('#rules'); a.fill('dialog [name=perTradeXrs]', '1000')
    shot(a, '06-rules', False); a.fill('dialog [name=code]', code(A)); a.click('dialog [type=submit]'); a.wait_for_selector('#preset'); a.click('#preset'); print('preset changes:', a.locator('dialog .kv').inner_text().replace('\n', ' ')); shot(a, '06-preset', False); a.fill('dialog [name=code]', code(A)); a.click('dialog [type=submit]'); a.wait_for_selector('#preset', state='detached'); a.locator('#rules').scroll_into_view_if_needed(); shot(a, '06-after', False)
    a.fill('[name=amountXrs]', '1,000'); a.click('#sim [type=submit]'); a.wait_for_selector('.get'); print('simulator:', a.inner_text('.get').replace('\n', ' ')); shot(a, '07-simulator'); fits(a, 'buybacks')
    a.click('[data-set=after][data-v=burn]'); a.click('#sim [type=submit]'); a.wait_for_selector('.get'); print('button:', a.inner_text('#send')); a.click('#send'); a.wait_for_selector('article'); print('one click:', a.locator('article').first.inner_text().replace('\n', ' ')[:120], '| buttons left:', a.locator('article button').all_inner_texts())
    for kind, amt in (('burn', '250,000'), ('give', '1,000,000')):
        a.click(f'[data-kind={kind}]'); a.fill('[name=amountTwax]', amt); a.click('#sim [type=submit]'); a.wait_for_selector('.get'); print(kind + ':', a.inner_text('.get').replace('\n', ' ')); shot(a, '07-' + kind); fits(a, kind); print('button:', a.inner_text('#send')); a.click('#send'); a.wait_for_selector('#send', state='detached'); a.wait_for_timeout(500)
    a.click('[data-p=overview]'); a.wait_for_selector('.trd'); print('trades:', a.locator('.trd li').all_inner_texts()); shot(a, '03-overview-full'); fits(a, 'overview with trades')
    f = page(viewport={'width': 1280, 'height': 860}); f.goto(link); f.wait_for_selector('.linkbox'); F = account(f, 'boss'); print('invite left in address bar:', 'invite' in f.url); shot(f, '08-desktop-overview'); fits(f, 'desktop overview')
    f.click('[data-p=buybacks]'); f.wait_for_selector('#sim'); f.click('[data-kind=burn]'); f.fill('[name=amountTwax]', '500'); f.click('#sim [type=submit]'); f.wait_for_selector('#send'); print('second role button:', f.inner_text('#send')); f.click('#send'); f.fill('dialog [name=note]', '<img src=x onerror=alert(1)> test'); f.click('dialog [type=submit]'); f.wait_for_selector('.s-proposed'); shot(f, '09-desktop-buybacks'); fits(f, 'desktop buybacks'); print('second role own buttons:', f.locator('article button').all_inner_texts())
    a.click('[data-p=buybacks]'); a.wait_for_selector('[data-d=approve]'); a.click('[data-d=approve]'); a.wait_for_selector('.s-proposed', state='detached'); print('admin approved in one tap; injected images:', a.locator('article img').count()); shot(a, '09-history')
    a.click('#tw'); a.fill('dialog [name=address]', 'one two three four five six'); a.fill('dialog [name=code]', code(A)); a.click('dialog [type=submit]'); a.wait_for_selector('dialog .err'); print('seed phrase refused:', a.inner_text('dialog .err')); shot(a, '09-wallet', False); a.fill('dialog [name=address]', '7DxiQGJWerDKtvzAuqtdCvrVXU6UhhNuoBmba96EBnTC'); a.fill('dialog [name=code]', code(A)); a.click('dialog [type=submit]'); a.wait_for_selector('dialog', state='hidden')
    a.click('[data-p=validator]'); a.wait_for_selector('#nk'); a.click('#nk'); a.fill('dialog [name=code]', code(A)); a.click('dialog [type=submit]'); a.wait_for_selector('dialog .linkbox'); open('/tmp/nodekey', 'w').write(a.inner_text('dialog .linkbox').strip()); a.click('dialog [data-close]')
    if os.environ.get('REPORT'):
        for _ in range(2): os.system(os.environ['REPORT']); time.sleep(3)
        a.click('[data-p=overview]'); a.wait_for_selector('.trd'); a.click('[data-p=validator]'); a.wait_for_selector('.lad'); a.wait_for_timeout(500); print('node steps:', a.locator('.lad li .v').all_inner_texts()); shot(a, '04-validator-node'); fits(a, 'validator with node')
    f.click('#pause'); f.fill('dialog [name=why]', 'Rehearsal'); f.click('dialog [type=submit]'); f.wait_for_selector('.only.stop')
    a.click('[data-p=activity]'); a.wait_for_selector('.log'); print('activity:', a.locator('.log p').all_inner_texts()[:6]); shot(a, '10-activity'); fits(a, 'activity')
    a.click('[data-p=team]'); a.wait_for_selector('.tm'); shot(a, '11-team'); fits(a, 'team')
    a.set_viewport_size({'width': 320, 'height': 640})
    for t in ('overview', 'validator', 'buybacks', 'team'): a.click(f'[data-p={t}]'); a.wait_for_timeout(600); fits(a, '320 ' + t)
    a.set_viewport_size({'width': 390, 'height': 844}); a.click('#me'); a.click('[data-out=logout]'); a.wait_for_selector('[name=password]'); shot(a, '12-signin'); fits(a, 'sign-in')
    a.fill('[name=username]', 'lynxx'); a.fill('[name=password]', 'wrong password'); a.fill('[name=code]', '000000'); a.click('button[type=submit]'); a.wait_for_selector('.err'); print('wrong sign-in:', a.inner_text('.err'))
    print('browser storage:', a.evaluate('localStorage.length+sessionStorage.length'), 'cookie visible to scripts:', repr(a.evaluate('document.cookie'))); print('errors:', errs); b.close()
