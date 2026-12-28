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
CUT2 = (99.0, 175.0)
CUT = (-60.0, 47.0)      # where the road is cut into the rock (on its left)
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
def far_h(x, y):
    """the massif the road climbs (left), the void (right), the ridges beyond"""
    R = np.hypot(x, y); side = x + 0.10 * y
    return -850 + 1150 * worn(x, y, 2600, 9, 1) + 260 * worn(x, y, 640, 6, 4) + 420 * ss(-200, -1500, side) + 330 * ss(1500, 5200, R) - 420 * np.exp(-((side - 900) / 700.0) ** 2) * ss(6000, 1500, R) - 520 * ss(-150, -520, y) * ss(-3300, -1900, y) - 380 * ss(120, 480, side) * ss(2600, 1700, R) * ss(-200, 200, y)      # (deeper void on the right: no near ridge there; a valley behind: the ridges seen in the first shot are far away)
def natural(x, y, s, d):
    """scree under broken cliffs above the road (left), a steep fall below it (right)"""
    r, l = np.maximum(d - HALF - 0.9, 0), np.maximum(-d - 7.5, 0); near = plane(x, y); inc = ss(CUT[1] + 7, CUT[1] - 5, s)
    up = np.maximum((3.8 * inc + 1.2) * ss(5.0, 8.2, -d) + 0.05, 0) + 0.60 * np.minimum(l, 90) + 0.85 * np.clip(l - 90, 0, 130); dn = -0.72 * np.minimum(r, 60) - 1.0 * np.clip(r - 60, 0, 700)
    A = np.abs(d); g = worn(x, y, 95, 6, 3, 0.3) - 0.45; h = near + np.where(d < 0, up, dn) + g * (30 * ss(16, 110, A) + 4 * ss(6, 22, A)) * (1 - 0.25 * ss(0, 40, d)) - 330 * ss(-105, -400, y) + fbm(x, y, 9, 2, 0.5) * 0.7 * ss(6, 14, A) * ss(110, 50, A)
    w = ss(210, 620, np.hypot(x, y - 40)); return h * (1 - w) + w * far_h(x, y)
def snow(x, y, s, d, slope):
    """old snow in the hollows, high up; and one bank left at the foot of the slope beside the road"""
    g = worn(x, y, 95, 6, 3, 0.3); n = fbm(x, y, 7, 4, 0.55, 2); hollow = ss(0.40, 0.30, g + 0.05 * n) * ss(1.25, 0.85, slope) * ss(14, 30, -d) * ss(-10, 40, s)
    q = gully(s, d); bank = ss(1.05, 0.25, q + 0.75 * fbm(x, y, 2.6, 5, 0.62, 2)) * ss(5.8, 9.0, -d + 1.6 * n) * ss(58, 34, -d + 8 * n)
    return np.maximum(hollow * (np.hypot(x, y) < 700), bank)
def gully(s, d):
    """a gully that comes down the slope to the road: 0 in its middle, 1 at its sides"""
    l = np.maximum(-d, 0); return np.abs(s - 71 - 2.4 * np.sin(l * 0.17) - 0.9 * np.sin(l * 0.43 + 1) - 0.10 * l) / (1.15 + 0.045 * l) + 9.0 * (d > -5)
def ground(x, y):
    """height and masks: gravel along the road"""
    s, d = near(x, y); ad = np.abs(d); z0, bk = np.interp(s, Q['s'], Q['z']), np.interp(s, Q['s'], Q['bank'])
    zr = z0 + bk * np.clip(d, -HALF - 1, HALF + 1); hn = natural(x, y, s, d)
    edge = zr - 0.015 - 0.05 * ss(HALF, HALF + 0.8, ad) - 0.12 * np.exp(-((-d - HALF - 0.95) / 0.35) ** 2)      # (a gutter at the foot of the rock)
    w = np.where(d < 0, ss(HALF + 0.9, HALF + 4.5, ad), ss(HALF + 0.55, HALF + 2.6 + 1.2 * noise(s / 7, d * 0, 4), ad)); z = edge * (1 - w) + hn * w; rough = ss(HALF + 0.4, HALF + 3, ad)
    z = z + rough * ss(74, 40, ad) * ss(-94, -78, y) * ss(209, 190, y) * (fbm(x, y, 2.6, 5, 0.6, 1) * 0.32 + fbm(x, y, 0.75, 3, 0.55, 5) * 0.09) + (1 - rough) * ss(HALF - 0.1, HALF + 0.4, ad) * fbm(x, y, 0.5, 3, 0.5, 6) * 0.025
    n1 = fbm(x, y, 1.1, 4, 0.6, 2); n2 = fbm(x, y, 0.30, 4, 0.6, 5); gravel = (1 - ss(HALF + 0.5, HALF + 1.9, ad + 0.7 * n1)) * ss(-0.45, 0.05, n2 + 0.5 * (HALF + 0.9 - ad))
    return z, s, d, gravel, hn - zr
def grid(x0, x1, y0, y1, st):
    xs, ys = np.arange(x0, x1 + st / 2, st), np.arange(y0, y1 + st / 2, st); X, Y = np.meshgrid(xs, ys); nx, ny = len(xs), len(ys)
    z, s, d, g, cut = ground(X.ravel(), Y.ravel()); i = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); F = np.stack([i, i + 1, i + nx + 1, i + nx], 1)
    Z = z.reshape(ny, nx); gy, gx = np.gradient(Z, st); sl = np.hypot(gx, gy).ravel(); sn = snow(X.ravel(), Y.ravel(), s, d, sl); Z = Z - ((0.75 - 0.30 * sn) * ss(1.9, 0.2, gully(s, d)) * ss(5.6, 8.5, -d) * ss(66, 40, -d)).reshape(ny, nx); z = Z.ravel()
    n = 0.5 + 0.36 * fbm(X.ravel(), Y.ravel(), max(2.9, 6 * st), 5, 0.6, 1); b = 0.5 + 0.36 * fbm(X.ravel(), Y.ravel(), 22, 5, 0.6, 4)
    return dict(snow=sn, mid=n, big=b, X=X.ravel(), Y=Y.ravel(), Z=z, F=F, s=s, d=d, gravel=g, slope=sl, cut=cut, gx=gx.ravel(), gy=gy.ravel(), nx=nx, ny=ny, xs=xs, ys=ys)
def sample(G, x, y, *names):
    fx, fy = np.clip((x - G['xs'][0]) / (G['xs'][1] - G['xs'][0]), 0, G['nx'] - 1.001), np.clip((y - G['ys'][0]) / (G['ys'][1] - G['ys'][0]), 0, G['ny'] - 1.001); i, j = fx.astype(int), fy.astype(int); u, v = fx - i, fy - j; o = []
    for n in names: a = G[n].reshape(G['ny'], G['nx']); o.append((a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v)
    return o
