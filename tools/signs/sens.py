# where each sign looks: the travel direction it applies to
import numpy as np,pickle,glob,sys,time
from multiprocessing import Pool
P=pickle.load(open('points.pkl','rb')); N=len(P)
px=np.rint(np.array([[p[0],p[1]] for p in P])*1e7).astype(np.int64)
K=lambda xy:(xy[...,0].astype(np.int64)<<32)+xy[...,1].astype(np.int64)
pk=K(px); o=np.argsort(pk,kind='stable'); spk=pk[o]
FILES=sorted(glob.glob('/dev/shm/osmr/*.npz'))
def hit(keys,sk):
    j=np.searchsorted(sk,keys); j[j==len(sk)]=0; return np.nonzero(sk[j]==keys)[0]
def walk(xy,a,b,i,d,lim):
    # along the line from vertex i, in direction d: bearing over about 15 m, and the vertices met before lim
    c=np.cos(xy[i,1]*1e-7*np.pi/180); s=0; k=i; met=[]; v=None
    while 0<=k+d-a and k+d<b:
        q=k+d; s+=np.hypot((xy[q,0]-xy[k,0])*c,xy[q,1]-xy[k,1])*0.0111195; k=q; met.append((K(xy[q].astype(np.int64)),s))
        if v is None and (s>=12): v=k
        if s>lim: break
    if v is None: v=k
    if v==i: return None,met
    return np.degrees(np.arctan2((xy[v,0]-xy[i,0])*c,xy[v,1]-xy[i,1]))%360,met
def one(f):
    z=np.load(f); xy,n=z['xy'],z['n']; cl=z['c']; e=np.cumsum(n); st=e-n; k=K(xy); h=hit(k,spk); out=[]
    seg=np.searchsorted(e,h,side='right')
    for v,g in zip(h,seg):
        a,b=st[g],e[g]; F,mf=walk(xy,a,b,v,1,60); B,mb=walk(xy,a,b,v,-1,60)
        out.append((int(k[v]),int(cl[g]),v==a,v==b-1,F,B,mf,mb))
    return out
def arms(a):
    f,want=a; z=np.load(f); xy,n=z['xy'],z['n']; e=np.cumsum(n); st=e-n; k=K(xy); h=hit(k,want); w=np.full(len(h),2); w[np.isin(h,st)]=1; w[np.isin(h,e-1)]=1; return k[h],w
if __name__=='__main__':
    t=time.time()
    with Pool(3) as p: H=[x for r in p.imap_unordered(one,FILES) for x in r]
    print('touches',len(H),round(time.time()-t),flush=True)
    want=np.unique(np.array([m for x in H for m,_ in x[6]+x[7]]+[x[0] for x in H],np.int64))
    with Pool(3) as p: A=p.map(arms,[(f,want) for f in FILES])
    n=np.zeros(len(want),int)
    for k,w in A: np.add.at(n,np.searchsorted(want,k),w)
    arm=lambda k:n[np.searchsorted(want,k)]
    by={}
    for x in H: by.setdefault(x[0],[]).append(x)
    out=[]; S={}
    def say(w): S[w]=S.get(w,0)+1
    COM={'N':0,'NE':45,'E':90,'SE':135,'S':180,'SW':225,'W':270,'NW':315}; ok=bad=0
    for i,p in enumerate(P):
        L=by.get(int(pk[i])); kind=p[2]; T=p[3]
        if T.get('traffic_signals') in('level_crossing','tram_priority','ramp_meter','emergency','blinker','blink_mode','tunnel'): say('autre feu'); continue
        if not L: say(kind+' hors route'); continue
        d=T.get('traffic_signals:direction') or T.get('direction') if kind!='stop' else T.get('direction')
        near=lambda m:next((s for k,s in m if arm(k)>=3),None)
        x=L[0]
        for y in L: # the line that has the vertex inside is the best witness
            if not y[2] and not y[3]: x=y; break
        F,B,mf,mb=x[4:]; F2=F if F is not None else (B+180)%360 if B is not None else None; B2=B if B is not None else (F+180)%360 if F is not None else None
        if F2 is None: say('sans direction'); continue
        if d in('forward','backward'):
            if len(L)>1 and all(y[2] or y[3] for y in L) and arm(x[0])>2: say(kind+' sens au carrefour'); out.append((p[0],p[1],kind,'any')); continue
            a=near(mf if d=='forward' else mb); b=near(mb if d=='forward' else mf)
            if a is not None or b is not None:
                if b is None or (a is not None and a<=b): ok+=1
                else: bad+=1
            out.append((p[0],p[1],kind,F2 if d=='forward' else B2)); say(kind+' sens donné'); continue
        if d in COM and kind=='stop': # (the side it faces: one rides the other way)
            r=(COM[d]+180)%360; out.append((p[0],p[1],kind,min((F2,B2),key=lambda v:abs((v-r+180)%360-180)))); say('stop boussole'); continue
        if arm(x[0])>=3: out.append((p[0],p[1],kind,'any')); say(kind+' au carrefour'); continue
        if d=='both': out.append((p[0],p[1],kind,'both')); say(kind+' deux sens'); continue
        a,b=near(mf),near(mb)
        if a is None and b is None or (a is not None and b is not None and abs(a-b)<4): out.append((p[0],p[1],kind,'both')); say(kind+' milieu')
        else: out.append((p[0],p[1],kind,F2 if b is None or (a is not None and a<b) else B2)); say(kind+' vers le carrefour')
    pickle.dump(out,open('signes.pkl','wb')); print(len(out),S,'sens contrôlé: vers le carrefour',ok,'contraire',bad,round(time.time()-t))
