"""The pass: the road cut through the winter's snow, the slopes, the summits round it."""
import numpy as np
from path import ROAD, road, place, HALF
_r = np.random.default_rng(21); LAT = _r.random((8, 256, 256))
def noise(x, y, o=0):
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - xi, y - yi; fx, fy = (q * q * q * (q * (q * 6 - 15) + 10) for q in (fx, fy)); L = LAT[o % 8]; g = lambda a, b: L[(yi + b) & 255, (xi + a) & 255]
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy
def fbm(x, y, size, octaves=5, gain=0.5, o=0):
    s, t, a, c, d = 0.0, 0.0, 1.0, 0.8, 0.6; x, y = x / size + 13.7 * o, y / size + 5.1 * o
    for i in range(octaves): s = s + a * (noise(x, y, o + i) * 2 - 1); t += a; a *= gain; x, y = (c * x - d * y) * 2.03 + 3.1, (d * x + c * y) * 2.03 + 1.7
    return s / t
def ridged(x, y, size, octaves=8, o=0):
    """sharp crests, smooth floors"""
    s, a, w, t, c, d = 0.0, 1.0, 1.0, 0.0, 0.8, 0.6; x, y = x / size + 3.3 * o, y / size + 7.7 * o
    for i in range(octaves): n = 1 - np.abs(noise(x, y, o + i) * 2 - 1) * 1.55; n = np.clip(n, 0, 1) ** 2 * w; s = s + a * n; t += a; w = np.clip(n * 1.9, 0, 1); a *= 0.50; x, y = (c * x - d * y) * 2.05 + 3.1, (d * x + c * y) * 2.05 + 1.7
    return s / t
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
FOOT = HALF + 0.42      # where the walls stand
def top(s, sg):
    """how high the wall is: on the left it comes down where the road leaves the drifts, and lets the sun in"""
    s = np.asarray(s, float)
    if sg > 0: return 4.5 + 0.55 * fbm(s, 0 * s, 11, 3, 0.5, 1) + 0.10 * fbm(s, 0 * s + 3, 1.6, 3, 0.5, 2) - 1.9 * ss(58, 84, s) - 0.4 * ss(-20, -60, s)
    return (4.25 + 0.45 * fbm(s, 0 * s + 9, 9, 3, 0.5, 3) + 0.10 * fbm(s, 0 * s + 5, 1.4, 3, 0.5, 4)) * (1 - 0.86 * ss(45.5, 58.5, s)) + 0.12 * fbm(s, 0 * s, 2.5, 3, 0.5, 5) * ss(50, 60, s)
def beyond(s, a, sg):
    """the snow above and behind the wall, over the line of its top; a = how far behind the edge"""
    n = (3.4 * fbm(s, sg * a, 62, 4, 0.5, 4) + 7.0 * ss(0.12, 0.42, fbm(s, sg * a, 48, 4, 0.55, 6)) * (0.45 + 0.9 * np.maximum(fbm(s, sg * a, 9, 4, 0.55, 7), -0.3))) * ss(16, 75, a) + 0.10 * fbm(s, sg * a, 3.2, 4, 0.5, 1) * ss(0, 1.5, a) + 0.34 * fbm(s, sg * a, 11, 3, 0.5, 2) * ss(0.5, 5, a) + 0.018 * fbm(s * 2.2, sg * a, 0.7, 3, 0.55, 3); tail = np.minimum(a, 1.2) * 0.10
    return n + tail + (0.42 * np.maximum(a - 3, 0) * ss(2, 16, a) if sg > 0 else -0.30 * np.maximum(a - 6, 0) * ss(6, 26, a) + 0.5 * np.exp(-((a - 6) / 4) ** 2))
def wall(s, sg, zs, back):
    """a mesh of one wall, from its foot to its top and then over the snow behind. zs: heights as a part of the whole (0..1); back: how far behind the edge."""
    n, m = len(zs), len(back); H = top(s, sg)[:, None]; S = np.repeat(s[:, None], n + m, 1); z = np.concatenate([H * zs[None], np.repeat(H, m, 1)], 1); q = z[:, :n]; f = S[:, :n]; o = 3 if sg > 0 else 5
    # the machine takes the snow off in passes: each leaves a step; its teeth leave grooves; the layers of the winter stand out by their hardness; lumps have come away
    step = 0.17 * ss(-0.05, 0.05, q - 1.42 - 0.07 * fbm(f, 0 * f, 2.7, 4, 0.55, o)) + 0.13 * ss(-0.05, 0.05, q - 2.85 - 0.08 * fbm(f, 0 * f + 4, 2.2, 4, 0.55, o + 1)); tilt = q + 0.10 * fbm(f, 0 * f + 2, 9, 2, 0.5, o)
    lay = 0.035 * fbm(tilt / 0.23, f / 7, 1, 3, 0.6, o) ; teeth = 0.020 * fbm(f / 0.17 + 1.4 * q, q / 2.6, 1, 3, 0.55, o + 2) + 0.012 * np.sin(2 * np.pi * (f + 0.35 * q) / 0.31 + 3 * fbm(f, q, 1.4, 2, 0.5, o)); lump = 0.075 * fbm(f, q, 0.95, 4, 0.55, o + 3) + 0.17 * ss(0.20, 0.46, fbm(f, q * 1.5, 1.9, 4, 0.55, o + 4)) + 0.16 * fbm(f, q, 5.0, 2, 0.5, o + 1)
    face = 0.045 * q + step + lay + teeth + lump - 0.35 * np.exp(-q / 0.16) * (0.6 + 0.8 * fbm(f, 0 * f, 0.9, 3, 0.5, o)); r = 0.24; u = np.clip((q - (H - r)) / r, 0, 1); face = face + r * (1 - np.sqrt(np.clip(1 - u ** 2, 0, 1))) - 0.10 * np.exp(-((q - H + 0.30) / 0.16) ** 2) * ss(-0.1, 0.5, fbm(f, 0 * f, 3.0, 3, 0.5, o + 2))
    A = np.concatenate([face, face[:, -1:] + back[None]], 1); z2 = z.copy(); z2[:, n:] += beyond(S[:, n:], np.repeat(back[None], len(s), 0), sg); S, D = S.ravel(), sg * (FOOT + A).ravel(); p = place(S, D); p[:, 2] += z2.ravel() - 0.03; a, b = len(s), n + m; i = (np.arange(a - 1)[:, None] * b + np.arange(b - 1)[None]).ravel(); F = np.stack([i, i + 1, i + b + 1, i + b], 1); F = F if sg > 0 else F[:, ::-1]
    return p, F[:, ::-1], np.stack([z.ravel(), (np.repeat(H, b, 1) - z).ravel(), np.concatenate([0 * face, np.repeat(np.minimum(back, 9)[None], a, 0)], 1).ravel(), S], 1), S, D
def nearest(x, y):
    """place along and across the road of points of the map, the height of the road there, and how far it is"""
    from scipy.spatial import cKDTree; j = (ROAD['s'] > -1300) & (ROAD['s'] < 1300); j = np.nonzero(j)[0][::8]; P = np.stack([ROAD['x'][j], ROAD['y'][j]], 1); r, i = cKDTree(P).query(np.stack([x, y], 1)); k = j[i]; h = ROAD['h'][k]; dx, dy = x - ROAD['x'][k], y - ROAD['y'][k]; return ROAD['s'][k], dx * np.sin(h) - dy * np.cos(h), ROAD['z'][k], r
# ---- the summits: crests drawn as lines, spurs that leave them, and from each line two slopes that go down
STEP, HALFW = 15.0, 9000.0; _G = None
def crests():
    r = np.random.default_rng(29); L = []
    def line(p, a, h, fall, n, lev, st):
        """a crest from p in the direction a: teeth and saddles, spurs to both sides"""
        q, hs = [np.array(p, float)], [h]; c = 0.0
        for i in range(n): c = 0.72 * c + r.normal(0, 0.13 + 0.05 * lev); a2 = a + c; q.append(q[-1] + st * np.array([np.sin(a2), np.cos(a2)])); h = h - fall * st; hs.append(h)
        q, hs = np.array(q), np.array(hs); t = np.arange(len(q)); tooth = {0: 170, 1: 70, 2: 26, 3: 10}[lev]; hs = hs + tooth * (fbm(t * st / 520, 0 * t + r.uniform(0, 90), 1, 5, 0.55, lev) * 1.6); L.append((q, hs, lev))
        if lev < 3 and len(L) < 9000:
            for i in range(1, len(q) - 1):
                if r.random() < (0.95, 0.80, 0.50)[lev]: d = q[min(i + 1, len(q) - 1)] - q[i - 1]; b = np.arctan2(d[0], d[1]) + r.choice([-1, 1]) * r.uniform(0.75, 1.35); line(q[i], b, hs[i] - 6, r.uniform(0.22, 0.44), int(r.integers(5, 13) / (1 + 0.35 * lev)), lev + 1, st * 0.55)
    for p, a, h, n in (((1500, -3400), 0.03, 560, 26), ((1650, 2300), 0.45, 760, 24), ((-900, 3900), 1.25, 640, 20), ((-1300, 4100), -1.1, 700, 26), ((-4300, -4200), 0.10, 520, 30), ((-3700, 2300), 0.15, 700, 20), ((-6500, -3500), 0.05, 1050, 32), ((2700, -4200), 0.1, 900, 34), ((-2500, 6300), 1.35, 1150, 32), ((-500, -5200), -1.3, 620, 26), ((600, -4600), 1.4, 700, 20)): line(p, a, h, 0.0, n, 0, 230.0)
    return L
def grid():
    global _G
    if _G is None:
        n = int(2 * HALFW / STEP) + 1; A = np.full((n, n), -3000.0); B = A.copy()
        for q, h, lev in crests():
            m = 26; t = np.linspace(0, len(q) - 1, (len(q) - 1) * m + 1); X, Y, H = (np.interp(t, np.arange(len(q)), v) for v in (q[:, 0], q[:, 1], h)); i, j = np.round((X + HALFW) / STEP).astype(int), np.round((Y + HALFW) / STEP).astype(int); ok = (i >= 0) & (i < n) & (j >= 0) & (j < n); np.maximum.at(A, (i[ok], j[ok]), H[ok]); np.maximum.at(B, (i[ok], j[ok]), H[ok] - 190.0)
        for Z, sl in ((A, 1.05), (B, 0.40)):
            for k in (64, 32, 16, 8, 4, 2, 1, 1):
                for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1), (2, 1), (1, 2), (2, -1), (1, -2)):
                    c = sl * STEP * k * np.hypot(dx, dy)
                    for sg in (1, -1):
                        a, b = sg * dx * k, sg * dy * k
                        if abs(a) >= n or abs(b) >= n: continue
                        u = Z[max(-a, 0):n - max(a, 0), max(-b, 0):n - max(b, 0)] - c; v = Z[max(a, 0):n - max(-a, 0), max(b, 0):n - max(-b, 0)]; np.maximum(v, u, out=v)
        x = np.linspace(-HALFW, HALFW, n); X, Y = np.meshgrid(x, x, indexing='ij'); Z = np.maximum(A, B); floor = -620 + 260 * fbm(X, Y, 3500, 3, 0.5, 2); k = 70.0; Z = k * np.logaddexp(Z / k, floor / k); from scipy.ndimage import gaussian_filter as gf; Z = 0.65 * Z + 0.35 * gf(Z, 1.2); _G = Z + (16 * fbm(X, Y, 330, 5, 0.55, 3) + 5 * fbm(X, Y, 60, 3, 0.55, 5))
    return _G
def summits(x, y):
    from scipy.ndimage import map_coordinates; wx, wy = x + 34 * fbm(x, y, 260, 4, 0.55, 1), y + 34 * fbm(x, y, 260, 4, 0.55, 2); return map_coordinates(grid(), [(wx + HALFW) / STEP, (wy + HALFW) / STEP], order=1, mode='nearest')
def country(x, y):
    """height of the land round the road, and far away; second: how far behind the edge of the wall"""
    s, d, z0, r = nearest(x, y); a = np.abs(d) - FOOT - 0.6; sg = np.where(d > 0, 1, -1); near = np.empty(len(x))
    for g in (-1, 1): j = sg == g; near[j] = z0[j] + top(s[j], g) + beyond(s[j], np.clip(a[j], 0, 200), g)
    w = ss(30, 420, r); return near * (1 - w) + summits(x, y) * w, a
