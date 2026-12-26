"""A corniche of white rock above the sea, in the morning.   python scene.py <data> <assets> <out> <pictures> [W H samples] ; env: SKY=8k CROP=x0,x1,y0,y1 BARE=1 THREADS"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *; import base, trees, land; from land import fbm, ss, ground, grid, sample, SEA, WALL; from mend import mend; from path import ride, place, when, road, SHOTS, BEND, RC; from rider import Rider
K = os.path.dirname(os.path.abspath(__file__)); AIRY = 9000.0; base.HAZE[:] = [0.42, 0.58, 0.86]; base.AIR = 0.62
SUN_AZ, SUN_EL = 116.0, 27.0      # morning: the sun over the sea, on the right of the first leg and a little behind
WHITE = (1.72, 1.62, 1.44)
os.environ.setdefault('EXPO', '0.15')
def make_road(sc, A):
    mend(A); s = np.concatenate([np.arange(-330, -12, 0.5), np.arange(-12, 215, 0.10), np.arange(215, 480, 0.5)]); d = np.concatenate([np.linspace(-HALF - 0.14, -HALF + 0.1, 6), np.linspace(-HALF + 0.2, HALF - 0.2, 34), np.linspace(HALF - 0.1, HALF + 0.14, 6)]); S, D = (q.ravel() for q in np.meshgrid(s, d, indexing='ij'))
    e = np.sign(D) * np.where(np.abs(D) > HALF - 0.12, (0.07 * fbm(S, np.sign(D) * 9, 0.7, 4, 0.6, 3) + 0.05 * fbm(S, np.sign(D) * 5, 4, 2, 0.5, 1)) * ss(HALF - 0.12, HALF, np.abs(D)), 0); X = D + e; p = place(S, X); p[:, 2] += 0.012 * (1 - np.clip(np.abs(D) / HALF, 0, 1)) + 0.005 * fbm(S, D, 1.7, 3, 0.5, 2) - 0.05 * ss(HALF - 0.02, HALF + 0.14, np.abs(D))
    f = lambda k, o, n=4: 0.5 + 0.36 * fbm(S, D, k, n, 0.6, o); m, nt, b = new_mat('asphalt'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; ao = t.math('ABSOLUTE', t.attr('off'))
    c1, r1, h1 = t.pbr('asphalt_mended', t.scale(uv, 1 / 2.5)); c2, r2, h2 = t.pbr('asphalt_mended', t.scale(uv, 1 / 3.6, 2.1, (0.37, 0.61, 0))); mk = t.ramp(t.attr('mk'), 0.42, 0.58); col = t.mix(mk, c1, c2); h = t.math('ADD', t.math('MULTIPLY', h1, t.math('SUBTRACT', 1.0, mk)), t.math('MULTIPLY', h2, mk))
    col = t.mix(1.0, col, t.mix(t.ramp(t.attr('big'), 0.3, 0.72), (0.72, 0.72, 0.72), (1.22, 1.20, 1.15)), 'MULTIPLY'); tr = t.math('ADD', t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', ao, 0.70)), 0.42, 0.1), t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', ao, 2.05)), 0.4, 0.1), clamp=True); col = t.mix(t.math('MULTIPLY', tr, 0.30), col, t.mix(1.0, col, (0.74, 0.74, 0.75), 'MULTIPLY'))
    fine = t.math('ADD', 0.12, t.math('MULTIPLY', h1, 0.75)); ln = t.math('MULTIPLY', t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', ao, HALF - 0.24)), 0.056, 0.049), t.ramp(t.math('ADD', t.math('MULTIPLY', fine, 0.55), t.math('MULTIPLY', t.attr('wear'), 0.65)), 0.46, 0.58)); ln = t.math('MULTIPLY', ln, t.ramp(h, 0.18, 0.42)); col = t.mix(t.math('MULTIPLY', ln, 0.85), col, (0.62, 0.61, 0.57))
    dirt = t.math('MULTIPLY', t.ramp(t.math('ADD', ao, t.math('MULTIPLY', t.attr('side'), 1.0)), HALF + 0.02, HALF + 0.60), t.ramp(fine, 0.35, 0.6)); col = t.mix(dirt, col, t.mix(1.0, t.tex('gravel_floor_02_diff', t.scale(uv, 1 / 1.6)), (1.45, 1.32, 1.12), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); t.l(t.math('ADD', t.math('MULTIPLY', r1, 0.35), 0.52), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.35; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.007; t.l(t.math('ADD', h, t.math('MULTIPLY', ln, 0.25)), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    quadmesh(sc, 'road', p, quads(len(s), len(d)), m, np.stack([X, S], 1), off=D, big=f(2.8, 1), mk=f(1.25, 2), side=f(0.45, 4), wear=f(0.75, 3, 5))
def ground_mat(A, kind):
    """white rock and its rubble, ochre earth where something grows, low dark scrub far away"""
    m, nt, b = new_mat('ground' + kind); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; big, mid, sl = t.attr('big'), t.attr('mid'), t.attr('slope'); S = dict(near=(4.2, 13.0, 1.6), mid=(16.0, 47.0, 4.5), far=(75.0, 260.0, 30.0))[kind]
    def photo(n, size, rot=0.0):
        o = []
        for d in (False, True): x = t.n('TexImage', projection='BOX', projection_blend=0.35); x.image = bpy.data.images.load(f'{A}/tex/{n}_{"disp" if d else "diff"}.jpg', check_existing=True); x.image.colorspace_settings.name = 'Non-Color' if d else 'sRGB'; t.l(t.scale(P, 1 / size, rot), x.inputs[0]); o.append(x.outputs[0])
        return o
    def gray(c, k, tint): bw = t.n('RGBToBW'); t.l(c, bw.inputs[0]); return t.mix(1.0, t.mix(k, c, bw.outputs[0]), tint, 'MULTIPLY')
    k1, h1 = photo('rocky_terrain_02', S[0], 1.1); k2, h2 = photo('rocky_terrain_02', S[1], 0.3); g1, h3 = photo('gravel_floor_02', S[2]); col = t.mix(t.ramp(big, 0.35, 0.65), gray(k1, 0.75, (1.60, 1.49, 1.30)), gray(k2, 0.70, (1.42, 1.32, 1.12))); h = t.math('ADD', t.math('MULTIPLY', h1, 0.6), t.math('MULTIPLY', h2, 0.8))
    flat = t.ramp(sl, 1.05, 0.55); col = t.mix(t.math('MULTIPLY', t.ramp(mid, 0.44, 0.60, 0.0, 0.8), flat), col, gray(g1, 0.45, (1.12, 0.94, 0.70))); col = t.mix(t.math('MULTIPLY', t.attr('gravel'), 0.85), col, gray(g1, 0.6, (1.45, 1.32, 1.12)))
    if kind != 'near':      # scrub: dark patches between the rocks, fewer where it is steep
        n = t.noise(P, 1 / (7.0 if kind == 'mid' else 38.0), 6, 0.68); gr = t.math('MULTIPLY', t.ramp(t.math('ADD', n, t.math('MULTIPLY', big, 0.35)), 0.55, 0.66), t.ramp(sl, 1.7, 0.9)); col = t.mix(t.math('MULTIPLY', gr, 0.88), col, t.mix(mid, (0.030, 0.042, 0.016), (0.070, 0.075, 0.030))); h = t.math('ADD', h, t.math('MULTIPLY', gr, 0.6))
        z = t.n('SeparateXYZ'); t.l(P, z.inputs[0]); wet = t.ramp(t.math('ADD', z.outputs[2], t.math('MULTIPLY', mid, 3.0)), SEA + 5.5, SEA + 2.2); col = t.mix(t.math('MULTIPLY', wet, 0.75), col, (0.05, 0.043, 0.032))
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.92; b.inputs['Specular IOR Level'].default_value = 0.2; bp = t.n('Bump'); bp.inputs['Distance'].default_value = dict(near=0.06, mid=0.55, far=5.0)[kind]; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY); return m
def make_ground(sc, A):
    lt = 1 if not E('LIGHT') else 3; N = grid(np.arange(-17, 45, 0.22 * lt), np.arange(-46, 126, 0.22 * lt)); M = grid(np.arange(-170, 200, 1.0), np.arange(-240, 230, 1.0)); xs = np.concatenate([np.arange(-7000, -900, 110), np.arange(-900, -300, 14), np.arange(-300, 640, 7), np.arange(640, 3700, 45)]); ys = np.concatenate([np.arange(-7500, -900, 90), np.arange(-900, 2100, 9), np.arange(2100, 5200, 40), np.arange(5200, 9500, 110)]); F = grid(xs, ys)
    box = lambda G, a: (G['X'] > a[0]) & (G['X'] < a[1]) & (G['Y'] > a[2]) & (G['Y'] < a[3])
    M['low'] = M['Z'] - 1.2 * box(M, (-15.8, 43.6, -44.8, 124.6)) - 0.35 * (np.abs(M['d']) < HALF + 1.6); F['low'] = F['Z'] - 16.0 * box(F, (-160, 190, -230, 220)); N['low'] = N['Z'] - 0.10 * (np.abs(N['d']) < HALF - 0.1)
    for G, k in ((N, 'near'), (M, 'mid'), (F, 'far')): quadmesh(sc, 'ground_' + k, np.stack([G['X'], G['Y'], G['low']], 1), G['F'], ground_mat(A, k), big=G['big'], mid=G['mid'], slope=G['slope'], gravel=G['gravel'])
    say('ground', len(N['X']), len(M['X']), len(F['X'])); return N, M, F
def sea(sc, A):
    xs = np.concatenate([np.arange(-700, 700, 7.0), np.geomspace(700, 26000, 60)]); ys = np.concatenate([-np.geomspace(26000, 600, 60), np.arange(-590, 1900, 8.0), np.geomspace(1900, 26000, 60)]); X, Y = (q.ravel() for q in np.meshgrid(xs, ys)); t0 = -land.inland(X, Y); i = (np.arange(len(ys) - 1)[:, None] * len(xs) + np.arange(len(xs) - 1)[None]).ravel(); Fc = np.stack([i, i + 1, i + len(xs) + 1, i + len(xs)], 1); ok = (t0[Fc] > -60).any(1)
    m, nt, b = new_mat('sea'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; sh = t.attr('shore'); nb = t.noise(P, 1 / 90, 4, 0.6); col = t.mix(t.ramp(t.math('ADD', sh, t.math('MULTIPLY', t.math('SUBTRACT', nb, 0.5), 90)), 4, 95), (0.020, 0.150, 0.150), (0.004, 0.030, 0.062)); fo = t.math('MULTIPLY', t.ramp(t.math('ADD', sh, t.math('MULTIPLY', t.math('SUBTRACT', t.noise(P, 1 / 9, 5, 0.7), 0.5), 26)), 6.5, 1.0), 0.75); col = t.mix(fo, col, (0.75, 0.80, 0.80)); t.l(col, b.inputs['Base Color'])
    far = t.n('VectorMath', operation='LENGTH'); t.l(P, far.inputs[0]); t.l(t.math('ADD', t.ramp(far.outputs['Value'], 150, 2500, 0.10, 0.27), t.math('MULTIPLY', fo, 0.5)), b.inputs['Roughness']); b.inputs['IOR'].default_value = 1.33
    s = t.n('Mapping'); t.l(P, s.inputs[0]); s.inputs['Rotation'].default_value = (0, 0, 0.5); s.inputs['Scale'].default_value = (1, 0.45, 1); h = t.math('ADD', t.math('MULTIPLY', t.noise(s.outputs[0], 1 / 13, 4, 0.6), 1.0), t.math('MULTIPLY', t.noise(s.outputs[0], 1 / 2.4, 3, 0.6), 0.22)); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 1.5; t.l(t.ramp(far.outputs['Value'], 300, 5000, 0.75, 0.30), bp.inputs['Strength']); t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, 14000.0)
    quadmesh(sc, 'sea', np.stack([X, Y, np.full(len(X), SEA)], 1), Fc[ok], m, shore=t0)
def rocks(sc, A, M):
    """the cutting: scanned rock faces side by side on the left of the road, whitened; broken cliffs above and below"""
    r = np.random.default_rng(6); C = bpy.data.collections.new('faces')
    for j, (m, p) in enumerate((('mountainside', 'LOD1$'), ('rock_face_01', r'rock_face_01$'), ('mountainside', r'LOD3$'), ('rock_face_02', r'rock_face_02$'))):
        c = bring(A, m, p); o = list(c.objects)[0]; o.name = f'{j}-{m}'; C.objects.link(o)
        for mt in o.data.materials:
            if mt and not mt.get('done'):
                mt['done'] = 1; t = T(mt.node_tree, A)
                for b in [n for n in mt.node_tree.nodes if n.type == 'BSDF_PRINCIPLED']: i = b.inputs['Base Color']; c0 = i.links[0].from_socket; bw = t.n('RGBToBW'); t.l(c0, bw.inputs[0]); n = t.noise(t.n('NewGeometry').outputs['Position'], 0.35, 4, 0.6); q = t.mix(1.0, t.mix(0.70, c0, bw.outputs[0]), t.mix(t.ramp(n, 0.40, 0.68), WHITE, (1.55, 1.22, 0.84)), 'MULTIPLY'); t.l(q, i); b.inputs['Specular IOR Level'].default_value = 0.25; haze(t, b, AIRY); e = b.inputs['Emission Strength']; t.l(t.math('ADD', e.links[0].from_socket, 0.010), e)
    P, Q, S, I = [], [], [], []
    def put(j, s, d, z, k, turn=0.0, flip=1, lean=0.0): p = place(np.array([s]), d)[0]; h = float(road(np.array([s]), 'h')[0][0]); P.append((p[0], p[1], p[2] + z)); Q.append((lean, 0, h + turn)); S.append((k * flip, k, k)); I.append(j)
    s = -235.0
    while s < WALL[1] - 3: k = r.uniform(0.62, 1.02); e = float(ss(WALL[1], WALL[1] - 16, s)); put(0, s, -HALF - 1.25 - 1.55 * k + r.normal(0, 0.12) - 0.5 * (1 - e), -0.35 - 2.2 * (1 - e) - r.random() * 1.1, k, r.normal(0, 0.13), 1 if r.random() < 0.5 else -1, r.uniform(-0.04, 0.10)); s += 7.4 * k
    s = -232.0
    while s < WALL[1] - 3: k = r.uniform(0.55, 1.05); put(1 if r.random() < 0.6 else 3, s, -HALF - 1.15 - 0.95 * k + r.normal(0, 0.1), -0.25 - r.random() * 1.1 * k, k, r.normal(0, 0.25), 1 if r.random() < 0.5 else -1, r.uniform(-0.05, 0.12)); s += r.uniform(5, 12)
    n0 = len(P); up = tries = 0; x, y = r.uniform(-165, 195, 6000), r.uniform(-235, 225, 6000); gx, gy, z, d, s, sl = sample(M, x, y, 'gx', 'gy', 'Z', 'd', 's', 'slope'); keep = (np.abs(d) > 11) & (sl > 0.62) & (fbm(x, y, 38, 3, 0.5, 6) + 0.35 * ss(0.6, 1.4, sl) > 0.10) & (np.hypot(x - 10, y - 88) > 20)
    for q in np.nonzero(keep)[0][:430]: j = 2 if r.random() < 0.6 else 1; k = r.uniform(0.8, 2.6) * (0.5 + 0.5 * min(1, abs(d[q]) / 50)); zs = r.uniform(0.55, 0.9); P.append((x[q], y[q], z[q] - 0.40 * (10.3 if j == 2 else 4.9) * k * zs)); Q.append((-(math.pi / 2 - math.atan(sl[q])) * r.uniform(0.75, 1.0), 0, math.atan2(gy[q], gx[q]) + math.pi / 2 + r.normal(0, 0.2))); S.append((k * (1.3 if r.random() < 0.5 else -1.3), k, k * zs)); I.append(j)
    P, Q, S, I = map(np.array, (P, Q, S, I)); scatter(sc, 'rock', C, P, Q, S, I); say('rock faces', n0, len(P))
def walls(sc, A):
    """a low wall of dry stones on the side of the sea, all along the bend and below it; single stones on the edge of the first leg"""
    r = np.random.default_rng(8); g = 5; u = np.linspace(-1, 1, g); qs = []
    for ax in range(3):
        for sg in (-1, 1): a, b = np.meshgrid(u, u, indexing='ij'); q = np.empty((g * g, 3)); q[:, ax] = sg; q[:, (ax + 1) % 3] = a.ravel(); q[:, (ax + 2) % 3] = b.ravel(); f = quads(g, g); qs.append((q, f if sg > 0 else f[:, ::-1]))
    Bv = np.concatenate([q for q, _ in qs]); Bf = np.concatenate([f + i * g * g for i, (_, f) in enumerate(qs)]); Bv = Bv / (np.abs(Bv) ** 9).sum(1, keepdims=True) ** (1 / 9); V, F, tone, n = [], [], [], 0
    def stone(s, d, z, size, tilt=0.03):
        nonlocal n
        q = Bv * np.array(size) * 0.5; q = q + Bv * fbm(q[:, 0] * 4 + 7 * s, q[:, 1] * 4 + q[:, 2] * 5 + z * 9, 1.0, 3, 0.55, 2)[:, None] * 0.045 * min(1, size[2] / 0.2); p = place(np.array([s]), d)[0]; h = float(road(np.array([s]), 'h')[0][0]) - math.pi / 2; q = q @ np.array(Euler((r.normal(0, tilt) - 0.066, r.normal(0, tilt), h + r.normal(0, tilt))).to_matrix()).T; V.append(q + p + [0, 0, z]); F.append(Bf + n); tone.append(np.full(len(q), r.random())); n += len(q)
    d0 = -HALF - 0.62
    for c in (0, 1, 3):
        s = BEND - 6 + 0.17 * (c % 2)
        while s < 300: hz = 0.165 if c < 3 else 0.11; w = r.uniform(0.24, 0.50) * (1 if c < 3 else 1.35) * (1 if s < 215 else 1.7); w *= 1 + 0.18 * (BEND < s < BEND + 45); [stone(s + w / 2, d0 + o + r.normal(0, 0.012), 0.02 + 0.16 * min(c, 2) + hz / 2, (0.24 if c < 3 else 0.54, w * 1.02, hz * 1.12)) for o in ((-0.12, 0.12) if c < 3 else (0,))]; s += w + 0.008
    for s in np.concatenate([np.arange(-200, 70, 2.6)]): stone(s + r.normal(0, 0.1), HALF + 0.55 + r.normal(0, 0.03), 0.14, (0.40 * r.uniform(0.9, 1.1), 1.0 * r.uniform(0.85, 1.1), 0.62), 0.04)
    m, nt, b = new_mat('stones'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; n1, n2 = t.noise(P, 7, 5, 0.65), t.noise(P, 60, 3, 0.6); col = t.mix(t.ramp(n1, 0.35, 0.7), (0.34, 0.31, 0.26), (0.62, 0.58, 0.50)); col = t.mix(1.0, col, t.mix(t.attr('tone'), (0.72, 0.70, 0.66), (1.12, 1.08, 1.0)), 'MULTIPLY'); col = t.mix(t.math('MULTIPLY', t.ramp(t.noise(P, 3.1, 4, 0.6), 0.58, 0.68), 0.5), col, (0.16, 0.155, 0.14)); t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.92; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.016; t.l(t.math('ADD', n1, t.math('MULTIPLY', n2, 0.35)), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY)
    quadmesh(sc, 'walls', np.concatenate(V), np.concatenate(F), m, tone=np.concatenate(tone)); say('stones of the walls', len(V))
def green(name, dark, light, dry, through=0.22):
    m, nt, b = new_mat(name); t = T(nt, ''); r = t.n('ObjectInfo').outputs['Random']; q = t.attr('tone'); col = t.mix(t.math('MULTIPLY', t.ramp(q, 0.93, 0.97), 0.8), t.mix(q, dark, light), dry); col = t.mix(1.0, col, t.mix(r, (0.70, 0.74, 0.72), (1.30, 1.22, 1.05)), 'MULTIPLY'); t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.55; b.inputs['Specular IOR Level'].default_value = 0.25; haze(t, b, AIRY); tr = t.n('BsdfTranslucent'); t.l(t.mix(1.0, col, (1.6, 1.7, 0.7), 'MULTIPLY'), tr.inputs[0]); mx = t.n('MixShader'); mx.inputs[0].default_value = through; t.l(b.outputs[0], mx.inputs[1]); t.l(tr.outputs[0], mx.inputs[2]); t.l(mx.outputs[0], nt.nodes['Material Output'].inputs[0]); return m
def plants(sc, A, N, M, F):
    r = np.random.default_rng(11); lt = 0.35 if E('LIGHT') else 1.0; lie = lambda G, x, y, k=1.0: (lambda q: np.stack([np.arctan(q[1]) * k, -np.arctan(q[0]) * k, r.uniform(0, 6.28, len(x))], 1))(sample(G, x, y, 'gx', 'gy'))
    m, nt, b = new_mat('bark'); t = T(nt, A); c, rg, h = t.pbr('pine_bark', t.n('UVMap', uv_map='UVMap').outputs[0]); t.l(t.mix(1.0, c, (1.25, 1.05, 0.92), 'MULTIPLY'), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.9; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.02; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY)
    W, L, S1 = (bpy.data.collections.new(q) for q in ('wood', 'crowns', 'scrub')); nm = green('needles', (0.022, 0.042, 0.012), (0.060, 0.092, 0.022), (0.17, 0.10, 0.035)); sm = green('scrub', (0.030, 0.044, 0.018), (0.085, 0.100, 0.042), (0.24, 0.17, 0.08))
    for k in range(5): q = np.random.default_rng(60 + k); G = trees.grow(70 + k, H=(9.5, 8.0, 10.5, 7.0, 8.8)[k], fork=(4.0, 3.0, 5.0, 2.4, 3.6)[k], R=(3.4, 3.2, 3.6, 2.8, 3.9)[k], points=(560, 480, 620, 420, 600)[k], step=0.30, lean=(1.4, -0.8, 1.0, 2.0, -1.5)[k]); v, f, u_ = trees.wood(G[0], G[1], G[2] * 0.72, q); proto(W, f'w{k}', v, f, m, u_); v, f, tn = trees.needles(*G, q); proto(L, f'l{k}', v, f, nm, tone=tn)
    for k in range(5): v, f, tn = trees.bush(k); proto(S1, f's{k}', v, f, sm, tone=tn)
    def points(G, n, cond, x0=None, x1=None, y0=None, y1=None): x, y = r.uniform(G['xs'][0] if x0 is None else x0, G['xs'][-1] if x1 is None else x1, n), r.uniform(G['ys'][0] if y0 is None else y0, G['ys'][-1] if y1 is None else y1, n); z, d, sl, big = sample(G, x, y, 'Z', 'd', 'slope', 'big'); k = (cond(x, y, np.abs(d), d, sl, z) > r.random(n)) & (z > SEA + 9) & (np.hypot(x - 9.5, y - 87) > 8.0); return x[k], y[k], z[k], np.abs(d)[k]
    grove = lambda x, y, k=34: ss(-0.08, 0.30, fbm(x, y, k, 4, 0.55, 5))
    def pines(name, G, n, cond, lo, hi, **kw): x, y, z, ad = points(G, n, cond, **kw); q = len(x); a = np.stack([x, y, z - 0.15], 1); ro = np.stack([r.normal(0, 0.05, q), r.normal(0, 0.05, q), r.uniform(0, 6.28, q)], 1); k = r.uniform(lo, hi, q); i = r.integers(0, 5, q); scatter(sc, name + 'w', W, a, ro, k, i); scatter(sc, name + 'l', L, a, ro, k, i); return q
    n = pines('pa', M, 3000, lambda x, y, ad, d, sl, z: (ad > 8.5) * grove(x, y) * ss(1.5, 0.9, sl) * np.where((d > 0) | (x > 15), 0.22, 0.85), 0.6, 1.15); n += pines('pb', F, int(60000 * lt), lambda x, y, ad, d, sl, z: (~((x > -165) & (x < 195) & (y > -235) & (y < 225))) * grove(x, y, 170) * ss(1.7, 0.9, sl), 0.8, 1.6, x0=-880, x1=620, y0=-880, y1=2050); say('pines', n)
    n = 0
    for nme, G, c, cond, lo, hi in (('sa', N, int(9000 * lt), lambda x, y, ad, d, sl, z: ss(HALF + 1.3, HALF + 2.6, ad) * ss(-0.15, 0.25, fbm(x, y, 6, 4, 0.55, 3)) * ~((d < 0) & (d > -HALF - 5) & (y < 72)), 0.35, 1.1), ('sb', M, int(60000 * lt), lambda x, y, ad, d, sl, z: (ad > HALF + 5) * ss(-0.15, 0.2, fbm(x, y, 14, 4, 0.55, 3)) * ss(1.9, 1.0, sl), 0.5, 1.7)): x, y, z, ad = points(G, c, cond); q = len(x); k = r.uniform(lo, hi, q); scatter(sc, nme, S1, np.stack([x, y, z - 0.08 * k], 1), lie(G, x, y, 0.4), np.stack([k, k, k * r.uniform(0.6, 1.0, q)], 1), r.integers(0, 5, q)); n += q
    gm, bm = bring(A, 'grass_medium_01', r'geonodes_(mid|small)_._LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|small)_.$'); blades(A, gm, 'grass_medium_01', (2.6, 2.2, 1.2), 0.95); blades(A, bm, 'grass_bermuda_01', (1.5, 1.3, 0.70), 0.9)
    for nme, co, c, lo, hi in (('g1', bm, 60000, 0.6, 1.3), ('g2', gm, 22000, 0.5, 1.0)): x, y, z, ad = points(N, int(c * lt), lambda x, y, ad, d, sl, z: ss(HALF + 0.15, HALF + 1.5, ad) * ss(-0.05, 0.3, fbm(x, y, 3.1, 4, 0.55, 2)) * ss(1.3, 0.8, sl)); q = len(x); scatter(sc, nme, co, np.stack([x, y, z - 0.01], 1), lie(N, x, y, 0.8), r.uniform(lo, hi, q), r.integers(0, len(co.objects), q)); n += q
    st, bo = bring(A, 'namaqualand_rocks_01', r'LOD3$'), bring(A, 'boulder_01', r'LOD1$'); [soften(q, k, 0.85, far=None) for q, k in ((st, (1.9, 1.8, 1.6)), (bo, (2.0, 1.9, 1.7)))]; [haze(T(m.node_tree, ''), b, AIRY) for c in (st, bo) for m in {m for o in c.objects for m in o.data.materials if m} for b in [q for q in m.node_tree.nodes if q.type == 'BSDF_PRINCIPLED']]
    for nme, G, co, c, lo, hi, top in (('t1', N, st, 160000, 0.05, 0.08, 0.6), ('t2', M, st, 90000, 0.16, 0.22, 1.8), ('t3', M, bo, 9000, 0.25, 0.4, 3.0)):
        x, y, z, ad = points(G, int(c * lt), lambda x, y, ad, d, sl, z: ss(HALF + 0.05, HALF + 0.9, ad) * (0.12 + 0.88 * ss(0.0, 0.35, fbm(x, y, 7, 4, 0.55, 7))) * ((ad > 7) | (nme == 't1'))); q = len(x); k = np.minimum(hi * r.pareto(2.1, q) + lo, top) * np.where(ad < HALF + 1.0, 0.45, 1.0); scatter(sc, nme, co, np.stack([x, y, z - 0.08 * k], 1), r.uniform(0, 6.28, (q, 3)), k, r.integers(0, len(co.objects), q)); n += q
    say('scrub, grass, stones', n)
def camera(f, k=0.0):
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; R = ride(np.array([t])); A = R['pos'][0]; h = float(R['h'][0]); up = np.array([0, 0, 1.0]); W = np.linspace(-0.5, 0.5, 21) + t; hs = float(np.mean(ride(W)['h'])); fw, rt = np.array([math.cos(hs), math.sin(hs), 0]), np.array([math.sin(hs), -math.cos(hs), 0]); e = glide(u); m = lambda a, b, e=e: a + (b - a) * e; ln = float(R['lean'][0]); side = np.array([math.sin(h), -math.cos(h), 0]) * -math.sin(ln)      # (where his body is when he leans)
    if i == 0:      # flying ahead of him over the edge, looking back: rock on one side, the sea on the other; then close
        c = A + fw * m(8.8, 3.0) - rt * m(2.3, 1.25) + up * m(2.9, 1.15); a = A + fw * m(-3.0, 0.30) + rt * m(1.9, 0.15) + up * m(0.2, 0.92); lens = m(26, 38); focus = A + fw * 0.4 + up; fst = 4.0; w = 0.014
    elif i == 1:    # the brakes: up from the front wheel to the hands and the eyes that look for the way out
        c = A + fw * m(1.80, 2.05) + rt * m(1.10, 0.80) + up * m(0.42, 1.16); a = A + fw * m(0.55, 0.40) + up * m(0.66, 1.20); lens = m(33, 40); focus = A + fw * m(0.7, 0.5) + rt * 0.1 + up * m(0.7, 1.1); fst = 3.5; w = 0.009
    elif i == 2:    # inside the bend, turning with him; he leans to the camera, the knee open, the whole sea behind him
        c = A + rt * m(6.2, 5.0) + fw * m(2.8, 0.4) + up * m(1.45, 1.75); a = A + side * 0.9 + up * m(0.66, 0.80) + fw * m(0.25, 0.35); lens = m(37, 34); focus = A + side + up * 0.8; fst = 5.0; w = 0.012
    else:           # out of the bend: he stands on the pedals, goes by, and away along the coast
        q = glide(u, 0.35); c = A + fw * m(5.4, -7.6, q) - rt * m(2.0, 1.5, q) + up * m(0.70, 2.5, q); a = A + fw * m(0.0, 4.0, q) + up * m(1.0, 0.95, q); lens = m(38, 30, q); focus = A + up; fst = 5.6; w = 0.014
    M, fd, tilt = aim(c, a, t, w); return M, lens, float((focus - M[:3, 3]) @ fd), fst, tilt * lens / 36
def build(sc, D, A):
    sky(sc, A, 'syferfontein_18d_clear_puresky', SUN_AZ, SUN_EL, ground=(0.26, 0.24, 0.20)); make_road(sc, A); N, M, F = make_ground(sc, A); sea(sc, A); rocks(sc, A, M); walls(sc, A)
    if not E('BARE'): plants(sc, A, N, M, F)
    Z = np.eye(4); Z[1, 3] = -0.09; R = Rider(f'{D}/data', f'{K}/rider', 1); r = ride(path.instants()); R.key(R.root, np.array([bike_matrix(r, j) for j in range(len(r['h']))]) @ Z); say('rider'); return [R]
if __name__ == '__main__': shoot(build, camera)
