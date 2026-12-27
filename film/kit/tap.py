"""Where the shoulder of the tired one is, seen from the bike of the one who passes: written into data/motion.json (after the bake of data2).  tap.py <folder>"""
import sys, json, math, numpy as np; import path; from path import ride, instants, HALF
D = sys.argv[1]; T = instants(); A, B = ride(T, 'A'), ride(T, 'R'); B4 = np.array([[-1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, 0], [0, 0, 0, 1.0]]); Z = np.eye(4); Z[1, 3] = -0.09
def bike_matrix(r, j):      # (the same as in scene.py)
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.012 * (1 - min(1, abs(r['off'][j]) / HALF)); return M
J = np.array([[a[1][4]] for a in json.load(open(f'{D}/data2/joints.json'))])[:, 0]      # (the left shoulder, middle of each picture)
m = json.load(open(f'{D}/data/motion.json')); f0 = np.arange(path.N) / path.FPS; far = []
for j, o in enumerate(m):
    if o['tap'] <= 0: continue
    p = np.array([np.interp(T[j], f0, J[:, k]) for k in range(3)]); q = np.linalg.inv(bike_matrix(A, j) @ Z @ B4) @ bike_matrix(B, j) @ Z @ B4 @ np.append(p, 1); f = T[j] * path.FPS
    o['aim'] = [float(q[0]) + 0.015, float(q[1]) + 0.072, float(q[2]) - 0.02]; u = (f - path.HAND[1]) / (path.HAND[2] - path.HAND[1]); o['lift'] = 0.045 * abs(math.sin(2 * math.pi * u)) if 0 < u < 1 else 0.0      # (two light pats)
    if j % 12 == 1: far.append((round(f, 1), np.round(o['aim'], 2).tolist()))
json.dump(m, open(f'{D}/data/motion.json', 'w')); print('shoulder seen from the other bike', far)
