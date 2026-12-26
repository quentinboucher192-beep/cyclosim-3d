"""Where the rider is at each instant: the road, his speed, the turning of the cranks,
the leaning and the steering. Units: metres, seconds; world: Z up."""
import math, json, sys, numpy as np
FPS, N = 24, 284
R_WHEEL = 0.336; BASE = 0.985
# ---- the road (centre line): a straight that climbs along +Y, a bend to the left, a straight back
RC = 8.2                 # radius of the centre line in the bend
TURN = math.radians(168) # (the two straights part slowly from each other)
HALF = 2.9               # half the width of the road
DS = 0.05
def _build():
    # (straight before 0; bend to the left; straight; bend to the right; straight)
    ease, arc = 7.0, RC * TURN - 7.0; end = arc + 2 * ease; S2 = end + 74; arc2 = 9.0 * math.radians(165) - ease; end2 = S2 + arc2 + 2 * ease
    s = np.arange(-260, end2 + 160, DS)
    tr = lambda a, l: np.clip(np.minimum((s - a) / ease, (a + l + 2 * ease - s) / ease), 0, 1)
    k = tr(0, arc) / RC - tr(S2, arc2) / 9.0
    k = k + np.where(s < -14, 0.0022 * np.sin((s + 14) / 23), 0) + np.where((s > end + 16) & (s < S2 - 4), -0.004 * np.sin((s - end - 16) / 9), 0) + np.where(s > end2 + 8, 0.006 * np.sin((s - end2 - 8) / 26), 0)
    h = math.pi / 2 + np.cumsum(k) * DS; h -= np.interp(0, s, h) - math.pi / 2
    x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS
    x -= np.interp(0, s, x); y -= np.interp(0, s, y)
    inb = np.clip(np.minimum((s + 2) / 8, (end + 2 - s) / 8), 0, 1) + np.clip(np.minimum((s - S2 + 2) / 8, (end2 + 2 - s) / 8), 0, 1)
    g = 0.088 - 0.030 * inb                                                          # the slope: 8.8 %, less in the bends
    z = np.cumsum(g) * DS; z -= np.interp(0, s, z)
    bank = 0.055 * np.clip(np.minimum((s + 3) / 9, (end + 3 - s) / 9), 0, 1) - 0.05 * np.clip(np.minimum((s - S2 + 3) / 9, (end2 + 3 - s) / 9), 0, 1)
    return dict(s=s, x=x, y=y, z=z, h=h, k=k, g=g, bank=bank, end=end, s2=S2, end2=end2)
ROAD = _build()
def road(s, *names): return [np.interp(s, ROAD['s'], ROAD[n]) for n in names]
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
# ---- the rider on it: he keeps to the right, opens the bend a little and cuts in
def lane(s):
    e = ROAD['end']
    return 1.35 - 0.45 * np.exp(-((s - e * 0.62) / 7.5) ** 2) + 0.35 * np.exp(-((s + 1.5) / 6.0) ** 2) + 0.25 * np.exp(-((s - e - 2) / 6.0) ** 2)
def place(s, d):
    x, y, z, h, b = road(s, 'x', 'y', 'z', 'h', 'bank')
    return np.stack([x + np.sin(h) * d, y - np.cos(h) * d, z + b * d], -1)   # (d: to the right of the centre line; the outside of the bend is higher)
def track():
    s = np.arange(-60, 90, 0.02); p = place(s, lane(s)); d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    v = np.gradient(p, 0.02, axis=0); h = np.unwrap(np.arctan2(v[:, 1], v[:, 0])); g = v[:, 2] / np.hypot(v[:, 0], v[:, 1])
    return s, p, d, h, g
_s, _p, _d, _h, _g = track()
def ride(t):
    """t (s) -> the state of the rider; the ground distance is the integral of a speed that breathes with the strokes"""
    T0 = np.interp(START, _s, _d)
    u = np.linspace(-1, 18, 19001); sp = 4.12 - 0.42 * smooth(2.5, 5.0, u) + 0.40 * smooth(9.5, 12, u)
    cad = 64.0 - 3.5 * smooth(2.5, 5, u) + 3.5 * smooth(9.5, 12, u)
    ph = np.cumsum(cad / 60 * 2 * math.pi) * (u[1] - u[0]); ph -= np.interp(0, u, ph)
    sp = sp * (1 + 0.022 * np.sin(2 * ph - 0.5)); q = np.cumsum(sp) * (u[1] - u[0]); q -= np.interp(0, u, q)
    d = T0 + np.interp(t, u, q); phi = 0.9 + np.interp(t, u, ph)
    f = lambda a, w=0.0: np.interp(d + w, _d, a)
    # smooth heading of the bike: that of the middle of the wheels
    pos = np.stack([f(_p[:, i]) for i in range(3)], -1); h = f(_h); g = f(_g)
    kap = (f(_h, 0.6) - f(_h, -0.6)) / 1.2; v = np.interp(t, u, sp)
    bend = np.arctan(v * v * kap / 9.81)            # what the bend asks for: to the left
    amp = 0.166 + 0.010 * np.sin(t * 0.9)
    sway = amp * -np.sin(phi + 0.12) * 1.0
    steer = np.arctan(BASE * kap) + 0.030 * np.sin(phi + 0.9)
    look = 0.75 * smooth(0.0, 0.10, (f(_h, 4.5) - f(_h, 0)) * 0.12) * 0.62 + 0.03 * np.sin(t * 0.8)
    return dict(d=d, pos=pos, h=h, g=g, lean=bend, sway=sway, steer=steer, look=look, phi=phi, wheel=(d - T0) / R_WHEEL + 0.4, v=v, kap=kap)
START = -13.0
# the film: (first frame, how many, second of the ride at its first frame)
SHOTS = [(0, 60, 3.0), (60, 104, 5.5), (164, 48, 9.8333), (212, 72, 11.8333)]
def when(frame, k=0.0):
    f0, n, t0 = [x for x in SHOTS if x[0] <= frame][-1]
    return t0 + (frame - f0 + k) / FPS
def motion(ts):
    r = ride(ts); o = []
    for i, t in enumerate(ts):
        o.append(dict(t=float(t), phi=float(r['phi'][i]), wheel=float(r['wheel'][i]), sway=float(r['sway'][i]), steer=float(r['steer'][i]), look=float(r['look'][i]), torso=37.5 + 1.5 * math.sin(t * 0.7), nod=0.05 * math.sin(t * 0.55 + 1), stay=0.70))
    return o
SHUT = 0.25  # half the time the shutter is open, in frames (180 degrees)
def shut(f): return 0.11 if f < 60 else 0.12 if 164 <= f < 212 else SHUT     # (close to the pedals, the hands and the face: 1/110 s, they stay sharp)
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
if __name__ == '__main__':
    json.dump(motion(instants()), open(sys.argv[1] + '/motion.json', 'w'))
    r = ride(np.array([when(f) for f in range(N)])); print('end of the bend at', ROAD['end'], 's from', START); 
    for i in range(0, N, 12): print(i, [round(float(np.degrees(r[k][i])), 1) for k in ('h', 'lean', 'sway', 'steer', 'look')], r['pos'][i].round(2), 'v', r['v'][i].round(2), 'g', r['g'][i].round(3))
