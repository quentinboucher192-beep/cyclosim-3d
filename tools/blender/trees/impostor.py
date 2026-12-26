# impostor.py <work dir> <assets dir> [kind,...]
# The pictures of the distant trees, taken from the detailed meshes, without
# any light in them (raster.py), so that the game's sun and sky shade them:
#   far_col.webp  colour, coverage in alpha
#   far_nrm.jpg   R, G = normal (to the right, up; the rest is toward the eye)
#   far_sun.webp  share of the sun that reaches each place with the sun on the
#                 right (R), behind the viewer (G), on the left (B), behind the
#                 tree (A): the tree shades itself, wherever the sun is;
#                 divided by 1.5, so that a gain can bring it over 1
#                 (a first one, soft: sunmap.py makes it again, sharper)
# Trees: 512 x 1024 pixels each, and 1024 x 1024 for the oak, as wide as it is
# tall; the two shrubs: 512 x 512, one above the other. The pixels are square:
# the graphics card chooses a size of the texture for both directions, and
# would blur the one that has fewer of them.
# A picture must look like the light mesh whose place it takes: its colours,
# its share of the sun and its coverage are fitted to that mesh, with the light
# of the shaders (lit() and skylit() in raster.py).
import sys, os, json
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import minimize
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from raster import Tree, srgb, lit, skylit, share, ramp, thin
from plant import SUNS, least_over
from atlas import spread

WORK, OUT = sys.argv[1], sys.argv[2]
SS = 4
CELLS = {'spruce': (0, 0, 512, 1024), 'pine': (512, 0, 512, 1024), 'oak': (1024, 0, 1024, 1024), 'birch': (2048, 0, 512, 1024), 'hornbeam': (2560, 0, 512, 512), 'box': (2560, 512, 512, 512)}
W, H = 3072, 2048
# The same plants seen from their right side, under the others: two pictures of
# each kind. Nothing new to draw near the eye: their mesh is turned as much.
CELLS.update({k + '2': (x, y + 1024, w, h) for k, (x, y, w, h) in list(CELLS.items())})
PAD = 8
R, U, B = np.eye(3, dtype=np.float32)


def facing(work, name, lod):
    """The mesh of a picture: for the second ones, turned to show its right side."""
    t = Tree(work, name.rstrip('2'), lod)
    if name.endswith('2'):
        for k in ('P', 'N', 'tri_n'):
            a = getattr(t, k)
            setattr(t, k, np.stack([-a[:, 2], a[:, 1], a[:, 0]], 1))
        t.S = t.S[:, [3, 0, 1, 2]]
    return t


def outline(alpha, window, base, rows=7):
    """A strip of quads round the tree, as narrow as it can be: far fewer
    transparent pixels to draw than a rectangle. The last quad is the foot of
    the tree, under the foliage, that starts at the height `base`."""
    h, w = alpha.shape
    x0, y0, x1, y1 = window
    ink = alpha > 0.04
    Y, L, Q = [], [], []
    for r in range(h):
        c = np.nonzero(ink[r])[0]
        if len(c):
            for y in (r, r + 1):
                Y.append(y1 - (y1 - y0) * y / h)
                L.append(x0 + (x1 - x0) * (c[0] - 1) / w)
                Q.append(x0 + (x1 - x0) * (c[-1] + 2) / w)
    Y, L, Q = np.array(Y), np.array(L), np.array(Q)
    lo, hi = max(y0, Y.min()), min(y1, Y.max())
    tree = base > y0 + 0.5
    k = np.array(([lo] if tree else []) + list(np.linspace(base if tree else lo, hi, rows + (not tree))))
    area = lambda k: np.convolve(np.diff(k), [0.5, 0.5])

    def strip(k):
        c = area(k)
        r, l = least_over(Y, Q, k, c, None), least_over(Y, -L, k, c, None)
        return None if r is None or l is None else (float(c @ (r + l)), -l, r)
    # the heights of the rows: moved while it helps
    best, step = strip(k), (hi - lo) / rows / 3
    while step > 0.02 * (hi - lo) / rows:
        better = False
        for i in range(1, len(k) - 1):
            for s in (-step, step):
                q = k.copy()
                q[i] += s
                if np.diff(q).min() < 0.03 * (hi - lo):
                    continue
                g = strip(q)
                if g and g[0] < best[0] - 1e-4:
                    k, best, better = q, g, True
        step *= 1 if better else 0.5
    P = np.array([(x, y, 0.0) for y, a, b in zip(k, best[1], best[2]) for x in (a, b)], np.float32)
    UV = np.stack([(P[:, 0] - x0) / (x1 - x0), (P[:, 1] - y0) / (y1 - y0)], 1)
    I = [q for r in range(len(k) - 1) for a in (r * 2,) for q in (a, a + 1, a + 3, a, a + 3, a + 2)]
    return P, UV.astype(np.float32), np.array(I, np.uint32), best[0]


ANGLES = (-0.7, -0.5, -0.3, 0.3, 0.5, 0.7, 1.0)


def bulge(t):
    return np.sqrt(1 + 1.5 * t * t) - 1


def follow(name, t1, alpha, window, base, crown):
    """What makes the picture cover the same place as the light mesh, when one
    takes the place of the other: a crown is deep as well as wide, and on a
    slope, seen from above or from below, it looks taller than its picture.
    Returns the width factor, and for the heights `base` and `crown` (bottom
    and top of the foliage): the shift at the level of the eye, then A and B,
    for a shift of A * bulge(t) + B * t (t = tangent of the angle, + = seen
    from above)."""
    h, w = alpha.shape
    x0, y0, x1, y1 = window
    px, ss, m = 160 / y1, 3, y1 * (0.35 if y1 < 6 else 0.22)
    X0, X1, Y0, Y1 = x0 - 0.1 * y1, x1 + 0.1 * y1, y0 - m, y1 + m
    nx, ny = int((X1 - X0) * px), int((Y1 - Y0) * px)
    gx, gy = X0 + (np.arange(nx) + 0.5) / px, Y1 - (np.arange(ny) + 0.5) / px
    soft = gaussian_filter(alpha, (h / (y1 - y0) / px / 2.5, w / (x1 - x0) / px / 2.5))
    row = gy > -0.3  # (the rest is in the ground)

    def picture(wide, low, top):
        k, d = knots(window, base, crown, low, top)
        y = np.interp(gy, k + d, k, left=y0 - 9, right=y1 + 9)
        yy, xx = (y1 - y) / (y1 - y0) * h - 0.5, (gx / wide - x0) / (x1 - x0) * w - 0.5
        return map_coordinates(soft, [np.repeat(yy[:, None], nx, 1), np.repeat(xx[None], ny, 0)], order=1, cval=0)

    def fit(t, wide=None):
        n = np.hypot(1, t)
        tri = t1.draw(R, np.array([0, 1, -t], np.float32), np.array([0, t / n, 1 / n], np.float32), (X0, Y0, X1, Y1), nx * ss, ny * ss)[1]
        want = gaussian_filter((tri >= 0).reshape(ny, ss, nx, ss).mean((1, 3)), 0.6)
        off = lambda q: np.abs(want - picture(wide or 1 + q[2] * 0.1, q[0], q[1]))[row].sum() / want[row].sum()
        best = None
        for s in (0, 0.05, 0.1):
            q0 = np.array([-s * y1, s * y1, 0][:2 if wide else 3])
            r = minimize(off, q0, method='Nelder-Mead', options={'initial_simplex': q0 + np.vstack([0 * q0, np.diag([0.03 * y1, 0.03 * y1, 0.3][:len(q0)])]), 'xatol': 1e-3, 'fatol': 1e-4})
            if best is None or r.fun < best.fun:
                best = r
        return best.x, off(0 * q0), best.fun
    (low0, top0, k), e0, e1 = fit(0)
    wide = 1 + k * 0.1
    q = [fit(t, wide) for t in ANGLES]
    t = np.array(ANGLES)
    ab = np.linalg.lstsq(np.stack([bulge(t), t], 1), np.array([x[0] for x in q]) - (low0, top0), rcond=None)[0]
    print(f"    as the light mesh: width x{wide:.3f}, low {low0:+.2f} {ab[:, 0].round(2)}, top {top0:+.2f} {ab[:, 1].round(2)}; error {np.mean([x[1] for x in q]):.2f} -> {np.mean([x[2] for x in q]):.2f}")
    return wide, (low0, *ab[:, 0]), (top0, *ab[:, 1])


def knots(window, base, crown, low, top):
    """The heights between which the shift changes, and the shift there: none
    at the foot of a trunk, `low` at the bottom of the foliage, `top` at its
    top (and a bit more above)."""
    y0, y1 = window[1], window[3]
    up = top + (top - low) * (y1 - crown) / (crown - max(base, y0))
    k, d = [y0, base, crown, y1], [0, low, top, up]
    if base <= y0:
        k, d = [y0, crown, y1], [low, top, up]
    return np.array(k), np.array(d)


def picture_light(a, c, n, sun, sky):
    """The texels of a picture as its shader sees them, for lit() and skylit()."""
    m = a > 0.05
    xy = n[m][:, :2]
    N = np.concatenate([xy, np.sqrt(np.maximum(0.03, 1 - (xy ** 2).sum(1, keepdims=True)))], 1)
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    q = c[m]
    leaf = ramp(0, 0.25, (q[:, 1] - np.maximum(q[:, 0], q[:, 2])) / np.maximum(q[:, 1], 1e-3) + 0.05)
    return dict(rgb=q, N=N, leaf=leaf, thin=thin(q), w=a[m], sun=sun[m], sky=sky[m])


def mean_of(c, w):
    return (c * w[:, None]).sum(0) / w.sum()


ROUND = [(np.cos(a) * 0.80, 0.60, np.sin(a) * 0.80) for a in np.radians(np.arange(0, 360, 30))]


def fit_light(name, p, t1, window):
    """Gains (colour; sun from each side) with which the picture has the tone
    of the light mesh: under the sky, and under a sun from any side."""
    h = 700
    s = t1.shade(*t1.draw(R, U, B, window, int(h * (window[2] - window[0]) / (window[3] - window[1])), h))
    grey = np.array([0.3, 0.6, 0.1])
    q = s['P'][:, 1] > 0.3
    s = {k: v[q] for k, v in s.items() if k != 'mask'}
    one = np.ones(len(s['ao']), np.float32)
    k = float((mean_of(skylit(s, s['ao']), one) / mean_of(skylit(p, p['sky']), p['w'])) @ grey)
    p['rgb'] = p['rgb'] * k
    # the sun: what is left once the light that fills the crown is taken away
    want, base, each = [], [], []
    for L in np.array(ROUND):
        v = share(s['sun'], R, B, L)
        want.append(mean_of(lit(s, L, B, v, s['ao'] * s['card']), one) @ grey)
        fill = mean_of(lit(p, L, B, 0 * p['w'], p['sky']), p['w']) @ grey
        x = np.array([L[0], L[2]]) / np.hypot(L[0], L[2])
        k4 = np.append(np.maximum(x, 0) ** 2, np.maximum(-x, 0) ** 2)
        each.append([k4[j] * (mean_of(lit(p, L, B, p['sun'][:, j], p['sky']), p['w']) @ grey - fill) for j in range(4)])
        base.append(fill)
    want, base, each = np.array(want), np.array(base), np.array(each)
    g = np.linalg.lstsq(each / want[:, None], (want - base) / want, rcond=None)[0]
    off = (base + each @ g) / want - 1
    print(f'    as bright as the light mesh: colour x{k:.2f}, sun x{g.round(2)}, then within {np.abs(off).max() * 100:.0f} % for every sun')
    return k, np.clip(g, 0.3, 1.5)


def main():
    only = sys.argv[3].split(',') if len(sys.argv) > 3 else None
    col, alp = np.zeros((H, W, 3), np.float32), np.zeros((H, W), np.float32)
    nrm, sun = np.full((H, W, 3), 0.5, np.float32), np.zeros((H, W, 4), np.float32)
    for name, (cx, cy, w, h) in CELLS.items():
        if only and name not in only:
            continue
        t, t1 = facing(WORK, name, 0), facing(WORK, name, 1)
        # the picture just around the tree
        zb, tri, *_ = t.draw(R, U, B, (-10, -0.35, 10, 24), 1000, 1218)
        ys, xs = np.nonzero(tri >= 0)
        xa, xb, top = xs.min() / 50 - 10, (xs.max() + 1) / 50 - 10, 24 - ys.min() / 50.0205
        iw, ih = w - 2 * PAD, h - 2 * PAD
        wide, tall = xb - xa + 0.08, top + 0.41
        wide, tall = max(wide, tall * iw / ih), max(tall, wide * ih / iw)
        win = ((xa + xb - wide) / 2, -0.35, (xa + xb + wide) / 2, tall - 0.35)
        s = t.shade(*t.draw(R, U, B, win, iw * SS, ih * SS))
        m = s['mask']
        down = lambda x: x.reshape(ih, SS, iw, SS, *x.shape[2:]).mean((1, 3))

        def layer(v):
            full = np.zeros((ih * SS, iw * SS) + v.shape[1:], np.float32)
            full[m] = v
            return down(full)
        a = down(m.astype(np.float32))
        k = 1 / np.maximum(a, 1e-3)[..., None]
        c, seen, sky = layer(s['rgb']) * k, layer(s['sun']) * k, layer(s['ao'][:, None])[..., 0] * k[..., 0]
        n = layer(s['N']) * k
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-4)
        # (not the grass at the foot of the trunk)
        foliage = t.P[t.leaf & (np.abs(t.T[:, 2] - 0.6) > 0.05) & (t.P[:, 1] > 0.4), 1]
        base, crown = np.quantile(foliage, (0.005, 0.98))
        if base < 0.9:
            base = win[1]  # down to the ground
        print(f'  {name}')
        # as much sky through it as through the light mesh
        cover = lambda q: (t1.draw(R, U, B, win, q, round(q * ih / iw))[1] >= 0).mean()
        want, have = cover(900), a.mean()
        g = 1.0
        for _ in range(30):
            g *= 1 + 1.2 * ((a ** g).mean() / want - 1)
        aa = np.where(a > 0.02, a ** g, a)
        # the light of the sky, from the mean share of the sun that is stored
        lum = seen.mean(-1)
        q = a > 0.5
        A = np.stack([np.ones(q.sum()), lum[q]], 1)
        f = np.linalg.lstsq(A, sky[q], rcond=None)[0]
        guess = np.clip(f[0] + f[1] * lum, 0, 1)
        print(f'    covers {have:.3f}, the light mesh {want:.3f}: alpha ^ {g:.2f}; sky = {f[0]:.2f} + {f[1]:.2f} x sun, off by {np.abs(guess - sky)[q].mean():.2f}')
        kc, gs = fit_light(name, picture_light(aa, c, n, seen, guess), t1, win)
        c, a = c * kc, aa
        seen4 = np.clip(seen * gs / 1.5, 0, 1)
        # (the shader only knows the shares with their gains)
        lum = (seen4 * 1.5).mean(-1)
        f = np.linalg.lstsq(np.stack([np.ones(q.sum()), lum[q]], 1), sky[q], rcond=None)[0]
        c, n, seen4 = spread(c, a), spread(n * 0.5 + 0.5, a), spread(seen4, a)
        x, y = cx + PAD, cy + PAD
        col[y:y + ih, x:x + iw], alp[y:y + ih, x:x + iw], nrm[y:y + ih, x:x + iw], sun[y:y + ih, x:x + iw] = c, a, n, seen4
        G, UV, I, area = outline(a, win, base)
        # its size and shape next to the light mesh, from any height
        wide, low, high = follow(name, t1, a, win, base, crown)
        shift = [np.interp(G[:, 1], *knots(win, base, crown, *z)) for z in zip(low, high)]
        G[:, 0] *= wide
        G[:, 1] += shift[0]
        # (the depth of a crown: how far from the trunk the light comes in)
        G[:, 2] = 0.75 * (xb - xa) * wide
        warp = np.concatenate([np.stack(shift[1:], 1), np.tile(f, (len(G), 1))], 1).astype(np.float32)
        UV = np.stack([(x + UV[:, 0] * iw) / W, 1 - (y + (1 - UV[:, 1]) * ih) / H], 1).astype(np.float32)
        lm = (a > 0.5) & (c[..., 1] > c[..., 0] * 1.05)
        ref = srgb(c[lm].mean(0)) * 255
        lowest = float(np.quantile(foliage[foliage > 0.45], 0.002))
        z0, z1 = (float(np.load(os.path.join(WORK, f"{name.rstrip('2')}_{q}.npz"))['m2']) for q in (0, 1))
        info = {'width': round(float(xb - xa), 2), 'height': round(float(top), 2), 'low': round(lowest if base > win[1] else 0.0, 2), 'ref': [round(float(z), 1) for z in ref], 'm2': [round(z0, 1), round(z1, 1), round(float(area), 1)]}
        np.savez_compressed(os.path.join(WORK, name + '_far.npz'), P=G, U=UV, I=I, W=warp)
        json.dump(info, open(os.path.join(WORK, name + '_far.json'), 'w'))
        print(f"    {info}, opaque share of its quads {a.mean() * iw * ih / (area / ((win[2] - win[0]) * (win[3] - win[1])) * iw * ih):.2f}", flush=True)
    os.makedirs(OUT, exist_ok=True)
    col = spread(col, np.maximum(alp, (col.sum(-1) > 0) * 0.6))
    Image.fromarray((np.clip(np.dstack([srgb(col), alp]), 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(OUT, 'far_col.webp'), quality=88, alpha_quality=90, method=6, exact=True)
    Image.fromarray((np.clip(nrm, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'far_nrm.jpg'), quality=88, subsampling=0, optimize=True)
    small = sun.reshape(H // 4, 4, W // 4, 4, 4).mean((1, 3))
    Image.fromarray((np.clip(small, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(OUT, 'far_sun.webp'), quality=88, alpha_quality=92, method=6, exact=True)
    print({f: os.path.getsize(os.path.join(OUT, f)) // 1024 for f in ('far_col.webp', 'far_nrm.jpg', 'far_sun.webp')}, 'kB')


if __name__ == '__main__':
    main()
