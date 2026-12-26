"""The mountain: height of the ground, what covers it, where the plants and the stones are."""
import numpy as np
from path import ROAD, HALF, road
rnd = np.random.default_rng(7); LAT = rnd.random((8, 256, 256))
def noise(x, y, o=0):
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - xi, y - yi; fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10); L = LAT[o % 8]
    g = lambda a, b: L[(yi + b) & 255, (xi + a) & 255]
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy
def fbm(x, y, size, octaves=5, gain=0.5, o=0):
    a, s, t, c, d = 1.0, 0.0, 0.0, 0.8, 0.6; x, y = x / size + 13.7 * o, y / size + 5.1 * o
    for i in range(octaves): s = s + a * (noise(x, y, o + i) * 2 - 1); t += a; a *= gain; x, y = (c * x - d * y) * 2.03 + 3.1, (d * x + c * y) * 2.03 + 1.7
    return s / t
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
Q = {k: ROAD[k][::8] for k in ('s', 'x', 'y', 'z', 'h', 'bank')}
def near(x, y):
    """the nearest place of the road: s, and how far to its right"""
    n = len(x); S, D = np.empty(n), np.empty(n)
    for a in range(0, n, 20000):
        X, Y = x[a:a + 20000, None], y[a:a + 20000, None]; i = ((X - Q['x'][None]) ** 2 + (Y - Q['y'][None]) ** 2).argmin(1)
        h = Q['h'][i]; dx, dy = X[:, 0] - Q['x'][i], Y[:, 0] - Q['y'][i]; S[a:a + 20000] = Q['s'][i] + dx * np.cos(h) + dy * np.sin(h); D[a:a + 20000] = dx * np.sin(h) - dy * np.cos(h)
    return S, D
WALL = (-14.0, 66.0)            # where a wall of dry stones holds the bank (on the right of the road)
WD = HALF + 0.75                # how far from the middle of the road its face is
def wallh(s): return 1.12 * ss(WALL[0], WALL[0] + 5, s) * ss(WALL[1], WALL[1] - 11, s) * (1 + 0.10 * np.sin(s * 0.31) + 0.05 * np.sin(s * 0.83 + 1))
_k = slice(None, None, 10); RX, RY, RZ = Q['x'][_k], Q['y'][_k], Q['z'][_k]
def plane(x, y):
    """the height of the road carried sideways: a mean of the road, the near parts counting most"""
    o = np.empty(len(x))
    for a in range(0, len(x), 60000): w = 1 / ((x[a:a + 60000, None] - RX[None]) ** 2 + (y[a:a + 60000, None] - RY[None]) ** 2 + 16.0) ** 1.5; o[a:a + 60000] = (w * RZ[None]).sum(1) / w.sum(1)
    return o
def natural(x, y, s, d):
    """a hillside: woods above the road (right), meadows then woods below it (left), a deep valley, other mountains"""
    r, l = np.maximum(d, 0), np.maximum(-d, 0)
    o = 1 - 0.80 * ss(62, 150, y) - 0.0 * x      # (higher up the wood ends and the hill gets flat: the mountains show)
    h = plane(x, y) + (0.34 * np.minimum(r, 14) + 0.47 * np.clip(r - 14, 0, 110) + 0.50 * np.clip(r - 124, 0, 260)) * o - 0.19 * np.minimum(l, 24) - 0.36 * np.clip(l - 24, 0, 60) - 0.50 * np.clip(l - 84, 0, 190)
    R = np.hypot(x, y - 40); h = h + fbm(x, y, 26, 5, 0.5) * 1.5 * ss(4, 16, np.abs(d)) + fbm(x, y, 95, 4, 0.5, 2) * 6 * ss(25, 120, np.abs(d))
    w = ss(420, 1200, R); return h * (1 - w) + w * (45 + 70 * fbm(x, y, 420, 5, 0.5, 3) + 28 * fbm(x, y, 170, 4, 0.5, 6) + 130 * ss(150, 900, x) * ss(500, -100, y))
def ground(x, y):
    """height and masks: gravel along the road, earth and rock where it is steep"""
    s, d = near(x, y); ad = np.abs(d); z0, bk = np.interp(s, Q['s'], Q['z']), np.interp(s, Q['s'], Q['bank'])
    zr = z0 + bk * np.clip(d, -HALF - 1, HALF + 1); hn = natural(x, y, s, d); wh = wallh(s) * (d > 0)
    edge = zr - 0.015 - 0.07 * ss(HALF, HALF + 0.8, ad) - 0.10 * np.exp(-((ad - HALF - 1.1) / 0.45) ** 2) * (d > 0) * (wh < 0.05)
    up = (d > WD + 0.28) & (wh > 0.02); foot = np.where(up, zr + wh - 0.05, edge)
    w = np.where(wh > 0.02, ss(WD + 0.3, WD + 4.5, ad), ss(HALF + 0.75, HALF + 5.5 + 2.0 * noise(s / 9, d * 0, 4), ad))
    z = foot * (1 - w) + hn * w
    rough = ss(HALF + 0.5, HALF + 3, ad)
    z = z + rough * (fbm(x, y, 3.1, 5, 0.55, 1) * 0.30 + fbm(x, y, 0.75, 3, 0.5, 5) * 0.05) + (1 - rough) * ss(HALF - 0.1, HALF + 0.4, ad) * fbm(x, y, 0.5, 3, 0.5, 6) * 0.02
    n1 = fbm(x, y, 1.1, 4, 0.6, 2); n2 = fbm(x, y, 0.30, 4, 0.6, 5); gravel = (1 - ss(HALF + 0.22, HALF + 0.95, ad + 0.55 * n1)) * ss(-0.45, 0.05, n2 + 0.5 * (HALF + 0.35 - ad))
    return z, s, d, gravel, hn - zr
def grid(x0, x1, y0, y1, st):
    xs, ys = np.arange(x0, x1 + st / 2, st), np.arange(y0, y1 + st / 2, st); X, Y = np.meshgrid(xs, ys); nx, ny = len(xs), len(ys)
    z, s, d, g, cut = ground(X.ravel(), Y.ravel()); i = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); F = np.stack([i, i + 1, i + nx + 1, i + nx], 1)
    Z = z.reshape(ny, nx); gy, gx = np.gradient(Z, st); sl = np.hypot(gx, gy).ravel()
    n = 0.5 + 0.36 * fbm(X.ravel(), Y.ravel(), 2.9, 5, 0.6, 1); b = 0.5 + 0.36 * fbm(X.ravel(), Y.ravel(), 22, 5, 0.6, 4)
    return dict(mid=n, big=b, X=X.ravel(), Y=Y.ravel(), Z=z, F=F, s=s, d=d, gravel=g, slope=sl, cut=cut, gx=gx.ravel(), gy=gy.ravel(), nx=nx, ny=ny, xs=xs, ys=ys)
def sample(G, x, y, *names):
    fx, fy = np.clip((x - G['xs'][0]) / (G['xs'][1] - G['xs'][0]), 0, G['nx'] - 1.001), np.clip((y - G['ys'][0]) / (G['ys'][1] - G['ys'][0]), 0, G['ny'] - 1.001); i, j = fx.astype(int), fy.astype(int); u, v = fx - i, fy - j; o = []
    for n in names: a = G[n].reshape(G['ny'], G['nx']); o.append((a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v)
    return o
