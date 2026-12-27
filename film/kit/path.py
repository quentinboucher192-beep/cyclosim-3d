"""Against the clock: who is where at each instant. One rider at 59 km/h on a dead flat road along a canal; three people out for a ride at 15 km/h.
Units: metres, seconds; Y forward along the road, X to its right, Z up.  A = the racer; T1, T2, T3 = the people he passes (T1 rides in front)."""
import math, json, sys, os, numpy as np
FPS, N = 24, 334
R_WHEEL = 0.336; BASE = 0.985; HALF = 2.35
LANE = -0.95      # where he rides: this far from the middle of the road (to the left)
CUTS = (0, 66, 132, 232); SHOTS = [(a, b - a) for a, b in zip(CUTS, CUTS[1:] + (N,))]
WHO = ('A', 'T1', 'T2', 'T3'); DATA = dict(A='data', T1='data1', T2='data2', T3='data3')
RING, COG = 58, 11; DEV = 2 * math.pi * R_WHEEL * RING / COG      # metres for one turn of the cranks: 11.13
STROKES = 41; V = STROKES / 2 * DEV / (N / FPS)      # (a whole number of strokes in the film: it loops)  59.04 km/h; the wheel turns by 116.5 degrees a picture (59 teeth: 118.5, too near a third of a turn: it would look frozen)
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def place(s, d): s, d = np.broadcast_arrays(np.asarray(s, 'f8'), np.asarray(d, 'f8')); return np.stack([d, s, 0 * s], -1)
def blur(a, sec, step): n = max(1, int(3 * sec / step)); w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sec) ** 2); return np.convolve(np.pad(a, n, 'edge'), w / w.sum(), 'valid')
U = np.arange(-2.0, 16.0, 1 / 960); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d); O = np.ones_like(U)
PASS = dict(T3=186.0, T2=195.0, T1=205.0)      # the picture where he is level with each of them
VT = 4.17      # 15.0 km/h: he goes 12.2 m/s (44 km/h) faster than they do
def _rider(w):
    k = {}
    if w == 'A':
        v = V * O; dev = DEV; lane = LANE + 0.030 * np.sin(U * 0.9 + 1) + 0.010 * np.sin(U * 2.3); s0 = 0.0; amp = 0.004; look = 0.03 * np.sin(U * 0.8 + 2); nod = 0.012 * np.sin(U * 1.05 + 0.5); torso = 12.5 + 0.3 * np.sin(U * 0.7); work = 0.62 * O; at0, ph0 = 0, 0.9; wave = 0.006; hold = 'tt'
    else:
        i = 'T1 T2 T3'.split().index(w); v = VT * (1 + (0.012, 0.016, 0.014)[i] * np.sin(U * (0.7, 0.6, 0.8)[i] + i)); dev = (4.55, 5.05, 4.75)[i]; lane = (0.55, 0.98, 0.35)[i] + (0.05, 0.05, 0.05)[i] * np.sin(U * (1.0, 1.25, 0.85)[i] + 2 * i) + 0.05 * bump(PASS[w] - 1, PASS[w] + 20, PASS[w] + 26, PASS[w] + 72); amp = (0.010, 0.008, 0.011)[i]; wave = 0.012; hold = 'town'
        # their heads: quiet, towards the water; then after him (he goes by on their left); then towards one another
        p = PASS[w]; calm = (0.06 * np.sin(U * 1.1 + 2 * i) - (0.45, 0.10, 0.70)[i] * bump(128 + 6 * i, 142 + 6 * i, p - 16, p - 6)); look = calm * (1 - bump(p - 6, p + 3, 306, 320)) + (0.62, 0.55, 0.70)[i] * bump(p - 7, p + 2, p + 16, p + 34)
        if w == 'T1': look = look + 1.05 * bump(262, 276, 304, 320)      # (she looks back at the one behind: did you see that?)
        if w == 'T2': look = look - 0.55 * bump(272, 284, 312, 326)
        nod = -0.03 + 0.04 * np.sin(U * 1.3 + i) - 0.06 * bump(p - 4, p + 6, p + 30, p + 44); torso = (71.0, 68.0, 72.5)[i] + 0.8 * np.sin(U * 0.8 + i); work = 0.55 * O; at0, ph0 = p, 1.0 + 2.1 * i; s0 = V * p / FPS
    st = U[1] - U[0]; at = lambda f, a: np.interp(f / FPS, U, a); cad = np.cumsum(v / dev * 2 * math.pi) * st; cad += ph0 - at(at0, cad); v = v * (1 + wave * np.sin(2 * cad - 0.5)); s = np.cumsum(v) * st; s += s0 - at(at0, s)
    if w == 'A': s = s + 0.0
    dl = np.gradient(lane, st); h = math.pi / 2 - np.arctan(dl / v); yaw = blur(np.gradient(h, st), 0.05, st); kap = yaw / v; lean = np.arctan(v * yaw / 9.81); zero = 0 * U; p = place(s, lane)
    o = dict(s=s, off=lane, h=h, g=zero, lean=lean, sway=-amp * np.sin(cad + 0.12), steer=np.arctan(BASE * kap) + (0.0015 if w == 'A' else 0.022 * np.sin(U * 1.9 + s0) * 0 + 0.012) * np.sin(cad + 0.9), look=look, phi=cad, wheel=s / R_WHEEL, v=v, kap=kap, stand=zero, torso=torso, nod=nod, work=work)
    o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); return o
_R = {k: _rider(k) for k in WHO}
def ride(t, who='A'): r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def shut(f): return 0.25     # half the time the shutter is open, in pictures (1/48 s: half of each picture, everywhere)
SHUT = 0.25
def gust(t, w):
    """the air he drags along, at the one he has just passed: 0 to 1"""
    f = np.asarray(t) * FPS; p = PASS[w]; return smooth(p - 1, p + 3, f) - smooth(p + 8, p + 28, f)
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
# what the bake needs to know of each of them besides the movement
TOWN = dict(model='porteur', town=1, pivot=[1.045, -0.195], pole=[0.55, -1, -0.35], grip=dict(at=[0.262, 1.045, 0.165], turn=[-0.10, 0.42, -0.62], fist=[0.004, -0.036, 0.083]))
# his position: the angles of pelvis, loins, chest, neck, head (degrees forward of the shape at rest), the joints they turn at, how the shoulders slide in, up, forward
TTP = dict(torso=12.5, turn=[26.0, 28.0, 30.0, 44.0, 19.0], loin=[0, 1.13, -0.22], back=[0, 1.24, -0.12], neck=[0, 1.423, 0.171], nod=[0, 1.475, 0.305], shrug=[-0.026, 0.022, 0.026])
SPEC = dict(A=dict(model='route', chain='chain-tt.json', tt=TTP, pivot=[1.058, -0.120], pole=[0.0, -1, 0.10], grip=dict(at=[0.0440, 0.9430, 0.8280], turn=[0.22, -0.06, -1.5708], fist=[0.006, -0.036, 0.083])), T1=TOWN, T2=TOWN, T3=TOWN)
def motion(ts, who):
    r = ride(ts, who); return dict(SPEC[who], rows=[dict(t=float(t), **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'work')}) for i, t in enumerate(ts)])
def strokes(who='A'):
    """the pictures where a foot pushes hardest (the crank forward)"""
    ph = _R[who]['phi']; a, b = (np.interp(q, FR, ph) / math.pi - 0.5 for q in (0, N)); return [round(float(x), 1) for x in np.interp((np.arange(math.ceil(a), math.ceil(b)) + 0.5) * math.pi, ph, FR)]
if __name__ == '__main__':
    D = sys.argv[1]
    for w in WHO: json.dump(motion(instants(), w), open(os.path.join(D, DATA[w], 'motion.json'), 'w'))
    print('speed', round(V * 3.6, 2), 'km/h, cadence', round(V / DEV * 60, 1), 'strokes', len(strokes()), strokes()); t = np.arange(N) / FPS; q = {w: ride(t, w) for w in WHO}
    for i in range(0, N, 22): print(i, {w: (round(float(q[w]['s'][i]), 1), round(float(q[w]['off'][i]), 2)) for w in WHO})
