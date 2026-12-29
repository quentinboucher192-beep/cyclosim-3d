# signes.pkl -> signs.bin.br (read by src/main/signs.js)
import pickle,struct,brotli,sys,collections
S=pickle.load(open('signes.pkl','rb')); C=collections.defaultdict(set)
for lon,lat,kind,b in S:
    X=(lon+180)*10; Y=(lat+90)*10; x,y=int(X),int(Y)
    w=120 if b=='any' else 121 if b=='both' else round(b/3)%120
    C[y*4096+x].add((min(65535,round((X-x)*65535)),min(65535,round((Y-y)*65535)),w|(128 if kind=='traffic_signals' else 0)))
K=sorted(C); out=bytearray(b'FST1'+struct.pack('<I',len(K)))
for k in K: out+=struct.pack('<II',k,len(C[k]))
for k in K:
    for p in sorted(C[k]): out+=struct.pack('<HHB',*p)
z=brotli.compress(bytes(out),quality=11,lgwin=24); open(sys.argv[1],'wb').write(z); print(len(K),'carrés',sum(map(len,C.values())),'signes',len(out),'->',len(z))
