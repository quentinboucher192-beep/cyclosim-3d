# The clouds (assets/materials/sky/cumulus.jpg, read by world/sky.js) and the wall of
# rock of the mountains (assets/materials/ground/cliff.jpg, read by world/canopy.js):
#   python3 scripts/make-far.py [sky] [cliff]
# clouds.cpp and cliff.cpp work them out; here they become pictures. No photograph.
# Needs numpy, Pillow and g++. The sky: about 20 minutes on three cores.
import os, subprocess, sys, tempfile
import numpy as np
from PIL import Image
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=os.environ.get('OUT') or os.path.join(HERE,'..','assets','materials')
R=tempfile.mkdtemp()+os.sep
small=os.environ.get('SMALL')  # (a quick try, eight times coarser)

def save(im,out,q):
    # (the same care for the three channels, and none of them blurred: they are not colours)
    lum=[16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99]
    t=[max(1,min(255,int(x*(200-2*q)/100+.5))) for x in lum]
    os.makedirs(os.path.dirname(out),exist_ok=True)
    Image.fromarray(im).save(out,'JPEG',qtables=[t,t],subsampling=0,optimize=True,progressive=True)
    print(out,os.path.getsize(out)//1024,'KB',im.shape)

def build(name):
    subprocess.run(['g++','-O3','-march=native','-ffast-math','-fopenmp','-pthread','-o',R+name,os.path.join(HERE,name+'.cpp')],check=True)
    return R+name

def half(a): return (a[::2,::2]+a[1::2,::2]+a[::2,1::2]+a[1::2,1::2])/4

def cells(W,H,size,rng):
    # small round cells, that repeat across: 1 in the middle of each, 0 between two
    nx,ny=max(4,round(W/size)),int(np.ceil(H/size))+3
    ox,oy,rr=rng.random((ny,nx)),rng.random((ny,nx)),.75+.5*rng.random((ny,nx))
    x,y=np.arange(W)/W*nx,np.arange(H)/size+1; ix,iy=x.astype(int),y.astype(int); best=np.full((H,W),9.,np.float32)
    for dy in (-1,0,1):
        for dx in (-1,0,1):
            cx,cy=(ix+dx)%nx,np.clip(iy+dy,0,ny-1)
            a=(ix+dx)[None,:]+ox[cy][:,cx]-x[None,:]; b=(iy+dy)[:,None]+oy[cy][:,cx]-y[:,None]
            best=np.minimum(best,(a*a+b*b)/rr[cy][:,cx]**2)
    return np.clip(1-best,0,1).astype(np.float32)

def puffs(D):
    # the edges of the near clouds: crisp, made of puffs 40 m wide (the far ones are fine enough)
    H,W=D.shape[:2]; L,A=D[...,0],D[...,1]; rng=np.random.default_rng(3); k=W/4096
    up=(np.arange(H)+.5)/H; size=np.clip(26*up,2.5,22); sizes=[2.6,4.5,8,14,22]; nets=[cells(W,H,s*k,rng) for s in sizes]
    P=np.zeros((H,W),np.float32)
    for i,s in enumerate(sizes):
        w=np.clip(1-abs(np.log2(size/s))/.85,0,1)[:,None]; P+=w*nets[i]
        if i: P+=.5*w*nets[i-1]
    P=P/np.maximum(P.max(1,keepdims=True),1e-6)-.45
    e=4*A*(1-A); near=np.clip((up-.13)/.14,0,1); near=(near*near*(3-2*near))[:,None]
    t=np.clip((A+.75*P*e-.27)/.46,0,1); B=np.where(A>.985,A,t*t*(3-2*t))
    return np.stack([L*(1+.24*P*np.clip(e*1.2,0,1)*near),A+(B-A)*near],-1)

def sky(W=4096,H=768,seed=7):
    if small: W//=8; H//=8
    subprocess.run([build('clouds'),R+'sky.raw',str(W),str(H),'2',str(os.cpu_count()),str(seed)],check=True)
    D=puffs(np.fromfile(R+'sky.raw',np.float32).reshape(H,W,2))
    # red: the light (0 the grey of the bases, 1 full sun); green: how much of the sky it hides
    L=np.clip(1.1*(1-np.exp(-1.15*(D[...,0]-.24))),0,1); A=np.clip((np.clip(D[...,1],0,1)-.012)/.976,0,1)
    # where there is no cloud: the light of the nearest ones, so that nothing dark is mixed in at their edges
    w=np.where(D[...,1]>.02,D[...,1],0).astype(np.float64); lv,lw=[L*w],[w]
    while min(lv[-1].shape)>1:
        h,k=lv[-1].shape[0]//2*2,lv[-1].shape[1]//2*2
        lv.append(half(lv[-1][:h,:k])); lw.append(half(lw[-1][:h,:k]))
    acc=lv[-1]/np.maximum(lw[-1],1e-9)
    for v,u in zip(lv[-2::-1],lw[-2::-1]):
        up=np.repeat(np.repeat(acc,2,0),2,1); up=np.pad(up,((0,max(0,v.shape[0]-up.shape[0])),(0,max(0,v.shape[1]-up.shape[1]))),mode='edge')[:v.shape[0],:v.shape[1]]
        t=np.clip(u*8,0,1); acc=v/np.maximum(u,1e-9)*t+up*(1-t)
    im=np.stack([acc,A,(acc+A)/2],-1)[::-1]  # (the top row: overhead)
    save((np.clip(im,0,1)*255+.5).astype(np.uint8),os.path.join(OUT,'sky','cumulus.jpg'),88)

def cliff(N=1536,seed=5):
    if small: N//=4
    subprocess.run([build('cliff'),R+'cliff.raw',str(N),str(seed)],check=True)
    D=half(np.fromfile(R+'cliff.raw',np.float32).reshape(N,N,4))[::-1]
    # red, green: the way it faces, along the wall and up (0.5: neither); blue: its light with its tone
    im=np.stack([128+127*D[...,0],128+127*D[...,1],255*D[...,2]*D[...,3]],-1)
    save(np.clip(im,0,255).astype(np.uint8),os.path.join(OUT,'ground','cliff.jpg'),82)

what=sys.argv[1:] or ['sky','cliff']
if 'cliff' in what: cliff()
if 'sky' in what: sky()
