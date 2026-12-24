import numpy as np, sys, os
from PIL import Image, ImageDraw, ImageFilter
from multiprocessing import Pool
OUT=os.environ['PERF']+'/src'
def make(a):
    i,w,h,s=a
    r=np.random.default_rng(i)
    y,x=np.mgrid[0:h,0:w].astype(np.float32)
    im=np.zeros((h,w,3),np.float32)
    for c in range(3):
        im[...,c]=r.uniform(30,160)+60*np.sin(x/w*r.uniform(1,6)+r.uniform(0,6))+50*np.cos(y/h*r.uniform(1,6)+r.uniform(0,6))
    p=Image.fromarray(np.clip(im,0,255).astype(np.uint8)); d=ImageDraw.Draw(p)
    for _ in range(350):
        cx,cy=r.integers(0,w),r.integers(0,h); q=int(r.integers(8,max(9,h//5)))
        col=tuple(int(v) for v in r.integers(0,255,3))
        (d.ellipse if r.random()<.5 else d.rectangle)([cx-q,cy-q,cx+q,cy+q//2],fill=col)
    p=p.filter(ImageFilter.GaussianBlur(1.2))
    a=np.asarray(p).astype(np.int16)
    mask=(np.sin(x/90+i)+np.cos(y/70)>s)[...,None]   # textured areas
    a=a+(r.normal(0,2.2,a.shape)*mask).astype(np.int16)
    f=f'{OUT}/{i:02d}_{w}x{h}.png'
    Image.fromarray(np.clip(a,0,255).astype(np.uint8)).save(f,compress_level=4)
    return f,os.path.getsize(f)
jobs=[(i,1920,1080,-.2) for i in range(16)]+[(16+i,2560,1440,-.2) for i in range(4)]+[(20+i,3840,2160,-.2) for i in range(6)]+[(26+i,1080,1920,-.2) for i in range(4)]
if __name__=='__main__':
    with Pool(4) as p:
        for f,s in p.imap(make,jobs): print(os.path.basename(f),round(s/1e6,2),'MB')
