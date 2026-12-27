"""Where the back of the near shoulder of the tired one is, seen from the bike of the one who taps it: written into data/motion.json (after the bake of data2).  blender-venv python tap.py <folder>"""
import sys, json, math, numpy as np, bpy; bpy.ops.wm.read_factory_settings(use_empty=True); sys.path.insert(0, 'kit'); D = sys.argv[1]; sys.argv = ['x']
import path, scene; from path import ride, instants; from rider import Rider, TO_B, B4
T = instants(); F = T * path.FPS; A, B = ride(T, 'A'), ride(T, 'R'); Z = np.eye(4); Z[2, 3] = -0.09; q = Rider(f'{D}/data2', f'{D}/kit/rider2', 0); J = np.array(json.load(open(f'{D}/data2/joints.json'))) @ TO_B.T
f = path.TAP; X, N = q.bend('fabric', 3 * f + 1); sh = J[f, 1, 4]; hip = J[f, :, 2].mean(0); ax = sh - hip; ax[0] = 0; ax /= np.linalg.norm(ax); bk = np.array([0, -ax[2], ax[1]]); inn = np.array([-np.sign(sh[0]), 0, 0]) * -1.0 * -1.0
p0 = sh + inn * path.SPOT[0] - ax * path.SPOT[1]; r = X - p0; flat = r - (r @ bk)[:, None] * bk; pick = np.nonzero((np.linalg.norm(flat, axis=1) < 0.035) & (N @ bk > 0.4) & (r @ bk > -0.02))[0]; print('patch', len(pick), 'shoulder', sh.round(3), 'patch at', X[pick].mean(0).round(3), 'normal', N[pick].mean(0).round(2), 'back', bk.round(2), 'inwards', inn)
m = json.load(open(f'{D}/data/motion.json')); L = lambda v: (v @ TO_B).tolist(); far = []
for j, o in enumerate(m):
    if o['tap'] <= 0: continue
    X, N = q.bend('fabric', j); p = X[pick].mean(0); n = N[pick].mean(0); n /= np.linalg.norm(n); M = np.linalg.inv(scene.bike_matrix(A, j) @ Z) @ scene.bike_matrix(B, j) @ Z; p = M[:3, :3] @ p + M[:3, 3]; n = M[:3, :3] @ n; z = M[:3, :3] @ (inn * math.cos(path.SKEW) + ax * math.sin(path.SKEW))
    o['aim'], o['normal'], o['across'] = L(p), L(n), L(z)
    if j % 9 == 1: far.append((round(F[j]), p.round(3).tolist()))
json.dump(m, open(f'{D}/data/motion.json', 'w')); print('its place seen from the other bike (right, forward, up)', far)
