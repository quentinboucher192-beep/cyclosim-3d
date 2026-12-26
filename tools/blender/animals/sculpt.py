# A body made of soft volumes that melt into each other (a distance everywhere in space), then
# one closed skin around all of them. y: up, x: forward, z: to the right. Metres.
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import zoom
from skimage.measure import marching_cubes


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


class Tube:
    """Stations along a line: place, half sizes up, down and sideways, how square (2: round).
    up: which way "up" is there (else as straight as the line allows)."""

    def __init__(self, st, up=None, fine=5, cap=1.0):
        st = np.array(st, float)
        n = len(st)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(st[:, :3], axis=0), axis=1))])
        q = np.concatenate([np.linspace(s[i], s[i + 1], fine, endpoint=False) for i in range(n - 1)] + [[s[-1]]])
        if n > 2:
            st = PchipInterpolator(s, st, axis=0)(q)
        else:
            st = np.stack([np.interp(q, s, st[:, k]) for k in range(st.shape[1])], 1)
        self.P, self.hu, self.hd, self.w = st[:, :3], st[:, 3], st[:, 4], st[:, 5]
        self.e = st[:, 6] if st.shape[1] > 6 else np.full(len(st), 2.0)
        d = unit(np.gradient(self.P, axis=0))
        u = np.tile(np.array(up if up is not None else [0, 1, 0], float), (len(d), 1))
        self.U = unit(u - d * (u * d).sum(1, keepdims=True))
        self.S = np.cross(d, self.U)
        self.cap = cap
        r = np.maximum(np.maximum(self.hu, self.hd), self.w)[:, None]
        self.box = (self.P - r).min(0), (self.P + r).max(0)

    def __call__(self, Q):
        best = np.full(len(Q), 1e9, np.float32)
        for i in range(len(self.P) - 1):
            a, b = self.P[i], self.P[i + 1]
            l2 = ((b - a) ** 2).sum()
            t = np.clip((Q - a) @ (b - a) / l2, 0, 1)
            c = a + t[:, None] * (b - a)
            v = Q - c
            m = lambda k: k[i] + t * (k[i + 1] - k[i])
            U = self.U[i] + t[:, None] * (self.U[i + 1] - self.U[i])
            S = self.S[i] + t[:, None] * (self.S[i + 1] - self.S[i])
            y, z = (v * U).sum(1), (v * S).sum(1)
            x = np.sqrt(np.maximum((v * v).sum(1) - y * y - z * z, 0))
            h, w, e = np.where(y > 0, m(self.hu), m(self.hd)), m(self.w), m(self.e)
            r = (np.abs(y / h) ** e + np.abs(z / w) ** e + (x / (self.cap * np.minimum(np.minimum(m(self.hu), m(self.hd)), w))) ** e) ** (1 / e)
            l = np.sqrt((v * v).sum(1))
            d = np.where(r > 0.3, l * (1 - 1 / np.maximum(r, 0.3)), -np.minimum(h, w) * (1 - r))
            best = np.minimum(best, d)
        return best


class Ball:
    def __init__(self, c, r, turn=None):
        self.c, self.r = np.array(c, float), np.array(r if np.ndim(r) else [r] * 3, float)
        self.M = np.eye(3) if turn is None else np.array(turn, float)
        self.box = self.c - self.r.max(), self.c + self.r.max()

    def __call__(self, Q):
        v = (Q - self.c) @ self.M.T
        k0 = np.linalg.norm(v / self.r, axis=1)
        k1 = np.linalg.norm(v / self.r ** 2, axis=1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def melt(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


class Body:
    """parts: (volume, how softly it melts in, +1 added or -1 cut out). Both sides at once: |z|."""

    def __init__(self, both=True):
        self.parts, self.both, self.after = [], both, []

    def add(self, v, k=0.05):
        self.parts.append((v, k, 1))
        return self

    def cut(self, v, k=0.02):
        self.parts.append((v, k, -1))
        return self

    def __call__(self, Q):
        Q = np.array(Q, np.float32)
        if self.both:
            Q[:, 2] = np.abs(Q[:, 2])
        d = np.full(len(Q), 1e3, np.float32)
        for v, k, sign in self.parts:
            lo, hi = v.box
            near = ((Q > lo - k - 0.12) & (Q < hi + k + 0.12)).all(1)
            far = d[~near]
            if sign > 0:
                # (outside its box: no nearer than that box)
                e = np.maximum(np.maximum(lo - Q[~near], Q[~near] - hi), 0)
                d[~near] = np.minimum(far, np.linalg.norm(e, axis=1) + 0.0)
            i = np.flatnonzero(near)
            if len(i):
                x = v(Q[i]).astype(np.float32)
                d[i] = melt(d[i], x, k) if sign > 0 else -melt(-d[i], x, k)
        for f in self.after:
            d = f(Q, d)
        return d

    def skin(self, lo, hi, step):
        lo, hi = np.array(lo, float), np.array(hi, float)
        c = step * 4
        n = np.ceil((hi - lo) / c).astype(int) + 1
        ax = [lo[k] + c * np.arange(n[k]) for k in range(3)]
        G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
        coarse = self(G).reshape(n)
        m = (n - 1) * 4 + 1
        D = zoom(coarse, m / n, order=1, grid_mode=False).astype(np.float32)
        D = D[:m[0], :m[1], :m[2]]
        i = np.argwhere(np.abs(D) < c * 1.9)
        for s in range(0, len(i), 1500000):
            j = i[s:s + 1500000]
            D[j[:, 0], j[:, 1], j[:, 2]] = self(lo + j * step)
        V, F, _, _ = marching_cubes(D, 0.0, spacing=(step,) * 3)
        return V + lo, F[:, ::-1]

    def normal(self, P, e=0.004):
        g = np.stack([self(P + np.eye(3)[k] * e) - self(P - np.eye(3)[k] * e) for k in range(3)], 1)
        return unit(g)

    def open(self, P, N, reach=0.35, steps=5):
        """How much of the sky it could see: 0 in a fold, 1 in the open."""
        o = np.zeros(len(P))
        w = 0
        for k in range(1, steps + 1):
            h = reach * (k / steps) ** 2 * 0.9 + 0.006
            o += np.clip(self(P + N * h) / h, 0, 1) / k
            w += 1 / k
        return o / w


class Moved:
    """A whole body as one volume, set down lower."""

    def __init__(self, body, down, lo, hi):
        self.body, self.o = body, np.array([0, down, 0], np.float32)
        self.box = np.array(lo, float) - self.o, np.array(hi, float) - self.o

    def __call__(self, Q):
        return self.body(Q + self.o)


def noise(P, size, seed=0):
    """Smooth noise, -1..1, with bumps about as wide as size."""
    P = np.asarray(P, float) / size
    i = np.floor(P).astype(np.int64)
    f = P - i
    f = f * f * f * (f * (f * 6 - 15) + 10)
    out = 0
    for c in range(8):
        o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1])
        j = i + o
        h = (j[:, 0] * 374761393 + j[:, 1] * 668265263 + j[:, 2] * 2147483647 + seed * 1274126177) & 0xffffffff
        h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
        h = ((h ^ (h >> 16)) * 2246822519) & 0xffffffff
        out = out + (h / 0xffffffff * 2 - 1) * np.prod(np.where(o, f, 1 - f), 1)
    return out


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
