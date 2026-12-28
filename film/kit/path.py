"""Where the two riders are at each instant: the road, their speeds, the turning of the cranks, the leaning and the steering, who looks where.
Units: metres, seconds; world: Z up.  A = the one who attacks (our rider), R = the rival."""
import math, json, sys, numpy as np
FPS, K, N = 24, 48, 284 + 48      # (K: the calm that was added before the attack; the story below is written in pictures counted from K)
R_WHEEL = 0.336; BASE = 0.985
CUTS = (0,); SHOTS = [(0, N)]      # one single take
# ---- the road (centre line): a straight steep ramp along +Y, then one soft bend to the left
HALF = 2.9; DS = 0.05; SLOPE = 0.140
BEND = 100.0; RC = 45.0; TURN = math.radians(62)
def _build():
    s = np.arange(-420, 520, DS); e = 24.0; L = RC * TURN - e
    k = np.clip(np.minimum((s - BEND) / e, (BEND + L + 2 * e - s) / e), 0, 1) / RC + np.clip(np.minimum((-55 - s) / 30, (s + 175) / 30), 0, 1) / 120.0
    h = math.pi / 2 + np.cumsum(k) * DS; h -= np.interp(0, s, h) - math.pi / 2
    x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS; x -= np.interp(0, s, x); y -= np.interp(0, s, y)
    g = SLOPE + 0.006 * np.sin(s / 17.0) - 0.05 * np.clip((s - 130) / 70, 0, 1); z = np.cumsum(g) * DS; z -= np.interp(0, s, z)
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
HR, HL = (37, 53), (48, 64)     # when each hand goes from the hoods to the drops: the knee of its side is low then
JUMP = 126              # the stroke of the attack
U = np.arange(-2.0, 16.0, 1 / 960); FR = U * FPS - K; U0 = U - K / FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
def _wave(phi, a): return 1 + a * np.sin(2 * phi - 0.5)
def _rider(who):
    if who == 'A':      # (comes out of the slipstream on the right, the side of the void and of the camera)
        # F: pictures. Until 171 he sits low on the wheel of the other; then the explosion: up in 3 pictures, on the stroke of 174
        F = FR + K; P = lambda a, b: smooth(a, b, F); jump = P(171, 174.5) * (1 - P(204, 236)); coil = P(138, 166) * (1 - P(171, 174.5))
        turns = (4.30 + 0.42 * S(74, 98) + 2.15 * S(121, 167) - 0.10 * S(225, 280)) / (3.69 + 0.56 * S(70, 80))      # (the cranks turn as in the first version: the strokes are the beat of the music)
        v = 4.30 + 0.16 * P(120, 140) * (1 - P(160, 171)) + 2.80 * P(171, 194) - 0.45 * P(232, 310); dev = v / turns; s0 = -1.93
        lane = -0.45 + 0.27 * P(116, 152) + 0.88 * smooth(0, 1, np.clip((F - 173) / 38, 0, 1) ** 0.75) - 0.20 * P(240, 335); stand = P(171, 174.5); calm = 1 - S(-6, 20); look = calm * (0.055 * np.sin(U * 1.15 + 0.6) + 0.030 * np.sin(U * 2.9)) - 1.22 * bump(24, 36, 48, 60) + 0.05 * bump(196, 206, 240, 260)
        right, left = 1 - S(HR[0], HR[1]), 1 - S(HL[0], HL[1]); drop = S(40, 63); amp = 0.020 + stand * 0.205 + 0.125 * jump; torso = 35.5 - 6.5 * drop - 4.0 * coil - 7.0 * jump - 2.5 * stand
        nod = 0.02 - 0.10 * drop * (1 - stand) * (1 - 0.8 * coil) + 0.20 * jump + 0.05 * stand + calm * 0.022 * np.sin(U * 1.45 + 2); work = 0.75 + 0.45 * drop + 0.5 * coil
    else:
        v = 4.30 + 0.45 * S(154, 186) - 0.30 * S(238, 266); dev = 4.15 + 0.30 * S(150, 160); s0 = 0.0
        lane = -0.57 - 0.22 * smooth(110, 186, FR + K) + 0.03 * np.sin(U0 * 1.3 + 1); stand = bump(148, 162, 243, 262); look = -0.85 * bump(137, 146, 156, 168) + 0.05 * np.sin(U * 0.95 + 2) * (1 - S(60, 80))
        right = left = np.ones_like(U); drop = 0 * U; amp = 0.026 + 0.140 * stand; torso = 35.5 + 4.0 * stand - 2 * S(250, 275); nod = 0.09 + 0.05 * np.sin(U0 * 1.9) + 0.13 * S(205, 260) - 0.08 * bump(137, 146, 162, 176); work = 1.9 + 0 * U; jump = 0 * U
    st = U[1] - U[0]; cad = np.cumsum(v / dev * 2 * math.pi) * st; at = lambda f, a: np.interp((f + K) / FPS, U, a)
    cad += (math.pi / 2 - at(JUMP, cad)) if who == 'A' else (2.35 - at(0, cad))
    v = v * _wave(cad, 0.020 + 0.018 * stand); q = np.cumsum(v) * st; q -= at(0, q); g = np.interp(s0 + q, ROAD['s'], ROAD['g']); s = s0 + np.cumsum(v / np.sqrt(1 + g * g)) * st; s -= at(0, s) - s0
    p = place(s, lane); dp = np.gradient(p, st, axis=0); hv = np.hypot(dp[:, 0], dp[:, 1]); d = np.cumsum(np.linalg.norm(dp, axis=1)) * st; h = np.unwrap(np.arctan2(dp[:, 1], dp[:, 0])); yaw = blur(np.gradient(h, st), 0.10, st); kap = yaw / hv
    lean = blur(np.arctan(hv * yaw / 9.81), 0.06, st); sway = -amp * np.sin(cad + 0.12); steer = np.arctan(BASE * kap) + (0.008 + 0.026 * stand + 0.030 * jump) * np.sin(cad + 0.9)
    o = dict(s=s, off=lane, h=h, g=dp[:, 2] / hv, lean=lean, sway=sway, steer=steer, look=look, phi=cad, wheel=d / R_WHEEL, v=v, kap=kap, stand=stand, right=right, left=left, drop=drop, torso=torso + 1.0 * np.sin(U0 * 0.7), nod=nod, work=work, push=jump)
    o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); return o
_R = {k: _rider(k) for k in 'AR'}
def ride(t, who='A'):
    r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
PRE = 12      # pictures N to N+PRE-1 are those just BEFORE picture 0 (only for the soft loop)
def real(f): return f if f < N else f - N - PRE
def when(frame, k=0.0): return (real(frame) + k) / FPS
def motion(ts, who):
    r = ride(ts, who); return [dict(t=float(t), stay=0.70, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work', 'push')}) for i, t in enumerate(ts)]
def shut(f): return 0.25     # half the time the shutter is open, in pictures
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N + PRE) for k in (-1, 0, 1)])
# ---- the car that drives in front of them: where its camera is along the road (s) and across it (off)
def _car():
    F = FR + K; w = lambda a, b: smooth(a, b, F); sA, sR = (blur(_R[k]['s'], 0.30, 1 / 960) for k in 'AR'); t = F / FPS
    before = sR + 5.35 + 0.22 * np.sin(t * 0.75 + 0.4) - 0.25 * w(60, 120)          # ahead of the one who leads
    after = sA + 6.95 - 2.05 * w(172, 201) + 2.25 * w(212, 332) + 0.06 * np.sin(t * 0.9)      # ahead of the one who goes: he jumps towards the car, which is late; then it takes up the gap
    q = w(160, 188); s = blur(before * (1 - q) + after * q, 0.22, 1 / 960)
    off = blur(1.50 + 0.12 * np.sin(t * 0.8) - 2.45 * w(150, 262) + 0.10 * w(290, 330), 0.25, 1 / 960); return dict(s=s, off=off)
CAR = _car()
def car(t): return [np.interp(t, U, CAR[k]) for k in ('s', 'off')]
def strokes(who='A'):
    """the pictures where a foot pushes hardest (the crank forward), with the foot"""
    ph = _R[who]['phi']; f = np.interp(np.arange(math.ceil((np.interp(0, U, ph) - math.pi / 2) / math.pi), math.floor((np.interp(N / FPS, U, ph) - math.pi / 2) / math.pi) + 1) * math.pi + math.pi / 2, ph, FR + K); return [round(float(x), 1) for x in f]
if __name__ == '__main__':
    import os; D = sys.argv[1]
    for who, d in (('A', 'data'), ('R', 'data2')): json.dump(motion(instants(), who), open(os.path.join(D, d, 'motion.json'), 'w'))
    a, b = (ride(np.arange(N) / FPS, w) for w in 'AR'); print('strokes A', strokes()); print('strokes R', strokes('R'))
    for i in range(0, N, 12): print(i, 's', a['s'][i].round(2), b['s'][i].round(2), 'gap', (a['s'][i] - b['s'][i]).round(2), 'side', (b['off'][i] - a['off'][i]).round(2), 'km/h', (a['v'][i] * 3.6).round(1), (b['v'][i] * 3.6).round(1), 'lean', np.degrees(a['lean'][i]).round(1), 'steer', np.degrees(a['steer'][i]).round(1))
