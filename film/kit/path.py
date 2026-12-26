"""Coming home at nightfall: over the old bridge, then along the quay under the lamps.
Units: metres, seconds; the river runs along Y, the quay is on its left bank (x < 0 : houses), the bridge crosses it at y = YB."""
import math, json, sys, os, numpy as np
FPS, N = 24, 330
R_WHEEL = 0.336; BASE = 0.985; HALF = 2.7
CUTS = (0, 84, 156, 232); SHOTS = [(a, b - a) for a, b in zip(CUTS, CUTS[1:] + (N,))]
YB, HUMP, LONG = 168.0, 2.3, 52.0      # the bridge: where, how much higher its middle, its length over the water
X0 = 4.6      # the edge of the quay
DEV = 5.31; V = 6.35      # 48 x 19: metres for a turn of the cranks; metres a second (22.9 km/h)
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def blur(a, sec, step): n = max(1, int(3 * sec / step)); w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sec) ** 2); return np.convolve(np.pad(a, n, 'edge'), w / w.sum(), 'valid')
def deck(x):
    """height of the road on the bridge: a low hump"""
    u = np.clip((np.asarray(x, float) - X0 - LONG / 2) / (LONG / 2 + 9), -1, 1); return 0.10 + HUMP * (0.5 + 0.5 * np.cos(np.pi * u))
U = np.arange(-1.5, 16.0, 1 / 960); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
REST, GO = 252, 300      # near the end he stops pedalling for a moment, and lets it roll
def _rider():
    st = U[1] - U[0]; at = lambda f, a: np.interp(f / FPS, U, a); v = V + 0.10 * np.sin(U * 0.8); w = v / DEV * 2 * math.pi
    turns = round(at(N, np.cumsum(w) * st) / math.pi - at(0, np.cumsum(w) * st) / math.pi); k = turns * math.pi / (at(N, np.cumsum(w) * st) - at(0, np.cumsum(w) * st)); v = v * k; phi = np.cumsum(w * k) * st; phi += 0.3 - at(0, phi); v = v * (1 + 0.006 * np.sin(2 * phi - 0.5)); d = np.cumsum(v) * st; d -= at(0, d)
    a = FR < CUTS[1] - 0.5; x = np.where(a, 47.0 - d, 0); y = np.where(a, YB + 0.15 + 0.03 * np.sin(U), 0); q = d - at(CUTS[1], d); lane = 1.05 + 0.10 * np.sin(U * 0.55) + 0.03 * np.sin(U * 1.7)      # (first over the bridge towards -X; then along the quay towards -Y, the river on his left)
    x = np.where(a, x, -lane); y = np.where(a, y, 118.0 - q); z = np.where(a, deck(x), 0.0); h = np.where(a, math.pi, -math.pi / 2); g = np.where(a, -np.gradient(deck(47.0 - d), 47.0 - d), 0.0); dl = np.where(a, 0, np.gradient(lane, d)); h = h - dl
    kap = np.where(a, 0, -np.gradient(np.gradient(lane, d), d)); lean = np.arctan(v * v * kap / 9.81); sway = -0.020 * np.sin(phi + 0.12); steer = np.arctan(BASE * kap) + 0.007 * np.sin(phi + 0.9) + 0.004 * np.sin(U * 2.1)
    look = 0.05 * np.sin(U * 1.1 + 0.6) + 0.45 * bump(172, 188, 208, 224) + 0.55 * bump(262, 278, 300, 318) + 0.30 * bump(20, 36, 56, 72); torso = 47.0 + 1.0 * np.sin(U * 0.7) + 4.0 * bump(250, 275, 305, 325); nod = 0.02 + 0.03 * np.sin(U * 1.2 + 2) - 0.03 * bump(172, 188, 208, 224)
    return dict(s=d, off=np.where(a, 0.15, lane), h=h, g=g, lean=lean, sway=sway, steer=steer, look=look, phi=phi, wheel=d / R_WHEEL, v=v, kap=kap, stand=0 * U, right=1 + 0 * U, left=1 + 0 * U, drop=0 * U, torso=torso, nod=nod, work=0.45 + 0 * U, knee=0 * U, side=0 * U, back=0 * U, x=x, y=y, z=z)
_R = dict(A=_rider())
def ride(t, who='A'):
    """(the two lines never mix: each instant belongs to its picture's shot)"""
    r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def shut(f): return 0.25
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
KEYS = ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work', 'knee', 'side', 'back', 'lean')
def motion(ts, who='A'): r = ride(ts, who); return [dict(t=float(t), stay=0.70, **{k: float(r[k][i]) for k in KEYS}) for i, t in enumerate(ts)]
if __name__ == '__main__':
    json.dump(motion(instants()), open(os.path.join(sys.argv[1], 'data', 'motion.json'), 'w')); r = ride(np.arange(N + 1) / FPS); ph = r['phi']; print('strokes', [round(float(np.interp((k + 0.5) * math.pi, ph, np.arange(N + 1))), 1) for k in range(math.ceil(ph[0] / math.pi - 0.5), math.ceil(ph[-1] / math.pi - 0.5))]); print('turns', (ph[-1] - ph[0]) / math.pi, 'km/h', r['v'].mean() * 3.6, 'rpm', (ph[-1] - ph[0]) / 2 / math.pi / (N / FPS) * 60)
    for i in range(0, N, 24): print(i, r['pos'][i].round(2), 'heading', np.degrees(r['h'][i]).round(1), 'lean', np.degrees(r['lean'][i]).round(1), 'slope', r['g'][i].round(3))
