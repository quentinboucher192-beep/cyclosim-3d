"""Plane trees grown here: branches that go to the light (space colonisation), bark from a photograph, leaves with five points."""
import numpy as np, math
from scipy.spatial import cKDTree
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def grow(seed, H=17.0, fork=4.4, R=6.6, points=900, step=0.42, lean=0.0):
    """-> P (nodes), parent, radius"""
    r = np.random.default_rng(seed); u = unit(r.normal(size=(points * 3, 3))) * (0.45 + 0.55 * r.random((points * 3, 1)) ** 0.5); c = np.array([lean, 0, fork + (H - fork) * 0.55]); A = c + u * [R, R * 0.92, (H - fork) * 0.50]; q = 0.5 + 0.5 * np.sin(A[:, 0] * 0.9 + seed) * np.sin(A[:, 1] * 0.8 + 2 * seed) * np.sin(A[:, 2] * 0.7 + seed); A = A[(q + 0.55 > r.random(len(A))) & (A[:, 2] > fork + 0.6)][:points]
    n0 = int(fork / step) + 1; z = np.arange(n0) * step; P = [np.array([0.10 * math.sin(k * 0.35 + seed) * (k / n0) + lean * 0.12 * (k / n0) ** 2, 0.10 * math.sin(k * 0.28 + 2 * seed) * (k / n0), h]) for k, h in enumerate(z)]; par = [-1] + list(range(n0 - 1))
    for k in range(5):      # the main limbs, cut long ago at the same height
        a = 2 * math.pi * (k + r.uniform(-0.25, 0.25)) / 5; d = unit(np.array([math.cos(a) * 0.62, math.sin(a) * 0.62, 1.0])); j = n0 - 1 - (k % 2)
        for i in range(5): P.append(P[j] + d * step); par.append(j); j = len(P) - 1; d = unit(d + [0, 0, 0.05])
    P = np.array(P); par = np.array(par); live = np.ones(len(A), bool); D = np.zeros_like(P)
    for it in range(60):
        t = cKDTree(P); d, i = t.query(A[live]); ok = d < 5.0
        if not ok.any(): break
        v = unit(A[live][ok] - P[i[ok]]); S = np.zeros_like(P); np.add.at(S, i[ok], v); w = np.nonzero(np.linalg.norm(S, axis=1) > 0.05)[0]; back = np.where(par[w] >= 0, 1, 0)[:, None] * unit(P[w] - P[np.maximum(par[w], 0)]); dr = unit(unit(S[w]) + 0.55 * back + r.normal(0, 0.16, (len(w), 3)) + [0, 0, 0.06]); Q = P[w] + dr * step; far = cKDTree(P).query(Q)[0] > step * 0.45
        if not far.any(): break
        P = np.concatenate([P, Q[far]]); par = np.concatenate([par, w[far]]); live[np.nonzero(live)[0][cKDTree(P).query(A[live])[0] < 0.65]] = False
        if not live.any(): break
    n = len(P); a = np.full(n, 0.0); kids = np.bincount(par[par >= 0], minlength=n); a[kids == 0] = 0.0095 ** 2.35
    for i in range(n - 1, 0, -1): a[par[i]] += a[i] + 0.0022 ** 2.35      # (the children always come after their parent)
    rad = a ** (1 / 2.35); k = 0.30 / rad[0]; rad = rad * np.interp(rad, [0.0095, rad[0]], [1.0, k]); return P, par, rad, kids
def wood(P, par, rad, r):
    """tubes along the branches, with more sides where they are thick"""
    n = len(P); kids = [[] for _ in range(n)]
    for i in range(1, n): kids[par[i]].append(i)
    V, F, U, c = [], [], [], 0; todo = [(0, None)]
    while todo:
        i, base = todo.pop(); ch = [i] if base is None else [base, i]
        while kids[ch[-1]]: q = sorted(kids[ch[-1]], key=lambda j: -rad[j]); todo += [(j, ch[-1]) for j in q[1:]]; ch.append(q[0])
        p, w = P[ch], rad[ch].copy()
        if base is not None: w[0] = min(w[0], w[1] * 1.25)
        if len(ch) < 2: continue
        s = 14 if w[0] > 0.12 else 8 if w[0] > 0.04 else 4; T = unit(np.gradient(p, axis=0)); N = np.cross(T[0], [0.31, 0.9, 0.2]); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); a = np.linspace(0, 2 * math.pi, s + 1); tw = max(1, round(2 * math.pi * w[0] / 0.9)) if s > 4 else 1
        for k in range(len(p)):
            N = unit(N - T[k] * (N @ T[k])); B = np.cross(T[k], N); ww = w[k] * (1 + (0.10 * np.sin(3 * a + p[k, 2] * 1.3) + 0.05 * np.sin(5 * a - p[k, 2] * 2.1) if s == 14 else 0 * a)) * (1 + (0.75 * math.exp(-p[k, 2] / 0.22) if base is None else 0)); V.append(p[k] + (np.cos(a)[:, None] * N + np.sin(a)[:, None] * B) * ww[:, None]); U.append(np.stack([a / 6.2832 * tw, np.full(s + 1, L[k] / 1.8)], 1))
        i0, j0 = np.meshgrid(np.arange(len(p) - 1), np.arange(s), indexing='ij'); q = c + (i0 * (s + 1) + j0).ravel(); F.append(np.stack([q, q + 1, q + s + 2, q + s + 1], 1)); c += len(p) * (s + 1)
    return np.concatenate(V), np.concatenate(F), np.concatenate(U)
def outline():
    """half of a leaf: angle from its tip, distance from the middle"""
    a = np.radians([0, 9, 20, 30, 42, 52, 64, 78, 92, 112, 140, 165, 180]); r = np.array([1.0, 0.72, 0.56, 0.66, 0.96, 0.66, 0.50, 0.58, 0.70, 0.46, 0.36, 0.40, 0.22]); return a, r
A_, R_ = outline(); _a = np.concatenate([A_, 2 * np.pi - A_[-2:0:-1]]); _r = np.concatenate([R_, R_[-2:0:-1]])
LEAF = np.concatenate([[[0, 0.0, 0]], np.stack([np.sin(_a) * _r * 0.62, np.cos(_a) * _r * 0.62, 0.10 * _r * np.abs(np.sin(_a)) ** 1.5 - 0.13 * _r ** 2], 1)]); LEAF_F = np.array([[0, 1 + i, 1 + (i + 1) % len(_a)] for i in range(len(_a))]); LEAF[:, 1] += 0.36
def foliage(P, par, rad, kids, r, per=9, size=0.165):
    """leaves on the thin twigs, hung a little below them, their faces to the light"""
    tw = np.nonzero(rad < 0.026)[0]; i = np.repeat(tw, per); n = len(i); d = unit(P[i] - P[np.maximum(par[i], 0)]); o = unit(r.normal(size=(n, 3))) * (0.10 + 0.42 * r.random((n, 1)) ** 0.7); p = P[i] + d * r.uniform(-0.2, 0.35, (n, 1)) + o * [1, 1, 0.75] - [0, 0, 0.05]
    c = P[tw].mean(0); g = unit(unit(p - c) * [1, 1, 0.4] * 0.8 + r.normal(0, 0.55, (n, 3)) - [0, 0, 0.45]); up = unit(np.array([0, 0, 1.0]) + 0.35 * unit(p - c) + r.normal(0, 0.42, (n, 3))); x = unit(np.cross(g, up)); z = np.cross(x, g); s = size * r.uniform(0.62, 1.25, n)
    V = p[:, None] + s[:, None, None] * (LEAF[None, :, 0:1] * x[:, None] + LEAF[None, :, 1:2] * g[:, None] + LEAF[None, :, 2:3] * z[:, None]); m = len(LEAF); F = (LEAF_F[None] + np.arange(n)[:, None, None] * m).reshape(-1, 3); tone = np.repeat(r.random(n), m); return V.reshape(-1, 3), F, tone
def needles(P, par, rad, kids, r, per=24, size=0.19):
    """tufts of thin needles at the ends of the twigs, gathered in cushions"""
    tw = np.nonzero((rad < 0.030) & (P[:, 2] > 0.42 * P[:, 2].max()))[0]; i = np.repeat(tw, per); n = len(i); d = unit(P[i] - P[np.maximum(par[i], 0)]); c = P[i] + d * r.uniform(-0.1, 0.30, (n, 1)) + unit(r.normal(size=(n, 3))) * [1, 1, 0.6] * r.uniform(0.04, 0.46, (n, 1)) + [0, 0, 0.06]; g = unit(d * 0.5 + r.normal(0, 0.4, (n, 3)) + [0, 0, 0.7]); q = 9; g2 = unit(np.repeat(g, q, 0) * 0.75 + r.normal(0, 0.62, (n * q, 3))); c2 = np.repeat(c, q, 0); sd = unit(np.cross(g2, r.normal(size=(n * q, 3)))) * 0.0105; L = size * r.uniform(0.7, 1.25, (n * q, 1)); V = np.stack([c2 - sd, c2 + sd, c2 + g2 * L], 1).reshape(-1, 3); return V, np.arange(n * q * 3).reshape(-1, 3), np.repeat(r.random(n), q * 3)
def bush(seed, n=1700):
    """a low cushion of rosemary, juniper or broom: small narrow leaves on a lumpy dome"""
    r = np.random.default_rng(500 + seed); u = unit(r.normal(size=(n, 3))); u[:, 2] = np.abs(u[:, 2]); a = np.arctan2(u[:, 1], u[:, 0]); k = 0.36 + 0.09 * np.sin(3 * a + seed) + 0.06 * np.sin(5 * a + 2 * seed + 4 * u[:, 2]); p = u * (k * r.uniform(0.55, 1.0, n) ** 0.5)[:, None] * [1, 1, 1.15]; g = unit(u * 0.8 + r.normal(0, 0.45, (n, 3)) + [0, 0, 0.55]); sd = unit(np.cross(g, r.normal(size=(n, 3)))) * 0.011; L = r.uniform(0.05, 0.13, (n, 1)); V = np.stack([p - sd * 0.5, p + g * L * 0.5 - sd, p + g * L, p + g * L * 0.5 + sd], 1).reshape(-1, 3); return V, np.arange(n * 4).reshape(-1, 4), np.repeat(r.random(n), 4)
def reed(seed, n=26):
    """a clump of reeds: bent blades and a few stalks with their plume"""
    r = np.random.default_rng(seed); V, F, T, c = [], [], [], 0
    for k in range(n):
        h = r.uniform(0.9, 2.1); a = r.uniform(0, 6.28); b = r.uniform(0.05, 0.55); p0 = r.normal(0, 0.16, 2); t = np.linspace(0, 1, 6); x = p0[0] + math.cos(a) * b * t ** 2.2 * h; y = p0[1] + math.sin(a) * b * t ** 2.2 * h; z = h * (t - 0.30 * b * t ** 3); w = 0.013 * np.sqrt(np.clip(1.02 - t, 0, 1)) * r.uniform(0.7, 1.3); sx, sy = -math.sin(a) * w, math.cos(a) * w
        if k % 6 == 0: w = np.interp(t, [0, 0.72, 0.80, 0.92, 1.0], [0.004, 0.004, 0.030, 0.022, 0.002]); sx, sy = -math.sin(a) * w, math.cos(a) * w; z = 1.15 * h * t
        V.append(np.concatenate([np.stack([x - sx, y - sy, z], 1), np.stack([x + sx, y + sy, z], 1)])); F.append(np.array([[c + i, c + i + 1, c + i + 7, c + i + 6] for i in range(5)])); T.append(np.full(12, r.random() if k % 6 else 1.6)); c += 12
    return np.concatenate(V), np.concatenate(F), np.concatenate(T)
if __name__ == '__main__':
    import time; t = time.time()
    for s in (1, 2, 3): r = np.random.default_rng(s); G = grow(s); v, f, u = wood(*G[:3], r); lv, lf, lt = foliage(*G, r); print(s, len(G[0]), 'nodes', G[2][0].round(2), len(f), 'faces', len(lf), 'leaf faces', len(lf) // len(LEAF_F), 'leaves', G[0].min(0).round(1), G[0].max(0).round(1), round(time.time() - t, 1), 's')
