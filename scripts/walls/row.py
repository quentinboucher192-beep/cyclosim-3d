# The houses across the street, that the panes mirror (row.webp): seven houses
# of the landscape itself, 64 m in all, drawn from the front in a white light
# without shadows (row.raw: 2048 x 512 points, 16 bits, linear), with leaves in
# the two gardens between them. row.py <row.raw> <row.webp>
import numpy as np, sys
from PIL import Image
raw,out=sys.argv[1:3]
W,H=2048,512
a=np.fromfile(raw,np.uint16).reshape(H,W,4).astype(np.float32)/65535
# (the light of the street, taken away: walls.js, STREET, under a white light)
a[...,:3]/=np.array([1.177,0.985,0.755],np.float32)
print('alpha',a[...,3].min(),a[...,3].max(),'mean of what is there',(a[...,:3].sum((0,1))/a[...,3].sum()).round(3))
rng=np.random.default_rng(4); k=W/64
def blob(x,y,r,c):
    # a bunch of leaves: light above, dark below, its edge ragged
    x0,x1=int(x-r-2),int(x+r+3); y0,y1=max(0,int(y-r-2)),min(H,int(y+r+3))
    Y,X=np.mgrid[y0:y1,x0:x1]; d=np.hypot(X-x,Y-y)+rng.normal(0,r*0.12,X.shape)
    m=np.clip(r-d,0,1)[...,None]; s=(0.75-0.45*(Y-y)/r+rng.normal(0,0.22,X.shape))[...,None]
    X=X%W; q=a[Y,X]; col=np.concatenate([np.clip(np.array(c)*s,0.004,1),np.ones(s.shape)],-1)
    a[Y,X]=q*(1-m)+col*m
for x0 in (22.4,48.0):
    for i in range(420):
        t=rng.random(); y=0.2+6.2*rng.random()**1.2; w=1.75*(1-(y/7.4)**3)
        x=x0+1.6+rng.uniform(-1,1)*w
        blob(x*k,H-y*k,rng.uniform(5,13),(0.05+0.03*y/7,0.095+0.045*y/7,0.03))
rgb=a[...,:3]; al=np.clip(a[...,3],0,1)
s=np.where(rgb<=0.0031308,rgb*12.92,1.055*np.power(np.maximum(rgb,1e-6),1/2.4)-0.055)
im=(np.dstack([np.clip(s,0,1),al])*255+0.5).astype(np.uint8)
Image.fromarray(im,'RGBA').save(out,quality=82,alpha_quality=80,exact=True,method=6)
