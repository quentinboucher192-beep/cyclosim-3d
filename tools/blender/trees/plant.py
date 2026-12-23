# plant.py: what a plant is made of before it becomes meshes: wood (tubes
# that hold together) and foliage (cards that show the sprays of the atlas),
# the light that reaches each place of the crown, and the meshes themselves.
# Used by clumps.py and grow.py.
import os, json, math, functools
import numpy as np
import numba as nb
from scipy.optimize import linprog
from scipy.ndimage import gaussian_filter

UP = np.array([0.0, 1.0, 0.0])
TAU = math.tau
BARK = {'spruce': 0, 'pine': 1, 'oak': 2, 'birch': 3}  # columns of bark_col.jpg


def unit(v):
    v = np.asarray(v, float)
    return v / max(np.linalg.norm(v), 1e-9)


def mix(a, b, t):
    return a + (b - a) * t


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def perp(n, g):
    """The part of n square to g."""
    n = np.asarray(n, float) - g * np.dot(n, g)
    if np.linalg.norm(n) < 1e-3:
        n = np.cross(g, [0.31, 0.2, 0.93])
    return unit(n)


def polar(az, el):
    return np.array([math.cos(az) * math.cos(el), math.sin(el), math.sin(az) * math.cos(el)])


def turned(v, axis, a):
    """v turned by a round a unit axis."""
    v, k = np.asarray(v, float), np.asarray(axis, float)
    return v * math.cos(a) + np.cross(k, v) * math.sin(a) + k * np.dot(k, v) * (1 - math.cos(a))


# --------------------------------------------------------- the pictures ---
CARDS, PICS = {}, {}


class Pic:
    """A picture of the atlas: its rectangle in metres (0, 0 = where the spray
    starts), its coverage, and how far it goes on both sides of its axis, row
    by row from the bottom."""

    def __init__(self, c, alpha):
        S = alpha.shape[0]
        u0, v0, u1, v1 = c['uv']
        x0, x1, y0, y1 = round(u0 * S), round(u1 * S), round((1 - v1) * S), round((1 - v0) * S)
        self.a = alpha[y0:y1, x0:x1].astype(np.float32)[::-1]
        self.uv = c['uv']
        self.x0, self.y0, self.w, self.h = c['x0'], c['y0'], c['w'], c['h']
        self.cover = float((self.a > 0.5).mean())
        self.ink = float((self.a > 0.5).sum()) * (self.w / self.a.shape[1]) * (self.h / self.a.shape[0])  # m2 of leaves
        n, m = self.a.shape
        dx, dy = self.w / m, self.h / n
        k = self.a > 0.28
        some = k.any(1)
        lo, hi = k.argmax(1), m - k[:, ::-1].argmax(1)
        self.rows = [(self.y0 + (i - 0.5) * dy, self.y0 + (i + 1.5) * dy, self.x0 + (lo[i] - 0.8) * dx, self.x0 + (hi[i] + 0.8) * dx) for i in range(n) if some[i]]
        self.edge = np.array(self.rows)
        # a small copy, for the choice of the cards (metres per pixel: `cell`)
        self.small = {}

    def corners(self, ya, yb):
        """Points round the leaves between two heights (x, y)."""
        out = []
        for i in range(4):
            a, b = ya + (yb - ya) * i / 4, ya + (yb - ya) * (i + 1) / 4
            q = self.edge[(self.edge[:, 1] > a) & (self.edge[:, 0] < b)]
            if len(q):
                l, r = q[:, 2].min(), q[:, 3].max()
                out += [(l, a), (r, a), (l, b), (r, b)]
        return out

    def tiny(self, cell):
        if cell not in self.small:
            ny, nx = max(2, round(self.h / cell)), max(2, round(self.w / cell))
            a = (self.a > 0.5).astype(np.float32)
            yy = np.linspace(0, a.shape[0], ny + 1).round().astype(int)
            xx = np.linspace(0, a.shape[1], nx + 1).round().astype(int)
            c = np.zeros((a.shape[0] + 1, a.shape[1] + 1))
            c[1:, 1:] = a.cumsum(0).cumsum(1)
            q = c[np.ix_(yy, xx)]
            area = np.outer(np.diff(yy), np.diff(xx)).clip(1)
            self.small[cell] = ((q[1:, 1:] - q[:-1, 1:] - q[1:, :-1] + q[:-1, :-1]) / area).astype(np.float32)
        return self.small[cell]


def load_cards(work, names=None):
    global CARDS
    CARDS.clear()
    PICS.clear()
    hull.cache_clear()
    CARDS.update(json.load(open(os.path.join(work, 'cards.json'))))
    alpha = np.load(os.path.join(work, 'cards.npz'))['alpha']
    for n, c in CARDS.items():
        if 'uv' in c:
            PICS[n] = Pic(c, alpha)


def upper(Y, V):
    """The points of the upper convex hull."""
    out = []
    for i in np.lexsort((-V, Y)):
        if out and Y[out[-1]] == Y[i]:
            continue
        while len(out) > 1 and (V[out[-1]] - V[out[-2]]) * (Y[i] - Y[out[-2]]) <= (V[i] - V[out[-2]]) * (Y[out[-1]] - Y[out[-2]]):
            out.pop()
        out.append(i)
    return np.array(out)


def least_over(Y, V, k, c, top):
    """The values at the knots k of the broken line that stays over all the
    points (Y, V) and under `top` (if any), with the smallest area c."""
    n = len(k)
    A, b = [], []
    for i in range(n - 1):
        q = np.nonzero((Y >= k[i] - 1e-9) & (Y <= k[i + 1] + 1e-9))[0]
        if not len(q):
            continue
        q = q[upper(Y[q], V[q])]
        if n == 2:
            # one line: the side of the hull above the middle
            m = (k[0] + k[1]) / 2
            j = int(np.clip(np.searchsorted(Y[q], m), 1, len(q) - 1)) if len(q) > 1 else 0
            if j == 0:
                return np.array([V[q[0]]] * 2)
            y0, y1, v0, v1 = Y[q[j - 1]], Y[q[j]], V[q[j - 1]], V[q[j]]
            line = v0 + (v1 - v0) * (k - y0) / (y1 - y0)
            if top is None or line.max() <= top:
                return line
        f = np.clip((Y[q] - k[i]) / (k[i + 1] - k[i]), 0, 1)
        for u, v in zip(f, V[q]):
            row = [0.0] * n
            row[i], row[i + 1] = 1 - u, u
            A.append(row)
            b.append(v)
    r = linprog(c, A_ub=-np.array(A), b_ub=-np.array(b), bounds=(None, top), method='highs')
    return r.x if r.success else None


def kind_of(c):
    """What a card shows (the third number of its points): 0.6 the plants at
    the foot of the tree, 0.8 a piece of the crown, 0.9 the curtain of twigs
    under a branch of the spruce, which is one from its side only, 1 a spray."""
    return 0.6 if c.get('foot') else 0.8 if c.get('big') else 0.9 if c['spray'].startswith('spruce_side') else 1.0


def turning(kind):
    """The sines of the angle between a card and the line of sight at which its
    first leaves come, and the last ones (EDGE of trees3d.js: the mean of its
    cards)."""
    kind = np.asarray(kind)
    big, curtain = np.abs(kind - 0.8) < 0.04, np.abs(kind - 0.9) < 0.04
    return np.where(big, 0.20, np.where(curtain, 0.30, 0.16)), np.where(big, 0.46, np.where(curtain, 0.62, 0.38))


KNOTS = {2: [()], 3: [(0.28,), (0.36,), (0.44,), (0.52,), (0.60,), (0.70,)], 4: [(0.18, 0.55), (0.25, 0.6), (0.33, 0.66), (0.2, 0.45), (0.4, 0.75), (0.3, 0.8)]}


@functools.lru_cache(None)
def hull(name, ya, yb, n):
    """The narrowest strip of n rows, symmetrical or not, that holds all the
    leaves of a picture between two heights: the fewest transparent pixels for
    the graphics card; it stays in the rectangle of the picture (another one
    is beside it). Returns the heights, and the left and right ends."""
    rows = [(max(a, ya), min(b, yb), l, r) for a, b, l, r in PICS[name].rows if b > ya and a < yb]
    if not rows:
        return None
    lo, hi = max(ya, rows[0][0]), min(yb, rows[-1][1])
    k = max(1, len(rows) // 50)
    rows = [(g[0][0], g[-1][1], min(x[2] for x in g), max(x[3] for x in g)) for g in (rows[i:i + k] for i in range(0, len(rows), k))]
    best = None
    p = PICS[name]
    dx = p.w / p.a.shape[1]
    Y = np.array([y for a, b, _, _ in rows for y in (a, b)])
    L = np.array([v for _, _, l, _ in rows for v in (l, l)])
    R = np.array([v for _, _, _, r in rows for v in (r, r)])
    for mid in KNOTS[n]:
        k = np.array([lo, *(lo + (hi - lo) * m for m in mid), hi])
        d = np.diff(k)
        c = np.zeros(n)
        c[:-1] += d / 2
        c[1:] += d / 2
        rr, ll = least_over(Y, R, k, c, p.x0 + p.w + dx), least_over(Y, -L, k, c, dx - p.x0)
        if rr is None or ll is None:
            continue
        # (the strip may not cross itself where there is nothing to hold)
        ll = -ll
        m = np.maximum(0.004, rr - ll)
        c0 = (rr + ll) / 2
        area = float(c @ m)
        if best is None or area < best[0]:
            best = (area, k, c0 - m / 2, c0 + m / 2)
    return best[1:]


# ------------------------------------------------------------ the plant ---
def nearest(p, r, q):
    """The point of a branch that is the nearest to q: distance, point, radius."""
    a, d = p[:-1], np.diff(p, axis=0)
    f = np.clip(((q - a) * d).sum(1) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
    c = a + d * f[:, None]
    e = np.linalg.norm(c - q, axis=1)
    i = int(e.argmin())
    return float(e[i]), c[i], float(r[i] * (1 - f[i]) + r[i + 1] * f[i])


def pulled(p, at, ease):
    """The line p, starting at `at`: it comes back to its own place within
    `ease` metres."""
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    k = np.clip(1 - s / max(1e-6, min(ease, s[-1])), 0, 1)
    return p + (at - p[0]) * (k * k * (3 - 2 * k))[:, None]


class Plant:
    """Wood and cards of one plant, before meshing."""

    def __init__(self, name, bark):
        self.name, self.bark = name, bark
        self.wood, self.cards = [], []
        self.gid = 0  # the cards that show the same branch have the same number

    # wood: a line of points with their radii. `foot`: how a trunk spreads at
    # the ground (roots()); a piece without it starts on another one, thicker.
    # tint: 1 = bark of the trunk, 0 = of the twigs; one number or one per point
    def tube(self, pts, rad, order=0, bark=None, tint=1.0, foot=None, free=False):
        p = np.asarray(pts, float).copy()
        self.wood.append(dict(p=p, r=np.asarray(rad, float).copy(), order=order, bark=BARK[bark or self.bark], tint=np.broadcast_to(np.asarray(tint, float), (len(p),)).copy(), foot=foot, free=free or foot is not None, on=None))
        return self.wood[-1]

    def join(self, ease=0.9):
        """Every branch starts on the line of the thicker one that bears it, in
        the middle of its wood: no loose limb."""
        done = []
        for w in sorted(self.wood, key=lambda w: (not w['free'], -w['r'][0])):
            if not w['free']:
                q, best = w['p'][0], None
                for v in done:
                    e, at, r = nearest(v['p'], v['r'], q)
                    e = e + (0.5 if r < w['r'][0] * 0.75 else 0)  # (rather on a thicker one)
                    if best is None or e < best[0]:
                        best = (e, v, at)
                w['on'] = best[1]
                w['p'] = pulled(w['p'], best[2], ease)
            done.append(w)

    def strip(self, spray, spine, side, scale=1.0, span=None, fold=0.0, flip=False, prio=0.5, flex=0.6, tie=None, round=0.35, rows=3, foot=False):
        """A card along `spine` (metres of the plant). The picture between the
        heights `span` (its own metres) is laid on it, its right turned to
        `side`. fold: how far both edges bend back (radians); tie: number of
        the branch it belongs to; round: how much its normals turn away from
        its middle; rows: how many rows of points in the detailed mesh."""
        p = PICS[spray]
        self.cards.append(dict(spray=spray, spine=np.asarray(spine, float), side=unit(side), scale=scale, span=span or (p.y0, p.y0 + p.h), fold=fold, flip=flip, prio=prio, tie=tie, round=round, flex=flex, rows=rows, foot=foot, group=self.gid))
        return self.cards[-1]

    def spray(self, name, root, grow, sky, scale=1.0, droop=0.0, flip=False, views=('top', 'side', 'end'), at=0.62, flex=0.6, tie=None, rows=(3, 2, 2), round=0.35, prio=0.5):
        """The three pictures of a branch end, crossed where they were taken.
        root: where it starts; grow: its direction; sky: the side of the sky;
        droop: how much its end hangs; at: place of the end view along it."""
        self.gid += 1
        y = unit(grow)
        z = perp(sky, y)
        x = np.cross(y, z)
        L = max(PICS[f'{name}_{v}'].y0 + PICS[f'{name}_{v}'].h for v in views if v != 'end') * scale
        line = lambda t: np.asarray(root, float) + y * t - UP * (droop * L * (max(0.0, t) / L) ** 2)
        for v, n in zip(views, rows):
            p = PICS[f'{name}_{v}']
            if v == 'end':
                o = line(at * L)
                self.strip(f'{name}_end', [o + z * p.y0 * scale, o + z * (p.y0 + p.h) * scale], x if flip else -x, scale, None, 0, False, prio, flex, tie, max(round, 0.55), n)
            else:
                ts = [p.y0 * scale + p.h * scale * i / 4 for i in range(5)]
                self.strip(f'{name}_{v}', [line(t) for t in ts], (x if not flip else -x) if v == 'top' else -z, scale, None, 0, False, prio, flex, tie, round, n)


def roots(seed, count, swell, stand, turns):
    """The foot of a trunk: it swells all round, and `count` roots stand out of
    it, wander a little to one side, and go down into the ground (shares of
    its radius). Returns the number of columns of bark round the trunk, and the
    function that gives the radius at an angle and a height (angle None:
    without the roots, as in the light mesh)."""
    rng = np.random.default_rng(seed)
    at = (np.arange(count) + rng.uniform(-0.30, 0.30, count)) * TAU / count
    size, wide = stand * rng.uniform(0.55, 1.0, count), rng.uniform(0.20, 0.34, count)
    high, bend = rng.uniform(0.17, 0.30, count), rng.uniform(-0.9, 0.9, count)

    def spread(angle, h):
        h = max(h, -0.25)
        k = 1 + swell * math.exp(-h / 0.42)
        if angle is None:
            return k + 0.22 * stand * math.exp(-h / 0.22)
        d = (angle - at - bend * np.clip(0.35 - h, 0, 0.6) + math.pi) % TAU - math.pi
        # narrower where a root leaves the trunk, wide where it meets the ground
        w = wide * (1 + 0.5 * np.exp(-max(h, 0) / 0.12))
        return k + float((size * np.exp(-(d / w) ** 2 - np.maximum(h, 0) / high)).sum())
    return turns, spread


def smooth_line(p, k=2):
    p = np.asarray(p, float).copy()
    for _ in range(k):
        q = p.copy()
        q[1:-1] = p[1:-1] * 0.5 + (p[:-2] + p[2:]) * 0.25
        p = q
    return p


def curve(p, r, step):
    """A supple line through the points (Catmull-Rom), one point every `step`."""
    p, r = np.asarray(p, float), np.asarray(r, float)
    if len(p) < 3:
        return p, r, np.arange(len(p), dtype=float)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    P, R, T = [], [], []
    for i in range(len(p) - 1):
        n = max(1, int(round(np.linalg.norm(p[i + 1] - p[i]) / step)))
        for j in range(n):
            t = j / n
            a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
            P.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
            R.append(r[i] + (r[i + 1] - r[i]) * t)
            T.append(i + t)
    return np.array(P + [p[-1]]), np.array(R + [r[-1]]), np.array(T + [len(p) - 1.0])


# ------------------------------------------------- light inside the crown ---
def card_samples(c, us=(0.12, 0.37, 0.62, 0.87), vs=(0.2, 0.5, 0.8)):
    """Points spread over a card, and the area of leaves each one stands for."""
    p = PICS[c['spray']]
    sp = c['spine']
    h = hull(c['spray'], round(c['span'][0], 3), round(c['span'][1], 3), 3)
    out = []
    for u in us:
        y = c['span'][0] + (c['span'][1] - c['span'][0]) * u
        l, r = np.interp(y, h[0], h[1]), np.interp(y, h[0], h[2])
        f = u * (len(sp) - 1)
        i = min(len(sp) - 2, int(f))
        q = sp[i] + (sp[i + 1] - sp[i]) * (f - i)
        for v in vs:
            out.append(q + c['side'] * ((l + (r - l) * v) * c['scale'] * (-1 if c['flip'] else 1)))
    share = min(1.0, (c['span'][1] - c['span'][0]) / p.h)
    return out, p.ink * c['scale'] ** 2 * share / len(out)


def density(cards, cell=0.25):
    """Leaf area per cubic metre."""
    S, A = [], []
    for c in cards:
        s, a = card_samples(c)
        S += s
        A += [a] * len(s)
    S, A = np.array(S), np.array(A)
    lo = S.min(0) - cell * 2
    n = np.ceil((S.max(0) + cell * 2 - lo) / cell).astype(int) + 1
    g = np.zeros(n, np.float32)
    i = ((S - lo) / cell).astype(int)
    np.add.at(g, (i[:, 0], i[:, 1], i[:, 2]), A)
    return gaussian_filter(g, 0.8) / cell ** 3, lo.astype(np.float32), cell


@nb.njit(parallel=False, fastmath=True)
def march(P, g, lo, cell, dirs, far, start):
    """For each point and direction: the leaves met on the way out of the
    crown (m2 per m2), and how far the crown goes."""
    n, m = P.shape[0], dirs.shape[0]
    tau = np.zeros((n, m), np.float32)
    out = np.zeros((n, m), np.float32)
    nx, ny, nz = g.shape
    st = cell * 0.7
    steps = int(far / st)
    for i in range(n):
        for j in range(m):
            s = 0.0
            x = (P[i, 0] + dirs[j, 0] * start - lo[0]) / cell
            y = (P[i, 1] + dirs[j, 1] * start - lo[1]) / cell
            z = (P[i, 2] + dirs[j, 2] * start - lo[2]) / cell
            dx, dy, dz = dirs[j, 0] * st / cell, dirs[j, 1] * st / cell, dirs[j, 2] * st / cell
            last = 0.0
            for q in range(steps):
                a, b, c = int(math.floor(x)), int(math.floor(y)), int(math.floor(z))
                x += dx
                y += dy
                z += dz
                if b >= ny or (dy >= 0 and (a < -40 or c < -40 or a > nx + 40 or c > nz + 40)):
                    break
                if a < 0 or b < 0 or c < 0 or a >= nx or c >= nz:
                    continue
                v = g[a, b, c]
                s += v
                if v > 0.12:
                    last = start + (q + 1) * st
            tau[i, j] = s * st
            out[i, j] = last
    return tau, out


def fibonacci(n):
    i = np.arange(n) + 0.5
    y = 1 - 2 * i / n
    a = i * 2.399963229728653
    r = np.sqrt(1 - y * y)
    return np.stack([np.cos(a) * r, y, np.sin(a) * r], 1)


SKY = fibonacci(64).astype(np.float32)
SKY_W = ((0.55 + 0.45 * SKY[:, 1]) * (SKY[:, 1] > -0.75)).astype(np.float32)
E = math.radians(42)
# the sun on the right, behind the viewer, on the left, behind the tree
SUNS = np.array([(math.cos(E), math.sin(E), 0), (0, math.sin(E), math.cos(E)), (-math.cos(E), math.sin(E), 0), (0, math.sin(E), -math.cos(E))], np.float32)


def sky_light(P, grid, k=0.42):
    """Share of the light of the sky at each point, and where it comes from."""
    g, lo, cell = grid
    tau, _ = march(np.asarray(P, np.float32), g, lo, cell, SKY, 7.0, cell * 0.7)
    t = np.exp(-k * tau) * SKY_W
    return t.sum(1) / SKY_W.sum(), t @ SKY


def sun_light(P, grid, k, start=0.25):
    """Share of the sun, for the four SUNS, and metres of crown on the way."""
    g, lo, cell = grid
    tau, out = march(np.asarray(P, np.float32), g, lo, cell, SUNS, 24.0, start)
    return np.exp(-k * tau), out


# -------------------------------------------------------------- meshing ---
def ring_pick(p, r, tol):
    """Fewer rings on a branch: keeps the bends (Douglas-Peucker; tol: how far
    a bend may be cut, in metres and in shares of the radius, then in metres
    for the twigs)."""
    keep = {0, len(p) - 1}

    def rec(a, b):
        if b - a < 2:
            return
        t = np.arange(a + 1, b)
        d = p[b] - p[a]
        L = max(np.linalg.norm(d), 1e-9)
        w = p[t] - p[a]
        e = np.linalg.norm(w - np.outer(w @ d / L ** 2, d), axis=1) / np.where(r[t] < 0.017, tol[2], np.maximum(tol[0], tol[1] * r[t]))
        k = e.argmax()
        if e[k] > 1:
            keep.add(a + 1 + k)
            rec(a, a + 1 + k)
            rec(a + 1 + k, b)
    rec(0, len(p) - 1)
    return sorted(keep)


class Mesh:
    def __init__(self):
        self.P, self.N, self.U, self.T = [], [], [], []
        self.E, self.S = [], []  # where the light is measured; from the middle of the card to this corner
        self.I = []  # (depth of the piece, triangles)
        self.raster = 0.0  # m2 of cards

    def tube(self, w, sides, tol, lod, collar, on=None):
        """sides: how many, by radius; on: the line of the bearing branch in this
        mesh: the branch starts there."""
        count = lambda r: next(k for lim, k in sides if r >= lim)
        p, r, tint = w['p'], w['r'], w['tint']
        if on is not None:
            p = pulled(p, nearest(*on, p[0])[1], 0.9)
        full = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        turns, spread, feet = max(1, round(TAU * r[: max(1, len(r) // 2)].max() / 1.0)), None, 0  # a column of bark is about 1 m wide
        if w['foot']:
            # a trunk is looked at from close by: more rings under the crown,
            # most of them where it spreads into its roots
            turns, spread = w['foot']
            hs = ((-0.6, -0.14, 0.03, 0.13, 0.25, 0.42, 0.68, 1.10), (-0.6, 0.0, 0.34))[lod]
            n = int(np.argmax(p[:, 1] > 1.6)) + 1
            k = [i for i in ring_pick(p, r, (tol[0] if lod else 0.012, 0, 0.03)) if hs[-1] + 0.3 < p[i, 1] < 4.5] + [i for i in ring_pick(p, r, tol) if p[i, 1] >= 4.5]
            at = lambda a: np.interp(hs, p[:n, 1], a[:n])
            p, r, tint, full = np.concatenate([np.stack([at(p[:, q]) for q in range(3)], 1), p[k]]), np.append(at(r), r[k]), np.append(at(tint), tint[k]), np.append(at(full), full[k])
            feet = 0 if lod else len(hs)
        else:
            k = ring_pick(p, r, tol)
            if collar and w['on'] is not None:
                # it comes out of the bearing branch through a collar
                R = nearest(w['on']['p'], w['on']['r'], p[0])[2]
                r0 = r[min(1, len(r) - 1)]
                at = [0.0, 0.80 * R, R + 0.55 * r0, R + 2.6 * r0]
                big = [1.15, min(1.70, 0.92 * R / r0), 1.26, 1.0]
                far = [i for i in k if full[i] > at[-1] + 1.2 * r0]
                if len(far) and full[-1] > at[-1] * 1.5:
                    f = lambda a: np.interp(at, full, a)
                    p, r, tint, full = np.concatenate([np.stack([f(p[:, q]) for q in range(3)], 1), p[far]]), np.append(f(r) * big, r[far]), np.append(np.maximum(f(tint), tint[0]), tint[far]), np.append(at, full[far])
                else:
                    p, r, tint, full = p[k], r[k], tint[k], full[k]
            else:
                p, r, tint, full = p[k], r[k], tint[k], full[k]
        d = np.gradient(p, axis=0)
        x, frame = perp([1, 0.02, 0.01], unit(d[0])), []
        for i in range(len(p)):
            a = unit(d[i])
            x = perp(x, a)
            frame.append((x, np.cross(x, a), a))
        tri = []

        pointed = r[-1] < 0.02

        def rings(which, sides):
            base = len(self.P)
            for i in which:
                x, z, a = frame[i]
                h = p[i][1]
                for j in range(sides + 1):
                    t = j / sides * TAU
                    n = x * math.cos(t) + z * math.sin(t)
                    q = p[i] + n * (r[i] if i < len(p) - 1 or not pointed else 0.001)
                    if spread:
                        f = spread(None if lod else t, h)
                        q = p[i] + n * r[i] * f
                        if not lod:
                            # square to the surface, not to the axis
                            e = 0.02
                            n = unit(n - (z * math.cos(t) - x * math.sin(t)) * (spread(t + e, h) - spread(t - e, h)) / (2 * e * f) - a * r[i] * (spread(t, h + e) - spread(t, h - e)) / (2 * e))
                    self.P.append(q)
                    self.E.append(q)
                    self.N.append(n)
                    self.S.append((0, 0, 0))
                    self.U.append((j / sides * turns / 8, full[i] / 32 + 0.025))
                    self.T.append((1.0, min(1.0, 0.012 / max(r[i], 0.012)) * 0.6, w['bark'] / 255, tint[i]))
            q = sides + 1
            for i in range(len(which) - 1):
                for j in range(sides):
                    a = base + i * q + j
                    tri.extend([a, a + q, a + 1])
                    if not pointed or which[i + 1] < len(p) - 1:
                        tri.extend([a + 1, a + q, a + q + 1])
            return base + (len(which) - 1) * q
        a = max(0, feet - 1)
        k = count(r[a:].max())
        if feet:
            # twice as many sides for the roots; where the plain trunk starts,
            # every other point is set on its side, so that they join
            last = rings(range(feet), k * 2)
            for j in range(1, k * 2, 2):
                for q in (self.P, self.E):
                    q[last + j] = (q[last + j - 1] + q[last + j + 1]) / 2
        # thinner and thinner: fewer and fewer sides
        while a < len(p) - 1:
            b = a + 1
            while b < len(p) - 1 and count(r[b]) >= k:
                b += 1
            rings(range(a, b + 1), k)
            a, k = b, count(r[b])
        self.I.append((float(p[:, 2].mean()), tri))
        return p, r

    def card(self, c, rows):
        """rows: how many rows of points (the folded ones have a middle line)."""
        pic = PICS[c['spray']]
        G, U = card_points(c, rows)
        if G is None:
            return
        base = len(self.P)
        n, q = G.shape[:2]
        mid = (G[0].mean(0) + G[-1].mean(0)) / 2
        far = max(np.linalg.norm(G[i, j] - mid) for i in (0, -1) for j in (0, -1)) / c['round']
        kind = kind_of(c)
        for i in range(n):
            for j in range(q):
                self.P.append(G[i, j])
                self.E.append(G[i, j])
                self.N.append((0, 1, 0))
                self.S.append((G[i, j] - mid) / far)
                self.U.append(U[i, j])
                t = i / (n - 1)
                self.T.append((1.0, c['flex'] * (0.35 + 0.65 * t), kind, c['rnd']))
        tri = []
        for i in range(n - 1):
            for j in range(q - 1):
                a = base + i * q + j
                tri += [a, a + 1, a + q + 1, a, a + q + 1, a + q]
                e, f, g, h = G[i, j], G[i, j + 1], G[i + 1, j + 1], G[i + 1, j]
                self.raster += 0.5 * (np.linalg.norm(np.cross(f - e, g - e)) + np.linalg.norm(np.cross(g - e, h - e)))
        self.I.append((float(mid[2]), tri))

    def arrays(self):
        # the pieces that face the picture's side first: a tree turns that side
        # to the camera when it comes, so what is behind is mostly hidden
        # before the card has to draw it
        I = [i for _, t in sorted(self.I, key=lambda t: -t[0]) for i in t]
        return [np.array(x, np.float32) for x in (self.P, self.N, self.U, self.T, self.E, self.S)] + [np.array(I, np.uint32)]


def reach(c):
    """Points of the plant round the leaves of a card (its folds aside)."""
    sp, k = c['spine'], c['scale'] * (-1 if c['flip'] else 1)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(sp, axis=0), axis=1))])
    s = c['span'][0] + (c['span'][1] - c['span'][0]) * s / s[-1]
    q = np.array(PICS[c['spray']].corners(*c['span']))
    return np.stack([np.interp(q[:, 1], s, sp[:, i]) for i in range(3)], 1) + c['side'] * (q[:, :1] * k)


def card_points(c, rows):
    """The points of a card (rows x columns), and their place in the atlas."""
    pic = PICS[c['spray']]
    ya, yb = c['span']
    h = hull(c['spray'], round(ya, 3), round(yb, 3), rows)
    if h is None:
        return None, None
    sp, side, k = c['spine'], c['side'], c['scale'] * (-1 if c['flip'] else 1)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(sp, axis=0), axis=1))])
    s = ya + (yb - ya) * s / s[-1]
    u0, v0, u1, v1 = pic.uv
    P, U = [], []
    for y, l, r in zip(*h):
        q = np.array([np.interp(y, s, sp[:, a]) for a in range(3)])
        e = 0.02 * (yb - ya)
        d = np.array([np.interp(y + e, s, sp[:, a]) - np.interp(y - e, s, sp[:, a]) for a in range(3)])
        nn = np.cross(side, unit(d))
        cols = (l, r) if not c['fold'] else (min(l, -0.004), 0.0, max(r, 0.004))
        row, uv = [], []
        for x in cols:
            b = c['fold']
            row.append(q + side * (x * k * math.cos(b)) - nn * (abs(x) * c['scale'] * math.sin(b)) if b else q + side * (x * k))
            uv.append((u0 + (u1 - u0) * (x - pic.x0) / pic.w, v0 + (v1 - v0) * (y - pic.y0) / pic.h))
        P.append(row)
        U.append(uv)
    return np.array(P), np.array(U)
