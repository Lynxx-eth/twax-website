# Connects a pretend wallet and makes pretend payments in a real browser.
# Needs tools/fake-wallet.mjs and the dev server, with OPS_REAL_PAYMENTS=on for the payment part.
import base64, json, os, urllib.request
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ops_e2e.py')).read()
head = src.split("    A = account(a, 'lynxx')")[0].replace("a = page(**phone); a.goto(", "a = page(**phone); wallet(a); a.goto(")
helper = '''
def call(path, body):
    return json.loads(urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request('http://127.0.0.1:8799/wallet/' + path, data=body.encode())).read())
state = {'w': 1, 'no': False}
def fake(kind, arg):
    if kind == 'address': return call('address', str(state['w']))['address']
    if kind == 'sign': return call('sign', json.dumps({'w': state['w'], 'm': arg}))['sig']
    if state['no']: return 'REJECT'
    if state.get('odd'): return 'ODD'
    raw = base64.b64decode(arg); sig = call('sign', json.dumps({'w': state['w'], 'm': base64.b64encode(raw[65:]).decode()}))['sig']
    return base64.b64encode(raw[:1] + base64.b64decode(sig) + raw[65:]).decode()
def wallet(pg):
    pg.context.expose_function('__w', fake)
    pg.add_init_script("""const e=(u)=>btoa(String.fromCharCode(...u));window.xeris={isXeris:true,isConnected:false,publicKey:null,
      async connect(){const a=await __w('address','');this.isConnected=true;return{publicKey:this.publicKey={toString:()=>a}}},async disconnect(){this.isConnected=false},
      async signMessage(m){return{signature:Uint8Array.from(atob(await __w('sign',e(m))),c=>c.charCodeAt(0))}},
      async signAndSendTransaction(t){throw new Error('Automatic submission is unavailable. Use signTransaction with tracked submission and receipt recovery.')},
      async signTransaction(t){const r=await __w('send',e(t.serialize({requireAllSignatures:false,verifySignatures:false})));if(r==='REJECT')throw Object.assign(new Error('User rejected the request'),{code:4001});if(r==='ODD')throw new Error('Unsupported instruction <b>x</b>');
        window.__f=((window.__f||0)+1)%5;const u=Uint8Array.from(atob(r),c=>c.charCodeAt(0));return[solanaWeb3.Transaction.from(u),{signedTransaction:r},u,{signature:Array.from(u.subarray(1,65))},Array.from(u,x=>x.toString(16).padStart(2,'0')).join('')][window.__f]}}""")
'''
tail = '''
    A = account(a, 'lynxx'); a.click('[data-p=buybacks]'); a.wait_for_selector('#won'); shot(a, 'w1-connect', False); fits(a, 'connect')
    def connect():
        a.click('#won'); a.wait_for_selector('dialog [name=code]'); shot(a, 'w2-code', False); a.fill('dialog [name=code]', code(A)); a.click('dialog [type=submit]'); a.wait_for_selector('#woff')
    state['w'] = 0; connect(); print('connected:', a.inner_text('.wal').replace('\\n', ' ')); shot(a, 'w3-connected', False); fits(a, 'connected')
    a.click('#woff'); a.wait_for_selector('#won'); state['w'] = 1; a.click('#won'); a.wait_for_selector('.toasts >> text=/isn.t the treasury/'); print('other wallet:', a.locator('.toasts > *').last.inner_text().strip()[:150]); a.wait_for_timeout(500); print('still not connected:', a.locator('#won').count() == 1)
    state['w'] = 0; a.click('#won'); a.wait_for_selector('#woff')
    if a.locator('.only.live').count() == 0: print('real payments off:', a.inner_text('.only').replace('\\n', ' ')); print('errors:', errs); b.close(); raise SystemExit
    def go(kind, amt, field='amountTwax'):
        a.click(f'[data-kind={kind}]'); a.fill(f'[name={field}]', amt); a.click('#sim [type=submit]'); a.wait_for_selector('#send'); a.click('#send')
    last = lambda: a.locator('article').first.inner_text().replace('\\n', ' ')[:210]
    a.click('#rules'); a.wait_for_selector('dialog [name=cooldownHours]'); a.click('dialog [data-close]')
    go('burn', '1,000'); a.wait_for_selector('#paynote'); shot(a, 'w4-paying', False); a.wait_for_selector('.s-paid', timeout=40000); print('burn:', last()); shot(a, 'w5-done')
    state['no'] = True; go('burn', '500'); a.wait_for_selector('.s-cancelled'); print('rejected:', last()); state['no'] = False
    call('mode', 'lose'); go('burn', '700'); a.locator('.s-paid').nth(2-1).wait_for(timeout=60000); print('answer lost, found on chain:', last()); call('mode', '')
    go('give', '9,000'); a.locator('.s-paid').nth(3-1).wait_for(timeout=60000); print('giveaway:', last())
    go('buyback', '1,000', 'amountXrs'); a.locator('.s-paid').nth(4-1).wait_for(timeout=60000); print('buyback:', last()); print('wallet:', a.inner_text('.wal').replace('\\n', ' ')[:120]); fits(a, 'after payments')
    n = a.locator('.s-cancelled').count(); state['odd'] = True; go('burn', '20'); a.locator('.s-cancelled').nth(n).wait_for(timeout=20000); print('wallet error shown:', a.locator('.toasts > *').last.inner_text().strip()[:140], '|', last()); shot(a, 'w7-error', False); fits(a, 'wallet error'); state['odd'] = False
    call('mode', 'refuse'); go('burn', '21'); a.locator('.s-cancelled').nth(n + 1).wait_for(timeout=20000); print('refused:', a.locator('.toasts > *').last.inner_text().strip()[:140], '|', last()); call('mode', '')
    a.set_viewport_size({'width': 320, 'height': 640}); fits(a, '320 treasury')
    g = page(**phone); g.goto(BASE + '/ops'); g.wait_for_selector('[name=password]'); g.fill('[name=username]', 'lynxx'); g.fill('[name=password]', 'correct horse battery 9'); g.fill('[name=code]', code(A)); g.click('button[type=submit]'); g.wait_for_selector('.stw'); g.click('[data-p=buybacks]'); g.wait_for_selector('.wal'); print('in Safari:', g.inner_text('.wal').replace('\\n', ' ')); shot(g, 'w6-safari', False); fits(g, 'safari')
    print('errors:', errs); b.close()
'''
exec(compile(head.replace('def shot(', helper.replace('\\', '\\\\') + 'def shot(', 1) if False else head.replace('def shot(', helper + 'def shot(', 1) + tail, 'wallet', 'exec'))
