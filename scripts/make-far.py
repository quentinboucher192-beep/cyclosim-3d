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

def sky(W=4096,H=768,seed=7):
    if small: W//=8; H//=8
    subprocess.run([build('clouds'),R+'sky.raw',str(W),str(H),'2',str(os.cpu_count()),str(seed)],check=True)
    D=np.fromfile(R+'sky.raw',np.float32).reshape(H,W,2)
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
