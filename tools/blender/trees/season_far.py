# season_far.py <work dir> <assets dir>   (after season.py)
# The pictures of the distant trees in the three other seasons, for the places
# they have in far_col.webp (see season.py). Spring and autumn: the picture of
# the summer, with other leaves. Winter: taken again from the detailed meshes
# of trees.glb without their leaves, exactly where the picture of the summer is.
import sys, os, json, struct
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import season as SE
import impostor as IM
import raster
from raster import Tree
from atlas import spread
import strokes

WORK, OUT = sys.argv[1], sys.argv[2]
SS, PAD = 4, IM.PAD
OPEN = 0.5  # (how much of what the leaves hid from the sun and from the sky comes back: season.js)


def glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    js, buf = json.loads(b[20:20 + n]), b[28 + n:]
    TYPE = {5126: np.float32, 5120: np.int8, 5121: np.uint8, 5123: np.uint16, 5125: np.uint32}
    WIDE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

    def read(i):
        a = js['accessors'][i]
        v, t, c = js['bufferViews'][a['bufferView']], TYPE[a['componentType']], WIDE[a['type']]
        size = c * np.dtype(t).itemsize
        raw = np.frombuffer(buf, np.uint8, v['byteLength'], v['byteOffset']).reshape(a['count'], v.get('byteStride') or size)[:, :size]
        x = np.ascontiguousarray(raw).view(t).reshape(a['count'], c)
        return x / {np.int8: 127, np.uint8: 255, np.uint16: 65535}[t] if a.get('normalized') else x
    out = {}
    for m in js['meshes']:
        if m['name'][-2:] in ('_0', '_1'):
            p = m['primitives'][0]
            at = {k: read(i) for k, i in p['attributes'].items()}
            out[m['name']] = dict(P=at['POSITION'], N=at['NORMAL'], U=at['TEXCOORD_0'], T=at['_TREE'], S=at['_SUN'], I=read(p['indices']).ravel())
    return out


MESH = glb(os.path.join(OUT, 'trees.glb'))


def facing(name, lod):
    t = Tree(WORK, mesh=MESH[f"{name.rstrip('2')}_{lod}"])
    if name.endswith('2'):
        for k in ('P', 'N', 'tri_n'):
            a = getattr(t, k)
            setattr(t, k, np.stack([-a[:, 2], a[:, 1], a[:, 0]], 1))
        t.S = t.S[:, [3, 0, 1, 2]]
    return t


def window(t, w, h):
    zb, tri, *_ = t.draw(IM.R, IM.U, IM.B, (-10, -0.35, 10, 24), 1000, 1218)
    ys, xs = np.nonzero(tri >= 0)
    xa, xb, top = xs.min() / 50 - 10, (xs.max() + 1) / 50 - 10, 24 - ys.min() / 50.0205
    wide, tall = xb - xa + 0.08, top + 0.41
    wide, tall = max(wide, tall * w / h), max(tall, wide * h / w)
    return ((xa + xb - wide) / 2, -0.35, (xa + xb + wide) / 2, tall - 0.35)


def bare(name, kind, cards):
    """colour, coverage and share of the sun of a tree without its leaves."""
    cx, cy, w, h = IM.CELLS[name]
    iw, ih = w - 2 * PAD, h - 2 * PAD
    t, t1 = facing(name, 0), facing(name, 1)
    win = window(t, iw, ih)
    for x in (t, t1):
        x.cards = {**x.cards, **cards}
        x.T, x.S = x.T.copy(), 1 - (1 - x.S) * OPEN
        x.T[:, 0] = 1 - (1 - x.T[:, 0]) * OPEN
    s = t.shade(*t.draw(IM.R, IM.U, IM.B, win, iw * SS, ih * SS))
    m = s['mask']
    down = lambda x: x.reshape(ih, SS, iw, SS, *x.shape[2:]).mean((1, 3))

    def layer(v):
        full = np.zeros((ih * SS, iw * SS) + v.shape[1:], np.float32)
        full[m] = v
        return down(full)
    a = down(m.astype(np.float32))
    k = 1 / np.maximum(a, 1e-3)[..., None]
    if kind == 'larch':
        # (its trunk: grey brown, as its twigs)
        q = ~s['card']
        s['rgb'][q] = np.array([0.135, 0.105, 0.080]) * (s['rgb'][q].mean(1, keepdims=True) / max(s['rgb'][q].mean(), 1e-4)) ** 0.6
    c, seen, sky = layer(s['rgb']) * k, layer(s['sun']) * k, layer(s['ao'][:, None])[..., 0] * k[..., 0]
    n = layer(s['N']) * k
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-4)
    want, have = (t1.draw(IM.R, IM.U, IM.B, win, 900, round(900 * ih / iw))[1] >= 0).mean(), a.mean()
    g = 1.0
    for _ in range(30):
        g *= 1 + 1.2 * ((a ** g).mean() / want - 1)
    g = float(np.clip(g, 0.6, 1.25))
    aa = np.where(a > 0.02, a ** g, a)
    print(f'  {name} ({kind}): covers {have:.3f}, the light mesh {want:.3f}: alpha ^ {g:.2f}')
    _, gs = IM.fit_light(name, IM.picture_light(aa, c, n, seen, sky), t1, win)
    return spread(c, aa), aa, spread(np.clip(seen * gs / 1.5, 0, 1), aa)


LEFT = 1024  # (where the broadleaved trees begin in the atlas)


def main():
    far = np.asarray(Image.open(os.path.join(OUT, 'far_col.webp')).convert('RGBA')).astype(np.float32) / 255
    col, alp = SE.line(far[..., :3]).astype(np.float32), far[..., 3]
    sun = np.asarray(Image.open(os.path.join(OUT, 'far_sun.webp')).convert('RGBA')).astype(np.float32) / 255
    cell = lambda n: IM.CELLS[n]
    # the larch (the second place of the spruce) lies in the two of the box
    BOX = [cell('box'), cell('box2')]
    rnd = np.random.default_rng(5)
    for season in ('spring', 'autumn', 'winter'):
        C, A = np.zeros((2048, 2048, 3), np.float32), np.zeros((2048, 2048), np.float32)
        L = np.zeros((1024, 1024, 4), np.float32)

        def put(name, c, a, s=None):
            x, y, w, h = cell(name)
            if name == 'spruce2':
                for i, (bx, by, bw, bh) in enumerate(BOX):
                    C[by:by + bh, bx - LEFT:bx - LEFT + bw], A[by:by + bh, bx - LEFT:bx - LEFT + bw] = c[i * bh:(i + 1) * bh], a[i * bh:(i + 1) * bh]
                    if s is not None:
                        L[by // 2:(by + bh) // 2, (bx - LEFT) // 2:(bx - LEFT + bw) // 2] = small(s[i * bh:(i + 1) * bh])
                return
            C[y:y + h, x - LEFT:x - LEFT + w], A[y:y + h, x - LEFT:x - LEFT + w] = c, a
            if s is not None:
                L[y // 2:(y + h) // 2, (x - LEFT) // 2:(x - LEFT + w) // 2] = small(s)
        small = lambda s: s.reshape(s.shape[0] // 2, 2, s.shape[1] // 2, 2, 4).mean((1, 3))
        if season == 'winter':
            z = np.load(os.path.join(WORK, 'season_winter.npz'))
            wc, wa = z['col'].astype(np.float32), z['alpha'].astype(np.float32)
            for k in [q for q in SE.RECT if q.startswith('spruce')]:
                a, b, c, d = SE.RECT[k]
                x, y = SE.card('winter', k, 'larch')
                wc[b:d, a:c], wa[b:d, a:c] = spread(x.astype(np.float32), y), y
            cards = {'col': wc, 'alpha': wa}
            for name in ('oak', 'birch', 'hornbeam', 'oak2', 'birch2', 'hornbeam2', 'spruce2'):
                kind = 'larch' if name == 'spruce2' else name.rstrip('2')
                c, a, s = bare(name, kind, cards)
                x, y, w, h = cell(name)
                fc, fa, fs = np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.float32), np.zeros((h, w, 4), np.float32)
                fc[PAD:-PAD, PAD:-PAD], fa[PAD:-PAD, PAD:-PAD], fs[PAD:-PAD, PAD:-PAD] = c, a, s
                put(name, spread(fc, fa), fa, spread(fs, fa))
        else:
            names = ['spruce2', 'hornbeam2'] + (['oak', 'birch', 'hornbeam', 'oak2', 'birch2'] if season == 'autumn' else [])
            for name in names:
                x, y, w, h = cell(name)
                c, a = col[y:y + h, x:x + w], alp[y:y + h, x:x + w]
                kind = 'larch' if name == 'spruce2' else name.rstrip('2')
                if season == 'spring' and name == 'hornbeam2':
                    put(name, SE.blossom(a, c, rnd, 1.6).astype(np.float32), a)
                    continue
                green = c[..., 1] > c[..., 0] * 1.04
                mean = float(c[(a > 0.5) & green].mean(0) @ np.array([0.3, 0.6, 0.1]))
                k = (SE.leaf_of(c) if kind != 'larch' else np.ones_like(a))[..., None]
                n = np.clip(0.5 + 0.17 * gaussian_filter(rnd.normal(0, 1, a.shape), 1.3) * 4.6, 0, 1)
                put(name, (c * (1 - k) + SE.paint(season, kind, c, n, mean) * k).astype(np.float32), a)
        if season == 'winter':
            C, A = strokes.sheet(C, A, 4, [(0, 0, 1024, 1024), (1024, 0, 1536, 1024), (1536, 0, 2048, 512), (0, 1024, 1024, 2048), (1024, 1024, 1536, 2048), (1536, 1024, 2048, 1536), (1536, 512, 2048, 1024), (1536, 1536, 2048, 2048)])
        SE.save(f'season_{season}_far.webp', C, A, 86)
        if season == 'winter':
            f = os.path.join(OUT, 'season_winter_sun.webp')
            Image.fromarray((np.clip(L, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(f, quality=88, alpha_quality=92, method=6, exact=True)
            print(f'  season_winter_sun.webp {os.path.getsize(f) // 1024} kB')


if __name__ == '__main__':
    main()
