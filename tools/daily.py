"""Fresh SOHO C2 pictures for the test page. A plain script, no AI in it.
python3 tools/daily.py <state folder> <log folder>
Lists NASA's quick pictures for each open day, downloads what is new (two at a time), checks each one, takes the steady
sky away, and packs each day in four blocks of 6 hours. A day closes 36 hours after it ends.
Pictures: SOHO/LASCO (ESA and NASA). They are JPEGs for looking, not measured data."""
import sys,io,os,re,json,time,csv,urllib.request
import numpy as np
from datetime import datetime,timedelta,timezone
from concurrent.futures import ThreadPoolExecutor as TT
from PIL import Image
START='20261226'; DAYS=15; HOST='https://soho.nascom.nasa.gov/data/REPROCESSING/Completed/'
ST,LOG=sys.argv[1:3]; A,B=12.,24.
for d in('jpg','days'): os.makedirs(f'{ST}/{d}',exist_ok=True)
now=datetime.now(timezone.utc).replace(tzinfo=None); t0=time.time(); errs=[]
def get(u):
    err=None
    for i in range(2):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'comet-photos test page (GitHub Actions)'}),timeout=25).read()
        except Exception as e: err=e; time.sleep(4*(i+1))
    raise err
def names(d):
    try: return sorted(set(re.findall(r'(\d{8}_\d{4})_c2_1024\.jpg',get(f'{HOST}{d:%Y}/c2/{d:%Y%m%d}/').decode())))
    except Exception as e:
        if getattr(e,'code',0)!=404: errs.append(f'{d:%m%d} list {e!r}'[:80])
        return None
def fetch(n):
    p=f'{ST}/jpg/{n}.jpg'
    if not os.path.exists(p) and len(errs)<6: # NASA not answering: stop asking, the next run tries again
        try: b=get(f'{HOST}{n[:4]}/c2/{n[:8]}/{n}_c2_1024.jpg'); open(p+'.t','wb').write(b); os.replace(p+'.t',p)
        except Exception as e: errs.append(f'{n} {e!r}'[:80])
Y,X=np.mgrid[:1024,:1024]; rad=np.hypot(X-511.5,Y-511.5); FIELD=(rad>200)&(rad<560); STAMP=(Y>978)&(X<360)
def read(n):
    try:
        a=np.asarray(Image.open(f'{ST}/jpg/{n}.jpg').convert('RGB'),np.float32)
        if a.shape[:2]!=(1024,1024): return None
        a=a.sum(-1)+1; a[STAMP|(rad<196)|(a>=755)]=np.nan; return a   # printed date, blocked disc, burnt-out corners
    except Exception: return None
def noisy(v,most=3): # grain far above the rest, as in a particle storm or a half-wrong picture
    v=v[:,::3,::3]; v=v/np.nanmedian(v,axis=(1,2),keepdims=True); bg=np.nanmedian(v,0); r=(v-bg)/np.sqrt(np.maximum(bg,1e-6)); r-=np.nanmedian(r,axis=(1,2),keepdims=True)
    q=np.nanmedian(np.abs(r),axis=(1,2)); return q>most*np.median(q)
def wp(a,q): b=io.BytesIO(); Image.fromarray(a).save(b,'webp',quality=q,method=4); return b.getvalue()
def build(day,K,near):
    """K: this day's pictures. near: pictures of the day before and after, only used to know the steady sky"""
    I={n:read(n) for n in K}; drop=[(n,'wrong size or unreadable') for n in K if I[n] is None]; K=[n for n in K if I[n] is not None]
    if not K: return None,drop
    N=[read(n) for n in near[-60:]] if len(K)<40 else []; N=[a for a in N if a is not None]
    V=np.stack([I[n] for n in K]+N); L=np.nanmedian(V,axis=(1,2)); m=np.median(L); mid=np.nanmedian(V[::3],0)
    bad=noisy(V)[:len(K)] if len(V)>4 else np.zeros(len(K),bool); keep=[]
    for i,n in enumerate(K):
        hole=float(((V[i]<=4)&(mid>30)&FIELD).sum()/FIELD.sum())
        if hole>.01: drop.append((n,'missing squares'))
        elif abs(L[i]/m-1)>.25: drop.append((n,'much brighter or darker than the day'))
        elif bad[i]: drop.append((n,'too grainy'))
        else: keep.append(i)
    if not keep: return None,drop
    V=V/L[:,None,None]; bg=np.nanmedian(V[keep+list(range(len(K),len(V)))],0); dead=~np.isfinite(bg)|(bg<=0); bg[dead]=0
    V=V[keep]; r=(V-bg)/np.sqrt(np.maximum(bg,1e-6)); k=float(np.nanmedian(np.abs(r[:,~dead]))*1.4826) or 1.; r/=k
    e=np.clip(np.round(128+B*np.arcsinh(np.nan_to_num(r)/A)),1,255); e[:,dead]=128
    sb=np.sqrt(bg); mx=float(np.percentile(sb,99.9)); sky=wp(np.clip(np.round(sb/mx*255),0,255).astype(np.uint8),80)
    with TT(4) as ex: Z=list(ex.map(lambda a:wp(a.astype(np.uint8),85),e))
    names_=[K[i] for i in keep]; blocks=[]
    for h in range(4):
        q=[i for i,n in enumerate(names_) if int(n[9:11])//6==h]
        if q: open(f'{ST}/days/{day}-{h}.bin','wb').write(sky+b''.join(Z[i] for i in q)); blocks.append(dict(h=h,t=[names_[i][9:13] for i in q],sizes=[len(sky)]+[len(Z[i]) for i in q]))
    return dict(k=round(k,5),mx=round(mx,4),blocks=blocks),drop
today=datetime(now.year,now.month,now.day); first=max(datetime.strptime(START,'%Y%m%d'),today-timedelta(DAYS-1)); days=[first+timedelta(i) for i in range((today-first).days+1)]
meta={}
for d in days:
    p=f'{ST}/days/{d:%Y%m%d}.json'
    if os.path.exists(p): meta[f'{d:%Y%m%d}']=json.load(open(p))
opened=[d for d in days if not meta.get(f'{d:%Y%m%d}',{}).get('closed')]; listed={}
for d in opened:
    l=names(d)
    if l is not None: listed[d]=l
with TT(2) as ex: list(ex.map(fetch,[n for l in listed.values() for n in l]))
have=lambda d:sorted(f[:13] for f in os.listdir(f'{ST}/jpg') if f.startswith(f'{d:%Y%m%d}') and f.endswith('.jpg'))
new=0
for d in opened:
    key=f'{d:%Y%m%d}'; old=meta.get(key,{}); K=have(d); near=have(d-timedelta(1))+have(d+timedelta(1)); done=d in listed and now>d+timedelta(hours=60)
    if K!=old.get('seen'):
        r,drop=build(key,K,near); new+=len(K)-len(old.get('seen') or []); old=dict(day=key,seen=K,dropped=[[n[9:13],w] for n,w in sorted(drop)],**(r or dict(blocks=[])))
    elif not old: old=dict(day=key,seen=[],dropped=[],blocks=[])
    old['listed']=len(listed.get(d,[])) or old.get('listed',0); old['closed']=bool(done and len(K)>=old['listed']); json.dump(old,open(f'{ST}/days/{key}.json','w')); meta[key]=old
keep={f'{d:%Y%m%d}' for d in days}
for f in os.listdir(f'{ST}/days'):
    if f[:8] not in keep: os.remove(f'{ST}/days/{f}')
for f in os.listdir(f'{ST}/jpg'): # the raw pictures of a closed day are not needed once the next day is closed too
    d=datetime.strptime(f[:8],'%Y%m%d'); n=f'{d+timedelta(1):%Y%m%d}'
    if meta.get(f[:8],{}).get('closed') and meta.get(n,{}).get('closed') or f[:8]<f'{first:%Y%m%d}': os.remove(f'{ST}/jpg/{f}')
S=[n for m in meta.values() for n in m['seen']]; newest=max(S) if S else None; age=(now-datetime.strptime(newest,'%Y%m%d_%H%M')).total_seconds()/3600 if newest else None
idx=dict(camera='SOHO LASCO C2',checked=now.isoformat(timespec='seconds')+'Z',newest=newest and f'{newest[:4]}-{newest[4:6]}-{newest[6:8]}T{newest[9:11]}:{newest[11:13]}Z',reached=bool(listed),start=START,days=[{k:v for k,v in meta[f'{d:%Y%m%d}'].items() if k!='seen'} for d in days if f'{d:%Y%m%d}' in meta])
json.dump(idx,open(f'{ST}/index.json','w'),separators=(',',':'))
os.makedirs(LOG,exist_ok=True); p=f'{LOG}/runs.csv'; fresh=not os.path.exists(p); nd=sum(len(m['dropped']) for m in meta.values()); shown=sum(len(b['t']) for m in meta.values() for b in m['blocks'])
with open(p,'a',newline='') as f:
    w=csv.writer(f)
    if fresh: w.writerow('run_utc,started_by,reached_nasa,newest_picture_utc,newest_age_hours,new_pictures,shown_in_window,dropped_in_window,seconds,problems'.split(','))
    w.writerow([now.isoformat(timespec='seconds'),os.environ.get('GITHUB_EVENT_NAME','by hand'),bool(listed),newest,age and round(age,2),new,shown,nd,round(time.time()-t0),' | '.join(errs)[:300]])
json.dump({k:dict(seen=v['seen'],dropped=v['dropped']) for k,v in meta.items()},open(f'{LOG}/frames.json','w'),indent=0)
print(open(p).read()); print({k:(len(v['seen']),v['dropped'],v['closed'],sum(sum(b['sizes']) for b in v['blocks'])/1e6) for k,v in meta.items()})
if not listed: sys.exit('NASA could not be reached')
