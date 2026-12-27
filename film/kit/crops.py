"""Lumps of snow, poles: shapes made by numbers. Each gives points, triangles, and a colour for each point."""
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
from land import fbm
def lump(r, k):
    """a lump of hard snow, broken: flat faces, crumbled edges (-1..1)"""
    n = 13; u = np.linspace(-1, 1, n); V, F, m = [], [], 0
    for ax, sg in ((2, 1), (2, -1), (0, 1), (0, -1), (1, 1), (1, -1)): a, b = np.meshgrid(u, u, indexing='ij'); q = np.empty((n * n, 3)); q[:, ax] = sg; q[:, (ax + 1) % 3] = a.ravel(); q[:, (ax + 2) % 3] = b.ravel(); i = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)[None]).ravel(); f = np.concatenate([np.stack([i, i + n, i + n + 1], 1), np.stack([i, i + n + 1, i + 1], 1)]); V.append(q); F.append((f if sg > 0 else f[:, ::-1]) + m); m += n * n
    v = np.concatenate(V); w = unit(v); R = np.full(len(w), 9.0)
    for _ in range(11): d = unit(r.normal(0, 1, 3)); c = w @ d; R = np.minimum(R, np.where(c > 0.05, r.uniform(0.62, 0.95) / np.maximum(c, 0.05), 9))
    R = np.minimum(R, 1.15) + 0.10 * fbm(w[:, 0] + 7 * k + 0.6 * w[:, 2], w[:, 1] - 0.7 * w[:, 2], 0.45, 4, 0.6, 2) + 0.05 * fbm(w[:, 0] - 3 * k + 0.7 * w[:, 1], w[:, 2] + 0.6 * w[:, 1], 0.16, 2, 0.6, 5); return w * R[:, None], np.concatenate(F), np.ones((len(w), 3))
