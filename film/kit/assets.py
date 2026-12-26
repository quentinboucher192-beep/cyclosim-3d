"""Fetches the CC0 assets of Poly Haven that the scene uses.  assets.py <dir> [res of the sky]"""
import json, os, sys, urllib.request, hashlib, time
from concurrent.futures import ThreadPoolExecutor
OUT = sys.argv[1]; SKY = sys.argv[2] if len(sys.argv) > 2 else '8k'
MODELS = {'fir_sapling_medium': '1k', 'fir_sapling': '1k', 'grass_medium_01': '1k', 'grass_medium_02': '1k', 'grass_bermuda_01': '1k', 'boulder_01': '1k',
          'rock_moss_set_01': '1k', 'namaqualand_boulder_04': '1k', 'dandelion_01': '1k', 'weed_plant_02': '1k', 'shrub_04': '1k', 'namaqualand_rocks_01': '1k'}
TEXTURES = {'asphalt_02': '4k', 'aerial_grass_rock': '2k', 'leafy_grass': '2k', 'gravel_floor_02': '2k', 'stacked_stone_wall': '2k', 'rocky_terrain_02': '2k', 'forrest_ground_01': '2k'}
UA = {'User-Agent': 'Mozilla/5.0'}
def get(u):
    for k in range(5):
        try: return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=120).read()
        except Exception as e:
            if k == 4: raise
            time.sleep(2 ** k)
def info(a):
    f = f'{OUT}/.info/{a}.json'
    if not os.path.exists(f):
        os.makedirs(os.path.dirname(f), exist_ok=True); open(f, 'wb').write(get('https://api.polyhaven.com/files/' + a))
    return json.load(open(f))
jobs = []
def want(path, v): jobs.append((f'{OUT}/{path}', v))
for m, r in MODELS.items():
    b = info(m)['blend'][r]['blend']; want(f'{m}/{m}.blend', b)
    for k, v in b['include'].items(): want(f'{m}/{k}', v)
for t, r in TEXTURES.items():
    j = info(t)
    for k, n in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Rough', 'rough'), ('Displacement', 'disp')):
        if k in j: want(f'tex/{t}_{n}.jpg', j[k][r]['jpg'])
want(f'sky_{SKY}.hdr', info('alps_field')['hdri'][SKY]['hdr'])
def one(j):
    p, v = j
    if os.path.exists(p) and os.path.getsize(p) == v['size']: return 0
    os.makedirs(os.path.dirname(p), exist_ok=True); d = get(v['url'])
    if hashlib.md5(d).hexdigest() != v['md5']: raise RuntimeError('md5 ' + p)
    open(p, 'wb').write(d); return len(d)
with ThreadPoolExecutor(8) as ex: print('assets', len(jobs), 'files', round(sum(ex.map(one, jobs)) / 1e6), 'MB fetched')
