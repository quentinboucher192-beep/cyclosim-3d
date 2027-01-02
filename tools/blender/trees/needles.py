#!/usr/bin/env python3
# needles.py <trees dir>: the twigs and the pieces of crown of the pine, drawn again in their own places of
# cards_col.webp and cards_nrm.jpg (same size, nothing added to the models or the programs).
# The twigs of sprays.py have needles of 2 or 3 points: 10 to 40 m from the road a pixel covers 4 to 14 points
# of the sheet, the needles are gone from its smaller sizes and the cut of the program left the solid middle of
# each twig, a flat piece of one green with lobes, like the leaf of a maple. Here a twig ends in fans of shoots,
# each one a bottle brush some 13 points wide with its needles round it, dark at its foot and light at its tip:
# strokes wide enough to be strokes still in the small sizes. Colour: that of the old twigs, a little darker
# and a little bluer. All the other places keep every point they had: the colours are saved without loss, and
# in the .jpg only the blocks of the pine are replaced.
# Last step of build.sh, once, on the sheet of atlas.py (it takes from it where the needles were, and their
# colour); after impostor.py and pines.py, so that the distant pictures keep theirs.
import io, os, sys
import numpy as np
from collections import Counter
from PIL import Image
PL={'a':(1344,6,1560,312),'b':(1376,608,1656,875),'c':(1564,313,1796,600),'d':(856,609,1085,859)}
PP={'e':(189,1445,358,1561),'f':(363,1555,497,1655),'g':(525,1547,647,1646),'h':(1201,1558,1317,1662),'i':(1728,1550,1849,1655)} # (pieces of crown of the light pine, 82 and 111 texels a metre)
LIGHT=.74; HUE=(.93,1.,1.10) # (of the old twigs)
F=dict(fans=7,shoots=5,length=96.,wide=13.,needle=18.,open=2.5,dark=.32,tip=1.55,heart=.5)
UNEVEN=.62
K=4 # (drawn so many times larger)
def blur(x,s):
    r=int(3*s); k=np.exp(-.5*(np.arange(-r,r+1)/s)**2); k/=k.sum()
    for ax in (0,1): x=np.apply_along_axis(lambda v:np.convolve(np.pad(v,r,mode='edge'),k,'valid'),ax,x)
    return x
class Sheet:
    def __init__(s,w,h): s.w,s.h=w,h; s.rgb=np.zeros((h*K,w*K,3)); s.a=np.zeros((h*K,w*K)); s.num=np.zeros((h*K,w*K)); s.nx=np.full((h*K,w*K),.5); s.ny=np.full((h*K,w*K),.5)
    def stroke(s,p,q,w0,w1,c0,c1,num,tilt=None):
        """from p to q (points of the sheet), so wide at both ends; colours along it"""
        p,q=np.array(p,float)*K,np.array(q,float)*K; w0*=K/2; w1*=K/2; m=max(w0,w1)+1
        x0,y0=np.floor(np.minimum(p,q)-m).astype(int); x1,y1=np.ceil(np.maximum(p,q)+m).astype(int)
        x0,y0=max(x0,0),max(y0,0); x1,y1=min(x1,s.w*K),min(y1,s.h*K)
        if x1<=x0 or y1<=y0: return
        Y,X=np.mgrid[y0:y1,x0:x1]; d=q-p; L=max(1e-6,d@d); t=np.clip(((X-p[0])*d[0]+(Y-p[1])*d[1])/L,0,1)
        on=np.hypot(X-p[0]-t*d[0],Y-p[1]-t*d[1])<=w0+(w1-w0)*t
        c=np.array(c0)+(np.array(c1)-np.array(c0))*t[...,None]; v=(slice(y0,y1),slice(x0,x1))
        s.rgb[v][on]=c[on]; s.a[v][on]=1; s.num[v][on]=num
        if tilt is not None: s.nx[v][on]=.5+.5*(tilt[0]*t)[on]; s.ny[v][on]=.5+.5*(tilt[1]*t)[on]
    def small(s,x): return x.reshape(s.h,K,s.w,K,*x.shape[2:]).mean((1,3))
    def done(s):
        A=s.small(s.a); w=np.maximum(A,1e-4); g=lambda x:s.small(x*(s.a if x.ndim==2 else s.a[...,None]))/(w if x.ndim==2 else w[...,None])
        return g(s.rgb),A,g(s.num),g(s.nx),g(s.ny)
def places(mask,rng,space):
    """middles of the brushes: apart by `space`, where the old twig had needles"""
    ys,xs=np.where(mask); pts=[]
    for i in rng.permutation(len(ys)):
        p=np.array([xs[i],ys[i]],float)
        if all(np.hypot(*(p-q))>space*(1-UNEVEN*.5+UNEVEN*rng.random()) for q in pts): pts.append(p)
    return pts
def shoots(S,fans,w,h,rng,p,rag=0.):
    # (needles in the shade behind each fan: no pinhole of sky between its shoots, which would twinkle)
    if p['heart']:
        for c,d in fans:
            for b in d+np.linspace(-1,1,15)*p['open']*.5:
                u=np.array([np.cos(b),np.sin(b)]); L=p['length']*p['heart']
                while L>8 and not (4<(c+u*L)[0]<w-4 and 4<(c+u*L)[1]<h-4): L*=.93
                S.stroke(c,c+u*L*(.88+.24*rng.random()),9.,7.,np.array([.235,.325,.238])*p['dark']*.9,np.array([.235,.325,.238])*p['dark']*1.6,.6,(0,0))
    todo=[]
    for c,d in fans:
        deep=.72+.56*rng.random(); z=rng.random(); hue=1+.12*(rng.random()-.5)
        for k in range(p['shoots']):
            f=((k+.5)/p['shoots']*2-1)+.16*(rng.random()-.5); b=d+f*p['open']/2; L=p['length']*(1-.30*abs(f))*(.72+.5*rng.random()); u=np.array([np.cos(b),np.sin(b)])
            # (not over the edge of its place)
            g=3+rag*rng.random() if rag else 3
            for q in range(40):
                e=c+u*(L+p['needle']*.5)
                if g<e[0]<w-g and g<e[1]<h-g: break
                L*=.93
            todo.append((c+u*L*.10,u,L,hue*(1+.06*(rng.random()-.5)),.88+.26*rng.random(),.42+.56*rng.random(),deep,z))
    for i in sorted(range(len(todo)),key=lambda i:todo[i][7]+.35*rng.random()):
        c,u,L,hue,lum,num,deep,z=todo[i]; lum*=deep; v=np.array([-u[1],u[0]]); G=np.array([.235*hue,.325,.238])*lum
        S.stroke(c,c+u*L*.9,p['wide']*.55,2.,G*p['dark'],G*p['dark']*1.5,num,(0,0))
        m=int(L*1.5)
        for j in range(m):
            s=(j+rng.random())/m; k=-1 if rng.random()<.5 else 1; a=c+u*L*s*.93; l=p['needle']*(.75+.4*rng.random())*(.62+.38*np.sin(np.pi*min(1,.25+s))); g=.30+.16*rng.random()
            e=a+(u*np.cos(g)+v*k*np.sin(g)*p['wide']/9.)*l; up=.5-.5*(u*np.cos(g)+v*k*np.sin(g))[1] # (those on the upper side are in the light)
            q=(.72+.42*up)*(.85+.3*rng.random())*(.62+.50*s); S.stroke(a,e,1.9,1.,G*p['dark']*1.5*q,G*p['tip']*q,num,(u[0]*.7,-u[1]*.7))
def piece(old,rng,scale,p=F):
    """a piece of crown: the same fans, where the old one had needles, drawn larger and made small"""
    h,w=old.shape[:2]; H,W=int(round(h*scale)),int(round(w*scale)); big=lambda x:np.asarray(Image.fromarray((x*255).astype('uint8')).resize((W,H),Image.BICUBIC)).astype(float)/255
    A=big(old[...,3]); m=blur(A,6.)>.5; S=Sheet(W,H); c0=np.array([W*.5,H*.72]); wood=np.array([.30,.185,.125]); T=places(m,rng,46.); fans=[]
    for c in T:
        o=c-c0; d=np.arctan2(o[1]-H*.18,o[0])+.5*(rng.random()-.5); c=c-np.array([np.cos(d),np.sin(d)])*p['length']*.45; S.stroke(c0,c,2.4,2.,wood,wood,.2); fans.append((c,d))
    shoots(S,fans,W,H,rng,p,34.); g=lambda x,lo=0,hi=1:np.clip(np.asarray(Image.fromarray(x.astype('float32')).resize((w,h),Image.BOX)),lo,hi)
    rgb,a,num,nx,ny=S.done(); q=g(a); k=np.maximum(q,1e-3); f=lambda x:g(x*a)/k
    return np.dstack([f(rgb[...,i]) for i in range(3)]),q,f(num),f(nx),f(ny)
def fancard(old,rng,p=F):
    """boughs that end in fans of long shoots, each one a bottle brush: pointed strokes, which stay strokes in the small sizes"""
    h,w=old.shape[:2]; A=old[...,3]; S=Sheet(w,h); foot=np.array([np.average(np.arange(w),weights=A[-4:].mean(0)+1e-9),h-1.]); wood=np.array([.30,.185,.125])
    top=np.array([w*.5+(rng.random()-.5)*w*.12,h*.40]); stem=lambda t:foot+(top-foot)*t+np.array([5*np.sin(t*3.1),0])
    for i in range(14): S.stroke(stem(i/14),stem((i+1)/14),5.2-.2*i,5.-.2*i,wood,wood,.2)
    n=p['fans']; fans=[]; flip=1 if rng.random()<.5 else -1
    for i in range(n):
        if i==n-1: c,d=stem(1.),-np.pi/2+(rng.random()-.5)*.3
        else:
            # (to the left, to the right, and every third one on the stem itself: no hole in the middle)
            side=(-1,1,0)[i%3]*flip; t=.16+.78*(i+.5)/n; a=stem(t); d=-np.pi/2+side*(1.15-.50*t)+.45*(rng.random()-.5); c=a+np.array([np.cos(d),np.sin(d)])*(w*(.21*(1.1-.35*t) if side else .03)); S.stroke(a,c,2.8,2.2,wood,wood,.2)
        fans.append((c,d))
    shoots(S,fans,w,h,rng,p)
    return S.done()
def spread(rgb,A):
    """the colours under the holes: those beside, so that smaller sizes do not fade"""
    out,w=rgb*A[...,None],A.copy()
    c,wi=out.copy(),w.copy()
    for s in (1.5,4.,12.):
        b=np.dstack([blur(rgb[...,i]*A,s) for i in range(3)]); bw=blur(A,s); k=(wi<.02)&(bw>1e-3); c[k]=b[k]; wi[k]=bw[k]
    return c/np.maximum(wi,1e-6)[...,None]

# the blocks of one baseline 4:4:4 JPEG, read and written without a second loss
def parse(b):
    i=2; segs=[]; H={}; 
    while True:
        m=b[i+1]; n=int.from_bytes(b[i+2:i+4],'big'); d=b[i+4:i+2+n]; segs.append((m,d)); i+=2+n
        if m==0xC4:
            k=0
            while k<len(d):
                t=d[k]; c=d[k+1:k+17]; s=sum(c); v=d[k+17:k+17+s]; k+=17+s; code=0; q=0; T={}
                for l in range(16):
                    for _ in range(c[l]): T[(l+1,code)]=v[q]; code+=1; q+=1
                    code<<=1
                H[t]=T
        if m==0xDA: break
        assert m!=0xC2,'progressive'
    return segs,H,b[i:-2]
def coefs(b):
    segs,H,data=parse(b); sof=[d for m,d in segs if m in(0xC0,0xC1)][0]; h,w=int.from_bytes(sof[1:3],'big'),int.from_bytes(sof[3:5],'big'); assert sof[5]==3 and all(sof[7+3*i]==0x11 for i in range(3))
    sos=[d for m,d in segs if m==0xDA][0]; tab=[(sos[2+2*i]>>4,sos[2+2*i]&15) for i in range(3)]; data=data.replace(b'\xff\x00',b'\xff'); bits=int.from_bytes(data,'big'); N=len(data)*8
    L={t:{} for t in H}
    for t in H:
        for (l,c),v in H[t].items():
            for r in range(1<<(16-l)): L[t][(c<<(16-l))|r]=(l,v)
    data=data+b'\xff'*8; pos=0
    def peek16(p): k=p>>3; return (int.from_bytes(data[k:k+4],'big')>>(16-(p&7)))&0xffff
    def get(p,n): k=p>>3; return (int.from_bytes(data[k:k+4],'big')>>(32-n-(p&7)))&((1<<n)-1)
    ext=lambda v,n:v if v>=1<<(n-1) else v-(1<<n)+1
    nb=((h+7)//8)*((w+7)//8); out=np.zeros((nb,3,64),int); pred=[0,0,0]
    for i in range(nb):
        for c in range(3):
            l,s=L[tab[c][0]][peek16(pos)]; pos+=l
            if s: pred[c]+=ext(get(pos,s),s); pos+=s
            out[i,c,0]=pred[c]; k=1; A=L[16+tab[c][1]]
            while k<64:
                l,rs=A[peek16(pos)]; pos+=l; r,s=rs>>4,rs&15
                if not s:
                    if r==15: k+=16; continue
                    break
                k+=r; out[i,c,k]=ext(get(pos,s),s); pos+=s; k+=1
    return segs,out,(h,w)
def table(cnt):
    """code lengths of at most 16 bits (the way of the standard, with one point kept free)"""
    f=dict(cnt); f[256]=1; size=Counter(); G={k:[k] for k in f}
    while len(f)>1:
        a=min(f,key=lambda k:(f[k],-k)); fa=f.pop(a); b=min(f,key=lambda k:(f[k],-k)); f[b]+=fa; G[b]=G[b]+G.pop(a)
        for k in G[b]: size[k]+=1
    n=[0]*64
    for k in size: n[size[k]]+=1
    for i in range(63,16,-1):
        while n[i]>0:
            j=i-2
            while n[j]==0: j-=1
            n[i]-=2; n[i-1]+=1; n[j+1]+=2; n[j]-=1
    i=16
    while n[i]==0: i-=1
    n[i]-=1; v=sorted((k for k in size if k!=256),key=lambda k:(size[k],k)); code=0; q=0; C={}
    for l in range(1,17):
        for _ in range(n[l]): C[v[q]]=(code,l); code+=1; q+=1
        code<<=1
    return bytes(n[1:17])+bytes(v),C
def write(segs,out,hw):
    sym=[]; cnt={0:Counter(),1:Counter(),16:Counter(),17:Counter()}; pred=[0,0,0]; sos=[d for m,d in segs if m==0xDA][0]; tab=[(sos[2+2*i]>>4,sos[2+2*i]&15) for i in range(3)]
    def val(v): s=int(abs(v)).bit_length(); return s,(v if v>0 else v+(1<<s)-1)
    for bl in out:
        for c in range(3):
            d=int(bl[c,0])-pred[c]; pred[c]=int(bl[c,0]); s,v=val(d); sym.append((tab[c][0],s,s,v)); cnt[tab[c][0]][s]+=1; A=16+tab[c][1]; last=0
            for k in np.nonzero(bl[c,1:])[0]+1:
                r=int(k)-last-1
                while r>15: sym.append((A,0xF0,0,0)); cnt[A][0xF0]+=1; r-=16
                s,v=val(int(bl[c,k])); sym.append((A,r*16+s,s,v)); cnt[A][r*16+s]+=1; last=int(k)
            if last<63: sym.append((A,0,0,0)); cnt[A][0]+=1
    T={t:table(c) for t,c in cnt.items() if c}; o=bytearray(b'\xff\xd8'); done=False
    for m,d in segs:
        if m==0xC4:
            if done: continue
            done=True
            for t in T: x=bytes([t])+T[t][0]; o+=b'\xff\xc4'+(len(x)+2).to_bytes(2,'big')+x
            continue
        o+=bytes([255,m])+(len(d)+2).to_bytes(2,'big')+d
    acc=0; n=0; body=bytearray()
    for t,y,s,v in sym:
        c,l=T[t][1][y]; acc=(acc<<(l+s))|(c<<s)|v; n+=l+s
        while n>=8: n-=8; q=(acc>>n)&255; body.append(q); acc&=(1<<n)-1
    if n: body.append(((acc<<(8-n))|((1<<(8-n))-1))&255)
    return bytes(o+bytes(body).replace(b'\xff',b'\xff\x00')+b'\xff\xd9')
def splice(a,b,boxes):
    """a, with the blocks of b that touch one of the boxes"""
    S,A,hw=coefs(a); S2,B,hw2=coefs(b); q=lambda s:[d for m,d in s if m==0xDB]; assert hw==hw2 and q(S)==q(S2); W=(hw[1]+7)//8
    for x0,y0,x1,y1 in boxes:
        for y in range(y0//8,(y1+7)//8):
            for x in range(x0//8,(x1+7)//8): A[y*W+x]=B[y*W+x]
    return write(S,A,hw)

def make(D,seed=3):
    C=np.asarray(Image.open(D+'cards_col.webp').convert('RGBA')).astype(float)/255; N=np.asarray(Image.open(D+'cards_nrm.jpg').convert('RGB')).astype(float)/255; C,N=C.copy(),N.copy()
    for i,(n,(x0,y0,x1,y1)) in enumerate({**PL,**PP}.items()):
        old=C[y0:y1,x0:x1].copy(); rgb,A,num,nx,ny=piece(old,np.random.default_rng(seed*100+i),3. if n=='e' else 2.2) if n in PP else fancard(old,np.random.default_rng(seed*100+i))
        g=(rgb[...,1]>rgb[...,0]*1.05)*A; go=(old[...,1]>old[...,0]*1.05)*old[...,3]; k=(old[...,:3]*go[...,None]).sum((0,1))/go.sum()/((rgb*g[...,None]).sum((0,1))/g.sum())
        rgb=np.clip(np.where((rgb[...,1]>rgb[...,0]*1.02)[...,None],rgb*k*(np.array(HUE)*LIGHT)**(1/2.2),rgb),0,1); C[y0:y1,x0:x1,:3]=spread(rgb,A); C[y0:y1,x0:x1,3]=A
        hh=lambda x:x[:x.shape[0]//2*2,:x.shape[1]//2*2].reshape(x.shape[0]//2,2,x.shape[1]//2,2).mean((1,3)); aa=np.maximum(hh(A),1e-3)
        v=(slice(y0//2,y0//2+(y1-y0)//2),slice(x0//2,x0//2+(x1-x0)//2))
        N[v]=np.where(hh(A)[...,None]>.02,np.dstack([hh(num*A)/aa,hh(nx*A)/aa,hh(ny*A)/aa]),[.7,.5,.5])
    return C,N
if __name__=='__main__':
    D=os.path.join(sys.argv[1],''); C,N=make(D); eight=lambda x:(np.clip(x,0,1)*255+.5).astype('uint8'); old=open(D+'cards_nrm.jpg','rb').read(); new=io.BytesIO()
    Image.fromarray(eight(N)).save(new,'JPEG',qtables=Image.open(io.BytesIO(old)).quantization,subsampling=0,optimize=True)
    boxes=[tuple(v//2 for v in b) for b in (*PL.values(),*PP.values())]; out=splice(old,new.getvalue(),boxes)
    Image.fromarray(eight(C),'RGBA').save(D+'cards_col.webp.new','WEBP',lossless=True,quality=100,method=6,exact=True); os.replace(D+'cards_col.webp.new',D+'cards_col.webp')
    open(D+'cards_nrm.jpg.new','wb').write(out); os.replace(D+'cards_nrm.jpg.new',D+'cards_nrm.jpg')
