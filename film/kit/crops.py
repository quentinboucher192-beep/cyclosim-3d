"""Wheat, bales, trees, poppies: shapes made by numbers. Each gives points, triangles, and a colour for each point."""
import math, numpy as np
STEM, EAR, AWN, LEAF = np.array([0.56, 0.40, 0.155]), np.array([0.50, 0.31, 0.105]), np.array([0.70, 0.52, 0.25]), np.array([0.52, 0.39, 0.19])
OCT_V = np.array([(0, 0, -1), (1, 0, -0.1), (0, 1, -0.1), (-1, 0, -0.1), (0, -1, -0.1), (0, 0, 1.0)]); OCT_F = np.array([(0, 2, 1), (0, 3, 2), (0, 4, 3), (0, 1, 4), (5, 1, 2), (5, 2, 3), (5, 3, 4), (5, 4, 1)])
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def frame(d): a = np.where(np.abs(d[..., 2:]) > 0.9, np.array([1.0, 0, 0]), np.array([0, 0, 1.0])); x = unit(np.cross(a, d)); return x, np.cross(d, x)
class Heap:
    def __init__(s): s.v, s.f, s.c, s.n = [], [], [], 0
    def add(s, v, f, c):
        """v (m, k, 3): m copies of k points; f: triangles of one"""
        m, k = v.shape[:2]; s.v.append(v.reshape(-1, 3)); s.f.append((f[None] + (np.arange(m) * k)[:, None, None]).reshape(-1, 3) + s.n); s.n += m * k; s.c.append(np.broadcast_to(np.asarray(c).reshape((m if np.ndim(c) == 2 else 1, 1, 3)), v.shape).reshape(-1, 3))
    def out(s): return np.concatenate(s.v), np.concatenate(s.f), np.concatenate(s.c)
def tube(P, R, k=3):
    """P (m, n, 3) lines, R (n) their radius -> points of tubes with k sides"""
    m, n = P.shape[:2]; d = unit(np.gradient(P, axis=1)); x, y = frame(d); a = np.arange(k) * 2 * math.pi / k; v = P[:, :, None] + (x[:, :, None] * np.cos(a)[None, None, :, None] + y[:, :, None] * np.sin(a)[None, None, :, None]) * np.broadcast_to(R, (m, n))[:, :, None, None]
    i = np.arange(n - 1)[:, None] * k + np.arange(k)[None]; j = np.arange(n - 1)[:, None] * k + (np.arange(k)[None] + 1) % k; f = np.concatenate([np.stack([i, j, j + k], -1).reshape(-1, 3), np.stack([i, j + k, i + k], -1).reshape(-1, 3)]); return v.reshape(m, n * k, 3), f
def lines(r, m, size, tops=(0.80, 0.93)):
    """m stalks on a square: their feet, their curve; the ears lean with the last wind, and hang"""
    b = np.stack([r.uniform(-size / 2, size / 2, m), r.uniform(-size / 2, size / 2, m), np.zeros(m)], 1); h = r.uniform(*tops, m); a = r.normal(0.7, 0.9, m); l = np.abs(r.normal(0.06, 0.04, m)); return b, h, np.stack([np.cos(a), np.sin(a), 0 * a], 1), l
def wheat_patch(r, size, m):
    H = Heap(); b, h, w, l = lines(r, m, size); t = np.array([0, 0.35, 0.7, 0.92, 1.0]); P = b[:, None] + np.array([0, 0, 1.0]) * (h[:, None] * t)[..., None] + w[:, None] * (l[:, None] * t ** 2.2)[..., None]; v, f = tube(P, np.array([0.0019, 0.0018, 0.0015, 0.0011, 0.0010])); tone = r.uniform(0.82, 1.15, (m, 1)); H.add(v, f, STEM * tone)
    # the ear: a short bent line with two rows of grains, each with its long beard
    top = P[:, -1]; bend = np.clip(r.normal(0.9, 0.5, m), 0.05, 2.2); n = 9; L = r.uniform(0.068, 0.090, m); q = np.linspace(0, 1, n); ang = 0.15 + bend[:, None] * q; dz, dw = np.cos(ang), np.sin(ang); A = top[:, None] + np.cumsum(np.array([0, 0, 1.0]) * dz[..., None] + w[:, None] * dw[..., None], 1) * (L / n)[:, None, None]; D = unit(np.array([0, 0, 1.0]) * dz[..., None] + w[:, None] * dw[..., None])
    x, y = frame(D); turn = r.uniform(0, 6.28, m)[:, None, None]; sx = x * np.cos(turn) + y * np.sin(turn)
    for sg in (-1, 1):
        k = (1 - 0.45 * q)[None, :, None]; o = A + sx * sg * 0.0042 * k; dd = unit(D + sx * sg * 0.38); xx, yy = frame(dd); g = (o[:, :, None] + (xx[:, :, None] * OCT_V[None, None, :, :1] * 0.0032 + yy[:, :, None] * OCT_V[None, None, :, 1:2] * 0.0036 + dd[:, :, None] * OCT_V[None, None, :, 2:] * 0.0078) * k[..., None]).reshape(-1, 6, 3); H.add(g, OCT_F, np.repeat(EAR * tone, n, 0) * r.uniform(0.85, 1.15, (m * n, 1)))
        ln = (r.uniform(0.045, 0.075, (m, n)) * (1 - 0.25 * q))[..., None]; tip = o + dd * 0.006; ad = unit(D + sx * sg * 0.24 + r.normal(0, 0.10, (m, n, 3))); sidew = unit(np.cross(ad, yy)); aw = np.stack([tip - sidew * 0.00055, tip + sidew * 0.00055, tip + ad * ln], 2).reshape(-1, 3, 3); H.add(aw, np.array([(0, 1, 2)]), np.repeat(AWN * tone, n, 0))
    # two dry leaves on each stalk
    for hh in (0.45, 0.68):
        a = r.uniform(0, 6.28, m); d = np.stack([np.cos(a), np.sin(a), 0 * a], 1); s = b + np.array([0, 0, 1.0]) * (h * hh * r.uniform(0.9, 1.1, m))[:, None] + w * (l * hh ** 2.2)[:, None]; ln = r.uniform(0.10, 0.19, m)[:, None]; side = np.cross(d, [0, 0, 1.0]); c = [s + d * ln * u + np.array([0, 0, 1.0]) * ln * z for u, z in ((0, 0), (0.30, 0.30), (0.62, 0.22), (0.80, -0.20))]; wd = (0.0035, 0.0045, 0.0032, 0.0004); V = np.stack([q for p, z in zip(c, wd) for q in (p - side * z, p + side * z)], 1); H.add(V, np.array([(0, 1, 3), (0, 3, 2), (2, 3, 5), (2, 5, 4), (4, 5, 7), (4, 7, 6)]), LEAF * tone)
    return H.out()
def wheat_far(r, size, m):
    """seen from 25 m and more: the upper half of the stalk, the ear, a brush for the beard"""
    H = Heap(); b, h, w, l = lines(r, m, size); up = np.array([0, 0, 1.0]); top = b + up * h[:, None] + w * l[:, None]; low = b + up * (h * 0.30)[:, None]; a = r.uniform(0, 6.28, m); s = np.stack([np.cos(a), np.sin(a), 0 * a], 1); tone = r.uniform(0.80, 1.15, (m, 1)); H.add(np.stack([low - s * 0.0045, low + s * 0.0045, top + s * 0.003, top - s * 0.003], 1), np.array([(0, 1, 2), (0, 2, 3)]), STEM * 0.8 * tone)
    d = unit(up * np.cos(0.6) + w * np.sin(0.6)); x, y = frame(d); g = top[:, None] + d[:, None] * 0.036 + x[:, None] * OCT_V[None, :, :1] * 0.0078 + y[:, None] * OCT_V[None, :, 1:2] * 0.0078 + d[:, None] * OCT_V[None, :, 2:] * 0.044; H.add(g, OCT_F, EAR * tone)
    for k in range(3): e = unit(d + r.normal(0, 0.20, (m, 3))); q = unit(np.cross(e, s)); o = top + d * 0.045; H.add(np.stack([o - q * 0.0022, o + q * 0.0022, o + e * 0.085], 1), np.array([(0, 1, 2)]), AWN * tone)
    return H.out()
def bale(r):
    n = 40; a = np.arange(n) * 2 * math.pi / n; R = 0.74; X = np.array([-0.62, -0.60, -0.3, 0, 0.3, 0.60, 0.62]); rr = np.array([0.90, 0.985, 1, 1, 1, 0.985, 0.90]) * R; v = np.stack([np.stack([np.full(n, x), np.cos(a) * q * (1 + 0.012 * r.normal(size=n)), R * 0.96 + np.sin(a) * q * (1 + 0.012 * r.normal(size=n))], 1) for x, q in zip(X, rr)]).reshape(-1, 3); v = np.concatenate([v, [(-0.60, 0, R), (0.60, 0, R)]])
    i = np.arange(6)[:, None] * n + np.arange(n)[None]; j = np.arange(6)[:, None] * n + (np.arange(n)[None] + 1) % n; k = np.arange(n); f = np.concatenate([np.stack([i, i + n, j + n], -1).reshape(-1, 3), np.stack([i, j + n, j], -1).reshape(-1, 3), np.stack([k, (k + 1) % n, np.full(n, 7 * n)], 1), np.stack([6 * n + (k + 1) % n, 6 * n + k, np.full(n, 7 * n + 1)], 1)]); c = np.array([0.50, 0.37, 0.18]) * r.uniform(0.85, 1.1, (len(v), 1)); return v, f, c
def tree(r, kind):
    """a crown of leaves on round clusters, a trunk with its branches; seen from 100 m and more"""
    H = Heap(); tall, wide, foot = dict(oak=(11.0, 5.2, 0.20), poplar=(17.0, 1.9, 0.10), bush=(3.6, 2.6, 0.02))[kind]; n = dict(oak=26, poplar=60, bush=12)[kind]; m = dict(oak=9000, poplar=7000, bush=3600)[kind]
    if kind == 'poplar': z = np.linspace(foot, 0.98, n); R = wide * (0.22 + 0.78 * np.sin(np.clip(0.12 + z * 0.86, 0, 1) * math.pi) ** 0.8) * r.uniform(0.62, 0.80, n); c = np.stack([r.normal(0, 0.28, n) * R, r.normal(0, 0.28, n) * R, z * tall], 1)
    else: d = unit(r.normal(0, 1, (n, 3))); k = r.uniform(0.25, 0.80, n)[:, None]; c = d * k * np.array([wide, wide, tall * (1 - foot) / 2]) + [0, 0, tall * (1 + foot) / 2]; c[:, 2] = np.maximum(c[:, 2], tall * (foot + 0.12)); R = wide * r.uniform(0.28, 0.46, n)
    i = r.choice(n, m, p=R ** 2 / (R ** 2).sum()); d = unit(r.normal(0, 1, (m, 3))); d[:, 2] = np.abs(d[:, 2]) * np.where(r.random(m) < 0.75, 1, -1); p = c[i] + d * (R[i] * r.uniform(0.72, 1.06, m) ** 0.6)[:, None]; p[:, 2] = np.maximum(p[:, 2], 0.05)
    x, y = frame(unit(d + r.normal(0, 0.6, (m, 3)))); a = r.uniform(0, 6.28, m)[:, None]; u, w = x * np.cos(a) + y * np.sin(a), y * np.cos(a) - x * np.sin(a); s = r.uniform(0.13, 0.26, m)[:, None] * (0.75 if kind == 'bush' else 1.0); col = np.array([0.060, 0.095, 0.022]) * r.uniform(0.6, 1.5, (n, 1))[i] * r.uniform(0.75, 1.3, (m, 1)); H.add(np.stack([p - u * s, p + w * s * 0.55, p + u * s, p - w * s * 0.55], 1), np.array([(0, 1, 2), (0, 2, 3)]), col)
    if kind != 'bush':
        z = np.linspace(0, tall * 0.75, 6); v, f = tube(np.stack([0.15 * np.sin(z), 0.12 * np.cos(z * 0.8), z], 1)[None], np.linspace(0.30, 0.07, 6), 7); H.add(v, f, (0.075, 0.058, 0.042))
        q = c[r.choice(n, min(9, n), replace=False)]; b = np.stack([0 * q[:, 0], 0 * q[:, 0], np.clip(q[:, 2] * 0.55, tall * 0.18, None)], 1); t = np.linspace(0, 1, 4)[None, :, None]; v, f = tube(b[:, None] * (1 - t) + q[:, None] * t, np.array([0.12, 0.09, 0.05, 0.02]), 5); H.add(v, f, (0.075, 0.058, 0.042))
    return H.out()
def poppy(r):
    """a few stalks, each with four crumpled petals"""
    H = Heap(); m = r.integers(2, 5); b = np.stack([r.normal(0, 0.05, m), r.normal(0, 0.05, m), 0 * np.arange(m)], 1); h = r.uniform(0.45, 0.72, m); l = r.normal(0, 0.05, (m, 2)); t = np.linspace(0, 1, 5); P = b[:, None] + np.stack([l[:, :1] * t ** 2, l[:, 1:] * t ** 2, h[:, None] * t], -1); v, f = tube(P, np.array([0.0012] * 5)); H.add(v, f, (0.10, 0.13, 0.04))
    for i in range(m):
        o = P[i, -1]; n = unit(np.array([l[i, 0] * 3, l[i, 1] * 3, 0.6]) + r.normal(0, 0.25, 3)); x, y = frame(n)
        for k in range(4):
            a = k * math.pi / 2 + r.normal(0, 0.12); u = np.linspace(-1, 1, 6); w = np.linspace(0, 1, 4); U, W = np.meshgrid(u, w); wide = 0.024 * np.sin(np.clip(W, 0.1, 1) * 1.75); rad = W * 0.036 * (1 - 0.18 * U ** 2); lift = 0.024 * W ** 1.4 + 0.004 * np.sin(U * 6 + k * 2 + i) * W + (0.004 if k % 2 else 0); dx, dy = x * math.cos(a) + y * math.sin(a), y * math.cos(a) - x * math.sin(a)
            v = o + dx * rad[..., None] + dy * (U * wide)[..., None] + n * lift[..., None]; j = (np.arange(3)[:, None] * 6 + np.arange(5)[None]).ravel(); H.add(v.reshape(1, -1, 3), np.concatenate([np.stack([j, j + 1, j + 7], 1), np.stack([j, j + 7, j + 6], 1)]), np.array([0.62, 0.035, 0.012]) * r.uniform(0.8, 1.15))
        H.add((o + n * 0.006 + OCT_V @ np.stack([x, y, n]) * 0.006)[None], OCT_F, (0.02, 0.02, 0.012))
    return H.out()
