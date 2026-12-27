"""An old river town just after sunset, the ground still wet.   python scene.py <data> <assets> <out> <pictures> [W H samples] ; env: SKY=8k CROP=x0,x1,y0,y1 THREADS"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); os.environ.setdefault('EXPO', '2.45'); os.environ.setdefault('BOUNCE', '4')
from base import *; import base, trees, town; from noise import fbm, ss; from mend import mend; from path import ride, when, SHOTS, YB, X0, LONG, deck; from rider import Rider
K = os.path.dirname(os.path.abspath(__file__)); AIRY = 5200.0; base.HAZE[:] = [0.16, 0.24, 0.46]; base.AIR = 0.12
WATER = -2.7; X1 = X0 + LONG; HOUSE = -5.6; WARM = (1.0, 0.56, 0.22); BW = 3.3
def ground_z(x, y):
    """the quay: road, kerbs, pavements; it climbs a little to meet the bridge"""
    a = np.abs(x); z = 0.010 * (1 - np.clip(a / HALF, 0, 1)) + 0.13 * (a > HALF + 0.001) + 0.003 * fbm(x, y, 2.2, 3, 0.5, 2); k = ss(11.5, 3.6, np.abs(y - YB)); return z * (1 - k) + (deck(x) - 0.02) * k
def named(sc, n, B, k, m):
    """a mesh from the bag"""
    V, F, U_, tn = B.get(k); me = bpy.data.meshes.new(n); me.from_pydata(V.tolist(), [], F); me.uv_layers.new(name='UVMap').data.foreach_set('uv', U_[np.concatenate([np.asarray(f) for f in F])].astype('f4').ravel()); me.attributes.new('tone', 'FLOAT', 'POINT').data.foreach_set('value', tn.astype('f4')); me.materials.append(m); o = bpy.data.objects.new(n, me); sc.collection.objects.link(o)
    if k == 'iron': me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); me.set_sharp_from_angle(angle=0.7)
    return o
def materials(A):
    M = {}
    def new(n, rough=0.8, spec=0.3): m, nt, b = new_mat(n); t = T(nt, A); b.inputs['Roughness'].default_value = rough; b.inputs['Specular IOR Level'].default_value = spec; M[n] = m; return m, t, b, t.n('UVMap', uv_map='UVMap').outputs[0]
    def bump(t, b, h, d): bp = t.n('Bump'); bp.inputs['Distance'].default_value = d; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    m, t, b, uv = new('wall', 0.88, 0.2); P = t.n('NewGeometry').outputs['Position']; q = t.attr('tone'); cr = t.n('ValToRGB'); e = cr.color_ramp; e.interpolation = 'CONSTANT'; cols = [(0.62, 0.50, 0.34), (0.58, 0.36, 0.22), (0.66, 0.60, 0.48), (0.50, 0.42, 0.33), (0.60, 0.44, 0.36), (0.68, 0.55, 0.32), (0.46, 0.45, 0.40)]
    while len(e.elements) < len(cols): e.elements.new(0.5)
    for i, c in enumerate(cols): e.elements[i].position = i / len(cols); e.elements[i].color = (*c, 1)
    t.l(q, cr.inputs[0]); c0, r0, h0 = t.pbr('plastered_wall_04', t.scale(uv, 1 / 3.0)); gb = t.n('RGBToBW'); t.l(c0, gb.inputs[0]); n1, n2 = t.noise(P, 0.9, 6, 0.68), t.noise(P, 6.0, 4, 0.6); col = t.mix(1.0, cr.outputs[0], t.mix(t.ramp(n1, 0.35, 0.68), (0.62, 0.60, 0.58), (1.05, 1.04, 1.0)), 'MULTIPLY'); col = t.mix(0.5, col, t.mix(1.0, col, t.mix(gb.outputs[0], (0.4, 0.4, 0.4), (2.0, 2.0, 2.0)), 'MULTIPLY')); z = t.n('SeparateXYZ'); t.l(P, z.inputs[0]); col = t.mix(t.ramp(t.math('ADD', z.outputs[2], t.math('MULTIPLY', n2, 1.4)), 1.9, 0.8, 0, 0.55), col, t.mix(1.0, col, (0.45, 0.43, 0.42), 'MULTIPLY')); t.l(col, b.inputs['Base Color']); bump(t, b, t.math('ADD', n1, t.math('MULTIPLY', n2, 0.4)), 0.02); haze(t, b, AIRY)
    for n, f, sz, tint, d in (('stone', 'large_sandstone_blocks_01', 1.6, (0.95, 0.92, 0.88), 0.02), ('bridge', 'large_sandstone_blocks_01', 2.1, (1.20, 1.12, 0.98), 0.03), ('quaywall', 'medieval_blocks_05', 2.6, (0.62, 0.60, 0.56), 0.05)):
        m, t, b, uv = new(n, 0.75, 0.35); P = t.n('NewGeometry').outputs['Position']; c, r_, h = t.pbr(f, t.scale(uv, 1 / sz)); c2, _, _ = t.pbr(f, t.scale(uv, 1 / sz / 2.3, 0.0, (0.3, 0.7, 0))); n1 = t.noise(P, 0.45, 5, 0.65); col = t.mix(1.0, t.mix(0.30, c, c2), t.mix(t.ramp(n1, 0.35, 0.68), tuple(k * 0.62 for k in tint), tint), 'MULTIPLY'); z = t.n('SeparateXYZ'); t.l(P, z.inputs[0]); wet = t.ramp(t.math('ADD', z.outputs[2], t.math('MULTIPLY', n1, 0.7)), WATER + 1.35, WATER + 0.55); col = t.mix(t.math('MULTIPLY', wet, 0.8), col, (0.030, 0.034, 0.022)); t.l(col, b.inputs['Base Color']); t.l(t.math('SUBTRACT', 0.72, t.math('MULTIPLY', wet, 0.45)), b.inputs['Roughness']); bump(t, b, h, d); haze(t, b, AIRY)
    m, t, b, uv = new('trim', 0.8, 0.3); P = t.n('NewGeometry').outputs['Position']; n1 = t.noise(P, 5, 5, 0.65); col = t.mix(1.0, t.mix(n1, (0.30, 0.27, 0.22), (0.58, 0.53, 0.44)), t.mix(t.attr('tone'), (0.72, 0.70, 0.68), (1.15, 1.12, 1.05)), 'MULTIPLY'); t.l(col, b.inputs['Base Color']); bump(t, b, n1, 0.012); haze(t, b, AIRY)
    m, t, b, uv = new('tiles', 0.8, 0.3); c, r_, h = t.pbr('clay_roof_tiles_02', t.scale(uv, 1 / 2.4)); t.l(t.mix(1.0, c, t.mix(t.attr('tone'), (0.55, 0.60, 0.62), (0.95, 0.85, 0.78)), 'MULTIPLY'), b.inputs['Base Color']); bump(t, b, h, 0.05); haze(t, b, AIRY)
    m, t, b, uv = new('paint', 0.5, 0.4); cr = t.n('ValToRGB'); e = cr.color_ramp; e.interpolation = 'CONSTANT'; cols = [(0.055, 0.11, 0.10), (0.16, 0.20, 0.22), (0.20, 0.07, 0.045), (0.08, 0.13, 0.19), (0.24, 0.22, 0.17), (0.07, 0.10, 0.05)]
    while len(e.elements) < len(cols): e.elements.new(0.5)
    for i, c in enumerate(cols): e.elements[i].position = i / len(cols); e.elements[i].color = (*c, 1)
    t.l(t.attr('tone'), cr.inputs[0]); t.l(t.mix(1.0, cr.outputs[0], t.mix(t.noise(t.n('NewGeometry').outputs['Position'], 3, 5, 0.65), (0.6, 0.6, 0.6), (1.3, 1.3, 1.3)), 'MULTIPLY'), b.inputs['Base Color']); haze(t, b, AIRY)
    m, t, b, uv = new('frame', 0.5, 0.4); b.inputs['Base Color'].default_value = (0.42, 0.40, 0.36, 1); haze(t, b, AIRY)
    m, t, b, uv = new('iron', 0.38, 0.5); b.inputs['Base Color'].default_value = (0.018, 0.021, 0.020, 1)
    m, t, b, uv = new('glass', 0.05, 0.6); b.inputs['Base Color'].default_value = (0.012, 0.014, 0.018, 1); bump(t, b, t.noise(t.n('NewGeometry').outputs['Position'], 1.4, 2, 0.5), 0.004)
    # a lit window: the warm wall of a room behind curtains, never the same
    m, t, b, uv = new('lit', 0.08, 0.6); s = t.n('SeparateXYZ'); t.l(uv, s.inputs[0]); q = t.attr('tone'); u, v = s.outputs[0], s.outputs[1]; mid = t.math('ABSOLUTE', t.math('SUBTRACT', u, 0.5)); fold = t.math('ADD', 0.80, t.math('MULTIPLY', t.math('SINE', t.math('MULTIPLY', u, 75.0)), 0.20)); open_ = t.math('ADD', 0.10, t.math('MULTIPLY', q, 0.34)); cur = t.ramp(t.math('SUBTRACT', mid, open_), 0.0, 0.012); room = t.math('ADD', 0.28, t.math('MULTIPLY', t.math('POWER', v, 1.6), 0.9)); fur = t.ramp(t.noise(t.scale(uv, 2.6), 1.0, 2, 0.4), 0.42, 0.50, 0.35, 1.0); lum = t.math('ADD', t.math('MULTIPLY', t.math('MULTIPLY', cur, fold), 0.75), t.math('MULTIPLY', t.math('SUBTRACT', 1.0, cur), t.math('MULTIPLY', room, fur))); b.inputs['Base Color'].default_value = (0.02, 0.016, 0.012, 1); t.l(t.mix(q, (1.0, 0.50, 0.18), (1.0, 0.68, 0.34)), b.inputs['Emission Color']); t.l(t.math('MULTIPLY', lum, t.math('ADD', 0.55, t.math('MULTIPLY', t.math('FRACT', t.math('MULTIPLY', q, 7.3)), 1.0))), b.inputs['Emission Strength'])
    m, t, b, uv = new('lamp', 0.2, 0.3); b.inputs['Base Color'].default_value = (0.05, 0.04, 0.03, 1); b.inputs['Emission Color'].default_value = (1.0, 0.52, 0.17, 1); b.inputs['Emission Strength'].default_value = 3.6
    m, t, b, uv = new('hill', 1.0, 0.0); t.l(t.mix(t.noise(t.n('NewGeometry').outputs['Position'], 1 / 90, 6, 0.65), (0.018, 0.026, 0.014), (0.07, 0.075, 0.04)), b.inputs['Base Color']); haze(t, b, AIRY); return M
def drained(p, S, D):
    """no still water where he rides away from us: small hollows there mirror the dark eaves and look like specks in the air"""
    w = smooth(24, 32, S) * (1 - smooth(68, 73, S)) * (1 - smooth(0.4, 1.2, D)); w = np.maximum(w, smooth(49.5, 50.5, S) * (1 - smooth(53.0, 54.0, S))); return p - w * np.maximum(0, p - 0.47)
def wet(sc, A):
    """asphalt after the rain: dark, shining in patches, still water in the hollows"""
    mend(A); m, nt, b = new_mat('wet'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; c1, r1, h1 = t.pbr('asphalt_mended', t.scale(uv, 1 / 2.4)); c2, r2, h2 = t.pbr('asphalt_mended', t.scale(uv, 1 / 3.5, 2.1, (0.37, 0.61, 0))); mk = t.ramp(t.attr('mk'), 0.42, 0.58); col = t.mix(mk, c1, c2); h = t.math('ADD', t.math('MULTIPLY', h1, t.math('SUBTRACT', 1.0, mk)), t.math('MULTIPLY', h2, mk)); pd = t.math('ADD', t.attr('pool'), t.math('MULTIPLY', t.math('SUBTRACT', 0.5, h), 0.22)); pool = t.ramp(pd, 0.60, 0.66); damp = t.ramp(pd, 0.38, 0.62)
    col = t.mix(1.0, col, t.mix(damp, (0.62, 0.62, 0.64), (0.34, 0.34, 0.36)), 'MULTIPLY'); t.l(col, b.inputs['Base Color']); t.l(t.math('ADD', t.math('MULTIPLY', t.math('SUBTRACT', 1.0, damp), 0.24), t.math('ADD', 0.030, t.math('MULTIPLY', t.math('SUBTRACT', 1.0, pool), 0.17))), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.55; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.006; t.l(t.math('SUBTRACT', 1.0, t.math('MULTIPLY', pool, 0.985)), bp.inputs['Strength']); t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    s = np.concatenate([np.arange(-160, 40, 0.5), np.arange(40, 125, 0.10), np.arange(125, 330, 0.35)]); d = np.linspace(-HALF, HALF, 45); S, D = (q.ravel() for q in np.meshgrid(s, d, indexing='ij')); f = lambda k, o, n=4: 0.5 + 0.36 * fbm(S, D, k, n, 0.6, o); track = np.exp(-((np.abs(D) - 1.05) / 0.40) ** 2) + 1.1 * np.exp(-((np.abs(D) - HALF + 0.12) / 0.28) ** 2); quadmesh(sc, 'road', np.stack([D, S, ground_z(D, S)], 1), quads(len(s), len(d)), m, np.stack([D, S], 1), mk=f(1.25, 2), pool=drained(f(1.9, 1, 5) + 0.09 * track - 0.03, S, D))
    x = np.arange(X0 - 9, X1 + 9.1, 0.25); y = np.linspace(YB - BW + 0.35, YB + BW - 0.35, 25); X, Y = (q.ravel() for q in np.meshgrid(x, y, indexing='ij')); quadmesh(sc, 'deck', np.stack([X, Y, deck(X) + 0.004 * (1 - np.abs(Y - YB) / BW)], 1), quads(len(x), 25), m, np.stack([Y, X], 1), mk=0.5 + 0.36 * fbm(X, Y, 1.25, 4, 0.6, 2), pool=0.5 + 0.36 * fbm(X, Y, 1.9, 5, 0.6, 1))
    # pavements of worn slabs, a kerb of granite
    p, nt, b = new_mat('slabs'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; c, r_, h = t.pbr('large_sandstone_blocks_01', t.scale(uv, 1 / 2.2, math.pi / 2)); pd = t.math('ADD', t.attr('pool'), t.math('MULTIPLY', t.math('SUBTRACT', 0.5, h), 0.35)); damp = t.ramp(pd, 0.32, 0.60); t.l(t.mix(1.0, c, t.mix(damp, (0.58, 0.55, 0.52), (0.34, 0.33, 0.32)), 'MULTIPLY'), b.inputs['Base Color']); t.l(t.math('ADD', 0.10, t.math('MULTIPLY', t.math('SUBTRACT', 1.0, damp), 0.38)), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.5; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.012; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    for n, a0, a1 in (('pa', HALF, X0), ('pb', HOUSE - 0.3, -HALF)): d = np.linspace(a0, a1, 12); S, D = (q.ravel() for q in np.meshgrid(s, d, indexing='ij')); z = ground_z(np.where(np.abs(D) <= HALF + 1e-6, np.sign(D) * (HALF + 0.01), D), S); quadmesh(sc, n, np.stack([D, S, z], 1), quads(len(s), 12), p, np.stack([D, S], 1), pool=0.5 + 0.36 * fbm(S, D, 1.6, 5, 0.6, 3))
    return p
def world(sc, A):
    M = materials(A); B = town.Bag(); r = np.random.default_rng(21); L = []; slabs = wet(sc, A)
    y = -128.0
    while y < 322:
        w = r.uniform(5.6, 9.4)
        if y < YB + 5 and y + w > YB - 5: y = YB + 5.5; continue      # (a street goes up from the bridge)
        town.house(B, r, HOUSE + r.uniform(-0.12, 0.0), 1, y, w, r.random(), 3 if r.random() < 0.7 else 2, 20 < y < 160, 0.38); y += w + (0.0 if r.random() < 0.85 else 1.8)
    y = -150.0; XF = X1 + 7.5
    while y < 480:
        w = r.uniform(5.6, 10.0)
        if y < YB + 5 and y + w > YB - 5: y = YB + 5.5; continue
        town.house(B, r, XF + r.uniform(0, 0.3), -1, y, w, r.random(), 3 if r.random() < 0.75 else 2, False, 0.42); y += w + (0.0 if r.random() < 0.85 else 2.2)
    for k in range(46): sx = 1 if r.random() < 0.35 else -1; yy = r.uniform(-60, 460); xx = HOUSE - r.uniform(13, 45) if sx > 0 else XF + r.uniform(13, 70); n0 = len(B.d['wall'][0]), len(B.d['tiles'][0]); town.house(B, r, xx, sx, yy, r.uniform(6, 11), r.random(), 3, False, 0.25)
    # the church on the other bank
    cx, cy = XF + 26, 262.0; c = 0.33; town.box(B, 'stone', (cx, cy, 13), (6.2, 6.2, 27), 0.5); [town.box(B, 'trim', (cx, cy, z), (6.6, 6.6, 0.3)) for z in (9.5, 18.5, 26.5)]; q = np.array([(-3.4, -3.4, 26.6), (3.4, -3.4, 26.6), (3.4, 3.4, 26.6), (-3.4, 3.4, 26.6), (0, 0, 40.0)]) + [cx, cy, 0]; B.add('tiles', q, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], np.stack([q[:, 0] + q[:, 1], q[:, 2]], 1), 0.2); [town.box(B, 'glass', (cx + dx, cy + dy, 22.4), sz) for dx, dy, sz in ((-3.1, -1.1, (0.1, 1.0, 3.4)), (-3.1, 1.1, (0.1, 1.0, 3.4)), (-1.1, -3.1, (1.0, 0.1, 3.4)), (1.1, -3.1, (1.0, 0.1, 3.4)))]; town.box(B, 'stone', (cx + 13, cy, 6), (22, 10, 13), 0.5); q = np.array([(2, -5.5, 12.4), (24.5, -5.5, 12.4), (24.5, 0, 18.5), (2, 0, 18.5), (2, 5.5, 12.4), (24.5, 5.5, 12.4)]) + [cx, cy, 0]; B.add('tiles', q, [(0, 1, 2, 3), (4, 5, 2, 3)], np.stack([q[:, 0], q[:, 2] * 1.4], 1), 0.3)
    # quays: walls down to the water, copings, railings
    for xq, sg in ((X0, 1), (X1, -1)):
        for a, b_ in ((-160.0, YB - BW), (YB + BW, 480.0)): q = np.array([(xq, a, WATER - 1.5), (xq, b_, WATER - 1.5), (xq, b_, 0.05), (xq, a, 0.05)]); B.add('quaywall', q, [(0, 1, 2, 3)], q[:, [1, 2]]); [town.box(B, 'trim', (xq - sg * 0.16, k + 0.6, 0.10), (0.46, 1.185, 0.24), 0.2 + 0.6 * r.random()) for k in np.arange(a, min(b_, 330) - 1, 1.2)]
    town.railing(B, [(X0 - 0.18, 14, 0.20), (X0 - 0.18, YB - BW - 9, 0.20), (X0 - 0.18, YB - BW - 0.3, float(deck(X0)) + 0.17)]); town.railing(B, [(X0 - 0.18, -150, 0.20), (X0 - 0.18, 14, 0.20)], step=0.27); town.railing(B, [(X1 + 0.18, 60, 0.20), (X1 + 0.18, YB - BW - 0.3, 0.30)], step=0.27)
    for sg in (-1, 1):      # kerbs of granite, between the road and the pavements
        for y in np.arange(-155.0, 325.0, 1.0): xk = sg * (HALF + 0.075); z = float(ground_z(np.array([sg * (HALF + 0.05)]), np.array([y + 0.5]))[0]); town.box(B, 'trim', (xk, y + 0.5, z - 0.14), (0.17, 0.988, 0.30), 0.15 + 0.6 * r.random())
    C = town.bridge(B, X0, X1, YB, BW, deck, WATER)
    for sg in (-1, 1): xs = np.arange(X0 - 7, X1 + 7.1, 1.0); town.railing(B, np.stack([xs, np.full(len(xs), YB + sg * (BW + 0.02)), deck(xs) + 0.17], 1))
    # lanterns: on the quay, on the walls, on the bridge, across the water
    for y in np.arange(-96, YB - 8, 19.0): L.append((town.lantern(B, X0 - 0.75, y + 7, 0.14), 1.0))
    for y in np.arange(-86.5, YB - 8, 38.0): L.append((town.lantern(B, HOUSE + 0.02, y + 9, 0.13, 3.5, 1), 0.8))
    for y in np.arange(YB + 16, 300, 24.0): L.append((town.lantern(B, X0 - 0.75, y, 0.14), 1.0))
    for i, x in enumerate((X0 + 7.0, X0 + 20, X0 + 33, X0 + 46)): L.append((town.lantern(B, x, YB + (BW - 0.25) * (1 if i in (0, 3) else -1), float(deck(x)) + 0.12, 3.1), 1.5))
    for y in np.arange(-90, 440, 23.0):
        if abs(y - YB) > 7: L.append((town.lantern(B, X1 + 1.2, y, 0.10), 1.1))
    for x, y, tn, k in ((X0 + 1.5, 86, 0.03, 0.4), (X0 + 1.4, 78.5, -0.04, 0.62), (X0 + 1.6, 40, 0.02, 0.1), (X0 + 8.6, 137, 0.25, 0.4), (X1 - 1.5, 150, 0.03, 0.7), (X1 - 1.5, 121, 0.0, 0.2)): town.boat(B, x, y, WATER + 0.02, turn=tn, tone=k)
    for k in B.d: named(sc, k, B, k, M[k])
    for c, k in L: l = bpy.data.lights.new('lantern', 'POINT'); o = bpy.data.objects.new('lantern', l); o.location = c; l.energy = 95 * k; l.color = WARM; l.shadow_soft_size = 0.07; sc.collection.objects.link(o)
    # ground on the other side, behind the houses, hills around
    G = np.array([(X1, -400, 0.05), (X1 + 9, -400, 0.05), (X1 + 9, 700, 0.05), (X1, 700, 0.05)], float); quadmesh(sc, 'far_quay', G, [(0, 1, 2, 3)], slabs, G[:, :2], pool=np.full(4, 0.45)); rr, a = np.meshgrid(np.concatenate([np.linspace(75, 500, 12), np.linspace(560, 4200, 40)]), np.linspace(0, 2 * math.pi, 241), indexing='ij'); X, Y = 30 + rr.ravel() * np.sin(a.ravel()), 100 + rr.ravel() * np.cos(a.ravel()); R = rr.ravel(); val = ss(55, 420, np.abs(X - 30 - 0.10 * np.maximum(Y - 700, 0))); Z = -0.3 - 6 * ss(45, 32, np.abs(X - 30)) + 150 * ss(230, 2400, R) * val * (0.6 + 0.8 * fbm(X, Y, 900, 5, 0.5, 2)); quadmesh(sc, 'hills', np.stack([X, Y, Z], 1), quads(rr.shape[0], 241), M['hill'])
    # the river, slow
    m, nt, b = new_mat('river'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; b.inputs['Base Color'].default_value = (0.010, 0.016, 0.016, 1); b.inputs['Roughness'].default_value = 0.03; b.inputs['IOR'].default_value = 1.33; s = t.n('Mapping'); t.l(P, s.inputs[0]); s.inputs['Scale'].default_value = (1.0, 0.5, 1); h = t.math('MULTIPLY', t.math('ADD', t.noise(s.outputs[0], 1.5, 3, 0.55, 0.5), t.math('MULTIPLY', t.noise(s.outputs[0], 6.5, 2, 0.5), 0.16)), t.ramp(t.noise(P, 0.07, 2, 0.5), 0.38, 0.62, 0.35, 1.0)); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.035; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); q = np.array([(X0 - 0.5, -400, WATER), (X1 + 0.5, -400, WATER), (X1 + 0.5, 480, WATER), (X0 - 0.5, 480, WATER)]); quadmesh(sc, 'river', q, [(0, 1, 2, 3)], m); q = np.array([(X0 - 14, 480, WATER), (X1 + 14, 480, WATER), (X1 + 160, 2600, WATER), (X0 + 30, 2600, WATER)]); quadmesh(sc, 'river2', q, [(0, 1, 2, 3)], m); say('town', {k: len(B.d[k][1]) for k in B.d}, 'lamps', len(L))
def lights(sc, R):
    """a white light in front, a red one behind; they are fixed to the bike"""
    def mat(n, col, e, rough=0.3): m, nt, b = new_mat(n); b.inputs['Base Color'].default_value = (*[c * 0.3 for c in col], 1); b.inputs['Roughness'].default_value = rough; b.inputs['Emission Color'].default_value = (*col, 1); b.inputs['Emission Strength'].default_value = e; return m
    B = town.Bag(); B.add('x', np.zeros((3, 3)), [(0, 1, 2)]); black = mat('case', (0.03, 0.03, 0.03), 0.0); a = np.arange(17) / 16 * 2 * math.pi
    def tube(n, y0, z0, rad, L, sg, m, glass): V = np.concatenate([np.stack([np.cos(a) * rr, np.full(17, y0 + sg * q), z0 + np.sin(a) * rr], 1) for q, rr in ((0, 0.001), (0, rad * 0.8), (L, rad), (L + 0.001, rad * 0.86))]); o = quadmesh(sc, n, V, quads(4, 17), m); o.parent = R.root; V = np.stack([np.cos(a) * rad * 0.88, np.full(17, y0 + sg * (L + 0.0015)), z0 + np.sin(a) * rad * 0.88], 1); V = np.concatenate([V, V * [0, 1, 0] + [0, sg * 0.006, z0]]); o = quadmesh(sc, n + 'g', V, quads(2, 17), glass); o.parent = R.root
    tube('front', 0.470, 0.913, 0.018, 0.075, 1, black, mat('white', (1.0, 0.90, 0.74), 14.0)); tube('rear', -0.215, 0.800, 0.018, 0.022, -1, black, mat('red', (1.0, 0.012, 0.004), 1.7))
    for n, loc, d, e, col, size, bl in (('beam', (0, 0.56, 0.913), (0, 1, -0.135), 85, (1.0, 0.90, 0.76), 44, 0.8), ('glow', (0, -0.255, 0.80), (0, -1, -0.10), 9, (1.0, 0.04, 0.02), 150, 1.0)): l = bpy.data.lights.new(n, 'SPOT'); o = bpy.data.objects.new(n, l); sc.collection.objects.link(o); o.parent = R.root; o.location = loc; o.rotation_euler = Vector(d).to_track_quat('-Z', 'Y').to_euler(); l.energy = e; l.color = col; l.spot_size = math.radians(size); l.spot_blend = bl; l.shadow_soft_size = 0.018
def STOP(f): return 0.5 if 156 <= f < 232 else 0.0
def camera(f, k=0.0):
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; R = ride(np.array([t])); A = R['pos'][0]; h = -math.pi / 2; up = np.array([0, 0, 1.0]); fw, lf = np.array([0, -1.0, 0]), np.array([1.0, 0, 0]); e = glide(u); m = lambda a, b, e=e: a + (b - a) * e
    if i == 0:      # over the water, the bridge against the last light; a small lamp crosses it
        q = float(smooth(-0.60, 1.12, u)); c = np.array([m(17.5, 12.6), 147.5 + 9.2 * q, 2.65 + 0.92 * q]); g = 0.60 + 0.34 * q; a = np.array([m(33.0, 21.0), YB, 1.1 + 1.6 * q]) * (1 - g) + (A + up * (0.35 + 0.55 * q)) * g; lens = m(33, 37); focus = A + up; fst = 4.0; w = 0.010
    elif i == 1:    # near the wet ground of the quay: his light comes, the lamps lie in the water at his wheels, he goes by
        c = np.array([m(0.75, 0.35), m(98.4, 97.2), m(0.20, 0.34)]); B = A + up * 0.95; s = float(smooth(0.62, 1.0, u)); a = B * (0.55 + 0.35 * s) + np.array([-0.2, 125.0, 2.2]) * (0.45 - 0.35 * s); lens = m(34, 27); focus = A + up * 0.9; fst = 2.8; w = 0.010
    elif i == 2:    # beside him, from the crank up to the face; he looks at the river
        c = A + fw * m(0.75, 1.55) + lf * m(1.75, 1.45) + up * (0.50 + 0.92 * glide(u) ** 0.6); a = A + fw * m(0.22, 0.30) + up * (0.60 + 0.80 * glide(u) ** 0.6); lens = m(36, 45); focus = A + fw * 0.25 + lf * 0.12 + up * m(0.6, 1.4); fst = 2.2; w = 0.008
    else:           # behind him: the red light on the wet ground; then up, and he goes home along the river
        q = glide(u, 0.35); c = A + fw * m(-2.5, -8.2, q) + lf * m(0.55, 1.9, q) + up * m(0.62, 3.3, q); a = A + fw * m(0.5, 6.0, q) + lf * m(0.05, 1.0, q) + up * m(0.92, 0.9, q); lens = m(36, 28, q); focus = A + up * 0.9; fst = 2.8; w = 0.012
    M, fd, tilt = aim(c, a, t, w); return M, lens, float((focus - M[:3, 3]) @ fd), fst, tilt * lens / 36
def build(sc, D, A):
    sky(sc, A, 'syferfontein_0d_clear_puresky', 72.0, sun_k=0.0, sky_gain=(0.115, 0.122, 0.142), ground=(0.03, 0.03, 0.03), under=0.8); world(sc, A); Z = np.eye(4); Z[1, 3] = -0.09
    R = Rider(f'{D}/data', f'{K}/rider', 1); r = ride(path.instants()); R.key(R.root, np.array([bike_matrix(r, j) for j in range(len(r['h']))]) @ Z); lights(sc, R); say('rider'); return [R]
_setup = base.setup
def setup(*a): _setup(*a); a[0].cycles.use_light_tree = True; a[0].cycles.sample_clamp_indirect = 4.0
base.setup = setup
if __name__ == '__main__': shoot(build, camera)
