# masses.py <assets dir> : last of all, after pack.py. Changes trees.glb in place.
# From close by too, a crown is made of boughs: the top of each one and its side
# toward the sun are lit, and there is a dark gap before the next one. The shares
# of the sun and of the sky that grow.py gives to the points of a mesh come from
# the whole crown and change too slowly to show it (sunmap.py has the same story for the
# pictures of the trees). Here each point of the leaves learns what the leaves just
# above it, toward each sun, take from it; only what differs from the leaves around it
# is added, so that a tree stays as bright as it was. Same points, same triangles,
# same bytes: nothing more to draw.
import sys, os, json, struct
import numpy as np

SUNS = np.array([[1, 0.7, 0], [0, 0.7, 1], [-1, 0.7, 0], [0, 0.7, -1]], np.float32)
UP = np.array([0, 1, 0], np.float32)
# how much of it: sun, sky; the size of a bough (m)
MORE = {'pine': (0.9, 0.8, 1.1), 'oak': (2.6, 2.2, 1.6), 'birch': (1.8, 1.5, 1.2), 'hornbeam': (1.7, 1.4, 0.65), 'box': (1.4, 1.0, 0.5)}
SIZE = {5126: '<f4', 5120: 'i1', 5121: 'u1', 5123: '<u2'}
seen_as = lambda s: np.clip(s * (0.62 + 0.62 * s), 0, 1)  # leafSeen() in trees3d.js


def parts(I, n):
    """The number of the card of each point."""
    lab = np.arange(n)
    while True:
        low = lab[I].min(1)
        new = lab.copy()
        for c in range(3):
            np.minimum.at(new, I[:, c], low)
        if (new == lab).all():
            return lab
        lab = new


def cards(P, I):
    """Middle and surface of each card."""
    lab = parts(I, len(P))[I[:, 0]]
    a = np.linalg.norm(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]), axis=1) / 2
    _, k = np.unique(lab, return_inverse=True)
    A = np.bincount(k, a)
    return np.stack([np.bincount(k, a * P[I].mean(1)[:, c]) for c in range(3)], 1) / np.maximum(A, 1e-9)[:, None], A


def blocks(n, k=512):
    return (slice(i, min(i + k, n)) for i in range(0, n, k))


def shade(P, C, A, d, size):
    """What the cards of the same bough take from the light that comes from d."""
    d = d / np.linalg.norm(d)
    out = np.zeros(len(P), np.float32)
    for b in blocks(len(P)):
        v = C[None] - P[b, None]
        t = v @ d
        r2 = (v ** 2).sum(-1) - t * t
        w = np.exp(-r2 / (2 * (0.33 * size) ** 2)) * np.clip((t - 0.12 * size) / (0.2 * size), 0, 1) * np.clip((2.0 * size - t) / (0.6 * size), 0, 1)
        out[b] = w @ A
    return out


def around(P, X, r):
    out = np.zeros_like(X)
    for b in blocks(len(P)):
        w = np.exp(-((P[None] - P[b, None]) ** 2).sum(-1) / (2 * r * r))
        out[b] = w @ X / w.sum(1, keepdims=True)
    return out


def as_much(new, old, f):
    """new, moved so that f of it has the mean of f(old)."""
    lo, hi = -0.6, 0.6
    for _ in range(20):
        z = (lo + hi) / 2
        lo, hi = (z, hi) if f(np.clip(new + z, 0, 1)).mean() < f(old).mean() else (lo, z)
    return np.clip(new + z, 0, 1)


def main(out):
    path = os.path.join(out, 'trees.glb')
    buf = bytearray(open(path, 'rb').read())
    n = struct.unpack('<I', buf[12:16])[0]
    js, base = json.loads(buf[20:20 + n]), 28 + n
    if js['asset'].get('extras', {}).get('masses'):
        sys.exit('trees.glb has them already')

    def view(i):
        a = js['accessors'][i]
        v, t = js['bufferViews'][a['bufferView']], np.dtype(SIZE[a['componentType']])
        w = int(a['type'][-1]) if a['type'] != 'SCALAR' else 1
        step = v.get('byteStride', t.itemsize * w)
        return np.ndarray((a['count'], w), t, buf, base + v.get('byteOffset', 0) + a.get('byteOffset', 0), (step, t.itemsize))
    prim = {m['name']: m['primitives'][0] for m in js['meshes']}
    for kind, (sun, sky, size) in MORE.items():
        C = A = None
        for lod in '01':
            p = prim[kind + '_' + lod]
            at = p['attributes']
            P, T, S, I = view(at['POSITION']), view(at['_TREE']), view(at['_SUN']), view(p['indices']).reshape(-1, 3).astype(int)
            leaf = T[:, 2] > 178  # (not the plants at the foot)
            if lod == '0':
                C, A = cards(P, I[leaf[I].all(1)])
            Q = P[leaf].copy()
            D = np.stack([shade(Q, C, A, d, size) for d in [*SUNS, UP]], 1)
            L = np.exp(-D / np.median(D, 0))
            L = around(Q, L, 0.22 * size) - around(Q, L, 1.1 * size)
            s0, o0 = S[leaf] / 255.0, T[leaf, 0] / 255.0
            s1 = np.stack([as_much(s0[:, j] + sun * L[:, j], s0[:, j], seen_as) for j in range(4)], 1)
            o1 = as_much(o0 + sky * (0.6 * L[:, 4] + 0.4 * L[:, :4].mean(1)), o0, lambda x: x)
            S[leaf], T[leaf, 0] = np.round(s1 * 255).astype(np.uint8), np.round(o1 * 255).astype(np.uint8)
            print(f'{kind}_{lod}: {leaf.sum()} points, {len(A)} cards; spread of the difference {L.std(0).round(2)}; sun {s0.std():.2f} -> {s1.std():.2f}, sky {o0.std():.2f} -> {o1.std():.2f}', flush=True)
    js['asset']['extras'] = {'masses': 1}
    j = json.dumps(js, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    with open(path + '.new', 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(buf) - base))
        f.write(struct.pack('<II', len(j), 0x4E4F534A) + j)
        f.write(struct.pack('<II', len(buf) - base, 0x004E4942) + bytes(buf[base:]))
    os.replace(path + '.new', path)


if __name__ == '__main__':
    main(sys.argv[1])
