"""The plain: height of the ground, which field is where."""
import numpy as np
from path import ROAD, HALF, road
rnd = np.random.default_rng(23); LAT = rnd.random((8, 256, 256))
def noise(x, y, o=0):
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - xi, y - yi; fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10); L = LAT[o % 8]
    g = lambda a, b: L[(yi + b) & 255, (xi + a) & 255]
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy
def fbm(x, y, size, octaves=5, gain=0.5, o=0):
    a, s, t, c, d = 1.0, 0.0, 0.0, 0.8, 0.6; x, y = x / size + 13.7 * o, y / size + 5.1 * o
    for i in range(octaves): s = s + a * (noise(x, y, o + i) * 2 - 1); t += a; a *= gain; x, y = (c * x - d * y) * 2.03 + 3.1, (d * x + c * y) * 2.03 + 1.7
    return s / t
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
_q = slice(None, None, 8); Q = {k: ROAD[k][_q] for k in ('s', 'x', 'y', 'z', 'h', 'bank')}
def near(x, y):
    """the nearest place of the road: s, and how far to its right"""
    n = len(x); S, D = np.empty(n), np.empty(n); qx, qy = Q['x'][::3], Q['y'][::3]
    for a in range(0, n, 20000):
        X, Y = x[a:a + 20000, None], y[a:a + 20000, None]; i = ((X - qx[None]) ** 2 + (Y - qy[None]) ** 2).argmin(1) * 3
        for _ in range(2): h = Q['h'][i]; dx, dy = X[:, 0] - Q['x'][i], Y[:, 0] - Q['y'][i]; i = np.clip(i + np.round((dx * np.cos(h) + dy * np.sin(h)) / 0.8).astype(int).clip(-3, 3), 0, len(Q['s']) - 1)
        h = Q['h'][i]; dx, dy = X[:, 0] - Q['x'][i], Y[:, 0] - Q['y'][i]; S[a:a + 20000] = Q['s'][i] + dx * np.cos(h) + dy * np.sin(h); D[a:a + 20000] = np.sign(dx * np.sin(h) - dy * np.cos(h)) * np.hypot(dx, dy)
    return S, D
def dnoise(x, y, o):
    e = 0.02; n = noise(x, y, o); return n, (noise(x + e, y, o) - n) / e, (noise(x, y + e, o) - n) / e
def worn(x, y, size, octaves=8, o=0, warp=0.3):
    """hills worn by water: smooth where it is steep, ridges and valleys between"""
    x, y = x + warp * size * fbm(x, y, size * 1.7, 3, 0.5, o + 3), y + warp * size * fbm(x, y, size * 1.7, 3, 0.5, o + 6); a, s, t = 1.0, 0.0, 0.0; dx = dy = 0.0; X, Y = x / size + 7.3 * o, y / size + 2.9 * o
    for i in range(octaves): n, gx, gy = dnoise(X, Y, o + i); dx, dy = dx + gx * a, dy + gy * a; s = s + a * (1 - np.abs(2 * n - 1)) / (1 + 0.55 * (dx * dx + dy * dy)); t += a; a *= 0.47; X, Y = (0.8 * X - 0.6 * Y) * 2.03 + 3.1, (0.6 * X + 0.8 * Y) * 2.03 + 1.7
    return s / t
V0, V1 = -15.0, 270.0      # the village
def base(x, y): r = np.hypot(x, y); return 2.6 * fbm(x, y, 420, 4, 0.5, 1) * ss(30, 260, np.abs(x)) + (150 * worn(x, y, 1900, 6, 1) - 25) * ss(3300, 7000, r)
def village(x, y): return ss(V0, V0 + 5, y) * ss(330, 290, y) * ss(190, 150, np.abs(x))
def ground(x, y):
    s, d = near(x, y); ad = np.abs(d); zr = np.interp(s, Q['s'], Q['z']); v = village(x, y); far = ss(10, 60, ad); b = base(x, y)
    c = -0.015 - 0.05 * ss(HALF, HALF + 0.7, ad) - 0.38 * np.exp(-((ad - HALF - 1.55) / 0.50) ** 2) + 0.05 * ss(HALF + 2, HALF + 3, ad) + ss(HALF + 0.5, HALF + 2.5, ad) * (fbm(x, y, 2.3, 4, 0.55, 1) * 0.10 + fbm(x, y, 0.7, 3, 0.5, 5) * 0.03) + ss(HALF - 0.1, HALF + 0.4, ad) * fbm(x, y, 0.5, 3, 0.5, 6) * 0.02
    w = -0.015 - 0.05 * ss(HALF + 0.02, HALF + 0.10, ad) + 0.16 * ss(HALF + 0.30, HALF + 0.42, ad) + 0.02 * fbm(x, y, 3.0, 3, 0.5, 1) * ss(HALF + 1, HALF + 3, ad)
    z = zr + c * (1 - v) + w * v + b * far * (1 - 0.8 * v); n1 = fbm(x, y, 1.1, 4, 0.6, 2); gravel = (1 - ss(HALF + 0.15, HALF + 0.75, ad + 0.5 * n1)) * (1 - v) + v * np.maximum(1 - ss(HALF + 1.6, HALF + 2.4, ad + 0.6 * n1), ss(25, 21, np.hypot(x + 1.5, y - 205)))
    return z, s, d, gravel, 0 * z
# ---- the fields: 0 ripe wheat, 1 stubble, 2 green, 3 pale earth
def _h(i, j): return LAT[3][(j * 7 + 31) & 255, (i * 13 + 5) & 255]
def fields(x, y):
    """what grows, and how far from the edge of the field"""
    ax, i = np.abs(x), np.floor(x / 210.0).astype(int); j = np.floor((y + 1200 + 90 * _h(i, 2 * np.ones_like(i))) / 185.0).astype(int); r = _h(i, j); k = np.where(r < 0.40, 0, np.where(r < 0.62, 1, np.where(r < 0.88, 2, 3))); fx = x / 210.0 - i; fy = (y + 1200 + 90 * _h(i, 2 * np.ones_like(i))) / 185.0 - j; e = np.minimum(np.minimum(fx, 1 - fx) * 210, np.minimum(fy, 1 - fy) * 185)
    n = ax < 210; L = n & (x < 0); R = n & (x >= 0); lo = lambda *b: np.min(np.stack([np.abs(y - q) for q in b]), 0)
    k = np.where(L, np.where(y < -640, 2, np.where(y < -64, 0, 2)), np.where(R, np.where(y < -560, 1, np.where(y < -128, 0, 1)), k)); e = np.where(L, np.minimum(lo(-640, -64), 210 - ax), np.where(R, np.minimum(lo(-560, -128), 210 - ax), e)); e = np.where(n, np.minimum(e, ax - HALF - 2.45), e)
    return k, np.where(y > V0 - 6, -1.0, e)
def wheat(x, y): k, e = fields(x, y); return (k == 0) * ss(0.0, 0.5, e)
def grid(x0, x1, y0, y1, st):
    xs, ys = np.arange(x0, x1 + st / 2, st), np.arange(y0, y1 + st / 2, st); X, Y = np.meshgrid(xs, ys); nx, ny = len(xs), len(ys); X, Y = X.ravel(), Y.ravel()
    z, s, d, g, cut = ground(X, Y); i = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); F = np.stack([i, i + 1, i + nx + 1, i + nx], 1); Z = z.reshape(ny, nx); gy, gx = np.gradient(Z, st); sl = np.hypot(gx, gy).ravel()
    n = 0.5 + 0.36 * fbm(X, Y, max(2.9, 6 * st), 5, 0.6, 1); b = 0.5 + 0.36 * fbm(X, Y, max(22, 9 * st), 5, 0.6, 4)
    return dict(mid=n, big=b, X=X, Y=Y, Z=z, F=F, s=s, d=d, gravel=g, slope=sl, cut=cut, gx=gx.ravel(), gy=gy.ravel(), nx=nx, ny=ny, xs=xs, ys=ys)
def sample(G, x, y, *names):
    fx, fy = np.clip((x - G['xs'][0]) / (G['xs'][1] - G['xs'][0]), 0, G['nx'] - 1.001), np.clip((y - G['ys'][0]) / (G['ys'][1] - G['ys'][0]), 0, G['ny'] - 1.001); i, j = fx.astype(int), fy.astype(int); u, v = fx - i, fy - j; o = []
    for n in names: a = G[n].reshape(G['ny'], G['nx']); o.append((a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v)
    return o
