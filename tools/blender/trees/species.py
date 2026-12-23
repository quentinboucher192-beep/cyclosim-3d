# species.py: how the six plants grow. Each function returns a Plant
# (plant.py): wood that holds together, and the sprays at the ends of the
# branches. What fills the crown behind them, the light meshes and the light
# are the business of grow.py.
import math
import numpy as np
from scipy.spatial import cKDTree
from plant import Plant, PICS, UP, TAU, unit, mix, smooth, perp, polar, turned, smooth_line, curve, roots


# ------------------------------------------------------- growing by itself ---
def colonize(points, lines, step, reach, kill, rng, tropism=(0, 0, 0), iters=400, keep=0.55, turn=0.45, centre=None):
    """Space colonization: the wood grows toward the places that still have
    no leaves. lines: the trunk, then the limbs that it bears already. keep:
    share of the direction of the parent, supple instead of zigzag; turn:
    cosine of the sharpest bend of a shoot (no hooks, no hairpins); centre:
    the branches do not come back toward it."""
    P, parent = [], []
    for k, r in enumerate(lines):
        r = np.asarray(r, float)
        on = -1 if not k else int(np.linalg.norm(np.array(P[: len(lines[0])]) - r[0], axis=1).argmin())
        for i, q in enumerate(r):
            if k and i == 0:
                continue
            P.append(q)
            parent.append(on if (i == 0 or (k and i == 1)) else len(P) - 2)
    P, parent = np.array(P), list(parent)
    pts = np.asarray(points, float)
    trop = np.asarray(tropism, float)
    kids = {}
    for a in parent:
        kids[a] = kids.get(a, 0) + 1
    tries = {}
    for _ in range(iters):
        if len(pts) == 0:
            break
        tree = cKDTree(P)
        d, i = tree.query(pts, distance_upper_bound=reach)
        ok = np.isfinite(d)
        if not ok.any():
            break
        v = pts[ok] - P[i[ok]]
        v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
        S = np.zeros_like(P)
        np.add.at(S, i[ok], v)
        act = np.unique(i[ok])
        dirs = S[act]
        dirs /= np.maximum(np.linalg.norm(dirs, axis=1, keepdims=True), 1e-9)
        pr = np.array([parent[a] for a in act])
        has = pr >= 0
        pd = np.zeros_like(dirs)
        pd[has] = P[act[has]] - P[pr[has]]
        pd /= np.maximum(np.linalg.norm(pd, axis=1, keepdims=True), 1e-9)
        dirs = dirs + keep * pd + trop + rng.normal(0, 0.10, dirs.shape)
        dirs /= np.maximum(np.linalg.norm(dirs, axis=1, keepdims=True), 1e-9)
        # a side shoot may leave square to its branch, the end of a branch
        # only bends a little
        c = (dirs * pd).sum(1)
        least = np.where([kids.get(a, 0) > 0 for a in act], 0.02, turn)
        bent = c < least
        if bent.any():
            o = dirs[bent] - pd[bent] * c[bent][:, None]
            o /= np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-9)
            l = least[bent][:, None]
            dirs[bent] = pd[bent] * l + o * np.sqrt(1 - l * l)
        new = P[act] + dirs * step
        dn, _ = tree.query(new)
        good = dn > step * 0.5  # no two shoots at the same place
        if centre is not None:
            away = P[act] - centre
            away /= np.maximum(np.linalg.norm(away, axis=1, keepdims=True), 1e-9)
            good &= (dirs * away).sum(1) > -0.10
        for a in act:
            tries[a] = tries.get(a, 0) + 1
        good &= np.array([tries[a] <= 3 for a in act])
        if not good.any():
            break
        base = len(P)
        P = np.vstack([P, new[good]])
        for a in act[good]:
            parent.append(int(a))
            kids[a] = kids.get(a, 0) + 1
        dk, _ = cKDTree(P[base:]).query(pts)
        pts = pts[dk > kill]
    return P, np.array(parent)


def chains(P, parent, tip_r, power, base_r):
    """Radii by the pipe rule, then the branches as polylines, thickest first."""
    n = len(P)
    r = np.zeros(n)
    kids = [[] for _ in range(n)]
    for i, p in enumerate(parent):
        if p >= 0:
            kids[p].append(i)
    d = np.zeros(n, int)
    for i, p in enumerate(parent):  # parents always come first
        d[i] = d[p] + 1 if p >= 0 else 0
    for i in np.argsort(-d, kind='stable'):
        r[i] = tip_r if not kids[i] else sum(r[k] ** power for k in kids[i]) ** (1 / power)
    m = r.max()
    r = tip_r * (r / tip_r) ** (math.log(base_r / tip_r) / math.log(m / tip_r))
    out = []
    stack = [(i, -1) for i, p in enumerate(parent) if p < 0]
    while stack:
        i, frm = stack.pop()
        line = ([frm] if frm >= 0 else []) + [i]
        while kids[i]:
            ks = sorted(kids[i], key=lambda k: -r[k])
            for k in ks[1:]:
                stack.append((k, i))
            i = ks[0]
            line.append(i)
        rr = r[line].copy()
        if frm >= 0:
            rr[0] = rr[1]  # a side branch is thinner than its parent
        out.append((P[line], rr, np.array(line)))
    out.sort(key=lambda c: (-c[1][0], c[2][-1]))
    return out, r, kids


def crown_points(rng, n, lobes, core=0.25):
    """Points where leaves are wanted: mostly on the skin of a cloud of
    spheres (x, y, z, r), some inside."""
    lobes = np.asarray(lobes, float)
    out = []
    vol = lobes[:, 3] ** 2
    while len(out) < n:
        l = lobes[rng.choice(len(lobes), p=vol / vol.sum())]
        d = unit(rng.normal(0, 1, 3))
        r = l[3] * (rng.uniform(0.80, 1.0) if rng.random() > core else rng.uniform(0.2, 0.8))
        p = l[:3] + d * r * np.array([1, 0.92, 1])
        q = np.linalg.norm((p - lobes[:, :3]) / lobes[:, 3:4], axis=1)
        if (q < 0.62).any() and rng.random() > core * 0.7:
            continue
        out.append(p)
    return np.array(out)


# ---------------------------------------------------------------- the oak ---
def oak(rng):
    """Pedunculate oak grown in the open, 15 m: a short trunk, nine crooked
    limbs, a broad crown of uneven masses, with leaves at the ends of twigs
    that point everywhere."""
    t = Plant('oak', 'oak')
    trunk = np.array([[0, -0.6, 0], [0, 0.0, 0], [0.02, 0.5, 0.01], [0.05, 1.1, 0.03], [0.10, 1.8, 0.03], [0.11, 2.5, -0.01], [0.06, 3.2, -0.07], [0.00, 3.9, -0.09], [-0.02, 4.7, -0.05], [0.04, 5.5, 0.05], [0.14, 6.4, 0.14], [0.16, 7.3, 0.14], [0.08, 8.2, 0.05]])
    at = lambda h: np.array([np.interp(h, trunk[:, 1], trunk[:, k]) for k in range(3)])
    limbs = []
    n = 10
    for i in range(n):
        u = i / (n - 1)
        h = 3.15 + 4.2 * u ** 1.1 + rng.uniform(-0.12, 0.12)
        az = i * 2.399963 + 0.6 + rng.normal(0, 0.22)
        L = mix(6.0, 3.6, u) * rng.uniform(0.88, 1.10)
        el0, el1 = math.radians(mix(34, 58, u) + rng.normal(0, 5)), math.radians(mix(8, 40, u) + rng.normal(0, 6))
        q, pts = at(h), [at(h)]
        m = max(5, round(L / 0.55))
        ph, bend = rng.uniform(0, TAU), rng.uniform(0.20, 0.34)
        for j in range(m):
            v = (j + 0.5) / m
            # out of the trunk, then flatter, and up again to the light; it
            # changes its mind on the way, as oaks do
            el = mix(el0, el1, smooth(0, 0.55, v)) + math.radians(24) * smooth(0.6, 1, v) + 0.16 * math.sin(v * 9.0 + ph * 1.7)
            a = az + bend * math.sin(v * 7.5 + ph) * smooth(0, 0.3, v)
            q = q + polar(a, el) * (L / m)
            pts.append(q)
        limbs.append(np.array(pts))
    # masses of leaves of all sizes over a dome, wider low down, with gaps
    lobes = [(0.1, 8.8, 0, 3.2), (0.3, 11.2, 0.2, 2.5), (0, 6.6, 0, 2.3)]
    m = 56
    for i in range(m):
        y = 0.02 + 0.98 * (i + 0.5) / m
        a = i * 2.399963 + rng.normal(0, 0.22)
        h = 5.1 + 8.6 * y
        half = float(np.interp(y, [0, 0.15, 0.4, 0.65, 0.85, 1.0], [5.0, 5.8, 5.9, 5.1, 3.6, 1.2]))
        r = 0.95 + 1.05 * rng.random() ** 1.5
        k = (half + 1.4 - r) * rng.uniform(0.84, 1.08)
        lobes.append((math.cos(a) * k, h + rng.normal(0, 0.40), math.sin(a) * k, r))
    for l in limbs:  # and at the end of each limb
        lobes.append((*(l[-1] + unit(l[-1] - l[-2]) * 0.5), rng.uniform(1.0, 1.5)))
    pts = crown_points(rng, 4600, lobes, 0.18)
    pts = pts[(pts[:, 1] > 4.35) & (np.hypot(pts[:, 0], pts[:, 2]) > np.interp(pts[:, 1], [3.7, 6, 9], [2.6, 1.6, 0]))]
    P, par = colonize(pts, [trunk, *limbs], 0.44, 3.0, 0.74, rng, (0, 0.04, 0), centre=np.array([0, 5.5, 0]))
    ch, r, kids = chains(P, par, 0.0085, 2.25, 0.265)
    for p, rr, idx in ch:
        first = idx[0] == 0
        t.tube(smooth_line(p, 1 if first else 2), rr, tint=[smooth(0.008, 0.05, x) for x in rr], foot=roots(13, 5, 0.22, 1.20, 3) if first else None)
    t.join()
    centre = np.array([0.1, 7.0, 0])
    for w in t.wood:
        if w['foot']:
            continue
        p = w['p']
        d = unit(p[-1] - p[max(0, len(p) - 3)])
        out = unit((p[-1] - centre) * [1, 0.8, 1])
        ends(t, rng, 'oak', p[-1], d, out, 1.22, tie=w)
        # further back on a long one, side twigs of the same kind
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        for k in range(int(min(4, s[-1] / 0.8))):
            a = s[-1] - (k + 0.7) * 0.8 * rng.uniform(0.85, 1.15)
            i = int(np.clip(np.searchsorted(s, a) - 1, 0, len(p) - 2))
            if a < 0.4 or w['r'][i] > 0.030:
                continue
            q = p[i] + (p[i + 1] - p[i]) * ((a - s[i]) / max(1e-6, s[i + 1] - s[i]))
            d = unit(p[i + 1] - p[i])
            o = perp(rng.normal(0, 1, 3) + out * 1.0 + UP * 0.35, d)
            ends(t, rng, 'oak', q, unit(d * 0.75 + o), out, 1.10, tie=w)
    return t


def ends(t, rng, kind, q, d, out, size, tie=None, sag=0.0, wild=0.22):
    """The end of a branch of a broadleaf: its three crossed pictures."""
    g = unit(d + out * 0.35 + UP * 0.10 + rng.normal(0, wild, 3))
    # the leaves turn their face to the light: up, and a little outwards
    sky = unit(UP * 0.8 + out * 0.45 + rng.normal(0, 0.34, 3))
    name = f'{kind}_' + 'abc'[rng.integers(3)]
    k = size * rng.uniform(0.82, 1.20)
    t.spray(name, np.asarray(q) - g * 0.05 * k, g, sky, k, droop=sag + rng.uniform(0.02, 0.20), flip=rng.random() < 0.5, at=rng.uniform(0.52, 0.72), prio=rng.random(), tie=tie)


# -------------------------------------------------------------- the birch ---
def birch(rng):
    """Silver birch, 15.5 m: a slender white trunk up to the top, fine rising
    branches that arch over, and tresses of small leaves that hang from them."""
    t = Plant('birch', 'birch')
    H = 15.5
    axis = lambda h: np.array([0.34 * math.sin(h * 0.26) * smooth(0, 8, h), h, 0.24 * math.sin(h * 0.33 + 2.0) * smooth(0, 8, h) - 0.22 * smooth(0, 8, h)])
    radius = lambda h: 0.122 * (1 - max(h, 0) / (H + 0.3)) ** 0.9 + 0.005
    reach = lambda h: float(np.interp(h, [2.6, 4.0, 6.0, 8.5, 11.0, 13.0, 14.6, 15.5], [1.5, 2.3, 2.95, 3.15, 2.75, 1.95, 1.0, 0.35]))
    hs = np.concatenate([[-0.6, 0.0, 0.25, 0.8], np.arange(1.5, H - 0.1, 0.62)])
    t.tube([axis(h) for h in hs], [radius(h) for h in hs], tint=[smooth(0.018, 0.040, radius(h)) for h in hs], foot=roots(14, 4, 0.22, 0.75, 1))
    n = 50
    for i in range(n):
        u = (i + rng.uniform(-0.45, 0.45)) / (n - 1)
        h = min(H - 0.7, 3.55 + (H - 4.2) * max(0, u) ** 0.94)
        az = i * 2.399963 + rng.normal(0, 0.30)
        high = smooth(H - 5, H - 1, h)
        # a branch rises, then its end bows down; no two the same
        e0 = math.radians(mix(56, 68, high) + rng.normal(0, 8))
        over = math.radians(mix(76, 30, high) + rng.normal(0, 16))
        L = reach(h + 1.3) * rng.uniform(0.72, 1.22) * mix(1.12, 1.0, high)
        m = max(4, round(L / 0.42))
        q, pts = axis(h), [axis(h)]
        ph = rng.uniform(0, TAU)
        for j in range(m):
            v = (j + 0.5) / m
            q = q + polar(az + 0.24 * math.sin(v * 5 + ph), e0 - over * v ** 1.8 + 0.07 * math.sin(v * 11 + ph)) * (L * 1.12 / m)
            pts.append(q)
        pts = np.array(pts)
        r0 = min(0.62 * radius(h), 0.0085 + 0.0075 * L)
        rr = np.linspace(1, 0.24, m + 1) * r0
        w = t.tube(pts, rr, 1, tint=[smooth(0.020, 0.042, x) * 0.8 for x in rr])
        out = polar(az, 0)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
        place = lambda a: (lambda k: (pts[k] + (pts[k + 1] - pts[k]) * ((a - s[k]) / (s[k + 1] - s[k])), unit(pts[k + 1] - pts[k])))(int(np.clip(np.searchsorted(s, a) - 1, 0, m - 1)))
        tress(t, rng, pts[-1], unit(pts[-1] - pts[-2]), out, high, w)
        # side twigs, now on one side, now on the other
        a, side = max(0.35, 0.24 * s[-1]), rng.choice([-1, 1])
        while a < s[-1] - 0.12:
            q, d = place(a)
            left = (s[-1] - a) / s[-1]
            l = (0.30 + 0.62 * left) * min(1, L / 1.9) * rng.uniform(0.7, 1.2)
            o = unit(np.cross(d, UP)) * side
            g = unit(d * 0.65 + o * rng.uniform(0.65, 1.0) + UP * rng.uniform(-0.05, 0.55))
            if l > 0.40:
                e = q + g * l * 0.55
                g2 = unit(g + out * 0.15 - UP * mix(0.55, 0.1, high) + rng.normal(0, 0.12, 3))
                e2 = e + g2 * l * 0.45
                v = t.tube([q, e, e2], [rr[min(m, int(a / s[-1] * m))] * 0.62, 0.0046, 0.0030], 2, tint=0.0)
                tress(t, rng, e2, g2, unit(out + o * 0.5), high, v)
                if l > 0.62:
                    tress(t, rng, e, unit(g + UP * 0.2 - o * 0.4), out, high, v)
            else:
                tress(t, rng, q, g, unit(out + o * 0.7), high, w)
            side = -side
            a += rng.uniform(0.24, 0.42)
    # the leading shoot
    for k in range(5):
        h = H - 1.0 + 0.2 * k
        tress(t, rng, axis(min(h, H - 0.1)), unit(UP + polar(k * 2.4, 0) * mix(0.75, 0.1, k / 4)), polar(k * 2.4, 0), 1.0, t.wood[0])
    t.join(0.5)
    return t


def tress(t, rng, q, d, out, high, tie):
    """The end of a twig of the birch: leaves that hang, or a rising shoot at
    the top of the tree."""
    if rng.random() < 0.80 * (1 - high) + 0.10:
        g = unit(d * np.array([1, 0.35, 1]) + out * 0.45 + UP * rng.uniform(-0.15, 0.40) + rng.normal(0, 0.24, 3))
        a = rng.random() < 0.55
        k = rng.uniform(0.80, 1.12) * mix(1, 0.75, high)
        t.spray('birch_a' if a else 'birch_b', np.asarray(q) - g * 0.06, g, unit(UP + rng.normal(0, 0.12, 3)), k * (1 if a else 1.18), flip=rng.random() < 0.5, views=('side', 'end'), at=0.45, flex=0.9, rows=(3, 3), prio=rng.random(), tie=tie)
    else:
        g = unit(d + UP * mix(0.1, 0.6, high) + rng.normal(0, 0.22, 3))
        t.spray('birch_c', np.asarray(q) - g * 0.06, g, unit(out * 0.7 + UP * 0.5 + rng.normal(0, 0.4, 3)), rng.uniform(0.80, 1.12) * mix(1, 0.82, high), droop=rng.uniform(0.0, 0.35) * (1 - high), flip=rng.random() < 0.5, views=('top', 'side'), flex=0.8, rows=(3, 2), prio=rng.random(), tie=tie)


# ------------------------------------------------------------- the spruce ---
def spruce(rng):
    """Norway spruce, 22 m: whorls of long fronds, hanging low down and raised
    near the top, with curtains of branchlets under the big ones."""
    t = Plant('spruce', 'spruce')
    H, R0 = 22.0, 0.25
    hs = np.concatenate([[-0.6, 0.0, 0.25, 0.8], np.linspace(2.0, H - 1.2, 9)])
    lean = lambda h: np.array([0.10 * math.sin(h * 0.21), h, 0.08 * math.sin(h * 0.17 + 1.3)])
    radius = lambda h: R0 * (1 - max(h, 0) / H) + 0.006
    # a cone, a little rounded: length of the branches at height h
    reach = lambda h: 4.45 * (1 - math.exp(-max(H - h, 0) / 11.5)) * mix(0.76, 1.0, smooth(0.6, 3.2, h))
    # (inside the crown the trunk is as dark as the twigs)
    trunk = t.tube([lean(h) for h in hs], [radius(h) for h in hs], tint=[1 - 0.9 * smooth(1.2, 3.6, h) for h in hs], foot=roots(11, 5, 0.26, 0.85, 2))
    tip = PICS['spruce_tip']
    for k in range(3):
        a = k * math.pi / 3
        o = lean(H - 1.75)
        t.strip('spruce_tip', [o + UP * tip.y0, o + UP * (tip.y0 + tip.h)], [math.cos(a), 0, math.sin(a)], prio=-1, flex=0.3, rows=2)

    def branch(h, az, L, el, sag, rise, side=True, cross=True):
        t.gid += 1
        b = lean(h)
        out = polar(az, 0)
        n = 6
        q, pts = b + out * radius(h) * 0.5, []
        for i in range(n + 1):
            u = i / n
            pts.append(q.copy())
            e = el - sag * math.sin(min(1, u * 1.35) * math.pi / 2) + rise * u ** 2.2
            q = q + (out * math.cos(e) + UP * math.sin(e)) * (L / n)
        pts = np.array(pts)
        s = np.cross(UP, out)
        name = 'spruce_flat_' + 'ab'[rng.integers(2)]
        # the young branches near the top are small ones, not ends of big ones
        young = mix(0.46, 1.0, smooth(0.6, 2.3, L))
        end = lambda n: PICS[n].y0 + PICS[n].h
        sc = max(rng.uniform(0.92, 1.12) * young, L / (end(name) - max(0, PICS[name].y0)))
        roll = rng.normal(0, 0.16)
        sv = unit(s * math.cos(roll) + UP * math.sin(roll))
        fold = rng.uniform(0.42, 0.72) if h < H * 0.62 else rng.uniform(0.2, 0.45)
        # (more and more of the short ones are kept toward the tip, then all of
        # them: they make the outline, and nothing else hides the trunk there)
        prio = -1 if rng.random() < smooth(H - 7.0, H - 3.2, h) else rng.random()
        span = lambda n, l, k: (round((end(n) - l / k) / 0.12) * 0.12, end(n))
        flex = 0.35 + 0.3 * L / 3.6
        t.strip(name, pts, sv, sc, span(name, L, sc), fold, rng.random() < 0.5, prio, flex, rows=4 if L > 2.2 else 3 if L > 1.3 else 2)
        if side and L > 0.95:
            name = 'spruce_side_' + 'ab'[rng.integers(2)]
            sc2 = max(rng.uniform(0.95, 1.15) * mix(0.6, 1, smooth(0.9, 2.4, L)), L * 0.97 / (end(name) - max(0, PICS[name].y0)))
            a = rng.normal(0, 0.30)
            t.strip(name, pts, unit(-UP * math.cos(a) + s * math.sin(a)), sc2, span(name, L * 0.97, sc2), 0, False, prio, 0.4 + 0.3 * L / 3.6, rows=3)
        if cross and L > 0.42 and not (h < 2.4 and L < 1.7):
            # the same branch seen from its tip, square to it: what one sees
            # of a branch that comes toward the eye: a narrow fan that hangs,
            # smaller and smaller toward the tip
            for j, u in enumerate((0.66, 0.30) if L < 1.5 else (0.84, 0.50, 0.24) if L < 2.6 else (0.66, 0.90, 0.36, 0.18)):
                f = u * n
                i = min(n - 1, int(f))
                q = pts[i] + (pts[i + 1] - pts[i]) * (f - i)
                d = unit(pts[i + 1] - pts[i])
                k = min(1.25, sc * 1.12) * mix(1.0, 0.52, smooth(0.40, 1.0, u)) * rng.uniform(0.86, 1.12)
                up = perp(UP + s * rng.normal(0, 0.20), d)
                name = 'spruce_end_' + 'abc'[rng.integers(3)]
                c = PICS[name]
                side = np.cross(up, unit(d + s * rng.normal(0, 0.26)))
                q = q + s * rng.normal(0, 0.10) * k
                t.strip(name, [q + up * c.y0 * k, q + up * (c.y0 + c.h) * k], side * (1 if rng.random() < 0.5 else -1), k, prio=prio if j == 0 else rng.random(), flex=0.6, round=0.75, rows=3)
                # (alone, in the light mesh, the small ones would be little balls)
                t.cards[-1]['small'] = u > 0.7

    h, az0 = 1.35, 0.0
    while h < H - 1.35:
        k = rng.integers(5, 8)
        az0 += rng.uniform(0.35, 0.9)
        whorl = rng.uniform(0.82, 1.10)
        for i in range(k):
            az = az0 + i * TAU / k + rng.normal(0, 0.14)
            hh = h + rng.normal(0, 0.10)
            u = min(1.0, max(0.0, hh / H))
            L = max(0.34, reach(hh) * whorl * rng.uniform(0.80, 1.10))
            el = mix(-0.16, 0.60, smooth(0.15, 0.98, u)) + rng.normal(0, 0.08)
            sag = mix(0.42, 0.10, smooth(0.1, 0.85, u)) * rng.uniform(0.7, 1.3)
            rise = mix(0.62, 0.25, smooth(0.1, 0.9, u)) * rng.uniform(0.7, 1.3)
            branch(hh, az, L, el, sag, rise)
        # shorter branches between two whorls
        for i in range(rng.integers(2, 5)):
            hh = h + rng.uniform(0.10, 0.36)
            u = min(1.0, hh / H)
            L = max(0.30, reach(hh) * rng.uniform(0.35, 0.75))
            branch(hh, rng.uniform(0, TAU), L, mix(-0.05, 0.6, u) + rng.normal(0, 0.12), 0.25, 0.35, rng.random() < 0.4)
        h += mix(0.50, 0.30, smooth(0.0, 1.0, h / H)) * rng.uniform(0.85, 1.15)
    # dead lower branches
    for i in range(9):
        hh = rng.uniform(0.7, 2.2)
        az = rng.uniform(0, TAU)
        b = lean(hh)
        L = rng.uniform(0.5, 1.3)
        d = polar(az, rng.uniform(-0.35, 0.05))
        t.tube([b, b + d * (L * 0.5 + 0.2), b + d * (L + 0.2) + UP * rng.normal(-0.04, 0.05)], [0.016, 0.010, 0.004], 2, tint=0.35)
    t.join(0.3)
    return t


# --------------------------------------------------------------- the pine ---
def pine(rng):
    """Scots pine, 17.5 m: a bare trunk, orange higher up, winding limbs and
    foliage in flat clouds."""
    t = Plant('pine', 'pine')
    H = 17.5
    hs = np.concatenate([[-0.6, 0.0, 0.3, 1.0], np.linspace(2.4, H - 0.9, 12)])
    axis = lambda h: np.array([0.32 * math.sin(h * 0.30) * smooth(1, 9, h), h, 0.26 * math.sin(h * 0.24 + 0.8) * smooth(1, 9, h) - 0.16 * smooth(1, 9, h)])
    radius = lambda h: 0.215 * (1 - max(h, 0) / (H + 0.4)) ** 0.62 + 0.008
    trunk = t.tube([axis(h) for h in hs], [radius(h) for h in hs], tint=[1 - smooth(3.5, 9.0, h) for h in hs], foot=roots(12, 4, 0.22, 0.62, 2))
    half = lambda h: float(np.interp(h, [5.6, 7.0, 9.5, 12.5, 15.0, 16.8, 17.6], [1.5, 2.8, 3.7, 3.55, 2.75, 1.5, 0.7]))
    tips = []
    n = 34
    for i in range(n):
        h = 6.0 + (H - 6.9) * max(0.0, (i + rng.uniform(-0.35, 0.35)) / (n - 1)) ** 0.92
        h = min(max(h, 5.8), H - 0.9)
        az = i * 2.399963 + rng.normal(0, 0.25)
        L = half(h) * rng.uniform(0.72, 1.12)
        el = mix(0.05, 0.75, smooth(8, H, h)) + rng.normal(0, 0.12)
        m = 7
        pts, d = [axis(h)], polar(az, el)
        for k in range(m):
            u = (k + 1) / m
            d = unit(d + rng.normal(0, 0.14, 3) + UP * (0.10 if u > 0.55 else -0.10 * (h < 11)))
            pts.append(pts[-1] + d * L / m)
        pts = smooth_line(np.array(pts), 1)
        r = min(0.022 + 0.030 * L / 3.7, 0.7 * radius(h))
        rr = np.linspace(r, 0.010, m + 1)
        limb = t.tube(pts, rr, 1, tint=np.linspace(0.05, 0.45, m + 1))
        tips.append((pts[-1], d, L, limb))
        # side branches on the outer part, rather flat
        for k in range(int(2 + L * 1.7)):
            u = rng.uniform(0.34, 0.97)
            f = u * m
            j = min(m - 1, int(f))
            q = pts[j] + (pts[j + 1] - pts[j]) * (f - j)
            a = unit(pts[j + 1] - pts[j])
            side = perp(np.cross(a, UP) * rng.choice([-1, 1]) + UP * rng.normal(0.15, 0.35), a)
            l = (0.55 + 0.9 * (1 - u) + 0.3) * rng.uniform(0.6, 1.15) * min(1, L / 2.6)
            d2 = unit(a * 0.55 + side)
            e = q + d2 * l * 0.55
            d3 = unit(d2 + UP * 0.45 + rng.normal(0, 0.1, 3))
            e2 = e + d3 * l * 0.45
            w = t.tube([q, e, e2], [min(0.014, rr[j] * 0.8), 0.009, 0.005], 2, tint=0.5)
            tips.append((e2, d3, l, w))
            if l > 0.7:
                tips.append((e, unit(d2 + UP * 0.6), l * 0.6, w))
    # the head of the tree
    for k in range(7):
        tips.append((axis(H - 0.9 + rng.uniform(-0.6, 0.3)), polar(k * 2.4, rng.uniform(0.6, 1.3)), 0.8, trunk))
    # what is left of the dead branches under the crown
    for i in range(9):
        h = rng.uniform(3.4, 6.4)
        az = rng.uniform(0, TAU)
        b = axis(h)
        L = 0.14 + 0.55 * rng.random() ** 2.5 + radius(h)
        d = polar(az, rng.uniform(-0.35, 0.25))
        d2 = unit(d + UP * rng.uniform(-0.7, 0.2) + rng.normal(0, 0.25, 3))
        t.tube([b, b + d * L * 0.6, b + d * L * 0.6 + d2 * L * 0.4], [0.024, 0.016, 0.008], 1, tint=0.75)
    t.join(0.5)
    for p, d, l, w in tips:
        out = unit([p[0], 0.0, p[2]])
        for k in range(4 if l > 0.9 else 3):
            g = unit(d * 0.55 + out * 0.25 + UP * rng.uniform(0.25, 0.95) + rng.normal(0, 0.42, 3))
            f = unit(out * 0.5 + UP * rng.uniform(-0.2, 1.0) + rng.normal(0, 0.75, 3))
            card(t, rng, 'pine_' + 'abcd'[rng.integers(4)], p - g * 0.25 + rng.normal(0, 0.14, 3), g, f, rng.uniform(0.78, 1.08), 0.25, flex=0.45, tie=w)
    return t


def card(t, rng, spray, root, grow, face, scale, bend=0.0, flex=0.6, tie=None, round=0.35, rows=2, prio=None):
    """One card growing from `root` toward `grow`, its front turned to `face`."""
    t.gid += 1
    p = PICS[spray]
    g = unit(grow)
    n = perp(face, g)
    s = np.cross(g, n)
    a, h = p.y0 * scale, p.h * scale
    p0 = np.asarray(root, float) + g * a
    g2 = unit(g - n * bend)
    t.strip(spray, [p0, p0 + g * h * 0.5, p0 + g * h * 0.5 + g2 * h * 0.5], s, scale, None, 0, rng.random() < 0.5, rng.random() if prio is None else prio, flex, tie, round, rows)


# --------------------------------------------------------------- the bushes ---
def bush(name, rng, bark, sprays, lobes, stems, base, points, count, scale, step, tip, stem_r, tint, droop=0.0, flex=0.8, centre=(0, 0.5, 0), lie=0.7, facing=0.7, shoots=0, shoot=None, wild=0.42, foot=0.10):
    """Many stems from the ground into a rounded mass."""
    t = Plant(name, bark)
    centre = np.asarray(centre, float)
    pts = crown_points(rng, points, lobes, 0.35)
    # the leaves start at the ground here, higher there
    a = np.arctan2(pts[:, 2], pts[:, 0])
    pts = pts[pts[:, 1] > foot + (0.14 * (1 + np.sin(a * 3 + 1.0) * np.sin(a * 2)) if shoots else 0)]
    k = 0
    P, par = [], []
    lines = []
    for i in range(stems):
        a = i * 2.399963
        b = np.array([math.cos(a), 0, math.sin(a)]) * base * math.sqrt((i + 0.5) / stems)
        d = unit(b * 1.1 / base + UP * 1.3 + rng.normal(0, 0.12, 3))
        lines.append(np.array([b - UP * 0.25, b, b + d * step, b + d * step * 2]))
    # every stem grows alone, toward the leaves that are nearest to it
    own = np.argmin([np.linalg.norm((pts - l[1]) - np.outer((pts - l[1]) @ unit(l[3] - l[1]), unit(l[3] - l[1])), axis=1) for l in lines], 0)
    nodes = []
    for i, l in enumerate(lines):
        q = pts[own == i]
        if not len(q):
            continue
        P, par = colonize(q, [l], step, step * 9, step * 2.0, rng, (0, 0.08, 0))
        ch, r, kids = chains(P, par, tip, 2.4, stem_r * rng.uniform(0.75, 1.1))
        for p, rr, idx in ch:
            t.tube(smooth_line(p, 1), rr, 1 if idx[0] == 0 else 2, tint=tint, free=idx[0] == 0)
        for j in range(len(P)):
            if par[j] >= 0 and (not kids[j] or r[j] < tip * 2.6):
                nodes.append((P[j], unit(P[j] - P[par[j]]), not kids[j]))
    t.join(0.25)
    tipsq = [n for n in nodes if n[2]]
    rest = [n for n in nodes if not n[2]]
    rng.shuffle(rest)
    sites = tipsq + list(rest)
    for k in range(count):
        q, a, end = sites[k % len(sites)] if k < len(sites) else sites[rng.integers(len(sites))]
        out = unit((q - centre) * np.array([1, 0.8, 1]))
        g = unit(a * (0.75 if end else 0.25) + out * 0.6 + UP * (0.12 - droop) + rng.normal(0, wild, 3))
        f = unit(out * 0.55 + UP * lie + rng.normal(0, facing, 3))
        card(t, rng, sprays[rng.integers(len(sprays))], q - g * 0.10 * scale + rng.normal(0, 0.10 * scale, 3), g, f, scale * rng.uniform(0.76, 1.18), rng.uniform(-0.1, 0.3), flex, rows=3 if scale > 0.6 else 2)
    # long shoots that stand out of the mass, two crossed pictures for each:
    # the outline of a real shrub is never a clean ball
    top = sorted([n for n in tipsq if n[0][1] > 0.8], key=lambda n: -n[0][1] - 0.7 * math.hypot(n[0][0], n[0][2]) + rng.normal(0, 0.45))
    taken = []
    for q, _, _ in top:
        if len(taken) >= shoots:
            break
        if taken and min(np.linalg.norm(q - o) for o in taken) < 0.42:
            continue
        taken.append(q)
        out = unit([q[0], 0.0, q[2]])
        d = unit(UP * rng.uniform(0.55, 1.15) + out * rng.uniform(0.25, 0.95) + rng.normal(0, 0.16, 3))
        k = rng.uniform(0.72, 1.05)
        p = PICS[shoot]
        L = (p.y0 + p.h) * k
        root = q - d * L * rng.uniform(0.12, 0.30) + d * p.y0 * k
        e = root + d * p.h * k * 0.5
        spine = [root, e, e + unit(d + out * 0.30 - UP * 0.18) * p.h * k * 0.5]
        x = perp(rng.normal(0, 1, 3), d)
        rnd = -1 - rng.random()  # (always kept)
        t.gid += 1
        for side in (x, np.cross(d, x)):
            t.strip(shoot, spine, side, k, None, 0, rng.random() < 0.5, rnd, flex, rows=3)
    return t


def hornbeam(rng):
    """Hornbeam bush, 3.5 m: stems spreading from one stool, layers of flat
    sprays, long shoots all round."""
    lobes = [(0, 1.3, 0, 0.95), (0.1, 0.8, -0.1, 0.9), (0.05, 2.1, 0.10, 0.75)]
    # many small masses: large ones look like a cabbage. Evenly spread (R2
    # sequence), a gap between them would be a black hole in the leaves
    for i in range(84):
        a = TAU * 0.5698403 * i + rng.normal(0, 0.10)
        y = 0.30 + 2.50 * ((i * 0.7548777) % 1)
        half = float(np.interp(y, [0.3, 0.9, 1.5, 2.2, 2.8], [1.30, 1.52, 1.48, 1.12, 0.52]))
        k = half * rng.uniform(0.82, 1.12) * (1 + 0.10 * math.sin(2 * a + 0.6) + 0.07 * math.sin(3 * a + 1.3 * y))
        lobes.append((math.cos(a) * k, y + rng.normal(0, 0.08), math.sin(a) * k, rng.uniform(0.22, 0.38)))
    for i in range(13):  # leaves down to the grass
        a = i * TAU / 13 + rng.normal(0, 0.12)
        k = rng.uniform(1.0, 1.45)
        lobes.append((math.cos(a) * k, rng.uniform(0.34, 0.60), math.sin(a) * k, rng.uniform(0.28, 0.42)))
    return bush('hornbeam', rng, 'oak', ['hornbeam_a', 'hornbeam_b', 'hornbeam_c'], lobes, 13, 0.42, 1700, 2900, 0.54, 0.16, 0.0048, 0.026, 0.45, centre=[0, 0.2, 0], lie=0.35, facing=0.70, shoots=44, shoot='hornbeam_shoot')


def box(rng):
    """Box, 1.8 m: a dense dome of small evergreen leaves, green to the ground."""
    lobes = [(0, 0.72, 0, 0.70), (0, 0.4, 0, 0.8)]
    for i in range(64):
        a = TAU * 0.5698403 * i + rng.normal(0, 0.12)
        y = 0.10 + 1.42 * ((i * 0.7548777) % 1)
        half = float(np.interp(y, [0.1, 0.45, 0.85, 1.2, 1.52], [0.96, 1.05, 0.94, 0.68, 0.26]))
        k = half * rng.uniform(0.82, 1.12) * (1 + 0.09 * math.sin(2 * a + 1.9) + 0.06 * math.sin(3 * a + 2.0 * y))
        lobes.append((math.cos(a) * k, y, math.sin(a) * k, rng.uniform(0.15, 0.28)))
    for i in range(14):  # green to the ground
        a = i * TAU / 14 + rng.normal(0, 0.12)
        k = rng.uniform(0.62, 1.0)
        lobes.append((math.cos(a) * k, rng.uniform(0.12, 0.22), math.sin(a) * k, rng.uniform(0.20, 0.28)))
    return bush('box', rng, 'oak', ['box_a', 'box_b'], lobes, 11, 0.40, 2000, 4200, 0.33, 0.10, 0.0036, 0.017, 0.5, flex=0.35, centre=[0, 0.0, 0], lie=0.35, facing=0.75, wild=0.85, foot=0.02)


GROW = {'spruce': spruce, 'pine': pine, 'oak': oak, 'birch': birch, 'hornbeam': hornbeam, 'box': box}
SEED = {'spruce': 5, 'pine': 8, 'oak': 3, 'birch': 4, 'hornbeam': 13, 'box': 2}
