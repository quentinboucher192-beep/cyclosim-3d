"""An ordinary 125 scooter of our own design, and the one who drives it. Frame: X right, Y forward, Z up; origin on the road, between the wheels."""
import bpy, math, numpy as np
from scipy.interpolate import PchipInterpolator as Pc
from rider import Rider, TO_B, B4
from noise import ss as _ss
def ss(a, b, x): return _ss(a, b, x) if b > a else 1 - _ss(b, a, x)
import path
from people import mat, solid
RW = 0.262; FY, RY = 0.700, -0.630      # radius of the wheels, their axles
FLOOR = 0.292
def curve(st, m): st = np.array(st, float); u = np.linspace(0, 1, len(st)); return Pc(u, st)(np.linspace(0, 1, m))
def loft(name, P, m, cap=(True, True), sub=1, close=True, thick=0.0):
    """rings of points joined into a skin"""
    P = np.asarray(P, float); a, n = P.shape[:2]; i, j = np.meshgrid(np.arange(a - 1), np.arange(n if close else n - 1), indexing='ij'); k, l = (i * n + j).ravel(), (i * n + (j + 1) % n).ravel(); V = P.reshape(-1, 3); F = np.stack([k, l, l + n, k + n], 1).tolist()
    for c, r in zip(cap, (0, a - 1)):
        if c and close: V = np.concatenate([V, P[r].mean(0)[None]]); q = len(V) - 1; F += [[q, r * n + (j_ + 1) % n, r * n + j_] if r == 0 else [q, r * n + j_, r * n + (j_ + 1) % n] for j_ in range(n)]
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], F); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); me.materials.append(m)
    import bmesh; b = bmesh.new(); b.from_mesh(me); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(me); b.free()
    if thick: q = o.modifiers.new('t', 'SOLIDIFY'); q.thickness = thick; q.offset = 0
    if sub: q = o.modifiers.new('s', 'SUBSURF'); q.levels = q.render_levels = sub
    return o
def ang(n): return np.arange(n) / n * 2 * math.pi
def sup(a, e): c, s = np.cos(a), np.sin(a); return np.sign(c) * np.abs(c) ** (2 / e), np.sign(s) * np.abs(s) ** (2 / e)
def along_y(st, m=36, n=48, e=2.8):
    """(y, half width, top, bottom[, share of the height where it is widest])"""
    S = curve(st, m); C, D = sup(ang(n), e); P = []
    for r in S: k = r[4] if len(r) > 4 else 0.5; mid = r[3] + (r[2] - r[3]) * k; P.append(np.stack([C * r[1], np.full(n, r[0]), np.where(D > 0, mid + D * (r[2] - mid), mid + D * (mid - r[3]))], 1))
    return np.array(P)
def tube(name, pts, r, m, n=14, sub=0):
    p = curve(pts, max(12, 4 * len(pts))) if len(pts) > 2 else np.array([pts[0], pts[1]], float); r = np.interp(np.linspace(0, 1, len(p)), np.linspace(0, 1, np.size(r)), np.atleast_1d(r)); T = np.gradient(p, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); N = np.cross(T[0], [0.3, 0.2, 0.93]); P = []
    for k in range(len(p)): N = N - T[k] * (N @ T[k]); N /= np.linalg.norm(N); B = np.cross(T[k], N); a = ang(n)[:, None]; P.append(p[k] + r[k] * (np.cos(a) * N + np.sin(a) * B))
    return loft(name, P, m, sub=sub)
def wheel(name, y, mats, front):
    """tyre, rim with five spokes, disc: turned about its axle, modelled round the origin"""
    tyre, rim, steel = mats; w = 0.058 if front else 0.064; a = ang(96); c, s = np.cos(a), np.sin(a); O = []
    prof = [(0.168, -0.036), (0.190, -0.050), (0.222, -w), (0.246, -w * 0.80), (0.2585, -w * 0.42), (RW, 0), (0.2585, w * 0.42), (0.246, w * 0.80), (0.222, w), (0.190, 0.050), (0.168, 0.036)]
    O.append(loft(name + '_tyre', [np.stack([np.full(96, x), r * c, r * s], 1) for r, x in prof], tyre, cap=(0, 0)))
    prof = [(0.172, -0.040), (0.176, -0.046), (0.168, -0.046), (0.150, -0.030), (0.146, 0.0), (0.150, 0.030), (0.168, 0.046), (0.176, 0.046), (0.172, 0.040)]; O.append(loft(name + '_rim', [np.stack([np.full(96, x), r * c, r * s], 1) for r, x in prof], rim, cap=(0, 0)))
    O.append(loft(name + '_hub', [np.stack([np.full(32, x), r * np.cos(ang(32)), r * np.sin(ang(32))], 1) for x, r in ((-0.055, 0.020), (-0.052, 0.034), (-0.03, 0.040), (0.03, 0.040), (0.052, 0.034), (0.055, 0.020))], rim))
    for k in range(5):
        t = 2 * math.pi * k / 5; u, v = np.array([0, math.cos(t), math.sin(t)]), np.array([0, -math.sin(t), math.cos(t)]); X = np.array([1.0, 0, 0]); C, D = sup(ang(16), 3.0); O.append(loft(f'{name}_s{k}', [u * r + v * (tw + C[:, None] * b) + X * D[:, None] * h for r, b, h, tw in ((0.030, 0.026, 0.026, 0), (0.075, 0.017, 0.020, 0.010), (0.120, 0.017, 0.018, 0.016), (0.156, 0.028, 0.026, 0.016))], rim, sub=1))
    O.append(loft(name + '_disc', [np.stack([np.full(64, x), r * np.cos(ang(64)), r * np.sin(ang(64))], 1) for r, x in ((0.066, -0.066), (0.112, -0.066), (0.112, -0.062), (0.066, -0.062))], steel, cap=(0, 0), sub=0)); return O
def patch(name, X, Z, surf, m, off=0.002, thick=0.0):
    """a piece laid on a surface y = surf(x, z), lifted a little"""
    a, b = X.shape; e = 1e-3; Y = surf(X, Z); nx, nz = -(surf(X + e, Z) - surf(X - e, Z)) / 2 / e, -(surf(X, Z + e) - surf(X, Z - e)) / 2 / e; N = np.stack([nx, np.ones_like(nx), nz], -1); N /= np.linalg.norm(N, axis=-1, keepdims=True); return loft(name, np.stack([X, Y, Z], -1) + N * off, m, close=False, sub=1, thick=thick)
class Moto:
    def __init__(s):
        sc = bpy.context.scene; E = lambda n: (lambda o: (sc.collection.objects.link(o), o)[1])(bpy.data.objects.new(n, None)); s.root, s.frame, s.front, s.wf, s.wr = E('moto'), E('moto_frame'), E('moto_front'), E('moto_wf'), E('moto_wr')
        for o in (s.frame, s.front, s.wf, s.wr): o.parent = s.root
        body = mat('m_body', (0.70, 0.69, 0.655), 0.26, **{'Coat Weight': 1.0, 'Coat Roughness': 0.05}); dark = mat('m_dark', (0.022, 0.023, 0.025), 0.50); black = mat('m_black', (0.010, 0.010, 0.011), 0.42); rub = mat('m_rubber', (0.012, 0.012, 0.012), 0.86, **{'Specular IOR Level': 0.25}); tyre = mat('m_tyre', (0.012, 0.012, 0.012), 0.88, **{'Specular IOR Level': 0.2}); rim = mat('m_rim', (0.055, 0.056, 0.060), 0.38, Metallic=0.6); alu = mat('m_alu', (0.42, 0.42, 0.43), 0.34, Metallic=1.0); steel = mat('m_steel', (0.45, 0.45, 0.46), 0.25, Metallic=1.0); seat = mat('m_seat', (0.030, 0.026, 0.023), 0.62)
        lens = mat('m_lens', (0.9, 0.9, 0.9), 0.03, **{'Transmission Weight': 1.0, 'IOR': 1.45}); amber = mat('m_amber', (0.70, 0.22, 0.015), 0.12, **{'Coat Weight': 1.0}); red = mat('m_red', (0.45, 0.010, 0.010), 0.15, **{'Coat Weight': 1.0}); plate = mat('m_plate', (0.72, 0.72, 0.70), 0.45); mirror = mat('m_mirror', (0.85, 0.86, 0.88), 0.03, Metallic=1.0)
        lamp = mat('m_lamp', (1, 1, 1), 0.3, **{'Emission Color': (1.0, 0.95, 0.86, 1), 'Emission Strength': 70.0}); glow = mat('m_glow', (0.9, 0.9, 0.9), 0.3, **{'Emission Color': (1.0, 0.96, 0.90, 1), 'Emission Strength': 12.0}); chrome = mat('m_chrome', (0.60, 0.60, 0.61), 0.10, Metallic=1.0)
        screen = mat('m_screen', (0.42, 0.44, 0.46), 0.02, **{'Transmission Weight': 1.0, 'IOR': 1.02}); screen.node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value = 1.0; screen.node_tree.nodes['Principled BSDF'].inputs['Coat Roughness'].default_value = 0.02
        F, G = [], []      # what hangs on the springs; what stays with the front wheel
        # ---- the rear body, tail and seat
        F.append(loft('tail', along_y([(-0.03, 0.115, 0.50, 0.30), (-0.05, 0.145, 0.62, 0.28), (-0.12, 0.170, 0.715, 0.27), (-0.28, 0.190, 0.735, 0.30, ), (-0.48, 0.195, 0.745, 0.39), (-0.68, 0.175, 0.765, 0.50), (-0.86, 0.130, 0.785, 0.62), (-0.96, 0.085, 0.790, 0.69), (-1.00, 0.030, 0.775, 0.73)], e=3.0), body))
        F.append(loft('under', along_y([(-0.06, 0.12, 0.46, 0.20), (-0.20, 0.150, 0.50, 0.19), (-0.42, 0.135, 0.54, 0.24), (-0.62, 0.100, 0.58, 0.40), (-0.80, 0.07, 0.62, 0.52)], e=3.0), dark))
        F.append(loft('seat', along_y([(-0.045, 0.050, 0.725, 0.695), (-0.075, 0.095, 0.760, 0.690), (-0.16, 0.130, 0.778, 0.690), (-0.32, 0.160, 0.782, 0.695), (-0.47, 0.168, 0.795, 0.705), (-0.55, 0.160, 0.835, 0.715), (-0.66, 0.150, 0.848, 0.725), (-0.82, 0.122, 0.850, 0.745), (-0.90, 0.070, 0.835, 0.765)], e=3.2, m=48), seat))
        for x in (1, -1): F.append(tube('rail', [(0.13 * x, -0.70, 0.79), (0.155 * x, -0.80, 0.835), (0.135 * x, -0.95, 0.865), (0.05 * x, -1.02, 0.875), (0.0, -1.03, 0.876)], 0.012, dark))
        F.append(loft('taillight', along_y([(-0.965, 0.075, 0.760, 0.715), (-0.995, 0.070, 0.755, 0.718), (-1.010, 0.045, 0.748, 0.725)], m=10), red)); F.append(loft('plateholder', along_y([(-0.92, 0.030, 0.68, 0.62), (-1.02, 0.045, 0.60, 0.54), (-1.055, 0.112, 0.545, 0.385), (-1.066, 0.110, 0.540, 0.390)], m=14), dark)); F.append(loft('plate', [[(x, -1.075 + 0.02 * (z - 0.42) / 0.13, z) for x, z in ((-0.105, 0.40), (0.105, 0.40), (0.105, 0.53), (-0.105, 0.53))], [(x, -1.071 + 0.02 * (z - 0.42) / 0.13, z) for x, z in ((-0.105, 0.40), (0.105, 0.40), (0.105, 0.53), (-0.105, 0.53))]], plate, sub=0))
        # ---- the floorboard, with rubber strips, its skirts
        C, D = sup(ang(40), 6.0); fl = curve([(-0.10, 0.150), (0.02, 0.185), (0.18, 0.195), (0.32, 0.190), (0.40, 0.165)], 20); F.append(loft('floor', [np.stack([C * w, np.full(40, y), FLOOR - 0.045 + D * 0.040 + 0.05 * path.smooth(0.27, 0.42, y)], 1) for y, w in fl], body)); F.append(loft('mat', [np.stack([C * (w - 0.022), np.full(40, y), FLOOR - 0.012 + D * 0.010 + 0.05 * path.smooth(0.27, 0.42, y)], 1) for y, w in fl[2:16]], rub))
        for x in np.linspace(-0.145, 0.145, 9): F.append(tube('strip', [(x, -0.03, FLOOR - 0.004), (x, 0.10, FLOOR - 0.004), (x, 0.235, FLOOR - 0.003)], 0.0050, rub, n=8))
        F.append(loft('belly', along_y([(-0.12, 0.11, 0.26, 0.17), (0.05, 0.135, 0.26, 0.165), (0.25, 0.130, 0.27, 0.18), (0.38, 0.09, 0.30, 0.23)], e=3.0, m=16), dark))
        # ---- the leg shield: a shell bent back at both sides
        zs = np.linspace(0, 1, 30); SH = Pc(np.array([0.245, 0.33, 0.45, 0.58, 0.72, 0.86, 0.97, 1.005]), np.array([(0.150, 0.372, 0.020), (0.186, 0.388, 0.040), (0.212, 0.402, 0.065), (0.228, 0.415, 0.085), (0.230, 0.415, 0.095), (0.205, 0.390, 0.090), (0.155, 0.345, 0.060), (0.120, 0.325, 0.040)])); P = []
        for z in 0.245 + 0.76 * zs: w, y, b = SH(z); q = np.linspace(-1, 1, 33); f = np.stack([q * w, y - b * np.abs(q) ** 2.2, np.full(33, z)], 1); r = np.stack([q[::-1] * (w - 0.012), y - 0.052 - (b - 0.030) * np.abs(q[::-1]) ** 2.2, np.full(33, z)], 1); P.append(np.concatenate([f, r]))
        F.append(loft('shield', P, body)); shield = lambda X, Z: (lambda R: R[..., 1] - R[..., 2] * np.abs(np.clip(X / R[..., 0], -1, 1)) ** 2.2)(SH(Z))
        inner = [np.stack([q * (SH(z)[0] - 0.030), SH(z)[1] - 0.060 - (SH(z)[2] - 0.030) * np.abs(q) ** 2.2, np.full(33, z)], 1) for z in np.linspace(0.30, 0.93, 24)]; F.append(loft('inner', inner, dark, close=False, thick=0.006)); F.append(loft('glovebox', along_y([(0.36, 0.125, 0.80, 0.56), (0.30, 0.120, 0.79, 0.57), (0.272, 0.100, 0.77, 0.59)], m=10, e=4.0), dark))
        u, v = np.meshgrid(np.linspace(-1, 1, 25), np.linspace(0, 1, 13), indexing='ij'); F.append(patch('grille', u * (0.075 + 0.030 * v), 0.360 + 0.15 * v, shield, black, 0.003)); [F.append(tube('bar', [(-0.075 - 0.028 * k, shield(np.array(0.08), np.array(0.37 + 0.13 * k)) + 0.006, 0.372 + 0.125 * k), (0, shield(np.array(0.0), np.array(0.37 + 0.13 * k)) + 0.008, 0.372 + 0.125 * k), (0.075 + 0.028 * k, shield(np.array(0.08), np.array(0.37 + 0.13 * k)) + 0.006, 0.372 + 0.125 * k)], 0.0035, dark, n=8)) for k in np.linspace(0, 1, 6)]
        # ---- the nose above the front wheel, the headlight across it
        NZ = np.array([0.565, 0.60, 0.67, 0.75, 0.84, 0.93, 1.01, 1.055]); NO = Pc(NZ, np.array([(0.060, 0.520, 0.06), (0.098, 0.592, 0.12), (0.140, 0.640, 0.17), (0.166, 0.642, 0.19), (0.172, 0.606, 0.18), (0.158, 0.540, 0.15), (0.125, 0.462, 0.10), (0.090, 0.415, 0.06)])); nose = lambda X, Z: (lambda R: R[..., 1] - R[..., 2] * np.abs(np.clip(X / R[..., 0], -1, 1)) ** 2.4 - 0.10 * np.clip(np.abs(X) / R[..., 0] - 0.86, 0, 1) ** 1.0)(NO(Z)); P = []
        for z in np.linspace(0.565, 1.055, 34): w = NO(z)[0]; q = np.sin(np.linspace(-1, 1, 41) * math.pi / 2); f = np.stack([q * w, nose(q * w, np.full(41, z)), np.full(41, z)], 1); r = np.stack([q[::-1][4:-4] * w * 0.95, np.full(33, 0.335), np.full(33, z)], 1); P.append(np.concatenate([f, r]))
        F.append(loft('nose', P, body))
        for x in (1, -1):      # two lamps that sweep up and out, a dark mask between them
            a = np.linspace(0, 1, 21); b = np.linspace(0, 1, 9); A, B = np.meshgrid(a, b, indexing='ij'); X = 0.018 + 0.122 * A; lo = 0.690 + 0.075 * A ** 1.3; hi = 0.752 + 0.066 * A ** 0.9 - 0.035 * np.clip(A - 0.8, 0, 1) ** 1 * 5 * 0.3; Z = lo + (hi - lo) * B; F.append(patch('mask', x * X, Z, nose, black, 0.0015))
            A2, B2 = 0.10 + 0.50 * A, 0.20 + 0.60 * B; X2 = 0.018 + 0.122 * A2; lo = 0.690 + 0.075 * A2 ** 1.3; hi = 0.752 + 0.066 * A2 ** 0.9; F.append(patch('lamp', x * X2, lo + (hi - lo) * B2, nose, lamp, 0.0032)); A3, B3 = 0.05 + 0.90 * A, 0.86 + 0.09 * B; X3 = 0.018 + 0.122 * A3; lo = 0.690 + 0.075 * A3 ** 1.3; hi = 0.752 + 0.066 * A3 ** 0.9; F.append(patch('glow', x * X3, lo + (hi - lo) * B3, nose, glow, 0.0034)); F.append(patch('glass', x * X, 0.690 + 0.075 * A ** 1.3 + (0.062 + 0.066 * A ** 0.9 - 0.075 * A ** 1.3) * B, nose, lens, 0.0062))
            A4 = 0.64 + 0.30 * A; X4 = 0.018 + 0.122 * A4; lo = 0.690 + 0.075 * A4 ** 1.3; hi = 0.752 + 0.066 * A4 ** 0.9; F.append(patch('blink', x * X4, lo + (hi - lo) * (0.22 + 0.52 * B), nose, amber, 0.0030))
        # ---- windscreen: smoked, bent, on the nose
        q = np.linspace(-1, 1, 33); P = []
        for t in np.linspace(0, 1, 16): w = 0.128 + 0.030 * math.sin(t * 2.2) - 0.062 * t ** 5; P.append(np.stack([q * w, 0.500 - 0.165 * t - 0.09 * np.abs(q) ** 2, 0.965 + 0.285 * t - 0.030 * t * np.abs(q) ** 3 + 0 * q], 1))
        F.append(loft('screen', P, screen, close=False, sub=1))
        # ---- handlebar: cover, clocks, grips, levers, mirrors
        gy, gz = path.GRIP[2], path.GRIP[1]; F.append(loft('cover', [np.stack([np.full(32, x), gy + 0.075 - 0.060 * (abs(x) / 0.2) ** 1.6 + sup(ang(32), 2.6)[0] * h, gz + 0.012 - 0.012 * (abs(x) / 0.2) + sup(ang(32), 2.6)[1] * v], 1) for x, h, v in ((-0.205, 0.020, 0.020), (-0.195, 0.030, 0.026), (-0.13, 0.055, 0.036), (0, 0.075, 0.044), (0.13, 0.055, 0.036), (0.195, 0.030, 0.026), (0.205, 0.020, 0.020))], dark)); F.append(loft('clocks', [np.stack([np.cos(ang(32)) * 0.075 * k, gy + 0.045 + np.sin(ang(32)) * 0.040 * k, gz + 0.055 + 0.010 * h + np.sin(ang(32)) * 0.018 * k], 1) for k, h in ((1.0, -1.5), (1.0, 0.6), (0.9, 1.0), (0.4, 0.8))], black))
        F.append(tube('column', [(0, 0.335, 0.92), (0, gy + 0.07, gz)], 0.030, dark))
        for x in (1, -1):
            F.append(tube('bar', [(0.18 * x, gy + 0.020, gz + 0.002), (0.24 * x, gy + 0.004, gz), (0.375 * x, gy - 0.004, gz)], 0.0110, steel)); F.append(tube('grip', [(0.245 * x, gy + 0.003, gz), (0.30 * x, gy, gz), (0.368 * x, gy - 0.004, gz)], 0.0168, rub)); F.append(tube('end', [(0.368 * x, gy - 0.004, gz), (0.392 * x, gy - 0.005, gz)], [0.0185, 0.0165], alu)); F.append(loft('switch', [np.stack([np.full(24, y), gy + 0.008 + sup(ang(24), 3)[0] * a, gz + sup(ang(24), 3)[1] * b], 1) for y, a, b in ((0.195 * x, 0.020, 0.018), (0.205 * x, 0.028, 0.026), (0.232 * x, 0.028, 0.026), (0.242 * x, 0.019, 0.018))], black))
            F.append(tube('lever', [(0.205 * x, gy + 0.050, gz - 0.002), (0.24 * x, gy + 0.078, gz - 0.006), (0.31 * x, gy + 0.076, gz - 0.012), (0.372 * x, gy + 0.066, gz - 0.010)], [0.008, 0.0065, 0.0060, 0.0075], alu)); F.append(loft('cylinder', [np.stack([np.full(20, y), gy + 0.048 + np.cos(ang(20)) * a, gz + 0.026 + np.sin(ang(20)) * a], 1) for y, a in ((0.150 * x, 0.012), (0.155 * x, 0.020), (0.205 * x, 0.020), (0.210 * x, 0.012))], black))
            F.append(tube('stem', [(0.195 * x, gy + 0.045, gz + 0.03), (0.215 * x, gy + 0.050, gz + 0.12), (0.285 * x, gy + 0.030, gz + 0.205), (0.330 * x, gy + 0.018, gz + 0.215)], [0.0065, 0.0055, 0.0050, 0.0070], black)); c = np.array([0.365 * x, gy + 0.010, gz + 0.232]); C, D = sup(ang(36), 2.9)
            F.append(loft('mirror', [c + np.stack([C * 0.073 * k + D * 0.008 * x, np.full(36, d), D * 0.044 * k], 1) for k, d in ((0.35, 0.036), (0.70, 0.028), (0.93, 0.012), (1.0, -0.004), (0.98, -0.010), (0.93, -0.010))], black, cap=(True, False))); F.append(loft('glass_m', [c + np.stack([C * 0.073 * k + D * 0.008 * x, np.full(36, -0.0085), D * 0.044 * k], 1) for k in (0.94, 0.5, 0.1)], mirror, cap=(False, True), sub=0))
        # ---- fork, mudguard, brake
        for x in (0.078, -0.078): G.append(tube('leg', [(x, FY + 0.012, RW + 0.01), (x, FY - 0.055, 0.40), (x, FY - 0.105, 0.52)], [0.024, 0.021, 0.019], dark)); G.append(tube('stanchion', [(x, FY - 0.100, 0.51), (x, FY - 0.160, 0.64)], 0.0145, steel)); G.append(loft('foot', [np.stack([np.full(24, x + d), FY + np.cos(ang(24)) * r, RW + np.sin(ang(24)) * r], 1) for d, r in ((-0.020, 0.018), (-0.016, 0.028), (0.016, 0.028), (0.020, 0.018))], dark))
        a = np.radians(np.linspace(28, 178, 40)); C = np.linspace(-1, 1, 17); P = []
        for t in a: w = 0.074 * (1 - 0.35 * path.smooth(math.radians(60), math.radians(26), t)) * (1 - 0.18 * path.smooth(math.radians(150), math.radians(180), t)); R = 0.292 - 0.048 * np.abs(C) ** 2.6; P.append(np.stack([C * w, FY + R * math.cos(t), RW + R * math.sin(t)], 1))
        G.append(loft('mudguard', P, body, close=False, thick=0.004)); G.append(loft('caliper', [np.stack([np.full(20, x), FY - 0.085 + sup(ang(20), 3)[0] * 0.030, RW + 0.075 + sup(ang(20), 3)[1] * 0.045], 1) for x in (-0.095, -0.055)], black))
        # ---- engine and transmission beside the rear wheel, silencer on the right
        B = [loft('case', along_y([(-0.24, 0.030, 0.30, 0.17), (-0.32, 0.040, 0.36, 0.15), (-0.45, 0.042, 0.36, 0.17), (-0.60, 0.042, 0.35, 0.18), (-0.70, 0.032, 0.32, 0.20)], e=3.4, m=20) + [-0.115, 0, 0], alu), loft('silencer', along_y([(-0.40, 0.030, 0.27, 0.20), (-0.46, 0.048, 0.33, 0.21), (-0.70, 0.054, 0.40, 0.25), (-0.86, 0.050, 0.44, 0.31), (-0.90, 0.030, 0.43, 0.35)], e=2.4, m=20) + [0.150, 0, 0], dark), tube('pipe', [(0.06, -0.20, 0.20), (0.12, -0.30, 0.17), (0.145, -0.42, 0.23)], 0.018, steel), loft('hugger', [np.stack([np.linspace(-1, 1, 13) * 0.075, RY + 0.292 * math.cos(t) + 0 * np.linspace(-1, 1, 13), RW + (0.292 - 0.03 * np.abs(np.linspace(-1, 1, 13)) ** 2.5) * math.sin(t)], 1) for t in np.radians(np.linspace(40, 175, 24))], dark, close=False, thick=0.004)]
        B += [tube('shock', [(x, -0.72, 0.34), (x, -0.62, 0.60)], [0.022, 0.026], dark) for x in (-0.13, 0.13)]
        for o in F: o.parent = s.frame
        for o in G: o.parent = s.front
        for o in B: o.parent = s.root
        for o in wheel('wf', FY, (tyre, rim, steel), True): o.parent = s.wf
        for o in wheel('wr', RY, (tyre, rim, steel), False): o.parent = s.wr
        t = path.instants(); r = path.ride(t, 'M'); n = len(t); I = np.tile(np.eye(4), (n, 1, 1)); M = I.copy(); c, q = np.cos(r['pitch']), np.sin(r['pitch']); M[:, 1, 1], M[:, 1, 2], M[:, 2, 1], M[:, 2, 2] = c, -q, q, c; M[:, 2, 3] = r['heave']; s.sprung = M
        def turn(y): A = I.copy(); a = -r['wheel']; c, q = np.cos(a), np.sin(a); A[:, 1, 1], A[:, 1, 2], A[:, 2, 1], A[:, 2, 2] = c, -q, q, c; A[:, 1, 3], A[:, 2, 3] = y, RW - 0.003; return A
        [Rider.key(s, o, m) for o, m in ((s.frame, M), (s.wf, turn(FY)), (s.wr, turn(RY)))]
    def pose(s, f, blur=True): pass
# ---- the driver
CLOTH = dict(jacket=(0.052, 0.060, 0.070), jeans=(0.050, 0.068, 0.115), glove=(0.018, 0.017, 0.016), shoe=(0.070, 0.045, 0.030))
def helmet(R):
    """a full-face helmet: shell, chin guard, tinted visor with its seal, vents"""
    st = np.array([(1.400, 0.076, 0.200, 0.430), (1.412, 0.098, 0.172, 0.468), (1.440, 0.116, 0.150, 0.500), (1.475, 0.126, 0.142, 0.508), (1.515, 0.131, 0.138, 0.499), (1.555, 0.133, 0.138, 0.484), (1.595, 0.130, 0.145, 0.466), (1.635, 0.118, 0.164, 0.438), (1.668, 0.096, 0.196, 0.402), (1.692, 0.062, 0.240, 0.356), (1.701, 0.020, 0.286, 0.312)]); H = Pc(st[:, 0], st[:, 1:]); n = 96; a = ang(n); P = []
    def pt(z, t):      # t: angle from straight ahead, to the right
        w, b, f = H(z)[..., 0], H(z)[..., 1], H(z)[..., 2]; mid = b + (f - b) * 0.46; c, s = np.cos(t), np.sin(t); e = 2 / 2.25; y = np.sign(c) * np.abs(c) ** e; return np.stack([np.sign(s) * np.abs(s) ** e * w, np.where(c > 0, mid + y * (f - mid), mid + y * (mid - b)), np.broadcast_to(z, np.shape(t)) + 0 * w], -1)
    zz = np.concatenate([np.linspace(1.400, 1.66, 44), np.linspace(1.665, 1.701, 12)]); shell = mat('h_shell', (0.34, 0.35, 0.36), 0.24, **{'Coat Weight': 1.0, 'Coat Roughness': 0.04}); C = np.array([0, 0.31, 1.56])
    def port(z, t):      # 1 inside the opening for the eyes
        hi, lo = 1.612 - 0.020 * (t / 1.3) ** 2, 1.508 + 0.030 * np.abs(t / 1.3) ** 2.5; return path.smooth(0, 0.007, hi - z) * path.smooth(0, 0.007, z - lo) * path.smooth(0, 0.07, 1.30 - np.abs(t))
    for z in zz: t = (a + math.pi) % (2 * math.pi) - math.pi; q = pt(np.full(n, z), t); d = q - C; d /= np.linalg.norm(d, axis=1, keepdims=True); P.append(q - d * (0.010 * port(z, t))[:, None])
    O = [loft('helmet', P, shell, cap=(False, True), sub=1)]
    seal = mat('h_seal', (0.012, 0.012, 0.012), 0.7); vis = mat('h_visor', (0.010, 0.011, 0.014), 0.05, **{'IOR': 1.7}); u = np.linspace(-1, 1, 61); v = np.linspace(0, 1, 13); Uu, Vv = np.meshgrid(u, v, indexing='ij'); t = Uu * 1.32
    def band(name, grow, off, m): w = 1.32 + grow * 6; t = Uu * w; e = np.abs(Uu) ** 9; hi, lo = 1.612 - 0.020 * (t / 1.3) ** 2 + grow, 1.508 + 0.030 * np.abs(t / 1.3) ** 2.5 - grow; mid = (hi + lo) / 2; hi, lo = hi + (mid - hi) * e * 0.55, lo + (mid - lo) * e * 0.55; q = pt(lo + (hi - lo) * Vv, t); d = q - C; d /= np.linalg.norm(d, axis=-1, keepdims=True); return loft(name, q + d * off, m, close=False, thick=0.0016)
    O += [band('h_seal', 0.0045, 0.0004, seal), band('h_visor', 0.0005, 0.0036, vis)]
    for x in (1, -1): c = pt(np.array(1.556), np.array(1.40 * x)); O.append(loft('h_disc', [c + np.stack([np.full(28, x * d), np.cos(ang(28)) * r, np.sin(ang(28)) * r], 1) for d, r in ((-0.004, 0.021), (0.005, 0.021), (0.007, 0.017))], seal))
    for x in (-0.030, 0.030): t = np.linspace(-0.09, 0.09, 9) + x * 3.2; O.append(loft('h_vent', np.stack([pt(np.full(9, z), t) + [0, 0.0012, 0] for z in np.linspace(1.449, 1.468, 5)]), seal, close=False))
    ho = mat('h_neck', (0.014, 0.014, 0.015), 0.9); O.append(loft('h_neck', [pt(np.full(n, 1.401), a) * [1 - k, 1, 1] + (np.array([0, 0.315, 1.401]) - pt(np.full(n, 1.401), a)) * [0, k, 0] + [0, 0, 0.004 * k] for k in (0.0, 0.12, 0.25, 0.36)], ho, cap=(False, False))); return O
class Driver(Rider):
    """the same body, dressed: jacket to the wrists, trousers to the shoes"""
    def __init__(s, data, maps, moto):
        s.moto = moto; super().__init__(data, maps, 2, plain={0: CLOTH['jacket'], 1: CLOTH['jeans'], 2: CLOTH['jeans'], 3: CLOTH['glove']}, hat=helmet, look=dict(CALM_N=0)); s.root.parent = moto.frame; s.gust = np.full(3 * path.N, 0.16); M = s.headed(None)
        for o in s.head: o.parent = s.root; s.key(o, M)
    def _bike(s): pass
    def _loose(s, b, kind=None, k='fabric'):
        p, n = b['p'], b['n']; x, y, z = p.T; ar = np.abs(x)
        if k == 'fabric':
            kd = np.round(kind); hem = np.clip((ar - 0.185) / 0.03, 0, 1) * np.clip((1.33 - y) / 0.10, 0, 1); w = np.where(kd == 0, (0.024 + 0.016 * np.clip((1.36 - y) / 0.20, 0, 1)) * (1 - hem) + 0.0145 * hem, np.where(kd == 1, 0.013, np.where(kd == 2, 0.016 + 0.008 * np.clip((0.50 - y) / 0.10, 0, 1), 0.003)))
        else: leg = (y < 0.90) & (z < 0.30); arm = (~leg) & (y < 1.25); s.part = np.where(leg, 1.0, 0.0); wr = np.linalg.norm(p - np.array([0, 0.93, 0.50]) * [0, 1, 1] - np.stack([x, 0 * x, 0 * x], 1), axis=1); w = np.where(leg, 0.0155, np.where(arm, 0.0150 + 0.003 * np.clip((1.14 - y) / 0.06, 0, 1), 0.012))
        s.rest = getattr(s, 'rest', {}); s.rest[k] = p.copy(); off = n * w[:, None]
        ridge = lambda h, e=1.6: 1 - np.abs(np.sin(h)) ** (1 / e)      # a fold: narrow crest, wide valley
        a = np.arctan2(x, z - 0.10); wob = np.sin(x * 23 + y * 17 + 1) + 0.6 * np.sin(z * 31 - y * 11 + 2)
        if k == 'fabric':
            # the jacket hangs from the shoulders like a barrel: the breast, the waist and the small of the back are bridged by the cloth
            top = np.round(kind) == 0; Y = 1.04 + 0.75 * ((y - 1.04) * 0.747 + (z + 0.20) * 0.664); Z = (z + 0.20) * 0.747 - (y - 1.04) * 0.664; tr = top * (1 - ss(0.165, 0.215, ar)) * (1 - ss(1.345, 1.405, Y))      # (at rest the body leans forward: Y along the spine, Z to the breast)
            A = np.arctan2(x, Z); rr = np.hypot(x, Z); q = top & (ar < 0.20); nA, nY = 48, 26; ia, iy = np.floor((A + math.pi) / (2 * math.pi) * nA).astype(int) % nA, np.clip(((Y - 0.98) / 0.46 * nY).astype(int), 0, nY - 1); g = np.zeros((nY, nA)); np.maximum.at(g, (iy[q], ia[q]), rr[q]); wt = (g > 0).astype(float)
            def soft(m, sy, sa): f = np.fft.fft2(np.concatenate([m, np.zeros_like(m)])); gy = np.exp(-0.5 * (np.minimum(np.arange(2 * nY), 2 * nY - np.arange(2 * nY)) / sy) ** 2); ga = np.exp(-0.5 * (np.minimum(np.arange(nA), nA - np.arange(nA)) / sa) ** 2); return np.real(np.fft.ifft2(f * np.fft.fft2(gy[:, None] * ga[None])))[:nY]
            env = soft(g ** 5, 2.6, 4.2) / np.maximum(soft(wt, 2.6, 4.2), 1e-6); env = np.maximum(env, 0) ** 0.2; fa, fy = (A + math.pi) / (2 * math.pi) * nA - 0.5, np.clip((Y - 0.98) / 0.46 * nY - 0.5, 0, nY - 1.001); a0, y0 = np.floor(fa).astype(int), np.floor(fy).astype(int); u, v = fa - a0, fy - y0; E_ = lambda j_, i_: env[np.clip(j_, 0, nY - 1), i_ % nA]; R_ = (E_(y0, a0) * (1 - u) + E_(y0, a0 + 1) * u) * (1 - v) + (E_(y0 + 1, a0) * (1 - u) + E_(y0 + 1, a0 + 1) * u) * v
            out = np.stack([np.sin(A), -0.664 * np.cos(A), 0.747 * np.cos(A)], 1); ease = np.maximum(R_ - rr, 0) + 0.020 + 0.034 * ss(1.34, 1.14, Y); sg = np.sign(x)
            fold = 0.0125 * ridge(Y * 26 + ar * 34 + 0.35 * wob + 0.6 * sg) * ss(1.05, 1.18, Y) * ss(0.02, 0.10, ar) + 0.0150 * ridge(Y * 52 + 0.55 * wob + 0.8 * np.sin(A * 3)) * ss(1.17, 1.06, Y) + 0.0060 * ridge(A * 6 + Y * 14 + 0.5 * wob) * ss(1.38, 1.25, Y)
            off = off * (1 - tr[:, None]) + (out * (ease + fold)[:, None]) * tr[:, None]; sl = top * ss(0.17, 0.23, ar); off += n * (sl * 0.0075 * ridge(y * 44 + ar * 20 + a * 1.4 + 0.5 * wob))[:, None]
            tro = np.isin(np.round(kind), (1, 2)); off += n * (tro * (0.0045 * ridge(y * 30 + a * 1.2 + 0.7 * wob) + 0.006 * ridge(y * 55 + a * 1.5 + 0.5 * wob) * (ss(0.98, 1.04, y) + ss(0.56, 0.46, y))))[:, None]
        else: off += n * (np.where(arm, 0.0085 * ridge(y * 46 + z * 40 + a * 1.4 + 0.5 * wob), 0) + np.where(leg, 0.0055 * ridge(y * 38 + a * 1.3 + 0.7 * wob) + 0.006 * np.exp(-((y - 0.53) / 0.06) ** 2) * ridge(y * 70 + a), 0))[:, None]
        b['loose'] = off; _, wl = np.unique(np.round(p * 2e4).astype('i8'), axis=0, return_inverse=True); wl = wl.ravel(); c = np.bincount(wl); b['loose'] = np.stack([np.bincount(wl, b['loose'][:, q]) for q in range(3)], 1)[wl] / c[wl][:, None]
    def _cloth(s, name, col, col2=None):
        """woven cloth with soft creases; two colours by the attribute `kind` when col2 is given"""
        m = mat(name, col, 0.80, **{'Specular IOR Level': 0.22, 'Sheen Weight': 0.12, 'Sheen Roughness': 0.5}); t = m.node_tree; b = t.nodes['Principled BSDF']; tc = t.nodes.new('ShaderNodeUVMap'); n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 14; n.inputs['Detail'].default_value = 5; n.inputs['Distortion'].default_value = 0.8; t.links.new(tc.outputs[0], n.inputs['Vector']); bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.010; bp.inputs['Strength'].default_value = 0.8; t.links.new(n.outputs[0], bp.inputs['Height']); t.links.new(bp.outputs[0], b.inputs['Normal'])
        if col2: at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'part'; mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (*col, 1); mx.inputs[7].default_value = (*col2, 1); t.links.new(at.outputs['Fac'], mx.inputs[0]); t.links.new(mx.outputs[2], b.inputs['Base Color'])
        return m
    def _mat_fabric(s):
        m = Rider._mat_fabric(s); t = m.node_tree; b = t.nodes['Principled BSDF']; N = lambda k: t.nodes.new('ShaderNode' + k); L = t.links.new; at = N('Attribute'); at.attribute_name = 'rest'; sp = N('SeparateXYZ'); L(at.outputs['Vector'], sp.inputs[0]); M = lambda op, a, c: Rider._m(t, op, a, c); x, y, z = sp.outputs
        ed = lambda v, lo, hi: M('MULTIPLY', M('GREATER_THAN', v, lo), M('LESS_THAN', v, hi)); up = M('GREATER_THAN', y, 0.9); al = M('ADD', 1.04, M('MULTIPLY', 0.75, M('ADD', M('MULTIPLY', M('SUBTRACT', y, 1.04), 0.747), M('MULTIPLY', M('ADD', z, 0.20), 0.664)))); fr = M('GREATER_THAN', M('SUBTRACT', M('MULTIPLY', M('ADD', z, 0.20), 0.747), M('MULTIPLY', M('SUBTRACT', y, 1.04), 0.664)), 0.02); src = b.inputs['Base Color'].links[0].from_socket
        def over(src, f, col, rough=None): q = N('Mix'); q.data_type = 'RGBA'; L(f, q.inputs[0]); L(src, q.inputs[6]); q.inputs[7].default_value = (*col, 1); return q.outputs[2]
        yoke = M('MULTIPLY', ed(M('ADD', y, M('MULTIPLY', M('ABSOLUTE', x, 0), 0.25)), 1.375, 9), M('LESS_THAN', M('ABSOLUTE', x, 0), 0.60)); band = ed(M('ADD', y, M('MULTIPLY', M('ABSOLUTE', x, 0), 0.25)), 1.345, 1.375); zipp = M('MULTIPLY', M('LESS_THAN', M('ABSOLUTE', x, 0), 0.0045), M('MULTIPLY', up, fr))
        is0 = N('Attribute'); is0.attribute_name = 'kind'; top = M('LESS_THAN', is0.outputs['Fac'], 0.5); src = over(src, M('MULTIPLY', yoke, top), (0.115, 0.125, 0.135)); src = over(src, M('MULTIPLY', band, top), (0.46, 0.47, 0.47)); src = over(src, M('MULTIPLY', zipp, top), (0.012, 0.012, 0.013)); pk = M('MULTIPLY', M('LESS_THAN', M('ABSOLUTE', M('SUBTRACT', M('ADD', al, M('MULTIPLY', M('ABSOLUTE', x, 0), 0.5)), 1.165), 0), 0.0035), M('MULTIPLY', ed(M('ABSOLUTE', x, 0), 0.055, 0.125), fr)); src = over(src, M('MULTIPLY', pk, top), (0.012, 0.012, 0.013)); src = over(src, M('MULTIPLY', M('MULTIPLY', M('LESS_THAN', al, 1.040), up), top), (0.030, 0.034, 0.040)); L(src, b.inputs['Base Color'])
        c = s._cloth('driver_creases', (0, 0, 0)); cn = c.node_tree.nodes; n0 = N('TexNoise'); n0.inputs['Scale'].default_value = 14; n0.inputs['Detail'].default_value = 5; n0.inputs['Distortion'].default_value = 0.8; uv = N('UVMap'); L(uv.outputs[0], n0.inputs['Vector']); bp = N('Bump'); bp.inputs['Distance'].default_value = 0.012; bp.inputs['Strength'].default_value = 0.8; L(n0.outputs[0], bp.inputs['Height']); L(bp.outputs[0], b.inputs['Normal']); return m
    def _mat_skin(s): return s._cloth('driver_sleeves', CLOTH['jacket'], CLOTH['jeans'])
    def _mat_gear(s): return mat('driver_shoes', CLOTH['shoe'], 0.55)
    def pose(s, f, blur=True):
        for k, b in s.body.items():
            P, Nn = s.bend(k, 3 * f + 1); s._keys(b['o'], P, [s.bend(k, 3 * f + j)[0] for j in (0, 2)] if blur else None, f); me = b['o'].data
            if k != 'gear' and k != 'lens':      # (light falls on the folds themselves, not on the body under them)
                if 'T3' not in b: me.calc_loop_triangles(); t = np.empty(len(me.loop_triangles) * 3, 'i4'); me.loop_triangles.foreach_get('vertices', t); b['T3'] = t.reshape(-1, 3)
                t = b['T3']; F = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]); w = b['weld'][t]; m = b['weld'].max() + 1; N_ = np.stack([sum(np.bincount(w[:, c], F[:, q], m) for c in range(3)) for q in range(3)], 1)[b['weld']]; Nn = N_ / np.maximum(np.linalg.norm(N_, axis=1, keepdims=True), 1e-12)
            me.normals_split_custom_set_from_vertices(Nn.astype('f4')); me.update()
