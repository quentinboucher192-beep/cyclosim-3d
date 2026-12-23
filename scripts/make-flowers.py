# Paints assets/materials/rooms/flowers.webp: the leaves and the blossoms of the
# window boxes, one by one (world/flowers.js puts them together), and whole plants
# as they are seen from afar. Everything is drawn here, no photo.
#
#   node scripts/make-flowers.mjs plants.json   (the plants, as triangles)
#   python3 scripts/make-flowers.py plants.json [out.webp]
#
# Three layers, one above the other: geraniums, petunias, ivy. Each one is 8 x 4
# cells of 64 points: on the left the colour (x how much is filled), on the right
# how much is filled. The two upper rows: single leaves and blossoms; the two
# lower ones: plants from afar.
import json
import os
import sys

import numpy as np
from PIL import Image

CELL, FINE = 64, 6  # points of a cell; how many times finer it is painted
N = CELL * FINE
yy, xx = np.mgrid[0:N, 0:N]
X = (xx + 0.5) / N * 2 - 1
Y = 1 - (yy + 0.5) / N * 2  # (up)
XX, YY = X, Y
R0, TH = np.hypot(X, Y), np.arctan2(X, Y)  # (angle from the top, to the right)


def lin(c):
    c = np.asarray(c, float) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(seed, n):
    r = np.random.default_rng(seed)
    im = Image.fromarray((r.random((n, n)) * 255).astype(np.uint8)).resize((N, N), Image.BICUBIC)
    return np.asarray(im, float) / 255 - 0.5


def wrap(a):
    return (a + np.pi) % (2 * np.pi) - np.pi


def line(x0, y0, x1, y1, w0, w1):
    """How much of a line that gets thinner covers each point."""
    dx, dy = x1 - x0, y1 - y0
    t = np.clip(((X - x0) * dx + (Y - y0) * dy) / (dx * dx + dy * dy), 0, 1)
    d = np.hypot(X - x0 - t * dx, Y - y0 - t * dy)
    w = w0 + (w1 - w0) * t
    return np.clip(1 - d / w, 0, 1)


KEEP = []  # (the fine pictures, for tuft())


def small(rgb, a):
    """From the fine picture (colour as light, filled or not) to a cell."""
    KEEP[:] = [(rgb, a)]
    a = a.astype(float)
    p = (rgb * a[..., None]).reshape(CELL, FINE, CELL, FINE, 3).mean((1, 3))
    return p, a.reshape(CELL, FINE, CELL, FINE).mean((1, 3))


# ---- leaves -----------------------------------------------------------------
def veined(rgb, veins, light, relief):
    for x0, y0, x1, y1, w in veins:
        v = line(x0, y0, x1, y1, w, w * 0.35)
        near = line(x0, y0, x1, y1, w * 5, w * 4)
        rgb = rgb * (1 - relief * (near * (1 - v))[..., None])
        rgb = rgb + (light - rgb) * (0.55 * v ** 0.7)[..., None]
    return rgb


def geranium_leaf(seed, green, tone):
    """Round, in soft lobes, a slit at the stalk, a darker ring."""
    r = np.random.default_rng(seed)
    cx, cy = 0.0, -0.02
    x, y = X - cx, Y - cy
    rr, th = np.hypot(x, y), np.arctan2(x, y)
    p = r.random(3) * 6.3
    edge = 0.86 + 0.05 * np.cos(7 * th + 0.0) + 0.018 * np.cos(21 * th + p[0]) + 0.03 * np.cos(2 * th + p[1])
    slit = np.abs(wrap(th - np.pi)) < 0.10 + 0.22 * smooth(0.3, 0.9, rr)
    a = (rr < edge) & ~(slit & (rr > 0.2))
    k = rr / edge
    g = lin(green)
    rgb = np.ones((N, N, 3)) * g
    rgb *= (0.86 + 0.24 * smooth(0.25, 1.0, k) + 0.22 * noise(seed, 5) + 0.12 * noise(seed + 1, 20))[..., None]
    ring = smooth(0.40, 0.52, k + 0.12 * noise(seed + 2, 7)) * (1 - smooth(0.62, 0.74, k + 0.12 * noise(seed + 3, 7)))
    rgb *= (1 - 0.42 * ring)[..., None] * np.array([1, 1, 1])
    tips = [(np.sin(q) * 0.8, np.cos(q) * 0.8) for q in np.linspace(-2.45, 2.45, 7)]
    rgb = veined(rgb, [(0, -0.16, u, v - 0.02, 0.035) for u, v in tips], g * 1.75 + 0.02, 0.16)
    rgb *= (1 - 0.25 * smooth(0.93, 1.0, k))[..., None]
    return small(rgb * tone, a)


def oval_leaf(seed, green, tone, wide=0.56, point=0.75):
    """Petunia: an egg with a soft point, one strong vein."""
    y = (Y + 0.92) / 1.84
    w = wide * np.sin(np.pi * np.clip(y, 0, 1) ** point) ** 0.75
    a = (np.abs(X + 0.05 * np.sin(y * 4)) < w) & (y > 0) & (y < 1)
    k = np.abs(X) / np.maximum(w, 1e-3)
    g = lin(green)
    rgb = np.ones((N, N, 3)) * g * (0.92 + 0.16 * smooth(0.2, 1, k) + 0.2 * noise(seed, 5) + 0.1 * noise(seed + 1, 22) + 0.12 * y)[..., None]
    veins = [(0, -0.92, 0, 0.85, 0.04)] + [(0, -0.7 + i * 0.28, s * wide * 0.8, -0.42 + i * 0.28, 0.022) for i in range(5) for s in (-1, 1)]
    rgb = veined(rgb, veins, g * 1.7 + 0.02, 0.14)
    return small(rgb * tone, a)


def ivy_leaf(seed, green, tone, rim=None):
    """Five points, pale veins."""
    r = np.random.default_rng(seed)
    y = Y + 0.34
    rr, th = np.hypot(X, y), np.arctan2(X, y)
    edge = np.full_like(rr, 0.44)
    lobes = [(0, 1.22, 0.62), (0.98, 0.98, 0.56), (-0.98, 0.98, 0.56), (1.95, 0.70, 0.55), (-1.95, 0.70, 0.55)]
    for c, l, w in lobes:
        d = np.abs(wrap(th - c + 0.06 * (r.random() - 0.5)))
        edge = np.maximum(edge, 0.40 + (l - 0.40) * np.clip(1 - d / w, 0, 1) ** 0.85)
    edge = np.where(np.abs(wrap(th - np.pi)) < 0.5, np.minimum(edge, 0.30), edge)
    a = rr < edge
    k = rr / edge
    g = lin(green)
    rgb = np.ones((N, N, 3)) * g * (0.9 + 0.26 * noise(seed, 6) + 0.14 * noise(seed + 1, 20))[..., None]
    if rim is not None:
        m = smooth(0.62, 0.80, k + 0.5 * noise(seed + 4, 9))
        rgb = rgb * (1 - m)[..., None] + lin(rim) * m[..., None]
    rgb = veined(rgb, [(0, -0.34, np.sin(c) * l * 0.86, np.cos(c) * l * 0.86 - 0.34, 0.03) for c, l, _ in lobes], g * 2.3 + 0.04, 0.15)
    return small(rgb * tone, a)


def tuft(seed, leaves, n, size, reach=0.74):
    """Many leaves over one another, the dark ones below: what fills a plant."""
    r = np.random.default_rng(seed)
    fine = []
    for make in leaves:
        make()
        fine.append(KEEP[0])
    rgb, a = np.zeros((N, N, 3)), np.zeros((N, N), bool)
    for q in range(n):
        d, t, k = reach * np.sqrt((q * 0.618034 + 0.5 * r.random()) % 1), q * 2.39996 + r.random(), size * (0.85 + 0.3 * r.random())
        x, y, turn = d * np.cos(t), d * np.sin(t), t + 1.5708 + (r.random() - 0.5) * 1.6
        u, v = (XX - x) / k, (YY - y) / k
        u, v = u * np.cos(turn) + v * np.sin(turn), -u * np.sin(turn) + v * np.cos(turn)
        i, j = ((u + 1) / 2 * N).astype(int), ((1 - v) / 2 * N).astype(int)
        ok = (i >= 0) & (i < N) & (j >= 0) & (j < N)
        c, m = fine[q % len(fine)]
        i, j = np.clip(i, 0, N - 1), np.clip(j, 0, N - 1)
        near = np.hypot(u + 0.15, v + 0.2)
        rgb *= np.where(near < 1.25, 0.5 + 0.5 * smooth(0.85, 1.25, near), 1)[..., None]
        ok &= m[j, i]
        rgb[ok] = c[j, i][ok] * (0.5 + 0.5 * q / n) * (0.8 + 0.4 * r.random())
        a |= ok
    return small(rgb, a)


# ---- blossoms ---------------------------------------------------------------
def petals(seed, colour, tone, n=5, heart=(250, 235, 215), wide=0.36, far=0.50, long=0.43, dark=0.55, at=None):
    """A small flower of n petals side by side. at: where in the cell, how big, how turned (the fine picture)"""
    r = np.random.default_rng(seed)
    x, y, size, turn = at or (0, 0, 1, 0)
    X, Y = XX - x, YY - y
    X, Y = (X * np.cos(turn) - Y * np.sin(turn)) / size, (X * np.sin(turn) + Y * np.cos(turn)) / size
    R0 = np.hypot(X, Y)
    rgb, a = np.zeros((N, N, 3)), np.zeros((N, N), bool)
    c = lin(colour)
    for q in range(n):
        t = (q + 0.08 * (r.random() - 0.5)) * 2 * np.pi / n
        u, v = X * np.cos(t) - Y * np.sin(t), X * np.sin(t) + Y * np.cos(t)  # (v: along the petal)
        s = 1 + 0.10 * (r.random() - 0.5)
        e = ((v - far) / (long * s)) ** 2 + (u / (wide * s * (0.72 + 0.42 * smooth(0, 0.9, v)))) ** 2
        e = e + 0.35 * np.exp(-(u / 0.09) ** 2) * smooth(0.75, 0.95, v)
        m = (e < 1) & (v > 0)
        col = c * (0.74 + 0.42 * smooth(0.05, 0.85, v) - 0.10 * np.abs(np.sin(u * 26)) * (1 - smooth(0.4, 0.8, v)) + 0.10 * noise(seed + q, 8))[..., None]
        col = col * (1 - 0.30 * smooth(0.72, 1.0, e))[..., None]
        rgb[m] = col[m]
        a |= m
    k = 1 - smooth(0.06, 0.17, R0)
    rgb = rgb * (1 - dark * (1 - smooth(0.10, 0.34, R0)))[..., None]
    rgb = rgb * (1 - k)[..., None] + lin(heart) * 0.8 * k[..., None]
    a |= R0 < 0.14
    return (rgb * tone, a) if at else small(rgb * tone, a)


def cluster(seed, colour, heart=(178, 40, 34)):
    """Part of a head: small flowers over one another, darker between them."""
    r = np.random.default_rng(seed)
    rgb, a = np.zeros((N, N, 3)), np.zeros((N, N), bool)
    spots = [(0.60 * np.cos(q * 1.0472 + 0.3), 0.60 * np.sin(q * 1.0472 + 0.3)) for q in range(6)] + [(0.0, 0.0)]
    for q, (x, y) in enumerate(spots):
        c, m = petals(seed + q, colour, (0.62, 0.95, 0.74, 0.9, 0.66, 0.84, 1.0)[q], heart=heart, wide=0.42, dark=0.4, at=(x, y, 0.42 + 0.04 * r.random(), r.random() * 6.3))
        near = np.hypot(XX - x, YY - y)
        rgb *= np.where(near < 0.5, 0.45 + 0.55 * smooth(0.30, 0.50, near), 1)[..., None]
        rgb[m] = c[m]
        a |= m
    return small(rgb, a)


def trumpet(seed, colour, star, throat, tone):
    """A petunia, from the front: one round frill in five soft lobes, its deep throat."""
    r = np.random.default_rng(seed)
    p = r.random(4) * 6.3
    edge = 0.76 + 0.115 * np.abs(np.cos(2.5 * TH)) ** 0.55 + 0.010 * np.cos(9 * TH + p[0]) + 0.009 * np.cos(16 * TH + p[1])
    a = R0 < edge
    k = R0 / edge
    c = lin(colour)
    fold = np.cos(5 * TH)  # (1: the middle of a lobe)
    rgb = np.ones((N, N, 3)) * c * (0.80 + 0.30 * smooth(0.25, 0.95, k) + 0.10 * fold * smooth(0.3, 0.8, k) + 0.10 * noise(seed, 6))[..., None]
    ray = np.exp(-(wrap(5 * TH) / (0.75 * (1.05 - 0.8 * np.clip(k, 0, 1)))) ** 2) * (1 - smooth(0.55, 0.95, k))
    rgb = rgb * (1 - 0.45 * ray)[..., None] + lin(star) * (0.45 * ray)[..., None]
    fine = np.abs(np.sin(TH * 20 + 0.8 * np.sin(5 * TH))) ** 6 * (1 - smooth(0.5, 0.95, k))
    rgb *= (1 - 0.16 * fine)[..., None]
    # (soft: from the frill to the dark of the tube)
    deep = 1 - smooth(0.05, 0.46, R0 + 0.03 * np.cos(5 * TH))
    rgb = rgb * (1 - 0.92 * deep)[..., None] + lin(throat) * (0.92 * deep)[..., None]
    rgb *= (1 - 0.55 * (1 - smooth(0.0, 0.20, R0)))[..., None]
    rgb *= (1 - 0.16 * smooth(0.95, 1.0, k))[..., None]
    return small(rgb * tone, a)


def stripes(colours, up=(0.75, 1.1)):
    """Stalks and tubes: upright bands side by side, darker at one end."""
    n = len(colours)
    q = np.clip(((X + 1) / 2 * n).astype(int), 0, n - 1)
    f = ((X + 1) / 2 * n) % 1
    rgb = lin(colours)[q] * (up[0] + (up[1] - up[0]) * (Y + 1) / 2)[..., None] * (0.82 + 0.3 * np.sin(np.pi * f))[..., None]
    return small(rgb, np.ones((N, N), bool))


# ---- the three layers ---------------------------------------------------------
RED, PINK = (200, 30, 36), (220, 88, 128)
G1, G2 = (90, 128, 56), (80, 118, 58)  # geranium
P1 = (100, 134, 62)  # petunia
I1, I2 = (74, 104, 52), (92, 118, 66)  # ivy
TONES = (1.06, 0.76, 0.46, 0.24)  # (outside ... deep inside)
STALKS = [(118, 150, 76), (98, 130, 62), (78, 106, 52), (122, 112, 70), (140, 160, 92), (92, 84, 58), (70, 96, 48), (110, 72, 60)]
PET = [  # colour, star, throat
    ((104, 60, 156), (64, 32, 108), (34, 16, 52)),
    ((196, 48, 116), (146, 24, 84), (84, 20, 48)),
    ((240, 238, 232), (222, 226, 200), (150, 158, 92)),
    ((236, 156, 196), (212, 92, 150), (138, 44, 92)),
]


def singles():
    L = [{}, {}, {}]
    for i, t in enumerate(TONES):
        L[0][i] = geranium_leaf(11, G1, t)
        L[0][4 + i] = geranium_leaf(23, G2, t)
        L[1][i] = oval_leaf(31, P1, t)
        L[2][i] = ivy_leaf(41, I1, t * 1.05)
    L[0][3] = tuft(101, [lambda: geranium_leaf(11, G1, 0.5), lambda: geranium_leaf(23, G2, 0.42)], 52, 0.27)
    L[1][3] = tuft(103, [lambda: oval_leaf(31, P1, 0.5), lambda: oval_leaf(39, (92, 124, 60), 0.42, 0.5, 0.8)], 100, 0.24)
    L[2][12] = tuft(107, [lambda: ivy_leaf(41, I1, 0.6), lambda: ivy_leaf(47, (108, 136, 70), 0.4)], 84, 0.24)
    L[2][13] = tuft(109, [lambda: ivy_leaf(43, I2, 0.5, (214, 212, 168)), lambda: ivy_leaf(41, I1, 0.5)], 84, 0.24)
    for i, t in enumerate((1.0, 0.68, 0.36)):
        L[0][8 + i] = petals(51, RED, t, heart=(178, 40, 34), wide=0.43, dark=0.4)
        L[0][11 + i] = petals(57, PINK, t, heart=(240, 170, 190), wide=0.43, dark=0.35)
    L[0][7] = stripes(STALKS)
    L[0][14] = cluster(61, RED)
    L[0][15] = cluster(61, PINK, heart=(240, 170, 190))
    for i, (c, s, th) in enumerate(PET):
        L[1][4 + i] = trumpet(71 + i, c, s, th, 1.0)
        L[1][8 + i] = trumpet(81 + i, c, s, th, 0.6)
    mixed = [c for c, s, th in PET]
    L[1][12] = stripes([tuple(0.75 * v + 0.25 * g for v, g in zip(c, (120, 140, 80))) for c in mixed for _ in (0, 1)], (0.45, 0.95))
    L[1][13] = oval_leaf(37, (126, 154, 76), 1.0, 0.44, 0.9)
    L[1][14] = oval_leaf(39, (92, 124, 60), 0.5, 0.5, 0.8)
    L[1][15] = stripes(STALKS)
    L[2][4] = ivy_leaf(43, I2, 1.1, (214, 212, 168))
    L[2][5] = ivy_leaf(43, I2, 0.62, (196, 196, 152))
    L[2][6] = ivy_leaf(47, (108, 136, 70), 1.05)
    L[2][7] = stripes(STALKS)
    L[2][8] = petals(91, (244, 243, 240), 0.95, heart=(222, 196, 60), dark=0.12, wide=0.30)
    L[2][9] = petals(91, (236, 236, 240), 0.55, heart=(190, 166, 60), dark=0.12, wide=0.30)
    L[2][10] = petals(93, (92, 104, 208), 0.95, heart=(240, 240, 244), dark=0.15, wide=0.33)
    L[2][11] = petals(93, (92, 104, 208), 0.52, heart=(200, 200, 210), dark=0.15, wide=0.33)
    return L


# ---- whole plants, from afar ----------------------------------------------------
def draw(plant, sheets, k):
    """The triangles of a plant seen from the front, in one cell. (box: x0, y0, x1, y1 in metres)"""
    F = 5
    n = CELL * F
    x0, y0, x1, y1 = plant['box']
    col, alp, dep = np.zeros((n, n, 3)), np.zeros((n, n)), np.full((n, n), -1e9)
    P, U, L, D = (np.array(plant[q], float) for q in ('p', 'uv', 'layer', 'dark'))
    for tri in np.array(plant['i']).reshape(-1, 3):
        p, uv = P[tri], U[tri]
        sx, sy = (p[:, 0] - x0) / (x1 - x0) * n, (y1 - p[:, 1]) / (y1 - y0) * n
        a0, a1 = int(max(0, np.floor(sx.min()))), int(min(n, np.ceil(sx.max()) + 1))
        b0, b1 = int(max(0, np.floor(sy.min()))), int(min(n, np.ceil(sy.max()) + 1))
        if a0 >= a1 or b0 >= b1:
            continue
        den = (sy[1] - sy[2]) * (sx[0] - sx[2]) + (sx[2] - sx[1]) * (sy[0] - sy[2])
        if abs(den) < 1e-9:
            continue
        gy, gx = np.mgrid[b0:b1, a0:a1] + 0.5
        w0 = ((sy[1] - sy[2]) * (gx - sx[2]) + (sx[2] - sx[1]) * (gy - sy[2])) / den
        w1 = ((sy[2] - sy[0]) * (gx - sx[2]) + (sx[0] - sx[2]) * (gy - sy[2])) / den
        w2 = 1 - w0 - w1
        z = w0 * p[0, 2] + w1 * p[1, 2] + w2 * p[2, 2]
        u = w0 * uv[0, 0] + w1 * uv[1, 0] + w2 * uv[2, 0]
        v = w0 * uv[0, 1] + w1 * uv[1, 1] + w2 * uv[2, 1]
        rgb, a = sheets[int(L[tri[0]])]
        h, w = a.shape
        iu, iv = np.clip((u / 1.2 * w).astype(int), 0, w - 1), np.clip(((1 - v / 0.48) * h).astype(int), 0, h - 1)
        ok = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6) & (a[iv, iu] > 0.5) & (z > dep[b0:b1, a0:a1])
        c = rgb[iv, iu] / np.maximum(a[iv, iu], 1e-3)[..., None] * D[tri[0]]
        dep[b0:b1, a0:a1][ok] = z[ok]
        col[b0:b1, a0:a1][ok] = c[ok]
        alp[b0:b1, a0:a1][ok] = 1
    return col.reshape(CELL, F, CELL, F, 3).mean((1, 3)), alp.reshape(CELL, F, CELL, F).mean((1, 3))


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, '..', 'assets', 'materials', 'rooms', 'flowers.webp')
    L = singles()
    sheets = []
    for k in range(3):
        rgb, a = np.zeros((4 * CELL, 8 * CELL, 3)), np.zeros((4 * CELL, 8 * CELL))
        for q, (c, f) in L[k].items():
            y, x = q // 8 * CELL, q % 8 * CELL
            rgb[y:y + CELL, x:x + CELL], a[y:y + CELL, x:x + CELL] = c, f
        sheets.append((rgb, a))
    plants = json.load(open(sys.argv[1])) if len(sys.argv) > 1 and os.path.exists(sys.argv[1]) else []
    for p in plants:
        c, f = draw(p, sheets, p['k'])
        q = p['cell']
        y, x = q // 8 * CELL, q % 8 * CELL
        sheets[p['k']][0][y:y + CELL, x:x + CELL], sheets[p['k']][1][y:y + CELL, x:x + CELL] = c, f
    im = np.zeros((3 * 4 * CELL, 16 * CELL, 3), np.uint8)
    for k, (rgb, a) in enumerate(sheets):
        # (as the other pictures: the colour in the numbers of a screen, x how much is filled)
        c = srgb(rgb / np.maximum(a, 1e-4)[..., None]) * a[..., None]
        im[k * 4 * CELL:(k + 1) * 4 * CELL, :8 * CELL] = np.round(np.clip(c, 0, 1) * 255)
        im[k * 4 * CELL:(k + 1) * 4 * CELL, 8 * CELL:] = np.round(a * 255)[..., None]
    Image.fromarray(im).save(out, quality=92, method=6)
    print(out, os.path.getsize(out))


main()
