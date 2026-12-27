"""Where the two riders are at each instant: the lane, their speeds, the wheels that jump from stone to stone, who goes through the gutter, who looks where.
A = the one who leads, R = the one who comes past through the earth beside the stones.  Units: metres, seconds; Z up; s along the lane, d to the right of its middle."""
import math, json, sys, os, numpy as np
from scipy.ndimage import gaussian_filter1d as soft
import stones; from stones import HALF
FPS, N = 24, 324
R_WHEEL = 0.336; BASE = 0.985
CUTS = (0, 81, 144, 234)
SHOTS = [(0, 81), (81, 63), (144, 90), (234, 90)]
V0 = 34 / 3.6                  # 34 km/h
DS = 0.05
def _build():
    s = np.arange(-1500, 1500, DS); k = np.clip(np.minimum((s - 175) / 40, (330 - s) / 40), 0, 1) / 260.0 - np.clip(np.minimum((s + 260) / 40, (-90 - s) / 40), 0, 1) / 300.0
    h = math.pi / 2 + np.cumsum(k) * DS; h -= np.interp(0, s, h) - math.pi / 2; x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS; x -= np.interp(0, s, x); y -= np.interp(0, s, y)
    z = 0.35 * np.sin(s / 55.0) + 1.1 * np.sin(s / 210.0 + 0.6); z -= np.interp(0, s, z); return dict(s=s, x=x, y=y, z=z, h=h, k=k, g=np.gradient(z, DS), bank=0 * s)
ROAD = _build()
def road(s, *names): return [np.interp(s, ROAD['s'], ROAD[n]) for n in names]
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def place(s, d):
    x, y, z, h = road(s, 'x', 'y', 'z', 'h'); return np.stack([x + np.sin(h) * d, y - np.cos(h) * d, z + 0 * d], -1)
def blur(a, sec, step): return soft(a, sec / step, mode='nearest')
U = np.arange(-2.0, 16.0, 1 / 960); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
STEP = 9.0      # a stroke of A every 9 pictures (80 turns a minute, a big gear): 324 pictures are 36 strokes
RIDERS = {'A': dict(model='pave', size=1.0), 'R': dict(model='boue', size=1.0)}
def _rider(w):
    if w == 'A':
        s0 = 0.0; lane = 0.16 + 0.10 * np.sin(U * 0.9) + 0.05 * np.sin(U * 2.3 + 1) - 0.24 * S(150, 200) - 0.10 * S(236, 290); rel = -0.35 * S(262, 330) + 0.10 * np.sin(U * 0.7); look = 0.04 * np.sin(U * 1.3) - 0.75 * bump(214, 223, 238, 248) - 0.40 * bump(268, 276, 286, 296); nod = 0.06 + 0.03 * np.sin(U * 1.7) + 0.10 * S(280, 330)
        torso = 34 + 1.2 * np.sin(U * 0.8) - 2.0 * bump(60, 110, 260, 300); stand = 0 * U; hand = 1.0 + 0 * U; work = 2.1; cad = math.pi * (FR - 4.0) / STEP + math.pi / 2
    else:
        s0 = -2.35; lane = -0.18 + 0.08 * np.sin(U * 1.0 + 2) + 0.05 * np.sin(U * 2.6) + 2.13 * S(136, 190) - 1.30 * S(243, 294); rel = 2.35 * smooth(160, 262, FR) + 0.10 * smooth(236, 334, FR) + 0.08 * np.sin(U * 0.8 + 1); look = 0.04 * np.sin(U * 1.1 + 2) + 0.55 * bump(150, 156, 162, 170) + 0.62 * bump(240, 248, 258, 268); nod = 0.03 + 0.03 * np.sin(U * 1.5 + 1) - 0.05 * bump(160, 176, 250, 270)
        stand = bump(176, 190, 226, 244) * 0.9; hand = 0 * U + bump(-9e3, -8e3, 100, 112); torso = 34 - 2.5 * S(100, 120) + 3 * stand; work = 1.9; cad = None
    v = V0 + np.gradient(rel, 1 / 960); s = s0 + V0 * U + rel; st = 1 / 960
    if cad is None: cad = 2 * math.pi * np.cumsum(86 / 60 * v / V0) * st; cad += 1.0 - np.interp(0, U, cad)
    # the wheels over the stones: each at its own height
    q = np.arange(s[0] - 3, s[-1] + 3, 0.004); D = np.interp(q, s, lane); zw = soft(stones.rolled(q, D), 1.2); zf, zr = np.interp(s + 0.495, q, zw), np.interp(s - 0.490, q, zw); zb = (zf + zr) / 2; pitch = (zf - zr) / BASE
    zb, pitch = soft(zb, 4.0), soft(pitch, 4.0); calm = soft(zb, 0.10 / st); heave = np.clip((calm - zb) * 0.80, -0.016, 0.016); jolt = soft(np.random.default_rng(3 if w == 'A' else 4).standard_normal(len(U)), 0.016 / st); jolt /= jolt.std(); rough = soft(np.abs(np.gradient(zb, st)), 0.10 / st); jolt = jolt * np.clip(rough / 0.20, 0.3, 1.6)
    p = place(s, lane); dp = np.gradient(p, st, axis=0); hv = np.hypot(dp[:, 0], dp[:, 1]); dist = np.cumsum(np.linalg.norm(dp, axis=1)) * st; h = np.unwrap(np.arctan2(dp[:, 1], dp[:, 0])); yaw = blur(np.gradient(h, st), 0.12, st); kap = yaw / hv; p[:, 2] += zb
    lean = blur(np.arctan(hv * yaw / 9.81), 0.08, st) + 0.004 * jolt; amp = 0.020 + 0.10 * stand; sway = -amp * np.sin(cad + 0.12); steer = np.arctan(BASE * kap) + (0.006 + 0.02 * stand) * np.sin(cad + 0.9) + 0.0075 * jolt
    o = dict(s=s, off=lane, h=h, g=dp[:, 2] / hv + pitch, lean=lean, sway=sway, steer=steer, look=look + 0.006 * soft(jolt, 12), phi=cad, wheel=dist / R_WHEEL, v=v, stand=stand, right=hand, left=hand, drop=np.clip(1 - hand, 0, 1), torso=torso, nod=nod + 0.010 * soft(jolt, 14), work=work + 0 * U, heave=heave, zb=zb)
    o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); return o
_R = {k: _rider(k) for k in RIDERS}
def ride(t, who='A'): r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def motion(ts, who): r = ride(ts, who); return [dict(t=float(t) + 3.3 * (who == 'R'), stay=0.70, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work', 'heave')}) for i, t in enumerate(ts)]
def shut(f): return 0.12 if f < CUTS[1] else 0.10 if f < CUTS[2] else 0.20     # half the time the shutter is open, in pictures (short: the jolts and the drops stay sharp)
SHUT = 0.2
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
def strokes(who='A'):
    ph = _R[who]['phi']; k = np.arange(math.ceil((np.interp(0, U, ph) - math.pi / 2) / math.pi - 1e-6), math.floor((np.interp(N / FPS, U, ph) - math.pi / 2) / math.pi - 1e-6) + 1); return [round(float(x), 1) for x in np.interp(k * math.pi + math.pi / 2, ph, FR)]
def passes():
    """when each wheel goes through water: (rider, wheel, pool, first picture, last)"""
    o = []
    for w in RIDERS:
        r = _R[w]; k = (FR >= -20) & (FR <= N)
        for n, off in (('front', 0.495), ('rear', -0.490)):
            for i, (a, b, ls, ld, _, f) in enumerate(stones.POOLS): q = ((r['s'] + off - a) / ls) ** 2 + ((r['off'] - b) / ld) ** 2 < 0.75; q &= k; o += [(w, n, i, float(FR[q][0]), float(FR[q][-1]))] if q.any() else []
    return sorted(o, key=lambda x: x[3])
if __name__ == '__main__':
    D = sys.argv[1]
    for w in RIDERS: os.makedirs(f'{D}/{w}', exist_ok=True); json.dump(motion(instants(), w), open(f'{D}/{w}/motion.json', 'w')); r = _R[w]; print(w, 'jolts (mm)', (r['zb'].std() * 1000).round(1), 'heave', np.abs(r['heave']).max().round(4))
    print('strokes A', strokes()); print('strokes R', strokes('R')); [print(*p) for p in passes()]
    for f in range(0, N + 1, 18): print(f, *[f"{w}: s {ride(np.array([f / 24]), w)['s'][0]:.1f} d {ride(np.array([f / 24]), w)['off'][0]:.2f}" for w in RIDERS])
