"""Rolling farmland: height of the ground, which field is where, the edge of the wheat."""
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
RX, RY, RZ, RS = (Q[k][::40] for k in ('x', 'y', 'z', 's'))
def plane(x, y):
    """the height of the road carried sideways: a mean of the road, the near parts counting most"""
    o = np.empty(len(x))
    for a in range(0, len(x), 60000): w = 1 / ((x[a:a + 60000, None] - RX[None]) ** 2 + (y[a:a + 60000, None] - RY[None]) ** 2 + 16.0) ** 1.5; o[a:a + 60000] = (w * RZ[None]).sum(1) / w.sum(1)
    return o
# where things begin, from the middle of the road
WR, WL = HALF + 3.3, HALF + 1.7      # wheat: on the right (the side of the sun, lower than the road), on the left
def natural(x, y, d):
    """a broad back that carries the road; on the right the land falls slowly into a hollow, on the left it rises a little"""
    a = np.abs(d); z = plane(x, y); r = np.maximum(d - WR, 0); l = np.maximum(-d - WL, 0)
    z = z + np.where(d > 0, -1.12 * ss(HALF + 0.9, WR + 0.6, d) - 0.052 * np.minimum(r, 150) - 0.012 * np.clip(r - 150, 0, 100) + 0.055 * np.clip(r - 290, 0, 420), -0.06 + 0.012 * np.minimum(l, 130) - 0.030 * np.clip(l - 130, 0, 260) + 0.04 * np.clip(l - 420, 0, 400))
    z = z + ss(30, 160, a) * (4.0 * fbm(x, y, 330, 3, 0.5, 1) + 0.8 * fbm(x, y, 90, 2, 0.5, 2)); R = np.hypot(x, y - 60)
    far = -7 + 26 * fbm(x, y, 1500, 4, 0.5, 3) + 34 * ss(1200, 4200, R) + 60 * ss(4000, 9000, R); w = ss(520, 1300, R); return z * (1 - w) + far * w
def ground(x, y):
    s, d = near(x, y); ad = np.abs(d); zr = np.interp(s, Q['s'], Q['z']); hn = natural(x, y, d); on = (s > Q['s'][0] + 2) & (s < Q['s'][-1] - 2)
    edge = zr - 0.02 - 0.05 * ss(HALF, HALF + 0.6, ad); w = np.where(on, ss(HALF + 0.35, HALF + 1.5, ad), 1.0); z = edge * (1 - w) + hn * w
    z = z + ss(HALF + 0.1, HALF + 0.7, ad) * ss(40, 25, ad) * (0.05 * fbm(x, y, 1.3, 3, 0.5, 5) + 0.018 * fbm(x, y, 0.35, 2, 0.5, 6)); return z, s, d
def grid(x0, x1, y0, y1, st):
    xs, ys = np.arange(x0, x1 + st / 2, st), np.arange(y0, y1 + st / 2, st); X, Y = np.meshgrid(xs, ys); nx, ny = len(xs), len(ys); X, Y = X.ravel(), Y.ravel()
    z, s, d = ground(X, Y); i = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); F = np.stack([i, i + 1, i + nx + 1, i + nx], 1); gy, gx = np.gradient(z.reshape(ny, nx), st)
    return dict(X=X, Y=Y, Z=z, F=F, s=s, d=d, gx=gx.ravel(), gy=gy.ravel(), nx=nx, ny=ny, xs=xs, ys=ys)
def sample(G, x, y, *names):
    fx, fy = np.clip((x - G['xs'][0]) / (G['xs'][1] - G['xs'][0]), 0, G['nx'] - 1.001), np.clip((y - G['ys'][0]) / (G['ys'][1] - G['ys'][0]), 0, G['ny'] - 1.001); i, j = fx.astype(int), fy.astype(int); u, v = fx - i, fy - j; o = []
    for n in names: a = G[n].reshape(G['ny'], G['nx']); o.append((a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v)
    return o
# ---- the fields: a patchwork of long pieces, 0 wheat, 1 stubble, 2 green maize, 3 ploughed, 4 meadow
_r = np.random.default_rng(3); PX, PY = np.meshgrid(np.arange(-9000, 9001, 420.0), np.arange(-9000, 9001, 420.0)); PX, PY = PX.ravel() + _r.uniform(-170, 170, PX.size), PY.ravel() + _r.uniform(-170, 170, PY.size); KIND = _r.choice([0, 0, 0, 1, 1, 2, 3, 4], PX.size); HEAD = _r.uniform(0, np.pi, PX.size)
from scipy.spatial import cKDTree
_T = cKDTree(np.stack([PX, PY], 1))
def fields(x, y, s, d):
    """kind of field, how far to its edge, the way its rows go"""
    q = np.stack([x + 9 * fbm(x, y, 260, 2, 0.5, 4), y + 9 * fbm(x, y, 260, 2, 0.5, 6)], 1); D, i = _T.query(q, 2); k, e, h = KIND[i[:, 0]].copy(), (D[:, 1] - D[:, 0]) / 2, HEAD[i[:, 0]]
    own = (np.abs(d) < 330) & (s > -560) & (s < 760); b = 128 + 8 * np.sin(s / 60)      # along the road: wheat on both sides; on the right, down in the hollow, a field already cut, with its round bales
    return np.where(own, np.where(d > b, 1, 0), k), np.where(own, np.where(d > 0, np.abs(d - b), 99), e), np.where(own, np.pi / 2, h)
def tram(d, s):
    """the tracks of the tractor through the wheat, every 24 m: 1 where nothing grows"""
    q = np.abs((np.abs(d) - 17.0 + 12) % 24 - 12); return (np.abs(q - 0.92) < 0.24).astype(float)
