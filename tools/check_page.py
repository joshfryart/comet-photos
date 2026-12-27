"""Open the finished page in Chrome at phone width, press everything once, save pictures. python check_page.py <folder with the page> <pictures>"""
import sys,os,threading,functools,json,http.server
from playwright.sync_api import sync_playwright
R,O=sys.argv[1:3]; os.makedirs(O,exist_ok=True)
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory=R); H.log_message=lambda *a:None
s=http.server.ThreadingHTTPServer(('127.0.0.1',8123),H); threading.Thread(target=s.serve_forever,daemon=True).start(); U='http://127.0.0.1:8123/'; bad=[]
def say(*a): print(*a,flush=True)
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome')
    for w,h,tag in((390,800,'phone'),(360,700,'small'),(1200,800,'wide')):
        c=b.new_context(viewport=dict(width=w,height=h),device_scale_factor=2 if w<500 else 1,has_touch=w<500,timezone_id='America/Halifax'); g=c.new_page(); g.on('pageerror',lambda e:bad.append(str(e))); g.on('console',lambda m:m.type=='error' and bad.append(m.text)); g.on('requestfailed',lambda r:bad.append('failed '+r.url))
        def ready():
            g.wait_for_function("document.querySelector('.when')?.textContent && document.querySelector('.wait')?.hidden",timeout=20000); g.wait_for_timeout(250)
        def look(n):
            o=g.evaluate("document.documentElement.scrollWidth-innerWidth"); small=g.evaluate("[...document.querySelectorAll('main button,main select,nav a')].filter(e=>e.offsetParent&&(e.offsetHeight<44||e.offsetWidth<36)).map(e=>e.textContent)")
            if o>0: bad.append(f'{tag} {n} wider than the screen by {o}')
            if small: bad.append(f'{tag} {n} small buttons {small}')
            g.screenshot(path=f'{O}/{tag}-{n}.jpg',type='jpeg',quality=70,full_page=w<390 or w>500)
        L=json.load(open(R+'/lesson.json')) if os.path.exists(R+'/lesson.json') else []
        for i in range(1,len(L)+1):
            g.goto(U+f'?{i}#learn/{i}'); ready(); look(f'learn{i}')
        if os.path.exists(R+'/known/index.json'):
            K=json.load(open(R+'/known/index.json'))['rows']; [r.__setitem__(4,'bright') for r in K if r[4]=='easy' and r[5]>=140 and r[3]>=12]; g.goto(U+'?k#known'); g.wait_for_selector('.list a'); g.wait_for_timeout(400); look('known')
            for f in g.eval_on_selector_all('.f option','e=>e.map(x=>x.value)'):
                g.select_option('.f',f); want=len(K) if f=='all' else sum(r[4]==f for r in K); t=g.inner_text('.c'); t.startswith(f'{want} match') or bad.append(f'filter {f}: {t}')
            c0=next(r for r in K if r[4] in('bright','easy') and r[3]>=10); g.goto(U+'?c#c/'+c0[0]); ready(); look('comet'); g.wait_for_function("!document.querySelector('.pair').hidden",timeout=15000)
            t0=g.inner_text('.n'); g.click('.next'); g.wait_for_timeout(300); g.inner_text('.n')!=t0 or bad.append('Next did nothing')
            g.click('.wh'); ready(); look('comet-whole'); g.click('.sk'); ready(); look('comet-sky'); g.click('.sk'); g.click('.wh'); ready()
            # try it: a tap on the true place must say found, one far away must not
            for far in(0,1):
                while g.get_attribute('.mk','aria-pressed')=='true': g.click('.mk'); g.wait_for_timeout(200)
                m=g.evaluate("async id=>(await comet(id)).m",c0[0]); i=int(g.inner_text('.n').split()[1])-1; x,y=m['p'][i]; bx=m['box']; q=g.locator('.view canvas').bounding_box(); X=(x-bx[0])/bx[2]; Y=(y-bx[1])/bx[3]
                if far: X,Y=(X+.5)%1,(Y+.5)%1
                g.locator('.view canvas').scroll_into_view_if_needed(); g.click('.view canvas',position=dict(x=min(max(X*q['width'],1),q['width']-1),y=min(max(Y*q['height'],1),q['height']-1))); g.wait_for_timeout(300); t=g.inner_text('.say'); ('You found it' in t)==(not far) or bad.append(f'tap far={far}: {t}')
            look('comet-tap')
        g.goto(U+'?f#fresh'); ready(); look('fresh'); t0=g.inner_text('.n'); g.click('.play'); g.wait_for_timeout(1500); g.click('.play'); g.inner_text('.n')!=t0 or bad.append('Play did nothing'); g.click('.sk'); ready(); look('fresh-sky'); c.close()
    b.close()
say('\n'.join(['PROBLEMS' if bad else 'NO PROBLEMS']+sorted(set(bad)))); sys.exit(bool(bad))
