"""A departmental road between two rows of plane trees, vines on both sides, late in the summer.   python scene.py <data> <assets> <out> <pictures> [W H samples] ; env: SKY=8k CROP=x0,x1,y0,y1 BARE=1 THREADS"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *; import base, trees, people, wake; from noise import ss; import noise; from mend import mend; from path import ride, place, when, rise, slope, LOOP, TREE, NT
os.environ.setdefault('EXPO', '1.45'); K = os.path.dirname(os.path.abspath(__file__)); AIRY = 5200.0; base.HAZE[:] = [0.66, 0.60, 0.50]; base.AIR = 0.60
SUN_AZ = 41.0      # the sun: ahead of them, to the right
Y0, Y1 = -620.0, 490.0; NEAR = (-60.0, 372.0)      # where the road is; where the lens comes close to it
ROW = 5.15      # the trees: this far from the middle of the road
def fbm(x, y, *a):
    """noise that comes again after LOOP metres of road (y): the last picture runs into the first"""
    y = np.mod(y, LOOP); w = ss(LOOP - 40, LOOP, y); q = noise.fbm(x, y, *a); w = np.broadcast_to(w, np.shape(q)); k = w > 0
    if k.any(): b = noise.fbm(np.broadcast_to(x, np.shape(q)), y - LOOP, *a); q = (q * (1 - w) + b * w) / np.sqrt(w * w + (1 - w) ** 2)
    return q
fbs = lambda s, d, *a: fbm(d, s, *a)      # (the way first)
def flat(x, y):
    """the ground: road, a verge of grass, a shallow ditch, the vines"""
    a = np.abs(x); z = 0.012 * (1 - np.clip(a / HALF, 0, 1)) - 0.035 * ss(HALF, HALF + 0.35, a); n = fbm(x, y, 2.4, 4, 0.55, 1)
    z = z + ss(HALF + 0.2, HALF + 1.4, a) * (0.05 * n + 0.02 * fbm(x, y, 0.5, 3, 0.5, 2)) + 0.05 * ss(3.8, 5.2, a) - 0.30 * np.exp(-((a - 7.1) / 0.75) ** 2) + 0.12 * ss(7.8, 9.2, a); return z + 0.25 * ss(14, 60, a) * fbm(x, y, 45, 3, 0.5, 4)
def height(x, y): return flat(x, y) + rise(y)
def road(sc, A):
    mend(A); s = np.concatenate([np.arange(Y0, NEAR[0], 0.6), np.arange(*NEAR, 0.10), np.arange(NEAR[1], Y1, 0.6)]); d = np.concatenate([np.linspace(-HALF - 0.14, -HALF + 0.1, 6), np.linspace(-HALF + 0.2, HALF - 0.2, 30), np.linspace(HALF - 0.1, HALF + 0.14, 6)]); S, D = (q.ravel() for q in np.meshgrid(s, d, indexing='ij'))
    e = np.sign(D) * np.where(np.abs(D) > HALF - 0.12, (0.09 * fbs(S, np.sign(D) * 9, 0.8, 4, 0.6, 3) + 0.07 * fbs(S, np.sign(D) * 5, 4, 2, 0.5, 1)) * ss(HALF - 0.12, HALF, np.abs(D)), 0); X = D + e; z = 0.012 * (1 - np.clip(np.abs(D) / HALF, 0, 1)) + 0.003 * fbs(S, D, 1.7, 3, 0.5, 2) - 0.05 * ss(HALF - 0.02, HALF + 0.14, np.abs(D))
    f = lambda k, o, n=4: 0.5 + 0.36 * fbs(S, D, k, n, 0.6, o); m, nt, b = new_mat('asphalt'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; ao = t.math('ABSOLUTE', t.attr('off'))
    c1, r1, h1 = t.pbr('asphalt_mended', t.scale(uv, 141 / LOOP)); c2, r2, h2 = t.pbr('asphalt_mended', t.scale(uv, 1 / 3.5, 2.1, (0.37, 0.61, 0))); mk = t.ramp(t.attr('mk'), 0.42, 0.58); col = t.mix(mk, c1, c2); h = t.math('ADD', t.math('MULTIPLY', h1, t.math('SUBTRACT', 1.0, mk)), t.math('MULTIPLY', h2, mk))
    col = t.mix(1.0, col, t.mix(t.ramp(t.attr('big'), 0.3, 0.72), (0.80, 0.78, 0.76), (1.38, 1.33, 1.26)), 'MULTIPLY'); mid = t.math('MULTIPLY', t.ramp(ao, 0.55, 0.1), t.ramp(t.attr('side'), 0.4, 0.7)); col = t.mix(t.math('MULTIPLY', mid, 0.25), col, t.mix(1.0, col, (1.3, 1.26, 1.18), 'MULTIPLY'))
    # sand, crumbs of bark and dust come in from the sides
    fine = t.math('ADD', 0.12, t.math('MULTIPLY', h1, 0.75)); dirt = t.math('MULTIPLY', t.ramp(t.math('ADD', ao, t.math('MULTIPLY', t.attr('side'), 1.1)), HALF - 0.10, HALF + 0.55), t.ramp(fine, 0.32, 0.6)); col = t.mix(dirt, col, t.mix(1.0, t.tex('forrest_ground_01_diff', t.scale(uv, 1 / 1.5)), (1.05, 0.95, 0.80), 'MULTIPLY'))
    # painted lines: dashes of 3 m every 13 in the middle, 3 every 6.5 at the edges; worn where the stones stand out
    sp = t.n('SeparateXYZ'); t.l(uv, sp.inputs[0]); x, y = sp.outputs[0], sp.outputs[1]; near = lambda v, w: t.ramp(t.math('ABSOLUTE', v), w + 0.004, w - 0.004); dash = lambda per, on, off: t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', t.math('MODULO', t.math('ADD', y, 1300.0 + off), per), per / 2)), on / 2 + 0.006, on / 2 - 0.006)
    paint = t.math('MAXIMUM', t.math('MULTIPLY', near(x, 0.060), dash(13.0, 3.0, 0.0)), t.math('MULTIPLY', near(t.math('SUBTRACT', t.math('ABSOLUTE', x), HALF - 0.30), 0.075), dash(6.5, 3.0, 2.0))); worn = t.ramp(t.math('ADD', h, t.math('MULTIPLY', t.attr('side'), 0.35)), 0.96, 0.62); paint = t.math('MULTIPLY', paint, worn)
    col = t.mix(paint, col, t.mix(1.0, (0.70, 0.695, 0.66), t.mix(h1, (0.72, 0.71, 0.69), (1.05, 1.05, 1.05)), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); t.l(t.math('ADD', t.math('MULTIPLY', r1, 0.35), 0.50), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.38; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.007; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    quadmesh(sc, 'road', np.stack([X, S, z + rise(S)], 1), quads(len(s), len(d)), m, np.stack([X, S], 1), off=D, big=f(2.8, 1), mk=f(1.25, 2), side=f(0.45, 4))
def withcar(o):
    """what is very far stays where it is for the eye: it travels with the car"""
    q = path.car(path.instants())['s']; M = np.tile(np.eye(4), (len(q), 1, 1)); M[:, 1, 3] = q; people.Rider.key(people.Rider, o, M); return o
def grey(t, c): b = t.n('RGBToBW'); t.l(c, b.inputs[0]); return b.outputs[0]
def ground(sc, A):
    m, nt, b = new_mat('ground'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; big, mid, gr, fld, mud = (t.attr(k) for k in ('big', 'mid', 'gravel', 'field', 'mud'))
    g1 = t.tex('leafy_grass_diff', t.scale(P, 178 / LOOP)); g2 = t.tex('leafy_grass_diff', t.scale(P, 1 / 4.3, 1.2)); h1 = t.tex('leafy_grass_disp', t.scale(P, 178 / LOOP), True); e1 = t.tex('forrest_ground_01_diff', t.scale(P, 1 / 2.2, 0.5)); w1 = t.tex('withered_grass_diff', t.scale(P, 1 / 3.1, 0.4)); w2 = t.tex('withered_grass_diff', t.scale(P, 1 / 11.0, 1.9))
    col = t.mix(1.0, t.mix(t.ramp(big, 0.35, 0.65), g1, g2), t.mix(mid, (0.70, 0.95, 0.40), (1.05, 1.25, 0.55)), 'MULTIPLY'); col = t.mix(t.math('MULTIPLY', t.ramp(mid, 0.60, 0.80), 0.45), col, t.mix(1.0, w1, (1.1, 1.0, 0.72), 'MULTIPLY')); col = t.mix(gr, col, t.mix(1.0, e1, (1.25, 1.10, 0.88), 'MULTIPLY'))
    stub = t.mix(t.math('MULTIPLY', t.ramp(mid, 0.45, 0.75), 0.55), t.mix(1.0, e1, t.mix(big, (1.75, 1.38, 0.98), (2.15, 1.70, 1.20)), 'MULTIPLY'), t.mix(1.0, w1, (1.25, 1.05, 0.62), 'MULTIPLY')); col = t.mix(fld, col, stub); col = t.mix(mud, col, (0.035, 0.028, 0.018))
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.92; b.inputs['Specular IOR Level'].default_value = 0.15; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.05; t.l(h1, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY)
    def patch(n, xs, ys, drop=None):
        X, Y = (q.ravel() for q in np.meshgrid(xs, ys)); Z = height(X, Y); Z = Z - (0.10 * (np.abs(X) < HALF - 0.05)); Z = Z if drop is None else Z - drop(X, Y); i = (np.arange(len(ys) - 1)[:, None] * len(xs) + np.arange(len(xs) - 1)[None]).ravel(); F = np.stack([i, i + 1, i + len(xs) + 1, i + len(xs)], 1); a = np.abs(X); nn = fbm(X, Y, 0.45, 4, 0.6, 5); st = max(xs[1] - xs[0], ys[1] - ys[0])
        quadmesh(sc, n, np.stack([X, Y, Z], 1), F, m, big=0.5 + 0.36 * fbm(X, Y, max(14, 8 * st), 4, 0.6, 1), mid=0.5 + 0.36 * fbm(X, Y, max(1.6, 5 * st), 4, 0.6, 2), gravel=ss(HALF + 0.80, HALF + 0.05, a + 0.60 * nn + 0.35 * fbm(X, Y, 2.2, 3, 0.5, 3)) + 0.75 * ss(1.4, 0.4, np.hypot(np.abs(np.mod(Y + TREE / 2, TREE) - TREE / 2), np.abs(np.abs(X) - ROW)) + 0.6 * nn), field=ss(8.6, 9.6, a + 0.5 * nn), mud=0 * X)
    fine = np.concatenate([np.arange(-60, -20, 2.5), np.arange(-20, -8.4, 0.7), np.arange(-8.4, 8.4, 0.11), np.arange(8.4, 20, 0.7), np.arange(20, 61, 2.5)]); ys = np.concatenate([np.arange(Y0, NEAR[0], 1.0), np.arange(*NEAR, 0.18), np.arange(NEAR[1], Y1, 1.2)]); patch('near', fine, ys)
    patch('mid', np.arange(-700, 701, 10.0), np.arange(-1100, 701, 10.0), lambda X, Y: 0.25 + 3.0 * ((X > -56) & (X < 56) & (Y > Y0 + 2) & (Y < Y1 - 2)))
    # hills at the end of the plain
    r, a = np.meshgrid(np.concatenate([np.linspace(640, 2600, 18), np.linspace(2800, 9000, 46)]), np.linspace(0, 2 * math.pi, 361), indexing='ij'); X, Y = r.ravel() * np.sin(a.ravel()), r.ravel() * np.cos(a.ravel()); R = r.ravel(); Z = -1.2 + 95 * ss(850, 1900, R) * np.clip(0.45 + 1.0 * noise.fbm(X, Y, 900, 4, 0.5, 7), 0, 2) + 230 * ss(2600, 7500, R) * (0.55 + 0.75 * noise.fbm(X, Y, 2600, 5, 0.5, 2)) + 5 * noise.fbm(X, Y, 700, 3, 0.5, 1) * ss(700, 1500, R)
    h, nt, b = new_mat('hills'); t = T(nt, A); t.l(t.mix(t.ramp(t.attr('wood'), 0.40, 0.50), t.mix(t.attr('mid'), (0.150, 0.125, 0.060), (0.050, 0.078, 0.026)), (0.018, 0.030, 0.012)), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 1; b.inputs['Specular IOR Level'].default_value = 0; haze(t, b, AIRY)
    withcar(quadmesh(sc, 'hills', np.stack([X, Y, Z], 1), quads(r.shape[0], 361), h, mid=0.5 + 0.5 * np.sign(noise.fbm(X, Y, 420, 2, 0.5, 4)) * np.abs(noise.fbm(X, Y, 420, 2, 0.5, 4)) ** 0.3, wood=0.5 + 0.36 * noise.fbm(X, Y, 900, 5, 0.6, 5) + 0.12 * ss(3000, 6500, R)))
def leaf_mat(name, a, b_, yellow, through=0.45, far=None):
    """a: dark, b_: light; some leaves already yellow"""
    m, nt, b = new_mat(name); t = T(nt, ''); r = t.n('ObjectInfo').outputs['Random']; q = t.attr('tone'); col = t.mix(q, a, b_); col = t.mix(t.math('MULTIPLY', t.ramp(q, 0.90, 0.95), 0.9), col, yellow); col = t.mix(1.0, col, t.mix(r, (0.85, 0.90, 0.85), (1.15, 1.08, 1.0)), 'MULTIPLY'); t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.42; b.inputs['Specular IOR Level'].default_value = 0.35
    if far: haze(t, b, far)
    tr = t.n('BsdfTranslucent'); t.l(t.mix(1.0, col, (1.9, 2.0, 0.75), 'MULTIPLY'), tr.inputs[0]); mx = t.n('MixShader'); mx.inputs[0].default_value = through; t.l(b.outputs[0], mx.inputs[1]); t.l(tr.outputs[0], mx.inputs[2]); t.l(mx.outputs[0], nt.nodes['Material Output'].inputs[0]); return m
def planes(sc, A):
    """rows of plane trees on both banks"""
    m, nt, b = new_mat('bark'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; c, rg, h = t.pbr('bark_platanus', uv); t.l(t.mix(1.0, t.mix(0.55, c, grey(t, c)), (1.42, 1.40, 1.26), 'MULTIPLY'), b.inputs['Base Color']); t.l(rg, b.inputs['Roughness']); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.012; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    lm = leaf_mat('leaves', (0.040, 0.075, 0.016), (0.085, 0.130, 0.026), (0.30, 0.22, 0.035), far=AIRY); W, L = bpy.data.collections.new('wood'), bpy.data.collections.new('crowns'); lt = 0.4 if E('BARE') else 1.0
    for k in range(4): r = np.random.default_rng(40 + k); G = trees.grow(k + 1, H=(17.5, 16.0, 18.5, 17.0)[k], points=2300, lean=(0.5, -0.3, 0.2, 0.0)[k]); v, f, u = trees.wood(*G[:3], r); proto(W, f'w{k}', v, f, m, u); v, f, tn = trees.foliage(*G, r, per=int(21 * lt), size=0.175 / lt ** 0.4); proto(L, f'l{k}', v, f, lm, tone=tn)
    # the same 24 trees of each row come again after LOOP metres: the last picture and the first see the same shade
    r = np.random.default_rng(3); P, Q, S, I = [], [], [], []
    for sd in (1, -1):
        one = [(r.normal(0, 0.09), r.normal(0, 0.22), r.normal(0, 0.012), r.normal(0, 0.012), r.uniform(0, 6.283), r.uniform(0.90, 1.08), r.uniform(0.95, 1.05), int(r.integers(4)), r.random()) for _ in range(NT)]
        for n in range(math.ceil(Y0 / TREE) + 1, math.floor(Y1 / TREE)):
            dx, dy, a, b_, c, k, kz, i, q = one[n % NT]
            if q < 0.05: continue
            x, y = sd * ROW + dx, n * TREE + dy + (0.0 if sd > 0 else 1.1); P.append((x, y, float(height(np.array([x]), np.array([y]))[0]) - 0.05)); Q.append((a, b_, c)); S.append((k, k, k * kz)); I.append(i)
    P, Q, S, I = map(np.array, (P, Q, S, I)); scatter(sc, 'planes_w', W, P, Q, S, I); scatter(sc, 'planes_l', L, P, Q, S, I); say('plane trees', len(P))
    # rows of trees far off in the fields, they come again too
    P, Q, S, I = [], [], [], []
    for x0, sp in ((-175, 13), (-240, 14), (-340, 15), (160, 14), (250, 13), (340, 15)):
        st = LOOP / round(LOOP / sp); one = [(r.normal(0, 4), r.normal(0, 3), r.uniform(0.45, 0.95), r.uniform(0, 6.28), int(r.integers(4)), r.random()) for _ in range(round(LOOP / sp))]
        for n in range(int(-900 / st), int(420 / st)):
            dx, dy, k, c, i, q = one[n % len(one)]
            if q > 0.35 + 0.3 * math.sin(n % len(one) * 0.35 + x0): P.append((x0 + dx, n * st + dy, -0.6)); Q.append((0, 0, c)); S.append((k * 1.15, k * 1.15, k)); I.append(i)
    P, Q, S, I = map(np.array, (P, Q, S, I)); scatter(sc, 'far_w', W, P, Q, S, I); scatter(sc, 'far_l', L, P, Q, S, I)
    # where the avenue ends, always as far behind the car: a wood
    P, Q, S, I = [], [], [], []
    for n in range(90): k = r.uniform(0.75, 1.1); P.append((r.uniform(-85, 85), -575 - r.uniform(0, 45), -0.4)); Q.append((0, 0, r.uniform(0, 6.28))); S.append((k * 1.2, k * 1.2, k)); I.append(int(r.integers(4)))
    P, Q, S, I = map(np.array, (P, Q, S, I)); withcar(scatter(sc, 'end_w', W, P, Q, S, I)); withcar(scatter(sc, 'end_l', L, P, Q, S, I)); return lm
def plants(sc, A):
    r = np.random.default_rng(11); gm, g2, bm, dl = bring(A, 'grass_medium_01', r'geonodes_(mid|small)_._LOD1$'), bring(A, 'grass_medium_02', r'LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|small)_.$'), bring(A, 'dandelion_01', r'LOD1$')
    lt = 0.3 if E('LIGHT') else 1.0; say({c.name: len(c.objects) for c in (gm, g2, bm, dl)}); blades(A, gm, 'grass_medium_01', (1.55, 1.95, 0.80), 0.4); blades(A, bm, 'grass_bermuda_01', (0.95, 1.20, 0.50), 0.45); [blades(A, c, n, (1.5, 1.6, 0.85), 0.45) for c, n in ((g2, 'grass_medium_02'), (dl, 'dandelion_01')) if len(c.objects)]
    def put(name, c, dens, x0, x1, cond, lo, hi, sink=0.01, ya=NEAR[0] - 60, yb=NEAR[1], far=NEAR[0] - 20):
        n = int((x1 - x0) * LOOP * dens * lt); x, y = r.uniform(x0, x1, n), r.uniform(0, LOOP, n); k = cond(x, y) > r.random(n); x, y = x[k], y[k]; q = len(x); R_, S_, I_ = np.stack([r.normal(0, 0.07, q), r.normal(0, 0.07, q), r.uniform(0, 6.28, q)], 1), r.uniform(lo, hi, q), r.integers(0, max(1, len(c.objects)), q); thin = np.arange(q) % 4 == 0; P = np.stack([x, y, height(x, y) - rise(y) - sink], 1); O = []
        for u in (-LOOP, 0.0, LOOP): Y = y + u; k = (Y > ya) & (Y < yb) & ((Y > far) | thin); O.append((np.stack([x[k], Y[k], P[k, 2] + rise(Y[k])], 1), R_[k], S_[k], I_[k]))
        scatter(sc, name, c, *(np.concatenate(o) for o in zip(*O))); return sum(len(o[0]) for o in O)
    side = lambda x, y: ss(HALF + 0.02, HALF + 0.75, np.abs(x) + 0.30 * fbm(x, y, 0.9, 3, 0.6, 2)); n = 0
    for s, (x0, x1) in enumerate(((-8.4, -HALF), (HALF, 8.4))):
        n += put(f'gb{s}', bm, 135, x0, x1, side, 0.8, 1.6); n += put(f'gm{s}', gm, 74, x0, x1, lambda x, y: side(x, y) * ss(-0.15, 0.3, fbm(x, y, 2.6, 4, 0.55, 4) + 0.25 * ss(HALF + 1.2, HALF + 3.0, np.abs(x))), 0.6, 1.25)
        if len(g2.objects): n += put(f'gt{s}', g2, 21, x0, x1, lambda x, y: side(x, y) * ss(HALF + 1.0, HALF + 2.6, np.abs(x)) * ss(-0.05, 0.3, fbm(x, y, 3.7, 3, 0.55, 6)), 0.5, 1.0)
        if len(dl.objects): n += put(f'dl{s}', dl, 0.8, x0, x1, lambda x, y: side(x, y) * ss(0.0, 0.3, fbm(x, y, 2.1, 3, 0.55, 7)), 0.7, 1.2)
    n += put('field', gm, 0.3, -40, 40, lambda x, y: ss(9.0, 10.5, np.abs(x)) * ss(0.1, 0.5, fbm(x, y, 3.0, 3, 0.5, 8)), 0.4, 0.8)
    # the edge of the road on their side: these tufts bend when the scooter goes by
    n += put('edge', bm, 75, HALF - 0.02, HALF + 1.5, lambda x, y: side(x + 0.12, y), 0.7, 1.35); n += put('edge2', gm, 26, HALF - 0.02, HALF + 1.5, lambda x, y: side(x + 0.05, y), 0.5, 0.95); [wake.stir(bpy.data.objects[q]) for q in ('edge', 'edge2') if not E('STILL')]
    # leaves already on the ground, dry
    dm = leaf_mat('dry', (0.16, 0.085, 0.030), (0.30, 0.19, 0.070), (0.34, 0.27, 0.06), 0.2); c = bpy.data.collections.new('fallen')
    for k in range(3): V = trees.LEAF.copy(); V[:, 1] -= 0.36; V[:, 2] += (0.10 + 0.08 * k) * (np.abs(V[:, 0]) * 1.6) ** 1.6 + 0.10 * (V[:, 1] + 0.2 * k) ** 2; proto(c, f'f{k}', V, trees.LEAF_F, dm, tone=np.full(len(V), 0.25 + 0.3 * k))
    fal = lambda x, y: ss(-0.3, 0.4, fbm(x, y, 3.0, 3, 0.5, 5) + 0.5 * ss(1.9, HALF, np.abs(x)) - 0.25); r2 = r; n = int(13500 * lt); x, y = np.concatenate([r.uniform(-7, 7, n), r.uniform(-HALF, HALF, 420)]), r.uniform(0, LOOP, n + 420); q = fal(x, y) > r.random(len(x)); x, y = x[q], y[q]; q = len(x); R_, S_, I_ = np.stack([r.normal(0, 0.22, q), r.normal(0, 0.22, q), r.uniform(0, 6.28, q)], 1), r.uniform(0.09, 0.17, q), r.integers(0, 3, q); X, Y, i = np.concatenate([x] * 3), np.concatenate([y - LOOP, y, y + LOOP]), np.tile(np.arange(q), 3); k = (Y > -90) & (Y < NEAR[1]); X, Y, i = X[k], Y[k], i[k]; scatter(sc, 'fallen', c, np.stack([X, Y, height(X, Y) + 0.012], 1), R_[i], S_[i], I_[i])
    say('plants', n)
def vines(sc, A):
    """rows of vines: across the road's direction on their left, along it on their right; every plant a trunk, two wires' worth of leaves"""
    lm = leaf_mat('vine', (0.050, 0.090, 0.018), (0.115, 0.165, 0.035), (0.34, 0.25, 0.045), 0.40, far=AIRY); wd, nt, b = new_mat('vinewood'); b.inputs['Base Color'].default_value = (0.075, 0.052, 0.036, 1); b.inputs['Roughness'].default_value = 0.95; c = bpy.data.collections.new('vines')
    for k in range(5):
        r = np.random.default_rng(60 + k); n = 520; u = r.uniform(-0.66, 0.66, n); h = 0.55 + 1.12 * r.random(n) ** 0.75; w = 0.21 * np.sqrt(np.clip(1.15 - ((h - 0.95) / 0.85) ** 2, 0.05, 1)); sd = np.where(r.random(n) < 0.5, 1, -1); d = sd * w * r.uniform(0.55, 1.15, n); P = np.stack([u, d, h], 1); sz = r.uniform(0.085, 0.165, n)
        up = r.random(n) < 0.05; P[up, 2] += r.uniform(0.05, 0.40, up.sum()); P[up, 1] *= 0.4; g = np.stack([r.normal(0, 0.35, n), sd * 0.45 + r.normal(0, 0.3, n), -0.75 + r.normal(0, 0.30, n)], 1); g = trees.unit(g); no = trees.unit(np.stack([r.normal(0, 0.45, n), sd * 0.9 + r.normal(0, 0.3, n), 0.55 + r.normal(0, 0.3, n)], 1)); x = trees.unit(np.cross(g, no)); z = np.cross(x, g)
        L = trees.LEAF; V = P[:, None] + sz[:, None, None] * (L[None, :, 0:1] * x[:, None] * 1.25 + L[None, :, 1:2] * g[:, None] + L[None, :, 2:3] * z[:, None]); m = len(L); F = (trees.LEAF_F[None] + np.arange(n)[:, None, None] * m).reshape(-1, 3); T = np.repeat(np.clip(r.random(n) * 0.8 + 0.25 * (h - 0.55), 0, 1), m); proto(c, f'v{k}', V.reshape(-1, 3), F, lm, tone=T)
    t = bpy.data.collections.new('trunks')
    for k in range(4):
        r = np.random.default_rng(80 + k); z = np.linspace(-0.05, 0.75, 8); a = np.arange(7) / 7 * 6.283; q = np.cumsum(r.normal(0, 0.022, (8, 2)), 0); w = np.interp(z, [-0.05, 0.1, 0.6, 0.75], [0.040, 0.030, 0.026, 0.038]) if k else np.full(8, 0.028); q = q if k else 0 * q; z = z if k else np.linspace(-0.05, 1.55, 8); V = np.concatenate([np.stack([q[i, 0] + np.cos(a) * w[i], q[i, 1] + np.sin(a) * w[i], np.full(7, z[i])], 1) for i in range(8)]); F = np.array([[i * 7 + j, i * 7 + (j + 1) % 7, (i + 1) * 7 + (j + 1) % 7, (i + 1) * 7 + j] for i in range(7) for j in range(7)]); proto(t, f't{k}', V, F, wd)
    r = np.random.default_rng(5); P, R, S, I = [], [], [], []; far = 0.5 if E('BARE') else 1.0
    G = []; st = LOOP / 144; nr = int(95 * far)      # (random things by plant of the stretch: they come again)
    one = [(r.normal(0, 0.03), r.normal(0, 0.05, nr), r.random(nr) > 0.025, r.random((nr, 4))) for _ in range(144)]; d = np.array([-0.985, 0.174])
    for m in range(math.ceil(-430 / st), math.floor(NEAR[1] / st)): dy, a, k, g = one[m % 144]; u = np.arange(nr) * 1.22 + a; k = k & ((u < 74) | (m * st > -200)); P.append((np.array([-11.2, m * st + dy]) + d * u[:, None])[k]); R.append(np.full(k.sum(), math.atan2(d[1], d[0]))); G.append(g[k])
    st = LOOP / 277
    for x in np.arange(11.4, 11.4 + 100 * far, 2.35): a, k, g = r.normal(0, 0.05, 277), r.random(277) > 0.025, r.random((277, 4)); m = np.arange(math.ceil(-430 / st), math.floor(NEAR[1] / st)); q = m % 277; o = k[q]; P.append(np.stack([np.full(o.sum(), x), m[o] * st + a[q][o]], 1)); R.append(np.full(o.sum(), -math.pi / 2)); G.append(g[q][o])
    P, R, G = np.concatenate(P), np.concatenate(R), np.concatenate(G); n = len(P); z = height(P[:, 0], P[:, 1]) - 0.03; Q = np.concatenate([P, z[:, None]], 1); k = 0.86 + 0.26 * G[:, 1]; scatter(sc, 'vines', c, Q, np.stack([0 * R, 0 * R, R + np.pi * (G[:, 0] < 0.5)], 1), np.stack([np.ones(n), k * (0.85 + 0.30 * G[:, 2]), k], 1), (G[:, 3] * 4.999).astype(int)); scatter(sc, 'trunks', t, Q, np.stack([0 * R, 0 * R, R], 1), np.ones(n), np.where(G[:, 2] < 0.17, 0, 1 + (G[:, 3] * 2.999).astype(int))); say('vines', n)
def posts(sc, A):
    """white posts with a dark band at the edge of the road"""
    white, nt, b = new_mat('post'); b.inputs['Base Color'].default_value = (0.66, 0.66, 0.63, 1); b.inputs['Roughness'].default_value = 0.5; band, nt, b = new_mat('post_band'); b.inputs['Base Color'].default_value = (0.022, 0.024, 0.030, 1); b.inputs['Roughness'].default_value = 0.4; ref, nt, b = new_mat('post_ref'); b.inputs['Base Color'].default_value = (0.62, 0.63, 0.65, 1); b.inputs['Roughness'].default_value = 0.15; b.inputs['Coat Weight'].default_value = 1.0
    c = bpy.data.collections.new('posts'); a = np.arange(20) / 20 * 6.283; ring = lambda w, z, sl=0.0: np.stack([np.cos(a) * w, np.sin(a) * w * 0.62, z + sl * np.cos(a)], 1); Z = [(0.062, -0.1, 0), (0.062, 0.72, 0), (0.062, 0.90, 0), (0.062, 0.985, 0.022), (0.056, 1.005, 0.024), (0.001, 1.012, 0.0)]; V = np.concatenate([ring(*q) for q in Z]); F = np.array([[i * 20 + j, i * 20 + (j + 1) % 20, (i + 1) * 20 + (j + 1) % 20, (i + 1) * 20 + j] for i in range(5) for j in range(20)])
    o = proto(c, 'p0', V, F, white); o.data.materials.append(band); o.data.polygons.foreach_set('material_index', np.repeat([0, 1, 0, 0, 0], 20).astype('i4')); o.data.materials.append(ref); mi = np.repeat([0, 1, 0, 0, 0], 20); mi[20 + 13:20 + 17] = 2; mi[20 + 3:20 + 7] = 2; o.data.polygons.foreach_set('material_index', mi.astype('i4'))
    st = LOOP / 17; P, R = [], []; r = np.random.default_rng(9); T = r.normal(0, 0.025, (17, 2, 2))
    for n in range(math.ceil(-560 / st), math.floor(440 / st)):
        for j, sd in enumerate((1, -1)): x, y = sd * (HALF + 0.62), n * st + 2.0 + j * 0.4; P.append((x, y, float(height(np.array([x]), np.array([y]))[0]))); R.append((*T[n % 17, j], 0))
    P = np.array(P); scatter(sc, 'posts', c, P, np.array(R), np.ones(len(P)), np.zeros(len(P), int))
LENS = 34.0
def camera(f, k=0.0):
    """picture f (+k) -> where the camera is, its lens, what is sharp, its aperture, its shift.   In the open boot of the car ahead, looking back; one lens for the whole film"""
    t = when(f, k); q = path.car(np.array([t])); y, x, h = float(q['s'][0]), float(q['off'][0]), float(q['up'][0]); F_ = lambda a, b: float(smooth(a, b, (f + path.START + k) % path.N)); a, m = ride(np.array([t]), 'A'), ride(np.array([t]), 'M')
    # the car on its springs: the road is good, one feels it all the same
    sh = lambda p, w: sum(A_ * math.sin(t / path.T * round(B_ * path.T) * 2 * math.pi + p * (i + 1.7)) for i, (A_, B_) in enumerate(w)); vz = sh(1.0, ((0.0050, 1.35), (0.0016, 4.3), (0.0010, 7.9), (0.0006, 11.3))); vx = sh(2.3, ((0.0030, 0.9), (0.0009, 5.1), (0.0006, 9.7))); py = sh(0.6, ((0.0016, 1.1), (0.00045, 4.7), (0.00028, 8.6))); yw = sh(4.1, ((0.0022, 0.55), (0.0005, 3.9), (0.00025, 7.3)))
    c = np.array([x + vx, y, float(rise(y)) + h + vz])
    # where it looks: slowly from the pair to him alone (angles from straight back; + = the right side of the road = the left of the picture)
    ax, mx = (float(math.atan2(r['off'][0] - x, y - r['s'][0])) for r in (a, m)); w = F_(158, 214) - F_(352, 436); both = 0.5 * (ax + mx) + 0.012; alone = ax + 0.062 - 0.03 * F_(300, 380); jo = float(q['jolt'][0])
    pan = both * (1 - w) + alone * w + yw; tilt = -0.052 - 0.75 * float(slope(y)) + py - 0.011 * jo
    d = np.array([math.sin(pan), -math.cos(pan), math.tan(tilt)]); fo = float((y - m['s'][0] - 0.6) * (1 - (F_(158, 186) - F_(408, 440))) + (y - a['s'][0] - 0.4) * (F_(158, 186) - F_(408, 440))); M, fd, tl = aim(c, c + d * 10, t, 0.0, roll=0.45 * sh(3.0, ((0.0030, 0.8), (0.0008, 4.9))) + 0.003 * jo); return M, LENS, fo, 7.1, tl * LENS / 36
def build(sc, D, A):
    sky(sc, A, 'qwantani_late_afternoon_puresky', SUN_AZ, 36.5, gain=(1.62, 1.40, 1.10), sky_gain=(0.90, 1.0, 1.14)); road(sc, A); ground(sc, A); planes(sc, A); posts(sc, A); vines(sc, A)
    if not E('BARE'): plants(sc, A)
    RR = []; Z = np.eye(4); Z[1, 3] = -0.09
    for w in path.WHO: G = people.make(w, D, K); r = ride(path.instants(), w); RR[0:0] = []; people.Rider.key(G[0], G[0].root, np.array([bike_matrix(r, j) for j in range(len(r['h']))]) @ (Z if w == 'A' else np.eye(4))); RR += G
    dry = bpy.data.materials['dry'] if 'dry' in bpy.data.materials else leaf_mat('dry', (0.16, 0.085, 0.030), (0.30, 0.19, 0.070), (0.34, 0.27, 0.06), 0.2); dust, nt, b = new_mat('grit'); b.inputs['Base Color'].default_value = (0.42, 0.35, 0.26, 1); b.inputs['Roughness'].default_value = 1.0
    go = lambda t: smooth(143, 158, t * path.FPS) - smooth(214, 236, t * path.FPS); keys = RR[0]._keys; RR += [wake.Leaves(sc, 'M', keys, dry, height, 560), wake.Leaves(sc, 'A', keys, dry, height, 420, go, seed=31, wide=0.6), wake.Leaves(sc, 'A', keys, dust, height, 1500, go, seed=37, wide=0.35, size=(0.008, 0.024), up=(0.05, 0.55))]; say('riders'); return RR
if __name__ == '__main__': shoot(build, camera)
