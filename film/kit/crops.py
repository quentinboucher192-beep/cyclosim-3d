"""Stones, bare trees, farm buildings, drops: shapes made by numbers. Each gives points, triangles, and a colour for each point."""
import math, numpy as np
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
from stones import noise, fbm
def sett(r, k):
    """one stone of the lane, 2 x 2 x 1 at rest: a worn block, its back round, its edges chipped (side to side it fills -1..1)"""
    n = 17; u = np.linspace(-1, 1, n); u = np.sign(u) * np.abs(u) ** 0.75; V, F, m = [], [], 0
    for ax, sg in ((2, 1), (0, 1), (0, -1), (1, 1), (1, -1)):
        a, b = np.meshgrid(u, u, indexing='ij'); q = np.empty((n * n, 3)); q[:, ax] = sg; q[:, (ax + 1) % 3] = a.ravel(); q[:, (ax + 2) % 3] = b.ravel(); i = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)[None]).ravel(); f = np.concatenate([np.stack([i, i + n, i + n + 1], 1), np.stack([i, i + n + 1, i + 1], 1)]); V.append(q); F.append((f if sg > 0 else f[:, ::-1]) + m); m += len(q)
    v = np.concatenate(V); w = v / np.stack([(np.abs(v[:, 0]) ** 7 + np.abs(v[:, 1]) ** 7 + np.abs(v[:, 2]) ** 5) ** (1 / 7)] * 3, 1); w[:, :2] *= np.maximum(1.0, 0.985 * np.max(np.abs(v[:, :2]), 1) / np.maximum(np.max(np.abs(w[:, :2]), 1), 1e-6))[:, None] ** 0.5; o = 7.3 * k; nz = lambda s, j: fbm(w[:, 0] + o + 0.7 * w[:, 2], w[:, 1] - o + 0.6 * w[:, 2], s, 4, 0.55, j); w[:, 0] *= 1 + 0.055 * nz(1.0, 1); w[:, 1] *= 1 + 0.055 * nz(1.0, 2)
    top = w[:, 2] > 0.2; r3 = np.abs(w[:, 0]) ** 3.5 + np.abs(w[:, 1]) ** 3.5; w[:, 2] = np.where(top, w[:, 2] - 0.15 * r3 + 0.13 * nz(0.9, 3) + 0.07 * nz(0.34, 4), w[:, 2]); return w, np.concatenate(F), np.repeat(np.clip(0.5 + 0.5 * nz(1.4, 5), 0, 1)[:, None], 3, 1)
def bare_tree(r, kind):
    """a tree in winter: boughs that divide, and a mist of twigs"""
    H = Heap(); L = []; tall = dict(poplar=17.0, willow=5.5, oak=11.0, bush=2.6)[kind]
    def grow(p, d, l, w, lev):
        n = 4; q = [p]; e = d
        for i in range(n): e = unit(e + r.normal(0, 0.09 + 0.05 * lev, 3) + np.array([0, 0, 0.05])); q.append(q[-1] + e * l / n)
        L.append((np.array(q), w, w * 0.62, lev))
        if lev >= (5 if kind != 'bush' else 3): return
        for i in range(r.integers(2, 4) + (lev == 0) * 2):
            t = r.uniform(0.45, 1.0); k = q[min(int(t * n), n)]; a = unit(r.normal(0, 1, 3)); spread = 0.22 if kind == 'poplar' else 0.62; grow(k, unit(e + a * spread + np.array([0, 0, 0.10])), l * r.uniform(0.55, 0.80), w * 0.55, lev + 1)
        grow(q[-1], e, l * 0.75, w * 0.62, lev + 1)
    if kind == 'poplar':
        L.append((np.stack([0.1 * np.sin(np.arange(5)), 0.1 * np.cos(np.arange(5)), np.linspace(0, tall, 5)], 1), 0.24, 0.03, 0))
        for z in np.linspace(1.8, tall * 0.95, 46): a = r.uniform(0, 6.28); grow(np.array([0, 0, z]), unit(np.array([math.cos(a) * 0.30, math.sin(a) * 0.30, 1.0])), (tall - z) * 0.20 + 0.9, 0.045, 3)
    elif kind == 'willow':
        L.append((np.stack([0 * np.arange(5), 0 * np.arange(5), np.linspace(0, 2.2, 5)], 1), 0.34, 0.38, 0))
        for i in range(34): a = r.uniform(0, 6.28); grow(np.array([math.cos(a) * 0.25, math.sin(a) * 0.25, 2.2 + r.normal(0, 0.1)]), unit(np.array([math.cos(a) * 0.55, math.sin(a) * 0.55, 1.0])), r.uniform(1.0, 1.9), 0.035, 4)
    elif kind == 'bush':
        for i in range(12): a = r.uniform(0, 6.28); grow(np.array([math.cos(a) * 0.4, math.sin(a) * 0.4, 0]), unit(np.array([math.cos(a) * 0.7, math.sin(a) * 0.7, 1.0])), r.uniform(0.7, 1.2), 0.02, 1)
    else: grow(np.zeros(3), np.array([0, 0, 1.0]), tall * 0.30, 0.26, 0)
    for lev in range(6):
        g = [q for q in L if q[3] == lev]
        if g: P = np.stack([q[0] for q in g]); W = np.stack([np.linspace(q[1], q[2], P.shape[1]) for q in g]); v, f = tube(P, np.maximum(W, 0.006), 5 if lev < 2 else 3); H.add(v, f, np.array([0.062, 0.052, 0.042]) * (1.0 - 0.06 * lev))
    return H.out()
def barn(r, L, W, h, roof):
    """a long farm building: walls of dark brick, a tiled roof, doors and small windows as darker plates"""
    H = Heap(); box = np.array([(x, y, z) for x in (-.5, .5) for y in (-.5, .5) for z in (0, 1.0)]); f = np.array([(0, 1, 3), (0, 3, 2), (4, 6, 7), (4, 7, 5), (0, 4, 5), (0, 5, 1), (2, 3, 7), (2, 7, 6), (1, 5, 7), (1, 7, 3)]); H.add((box * [L, W, h])[None], f, np.array([0.135, 0.065, 0.045])); k = W / 2 + 0.35; l = L / 2 + 0.2; t = h + roof
    H.add(np.array([(-l, -k, h - 0.15), (l, -k, h - 0.15), (l, 0, t), (-l, 0, t), (-l, k, h - 0.15), (l, k, h - 0.15)])[None], np.array([(0, 1, 2), (0, 2, 3), (4, 3, 2), (4, 2, 5)]), np.array([0.085, 0.048, 0.036])); H.add(np.array([(-L / 2, -W / 2, h), (-L / 2, W / 2, h), (-L / 2, 0, t - 0.1), (L / 2, -W / 2, h), (L / 2, W / 2, h), (L / 2, 0, t - 0.1)])[None], np.array([(0, 2, 1), (3, 4, 5)]), np.array([0.135, 0.065, 0.045]))
    for x in np.arange(-L / 2 + 3, L / 2 - 2, 4.2):
        big = r.random() < 0.35; w, z0, z1 = (1.5, 0, 2.9) if big else (0.5, 1.2, 2.1)
        for s in (-1, 1): y = s * (W / 2 + 0.03); H.add(np.array([(x - w, y, z0), (x + w, y, z0), (x + w, y, z1), (x - w, y, z1)])[None], np.array([(0, 1, 2), (0, 2, 3)]), np.array([0.018, 0.017, 0.016]) if not big else np.array([0.045, 0.055, 0.050]))
    return H.out()
