# A piece of a scanned material, twice as fine, that repeats: piece.py <in> <out> <name>. The two
# edges that meet are sewn along the joints between the tiles (the cut that shows least), the same
# cut for the colour, the slopes and the shade.
#   grey_roof_01 (2048 pixels for 8 m, one row of tiles: 75.85 pixels) -> 14 rows, 4 m or so
import numpy as np, sys, json
from PIL import Image
D,O,name=sys.argv[1:4]
F={'Diffuse':'diff','nor_gl':'nor_gl','AO':'ao'}
im={k:np.asarray(Image.open(f'{D}/{name}_{v}_2k.jpg').convert('RGB')).astype(np.float32)/255 for k,v in F.items()}
S=np.concatenate([im['Diffuse']*2.2,im['nor_gl'][...,:2]*1.2,im['AO'][...,:1]],-1) # (what is compared)
P=2048; ROW=P/27
wrap=lambda a,y0,h,x0,w,sy=1,sx=1: a[np.ix_(np.arange(y0,y0+h,sy)%P,np.arange(x0,x0+w,sx)%P)]
def seam(e):
    # the cheapest way down through e (rows, places): where to cut in each row
    c=e.copy()
    for y in range(1,len(c)):
        p=c[y-1]; b=np.minimum(p,np.minimum(np.r_[1e9,p[:-1]],np.r_[p[1:],1e9])); c[y]+=b
    x=int(c[-1].argmin()); out=[x]
    for y in range(len(c)-2,-1,-1):
        lo=max(x-1,0); x=lo+int(c[y][lo:x+2].argmin()); out.append(x)
    return np.array(out[::-1]),float(c[-1].min())/len(c)
OV=110
best=None
H=round(14*ROW); OH=60
# the best places: small pictures first
for y0 in range(0,P,int(ROW*3)):
    for x0 in range(0,P,64):
        a=wrap(S,y0,H,x0,OV,8,2)
        for w in range(960,1100,6):
            b=wrap(S,y0,H,x0+w,OV,8,2)
            e=((a-b)**2).sum(-1); m=e.min(1).mean()
            if best is None or m<best[0]: best=(m,y0,x0,w)
print('width',best)
_,y0,x0,W=best
cand=None
for dy in range(0,int(ROW)):
    for h in range(H-3,H+4):
        a=wrap(S,y0+dy,OH,x0,W,2,8); b=wrap(S,y0+dy+h,OH,x0,W,2,8)
        e=((a-b)**2).sum(-1); m=e.min(0).mean()
        if cand is None or m<cand[0]: cand=(m,y0+dy,h)
print('height',cand)
_,y0,H=cand
A=wrap(S,y0,H+OH,x0,OV); B=wrap(S,y0,H+OH,x0+W,OV)
cx,q=seam(((A-B)**2).sum(-1)); print('seam across',round(q,4))
def across(a):
    full=wrap(a,y0,H+OH,x0,W+OV); out=full[:,:W].copy()
    t=np.clip((np.arange(OV)[None,:]-cx[:,None])/3+0.5,0,1)[...,None]
    out[:,:OV]=full[:,W:W+OV]*(1-t)+full[:,:OV]*t
    return out
T=across(S); cy,q=seam((((T[:OH]-T[H:H+OH])**2).sum(-1)).T); print('seam along',round(q,4))
def along(a):
    a=across(a); out=a[:H].copy(); t=np.clip((np.arange(OH)[:,None]-cy[None,:])/3+0.5,0,1)[...,None]
    out[:OH]=a[H:H+OH]*(1-t)+a[:OH]*t
    return out
for k in F:
    r=along(im[k]); Image.fromarray((np.clip(r,0,1)*255+0.5).astype(np.uint8)).save(f'{O}/{name}_piece_{k}.png')
json.dump({'m':[round(W/256,3),round(H/256,3)]},open(f'{O}/{name}_piece.json','w'))
print('metres',W/256,H/256,W,H)
