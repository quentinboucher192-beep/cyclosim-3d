# The picture of what grows on the ground (assets/materials/ground/plants.webp,
# read by world/plants.js), and three grounds seen from above (stubble, needles,
# moss, read by world/ground.js): python3 scripts/make-plants.py
# plants.cpp draws each strip of plants, ribbon by ribbon; here they are put in
# one picture: the colour (over the mean one of its strip, divided by 3; a petal
# has its own, much more vivid, see blades.js), the cover beside it, and the
# smaller versions. Needs numpy, Pillow and g++.
import os, subprocess, tempfile
import numpy as np
from PIL import Image
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=os.path.join(HERE,'..','assets','materials','ground','plants.webp')
R=tempfile.mkdtemp()+os.sep
subprocess.run(['g++','-O3','-march=native','-o',R+'plants',os.path.join(HERE,'plants.cpp')],check=True)
K='pasture meadow ears dry flowers fern litter wheat stubble heath maize vine sunflower'.split()
FLAT=dict(pasture=.8,meadow=.8,ears=.65,dry=.75,flowers=.7,fern=.55,litter=.6,heath=.8,stubble=.55,wheat=.25)
enc=lambda c: np.where(c<=.0031308,c*12.92,1.055*np.clip(c,1e-9,None)**(1/2.4)-.055)
rows=[];hue=[];petals=[]
LUM=[.2126,.7152,.0722]
for k in K: subprocess.run([R+'plants','tuft','t_'+k,'512','256' if k in ('maize','vine','sunflower') else '128',R+'t_%s.bin'%k,'0','3' if k in ('maize','vine','sunflower') else '4'],check=True)
for k in K:
    f=R+'t_%s.bin'%k; h=np.fromfile(f,np.int32,3); a=np.fromfile(f,np.float32,offset=12).reshape(h[1],h[0],h[2]).astype(np.float64)
    b=a[...,8]; w=a[...,4]-b; m=(a[...,:3]*w[...,None]).sum((0,1))/w.sum(); l=m@LUM; hue.append(m/l)
    c=a[...,:3]/m; petals.append((a[...,5:8]*b[...,None],b))
    # (a crowd of them side by side: no dark foot nor bright top to each, that would show its outline)
    f=FLAT.get(k,.2); L=(c@[.2126,.7152,.0722]*w).sum(1); q=w.sum(1); g=np.exp(-.5*(np.arange(-24,25)/8.)**2); pr=np.convolve(np.pad(L,24,'edge'),g,'valid')/np.maximum(np.convolve(np.pad(q,24,'edge'),g,'valid'),1e-3); pr[q<2]=pr[np.argmax(q>=2)]
    rows.append((c/np.clip(pr,.2,3)[:,None,None]**f,w))
C=np.concatenate([r[0] for r in rows],0); G=np.concatenate([r[1] for r in rows],0); H,W=G.shape; assert (H,W)==(2048,512),(H,W)
B=np.concatenate([p[0] for p in petals],0); F=np.concatenate([p[1] for p in petals],0); A=G+F
edges=np.cumsum([0]+[r[1].shape[0] for r in rows])
def down(x): return (x[0::2,0::2]+x[1::2,0::2]+x[0::2,1::2]+x[1::2,1::2])/4
levels=[]; P=C*G[...,None]; Q=A.copy(); share=[(A[edges[i]:edges[i+1]]>=.5).mean() for i in range(len(K))]
many=[(F[edges[i]:edges[i+1]]>=.4).mean() for i in range(len(K))]
n=6
for l in range(n):
    # past the outline the colour goes on (pulled from the smaller versions)
    pp=[(P,G)]
    while pp[-1][1].shape[1]>4: pp.append((down(pp[-1][0]),down(pp[-1][1])))
    fill=pp[-1][0]/np.maximum(pp[-1][1],1e-3)[...,None]
    for p,q in reversed(pp[:-1]):
        up=np.repeat(np.repeat(fill,2,0),2,1); fill=(p+up*1e-2)/(q+1e-2)[...,None]
    c=fill
    calm=[1,.95,.85,.72,.6,.5][l]; c=np.clip((1+(c-1)*calm)/3,0,1)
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
        if many[i]>0:
            # petals: as many of them however small; the rest never as vivid
            s=c[y0:y1]; mean=s.mean(-1,keepdims=True); s=mean+(s-mean)*np.minimum(1,.22/np.maximum(np.ptp(s,-1,keepdims=True),1e-6)); s=s*np.minimum(1,.62/np.maximum(s.min(-1,keepdims=True),1e-6))
            q=F[y0:y1]; t=np.quantile(q,1-many[i]); v=B[y0:y1]/np.maximum(q,1e-6)[...,None]; top=v.max(-1,keepdims=True)
            v=v/np.maximum(top,1e-6)*(.72+.28*np.clip(top/.33,0,1)); on=((q>=max(t,1e-4))&(q>0))[...,None]
            c[y0:y1]=np.where(on,v,s); al[y0:y1]=np.where(on[...,0]&(np.arange(y1-y0)[:,None]>0),1,al[y0:y1])
    levels.append((np.clip(enc(c),0,1),al)); P=down(P);Q=down(Q);G=down(G);B=down(B);F=down(F)
im=np.zeros((2048,1536,3))
im[:,:512]=levels[0][0]; im[:,512:1024]=levels[0][1][...,None]
y=0
for l in range(1,n):
    c,a=levels[l]; h,w=a.shape; im[y:y+h,1024:1024+w]=c; im[y:y+h,1024+256:1024+256+w]=a[...,None]; y+=h
o=Image.fromarray((np.clip(im,0,1)*255+.5).astype(np.uint8))
o.save(OUT,quality=88,method=6)
print('KB',os.path.getsize(OUT)//1024,'cover kept',np.round(share,2))
print('hue: '+', '.join('%s %.2f %.2f %.2f'%((k,)+tuple(v)) for k,v in zip(K,hue)))

# from above: the colour; the way it leans and its height
def ground(k,gain):
    f=R+k+'.bin'; subprocess.run([R+'plants','carpet',k,'1024',f,'3','above'],check=True)
    h=np.fromfile(f,np.int32,3); a=np.fromfile(f,np.float32,offset=12).reshape(h[1],h[0],h[2]); c=np.clip(a[...,:3]*gain,0,1); H=a[...,3]
    b=(H+np.roll(H,1,0)+np.roll(H,-1,0)+np.roll(H,1,1)+np.roll(H,-1,1))/5
    nx=np.clip(-(np.roll(b,-1,1)-np.roll(b,1,1))*1.6,-1,1)*.5; ny=np.clip((np.roll(b,-1,0)-np.roll(b,1,0))*1.6,-1,1)*.5
    lo,hi=np.percentile(H,[1,99]); q=np.clip((H-lo)/(hi-lo)*.9+.05,0,1); D=os.path.dirname(OUT)+os.sep+k
    Image.fromarray((enc(c)*255+.5).astype(np.uint8)).save(D+'_c.jpg',quality=84,optimize=True)
    Image.fromarray((np.clip(np.stack([nx*.5+.5,ny*.5+.5,q],-1),0,1)*255+.5).astype(np.uint8)).save(D+'_n.jpg',quality=82,optimize=True)
    s=np.asarray(Image.open(D+'_c.jpg'))/255.; print(k,'mean',np.round(np.where(s<=.04045,s/12.92,((s+.055)/1.055)**2.4).reshape(-1,3).mean(0),4).tolist())
for k,g in (('stubble',1.6),('needles',1.6),('moss',2.2)): ground(k,g)
