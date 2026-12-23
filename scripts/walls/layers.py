# 2. The walls and the roofs, from scanned materials (see CREDITS.txt; their
# pictures in $WALLS_WORK/src): each one becomes a square of
# four grey pictures (how light, how warm, the slope along u, the slope along v)
import numpy as np, json, sys, os
from PIL import Image
S=os.environ.get('WALLS_WORK','walls-work')+'/src/'
O=os.environ.get('WALLS_WORK','walls-work')+'/pack/'
os.makedirs(O,exist_ok=True)
N=1024
rng=np.random.default_rng(5)
lin=lambda c: np.where(c<=0.04045,c/12.92,((c+0.055)/1.055)**2.4)
LUM=np.array([0.2126,0.7152,0.0722],np.float32)
def load(f,mode='RGB'):
    im=Image.open(f)
    if mode=='L' and im.mode in('I;16','I'): a=np.asarray(im).astype(np.float32); a=(a-a.min())/(a.max()-a.min()+1e-6); im=Image.fromarray((a*255).astype(np.uint8))
    im=im.convert(mode)
    if im.size!=(N,N): im=im.resize((N,N),Image.LANCZOS)
    return np.asarray(im).astype(np.float32)/255
fx=np.fft.fftfreq(N)[None,:]; fy=np.fft.fftfreq(N)[:,None]
def blur(a,s,sy=None):
    sy=s if sy is None else sy
    k=np.exp(-2*np.pi**2*((fx*s)**2+(fy*sy)**2))
    if a.ndim==3: return np.stack([blur(a[...,i],s,sy) for i in range(a.shape[2])],-1)
    return np.fft.ifft2(np.fft.fft2(a)*k).real.astype(np.float32)
def noise(s,sy=None,seed=None):
    g=np.random.default_rng(seed) if seed is not None else rng
    a=blur(g.standard_normal((N,N)),s,sy); return (a-a.mean())/a.std()
def uniform(a):
    r=np.empty(a.size,np.float32); r[np.argsort(a,axis=None)]=np.linspace(0,1,a.size); return r.reshape(a.shape)
def slopes(h,m):  # h in metres over m metres: the normal
    d=m/N
    gx=(np.roll(h,-1,1)-np.roll(h,1,1))/(2*d); gy=(np.roll(h,1,0)-np.roll(h,-1,0))/(2*d)
    q=np.sqrt(1+gx*gx+gy*gy); return np.stack([-gx/q,-gy/q],-1)
META={}
def pack(name,m,col,nrm,mv=None):
    """col: linear light; nrm: x, y"""
    col=np.clip(col,0.0004,1); g=np.sqrt(col).reshape(-1,3)
    mean=g.mean(0); q=g-mean; C=q.T@q/len(q); w,V=np.linalg.eigh(C); a=V[:,2]; b=V[:,1]
    if a.sum()<0: a=-a
    pa,pb=q@a,q@b
    ra=max(np.abs(np.percentile(pa,[0.05,99.95]))); rb=max(np.abs(np.percentile(pb,[0.05,99.95])).max(),1e-3)
    A=np.clip(pa/ra*0.5+0.5,0,1).reshape(N,N); B=np.clip(pb/rb*0.5+0.5,0,1).reshape(N,N)
    n=np.clip(nrm*0.5+0.5,0,1)
    out=np.empty((2*N,2*N),np.float32); out[:N,:N]=A; out[:N,N:]=B; out[N:,:N]=n[...,0]; out[N:,N:]=n[...,1]
    Image.fromarray((out*255+0.5).astype(np.uint8)).save(f'{O}{name}.png')
    META[name]={'m':[m,mv or m],'mean':[round(float(x),4) for x in mean],'a':[round(float(x*ra),4) for x in a],'b':[round(float(x*rb),4) for x in b]}
    print(name,'mean albedo',np.round(col.reshape(-1,3).mean(0),3),'sat',round(float(1-col.reshape(-1,3).mean(0).min()/col.reshape(-1,3).mean(0).max()),2),'nstd',round(float(nrm.std()),3))
def scan(name,src,m,mean=None,flat=0.7,relief=1.0,ao=1.0,sat=1.0,contrast=1.0,sig=0.12,folder=S,tail=('_Diffuse.jpg','_nor_gl.jpg','_AO.jpg'),keep=False,mv=None):
    c=lin(load(f'{folder}{src}{tail[0]}'))
    n=load(f'{folder}{src}{tail[1]}')[...,:2]*2-1
    f=f'{folder}{src}{tail[2]}' if tail[2] else ''
    if f and os.path.exists(f): c=c*(load(f,'L')**ao)[...,None]
    # what is large is not repeated: the photo's own light and dark taken out
    l=(c@LUM); L=np.exp(blur(np.log(l+0.003),sig*N)); L/=L.mean()
    c=c/(L**flat)[...,None]
    l=(c@LUM)[...,None]; c=l+(c-l)*sat
    k=c.reshape(-1,3).mean(0); c=np.maximum(c,0)
    if contrast!=1: c=k*np.power(np.maximum(c/k,1e-3),contrast)
    c=c*(k.mean()/c.mean())
    if mean is not None:
        mean=np.array(mean); c=c*(mean/c.reshape(-1,3).mean(0)) if not keep else c*(mean@LUM)/(c@LUM).mean()
    n=n-n.reshape(-1,2).mean(0); n=n*relief; q=np.sqrt((n*n).sum(-1,keepdims=True)); n=np.where(q>0.95,n*0.95/np.maximum(q,1e-6),n)
    pack(name,m,c.astype(np.float32),n.astype(np.float32),mv)
    return c,n
only=sys.argv[1:]
def do(name,f):
    if not only or name in only: f()
# ---- walls (tinted ones have a mean of 0.5: the house gives its colour)
do('crepi',lambda:scan('crepi','plastered_wall',2.0,[.5,.5,.5],flat=1,relief=1.15,sat=0.4,contrast=1.2))
do('tyrol',lambda:scan('tyrol','white_stucco_02',1.2,[.5,.5,.5],flat=1,relief=0.95,sat=0.3,contrast=0.75,ao=0.7))
do('lisse',lambda:scan('lisse','plastered_wall_04',3.2,[.5,.5,.5],flat=0.6,relief=2.2,sat=0.5,contrast=1.3))
do('ancien',lambda:scan('ancien','concrete_wall_003',3.0,[.5,.44,.35],flat=0.88,relief=1.25,sat=0.6,contrast=0.42,sig=0.05))
do('pierre',lambda:scan('pierre','plaster_stone_wall_02',2.1,[.36,.32,.26],flat=0.6,relief=1.2,keep=True,sat=0.95))
do('moellon',lambda:scan('moellon','castle_wall_slates',2.5,[.27,.26,.23],flat=0.6,keep=True,sat=0.8))
do('calcaire',lambda:scan('calcaire','stone_wall',2.0,[.36,.33,.28],flat=0.7,keep=True,sat=0.85))
do('brique',lambda:scan('brique','brick_wall_09',2.0,[.27,.16,.12],flat=0.75,relief=1.6,contrast=1.15))
do('beton',lambda:scan('beton','concrete_wall_008',2.7,[.36,.355,.34],flat=0.6,relief=2.4,contrast=1.4))
do('planchesh',lambda:scan('planchesh','weathered_brown_planks',1.8,[.5,.5,.5],flat=0.7,relief=1.8,contrast=1.0,sat=0.7))
do('planchesv',lambda:scan('planchesv','old_planks_02',2.0,[.5,.5,.5],flat=0.7,relief=1.0,contrast=1.0,sat=0.8))
do('tole',lambda:scan('tole','box_profile_metal_sheet',2.0,[.5,.5,.5],flat=0.8,sat=0.15,contrast=0.7))
do('pise',lambda:scan('pise','sandstone_blocks_04',3.0,[.41,.325,.225],flat=0.7,relief=1.5,sat=0.7))
do('gravier',lambda:scan('gravier','gravel_floor_02',2.0,[.33,.32,.30],flat=0.9,tail=('_col.jpg','_nrm.jpg',None),sat=0.6))
# ---- roofs
do('canal',lambda:scan('canal','clay_roof_tiles_02',2.5,[.30,.17,.115],flat=0.6,relief=0.9,sat=0.62,contrast=0.8,ao=0.7))
do('losange',lambda:scan('losange','clay_roof_tiles_03',2.6,[.27,.13,.085],flat=0.6,relief=1.6,sat=0.8,contrast=1.1))
do('romane',lambda:scan('romane','roof_09',3.0,[.255,.165,.12],flat=0.7,relief=0.95,sat=0.95,ao=0.7,sig=0.08))
do('ardoise',lambda:scan('ardoise','grey_roof_tiles_02',1.5,[.13,.135,.145],flat=0.8,relief=1.4,sat=0.7,contrast=1.2))
# (half of the scan, twice as fine: see piece.py)
do('plate',lambda:scan('plate','grey_roof_01_piece',3.9375,[.13,.125,.12],flat=0.7,relief=1.15,sat=0.6,sig=0.2,tail=('_Diffuse.png','_nor_gl.png','_AO.png'),mv=4.1602))
Y,X=np.mgrid[0:N,0:N].astype(np.float32)/N  # (row 0 at the top)
def taille():
    # five courses of cut stone: the scan gives the face of the stones, each one
    # has its own tone, the joints are hollow and dark (their places, out of 600)
    m=1.9; r=np.random.default_rng(12)
    c=lin(load(S+'sandstone_blocks_08_Diffuse.jpg')); n=(load(S+'sandstone_blocks_08_nor_gl.jpg')[...,:2]*2-1)*2.2
    l=(c@LUM); L=np.exp(blur(np.log(l+0.003),0.10*N)); c=c/(L/L.mean())[...,None]**0.8; k=c.reshape(-1,3).mean(0); c=k*np.power(np.maximum(c/k,1e-3),1.5)
    c=c/c.reshape(-1,3).mean(0)*np.array([.47,.425,.35])
    yy,xx=np.mgrid[0:N,0:N].astype(np.float32); xx=(xx+0.5)*600/N+noise(26,seed=61)*0.5+noise(5,seed=62)*0.28; yy=(yy+0.5)*600/N+noise(26,seed=63)*0.5+noise(5,seed=64)*0.28
    e=np.zeros((N,N),np.float32); t=np.ones((N,N,3),np.float32)
    for j,js in enumerate(((117,295,473),(27,204,381),(104,161,340,520),(68,209,281,434),(3,175,354))):
        fy0=(yy-j*120+300)%600-300; fy1=(j*120+120-yy+300)%600-300
        for i,x0 in enumerate(js):
            w=(js[(i+1)%len(js)]-x0)%600; a=(xx-x0)%600; ins=(fy0>=0)&(fy1>0)&(a<w)
            d=np.minimum(np.minimum(a,w-a),np.minimum(fy0,fy1)); e[ins]=d[ins]
            v=r.uniform(0.85,1.13); q=r.uniform(-0.035,0.035); t[ins]=np.array([v*(1+q),v,v*(1-q*1.4)])
    e=e*m/600 # metres
    stain=np.clip(1+0.055*noise(34,seed=65)+0.04*noise(9,seed=66),0.7,1.3)
    # (the edges of the scan are not quite where the courses are)
    w=np.clip((e-0.005)/0.016,0,1)[...,None]; c=c*w+np.array([.47,.425,.35])*(1-w); n=n*w
    c=c*t*stain[...,None]*(1-0.2*np.exp(-e/0.016))[...,None]
    j=np.clip((0.0058-e)/0.0034,0,1)[...,None]; c=c*(1-j)+np.array([.15,.135,.11])*j
    n=n+slopes(blur(0.0075*np.clip(e/0.011,0,1)**0.6,1.0),m); q=np.sqrt((n*n).sum(-1,keepdims=True)); n=np.where(q>0.92,n*0.92/np.maximum(q,1e-6),n)
    pack('taille',m,c,n)
do('taille',taille)
def lauze():
    m=3.0; H=np.zeros((N,N),np.float32); T=np.zeros((N,N),np.float32); U=np.zeros((N,N),np.float32); V=np.zeros((N,N),np.float32); R=np.zeros((N,N),np.float32)
    rows=11; r=np.random.default_rng(3)
    wob=noise(14,seed=1)*0.0045+noise(4,seed=2)*0.0015
    ys=np.cumsum(r.uniform(0.8,1.2,rows)); ys=ys/ys[-1]
    y0=0.0
    for j in range(rows):
        w=[]; 
        while sum(w)<1: w.append(r.uniform(0.09,0.24))
        w=np.array(w)/sum(w); x=r.random()
        yy=(Y+wob+0.5*0)%1.0
        inrow=((yy-y0)%1.0)<(ys[j]-y0)
        fv=((yy-y0)%1.0)/(ys[j]-y0) # 0 at the top of the row, 1 at its foot
        for k in w:
            a=((X+wob.T*1.4-x)%1.0); ins=inrow&(a<k); 
            fu=a/k
            e=np.minimum(np.minimum(fu,1-fu)*k,(1-fv)*(ys[j]-y0)*1.0)*m # distance to its edges, m
            th=r.uniform(0.022,0.05); tilt=r.uniform(-0.02,0.02)
            h=0.02+0.045*fv+th*np.clip(e/0.012,0,1)**0.6+tilt*(fu-0.5)
            H[ins]=h[ins]; T[ins]=r.uniform(0.72,1.25); R[ins]=r.random(); U[ins]=(X+r.random())[ins]; V[ins]=(Y+r.random())[ins]
            x=(x+k)%1.0
        y0=ys[j]
    c=lin(load(S+'slate_floor_02_Diffuse.jpg')); iu=(np.floor(U*N).astype(int)%N); iv=(np.floor(V*N).astype(int)%N)
    c=c[iv,iu]; l=(c@LUM)[...,None]; c=l+(c-l)*0.6; c=c/c.reshape(-1,3).mean(0)*np.array([.20,.195,.18])*T[...,None]
    H=H+noise(2,seed=9)*0.0012+noise(6,seed=8)*0.0016
    lich=np.clip((noise(10,seed=4)*0.6+noise(3,seed=5)*0.6-0.9)*2.2,0,1)[...,None]
    c=c*(1-lich*0.55)+np.array([.34,.32,.2])*lich*0.55
    cav=np.clip(1+(H-blur(H,7))*26,0.25,1.15)[...,None]; c=c*cav
    pack('lauze',m,c,slopes(blur(H,0.8),m))
do('lauze',lauze)
def zinc():
    m=2.2; u=(X*4)%1.0; d=np.abs(u-0.5)*0.55 # metres from the middle of a sheet
    e=0.275-d # to the seam
    H=0.024*np.clip(1-e/0.011,0,1)**0.35+0.0012*noise(60,90,seed=3)*np.clip(e/0.05,0,1)
    lap=np.abs(((Y+np.floor(X*4)*0.37)%1.0)-0.5)*m; H=H+0.004*(((Y+np.floor(X*4)*0.37)%1.0)>0.5)*np.clip(e/0.02,0,1)
    t=1+0.05*noise(5,120,seed=6)+0.05*noise(40,seed=7)+0.03*noise(1.5,20,seed=11)
    c=np.array([.34,.36,.385])*np.clip(t,0.5,1.4)[...,None]
    c=c*np.clip(0.55+e/0.02,0.55,1)[...,None]*np.clip(0.7+lap/0.01,0.7,1)[...,None]
    pack('zinc',m,c,slopes(blur(H,0.9),m))
do('zinc',zinc)
def colombage():
    # one bay wide, one floor high: posts on both sides of the window, a rail
    # under it, braces, the beams of the floor
    mu,mv=3.2,3.0; x=X*mu; y=(1-Y)*mv; B=np.zeros((N,N),np.float32)-1; G=np.zeros((N,N),np.float32); tone=np.ones((N,N),np.float32)
    wob=noise(40,seed=21)*0.006+noise(9,seed=22)*0.002
    def beam(x0,y0,x1,y1,w,k):
        for ox in(-mu,0,mu):
            for oy in(-mv,0,mv):
                a=np.array([x0+ox,y0+oy]); b=np.array([x1+ox,y1+oy]); L=np.hypot(*(b-a)); t=(b-a)/L
                s=(x-a[0])*t[0]+(y-a[1])*t[1]; d=-(x-a[0])*t[1]+(y-a[1])*t[0]+wob
                ins=(s>=0)&(s<=L)&(np.abs(d)<w/2); e=np.minimum(w/2-np.abs(d),np.minimum(s,L-s)+0.02)
                B[ins]=e[ins]; ang=abs(t[0])>0.7
                G[ins]=k*0.137; tone[ins]=0.85+0.3*((k*0.618)%1)
                SU[ins]=(d+k*0.31)[ins]; SV[ins]=(s*0.5+k*0.77)[ins]
    SU=np.zeros((N,N),np.float32); SV=np.zeros((N,N),np.float32)
    k=1
    # (each end of a brace is hidden by a post or a beam: none stops in the plaster)
    for a in ((0.609,0.05,0.0,1.6),(2.591,0.05,3.2,1.6)): beam(*a,0.15,k); k+=1
    for a in ((0.87,0.92,0.1,2.8),(2.33,0.92,3.1,2.8)): beam(*a,0.14,k); k+=1
    beam(0,0.84,3.2,0.84,0.15,k); k+=1
    for q in (0.0,0.85,2.35): beam(q,0,q,3.0,0.18,k); k+=1
    beam(1.6,0.1,1.6,0.84,0.14,k); k+=1
    beam(0,0.02,3.2,0.02,0.22,k); k+=1
    beam(0,2.74,3.2,2.74,0.15,k); k+=1
    wood=lin(load(S+'rough_wood_Diffuse.jpg')); iu=np.floor(SU*N/1.0).astype(int)%N; iv=np.floor(SV*N/1.0).astype(int)%N
    w=wood[iv,iu]; l=(w@LUM); w=np.array([.13,.085,.055])*(l/l[B>=0].mean())[...,None]*tone[...,None]
    pl=lin(load(S+'white_stucco_02_Diffuse.jpg')); pl=pl/pl.reshape(-1,3).mean(0); pn=load(S+'white_stucco_02_nor_gl.jpg')[...,:2]*2-1
    ins=B>=0
    c=np.where(ins[...,None],w,np.array([.5,.46,.38])*pl)
    H=np.where(ins,0.012*np.clip(B/0.012,0,1)**0.5+(l/l[ins].mean()-1)*0.0022,0)
    near=blur(ins.astype(np.float32),5); c=np.where(ins[...,None],c,c*(1-0.5*np.clip(near*1.6,0,1))[...,None])
    n=slopes(blur(H,0.8),3.1); n=np.where(ins[...,None],n,n+pn*0.6)
    pack('colombage',mu,c,np.clip(n,-0.9,0.9),mv)
do('colombage',colombage)
def usure():
    # 8 m: light and dark patches, what the rain leaves, patches that come off, moss
    m=8.0; r=np.random.default_rng(8)
    tone=np.clip(0.5+0.13*noise(70,seed=31)+0.09*noise(24,seed=32)+0.05*noise(7,seed=33),0,1)
    st=np.zeros((N,N),np.float32); yy=np.arange(N)
    for k in range(900):
        x=r.integers(N); y0=r.integers(N); L=int(r.uniform(0.25,2.6)/m*N*(1 if k%4 else 1.7)); w=r.uniform(0.7,5.0); a=r.uniform(0.15,0.8)*(0.5 if w>3.5 else 1)
        xs=np.arange(int(-3*w)-1,int(3*w)+2); prof=np.exp(-(xs/w)**2)
        dr=np.cumsum(r.standard_normal(L))*0.10
        for i in range(L):
            f=(1-i/L)**0.8*min(1,i/3+0.2)*a
            cx=(x+xs+int(round(dr[i])))%N; row=(y0+i)%N
            st[row,cx]=np.maximum(st[row,cx],prof*f)
    st=np.clip(st*(0.75+0.25*noise(3,9,seed=34)),0,1)
    fl=uniform(noise(60,seed=41)*1.0+noise(22,seed=42)*0.75+noise(8,seed=43)*0.4+noise(3,seed=44)*0.2+noise(1.2,seed=45)*0.08)
    mo=uniform(noise(30,seed=51)+noise(9,seed=52)*0.8+noise(3,seed=53)*0.7+noise(1.2,seed=54)*0.5)
    out=np.empty((2*N,2*N),np.float32); out[:N,:N]=tone; out[:N,N:]=st; out[N:,:N]=fl; out[N:,N:]=mo
    Image.fromarray((np.clip(out,0,1)*255+0.5).astype(np.uint8)).save(f'{O}usure.png')
    META['usure']={'m':[m,m],'mean':[0,0,0],'a':[1,0,0],'b':[0,1,0]}
do('usure',usure)
f=O+'meta.json'; old=json.load(open(f)) if os.path.exists(f) else {}
old.update(META); json.dump(old,open(f,'w'),indent=0)
