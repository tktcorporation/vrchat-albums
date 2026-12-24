import os,random,sys,datetime as D,glob,uuid
N=int(sys.argv[1]); ROOT=sys.argv[2]
random.seed(7)
src=sorted(glob.glob(os.environ['PERF']+'/src/*.png'))
hd=[s for s in src if '1920x1080' in s or '1080x1920' in s]; q=[s for s in src if '2560' in s]; k4=[s for s in src if '3840' in s]
def pick():
    r=random.random(); return random.choice(hd if r<.7 else q if r<.85 else k4)
P=ROOT+'/photos/VRChat'; L=ROOT+'/logs'; os.makedirs(P,exist_ok=True); os.makedirs(L,exist_ok=True)
worlds=[(f'wrld_{uuid.UUID(int=random.getrandbits(128))}',f'テストワールド {i}') for i in range(400)]
players=[f'プレイヤー{i}' for i in range(1500)]
end=D.datetime(2026,12,23); days=N//40
made=0
noise='Log        -  [AssetBundleDownloadManager] [%d] Unpacked avatar bundle in %d ms, size %d bytes, queue depth %d'
for d in range(days):
    day=end-D.timedelta(days=int(d*1.7))
    t=day+D.timedelta(hours=21)
    lines=[]
    def log(t,m): lines.append(f'{t:%Y.%m.%d %H:%M:%S} {m}\n\n\n')
    start=t
    for v in range(random.randint(2,6)):
        w,n=random.choice(worlds); inst=random.randint(10000,99999)
        log(t,f'Log        -  [Behaviour] Entering Room: {n}')
        log(t,f'Log        -  [Behaviour] Joining {w}:{inst}~hidden(usr_{uuid.UUID(int=random.getrandbits(128))})~region(jp)')
        log(t,f'Log        -  [Behaviour] Joining or Creating Room: {n}')
        ps=random.sample(players,random.randint(5,35))
        for p in ps:
            t+=D.timedelta(seconds=random.randint(1,8)); log(t,f'Log        -  [Behaviour] OnPlayerJoined {p} (usr_{uuid.uuid5(uuid.NAMESPACE_DNS,p)})')
        for _ in range(3000 if d<8 else 20): log(t,noise%(random.randint(0,99999),random.randint(1,900),random.randint(1000,99999999),random.randint(0,40)))
        for _ in range(random.randint(0,18)):
            t+=D.timedelta(seconds=random.randint(2,120),milliseconds=random.randint(0,999))
            s=pick(); wh=os.path.basename(s)[:-4].split('_')[1]
            dr=f'{P}/{t:%Y-%m}'; os.makedirs(dr,exist_ok=True)
            f=f'{dr}/VRChat_{t:%Y-%m-%d_%H-%M-%S}.{t.microsecond//1000:03d}_{wh}.png'
            if not os.path.exists(f): os.link(s,f); made+=1
        for p in ps[:len(ps)//2]:
            t+=D.timedelta(seconds=1); log(t,f'Log        -  [Behaviour] OnPlayerLeft {p} (usr_{uuid.uuid5(uuid.NAMESPACE_DNS,p)})')
        t+=D.timedelta(minutes=random.randint(2,15))
    open(f'{L}/output_log_{start:%Y-%m-%d_%H-%M-%S}.txt','w',encoding='utf-8',newline='\n').writelines(lines)
print('photos',made,'days',days,'apparent GB',round(sum(os.path.getsize(f) for f in glob.glob(P+'/*/*.png'))/1e9,1))
