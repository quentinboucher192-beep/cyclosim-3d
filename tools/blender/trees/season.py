# season.py <work dir> <assets dir>
# The trees of the three other seasons, out of those of the summer: the same
# meshes and the same places in the atlases, other leaves. What changes only:
#   season_<spring|autumn|winter>_far.webp    the right side of far_col.webp
#       (oak, birch, hornbeam: 2048 x 2048). The box stays green: in its two
#       places lies the larch, its top half in the first, the rest in the second
#   season_<...>_cards.webp                   cards_col.webp: the broadleaved
#       cards where they are, and below all of them (where it is empty) the
#       cards of the larch (the spruce's) and of the shrub in blossom (the
#       hornbeam's), smaller
#   season_winter_sun.webp                    far_sun.webp of the bare trees
# (those of the winter have their next sizes below them: strokes.py)
#   season_cards_nrm.jpg                      cards_nrm.jpg of the row below
#   season.json                               where all this goes
# Autumn: a leaf is light and nearly green here, its tree gives it its colour
# (its tint, see season.js). Winter: no leaves, and the fine twigs that they hid,
# grown from the branch to where each leaf was.
import sys, os, json
import numpy as np
import numba as nb
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, label
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from atlas import spread
import strokes

WORK, OUT = sys.argv[1], sys.argv[2]
srgb = lambda x: np.where(x < 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)
line = lambda x: np.where(x < 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
S = 2048
ROW = 1676  # (nothing lies below it in the atlas of the cards)
cards = json.load(open(os.path.join(WORK, 'cards.json')))
RECT = {k: [round(v['uv'][0] * S), round((1 - v['uv'][3]) * S), round(v['uv'][2] * S), round((1 - v['uv'][1]) * S)] for k, v in cards.items()}
LEAFY = [k for k in RECT if k.split('_')[0] in ('oak', 'birch', 'hornbeam', 'foot')]
SMALL = {'spruce': 0.5, 'hornbeam': 0.72}


def places():
    """Where the cards of the larch and of the blossom lie."""
    out, x, y, tall = {}, 4, ROW + 4, 0
    for kind in ('spruce', 'hornbeam'):
        names = sorted((k for k in RECT if k.startswith(kind)), key=lambda k: RECT[k][1] - RECT[k][3])
        while names:
            # one column: the tallest first, then what fits under it
            y, wide = ROW + 4, 0
            for k in list(names):
                a, b, c, d = RECT[k]
                w, h = round((c - a) * SMALL[kind]), round((d - b) * SMALL[kind])
                if y + h > S - 4 or (wide and w > wide):
                    continue
                out[k] = [x, y, x + w, y + h]
                y += h + 6
                wide = max(wide, w)
                names.remove(k)
            x += wide + 6
    assert x < S, x
    return out


MOVED = places()


@nb.njit(cache=True)
def grow(px, py, root):
    """Each point joined to one that holds already (root: they do from the start):
    the nearest, but the long way round costs too: twigs go outward, straight."""
    n = len(px)
    to, cost, far, done = np.full(n, -1), np.full(n, 1e9), np.zeros(n), root.copy()
    order = []
    for i in range(n):
        if done[i]:
            for j in range(n):
                if not done[j]:
                    d = ((px[i] - px[j]) ** 2 + (py[i] - py[j]) ** 2) ** 0.5
                    if d < cost[j]:
                        cost[j], to[j] = d, i
    for _ in range(n):
        b = -1
        for j in range(n):
            if not done[j] and (b < 0 or cost[j] < cost[b]):
                b = j
        if b < 0:
            break
        done[b] = True
        order.append(b)
        far[b] = far[to[b]] + ((px[b] - px[to[b]]) ** 2 + (py[b] - py[to[b]]) ** 2) ** 0.5
        for j in range(n):
            if not done[j]:
                d = ((px[b] - px[j]) ** 2 + (py[b] - py[j]) ** 2) ** 0.5 + 0.62 * far[b]
                if d < cost[j]:
                    cost[j], to[j] = d, b
    return to, order


def twigs(alpha, wood, rnd, each, thin, root):
    """The bare twigs of a card: coverage, 0 to 1. alpha, wood: its leaves and its
    branch; each: pixels for a twig; thin: how wide the last ones are (px)."""
    h, w = alpha.shape
    ys, xs = np.nonzero((alpha > 0.5) & ~wood)
    n = max(8, int(len(ys) / each))
    q = rnd.choice(len(ys), min(n, len(ys)), replace=False)
    X, Y = xs[q] + rnd.random(len(q)), ys[q] + rnd.random(len(q))
    # (all from where the card holds to the tree, along its branch where one sees it)
    RX, RY = np.array([root[0] * w]), np.array([root[1] * h])
    by, bx = np.nonzero(wood)
    if len(by):
        q = rnd.choice(len(by), min(len(by), 220), replace=False)
        X, Y = np.concatenate([bx[q] + 0.5, X]), np.concatenate([by[q] + 0.5, Y])
    m = 1
    X, Y = np.concatenate([RX, X]).astype(np.float64), np.concatenate([RY, Y]).astype(np.float64)
    to, order = grow(X, Y, np.arange(len(X)) < m)
    load = np.ones(len(X))
    for j in reversed(order):
        load[to[j]] += load[j]
    K = 6
    im = Image.new('L', (w * K, h * K))
    d = ImageDraw.Draw(im)
    way = np.zeros((len(X), 2))
    for j in order:
        p = to[j]
        a, b = np.array([X[p], Y[p]]), np.array([X[j], Y[j]])
        l = np.hypot(*(b - a))
        # (it leaves the way its branch goes, then bends)
        way[j] = 0.75 * (b - a) / max(l, 1e-6) + 0.25 * way[p]
        c = a + way[j] * l * 0.5 + rnd.normal(0, 0.05 * l, 2)
        r = thin * min(load[j], 60) ** 0.24
        pts = [tuple(((1 - t) ** 2 * a + 2 * t * (1 - t) * c + t * t * b) * K) for t in np.linspace(0, 1, 7)]
        d.line(pts, fill=255, width=max(1, round(r * K)), joint='curve')
    return np.asarray(im, np.float32).reshape(h, K, w, K).mean((1, 3)) / 255


def leaf_of(c):
    """1 where it is a leaf (green), 0 where it is wood."""
    return np.clip(((c[..., 1] - c[..., 0]) / np.maximum(c[..., 1], 1e-3) - 0.02) / 0.12, 0, 1)


# What a leaf becomes. kind; c: linear colours; number: of the leaf (0 to 1).
def paint(season, kind, c, number, mean):
    l = (c @ np.array([0.3, 0.6, 0.1], np.float32)) / mean
    l = np.clip(l, 0, 2.6)[..., None] ** 0.85
    n = number[..., None]
    if season == 'autumn':
        if kind == 'larch':
            return l * np.array([0.235, 0.262, 0.045]) * (1 + 0.25 * (n - 0.5))
        # (some of its leaves are greener still, some have browned)
        new = np.array([0.205, 0.255, 0.042]) * (1 - np.clip(n - 0.8, 0, 1)) + 0 * c
        new = np.where(n < 0.16, np.array([0.12, 0.215, 0.045]), new)
        return l * np.where(n > 0.86, np.array([0.165, 0.18, 0.06]), new)
    if kind == 'larch':
        return l * np.array([0.075, 0.150, 0.036])
    return c


BARE = {'oak': (0.150, 0.122, 0.098), 'birch': (0.118, 0.080, 0.070), 'hornbeam': (0.150, 0.116, 0.088), 'larch': (0.190, 0.135, 0.088)}


def blossom(a, c, rnd, px):
    """Small white flowers in bunches all along the twigs, few leaves yet. (px: how
    large a flower is.)"""
    h, w = a.shape
    f = gaussian_filter(rnd.random((h, w)), px * 0.8)
    f = (f - f.mean()) / f.std()
    big = gaussian_filter(rnd.random((h, w)), px * 5)
    big = (big - big.mean()) / big.std()
    k = (np.clip((f + 0.4 * big + 0.5) * 2.2, 0, 1) * (a > 0.02) * leaf_of(c))[..., None]
    tone = np.clip(0.8 + 0.16 * gaussian_filter(rnd.normal(0, 1, (h, w)), 0.7) * 2, 0.45, 1.1)[..., None]
    return c * (1 - k) * np.array([1.05, 1.15, 0.9]) + k * tone * np.array([0.60, 0.59, 0.53])


def resized(x, w, h):
    f = lambda y: np.asarray(Image.fromarray(y.astype(np.float32), 'F').resize((w, h), Image.BOX if w < y.shape[1] else Image.BILINEAR))
    return f(x) if x.ndim == 2 else np.stack([f(x[..., k]) for k in range(x.shape[2])], -1)


# (the bare trees as light in their picture as near by: the light falls otherwise on the two)
TONE = {'season_winter_far.webp': 0.92, 'season_winter_cards.webp': 1.04}


def save(name, col, alp, q=86):
    col = col * TONE.get(name, 1.0)
    f = os.path.join(OUT, name)
    Image.fromarray((np.clip(np.dstack([srgb(col), alp]), 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(f, quality=q, alpha_quality=88, method=6, exact=True)
    print(f'  {name} {os.path.getsize(f) // 1024} kB')


# ------------------------------------------------------------- the cards ---
z = np.load(os.path.join(WORK, 'cards.npz'))
now = np.asarray(Image.open(os.path.join(OUT, 'cards_col.webp')).convert('RGBA')).astype(np.float32) / 255
nrm = np.asarray(Image.open(os.path.join(OUT, 'cards_nrm.jpg')).convert('RGB')).astype(np.float32) / 255
COL, ALP, NUM = line(now[..., :3]).astype(np.float32), now[..., 3], z['nrm'][..., 2].astype(np.float32)
MEAN = {}
for kind in ('oak', 'birch', 'hornbeam', 'spruce'):
    v = [COL[b:d, a:c][(ALP[b:d, a:c] > 0.6) & (NUM[b:d, a:c] > 0.36)] for k, (a, b, c, d) in RECT.items() if k.startswith(kind)]
    MEAN[kind] = float(np.concatenate(v).mean(0) @ np.array([0.3, 0.6, 0.1]))


def card(season, name, kind):
    a, b, c, d = RECT[name]
    col, alp, num = COL[b:d, a:c].copy(), ALP[b:d, a:c].copy(), NUM[b:d, a:c]
    rnd = np.random.default_rng(sum(map(ord, name)) * 7 + len(name))
    n = np.clip((num - 0.35) / 0.65, 0, 1)
    real = name.split('_')[0]
    if kind == 'foot':
        return col * {'autumn': np.array([1.25, 0.98, 0.95]), 'winter': np.array([1.5, 0.97, 1.05]), 'spring': 1}[season], alp
    if kind == 'blossom':
        size = 3 if 'clump' not in name and 'tuft' not in name else 1.6
        return (blossom(alp, col, rnd, size) if season == 'spring' else card(season, name, 'hornbeam')[0]), (alp if season == 'spring' else card(season, name, 'hornbeam')[1])
    lump = 'clump' in name or 'tuft' in name
    hang = kind in ('birch', 'larch')
    if season != 'winter':
        k = leaf_of(col)[..., None] if kind != 'larch' else np.ones_like(num)[..., None]
        return col * (1 - k) + paint(season, kind, col, n, MEAN[real]) * k, alp
    wood = (alp > 0.5) & (num < 0.33)
    # (what holds together of it, not the crumbs between two leaves)
    part, k = label(wood, np.ones((3, 3)))
    size = np.bincount(part.ravel(), minlength=k + 1)
    size[0] = 0
    wood = size[part] > 60
    at = cards[name]
    root = (0.5, 0.12 if hang else 0.8) if lump else (-at['x0'] / at['w'], 1 + at['y0'] / at['h'])
    t = twigs(alp, wood & (not lump), rnd, *((20, 0.55) if lump else (30, 0.8)), root)
    a1 = np.maximum(t, alp * gaussian_filter(wood.astype(np.float32), 0.5) if not lump else 0)
    tone = np.clip(1 + 0.35 * gaussian_filter(rnd.normal(0, 1, t.shape), 3) * 6, 0.6, 1.5)[..., None]
    col1 = np.array(BARE[kind], np.float32) * tone * np.ones_like(col)
    if kind == 'hornbeam':
        # (some of the dry leaves of a hornbeam stay on it until spring)
        dry = ((n > 0.80) & (num > 0.4) & (alp > 0.5)).astype(np.float32) * (gaussian_filter(rnd.normal(0, 1, t.shape), 9) * 30 > -0.1)
        l = (col @ np.array([0.3, 0.6, 0.1]) / MEAN['hornbeam'])[..., None]
        col1 = col1 * (1 - dry[..., None]) + dry[..., None] * l * np.array([0.21, 0.108, 0.052])
        a1 = np.maximum(a1, dry * alp)
    return col1, a1


def atlas(season):
    col, alp = np.zeros((S, S, 3), np.float32), np.zeros((S, S), np.float32)
    put = LEAFY if season != 'spring' else []
    for k in put:
        a, b, c, d = RECT[k]
        x, y = card(season, k, k.split('_')[0])
        col[b:d, a:c], alp[b:d, a:c] = spread(x.astype(np.float32), y), y
    for k, (a, b, c, d) in MOVED.items():
        if season != 'spring' and k.startswith('hornbeam'):
            continue  # (as the others then)
        x, y = card(season, k, 'larch' if k.startswith('spruce') else 'blossom')
        # (as much of it stays, smaller)
        y1 = resized(y, c - a, d - b)
        x1 = resized(x * y[..., None], c - a, d - b) / np.maximum(y1, 1e-3)[..., None]
        col[b:d, a:c], alp[b:d, a:c] = spread(x1.astype(np.float32), y1), y1
    return col, alp


def main():
    made = {}
    for season in ('spring', 'autumn', 'winter'):
        made[season] = atlas(season)
        col, alp = made[season]
        if season == 'spring':
            save(f'season_{season}_cards.webp', col[ROW:], alp[ROW:])
        else:
            save(f'season_{season}_cards.webp', *(strokes.sheet(col, alp, 3, [RECT[k] for k in LEAFY] + list(MOVED.values())) if season == 'winter' else (col, alp)))
        np.savez(os.path.join(WORK, f'season_{season}.npz'), col=col.astype(np.float16), alpha=alp.astype(np.float16))
    more = np.full(((S - ROW) // 2, S // 2, 3), 0.5, np.float32)
    for k, (a, b, c, d) in MOVED.items():
        x0, y0, x1, y1 = RECT[k]
        more[(b - ROW) // 2:(d - ROW + 1) // 2, a // 2:(c + 1) // 2] = resized(nrm[y0 // 2:y1 // 2, x0 // 2:x1 // 2], (c + 1) // 2 - a // 2, (d - ROW + 1) // 2 - (b - ROW) // 2)
    f = os.path.join(OUT, 'season_cards_nrm.jpg')
    Image.fromarray((np.clip(more, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f, quality=90, subsampling=0, optimize=True)
    print(f'  season_cards_nrm.jpg {os.path.getsize(f) // 1024} kB')
    json.dump({'row': ROW, 'leafy': [RECT[k] for k in LEAFY], 'larch': [RECT[k] + MOVED[k] for k in MOVED if k.startswith('spruce')], 'blossom': [RECT[k] + MOVED[k] for k in MOVED if k.startswith('hornbeam')]}, open(os.path.join(OUT, 'season.json'), 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main()
