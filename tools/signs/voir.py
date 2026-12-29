from lit import *; from concurrent.futures import ThreadPoolExecutor
F=liste('release/2026-12-16.0/theme=base/type=infrastructure/')
def one(a):
    f=pq.ParquetFile(R(*a)); m=f.metadata; g=[]
    names=[m.row_group(0).column(j).path_in_schema for j in range(m.num_columns)]
    ix={n:names.index(n) for n in ('bbox.xmin','bbox.xmax','bbox.ymin','bbox.ymax')}
    for i in range(m.num_row_groups):
        r=m.row_group(i); st={n:r.column(j).statistics for n,j in ix.items()}
        if st['bbox.xmin'].min<9.7 and st['bbox.xmax'].max>-5.3 and st['bbox.ymin'].min<51.2 and st['bbox.ymax'].max>41.2: g.append((i,r.num_rows,r.total_byte_size))
    return a,m.num_row_groups,g,names
with ThreadPoolExecutor(8) as p: O=list(p.map(one,F))
print(len(F),sum(o[1] for o in O),sum(len(o[2]) for o in O),sum(x[1] for o in O for x in o[2])); print(O[0][3])
import json; json.dump([(o[0],[x[0] for x in o[2]]) for o in O],open('groupes.json','w'))
