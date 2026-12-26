# strokes.py
# The bare twigs of winter in every size of a picture. A twig is thinner than a
# texel from some metres on: its mean is a pale film, and the grain that the
# trees are drawn with (trees3d.js) makes loose dots of it. So each size is
# drawn again: as much is covered there as the mean says, but gathered along the
# twigs, in lines a texel wide that hold together: fewer of them, whole ones.
import numpy as np
from scipy.ndimage import gaussian_filter, convolve
from atlas import spread

WAYS, LONG = 12, 9


def _lines():
    out = []
    for k in range(WAYS):
        a = np.pi * k / WAYS
        f = np.zeros((LONG + 2, LONG + 2), np.float32)
        m = (LONG + 1) / 2
        for t in np.linspace(-LONG / 2, LONG / 2, 41):
            x, y = m + t * np.cos(a), m + t * np.sin(a)
            i, j, u, v = int(y), int(x), y - int(y), x - int(x)
            w = np.exp(-(t / (LONG * 0.36)) ** 2)
            for q, r, g in ((0, 0, (1 - u) * (1 - v)), (0, 1, (1 - u) * v), (1, 0, u * (1 - v)), (1, 1, u * v)):
                if i + q < LONG + 2 and j + r < LONG + 2:
                    f[i + q, j + r] += w * g
        out.append(f / f.sum())
    return out


LINES = _lines()


def gathered(a, hard=1.0, much=1.0):
    """a: coverage. The same amount of it all around, in lines. hard: 0 (as it
    is) to 1 (whole texels, or none); much: how much of it is kept."""
    a = a.astype(np.float32)
    if a.max() <= 0:
        return a
    best = np.max([convolve(a, f, mode='constant') for f in LINES], 0)
    # (a line against what is around it, and where in its width it passes)
    s = best - 0.75 * gaussian_filter(a, 1.6, mode='constant') + 0.22 * a
    want = gaussian_filter(a * much, 5, mode='constant')
    wide = 0.05 + 0.10 * np.sqrt(np.maximum(want, 0))
    t = np.full_like(a, 0.08)
    for i in range(60):
        o = np.clip((s - t) / wide + 0.5, 0, 1) * (a > 0.012)
        t += 0.5 * (gaussian_filter(o, 5, mode='constant') - want) * (0.35 + wide)
    # (what is whole already stays: the trunk, the branches)
    o = np.maximum(o, np.clip((a - 0.72) / 0.2, 0, 1) * a)
    return a * (1 - hard) + o * hard


def half(c, a):
    h, w = a.shape
    f = lambda x: x.reshape(h // 2, 2, w // 2, 2, *x.shape[2:]).mean((1, 3))
    b = f(a)
    return f(c * a[..., None]) / np.maximum(b, 1e-4)[..., None], b


HARD = [1, 1, 1, 0.85, 0.6]


def sheet(c, a, n, zones=None):
    """All of them in one picture: the first, and under it the n next ones side by side."""
    S = a.shape[0]
    C, A = np.zeros((S + S // 2, S, 3), np.float32), np.zeros((S + S // 2, S), np.float32)
    x = 0
    for l in range(n + 1):
        w = S >> l
        C1, A1 = (C[:S], A[:S]) if l == 0 else (C[S:S + w, x:x + w], A[S:S + w, x:x + w])
        g = np.zeros((w, w), np.float32)
        # (each tree, each card by itself)
        for (p, q, r, s) in zones or [(0, 0, S, S)]:
            p, q, r, s = p >> l, q >> l, -(-r >> l), -(-s >> l)
            g[q:s, p:r] = np.maximum(g[q:s, p:r], gathered(a[q:s, p:r], HARD[l]))
        A1[:] = g
        C1[:] = spread(c.astype(np.float32), np.where(g > 0.02, np.maximum(a, 0.03), a))
        x += w if l else 0
        if l < n:
            c, a = half(c, a)
    return C, A
