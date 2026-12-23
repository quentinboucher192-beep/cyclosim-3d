# The picture of what grows on the ground (assets/materials/ground/plants.webp,
# read by world/plants.js): python3 scripts/make-plants.py
# plants.cpp draws each strip of plants, ribbon by ribbon; here they are put in
# one picture: the colour (over the mean one of its strip, divided by 3), the
# cover beside it, and the smaller versions. Needs numpy, Pillow and g++.
import os, subprocess, tempfile
import numpy as np
from PIL import Image
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=os.path.join(HERE,'..','assets','materials','ground','plants.webp')
R=tempfile.mkdtemp()+os.sep
subprocess.run(['g++','-O3','-march=native','-o',R+'plants',os.path.join(HERE,'plants.cpp')],check=True)
K='pasture meadow ears dry flowers fern litter wheat stubble heath maize vine sunflower'.split()
FLAT=dict(pasture=.8,meadow=.8,ears=.65,dry=.75,flowers=.7,fern=.55,litter=.6,heath=.8,stubble=.55,wheat=.25)
enc=lambda c: np.where(c<=.0031308,c*12.92,1.055*np.clip(c,1e-9,None)**(1/2.4)-.055)
rows=[];hue=[]
for k in K: subprocess.run([R+'plants','tuft','t_'+k,'512','256' if k in ('maize','vine','sunflower') else '128',R+'t_%s.bin'%k,'0','3' if k in ('maize','vine','sunflower') else '4'],check=True)
for k in K:
    f=R+'t_%s.bin'%k; h=np.fromfile(f,np.int32,3); a=np.fromfile(f,np.float32,offset=12).reshape(h[1],h[0],5).astype(np.float64)
    w=a[...,4]; m=(a[...,:3]*w[...,None]).sum((0,1))/w.sum(); l=m@[.2126,.7152,.0722]; hue.append(m/l)
    c=a[...,:3]/m
    # (a crowd of them side by side: no dark foot nor bright top to each, that would show its outline)
    f=FLAT.get(k,.2); L=(c@[.2126,.7152,.0722]*w).sum(1); q=w.sum(1); g=np.exp(-.5*(np.arange(-24,25)/8.)**2); pr=np.convolve(np.pad(L,24,'edge'),g,'valid')/np.maximum(np.convolve(np.pad(q,24,'edge'),g,'valid'),1e-3); pr[q<2]=pr[np.argmax(q>=2)]
    rows.append((c/np.clip(pr,.2,3)[:,None,None]**f,w))
C=np.concatenate([r[0] for r in rows],0); A=np.concatenate([r[1] for r in rows],0); H,W=A.shape; assert (H,W)==(2048,512),(H,W)
edges=np.cumsum([0]+[r[1].shape[0] for r in rows])
def down(x): return (x[0::2,0::2]+x[1::2,0::2]+x[0::2,1::2]+x[1::2,1::2])/4
levels=[]; P=C*A[...,None]; Q=A.copy(); share=[(A[edges[i]:edges[i+1]]>=.5).mean() for i in range(len(K))]
n=6
for l in range(n):
    # past the outline the colour goes on (pulled from the smaller versions)
    pp=[(P,Q)]
    while pp[-1][1].shape[1]>4: pp.append((down(pp[-1][0]),down(pp[-1][1])))
    fill=pp[-1][0]/np.maximum(pp[-1][1],1e-3)[...,None]
    for p,q in reversed(pp[:-1]):
        up=np.repeat(np.repeat(fill,2,0),2,1); fill=(p+up*1e-2)/(q+1e-2)[...,None]
    c=fill
    calm=[1,.95,.85,.72,.6,.5][l]; c=1+(c-1)*calm
    al=Q.copy()
    for i in range(len(K)):
        y0,y1=edges[i]>>l,edges[i+1]>>l
        if l:
            lo,hi=.5,8.
            for _ in range(20):
                f=(lo+hi)/2
                if (np.clip(al[y0:y1]*f,0,1)>=.5).mean()<share[i]: lo=f
                else: hi=f
            al[y0:y1]=np.clip(al[y0:y1]*hi,0,1)
        # nothing on the top line: the strip above it is not seen
        al[y0:y0+1]=0
    levels.append((np.clip(enc(np.clip(c/3,0,1)),0,1),al)); P=down(P);Q=down(Q)
im=np.zeros((2048,1536,3))
im[:,:512]=levels[0][0]; im[:,512:1024]=levels[0][1][...,None]
y=0
for l in range(1,n):
    c,a=levels[l]; h,w=a.shape; im[y:y+h,1024:1024+w]=c; im[y:y+h,1024+256:1024+256+w]=a[...,None]; y+=h
o=Image.fromarray((np.clip(im,0,1)*255+.5).astype(np.uint8))
o.save(OUT,quality=88,method=6)
print('KB',os.path.getsize(OUT)//1024,'cover kept',np.round(share,2))
print('hue: '+', '.join('%s %.2f %.2f %.2f'%((k,)+tuple(v)) for k,v in zip(K,hue)))
