"""Where the two riders are at each instant: the road, their speeds, the turning of the cranks, the leaning and the steering, who looks where.
Units: metres, seconds; world: Z up.  A = the one who attacks (our rider), R = the rival."""
import math, json, sys, numpy as np
FPS, N = 24, 284
R_WHEEL = 0.336; BASE = 0.985
CUTS = (0, 68, 124, 208)
SHOTS = [(0, 68), (68, 56), (124, 84), (208, 76)]
# ---- the road (centre line): a straight steep ramp along +Y, then one soft bend to the left
HALF = 2.9; DS = 0.05; SLOPE = 0.105
BEND = 128.0; RC = 62.0; TURN = math.radians(44)
def _build():
    s = np.arange(-420, 520, DS); e = 24.0; L = RC * TURN - e
    k = np.clip(np.minimum((s - BEND) / e, (BEND + L + 2 * e - s) / e), 0, 1) / RC + np.clip(np.minimum((-55 - s) / 30, (s + 175) / 30), 0, 1) / -150.0
    h = math.pi / 2 + np.cumsum(k) * DS; h -= np.interp(0, s, h) - math.pi / 2
    x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS; x -= np.interp(0, s, x); y -= np.interp(0, s, y)
    g = SLOPE + 0.006 * np.sin(s / 17.0) - 0.075 * np.clip((s - 150) / 70, 0, 1); z = np.cumsum(g) * DS; z -= np.interp(0, s, z)
    bank = 0.03 * np.clip(np.minimum((s - BEND) / 20, (BEND + L + 2 * e - s) / 20), 0, 1)
    return dict(s=s, x=x, y=y, z=z, h=h, k=k, g=g, bank=bank)
ROAD = _build()
def road(s, *names): return [np.interp(s, ROAD['s'], ROAD[n]) for n in names]
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def place(s, d):
    x, y, z, h, b = road(s, 'x', 'y', 'z', 'h', 'bank')
    return np.stack([x + np.sin(h) * d, y - np.cos(h) * d, z + b * d], -1)      # (d: to the right of the centre line)
def blur(a, sec, step): n = max(1, int(3 * sec / step)); w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sec) ** 2); return np.convolve(np.pad(a, n, 'edge'), w / w.sum(), 'valid')
# ---- the race. Everything is written in pictures (24 a second)
JUMP = 126              # the stroke of the attack
U = np.arange(-2.0, 14.0, 1 / 960); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
def _wave(phi, a): return 1 + a * np.sin(2 * phi - 0.5)
def _rider(who):
    if who == 'A':
        v = 5.28 + 0.50 * S(74, 96) + 2.90 * S(121, 167) - 0.10 * S(225, 280); dev = 4.05 + 1.05 * S(70, 80); s0 = -1.93
        lane = 1.13 - 0.86 * S(66, 114) + 0.25 * S(185, 290); stand = S(71, 87); look = 1.22 * bump(7, 19, 31, 43) - 0.05 * bump(196, 206, 240, 260)
        right, left = 1 - S(38, 55), 1 - S(51, 68); drop = S(42, 66); amp = 0.012 + stand * (0.105 + 0.085 * S(119, 133) - 0.02 * S(200, 250)); torso = 38.5 - 7.5 * drop + stand * (1.5 - 2.5 * S(118, 130)); nod = 0.02 - 0.10 * drop * (1 - stand) + 0.05 * bump(119, 129, 160, 185); work = 0.55 + 0.35 * drop
    else:
        v = 5.28 + 0.62 * S(160, 190) - 0.35 * S(238, 266); dev = 4.50 + 0.45 * S(158, 168); s0 = 0.0
        lane = 1.25 + 0.03 * np.sin(U * 1.3 + 1); stand = bump(157, 174, 243, 262); look = 0.85 * bump(140, 150, 160, 171)
        right = left = np.ones_like(U); drop = 0 * U; amp = 0.020 + 0.135 * stand; torso = 38.5 + 4.0 * stand - 3 * S(250, 275); nod = 0.07 + 0.05 * np.sin(U * 1.9) + 0.13 * S(205, 260) - 0.08 * bump(140, 150, 165, 180); work = 1.5 + 0 * U
    st = U[1] - U[0]; cad = np.cumsum(v / dev * 2 * math.pi) * st; at = lambda f, a: np.interp(f / FPS, U, a)
    cad += (math.pi / 2 - at(JUMP, cad)) if who == 'A' else (2.35 - at(0, cad))
    v = v * _wave(cad, 0.012 + 0.012 * stand); q = np.cumsum(v) * st; q -= at(0, q); g = np.interp(s0 + q, ROAD['s'], ROAD['g']); s = s0 + np.cumsum(v / np.sqrt(1 + g * g)) * st; s -= at(0, s) - s0
    p = place(s, lane); dp = np.gradient(p, st, axis=0); hv = np.hypot(dp[:, 0], dp[:, 1]); d = np.cumsum(np.linalg.norm(dp, axis=1)) * st; h = np.unwrap(np.arctan2(dp[:, 1], dp[:, 0])); yaw = blur(np.gradient(h, st), 0.10, st); kap = yaw / hv
    lean = blur(np.arctan(hv * yaw / 9.81), 0.06, st); sway = -amp * np.sin(cad + 0.12); steer = np.arctan(BASE * kap) + (0.008 + 0.026 * stand) * np.sin(cad + 0.9)
    o = dict(s=s, off=lane, h=h, g=dp[:, 2] / hv, lean=lean, sway=sway, steer=steer, look=look, phi=cad, wheel=d / R_WHEEL, v=v, kap=kap, stand=stand, right=right, left=left, drop=drop, torso=torso + 1.0 * np.sin(U * 0.7), nod=nod, work=work)
    o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); return o
_R = {k: _rider(k) for k in 'AR'}
def ride(t, who='A'):
    r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def motion(ts, who):
    r = ride(ts, who); return [dict(t=float(t), stay=0.70, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work')}) for i, t in enumerate(ts)]
def shut(f): return 0.16 if 68 <= f < 124 else 0.25     # half the time the shutter is open, in pictures (shorter for the close view of the pedals)
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
def strokes(who='A'):
    """the pictures where a foot pushes hardest (the crank forward), with the foot"""
    ph = _R[who]['phi']; f = np.interp(np.arange(math.ceil((np.interp(0, U, ph) - math.pi / 2) / math.pi), math.floor((np.interp(N / FPS, U, ph) - math.pi / 2) / math.pi) + 1) * math.pi + math.pi / 2, ph, FR); return [round(float(x), 1) for x in f]
if __name__ == '__main__':
    import os; D = sys.argv[1]
    for who, d in (('A', 'data'), ('R', 'data2')): json.dump(motion(instants(), who), open(os.path.join(D, d, 'motion.json'), 'w'))
    a, b = (ride(np.arange(N) / FPS, w) for w in 'AR'); print('strokes A', strokes()); print('strokes R', strokes('R'))
    for i in range(0, N, 12): print(i, 's', a['s'][i].round(2), b['s'][i].round(2), 'gap', (a['s'][i] - b['s'][i]).round(2), 'side', (b['off'][i] - a['off'][i]).round(2), 'km/h', (a['v'][i] * 3.6).round(1), (b['v'][i] * 3.6).round(1), 'lean', np.degrees(a['lean'][i]).round(1), 'steer', np.degrees(a['steer'][i]).round(1))
