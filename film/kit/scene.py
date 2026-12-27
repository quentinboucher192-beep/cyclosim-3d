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
SUN_AT = 142.0      # where the sun stands (90: the way they go; more: to the left)
GAIN = float(E('GAIN', '1.0'))
def sky(sc, A):
    a = np.array(read_hdr(f'{A}/sky_{E("SKY", "2k")}.hdr')); h, w = a.shape[:2]; k = max(1, w // 1024); L = a[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3)).max(2); j, i = np.unravel_index(L.argmax(), L.shape); sa = -((i + 0.5) / (w // k) - 0.5) * 360
    a = np.roll(a, round((sa - SUN_AT) / 360 * w), 1) * GAIN; el = (np.arange(h) + 0.5) / h * math.pi - math.pi / 2; az = -((np.arange(w) + 0.5) / w - 0.5) * 2 * math.pi; se, sa = (j + 0.5) / (h // k) * math.pi - math.pi / 2, math.radians(SUN_AT)
    D = np.stack([np.cos(el)[:, None] * np.cos(az)[None], np.cos(el)[:, None] * np.sin(az)[None], np.repeat(np.sin(el)[:, None], w, 1)], -1); sd = np.array([math.cos(se) * math.cos(sa), math.cos(se) * math.sin(sa), math.sin(se)])
    ang = np.degrees(np.arccos(np.clip(D @ sd, -1, 1))); ring = np.median(a[(ang > 6) & (ang < 8)], 0); m = ang < 6; dO = (np.cos(el) * (math.pi / h) * (2 * math.pi / w))[:, None]
    sun = ((np.maximum(a - ring, 0) * m[..., None]) * dO[..., None]).sum((0, 1)); keep = np.where(m[..., None], np.minimum(a, ring), a); keep = np.minimum(keep, np.maximum(ring * 6, 1e-3)); sun = sun.mean() * np.array([1.13, 1.0, 0.82]); up = (keep * np.maximum(D[..., 2:], 0) * dO[..., None]).sum((0, 1))
    say('sun', np.degrees([se, sa]).round(1), 'on flat ground: sun', (sun * sd[2]).round(2), 'sky', up.round(2))
    j = h // 2; keep[:j] = (up + sun * sd[2]) * np.array([0.22, 0.175, 0.085]) / math.pi      # (what lies below lights like grass)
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
    s = np.concatenate([np.arange(-1400, -520, 0.5), np.arange(-520, -432, 0.15), np.arange(-432, -355, 0.06), np.arange(-355, -312, 0.15), np.arange(-312, -238, 0.06), np.arange(-238, -145, 0.2), np.arange(-145, 60, 0.06), np.arange(60, 240, 0.15)]); d = np.concatenate([np.linspace(-HALF - 0.12, -HALF + 0.1, 6), np.linspace(-HALF + 0.2, HALF - 0.2, 40), np.linspace(HALF - 0.1, HALF + 0.12, 6)]); S, D = np.meshgrid(s, d, indexing='ij'); S, D = S.ravel(), D.ravel()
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
    # the middle line of the open road, dashed; the line of the finish: one broad white band
    ds = t.math('MULTIPLY', t.math('MULTIPLY', t.ramp(ao, 0.060, 0.052), t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', t.math('MODULO', t.math('ADD', al, 2600.0), 13.0), 1.5)), 1.52, 1.48)), t.ramp(al, -30.0, -30.2)); fi = t.math('MULTIPLY', t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', al, 0.20)), 0.205, 0.195), t.ramp(ao, HALF - 0.05, HALF - 0.07)); wr = t.ramp(t.math('ADD', t.math('MULTIPLY', fine, 0.55), t.math('MULTIPLY', wear, 0.65)), 0.42, 0.52)
    pt = t.math('MULTIPLY', t.math('ADD', ds, fi, clamp=True), wr); col = t.mix(t.math('MULTIPLY', pt, 0.92), col, (0.72, 0.71, 0.68)); ln = t.math('ADD', ln, pt, clamp=True)
    # sand and dust come in from the side
    dirt = t.math('MULTIPLY', t.ramp(t.math('ADD', ao, t.math('MULTIPLY', t.attr('side'), 0.9)), HALF + 0.12, HALF + 0.62), t.math('MULTIPLY', t.ramp(fine, 0.35, 0.6), t.ramp(al, -8.0, -14.0))); gc = t.tex('gravel_floor_02_diff', t.scale(uv, 1 / 1.6)); col = t.mix(dirt, col, t.mix(1.0, gc, (0.74, 0.70, 0.64), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); rg = t.math('ADD', t.math('MULTIPLY', r1, 0.35), 0.55); rg = t.math('SUBTRACT', rg, t.math('MULTIPLY', tar, 0.28)); t.l(rg, b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.35
    H = t.math('SUBTRACT', h, t.math('MULTIPLY', cr, 1.2)); H = t.math('ADD', H, t.math('MULTIPLY', ln, 0.25)); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.007; t.l(H, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); o.data.materials.append(m); return o
# ------------------------------------------------------------------ ground
def mulv(t, c, v):
    x = t.n('Mix', data_type='RGBA', blend_type='MULTIPLY', clamp_factor=True); cb = t.n('CombineColor'); [t.l(v, cb.inputs[i]) for i in range(3)]; (t.l(c, x.inputs[6]) if not isinstance(c, tuple) else x.inputs[6].__setattr__("default_value", (*c, 1))); t.l(cb.outputs[0], x.inputs[7]); return x
AIRY = 15000.0
GOLD, STUB, GREEN, EARTH = (0.440, 0.330, 0.150), (0.440, 0.360, 0.205), (0.060, 0.105, 0.020), (0.260, 0.200, 0.130)
def ground_mat(A, kind):
    """kind 0: beside the road, 1: the fields around, 2: far"""
    m, nt, b = new_mat('ground%d' % kind); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; big, mid = t.attr('big'), t.attr('mid')
    if kind < 2:
        s1, sh = t.tex('dry_ground_01_diff', t.scale(P, 1 / 2.2)), t.tex('dry_ground_01_disp', t.scale(P, 1 / 2.2), True); so = t.mix(1.0, s1, (0.95, 0.78, 0.55), 'MULTIPLY'); g1 = t.tex('leafy_grass_diff', t.scale(P, 1 / 1.9)); gr = t.mix(1.0, g1, t.mix(t.ramp(mid, 0.35, 0.65), (0.75, 0.80, 0.40), (1.30, 1.18, 0.68)), 'MULTIPLY')
        row = t.n('TexWave', wave_type='BANDS', bands_direction='X'); t.l(P, row.inputs['Vector']); row.inputs['Scale'].default_value = 0.72; row.inputs['Distortion'].default_value = 0.5; row.inputs['Detail'].default_value = 1.0; n = t.noise(P, 5.0, 4, 0.7); fine = t.ramp(n, 0.3, 0.7, 0.65, 1.30)
        x = mulv(t, STUB, t.math('MULTIPLY', fine, t.ramp(row.outputs[1], 0.2, 0.8, 0.60, 1.15))); x.inputs[0].default_value = 1.0; col = t.mix(t.attr('verge'), so, gr); col = t.mix(t.attr('stub'), col, x.outputs[2])
        x = mulv(t, GREEN, fine); x.inputs[0].default_value = 1.0; col = t.mix(t.attr('green'), col, x.outputs[2])
        x = mulv(t, GOLD, t.math('MULTIPLY', t.ramp(t.noise(P, 2.6, 5, 0.8), 0.3, 0.72, 0.55, 1.35), t.ramp(big, 0.3, 0.7, 0.86, 1.10))); x.inputs[0].default_value = 1.0; col = t.mix(t.attr('gold'), col, x.outputs[2])
        gc = t.tex('gravel_floor_02_diff', t.scale(P, 1 / 1.7)); col = t.mix(t.attr('gravel'), col, t.mix(1.0, gc, (0.86, 0.80, 0.70), 'MULTIPLY')); hh = sh
    else:
        vo = t.n('TexVoronoi', feature='F1'); t.l(t.scale(P, 1 / 230.0, 0.12), vo.inputs['Vector']); vd = t.n('TexVoronoi', feature='DISTANCE_TO_EDGE'); t.l(t.scale(P, 1 / 230.0, 0.12), vd.inputs['Vector']); sp = t.n('SeparateColor'); t.l(vo.outputs['Color'], sp.inputs[0]); q = sp.outputs[0]
        col = t.mix(t.ramp(q, 0.42, 0.43), GOLD, STUB); col = t.mix(t.ramp(q, 0.62, 0.63), col, GREEN); col = t.mix(t.ramp(q, 0.86, 0.87), col, EARTH); x = mulv(t, col, t.ramp(sp.outputs[1], 0, 1, 0.75, 1.15)); x.inputs[0].default_value = 1.0; col = x.outputs[2]; col = t.mix(t.ramp(vd.outputs[0], 0.020, 0.010, 0, 0.8), col, (0.030, 0.050, 0.014)); z = t.n('SeparateXYZ'); t.l(P, z.inputs[0]); col = t.mix(t.ramp(t.math('ADD', z.outputs[2], t.math('MULTIPLY', mid, 60)), 45, 80, 0, 0.85), col, (0.040, 0.070, 0.020)); hh = t.noise(P, 0.5, 5, 0.7)
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.92; b.inputs['Specular IOR Level'].default_value = 0.10; bp = t.n('Bump'); bp.inputs['Distance'].default_value = (0.03, 0.10, 0.5)[kind]; t.l(hh, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY); return m
NEAR = [(-14, 14, -470, -220, 0.28), (-14, 14, -150, -12, 0.28), (-45, 45, -12, 216, 0.40)]
def inside(x, y, m=0.0, n=9): return np.any([(x > a + m) & (x < b - m) & (y > c + m) & (y < d - m) for a, b, c, d, _ in NEAR[:n]], 0)
def cover(g):
    k, e = fields(g['X'], g['Y']); st = g['xs'][1] - g['xs'][0]; f = ss(-0.2, max(0.6, st * 0.5), e); v = village(g['X'], g['Y']); g['v'] = v; g['w'] = (k == 0) * f * (1 - v); top = ss(17, 26, np.abs(g['X'])) if st < 1 else ss(20, 30, np.abs(g['X'])); g['top'] = g['w'] * top
    return dict(gravel=g['gravel'], big=g['big'], mid=g['mid'], verge=np.maximum((1 - f) * (1 - v), v), stub=(k == 1) * f * (1 - v), green=(k == 2) * f * (1 - v) + 0.6 * v, gold=g['top'])
def make_ground(sc, A):
    G = [grid(*q[:4], q[4] * (2 if E('LIGHT') else 1)) for q in NEAR]; m0 = ground_mat(A, 0)
    for i, g in enumerate(G): at = cover(g); o = mesh(sc, f'near{i}', np.stack([g['X'], g['Y'], g['Z']], 1), g['F'], **at); o.data.materials.append(m0)
    M = grid(-800, 800, -1000, 760, 4.0); at = cover(M); Z = M['Z'] + 0.66 * M['top']; Z[inside(M['X'], M['Y'], 4.5)] -= 3.0; Z[np.abs(M['d']) < HALF + 3.0] -= 0.5; o = mesh(sc, 'mid', np.stack([M['X'], M['Y'], Z], 1), M['F'], **at); o.data.materials.append(ground_mat(A, 1))
    st = 50; xs, ys = np.arange(-9000, 9001, st), np.arange(-7000, 11001, st); X, Y = np.meshgrid(xs, ys); X, Y = X.ravel(), Y.ravel(); Z = base(X, Y); Z[(np.abs(X) < 770) & (Y > -970) & (Y < 730)] -= 40; nx, ny = len(xs), len(ys); i = (np.arange(ny - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); o = mesh(sc, 'far', np.stack([X, Y, Z], 1), np.stack([i, i + 1, i + nx + 1, i + nx], 1), mid=0.5 + 0.36 * fbm(X, Y, 500, 5, 0.6, 1), big=0 * X); o.data.materials.append(ground_mat(A, 2)); say('all ground', len(M['X']), len(X)); return G, M
# ------------------------------------------------------------------ plants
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
def straw(A, name, col, tr=0.35):
    m, nt, b = new_mat(name); t = T(nt, A); r = t.n('NewGeometry').outputs['Random Per Island']; i = t.n('ObjectInfo').outputs['Random']; x = mulv(t, col, t.math('MULTIPLY', t.ramp(r, 0, 1, 0.70, 1.25), t.ramp(i, 0, 1, 0.82, 1.16))); x.inputs[0].default_value = 1.0; t.l(x.outputs[2], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.5; b.inputs['Specular IOR Level'].default_value = 0.3
    q = t.n('BsdfTranslucent'); t.l(t.mix(1.0, x.outputs[2], (1.3, 1.15, 0.75), 'MULTIPLY'), q.inputs[0]); s = t.n('MixShader'); s.inputs[0].default_value = tr; t.l(b.outputs[0], s.inputs[1]); t.l(q.outputs[0], s.inputs[2]); t.l(s.outputs[0], nt.nodes['Material Output'].inputs[0]); return m
def wheat_clumps(sc, A):
    """ripe wheat: stalks, dry leaves, bent ears with their beards. Two sizes: 0-4 for the edge of the field, 5-8 wide ones for further in"""
    r = np.random.default_rng(3); c = bpy.data.collections.new('wheat'); ms, me_ = straw(A, 'stalk', (0.52, 0.415, 0.205)), straw(A, 'ear', (0.56, 0.430, 0.215), 0.25)
    for i in range(9):
        V, F, M, n = [], [], [], 0; wide = i > 4; k = 34 if not wide else 46; rad = 0.17 if not wide else 0.36
        def strip(p, w, side, mat):
            nonlocal n
            q = np.concatenate([p - side * w[:, None], p + side * w[:, None]]); m = len(p); V.append(q); F.extend([(n + j, n + j + 1, n + m + j + 1, n + m + j) for j in range(m - 1)]); M.extend([mat] * (m - 1)); n += 2 * m
        for j in range(k):
            a, q = r.uniform(0, 6.28), rad * math.sqrt(r.uniform()); o0 = np.array([q * math.cos(a), q * math.sin(a), 0]); H = r.normal(0.80, 0.055); d = r.uniform(0, 6.28); D = np.array([math.cos(d), math.sin(d), 0]); ln = r.uniform(0.02, 0.12); u = np.linspace(0, 1, 4)[:, None]; st = o0 + D * ln * u ** 2 + np.array([0, 0, 1.0]) * H * u; sd = np.cross(D, [0, 0, 1.0]); strip(st, np.full(4, 0.0022 if not wide else 0.004), sd, 0)
            nod = r.uniform(0.5, 2.1); L = r.uniform(0.075, 0.105); th = np.linspace(0.15, nod, 5); e = st[-1] + np.cumsum(np.stack([D * math.sin(x) + np.array([0, 0, 1.0]) * math.cos(x) for x in th]), 0) * L / 5; e = np.concatenate([st[-1:], e]); w = np.array([0.003, 0.0075, 0.0085, 0.0080, 0.0060, 0.0015]) * (1.0 if not wide else 1.35); strip(e, w, sd, 1); up = np.cross(e[-1] - e[0], sd); up /= np.linalg.norm(up); strip(e, w * 0.9, up, 1)
            for b_ in range(5 if not wide else 2): p0 = e[1 + b_ % 4]; ax = e[-1] - e[-2]; ax = ax / np.linalg.norm(ax) + r.normal(0, 0.22, 3); strip(np.stack([p0, p0 + ax * r.uniform(0.06, 0.10)]), np.array([0.0012, 0.0004]) * (1 if not wide else 2), sd if b_ % 2 else up, 1)
            if r.random() < 0.6: z = r.uniform(0.2, 0.6); p0 = o0 + D * ln * z ** 2 + np.array([0, 0, H * z]); g = r.uniform(0, 6.28); G = np.array([math.cos(g), math.sin(g), 0]); L = r.uniform(0.10, 0.20); x = np.linspace(0, 1, 4)[:, None]; strip(p0 + G * L * x + np.array([0, 0, 1.0]) * (0.05 * x - 0.16 * x ** 2), np.array([0.004, 0.005, 0.004, 0.001]), np.cross(G, [0, 0, 1.0]), 0)
        me = bpy.data.meshes.new(f'{i}-wheat'); me.from_pydata(np.concatenate(V), [], F); me.materials.append(ms); me.materials.append(me_); me.polygons.foreach_set('material_index', np.array(M, 'i4')); ob = bpy.data.objects.new(f'{i}-wheat', me); c.objects.link(ob)
    return c
def poppies(sc, A):
    r = np.random.default_rng(5); c = bpy.data.collections.new('poppies'); red, grn = straw(A, 'petal', (0.62, 0.030, 0.012), 0.45), straw(A, 'stem', (0.10, 0.15, 0.04)); blk, _, bb = new_mat('heart'); bb.inputs['Base Color'].default_value = (0.02, 0.018, 0.02, 1)
    for i in range(5):
        V, F, M, n = [], [], [], 0
        for j in range(5):
            p = np.array([*r.normal(0, 0.10, 2), 0]); H = r.uniform(0.32, 0.62); q = p + [*r.normal(0, 0.05, 2), H]; V.append(np.array([p - [.002, 0, 0], p + [.002, 0, 0], q + [.0015, 0, 0], q - [.0015, 0, 0]])); F.append((n, n + 1, n + 2, n + 3)); M.append(1); n += 4; R = r.uniform(0.028, 0.040); t0 = r.uniform(0, 6.28); tl = r.normal(0, 0.35, 2)
            for a in range(4):
                b0 = t0 + a * 1.571; g = [np.zeros(3)] + [np.array([math.cos(b0 + x) * R * y, math.sin(b0 + x) * R * y, z * R]) for x, y, z in ((-0.75, .75, .45), (-0.45, 1.05, .62 + r.normal(0, .1)), (0, 1.1, .55), (0.45, 1.05, .62 + r.normal(0, .1)), (0.75, .75, .45))]; g = np.array(g); g[:, 2] += g[:, 0] * tl[0] + g[:, 1] * tl[1]; V.append(g + q); F.append(tuple(n + k for k in range(6))); M.append(0); n += 6
            g = np.array([[math.cos(x) * .007, math.sin(x) * .007, .010] for x in np.linspace(0, 6.28, 7)[:-1]]); V.append(g + q); F.append(tuple(n + k for k in range(6))); M.append(2); n += 6
        me = bpy.data.meshes.new(f'{i}-poppy'); me.from_pydata(np.concatenate(V), [], F); [me.materials.append(x) for x in (red, grn, blk)]; me.polygons.foreach_set('material_index', np.array(M, 'i4')); c.objects.link(bpy.data.objects.new(f'{i}-poppy', me))
    return c
def plants(sc, A, G, M):
    r = np.random.default_rng(11); lt = 0.35 if E('LIGHT') else 1.0; wc = wheat_clumps(sc, A); g1, g2 = bring(A, 'grass_medium_01', r'geonodes_(large|mid|small|tall)_._LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|seedling|small)_.$'); blades(A, g1, 'grass_medium_01', (2.3, 2.5, 1.6), 0.60); blades(A, g2, 'grass_bermuda_01', (1.2, 1.25, 0.75), 0.6); pc = poppies(sc, A)
    def pts(n, x0, x1, y0, y1): return r.uniform(x0, x1, n), r.uniform(y0, y1, n)
    def put(name, c, x, y, lo, hi, tilt=0.05, sink=0.02, pick=None): z = np.concatenate([ground(x[i:i + 40000], y[i:i + 40000])[0] for i in range(0, len(x), 40000)]) if len(x) else x; n = len(x); scatter(sc, name, c, np.stack([x, y, z - sink], 1), np.stack([r.normal(0, tilt, n), r.normal(0, tilt, n), r.uniform(0, 6.28, n)], 1), r.uniform(lo, hi, n), r.integers(*(pick or (0, len(c.objects))), n)); return n
    tot = 0
    for k, (y0, y1) in enumerate(((-470, -225), (-150, -20))):
        for sd in (-1, 1):
            x, y = pts(int((y1 - y0) * 12 * 15 * lt), HALF + 2.2, HALF + 14.2, y0, y1); x = x * sd; e = wheat(x, y) > r.random(len(x)); tot += put(f'wheat{k}{sd}', wc, x[e], y[e], 0.88, 1.12, 0.05, 0.02, (0, 5))
            x, y = pts(int((y1 - y0) * 38 * 5 * lt), HALF + 14.0, HALF + 52, y0 - 10, y1 + 10); x = x * sd; e = wheat(x, y) > r.random(len(x)); tot += put(f'wheatw{k}{sd}', wc, x[e], y[e], 0.92, 1.12, 0.05, 0.0, (5, 9))
            n = int((y1 - y0) * 3.4 * 60 * lt); x, y = pts(n, HALF, HALF + 3.4, y0, y1); e = r.random(n) < ss(HALF + 0.10, HALF + 0.8, x + 0.3 * fbm(x, y, 0.9, 2, 0.5, 6)) * (0.35 + 0.65 * ss(-0.3, 0.3, fbm(x * sd, y, 2.0, 3, 0.5, 3))); tot += put(f'verge{k}{sd}', g1, x[e] * sd, y[e], 0.35, 0.95, 0.10); n = n // 4; x, y = pts(n, HALF, HALF + 1.6, y0, y1); tot += put(f'low{k}{sd}', g2, x * sd, y, 0.5, 1.2, 0.1, 0.005)
            n = int((y1 - y0) * 4 * 2.2); x, y = pts(n, HALF + 0.9, HALF + 4.2, y0, y1); e = r.random(n) < ss(0.05, 0.35, fbm(x * sd, y, 9.0, 3, 0.5, 4 + sd)); tot += put(f'poppies{k}{sd}', pc, x[e] * sd, y[e], 0.8, 1.35, 0.08)
    x, y = pts(int(260 * 420 * 0.9 * lt), -260, 260, -330, -20); e = (np.abs(x) > HALF + 50) & (wheat(x, y) > r.random(len(x))); tot += put('wheatfar', wc, x[e], y[e], 1.0, 1.15, 0.05, -0.05, (5, 9)); say('plants', tot)
    # stubble: straws standing in rows, and round bales
    x, y = np.meshgrid(np.arange(HALF + 3, 60, 0.16), np.arange(-124, -22, 0.30)); x, y = x.ravel() + r.normal(0, 0.012, x.size), y.ravel() + r.uniform(-0.15, 0.15, x.size); k, e = fields(x, y); q = (k == 1) & (e > 0.2) & (x < 40); st = bpy.data.collections.new('stubble'); ms = bpy.data.materials['stalk']
    for i in range(3): p = r.normal(0, 0.05, (12, 2)); h = r.uniform(0.07, 0.16, 12); V = np.concatenate([[[a - .003, b, 0], [a + .003, b, 0], [a + .003 + r.normal(0, .01), b, z], [a - .003, b, z]] for (a, b), z in zip(p, h)]); me = bpy.data.meshes.new(f'{i}-stubble'); me.from_pydata(V, [], np.arange(48).reshape(12, 4).tolist()); me.materials.append(ms); st.objects.link(bpy.data.objects.new(f'{i}-stubble', me))
    put('stubble', st, x[q], y[q], 0.9, 1.3, 0.05, 0.0); bales(sc, A, r)
    # trees: hedges between far fields, lone trees, the green of the village
    be = beeches(sc, A); x, y = pts(26000, -790, 790, -980, 750); k, e = fields(x, y); rr = r.random(len(x)); v = village(x, y); hedge = (np.abs(x) > 60) & (e >= 0) & (e < 3.5) & (_edge(x, y) > 0.52) & (rr < 0.30) & (v < 0.1); lone = (np.abs(x) > 45) & (rr < 0.0010) & (v < 0.1); vill = (v > 0.5) & (rr < 0.22) & (np.abs(x) > 24); near_ = np.ones(len(x), bool)
    for a, b, rad in HOMES: near_ &= np.hypot(x - a, y - b) > rad
    q = (hedge | lone | (vill & near_ & ((x > 0) | (y > 62) | (x < -30)))); x, y = x[q], y[q]; h = r.uniform(5, 13, len(x)); X2, Y2 = np.array([-17.5, -19.5, -18.0]), np.array([-2.0, 13.5, 30.5]); x, y, h = np.concatenate([x, X2]), np.concatenate([y, Y2]), np.concatenate([h, [7.5, 9.0, 8.0]]); z = ground(x, y)[0]; n = len(x); scatter(sc, 'trees', be, np.stack([x, y, z - 0.05 * h], 1), np.stack([0 * x, 0 * x, r.uniform(0, 6.28, n)], 1), np.stack([h * r.uniform(0.85, 1.2, n)] * 2 + [h], 1), r.integers(0, 5, n))
    x, y = r.uniform(-4500, 4500, 60000), r.uniform(-4500, 5500, 60000); q = ((np.abs(x) > 795) | (y < -985) | (y > 755)) & (fbm(x, y, 420, 4, 0.6, 3) > 0.16) & (np.hypot(x, y) < 4500); x, y = x[q], y[q]; n = len(x); h = r.uniform(8, 16, n); scatter(sc, 'fartrees', be, np.stack([x, y, base(x, y) - 0.05 * h], 1), np.stack([0 * x, 0 * x, r.uniform(0, 6.28, n)], 1), np.stack([h * 1.2, h * 1.2, h], 1), r.integers(0, 5, n)); say('trees', n + len(z))
def _edge(x, y): return noise(np.floor(x / 210.0) * 3.7 + 0.5, np.floor(y / 185.0) * 5.3 + 0.5, 6)
def bales(sc, A, r):
    n = 40; a = np.linspace(0, 2 * math.pi, n + 1)[:-1]; ring = lambda w, x: np.stack([np.full(n, x), np.cos(a) * w, np.sin(a) * w + 0.78], 1); V = np.concatenate([ring(0.02, -.62), ring(.40, -.63), ring(.70, -.62), ring(.79, -.55), ring(.80, 0), ring(.79, .55), ring(.70, .62), ring(.40, .63), ring(.02, .62)]); i = np.arange(n); F = np.concatenate([np.stack([i + k * n, (i + 1) % n + k * n, (i + 1) % n + k * n + n, i + k * n + n], 1) for k in range(8)])
    me = bpy.data.meshes.new('bale'); me.from_pydata(V, [], F.tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); m, nt, b = new_mat('bale'); t = T(nt, A); P = t.n('TexCoord').outputs['Object']; mp = t.n('Mapping'); t.l(P, mp.inputs[0]); mp.inputs['Scale'].default_value = (3, 40, 40); q = t.noise(P, 26, 6, 0.8); q2 = t.noise(mp.outputs[0], 1.0, 4, 0.7); x = mulv(t, (0.43, 0.32, 0.135), t.math('MULTIPLY', t.ramp(q, 0.3, 0.7, 0.5, 1.4), t.ramp(q2, 0.3, 0.7, 0.75, 1.2))); x.inputs[0].default_value = 1.0; t.l(x.outputs[2], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.9; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.03; t.l(q, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); haze(t, b, AIRY); me.materials.append(m)
    x, y = r.uniform(13, 190, 60), r.uniform(-120, -28, 60); keep = []
    for i in range(60):
        if all(np.hypot(x[i] - x[j], y[i] - y[j]) > 17 for j in keep) and len(keep) < 16: keep.append(i)
    for i in keep: ob = bpy.data.objects.new('bale', me); ob.location = (x[i], y[i], float(ground(x[i:i + 1], y[i:i + 1])[0][0]) - 0.04); ob.rotation_euler = (0, 0, r.uniform(0, 3.14)); sc.collection.objects.link(ob)
# ------------------------------------------------------------------ the village
HOMES = []
class Shell:
    """walls, roofs, windows: flat pieces gathered by material, with a map in metres and a tint"""
    def __init__(s): s.g = {}
    def q(s, m, P, uv, tint=(1, 1, 1)):
        g = s.g.setdefault(m, [[], [], [], [], 0]); g[0].append(np.asarray(P, float)); g[1].append(tuple(range(g[4], g[4] + len(P)))); g[2].append(np.asarray(uv, float)); g[3].append(np.tile(tint, (len(P), 1))); g[4] += len(P)
    def box(s, m, c, ax, ay, az, tint=(1, 1, 1), bottom=False):
        """c: middle of the bottom; ax, ay: half sizes with direction; az: height"""
        c, ax, ay, az = (np.asarray(v, float) for v in (c, ax, ay, az)); k = [c - ax - ay, c + ax - ay, c + ax + ay, c - ax + ay]; H = np.linalg.norm(az)
        for i in range(4): p, q = k[i], k[(i + 1) % 4]; L = np.linalg.norm(q - p); s.q(m, [p, q, q + az, p + az], [(0, 0), (L, 0), (L, H), (0, H)], tint)
        a, b = 2 * np.linalg.norm(ax), 2 * np.linalg.norm(ay); s.q(m, [v + az for v in k], [(0, 0), (a, 0), (a, b), (0, b)], tint)
        if bottom: s.q(m, k[::-1], [(0, 0), (a, 0), (a, b), (0, b)], tint)
    def wall(s, m, O, u, n, L, H, holes, tint, shut, r, depth=0.20, trim=(0.80, 0.74, 0.62)):
        """a wall from O along u, outward n, with its openings [(x0, x1, z0, z1, kind)]"""
        up = np.array([0, 0, 1.0]); X = sorted({0, L, *[h[i] for h in holes for i in (0, 1)]}); Z = sorted({0, H, *[h[i] for h in holes for i in (2, 3)]}); P = lambda x, z, d=0.0: O + u * x + up * z + n * d
        for a, b in zip(X, X[1:]):
            for c, d in zip(Z, Z[1:]):
                if not any(h[0] <= a + 1e-6 and b <= h[1] + 1e-6 and h[2] <= c + 1e-6 and d <= h[3] + 1e-6 for h in holes): s.q(m, [P(a, c), P(b, c), P(b, d), P(a, d)], [(a, c), (b, c), (b, d), (a, d)], tint)
        for x0, x1, z0, z1, kind in holes:
            w, h = x1 - x0, z1 - z0; D = -depth
            for a, b in (((x0, z0), (x0, z1)), ((x0, z1), (x1, z1)), ((x1, z1), (x1, z0)), ((x1, z0), (x0, z0))): s.q(m, [P(*a), P(*b), P(*b, D), P(*a, D)], [(0, 0), (1, 0), (1, .2), (0, .2)], tint)
            t = 0.11; B = lambda a, b, c, d, y, th, mt, tn: s.box(mt, P((a + b) / 2, c, y), u * (b - a) / 2, n * th / 2, up * (d - c), tn, True)
            if kind != 'gate': B(x0 - t, x0, z0, z1 + t, 0.006, 0.03, 'trim', trim); B(x1, x1 + t, z0, z1 + t, 0.006, 0.03, 'trim', trim); B(x0, x1, z1, z1 + t, 0.006, 0.03, 'trim', trim)
            if kind == 'win':
                B(x0 - t, x1 + t, z0 - 0.09, z0, 0.03, 0.12, 'trim', trim); s.q('glass', [P(x0, z0, D + .02), P(x1, z0, D + .02), P(x1, z1, D + .02), P(x0, z1, D + .02)], [(0, 0), (w, 0), (w, h), (0, h)]); fr = (0.80, 0.78, 0.72)
                for a, b, c, d in ((x0, x0 + .05, z0, z1), (x1 - .05, x1, z0, z1), ((x0 + x1) / 2 - .035, (x0 + x1) / 2 + .035, z0, z1), (x0, x1, z0, z0 + .05), (x0, x1, z1 - .05, z1), (x0, x1, z0 + h * .62, z0 + h * .62 + .03)): B(a, b, c, d, D + .045, .04, 'paint', fr)
                q = r.random(); hw = w / 2
                if shut is not None:
                    if q < 0.16: B(x0 + .01, x0 + hw - .005, z0 + .01, z1 - .01, -0.03, .035, 'wood', shut); B(x0 + hw + .005, x1 - .01, z0 + .01, z1 - .01, -0.03, .035, 'wood', shut)
                    else: B(x0 - t - hw, x0 - t - .02, z0 + .01, z1 - .01, 0.035, .035, 'wood', shut); B(x1 + t + .02, x1 + t + hw, z0 + .01, z1 - .01, 0.035, .035, 'wood', shut)
            else: B(x0, x1, z0, z1, D + .04, .05, 'wood', shut if shut is not None else (0.30, 0.20, 0.12))
    def done(s, sc, A):
        for nm, (V, F, U, C, _) in s.g.items():
            me = bpy.data.meshes.new(nm); me.from_pydata(np.concatenate(V), [], F); me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.concatenate(U).astype('f4').ravel()); me.attributes.new('tint', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.concatenate(C).astype('f4').ravel()); o = bpy.data.objects.new(nm, me); sc.collection.objects.link(o); m, nt, b = new_mat('v_' + nm); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; ti = t.n('Attribute', attribute_name='tint').outputs['Vector']; P = t.n('NewGeometry').outputs['Position']; b.inputs['Roughness'].default_value = 0.85
            if nm in ('plaster', 'stone', 'tiles', 'slate'):
                tx, k, g = {'plaster': ('plastered_wall', 2.6, 0.006), 'stone': ('castle_wall_slates', 2.4, 0.03), 'tiles': ('clay_roof_tiles_02', 3.0, 0.05), 'slate': ('roof_slates_02', 2.6, 0.015)}[nm]; c = t.tex(tx + '_diff', t.scale(uv, 1 / k)); h = t.tex(tx + '_disp', t.scale(uv, 1 / k), True)
                if nm == 'tiles': bw = t.n('RGBToBW'); t.l(c, bw.inputs[0]); c = t.mix(1.0, t.mix(0.55, c, bw.outputs[0]), (1.05, 0.98, 0.90), 'MULTIPLY')
                c = t.mix(1.0, c, ti, 'MULTIPLY'); w = t.noise(P, 0.55, 5, 0.65); st = t.n('Mapping'); t.l(P, st.inputs[0]); st.inputs['Scale'].default_value = (1.6, 1.6, 0.16); w2 = t.noise(st.outputs[0], 1.0, 4, 0.6); x = mulv(t, c, t.math('MULTIPLY', t.ramp(w, 0.3, 0.7, 0.80, 1.12), t.ramp(w2, 0.35, 0.65, 0.84, 1.08))); x.inputs[0].default_value = 1.0; t.l(x.outputs[2], b.inputs['Base Color']); bp = t.n('Bump'); bp.inputs['Distance'].default_value = g; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); b.inputs['Specular IOR Level'].default_value = 0.2
            elif nm == 'glass': b.inputs['Base Color'].default_value = (0.012, 0.014, 0.017, 1); b.inputs['Roughness'].default_value = 0.06; b.inputs['Specular IOR Level'].default_value = 0.6
            else:
                q = t.noise(uv, 3.0 if nm != 'wood' else 9.0, 4, 0.6); x = mulv(t, ti, t.ramp(q, 0.3, 0.7, 0.86, 1.08)); x.inputs[0].default_value = 1.0; t.l(x.outputs[2], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.6 if nm in ('wood', 'paint') else 0.85
                if nm == 'wood': sp = t.n('SeparateXYZ'); t.l(uv, sp.inputs[0]); l = t.math('PINGPONG', sp.outputs[1], 0.03); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.012; t.l(t.ramp(l, 0.0, 0.012), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
            haze(t, b, AIRY); me.materials.append(m)
WALLS = [(1.02, 0.94, 0.80), (1.05, 0.90, 0.66), (1.02, 0.84, 0.70), (1.10, 1.04, 0.94), (0.98, 0.86, 0.62), (1.0, 0.92, 0.84), (1.06, 0.80, 0.62)]; SHUT_ = [(0.20, 0.29, 0.33), (0.13, 0.22, 0.17), (0.42, 0.40, 0.35), (0.24, 0.13, 0.09), (0.17, 0.24, 0.38), (0.36, 0.42, 0.37)]
def house(S, r, x, y, a, L, W, H, floors, mat=None, plain=False):
    """x, y: the left corner of the front as one looks at it; a: direction along the front; the house stands behind it"""
    u = np.array([math.cos(a), math.sin(a), 0]); n = np.array([math.sin(a), -math.cos(a), 0]); up = np.array([0, 0, 1.0]); z = float(ground(np.array([x]), np.array([y]))[0][0]) - 0.25; O = np.array([x, y, z]); mat = mat or ('stone' if r.random() < 0.3 else 'plaster'); ti = np.array(WALLS[r.integers(len(WALLS))]) if mat == 'plaster' else np.array((1.45, 1.30, 1.05)); sh = SHUT_[r.integers(len(SHUT_))]; HOMES.append((*(O + u * L / 2 - n * W / 2)[:2], max(L, W) * 0.75 + 2.5)); R = W / 2 * r.uniform(0.42, 0.54)
    def openings(L, door):
        k = max(1, int(L / r.uniform(2.5, 3.1))); xs = (np.arange(k) + 0.5) * L / k; o = []; fh = (H - 0.25) / floors; dr = r.integers(k) if door else -1
        for i, q in enumerate(xs):
            for f in range(floors):
                b = 0.25 + f * fh
                if f == 0 and i == dr: o.append((q - .52, q + .52, 0.25, 2.45, 'door')); continue
                if r.random() < 0.08: continue
                w = 0.52; o.append((q - w, q + w, b + 0.88, b + min(fh - 0.42, 2.35), 'win')) if not (f == floors - 1 and floors > 2) else o.append((q - .42, q + .42, b + .8, b + min(fh - .4, 1.7), 'win'))
        return o
    S.wall(mat, O, u, n, L, H, openings(L, True), ti, sh, r); S.wall(mat, O + u * L - n * W, -u, -n, L, H, [] if plain else openings(L, False), ti, sh, r)
    for o0, d, m in ((O + u * L, -n, u), (O - n * W, n, -u)): S.wall(mat, o0, d, m, W, H, [] if plain or r.random() < 0.45 else [(W / 2 - .5, W / 2 + .5, H - 2.0, H - .7, 'win')], ti, sh, r); S.q(mat, [o0 + up * H, o0 + d * W + up * H, o0 + d * W / 2 + up * (H + R)], [(0, H), (W, H), (W / 2, H + R)], ti)
    e, g = 0.38, 0.14; tt = np.array((0.98, 0.82, 0.70)) * r.uniform(0.75, 1.15); sl = math.hypot(W / 2, R); k = R / (W / 2); f0, f1 = O + up * (H - e * k) + n * e, O + up * (H - e * k) - n * (W + e); rg = O + up * (H + R) - n * W / 2; s2 = sl * (1 + 2 * e / W); th = up * 0.13
    for p in (f0, f1): a0, a1, b1, b0 = p - u * g, p + u * (L + g), rg + u * (L + g), rg - u * g; uv = [(0, 0), (L + 2 * g, 0), (L + 2 * g, s2), (0, s2)]; o7 = r.uniform(0, 3); uv = [(i + o7, j) for i, j in uv]; S.q('tiles', [a0 + th, a1 + th, b1 + th, b0 + th], uv, tt); S.q('trim', [a0, a1, b1, b0], uv, (0.35, 0.27, 0.19)); S.q('tiles', [a0, a1, a1 + th, a0 + th], [(0, 0), (L, 0), (L, .13), (0, .13)], tt * 0.8); S.q('tiles', [a0, b0, b0 + th, a0 + th], [(0, 0), (sl, 0), (sl, .13), (0, .13)], tt * 0.8); S.q('tiles', [a1, b1, b1 + th, a1 + th], [(0, 0), (sl, 0), (sl, .13), (0, .13)], tt * 0.8)
    S.box('tiles', rg - th * 0 + u * L / 2 + up * 0.08, u * (L / 2 + g), n * 0.11, up * 0.10, tt * 0.9)
    for _ in range(1 + (r.random() < 0.5)): q = r.uniform(0.12, 0.88); S.box('plaster', rg + u * L * q - n * r.uniform(-1.2, 1.2) - up * 0.9, u * 0.42, n * 0.27, up * 1.75, np.array((0.95, 0.80, 0.66)))
def make_village(sc, A):
    S = Shell(); r = np.random.default_rng(21); sg = lambda s, d: place(np.array([s]), d)[0]
    y = -5.0      # right side of the street (seen from the street: the front runs towards the arriving riders)
    while y < 160: L = r.uniform(7.5, 12.5); fl = 2 if r.random() < 0.7 else 3; house(S, r, HALF + r.uniform(1.75, 2.1), y + L, -math.pi / 2, L, r.uniform(8, 10), 2.95 * fl + r.uniform(-0.1, 0.5), fl); y += L + (0.0 if r.random() < 0.75 else r.uniform(2.5, 4))
    y = 53.0
    while y < 158: L = r.uniform(7.5, 12.5); fl = 2 if r.random() < 0.7 else 3; house(S, r, -HALF - r.uniform(1.75, 2.1), y, math.pi / 2, L, r.uniform(8, 10), 2.95 * fl + r.uniform(-0.1, 0.5), fl); y += L + (0.0 if r.random() < 0.75 else r.uniform(2.5, 4))
    house(S, r, -9.0, -33.0, math.pi / 2, 13, 8, 5.2, 2, 'stone'); house(S, r, -27.0, -13.0, math.pi / 2, 11, 9, 6.2, 2); house(S, r, -29.0, 4.0, math.pi / 2, 12, 9, 5.9, 2); house(S, r, -27.5, 21.0, math.pi / 2, 10, 9, 6.3, 2); house(S, r, -26.5, 33.0, math.pi / 2, 12, 9, 6.0, 2)
    n = 0
    while n < 72:      # the houses behind
        x, y, a = r.uniform(-115, 115), r.uniform(-16, 275), r.uniform(-0.25, 0.25) + r.integers(4) * math.pi / 2; L, W = r.uniform(8, 14), r.uniform(7, 10); c = np.array([x + math.cos(a) * L / 2 - math.sin(a) * W / 2, y + math.sin(a) * L / 2 + math.cos(a) * W / 2]); d = abs(near(c[:1], c[1:])[1][0])
        if d < 15 or any(np.hypot(c[0] - p, c[1] - q) < 9 + s * 0.6 for p, q, s in HOMES) or np.hypot(c[0] + 2, c[1] - 222) < 30: n += 0.2; continue
        house(S, r, x, y, a, L, W, 2.95 * 2 + r.uniform(-.3, .4), 2, None); n += 1
    # the church: a square tower with a tall roof of slate, the nave behind it
    tz = 1.9; up = np.array([0, 0, 1.0]); c = np.array([-1.5, 205.5, tz]); st = (1.55, 1.40, 1.12); ux, uy = np.array([1.0, 0, 0]), np.array([0, 1.0, 0]); a = 3.7; H = 23.0
    for o0, u, n_ in ((c - ux * a - uy * a, ux, -uy), (c + ux * a - uy * a, uy, ux), (c + ux * a + uy * a, -ux, uy), (c - ux * a + uy * a, -uy, -ux)):
        ho = [(1.75, 3.15, 17.0, 20.6, 'gate'), (4.25, 5.65, 17.0, 20.6, 'gate'), (3.25, 4.15, 10.5, 12.6, 'gate')] + ([(2.6, 4.8, 0.0, 4.2, 'gate')] if n_[1] < 0 else []); S.wall('stone', o0, u, n_, 2 * a, H, ho, st, (0.13, 0.10, 0.08), r, 0.45)
        for z0 in (8.4, 15.6, 22.5): S.box('trim', o0 + u * a + n_ * 0.08 + up * z0, u * (a + 0.22), n_ * 0.14, up * 0.32, (0.62, 0.56, 0.45), True)
        b0, b1, tp = o0 - u * .45 + n_ * .45 + up * H, o0 + u * (2 * a + .45) + n_ * .45 + up * H, c + up * (H + 15); m0, m1 = b0 * 0.76 + tp * 0.24 - n_ * 0.75, b1 * 0.76 + tp * 0.24 - n_ * 0.75; m0, m1 = [q + u * k * 0.0 for q, k in ((m0, 1), (m1, -1))]; S.q('slate', [b0, b1, b1 * .74 + tp * .26, b0 * .74 + tp * .26], [(0, 0), (8, 0), (6.5, 3.5), (1.5, 3.5)], (0.42, 0.45, 0.52)); S.q('slate', [b0 * .74 + tp * .26, b1 * .74 + tp * .26, tp + up * 2], [(1.5, 3.5), (6.5, 3.5), (4, 16)], (0.42, 0.45, 0.52))
    S.box('paint', c + up * (H + 16.6), ux * .05, uy * .05, up * 2.0, (0.12, 0.11, 0.10)); S.box('paint', c + up * (H + 17.7), ux * .42, uy * .04, up * .10, (0.12, 0.11, 0.10))
    nl, nw, nh = 27.0, 6.2, 9.5; O = c - ux * nw + uy * a
    for o0, u, n_, L in ((O + uy * nl, -uy, -ux, nl), (O + ux * 2 * nw, uy, ux, nl), (O, ux, -uy, 2 * nw)): S.wall('stone', o0, u, n_, L, nh, [(q - .6, q + .6, 3.6, 7.4, 'gate') for q in np.arange(4, L - 2, 5.5)] if L > 20 else [], st, (0.05, 0.06, 0.08), r, 0.4)
    rg = O + ux * nw + up * (nh + 6.0)
    for sd in (0, 1): p = O + ux * (2 * nw + .5 if sd else -.5) + up * (nh - .4); S.q('slate', [p, p + uy * nl, rg + uy * nl, rg], [(0, 0), (nl, 0), (nl, 8.6), (0, 8.6)], (0.44, 0.47, 0.54))
    S.q('stone', [O + up * nh, O + ux * 2 * nw + up * nh, rg], [(0, 0), (12, 0), (6, 6)], st); HOMES.append((-1.5, 220, 25))
    # kerb stones along the street, a low wall round the little square on the left
    for sd in (-1, 1):
        s = -9.0
        while s < 170: p, q = sg(s + 0.02, sd * (HALF + 0.25)), sg(s + 0.98, sd * (HALF + 0.25)); v = q - p; w = np.array([v[1], -v[0], 0]) / np.linalg.norm(v[:2]) * 0.10; S.box('trim', (p + q) / 2 - [0, 0, .1], v / 2, w, up * (0.225 + r.normal(0, .003)), np.array((0.42, 0.40, 0.36)) * r.uniform(0.85, 1.15)); s += 1.0
    for (x0, y0), (x1, y1) in (((-7.0, -19.0), (-7.0, -4.0)), ((-7.0, 5.0), (-7.0, 50.0)), ((-7.0, -19.0), (-19.0, -19.0))): p, q = np.array([x0, y0, 0.0]), np.array([x1, y1, 0.0]); p[2] = q[2] = ground(np.array([(x0 + x1) / 2]), np.array([(y0 + y1) / 2]))[0][0] - 0.2; v = q - p; w = np.array([v[1], -v[0], 0]) / np.linalg.norm(v) ; S.box('stone', (p + q) / 2, v / 2, w * 0.22, up * 1.05, (1.45, 1.30, 1.05)); S.box('trim', (p + q) / 2 + up * 1.05, v / 2 * 1.01, w * 0.27, up * 0.09, (0.50, 0.46, 0.38))
    S.done(sc, A); say('village', len(HOMES))
def poles(sc, A):
    """wooden poles with three wires, on the right of the open road"""
    r = np.random.default_rng(8); V, F, n = [], [], 0; a = np.linspace(0, 2 * math.pi, 11)[:-1]; ring = np.stack([np.cos(a), np.sin(a)], 1); tops = []
    for s in np.arange(-900, -20, 38.0):
        p = place(np.array([s]), HALF + 2.35)[0]; p[2] = float(ground(p[:1], p[1:2])[0][0]); q = np.concatenate([np.concatenate([ring * w, np.full((10, 1), z)], 1) for z, w in ((-0.5, .135), (3, .12), (7.6, .095), (7.62, .0))]); i = np.arange(10); V.append(q + p); F.append(np.concatenate([np.stack([i + 10 * k, (i + 1) % 10 + 10 * k, (i + 1) % 10 + 10 * k + 10, i + 10 * k + 10], 1) for k in range(3)]) + n); n += 40
        b = np.array([(x, y, z) for z in (0, .11) for x, y in ((-.95, -.05), (.95, -.05), (.95, .05), (-.95, .05))]) + p + [0, 0.12, 7.0]; V.append(b); F.append(np.array([(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)]) + n); n += 8
        for x in (-.85, .30, .85): c = np.concatenate([np.concatenate([ring[::1] * w, np.full((10, 1), z)], 1) for z, w in ((7.1, .035), (7.2, .045), (7.27, .0))]) + p + [x, .12, 0]; V.append(c); F.append(np.concatenate([np.stack([i + 10 * k, (i + 1) % 10 + 10 * k, (i + 1) % 10 + 10 * k + 10, i + 10 * k + 10], 1) for k in range(2)]) + n); n += 30
        tops.append(p)
    o = mesh(sc, 'poles', np.concatenate(V), np.concatenate(F)); o.data.polygons.foreach_set('use_smooth', np.zeros(len(o.data.polygons), bool)); m, nt, b = new_mat('pole'); t = T(nt, A); mp = t.n('Mapping'); t.l(t.n('TexCoord').outputs['Object'], mp.inputs[0]); mp.inputs['Scale'].default_value = (30, 30, 1.2); q = t.noise(mp.outputs[0], 1.0, 5, 0.6); t.l(t.mix(t.ramp(q, 0.35, 0.7), (0.075, 0.060, 0.045), (0.23, 0.19, 0.145)), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.85; haze(t, b, AIRY); o.data.materials.append(m)
    cu = bpy.data.curves.new('wires', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.006; cu.bevel_resolution = 1
    for p, q in zip(tops, tops[1:]):
        for x in (-.85, .30, .85): sp = cu.splines.new('POLY'); sp.points.add(14); [sp.points[i].__setattr__('co', (*(p * (1 - u) + q * u + [x, .12, 7.25 - 0.55 * 4 * u * (1 - u)]), 1)) for i, u in enumerate(np.linspace(0, 1, 15))]
    o = bpy.data.objects.new('wires', cu); sc.collection.objects.link(o); m, nt, b = new_mat('wire'); b.inputs['Base Color'].default_value = (0.05, 0.05, 0.05, 1); b.inputs['Roughness'].default_value = 0.5; cu.materials.append(m)
# ------------------------------------------------------------------ camera
def hand(t, a=1.0, o=0): return a * np.array([math.sin(t * 2.1 + o) * 0.5 + math.sin(t * 4.7 + 2 * o + 1) * 0.22 + math.sin(t * 9.1 + o) * 0.06, math.sin(t * 1.7 + 3 + o) * 0.5 + math.sin(t * 5.3 + o) * 0.22 + math.sin(t * 8.3 + 5) * 0.06])
GL = np.linspace(0, 1, 401)
ez = lambda a, b, t: a + (b - a) * (t * t * (3 - 2 * t) * 0.65 + t * 0.35)
def glide(u, r=0.22): m = (GL[1:] + GL[:-1]) / 2; g = np.interp(m, [0, r, 1 - r, 1], [0.12, 1, 1, 0.12]); return float(np.interp(u, GL, np.concatenate([[0], np.cumsum(g)]) / g.sum()))      # slow start, even pace, slow end
from scipy.interpolate import PchipInterpolator as Pchip
from path import NOSE
REL = Pchip([214, 230, 245, 256, 264, 268, 274, 286, 305, 336, 340], [31.0, 19.0, 9.6, 4.0, 1.15, 0.0, -1.35, -3.1, -4.6, -5.6, -5.7]); SIDE = Pchip([214, 256, 270, 290, 336, 340], [-2.55, -3.15, -3.35, -2.6, -1.75, -1.7]); HIGH = Pchip([214, 250, 268, 300, 336, 340], [0.62, 0.66, 0.78, 1.25, 1.95, 2.0])
def camera(f, k=0.0):
    """picture f (+k) -> where the camera is, where it looks, its lens, what is sharp, its aperture, the shift that keeps it level"""
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; up = np.array([0, 0, 1.0]); hw = hand(t); W = np.linspace(-0.4, 0.4, 9)
    A, B = (np.mean(ride(t + W, w, i)['pos'], 0) for w in 'AR'); mid = (A + B) / 2; fw, rt = np.array([0, 1.0, 0]), np.array([1.0, 0, 0]); st = lambda a, b: float(smooth(a, b, u)); at = lambda p, b, dist, z, o=0.0: p + fw * o + dist * (fw * math.cos(math.radians(b)) + rt * math.sin(math.radians(b))) + up * z      # b: degrees to the right of where they go
    e = glide(u); m = lambda a, b, e=e: a + (b - a) * e; mx = lambda p, q, e: p * (1 - e) + q * e; lvl = 1.0
    if i == 0:      # in front of them, low: both come straight at us, the bikes swing
        c = mid + fw * m(6.4, 4.1) + rt * m(1.25, -0.75) + up * m(0.62, 0.98); a = mid + up * m(0.92, 0.98) + fw * 0.2; lens = m(58, 47); focus = mx(B, A, st(0.3, 0.8)) + up * 1.2 + fw * 0.45; fst = 4.0; w = 0.016
    elif i == 1:    # beside the wheels, from behind to in front: legs, chains, wheat rushing past
        c = at(mid, m(222, 312), m(3.8, 4.0), m(0.45, 1.00)); a = mid + up * m(0.70, 0.92) + fw * m(0.1, 0.25); lens = m(31, 36); focus = A + up * 0.7; fst = 4.0; w = 0.016
    elif i == 2:    # the camera climbs behind them: the village, the tower, the end of the road
        q = glide(u, 0.35); c = mid - fw * m(4.4, 16.5, q) + rt * m(-1.4, -4.6, q) + up * m(1.15, 7.6, q ** 1.3); a = mid + up * m(1.0, 0.2, q) + fw * m(4.0, 18.0, q); lens = m(30, 32, q); focus = mid + up * 1.0; fst = 5.6; w = 0.014; lvl = 0.0
    else:           # at the line, low: they come, throw the bikes, go by; then after them, towards the church
        x = f + k; s = float(ride(np.array([t]), 'A', 3)['s'][0]); s = float(np.mean(ride(t + np.linspace(-.12, .12, 7), 'A', 3)['s'])) + NOSE + float(REL(x)); c = place(np.array([s]), float(SIDE(x)))[0] + up * float(HIGH(x)); q = float(smooth(246, 262, x)); z = float(smooth(272, 300, x)); a = mx(mid + up * 0.92 + fw * 0.3, A * 0.6 + B * 0.4 + up * 0.80 + fw * 0.35, q); a = mx(a, mid + up * 1.25 + fw * 0.9, z); lens = 84 + (27 - 84) * float(smooth(228, 264, x)) + 5 * float(smooth(290, 336, x)); focus = A + up * 1.0 + fw * 0.2; fst = 4.0 + 1.6 * q; w = 0.010
    sd = np.cross(a - c, up); sd /= np.linalg.norm(sd); D = np.linalg.norm(a - c); c = c + sd * hw[0] * w + up * hw[1] * w; a = a + (sd * hw[1] * 0.9 + up * hw[0]) * 0.006 * min(D, 8)
    M = np.eye(4); fd = a - c; fd /= np.linalg.norm(fd); shift = 0.0
    if lvl: tl = fd[2] / math.hypot(fd[0], fd[1]); fd[2] = 0; fd /= np.linalg.norm(fd); shift = tl * lens / 36
    x = np.cross(fd, up); x /= np.linalg.norm(x); y = np.cross(x, fd); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, -fd, c
    return M, lens, float((focus - c) @ fd), fst, shift
def bike_matrix(r, j):
    """the bike on the road: turned to where it goes, on the slope, leaning about the line under its tyres"""
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw      # (positive: to the left; the sway is counted to the right, as in the app)
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.012 * (1 - min(1, abs(r['off'][j]) / HALF)); return M
def build(D, A):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; global SUN; SUN = sky(sc, A); make_road(sc, A); G, M = make_ground(sc, A); make_village(sc, A); poles(sc, A)
    if not E('BARE'): plants(sc, A, G, M)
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
