"""The ground above the trees, seen from afar (farland.js): assets/materials/ground/alp.jpg.
Three pieces of slope seen from the front, one under the other, that repeat without a seam:
1. the shape of a whole slope (437 m a side): gullies that meet, fans of debris;
2. a pasture (110 m): tufts, a few broken terraces, juniper in groups, some pale stones;
3. rock (150 m): beds of all thicknesses, cut by joints, and rubble.
Red and green: the way it faces, along the slope and down it; blue: how high it stands (0.5:
the middle); in the pasture, below 0.12 a bush, above 0.88 a stone. Drawn from nothing: no
photograph.   make-alp.py <out.jpg> [quality]"""
import sys
import numpy as np
from PIL import Image

N = 512
rng = np.random.default_rng(4107)
V, U = np.mgrid[0:N, 0:N] / N  # (V goes down the slope)


def noise(fu, fv, seed, u=None, v=None):
    """Smooth noise, fu x fv cells, that repeats: about -1 to 1."""
    r = np.random.default_rng(seed)
    a = r.uniform(0, 2 * np.pi, (fv, fu))
    x, y = (U if u is None else u) * fu, (V if v is None else v) * fv
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    s, t = x - i, y - j
    g = lambda di, dj: np.cos(a[(j + dj) % fv, (i + di) % fu]) * (s - di) + np.sin(a[(j + dj) % fv, (i + di) % fu]) * (t - dj)
    f = lambda q: q * q * q * (q * (q * 6 - 15) + 10)
    p, q = f(s), f(t)
    return 1.5 * ((g(0, 0) * (1 - p) + g(1, 0) * p) * (1 - q) + (g(0, 1) * (1 - p) + g(1, 1) * p) * q)


def fbm(fu, fv, seed, n, u=None, v=None, less=0.55):
    return sum(noise(fu << k, fv << k, seed + k, u, v) * less ** k for k in range(n))


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def level(B, out=0.33):
    """As much of each height, from 0.5 - out to 0.5 + out, the middle the most frequent."""
    r = np.argsort(np.argsort(B, axis=None)).reshape(N, N) / (N * N) - 0.5
    return 0.5 + 2 * out * r * (0.55 + 0.9 * np.abs(r))


def less_wide(H, r):
    """H without what is wider than r points."""
    f = np.fft.fftfreq(N) * N
    k = np.hypot(*np.meshgrid(f, f))
    return np.real(np.fft.ifft2(np.fft.fft2(H) * (1 - np.exp(-(k * r / N * 2.2) ** 2))))


def layer(H, B, size, much):
    """H: metres; size: of the piece (m); much: how steep, against what it is."""
    k = N / size / 2 * much
    hu, hv = (np.roll(H, 1, 1) - np.roll(H, -1, 1)) * k, (np.roll(H, 1, 0) - np.roll(H, -1, 0)) * k
    long = np.sqrt(1 + hu * hu + hv * hv)
    return np.stack([0.5 + 0.5 * hu / long, 0.5 + 0.5 * hv / long, B], -1)


def stamp(A, x, y, r, high, turn, long, rough, soft=2.4):
    q = int(r * 1.7) + 2
    b, a = np.mgrid[-q:q + 1, -q:q + 1].astype(float)
    a, b = a - (x % 1), b - (y % 1)
    c, s = np.cos(turn), np.sin(turn)
    p, w = (a * c + b * s) / long, -a * s + b * c
    ang = np.arctan2(w, p)
    d = (np.maximum(np.abs(p), np.abs(w)) * (1 - rough) + np.hypot(p, w) * rough) / (r * (1 + 0.13 * np.sin(3 * ang + turn * 7) + 0.09 * np.sin(5 * ang + x)))
    f = np.clip((1 - d) * soft, 0, 1) * high
    j, i = (np.arange(-q, q + 1) + int(y)) % N, (np.arange(-q, q + 1) + int(x)) % N
    A[np.ix_(j, i)] = np.maximum(A[np.ix_(j, i)], f)


# ------------------------------------------------- 1. the shape of a slope ---
def slope():
    bu, bv = U + 0.030 * fbm(4, 3, 11, 3), V + 0.03 * fbm(5, 3, 21, 2)
    # gullies: sharp at the bottom, round between two; deep here, hardly there
    deep = step(-0.35, 0.55, fbm(3, 2, 25, 2))
    big, small = np.abs(fbm(7, 2, 31, 2, bu, bv, 0.45)), np.abs(fbm(19, 4, 41, 2, bu, bv, 0.45))
    H = 9.0 * np.minimum(big, 0.5) ** 0.75 * (0.35 + 0.65 * deep) + 3.0 * np.minimum(small, 0.45) ** 0.8 * (0.1 + 0.9 * deep)
    # fans of debris: from a point at the foot of a gully, wider and wider down the slope
    F = np.zeros((N, N))
    X, Y = bu * N + 9 * fbm(9, 7, 27, 2), bv * N
    for _ in range(11):
        x, y, long, wide = rng.uniform(0, N), rng.uniform(0, N), rng.uniform(90, 230), rng.uniform(0.13, 0.34)
        a, b = (X - x + N / 2) % N - N / 2, (Y - y) % N
        r = np.hypot(a, b) + 1e-3
        w = np.arctan2(a, b + 9) / wide
        lines = np.sin(w * 7 + 2 * np.sin(w * 4 + x)) * 0.5 + np.sin(w * 17 + y) * 0.35
        f = step(1.15, 0.45, np.abs(w) + 0.07 * lines) * step(1.0, 0.45, r / long + 0.12 * np.sin(w * 5 + x)) * step(0, 45, b)
        F = np.maximum(F, f * (1 + 0.22 * lines * step(8, 50, r)) * rng.uniform(0.5, 1))
    H = H * (1 - 0.65 * np.minimum(F, 1)) + 3.2 * F
    H += 0.55 * fbm(40, 22, 71, 3)
    return layer(H, level(less_wide(H, 150)), 437, 1.15)


# -------------------------------------------------------------- 2. a pasture ---
def pasture():
    bu, bv = U + 0.02 * fbm(5, 4, 111, 3), V + 0.030 * fbm(4, 3, 121, 1) + 0.006 * fbm(13, 9, 125, 2)
    H = 1.1 * fbm(6, 3, 131, 3, bu, bv) + 0.20 * fbm(46, 38, 141, 4, None, None, 0.7)
    # the paths of the cows: a flat tread and a steep front, not everywhere, never whole
    w = bv * 34 + 1.7 * fbm(3, 3, 151, 2)
    part = w - np.floor(w)
    tread = np.where(part < 0.8, part / 0.8, (1 - part) / 0.2)
    much = step(0.0, 0.5, fbm(4, 3, 161, 2)) * step(-0.3, 0.3, fbm(9, 34, 171, 2))
    H += 0.42 * tread * much
    bush, stone = np.zeros((N, N)), np.zeros((N, N))
    for _ in range(15):  # (groups)
        x, y, n, r = rng.uniform(0, N), rng.uniform(0, N), int(rng.integers(3, 16)), rng.uniform(12, 40)
        for _ in range(n):
            stamp(bush, x + rng.normal(0, r), y + rng.normal(0, r * 0.55), rng.uniform(1.6, 5.4), 1, rng.uniform(-0.3, 0.3), rng.uniform(1, 1.7), 0.95)
    for _ in range(26):
        stamp(bush, *rng.uniform(0, N, 2), rng.uniform(1.3, 3.2), 1, 0, 1.3, 0.95)
    for _ in range(9):
        x, y = rng.uniform(0, N, 2)
        for _ in range(int(rng.integers(3, 14))):
            stamp(stone, x + rng.normal(0, 14), y + rng.normal(0, 24), 1.0 + 2.6 * rng.random() ** 2, 0.8 + 0.2 * rng.random(), rng.uniform(0, 3.1), rng.uniform(1, 1.5), 0.45)
    stone *= bush < 0.2
    B = level(less_wide(0.9 * H + 0.5 * fbm(26, 20, 181, 3, None, None, 0.75) + 0.4 * noise(110, 90, 191), 50), 0.32)
    # (in the shade of a bush, below it)
    shade = np.maximum(np.roll(bush, 2, 0), np.roll(bush, 4, 0) * 0.6) * (1 - bush)
    B = (B - 0.16 * shade) * (1 - stone) + stone
    B = B * (1 - 0.97 * bush)
    print('pasture: bushes %.3f, stones %.3f' % ((B < 0.12).mean(), (B > 0.88).mean()))
    return layer(H + 0.9 * bush + 0.5 * stone, B, 110, 1.3)


# ------------------------------------------------------------------ 3. rock ---
def rock():
    # beds, that sink to one side, bent and cut by joints; each stands out as it is hard
    cell = 7
    ju = U + 0.02 * fbm(4, 5, 211, 3)
    x = ju * cell + 0.35 * noise(7, 9, 221)
    k = np.floor(x).astype(int) % cell
    cut = np.abs(x - np.round(x))  # (0 at a joint)
    fall = np.random.default_rng(231).uniform(-0.035, 0.035, cell)[k]
    v = V + fall + 0.05 * fbm(3, 3, 241, 3) + 0.004 * fbm(30, 30, 251, 2)
    r = np.random.default_rng(261)
    n = 46
    ends = np.sort(np.concatenate([r.uniform(0, 1, n)]))
    hard = r.uniform(0, 1, n) ** 1.4
    a = (v % 1)
    b = np.searchsorted(ends, a.ravel()).reshape(N, N) % n
    lo, hi = ends[b - 1], ends[b]
    wide = (hi - lo) % 1
    t = ((a - lo) % 1) / np.maximum(wide, 1e-4)
    # (its top is a ledge that rises backwards, its front falls)
    bed = hard[b] * step(0, 0.22, t) * (1 - 0.75 * step(0.45, 1, t)) * np.minimum(1, wide * 45)
    much = step(-0.45, 0.35, fbm(4, 4, 271, 2))
    H = 3.4 * bed * much
    H -= 1.3 * step(0.05, 0, cut) * step(-0.2, 0.3, fbm(5, 6, 281, 2)) * much
    # ribs down the slope, and rubble in what is between them
    rib = fbm(11, 3, 291, 3, ju)
    H += 1.5 * rib
    rubble = fbm(70, 60, 301, 3)
    trail = fbm(34, 5, 321, 3, ju)
    H += (0.42 * rubble + 0.75 * trail) * (1.2 - 0.7 * much) + 0.14 * noise(180, 170, 311)
    B = level(less_wide(H + 0.7 * (hard[b] - 0.4) * much, 90) + 0.34 * rubble + 0.55 * trail * (1.2 - 0.8 * much), 0.36)
    return layer(H, B, 150, 0.95)


A = np.concatenate([slope(), pasture(), rock()])
for i, name in enumerate(('slope', 'pasture', 'rock')):
    a = A[i * N:(i + 1) * N]
    print(name, 'mean', a.mean((0, 1)).round(3), 'spread', a.std((0, 1)).round(3))
Image.fromarray((np.clip(A, 0, 1) * 255 + 0.5).astype(np.uint8)).save(sys.argv[1], quality=int(sys.argv[2]) if len(sys.argv) > 2 else 63, subsampling=0, optimize=True)
