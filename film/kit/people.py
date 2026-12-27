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
    # (y, half width, top, bottom) of the head at rest; when he lies flat his back passes at z 1.55-1.57 behind y 0.18: the tail follows it, a finger above
    from scipy.interpolate import PchipInterpolator as Pc
    st = np.array([(0.4625, 0.002, 1.580, 1.576), (0.4600, 0.032, 1.587, 1.568), (0.449, 0.062, 1.609, 1.561), (0.421, 0.087, 1.636, 1.554), (0.381, 0.100, 1.660, 1.538), (0.335, 0.106, 1.675, 1.512), (0.290, 0.106, 1.678, 1.499), (0.245, 0.102, 1.673, 1.518), (0.200, 0.095, 1.662, 1.553), (0.155, 0.085, 1.647, 1.568), (0.110, 0.073, 1.629, 1.570), (0.065, 0.059, 1.609, 1.567), (0.020, 0.043, 1.586, 1.557), (-0.020, 0.026, 1.565, 1.546), (-0.043, 0.010, 1.549, 1.538), (-0.048, 0.001, 1.543, 1.541)])[::-1]
    u = np.linspace(0, 1, len(st)); f = Pc(u, st); st = f(np.linspace(0, 1, 46))[::-1]; n = 96; e = 2 / 2.3; a = np.arange(n) / n * 2 * math.pi; V = []
    for y, w, zt, zb in st: c, s = np.cos(a), np.sin(a); mid = zb + (zt - zb) * 0.40; V.append(np.stack([np.sign(c) * np.abs(c) ** e * w, np.full(n, y), np.where(s > 0, mid + np.abs(s) ** e * (zt - mid), mid - np.abs(s) ** e * (mid - zb))], 1))
    V = np.concatenate(V); i, j = np.meshgrid(np.arange(len(st) - 1), np.arange(n), indexing='ij'); k, l = (i * n + j).ravel(), (i * n + (j + 1) % n).ravel(); F = np.stack([k, l, l + n, k + n], 1)
    # the visor: its upper edge is where a plane cuts the shell (one even curve), from there down it leaves the shell and becomes a cylinder; behind it the shell steps back
    Z0 = lambda y: 1.590 + 0.10 * (0.460 - y)
    d = f(np.linspace(0.45, 1, 400)); mid = d[:, 3] + (d[:, 2] - d[:, 3]) * 0.40; h = (Z0(d[:, 0]) - mid) / np.maximum(d[:, 2] - mid, 1e-6); ok = (h >= 0) & (h < 1); half = d[ok, 1] * np.abs(np.cos(np.arcsin(np.clip(h[ok], 0, 1) ** (1 / e)))) ** e; yy = d[ok, 0]
    C0 = 0.300; an = np.arctan2(half, yy - C0); o = np.argsort(an); an, ra = an[o], np.hypot(half, yy - C0)[o]; m0 = np.polyfit(np.concatenate([-an[::-1], an]) ** 2, np.concatenate([ra[::-1], ra]), 5)
    white = mat('shell', (0.74, 0.74, 0.72), 0.22, **{'Coat Weight': 1.0, 'Coat Roughness': 0.04}); q = np.clip((Z0(V[:, 1]) - 0.007 - V[:, 2]) / 0.010, 0, 1) * np.clip((V[:, 1] - 0.366) / 0.020, 0, 1); d = V - [0, 0.300, 1.600]; d /= np.linalg.norm(d, axis=1, keepdims=True); shell = solid('aero', V - d * (0.014 * q * q * (3 - 2 * q))[:, None], F, white)
    lens = mat('visor', (0.006, 0.0065, 0.008), 0.09, **{'IOR': 1.62}); b = np.linspace(-1.12, 1.12, 61); h = np.linspace(0, 1, 15); B, H = np.meshgrid(b, h, indexing='ij'); R0 = np.polyval(m0, B ** 2) + 0.0008 + 0.0022 * np.clip(H / 0.10, 0, 1); low = 0.090 - 0.034 * np.abs(B / 1.12) ** 2.4 - 0.010 * np.exp(-(B / 0.17) ** 2)
    R1 = R0 + 0.007 * np.clip(H / 0.45, 0, 1) * (2 - np.clip(H / 0.45, 0, 1)) - 0.006 * H ** 2 * (1 - np.exp(-(B / 0.5) ** 2)); X = np.sin(B) * R1; Y = C0 + np.cos(B) * R1; Z = Z0(C0 + np.cos(B) * R0) - H * low; P = np.stack([X, Y, Z], -1).reshape(-1, 3); i, j = np.meshgrid(np.arange(60), np.arange(14), indexing='ij'); k = (i * 15 + j).ravel()
    vis = solid('visor', P, np.stack([k, k + 15, k + 16, k + 1], 1), lens, 0.0014); dark = mat('vent', (0.012, 0.012, 0.013), 0.6); vents = []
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
    if who == 'A': R = Rider(d, f'{K}/riderA', 1, hat=aero, look=dict(CALM=Rider.CALM + tuple((sg * x, y, z) for sg in (1, -1) for x, y, z in ((0.093, 1.452, 0.195), (0.115, 1.442, 0.198), (0.140, 1.431, 0.196), (0.165, 1.420, 0.194))), CALM_N=16, PAINT=(0.016, 0.018, 0.022), SHADE=(0.012, 0.013, 0.015))); R.flutter = path.instants(); M = R.headed(None); [(setattr(o, 'parent', R.root), R.key(o, M)) for o in R.head]; return R
    shirt, shorts, socks, paint, hat, bike = {'T1': ((0.66, 0.68, 0.70), (0.10, 0.13, 0.20), (0.7, 0.7, 0.66), (0.42, 0.56, 0.46), straw, 'basket'), 'T2': ((0.20, 0.34, 0.50), (0.42, 0.36, 0.26), (0.25, 0.25, 0.26), (0.24, 0.020, 0.024), cap, 'town'), 'T3': ((0.62, 0.46, 0.20), (0.30, 0.29, 0.26), (0.6, 0.6, 0.58), (0.035, 0.070, 0.13), straw, 'town')}[who]
    R = Rider(d, f'{K}/rider', 1, bike=f'../{bike}.npz', plain={0: shirt, 1: shorts, 2: socks, 3: SKIN}, hat=hat, look=dict(PAINT=paint, SHADE=paint, BOTTLE=(0.62, 0.60, 0.55), looks=OLD))
    t = path.instants(); R.gust = path.gust(t, who); M = R.headed(None); th = R.gust * (0.21 + 0.050 * np.sin(t * 34)); c, s = np.cos(th), np.sin(th); p = TOP + [-0.085, 0, -0.045]; L = np.tile(np.eye(4), (len(t), 1, 1)); L[:, 0, 0], L[:, 0, 2], L[:, 2, 0], L[:, 2, 2] = c, -s, s, c; L[:, :3, 3] = p - np.einsum('fij,j->fi', L[:, :3, :3], p); M = M @ L      # (the gust lifts one edge of the hat)
    for o in R.head: o.parent = R.root; R.key(o, M)
    return R
