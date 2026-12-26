# Walks the lab the way real subnets would go: apply, real-style deposit, vote, release, register, pay.
#   npm run lab -- subnets > lab.txt &     then     python3 tools/lab_e2e.py lab.txt [screenshots]
import sys, re, json, time, hmac, base64, hashlib, struct
from playwright.sync_api import sync_playwright
B = 'http://localhost:3000'; L = open(sys.argv[1]).read(); OUT = sys.argv[2] if len(sys.argv) > 2 else None; errs = []
def acc(n): m = re.search(rf'{n}\s+(\S+ lab pass)\s+(\S+)', L); return m.group(1), m.group(2)
def code(k): h = hmac.new(base64.b32decode(k + '=' * (-len(k) % 8)), struct.pack('>Q', int(time.time()) // 30), hashlib.sha1).digest(); o = h[-1] & 15; return f"{(struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 10**6:06}"
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-gl=swiftshader']); c = b.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce'); p = c.new_page()
    p.on('pageerror', lambda e: errs.append(str(e)[:200])); p.on('dialog', lambda d: d.accept())
    def as_(w, h=''): p.goto(B + '/creators' + h); p.evaluate("(w)=>localStorage.setItem('lab-wallet',w)", w); p.goto('about:blank'); p.goto(B + '/creators' + h); p.wait_for_selector('#rules div')
    def state(): return p.evaluate("()=>fetch('/api/creators?do=project&n=1&t='+Date.now()).then(r=>r.json())")
    def until(f, what, t=120):
        end = time.time() + t
        while time.time() < end:
            s = state()
            if s.get('ok') and f(s): print('ok:', what); return s
            p.evaluate("()=>fetch('/api/creators?do=tick')"); time.sleep(3)
        raise SystemExit(f'stuck at: {what} {json.dumps(s)[:600]}')
    def step(who, done, what): as_(who, '#project-1'); p.wait_for_selector('[data-act=step]'); p.click('[data-act=step]'); return until(done, what)
    pw_, key = acc('lab-admin2'); a = c.new_page(); a.on('pageerror', lambda e: errs.append(str(e)[:200])); a.goto(B + '/ops'); a.wait_for_selector('[name=username]'); print('sign-in says:', a.inner_text('h1'))
    a.fill('[name=username]', 'lab-admin2'); a.fill('[name=password]', pw_); a.fill('[name=code]', code(key)); a.click('button[type=submit]'); a.wait_for_selector('.stw'); print('ok: signed in')
    as_('creator'); p.wait_for_selector('.cf')
    for k, v in {'name': 'Lab project', 'summary': 'A test of the whole way.', 'scope': 'Apply, vote, register and get paid, all on the pretend chain.', 'audience': 'The tester'}.items(): p.fill(f'[name={k}]', v)
    p.click('#applybox [type=submit]'); p.wait_for_selector('[data-act=deposit],[data-act=step]'); p.click('[data-act=deposit],[data-act=step]')
    until(lambda s: s['project']['status'] == 'pending', 'deposit locked')
    step('treasury', lambda s: s.get('step') and s['step']['step'] == 'claim' and not s['project']['busy'], 'treasury known to Xeris'); step('treasury', lambda s: s['project']['escrow']['state'] == 'claimed', 'treasury holds the deposit')
    until(lambda s: s['project']['status'] == 'voting', 'voting opened by itself', 150)
    as_('holder1', '#project-1'); p.wait_for_selector('[data-act=yes]'); p.click('[data-act=yes]'); until(lambda s: s['tally']['voters'] == 1, 'vote counted')
    a.evaluate("()=>fetch('/api/ops?do=cr-end',{method:'POST',headers:{'content-type':'application/json','x-twax-ops':'1'},body:JSON.stringify({n:1})}).then(r=>r.json())"); time.sleep(6); p.evaluate("()=>fetch('/__lab/blocks?n=90')")
    until(lambda s: s['project']['status'] == 'approved', 'approved'); step('treasury', lambda s: s['project']['escrow']['state'] == 'submitted', 'result reported'); step('approver', lambda s: s['project']['escrow']['state'] == 'released', 'deposit released')
    s = step('treasury', lambda s: s['project']['subnet'].get('onChain'), 'subnet registered on the pretend Xeris')
    if OUT: p.screenshot(path=OUT + '/lab-project.png', full_page=True)
    bal = lambda: p.evaluate("()=>fetch('/__lab/chain').then(r=>r.json())")['xrs']; was = bal()
    as_('visitor', '#project-1'); p.wait_for_selector('#p-real'); p.fill('#p-real', '0.5'); p.click('[data-form=real] [type=submit]'); p.wait_for_function("()=>[...document.querySelectorAll('.toasts')].some(e=>e.innerText.includes('Paid. Confirmed'))", timeout=90000)
    now = bal(); print('one payment, split by the chain:', {k: int(now[k]) - int(was[k]) for k in ('visitor', 'dev', 'creator')}); assert int(now['dev']) - int(was['dev']) == 5000000 and int(now['creator']) - int(was['creator']) == 495000000
    b.close()
print('errors:', errs)
