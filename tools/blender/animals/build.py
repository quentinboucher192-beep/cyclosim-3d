# python build.py <shape> <step in metres> <folder>: the skin of one animal, what grows
# where on it, how it bends, at each level -> <folder>/<shape>.npz
#   shape: cow, cowlie, sheep, sheeplie, marmot, marmotlie (on its four feet)
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import numpy as np
import scipy.sparse as sp
from scipy.spatial import cKDTree
import bpy
from sculpt import step, unit

ORDER = ['body', 'neck', 'nape', 'head', 'jaw', 'tail', 'switch', 'ear+', 'ear-', 'arm+', 'knee+', 'foot+', 'arm-', 'knee-', 'foot-', 'thigh+', 'hock+', 'toe+', 'thigh-', 'hock-', 'toe-']
LEVELS = {'cow': [6200, 2200, 720, 220], 'cowlie': [4600, 1700, 560, 180], 'sheep': [5200, 1900, 620, 190], 'sheeplie': [4000, 1500, 480, 150], 'marmot': [1700, 520, 160], 'marmotlie': [1700, 520, 160]}


def smooth(V, F, turns, a=.5, b=-.53, w=None):
    n = len(V)
    E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    M = sp.coo_matrix((np.ones(len(E) * 2), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), (n, n)).tocsr()
    M.data[:] = 1
    M = sp.diags(1 / np.maximum(np.asarray(M.sum(1)).ravel(), 1)) @ M
    w = 1 if w is None else w[:, None]
    for _ in range(turns):
        for k in (a, b):
            V = V + k * w * (M @ V - V)
    return V


def normals(V, F):
    c = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    N = np.zeros_like(V)
    for k in range(3):
        np.add.at(N, F[:, k], c)
    return unit(N)


def weights(P, M, lie, hide=None):
    """How much each point follows each bone (P: standing, in its final place)."""
    if hasattr(M, 'weights'):
        return M.weights(P, lie)
    x, y, z = P.T
    W = np.zeros((len(P), len(ORDER)))
    B = {k: np.array(v[0], float) for k, v in M.BONES.items()}
    # along the neck
    a, b = (np.array(p) for p in M.NECK['line'])
    d = (b - a) / np.linalg.norm(b - a)
    s = (P[:, :2] - a) @ d
    n1 = (B['nape'][:2] - a) @ d
    n2 = (b - a) @ d
    s0, s1, s2 = M.NECK['soft']
    k1, k2, k3 = step(-s0, s0, s), step(n1 - s1, n1 + s1, s), step(n2 - s2, n2 + s2, s)
    front = x > B['arm'][0] - s0 * 1.2
    # (the chest, below, stays between the legs)
    h = a[1]
    k1 = k1 * front * step(.50 * h, 1.10 * h, y + .75 * np.maximum(0, x - B['neck'][0] - .12 * h))
    k2, k3 = k2 * front, k3 * front
    legs = {}
    if not lie:
        for l, (u, m, f), wide in (('arm', ('arm', 'knee', 'foot'), M.SOFT[0]), ('thigh', ('thigh', 'hock', 'toe'), M.SOFT[1])):
            U, K, T = B[u], B[m], B[f]
            big = U[1] / .98  # (a cow: 1)
            near = 1 - step(.17 * big, .33 * big, np.abs(x - U[0]))
            top = 1 - step(U[1] - wide, U[1] + wide * .5, y)
            top = top * (near if l == 'arm' else (1 - step(U[0] + .10 * big, U[0] + .30 * big, x)))
            out = step(.0, .55, np.abs(z) / U[2])
            low = step(U[1] - wide * 2.6, U[1] - wide * 1.6, y)  # (the belly between the legs stays)
            top = top * (out * low + (1 - low)) * M.leg(P, l)
            knee = 1 - step(K[1] - M.SOFT[2], K[1] + M.SOFT[2], y)
            foot = 1 - step(T[1] - M.SOFT[2] * .5, T[1] + M.SOFT[2] * .5, y)
            legs[l] = top, knee, foot, (u, m, f)
    # the tail
    tl = M.tail(P)
    ts = step(B['switch'][1] - .12 * B['tail'][1], B['switch'][1] + .12 * B['tail'][1], y)
    for sgn, side in ((1, '+'), (-1, '-')):
        on = z * sgn > 0
        for l, (top, knee, foot, names) in legs.items():
            t = top * on * (1 - tl)
            for name, v in zip(names, (t * (1 - knee), t * knee * (1 - foot), t * knee * foot)):
                W[:, ORDER.index(name + side)] = v
    free = 1 - W.sum(1)
    W[:, 5], W[:, 6] = free * tl * ts, free * tl * (1 - ts)
    free = free * (1 - tl)
    W[:, 0] = free * (1 - k1)
    W[:, 1] = free * k1 * (1 - k2)
    W[:, 2] = free * k2 * (1 - k3) * k1
    jaw = M.jaw(P) * k3
    ear = M.ear(P) * k3
    W[:, 3] = free * k3 * (1 - jaw) * (1 - ear)
    W[:, 4] = free * k3 * jaw
    W[:, 7], W[:, 8] = free * k3 * ear * (z > 0), free * k3 * ear * (z < 0)
    i = np.argsort(-W, 1)[:, :3]
    w = np.take_along_axis(W, i, 1)
    w /= w.sum(1, keepdims=True)
    return i.astype(np.uint8), w[:, :2]


def fewer(V, F, want, keep):
    """The same skin with fewer triangles; keep: 0..1, where they stay fine."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new('a')
    me.from_pydata(V.tolist(), [], F.tolist())
    o = bpy.data.objects.new('a', me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    g = o.vertex_groups.new(name='k')
    q = np.round(keep * 10).astype(int)
    for v in range(1, 11):
        i = np.flatnonzero(q == v)
        if len(i):
            g.add(i.tolist(), v / 10, 'REPLACE')
    m = o.modifiers.new('d', 'DECIMATE')
    m.ratio = want / len(F)
    m.vertex_group, m.vertex_group_factor, m.invert_vertex_group = 'k', 1.5, True
    m.use_collapse_triangulate = True
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    P = np.empty(len(e.vertices) * 3, np.float32)
    e.vertices.foreach_get('co', P)
    e.calc_loop_triangles()
    I = np.empty(len(e.loop_triangles) * 3, np.int32)
    e.loop_triangles.foreach_get('vertices', I)
    return P.reshape(-1, 3).astype(float), I.reshape(-1, 3)


def cache_order(P, F):
    """Triangles by neighbourhood, points in the order they are first used."""
    n = len(P)
    adj = [[] for _ in range(n)]
    for i, t in enumerate(F):
        for v in t:
            adj[v].append(i)
    done = np.zeros(len(F), bool)
    out, fifo = [], []
    seed = 0
    while len(out) < len(F):
        pick = -1
        for v in reversed(fifo):
            c = [i for i in adj[v] if not done[i]]
            if c:
                pick = max(c, key=lambda i: sum(u in fifo for u in F[i]))
                break
        if pick < 0:
            while done[seed]:
                seed += 1
            pick = seed
        done[pick] = True
        out.append(pick)
        for v in F[pick]:
            if v in fifo:
                fifo.remove(v)
            fifo.append(v)
        fifo = fifo[-16:]
    F = F[out]
    first = {}
    for v in F.ravel():
        first.setdefault(int(v), len(first))
    order = np.array(list(first))
    return P[order], np.vectorize(first.get)(F), order


def make(shape, size, folder):
    lie = shape.endswith('lie')
    M = importlib.import_module(shape[:-3] if lie else shape)
    t0 = time.time()
    b = M.lying() if lie else M.body()
    lo, hi = M.BOX
    if lie:
        hi = [hi[0], hi[1] - M.DOWN, hi[2]]
    V, F = b.skin(lo, hi, size)
    # (the biggest piece only)
    n, lab = sp.csgraph.connected_components(sp.coo_matrix((np.ones(len(F) * 2), (np.r_[F[:, 0], F[:, 1]], np.r_[F[:, 1], F[:, 2]])), (len(V),) * 2), False)
    if n > 1:
        big = np.argmax(np.bincount(lab))
        k = lab == big
        F = F[k[F[:, 0]]]
        V, F = V[k], (np.cumsum(k) - 1)[F]
    N0 = b.normal(V, size)
    ao = b.open(V, N0, M.REACH)
    fixed, coat, dark, white, p1, p2 = M.marks(V, b, lie)
    stiff = 1 - .85 * (1 - coat)
    V = smooth(V, F, M.TURNS, w=stiff)
    P = M.place(V) if hasattr(M, 'place') else V.copy()
    N = normals(P, F)
    R = P + [0, M.DOWN, 0] if lie else P
    keep = M.keep(R)
    print(shape, len(V), n, 'pieces', round(time.time() - t0), 's', flush=True)
    A = np.concatenate([fixed, coat[:, None], ao[:, None], dark[:, None], white[:, None], p1[:, None], p2[:, None]], 1)
    out = {}
    src, k = (P, F), keep
    for l, want in enumerate(LEVELS[shape]):
        Q, I = fewer(*src, want, k)
        Q, I, _ = cache_order(Q, I)
        d, j = cKDTree(P).query(Q, k=6 if l < 2 else 24)
        g = 1 / (d + size * .5)
        g /= g.sum(1, keepdims=True)
        a = (A[j] * g[..., None]).sum(1)
        nn = unit((N[j] * g[..., None]).sum(1))
        for name, v in dict(p=Q, i=I, n=nn, a=a).items():
            out[f'{name}{l}'] = v
        print(l, len(Q), len(I))
    np.savez(os.path.join(folder, shape + '.npz'), **out)
    print(round(time.time() - t0), 's')


if __name__ == '__main__':
    make(sys.argv[1], float(sys.argv[2]), sys.argv[3])
