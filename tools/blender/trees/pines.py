# pines.py <assets dir> : after masses.py. The pines of the pictures (far_*), again.
# A pine is made of cushions of needles, one above the other, each lit on its top
# and dark under it. Its picture had bare orange branches across every gap, a ragged
# edge, and a light in small spots that belonged to no branch. Here the mesh is seen
# as the picture shows it, and each place learns which cushion it is of:
#   far_col.webp  the small gaps are closed with needles, the branches inside the
#                 crown go behind them (the trunk stays, in pieces); never outside of
#                 the strip that is drawn: not one pixel more to draw
#   far_nrm.jpg   the needles face away from the middle of their cushion
#   far_sun.webp  the light goes by cushion; its mean stays (less of it from behind)
#   trees.glb     the same cushions on its two meshes, for its branches too
# The other trees only go through the encoder once more (1 or 2 levels of 255). numpy and
# pillow only.
import os, sys, json, struct
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from masses import cards, shade, blocks, as_much, seen_as, SUNS, UP, SIZE

CELLS = {'pine': (512, 0, 512, 1024), 'pine2': (512, 1024, 512, 1024)}
W, H = 3072, 2048
CUSHION = 1.5   # metres
FRAY = 0.55     # how much their needles cut the line between light and shade
ROUND = 0.5     # how round they are
LOW = 5.3       # (m) under it, the bare trunk
lin = lambda x: np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
srgb = lambda x: np.where(x < 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)
ramp = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def blur(a, s):
    r = int(3 * s) + 1
    k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * s * s)); k /= k.sum()
    for ax in (0, 1):
        n = a.shape[ax]
        idx = np.clip(np.arange(-r, n + r), 0, n - 1)
        p = np.take(a, idx, ax)
        a = sum(w * np.take(p, np.arange(i, i + n), ax) for i, w in enumerate(k))
    return a


def glb(path):
    b = open(path, 'rb').read()
    n = int.from_bytes(b[12:16], 'little')
    js, base = json.loads(b[20:20 + n]), 28 + n

    def view(i):
        a = js['accessors'][i]
        v, t = js['bufferViews'][a['bufferView']], np.dtype(SIZE[a['componentType']])
        w = int(a['type'][-1]) if a['type'] != 'SCALAR' else 1
        q = np.ndarray((a['count'], w), t, b, base + v.get('byteOffset', 0) + a.get('byteOffset', 0), (v.get('byteStride', t.itemsize * w), t.itemsize))
        return q.astype(np.float32) / (np.iinfo(t).max if a.get('normalized') else 1)
    out = {}
    for m in js['meshes']:
        p = m['primitives'][0]
        out[m['name']] = {k: view(i) for k, i in p['attributes'].items()} | {'I': view(p['indices']).reshape(-1, 3).astype(int)}
    return out


def draw(P, U, I, leaf, alpha, to, w, h):
    """The nearest point of the mesh in each pixel (metres), and what it is of (1 leaf, 2 wood)."""
    z, at, of = np.full((h, w), -1e9), np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.uint8)
    X = P[:, 0] * to[0] + to[1]; Y = P[:, 1] * to[2] + to[3]
    for t in I:
        x, y = X[t], Y[t]
        x0, x1, y0, y1 = max(0, int(x.min())), min(w - 1, int(x.max()) + 1), max(0, int(y.min())), min(h - 1, int(y.max()) + 1)
        if x1 < x0 or y1 < y0: continue
        d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0])
        if abs(d) < 1e-6: continue
        gy, gx = np.mgrid[y0:y1 + 1, x0:x1 + 1] + 0.5
        b = ((gx - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (gy - y[0])) / d
        c = ((x[1] - x[0]) * (gy - y[0]) - (gx - x[0]) * (y[1] - y[0])) / d
        k = np.stack([1 - b - c, b, c], -1)
        m = k.min(-1) >= 0
        if leaf[t[0]]:
            uv = k @ U[t]
            m &= alpha[np.clip((uv[..., 1] * alpha.shape[0]).astype(int), 0, alpha.shape[0] - 1), np.clip((uv[..., 0] * alpha.shape[1]).astype(int), 0, alpha.shape[1] - 1)] > 100
        p = k @ P[t]
        s = slice(y0, y1 + 1), slice(x0, x1 + 1)
        m &= p[..., 2] > z[s]
        z[s][m], at[s][m], of[s][m] = p[..., 2][m], p[m], 1 if leaf[t[0]] else 2
    return z, at, of


def spread(a, there):
    """a, with the value of what is around where there is nothing."""
    out, w = a * there[..., None], there.astype(np.float64)
    for s in (2, 6, 18, 60):
        q, k = blur(out, s), blur(w, s)[..., None]
        f = (w[..., None] < 1e-3) & (k > 1e-3)
        out = np.where(f, q / np.maximum(k, 1e-6), out); w = np.where(f[..., 0], 1, w)
    return out


def cushions(name, mesh, far, alpha):
    """Of each place of the picture, two pixels wide: light from each sun and the sky, which way it faces."""
    turn = lambda a: np.stack([-a[:, 2], a[:, 1], a[:, 0]], 1) if name.endswith('2') else a
    P, leaf = turn(mesh['POSITION']), mesh['_TREE'][:, 2] > 0.7
    U = mesh['TEXCOORD_0'] * [1, -1] + [0, 1]
    x, y, w, h = CELLS[name]
    q, v = far['POSITION'], far['TEXCOORD_0']
    fx, fy = np.polyfit(q[:, 0], v[:, 0] * W - x, 1), np.polyfit(q[:, 1], (1 - v[:, 1]) * H - y, 1)
    z, at, of = draw(P, U, mesh['I'], leaf, alpha, (fx[0] / 2, fx[1] / 2, fy[0] / 2, fy[1] / 2), w // 2, h // 2)
    C, A = cards(P, mesh['I'][leaf[mesh['I']].all(1)])
    see = of > 0
    # (four pixels wide is enough)
    sel = np.zeros_like(see); sel[::2, ::2] = True; sel &= see
    Q = at[sel]
    D = np.stack([shade(Q, C, A, d, CUSHION) for d in [*SUNS, UP]], 1)
    L = np.exp(-1.2 * D / np.median(D, 0))
    N = np.zeros((len(Q), 3))
    for b in blocks(len(Q)):
        g = np.exp(-((C[None] - Q[b, None]) ** 2).sum(-1) / (2 * (0.42 * CUSHION) ** 2)) * A
        N[b] = Q[b] - (g @ C) / np.maximum(g.sum(1, keepdims=True), 1e-9)
    N /= 0.45 * CUSHION
    full = np.zeros((h // 2, w // 2, 8)); full[sel] = np.concatenate([L, N], 1)
    small, th = full[::2, ::2], sel[::2, ::2]
    small = blur(spread(small, th), 1.1)
    big = lambda a, k: np.asarray([np.asarray(Image.fromarray(a[..., i].astype(np.float32)).resize((w // k, h // k), Image.BICUBIC)) for i in range(a.shape[2])]).transpose(1, 2, 0)
    metre = abs(fx[0])
    return big(small, 1), of, metre, (lambda r: (r - fy[1]) / fy[0])(np.arange(h) + 0.5)


def main(out, show=None):
    path = lambda f: os.path.join(out, f)
    G = glb(path('trees.glb'))
    meshes(path('trees.glb'))
    alpha = np.asarray(Image.open(path('cards_col.webp')).convert('RGBA'))[..., 3]
    col, fn, fs = np.array(Image.open(path('far_col.webp')).convert('RGBA')), Image.open(path('far_nrm.jpg')), np.array(Image.open(path('far_sun.webp')).convert('RGBA'))
    q, nrm = fn.quantization, np.array(fn.convert('RGB'))
    for name, (x, y, w, h) in CELLS.items():
        F, of, metre, up = cushions(name, G['pine_0'], G[name + '_far'], alpha)
        c, s = col[y:y + h, x:x + w].astype(float), slice(y, y + h)
        a, rgb = c[..., 3] / 255, lin(c[..., :3] / 255)
        inside = strip(G[name + '_far'], x, y, w, h)
        crown = (up > LOW)[:, None]
        wood = (rgb[..., 0] > 1.02 * rgb[..., 1]) & (a > 0.3)
        needles = (a > 0.5) & ~wood
        # what is round each place, half a cushion wide
        round1 = blur(needles.astype(float), 0.16 * CUSHION * metre)
        # needles for the gaps and in front of the branches: those of another part of the crown
        src, ok = np.zeros_like(rgb), np.zeros(a.shape, bool)
        for dx, dy in ((37, 61), (-43, 29), (71, -47), (-29, -83), (9, 113), (-97, 5), (131, 67), (-13, 171)):
            r, m = np.roll(rgb, (dy, dx), (0, 1)), np.roll(needles, (dy, dx), (0, 1)) & ~ok
            src[m], ok = r[m], ok | m
        # (frayed as needles are: their own drawing, in light and dark)
        g0 = rgb @ [0.3, 0.6, 0.1]
        lum = blur(np.where(needles, g0, 0), 5) / np.maximum(blur(needles.astype(float), 5), 0.05)
        grain = np.where(needles, np.clip(g0 / np.maximum(lum, 1e-4) - 1, -0.9, 0.9), 0)
        fray = np.where(ok, np.roll(grain, (61, 37), (0, 1)), 0) + 0.5 * np.roll(blur(grain, 1.5) * 3, (29, -43), (0, 1))
        gap = crown & inside & (a < 0.5) & (round1 + 0.22 * np.clip(fray, -1, 1) > 0.58) & ok
        # (the trunk, in pieces: behind the cushions that are lit)
        trunk = wood & (blur(wood.astype(float), 0.055 * metre) > 0.75)
        piece = (np.sin(up * 2.9 + (1.7 if name == 'pine' else 0.4)) + 0.4 * np.sin(up * 7.1)) [:, None] + 0.9 * np.clip(fray, -1, 1) > 0.15
        hide = crown & wood & (round1 > 0.33) & ok & (~trunk | piece)
        new = np.where((gap | hide)[..., None], src * np.where(gap, 0.8, 0.9)[..., None], rgb)
        na = np.where(gap | hide, 1.0, a)
        # what is still bare inside the crown: brown in the shade, not orange
        left = crown & wood & ~hide
        new = np.where(left[..., None], new * [0.50, 0.56, 0.62], new)
        # which way they face
        n0 = nrm[s, x:x + w, :2] / 127.5 - 1
        n1 = np.clip(F[..., 5:7], -0.95, 0.95)
        k = (ROUND * (crown & ~left))[..., None]
        n = n0 * (1 - 0.6 * k) + n1 * k
        n /= np.maximum(1, np.linalg.norm(n, axis=-1, keepdims=True) / 0.97)
        nrm[s, x:x + w, :2] = np.clip((n + 1) * 127.5 + 0.5, 0, 255)
        # the light: by cushion, frayed by the needles, as much of it as before
        L = F[..., :5]
        old = np.asarray(Image.fromarray(fs).crop((x // 2, y // 2, (x + w) // 2, (y + h) // 2)).resize((w, h), Image.BILINEAR)).astype(float) / 255
        ink, was = (na > 0.5) & crown, (a > 0.5) & crown
        needle = np.where(needles, grain, np.roll(grain, (61, 37), (0, 1)))
        old_fine = old - blur(old, 0.12 * metre)
        res = old.copy()
        for j in range(4):
            sun = SUNS[j] / np.linalg.norm(SUNS[j])

            def lit(v, n, m):
                nl = np.concatenate([n, np.sqrt(np.maximum(0.03, 1 - (n ** 2).sum(-1, keepdims=True)))], -1) @ sun
                return (np.clip(1.5 * v * (0.62 + 0.93 * v), 0, 1) * (np.clip((nl + 0.3) / 1.3, 0, 1) + 0.33 * np.clip(-nl, 0, 1)))[m].mean()
            v = 0.62 * L[..., j] + 0.38 * L[..., 4]
            lo, hi = np.percentile(v[ink], [12, 88])
            v = np.clip((v - lo) / (hi - lo) + FRAY * needle + 0.35 * old_fine[..., j], 0, 1)
            v = ramp(0, 1, v) * 0.84 + 0.09
            p, r = 0.4, 1.25
            want = lit(old[..., j], n0, was)
            for _ in range(20):
                g = (p + r) / 2
                p, r = (g, r) if lit(np.clip(v ** (1 / g), 0, 1), n, ink) < want else (p, g)
            res[..., j] = np.where(crown, np.clip(v ** (1 / g), 0, 1), old[..., j])
            print(f'  {name} sun {j}: light {want:.3f} -> {lit(res[..., j], n, ink):.3f} (power {1 / g:.2f}), spread {old[..., j][was].std():.2f} -> {res[..., j][ink].std():.2f}')
        print(f'  {name}: {gap.sum()} points of gaps closed, {hide.sum()} of branches hidden, of {(a > 0.5).sum()}')
        col[s, x:x + w] = np.clip(np.concatenate([srgb(new), na[..., None]], -1) * 255 + 0.5, 0, 255)
        fs[y // 2:(y + h) // 2, x // 2:(x + w) // 2] = np.clip(np.asarray([np.asarray(Image.fromarray(res[..., i].astype(np.float32)).resize((w // 2, h // 2), Image.BOX)) for i in range(4)]).transpose(1, 2, 0) * 255 + 0.5, 0, 255)
    Image.fromarray(col, 'RGBA').save(path('far_col.webp.n'), 'WEBP', quality=93, alpha_quality=100, method=6, exact=True)
    Image.fromarray(nrm).save(path('far_nrm.jpg.n'), 'JPEG', qtables=q, subsampling=0, optimize=True)
    Image.fromarray(fs, 'RGBA').save(path('far_sun.webp.n'), 'WEBP', quality=93, alpha_quality=93, method=6, exact=True)
    for f in ('far_col.webp', 'far_nrm.jpg', 'far_sun.webp'):
        print(f, os.path.getsize(path(f)), '->', os.path.getsize(path(f + '.n')))
        os.replace(path(f + '.n'), path(f))


def meshes(path):
    """The light of the pine_0 and pine_1 of trees.glb, by cushion."""
    b = bytearray(open(path, 'rb').read())
    n = int.from_bytes(b[12:16], 'little')
    js, base = json.loads(b[20:20 + n]), 28 + n
    if js['asset'].get('extras', {}).get('pines'):
        sys.exit('trees.glb has them already')
    C = None
    for name in ('pine_0', 'pine_1'):
        p = next(m for m in js['meshes'] if m['name'] == name)['primitives'][0]

        def view(i):
            a = js['accessors'][i]
            v, t = js['bufferViews'][a['bufferView']], np.dtype(SIZE[a['componentType']])
            w = int(a['type'][-1]) if a['type'] != 'SCALAR' else 1
            return np.ndarray((a['count'], w), t, b, base + v.get('byteOffset', 0) + a.get('byteOffset', 0), (v.get('byteStride', t.itemsize * w), t.itemsize))
        at = p['attributes']
        P, T, S, I = view(at['POSITION']), view(at['_TREE']), view(at['_SUN']), view(p['indices']).reshape(-1, 3).astype(int)
        leaf = T[:, 2] > 178
        if C is None:
            C, A = cards(P, I[leaf[I].all(1)])
        wood = (T[:, 2] < 128) & (P[:, 1] > LOW)
        L = np.zeros((len(P), 5))
        on = leaf | wood
        D = np.stack([shade(P[on], C, A, d, CUSHION) for d in [*SUNS, UP]], 1)
        L[on] = np.exp(-1.2 * D / np.median(D, 0))
        s0, o0 = S / 255.0, T[:, 0] / 255.0
        for k, much in ((leaf, 1.0), (wood, 0.8)):
            for j in range(5):
                v = L[k, 4] if j == 4 else 0.62 * L[k, j] + 0.38 * L[k, 4]
                lo, hi = np.percentile(v, [12, 88])
                v = ramp(0, 1, (v - lo) / (hi - lo))
                old = o0[k] if j == 4 else s0[k, j]
                v = as_much(v * (0.55 if j == 4 else 0.9) + old * (0.45 if j == 4 else 0.1), old * much, (lambda x: x) if j == 4 else seen_as)
                if j == 4: T[k, 0] = np.round(v * 255).astype(np.uint8)
                else: S[k, j] = np.round(v * 255).astype(np.uint8)
        print(f'  {name}: sun {s0[leaf].std():.2f} -> {(S[leaf] / 255).std():.2f}, sky {o0[leaf].std():.2f} -> {(T[leaf, 0] / 255).std():.2f}')
    js['asset'].setdefault('extras', {})['pines'] = 1
    j = json.dumps(js, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    with open(path + '.n', 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(b) - base))
        f.write(struct.pack('<II', len(j), 0x4E4F534A) + j)
        f.write(struct.pack('<II', len(b) - base, 0x004E4942) + bytes(b[base:]))
    os.replace(path + '.n', path)


def strip(far, x, y, w, h):
    """What the strip of the picture covers."""
    v = far['TEXCOORD_0'] * [W, -H] + [-x, H - y]
    m = np.zeros((h, w), bool)
    gy, gx = np.mgrid[0:h, 0:w] + 0.5
    for t in far['I']:
        (x0, y0), (x1, y1), (x2, y2) = v[t]
        d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        b = ((gx - x0) * (y2 - y0) - (x2 - x0) * (gy - y0)) / d
        c = ((x1 - x0) * (gy - y0) - (gx - x0) * (y1 - y0)) / d
        m |= (b >= 0.01) & (c >= 0.01) & (b + c <= 0.99)
    return m


if __name__ == '__main__':
    main(sys.argv[1])
