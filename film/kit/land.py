"""The flat country round the lane: earth beside the stones, bank and ditch, ploughed fields. Heights are given along (s) and across (d) the lane."""
import numpy as np, stones
from stones import noise, fbm, ss, HALF, lane
from path import ROAD, road, place
BANK, FIELD = HALF + 0.95, HALF + 2.9      # where the grass bank begins; where the plough stops
FUR = 0.46      # from furrow to furrow
def height(s, d):
    """above the line of the lane"""
    a = np.abs(d); sd = np.sign(d); near = lane(s, d) - 0.026 * ss(HALF + 0.04, HALF - 0.02, a) + ss(HALF, HALF + 0.25, a) * (0.022 * fbm(s, d, 0.28, 3, 0.5, 2) + 0.012 * fbm(s, d, 0.09, 2, 0.5, 3)) + 0.008 * fbm(s, d, 0.12, 2, 0.5, 5)
    bank = 0.02 + 0.13 * np.exp(-((a - BANK - 0.45) / 0.36) ** 2) - 0.30 * np.exp(-((a - BANK - 1.35) / 0.42) ** 2) + 0.05 * fbm(s, d, 0.8, 4, 0.55, 3)
    e = np.maximum(a - FIELD, 0); w = d + 0.05 * fbm(s, d, 3.0, 2, 0.5, 6); left = d < 0
    clod = np.where(left, 0.060 * np.maximum(fbm(s, d, 0.30, 4, 0.6, 1), -0.3) + 0.055 * fbm(s, d, 0.9, 2, 0.5, 2), 0.030 * fbm(s, d, 0.22, 3, 0.6, 1)); f = np.where(left, 0.062 * np.sin(w * 2 * np.pi / FUR + 1.2 * fbm(s, d, 1.5, 2, 0.5, 3)), 0.050 * np.sin(w * 2 * np.pi / 0.38)); f = (f + clod) * ss(60, 25, a) * ss(0, 0.5, e)
    big = (0.16 * fbm(s, d, 26, 3, 0.5, 4) + 0.10 * fbm(s, d, 9, 2, 0.5, 5)) * ss(0, 5, e) + 1.6 * fbm(s, d, 420, 2, 0.5, 6) * ss(30, 200, e); field = -0.10 + f + big
    x = ss(BANK - 0.12, BANK + 0.12, a); y = ss(FIELD - 0.45, FIELD + 0.15, a); return (near * (1 - x) + bank * x) * (1 - y) + field * y
def sheet(s, d):
    """a mesh over s x d: points, faces, s and d of each"""
    S, D = np.meshgrid(s, d, indexing='ij'); S, D = S.ravel(), D.ravel(); p = place(S, D); p[:, 2] += height(S, D); a, b = len(s), len(d); i = (np.arange(a - 1)[:, None] * b + np.arange(b - 1)[None]).ravel(); return p, np.stack([i, i + 1, i + b + 1, i + b], 1), S, D
