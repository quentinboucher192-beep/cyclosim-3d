# fetch.py <sources dir>: every source of the trees, all CC0.
# Poly Haven files are checked against the md5 of its API, ambientCG archives
# are unpacked without running or trusting anything in them (images only).
import sys, os, json, hashlib, io, time, zipfile, urllib.request

ROOT = os.path.abspath(sys.argv[1])
UA = {'User-Agent': 'asset-fetch/1.0'}

# Poly Haven models: (name, resolution): twigs of the conifers, and what grows
# at the foot of a tree
PH_MODELS = [('fir_tree_01', '1k'), ('pine_sapling_medium', '1k'), ('grass_medium_02', '1k'), ('fern_02', '1k')]
# Poly Haven textures: (name, resolution)
PH_TEXTURES = [('pine_bark', '1k')]
# ambientCG: photographed leaves and barks
ACG = [('LeafSet016', '1K-JPG'), ('LeafSet001', '1K-JPG'), ('LeafSet014', '1K-JPG'), ('LeafSet002', '1K-JPG'),
       ('Bark001', '1K-JPG'), ('Bark006', '1K-JPG'), ('Bark014', '1K-JPG')]


def get(url):
    err = None
    for t in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600).read()
        except Exception as e:  # a dropped connection: try again
            err = e
            time.sleep(2 * (t + 1))
    raise err


def save(path, url, md5):
    if os.path.exists(path) and hashlib.md5(open(path, 'rb').read()).hexdigest() == md5:
        return
    b = get(url)
    if hashlib.md5(b).hexdigest() != md5:
        raise SystemExit('wrong checksum: ' + url)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'wb').write(b)
    print('ok', path, len(b), flush=True)


for name, res in PH_MODELS:
    d = json.loads(get(f'https://api.polyhaven.com/files/{name}'))['blend'][res]['blend']
    base = os.path.join(ROOT, 'ph', name)
    save(os.path.join(base, os.path.basename(d['url'])), d['url'], d['md5'])
    for rel, f in d['include'].items():
        rel = os.path.normpath(rel)
        assert not rel.startswith('..') and not os.path.isabs(rel)
        save(os.path.join(base, rel), f['url'], f['md5'])

for name, res in PH_TEXTURES:
    d = json.loads(get(f'https://api.polyhaven.com/files/{name}'))
    for m in ('Diffuse', 'nor_gl'):
        f = d[m][res]['jpg']
        save(os.path.join(ROOT, 'bark', f'{name}_{m}_{res}.jpg'), f['url'], f['md5'])

for name, res in ACG:
    out = os.path.join(ROOT, 'acg', name)
    if os.path.isdir(out) and any(f.endswith('_Color.jpg') for f in os.listdir(out)):
        continue
    z = zipfile.ZipFile(io.BytesIO(get(f'https://ambientcg.com/get?file={name}_{res}.zip')))
    os.makedirs(out, exist_ok=True)
    for i in z.infolist():
        b = os.path.basename(i.filename)
        if b.endswith('.jpg'):
            open(os.path.join(out, b), 'wb').write(z.read(i))
    print('ok', name, flush=True)
print('sources ready in', ROOT)
