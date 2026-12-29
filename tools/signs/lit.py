import io,requests,pyarrow.parquet as pq,pyarrow.compute as pc,sys,re,threading
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
L=threading.local()
def s():
    if not hasattr(L,'s'): L.s=requests.Session()
    return L.s
class R(io.RawIOBase):
    def __init__(o,k,n): o.k,o.n,o.p=k,n,0
    def seekable(o): return True
    def readable(o): return True
    def seek(o,a,w=0): o.p=a if w==0 else o.p+a if w==1 else o.n+a; return o.p
    def tell(o): return o.p
    def read(o,n=-1):
        if n<0: n=o.n-o.p
        if n==0 or o.p>=o.n: return b''
        for t in range(5):
            try:
                r=s().get(B+o.k,headers={'Range':f'bytes={o.p}-{min(o.n,o.p+n)-1}'},timeout=60); r.raise_for_status(); break
            except Exception as e:
                if t==4: raise
        o.p+=len(r.content); return r.content
    def readinto(o,b): d=o.read(len(b)); b[:len(d)]=d; return len(d)
def liste(prefix):
    t=requests.get(B+'?list-type=2&prefix='+prefix,timeout=40).text
    return [(a,int(b)) for a,b in re.findall(r'<Key>([^<]*)</Key>.*?<Size>(\d+)</Size>',t)]
