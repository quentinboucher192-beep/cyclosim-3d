# 4. Writes assets/materials/walls/*.webp (four grey pictures each) and wallkit.js
import numpy as np, json, os, sys, io
from PIL import Image
D=os.environ.get('WALLS_WORK','walls-work')+'/'
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
A=ROOT+'/assets/materials/walls/'
J=ROOT+'/src/renderer/js/world/wallkit.js'
os.makedirs(A,exist_ok=True)
T=768
LAYERS=['crepi','tyrol','lisse','ancien','pierre','moellon','calcaire','taille','brique','beton','planchesh','planchesv','tole','pise','colombage','gravier','canal','losange','romane','ardoise','plate','lauze','zinc','usure']
TINTED={'crepi','tyrol','lisse','planchesh','planchesv','tole'}
Q={'crepi':46,'tyrol':46,'gravier':38,'losange':50,'brique':52,'usure':70,'tole':70,'zinc':74,'taille':66,'lisse':60,'beton':58}
SHIFT={'crepi','tyrol','lisse','ancien','pierre','moellon','calcaire','gravier'} # those that may jump to another place of the picture
meta=json.load(open(D+'pack/meta.json')); tot=0
for n in LAYERS:
    im=Image.open(D+'pack/'+n+'.png'); N=im.size[0]//2; out=Image.new('L',(2*T,2*T))
    for k,(x,y) in enumerate(((0,0),(1,0),(0,1),(1,1))):
        q=im.crop((x*N,y*N,x*N+N,y*N+N))
        # (wrapped around, so that it still repeats once smaller)
        big=Image.new('L',(3*N,3*N))
        for a in range(3):
            for b in range(3): big.paste(q,(a*N,b*N))
        big=big.crop((N//2,N//2,N//2+2*N,N//2+2*N)).resize((2*T,2*T),Image.LANCZOS)
        out.paste(big.crop((T//2,T//2,T//2+T,T//2+T)),(x*T,y*T))
    f=A+n+'.webp'; out.convert('RGB').save(f,quality=min(82,Q.get(n,54)+8),method=6); tot+=os.path.getsize(f)
print('layers',tot//1024,'KB')
# ---- joinery
RECTS={}
def dilate(a,m,n):
    for _ in range(n):
        s=np.zeros_like(a); w=np.zeros(m.shape,np.float32)
        for dy,dx in((0,1),(0,-1),(1,0),(-1,0)):
            mm=np.roll(m,(dy,dx),(0,1)); s+=np.roll(a,(dy,dx),(0,1))*mm[...,None]; w+=mm
        new=(m<0.5)&(w>0); a[new]=(s[new]/w[new][:,None]); m=np.where(new,1.0,m).astype(np.float32)
    return a,m
sheets=[s for s in 'ABCDEF' if os.path.exists(f'{D}out/{s}-ao.npy')]
tp=0
for si,s in enumerate(sheets):
    c=np.load(f'{D}out/{s}-col.npy').astype(np.float32); n=np.load(f'{D}out/{s}-nrm.npy').astype(np.float32); a=np.load(f'{D}out/{s}-ao.npy').astype(np.float32)
    al=c[...,3]; ok=(al>0.6).astype(np.float32); d=np.maximum(al,0.05)[...,None]
    c=c[...,:3]/d; al2=np.maximum(a[...,3],0.05)[...,None]; a=a[...,:3]/al2; n=n[...,:3]/np.maximum(n[...,3],0.05)[...,None]
    glass=np.clip(c[...,2],0,1); what=np.clip(c[...,1],0,1)
    lum=np.clip(c[...,0]/0.75,0,1.15); ao=np.clip(a[...,0],0,1)
    # 0: metal, 0.5: paint, 1: bare wood (under old paint: less than the bake shows)
    iron=(what<0.12)&(al>0.5); near=iron.copy()
    for _ in range(3): near=near|np.roll(near,1,0)|np.roll(near,-1,0)|np.roll(near,1,1)|np.roll(near,-1,1)
    peel=np.where(near,0,np.clip((1-what)/0.5,0,1)); lum=lum+(0.93-lum)*0.3*peel
    what=np.where(near,0.5*what,0.5+0.5*0.68*peel)
    v=np.clip(lum*ao**0.9,0,1); R=0.25+0.75*np.sqrt(v); R=R*(1-glass)+0.0*glass
    nn=n[...,:2]*2-1; nn=nn*(1-glass)[...,None]
    P=np.stack([R,what,nn[...,0]*0.5+0.5,nn[...,1]*0.5+0.5],-1); P=np.clip(P,0,1)
    m=ok; P[m<0.5]=(0.8,0.5,0.5,0.5); P,m=dilate(P,m,10); P[m<0.5]=(0.8,0.5,0.5,0.5)
    N=P.shape[0]; out=np.empty((2*N,2*N),np.float32); out[:N,:N]=P[...,0]; out[:N,N:]=P[...,1]; out[N:,:N]=P[...,2]; out[N:,N:]=P[...,3]
    f=A+'pieces-'+s.lower()+'.webp'; Image.fromarray((out*255+0.5).astype(np.uint8)).convert('RGB').save(f,quality=86,method=6); tp+=os.path.getsize(f)
    j=json.load(open(f'{D}out/{s}.json')); w=j['w']; e=0.004
    for k,(x,z,ww,hh,tw,th) in j['rects'].items(): RECTS[k]=[si]+[round(q,5) for q in((x+e)/w,(z+e)/w,(ww-2*e)/w,(hh-2*e)/w)]+[tw,th]
    print(s,os.path.getsize(f)//1024,'KB')
print('joinery',tp//1024,'KB','rects',len(RECTS))
L=[]
for n in LAYERS:
    m=meta[n]; k=2**0.5 if n in TINTED else 1
    q=lambda v:'['+', '.join(f'{x*k:.4f}' for x in v)+']'
    L.append(f"  {n}: {{ m: [{m['m'][0]}, {m['m'][1]}], mean: {q(m['mean'])}, a: {q(m['a'])}, b: {q(m['b'])}{', shift: true' if n in SHIFT else ''} }},")
open(J,'w').write("""// Made by scripts/walls/kit.py: what the pictures of assets/materials/walls hold.
// A material: how many metres it covers (along, up), the middle of its colours
// and their two main directions (square roots of linear values); those that take
// the colour of the house have a mean of 1. shift: it may jump to another place
// of its picture, so that the eye does not find it again.
export const LAYERS = {
"""+'\n'.join(L)+"""
};
// A piece of joinery: its sheet, its place on it (from the left and the
// bottom, 0 to 1: x, y, width, height), its true size in metres.
export const SHEETS = """+str(len(sheets))+""";
export const PIECES = {
"""+'\n'.join(f'  {k}: {json.dumps(v)},' for k,v in RECTS.items())+"""
};
""")
