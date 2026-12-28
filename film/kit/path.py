"""Behind the scooter: who is where at each instant. One take, filmed from the open boot of a car that drives ahead and looks back; the story closes by itself, the last picture runs into the first.
Units: metres, seconds; Y forward along the road, X to its right, Z up.  A = the cyclist, M = the scooter and its driver.  Everything here comes back after N pictures (and LOOP metres)."""
import math, json, sys, os, numpy as np
FPS, N = 24, 474
R_WHEEL = 0.336; BASE = 0.985; HALF = 3.05
CUTS = (0,); SHOTS = [(0, N)]; T = N / FPS
LOOP = 338.0; NT = 33; TREE = LOOP / NT      # all three go exactly this far in the film; trees (33), dashes (26), posts and the roll of the road fit into it
V0 = 60 / 3.6; V1 = 70 / 3.6
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
W_ = 2 * math.pi / LOOP
def rise(y): return 0.62 * np.sin(3 * W_ * y + 0.6) + 0.10 * np.sin(7 * W_ * y + 2.0)
def slope(y): return 0.62 * 3 * W_ * np.cos(3 * W_ * y + 0.6) + 0.10 * 7 * W_ * np.cos(7 * W_ * y + 2.0)
def place(s, d): s, d = np.broadcast_arrays(np.asarray(s, 'f8'), np.asarray(d, 'f8')); return np.stack([d, s, rise(s)], -1)
SUB = 40; ST = 1 / FPS / SUB; U = np.arange(N * SUB) * ST; FR = U * FPS      # one turn of the film, 40 steps a picture
S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
def Sw(a, b): return S(a, b) + (smooth(a, b, FR + N) - 1) * (FR < b - N)      # a change that ends after the cut, in the first pictures
def wv(w, p=0.0): return np.sin(round(w * T / 2 / math.pi) * 2 * math.pi / T * U + p)      # a swing that comes round with the film
def blur(a, sec): n = int(3 * sec / ST); w = np.exp(-0.5 * (np.arange(-n, n + 1) * ST / sec) ** 2); return np.convolve(np.pad(a, n, 'wrap'), w / w.sum(), 'valid')
def grad(a, turn=0.0): b = np.concatenate([a[-1:] - turn, a, a[:1] + turn]); return (b[2:] - b[:-2]) / 2 / ST
def run(v): return np.concatenate([[0], np.cumsum((v + np.roll(v, -1)) / 2)[:-1]]) * ST      # the way from the speed
# ---- the story, in pictures
DROP = (92, 134)   # he lets half a length go, changes gear, looks once
JUMP = 150         # the stroke on which he is out of the saddle
OUT = (136, 170)   # out of the slipstream, to the left
SIT = (226, 236)   # down again, straight into the tucked position
EASE = (278, 338)  # he sits up a little and lets the speed go
BACK = (286, 326, 420, 456)      # the scooter comes back up
GAP0 = -2.62       # (his bottom bracket behind the middle of the scooter: 0.8 m between the tyres)
_up = bump(*BACK); _b = (LOOP - V0 * T) / (_up.mean() * T); VM = V0 + _b * _up
_go = (V1 - V0) * S(143, 177) + 0.42 * bump(150, 172, 184, 214) - (V1 - V0) * S(*EASE); _slack = -0.62 * bump(94, 106, 124, 138)
_ease = S(EASE[0] + 6, EASE[1] + 8) - S(424, 470); _c = -(_go + _slack - (VM - V0)).mean() / _ease.mean(); VREL = _go + _slack - (VM - V0) + _c * _ease      # (how much slower than 60 he must roll for the scooter to be back in its place)
REL = GAP0 + run(VREL) + 0.06 * (wv(0.95, 0.4) - math.sin(0.4)) * (1 - bump(120, 150, 440, 470))
SM = run(VM)
# the car: how far its lens is from him, how far to the right of the middle of the road, how high.  He comes at it fast; it is surprised, then it pulls away
_g = 9.0 + 0.75 * bump(98, 136, 144, 178) - 3.35 * S(150, 200) + 1.35 * S(198, 246) + 0.25 * bump(214, 232, 246, 280) + 2.0 * S(366, 456) + 0.10 * wv(1.2, 1.0) + 0.04 * wv(2.9)
_t = np.maximum(FR - 199, 0) / FPS; JOLT = np.exp(-_t / 0.30) * np.sin(2 * math.pi * 2.3 * _t) * S(199, 201) * (1 - S(236, 262))      # the driver of the car puts his foot down
def _rider():
    lane = 1.48 - 1.06 * S(*OUT) + 1.86 * S(222, 330) - 0.80 * Sw(436, 486) + 0.02 * wv(1.1, 1); v = VM + VREL; stand = S(JUMP - 1.5, JUMP + 1.5) - S(*SIT); full = stand * S(JUMP, JUMP + 7); aero = 1 - S(JUMP - 3, JUMP + 1) + S(SIT[0], SIT[1] + 3) - 0.62 * bump(286, 316, 436, 466) - 0.16 * bump(106, 114, 128, 138)
    look = 0.02 * wv(1.15, 0.6) + 0.14 * bump(106, 113, 122, 130) - 0.12 * bump(178, 184, 192, 198) + 0.42 * bump(352, 362, 376, 388); amp = 0.010 + 0.285 * full - 0.02 * stand * S(200, 226)
    dev = 10.36 - 0.86 * S(120, 126) + 0.86 * S(236, 242); cad = run(v / dev * 2 * math.pi); tot = cad[-1] + v[-1] / dev[-1] * 2 * math.pi * ST; k = round(tot / 2 / math.pi) * 2 * math.pi / tot; cad = cad * k; cad += math.pi / 2 - cad[JUMP * SUB]
    torso = 24 - 6.0 * stand + 8 * bump(286, 316, 436, 466) + 0.4 * wv(0.7); nod = 0.02 + 0.21 * full + 0.012 * wv(1.45, 2); nodA = -0.17 * bump(104, 112, 126, 136) - 0.10 * bump(288, 316, 436, 464) + 0.010 * wv(1.45, 2)
    q = (0.004 + 0.008 * stand) * np.sin(2 * cad - 0.5); v2 = v * (1 + q); s = SM + REL + (lambda e: e - e.mean())(run(v * q - (v * q).mean()))
    return _finish(s, lane, v2, dict(phi=cad, sway=-amp * np.sin(cad + 0.12), wob=(0.004 + 0.030 * full) * np.sin(cad + 0.9), look=look, stand=stand, aero=aero * (1 - stand) + 0.42 * stand, torso=torso, nod=nod, nodA=nodA, fwd=0.045 * stand, work=0.85 + 0.35 * bump(230, 244, 284, 300) - 0.5 * bump(290, 316, 420, 450), drop=np.ones_like(U), right=0 * U, left=0 * U), R_WHEEL, BASE, k * tot)
def _finish(s, lane, v, o, rw, base, turn=0.0):
    dl = grad(lane); h = math.pi / 2 - np.arctan(dl / v); yaw = blur(grad(h), 0.05); kap = yaw / v; p = place(s, lane); lean = blur(np.arctan(v * yaw / 9.81), 0.06); w = round(LOOP / rw / 2 / math.pi) * 2 * math.pi / LOOP
    o.update(s=s, off=lane, h=h, g=slope(s), lean=lean, steer=np.arctan(base * kap) + o.pop('wob'), wheel=s * w, v=v, kap=kap); o['_turn'] = dict(s=LOOP, phi=turn, wheel=LOOP * w); return o
def _moto():
    # it gives way a little when he storms past; later it comes back up on his left and takes its place in front of him again
    lane = 1.90 + 0.07 * bump(174, 194, 204, 236) - 1.08 * S(300, 360) + 1.08 * Sw(434, 488) + 0.03 * wv(0.8, 2) + 0.012 * bump(176, 180, 200, 230) * np.sin(FR * 0.9); start = bump(180, 184, 196, 208)
    look = 0.03 * wv(0.7) + 0.72 * start + 0.12 * bump(204, 216, 246, 270) - 0.40 * bump(386, 394, 408, 418); nod = -0.17 + 0.02 * wv(1.1, 1) + 0.06 * start
    heave = 0.0045 * wv(11.3) + 0.0035 * wv(17.9, 1) + 0.006 * wv(4.1, 2) - 0.012 * bump(181, 186, 188, 200); pitch = 0.0030 * wv(9.7, 0.5) + 0.0035 * wv(3.3) - 0.012 * bump(181, 187, 190, 204) + 0.008 * bump(292, 304, 318, 336)
    return _finish(SM, lane, VM, dict(phi=0.4 + 0 * U, sway=0.004 * wv(1.9), wob=0.004 * wv(2.7) + 0.02 * bump(178, 181, 183, 188) - 0.02 * bump(184, 187, 190, 196), look=look, nod=nod, nodA=0 * U, aero=0 * U, fwd=0 * U, torso=84 + 0.7 * wv(0.9), stand=0 * U, work=0 * U, heave=heave, pitch=pitch, drop=0 * U, right=0 * U, left=0 * U), 0.262, 1.33)
_R = dict(A=_rider(), M=_moto())
WHO = ('A', 'M'); DATA = dict(A='data', M='data2')
def _at(t, a, turn=0.0):
    x = np.asarray(t, 'f8') / ST; n = len(U); i = np.floor(x).astype(int); f = x - i; g = lambda j: a[j % n] + turn * (j // n); return g(i) * (1 - f) + g(i + 1) * f
def ride(t, who='A'):
    q = _R[who]; r = {k: _at(t, a, q['_turn'].get(k, 0.0)) for k, a in q.items() if k != '_turn'}; r['pos'] = place(r['s'], r['off']); return r
CAR = dict(s=SM + REL + _g, off=0.55 + 1.10 * S(138, 180) - 0.30 * S(236, 300) - 0.80 * S(414, 470) + 0.04 * wv(0.85, 0.5) + 0.02 * wv(1.9, 2), up=1.20 + 0.035 * wv(1.05, 1) + 0.012 * wv(2.6) - 0.016 * JOLT, jolt=JOLT)
CAR['s'] = CAR['s'] - 0.0
def car(t): return {k: _at(t, a, LOOP if k == 's' else 0.0) for k, a in CAR.items()}
START = 20      # picture 0 of the film is this moment of the story (he is well in view beside the scooter; the numbers above count from the story's own beginning)
def when(frame, k=0.0): return (frame + START + k) / FPS
def shut(f): return 0.25     # half the time the shutter is open, in pictures (1/48 s)
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
def passed(t, y, who='M', back=0.35):
    """seconds since the rear wheel of `who` was level with y (negative: still to come)"""
    q = _R[who]; s = q['s'] - back; S3 = np.concatenate([s - LOOP, s, s + LOOP]); return t - np.interp(y, S3, np.concatenate([U - T, U, U + T]))
# the driver of the scooter: hips on the seat, feet on the floorboard, hands on the grips (Y up, Z forward here: the frame of the app)
SEAT = [0.865, -0.33]; FEET = dict(x=0.115, y=0.294, z=0.080, toe=0.0, wide=0.035); GRIP = [0.305, 1.035, 0.190]
# the tucked position: angles of pelvis, loins, chest, neck, head (degrees forward of the shape at rest), the joints they turn at, how the shoulders slide in, up, forward; hips; elbows
TT = dict(turn=[27.0, 31.0, 34.0, 66.0, 21.0], loin=[0, 1.13, -0.22], back=[0, 1.24, -0.12], neck=[0, 1.423, 0.171], nod=[0, 1.475, 0.305], shrug=[-0.026, 0.028, 0.022], pivot=[1.046, -0.165], pole=[0.10, -1, -0.55])
SPEC = dict(A=dict(tt=TT), M=dict(moto=dict(seat=SEAT, feet=FEET), pole=[0.42, -1, -0.45], grip=dict(at=GRIP, back=0.058)))
def motion(ts, who): r = ride(ts, who); return dict(SPEC[who], rows=[dict(t=float(t), stay=0.50, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'nodA', 'aero', 'fwd', 'stand', 'right', 'left', 'drop', 'work')}) for i, t in enumerate(ts)])
def strokes(who='A'):
    """the pictures where a foot pushes hardest (the crank forward)"""
    ph = _at(np.arange(0, N + 0.01, 0.1) / FPS, _R[who]['phi'], _R[who]['_turn']['phi']); q = ph / math.pi - 0.5; k = np.arange(math.ceil(q[0]), math.ceil(q[-1])); return sorted(round(float((x - START) % N), 1) for x in np.interp(k, q, np.arange(0, N + 0.01, 0.1)))
if __name__ == '__main__':
    D = sys.argv[1]
    for w in WHO: json.dump(motion(instants(), w), open(os.path.join(D, DATA[w], 'motion.json'), 'w'))
    t = np.arange(N + 1) / FPS; a, m, c = ride(t), ride(t, 'M'), car(t); cad = np.gradient(a['phi'], 1 / FPS) * 60 / 2 / math.pi; print('strokes', len(strokes()), strokes())
    for i in range(0, N + 1, 6): print(i, 'rel %.2f side %.2f | him %.1f km/h %.0f rpm lean %.1f sway %.1f | scooter %.1f km/h lean %.1f | car: to him %.2f to scooter %.2f off %.2f %.1f km/h' % (a['s'][i] - m['s'][i], m['off'][i] - a['off'][i], a['v'][i] * 3.6, cad[i], np.degrees(a['lean'][i]), np.degrees(a['sway'][i]), m['v'][i] * 3.6, np.degrees(m['lean'][i]), c['s'][i] - a['s'][i], c['s'][i] - m['s'][i], c['off'][i], np.gradient(c['s'], 1 / FPS)[i] * 3.6))
    d = a['s'] - m['s']; print('way', a['s'][N] - a['s'][0], m['s'][N] - m['s'][0], c['s'][N] - c['s'][0], 'level at', [int(i) for i in np.nonzero(np.diff(np.sign(d)))[0]], 'boost', _b * 3.6, 'ease', _c * 3.6)
    # the room between them: bike from -0.70 to +0.93 m about his place, half as wide as his shoulders; scooter from -1.07 to +0.97, its mirrors
    ov = (d + 0.93 > -1.07) & (d - 0.70 < 0.97); print('side by side', np.nonzero(ov)[0][[0, -1]] if ov.any() else None, [int(i) for i in np.nonzero(np.diff(ov.astype(int)))[0]], 'smallest room then %.2f m' % (np.abs(m['off'] - a['off'])[ov].min() - 0.44 - 0.24))
