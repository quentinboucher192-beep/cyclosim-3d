# atlas.py pack <work dir>
# atlas.py write <work dir> <assets dir>
# Packs the rendered sprays into the two textures of the foliage cards:
#   cards_col.webp  colour (albedo x the shade inside the spray), coverage in alpha
#   cards_nrm.jpg   R = wood (0), or leaf: 0.35 + 0.65 x its random number (red:
#                   packed.js keeps it apart from the two others),
#                   G, B = tilt of the leaves in the plane of the card
# `pack` trims the pictures, places them, and leaves room for the clumps
# (clumps.py: pieces of crown composed of these sprays, for the light meshes);
# `write` makes the files. <work>/cards.json: where each picture is, and its
# rectangle in metres (0, 0 = where the spray starts).
import sys, os, json, glob
import numpy as np

SIZE = 2048
PAD = 6  # pixels between two sprays
# pieces of crown, large (clump) and small (tuft): how many per kind, their
# size in metres and in pixels per metre
CLUMPS = {
    'spruce': {'clump': (3, 2.5, 1.9, 76), 'tuft': (4, 1.35, 1.10, 110)},
    'pine': {'clump': (3, 2.0, 1.5, 84), 'tuft': (4, 1.20, 1.00, 120)},
    'oak': {'clump': (3, 2.3, 2.1, 80), 'tuft': (5, 1.35, 1.25, 110)},
    'birch': {'clump': (3, 1.7, 2.1, 84), 'tuft': (4, 1.10, 1.35, 110)},
    'hornbeam': {'clump': (2, 1.35, 1.35, 110), 'tuft': (3, 0.90, 0.90, 130)},
    'box': {'clump': (2, 0.95, 0.95, 130), 'tuft': (3, 0.60, 0.60, 150)},
}

# Mean colour of the foliage of each species (linear, shade of the spray
# included): the photographs of single leaves, lit from behind on a table,
# are much too light for a crown. (r, g, b, contrast kept, shade)
GRADE = {
    'spruce': (0.041, 0.066, 0.033, 0.95, 0.95),
    'pine': (0.056, 0.088, 0.042, 0.90, 0.95),
    'oak': (0.080, 0.122, 0.034, 1.05, 0.95),
    'birch': (0.100, 0.148, 0.042, 1.05, 0.90),
    'hornbeam': (0.088, 0.134, 0.037, 1.05, 0.95),
    'box': (0.062, 0.094, 0.032, 1.05, 0.90),
    'foot': (0.080, 0.104, 0.040, 1.00, 0.95),
}
WOOD = {'spruce': (0.046, 0.035, 0.027), 'pine': (0.105, 0.066, 0.042), 'oak': (0.105, 0.088, 0.068), 'birch': (0.095, 0.066, 0.054), 'hornbeam': (0.12, 0.092, 0.062), 'box': (0.13, 0.11, 0.062), 'foot': (0.12, 0.10, 0.06)}
srgb = lambda x: np.where(x < 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)


def load(work, name, axes):
    import OpenEXR
    ch = OpenEXR.File(os.path.join(work, 'sprays', name + '.exr'), separate_channels=True).channels()
    g = lambda k: np.asarray(ch['ViewLayer.' + k].pixels, np.float32)
    a = np.clip(g('Combined.A'), 0, 1)
    w = 1 / np.maximum(a, 1e-3)
    col = np.stack([g('Diffuse Color.' + k) for k in 'RGB'], -1) * w[..., None]
    nor = np.stack([g('Normal.' + k) for k in 'XYZ'], -1)
    nor /= np.maximum(np.linalg.norm(nor, axis=-1, keepdims=True), 1e-4)
    # in the axes of the picture, turned to the eye
    nor = np.stack([nor @ np.array(v, np.float32) for v in axes], -1)
    nor *= np.where(nor[..., 2:] < 0, -1, 1)
    z = g(next(k[10:] for k in ch if k.startswith('ViewLayer.Depth')))
    z = np.where(a > 0.5, z, np.nan)
    return a, np.clip(col, 0, 1), nor, np.clip(g('Ambient Occlusion.R') * w, 0, 1), np.clip(g('leaf.X') * w, 0, 1), np.clip(g('rnd.X') * w, 0, 1), z


def grade(name, a, col, ao, leaf, z):
    sp = name.split('_')[0]
    r, g, b, contrast, shade = GRADE[sp]
    lum = lambda c: c @ np.array([0.3, 0.6, 0.1])
    m = (a > 0.5) & (leaf > 0.7)
    mean = np.maximum(col[m].mean(0), 1e-4)
    # variation around the mean, softened, then the colour wanted
    c = np.power(np.maximum(col, 1e-4) / mean, contrast) * np.array([r, g, b])
    wood = np.clip(1 - leaf * 1.3, 0, 1)
    wm = (a > 0.5) & (leaf < 0.3)
    if wm.any():
        lw = lum(col) / max(lum(col[wm]).mean(), 1e-4)
        c = c * (1 - wood[..., None]) + np.array(WOOD[sp]) * (np.clip(lw, 0.3, 2.0) ** 0.8)[..., None] * wood[..., None]
    # light lost between the leaves of the spray itself
    aom = ao[m].mean()
    s = np.clip(ao / aom, 0, 2.2)
    c *= (1 - shade + shade * s)[..., None]
    c *= np.array([r, g, b]).sum() / max(c[m].mean(0).sum(), 1e-6) if m.any() else 1
    if name.endswith('_end') or '_end_' in name:
        # a branch seen from its tip: what is under it and behind is in its
        # shade, its back and its tip are in the light
        h = a.shape[0]
        ys = np.nonzero((a > 0.5).any(1))[0]
        y = (np.arange(h) - ys.min()) / max(1, np.ptp(ys))
        from scipy.ndimage import gaussian_filter
        q = np.isfinite(z)
        near = np.nanpercentile(z, 4)
        far = (gaussian_filter(np.where(q, z - near, 0), 2) / np.maximum(gaussian_filter(q.astype(np.float32), 2), 1e-3)).clip(0, 1.4)
        k = 0.45 if sp == 'spruce' else 0.25
        c = c * (np.interp(y, [0.0, 0.25, 0.6, 1.0], [1.12, 1.08, 1 - 0.35 * k, 1 - 0.75 * k])[:, None] * (1.12 - k * far))[..., None]
        if sp == 'spruce':
            # (nearly as light as its other sprays on the whole: they are what
            # one sees in the middle of the crown, which the game shades too)
            c = c * 1.4
    return np.clip(c, 0, 1)


def spread(rgb, a, levels=10):
    """Fills the pixels without leaves with the colour of their neighbours
    (weighted pyramid): no light or dark fringe when the texture is filtered."""
    w = np.clip(a, 0, 1) ** 2
    pyr = [(rgb * w[..., None], w)]
    for _ in range(levels):
        c, q = pyr[-1]
        if min(q.shape) < 2:
            break
        H, W = q.shape[0] // 2 * 2, q.shape[1] // 2 * 2
        f = lambda x: x[:H, :W].reshape(H // 2, 2, W // 2, 2, *x.shape[2:]).mean((1, 3))
        pyr.append((f(c), f(q)))
    c, q = pyr[-1]
    cur = c / np.maximum(q, 1e-9)[..., None]
    for c, q in pyr[-2::-1]:
        up = np.repeat(np.repeat(cur, 2, 0), 2, 1)
        up = np.pad(up, ((0, max(0, q.shape[0] - up.shape[0])), (0, max(0, q.shape[1] - up.shape[1])), (0, 0)), mode='edge')[:q.shape[0], :q.shape[1]]
        k = np.clip(q * 4, 0, 1)[..., None]
        cur = c / np.maximum(q, 1e-9)[..., None] * k + up * (1 - k)
    k = np.clip(a * 2, 0, 1)[..., None]
    return rgb * k + cur * (1 - k)


def pack(items):
    """Skyline packing, tall ones first. items: (name, w, h) -> name: (x, y)"""
    sky = [(0, 0, SIZE)]
    pos = {}
    for name, w, h in sorted(items, key=lambda i: (-i[2], -i[1], i[0])):
        W, H = w + PAD, h + PAD
        best = None
        for i, (x, _, _) in enumerate(sky):
            if x + W > SIZE:
                continue
            y, k, left = 0, i, W
            while left > 0:
                y = max(y, sky[k][1])
                left -= sky[k][2]
                k += 1
            if y + H <= SIZE and (best is None or (y + H, x) < best[:2]):
                best = (y + H, x, y)
        if best is None:
            raise SystemExit('the atlas is full at ' + name)
        _, x, y = best
        pos[name] = (x + PAD // 2, y + PAD // 2)
        new = []
        for sx, sy, sw in sky:
            if sx + sw <= x or sx >= x + W:
                new.append((sx, sy, sw))
                continue
            if sx < x:
                new.append((sx, sy, x - sx))
            if sx + sw > x + W:
                new.append((x + W, sy, sx + sw - x - W))
        new.append((x, y + H, W))
        new.sort()
        sky = [new[0]]
        for s in new[1:]:
            p = sky[-1]
            if p[1] == s[1] and p[0] + p[2] == s[0]:
                sky[-1] = (p[0], p[1], p[2] + s[2])
            else:
                sky.append(s)
    return pos


def even(rnd, m):
    """The numbers of the leaves, spread evenly from 0 to 1 over what they
    cover: a half of the sun lights a half of the leaves, whatever the draw."""
    u, count = np.unique(np.round(rnd[m], 3), return_counts=True)
    return np.interp(rnd, u, (np.cumsum(count) - count / 2) / count.sum())


def put(work, col, nrm, alp, cards, n, at, c, nor, leaf, rnd, a, rect):
    """Writes one picture into the arrays of the atlas."""
    rnd = even(rnd, (leaf > 0.5) & (a > 0.6))
    x, y = at
    h, w = a.shape
    c = spread(c, a)
    data = np.dstack([nor[..., 0] * 0.5 + 0.5, nor[..., 1] * 0.5 + 0.5, np.where(leaf > 0.5, 0.35 + 0.65 * rnd, 0.35 * np.clip(leaf, 0, 1))])
    # (the number of a leaf goes all the way to its border)
    data[..., :2] = spread(data[..., :2], a)
    data[..., 2:] = spread(data[..., 2:], (a > 0.6).astype(np.float32))
    col[y:y + h, x:x + w] = c
    nrm[y:y + h, x:x + w] = data
    alp[y:y + h, x:x + w] = a
    # texture coordinates with v up: v = 1 - y / SIZE; the pixel borders
    cards[n] = {'uv': [float(v) for v in (x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE)], 'x0': float(rect[0]), 'y0': float(rect[1]), 'w': float(rect[2]), 'h': float(rect[3]), 'cover': float((a > 0.5).mean())}


def do_pack(work):
    names = sorted(os.path.basename(f)[:-4] for f in glob.glob(os.path.join(work, 'sprays', '*.exr')))
    pics, items = {}, []
    for n in names:
        meta = json.load(open(os.path.join(work, 'sprays', n + '.json')))
        a, c, nor, ao, leaf, rnd, z = load(work, n, meta['axes'])
        c = grade(n, a, c, ao, leaf, z)
        ink = a > 0.02
        H, W = a.shape
        # nothing may be cut by the frame, but the foot of the stem
        cut = max((a[:2] > 0.3).sum(), (a[:, :2] > 0.3).sum(), (a[:, -2:] > 0.3).sum(), 0 if meta['axes'][1][1] else (a[-2:] > 0.3).sum())
        stem = (a[-2:] > 0.3).sum() if meta['axes'][1][1] else 0
        if cut or stem > 24:
            raise SystemExit(f'{n}: foliage touches the frame ({cut}, {stem}): make it wider in sprays.py')
        ys, xs = np.nonzero(ink)
        y0, y1, x0, x1 = max(0, ys.min() - 2), min(H, ys.max() + 3), max(0, xs.min() - 2), min(W, xs.max() + 3)
        p = meta['ppm']
        rect = [meta['x0'] + x0 / p, meta['y0'] + (H - y1) / p, (x1 - x0) / p, (y1 - y0) / p]
        s = (slice(y0, y1), slice(x0, x1))
        a = a.copy()
        a[y1 - 1:] = 0 if not meta['axes'][1][1] else a[y1 - 1:]
        pics[n] = (c[s], nor[s], leaf[s], rnd[s], a[s], rect)
        items.append((n, x1 - x0, y1 - y0))
    cells = {}
    for k, sizes in CLUMPS.items():
        for size, (count, w, h, ppm) in sizes.items():
            for i in range(count):
                n = f'{k}_{size}_{"abcde"[i]}'
                cells[n] = (round(w * ppm), round(h * ppm), ppm)
                items.append((n, *cells[n][:2]))
    pos = pack(items)
    col, nrm, alp = np.zeros((SIZE, SIZE, 3), np.float32), np.zeros((SIZE, SIZE, 3), np.float32), np.zeros((SIZE, SIZE), np.float32)
    nrm[...] = (0.5, 0.5, 0.7)
    cards = {}
    for n, (c, nor, leaf, rnd, a, rect) in pics.items():
        put(work, col, nrm, alp, cards, n, pos[n], c, nor, leaf, rnd, a, rect)
    for n, (w, h, ppm) in cells.items():
        x, y = pos[n]
        cards[n] = {'cell': [int(v) for v in (x, y, w, h)], 'ppm': ppm}
    save(work, cards, col, nrm, alp)
    used = sum(w * h for _, w, h in items) / SIZE ** 2
    print('atlas', len(names), 'sprays,', len(cells), 'places for clumps, %.0f %% used' % (used * 100))
    for n in names:
        c = cards[n]
        print(f"  {n:14s} {c['w']:.2f} x {c['h']:.2f} m, covers {c['cover']:.2f}")


def save(work, cards, col, nrm, alp):
    json.dump(cards, open(os.path.join(work, 'cards.json'), 'w'), indent=1)
    np.savez(os.path.join(work, 'cards.npz'), col=col.astype(np.float16), alpha=alp.astype(np.float16), nrm=nrm.astype(np.float16))


def do_write(work, out, colour=True):
    from PIL import Image
    os.makedirs(out, exist_ok=True)
    z = np.load(os.path.join(work, 'cards.npz'))
    col, nrm, alp = (z[k].astype(np.float32) for k in ('col', 'nrm', 'alpha'))
    # the colour between the sprays too
    if colour:
        col = spread(col, np.maximum(alp, (col.sum(-1) > 0) * 0.6))
    nrm = spread(nrm, np.maximum(alp, (np.abs(nrm - (0.5, 0.5, 0.7)).sum(-1) > 1e-3) * 0.6))
    if colour:
        rgba = np.dstack([srgb(col), alp])
        Image.fromarray((np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(out, 'cards_col.webp'), quality=84, alpha_quality=80, method=6, exact=True)
    half = nrm.reshape(SIZE // 2, 2, SIZE // 2, 2, -1).mean((1, 3))
    # (a mean of two numbers is the number of neither: the nearest one)
    half[..., 2] = nrm[::2, ::2, 2]
    Image.fromarray((np.clip(half[..., [2, 0, 1]], 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB').save(os.path.join(out, 'cards_nrm.jpg'), quality=87, subsampling=0, optimize=True)
    print({f: os.path.getsize(os.path.join(out, f)) // 1024 for f in ('cards_col.webp', 'cards_nrm.jpg') if os.path.exists(os.path.join(out, f))}, 'kB')


if __name__ == '__main__':
    do_pack(sys.argv[2]) if sys.argv[1] == 'pack' else do_write(sys.argv[2], sys.argv[3], sys.argv[1] == 'write')
