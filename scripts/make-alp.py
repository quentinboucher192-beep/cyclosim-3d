"""The ground above the trees, seen from afar (farland.js): assets/materials/ground/alp.jpg.
A piece of slope seen from the front, that repeats without a seam. Red and green: the way it
faces, along the slope and down it; blue: how high it stands (0.5: the middle), below 0.12 a
bush of juniper, above 0.88 a pale block. Everything runs down the slope (gullies, scree) or
across it (ledges, the paths of the cows). Drawn from nothing: no photograph.
make-alp.py <out.jpg>"""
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


def fbm(fu, fv, seed, n, u=None, v=None):
    return sum(noise(fu << k, fv << k, seed + k, u, v) * 0.55 ** k for k in range(n))


# a slope that is bent a little, so that nothing is straight
bu, bv = U + 0.020 * fbm(5, 4, 11, 3), V + 0.022 * fbm(7, 3, 21, 3)
# gullies: they run down, they meet, sharp at the bottom
gully = np.abs(fbm(9, 2, 31, 2, bu, bv)) ** 0.8
rill = np.abs(fbm(26, 5, 41, 2, bu, bv)) ** 0.8
H = 3.2 * np.minimum(gully, 0.55) + 1.5 * np.minimum(rill, 0.6)
# ledges: a flat tread and a steep front, broken here and there
steps = 30
wave = bv * steps + 1.6 * fbm(6, 3, 51, 3) + 0.35 * noise(40, 24, 55)
part = wave - np.floor(wave)
ledge = np.where(part < 0.72, part / 0.72, (1 - part) / 0.28)
much = np.clip(0.55 + 1.3 * fbm(8, 6, 61, 2), 0.05, 1.25)
H += 0.85 * ledge * much
# grain: scree, stones, tufts
H += 0.55 * fbm(48, 40, 71, 3) + 0.22 * noise(200, 170, 77)

spot = np.zeros((N, N))
pale = np.zeros((N, N))


def stamp(A, x, y, r, high, turn, long, rough):
    q = int(r * 1.6) + 2
    b, a = np.mgrid[-q:q + 1, -q:q + 1].astype(float)
    a, b = a - (x % 1), b - (y % 1)
    c, s = np.cos(turn), np.sin(turn)
    p, w = (a * c + b * s) / long, -a * s + b * c
    ang = np.arctan2(w, p)
    d = (np.maximum(np.abs(p), np.abs(w)) * (1 - rough) + np.hypot(p, w) * rough) / (r * (1 + 0.16 * np.sin(3 * ang + turn * 7)))
    f = np.clip((1 - d) * 2.4, 0, 1) * high
    j, i = (np.arange(-q, q + 1) + int(y)) % N, (np.arange(-q, q + 1) + int(x)) % N
    A[np.ix_(j, i)] = np.maximum(A[np.ix_(j, i)], f)


# pale blocks: a few big ones, many small ones, in trails below the ledges
for k in range(420):
    x, y = rng.uniform(0, N, 2)
    if noise(6, 3, 81, np.array([[x / N]]), np.array([[y / N]]))[0, 0] < rng.uniform(-0.5, 0.75):
        continue
    stamp(pale, x, y, 1.0 + 3.4 * rng.random() ** 3, 0.7 + 0.3 * rng.random(), rng.uniform(0, 3.1), rng.uniform(1, 1.5), 0.45)
# junipers and tufts: low, wide, across the slope
for k in range(900):
    x, y = rng.uniform(0, N, 2)
    big = k < 170
    if big and noise(5, 4, 91, np.array([[x / N]]), np.array([[y / N]]))[0, 0] < rng.uniform(-0.35, 0.65):
        continue
    stamp(spot, x, y, 2.2 + 4.4 * rng.random() ** 2 if big else 0.9 + 1.1 * rng.random(), 1 if big else 0.75, rng.uniform(-0.3, 0.3), rng.uniform(1.1, 1.9), 0.9)
spot *= pale < 0.2

H += 1.1 * pale + 0.5 * spot
k = N / 96 / 2 * 0.62  # (96 m a side; not as steep as it is)
hu = (np.roll(H, 1, 1) - np.roll(H, -1, 1)) * k
hv = (np.roll(H, 1, 0) - np.roll(H, -1, 0)) * k
long = np.sqrt(1 + hu * hu + hv * hv)
flat = H - 1.1 * pale - 0.5 * spot
low = sum(np.roll(np.roll(flat, a, 0), b, 1) for a in (-24, -8, 8, 24) for b in (-24, -8, 8, 24)) / 16
B = flat - 0.75 * low
B = np.argsort(np.argsort(B, axis=None)).reshape(N, N) / (N * N)  # (as much of each height)
B = 0.17 + 0.66 * (0.5 + (B - 0.5) * (0.55 + 0.9 * np.abs(B - 0.5)))
B = B * (1 - pale) + pale
B = B * (1 - 0.97 * spot)
print('blue: mean %.3f, blocks %.3f, junipers %.3f' % (B.mean(), (B > 0.88).mean(), (B < 0.12).mean()))
A = np.stack([0.5 + 0.5 * hu / long, 0.5 + 0.5 * hv / long, B], -1)
Image.fromarray((np.clip(A, 0, 1) * 255 + 0.5).astype(np.uint8)).save(sys.argv[1], quality=int(sys.argv[2]) if len(sys.argv) > 2 else 86, subsampling=0, optimize=True)
