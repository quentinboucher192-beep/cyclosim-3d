"""The whole scene, and the pictures of it.
  python scene.py <data> <assets> <out> <frames: 12,40 or 0-44> [W H samples] ; env: SKY=8k CROP=x0,x1,y0,y1 LIGHT=1 THREADS"""
import sys, os, math, time, re, json, numpy as np
K = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, K)
import bpy; from mathutils import Matrix, Vector, Euler
import path, land; from path import place, road, ride, HALF, ROAD, FPS, SHOTS, when, smooth; from land import *; from rider import Rider, curves
T0 = time.time(); say = lambda *a: print(f'[{time.time() - T0:6.1f}]', *a, flush=True)
E = os.environ.get
def new_mat(n):
    m = bpy.data.materials.new(n); m.use_nodes = True; return m, m.node_tree, m.node_tree.nodes['Principled BSDF']
class T:
    """short words for the nodes of a material"""
    def __init__(s, t, A): s.t, s.A = t, A
    def n(s, k, **p):
        x = s.t.nodes.new('ShaderNode' + k)
        for a, v in p.items(): setattr(x, a, v)
        return x
    def l(s, a, b): s.t.links.new(a, b)
    def put(s, sock, v): (sock.__setattr__('default_value', v) if isinstance(v, (int, float, tuple)) else s.l(v, sock))
    def math(s, op, a, b=0.0, c=0.0, clamp=False):
        x = s.n('Math', operation=op, use_clamp=clamp); s.put(x.inputs[0], a); s.put(x.inputs[1], b); s.put(x.inputs[2], c); return x.outputs[0]
    def mix(s, f, a, b, blend='MIX'):
        x = s.n('Mix', data_type='RGBA', blend_type=blend, clamp_factor=True); s.put(x.inputs[0], f); s.put(x.inputs[6], a if not isinstance(a, tuple) or len(a) == 4 else (*a, 1)); s.put(x.inputs[7], b if not isinstance(b, tuple) or len(b) == 4 else (*b, 1)); return x.outputs[2]
    def ramp(s, v, a, b, lo=0.0, hi=1.0):
        x = s.n('MapRange', interpolation_type='SMOOTHSTEP'); s.put(x.inputs[0], v); [s.put(x.inputs[i + 1], q) for i, q in enumerate((a, b, lo, hi))]; return x.outputs[0]
    def attr(s, n): return s.n('Attribute', attribute_name=n).outputs['Fac']
    def noise(s, vec, scale, detail=4, rough=0.55, dist=0.0):
        x = s.n('TexNoise'); s.l(vec, x.inputs['Vector']); x.inputs['Scale'].default_value = scale; x.inputs['Detail'].default_value = detail; x.inputs['Roughness'].default_value = rough; x.inputs['Distortion'].default_value = dist; return x.outputs[0]
    def tex(s, name, vec, data=False):
        x = s.n('TexImage'); f = f'{s.A}/tex/{name}.jpg'; x.image = bpy.data.images.load(f, check_existing=True); x.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; s.l(vec, x.inputs[0]); return x.outputs[0]
    def scale(s, vec, k, rot=0.0, off=(0, 0, 0)):
        x = s.n('Mapping'); s.l(vec, x.inputs[0]); x.inputs['Scale'].default_value = (k, k, k); x.inputs['Rotation'].default_value = (0, 0, rot); x.inputs['Location'].default_value = off; return x.outputs[0]
    def pbr(s, name, vec):
        """colour, roughness, height of a photographed ground; a second copy, turned and larger, breaks the repetition"""
        return s.tex(name + '_diff', vec), s.tex(name + '_rough', vec, True), s.tex(name + '_disp', vec, True)
from mend import mend
HAZE = (0.50, 0.63, 0.82)
def haze(t, b, dist):
    """the air between the eye and what is far: it dims the surface and adds its own light (alpha of the leaves still counts)"""
    lp, cam = t.n('LightPath'), t.n('CameraData'); f = t.math('SUBTRACT', 1.0, t.math('POWER', 2.718, t.math('DIVIDE', cam.outputs['View Distance'], -dist))); f = t.math('MULTIPLY', f, lp.outputs['Is Camera Ray']); i = b.inputs['Base Color']
    src = i.links[0].from_socket if i.links else tuple(i.default_value); t.l(t.mix(f, src, (0, 0, 0)), i); b.inputs['Emission Color'].default_value = (*HAZE, 1); t.l(t.math('MULTIPLY', f, AIR), b.inputs['Emission Strength'])
AIR = 0.50
# ------------------------------------------------------------------ sky and sun
def read_hdr(f):
    im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; w, h = im.size; a = np.empty(w * h * 4, 'f4'); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[..., :3]
def put_image(n, a):
    h, w = a.shape[:2]; im = bpy.data.images.new(n, w, h, float_buffer=True, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1), 'f4')], 2).astype('f4').ravel()); im.update(); im.pack(); return im
SUN_AT = 68.0      # where the sun stands (90: the way they go; more: to the left)
GAIN = float(E('GAIN', '1.0'))
def sky(sc, A):
    a = np.array(read_hdr(f'{A}/sky_{E("SKY", "2k")}.hdr')); h, w = a.shape[:2]; k = max(1, w // 1024); L = a[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3)).max(2); j, i = np.unravel_index(L.argmax(), L.shape); sa = -((i + 0.5) / (w // k) - 0.5) * 360
    a = np.roll(a, round((sa - SUN_AT) / 360 * w), 1) * GAIN; el = (np.arange(h) + 0.5) / h * math.pi - math.pi / 2; az = -((np.arange(w) + 0.5) / w - 0.5) * 2 * math.pi; se, sa = (j + 0.5) / (h // k) * math.pi - math.pi / 2, math.radians(SUN_AT)
    D = np.stack([np.cos(el)[:, None] * np.cos(az)[None], np.cos(el)[:, None] * np.sin(az)[None], np.repeat(np.sin(el)[:, None], w, 1)], -1); sd = np.array([math.cos(se) * math.cos(sa), math.cos(se) * math.sin(sa), math.sin(se)])
    ang = np.degrees(np.arccos(np.clip(D @ sd, -1, 1))); ring = np.median(a[(ang > 6) & (ang < 8)], 0); m = ang < 6; dO = (np.cos(el) * (math.pi / h) * (2 * math.pi / w))[:, None]
    sun = ((np.maximum(a - ring, 0) * m[..., None]) * dO[..., None]).sum((0, 1)); keep = np.where(m[..., None], np.minimum(a, ring), a); keep = np.minimum(keep, np.maximum(ring * 6, 1e-3)); up = (keep * np.maximum(D[..., 2:], 0) * dO[..., None]).sum((0, 1))
    say('sun', np.degrees([se, sa]).round(1), 'on flat ground: sun', (sun * sd[2]).round(2), 'sky', up.round(2))
    j = h // 2; keep[:j] = (up + sun * sd[2]) * np.array([0.085, 0.115, 0.045]) / math.pi      # (what lies below lights like grass)
    lo = keep.reshape(h // k, k, w // k, k, 3).mean((1, 3)); keep[j - int(h * 8 / 180):j] = keep[j + 2:j + 6].mean(0)[None] * 0.95
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; t = T(wd.node_tree, A); bg = wd.node_tree.nodes['Background']; lp = t.n('LightPath')
    e1, e2 = t.n('TexEnvironment'), t.n('TexEnvironment'); e1.image, e2.image = put_image('sky', keep), put_image('light', lo); t.l(t.mix(lp.outputs['Is Camera Ray'], e2.outputs[0], e1.outputs[0]), bg.inputs[0]); wd.cycles.sampling_method = 'MANUAL'; wd.cycles.sample_map_resolution = 512
    l = bpy.data.lights.new('sun', 'SUN'); o = bpy.data.objects.new('sun', l); sc.collection.objects.link(o); o.rotation_euler = Vector(sd).to_track_quat('Z', 'Y').to_euler(); m = float(sun.max()); l.energy = m; l.color = (sun / m).tolist(); l.angle = math.radians(0.53)
    return sd
# ------------------------------------------------------------------ road
def mesh(sc, n, v, f, uv=None, **at):
    me = bpy.data.meshes.new(n); me.from_pydata(v, [], np.asarray(f).tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    if uv is not None: me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.asarray(uv)[np.asarray(f).ravel()].astype('f4').ravel())
    for k, a in at.items(): me.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(a, 'f4'))
    o = bpy.data.objects.new(n, me); sc.collection.objects.link(o); return o
def quads(a, b): i = (np.arange(a - 1)[:, None] * b + np.arange(b - 1)[None]).ravel(); return np.stack([i, i + 1, i + b + 1, i + b], 1)
def make_road(sc, A):
    mend(A)
    s = np.concatenate([np.arange(-900, -62, 0.5), np.arange(-62, -4, 0.15), np.arange(-4, 142, 0.06), np.arange(142, 880, 0.5)]); d = np.concatenate([np.linspace(-HALF - 0.12, -HALF + 0.1, 6), np.linspace(-HALF + 0.2, HALF - 0.2, 40), np.linspace(HALF - 0.1, HALF + 0.12, 6)]); S, D = np.meshgrid(s, d, indexing='ij'); S, D = S.ravel(), D.ravel()
    # the edge crumbles; the surface has its waves, and two tracks worn by the wheels
    e = np.sign(D) * np.where(np.abs(D) > HALF - 0.12, (0.07 * fbm(S, np.sign(D) * 9, 0.7, 4, 0.6, 3) + 0.05 * fbm(S, np.sign(D) * 5, 4, 2, 0.5, 1)) * ss(HALF - 0.12, HALF, np.abs(D)), 0); D2 = D + e
    p = place(S, D2); p[:, 2] += 0.006 * fbm(S, D, 1.7, 3, 0.5, 2) + 0.010 * fbm(S, D, 6, 2, 0.5, 4) - 0.05 * ss(HALF - 0.02, HALF + 0.12, np.abs(D)) + 0.012 * (1 - ss(0, HALF, np.abs(D)))
    o = mesh(sc, 'road', p, quads(len(s), len(d)), np.stack([D2, S], 1), off=D2, along=S, big=0.5 + 0.36 * fbm(S, D, 2.8, 5, 0.6, 1), mk=0.5 + 0.36 * fbm(S, D, 1.25, 4, 0.55, 2), wear=0.5 + 0.36 * fbm(S, D, 0.75, 5, 0.6, 3), side=0.5 + 0.36 * fbm(S, D, 0.45, 4, 0.65, 4), m1=0.5 + 0.36 * fbm(S, D, 3.2, 3, 0.5, 5), m2=0.5 + 0.36 * fbm(S, D, 5.9, 2, 0.5, 6))
    m, nt, b = new_mat('asphalt'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; off, al = t.attr('off'), t.attr('along'); ao = t.math('ABSOLUTE', off)
    c1, r1, h1 = t.pbr('asphalt_mended', t.scale(uv, 1 / 2.6)); c2, r2, h2 = t.pbr('asphalt_mended', t.scale(uv, 1 / 3.7, 2.1, (0.37, 0.61, 0)))
    big = t.attr('big'); mk = t.ramp(t.attr('mk'), 0.42, 0.58); col = t.mix(mk, c1, c2); h = t.math('ADD', t.math('MULTIPLY', h1, t.math('SUBTRACT', 1.0, mk)), t.math('MULTIPLY', h2, mk))
    col = t.mix(1.0, col, t.mix(t.ramp(big, 0.3, 0.72), (0.46, 0.46, 0.47), (0.80, 0.79, 0.77)), 'MULTIPLY')
    # tracks of the wheels: smoother and a little darker
    tr = t.math('ADD', t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', ao, 0.75)), 0.45, 0.1), t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', ao, 2.0)), 0.4, 0.1), clamp=True); col = t.mix(t.math('MULTIPLY', tr, 0.35), col, t.mix(1.0, col, (0.72, 0.72, 0.74), 'MULTIPLY'))
    # cracks, some of them filled with tar
    wv = t.n('VectorMath', operation='ADD'); nz = t.n('TexNoise'); t.l(uv, nz.inputs[0]); nz.inputs['Scale'].default_value = 1.6; nz.inputs['Detail'].default_value = 3; sc3 = t.n('VectorMath', operation='SCALE'); t.l(nz.outputs[1], sc3.inputs[0]); sc3.inputs[3].default_value = 0.7; t.l(uv, wv.inputs[0]); t.l(sc3.outputs[0], wv.inputs[1])
    vo = t.n('TexVoronoi', feature='DISTANCE_TO_EDGE'); t.l(wv.outputs[0], vo.inputs['Vector']); vo.inputs['Scale'].default_value = 0.42; cr = t.math('MULTIPLY', t.ramp(vo.outputs[0], 0.0034, 0.0008), t.ramp(t.attr('m1'), 0.62, 0.72)); tar = t.math('MULTIPLY', 0.0, 0.0)
    col = t.mix(t.math('MULTIPLY', cr, 0.36), col, (0.012, 0.011, 0.010)); col = t.mix(t.math('MULTIPLY', tar, 0.9), col, (0.016, 0.016, 0.018))
    # the white line, worn, on both edges
    fine, wear = t.math('ADD', 0.12, t.math('MULTIPLY', h1, 0.75)), t.attr('wear'); ln = t.math('MULTIPLY', t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', ao, HALF - 0.28)), 0.062, 0.055), t.ramp(t.math('ADD', t.math('MULTIPLY', fine, 0.55), t.math('MULTIPLY', wear, 0.65)), 0.50, 0.60)); ln = t.math('MULTIPLY', ln, t.ramp(h, 0.18, 0.42))
    col = t.mix(t.math('MULTIPLY', ln, 0.88), col, t.mix(big, (0.50, 0.49, 0.46), (0.68, 0.67, 0.64)))
    # sand and dust come in from the side
    dirt = t.math('MULTIPLY', t.ramp(t.math('ADD', ao, t.math('MULTIPLY', t.attr('side'), 0.9)), HALF + 0.12, HALF + 0.62), t.ramp(fine, 0.35, 0.6)); gc = t.tex('gravel_floor_02_diff', t.scale(uv, 1 / 1.6)); col = t.mix(dirt, col, t.mix(1.0, gc, (0.74, 0.70, 0.64), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); rg = t.math('ADD', t.math('MULTIPLY', r1, 0.35), 0.55); rg = t.math('SUBTRACT', rg, t.math('MULTIPLY', tar, 0.28)); t.l(rg, b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.35
    H = t.math('SUBTRACT', h, t.math('MULTIPLY', cr, 1.2)); H = t.math('ADD', H, t.math('MULTIPLY', ln, 0.25)); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.007; t.l(H, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); o.data.materials.append(m); return o
# ------------------------------------------------------------------ ground
def ground_mat(A, kind):
    """kind 0: near, 1: the slopes around, 2: far. Pasture, bracken, woods, rock where it is very steep; fields in the bottom of the valley"""
    far = kind == 2; m, nt, b = new_mat('ground%d' % kind); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; big, mid, sl = t.attr('big'), t.attr('mid'), t.attr('slope')
    k = (1.7, 9.0, 40.0)[kind]; g1, h1 = t.tex('leafy_grass_diff', t.scale(P, 1 / k)), t.tex('leafy_grass_disp', t.scale(P, 1 / k), True); v2 = t.scale(P, 1 / (9.0, 27.0, 150.0)[kind], 0.7); g2, h2 = t.tex('aerial_grass_rock_diff', v2), t.tex('aerial_grass_rock_disp', v2, True)
    lum = lambda c: (lambda bw: (t.l(c, bw.inputs[0]), bw.outputs[0])[1])(t.n('RGBToBW')); tone = t.math('ADD', t.math('MULTIPLY', lum(g1), 2.4), t.math('MULTIPLY', lum(g2), 2.0)); tone = t.ramp(tone, 0.15, 1.15, 0.55, 1.45)
    col = t.mix(t.ramp(mid, 0.36, 0.64), (0.058, 0.098, 0.018), (0.108, 0.140, 0.030)); col = t.mix(t.ramp(big, 0.52, 0.70, 0, 0.55), col, (0.135, 0.130, 0.038)); col = t.mix(t.ramp(t.math('ADD', big, t.math('MULTIPLY', mid, 0.5)), 0.62, 0.50, 0, 0.6), col, (0.036, 0.072, 0.015))
    if kind: z = t.n('SeparateXYZ'); t.l(P, z.inputs[0]); z = z.outputs[2]
    if far:      # fields and hedges in the bottom; high pasture pale and dry; grey rock on the highest and steepest
        vo = t.n('TexVoronoi', feature='F1'); t.l(t.scale(P, 1 / 95.0, 0.5), vo.inputs['Vector']); vd = t.n('TexVoronoi', feature='DISTANCE_TO_EDGE'); t.l(t.scale(P, 1 / 95.0, 0.5), vd.inputs['Vector']); sp = t.n('SeparateColor'); t.l(vo.outputs['Color'], sp.inputs[0]); fl = t.mix(t.ramp(sp.outputs[0], 0.2, 0.8), (0.050, 0.100, 0.018), (0.170, 0.165, 0.050)); fl = t.mix(t.ramp(vd.outputs[0], 0.05, 0.02), fl, (0.018, 0.034, 0.010)); col = t.mix(t.ramp(z, -222, -238), col, fl)
        col = t.mix(t.ramp(t.math('ADD', z, t.math('MULTIPLY', mid, 240)), 330, 760, 0, 0.75), col, (0.125, 0.122, 0.052)); rk = t.math('ADD', t.math('MULTIPLY', sl, 0.55), t.math('ADD', t.math('MULTIPLY', z, 0.00075), t.math('MULTIPLY', mid, 0.35))); col = t.mix(t.ramp(rk, 1.08, 1.32), col, t.mix(big, (0.150, 0.145, 0.138), (0.225, 0.220, 0.210)))
    if kind: col = t.mix(t.math('MULTIPLY', t.attr('wood'), 0.92), col, (0.020, 0.038, 0.009))      # (the floor of the woods)
    x = mulv(t, col, tone); x.inputs[0].default_value = 1.0; col = x.outputs[2]
    if not far:
        k1, h4 = t.tex('rocky_terrain_02_diff', t.scale(P, 1 / 5.5, 2.2)), t.tex('rocky_terrain_02_disp', t.scale(P, 1 / 5.5, 2.2), True); w = t.ramp(t.math('ADD', sl, t.math('MULTIPLY', t.math('SUBTRACT', mid, 0.5), 0.9)), 1.05, 1.35); col = t.mix(t.math('MULTIPLY', w, 0.8), col, t.mix(1.0, k1, (0.62, 0.62, 0.50), 'MULTIPLY'))
        gc = t.tex('gravel_floor_02_diff', t.scale(P, 1 / 1.6)); col = t.mix(t.attr('gravel'), col, t.mix(1.0, gc, (0.72, 0.69, 0.62), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.92; b.inputs['Specular IOR Level'].default_value = 0.15 if not far else 0.04
    bp = t.n('Bump'); bp.inputs['Distance'].default_value = (0.05, 0.35, 3.0)[kind]; t.l(t.math('ADD', h1, h2), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY); return m
def mulv(t, c, v):
    x = t.n('Mix', data_type='RGBA', blend_type='MULTIPLY', clamp_factor=True); cb = t.n('CombineColor'); [t.l(v, cb.inputs[i]) for i in range(3)]; t.l(c, x.inputs[6]); t.l(cb.outputs[0], x.inputs[7]); return x
AIRY = 13000.0
NEAR = [(-9.5, 10.5, -14, 132, 0.17), (-62, 66, -48, 190, 0.55)]
def inside(x, y, m=0.0, n=9): return np.any([(x > a + m) & (x < b - m) & (y > c + m) & (y < d - m) for a, b, c, d, _ in NEAR[:n]], 0)
def make_ground(sc, A):
    G = [grid(*q[:4], q[4] * (2 if E('LIGHT') else 1)) for q in NEAR]; at = lambda g, **k: dict(gravel=g['gravel'], slope=g['slope'], big=g['big'], mid=g['mid'], wood=wood(g['X'], g['Y'], g['Z'], g['slope']), **k)
    g = G[1]; g['Z'][inside(g['X'], g['Y'], 0.8, 1)] -= 1.0; g['Z'][(np.abs(g['d']) < HALF - 0.45) & ~inside(g['X'], g['Y'], 0.0, 1)] -= 0.10
    m0 = ground_mat(A, 0)
    for i, g in enumerate(G): o = mesh(sc, f'near{i}', np.stack([g['X'], g['Y'], g['Z']], 1), g['F'], **at(g)); o.data.materials.append(m0)
    M = grid(-600, 600, -560, 640, 3.0); M['wood'] = wood(M['X'], M['Y'], M['Z'], M['slope']); Z = M['Z'].copy(); Z[inside(M['X'], M['Y'], 4.0)] -= 3.0; Z[np.abs(M['d']) < HALF + 2.0] -= 0.40; o = mesh(sc, 'mid', np.stack([M['X'], M['Y'], Z], 1), M['F'], **at(M)); o.data.materials.append(ground_mat(A, 1))
    st = 26 if not E('LIGHT') else 52; F = far_grid(-5200, 6200, -7000, 7000, st); Z = F['Z'].copy(); Z[(np.abs(F['X']) < 560) & (np.abs(F['Y'] - 40) < 560)] -= 90; o = mesh(sc, 'far', np.stack([F['X'], F['Y'], Z], 1), F['F'], **{k: F[k] for k in ('slope', 'big', 'mid', 'wood')}); o.data.materials.append(ground_mat(A, 2)); say('all ground', len(M['X']), len(Z)); return G, M, F
def far_grid(x0, x1, y0, y1, st):
    xs, ys = np.arange(x0, x1 + 1, st), np.arange(y0, y1 + 1, st); X, Y = np.meshgrid(xs, ys); nx, ny = len(xs), len(ys); X, Y = X.ravel(), Y.ravel(); Z = base(X, Y); k = np.hypot(X, Y - 40) < 1100; Z[k] = natural(X[k], Y[k]); gy, gx = np.gradient(Z.reshape(ny, nx), st); sl = np.hypot(gx, gy).ravel()
    i = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); return dict(X=X, Y=Y, Z=Z, F=np.stack([i, i + 1, i + nx + 1, i + nx], 1), slope=sl, gx=gx.ravel(), gy=gy.ravel(), mid=0.5 + 0.36 * fbm(X, Y, 190, 5, 0.6, 1), big=0.5 + 0.36 * fbm(X, Y, 900, 5, 0.6, 4), wood=wood(X, Y, Z, sl), nx=nx, ny=ny, xs=xs, ys=ys)
# ------------------------------------------------------------------ plants, stones, trees
def bring(A, model, pattern):
    """objects of a model whose name fits, brought to the origin, in a collection of their own"""
    with bpy.data.libraries.load(f'{A}/{model}/{model}.blend') as (a, b): b.objects = [n for n in a.objects if re.search(pattern, n)]
    c = bpy.data.collections.new(f'{model}:{pattern}')
    for i, o in enumerate(sorted((o for o in b.objects if o), key=lambda o: o.name)):
        o.modifiers.clear(); o.location = (0, 0, 0); o.name = f'{i:02d}-{o.name}'; c.objects.link(o)
    return c
def soften(c, tint=None, gray=0.0, far=None, stands=False):
    for m in {m for o in c.objects for m in o.data.materials if m}:
        if m.get('done'): continue
        m['done'] = 1; t = T(m.node_tree, '')
        for b in [n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED']:
            i = b.inputs['Base Color']
            if tint and i.links: s = i.links[0].from_socket; bw = t.n('RGBToBW'); t.l(s, bw.inputs[0]); t.l(t.mix(1.0, t.mix(gray, s, bw.outputs[0]), tint, 'MULTIPLY'), i)
            if far:      # no two trees of the same green
                s = i.links[0].from_socket; r = t.n('ObjectInfo').outputs['Random']; t.l(t.mix(1.0, s, t.mix(r, (0.55, 0.62, 0.55), (1.45, 1.35, 0.95)), 'MULTIPLY'), i)
                if stands:      # the wood is made of stands of other kinds and ages: dark spruce here, light larch and beech there
                    ln = t.n('VectorMath', operation='LENGTH'); lo = t.n('ObjectInfo').outputs['Location']; t.l(lo, ln.inputs[0]); n = t.noise(lo, 1 / 70, 3, 0.55); s = i.links[0].from_socket; t.l(t.mix(1.0, s, t.mix(t.math('MULTIPLY', t.ramp(n, 0.42, 0.58), t.ramp(ln.outputs['Value'], 130, 380, 0.30, 0.92)), (1.0, 1.1, 1.0), (4.6, 4.2, 2.3)), 'MULTIPLY'), i)
            b.inputs['Specular IOR Level'].default_value = 0.25
            if far: haze(t, b, far)
def blades(A, c, model, gain, dry):
    """leaves of grass: the light passes through them; dry patches here and there"""
    d = f'{A}/{model}/textures/{model}_'; m, nt, b = new_mat('blades_' + model); t = T(nt, A); out = nt.nodes['Material Output']
    def im(n, data): x = t.n('TexImage'); f = d + n + '_1k.png'; f = f if os.path.exists(f) else d + n + '_1k.jpg'; x.image = bpy.data.images.load(f, check_existing=True); x.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return x.outputs[0]
    P = t.n('NewGeometry').outputs['Position']; n1, n2 = t.noise(P, 0.55, 2, 0.6), t.n('ObjectInfo').outputs['Random']
    col = t.mix(1.0, im('diff', False), t.mix(n2, tuple(g * 0.72 for g in gain), tuple(g * 1.30 for g in gain)), 'MULTIPLY'); gb = t.n('RGBToBW'); t.l(col, gb.inputs[0]); col = t.mix(t.ramp(n1, 0.42, 0.68, 0.0, dry), col, t.mix(1.0, gb.outputs[0], (1.75, 1.32, 0.52), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.55; b.inputs['Specular IOR Level'].default_value = 0.22; tr = t.n('BsdfTranslucent'); t.l(t.mix(1.0, col, (1.25, 1.35, 0.60), 'MULTIPLY'), tr.inputs[0]); mx = t.n('MixShader'); mx.inputs[0].default_value = 0.38; t.l(b.outputs[0], mx.inputs[1]); t.l(tr.outputs[0], mx.inputs[2])
    tp = t.n('BsdfTransparent'); m2 = t.n('MixShader'); t.l(im('alpha', True), m2.inputs[0]); t.l(tp.outputs[0], m2.inputs[1]); t.l(mx.outputs[0], m2.inputs[2]); t.l(m2.outputs[0], out.inputs[0])
    for o in c.objects:
        for i in range(len(o.data.materials)): o.data.materials[i] = m
def scatter(sc, name, coll, P, rot, scl, idx):
    me = bpy.data.meshes.new(name); me.from_pydata(P, [], []); me.attributes.new('rot', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', rot.astype('f4').ravel()); scl = np.asarray(scl); scl = scl if scl.ndim == 2 else np.repeat(scl[:, None], 3, 1); me.attributes.new('scl', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', scl.astype('f4').ravel()); me.attributes.new('idx', 'INT', 'POINT').data.foreach_set('value', idx.astype('i4'))
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); g = bpy.data.node_groups.new(name, 'GeometryNodeTree'); g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    n = lambda k, **p: (lambda x: ([setattr(x, a, v) for a, v in p.items()], x)[1])(g.nodes.new(k)); gi, go, ip, ci = n('NodeGroupInput'), n('NodeGroupOutput'), n('GeometryNodeInstanceOnPoints'), n('GeometryNodeCollectionInfo'); L = g.links.new
    ci.inputs[0].default_value = coll; ci.inputs[1].default_value = True; ci.inputs[2].default_value = True; ip.inputs['Pick Instance'].default_value = True
    def at(nm, ty): x = n('GeometryNodeInputNamedAttribute', data_type=ty); x.inputs[0].default_value = nm; return x.outputs[0]
    e = n('FunctionNodeEulerToRotation'); L(at('rot', 'FLOAT_VECTOR'), e.inputs[0]); L(gi.outputs[0], ip.inputs['Points']); L(ci.outputs[0], ip.inputs['Instance']); L(at('idx', 'INT'), ip.inputs['Instance Index']); L(e.outputs[0], ip.inputs['Rotation']); L(at('scl', 'FLOAT_VECTOR'), ip.inputs['Scale']); L(ip.outputs[0], go.inputs[0]); o.modifiers.new('g', 'NODES').node_group = g; return o
def lie(G, x, y, r, tilt=1.0):
    gx, gy = sample(G, x, y, 'gx', 'gy'); a = r.uniform(0, 2 * math.pi, len(x)); return np.stack([np.arctan(gy) * tilt, -np.arctan(gx) * tilt, a], 1)
def beeches(sc, A):
    """round trees for the woods seen from far: crowns made of many tufts"""
    r = np.random.default_rng(4); c = bpy.data.collections.new('beeches'); m, nt, b = new_mat('leaves'); t = T(nt, A); ob = t.n('ObjectInfo'); P = t.n('TexCoord').outputs['Object']; n1, n2 = t.noise(P, 7, 5, 0.7), t.noise(ob.outputs['Location'], 1 / 85, 3, 0.55)
    col = t.mix(t.ramp(ob.outputs['Random'], 0, 1), (0.014, 0.028, 0.006), (0.026, 0.044, 0.009)); col = t.mix(t.ramp(n2, 0.50, 0.62, 0, 0.75), col, (0.016, 0.034, 0.014)); x = mulv(t, col, t.ramp(n1, 0.25, 0.75, 0.35, 1.6)); x.inputs[0].default_value = 1.0; t.l(x.outputs[2], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.8; b.inputs['Specular IOR Level'].default_value = 0.1; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.12; t.l(n1, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY)
    bark, nk, bk = new_mat('bark'); bk.inputs['Base Color'].default_value = (0.11, 0.10, 0.085, 1); haze(T(nk, A), bk, AIRY)
    import bmesh; bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0); bm.verts.ensure_lookup_table(); Sv = np.array([v.co[:] for v in bm.verts]); Sf = np.array([[v.index for v in f.verts] for f in bm.faces]); bm.free()
    lf, nl, bl = new_mat('leaf'); q = T(nl, A); oi = q.n('ObjectInfo'); n2 = q.noise(oi.outputs['Location'], 1 / 85, 3, 0.55); hu = q.n('NewGeometry').outputs['Random Per Island']; cl = q.mix(q.ramp(oi.outputs['Random'], 0, 1), (0.040, 0.078, 0.013), (0.085, 0.125, 0.022)); cl = q.mix(q.ramp(n2, 0.50, 0.62, 0, 0.6), cl, (0.024, 0.052, 0.016)); x = mulv(q, cl, q.ramp(hu, 0, 1, 0.55, 1.5)); x.inputs[0].default_value = 1.0; q.l(x.outputs[2], bl.inputs['Base Color']); bl.inputs['Roughness'].default_value = 0.6; bl.inputs['Specular IOR Level'].default_value = 0.2; haze(q, bl, AIRY)
    tr = q.n('BsdfTranslucent'); q.l(q.mix(1.0, x.outputs[2], (1.5, 1.7, 0.7), 'MULTIPLY'), tr.inputs[0]); ms = q.n('MixShader'); ms.inputs[0].default_value = 0.35; q.l(bl.outputs[0], ms.inputs[1]); q.l(tr.outputs[0], ms.inputs[2]); q.l(ms.outputs[0], nl.nodes['Material Output'].inputs[0])
    for i in range(5):      # (one unit high)
        V, F, M, n = [], [], [], 0; k = 26; slim = (1.0, 0.85, 1.1, 0.7, 0.95)[i]; a = np.linspace(0, 6.283, 7)[:-1]; v = np.concatenate([np.stack([np.cos(a) * w, np.sin(a) * w, np.full(6, z)], 1) for z, w in ((-0.05, .026), (0.45, .013))]); V.append(v); F.append(np.array([(p, (p + 1) % 6, (p + 1) % 6 + 6, p + 6) for p in range(6)])); M += [2] * 6; n = 12
        for j in range(k):
            a = r.uniform(0, 6.28); h = r.uniform(0.20, 0.90); q0 = math.sin(math.pi * min(1, (h - 0.06) / 0.98) ** 0.8) * 0.36 * slim * r.uniform(0.45, 1.0); rad = r.uniform(0.10, 0.17) * (1.15 - 0.45 * h); o = np.array([q0 * math.cos(a), q0 * math.sin(a), h])
            sp = Sv * rad * 0.70 * np.array([1.1, 1.1, 0.8]) + o; tri = np.concatenate([Sf, Sf[:, 2:]], 1); V.append(sp); F.append(tri); M += [0] * len(tri); n0 = n; F[-1] = tri + n0; n += len(sp)
            m1 = 95; d = r.normal(size=(m1, 3)); d /= np.linalg.norm(d, axis=1)[:, None]; p = o + d * rad * r.uniform(0.75, 1.15, m1)[:, None] * np.array([1.15, 1.15, 0.85]); nn = d + r.normal(0, 0.55, (m1, 3)); nn /= np.linalg.norm(nn, axis=1)[:, None]; e1 = np.cross(nn, r.normal(size=(m1, 3))); e1 /= np.linalg.norm(e1, axis=1)[:, None]; e2 = np.cross(nn, e1); z = r.uniform(0.014, 0.027, m1)[:, None]
            V.append(np.stack([p - e1 * z, p - e2 * z * 0.6, p + e1 * z, p + e2 * z * 0.6], 1).reshape(-1, 3)); F.append(np.arange(m1 * 4).reshape(m1, 4) + n); M += [1] * m1; n += m1 * 4
        fl = [f if len(f) == 4 and f[2] != f[3] else f[:3] for q1 in F for f in q1.tolist()]; me = bpy.data.meshes.new(f'{i}-beech'); me.from_pydata(np.concatenate(V), [], fl); [me.materials.append(z) for z in (m, lf, bark)]; me.polygons.foreach_set('material_index', np.array(M, 'i4')); me.polygons.foreach_set('use_smooth', np.array(M) == 0); o = bpy.data.objects.new(f'{i}-beech', me); c.objects.link(o)
    return c
def barns(sc, A, M, F):
    """small stone barns with roofs of slate on the pastures, a hamlet in the bottom of the valley"""
    r = np.random.default_rng(9); W, WF, Rf, RF, n, k = [], [], [], [], 0, 0
    P = [(74, -62, .3), (96, 150, 1.2), (158, 30, .8), (214, -118, 2.0), (-72, 236, .5), (262, 92, .2), (190, 246, 1.4), (330, -40, .9), (300, -230, .1), (128, -215, .6)] + [(700 + 260 * math.sin((y0 := r.normal(-260, 110)) / 1500 + 0.4) - 0.1 * y0 + r.normal(0, 55), y0, r.normal(0.3, 0.3)) for _ in range(46)]
    for x, y, a in P:
        G = M if abs(x) < 590 and -550 < y < 630 else F; z = float(sample(G, np.array([x]), np.array([y]), 'Z')[0][0]); L, w, h = r.uniform(4, 7), r.uniform(2.8, 3.8), r.uniform(2.8, 4.6); e = h + w * 0.95; c, s = math.cos(a), math.sin(a); R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1.0]])
        v = np.array([(-L, -w, -4), (L, -w, -4), (L, w, -4), (-L, w, -4), (-L, -w, h), (L, -w, h), (L, w, h), (-L, w, h), (-L, 0, e), (L, 0, e)]) @ R.T + [x, y, z]; W.append(v); WF += [[n + q for q in f] for f in ((0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 9, 5), (3, 0, 4, 8, 7))]; n += 10
        o = 0.45; v = np.array([(-L - o, -w - o, h - o * .95), (L + o, -w - o, h - o * .95), (L + o, 0, e + .12), (-L - o, 0, e + .12), (-L - o, w + o, h - o * .95), (L + o, w + o, h - o * .95)]) @ R.T + [x, y, z]; Rf.append(np.concatenate([v, v - [0, 0, .22]])); RF += [[k + q for q in f] for f in ((0, 1, 2, 3), (3, 2, 5, 4), (7, 6, 9, 8), (8, 9, 10, 11), (0, 6, 7, 1), (5, 11, 10, 4), (1, 7, 8, 2), (2, 8, 11, 5), (0, 3, 9, 6), (3, 4, 10, 9))]; k += 12
    for nm, V, Fc, c0, c1, sc0 in (('walls', W, WF, (0.20, 0.18, 0.15), (0.40, 0.37, 0.31), 1.6), ('slates', Rf, RF, (0.045, 0.050, 0.060), (0.10, 0.105, 0.115), 2.2)):
        me = bpy.data.meshes.new(nm); me.from_pydata(np.concatenate(V), [], Fc); o = bpy.data.objects.new(nm, me); sc.collection.objects.link(o); m, nt, b = new_mat(nm); t = T(nt, A); q = t.noise(t.n('NewGeometry').outputs['Position'], sc0, 5, 0.7); t.l(t.mix(t.ramp(q, 0.35, 0.65), c0, c1), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.85 if nm == 'walls' else 0.55; haze(t, b, AIRY); me.materials.append(m)
def fence(sc, A):
    """posts of chestnut and two wires, on the side of the valley"""
    r = np.random.default_rng(8); V, F, n = [], [], 0; a = np.linspace(0, 2 * math.pi, 9)[:-1]; ring = np.stack([np.cos(a), np.sin(a)], 1); tops = []
    for s in np.arange(-46, 160, 3.2):
        d = HALF + 1.75 if s > -44 else HALF + 1.75; d = d if not (-48 < s < 2) else -HALF - 1.9; p = place(np.array([s + r.normal(0, 0.12)]), d + r.normal(0, 0.05))[0]; p[2] = float(ground(p[:1], p[1:2])[0][0]); H = r.uniform(1.02, 1.18); tl = r.normal(0, 0.035, 2); q = np.concatenate([np.concatenate([ring * w * r.uniform(0.92, 1.08, (8, 1)) + tl * z, np.full((8, 1), z)], 1) for z, w in ((-0.4, .05), (0, .05), (H * .6, .047), (H, .043), (H + .012, .0))]); i = np.arange(8); V.append(q + p); F.append(np.concatenate([np.stack([i + 8 * k, (i + 1) % 8 + 8 * k, (i + 1) % 8 + 8 * k + 8, i + 8 * k + 8], 1) for k in range(4)]) + n); n += len(q); tops.append((s, p + [tl[0] * H, tl[1] * H, 0], H))
    o = mesh(sc, 'posts', np.concatenate(V), np.concatenate(F)); m, nt, b = new_mat('post'); t = T(nt, A); mp = t.n('Mapping'); t.l(t.n('TexCoord').outputs['Object'], mp.inputs[0]); mp.inputs['Scale'].default_value = (60, 60, 3); q = t.noise(mp.outputs[0], 1.0, 5, 0.6); t.l(t.mix(t.ramp(q, 0.35, 0.7), (0.085, 0.072, 0.058), (0.30, 0.275, 0.235)), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.85; o.data.materials.append(m)
    cu = bpy.data.curves.new('wires', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0016; cu.bevel_resolution = 1
    for (s0, p, h0), (s1, q, h1) in zip(tops, tops[1:]):
        if np.linalg.norm(p - q) > 4.6: continue
        for k in (0.93, 0.55): sp = cu.splines.new('POLY'); sp.points.add(4); [sp.points[i].__setattr__('co', (*(p * (1 - u) + q * u + [0, 0, k * (h0 * (1 - u) + h1 * u) - 0.05 * 4 * u * (1 - u)]), 1)) for i, u in enumerate(np.linspace(0, 1, 5))]
    o = bpy.data.objects.new('wires', cu); sc.collection.objects.link(o); m, nt, b = new_mat('wire'); b.inputs['Base Color'].default_value = (0.35, 0.35, 0.34, 1); b.inputs['Metallic'].default_value = 1.0; b.inputs['Roughness'].default_value = 0.5; cu.materials.append(m); say('fence', len(tops))
def plants(sc, A, G, M, F):
    r = np.random.default_rng(11); lt = 0.35 if E('LIGHT') else 1.0
    def points(n, G, cond):
        x, y = r.uniform(G['xs'][0], G['xs'][-1], n), r.uniform(G['ys'][0], G['ys'][-1], n); z, s, d, sl, b = sample(G, x, y, 'Z', 's', 'd', 'slope', 'big'); ad = np.abs(d); k = cond(x, y, ad, sl, b) > r.random(n); return x[k], y[k], z[k], ad[k]
    def put(name, c, G, p, sink, lo, hi, tilt=1.0, small=(0.2, 1.6, 0.45)): x, y, z, ad = p; n = len(x); scatter(sc, name, c, np.stack([x, y, z - sink], 1), lie(G, x, y, r, tilt), r.uniform(lo, hi, n) * (small[2] + (1 - small[2]) * ss(HALF + small[0], HALF + small[1], ad)), r.integers(0, len(c.objects), n)); return n
    area = lambda g: (g['xs'][-1] - g['xs'][0]) * (g['ys'][-1] - g['ys'][0]); tuft = lambda x, y: 0.45 + 0.55 * ss(-0.35, 0.35, fbm(x, y, 2.4, 3, 0.5, 3)); out = lambda x, y: ~inside(x, y, 0.0, 1)
    g1, g2, w1, dn, bm = bring(A, 'grass_medium_01', r'geonodes_(large|mid|small|tall)_._LOD1$'), bring(A, 'grass_medium_02', r'grass_medium_02_[a-e]$'), bring(A, 'weed_plant_02', r'LOD1$'), bring(A, 'dandelion_01', r'_[a-e]_LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|seedling|small)_.$')
    blades(A, g1, 'grass_medium_01', (2.3, 2.9, 1.7), 0.45); blades(A, g2, 'grass_medium_02', (0.40, 0.47, 0.22), 0.55); blades(A, bm, 'grass_bermuda_01', (1.0, 1.1, 0.65), 0.6)
    edge = lambda x, y, ad: tuft(x, y) * ss(HALF + 0.12, HALF + 0.7, ad + 0.25 * fbm(x, y, 0.9, 2, 0.5, 6)); a0, a1 = area(G[0]), area(G[1])
    n = put('grass1', g1, G[0], points(int(a0 * 85 * lt), G[0], lambda x, y, ad, sl, b: edge(x, y, ad)), 0.02, 0.45, 0.95); n += put('grass2', g2, G[0], points(int(a0 * 34 * lt), G[0], lambda x, y, ad, sl, b: edge(x, y, ad)), 0.02, 0.40, 0.95, 0.6)
    n += put('grass3', bm, G[0], points(int(a0 * 24 * lt), G[0], lambda x, y, ad, sl, b: ss(HALF + 0.02, HALF + 0.35, ad) * (ad < HALF + 2.0) * ss(-0.1, 0.4, fbm(x, y, 1.3, 3, 0.5, 5))), 0.005, 0.6, 1.4)
    n += put('weeds', w1, G[0], points(int(a0 * 2.6 * lt), G[0], lambda x, y, ad, sl, b: ss(HALF + 0.3, HALF + 0.8, ad) * ss(0.0, 0.3, fbm(x, y, 3.0, 3, 0.5, 4))), 0.0, 0.6, 1.3); n += put('flowers', dn, G[0], points(int(a0 * 2.4 * lt), G[0], lambda x, y, ad, sl, b: ss(HALF + 0.35, HALF + 0.9, ad) * ss(0.0, 0.3, fbm(x, y, 4.0, 3, 0.5, 7))), 0.0, 0.8, 1.4)
    n += put('grass4', g1, G[1], points(int(a1 * 17 * lt), G[1], lambda x, y, ad, sl, b: edge(x, y, ad) * out(x, y)), 0.03, 0.7, 1.5); n += put('grass5', g1, M, points(int(1200 ** 2 * 1.1 * lt), M, lambda x, y, ad, sl, b: ss(HALF + 0.4, HALF + 1.4, ad) * ~inside(x, y, 0.5) * (np.hypot(x - 10, y - 50) < 190) * tuft(x, y)), 0.03, 1.4, 2.6); say('grass', n)
    # bracken in patches, a few dark bushes
    fe, sh = bring(A, 'fern_02', r'.'), bring(A, 'shrub_04', r'LOD1$|shrub_04_.$|shrub_04$'); say('ferns', [o.name for o in fe.objects], 'bushes', [o.name for o in sh.objects]); soften(fe, (1.05, 1.15, 0.75), 0.15); soften(sh, (0.9, 1.0, 0.7), 0.1); ci = place(np.array([-23.0]), 9.5)[0]; pat = lambda x, y, s0, o: ss(0.02, 0.22, fbm(x, y, s0, 4, 0.55, o)) * ss(12, 20, np.hypot(x - ci[0], y - ci[1] - 5))
    n = put('bracken0', fe, G[0], points(int(a0 * 3.0 * lt), G[0], lambda x, y, ad, sl, b: ss(HALF + 1.6, HALF + 2.6, ad) * pat(x, y, 14, 2)), 0.02, 0.8, 1.6, 0.5); n += put('bracken1', fe, G[1], points(int(a1 * 1.6 * lt), G[1], lambda x, y, ad, sl, b: ss(HALF + 1.8, HALF + 3, ad) * pat(x, y, 14, 2) * out(x, y)), 0.02, 0.9, 1.9, 0.5); n += put('bushes', sh, G[1], points(int(a1 * 0.035), G[1], lambda x, y, ad, sl, b: ss(HALF + 4, HALF + 6, ad) * pat(x, y, 24, 6)), 0.05, 0.7, 1.6, 0.2); say('bracken', n)
    # limestone in the grass, small stones on the verge
    st, bo, nb = bring(A, 'namaqualand_rocks_01', r'LOD3$'), bring(A, 'boulder_01', r'LOD1$'), bring(A, 'namaqualand_boulder_04', r'LOD1$'); [soften(q, (1.05, 1.04, 1.0), 0.9) for q in (st, bo, nb)]; c = bpy.data.collections.new('blocks'); [c.objects.link(o) for q in (bo, nb) for o in q.objects]
    x, y, z, ad = points(int(a0 * 9 * lt), G[0], lambda x, y, ad, sl, b: ss(HALF - 0.02, HALF + 0.2, ad) * (0.35 * (ad < HALF + 1.1) + 0.03)); n = len(x); sz = np.minimum(0.09 * r.pareto(2.3, n) + 0.07, 0.8); scatter(sc, 'stones', st, np.stack([x, y, z - 0.01], 1), r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, len(st.objects), n))
    for i, (g, dn_) in enumerate(((G[1], 0.022), (M, 0.0035))): x, y, z, ad = points(int(area(g) * dn_), g, lambda x, y, ad, sl, b: ss(HALF + 2.6, HALF + 5, ad) * (0.15 + 0.85 * pat(x, y, 30, 3)) * (1 if i == 0 else ~inside(x, y, 0))); n = len(x); sz = np.minimum(0.22 * r.pareto(1.7, n) + 0.2, 1.5 if i == 0 else 3.5); scatter(sc, f'blocks{i}', c, np.stack([x, y, z - 0.42 * sz], 1), np.stack([r.normal(0, 0.2, n), r.normal(0, 0.2, n), r.uniform(0, 6.28, n)], 1), sz, r.integers(0, len(c.objects), n))
    # woods
    be = beeches(sc, A)
    for i, (g, n0, lo, hi) in enumerate(((M, 60000, 7, 14), (F, 900000 if not E('LIGHT') else 250000, 11, 19))):
        x, y = r.uniform(g['xs'][0], g['xs'][-1], n0), r.uniform(g['ys'][0], g['ys'][-1], n0); z, w, sl = sample(g, x, y, 'Z', 'wood', 'slope'); lone = 0.012 * (np.hypot(x - 10, y - 50) > 150) if i == 0 else 0.004 * (z < 250); k = (w ** 1.5 + lone > r.random(n0)); d = np.hypot(x, y - 40)
        k &= ~((np.abs(x) < 595) & (y > -555) & (y < 635)) & (d < 4200) if i else k & (np.abs(sample(M, x, y, 'd')[0]) > 11); x, y, z = x[k], y[k], z[k]; n = len(x); h = r.uniform(lo, hi, n); scatter(sc, f'wood{i}', be, np.stack([x, y, z - 0.06 * h], 1), np.stack([r.normal(0, 0.05, n), r.normal(0, 0.05, n), r.uniform(0, 6.28, n)], 1), np.stack([h * r.uniform(0.85, 1.25, n)] * 2 + [h], 1), r.integers(0, 5, n)); say('trees', n)
# ------------------------------------------------------------------ camera
def hand(t, a=1.0, o=0): return a * np.array([math.sin(t * 2.1 + o) * 0.5 + math.sin(t * 4.7 + 2 * o + 1) * 0.22 + math.sin(t * 9.1 + o) * 0.06, math.sin(t * 1.7 + 3 + o) * 0.5 + math.sin(t * 5.3 + o) * 0.22 + math.sin(t * 8.3 + 5) * 0.06])
GL = np.linspace(0, 1, 401)
ez = lambda a, b, t: a + (b - a) * (t * t * (3 - 2 * t) * 0.65 + t * 0.35)
def glide(u, r=0.22): m = (GL[1:] + GL[:-1]) / 2; g = np.interp(m, [0, r, 1 - r, 1], [0.12, 1, 1, 0.12]); return float(np.interp(u, GL, np.concatenate([[0], np.cumsum(g)]) / g.sum()))      # slow start, even pace, slow end
def camera(f, k=0.0):
    """picture f (+k) -> where the camera is, where it looks, its lens, what is sharp, its aperture, the shift that keeps it level"""
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; up = np.array([0, 0, 1.0]); hw = hand(t); W = np.linspace(-0.4, 0.4, 9)
    A, B = (np.mean(ride(t + W, w, i)['pos'], 0) for w in 'AR'); sb = float(ride(np.array([t]), 'R', i)['s'][0]); h, g = (float(q[0]) for q in road(np.array([sb]), 'h', 'g')); fw, rt = np.array([math.cos(h), math.sin(h), g]), np.array([math.sin(h), -math.cos(h), 0]); st = lambda a, b: float(smooth(a, b, u))
    at = lambda p, b, dist, z, o=0.0: p + fw * o + dist * (fw * math.cos(math.radians(b)) + rt * math.sin(math.radians(b))) + up * z      # b: degrees to the right of where they go
    e = glide(u); m = lambda a, b, e=e: a + (b - a) * e; mx = lambda p, q, e: p * (1 - e) + q * e
    if i == 0:      # close to the tired face, then round to the side: the valley appears behind
        q = glide(u, 0.4); c = at(B, m(-14, -66, q), m(3.0, 4.5, q), m(1.30, 1.45, q)); a = B + fw * m(0.12, -0.25, q) + up * m(1.24, 0.98, q); lens = m(48, 30, q); focus = B + up * 1.2 + fw * 0.2; fst = 3.5; w = 0.012
    elif i == 1:    # over the tired one, down to the bend below: somebody comes
        q = st(0.12, 0.70); c = at(B, m(-20, -30), m(5.2, 6.4), m(2.9, 8.8)); a = mx(B + up * 0.95 + rt * 0.5, A + up * 0.8, q); lens = m(36, 130, q) * (1 + 0.85 * st(0.45, 1.25) / 0.9); focus = mx(B + up * 1.2, A + up * 1.0, st(0.22, 0.55)); fst = 4.0; w = 0.012
    elif i == 2:    # in front of the two, close: the hand on the shoulder
        c = B + fw * (m(3.3, 2.75) - 0.30 * st(0.72, 1.0)) + rt * m(-1.55, -2.1) + up * m(1.28, 1.42); q = st(0.0, 0.5); a = B + fw * m(0.10, 0.30) - rt * m(0.35, 0.62) + up * m(1.12, 1.10); lens = m(40, 43); focus = mx(B, A, 0.35 * q) + up * 1.2 + fw * 0.15; fst = 4.5; w = 0.010
    else:           # at the shoulder of the one who stays; the head goes down; the camera rises, the other one rides on to the next bend
        q = glide(u, 0.42); c = B + fw * m(-2.3, -8.6, q) + rt * m(0.95, 2.0, q) + up * m(1.45, 4.6, q ** 1.35); a = mx(B + up * 1.15 + fw * 2.5, B * 0.5 + A * 0.5 + up * 0.9 - rt * 0.8, st(0.10, 0.85)); lens = m(33, 29, q); focus = mx(B + up * 1.2, A + up * 1.0, st(0.40, 0.75)); fst = 5.6; w = 0.010
    sd = np.cross(a - c, up); sd /= np.linalg.norm(sd); D = np.linalg.norm(a - c); c = c + sd * hw[0] * w + up * hw[1] * w; a = a + (sd * hw[1] * 0.9 + up * hw[0]) * 0.006 * min(D, 8)
    M = np.eye(4); fd = a - c; fd /= np.linalg.norm(fd); shift = 0.0
    if i in (0, 2): lv = 1.0 if i else 1 - st(0.05, 0.5); tl = fd[2] / math.hypot(fd[0], fd[1]); fd[2] *= 1 - lv; shift = tl * lv * lens / 36 * math.hypot(fd[0], fd[1]) / np.linalg.norm(fd); fd /= np.linalg.norm(fd)      # (level: uprights stay upright)
    x = np.cross(fd, up); x /= np.linalg.norm(x); y = np.cross(x, fd); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, -fd, c
    return M, lens, float((focus - c) @ fd), fst, shift
def bike_matrix(r, j):
    """the bike on the road: turned to where it goes, on the slope, leaning about the line under its tyres"""
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw      # (positive: to the left; the sway is counted to the right, as in the app)
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.012 * (1 - min(1, abs(r['off'][j]) / HALF)); return M
def build(D, A):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; global SUN; SUN = sky(sc, A); make_road(sc, A); G, M, F = make_ground(sc, A); fence(sc, A); barns(sc, A, M, F)
    if not E('BARE'): plants(sc, A, G, M, F)
    Z = np.eye(4); Z[1, 3] = -0.09; RR = []
    for who, d, maps in (('A', 'data', 'rider'), ('R', 'data2', 'rider2')):
        R = Rider(f'{D}/{d}', f'{K}/{maps}', 1, dark=who == 'R'); r = ride(path.instants(), who); R.key(R.root, np.array([bike_matrix(r, j) for j in range(len(r['h']))]) @ Z); RR.append(R)
    say('riders')
    cd = bpy.data.cameras.new('camera'); co = bpy.data.objects.new('camera', cd); sc.collection.objects.link(co); sc.camera = co; C = [camera(f, k * path.shut(f)) for f in range(path.N) for k in (-1, 0, 1)]; RR[0].key(co, np.array([c[0] for c in C])); cd.dof.use_dof = True; cd.clip_end = 20000; cd.clip_start = 0.02
    return sc, RR, co, C
def setup(sc, W, H, spp):
    r, c = sc.render, sc.cycles; r.engine = 'CYCLES'; c.device = 'CPU'; r.resolution_x, r.resolution_y = W, H; r.fps = FPS; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = float(E('NOISE', '0.02')); c.adaptive_min_samples = int(E('MINS', '10')); B = int(E('BOUNCE', '3')); c.max_bounces = B + 1; c.diffuse_bounces = B; c.glossy_bounces = 2; c.transmission_bounces = B; c.transparent_max_bounces = int(E('TRANSP', '10')); c.use_light_tree = False; c.use_fast_gi = E('GI', '1') == '1'; c.fast_gi_method = 'REPLACE'; c.ao_bounces_render = 2; sc.world.light_settings.distance = 6;  c.sample_clamp_indirect = 6; c.sample_clamp_direct = 0; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = 0.5
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'; r.use_motion_blur = True; r.motion_blur_shutter = path.SHUT * 2; r.motion_blur_position = 'CENTER'; r.use_persistent_data = True; c.debug_use_spatial_splits = False
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = E('LOOK', 'AgX - Medium High Contrast'); sc.view_settings.exposure = float(E('EXPO', '0.6')); r.image_settings.file_format = 'PNG'; r.image_settings.color_depth = '8'
    n = int(E('THREADS', '0')); r.threads_mode = 'FIXED' if n else 'AUTO'; r.threads = n or r.threads
    if E('CROP'): r.use_border = r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = map(float, E('CROP').split(','))
if __name__ == '__main__':
    D, A, O, fr = sys.argv[1:5]; W, H, spp = map(int, (sys.argv[5:8] + ['960', '540', '32'])[:3]) if len(sys.argv) > 7 else (960, 540, 32)
    F = [int(x) for x in fr.split(',')] if '-' not in fr else list(range(int(fr.split('-')[0]), int(fr.split('-')[1]) + 1)); os.makedirs(O, exist_ok=True); sc, RR, co, C = build(D, A); setup(sc, W, H, spp)
    for m in bpy.data.materials: m.cycles.emission_sampling = 'NONE'      # (the haze is a faint light of every surface: nothing to aim at)
    say('ready')
    for f in F:
        t = time.time(); [R.pose(f) for R in RR]; _, co.data.lens, co.data.dof.focus_distance, co.data.dof.aperture_fstop, co.data.shift_y = C[3 * f + 1]; sc.cycles.seed = f; sc.render.motion_blur_shutter = 2 * path.shut(f); sc.frame_set(f); sc.render.filepath = f'{O}/{f:04d}.png'; bpy.ops.render.render(write_still=True); say('picture', f, round(time.time() - t, 1), 's')
