"""A canal under plane trees, late in the afternoon.   python scene.py <data> <assets> <out> <pictures> [W H samples] ; env: SKY=8k CROP=x0,x1,y0,y1 BARE=1 THREADS"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *; import base, trees, people, wake; from noise import fbm, ss; from mend import mend; from path import ride, place, when, SHOTS, PASS
os.environ.setdefault('EXPO', '1.5'); K = os.path.dirname(os.path.abspath(__file__)); AIRY = 5200.0; base.HAZE[:] = [0.66, 0.60, 0.50]; base.AIR = 0.60
SUN_AZ = 38.0      # the sun: ahead of them, to the right, over the water
WATER, EDGE, FAR = -0.46, 6.9, 22.5      # height of the water; where it starts and ends (to the right of the middle of the road)
Y0, Y1 = -190.0, 560.0
def height(x, y):
    """the ground: road, grass on both sides, the canal on the right, a ditch and fields on the left"""
    a = np.abs(x); z = 0.012 * (1 - np.clip(a / HALF, 0, 1)) - 0.035 * ss(HALF, HALF + 0.35, a); n = fbm(x, y, 2.4, 4, 0.55, 1); w = fbm(x * 0, y, 5.0, 3, 0.5, 3)
    z = z + ss(HALF + 0.2, HALF + 1.4, a) * (0.05 * n + 0.02 * fbm(x, y, 0.5, 3, 0.5, 2))
    r = x + 0.28 * w; z = z + 0.05 * ss(3.5, 5.5, x) - (0.05 - WATER + 0.9) * ss(EDGE - 0.75, EDGE + 0.9, r); z = z + (0.12 - WATER + 0.9) * ss(FAR - 0.9, FAR + 0.8, x + 0.3 * fbm(x * 0, y, 6, 3, 0.5, 5))
    l = -x; z = z - 0.42 * np.exp(-((l - 7.6) / 0.95) ** 2) + 0.10 * ss(8.6, 10.5, l); return z + 0.10 * ss(12, 40, a) * fbm(x, y, 35, 3, 0.5, 4)
def road(sc, A):
    mend(A); s = np.concatenate([np.arange(Y0, -12, 0.5), np.arange(-12, 245, 0.10), np.arange(245, Y1, 0.6)]); d = np.concatenate([np.linspace(-HALF - 0.14, -HALF + 0.1, 6), np.linspace(-HALF + 0.2, HALF - 0.2, 30), np.linspace(HALF - 0.1, HALF + 0.14, 6)]); S, D = (q.ravel() for q in np.meshgrid(s, d, indexing='ij'))
    e = np.sign(D) * np.where(np.abs(D) > HALF - 0.12, (0.09 * fbm(S, np.sign(D) * 9, 0.8, 4, 0.6, 3) + 0.07 * fbm(S, np.sign(D) * 5, 4, 2, 0.5, 1)) * ss(HALF - 0.12, HALF, np.abs(D)), 0); X = D + e; z = 0.012 * (1 - np.clip(np.abs(D) / HALF, 0, 1)) + 0.003 * fbm(S, D, 1.7, 3, 0.5, 2) - 0.05 * ss(HALF - 0.02, HALF + 0.14, np.abs(D))
    f = lambda k, o, n=4: 0.5 + 0.36 * fbm(S, D, k, n, 0.6, o); m, nt, b = new_mat('asphalt'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; ao = t.math('ABSOLUTE', t.attr('off'))
    c1, r1, h1 = t.pbr('asphalt_mended', t.scale(uv, 1 / 2.4)); c2, r2, h2 = t.pbr('asphalt_mended', t.scale(uv, 1 / 3.5, 2.1, (0.37, 0.61, 0))); mk = t.ramp(t.attr('mk'), 0.42, 0.58); col = t.mix(mk, c1, c2); h = t.math('ADD', t.math('MULTIPLY', h1, t.math('SUBTRACT', 1.0, mk)), t.math('MULTIPLY', h2, mk))
    col = t.mix(1.0, col, t.mix(t.ramp(t.attr('big'), 0.3, 0.72), (0.80, 0.78, 0.76), (1.38, 1.33, 1.26)), 'MULTIPLY'); mid = t.math('MULTIPLY', t.ramp(ao, 0.55, 0.1), t.ramp(t.attr('side'), 0.4, 0.7)); col = t.mix(t.math('MULTIPLY', mid, 0.25), col, t.mix(1.0, col, (1.3, 1.26, 1.18), 'MULTIPLY'))
    # sand, crumbs of bark and dust come in from the sides
    fine = t.math('ADD', 0.12, t.math('MULTIPLY', h1, 0.75)); dirt = t.math('MULTIPLY', t.ramp(t.math('ADD', ao, t.math('MULTIPLY', t.attr('side'), 1.1)), HALF - 0.10, HALF + 0.55), t.ramp(fine, 0.32, 0.6)); col = t.mix(dirt, col, t.mix(1.0, t.tex('forrest_ground_01_diff', t.scale(uv, 1 / 1.5)), (1.05, 0.95, 0.80), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); t.l(t.math('ADD', t.math('MULTIPLY', r1, 0.35), 0.50), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.38; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.007; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    quadmesh(sc, 'road', np.stack([X, S, z], 1), quads(len(s), len(d)), m, np.stack([X, S], 1), off=D, big=f(2.8, 1), mk=f(1.25, 2), side=f(0.45, 4))
def ground(sc, A):
    m, nt, b = new_mat('ground'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; big, mid, gr, fld, mud = (t.attr(k) for k in ('big', 'mid', 'gravel', 'field', 'mud'))
    g1 = t.tex('leafy_grass_diff', t.scale(P, 1 / 1.9)); g2 = t.tex('leafy_grass_diff', t.scale(P, 1 / 4.3, 1.2)); h1 = t.tex('leafy_grass_disp', t.scale(P, 1 / 1.9), True); e1 = t.tex('forrest_ground_01_diff', t.scale(P, 1 / 2.2, 0.5)); w1 = t.tex('withered_grass_diff', t.scale(P, 1 / 3.1, 0.4)); w2 = t.tex('withered_grass_diff', t.scale(P, 1 / 11.0, 1.9))
    col = t.mix(1.0, t.mix(t.ramp(big, 0.35, 0.65), g1, g2), t.mix(mid, (0.70, 0.95, 0.40), (1.05, 1.25, 0.55)), 'MULTIPLY'); col = t.mix(t.math('MULTIPLY', t.ramp(mid, 0.60, 0.80), 0.45), col, t.mix(1.0, w1, (1.1, 1.0, 0.72), 'MULTIPLY')); col = t.mix(gr, col, t.mix(1.0, e1, (1.25, 1.10, 0.88), 'MULTIPLY'))
    stub = t.mix(1.0, t.mix(0.5, w1, w2), t.mix(big, (1.75, 1.42, 0.78), (2.15, 1.75, 0.98)), 'MULTIPLY'); col = t.mix(fld, col, stub); col = t.mix(mud, col, (0.035, 0.028, 0.018))
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.92; b.inputs['Specular IOR Level'].default_value = 0.15; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.05; t.l(h1, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY)
    def patch(n, xs, ys, drop=None):
        X, Y = (q.ravel() for q in np.meshgrid(xs, ys)); Z = height(X, Y); Z = Z - (0.10 * (np.abs(X) < HALF - 0.05)); Z = Z if drop is None else Z - drop(X, Y); i = (np.arange(len(ys) - 1)[:, None] * len(xs) + np.arange(len(xs) - 1)[None]).ravel(); F = np.stack([i, i + 1, i + len(xs) + 1, i + len(xs)], 1); a = np.abs(X); nn = fbm(X, Y, 0.45, 4, 0.6, 5); st = max(xs[1] - xs[0], ys[1] - ys[0])
        quadmesh(sc, n, np.stack([X, Y, Z], 1), F, m, big=0.5 + 0.36 * fbm(X, Y, max(14, 8 * st), 4, 0.6, 1), mid=0.5 + 0.36 * fbm(X, Y, max(1.6, 5 * st), 4, 0.6, 2), gravel=ss(HALF + 0.80, HALF + 0.05, a + 0.60 * nn + 0.35 * fbm(X, Y, 2.2, 3, 0.5, 3)) + 0.75 * ss(1.5, 0.5, np.hypot(np.abs(np.mod(Y + 4.5, 9) - 4.5), np.minimum(np.abs(X - 4.6), np.abs(X + 4.7))) + 0.6 * nn), field=ss(9.4, 10.6, -X + 0.5 * nn), mud=ss(WATER + 0.30, WATER + 0.05, Z + 0.08 * nn) * (X > 5))
    fine = np.concatenate([np.arange(-30, -8, 0.8), np.arange(-8, 8.6, 0.10), np.arange(8.6, 21, 2.0), np.arange(21, 26, 0.35), np.arange(26, 61, 2.5)]); ys = np.concatenate([np.arange(Y0, -10, 0.8), np.arange(-10, 245, 0.16), np.arange(245, Y1, 1.2)]); patch('near', fine, ys)
    patch('mid', np.arange(-700, 701, 10.0), np.arange(-700, 1501, 10.0), lambda X, Y: 0.25 + 3.0 * ((X > -29) & (X < 59) & (Y > Y0 + 2) & (Y < Y1 - 2)))
    # hills at the end of the plain
    r, a = np.meshgrid(np.concatenate([np.linspace(640, 2600, 18), np.linspace(2800, 9000, 46)]), np.linspace(0, 2 * math.pi, 361), indexing='ij'); X, Y = r.ravel() * np.sin(a.ravel()), r.ravel() * np.cos(a.ravel()); R = r.ravel(); Z = -1.0 + 230 * ss(2600, 7500, R) * (0.55 + 0.75 * fbm(X, Y, 2600, 5, 0.5, 2)) + 5 * fbm(X, Y, 700, 3, 0.5, 1) * ss(700, 1500, R)
    h, nt, b = new_mat('hills'); t = T(nt, A); t.l(t.mix(t.ramp(t.attr('wood'), 0.46, 0.56), t.mix(t.attr('mid'), (0.20, 0.17, 0.075), (0.105, 0.125, 0.045)), (0.030, 0.042, 0.018)), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 1; b.inputs['Specular IOR Level'].default_value = 0; haze(t, b, AIRY)
    quadmesh(sc, 'hills', np.stack([X, Y, Z], 1), quads(r.shape[0], 361), h, mid=0.5 + 0.5 * np.sign(fbm(X, Y, 420, 2, 0.5, 4)) * np.abs(fbm(X, Y, 420, 2, 0.5, 4)) ** 0.3, wood=0.5 + 0.36 * fbm(X, Y, 900, 5, 0.6, 5) + 0.12 * ss(3000, 6500, R))
def water(sc, A):
    m, nt, b = new_mat('water'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; b.inputs['Base Color'].default_value = (0.020, 0.026, 0.012, 1); b.inputs['Roughness'].default_value = 0.035; b.inputs['IOR'].default_value = 1.33; b.inputs['Specular IOR Level'].default_value = 0.5
    s = t.n('Mapping'); t.l(P, s.inputs[0]); s.inputs['Scale'].default_value = (1.0, 0.55, 1.0); n1, n2, n3 = t.noise(s.outputs[0], 2.6, 3, 0.5, 0.4), t.noise(s.outputs[0], 9.0, 2, 0.5), t.noise(P, 0.10, 2, 0.5); h = t.math('MULTIPLY', t.math('ADD', n1, t.math('MULTIPLY', n2, 0.22)), t.ramp(n3, 0.38, 0.62, 0.35, 1.0)); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.030; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    x = np.array([EDGE - 1.5, FAR + 1.5]); quadmesh(sc, 'water', [(x[0], Y0, WATER), (x[1], Y0, WATER), (x[1], Y1, WATER), (x[0], Y1, WATER)], [(0, 1, 2, 3)], m)
def leaf_mat(name, a, b_, yellow, through=0.45, far=None):
    """a: dark, b_: light; some leaves already yellow"""
    m, nt, b = new_mat(name); t = T(nt, ''); r = t.n('ObjectInfo').outputs['Random']; q = t.attr('tone'); col = t.mix(q, a, b_); col = t.mix(t.math('MULTIPLY', t.ramp(q, 0.90, 0.95), 0.9), col, yellow); col = t.mix(1.0, col, t.mix(r, (0.85, 0.90, 0.85), (1.15, 1.08, 1.0)), 'MULTIPLY'); t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.42; b.inputs['Specular IOR Level'].default_value = 0.35
    if far: haze(t, b, far)
    tr = t.n('BsdfTranslucent'); t.l(t.mix(1.0, col, (1.9, 2.0, 0.75), 'MULTIPLY'), tr.inputs[0]); mx = t.n('MixShader'); mx.inputs[0].default_value = through; t.l(b.outputs[0], mx.inputs[1]); t.l(tr.outputs[0], mx.inputs[2]); t.l(mx.outputs[0], nt.nodes['Material Output'].inputs[0]); return m
def planes(sc, A):
    """rows of plane trees on both banks"""
    m, nt, b = new_mat('bark'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; c, rg, h = t.pbr('bark_platanus', uv); t.l(t.mix(1.0, c, (1.12, 1.10, 1.0), 'MULTIPLY'), b.inputs['Base Color']); t.l(rg, b.inputs['Roughness']); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.012; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    lm = leaf_mat('leaves', (0.040, 0.075, 0.016), (0.085, 0.130, 0.026), (0.30, 0.22, 0.035), far=AIRY); W, L = bpy.data.collections.new('wood'), bpy.data.collections.new('crowns'); lt = 0.4 if E('BARE') else 1.0
    for k in range(4): r = np.random.default_rng(40 + k); G = trees.grow(k + 1, H=(17.5, 16.0, 18.5, 17.0)[k], points=2300, lean=(0.5, -0.3, 0.2, 0.0)[k]); v, f, u = trees.wood(*G[:3], r); proto(W, f'w{k}', v, f, m, u); v, f, tn = trees.foliage(*G, r, per=int(21 * lt), size=0.175 / lt ** 0.4); proto(L, f'l{k}', v, f, lm, tone=tn)
    r = np.random.default_rng(3); P, Q, S, I = [], [], [], []
    for x, y0, far in ((4.75, 0.0, 0), (-4.85, 4.0, 0), (FAR + 2.6, 2.0, 0), (FAR + 10.5, 6.5, 1)):
        for y in np.arange(Y0 + 6 + y0, Y1 - 4, 9.0):
            if r.random() < ((0.13 if x > 0 else 0.05) if not far else 0.30): continue
            P.append((x + r.normal(0, 0.10), y + r.normal(0, 0.25), float(height(np.array([x]), np.array([y]))[0]) - 0.05)); Q.append((r.normal(0, 0.012), r.normal(0, 0.012), r.uniform(0, 6.283))); k = r.uniform(0.88, 1.08); S.append((k, k, k * r.uniform(0.95, 1.05))); I.append(int(r.integers(4)))
    P, Q, S, I = map(np.array, (P, Q, S, I)); scatter(sc, 'planes_w', W, P, Q, S, I); scatter(sc, 'planes_l', L, P, Q, S, I); say('plane trees', len(P))
    # rows and woods far off in the fields
    P, Q, S, I = [], [], [], []
    for x0, y0, x1, y1, st in ((-160, -260, -190, 900, 13), (-420, 200, -60, 640, 15), (-520, -400, -330, 1100, 14), (120, -300, 150, 1000, 14), (330, -200, 300, 1300, 13), (-600, 900, 500, 980, 12), (-560, -420, 480, -520, 14), (60, 420, 420, 760, 14)):
        n = int(math.hypot(x1 - x0, y1 - y0) / st)
        for u in np.linspace(0, 1, n):
            if r.random() < 0.3: continue
            k = r.uniform(0.45, 0.95); P.append((x0 + (x1 - x0) * u + r.normal(0, 3), y0 + (y1 - y0) * u + r.normal(0, 3), -0.6)); Q.append((0, 0, r.uniform(0, 6.28))); S.append((k * 1.15, k * 1.15, k * r.uniform(0.7, 1.05))); I.append(int(r.integers(4)))
    P, Q, S, I = map(np.array, (P, Q, S, I)); scatter(sc, 'far_w', W, P, Q, S, I); scatter(sc, 'far_l', L, P, Q, S, I); return lm
def plants(sc, A):
    r = np.random.default_rng(11); gm, g2, bm, dl = bring(A, 'grass_medium_01', r'geonodes_(mid|small)_._LOD1$'), bring(A, 'grass_medium_02', r'LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|small)_.$'), bring(A, 'dandelion_01', r'LOD1$')
    say({c.name: len(c.objects) for c in (gm, g2, bm, dl)}); blades(A, gm, 'grass_medium_01', (1.55, 1.95, 0.80), 0.4); blades(A, bm, 'grass_bermuda_01', (0.95, 1.20, 0.50), 0.45); [blades(A, c, n, (1.5, 1.6, 0.85), 0.45) for c, n in ((g2, 'grass_medium_02'), (dl, 'dandelion_01')) if len(c.objects)]
    def put(name, c, n, x0, x1, y0, y1, cond, lo, hi, sink=0.01):
        x, y = r.uniform(x0, x1, n), r.uniform(y0, y1, n); k = cond(x, y) > r.random(n); x, y = x[k], y[k]; q = len(x); scatter(sc, name, c, np.stack([x, y, height(x, y) - sink], 1), np.stack([r.normal(0, 0.07, q), r.normal(0, 0.07, q), r.uniform(0, 6.28, q)], 1), r.uniform(lo, hi, q), r.integers(0, len(c.objects), q)); return q
    side = lambda x, y: ss(HALF + 0.02, HALF + 0.75, np.abs(x) + 0.30 * fbm(x, y, 0.9, 3, 0.6, 2)) * (height(x, y) > WATER + 0.12); n = 0; lt = 0.3 if E('LIGHT') else 1.0
    for i, (y0, y1, d) in enumerate(((-60, 60, 150), (60, 245, 130), (245, 470, 26))):
        for s, (x0, x1) in enumerate(((-9.6, -HALF), (HALF, 7.3))):
            a = (x1 - x0) * (y1 - y0) * lt; n += put(f'gb{i}{s}', bm, int(a * d), x0, x1, y0, y1, side, 0.8, 1.6); n += put(f'gm{i}{s}', gm, int(a * d * 0.55), x0, x1, y0, y1, lambda x, y: side(x, y) * ss(-0.15, 0.3, fbm(x, y, 2.6, 4, 0.55, 4) + 0.25 * ss(HALF + 1.2, HALF + 3.0, np.abs(x))), 0.6, 1.25)
            if len(g2.objects): n += put(f'gt{i}{s}', g2, int(a * d * 0.16), x0, x1, y0, y1, lambda x, y: side(x, y) * ss(HALF + 1.0, HALF + 2.6, np.abs(x)) * ss(-0.05, 0.3, fbm(x, y, 3.7, 3, 0.55, 6)), 0.5, 1.0)
            if len(dl.objects): n += put(f'dl{i}{s}', dl, int(a * 0.8), x0, x1, y0, y1, lambda x, y: side(x, y) * ss(0.0, 0.3, fbm(x, y, 2.1, 3, 0.55, 7)), 0.7, 1.2)
    n += put('field', gm, int(26000 * lt), -60, -10.2, -20, 330, lambda x, y: ss(-10, -11, x), 0.5, 0.9)
    # the edge of the road on his side: these tufts bend when he goes by
    a = 270 * 1.5; n += put('edge', bm, int(a * 75 * lt), -HALF - 1.5, -HALF + 0.02, -15, 255, lambda x, y: side(x - 0.12, y), 0.7, 1.35); n += put('edge2', gm, int(a * 26 * lt), -HALF - 1.5, -HALF + 0.02, -15, 255, lambda x, y: side(x - 0.05, y), 0.5, 0.95); [wake.stir(bpy.data.objects[q]) for q in ('edge', 'edge2') if not E('STILL')]
    # leaves already on the ground, dry
    dm = leaf_mat('dry', (0.16, 0.085, 0.030), (0.30, 0.19, 0.070), (0.34, 0.27, 0.06), 0.2); c = bpy.data.collections.new('fallen')
    for k in range(3): V = trees.LEAF.copy(); V[:, 1] -= 0.36; V[:, 2] += (0.10 + 0.08 * k) * (np.abs(V[:, 0]) * 1.6) ** 1.6 + 0.10 * (V[:, 1] + 0.2 * k) ** 2; proto(c, f'f{k}', V, trees.LEAF_F, dm, tone=np.full(len(V), 0.25 + 0.3 * k))
    x, y = np.concatenate([r.uniform(-7, 6.6, int(10000 * lt)), r.uniform(-HALF, HALF, 700)]), np.concatenate([r.uniform(-12, 255, int(10000 * lt)), r.uniform(-12, 255, 700)]); q = ss(-0.3, 0.4, fbm(x, y, 3.0, 3, 0.5, 5) + 0.5 * ss(1.4, HALF, np.abs(x)) - 0.25) > r.random(len(x)); x, y = x[q], y[q]; q = len(x); scatter(sc, 'fallen', c, np.stack([x, y, height(x, y) + 0.012], 1), np.stack([r.normal(0, 0.22, q), r.normal(0, 0.22, q), r.uniform(0, 6.28, q)], 1), r.uniform(0.09, 0.17, q), r.integers(0, 3, q))
    # reeds along the water
    rm = leaf_mat('reeds', (0.075, 0.110, 0.026), (0.17, 0.19, 0.055), (0.26, 0.17, 0.09), 0.35); c = bpy.data.collections.new('reeds'); [proto(c, f'r{k}', *trees.reed(k)[:2], rm, tone=trees.reed(k)[2]) for k in range(6)]
    y = np.concatenate([r.uniform(-60, 420, int(2600)), r.uniform(-60, 420, 2600)]); s = np.arange(5200) < 2600; k = ss(-0.02, 0.28, fbm(y, 0 * y + 50 * s, 11, 3, 0.55, 3)) > r.random(5200); y, s = y[k], s[k]; x = np.where(s, EDGE + 0.05 + 0.32 * np.abs(r.normal(0, 1, len(y))), FAR - 0.45 - 0.5 * np.abs(r.normal(0, 1, len(y)))) - np.where(s, 0.28 * fbm(0 * y, y, 5.0, 3, 0.5, 3), 0); q = len(x); scatter(sc, 'reeds', c, np.stack([x, y, np.full(q, WATER - 0.15)], 1), np.stack([r.normal(0, 0.06, q), r.normal(0, 0.06, q), r.uniform(0, 6.28, q)], 1), r.uniform(0.50, 0.95, q), r.integers(0, 6, q)); say('plants', n)
BACK, SOFT = 212, 0.42
def swing(f, k): return camera(f, k, True)
def camera(f, k=0.0, raw=False):
    """picture f (+k) -> where the camera is, its lens, what is sharp, its aperture, its shift"""
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; A = place(path.V * t, path.LANE); up, fw, rt = np.array([0, 0, 1.0]), np.array([0, 1.0, 0]), np.array([1.0, 0, 0]); e = glide(u); m = lambda a, b, e=e: a + (b - a) * e; sm = lambda a, b: float(smooth(a, b, u))
    if i == 0:      # a hand above the road in front of him, at the edge of the grass: he comes and fills the picture, the trunks and the grass go by close to the lens
        c = A + fw * m(5.6, 1.95) - rt * m(1.45, 0.98) + up * m(0.17, 0.72, e ** 1.3); a = A + fw * m(0.25, 0.45) + up * m(0.72, 0.79); lens = m(33, 26); focus = A + fw * 0.60 + up * 0.9; fst = 4.0; w = 0.010
    elif i == 1:    # the legs, the big ring, the full wheel: from behind the rear wheel to the front of the cranks
        g = math.radians(m(128, 68)); q = m(1.42, 1.06); p = A + fw * m(-0.20, 0.13); c = p + q * (fw * math.cos(g) + rt * math.sin(g)) + up * m(0.19, 0.33); a = p + up * m(0.43, 0.48); lens = m(28.5, 33.5); focus = A + fw * m(-0.1, 0.05) + rt * 0.10 + up * 0.4; fst = 4.0; w = 0.007
    elif i == 2:    # in front of the three, moving with them; he grows behind them, goes by, and out past the camera
        B = place(path.V * PASS['T1'] / FPS + path.VT * (t - PASS['T1'] / FPS), 0.0); c = B + fw * m(5.7, 5.3) + rt * m(-1.75, -1.80) + up * m(0.80, 0.84); s = (sm(0.80, 0.96)); a = B + fw * (-2.0 - 1.0 * (1 - s)) + rt * (m(0.35, 0.15) - 0.35 * s) + up * m(0.98, 1.00); lens = m(31, 28)
        far = A + up * 1.0; near_ = place(ride(np.array([t]), 'T1')['s'][0], 1.2) + up * 1.2; q = sm(0.10, 0.30) * (1 - sm(0.60, 0.72)); focus = near_ * (1 - q) + (near_ * 0.55 + far * 0.45) * q; fst = 5.6; w = 0.012
        # when he comes past, the camera takes him, long and near, then finds the three again
        F = lambda a_, b_: float(smooth(a_, b_, f + k)); g = 0.86 * F(182, 201) * (1 - F(211, 217.5)); P = A + fw * 0.30 + up * 0.84; u1, u2 = a - c, P - c; d1, d2 = np.linalg.norm(u1), np.linalg.norm(u2); v1 = u1 / d1; v = v1 * (1 - g) + u2 / max(d2, 0.5) * g; v = v / np.linalg.norm(v); x = f + k - BACK
        if x > 0:   # and swings back softly, from the very speed it had, like a hand that lets go
            d0, d_ = swing(BACK, 0.0), swing(BACK, -0.05); r0 = (d0 - d_) / 0.05; v = v1 + (d0 + (r0 + SOFT * d0) * x) * math.exp(-SOFT * x)
        if raw: return v - v1
        a = c + v / np.linalg.norm(v) * 5.0; lens += 15 * F(184, 201) * (1 - F(206, 215)); focus = focus * (1 - g) + P * g
    else:           # behind the three: he is a small shape that goes away under the trees; the camera rises a little
        B = place(path.V * PASS['T1'] / FPS + path.VT * (t - PASS['T1'] / FPS), 0.0); q = glide(u, 0.35); c = B + fw * m(-14.3, -15.4, q) + rt * m(-1.60, -1.95, q) + up * m(0.85, 1.75, q); a = B + fw * 6 + rt * m(0.20, 0.30, q) + up * m(1.18, 1.50, q); lens = m(38, 33, q); focus = B - fw * 4.5 + up * 1.1; fst = 6.3; w = 0.010
    # the road is felt a little by the camera that rides with him
    if i < 2: b = 0.0011 * np.array([math.sin(t * 57) + 0.6 * math.sin(t * 91 + 1), 0, math.sin(t * 66 + 2) + 0.7 * math.sin(t * 103)]); c = c + b; a = a + b * 0.2
    M, fd, tilt = aim(c, a, t, w); return M, lens, float((focus - M[:3, 3]) @ fd), fst, tilt * lens / 36
def build(sc, D, A):
    sky(sc, A, 'qwantani_late_afternoon_puresky', SUN_AZ, 27.0, gain=(1.62, 1.38, 1.06), sky_gain=(0.90, 1.0, 1.14)); road(sc, A); ground(sc, A); water(sc, A); planes(sc, A)
    if not E('BARE'): plants(sc, A)
    RR = []; Z = np.eye(4); Z[1, 3] = -0.09
    for w in path.WHO: R = people.make(w, D, K); r = ride(path.instants(), w); R.key(R.root, np.array([bike_matrix(r, j) for j in range(len(r['h']))]) @ Z); RR.append(R)
    RR.append(wake.Leaves(sc, None, RR[0]._keys, bpy.data.materials['dry'] if 'dry' in bpy.data.materials else leaf_mat('dry', (0.16, 0.085, 0.030), (0.30, 0.19, 0.070), (0.34, 0.27, 0.06), 0.2), height)); say('riders'); return RR
if __name__ == '__main__': shoot(build, camera)
