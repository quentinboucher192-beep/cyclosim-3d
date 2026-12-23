# grow.py <work dir> [kind,...]
# Grows the six plants: for each kind a detailed mesh (<kind>_0) and a light
# one (<kind>_1), y up, metres, foot of the trunk at the origin, made of wood
# (tubes) and foliage cards (sprays.py, clumps.py). pack.py puts them in
# trees.glb. Vertex data:
#   POSITION, NORMAL  (foliage: the mean direction the light comes from at that
#                 place of the crown, not the normal of the card)
#   TEXCOORD_0    cards: in the card atlas; wood: u = turns of bark round the
#                 trunk / 8, v = metres along it / 32
#   _TREE         light from the sky; freedom to move in the wind; over 0.5 =
#                 foliage (1: a spray, 0.8: a clump, 0.6: the plants at the
#                 foot), under: column 0-3 of the bark texture / 255; cards: a
#                 random number, wood: 1 = the bark of the trunk .. 0 = that of
#                 the twigs
#   _SUN          share of the sun that gets there through the crown, with the
#                 sun on the right, behind the viewer, on the left, behind the
#                 tree: a tree shades itself in the same way as a mesh, as a
#                 light mesh and as a picture, with or without shadow maps
#   _OUT          how far the crown goes toward each of these suns (x 16 m / 255)
# The light mesh is chosen card by card, so that it covers what the detailed
# one covers, seen from fifteen sides.
import sys, os, json, math
import numpy as np
import numba as nb
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import plant
from plant import PICS, UP, TAU, unit, mix, perp, polar, density, sky_light, sun_light, card_points, card_samples, kind_of, turning, SUNS
from species import GROW, SEED
from raster import Tree, axes, share, lit, skylit

WORK = sys.argv[1] if len(sys.argv) > 1 else '.'
ONLY = sys.argv[2].split(',') if len(sys.argv) > 2 else None

# wood: the thinnest branch that is drawn (radius, m); sides: by radius; tol:
# how far a bend may be cut (m, share of the radius; m for the twigs); bare:
# m2 seen of a thinner branch that the light mesh keeps; full, raster: m2 of
# cards of the detailed and of the light mesh; wide: the sprays of the light one;
# veil, veil1: m2 of sprays added in front of the trunk, in each of the two
SPECS = {
    'spruce': dict(tris=(8950, 1980), wood=[dict(least=0.004, sides=[(0.10, 11), (0.04, 7), (0.02, 5), (0, 3)], tol=(0.03, 0.2, 0.06)), dict(least=0.05, sides=[(0, 6)], tol=(0.08, 0.5, 0.08))],
                   fill=0, full=800, veil=120, raster=620, veil1=110, bare=0.12, wide=1.12, foot=(18, 0.42), pads=(0, 0), big=False),
    'pine': dict(tris=(8950, 1980), wood=[dict(least=0.004, sides=[(0.10, 11), (0.05, 7), (0.028, 5), (0.016, 4), (0, 3)], tol=(0.04, 0.6, 0.07)), dict(least=0.030, sides=[(0.12, 7), (0, 3)], tol=(0.10, 0.8, 0.1))],
                 fill=0, full=600, raster=430, bare=0.06, wide=1.15, foot=(18, 0.36)),
    'oak': dict(tris=(8950, 1980), wood=[dict(least=0.006, sides=[(0.17, 12), (0.10, 8), (0.055, 6), (0.030, 5), (0.018, 4), (0, 3)], tol=(0.045, 0.7, 0.19)), dict(least=0.055, sides=[(0.18, 8), (0.08, 5), (0, 3)], tol=(0.15, 1.0, 0.2))],
                fill=0, full=1380, raster=1100, bare=0.065, wide=1.26, foot=(24, 0.55)),
    'birch': dict(tris=(8950, 1980), wood=[dict(least=0.0035, sides=[(0.05, 10), (0.018, 4), (0, 3)], tol=(0.045, 0.4, 0.07)), dict(least=0.024, sides=[(0.05, 6), (0, 3)], tol=(0.12, 1.0, 0.16))],
                  fill=0, full=500, raster=430, bare=0.09, wide=1.0, foot=(16, 0.26)),
    'hornbeam': dict(tris=(6200, 1700), wood=[dict(least=0.0070, sides=[(0.02, 5), (0.012, 4), (0, 3)], tol=(0.03, 0.8, 0.04)), dict(least=0.016, sides=[(0, 3)], tol=(0.06, 0.8, 0.06))],
                     fill=30, deep=(0.45, 0.80), full=112, raster=92, bare=0.008, wide=1.14, foot=(14, 0.75), sky=0.02, span=1.2),
    'box': dict(tris=(5600, 1500), wood=[dict(least=0.0055, sides=[(0.012, 4), (0, 3)], tol=(0.025, 0.8, 0.03)), dict(least=0.012, sides=[(0, 3)], tol=(0.06, 0.8, 0.06))],
                fill=24, deep=(0.45, 0.80), full=36, raster=30, bare=0.003, wide=1.12, foot=(12, 0.65), sky=0.01, span=0.8),
}
CENTRE = {'spruce': 6.5, 'pine': 9.5, 'oak': 7.6, 'birch': 7.0, 'hornbeam': 1.3, 'box': 0.45}
# seen from: azimuth, height (degrees), weight. The side of the picture (0)
# counts more: a tree turns it to the camera when it comes
VIEWS = [(0, 2, 2.0), (45, 2, 1.4), (-45, 2, 1.4), (90, 2, 1.0), (-90, 2, 1.0), (135, 2, 0.9), (-135, 2, 0.9), (180, 2, 1.0),
         (20, 28, 0.6), (110, 28, 0.5), (200, 28, 0.5), (290, 28, 0.5), (0, -22, 0.8), (120, -22, 0.5), (240, -22, 0.5)]


# ------------------------------------------------- what the cards cover ---
class Coverage:
    """How much of the sky is hidden, seen from the VIEWS, in cells."""

    def __init__(self, P, cell, views=VIEWS):
        self.cell, self.v, n = cell, [], 0
        for az, el, w in views:
            r, u, b = axes(az, el)
            x, y = P @ r, P @ u
            m = cell * 3
            x0, y0 = x.min() - m, y.min() - m
            W, H = int(math.ceil((x.max() + m - x0) / cell)), int(math.ceil((y.max() + m - y0) / cell))
            self.v.append((r, u, b, x0, y0, W, H, n, w))
            n += W * H
        self.n = n
        self.weight = np.concatenate([np.full(v[5] * v[6], v[8], np.float32) for v in self.v])
        self.R = np.array([v[0] for v in self.v], np.float32)
        self.U = np.array([v[1] for v in self.v], np.float32)
        self.B = np.array([v[2] for v in self.v], np.float32)
        self.O = np.array([(v[3], v[4]) for v in self.v], np.float32)
        self.S = np.array([(v[5], v[6], v[7]) for v in self.v], np.int64)

    def of(self, tree, leaves=False, k=5):
        """Transmittance: 1 = sky, 0 = hidden; or 1 = sky and bare wood, 0 =
        hidden by leaves."""
        out = np.empty(self.n, np.float32)
        for r, u, b, x0, y0, W, H, n, _ in self.v:
            tri = tree.draw(r, u, b, (x0, y0, x0 + W * self.cell, y0 + H * self.cell), W * k, H * k)[1]
            m = tree.card[tri] & (tri >= 0) if leaves else tri >= 0
            out[n: n + W * H] = 1 - m.reshape(H, k, W, k).mean((1, 3))[::-1].ravel()
        return out

    def depth(self, tree, k=5):
        """Where the wood is, for the leaves that would be behind it."""
        out = np.empty(self.n, np.float32)
        for r, u, b, x0, y0, W, H, n, _ in self.v:
            zb, tri, *_ = tree.draw(r, u, b, (x0, y0, x0 + W * self.cell, y0 + H * self.cell), W * k, H * k)
            m = (tri >= 0).reshape(H, k, W, k)
            z = np.where(m, zb.reshape(H, k, W, k), 0).sum((1, 3)) / np.maximum(m.sum((1, 3)), 1)
            out[n: n + W * H] = np.where(m.mean((1, 3)) > 0.5, z, -1e9)[::-1].ravel()
        return out

    def visible(self, tree, cards, k=4):
        """Pixels of each card that are seen, weighted."""
        out = np.zeros(cards.max() + 2)
        for r, u, b, x0, y0, W, H, n, w in self.v:
            tri = tree.draw(r, u, b, (x0, y0, x0 + W * self.cell, y0 + H * self.cell), W * k, H * k)[1]
            c = cards[tri[tri >= 0]]
            out += np.bincount(c + 1, minlength=len(out)) * w
        return out[1:]

    def split(self, a):
        return [a[n: n + W * H].reshape(H, W) for _, _, _, _, _, W, H, n, _ in self.v]


def spots(c, cell):
    """The leaves of a card as points: places, normals, m2 each."""
    p = PICS[c['spray']]
    k = c['scale']
    a = p.tiny(round(cell * 0.8 / k, 2) or 0.01)
    n, m = a.shape
    ys = p.y0 + (np.arange(n) + 0.5) / n * p.h
    xs = p.x0 + (np.arange(m) + 0.5) / m * p.w
    ya, yb = c['span']
    sp = c['spine']
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(sp, axis=0), axis=1))])
    s = ya + (yb - ya) * s / s[-1]
    q = np.stack([np.interp(ys, s, sp[:, i]) for i in range(3)], 1)
    d = np.gradient(q, axis=0) if n > 1 else np.tile(sp[-1] - sp[0], (1, 1))
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    nn = np.cross(c['side'], d)
    f = c['fold']
    sg = -1 if c['flip'] else 1
    P = q[:, None] + c['side'] * (xs * k * sg * math.cos(f))[None, :, None] - nn[:, None] * (np.abs(xs) * k * math.sin(f))[None, :, None]
    N = np.repeat(nn[:, None], m, 1)
    keep = (a > 0.04) & ((ys >= ya) & (ys <= yb))[:, None]
    return P[keep], N[keep], a[keep] * (p.w * k / m) * (p.h * k / n)


@nb.njit(cache=True, fastmath=True)
def splat(P, N, A, start, lo, hi, R, U, B, O, S, cell, total, D):
    """What each candidate hides in each view: (cell, share) lists. D: depth
    of the wood, which hides what is behind it."""
    nc = len(start) - 1
    nv = R.shape[0]
    tmp = np.zeros(total, np.float32)
    idx, val = [], []
    off = np.zeros(nc + 1, np.int64)
    touched = np.zeros(200000, np.int64)
    cnt = 0
    for c in range(nc):
        for v in range(nv):
            nt = 0
            W, H, base = S[v, 0], S[v, 1], S[v, 2]
            for i in range(start[c], start[c + 1]):
                f = abs(N[i, 0] * B[v, 0] + N[i, 1] * B[v, 1] + N[i, 2] * B[v, 2])
                g = (f - lo[c]) / (hi[c] - lo[c])
                if g <= 0:
                    continue
                f *= 1 if g > 1 else g * g * (3 - 2 * g)
                x = (P[i, 0] * R[v, 0] + P[i, 1] * R[v, 1] + P[i, 2] * R[v, 2] - O[v, 0]) / cell - 0.5
                y = (P[i, 0] * U[v, 0] + P[i, 1] * U[v, 1] + P[i, 2] * U[v, 2] - O[v, 1]) / cell - 0.5
                a = A[i] * f / (cell * cell)
                z = P[i, 0] * B[v, 0] + P[i, 1] * B[v, 1] + P[i, 2] * B[v, 2]
                ix, iy = int(math.floor(x)), int(math.floor(y))
                fx, fy = x - ix, y - iy
                for q in range(4):
                    jx, jy = ix + (q & 1), iy + (q >> 1)
                    if jx < 0 or jy < 0 or jx >= W or jy >= H:
                        continue
                    w = a * (fx if q & 1 else 1 - fx) * (fy if q >> 1 else 1 - fy)
                    k = base + jy * W + jx
                    if z < D[k]:
                        continue
                    if tmp[k] == 0 and nt < 200000:
                        touched[nt] = k
                        nt += 1
                    tmp[k] += w
            for j in range(nt):
                k = touched[j]
                if tmp[k] > 0.015:
                    idx.append(k)
                    val.append(min(0.985, tmp[k]))
                    cnt += 1
                tmp[k] = 0
        off[c + 1] = cnt
    return np.array(idx, np.int32), np.array(val, np.float32), off


@nb.njit(cache=True, fastmath=True)
def choose(idx, val, off, cost, tris, T, T0, W, budget_t, budget_r, area, least, over, branch, after, there):
    """Takes the candidates one by one: at each step the one that brings what
    is hidden closest to what should be, for the smallest price. branch: the
    number of the branch a card shows; after: only once another picture of the
    same branch is there (there: by number)."""
    nc = len(off) - 1
    left = np.ones(nc, np.bool_)
    out = []
    t, r = 0, 0.0
    while True:
        best, bj = 0.0, -1
        for j in range(nc):
            if not left[j] or t + tris[j] > budget_t or r + area[j] > budget_r or (after[j] and not there[branch[j]]):
                continue
            g = 0.0
            for i in range(off[j], off[j + 1]):
                k = idx[i]
                a = T[k] - T0[k]
                b = T[k] * (1 - val[i]) - T0[k]
                w = W[k]
                g += w * ((a * a if a > 0 else over * a * a) - (b * b if b > 0 else over * b * b))
            g /= cost[j]
            if g > best:
                best, bj = g, j
        if bj < 0 or best < least:
            break
        left[bj] = False
        there[branch[bj]] = True
        out.append(bj)
        t += tris[bj]
        r += area[bj]
        for i in range(off[bj], off[bj + 1]):
            T[idx[i]] *= 1 - val[i]
    return np.array(out, np.int64), best


def select(cov, cand, T, T0, tris, raster, least=0.0, w_tri=0.10, over=1.6, D=None, wood=2.0, have=()):
    """The cards of `cand` that turn the transmittance T into T0 best (what
    must hide the wood, D, counts more: a trunk is seen at once). have: the
    cards that are there already."""
    Ps, Ns, As, start = [], [], [], [0]
    for c in cand:
        P, N, A = spots(c, cov.cell)
        Ps.append(P)
        Ns.append(N)
        As.append(A)
        start.append(start[-1] + len(P))
    f = lambda x: np.concatenate(x).astype(np.float32)
    idx, val, off = splat(f(Ps), f(Ns), f(As), np.array(start), *turning([kind_of(c) for c in cand]), cov.R, cov.U, cov.B, cov.O, cov.S, cov.cell, cov.n, np.full(cov.n, -1e9, np.float32) if D is None else D)
    area = np.array([c['m2'] for c in cand], np.float32)
    nt = np.array([c['nt'] for c in cand], np.int64)
    # a clump that comes out of the outline is a dark pad in the sky, and one
    # that fills a hole of the crown a ball that floats there: never taken,
    # whatever they hide elsewhere
    out = np.concatenate([(gaussian_filter(1 - a, (0.45 if cov.cell > 0.1 else 0.18) / cov.cell) < 0.42).ravel() for a in cov.split(T0)])
    view = np.repeat(np.arange(len(cov.S)), np.diff(np.append(cov.S[:, 2], cov.n)))
    for j, c in enumerate(cand):
        if c.get('big') and off[j + 1] > off[j]:
            i, v = idx[off[j]:off[j + 1]], val[off[j]:off[j + 1]]
            each = np.bincount(view[i], v, len(cov.S))
            hole = np.bincount(view[i], v * (T0[i] > 0.45), len(cov.S))
            if v[out[i]].sum() > 0.02 * v.sum() or (hole / np.maximum(each, 1e-6))[each > 0.02 * v.sum()].max() > 0.30:
                area[j] = 1e9
    T = T.copy()
    before = err(T, T0, cov)
    branch = np.array([c.get('group', 0) if not c.get('big') else 0 for c in cand], np.int64)
    # (the picture of a branch seen from its tip would float without the others)
    after = np.array([c['spray'].startswith('spruce_end') for c in cand])
    there = np.zeros(max([branch.max()] + [c.get('group', 0) for c in have]) + 1, np.bool_)
    there[[c.get('group', 0) for c in have]] = True
    got, last = choose(idx, val, off, area + w_tri * nt * np.median(area), nt, T, T0, cov.weight if D is None else np.where(D > -1e8, wood, 1).astype(np.float32) * cov.weight, tris, raster, area, least, over, branch, after, there)
    return [cand[i] for i in got], T, before, err(T, T0, cov)


def err(T, T0, cov):
    return float((np.abs(T - T0) * cov.weight).sum() / ((1 - T0) * cov.weight).sum())


def price(c):
    """Triangles and m2 of a card."""
    G, _ = card_points(c, c['rows'])
    if G is None:
        c['nt'], c['m2'] = 10 ** 6, 1e6
        return c
    a = 0.0
    for i in range(G.shape[0] - 1):
        for j in range(G.shape[1] - 1):
            e, f, g, h = G[i, j], G[i, j + 1], G[i + 1, j + 1], G[i + 1, j]
            a += 0.5 * (np.linalg.norm(np.cross(f - e, g - e)) + np.linalg.norm(np.cross(g - e, h - e)))
    c['nt'], c['m2'] = 2 * (G.shape[0] - 1) * (G.shape[1] - 1), a
    return c


def clump(rng, kind, at, out, scale, rows=3, level=False, size='clump'):
    """A piece of crown turned outwards at a place of the crown."""
    n = f'{kind}_{size}_' + 'abcde'[rng.integers(sum(n.startswith(f'{kind}_{size}_') for n in PICS))]
    p = PICS[n]
    back = unit(out)
    if level:
        back = unit(back * [1, 0.25, 1])
    up = perp(UP + rng.normal(0, 0.02 if level else 0.16, 3), back)
    side = np.cross(up, back)
    at = np.asarray(at, float)
    # (bent round the crown a little)
    y0, y1 = p.y0 * scale, (p.y0 + p.h) * scale
    ym = (y0 + y1) / 2
    k = 0.10 * (y1 - y0)
    spine = [at + up * y0 - back * k, at + up * ym, at + up * y1 - back * k]
    return dict(spray=n, spine=np.array(spine), side=side, scale=scale, span=(p.y0, p.y0 + p.h), fold=0.0, flip=bool(rng.random() < 0.5), prio=0.5, tie=None, round=0.28, flex=0.45, rows=rows, foot=False, big=True, rnd=float(rng.random()))


def inside(cards, grid, ref, most):
    """The clumps that stay in the shade of the crown: they are coarser than the
    sprays, and none of their corners may come out into the light."""
    q = np.array([c['spine'][j] + c['side'] * (s * 0.42 * PICS[c['spray']].w * c['scale']) for c in cards for j in (0, 1, 2) for s in (-1, 1)])
    dark = sky_light(q, grid)[0].reshape(len(cards), 6).max(1) / ref
    return [c for c, d in zip(cards, dark) if d < most]


def surface(mesh, plantt, grid):
    """Adds the light to a mesh."""
    P, N, U, T, E, S, I = mesh.arrays()
    ao, bent = sky_light(E, grid)
    leaf = T[:, 2] > 0.5
    ao = ao / plantt.ref
    b = bent / np.maximum(np.linalg.norm(bent, axis=1, keepdims=True), 1e-6)
    radial = E - plantt.centre
    radial /= np.maximum(np.linalg.norm(radial, axis=1, keepdims=True), 1e-6)
    # (and each card is shaded like a small round mass, not like a board)
    n = b * 0.62 + radial * 0.38 + S
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
    foot = np.abs(T[:, 2] - 0.6) < 0.05
    n = np.where(foot[:, None], unit([0, 1, 0]) * 0.85 + radial * [0.5, 0, 0.5], n)
    N = np.where(leaf[:, None], n, N)
    # the ground takes light away from the foot of the trunk
    T[:, 0] = np.clip(np.where(leaf, ao, np.clip(0.25 + 0.75 * ao, 0, 1) * np.clip(0.50 + 0.50 * (P[:, 1] - 0.12) / 0.6, 0.45, 1)), 0, 1)
    sun, out = sun_light(E, grid, plantt.k, 0.35 if plantt.centre[1] > 2 else 0.12)
    if foot.any():  # grass: darker at its root
        T[foot, 0] *= np.clip(0.45 + 1.4 * (P[foot, 1] - 0.10), 0.35, 1)
        sun[foot] *= np.clip(0.55 + 1.6 * (P[foot, 1] - 0.10), 0.4, 1)[:, None]
    return dict(P=P, N=N.astype(np.float32), U=U, T=T, S=sun, O=np.clip(out / 16, 0, 1), I=I)


def woods(plantt, spec, lod):
    """The branches that are drawn, each one with the branch that bears it."""
    got = {id(w) for w in plantt.wood if (w['r'].max() >= spec['least'] or (lod and w.get('bare'))) and not w.get('hidden')}
    for w in plantt.wood:
        if id(w) in got:
            o = w['on']
            while o is not None and id(o) not in got:
                got.add(id(o))
                o = o['on']
    return [w for w in plantt.wood if id(w) in got]


def borne(wood):
    """The branches, each one after the one that bears it."""
    out, seen = [], set()

    def add(w):
        if id(w) in seen:
            return
        seen.add(id(w))
        if w['on'] is not None:
            add(w['on'])
        out.append(w)
    for w in sorted(wood, key=lambda w: -w['r'].max()):
        add(w)
    return out


def wood_mesh(m, plantt, spec, lod):
    lines = {}
    gap = 0.0
    for w in borne(woods(plantt, spec, lod)):
        p, rr = m.tube(w, spec['sides'], spec['tol'], lod, lod == 0 and w['r'].max() > 0.025, lines.get(id(w['on'])))
        lines[id(w)] = (p, rr)
    # every branch must start inside another one: the build stops otherwise
    for w in plantt.wood:
        if id(w) not in lines or w['on'] is None:
            continue
        e, _, r = plant.nearest(*lines[id(w['on'])], lines[id(w)][0][0])
        gap = max(gap, e - r * 0.6)
    if gap > 0.010:
        raise SystemExit(f'{plantt.name}: a branch is loose, {gap * 1000:.0f} mm from the others')
    return sum(len(t) for _, t in m.I) // 3, gap


def tone(tree, k=3):
    """Mean share of the sun (4 suns) and light of the sky of the leaves that
    are seen, from eight sides."""
    acc, n = np.zeros(5), 0
    for az, el, w in VIEWS[:8]:
        r, u, b = axes(az, el)
        x, y = tree.P @ r, tree.P @ u
        H = 150 * k
        W = int(H * np.ptp(x) / np.ptp(y)) + 1
        s = tree.shade(*tree.draw(r, u, b, (x.min(), y.min(), x.max(), y.max()), W, H))
        q = s['card'] & (s['P'][:, 1] > 0.5 * min(1, tree.P[:, 1].max() / 4))
        acc += np.append(s['sun'][q].sum(0), s['ao'][q].sum()) * w
        n += q.sum() * w
    return acc / n


def as_bright(tree0, coarse):
    """The light mesh has fewer leaves: through its near side more of the far
    side is seen, which is in the light when this one is in the shade. The
    share of the sun of its leaves is changed (a gain and a power, for each of
    the four suns) until it is as bright as the detailed one from all sides."""
    grey = np.array([0.3, 0.6, 0.1])
    leaf = coarse['T'][:, 2] > 0.5
    tree1, both = Tree(WORK, mesh=coarse), []
    for az, el, w in VIEWS[:8]:
        r, u, b = axes(az, el)
        got = []
        for t in (tree0, tree1):
            x, y = t.P @ r, t.P @ u
            s = t.shade(*t.draw(r, u, b, (x.min(), y.min(), x.max(), y.max()), int(400 * np.ptp(x) / np.ptp(y)) + 1, 400))
            q = s['P'][:, 1] > 0.5 * min(1, t.P[:, 1].max() / 4)
            got.append({k: v[q] for k, v in s.items() if k != 'mask'})
        both.append((b, w, got))
    worst = [0, 0]
    for k, L in enumerate(np.asarray(SUNS, float)):
        def light(s, b, seen, sky=0.8 / 4.7 * math.pi):
            open_ = s['ao'] * s['card']
            return ((lit(s, L, b, seen, open_) + skylit(s, s['ao']) * sky) @ grey).mean()
        want = np.array([light(g[0], b, g[0]['sun'][:, k]) for b, w, g in both])
        base = np.array([light(g[1], b, 0 * g[1]['ao']) for b, w, g in both])
        # (what the sun lights is what one looks at)
        W = np.array([w * (1.2 + float(b @ L)) for b, w, g in both])
        best = None
        for p in np.arange(0.6, 2.01, 0.05):
            more = np.array([light(g[1], b, np.where(g[1]['card'], g[1]['sun'][:, k] ** p, g[1]['sun'][:, k])) for b, w, g in both]) - base
            x, y = more / want, (want - base) / want
            a = min(1.25, max(0.8, float((W * x * y).sum() / (W * x * x).sum())))
            e = (base + a * more) / want - 1
            q = float((W * e * e).sum())
            if abs(p - 1) < 0.01:
                was = np.abs((base + more) / want - 1).max()
            if best is None or q < best[0]:
                best = (q, p, a, np.abs(e).max())
        _, p, a, e = best
        coarse['S'][leaf, k] = np.clip(a * np.clip(coarse['S'][leaf, k], 0, 1) ** p, 0, 1)
        worst = [max(worst[0], was), max(worst[1], e)]
    print(f"    as bright as the detailed mesh within {worst[1] * 100:.0f} %, from every side and for every sun (before: {worst[0] * 100:.0f} %)", flush=True)


def make(kind):
    spec = dict(SPECS[kind], **json.loads(os.environ.get('SPEC', '{}')))  # (SPEC: for trials)
    rng = np.random.default_rng(SEED[kind])
    t = GROW[kind](rng)
    for c in t.cards:
        c['rnd'] = float(rng.random())
    t.centre = np.array([0, CENTRE[kind], 0], np.float32)
    small = kind in ('hornbeam', 'box')
    cell = 0.07 if small else 0.16
    rng = np.random.default_rng(SEED[kind] + 1000)

    # 1. the detailed mesh: its wood, then the sprays, then clumps behind them
    base = plant.Mesh()
    wood_mesh(base, t, spec['wood'][0], 0)
    feet = []
    count, rad = spec['foot']
    for i in range(count):
        # tufts tight around the foot, along it and one over the other: they
        # hide the line where it meets the ground; a few small ones further out
        a = (i + rng.uniform(-0.45, 0.45)) * TAU / count
        away = i % 5 == 4
        k = rng.uniform(0.30, 0.46) if away else rng.uniform(0.40, 0.70)
        o = polar(a, 0) * rad * (rng.uniform(1.15, 1.70) if away else rng.uniform(0.74, 1.04)) + UP * (0.115 - 0.10 * k)
        p = PICS['foot_' + 'ab'[i % 2]]
        lean = unit(UP + polar(a, 0) * rng.uniform(0.05, 0.40))
        side = perp(polar(a + math.pi / 2 + rng.normal(0, 0.9 if away else 0.42), 0), lean)
        feet.append(dict(spray='foot_' + 'ab'[i % 2], spine=np.array([o + lean * p.y0 * k, o + lean * (p.y0 + p.h) * k]), side=side, scale=k, span=(p.y0, p.y0 + p.h), fold=0.0, flip=bool(rng.random() < 0.5), prio=0, tie=None, round=0.6, flex=0.35, rows=2, foot=True, rnd=float(rng.random())))
    if small:  # (the branch that each spray of a shrub grows from)
        at = np.concatenate([w['p'] for w in t.wood])
        whose = np.repeat(np.arange(len(t.wood)), [len(w['p']) for w in t.wood])
        for c, i in zip(t.cards, cKDTree(at).query(np.array([c['spine'][0] for c in t.cards]))[1]):
            c['tie'] = t.wood[whose[i]]
    grid0 = density(t.cards, 0.25 if not small else 0.12)
    mid = np.array([c['spine'].mean(0) for c in t.cards])
    ao, bent = sky_light(mid, grid0)
    bent /= np.maximum(np.linalg.norm(bent, axis=1, keepdims=True), 1e-6)

    def mesh_with(cards, wood=True, lod=0):
        m = plant.Mesh()
        n = 0
        if wood:
            n, _ = wood_mesh(m, t, spec['wood'][lod], lod)
        for c in cards:
            m.card(c, c['rows'])
        return m, n

    def raw(cards, wood=True, lod=0):
        m, _ = mesh_with(cards, wood, lod)
        P, N, U, T, E, S, I = m.arrays()
        return Tree(WORK, mesh=dict(P=P, N=N, U=U, T=T, S=np.ones((len(P), 4)), I=I)), m

    allcards = [price(c) for c in t.cards]
    allcards = [c for c in allcards if c['nt'] < 10 ** 5]
    tree, m = raw(allcards)
    cov = Coverage(tree.P[tree.P[:, 1] > -0.05], cell)

    def number(m):
        """Which piece each triangle belongs to (in the order of arrays())."""
        out = sorted(((-z, q) for q, (z, _) in enumerate(m.I)), key=lambda x: x[0])
        return np.concatenate([np.full(len(m.I[q][1]) // 3, q) for _, q in out])
    # what is seen of each piece, from everywhere, when all of it is there
    seen = np.zeros(len(m.I))
    got = cov.visible(tree, number(m))
    seen[: len(got)] = got
    seen = seen[len(m.I) - len(allcards):]
    m2 = np.array([c['m2'] for c in allcards])
    worth = np.array([s / (c['nt'] / 2.5 + c['m2'] / m2.mean()) if c['prio'] >= 0 else 1e9 for s, c in zip(seen, allcards)])
    order = np.argsort(-worth, kind='stable')
    if os.environ.get('STATS'):
        print('   share of what is seen, by m2:', [(int(a), round(float(b), 2)) for a, b in zip(m2[order].cumsum()[::len(order) // 14], seen[order].cumsum()[::len(order) // 14] / seen.sum())])

    def bearing(cards):
        """The thin twigs that bear one of these sprays are drawn, no other: no
        spray floats, no bare stick stands out of the crown."""
        if any(c['tie'] is not None for c in t.cards):
            need = set()
            for w in (c['tie'] for c in cards):
                while w is not None and id(w) not in need:
                    need.add(id(w))
                    w = w['on']
            for w in t.wood:
                w['hidden'] = w['r'].max() < 0.022 and id(w) not in need
        return wood_mesh(plant.Mesh(), t, spec['wood'][0], 0)

    ring = Coverage(tree.P[tree.P[:, 1] > -0.05], 0.12, [(i * 22.5, 3, 1.0) for i in range(16)]) if spec.get('veil') else None

    def veil(cards, cand, most, lod, tris):
        """The branches of a spruce that come toward the eye are thin lines: from
        any side its trunk would be a seam from the foot to the top, with a slit
        of sky, between the branches of the left and those of the right. More of
        their end views where it shows, all round."""
        if not ring or not most:
            return []
        only = plant.Mesh()
        wood_mesh(only, t, dict(spec['wood'][0], least=0.2), 0)
        P, N, U, T, E, S, I = only.arrays()
        D = ring.depth(Tree(WORK, mesh=dict(P=P, N=N, U=U, T=T, S=np.ones((len(P), 4)), I=I)))
        where = []
        for v, d in zip(ring.v, ring.split(D)):
            near = gaussian_filter((d > -1e8).astype(np.float32), (0, 0.16 / ring.cell)) > 0.12
            near[: int((2.0 - v[4]) / ring.cell)] = False
            where.append(near.ravel())
        where = np.concatenate(where)
        T0 = ring.of(raw(cards, True, lod)[0], True)
        kept = {id(c) for c in cards}
        cand = [c for c in cand if id(c) not in kept and (c.get('big') or c['spray'].startswith('spruce_end'))]
        more, T1, _, _ = select(ring, cand, T0, np.where(where, np.minimum(T0, 0.15), T0), tris, most, w_tri=0.1, over=0.4, D=D, wood=1.0, have=cards)
        seen = lambda T: T[where].mean() * 100
        print(f"    veil: {len(more)} more end views of {len(cand)}, {sum(c['m2'] for c in more):.0f} m2; the trunk shows on {seen(T0):.0f} -> {seen(T1):.0f} % of its height", flush=True)
        return more

    # the sprays that show the most for their price, then what bears them; too
    # many triangles for both: fewer sprays, until it fits
    room = spec['tris'][0] - bearing([])[0] - 2 * count - 2 * spec['fill']
    for _ in range(40):
        keep, nt, area = [], 0, 0.0
        for i in order:
            if nt + allcards[i]['nt'] > room or area + m2[i] > spec['full'] or worth[i] <= 0:
                continue
            nt += allcards[i]['nt']
            area += m2[i]
            keep.append(i)
        nw, gap = bearing([allcards[i] for i in keep])
        over = nw + nt + 2 * count + 2 * spec['fill'] - spec['tris'][0]
        if over <= 0:
            break
        room = nt - max(20, 0.4 * over)
    sprays = [allcards[i] for i in sorted(keep)]
    print(f"  {kind}: {len(t.cards)} sprays grown, {len(sprays)} kept ({nt} triangles, {area:.0f} m2), wood {nw}, loosest branch {gap * 1000:.0f} mm", flush=True)
    sprays += veil(sprays, [c for c in allcards if not c.get('small')], spec.get('veil', 0), 0, spec['tris'][0] - nw - nt - 2 * count)
    nt = sum(c['nt'] for c in sprays)
    # the inside of the shrubs: clumps that hide the sky behind the sprays, not
    # in the gaps between the masses, nor at the edge (the trees are seen from
    # under their crown: sprays only)
    fill = []
    if spec['fill']:
        tree, _ = raw(sprays)
        T = cov.of(tree)
        aim = []
        for a in cov.split(T):
            hid = gaussian_filter(1 - a, spec['span'] * 0.22 / cell)
            q = np.clip((hid - 0.42) / 0.34, 0, 1)
            aim.append((a + (np.minimum(a, spec['sky']) - a) * q * q * (3 - 2 * q)).ravel())
        aim = np.concatenate(aim)
        cand = []
        lo, hi = spec['deep']
        for i in rng.integers(len(mid), size=6000):
            d = rng.uniform(lo, hi)
            axis = np.array([0, mid[i, 1], 0])
            at = axis + (mid[i] - axis) * d
            tuft = rng.random() < 0.7
            cand.append(price(clump(rng, kind, at, unit(bent[i] + rng.normal(0, 0.45, 3)), rng.uniform(0.90, 1.25) if tuft else rng.uniform(0.6, 0.95), rows=2, size='tuft' if tuft else 'clump')))
        cand = inside(cand, grid0, np.percentile(ao, 97), 0.62)
        room = spec['tris'][0] - nw - 2 * count - nt
        fill, T1, e0, e1 = select(cov, cand, T, aim, min(room, 2 * spec['fill']), 1e9, w_tri=0.6, over=0.7)
        print(f"    inside: {len(fill)} clumps, away from the aim {e0:.3f} -> {e1:.3f}", flush=True)
    cards = sprays + fill
    grid = density(cards, 0.25 if not small else 0.12)
    np.savez_compressed(os.path.join(WORK, kind + '_grid.npz'), g=grid[0], lo=grid[1], cell=grid[2])

    # 2. the light: how fast the sun fades in this crown, measured on the
    # leaves that are seen
    tree, _ = raw(cards)
    t.k, t.ref = 0.5, 1.0
    r, u, b = axes(0, 2)
    x, y = tree.P @ r, tree.P @ u
    s = tree.shade(*tree.draw(r, u, b, (x.min(), max(0.3 * (not small), y.min()), x.max(), y.max()), 260, int(260 * np.ptp(y) / np.ptp(x))))
    q = np.nonzero(s['card'])[0]
    q = q[np.random.default_rng(3).permutation(len(q))[:9000]]
    P = s['P'][q]
    into = min(0.35, 0.12 + 0.05 * tree.P[:, 1].max())
    real = np.array([tree.sun_seen((P + d * into).astype(np.float32), d, res=1000, jitter=4, spread=0.06).mean() for d in SUNS.astype(float)])
    from plant import march
    tau, _ = march(P.astype(np.float32), *grid, SUNS, 24.0, 0.35 if not small else 0.12)
    ks = np.linspace(0.12, 1.2, 55)
    model = np.array([np.exp(-k * tau).mean() for k in ks])
    t.k = float(ks[np.abs(model - real.mean()).argmin()])
    m, _ = mesh_with(cards + feet)
    ao = sky_light(np.array(m.E, np.float32)[np.array(m.T)[:, 2] > 0.7], grid)[0]
    t.ref = np.percentile(ao, 97)
    fine = surface(m, t, grid)
    # (the clumps inside the shrubs are there to be dark)
    dim = np.abs(fine['T'][:, 2] - 0.8) < 0.05
    if dim.any():
        fine['T'][dim, 0] *= 0.62
        fine['S'][dim] *= 0.55
    fine['m2'] = m.raster
    np.savez_compressed(os.path.join(WORK, f'{kind}_0.npz'), **fine)
    tree0 = Tree(WORK, mesh=fine)
    T0 = cov.of(tree0)
    print(f"    sun: k {t.k:.2f}, seen {real.round(2)} (model {np.exp(-t.k * tau).mean(0).round(2)}); {len(fine['P'])} vertices, {len(fine['I']) // 3} triangles, {m.raster:.0f} m2; sky through the crown {holes(cov, T0):.3f}", flush=True)

    # 3. the light mesh: clumps and the sprays that make the outline
    # (its wood: the thick branches, and the thinner ones that are out in the
    # open: a limb that vanishes at 25 m would be noticed)
    drawn = borne(woods(t, spec['wood'][0], 0))
    bare = cov.visible(tree0, number(m))[: len(drawn)] * (cell / 4) ** 2 / sum(v[2] for v in VIEWS)
    for w, a in zip(drawn, bare):
        w['bare'] = a > spec['bare']
    if os.environ.get('STATS'):
        print('   thin branches seen:', [(round(float(w['r'].max()), 3), round(float(a), 3)) for a, w in sorted(zip(bare, drawn), key=lambda x: -x[0]) if w['r'].max() < spec['wood'][1]['least']][:14])
    wt, nw1 = raw([], True, 1)[0], None
    nw1 = len(wt.I)
    # (the trunk must be hidden where it is in the detailed mesh, too)
    T, D, TL = np.ones(cov.n, np.float32), cov.depth(wt), cov.of(tree0, True)
    # (fewer sprays, but a little wider; those of the broad leaves longer too)
    wide = spec['wide']
    longer = lambda p: p if kind in ('spruce', 'pine') else p[0] + (p - p[0]) * wide
    lighter = lambda cards: [price({**c, 'spine': longer(c['spine']), 'scale': c['scale'] * wide, 'rows': 2 if not c['fold'] else max(2, c['rows'] - 1), 'fold': c['fold']}) for c in cards if not c.get('small')]
    cand = lighter(sprays)
    cmid = np.array([c['spine'].mean(0) for c in sprays])
    _, cb = sky_light(cmid, grid)
    cb /= np.maximum(np.linalg.norm(cb, axis=1, keepdims=True), 1e-6)
    tufts, big = [], []
    lo, hi = spec.get('pads', (0.30, 0.92))
    for i in rng.integers(len(cmid), size=6000 if hi else 0):
        tuft = rng.random() < 0.55
        d = rng.uniform(lo, hi) if tuft else rng.uniform(lo, min(hi, 0.85))
        axis = np.array([0, cmid[i, 1], 0]) if kind != 'oak' else np.array([0, max(4.8, cmid[i, 1] * 0.75 + 1.2), 0])
        at = axis + (cmid[i] - axis) * d
        (tufts if tuft else big).append(price(clump(rng, kind, at, unit(cb[i] + rng.normal(0, 0.40, 3)), rng.uniform(0.80, 1.15) if tuft else rng.uniform(0.75, 1.05), rows=2 if tuft else 3, level=kind == 'spruce', size='tuft' if tuft else 'clump')))
    # (they look like pads: only in the shade, behind the sprays; for the
    # spruce, only along the trunk, where the branches that come toward the eye
    # are missing: further out they would look like cushions on its branches,
    # and a large one would be a dark ball in the middle)
    cand += (inside(tufts, grid, t.ref, 0.80) if tufts else []) + (inside(big, grid, t.ref, 0.72) if big and spec.get('big', True) else [])
    light, T1, e0, e1 = select(cov, cand, T, TL, spec['tris'][1] - nw1, spec['raster'], w_tri=0.12, D=D)
    light += veil(light, cand + lighter([c for c in allcards if id(c) not in {id(q) for q in sprays} and c['spray'].startswith('spruce_end')]), spec.get('veil1', 0), 1, spec['tris'][1] - nw1 - sum(c['nt'] for c in light))
    m, _ = mesh_with(light, True, 1)
    coarse = surface(m, t, grid)
    if spec.get('floor'):
        pad = np.abs(coarse['T'][:, 2] - 0.8) < 0.05
        coarse['T'][pad, 0] = np.maximum(coarse['T'][pad, 0], spec['floor'][0])
        coarse['S'][pad] = np.maximum(coarse['S'][pad], spec['floor'][1])
    # the same tone as the detailed mesh, whichever leaves it shows
    a, b = tone(tree0), tone(Tree(WORK, mesh=coarse))
    leaf = coarse['T'][:, 2] > 0.5
    for _ in range(4):
        g = np.log(np.clip(a, 0.01, 0.99)) / np.log(np.clip(b, 0.01, 0.99))
        coarse['S'][leaf] = np.clip(coarse['S'][leaf], 1e-3, 1) ** g[:4]
        coarse['T'][leaf, 0] = np.clip(coarse['T'][leaf, 0], 1e-3, 1) ** g[4]
        b = tone(Tree(WORK, mesh=coarse))
    as_bright(tree0, coarse)
    coarse['m2'] = m.raster
    np.savez_compressed(os.path.join(WORK, f'{kind}_1.npz'), **coarse)
    tree1 = Tree(WORK, mesh=coarse)
    T1 = cov.of(tree1)
    nc, nf = (sum(z in c['spray'] for c in light) for z in ('_clump_', '_tuft_'))
    print(f"    light mesh: {nc} clumps, {nf} tufts, {len(light) - nc - nf} sprays, {len(coarse['P'])} vertices, {len(coarse['I']) // 3} triangles ({nw1} of wood), {m.raster:.0f} m2; away from the detailed one {e0:.3f} -> {err(T1, T0, cov):.3f}; sky through {holes(cov, T1):.3f}; tone {a.round(2)} / {b.round(2)}", flush=True)
    P = fine['P']
    f = fine['T'][:, 2] > 0.7
    print(f"    {np.ptp(P[f, 0]):.2f} x {np.ptp(P[f, 2]):.2f} m wide, {P[:, 1].max():.2f} m tall, lowest leaf {P[f, 1].min():.2f} m", flush=True)


def holes(cov, T):
    """Share of sky inside the outline (views from the ground)."""
    a, n = 0.0, 0.0
    for (r, u, b, x0, y0, W, H, _, w), t in list(zip(cov.v, cov.split(T)))[:8]:
        inside = gaussian_filter(1 - t, 0.30 / cov.cell) > 0.5
        inside[: int((1.0 - y0) / cov.cell)] &= y0 + 2 > 0
        a += t[inside].sum()
        n += inside.sum()
    return a / n


if __name__ == '__main__':
    plant.load_cards(WORK)
    for kind in GROW:
        if not ONLY or kind in ONLY:
            make(kind)
