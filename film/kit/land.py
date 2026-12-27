"""The corniche: height of the ground above the sea, what covers it."""
import numpy as np
from path import ROAD, HALF, BEND, road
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
_k = slice(None, None, 10); RX, RY, RZ = Q['x'][_k], Q['y'][_k], Q['z'][_k]
def plane(x, y):
    """the height of the road carried sideways: a mean of the road, the near parts counting most"""
    o = np.empty(len(x))
    for a in range(0, len(x), 60000): w = 1 / ((x[a:a + 60000, None] - RX[None]) ** 2 + (y[a:a + 60000, None] - RY[None]) ** 2 + 16.0) ** 1.5; o[a:a + 60000] = (w * RZ[None]).sum(1) / w.sum(1)
    return o
def dnoise(x, y, o):
    """noise and its slope"""
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - xi, y - yi; u, v = fx ** 3 * (fx * (fx * 6 - 15) + 10), fy ** 3 * (fy * (fy * 6 - 15) + 10); du, dv = 30 * fx * fx * (fx - 1) ** 2, 30 * fy * fy * (fy - 1) ** 2; L = LAT[o % 8]
    a, b, c, d = L[yi & 255, xi & 255], L[yi & 255, (xi + 1) & 255], L[(yi + 1) & 255, xi & 255], L[(yi + 1) & 255, (xi + 1) & 255]; k1, k2, k3 = b - a, c - a, a - b - c + d
    return a + k1 * u + k2 * v + k3 * u * v, du * (k1 + k3 * v), dv * (k2 + k3 * u)
def worn(x, y, size, octaves=9, o=0, warp=0.35):
    """mountains with ridges and gullies, about 0 to 1: the detail goes where the slope is small (as water wears it)"""
    x, y = x / size + 3.7 * o, y / size + 1.9 * o; wx, wy = noise(x * 1.3 + 9, y * 1.3, o + 5) - 0.5, noise(x * 1.3, y * 1.3 + 7, o + 6) - 0.5; x, y = x + warp * wx, y + warp * wy
    h, a, gx, gy = 0.0, 0.5, 0.0, 0.0
    for i in range(octaves):
        n, dx, dy = dnoise(x, y, o + i); r = 1 - np.abs(2 * n - 1); sg = -np.sign(2 * n - 1) * 2; gx = gx + dx * sg * a; gy = gy + dy * sg * a; h = h + a * r / (1 + 0.9 * (gx * gx + gy * gy)); a *= 0.5; x, y = (0.8 * x - 0.6 * y) * 2.02 + 1.3, (0.6 * x + 0.8 * y) * 2.02 + 4.1
    return h

SEA = -118.0; WALL = (-240.0, BEND - 6.0)      # height of the sea; where the road is cut into the rock (on its left)
CX = np.array([(-9000, 3200), (-6000, 2700), (-4300, 1300), (-3000, 200), (-1900, 620), (-900, -40), (-420, 205), (-100, 180), (60, 160), (135, 112), (200, 5), (330, -330), (620, -900), (1100, -1350), (1700, -1200), (2300, -500), (2900, 260), (3350, 620), (3800, 300), (4600, -300), (5600, 900), (6400, 1900), (7400, 1500), (9500, 2800)], float)
from scipy.interpolate import PchipInterpolator; _cx = PchipInterpolator(CX[:, 0], CX[:, 1])
def inland(x, y):
    """how far from the shore, about (negative: at sea)"""
    k = ss(150, 500, np.hypot(x - 20, y - 40)); return _cx(np.clip(y, -9000, 9500)) - x + (12 + 45 * k) * fbm(x * 0.35, y, 190, 5, 0.55, 2) + 5 * fbm(x, y, 26, 4, 0.6, 4)
def far_h(x, y):
    t = inland(x, y); far = ss(300, 1200, np.hypot(x, y - 40)); c = 1 + far * 0.9 * fbm(x * 0.3, y, 800, 2, 0.5, 6)
    z = np.interp(t, [-500, -40, -4, 0, 6, 16, 44, 120, 320, 800, 1700, 4000], [-60, -14, -3, 1, 14, 36 , 52, 104, 215, 430, 690, 900]); z = np.where(t > 2, z * np.clip(c, 0.55, 1.8), z)
    return SEA + z + (worn(x, y, 900, 8, 1) - 0.42) * 330 * ss(70, 700, t) + (worn(x, y, 150, 7, 3) - 0.42) * 46 * ss(4, 60, t) * ss(60, 160, np.hypot(x - 15, y - 40))
def natural(x, y, s, d):
    l = np.maximum(-d - HALF - 1.2, 0); U = ss(BEND + 9 + 0.3 * l, BEND - 7 - 0.9 * l, s); l, r = np.maximum(-d - HALF - 1.2, 0), np.maximum(-d - HALF - 1.5, 0); p = plane(x, y); g = worn(x, y, 60, 6, 3, 0.3) - 0.45
    up = 4.6 * ss(0.6, 3.6, l) + 0.62 * np.maximum(l - 1.5, 0); dn = -0.45 * np.minimum(r, 5) - 1.05 * np.maximum(r - 5, 0); h = p + np.where(d < 0, U * up + (1 - U) * dn, 0) + g * 9 * ss(7, 45, np.abs(d))
    w = np.where(d < 0, ss(26, 130, np.abs(d)), ss(34, 120, np.abs(d))); return h * (1 - w) + w * far_h(x, y)
def ground(x, y):
    """height and masks"""
    s, d = near(x, y); a, b = road(np.clip(s, Q['s'][0], Q['s'][-1]), 'x', 'y'); d = np.where((s < Q['s'][3]) | (s > Q['s'][-4]), np.where(d < 0, -1, 1) * np.maximum(np.hypot(x - a, y - b), np.abs(d)), d); ad = np.abs(d); zr = np.interp(s, Q['s'], Q['z']) + np.interp(s, Q['s'], Q['bank']) * np.clip(d, -HALF - 1, HALF + 1); hn = natural(x, y, s, d)
    edge = zr - 0.015 - 0.05 * ss(HALF, HALF + 0.8, ad); w = np.where(d < 0, ss(HALF + 0.9, HALF + 3.6, ad), ss(HALF + 0.9, HALF + 4.0 + 1.2 * noise(s / 7, d * 0, 4), ad)); z = edge * (1 - w) + hn * w; rough = ss(HALF + 0.4, HALF + 3, ad)
    z = z + rough * ss(90, 50, ad) * (fbm(x, y, 2.6, 5, 0.6, 1) * 0.36 + fbm(x, y, 0.75, 3, 0.55, 5) * 0.10) + (1 - rough) * ss(HALF - 0.1, HALF + 0.4, ad) * fbm(x, y, 0.5, 3, 0.5, 6) * 0.025
    n1 = fbm(x, y, 1.1, 4, 0.6, 2); n2 = fbm(x, y, 0.30, 4, 0.6, 5); gravel = (1 - ss(HALF + 0.6, HALF + 2.0, ad + 0.7 * n1)) * ss(-0.45, 0.05, n2 + 0.5 * (HALF + 0.9 - ad)); return z, s, d, gravel
def grid(xs, ys):
    X, Y = np.meshgrid(xs, ys); nx, ny = len(xs), len(ys); z, s, d, g = ground(X.ravel(), Y.ravel()); i = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); F = np.stack([i, i + 1, i + nx + 1, i + nx], 1); Z = z.reshape(ny, nx); gy, gx = np.gradient(Z, ys, xs); x, y = X.ravel(), Y.ravel(); st = np.maximum(np.gradient(X, axis=1), np.gradient(Y, axis=0)).ravel()
    far = ss(1.5, 8, st); mid = 0.5 + 0.36 * ((1 - far) * fbm(x, y, 2.9, 5, 0.6, 1) + far * fbm(x, y, 60, 5, 0.6, 1)); big = 0.5 + 0.36 * ((1 - far) * fbm(x, y, 22, 5, 0.6, 4) + far * fbm(x, y, 420, 6, 0.62, 4))
    return dict(X=x, Y=y, Z=z, F=F, s=s, d=d, gravel=g, slope=np.hypot(gx, gy).ravel(), gx=gx.ravel(), gy=gy.ravel(), mid=mid, big=big, nx=nx, ny=ny, xs=xs, ys=ys)
def sample(G, x, y, *names):
    i = np.clip(np.searchsorted(G['xs'], x, 'right') - 1, 0, G['nx'] - 2); j = np.clip(np.searchsorted(G['ys'], y, 'right') - 1, 0, G['ny'] - 2); u = np.clip((x - G['xs'][i]) / (G['xs'][i + 1] - G['xs'][i]), 0, 1); v = np.clip((y - G['ys'][j]) / (G['ys'][j + 1] - G['ys'][j]), 0, 1); o = []
    for n in names: a = G[n].reshape(G['ny'], G['nx']); o.append((a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v)
    return o
