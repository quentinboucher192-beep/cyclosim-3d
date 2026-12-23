# raster.py: draws the tree meshes without a graphics card (z-buffer, cut-out
# leaves): for the pictures of the distant trees (impostor.py), to choose and
# to calibrate the light meshes (grow.py), and for previews. It reads the
# textures and lights the leaves exactly like the shaders of trees3d.js do.
import os, json, math, functools
import numpy as np
import numba as nb
from plant import turning

LEAF_CUT = 0.5


@nb.njit(fastmath=True, cache=True)
def fill(X, Y, Z, U, leaf, I, keep, alpha, num, W, H, cut):
    """Nearest triangle and barycentric coordinates for every sample. keep:
    share of the leaves of each triangle that are there, by their number."""
    zb = np.full((H, W), -1e9, np.float32)
    tri = np.full((H, W), -1, np.int32)
    b1 = np.zeros((H, W), np.float32)
    b2 = np.zeros((H, W), np.float32)
    ah, aw = alpha.shape
    for t in range(I.shape[0]):
        a, b, c = I[t, 0], I[t, 1], I[t, 2]
        x0, y0, x1, y1, x2, y2 = X[a], Y[a], X[b], Y[b], X[c], Y[c]
        d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(d) < 1e-9:
            continue
        xa, xb = int(max(0, np.floor(min(x0, x1, x2)))), int(min(W - 1, np.ceil(max(x0, x1, x2))))
        ya, yb = int(max(0, np.floor(min(y0, y1, y2)))), int(min(H - 1, np.ceil(max(y0, y1, y2))))
        inv = 1.0 / d
        lf = leaf[a]
        for j in range(ya, yb + 1):
            py = j + 0.5
            for i in range(xa, xb + 1):
                px = i + 0.5
                v = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) * inv
                w = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) * inv
                if v < 0 or w < 0 or v + w > 1:
                    continue
                z = Z[a] + (Z[b] - Z[a]) * v + (Z[c] - Z[a]) * w
                if z <= zb[j, i]:
                    continue
                if lf:
                    uu = U[a, 0] + (U[b, 0] - U[a, 0]) * v + (U[c, 0] - U[a, 0]) * w
                    vv = U[a, 1] + (U[b, 1] - U[a, 1]) * v + (U[c, 1] - U[a, 1]) * w
                    # bilinear alpha
                    fx, fy = uu * aw - 0.5, (1 - vv) * ah - 0.5
                    ix, iy = int(np.floor(fx)), int(np.floor(fy))
                    if ix < 0 or iy < 0 or ix >= aw - 1 or iy >= ah - 1:
                        continue
                    fx -= ix
                    fy -= iy
                    al = (alpha[iy, ix] * (1 - fx) + alpha[iy, ix + 1] * fx) * (1 - fy) + (alpha[iy + 1, ix] * (1 - fx) + alpha[iy + 1, ix + 1] * fx) * fy
                    if al < cut or (keep[t] < 1 and (num[iy, ix] - 0.35) / 0.65 >= keep[t]):
                        continue
                zb[j, i] = z
                tri[j, i] = t
                b1[j, i] = v
                b2[j, i] = w
    return zb, tri, b1, b2


def bilinear(img, x, y, wrap=None):
    """img (H, W, C); x, y in pixels (centres at +0.5)."""
    H, W = img.shape[:2]
    fx, fy = x - 0.5, y - 0.5
    ix, iy = np.floor(fx).astype(int), np.floor(fy).astype(int)
    fx, fy = (fx - ix)[:, None], (fy - iy)[:, None]
    cx = (lambda i: np.clip(i, 0, W - 1)) if wrap is None else wrap[0]
    cy = (lambda i: np.clip(i, 0, H - 1)) if wrap is None else wrap[1]
    a, b, c, d = img[cy(iy), cx(ix)], img[cy(iy), cx(ix + 1)], img[cy(iy + 1), cx(ix)], img[cy(iy + 1), cx(ix + 1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


TWIG = np.array([0.095, 0.068, 0.052])
ORANGE, GREY = np.array([1.80, 1.34, 0.92]), np.array([0.80, 1.00, 1.10])
MOSS = np.array([0.52, 0.64, 0.34])


def ramp(a, b, x):
    """GLSL's smoothstep."""
    q = np.clip((x - a) / (b - a), 0, 1)
    return q * q * (3 - 2 * q)


def wood_colour(bark, U, T, P):
    """Colour and tilt of the bark at some points (the same as MESH_MAP)."""
    bh, bw = bark['col'].shape[:2]
    cw = bw // 4
    c = np.round(T[:, 2] * 255).astype(int) * (T[:, 2] <= 0.5)
    ux, vy = (U[:, 0] * 8 % 1.0) * cw, (1 - U[:, 1] * 8 % 1.0) * bh
    wrap = (lambda i: c * cw + i % cw, lambda i: i % bh)
    bc, bn = bilinear(bark['col'], ux, vy, wrap), bilinear(bark['nrm'], ux, vy, wrap)
    tw = T[:, 3:4]
    bc = np.where((c == 1)[:, None], bc * (ORANGE * (1 - tw) + GREY * tw), TWIG * (1 - tw) + bc * tw)
    # the foot of the trunk: damp, with moss; the white of the birch gives way
    # to the rough, dark bark of an old trunk, first in cracks, then all over
    bx, by = U[:, 0] * 8 * math.tau, U[:, 1] * 8 * math.tau
    low = P[:, 1] + 0.10 * np.sin(bx * 2 + 0.7) + 0.07 * np.sin(bx * 5 + by * 3)
    birch = c == 3
    rough = (lambda i: 2 * cw + i % cw, wrap[1])
    oc = bilinear(bark['col'], ux, vy, rough)
    old = (birch * ramp(-0.12, 0.12, 0.34 - 0.52 * low + (0.15 - oc[:, 1]) * 1.6))[:, None]
    damp = (~birch * (1 - ramp(0.05, 0.85, low)))[:, None]
    bc = (bc * (1 - old) + oc * 0.62 * old) * (1 + (MOSS - 1) * damp)
    bn = bn * (1 - old) + bilinear(bark['nrm'], ux, vy, rough) * old
    return bc, bn


@functools.lru_cache(1)
def textures(work):
    c, b = np.load(os.path.join(work, 'cards.npz')), np.load(os.path.join(work, 'bark.npz'))
    return {k: c[k].astype(np.float32) for k in ('col', 'alpha', 'nrm')}, {k: b[k].astype(np.float32) for k in ('col', 'nrm')}


class Tree:
    def __init__(self, work, name=None, lod=0, mesh=None):
        z = mesh or np.load(os.path.join(work, f'{name}_{lod}.npz'))
        self.P, self.N, self.U, self.T, self.S = (z[k].astype(np.float32) for k in 'PNUTS')
        self.I = z['I'].reshape(-1, 3).astype(np.int64)
        self.cards, self.bark = textures(work)
        self.leaf = self.T[:, 2] > 0.5
        a, b, c = (self.P[self.I[:, k]] for k in range(3))
        n = np.cross(b - a, c - a)
        self.tri_n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        self.card = self.leaf[self.I[:, 0]]
        self.turn = turning(self.T[self.I[:, 0], 2])

    def draw(self, right, up, back, window, W, H, cut=LEAF_CUT, edge=None):
        """The leaves of a card seen edge-on go one after the other, as in the
        shader (edge: all at once, under this sine)."""
        x0, y0, x1, y1 = window
        f = np.abs(self.tri_n @ np.asarray(back, np.float32)) / np.linalg.norm(back)
        keep = np.where(self.card, ramp(*self.turn, f), 1).astype(np.float32) if edge is None else np.where(self.card & (f < edge), 0, 1).astype(np.float32)
        seen = keep > 0
        X = (self.P @ right - x0) / (x1 - x0) * W
        Y = (y1 - self.P @ up) / (y1 - y0) * H
        Z = self.P @ back
        zb, tri, b1, b2 = fill(X.astype(np.float64), Y.astype(np.float64), Z.astype(np.float32), self.U, self.leaf, self.I[seen], keep[seen], self.cards['alpha'], self.cards['nrm'][..., 2], W, H, cut)
        return zb, np.where(tri >= 0, np.nonzero(seen)[0][tri], -1), b1, b2

    def shade(self, zb, tri, b1, b2):
        """What the shader knows at every sample: colour (linear), normal (axes
        of the tree), light of the sky, share of the sun for the four SUNS,
        leaf or wood, number of the leaf."""
        m = tri >= 0
        t = self.I[tri[m]]
        v, w = b1[m][:, None], b2[m][:, None]
        ip = lambda A: A[t[:, 0]] * (1 - v - w) + A[t[:, 1]] * v + A[t[:, 2]] * w
        U, T, N, P, Q = ip(self.U), ip(self.T), ip(self.N), ip(self.P), ip(self.S)
        card = self.leaf[t[:, 0]]
        # directions of u and v in space, for the tilt of the leaves
        e1, e2 = self.P[t[:, 1]] - self.P[t[:, 0]], self.P[t[:, 2]] - self.P[t[:, 0]]
        d1, d2 = self.U[t[:, 1]] - self.U[t[:, 0]], self.U[t[:, 2]] - self.U[t[:, 0]]
        det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
        det = np.where(np.abs(det) < 1e-12, 1e-12, det)[:, None]
        Tu = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / det
        Tv = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) / det
        Tu /= np.maximum(np.linalg.norm(Tu, axis=1, keepdims=True), 1e-9)
        Tv /= np.maximum(np.linalg.norm(Tv, axis=1, keepdims=True), 1e-9)
        S = self.cards['col'].shape[0]
        rgb, nr, bn = np.zeros((len(P), 3), np.float32), np.zeros((len(P), 3), np.float32), np.zeros((len(P), 3), np.float32)
        q = card
        rgb[q] = bilinear(self.cards['col'], U[q, 0] * S, (1 - U[q, 1]) * S)
        nr[q] = bilinear(self.cards['nrm'], U[q, 0] * S, (1 - U[q, 1]) * S)
        q = ~card
        if q.any():
            rgb[q], bn[q] = wood_colour(self.bark, U[q], T[q], P[q])
        L = card[:, None]
        nn = np.where(L, N * 0.62 + (Tu * (nr[:, 0:1] * 2 - 1) + Tv * (nr[:, 1:2] * 2 - 1)) * 0.75, N + (Tu * (bn[:, 0:1] * 2 - 1) + Tv * (bn[:, 1:2] * 2 - 1)))
        nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-6)
        # (a leaf is green: the wood of the twigs is not lit from behind)
        leaf = np.where(card, ramp(0.1, 0.3, nr[:, 2]) * ramp(-0.02, 0.18, (rgb[:, 1] - rgb[:, 0]) / np.maximum(rgb[:, 1], 1e-3)), 0)
        num = np.where(card, np.clip((nr[:, 2] - 0.35) / 0.65, 0, 1), 0.5)
        through = thin(rgb)
        ao = T[:, 0]
        # a slightly different colour for each spray, warmer outside
        r = (T[:, 3:4] - 0.5) * card[:, None]
        rgb = rgb * np.where(L, (1 + r * TINT) * (DEEP + (OUTER - DEEP) * ao[:, None]), 1)
        return {'mask': m, 'rgb': rgb, 'N': nn, 'ao': ao, 'leaf': leaf, 'thin': through, 'card': card, 'num': num, 'P': P, 'sun': Q}

    def sun_seen(self, P, sun, res=900, bias=0.10, jitter=6, spread=0.05, rng=None):
        """Share of the sun that reaches the points P (soft shadow maps)."""
        rng = rng or np.random.default_rng(1)
        acc = np.zeros(len(P), np.float32)
        lo, hi = self.P.min(0), self.P.max(0)
        c, rad = (lo + hi) / 2, np.linalg.norm(hi - lo) / 2 + 0.2
        for _ in range(jitter):
            s = np.asarray(sun, float) + rng.normal(0, spread, 3)
            s /= np.linalg.norm(s)
            r = np.cross([0, 1, 0], s)
            r /= np.linalg.norm(r)
            u = np.cross(s, r)
            win = (c @ r - rad, c @ u - rad, c @ r + rad, c @ u + rad)
            zb, *_ = self.draw(r.astype(np.float32), u.astype(np.float32), s.astype(np.float32), win, res, res, edge=0.2)
            x = ((P @ r - win[0]) / (2 * rad) * res).astype(int).clip(0, res - 1)
            y = ((win[3] - P @ u) / (2 * rad) * res).astype(int).clip(0, res - 1)
            acc += (P @ s + bias >= zb[y, x])
        return acc / jitter


# ------------------------------------------------------------ the light ---
# the same numbers as in LIGHT_GLSL, FILL_GLSL and SKY_GLSL of trees3d.js
TINT = np.array([0.30, 0.20, 0.10], np.float32)
DEEP, OUTER = np.array([0.53, 0.59, 0.67], np.float32), np.array([1.15, 1.12, 1.04], np.float32)
THRU, FILL = np.array([1.35, 1.30, 0.45]), np.array([1.15, 1.25, 0.65])


def thin(rgb):
    """How much light a leaf lets through: a needle, of a bluish green, not
    much."""
    return 1 - 0.55 * ramp(0.34, 0.40, rgb[:, 2] / np.maximum(rgb[:, 1], 1e-3))


def share(sun4, right, back, L):
    """The part of the sun seen, for a sun in the direction L, out of the four."""
    h = np.array([L @ right, L @ back])
    h = h / max(np.linalg.norm(h), 1e-3)
    a, b = np.maximum(h, 0) ** 2, np.maximum(-h, 0) ** 2
    return sun4 @ np.array([a[0], a[1], b[0], b[1]], np.float32)


def leaf_sky(leaf, open_):
    o = open_ ** 1.5
    return (0.24 + 0.09 * leaf) * (1 - o) + o


def lit(s, L, eye, seen, open_):
    """Colour under a sun of strength 1 (divided by pi), without the sky."""
    N, leaf = s['N'], s['leaf']
    nl = N @ L
    w = 0.30 * leaf
    c = s['rgb'] * (np.clip((nl + w) / (1 + w), 0, 1) * seen)[:, None]
    toward = max(0.0, -float(eye @ L))
    thru = leaf * s['thin'] * (0.12 + 0.45 * np.clip(-nl, 0, 1) + 0.75 * toward ** 3)
    c = c + s['rgb'] * THRU * (thru * seen)[:, None]
    g = L + eye
    gloss = np.clip(N @ (g / max(np.linalg.norm(g), 1e-6)), 0, 1) ** 8
    c = c + (math.pi * 0.010 * leaf * gloss * np.clip(nl * 3, 0, 1) * seen)[:, None]
    return c + s['rgb'] * FILL * (leaf * (0.035 + 0.52 * open_ ** 1.5))[:, None]


def skylit(s, open_, up=1.0, down=0.28):
    """Colour under the sky alone (1 from above, `down` from the ground)."""
    y = s['N'][:, 1]
    return s['rgb'] * (leaf_sky(s['leaf'], open_) * (up * (0.5 + 0.5 * y) + down * (0.5 - 0.5 * y)))[:, None]


srgb = lambda x: np.where(x < 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)


def aces(c):
    """Three.js' ACES filmic curve (exposure 1.05)."""
    c = c * 1.05 / 0.6
    A = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]])
    B = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]])
    v = c @ A.T
    v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081)
    return np.clip(v @ B.T, 0, 1)


def axes(az, el=0.0):
    a, e = math.radians(az), math.radians(el)
    back = np.array([math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e)], np.float32)
    right = np.array([math.cos(a), 0.0, -math.sin(a)], np.float32)
    return right, np.cross(back, right).astype(np.float32), back


def preview(t, az, hp, sun=(-0.50, 0.62, 0.42), el=0.0, window=None, ss=3, flecks=True):
    """A picture of a tree, lit like in the game (sun in the axes of the view)."""
    right, up, back = axes(az, el)
    if window is None:
        top = t.P[:, 1].max() * 1.02
        half = max(np.abs(t.P @ right).max(), np.abs(t.P @ back).max()) * 1.03
        window = (-half, -0.2, half, top)
    H = hp * ss
    W = int(H * (window[2] - window[0]) / (window[3] - window[1]) / ss) * ss
    r = t.draw(right, up, back, window, W, H)
    s = t.shade(*r)
    L = right * sun[0] + np.array([0, 1, 0]) * sun[1] + back * sun[2]
    L /= np.linalg.norm(L)
    v = share(s['sun'], np.array([1, 0, 0]), np.array([0, 0, 1]), L)
    if flecks:
        v = np.where(s['card'], ramp(s['num'] - 0.2, s['num'] + 0.2, v), v)
    c = lit(s, L, back, v, s['ao'] * s['card']) * np.array([1, 0.92, 0.80]) * 4.7 / math.pi + skylit(s, s['ao']) * np.array([0.62, 0.78, 1.0]) * 1.5 / math.pi
    img = np.tile(np.array([0.42, 0.56, 0.78]), (H, W, 1))
    img[s['mask']] = c
    img = img.reshape(H // ss, ss, W // ss, ss, 3).mean((1, 3))
    return srgb(aces(img))


if __name__ == '__main__':
    # raster.py <work> <out.png> <lod> <azimuth degrees> <height px> kind...
    import sys
    from PIL import Image
    work, out, lod, az, hp = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), int(sys.argv[5])
    pics = []
    for name in sys.argv[6:]:
        for l in lod:
            pics.append(preview(Tree(work, name, int(l)), az, hp))
    Image.fromarray((np.clip(np.concatenate(pics, 1), 0, 1) * 255).astype(np.uint8)).save(out)
