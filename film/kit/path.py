"""Down the corniche: the road, the speed, the brakes, the bend, the leaning, who looks where.
Units: metres, seconds; Y forward at s 0, Z up; d to the right of the middle of the road (the side of the sea)."""
import math, json, sys, os, numpy as np
FPS, N = 24, 342
R_WHEEL = 0.336; BASE = 0.985; HALF = 2.9; DS = 0.05
CUTS = (0, 78, 134, 240); SHOTS = [(a, b - a) for a, b in zip(CUTS, CUTS[1:] + (N,))]
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def blur(a, sec, step): n = max(1, int(3 * sec / step)); w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sec) ** 2); return np.convolve(np.pad(a, n, 'edge'), w / w.sum(), 'valid')
# ---- the road: along the cliff with two soft bends, a hairpin to the right, then back below, towards the light
BEND, RC, TURN, EASE = 87.0, 12.6, math.radians(166), 9.0
def _build():
    s = np.arange(-420, 520, DS); L = RC * TURN - EASE; hair = np.clip(np.minimum((s - BEND) / EASE, (BEND + L + 2 * EASE - s) / EASE), 0, 1); hair = hair * hair * (3 - 2 * hair) / RC; K1 = BEND + L + 2 * EASE
    win = lambda a, b, e: np.clip(np.minimum((s - a) / e, (b - s) / e), 0, 1)
    k = -hair + win(-30, 34, 22) / 150 - win(30, 78, 16) / 190 + win(-150, -40, 25) / 200 - win(-300, -170, 25) / 130 - win(K1 + 14, K1 + 74, 22) / 230 + win(K1 + 74, K1 + 170, 25) / 130 - win(K1 + 190, K1 + 330, 25) / 170
    h = math.pi / 2 + np.cumsum(k) * DS; h -= np.interp(0, s, h) - math.pi / 2; x = np.cumsum(np.cos(h)) * DS; y = np.cumsum(np.sin(h)) * DS; x -= np.interp(0, s, x); y -= np.interp(0, s, y)
    g = -0.066 + 0.004 * np.sin(s / 19.0) + 0.020 * np.clip(hair * RC, 0, 1); z = np.cumsum(g) * DS; z -= np.interp(0, s, z); return dict(s=s, x=x, y=y, z=z, h=h, k=k, g=g, bank=-0.055 * np.clip(hair * RC, 0, 1))
ROAD = _build()
def road(s, *names): return [np.interp(s, ROAD['s'], ROAD[n]) for n in names]
def place(s, d): x, y, z, h, b = road(s, 'x', 'y', 'z', 'h', 'bank'); return np.stack([x + np.sin(h) * d, y - np.cos(h) * d, z + b * d], -1)
U = np.arange(-2.0, 17.0, 1 / 960); FR = U * FPS; S = lambda a, b: smooth(a, b, FR); bump = lambda a, b, c, d: S(a, b) - S(c, d)
SPIN, COAST, LEVEL, PUSH = 36, 50, 62, 228      # last turns of the cranks; cranks level; ...; first push out of the bend
def _phase(v, last):
    st = U[1] - U[0]; w = v / (9.55 - 2.55 * S(120, 200) + last * S(236, 334)) * 2 * math.pi * (1 - S(SPIN, COAST) + S(PUSH, PUSH + 9)) + (math.pi / 2) * np.gradient(S(124, 142), st); c = np.cumsum(w) * st; return c + 1.5 * math.pi - np.interp(LEVEL / FPS, U, c)
def _rider():
    st = U[1] - U[0]; at = lambda f, a: np.interp(f / FPS, U, a); v = 16.7 + 1.2 * S(-6, 70) - 8.05 * (0.55 * S(82, 146) + 0.45 * S(86, 137)) + 4.75 * S(222, 336)
    lo, hi = 0.2, 3.2; f = lambda q: (lambda c: (at(N, c) - at(0, c)) / math.pi)(_phase(v, q)); want = round(f(1.4))      # (the gear at the end: chosen so that the last picture leads to the first)
    for _ in range(50): q = (lo + hi) / 2; lo, hi = (q, hi) if f(q) > want else (lo, q)
    cad = _phase(v, q); ped = 1 - S(SPIN, COAST) + S(PUSH, PUSH + 9); stand = bump(PUSH - 2, PUSH + 12, 312, 330); v = v * (1 + (0.006 + 0.016 * stand) * ped * np.sin(2 * cad - 0.5)); s = np.cumsum(v / np.sqrt(1 + 0.066 ** 2)) * st; s -= at(0, s)
    mid = BEND + (RC * TURN + EASE) / 2; lane = 0.75 - 0.75 * smooth(48, BEND - 1, s) + 1.45 * smooth(BEND - 4, mid + 1, s) - 1.35 * smooth(mid + 1, mid + 27, s) + 0.65 * smooth(mid + 30, mid + 60, s) + 0.03 * np.sin(U * 1.3)
    p = place(s, lane); dp = np.gradient(p, st, axis=0); hv = np.hypot(dp[:, 0], dp[:, 1]); d = np.cumsum(np.linalg.norm(dp, axis=1)) * st; h = np.unwrap(np.arctan2(dp[:, 1], dp[:, 0])); yaw = blur(np.gradient(h, st), 0.12, st); kap = yaw / hv; lean = blur(np.arctan(hv * yaw / 9.81), 0.08, st)
    sway = -(0.010 * ped + 0.115 * stand) * np.sin(cad + 0.12); steer = np.arctan(BASE * kap) + (0.004 * ped + 0.024 * stand) * np.sin(cad + 0.9); bend = smooth(-0.12, -0.55, lean); calm = 1 - bend
    look = calm * (0.05 * np.sin(U * 1.1 + 0.6) + 0.02 * np.sin(U * 2.7)) - 0.62 * bump(112, 130, 206, 236) - 0.10 * bump(100, 112, 128, 140); tuck = bump(38, 58, 82, 94); brake = bump(84, 96, 132, 150)
    torso = 28.5 - 8.0 * tuck + 3.5 * brake + 1.5 * bend + 2.0 * stand + 0.5 * np.sin(U * 0.9); nod = 0.0 + 0.10 * tuck - 0.02 * brake + 0.025 * np.sin(U * 1.45 + 2)
    o = dict(s=s, off=lane, h=h, g=dp[:, 2] / hv, lean=lean, sway=sway, steer=steer, look=look, phi=cad, wheel=d / R_WHEEL, v=v, kap=kap, stand=stand, right=0 * U, left=0 * U, drop=1 + 0 * U, torso=torso, nod=nod, work=0.9 * ped, knee=1.0 * bump(126, 146, 212, 230), side=-0.030 * bend, back=-0.016 * tuck - 0.034 * brake, tuck=tuck, brake=brake)
    o.update(x=p[:, 0], y=p[:, 1], z=p[:, 2]); return o
_R = dict(A=_rider())
def ride(t, who='A'): r = {k: np.interp(t, U, a) for k, a in _R[who].items()}; r['pos'] = np.stack([r.pop('x'), r.pop('y'), r.pop('z')], -1); return r
def when(frame, k=0.0): return (frame + k) / FPS
def shut(f): return 0.16 if CUTS[1] <= f < CUTS[2] else 0.25
SHUT = 0.25
def instants(): return np.array([when(f, k * shut(f)) for f in range(N) for k in (-1, 0, 1)])
KEYS = ('phi', 'wheel', 'sway', 'steer', 'look', 'torso', 'nod', 'stand', 'right', 'left', 'drop', 'work', 'knee', 'side', 'back', 'lean')
def motion(ts, who='A'): r = ride(ts, who); return [dict(t=float(t), stay=0.70, **{k: float(r[k][i]) for k in KEYS}) for i, t in enumerate(ts)]
def strokes():
    ph = _R['A']['phi']; a, b = (np.interp(q, FR, ph) / math.pi - 0.5 for q in (0, N)); return [round(float(np.interp((k + 0.5) * math.pi, ph + 1e-6 * FR, FR)), 1) for k in range(math.ceil(a), math.ceil(b)) if not (SPIN + 9 < np.interp((k + 0.5) * math.pi, ph + 1e-6 * FR, FR) < PUSH)]
if __name__ == '__main__':
    json.dump(motion(instants()), open(os.path.join(sys.argv[1], 'data', 'motion.json'), 'w')); r = ride(np.arange(N) / FPS); print('strokes', strokes())
    for i in range(0, N, 12): print(i, 's', r['s'][i].round(1), 'd', r['off'][i].round(2), 'km/h', (r['v'][i] * 3.6).round(1), 'lean', np.degrees(r['lean'][i]).round(1), 'radius', round(float(1 / max(1e-3, abs(r['kap'][i]))), 1), 'brake g', round(float((r['v'][max(i - 3, 0)] - r['v'][min(i + 3, N - 1)]) * 4 / 9.81), 2), 'crank', (np.degrees(r['phi'][i]) % 360).round(0))
