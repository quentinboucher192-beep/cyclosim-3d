"""The green mountain: height of the ground, what covers it."""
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
        for _ in range(2): h = Q['h'][i]; dx, dy = X[:, 0] - Q['x'][i], Y[:, 0] - Q['y'][i]; i = np.clip(i + np.round((dx * np.cos(h) + dy * np.sin(h)) / 0.4).astype(int).clip(-3, 3), 0, len(Q['s']) - 1)
        h = Q['h'][i]; dx, dy = X[:, 0] - Q['x'][i], Y[:, 0] - Q['y'][i]; S[a:a + 20000] = Q['s'][i] + dx * np.cos(h) + dy * np.sin(h); D[a:a + 20000] = np.sign(dx * np.sin(h) - dy * np.cos(h)) * np.hypot(dx, dy)
    return S, D
def dnoise(x, y, o):
    e = 0.02; n = noise(x, y, o); return n, (noise(x + e, y, o) - n) / e, (noise(x, y + e, o) - n) / e
def worn(x, y, size, octaves=8, o=0, warp=0.3):
    """hills worn by water: smooth where it is steep, ridges and valleys between"""
    x, y = x + warp * size * fbm(x, y, size * 1.7, 3, 0.5, o + 3), y + warp * size * fbm(x, y, size * 1.7, 3, 0.5, o + 6); a, s, t = 1.0, 0.0, 0.0; dx = dy = 0.0; X, Y = x / size + 7.3 * o, y / size + 2.9 * o
    for i in range(octaves): n, gx, gy = dnoise(X, Y, o + i); dx, dy = dx + gx * a, dy + gy * a; s = s + a * (1 - np.abs(2 * n - 1)) / (1 + 0.55 * (dx * dx + dy * dy)); t += a; a *= 0.47; X, Y = (0.8 * X - 0.6 * Y) * 2.03 + 3.1, (0.6 * X + 0.8 * Y) * 2.03 + 1.7
    return s / t
FLOOR = -255.0
def axis(y): return 700 + 260 * np.sin(y / 1500.0 + 0.4) - 0.10 * y      # the river
def base(x, y):
    """the valley and its two sides: green, folded into spurs, the tops rounded; rock only on the highest"""
    a = x - axis(y); t = np.abs(a); lf = a < 0; g = worn(x, y, 1500, 8, 1); g2 = worn(x, y, 520, 6, 4)
    t = np.maximum(t + (330 * (g - 0.42) + 60 * (g2 - 0.42)) * ss(80, 500, t) * 2.0, 0); H = np.where(lf, 780, 1150.0); L = np.where(lf, 1560.0, 2250.0)
    up = H * (1 - np.exp(-np.maximum(t - 110, 0) / L * 1.35)) * (0.72 + 0.62 * g) + 90 * (g2 - 0.4) * ss(200, 900, t); far = ss(2600, 6500, np.abs(y)) * 750 * (0.55 + 0.9 * g)      # (the valley is closed by higher mountains, far away)
    return FLOOR + up + far + 5 * fbm(x, y, 160, 4, 0.5, 2) * ss(100, 200, t)
_i = slice(None, None, 40); RX, RY, RZ = ROAD['x'][_i], ROAD['y'][_i], ROAD['z'][_i]; RR = RZ - base(RX, RY)
def natural(x, y):
    """the slope that carries the road: the valley side, bent softly so that it meets the road everywhere"""
    b = base(x, y); num, den, mn = np.zeros(len(x)), np.zeros(len(x)), np.empty(len(x))
    for a in range(0, len(x), 20000):
        d2 = (x[a:a + 20000, None] - RX[None]) ** 2 + (y[a:a + 20000, None] - RY[None]) ** 2; m = d2.min(1); w = np.exp(-(d2 - m[:, None]) / (2 * (9.0 + 0.55 * np.sqrt(m[:, None])) ** 2)); num[a:a + 20000] = (w * RR[None]).sum(1); den[a:a + 20000] = w.sum(1); mn[a:a + 20000] = np.sqrt(m)
    f = ss(420, 40, mn); r = num / den
    from path import place
    c = place(np.array([-23.0]), 9.5)[0]; low = -2.6 * np.exp(-(((x - c[0]) / 12.0) ** 2 + ((y - c[1] - 5) / 15.0) ** 2))      # (hollow inside the bend: one sees who comes)
    return b + f * r + low + (fbm(x, y, 34, 4, 0.5) * 1.3 + fbm(x, y, 9, 3, 0.5, 3) * 0.45) * ss(4, 16, mn) * ss(500, 300, mn)
def ground(x, y):
    s, d = near(x, y); ad = np.abs(d); z0, bk = np.interp(s, Q['s'], Q['z']), np.interp(s, Q['s'], Q['bank']); zr = z0 + bk * np.clip(d, -HALF - 1, HALF + 1); hn = natural(x, y)
    edge = zr - 0.015 - 0.06 * ss(HALF, HALF + 0.8, ad) - 0.13 * np.exp(-((ad - HALF - 0.95) / 0.40) ** 2) * (hn > zr)
    w = ss(HALF + 0.85, HALF + 5.0 + 1.6 * noise(s / 9, d * 0, 4) + np.clip((hn - zr - 0.8) * 1.7, 0, 9.5), ad); z = edge * (1 - w) + hn * w; rough = ss(HALF + 0.5, HALF + 3, ad)
    z = z + rough * ss(140, 70, ad) * (fbm(x, y, 3.1, 5, 0.55, 1) * 0.26 + fbm(x, y, 0.8, 3, 0.5, 5) * 0.045) + (1 - rough) * ss(HALF - 0.1, HALF + 0.4, ad) * fbm(x, y, 0.5, 3, 0.5, 6) * 0.02
    n1 = fbm(x, y, 1.1, 4, 0.6, 2); n2 = fbm(x, y, 0.30, 4, 0.6, 5); gravel = (1 - ss(HALF + 0.22, HALF + 0.9, ad + 0.55 * n1)) * ss(-0.45, 0.05, n2 + 0.5 * (HALF + 0.35 - ad))
    return z, s, d, gravel, hn - zr
def wood(x, y, z, sl):
    """0-1: beech woods in the folds and low on the slopes, open pasture above and on the back of the spurs"""
    g = worn(x, y, 1500, 8, 1); near_ = np.hypot((x - 10) / 1.0, (y - 60) / 1.15); return ss(120, 230, near_ + 40 * fbm(x, y, 60, 3, 0.5, 2)) * ss(-0.10, 0.10, fbm(x, y, 330, 5, 0.55, 5) + 0.55 * (0.46 - g) + 0.28 * ss(170, -120, z) - 0.10 - 0.9 * ss(190, 420, z)) * ss(1.5, 1.0, sl) * ss(FLOOR + 12, FLOOR + 40, z)
def grid(x0, x1, y0, y1, st):
    xs, ys = np.arange(x0, x1 + st / 2, st), np.arange(y0, y1 + st / 2, st); X, Y = np.meshgrid(xs, ys); nx, ny = len(xs), len(ys); X, Y = X.ravel(), Y.ravel()
    z, s, d, g, cut = ground(X, Y); i = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); F = np.stack([i, i + 1, i + nx + 1, i + nx], 1); Z = z.reshape(ny, nx); gy, gx = np.gradient(Z, st); sl = np.hypot(gx, gy).ravel()
    n = 0.5 + 0.36 * fbm(X, Y, max(2.9, 6 * st), 5, 0.6, 1); b = 0.5 + 0.36 * fbm(X, Y, max(22, 9 * st), 5, 0.6, 4)
    return dict(mid=n, big=b, X=X, Y=Y, Z=z, F=F, s=s, d=d, gravel=g, slope=sl, cut=cut, gx=gx.ravel(), gy=gy.ravel(), nx=nx, ny=ny, xs=xs, ys=ys)
def sample(G, x, y, *names):
    fx, fy = np.clip((x - G['xs'][0]) / (G['xs'][1] - G['xs'][0]), 0, G['nx'] - 1.001), np.clip((y - G['ys'][0]) / (G['ys'][1] - G['ys'][0]), 0, G['ny'] - 1.001); i, j = fx.astype(int), fy.astype(int); u, v = fx - i, fy - j; o = []
    for n in names: a = G[n].reshape(G['ny'], G['nx']); o.append((a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v)
    return o
