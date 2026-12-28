"""Behind the scooter: who is where at each instant. One take, filmed from the open boot of a car that drives ahead and looks back.
Units: metres, seconds; Y forward along the road, X to its right, Z up.  A = the cyclist, M = the scooter and its driver."""
import math, json, sys, os, numpy as np
FPS, N = 24, 336
R_WHEEL = 0.336; BASE = 0.985; HALF = 3.05
CUTS = (0,); SHOTS = [(0, N)]
LOOP = 247.0      # the car goes this far in the film; trees (24), dashes (19) and the roll of the road fit into it: the last picture leads to the first
TREE = LOOP / 24
V0 = 60 / 3.6; V1 = 70 / 3.6
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
W_ = 2 * math.pi / LOOP
def rise(y): return 0.62 * np.sin(2 * W_ * y + 0.6) + 0.10 * np.sin(5 * W_ * y + 2.0)
def slope(y): return 0.62 * 2 * W_ * np.cos(2 * W_ * y + 0.6) + 0.10 * 5 * W_ * np.cos(5 * W_ * y + 2.0)
def place(s, d): s, d = np.broadcast_arrays(np.asarray(s, 'f8'), np.asarray(d, 'f8')); return np.stack([d, s, rise(s)], -1)
def blur(a, sec, step): n = max(1, int(3 * sec / step)); w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sec) ** 2); return np.convolve(np.pad(a, n, 'edge'), w / w.sum(), 'valid')
U = np.arange(-2.0, 17.0, 1 / 960); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d); ST = U[1] - U[0]; at = lambda f, a: np.interp(f / FPS, U, a)
# ---- the story, in pictures
UP = 130          # he looks up, past the scooter
OUT = (138, 186)  # he slides out to the left
JUMP = 170        # the stroke on which he stands up and goes
SIT = (270, 294)  # he sits down again
GAP0 = -2.62      # (his bottom bracket behind the middle of the scooter: 0.8 m between the tyres)
def _rel():
    v = 0.34 * S(134, 162) + (V1 - V0 - 0.34) * S(163, 226); q = np.cumsum(v) * ST; q -= at(0, q); return GAP0 + q + 0.09 * np.sin(U * 0.95 + 0.4) * (1 - S(120, 150)), v
REL, VREL = _rel()
# the car: how far its lens is from him, how far to the right of the middle of the road, how high
_g = 8.65 - 2.15 * S(166, 238) + 0.45 * S(246, 330) + 0.14 * np.sin(U * 1.2 + 1.0) + 0.05 * np.sin(U * 2.9)
def _rider():
    v = V0 + VREL; dev = 10.36; lane = 1.62 - 1.02 * S(*OUT) + 0.42 * S(236, 330) + 0.025 * np.sin(U * 1.1 + 1); stand = S(JUMP - 9, JUMP + 7) - S(*SIT); hard = S(JUMP - 4, JUMP + 10)
    calm = 1 - S(UP - 6, UP + 10); look = 0.030 * np.sin(U * 1.15 + 0.6) + 0.17 * bump(UP, UP + 12, UP + 26, UP + 42) - 0.10 * bump(188, 198, 212, 224); amp = 0.012 + stand * (0.105 + 0.062 * hard - 0.02 * S(236, 268)) + 0.006 * S(290, 300)
    torso = 26.5 + 1.5 * bump(UP, UP + 12, JUMP, JUMP + 12) + stand * 1.5 - 1.5 * S(280, 300) + 0.4 * np.sin(U * 0.7); nod = 0.10 - 0.17 * S(UP - 2, UP + 12) + 0.07 * bump(JUMP + 2, JUMP + 14, 250, 268) + 0.03 * S(276, 300) + 0.014 * np.sin(U * 1.45 + 2); work = 0.85 + 0.35 * S(280, 300)
    cad = np.cumsum(v / dev * 2 * math.pi) * ST; tot = at(N, cad) - at(0, cad); cad *= round(tot / math.pi) * math.pi / tot; cad += math.pi / 2 - at(JUMP, cad)      # (a whole number of strokes from the first picture to the one after the last)
    s = V0 * U + REL; v = v * (1 + (0.004 + 0.010 * stand) * np.sin(2 * cad - 0.5)); s = s + (lambda q: q - np.interp(0, U, q))(np.cumsum(v - V0 - VREL) * ST)
    return _finish(s, lane, v, dict(phi=cad, sway=-amp * np.sin(cad + 0.12), wob=(0.004 + 0.022 * stand) * np.sin(cad + 0.9), look=look, stand=stand, torso=torso, nod=nod, work=work, drop=np.ones_like(U), right=0 * U, left=0 * U), R_WHEEL, BASE)
def _finish(s, lane, v, o, rw, base):
    dl = np.gradient(lane, ST); h = math.pi / 2 - np.arctan(dl / v); yaw = blur(np.gradient(h, ST), 0.05, ST); kap = yaw / v; p = place(s, lane); lean = blur(np.arctan(v * yaw / 9.81), 0.06, ST)
    o.update(s=s, off=lane, h=h, g=slope(s), lean=lean, steer=np.arctan(base * kap) + o.pop('wob'), wheel=s / rw, v=v, kap=kap, x=p[:, 0], y=p[:, 1], z=p[:, 2]); return o
def _moto():
    s = V0 * U; lane = 2.03 + 0.035 * np.sin(U * 0.8 + 2) + 0.05 * S(196, 240); v = V0 + 0 * U
    # one glance into the left mirror when the cyclist comes level, then he sees him go
    glance = bump(188, 196, 206, 214); look = 0.03 * np.sin(U * 0.7) + 0.34 * glance + 0.12 * bump(214, 226, 250, 268); nod = -0.17 + 0.02 * np.sin(U * 1.1 + 1) + 0.10 * glance
    heave = 0.0045 * np.sin(U * 11.3) + 0.0035 * np.sin(U * 17.9 + 1) + 0.006 * np.sin(U * 4.1 + 2); pitch = 0.0030 * np.sin(U * 9.7 + 0.5) + 0.0035 * np.sin(U * 3.3)
    return _finish(s, lane, v, dict(phi=0.4 + 0 * U, sway=0.004 * np.sin(U * 1.9), wob=0.004 * np.sin(U * 2.7), look=look, nod=nod, torso=84 + 0.7 * np.sin(U * 0.9), stand=0 * U, work=0 * U, heave=heave, pitch=pitch, drop=0 * U, right=0 * U, left=0 * U), 0.262, 1.33)
_R = dict(A=_rider(), M=_moto())
WHO = ('A', 'M'); DATA = dict(A='data', M='data2')
def ride(t, who='A'): r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
_cs = _R['M']['s'] + REL + _g; _cs = _cs + (LOOP - (at(N, _cs) - at(0, _cs))) * U / (N / FPS)      # (a few centimetres here and there: the loop is exact)
CAR = dict(s=_cs, off=0.50 + 1.22 * S(142, 196) - 0.30 * S(236, 326) - 0.92 * S(332, 400) + 0.045 * np.sin(U * 0.85 + 0.5) + 0.02 * np.sin(U * 1.9 + 2), up=1.20 + 0.035 * np.sin(U * 1.05 + 1) + 0.012 * np.sin(U * 2.6))
def car(t): return {k: np.interp(t, U, a) for k, a in CAR.items()}
def when(frame, k=0.0): return (frame + k) / FPS
def shut(f): return 0.25     # half the time the shutter is open, in pictures (1/48 s)
SHUT = 0.25
V, LANE = V0, 2.05      # (for what the scooter stirs up at the side of the road)
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
# the driver of the scooter: hips on the seat, feet on the floorboard, hands on the grips (Y up, Z forward here: the frame of the app)
SEAT = [0.865, -0.33]; FEET = dict(x=0.115, y=0.294, z=0.080, toe=0.0, wide=0.035); GRIP = [0.305, 1.035, 0.190]
SPEC = dict(A={}, M=dict(moto=dict(seat=SEAT, feet=FEET), pole=[0.42, -1, -0.45], grip=dict(at=GRIP, back=0.058)))
def motion(ts, who): r = ride(ts, who); return dict(SPEC[who], rows=[dict(t=float(t), stay=0.70, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work')}) for i, t in enumerate(ts)])
def strokes(who='A'):
    """the pictures where a foot pushes hardest (the crank forward)"""
    ph = _R[who]['phi']; a, b = (np.interp(q, FR, ph) / math.pi - 0.5 for q in (0, N)); return [round(float(x), 1) for x in np.interp((np.arange(math.ceil(a), math.ceil(b)) + 0.5) * math.pi, ph, FR)]
if __name__ == '__main__':
    D = sys.argv[1]
    for w in WHO: json.dump(motion(instants(), w), open(os.path.join(D, DATA[w], 'motion.json'), 'w'))
    t = np.arange(N + 1) / FPS; a, m, c = ride(t), ride(t, 'M'), car(t); cad = np.gradient(a['phi'], 1 / FPS) * 60 / 2 / math.pi; print('strokes', len(strokes()), strokes())
    for i in range(0, N + 1, 12): print(i, 'rel %.2f side %.2f | %.1f km/h %.0f rpm lean %.1f | car: to him %.2f to scooter %.2f off %.2f %.1f km/h' % (a['s'][i] - m['s'][i], m['off'][i] - a['off'][i], a['v'][i] * 3.6, cad[i], np.degrees(a['lean'][i]), c['s'][i] - a['s'][i], c['s'][i] - m['s'][i], c['off'][i], np.gradient(c['s'], 1 / FPS)[i] * 3.6))
    print('car', round(float(c['s'][N] - c['s'][0]), 3), 'level at', [int(i) for i in np.nonzero(np.diff(np.sign(a['s'] - m['s'])))[0]])
