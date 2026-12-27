"""Old houses, a stone bridge, lanterns, railings, boats: everything built here from numbers. Each part goes in a bag by material: points, faces, uv, tone."""
import numpy as np, math
class Bag:
    def __init__(s): s.d = {}
    def add(s, m, V, F, uv=None, tone=0.5):
        q = s.d.setdefault(m, [[], [], [], [], 0]); V = np.asarray(V, float); q[0].append(V); q[1] += (np.asarray(F) + q[4]).tolist(); q[2].append(np.zeros((len(V), 2)) if uv is None else np.asarray(uv, float)); q[3].append(np.full(len(V), tone) if np.ndim(tone) == 0 else np.asarray(tone)); q[4] += len(V)
    def get(s, m): q = s.d[m]; return np.concatenate(q[0]), q[1], np.concatenate(q[2]), np.concatenate(q[3])
SG = np.array([(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)], float); FC = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]; AX = [(0, 1), (0, 1), (0, 2), (1, 2), (0, 2), (1, 2)]
def box(B, m, c, size, tone=0.5, rot=None):
    """six faces with their own corners, uv in metres"""
    h = np.asarray(size, float) / 2; q = SG * h; V, U = [], []
    for f, (a, b) in zip(FC, AX): V.append(q[list(f)]); U.append(q[list(f)][:, [a, b]] + np.asarray(c)[[a, b]])
    V = np.concatenate(V); V = V @ rot.T if rot is not None else V; B.add(m, V + np.asarray(c), np.arange(24).reshape(6, 4), np.concatenate(U), tone)
def lathe(B, m, c, prof, n=12, tone=0.5):
    """a turned shape: (radius, height) pairs"""
    a = np.arange(n + 1) / n * 2 * math.pi; P = np.asarray(prof, float); V = np.stack([np.outer(P[:, 0], np.cos(a)), np.outer(P[:, 0], np.sin(a)), np.repeat(P[:, 1:2], n + 1, 1)], -1).reshape(-1, 3); i, j = np.meshgrid(np.arange(len(P) - 1), np.arange(n), indexing='ij'); k = (i * (n + 1) + j).ravel(); B.add(m, V + np.asarray(c), np.stack([k, k + 1, k + n + 2, k + n + 1], 1), np.stack([V[:, 0] + V[:, 1], V[:, 2]], 1), tone)
def house(B, r, xf, sx, y0, w, colour, floors=3, detail=True, lit=0.34):
    """one house: its front at x = xf looks to sx (+1 or -1), from y0 to y0 + w"""
    P = lambda a, z, d: np.stack(np.broadcast_arrays(xf + sx * np.asarray(d, float), y0 + np.asarray(a, float), np.asarray(z, float)), -1)
    hs = [r.uniform(3.2, 3.7)] + [r.uniform(2.75, 3.05) - 0.15 * k for k in range(floors - 1)]; top = sum(hs) + 0.45; n = max(2, int(round(w / r.uniform(2.2, 2.7)))); ca = (np.arange(n) + 0.5) * w / n; ww = r.uniform(0.92, 1.08); op = []; z = 0; shut = r.random(3) * 0.5; door = int(r.integers(n)); shop = r.random() < 0.35
    for fl, h in enumerate(hs):
        for k, a in enumerate(ca):
            if fl == 0: b, t, hw = (0.12, 2.35, 0.55) if k == door else (0.55, 2.55, w / n * 0.36) if shop else (0.95, 2.35, ww / 2)
            else: b, t, hw = z + 0.62, z + h - (0.42 if fl < floors - 1 or floors < 3 else 0.75), ww / 2
            op.append((a - hw, a + hw, b, t, 'door' if fl == 0 and k == door else 'shop' if fl == 0 and shop else 'win', fl))
        z += h
    A = np.unique(np.round(np.concatenate([[0, w], *[o[:2] for o in op]]), 4)); Z = np.unique(np.round(np.concatenate([[-0.4, 0.55, top], *[o[2:4] for o in op]]), 4)); am, zm = (A[1:] + A[:-1]) / 2, (Z[1:] + Z[:-1]) / 2
    for i in range(len(am)):      # the wall, with its holes
        for j in range(len(zm)):
            if any(o[0] < am[i] < o[1] and o[2] < zm[j] < o[3] for o in op): continue
            q = P(A[[i, i + 1, i + 1, i]], Z[[j, j, j + 1, j + 1]], 0); B.add('stone' if zm[j] < 0.55 else 'wall', q, [(0, 1, 2, 3)], np.stack([q[:, 1], q[:, 2]], 1), colour)
    def bx(m, a0, a1, z0, z1, d0, d1, tone=0.5): p, q = P(a0, z0, d0), P(a1, z1, d1); box(B, m, (p + q) / 2, np.abs(q - p), tone)
    paint = r.random()
    for a0, a1, b, t, kind, fl in op:
        dp = -0.24; tn = 0.35 + 0.3 * r.random()
        for (u0, u1, v0, v1) in ((a0, a0, b, t), (a1, a1, b, t), (a0, a1, t, t), (a0, a1, b, b)):      # the thickness of the wall
            q = np.concatenate([P([u0, u1] if v0 == v1 else [u0, u0], [v0, v1], 0), P([u1, u0] if v0 == v1 else [u0, u0], [v1, v0], dp)]); B.add('trim', q, [(0, 1, 2, 3)], np.stack([q[:, 1] + q[:, 0], q[:, 2]], 1), tn)
        if detail:
            e = 0.13
            for u0, u1, v0, v1 in ((a0 - e, a0, b, t + e), (a1, a1 + e, b, t + e), (a0, a1, t, t + e)): bx('trim', u0, u1, v0, v1, -0.02, 0.025, tn)
            if kind == 'win': bx('trim', a0 - 0.18, a1 + 0.18, b - 0.10, b, -0.05, 0.11, tn)
        if kind == 'door': bx('paint', a0, a1, b, t - 0.45, dp - 0.05, dp + 0.02, paint); bx('paint', a0, a1, t - 0.47, t - 0.41, dp - 0.05, dp + 0.05, paint); [bx('paint', a0 + 0.12 + k * 0.45, a0 + 0.50 + k * 0.45, b + 0.2 + q * 0.95, b + 0.95 + q * 0.95, dp, dp + 0.04, paint) for k in (0, 1) for q in (0, 1) if detail]; b = t - 0.41
        on = r.random() < (lit * (1.25 if kind == 'shop' else 1.0)); closed = kind == 'win' and not on and r.random() < 0.42; q = P([a0, a1, a1, a0], [b, b, t, t], dp); B.add('lit' if on else 'glass', q, [(0, 1, 2, 3)], [(0, 0), (1, 0), (1, 1), (0, 1)], r.random())
        if not detail and not on: pass
        f = 0.05; fr = [(a0, a0 + f, b, t), (a1 - f, a1, b, t), (a0, a1, b, b + f), (a0, a1, t - f, t), ((a0 + a1) / 2 - 0.03, (a0 + a1) / 2 + 0.03, b, t)] + [(a0, a1, b + (t - b) * k / 3 - 0.015, b + (t - b) * k / 3 + 0.015) for k in (1, 2)]
        for u0, u1, v0, v1 in fr: bx('frame', u0, u1, v0, v1, dp, dp + 0.045, tn)
        if kind == 'win' and detail or kind == 'win' and r.random() < 0.7:      # shutters: open against the wall, or closed
            hw = (a1 - a0) / 2
            if closed: bx('paint', a0, a1 - hw - 0.01, b, t, -0.10, -0.05, paint); bx('paint', a0 + hw + 0.01, a1, b, t, -0.10, -0.05, paint); s0 = [(a0, a0 + hw - 0.01, -0.05), (a0 + hw + 0.01, a1, -0.05)]
            else: s0 = [(a0 - hw - 0.02, a0 - 0.03, 0.055), (a1 + 0.03, a1 + hw + 0.02, 0.055)]; [bx('paint', u, v, b, t, 0.02, 0.055, paint) for u, v, _ in s0]
            if detail:
                for u, v, d in s0: [bx('paint', u + 0.05, v - 0.05, zz, zz + 0.045, d, d + 0.014, paint) for zz in np.arange(b + 0.08, t - 0.10, 0.085)]
    bx('trim', -0.05, w + 0.05, top - 0.02, top + 0.16, 0, 0.30, 0.5); bx('trim', -0.02, w + 0.02, hs[0] - 0.02, hs[0] + 0.12, 0, 0.05, 0.5)
    D = 9.0; rise = r.uniform(1.5, 2.1); ov = 0.55      # the roof, the sides, the back
    q = P([-0.12, w + 0.12, w + 0.12, -0.12], [top + 0.14, top + 0.14, top + 0.14 + rise, top + 0.14 + rise], [ov, ov, -D / 2, -D / 2]); L = math.hypot(D / 2 + ov, rise); B.add('tiles', q, [(0, 1, 2, 3)], [(0, 0), (w, 0), (w, L), (0, L)], r.random()); q = P([-0.12, w + 0.12, w + 0.12, -0.12], [top + 0.14, top + 0.14, top + 0.14 + rise, top + 0.14 + rise], [-D - ov, -D - ov, -D / 2, -D / 2]); B.add('tiles', q, [(0, 1, 2, 3)], [(0, 0), (w, 0), (w, L), (0, L)], r.random()); bx('tiles', -0.12, w + 0.12, top + 0.05, top + 0.13, 0.28, ov, 0.4)
    for a in (0, w): q = P([a] * 5, [-0.4, top + 0.14, top + 0.14 + rise, top + 0.14, -0.4], [0, 0, -D / 2, -D, -D]); B.add('wall', q, [(0, 1, 2), (0, 2, 4), (2, 3, 4)], np.stack([q[:, 0], q[:, 2]], 1), colour)
    q = P([0, w, w, 0], [-0.4, -0.4, top + 0.1, top + 0.1], -D); B.add('wall', q, [(0, 1, 2, 3)], np.stack([q[:, 1], q[:, 2]], 1), colour)
    for k in range(int(r.integers(1, 3))): a = r.uniform(0.6, w - 0.6); bx('wall', a - 0.35, a + 0.35, top + rise * 0.4, top + rise + 1.1, -D / 2 - 0.6, -D / 2 + 0.4, colour); bx('tiles', a - 0.42, a + 0.42, top + rise + 1.1, top + rise + 1.18, -D / 2 - 0.67, -D / 2 + 0.47, 0.5)
    return top
def lantern(B, x, y, z, h=3.7, arm=None):
    """a cast-iron post with its lantern (arm: held by the wall instead) -> where its light is"""
    if arm is None: lathe(B, 'iron', (x, y, z), [(0.0, 0), (0.17, 0), (0.17, 0.10), (0.12, 0.16), (0.11, 0.62), (0.075, 0.72), (0.085, 0.78), (0.052, 0.88), (0.040, h - 0.55), (0.060, h - 0.50), (0.040, h - 0.44), (0.036, h - 0.10), (0.085, h - 0.04), (0.10, h)], 14); c = np.array([x, y, z + h])
    else: c = np.array([x + arm * 0.62, y, z + h]); box(B, 'iron', (x + arm * 0.02, y, z + h + 0.25), (0.04, 0.12, 0.62)); box(B, 'iron', (x + arm * 0.33, y, z + h + 0.62), (0.66, 0.032, 0.032)); box(B, 'iron', (x + arm * 0.30, y, z + h + 0.44), (0.56, 0.022, 0.022), rot=np.array([[math.cos(0.6), 0, arm * -math.sin(0.6)], [0, 1, 0], [arm * math.sin(0.6), 0, math.cos(0.6)]]) if arm else None)
    b, t, H = 0.115, 0.185, 0.40; q = SG.copy(); q = np.stack([q[:, 0] * np.where(q[:, 2] < 0, b, t), q[:, 1] * np.where(q[:, 2] < 0, b, t), (q[:, 2] + 1) / 2 * H], 1); B.add('lamp', np.concatenate([q[list(f)] for f in FC[2:]]) * [0.96, 0.96, 1] + c, np.arange(16).reshape(4, 4), None, 0.5)
    for k in range(4):      # the four edges, the hood, the knob
        i, j = k, k + 4; p0, p1 = q[i] + c, q[j] + c; m = (p0 + p1) / 2; d = p1 - p0; L = np.linalg.norm(d); d = d / L; s = np.cross(d, [0, 0, 1.0]); s /= np.linalg.norm(s); box(B, 'iron', m, (0.018, 0.018, L), rot=np.stack([s, np.cross(d, s), d], 1))
    lathe(B, 'iron', c, [(0.30, H - 0.01), (0.31, H + 0.02), (0.20, H + 0.13), (0.09, H + 0.21), (0.05, H + 0.24), (0.055, H + 0.30), (0.0, H + 0.36)], 16); lathe(B, 'iron', c, [(0.0, -0.03), (0.13, -0.02), (0.135, 0.01), (0.0, 0.012)], 12); return c + [0, 0, 0.17]
def railing(B, P, h=1.02, step=0.135, every=2.4):
    """an iron railing along the points P"""
    P = np.asarray(P, float); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[:, :2], axis=0), axis=1))]); at = lambda s: np.array([np.interp(s, L, P[:, k]) for k in range(3)])
    for a, b in zip(np.arange(0, L[-1], every), np.append(np.arange(every, L[-1], every), L[-1])):
        p, q = at(a), at(b); d = q - p; n = np.linalg.norm(d); d = d / n; s = np.cross(d, [0, 0, 1.0]); s /= np.linalg.norm(s); R = np.stack([s, d, np.cross(s, d)], 1); m = (p + q) / 2
        for z, w in ((h, 0.05), (h - 0.14, 0.022), (0.12, 0.028)): box(B, 'iron', m + [0, 0, z], (w, n, 0.028 if w < 0.05 else 0.022), rot=R)
        lathe(B, 'iron', p, [(0.030, 0), (0.030, h - 0.02), (0.045, h), (0.045, h + 0.03), (0.025, h + 0.06), (0.0, h + 0.10)], 8)
    for s in np.arange(step / 2, L[-1], step): p = at(s); box(B, 'iron', p + [0, 0, (h - 0.02) / 2 + 0.06], (0.014, 0.014, h - 0.12))
def bridge(B, x0, x1, yb, half, deck, water, arches=4, pier=2.2):
    """round arches between piers, rings of cut stones, a string course under the road"""
    span = (x1 - x0 - pier * (arches - 1)) / arches; spring = water + 0.45; xs = np.arange(x0 - 9, x1 + 9.01, 0.25); C = [x0 + span / 2 + k * (span + pier) for k in range(arches)]
    def low(x):
        z = np.full(len(x), water - 1.5)
        for c in C: u = (x - c) / (span / 2); rise = float(deck(c)) - 0.62 - spring; z = np.where(np.abs(u) < 1, spring + rise * np.sqrt(np.maximum(1 - u * u, 0)) ** 0.9, z)
        return z
    xs = np.unique(np.concatenate([xs] + [[c - span / 2 - 1e-3, c - span / 2 + 1e-3, c + span / 2 - 1e-3, c + span / 2 + 1e-3] + list(c + span / 2 * np.cos(np.linspace(0, math.pi, 40))) for c in C])); top = deck(xs) + 0.10; lo = np.minimum(low(xs), top - 0.3); n = len(xs)
    for sg in (-1, 1): t = np.linspace(0, 1, 12); X, T_ = np.meshgrid(xs, t, indexing='ij'); Z = lo[:, None] * (1 - T_) + top[:, None] * T_; V = np.stack([X.ravel(), np.full(X.size, yb + sg * half), Z.ravel()], 1); i, j = np.meshgrid(np.arange(n - 1), np.arange(11), indexing='ij'); k = (i * 12 + j).ravel(); B.add('bridge', V, np.stack([k, k + 1, k + 13, k + 12], 1), np.stack([V[:, 0], V[:, 2]], 1), 0.5)
    V = np.concatenate([np.stack([xs, np.full(n, yb - half), lo], 1), np.stack([xs, np.full(n, yb + half), lo], 1)]); i = np.arange(n - 1); B.add('bridge', V, np.stack([i, i + 1, i + n + 1, i + n], 1), np.stack([V[:, 1], np.tile(np.concatenate([[0], np.cumsum(np.hypot(np.diff(xs), np.diff(lo)))]), 2)], 1), 0.4)
    r = np.random.default_rng(4)
    for c in C:
        rise = float(deck(c)) - 0.62 - spring; a = np.linspace(0, math.pi, 34)
        for a0, a1 in zip(a[:-1], a[1:]):
            m = (a0 + a1) / 2; p = lambda q: np.array([c + span / 2 * math.cos(q), spring + rise * max(math.sin(q), 0) ** 0.9]); u, v = p(a0), p(a1); d = v - u; L = np.linalg.norm(d); d /= L; nr = np.array([d[1], -d[0]]); nr = nr if nr @ (np.array([math.cos(m), math.sin(m)])) > 0 else -nr; q = (u + v) / 2 + nr * 0.21
            for sg in (-1, 1): box(B, 'trim', (q[0], yb + sg * (half + 0.012), q[1]), (0.44, 0.10, L * 0.985), 0.2 + 0.6 * r.random(), rot=np.array([[nr[0], 0, d[0]], [0, 1, 0], [nr[1], 0, d[1]]]))
    for k in range(arches - 1):      # cutwaters: pointed, with a sloping cap
        c = C[k] + span / 2 + pier / 2; zt = spring + 1.9
        for sg in (-1, 1): y = yb + sg * half; q = np.array([(c - pier / 2, y, 0), (c, y + sg * 1.7, 0), (c + pier / 2, y, 0)]); V = np.concatenate([q + [0, 0, water - 1.5], q + [0, 0, zt], [[c, y, zt + 1.0]]]); [B.add('bridge', V[f], [tuple(range(len(f)))] if len(f) == 4 else [(0, 1, 2)], np.stack([V[f][:, 0] + V[f][:, 1], V[f][:, 2]], 1), 0.5) for f in ([0, 1, 4, 3], [1, 2, 5, 4], [3, 4, 6], [4, 5, 6])]
    X = np.arange(x0 - 8, x1 + 8, 1.1)
    for x in X:
        a = math.atan2(float(deck(x + 0.55) - deck(x - 0.55)), 1.1); R = np.array([[math.cos(a), 0, -math.sin(a)], [0, 1, 0], [math.sin(a), 0, math.cos(a)]])
        for sg in (-1, 1): box(B, 'trim', (x, yb + sg * (half + 0.02), float(deck(x)) + 0.06), (1.09, 0.42, 0.22), 0.25 + 0.5 * r.random(), rot=R)
    return C
def boat(B, x, y, z, L=5.2, w=0.85, turn=0.0, tone=0.5):
    """a flat wooden river boat"""
    t = np.linspace(-1, 1, 21); hw = w * (1 - np.abs(t) ** 2.6 * 0.88); lift = 0.34 * np.abs(t) ** 2.2; c, s = math.cos(turn), math.sin(turn); rows = [(0.0, -0.10), (0.74, -0.10), (1.0, 0.36), (0.93, 0.36), (0.68, -0.02), (0.0, -0.02)]
    for sg in (-1, 1): V = np.stack([np.stack([sg * hw * a, t * L / 2, b + lift * (0.4 if b < 0.2 else 1)], 1) for a, b in rows], 1).reshape(-1, 3); V = np.stack([V[:, 0] * c - V[:, 1] * s, V[:, 0] * s + V[:, 1] * c, V[:, 2]], 1) + [x, y, z]; i, j = np.meshgrid(np.arange(20), np.arange(5), indexing='ij'); k = (i * 6 + j).ravel(); B.add('paint', V, np.stack([k, k + 1, k + 7, k + 6], 1), None, tone)
    for q in (-0.45, 0.05, 0.55): box(B, 'frame', (x - s * q * L / 2, y + c * q * L / 2, z + 0.24), (w * 1.75, 0.24, 0.035), 0.5, rot=np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]))
if __name__ == '__main__':
    import time; t = time.time(); r = np.random.default_rng(1); B = Bag(); print(house(B, r, -5, 1, 0, 7.5, 0.4)); lantern(B, 3, 0, 0); railing(B, [(4, 0, 0), (4, 60, 0)]); bridge(B, 4.6, 56.6, 168, 3.2, lambda x: 0.1 + 2.3 * (0.5 + 0.5 * np.cos(np.pi * np.clip((np.asarray(x, float) - 30.6) / 35, -1, 1))), -2.6); boat(B, 8, 0, -2.6)
    for m in B.d: v, f, u, q = (len(a) for a in (B.d[m][0], B.d[m][1], B.d[m][2], B.d[m][3])); print(m, v)
    print(round(time.time() - t, 2))
