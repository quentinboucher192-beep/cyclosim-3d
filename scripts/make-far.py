# The wall of rock of the mountains (assets/materials/ground/cliff.jpg, read by
# world/canopy.js): python3 scripts/make-far.py
# cliff.cpp works it out; here it becomes a picture. No photograph.
# Needs numpy, Pillow and g++.
import os, subprocess, tempfile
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

def cliff(N=1536,seed=5):
    if small: N//=4
    subprocess.run([build('cliff'),R+'cliff.raw',str(N),str(seed)],check=True)
    D=half(np.fromfile(R+'cliff.raw',np.float32).reshape(N,N,4))[::-1]
    # red, green: the way it faces, along the wall and up (0.5: neither); blue: its light with its tone
    im=np.stack([128+127*D[...,0],128+127*D[...,1],255*D[...,2]*D[...,3]],-1)
    save(np.clip(im,0,255).astype(np.uint8),os.path.join(OUT,'ground','cliff.jpg'),82)

cliff()
