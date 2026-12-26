"""Where the ten riders are at each instant: the road, the two lines, who takes his turn, the turning of the cranks, who looks where.
Units: metres, seconds; world: Z up. s along the road, d to the right of its centre. The story is written in pictures (24 a second)."""
import math, json, sys, os, numpy as np
FPS, N = 24, 336
R_WHEEL = 0.336; BASE = 0.985
CUTS = (0, 84, 144, 228)
SHOTS = [(0, 84), (84, 60), (144, 84), (228, 108)]
V0 = 38 / 3.6                  # 38 km/h
HALF = 2.75; DS = 0.05
def _build():
    s = np.arange(-1500, 1500, DS)
    k = np.clip(np.minimum((s - 235) / 60, (520 - s) / 60), 0, 1) / 700.0 - np.clip(np.minimum((s + 330) / 60, (-90 - s) / 60), 0, 1) / 520.0
    h = math.pi / 2 + np.cumsum(k) * DS; h -= np.interp(0, s, h) - math.pi / 2
    x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS; x -= np.interp(0, s, x); y -= np.interp(0, s, y)
    # the road runs along the back of a hill: behind, it goes down into a hollow and up again on the other side
    K = np.array([-1500, -1000, -760, -560, -400, -260, -140, -40, 60, 200, 340, 520, 760, 1100, 1500.]); Z = np.array([13, 9.5, 5.5, -3.5, -7.2, -4.4, -1.6, -0.25, 0.25, 0.1, -1.4, -4.2, -2.0, 6.0, 12])
    from scipy.interpolate import PchipInterpolator as P; z = P(K, Z)(s); n = int(18 / DS); w = np.exp(-0.5 * (np.arange(-3 * n, 3 * n + 1) / n) ** 2); z = np.convolve(np.pad(z, 3 * n, 'edge'), w / w.sum(), 'valid'); z -= np.interp(0, s, z)
    return dict(s=s, x=x, y=y, z=z, h=h, k=k, g=np.gradient(z, DS), bank=0 * s)
ROAD = _build()
def road(s, *names): return [np.interp(s, ROAD['s'], ROAD[n]) for n in names]
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def place(s, d):
    x, y, z, h, b = road(s, 'x', 'y', 'z', 'h', 'bank')
    return np.stack([x + np.sin(h) * d, y - np.cos(h) * d, z + b * d], -1)
def blur(a, sec, step): n = max(1, int(3 * sec / step)); w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sec) ** 2); return np.convolve(np.pad(a, n, 'edge'), w / w.sum(), 'valid')
U = np.arange(-2.0, 17.0, 1 / 960); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
# ---- the ten: line (L left, R right), place in it, then what makes each one another person
#   rpm; hands 1 hoods, 0 drops, 2 tops; torso (degrees); how much the shoulders work; size
RIDERS = {
    'H':  dict(line='R', at=0, rpm=90.0, hand=1, torso=35.0, work=0.8, size=1.00, model='film', ph=0.0),
    'R2': dict(line='R', at=1, rpm=84.0, hand=1, torso=38.0, work=1.2, size=0.985, model='acier', ph=1.1),
    'R3': dict(line='R', at=2, rpm=95.0, hand=0, torso=30.5, work=0.7, size=1.015, model='lame', ph=2.5),
    'R4': dict(line='R', at=3, rpm=81.0, hand=1, torso=37.0, work=1.4, size=0.975, model='sommet', ph=0.6),
    'R5': dict(line='R', at=4, rpm=92.5, hand=2, torso=43.0, work=0.9, size=1.01, model='titane', ph=1.9),
    'P':  dict(line='L', at=0, rpm=93.0, hand=1, torso=33.5, work=1.0, size=1.01, model='rafale', ph=2.0),
    'L2': dict(line='L', at=1, rpm=87.0, hand=1, torso=36.5, work=1.1, size=0.99, model='edelweiss', ph=0.3),
    'L3': dict(line='L', at=2, rpm=97.0, hand=1, torso=39.0, work=0.8, size=0.98, model='horizon', ph=2.9),
    'L4': dict(line='L', at=3, rpm=85.5, hand=0, torso=31.0, work=1.3, size=1.02, model='mistral', ph=1.5),
    'L5': dict(line='L', at=4, rpm=91.0, hand=1, torso=37.5, work=1.0, size=0.99, model='annees90', ph=0.9),
}
LANE = dict(L=-0.12, R=0.80); GAP = 2.24
STEP = 8.0      # a stroke of H every 8 pictures: 336 pictures are 42 strokes, the film closes on itself
def _rider(w):
    q = RIDERS[w]; i = list(RIDERS).index(w); a, b, c = 0.7 + 0.13 * i, 1.9 * i, 2.7 * i + 1; left = q['line'] == 'L'
    s0 = (0.30 if left else 0.0) - q['at'] * GAP + 0.10 * math.sin(3.1 * i)
    lane = LANE[q['line']] + 0.035 * np.sin(U * 0.8 * a + b) + 0.018 * np.sin(U * 1.9 + c); rel = 0.07 * np.sin(U * 0.55 * a + c)
    look = 0.05 * np.sin(U * 1.05 * a + b) + 0.03 * np.sin(U * 2.7 + c); nod = 0.03 + 0.03 * np.sin(U * 1.2 * a + c); torso = q['torso'] + 1.0 * np.sin(U * 0.7 * a + b); stand = 0 * U; amp = 0.024 + 0 * U; soft = 0 * U
    if w == 'P':      # he has done his turn at the front: a look over the left shoulder, he swings out and lets the others go by
        look = look + 0.95 * bump(148, 156, 166, 176) - 0.55 * bump(212, 224, 250, 268) - 0.35 * bump(288, 298, 312, 324); lane = lane - 1.12 * bump(162, 198, 316, 352); dv = -1.74 * bump(172, 206, 306, 340); rel = rel + np.cumsum(dv) / 960; soft = bump(170, 196, 300, 326); torso = torso + 3.5 * soft; nod = nod - 0.05 * soft
    elif left:       # the line moves up into the place he leaves
        rel = rel + 2.10 * smooth(196 + 7 * q['at'], 318 + 4 * q['at'], FR)
    if w == 'R4': stand = bump(6, 18, 70, 86); amp = amp + 0.105 * stand; torso = torso + 3 * stand
    if w == 'L3': look = look - 0.42 * bump(150, 164, 190, 204) - 0.38 * bump(244, 258, 286, 300)
    if w == 'R3': look = look + 0.40 * bump(156, 170, 196, 210) + 0.36 * bump(252, 264, 292, 304)
    if w == 'L2': nod = nod - 0.05 * bump(176, 192, 240, 262)
    v = V0 + np.gradient(rel, 1 / 960); cad = 2 * math.pi * np.cumsum(q['rpm'] / 60 * (v / V0) * (1 - 0.22 * soft)) / 960
    at = lambda f, y: np.interp(f / FPS, U, y); cad += q['ph'] * 2 - at(0, cad)
    if w == 'H': cad = math.pi * (FR - 4.0) / STEP + math.pi / 2
    s = s0 + V0 * U + rel - at(0, rel) * 0; v = v * (1 + (0.010 + 0.014 * stand) * np.sin(2 * cad - 0.5))
    p = place(s, lane); st = 1 / 960; dp = np.gradient(p, st, axis=0); hv = np.hypot(dp[:, 0], dp[:, 1]); dist = np.cumsum(np.linalg.norm(dp, axis=1)) * st; h = np.unwrap(np.arctan2(dp[:, 1], dp[:, 0])); yaw = blur(np.gradient(h, st), 0.12, st); kap = yaw / hv
    lean = blur(np.arctan(hv * yaw / 9.81), 0.08, st); sway = -amp * np.sin(cad + 0.12); steer = np.arctan(BASE * kap) + (0.005 + 0.022 * stand) * np.sin(cad + 0.9) + 0.004 * np.sin(U * 2.3 * a + b)
    hand = q['hand'] + 0 * U
    o = dict(s=s, off=lane, h=h, g=dp[:, 2] / hv, lean=lean, sway=sway, steer=steer, look=look, phi=cad, wheel=dist / (R_WHEEL * q['size']) + i, v=v, kap=kap, stand=stand, right=hand, left=hand, drop=(hand == 0) * 1.0, torso=torso, nod=nod, work=q['work'] + 0 * U)
    o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); return o
_R = {k: _rider(k) for k in RIDERS}
def ride(t, who='H'):
    r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def motion(ts, who):
    r = ride(ts, who); return [dict(t=float(t) + 3.3 * list(RIDERS).index(who), stay=0.70, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work')}) for i, t in enumerate(ts)]
def shut(f): return 0.13 if CUTS[1] <= f < CUTS[2] else 0.25     # half the time the shutter is open, in pictures (shorter for the close view of the chain)
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
def strokes(who='H'):
    ph = _R[who]['phi']; k = np.arange(math.ceil((np.interp(0, U, ph) - math.pi / 2) / math.pi - 1e-6), math.floor((np.interp(N / FPS, U, ph) - math.pi / 2) / math.pi - 1e-6) + 1); return [round(float(x), 1) for x in np.interp(k * math.pi + math.pi / 2, ph, FR)]
if __name__ == '__main__':
    D = sys.argv[1]; os.makedirs(D, exist_ok=True)
    for w in RIDERS: os.makedirs(f'{D}/{w}', exist_ok=True); json.dump(motion(instants(), w), open(f'{D}/{w}/motion.json', 'w'))
    print('strokes H', strokes())
    for f in range(0, N + 1, 24): print(f, *[f"{w}:{ride(np.array([f / 24]), w)['s'][0] - V0 * f / 24:.1f}/{ride(np.array([f / 24]), w)['off'][0]:.2f}" for w in RIDERS])
