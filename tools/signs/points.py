from lit import *; import json,collections,struct,pickle; from concurrent.futures import ThreadPoolExecutor
G=json.load(open('groupes.json')); W=[(a,i) for a,g in G for i in g]
def one(w):
    (k,n),i=w; f=pq.ParquetFile(R(k,n)); t=f.read_row_group(i,columns=['class','source_tags','bbox','geometry'])
    t=t.filter(pc.is_in(t['class'],value_set=__import__('pyarrow').array(['traffic_signals','stop'])))
    o=[]
    for c,s,b,g in zip(t['class'].to_pylist(),t['source_tags'].to_pylist(),t['bbox'].to_pylist(),t['geometry'].to_pylist()):
        if len(g)!=21: continue
        x,y=struct.unpack('<dd' if g[0]==1 else '>dd',g[5:21])
        if -5.3<x<9.7 and 41.2<y<51.2: o.append((x,y,c,dict(s or [])))
    return o
with ThreadPoolExecutor(14) as p: O=[x for r in p.map(one,W) for x in r]
pickle.dump(O,open('points.pkl','wb')); print(len(O),collections.Counter(x[2] for x in O))
K=collections.Counter()
for x in O:
    for k,v in x[3].items():
        if k in('direction','traffic_signals:direction','stop','traffic_signals','crossing','highway'): K[(x[2],k,v)]+=1
print(K.most_common(40))
