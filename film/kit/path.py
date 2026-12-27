"""« sprint »: a long flat road between fields of ripe wheat, then the first houses of a village; who is where at each instant. Metres, seconds; Z up.
A = our rider, R = the other one. s along the road (the line is at s = 0, the road goes along +Y), d to the right of its middle."""
import math, json, sys, numpy as np
FPS, N = 24, 336
R_WHEEL = 0.336; BASE = 0.985; NOSE = 0.93      # (NOSE: from the place of a rider to the front of the front tyre)
CUTS = (0, 80, 148, 214)
SHOTS = [(c, n - c) for c, n in zip(CUTS, CUTS[1:] + (N,))]
HALF = 3.0; DS = 0.1; END = 176.0      # (END: the road bends to the right in front of the church)
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def blur(a, sec, step): n = max(1, int(3 * sec / step)); w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sec) ** 2); return np.convolve(np.pad(a, n, 'edge'), w / w.sum(), 'valid')
def _build():
    s = np.arange(-1500, 420, DS); k = -np.clip(np.minimum((s - END) / 10, (END + 52 - s) / 10), 0, 1) / 27.0; h = math.pi / 2 + np.cumsum(k) * DS
    x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS; x -= np.interp(0, s, x); y -= np.interp(0, s, y)
    z = 0.55 * np.sin((s + 40) / 95.0) * smooth(-30, -160, s) + 0.012 * np.maximum(s, 0) * smooth(0, 60, s); z -= np.interp(0, s, z)
    return dict(s=s, x=x, y=y, z=z, h=h, k=k, g=np.gradient(z, DS), bank=0 * s)
ROAD = _build()
def road(s, *names): return [np.interp(s, ROAD['s'], ROAD[n]) for n in names]
def place(s, d):
    x, y, z, h, b = road(s, 'x', 'y', 'z', 'h', 'bank'); return np.stack([x + np.sin(h) * d, y - np.cos(h) * d, z + b * d], -1)
# ---- the race, in pictures
LINE = 268              # the front wheels reach the line
THROW = (259, 266, 271, 284)       # our rider pushes the bike forward, arms and legs straight; comes back
HOODS = (284, 296)      # the hands go up from the drops
FIST = (299, 311)       # the right arm goes up
WIN = 0.24              # by how much
STEP = 1 / 960; U = np.arange(-2.0, 17.0, STEP); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
at = lambda f, a: float(np.interp(f / FPS, U, a)); SPEED = 17.3
SRC = (-420.0, -300.0, -136.0, None)      # where R is at the start of each shot (the last: from the line)
def _rider(who):
    a = who == 'A'; k = 0.0 if a else 1.3      # (the other one throws the bike a little later)
    v = SPEED + 0.25 * np.sin(U * 1.3) - 3.2 * S(LINE + 4, N + 6) - 0.7 * S(LINE, LINE + 24); thr = bump(THROW[0] + k, THROW[1] + k, THROW[2] + 1.5 * k, THROW[3] + k) * (1.0 if a else 0.86)
    rate = 1.95 if a else 1.86; cad = rate * (1 - S(250, 259)) + (0.98 if a else 0.90) * S(293, 306); ph = np.cumsum(cad * 2 * math.pi) * STEP; ph += (math.pi / 2 if a else 3 * math.pi / 2) - at(262, ph)      # (cranks level for the throw, right foot in front for one, left for the other)
    st = (S(259, 266) * 0 + 1) * (1 - S(272, 288)); amp = (0.165 if a else 0.185) * (1 - S(248, 259)) + (0.022 if a else 0.030) * S(290, 305); beat = 1 + 0.10 * np.sin(U * 2.3 + (0 if a else 2))
    lane = (-0.485 + 0.035 * np.sin(U * 1.7) - 0.30 * S(276, 330)) if a else (0.495 + 0.04 * np.sin(U * 1.5 + 2) + 0.35 * S(276, 330))
    look = (0.03 * np.sin(U * 2.1) - 0.42 * bump(222, 228, 236, 243) - 0.70 * bump(281, 289, 298, 308)) if a else (0.03 * np.sin(U * 1.9 + 1) + 0.50 * bump(238, 244, 250, 256) + 0.62 * bump(287, 296, 330, 345))      # (each one looks at the other)
    drops = S(*HOODS) if a else S(HOODS[0] + 5, HOODS[1] + 7); torso = (31.0 if a else 33.0) - 5.0 * S(150, 230) - 3.0 * thr + (5.5 if a else 1.0) * S(286, 312); nod = 0.03 + 0.04 * np.sin(ph * 2 + 0.6) * st + 0.10 * thr + (0.20 * S(292, 318) if not a else -0.06 * S(296, 312))
    work = 0.7 + 0 * U; fist = S(*FIST) if a else 0 * U; pump = 0.045 * np.sin((FR - FIST[1]) / 24 * 2 * math.pi * 1.9) * bump(FIST[1], FIST[1] + 3, 326, 340) if a else 0 * U
    out = []
    for i, c in enumerate(CUTS):
        gap = {'A': [-1.45 + 0.95 * S(10, 80), -0.62 + 0.52 * S(84, 146), -0.12 + 0.16 * S(150, 212), 0.02 + (WIN - 0.02) * S(232, 266) + 0.75 * S(274, 334)][i] if a else 0}['A']
        q = np.cumsum(v * (1 + 0.006 * np.sin(2 * ph - 0.5) * st)) * STEP; q += gap + 0.22 * thr
        if i < 3: q += SRC[i] - at(c, q) + (at(c, gap * np.ones_like(U)) if a else 0)
        else: q += -NOSE - at(LINE, q) - (0 if a else WIN)
        s = q; p = place(s, lane); dp = np.gradient(p, STEP, axis=0); hv = np.hypot(dp[:, 0], dp[:, 1]); d = np.cumsum(np.linalg.norm(dp, axis=1)) * STEP; h = np.unwrap(np.arctan2(dp[:, 1], dp[:, 0])); yaw = blur(np.gradient(h, STEP), 0.10, STEP); kap = yaw / hv
        lean = blur(np.arctan(hv * yaw / 9.81), 0.06, STEP); sway = -amp * beat * np.sin(ph + 0.12); steer = np.arctan(BASE * kap) + 0.024 * st * (1 - thr) * np.sin(ph + 0.9)
        o = dict(s=s, off=lane, h=h, g=dp[:, 2] / hv, lean=lean, sway=sway, steer=steer, look=look, phi=ph, wheel=d / R_WHEEL, v=v, kap=kap, stand=st, right=drops, left=drops, drop=1 - drops, torso=torso, nod=nod, work=work, thr=thr, fist=fist, pump=pump)
        o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); out.append(o)
    return out
_R = {k: _rider(k) for k in 'AR'}
def ride(t, who='A', shot=None):
    t = np.asarray(t, float); i = np.clip(np.searchsorted(np.array(CUTS) - 0.5, t * FPS, 'right') - 1, 0, 3) if shot is None else np.full(t.shape, shot); r = {}
    for k in _R[who][0]: r[k] = np.choose(i, [np.interp(t, U, _R[who][j][k]) for j in range(4)])
    r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def motion(ts, who):
    r = ride(ts, who); return [dict(t=float(t), stay=0.62, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work', 'thr', 'fist', 'pump')}) for i, t in enumerate(ts)]
def shut(f): return 0.13 if CUTS[1] <= f < CUTS[2] else 0.18      # (it goes fast: a shorter shutter)
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
def strokes(who='A'):
    """the pictures where a foot pushes hardest (the crank forward), while they pedal"""
    ph = _R[who][0]['phi']; f = np.interp(np.arange(math.ceil((at(0, ph) - math.pi / 2) / math.pi), math.ceil((at(N, ph) - math.pi / 2) / math.pi - 1e-6)) * math.pi + math.pi / 2, ph, FR); return [round(float(x), 1) for x in f]
if __name__ == '__main__':
    import os; D = sys.argv[1]
    for who, d in (('A', 'data'), ('R', 'data2')): json.dump(motion(instants(), who), open(os.path.join(D, d, 'motion.json'), 'w'))
    a, b = (ride(np.arange(N) / FPS, w) for w in 'AR'); print('strokes A', strokes()); print('strokes R', strokes('R'))
    for i in sorted(set(list(range(0, N, 12)) + [79, 147, 213, 266, 267, 268, 269, 335])): print(i, 's', a['s'][i].round(2), b['s'][i].round(2), 'gap', (a['s'][i] - b['s'][i]).round(2), 'side', (b['off'][i] - a['off'][i]).round(2), 'km/h', (a['v'][i] * 3.6).round(1), 'thr', a['thr'][i].round(2), b['thr'][i].round(2), 'crank', np.degrees(a['phi'][i] % (2 * math.pi)).round(0), np.degrees(b['phi'][i] % (2 * math.pi)).round(0), 'sway', a['sway'][i].round(2), b['sway'][i].round(2))
