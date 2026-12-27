"""« tempo »: a road of hairpins on a green slope; who is where at each instant. Metres, seconds; Z up.
A = the one who comes back and passes (our rider), R = the tired one, alone in front."""
import math, json, sys, numpy as np
FPS, N = 24, 336
R_WHEEL = 0.336; BASE = 0.985
CUTS = (0, 92, 178, 266)
SHOTS = [(c, n - c) for c, n in zip(CUTS, CUTS[1:] + (N,))]
HALF = 2.7; DS = 0.05
# ---- the road: legs (length, then the turn that ends them in degrees, + = left, radius). s = 0: start of the leg of the film, which goes along +Y; the slope rises to the left (-X)
UP = [(138, 171, 13.5), (118, -169, 13.0), (132, 172, 14.0), (104, -168, 13.0), (150, 60, 40.0), (160, 0, 1)]
DOWN = [(-171, 13.5, 116), (168, 13.0, 140), (-172, 14.0, 122), (170, 13.0, 160), (-60, 45.0, 200)]      # (turn, radius, then the leg before it), from s = 0 downwards
E = 7.0
def _build():
    s = np.arange(-1150, 1010, DS); k = np.zeros_like(s); arcs = []
    def arc(s0, turn, r): L = r * math.radians(abs(turn)) - E; k[:] += np.sign(turn) / r * np.clip(np.minimum((s - s0) / E, (s0 + L + 2 * E - s) / E), 0, 1); arcs.append((s0, s0 + L + 2 * E)); return L + 2 * E
    a = 0.0
    for n, turn, r in UP:
        a += n
        if turn: a += arc(a, turn, r)
    a = 0.0
    for turn, r, n in DOWN: L = r * math.radians(abs(turn)) + E; a -= L; arc(a, turn, r); a -= n
    h = np.cumsum(k) * DS; h += math.pi / 2 - np.interp(0, s, h) + 0.012 * np.sin(s / 23.0) - 0.0
    x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS; x -= np.interp(0, s, x); y -= np.interp(0, s, y); k = np.gradient(h, DS)
    g = np.full_like(s, 0.088) + 0.006 * np.sin(s / 21.0)
    for p, q in arcs: g -= 0.030 * np.clip(np.minimum((s - p + 8) / 12, (q + 8 - s) / 12), 0, 1)
    z = np.cumsum(g) * DS; z -= np.interp(0, s, z); bank = blur(np.clip(k, -0.08, 0.08) * 0.55, 3.0, DS)
    return dict(s=s, x=x, y=y, z=z, h=h, k=k, g=g, bank=bank)
def blur(a, sec, step): n = max(1, int(3 * sec / step)); w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sec) ** 2); return np.convolve(np.pad(a, n, 'edge'), w / w.sum(), 'valid')
ROAD = _build()
def road(s, *names): return [np.interp(s, ROAD['s'], ROAD[n]) for n in names]
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def place(s, d):
    x, y, z, h, b = road(s, 'x', 'y', 'z', 'h', 'bank')
    return np.stack([x + np.sin(h) * d, y - np.cos(h) * d, z + b * d], -1)      # (d: to the right of the centre line; the inside of a bend is lower)
# ---- the story, in pictures
SIT = (50, 66)          # the tired one falls back on the saddle
LOOK = (103, 114, 146, 160)      # looks down over the right shoulder
TAP = 219               # the hand touches the shoulder
HAND = (205, 219, 228, 240)      # leaves the bar, is on the shoulder, leaves it, is back on the bar
PATS = ((219, 221.0), (225.5, 228))      # the palm lies on the back of the shoulder: two soft pats; between them it lifts by LIFT
SPOT = (0.030, 0.090); SKEW = math.radians(-4)      # (from the joint of the shoulder: inwards, down the back; the fingers point across the back )
LIFT = 0.052; SIDE = 1.01      # (between the two bikes, while they are level)
DROP = (276, 296)       # the head goes down
S0 = {'R': (12.0, 50.0, 80.0, 98.0), 'A': (-262.0, -37.0, 77.89, 112.0)}       # where each one is at the start of each shot
STEP = 1 / 960; U = np.arange(-2.0, 17.0, STEP); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
SHOT = np.clip(np.searchsorted(np.array(CUTS) - 0.5, FR, 'right') - 1, 0, 3)
def step(*v): return np.array(v, float)[SHOT]
at = lambda f, a: np.interp(f / FPS, U, a)
def gesture():
    """the friendly tap: the chest starts, the arm follows, then the hand, the fingers last"""
    (a, b), (c, d) = PATS; up = np.where((FR > b) & (FR < c), np.sin(np.pi * np.clip((FR - b) / (c - b), 0, 1)) ** 2, 0) * LIFT
    return dict(roll=math.radians(5.8) * bump(202, 216, 229, 243), twist=0.03 * bump(202, 216, 229, 243), tap=bump(*HAND), palm=bump(204.5, 215.5, 232, 241.5), fing=bump(209, 221, 229, 239), lift=up, yaw=0.75 * (bump(206, 212, 214, 219.3) + bump(228.6, 232, 235, 239.5)), tilt=np.gradient(blur(up, 0.02, STEP), STEP) * 0.18 - 0.28 * (bump(207, 213, 214, 219.8) + bump(228.6, 232, 236, 241)))
def _rider(who):
    if who == 'A':      # seated, calm, even
        v = [5.3 + 0 * U, 5.4 - 0.5 * S(100, 176), 2.30 + 0.12 * S(222, 246) + 2.3 * (1 - S(186, 212)) + 2.3 * S(230, 248), 4.55 + 0 * U]; cad = 1.36 + 0 * U
        lane = [0.2 + 0 * U, 0.55 - 0.9 * S(104, 150), 0.66 - SIDE - 0.035 * S(218, 229) + 0.028 * np.sin(U * 1.7 + 1), 0.15 + 0 * U]
        stand = 0 * U; look = 0.05 * np.sin(U * 1.1) - 0.95 * bump(201, 212, 229, 241); amp = 0.010 + 0 * U; torso = 37.0 + 0 * U; nod = 0.0 + 0.02 * np.sin(U * 1.5) + 0.05 * bump(202, 213, 226, 238); work = 0.55 + 0 * U
    else:               # at the end of the strength: slow, heavy, all the body works
        v = [2.45 - 0.25 * S(46, 70), 2.30 + 0 * U, 2.30 + 0.12 * S(222, 246), 2.35 - 0.35 * S(270, 330)]; cad = 0.835 - 0.03 * S(46, 70)
        lane = [0.62 + 0.10 * np.sin(U * 2.0), 0.70 + 0.08 * np.sin(U * 1.9), 0.66 + 0.035 * np.sin(U * 1.7 + 1), 0.75 + 0.08 * np.sin(U * 1.9)]
        stand = 1 - S(*SIT); look = 0.06 * np.sin(U * 1.7) - 1.10 * bump(*LOOK) + 0.42 * (S(221, 232) - S(258, 290)) + 0.38 * bump(221, 232, 243, 263); easy = np.where(SHOT == 2, 0.60 * bump(200, 214, 230, 246), 0); amp = (0.050 + 0.125 * stand) * (1 - easy); torso = 36.0 + 2.0 * stand - 4.0 * S(270, 300) + 1.5 * np.sin(U * 2.6)
        nod = 0.16 + 0.05 * np.sin(U * 2.6) - 0.20 * bump(98, 110, 150, 166) + 0.10 * bump(60, 74, 90, 91.5) - 0.22 * (S(221, 231) - S(262, 280)) + np.where(SHOT == 2, 0.20 * (1 - S(220, 230)) + 0.15 * bump(232, 236, 237, 243), 0) + 0.42 * S(*DROP); work = 2.1 * (1 - easy)
    ph = np.cumsum(cad * 2 * math.pi) * STEP; ph -= at(0, ph); turns = at(N, ph) / math.pi; ph = ph * round(turns) / turns + (0.9 if who == 'A' else math.pi / 2 - 0.55)      # (a whole number of strokes in the film: it loops)
    out = []
    for i, c in enumerate(CUTS):      # each shot has its own place on the road: the run is computed whole, and used only inside the shot
        vi = v[i] * (1 + (0.010 if who == 'A' else 0.045 + 0.02 * stand) * np.sin(2 * ph - 0.5)); q = np.cumsum(vi) * STEP; q -= at(c, q); s0 = S0[who][i]; g = np.interp(s0 + q, ROAD['s'], ROAD['g']); s = np.cumsum(vi / np.sqrt(1 + g * g)) * STEP; s += s0 - at(c, s)
        p = place(s, lane[i]); dp = np.gradient(p, STEP, axis=0); hv = np.hypot(dp[:, 0], dp[:, 1]); d = np.cumsum(np.linalg.norm(dp, axis=1)) * STEP; h = np.unwrap(np.arctan2(dp[:, 1], dp[:, 0])); yaw = blur(np.gradient(h, STEP), 0.10, STEP); kap = yaw / hv
        lean = blur(np.arctan(hv * yaw / 9.81), 0.06, STEP); sway = -amp * np.sin(ph + 0.12); steer = np.arctan(BASE * kap) + (0.006 if who == 'A' else 0.022 + 0.020 * stand) * np.sin(ph + 0.9)
        o = dict(s=s, off=lane[i], h=h, g=dp[:, 2] / hv, lean=lean, sway=sway, steer=steer, look=look, phi=ph, wheel=d / R_WHEEL, v=vi, kap=kap, stand=stand, right=np.ones_like(U), left=np.ones_like(U), drop=0 * U, torso=torso, nod=nod, work=work, **(gesture() if who == 'A' else dict(tap=0 * U, palm=0 * U, fing=0 * U, lift=0 * U, tilt=0 * U, yaw=0 * U, roll=0 * U, twist=-0.105 * bump(221, 232, 243, 263))), give=0.016 * (bump(218.6, 220, 221, 223.5) + bump(225.2, 226.6, 228, 231)) if who == 'R' else 0 * U)
        o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); out.append(o)
    return out
_R = {k: _rider(k) for k in 'AR'}
def ride(t, who='A', shot=None):
    """shot: follow the run of this shot even outside its pictures (for the camera's averages)"""
    t = np.asarray(t, float); i = np.clip(np.searchsorted(np.array(CUTS) - 0.5, t * FPS, 'right') - 1, 0, 3) if shot is None else np.full(t.shape, shot); r = {}
    for k in _R[who][0]: r[k] = np.choose(i, [np.interp(t, U, _R[who][j][k]) for j in range(4)])
    r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def motion(ts, who):
    r = ride(ts, who); return [dict(t=float(t), stay=0.70, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work', 'tap', 'palm', 'fing', 'lift', 'tilt', 'yaw', 'roll', 'twist', 'give')}) for i, t in enumerate(ts)]
def shut(f): return 0.25
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
def strokes(who='A'):
    """the pictures where a foot pushes hardest (the crank forward)"""
    ph = _R[who][0]['phi']; return [round(float(x), 1) for x in np.interp(np.arange(math.ceil((at(0, ph) - math.pi / 2) / math.pi), math.ceil((at(N, ph) - math.pi / 2) / math.pi - 1e-6)) * math.pi + math.pi / 2, ph, FR)]
if __name__ == '__main__':
    import os; D = sys.argv[1]
    for who, d in (('A', 'data'), ('R', 'data2')): json.dump(motion(instants(), who), open(os.path.join(D, d, 'motion.json'), 'w'))
    a, b = (ride(np.arange(N) / FPS, w) for w in 'AR'); print('strokes A', strokes()); print('strokes R', strokes('R'))
    for i in list(range(0, N, 12)) + [TAP]: print(i, 's', a['s'][i].round(2), b['s'][i].round(2), 'gap', (a['s'][i] - b['s'][i]).round(2), 'side', (b['off'][i] - a['off'][i]).round(2), 'm/s', a['v'][i].round(1), b['v'][i].round(1), 'lean', np.degrees(a['lean'][i]).round(1), 'at', a['pos'][i].round(1), b['pos'][i].round(1))
