# sunmap.py trace <work dir> <assets dir> <kind>     sunmap.py write <work dir> <assets dir>
# far_sun.webp again, after impostor.py: the shares of the sun that grow.py
# gives to the points of a mesh are right on the whole, but too soft for a
# picture: seen from afar a tree has whole branches in the sun and dark gaps
# between them. Here the detailed mesh is seen from each of the four suns, and
# each place of the picture is lit or not. The mean stays that of the light
# mesh, whose place the picture takes: fitted with the light of the shaders
# (lit() in raster.py, leafSeen() in trees3d.js).
# trace: one kind, into <work dir>/<kind>_sun.npz; write: the picture, and the
# light of the sky in <kind>_far.npz (before pack.py).
import sys, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from raster import lit
from impostor import facing, CELLS, W, H, PAD, R, U, B, picture_light, mean_of
from plant import SUNS
from atlas import spread

SS, HALF = 3, 2
# how far from itself a leaf may give shade (m); sun of the picture, next to
# that of the light mesh; how much the light of the crown goes with the sun
BIAS = {'spruce': 0.16, 'pine': 0.16, 'oak': 0.22, 'birch': 0.14, 'hornbeam': 0.05, 'box': 0.04}
MORE = {}
SLOPE = 1.2
# the shelves of a conifer and the boughs of an oak must still be read from
# afar: contrast added between two sizes (share, metres); the mean light stays
SHELVES = {'spruce': (1.0, 0, 0.45), 'pine': (0.5, 0, 0.45), 'oak': (4.0, 0.35, 1.9), 'birch': (2.4, 0.25, 1.3)}
GREY = np.array([0.3, 0.6, 0.1])
lin = lambda x: np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
seen_as = lambda s: np.clip(s * (0.62 + 0.62 * s), 0, 1)  # leafSeen()


def window_of(t, iw, ih):
    """The metres that the picture shows (the same as in impostor.py)."""
    ys, xs = np.nonzero(t.draw(R, U, B, (-10, -0.35, 10, 24), 1000, 1218)[1] >= 0)
    xa, xb, top = xs.min() / 50 - 10, (xs.max() + 1) / 50 - 10, 24 - ys.min() / 50.0205
    wide, tall = xb - xa + 0.08, top + 0.41
    wide, tall = max(wide, tall * iw / ih), max(tall, wide * ih / iw)
    return ((xa + xb - wide) / 2, -0.35, (xa + xb + wide) / 2, tall - 0.35)


def trace(work, out, name):
    x, y, w, h = CELLS[name]
    iw, ih = w - 2 * PAD, h - 2 * PAD
    t, t1, kind = facing(work, name, 0), facing(work, name, 1), name.rstrip('2')
    win = window_of(t, iw, ih)
    _, tri, b1, b2 = t.draw(R, U, B, win, iw * SS, ih * SS)
    m = tri >= 0
    q, v, o = t.I[tri[m]], b1[m][:, None].astype(np.float32), b2[m][:, None].astype(np.float32)
    ip = lambda A: A[q[:, 0]] * (1 - v - o) + A[q[:, 1]] * v + A[q[:, 2]] * o
    P, soft, ao = ip(t.P), ip(t.S), ip(t.T[:, :1])
    hard = np.stack([t.sun_seen(P, s, res=1100, bias=BIAS[kind], jitter=5, spread=0.025) for s in SUNS], 1)
    print(f'  {name}: mean share {soft.mean(0).round(2)} -> {hard.mean(0).round(2)}', flush=True)
    # (a sun behind the tree comes through the leaves: softer)
    k = np.array([0.88, 0.88, 0.88, 0.45], np.float32)
    seen = k * hard + (1 - k) * soft
    n = SS * HALF
    row, col = np.nonzero(m)
    at = (row // n) * (iw // HALF) + col // n
    size = (ih // HALF) * (iw // HALF)
    many = np.maximum(np.bincount(at, minlength=size), 1)
    small = lambda a: np.stack([np.bincount(at, a[:, i], size) / many for i in range(a.shape[1])], -1).reshape(ih // HALF, iw // HALF, -1)
    seen, sky = small(seen), small(ao)[..., 0]
    if kind in SHELVES:
        more, fine, wide = SHELVES[kind]
        there = (small(np.ones((len(at), 1), np.float32)) > 0) * np.minimum(many.reshape(ih // HALF, iw // HALF, 1) / n ** 2, 1).astype(np.float32)
        blur = lambda x, r: gaussian_filter(x, (r * iw / HALF / (win[2] - win[0]),) * 2 + (0,))
        near = lambda r: blur(seen * there, r) / np.maximum(blur(there, r), 1e-3) if r else seen
        seen = np.clip(seen + more * (near(fine) - near(wide)), 0, 1.3)
    # the rest of the picture, as the game has it
    box = (x + PAD, y + PAD, x + PAD + iw, y + PAD + ih)
    c = np.asarray(Image.open(os.path.join(out, 'far_col.webp')).convert('RGBA').crop(box)).astype(np.float32) / 255
    nr = np.asarray(Image.open(os.path.join(out, 'far_nrm.jpg')).convert('RGB').crop(box)).astype(np.float32) / 255
    half = lambda a: a.reshape(ih // HALF, HALF, iw // HALF, HALF, -1).mean((1, 3))
    a, rgb, nn = half(c[..., 3:])[..., 0], half(lin(c[..., :3])), half(nr) * 2 - 1
    p = picture_light(a, rgb, nn, seen, sky)
    # the light mesh, from the same side
    s = t1.shade(*t1.draw(R, U, B, win, int(600 * iw / ih), 600))
    keep = s['P'][:, 1] > 0.3
    s = {i: j[keep] for i, j in s.items() if i != 'mask'}
    one, ink, drawn = np.ones(len(s['ao']), np.float32), a > 0.5, a > 0.05

    def find(want, have, lo, hi):
        for _ in range(18):
            z = (lo + hi) / 2
            lo, hi = (z, hi) if have(z) < want else (lo, z)
        return z
    for turn in range(2):
        g = []
        for j, L in enumerate(np.asarray(SUNS, float)):
            L = L / np.linalg.norm(L)
            want = MORE.get(kind, 1.0) * (mean_of(lit(s, L, B, seen_as(s['sun'][:, j]), s['ao'] * s['card']), one) @ GREY)
            g.append(find(want, lambda z: mean_of(lit(p, L, B, seen_as(z * p['sun'][:, j]), p['sky']), p['w']) @ GREY, 0.15, 2.4))
        four = np.clip(seen * np.array(g) / 1.5, 0, 1)
        # the light that fills the crown and that of the sky: as much as in the
        # mesh, but gone from the gaps where no sun comes from any side
        open_ = (four * 1.5).mean(-1)
        slope = max(SLOPE, float(np.linalg.lstsq(np.stack([np.ones(ink.sum()), open_[ink]], 1), sky[ink], rcond=None)[0][1]))
        base = find((sky[ink] ** 1.5).mean(), lambda z: (np.clip(z + slope * open_[ink], 0, 1) ** 1.5).mean(), -1.5, 1.0)
        f = np.array([base, slope])
        p['sky'] = np.clip(base + slope * open_, 0, 1)[drawn].astype(np.float32)
    print(f'    gains {np.round(g, 2)}, sky = {f[0]:.2f} + {f[1]:.2f} x sun', flush=True)
    np.savez_compressed(os.path.join(work, name + '_sun.npz'), sun=spread(four.astype(np.float32), a), sky=f)


def write(work, out):
    full = np.zeros((H // HALF, W // HALF, 4), np.float32)
    for name, (x, y, w, h) in CELLS.items():
        z = np.load(os.path.join(work, name + '_sun.npz'))
        i, j = (y + PAD) // HALF, (x + PAD) // HALF
        full[i:i + z['sun'].shape[0], j:j + z['sun'].shape[1]] = z['sun']
        path = os.path.join(work, name + '_far.npz')
        far = dict(np.load(path))
        far['W'] = np.concatenate([far['W'][:, :2], np.tile(z['sky'], (len(far['W']), 1))], 1).astype(np.float32)
        np.savez_compressed(path + '.new.npz', **far)
        os.replace(path + '.new.npz', path)  # (in place of a link, never through it)
    path =os.path.join(out, 'far_sun.webp')
    Image.fromarray((np.clip(full, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(path, quality=82, alpha_quality=82, method=6, exact=True)
    print('far_sun.webp', full.shape[1], 'x', full.shape[0], os.path.getsize(path) // 1024, 'kB')


if __name__ == '__main__':
    trace(*sys.argv[2:5]) if sys.argv[1] == 'trace' else write(*sys.argv[2:4])
