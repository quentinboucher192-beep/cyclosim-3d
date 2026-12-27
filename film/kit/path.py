"""Where the rider is at each instant: the pass road between its walls of snow, the climb, the last push out of the shadow.
Units: metres, seconds; Z up; s along the road, d to the right of its middle."""
import math, json, sys, os, numpy as np
from scipy.ndimage import gaussian_filter1d as soft
FPS, N = 24, 320
R_WHEEL = 0.336; BASE = 0.985
CUTS = (0, 84, 144, 226)
SHOTS = [(0, 84), (84, 60), (144, 82), (226, 94)]
V0 = 17.6 / 3.6; HALF = 2.75; DS = 0.05; GRADE = 0.068
def _build():
    s = np.arange(-1500, 1500, DS); q = lambda a, b, r, m=14: np.clip(np.minimum((s - a) / m, (b - s) / m), 0, 1) / r      # curvature: to the left positive
    k = q(-150, -20, 130.0) - q(2, 46, 120.0) + q(84, 170, 150.0, 25); h = math.pi / 2 + np.cumsum(k) * DS; h -= np.interp(0, s, h) - math.pi / 2; x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS; x -= np.interp(0, s, x); y -= np.interp(0, s, y)
    g = GRADE - 0.030 * np.clip((s - 58) / 40, 0, 1) + 0.006 * np.sin(s / 21); z = np.cumsum(g) * DS; z -= np.interp(0, s, z); return dict(s=s, x=x, y=y, z=z, h=h, k=k, g=g, bank=0 * s)
ROAD = _build()
def road(s, *names): return [np.interp(s, ROAD['s'], ROAD[n]) for n in names]
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def place(s, d):
    x, y, z, h = road(s, 'x', 'y', 'z', 'h'); return np.stack([x + np.sin(h) * d, y - np.cos(h) * d, z + 0 * d], -1)
def blur(a, sec, step): return soft(a, sec / step, mode='nearest')
U = np.arange(-2.0, 16.0, 1 / 960); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
STEP = 10.0      # a stroke every 10 pictures (72 turns a minute): 320 pictures are 32 strokes
RIDERS = {'A': dict(model='titane', size=1.0)}
UP, DOWN = (148, 162), (236, 256)      # out of the saddle, down again
def _rider(w):
    st = 1 / 960; stand = bump(*UP, *DOWN); lane = 0.42 + 0.10 * np.sin(U * 0.8) + 0.05 * np.sin(U * 2.1 + 1) - 0.25 * S(150, 230); v = V0 * (1 + 0.05 * stand + 0.018 * np.sin(2 * math.pi * (FR - 6) / STEP)); s = np.cumsum(v) * st; s -= np.interp(0, U, s); cad = math.pi * (FR - 5.0) / STEP + math.pi / 2
    look = 0.05 * np.sin(U * 1.1) + 0.16 * bump(92, 104, 120, 134) - 0.50 * bump(196, 206, 214, 224) + 0.60 * bump(272, 288, 330, 360); nod = 0.06 + 0.05 * np.sin(2 * math.pi * FR / (2 * STEP) + 0.6) * (0.4 + 0.6 * stand) - 0.16 * bump(196, 208, 214, 226) + 0.05 * bump(150, 170, 190, 200) - 0.20 * bump(262, 284, 330, 360); torso = 41 + 1.3 * np.sin(U * 0.9) + 2.0 * stand + 4 * S(262, 292) * (1 - S(330, 360))
    p = place(s, lane); dp = np.gradient(p, st, axis=0); hv = np.hypot(dp[:, 0], dp[:, 1]); dist = np.cumsum(np.linalg.norm(dp, axis=1)) * st; h = np.unwrap(np.arctan2(dp[:, 1], dp[:, 0])); yaw = blur(np.gradient(h, st), 0.12, st); kap = yaw / hv
    amp = 0.012 + 0.115 * stand; sway = -amp * np.sin(cad + 0.12); lean = blur(np.arctan(hv * yaw / 9.81), 0.08, st) + 0.004 * np.sin(cad + 0.5); steer = np.arctan(BASE * kap) + (0.010 + 0.022 * stand) * np.sin(cad + 0.9)
    hand = 1.0 + 1.0 * bump(262, 278, 400, 420) * 0; o = dict(s=s, off=lane, h=h, g=dp[:, 2] / hv, lean=lean, sway=sway, steer=steer, look=look, phi=cad, wheel=dist / R_WHEEL, v=hv, stand=stand, right=hand, left=hand, drop=0 * U, torso=torso, nod=nod, work=1.8 + 0.6 * stand, heave=0 * U)
    o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); return o
_R = {k: _rider(k) for k in RIDERS}
def ride(t, who='A'): r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def motion(ts, who): r = ride(ts, who); return [dict(t=float(t), stay=0.70, **{k: float(r[k][i]) for k in ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work', 'heave')}) for i, t in enumerate(ts)]
def shut(f): return 0.25 if f < CUTS[1] else 0.15 if f < CUTS[2] else 0.25     # half the time the shutter is open, in pictures
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
def strokes(who='A'):
    ph = _R[who]['phi']; k = np.arange(math.ceil((np.interp(0, U, ph) - math.pi / 2) / math.pi - 1e-6), math.floor((np.interp(N / FPS, U, ph) - math.pi / 2) / math.pi - 1e-6) + 1); return [round(float(x), 1) for x in np.interp(k * math.pi + math.pi / 2, ph, FR)]
# lumps that let go of the top of the right wall and run down it: first picture, place along the road
FALLS = [(150.0, 27.3), (171.0, 31.4)]
if __name__ == '__main__':
    D = sys.argv[1]
    for w in RIDERS: os.makedirs(f'{D}/{w}', exist_ok=True); json.dump(motion(instants(), w), open(f'{D}/{w}/motion.json', 'w'))
    print('strokes', strokes())
    for f in range(0, N + 1, 20): r = ride(np.array([f / 24])); print(f, f"s {r['s'][0]:.1f} d {r['off'][0]:.2f}", 'place', r['pos'][0].round(1), 'heading', (math.degrees(r['h'][0]) - 90).__round__(1))
