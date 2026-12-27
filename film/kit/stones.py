"""The lane: where every stone lies and how high, the hollows and their water. s along the lane, d to the right of its middle."""
import numpy as np
HALF = 1.55; ROW = 0.158; S0, S1 = -60.0, 420.0      # half the width of the stones; from one row to the next; where the lane is made of single stones
_r = np.random.default_rng(21); LAT = _r.random((8, 256, 256))
def noise(x, y, o=0):
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - xi, y - yi; fx, fy = (q * q * q * (q * (q * 6 - 15) + 10) for q in (fx, fy)); L = LAT[o % 8]; g = lambda a, b: L[(yi + b) & 255, (xi + a) & 255]
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy
def fbm(x, y, size, octaves=5, gain=0.5, o=0):
    a, s, t, c, d = 1.0, 0.0, 0.0, 0.8, 0.6; x, y = x / size + 13.7 * o, y / size + 5.1 * o
    for i in range(octaves): s = s + a * (noise(x, y, o + i) * 2 - 1); t += a; a *= gain; x, y = (c * x - d * y) * 2.03 + 3.1, (d * x + c * y) * 2.03 + 1.7
    return s / t
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
# hollows with water: along, across, half length, half width, depth, how high the water stands in it (0 empty, 1 full)
POOLS = [(24.3, 0.42, 1.25, 0.55, 0.075, 0.62), (20.2, -0.85, 0.9, 0.38, 0.060, 0.5), (29.5, -0.9, 1.4, 0.42, 0.065, 0.55), (15.0, 1.0, 1.0, 0.35, 0.055, 0.5), (11.0, -0.6, 0.8, 0.45, 0.06, 0.5), (34.0, 1.25, 1.1, 0.30, 0.06, 0.55), (43.0, -1.0, 1.2, 0.35, 0.06, 0.5), (50.5, 0.95, 0.8, 0.35, 0.055, 0.5),
         (74.6, 1.98, 1.9, 0.30, 0.085, 0.75), (66.5, 1.95, 1.1, 0.24, 0.07, 0.6), (70.0, -0.9, 1.3, 0.40, 0.065, 0.5), (81.0, 2.0, 1.3, 0.26, 0.075, 0.65), (84.0, -0.7, 1.0, 0.45, 0.06, 0.5), (90.0, 1.95, 1.2, 0.25, 0.07, 0.6), (97.0, -1.0, 1.5, 0.35, 0.065, 0.55), (112.2, 0.72, 1.35, 0.50, 0.080, 0.66), (105.0, 1.0, 0.8, 0.30, 0.055, 0.5), (118.0, -0.95, 1.2, 0.38, 0.06, 0.5), (124.5, 1.1, 1.0, 0.33, 0.06, 0.5), (131.0, 0.2, 0.9, 0.5, 0.06, 0.45)]
for _s in np.arange(-52, 400, 7.0):
    if _s < 6 or _s > 134: POOLS.append((_s + _r.uniform(-2.5, 2.5), _r.choice([-1, 1]) * _r.uniform(0.6, 2.0), _r.uniform(0.7, 1.9), _r.uniform(0.25, 0.45), _r.uniform(0.055, 0.08), _r.uniform(0.45, 0.65)))
def bed(s, d):
    """the lane without its hollows: a back, slow waves, the strip of earth beside the stones a little lower"""
    a = np.abs(d); return 0.075 * (1 - np.minimum(a / HALF, 1.0) ** 2) - 0.055 * ss(HALF - 0.02, HALF + 0.35, a) + 0.016 * fbm(s, d, 2.3, 3, 0.5, 1) + 0.010 * fbm(s, d, 0.75, 2, 0.5, 4)
_a = np.arange(48) * np.pi / 24
RIM = [float(bed(a + np.cos(_a) * ls * 1.4, b + np.sin(_a) * ld * 1.4).min()) for a, b, ls, ld, k, _ in POOLS]
def lane(s, d):
    """with its hollows: each is a basin under the lowest place of its rim, so that water can stand in it"""
    h = bed(s, d)
    for (a, b, ls, ld, k, _), m in zip(POOLS, RIM): q = ((s - a) / ls) ** 2 + ((d - b) / ld) ** 2; near = q < 5; w = np.where(near, np.exp(-(np.minimum(q, 9) / 1.45) ** 2.2), 0); h = np.where(near, h * (1 - w) + (m - k * (0.72 + 0.28 * np.exp(-q))) * w, h)
    return h
def water():
    """each hollow, and the highest that its water may stand"""
    return [(a, b, ls, ld, m) for (a, b, ls, ld, k, f), m in zip(POOLS, RIM)]
# the stones: rows across the lane, stones of unequal width in each
_n = int((S1 - S0) / ROW); ST = []
_g = np.random.default_rng(5)
for _i in range(_n):
    x = -HALF - _g.uniform(0, 0.10); line = S0 + _i * ROW
    while x < HALF - 0.05: w = _g.uniform(0.155, 0.245); ST.append((line, x + w / 2, w)); x += w + 0.012
ST = np.array(ST); _m = len(ST); STONE = dict(s=ST[:, 0] + _g.normal(0, 0.005, _m) + 0.02 * fbm(ST[:, 0], ST[:, 1], 1.1, 2, 0.5, 6), d=ST[:, 1] + _g.normal(0, 0.004, _m), w=ST[:, 2], l=ROW - 0.014 + _g.normal(0, 0.006, _m), turn=_g.normal(0, 0.045, _m), up=_g.normal(0, 0.0075, _m) - np.where(_g.random(_m) < 0.07, _g.uniform(0.008, 0.030, _m), 0), tx=_g.normal(0, 0.035, _m), ty=_g.normal(0, 0.035, _m), pick=_g.integers(0, 12, _m))
STONE['z'] = lane(STONE['s'], STONE['d']) + STONE['up']
_row = np.round((ST[:, 0] - S0) / ROW).astype(int); _start = np.searchsorted(_row, np.arange(_n + 1))
def tops(s, d):
    """height of what a wheel meets at (s, d): the round back of the stone that lies there, the joint between two"""
    o = np.full(len(s), -9.0); i0 = np.round((s - S0) / ROW).astype(int)
    for k in (-1, 0, 1):
        i = np.clip(i0 + k, 0, _n - 1); a, b = _start[i], _start[i + 1]
        for j in range(int((b - a).max())):
            q = np.minimum(a + j, _m - 1); ok = a + j < b; u, v = (s - STONE['s'][q]) / (STONE['l'][q] / 2), (d - STONE['d'][q]) / (STONE['w'][q] / 2); r = np.abs(u) ** 3.5 + np.abs(v) ** 3.5; z = STONE['z'][q] - 0.014 * r + STONE['ty'][q] * (s - STONE['s'][q]); o = np.maximum(o, np.where(ok & (np.abs(u) < 1.02) & (np.abs(v) < 1.02), z, -9))
    return np.where(np.abs(d) < HALF + 0.04, np.maximum(o, lane(s, d) - 0.032), lane(s, d) + 0.010 * fbm(s, d, 0.28, 3, 0.5, 2))
def rolled(s, d, R=0.336):
    """height of a wheel that rolls over them (s evenly spaced): the stones it touches carry it"""
    st = s[1] - s[0]; h = tops(s, d); n = int(0.085 / st); o = np.full(len(s), -9.0)
    for k in range(-n, n + 1): o = np.maximum(o, np.roll(h, -k) - (k * st) ** 2 / (2 * R))
    return o
