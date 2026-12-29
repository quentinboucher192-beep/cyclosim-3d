import sys,json,os,time,numpy as np
from lit import *; from multiprocessing import Pool
import pyarrow as pa
P='release/2026-12-16.0/theme=transportation/type=segment/'; D='/dev/shm/osmr/'
NO=pa.array(['footway','steps','path','pedestrian','bridleway','motorway'])
CL={k:i+1 for i,k in enumerate(['trunk','primary','secondary','tertiary','residential','living_street','unclassified','service','track','cycleway'])}
def foot(a):
    f=pq.ParquetFile(R(*a)); m=f.metadata; names=[m.row_group(0).column(j).path_in_schema for j in range(m.num_columns)]
    ix=[names.index(n) for n in ('bbox.xmin','bbox.xmax','bbox.ymin','bbox.ymax')]; g=[]
    for i in range(m.num_row_groups):
        a0,a1,b0,b1=[m.row_group(i).column(j).statistics for j in ix]
        if a0.min<9.7 and a1.max>-5.3 and b0.min<51.2 and b1.max>41.2: g.append((i,m.row_group(i).num_rows))
    return a,g
def one(w):
    (k,n),i,no=w; out=f'{D}{no}.npz'
    if os.path.exists(out): return 0
    f=pq.ParquetFile(R(k,n)); t=f.read_row_group(i,columns=['subtype','class','geometry','connectors','bbox'])
    b=t['bbox'].combine_chunks(); q=lambda c:pc.struct_field(b,c)
    m=pc.and_(pc.equal(t['subtype'],'road'),pc.invert(pc.is_in(pc.fill_null(t['class'],'unknown'),value_set=NO)))
    m=pc.and_(m,pc.and_(pc.and_(pc.less(q('xmin'),9.7),pc.greater(q('xmax'),-5.3)),pc.and_(pc.less(q('ymin'),51.2),pc.greater(q('ymax'),41.2))))
    t=t.filter(m)
    if not t.num_rows: return 0
    g=t['geometry'].combine_chunks()
    if isinstance(g,pa.ChunkedArray): g=pa.concat_arrays(g.chunks)
    if not pa.types.is_binary(g.type): g=g.cast(pa.binary())
    bu=g.buffers(); off=np.frombuffer(bu[1],np.int32)[g.offset:g.offset+len(g)+1]; raw=np.frombuffer(bu[2],np.uint8)
    L=np.diff(off); keep=np.ones(off[-1]-off[0],bool); h=(off[:-1]-off[0])[:,None]+np.arange(9); keep[h.ravel()]=False
    assert (raw[off[:-1]]==1).all() and ((L-9)%16==0).all()
    xy=np.frombuffer(raw[off[0]:off[-1]][keep].tobytes(),'<f8').reshape(-1,2); xy=np.rint(xy*1e7).astype(np.int32)
    np.savez(out,xy=xy,n=((L-9)//16).astype(np.int32),c=np.array([CL.get(x,0) for x in t['class'].to_pylist()],np.uint8))
    return len(L)
if __name__=='__main__':
    os.makedirs(D,exist_ok=True); from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(12) as p: O=list(p.map(foot,liste(P)))
    W=[(a,i) for a,g in O for i,_ in g]; print(len(W),sum(r for a,g in O for _,r in g),flush=True); W=[(a,i,no) for no,(a,i) in enumerate(W)]
    t=time.time(); s=0
    with Pool(3) as p:
        for j,c in enumerate(p.imap_unordered(one,W)):
            s+=c
            if j%50==0: print(j,s,round(time.time()-t),flush=True)
    print('FIN',s,round(time.time()-t))
