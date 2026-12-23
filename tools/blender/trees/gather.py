# gather.py <work dir> <new work dir> : last touches to the meshes of grow.py.
# 1. No leaf of a light mesh hangs in the air. It keeps the cards that cover the
# most, not the twigs that carry them: a spray at the end of a branch can be
# left alone, half a metre from all the others. Such a spray (or a small group
# of them) is moved against its nearest neighbour. Same cards, same triangles.
# 2. The spruce gets more light than grow.py counts, in both its meshes: its
# shelves are thin, and the light passes between them.
# The files that do not change are linked.
import os, sys
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

A, B = sys.argv[1], sys.argv[2]
# (m: a gap that shows, by kind)
GAP = {'spruce': 0.30, 'pine': 0.30, 'oak': 0.30, 'birch': 0.26, 'hornbeam': 0.13, 'box': 0.11}
# (powers, for the shares of the sun and for that of the sky)
LIFT = {'spruce': (0.65, 0.85)}
W = np.array([[a, b, 4 - a - b] for a in range(5) for b in range(5 - a)]) / 4.0


def join(a, b, n):
    return connected_components(coo_matrix((np.ones(len(a)), (a, b)), (n, n)), directed=False)


def groups(P, I, leaf, gap):
    """The pieces of the mesh, joined where they are closer than gap: for each
    triangle its group, and the points that stand for it."""
    _, same = np.unique(np.round(P, 4), axis=0, return_inverse=True)
    J = same.ravel()[I]
    part = join(np.r_[J[:, 0], J[:, 1]], np.r_[J[:, 1], J[:, 2]], J.max() + 1)[1][J[:, 0]]
    k = part.max() + 1
    c = np.zeros((k, 3))
    np.add.at(c, part, P[I].mean(1))
    c /= np.maximum(np.bincount(part, minlength=k), 1)[:, None]
    # (the picture of a card does not reach its edges)
    S = (P[I][:, None] * W[None, :, :, None]).sum(2)
    S = np.where(leaf[:, None, None], c[part][:, None] + (S - c[part][:, None]) * 0.8, S).reshape(-1, 3)
    of = np.repeat(part, len(W))
    q = cKDTree(S).query_pairs(gap, output_type='ndarray')
    lab = join(of[q[:, 0]], of[q[:, 1]], k)[1]
    return lab[part], S, lab[of]


def gather(z, gap):
    P, I = z['P'].astype(float), z['I'].reshape(-1, 3).astype(int)
    leaf = z['T'][I][:, :, 2].min(1) > 0.5
    moved, most = 0, 0.0
    for turn in range(6):
        g, S, of = groups(P, I, leaf, gap)
        size = np.bincount(g)
        small = [i for i in np.flatnonzero((size > 0) & (size <= 12)) if leaf[g == i].all()]
        done = 0
        for i in small:
            mine = S[of == i]
            d, at = cKDTree(S[of != i]).query(mine)
            j = d.argmin()
            if d[j] <= gap:
                continue
            step = (S[of != i][at[j]] - mine[j]) * (1 - 0.35 * gap / d[j])
            v = np.unique(I[g == i])
            P[v] += step
            S[of == i] += step
            done += 1
            most = max(most, float(np.linalg.norm(step)))
        moved += done
        if not done:
            break
    z['P'] = P.astype(np.float32)
    return moved, most


def lift(z, sun, sky):
    z['S'] = (np.clip(z['S'], 0, 1) ** sun).astype(np.float32)
    T = z['T'].copy()
    T[:, 0] = np.clip(T[:, 0], 0, 1) ** sky
    z['T'] = T


def save(name, z):
    """(in place of a link, never through it)"""
    path = os.path.join(B, name + '.npz')
    np.savez_compressed(path + '.new.npz', **z)
    os.replace(path + '.new.npz', path)


os.makedirs(B, exist_ok=True)
for f in sorted(os.listdir(A)):
    if f.endswith(('.npz', '.json')) and not os.path.lexists(os.path.join(B, f)):
        os.symlink(os.path.realpath(os.path.join(A, f)), os.path.join(B, f))
for kind, gap in GAP.items():
    z = dict(np.load(os.path.join(A, kind + '_1.npz')))
    moved, most = gather(z, gap)
    if kind in LIFT:
        full = dict(np.load(os.path.join(A, kind + '_0.npz')))
        lift(full, *LIFT[kind])
        lift(z, *LIFT[kind])
        save(kind + '_0', full)
    save(kind + '_1', z)
    print(f'{kind:9s} {moved:3d} groups moved, at most {most:.2f} m; {len(z["I"]) // 3} triangles; light {LIFT.get(kind, "as it is")}', flush=True)
