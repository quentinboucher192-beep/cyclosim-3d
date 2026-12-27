"""Who rides in this film: the racer, and three people out for a ride (hats, plain clothes, town bikes)."""
import bpy, math, os, numpy as np
from mathutils import Matrix
from rider import Rider, TO_B, B4
import path; from path import DATA
def mat(n, col, rough=0.8, **k):
    m = bpy.data.materials.new(n); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    for a, v in k.items(): b.inputs[a].default_value = v
    return m
def lathe(P, seg=72, wob=0.0):
    """a turned shape: P = (radius across, radius along, height); wob: the brim is not flat"""
    P = np.asarray(P, float); a = np.arange(seg) / seg * 2 * math.pi; V = np.stack([P[:, None, 0] * np.sin(a), P[:, None, 1] * np.cos(a), np.repeat(P[:, 2:3], seg, 1) + wob * np.clip(P[:, None, 0] - 0.10, 0, 1) * (np.sin(2 * a + 0.6) + 0.4 * np.sin(5 * a))], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(len(P) - 1), np.arange(seg), indexing='ij'); k, l = (i * seg + j).ravel(), (i * seg + (j + 1) % seg).ravel(); return V, np.stack([k, l, l + seg, k + seg], 1)
def solid(name, V, F, m, thick=0.0):
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], F.tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); me.materials.append(m)
    if thick: q = o.modifiers.new('t', 'SOLIDIFY'); q.thickness = thick; q.offset = 1
    q = o.modifiers.new('s', 'SUBSURF'); q.levels = q.render_levels = 1; return o
TOP = np.array([0.0, 0.322, 1.622])      # the crown of the head at rest (ours: Y forward), a little behind its middle
def weave(m, k=1.0):
    t = m.node_tree; b = t.nodes['Principled BSDF']; c = t.nodes.new('ShaderNodeTexCoord'); w = t.nodes.new('ShaderNodeTexWave'); w.bands_direction = 'Z'; w.inputs['Scale'].default_value = 95 * k; w.inputs['Distortion'].default_value = 1.2; w2 = t.nodes.new('ShaderNodeTexWave'); w2.wave_type = 'RINGS'; w2.rings_direction = 'Z'; w2.inputs['Scale'].default_value = 70 * k; w2.inputs['Distortion'].default_value = 2.0
    ad = t.nodes.new('ShaderNodeMath'); [t.links.new(c.outputs['Object'], q.inputs[0]) for q in (w, w2)]; t.links.new(w.outputs[1], ad.inputs[0]); t.links.new(w2.outputs[1], ad.inputs[1]); bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.0012; t.links.new(ad.outputs[0], bp.inputs['Height']); t.links.new(bp.outputs[0], b.inputs['Normal']); return m
def straw(R):
    m = weave(mat('straw', (0.62, 0.43, 0.20), 0.75)); a, b, h = 0.089, 0.112, -0.030
    V, F = lathe([(0.180, 0.200, h - 0.014), (0.150, 0.172, h - 0.004), (0.115, 0.138, h), (a + 0.004, b + 0.004, h + 0.004), (a, b, h + 0.020), (a - 0.003, b - 0.003, h + 0.062), (a - 0.012, b - 0.014, h + 0.090), (a - 0.040, b - 0.050, h + 0.099), (0.002, 0.002, h + 0.094)], wob=0.09)
    rb = mat('ribbon', (0.030, 0.040, 0.075), 0.5); V2, F2 = lathe([(a + 0.0045, b + 0.0045, h + 0.006), (a + 0.0035, b + 0.0035, h + 0.020), (a + 0.0015, b + 0.0015, h + 0.036)]); return [solid('hat', V + TOP, F, m, 0.0025), solid('ribbon', V2 + TOP, F2, rb, 0.001)]
def cap(R, col=(0.17, 0.16, 0.14)):
    """a flat cloth cap: full at the back, low on a short peak"""
    m = mat('cap', col, 0.92); V, F = lathe([(0.086, 0.106, -0.036), (0.091, 0.112, -0.022), (0.103, 0.124, -0.004), (0.104, 0.126, 0.012), (0.090, 0.112, 0.028), (0.055, 0.070, 0.036), (0.002, 0.002, 0.038)]); q = np.clip(V[:, 1] / 0.12, -1, 1); V[:, 2] -= 0.016 * np.clip(q, 0, 1) ** 2 * (V[:, 2] > -0.03); V[:, 1] += 0.012 * (V[:, 2] > -0.03)
    a = np.linspace(-1.05, 1.05, 23); r = np.linspace(0, 1, 6); A, B = np.meshgrid(a, r, indexing='ij'); X = np.sin(A) * (0.086 + 0.006 * B); Y = np.cos(A) * 0.106 + B * 0.052 * np.cos(A * 1.35) ** 0.7; Z = -0.032 - 0.016 * B - 0.022 * np.abs(np.sin(A)) ** 2; P = np.stack([X, Y, Z], -1).reshape(-1, 3); i, j = np.meshgrid(np.arange(22), np.arange(5), indexing='ij'); k = (i * 6 + j).ravel()
    return [solid('cap', V + TOP, F, m, 0.002), solid('peak', P + TOP, np.stack([k, k + 1, k + 7, k + 6], 1), m, 0.003)]
def aero(R):
    """a long smooth helmet for riding alone against the clock, with a dark visor"""
    # (y, half width, top, bottom) of the head at rest; when he lies flat his back passes at z 1.52-1.535 behind y 0.20: the tail follows it, a finger above
    st = np.array([(0.458, 0.040, 1.588, 1.566), (0.447, 0.064, 1.610, 1.560), (0.421, 0.087, 1.636, 1.554), (0.381, 0.100, 1.660, 1.538), (0.335, 0.106, 1.675, 1.512), (0.290, 0.106, 1.677, 1.496), (0.245, 0.102, 1.669, 1.500), (0.200, 0.095, 1.654, 1.520), (0.155, 0.084, 1.635, 1.541), (0.110, 0.072, 1.614, 1.539), (0.065, 0.058, 1.590, 1.531), (0.020, 0.041, 1.563, 1.519), (-0.018, 0.024, 1.538, 1.507), (-0.036, 0.009, 1.522, 1.504), (-0.040, 0.001, 1.514, 1.510)]); n = 48; a = np.arange(n) / n * 2 * math.pi; V = []
    for y, w, zt, zb in st: c, s = np.cos(a), np.sin(a); mid = zb + (zt - zb) * 0.40; e = 2 / 2.3; V.append(np.stack([np.sign(c) * np.abs(c) ** e * w, np.full(n, y), np.where(s > 0, mid + np.abs(s) ** e * (zt - mid), mid - np.abs(s) ** e * (mid - zb))], 1))
    V = np.concatenate(V); i, j = np.meshgrid(np.arange(len(st) - 1), np.arange(n), indexing='ij'); k, l = (i * n + j).ravel(), (i * n + (j + 1) % n).ravel(); F = np.stack([k, l, l + n, k + n], 1); cap0 = np.array([[q, (q + 1) % n] for q in range(n)])
    white = mat('shell', (0.74, 0.74, 0.72), 0.22, **{'Coat Weight': 1.0, 'Coat Roughness': 0.04}); shell = solid('aero', V, F, white)
    # a dark band low along the sides, vents in front
    lens = mat('visor', (0.010, 0.011, 0.014), 0.05, **{'IOR': 2.0, 'Coat Weight': 1.0}); b = np.linspace(-1.30, 1.30, 41); h = np.linspace(0, 1, 9); B, H = np.meshgrid(b, h, indexing='ij'); low = 0.082 - 0.030 * np.abs(B / 1.3) ** 2.2 - 0.012 * np.exp(-(B / 0.16) ** 2); X = np.sin(B) * (0.0985 - 0.004 * H); tuck = np.clip(1 - H / 0.12, 0, 1); X = X * (1 - 0.10 * tuck); Y = 0.352 + np.cos(B) * (0.108 + 0.004 * H - 0.016 * tuck); Z = 1.572 - H * low + 0.012 * tuck; P = np.stack([X, Y, Z], -1)
    # (its upper edge lies on the shell: no gap to look into)
    G = V.reshape(len(st), n, 3)[:6]; G = np.concatenate([G, G[:, :1]], 1); G = np.concatenate([G[:-1] * (1 - q) + G[1:] * q for q in np.linspace(0, 1, 14)]); G = np.concatenate([G[:, :-1] * (1 - q) + G[:, 1:] * q for q in np.linspace(0, 1, 8)], 1).reshape(-1, 3)
    e = P[:, 0] + [0, -0.004, 0.012]; e = G[((e[:, None] - G[None]) ** 2).sum(-1).argmin(1)]; e[1:-1] = e[1:-1] * 0.5 + (e[2:] + e[:-2]) * 0.25; P[:, 0] = e; P[:, 1] = P[:, 1] * 0.6 + (P[:, 0] + P[:, 2]) * 0.2; P = P.reshape(-1, 3)
    for _ in range(3): q = G[((P[:, None] - G[None]) ** 2).sum(-1).argmin(1)]; d = q - [0, 0.300, 1.580]; d /= np.linalg.norm(d, axis=1, keepdims=True); P = P + d * np.clip(0.0022 - ((P - q) * d).sum(1), 0, None)[:, None] * (P[:, 2:3] > 1.545)
    i, j = np.meshgrid(np.arange(40), np.arange(8), indexing='ij'); k = (i * 9 + j).ravel()
    vis = solid('visor', P, np.stack([k, k + 9, k + 10, k + 1], 1), lens, 0.0016); dark = mat('vent', (0.012, 0.012, 0.013), 0.6); vents = []
    for x in (): t = np.linspace(-1, 1, 9); q = np.linspace(0, 2 * math.pi, 13)[:-1]; y0 = 0.436 - 6.0 * x * x; pts = np.stack([x + 0.0065 * np.cos(q), y0 + 0.020 * np.sin(q), 1.6305 - 12 * x * x - 0.95 * 0.020 * np.sin(q) + 0 * q], 1); vents.append(solid('vent', np.concatenate([pts, pts.mean(0)[None] + [0, 0.001, 0.0015]]), np.array([[u, (u + 1) % 12, 12] for u in range(12)]), dark))
    st = mat('strap', (0.02, 0.02, 0.022), 0.8); sp = []
    sk = R.body['skin']['p'] @ TO_B.T; low_ = lambda x, y: sk[(np.abs(sk[:, 0] - x) < 0.012) & (np.abs(sk[:, 1] - y) < 0.012) & (sk[:, 2] > 1.38), 2].min()      # (the strap lies on the cheek and goes under the chin)
    for sg in (1, -1):
        T = []
        for y, z in ((0.338, 1.545), (0.341, 1.520), (0.346, 1.497), (0.353, 1.474), (0.361, 1.452), (0.369, 1.436)): k = (np.abs(sk[:, 1] - y) < 0.013) & (np.abs(sk[:, 2] - z) < 0.013) & (sk[:, 0] * sg > 0); T.append((np.abs(sk[k, 0]).max() + 0.0025, y, z))
        for x in (0.034, 0.017, 0.0): T.append((x, 0.376, low_(x * sg, 0.376) - 0.003))
        T = np.array(T); T[1:-1] = T[1:-1] * 0.5 + (T[:-2] + T[2:]) * 0.25; T = T * [sg, 1, 1]; d = np.array([0, 0.0065, 0]); q = len(T); sp.append(solid('strap', np.concatenate([T - d, T + d]), np.array([[u, u + 1, u + q + 1, u + q] for u in range(q - 1)]), st, 0.0015))
    return [shell, vis] + vents + sp
SKIN = (0.50, 0.30, 0.20); OLD = dict(metal=[[0.60, 0.60, 0.605], 0.2, 1.0, 0, 0.5], turned=[[0.60, 0.60, 0.605], 0.24, 1.0, 0, 0.5], steel=[[0.50, 0.50, 0.505], 0.28, 1.0, 0, 0.5], darkmetal=[[0.34, 0.34, 0.345], 0.32, 1.0, 0, 0.5], tape=[[0.125, 0.052, 0.022], 0.62, 0, 0, 0.5], saddle=[[0.108, 0.040, 0.016], 0.38, 0, 0, 0.5], cap=[[0.42, 0.25, 0.11], 0.7, 0, 0, 0.5])
def make(who, D, K):
    d = f'{D}/{DATA[who]}'
    if who == 'A': R = Rider(d, f'{K}/riderA', 1, hat=aero, look=dict(PAINT=(0.016, 0.018, 0.022), SHADE=(0.012, 0.013, 0.015))); R.flutter = path.instants(); M = R.headed(None); [(setattr(o, 'parent', R.root), R.key(o, M)) for o in R.head]; return R
    shirt, shorts, socks, paint, hat, bike = {'T1': ((0.66, 0.68, 0.70), (0.10, 0.13, 0.20), (0.7, 0.7, 0.66), (0.42, 0.56, 0.46), straw, 'basket'), 'T2': ((0.20, 0.34, 0.50), (0.42, 0.36, 0.26), (0.25, 0.25, 0.26), (0.24, 0.020, 0.024), cap, 'town'), 'T3': ((0.62, 0.46, 0.20), (0.30, 0.29, 0.26), (0.6, 0.6, 0.58), (0.035, 0.070, 0.13), straw, 'town')}[who]
    R = Rider(d, f'{K}/rider', 1, bike=f'../{bike}.npz', plain={0: shirt, 1: shorts, 2: socks, 3: SKIN}, hat=hat, look=dict(PAINT=paint, SHADE=paint, BOTTLE=(0.62, 0.60, 0.55), looks=OLD))
    t = path.instants(); R.gust = path.gust(t, who); M = R.headed(None); th = R.gust * (0.21 + 0.050 * np.sin(t * 34)); c, s = np.cos(th), np.sin(th); p = TOP + [-0.085, 0, -0.045]; L = np.tile(np.eye(4), (len(t), 1, 1)); L[:, 0, 0], L[:, 0, 2], L[:, 2, 0], L[:, 2, 2] = c, -s, s, c; L[:, :3, 3] = p - np.einsum('fij,j->fi', L[:, :3, :3], p); M = M @ L      # (the gust lifts one edge of the hat)
    for o in R.head: o.parent = R.root; R.key(o, M)
    return R
