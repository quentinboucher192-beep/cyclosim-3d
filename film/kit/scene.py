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
HAZE = (0.46, 0.60, 0.84)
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
SUN_GAIN = np.array([1.0, 1.0, 1.22])      # (the photograph has the sun at 13 degrees, a little yellower than at 17)
LOW = 17.0      # height of the sun (late afternoon)
def sky(sc, A):
    a = read_hdr(f'{A}/sky_{E("SKY", "2k")}.hdr'); h, w = a.shape[:2]; TURN = 25.0 + (652 / 1024 - 0.5) * 360      # (row 0: straight down; the sky turned so that the sun stands on the right, 65 degrees from where they go)
    a = np.array(a); a = np.roll(a, -round(TURN / 360 * w), 1); el = (np.arange(h) + 0.5) / h * math.pi - math.pi / 2; az = -((np.arange(w) + 0.5) / w - 0.5) * 2 * math.pi
    k = max(1, w // 1024); b = a[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3)); L = b.max(2); j, i = np.unravel_index(L.argmax(), L.shape); se, sa = (j + 0.5) / (h // k) * math.pi - math.pi / 2, -((i + 0.5) / (w // k) - 0.5) * 2 * math.pi
    D = np.stack([np.cos(el)[:, None] * np.cos(az)[None], np.cos(el)[:, None] * np.sin(az)[None], np.repeat(np.sin(el)[:, None], w, 1)], -1); sd = np.array([math.cos(se) * math.cos(sa), math.cos(se) * math.sin(sa), math.sin(se)])
    ang = np.degrees(np.arccos(np.clip(D @ sd, -1, 1))); ring = np.median(a[(ang > 6) & (ang < 8)], 0); m = ang < 6; dO = (np.cos(el) * (math.pi / h) * (2 * math.pi / w))[:, None]
    sun = ((np.maximum(a - ring, 0) * m[..., None]) * dO[..., None]).sum((0, 1)); keep = np.where(m[..., None], np.minimum(a, ring * 1.0), a); keep = np.minimum(keep, np.maximum(ring * 6, 1e-3))
    say('sun', np.degrees([se, sa]).round(1), 'irradiance', sun.round(2), 'sky', (keep * np.maximum(D[..., 2:], 0) * dO[..., None]).sum((0, 1)).round(2))
    dn = (keep * np.maximum(D[..., 2:], 0) * dO[..., None]).sum((0, 1)) + sun * 0.29; keep[:h // 2 - 2] = dn * np.array([0.20, 0.185, 0.165]) / math.pi
    j = h // 2; keep[j - int(h * 8 / 180):j] = keep[j + 2:j + 6].mean(0)[None] * 0.93      # (haze under the horizon, behind the last ridge)
    # the photograph stands in a field: what is below the horizon lights like a green slope, only softly
    lo = keep.reshape(h // k, k, w // k, k, 3).mean((1, 3)); hz = lo.shape[0] // 2
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; t = T(wd.node_tree, A); bg = wd.node_tree.nodes['Background']; lp = t.n('LightPath')
    e1, e2 = t.n('TexEnvironment'), t.n('TexEnvironment'); e1.image, e2.image = put_image('sky', keep), put_image('light', lo); t.l(t.mix(lp.outputs['Is Camera Ray'], e2.outputs[0], e1.outputs[0]), bg.inputs[0]); wd.cycles.sampling_method = 'MANUAL'; wd.cycles.sample_map_resolution = 512
    se = math.radians(LOW); sd = np.array([math.cos(se) * math.cos(sa), math.cos(se) * math.sin(sa), math.sin(se)]); sun = sun * SUN_GAIN; say('sun and sky on flat ground', (sun * sd[2]).round(2))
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
    s = np.concatenate([np.arange(-300, -30, 0.4), np.arange(-30, 105, 0.06), np.arange(105, 470, 0.4)]); d = np.concatenate([np.linspace(-HALF - 0.12, -HALF + 0.1, 6), np.linspace(-HALF + 0.2, HALF - 0.2, 40), np.linspace(HALF - 0.1, HALF + 0.12, 6)]); S, D = np.meshgrid(s, d, indexing='ij'); S, D = S.ravel(), D.ravel()
    # the edge crumbles; the surface has its waves, and two tracks worn by the wheels
    e = np.sign(D) * np.where(np.abs(D) > HALF - 0.12, (0.07 * fbm(S, np.sign(D) * 9, 0.7, 4, 0.6, 3) + 0.05 * fbm(S, np.sign(D) * 5, 4, 2, 0.5, 1)) * ss(HALF - 0.12, HALF, np.abs(D)), 0); D2 = D + e
    p = place(S, D2); p[:, 2] += 0.006 * fbm(S, D, 1.7, 3, 0.5, 2) + 0.010 * fbm(S, D, 6, 2, 0.5, 4) - 0.05 * ss(HALF - 0.02, HALF + 0.12, np.abs(D)) + 0.012 * (1 - ss(0, HALF, np.abs(D)))
    o = mesh(sc, 'road', p, quads(len(s), len(d)), np.stack([D2, S], 1), off=D2, along=S, big=0.5 + 0.36 * fbm(S, D, 2.8, 5, 0.6, 1), mk=0.5 + 0.36 * fbm(S, D, 1.25, 4, 0.55, 2), wear=0.5 + 0.36 * fbm(S, D, 0.75, 5, 0.6, 3), side=0.5 + 0.36 * fbm(S, D, 0.45, 4, 0.65, 4), m1=0.5 + 0.36 * fbm(S, D, 3.2, 3, 0.5, 5), m2=0.5 + 0.36 * fbm(S, D, 5.9, 2, 0.5, 6))
    m, nt, b = new_mat('asphalt'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; off, al = t.attr('off'), t.attr('along'); ao = t.math('ABSOLUTE', off)
    c1, r1, h1 = t.pbr('asphalt_mended', t.scale(uv, 1 / 2.6)); c2, r2, h2 = t.pbr('asphalt_mended', t.scale(uv, 1 / 3.7, 2.1, (0.37, 0.61, 0)))
    big = t.attr('big'); mk = t.ramp(t.attr('mk'), 0.42, 0.58); col = t.mix(mk, c1, c2); h = t.math('ADD', t.math('MULTIPLY', h1, t.math('SUBTRACT', 1.0, mk)), t.math('MULTIPLY', h2, mk))
    col = t.mix(1.0, col, t.mix(t.ramp(big, 0.3, 0.72), (0.70, 0.70, 0.71), (1.22, 1.20, 1.17)), 'MULTIPLY')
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
def ground_mat(A, far, half=False):
    """scree and broken rock, dry earth where grass can hold, old snow"""
    m, nt, b = new_mat('ground' + ('_far' if far else '_mid' if half else '')); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; big, mid, sl = t.attr('big'), t.attr('mid'), t.attr('slope')
    def photo(n, size, rot=0.0):
        """seen from above on flat ground, from the side on steep ground: never stretched"""
        c, h = [], []
        for d in (False, True): x = t.n('TexImage', projection='BOX', projection_blend=0.35); x.image = bpy.data.images.load(f'{A}/tex/{n}_{"disp" if d else "diff"}.jpg', check_existing=True); x.image.colorspace_settings.name = 'Non-Color' if d else 'sRGB'; t.l(t.scale(P, 1 / size, rot), x.inputs[0]); (h if d else c).append(x.outputs[0])
        return c[0], h[0]
    gray = lambda c, k, tint: (lambda bw: (t.l(c, bw.inputs[0]), t.mix(1.0, t.mix(k, c, bw.outputs[0]), tint, 'MULTIPLY'))[1])(t.n('RGBToBW'))
    k1, h1 = photo('rocky_terrain_02', 90 if far else 38 if half else 5.0, 1.1); k2, h2 = photo('rocky_terrain_02', 420 if far else 90 if half else 17.0, 0.3); g1, h3 = photo('gravel_floor_02', 60 if far else 6 if half else 1.7)
    col = t.mix(t.ramp(big, 0.35, 0.65), gray(k1, 0.80, (0.92, 0.92, 0.94)), gray(k2, 0.80, (0.86, 0.88, 0.92))); h = t.math('ADD', t.math('MULTIPLY', h1, 0.6), t.math('MULTIPLY', h2, 0.8)); fine = gray(g1, 0.75, (0.68, 0.68, 0.69))
    away = t.n('VectorMath', operation='LENGTH'); t.l(P, away.inputs[0]); near_ = t.ramp(away.outputs['Value'], 260, 90, 0.35, 1.0)
    col = t.mix(t.math('MULTIPLY', t.ramp(mid, 0.44, 0.62, 0.0, 0.75), near_), col, fine)
    if far:      # low down: short dry grass, brown and dull green; high up: bare rock, dark walls
        z = t.n('SeparateXYZ'); t.l(P, z.inputs[0]); lo = t.math('MULTIPLY', t.ramp(t.math('ADD', z.outputs[2], t.math('MULTIPLY', mid, 260)), 120, -260), t.ramp(sl, 0.95, 0.55)); col = t.mix(t.math('MULTIPLY', lo, 0.8), col, t.mix(big, (0.105, 0.098, 0.050), (0.075, 0.085, 0.038))); col = t.mix(t.ramp(sl, 0.75, 1.5, 0, 0.55), col, t.mix(1.0, col, (0.50, 0.49, 0.50), 'MULTIPLY'))
    else:
        dry = t.math('MULTIPLY', t.ramp(t.math('ADD', big, t.math('MULTIPLY', mid, 0.6)), 0.86, 1.04), t.ramp(sl, 0.9, 0.6)); col = t.mix(t.math('MULTIPLY', dry, 0.7), col, t.mix(mid, (0.115, 0.092, 0.050), (0.165, 0.130, 0.072))); col = t.mix(t.attr('gravel'), col, gray(g1, 0.70, (0.74, 0.735, 0.73)))
    sn = t.attr('snow'); sw = t.math('ADD', sn, t.math('MULTIPLY', t.math('SUBTRACT', h, 0.7), 0.55)); sn = t.ramp(sw, 0.40, 0.52); old = t.math('MULTIPLY', t.ramp(sw, 0.95, 0.45), t.ramp(mid, 0.30, 0.62, 0.45, 1.0))
    col = t.mix(sn, col, t.mix(old, t.mix(mid, (0.52, 0.54, 0.57), (0.66, 0.67, 0.68)), (0.27, 0.255, 0.235)))      # (old snow: grey with dust where it is thin)
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.9; b.inputs['Specular IOR Level'].default_value = 0.2; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 9.0 if far else 2.2 if half else 0.17; t.l(t.math('MULTIPLY', h, t.math('SUBTRACT', 1.0, t.math('MULTIPLY', sn, 0.85))), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    haze(t, b, AIRY); return m
AIRY = 7000.0
NEAR = [(-13, 11, -34, 104, 0.16), (-75, 45, -95, 210, 0.55)]      # patches in fine meshes: along the film, then around it
def inside(x, y, m=0.0, n=9): return np.any([(x > a + m) & (x < b - m) & (y > c + m) & (y < d - m) for a, b, c, d, _ in NEAR[:n]], 0)
def make_ground(sc, A):
    G = [grid(*q[:4], q[4] * (2 if E('LIGHT') else 1)) for q in NEAR]; at = lambda g: dict(gravel=g['gravel'], slope=g['slope'], big=g['big'], mid=g['mid'], snow=g['snow'])
    G[1]['Z'][inside(G[1]['X'], G[1]['Y'], 0.8, 1)] -= 1.2
    for i, g in enumerate(G): o = mesh(sc, f'near{i}', np.stack([g['X'], g['Y'], g['Z']], 1), g['F'], **at(g)); o.data.materials.append(bpy.data.materials.get('ground') or ground_mat(A, False))
    M = grid(-600, 600, -560, 640, 3.0); M['Z'][inside(M['X'], M['Y'], 4.0)] -= 2.5; M['Z'][np.abs(M['d']) < HALF + 2.0] -= 0.45; o = mesh(sc, 'mid', np.stack([M['X'], M['Y'], M['Z']], 1), M['F'], **at(M)); o.data.materials.append(ground_mat(A, False, True))
    st = 32 if not E('LIGHT') else 64; xs = np.arange(-7000, 7001, st); X, Y = np.meshgrid(xs, xs); nx = len(xs); Z = far_h(X.ravel(), Y.ravel()).reshape(nx, nx); gy, gx = np.gradient(Z, st); sl = np.hypot(gx, gy).ravel(); X, Y, Z = X.ravel(), Y.ravel(), Z.ravel(); lap = np.zeros((nx, nx)); q = Z.reshape(nx, nx); lap[1:-1, 1:-1] = q[2:, 1:-1] + q[:-2, 1:-1] + q[1:-1, 2:] + q[1:-1, :-2] - 4 * q[1:-1, 1:-1]
    sn = ss(-40, 210, Z + 0.35 * st * lap.ravel() * 0.12 + 170 * fbm(X, Y, 700, 5, 0.6, 2)) * ss(1.05, 0.62, sl) * ss(0.35, 0.65, 0.5 + 0.5 * fbm(X, Y, 260, 4, 0.6, 5) + 0.010 * lap.ravel()); Z[(np.abs(X) < 560) & (np.abs(Y - 40) < 560)] -= 60
    i = (np.arange(nx - 1)[:, None] * nx + np.arange(nx - 1)[None]).ravel(); o = mesh(sc, 'far', np.stack([X, Y, Z], 1), np.stack([i, i + 1, i + nx + 1, i + nx], 1), slope=sl, big=0.5 + 0.36 * fbm(X, Y, 900, 5, 0.6, 4), mid=0.5 + 0.36 * fbm(X, Y, 180, 5, 0.6, 1), snow=sn); o.data.materials.append(ground_mat(A, True)); say('all ground', len(M['X']), len(X)); return G, M
# ------------------------------------------------------------------ rock
def rocks(sc, A, G, M):
    """the cutting: scanned rock faces side by side along the left of the road, every one another way round; broken cliffs higher up and below the edge"""
    r = np.random.default_rng(5); C = bpy.data.collections.new('faces'); K = {}
    lod = '1' if not E('LIGHT') else '2'
    for j, (m, p) in enumerate((('mountainside', f'LOD{lod}$'), ('rock_face_01', r'rock_face_01$'), ('mountainside', r'LOD3$'), ('rock_face_02', r'rock_face_02$'))):
        c = bring(A, m, p); o = list(c.objects)[0]; o.name = f'{j}-{m}'; C.objects.link(o); K[j] = o
        for mt in o.data.materials:
            if mt and not mt.get('done'):
                mt['done'] = 1; t = T(mt.node_tree, A)
                for b in [n for n in mt.node_tree.nodes if n.type == 'BSDF_PRINCIPLED']:
                    i = b.inputs['Base Color']; c0 = i.links[0].from_socket; bw = t.n('RGBToBW'); t.l(c0, bw.inputs[0]); t.l(t.mix(1.0, t.mix(0.72, c0, bw.outputs[0]), ROCK, 'MULTIPLY'), i); b.inputs['Specular IOR Level'].default_value = 0.25; haze(t, b, AIRY); e = b.inputs['Emission Strength']; t.l(t.math('ADD', e.links[0].from_socket, 0.006), e)      # (a little light of the sky, even in the deepest cracks)
    P, Q, S, I = [], [], [], []
    def put(j, s, d, z, k, turn=0.0, flip=1, lean=0.0):      # (the photographed face looks to -Y at rest: a quarter turn makes it look at the road)
        p = place(np.array([s]), d)[0]; h = float(road(np.array([s]), 'h')[0][0]); P.append((p[0], p[1], p[2] + z)); Q.append((lean, 0, h - math.pi / 2 + math.pi / 2 + turn)); S.append((k * flip, k, k)); I.append(j)
    s = CUT[0]
    while s < CUT[1] - 4:
        k = r.uniform(0.72, 0.98); e = float(ss(CUT[1], CUT[1] - 14, s)); put(0, s, -HALF - 1.05 - 1.55 * k + r.normal(0, 0.12) - 0.5 * (1 - e), -0.35 - 1.5 * (1 - e) - r.random() * 0.8, k, r.normal(0, 0.13), 1 if r.random() < 0.5 else -1, r.uniform(-0.04, 0.10)); s += 7.6 * k
    s = CUT[0] + 3
    while s < CUT[1] - 3: k = r.uniform(0.55, 1.05); put(1 if r.random() < 0.6 else 3, s, -HALF - 1.0 - 0.95 * k + r.normal(0, 0.1), -0.25 - r.random() * 1.1 * k, k, r.normal(0, 0.25), 1 if r.random() < 0.5 else -1, r.uniform(-0.05, 0.12)); s += r.uniform(5, 13)
    for s, d, k, z in ((58, -10.5, 0.8, 0.2), (77, -12.5, 0.8, -1.3)): put(1 if k < 1 else 0, s, d, z, k, r.normal(0, 0.2), 1 if r.random() < 0.5 else -1)
    i = int(np.argmin([abs(p[1] + 19.8) + 9 * (j != 0) for p, j in zip(P, I)])); P[i] = (P[i][0], P[i][1], P[i][2] - 0.75)      # (its hollow stood on a helmet in the first picture)
    for s, d, z, k, j, turn, flip in FILL: put(j, s, d, z, k, turn, flip)      # (pieces set in the deep joints between two faces, which were black)
    n0 = len(P); up = 0
    while up < 420:      # cliffs broken by the scree, above and (a few) below
        s, d = r.uniform(-45, 330), -r.uniform(16, 230) if r.random() < 0.72 else r.uniform(11, 150)
        k = r.uniform(1.2, 3.8) * (0.55 + 0.45 * min(1, abs(d) / 60)); p = place(np.array([s]), d)[0]; gx, gy, z, sn = [float(q[0]) for q in sample(M, p[:1], p[1:2], 'gx', 'gy', 'Z', 'snow')]
        if sn > 0.3 or fbm(p[:1], p[1:2], 45, 3, 0.5, 6)[0] < -0.05 + 0.1 * r.random(): up += 0.2; continue
        j = 2 if r.random() < 0.7 else 1; zs = r.uniform(0.55, 0.85); P.append((p[0], p[1], z - (0.60 if abs(d) < 90 else 0.42) * (10.3 if j == 2 else 4.9) * k * zs)); Q.append((r.uniform(-0.75, -0.40), 0, math.atan2(gy, gx) - math.pi / 2 + math.pi + r.normal(0, 0.25))); S.append((k * (1.3 if r.random() < 0.5 else -1.3), k, k * zs)); I.append(j); up += 1
    for *q, lean in FILL3: put(*q, lean)
    P[23] = (P[23][0], P[23][1], P[23][2] - 0.50)      # (its foot stood above the ground)
    for q in FILL2: put(*q)      # (seen from the car: a deep joint, and the open end of the cutting)
    P, Q, S, I = map(np.array, (P, Q, S, I)); keep = np.ones(len(P), bool); keep[HANG] = False; P, Q, S, I = P[keep], Q[keep], S[keep], I[keep]; scatter(sc, 'rock', C, P, Q, S, I); say('rock faces', n0, len(P))
ROCK = (0.86, 0.90, 0.97)
FILL = [(-9.5, -4.95, -1.0, 0.82, 0, 0.04, 1), (2.3, -4.95, -0.9, 0.80, 0, -0.05, -1)]
FILL2 = [(0, 21.6, -4.95, -0.9, 0.80, 0.10, 1), (0, 45.0, -7.7, -1.0, 0.85, 0.90, 1), (1, 43.4, -5.7, -0.5, 0.72, 0.60, -1), (1, 22.0, -4.55, -0.2, 0.75, 0.30, 1), (1, 45.8, -5.7, -0.6, 0.62, 1.00, 1), (0, 22.6, -4.45, 0.9, 0.42, 0.45, -1)]      # kind, s, d, z, size, turn, flip
FILL3 = [(0, 48.2, -6.5, -0.8, 0.64, 0.65, 1, -0.28), (0, 52.0, -6.6, -0.9, 0.58, 0.60, -1, -0.40), (0, 55.8, -7.0, -1.0, 0.54, 0.45, 1, -0.50), (0, 60.0, -7.6, -1.1, 0.50, 0.35, -1, -0.55), (0, 47.0, -11.5, 2.6, 0.62, 0.70, 1, -0.35), (0, 52.4, -10.6, 0.9, 0.62, 0.60, 1, -0.45), (1, 57.0, -11.0, 1.0, 0.90, 0.45, -1, -0.50)]      # (rock over the bare step at the end of the cutting: the last second)
HANG = [64]      # (a slab that hung in the air over the crest)
def edge_things(sc, A):
    """plain low stones on the side of the void, wooden poles that show the road under the snow; none where the camera passes"""
    r = np.random.default_rng(8); V, F, n = [], [], 0; g = 6; u = np.linspace(-1, 1, g); qs = []
    for ax in range(3):
        for sg in (-1, 1): a, b = np.meshgrid(u, u, indexing='ij'); q = np.empty((g * g, 3)); q[:, ax] = sg; q[:, (ax + 1) % 3] = a.ravel(); q[:, (ax + 2) % 3] = b.ravel(); f = quads(g, g); qs.append((q, f if sg > 0 else f[:, ::-1]))
    Bv = np.concatenate([q for q, _ in qs]); Bf = np.concatenate([f + i * g * g for i, (_, f) in enumerate(qs)]); Bv = Bv / (np.abs(Bv) ** 12).sum(1, keepdims=True) ** (1 / 12)
    for s in np.concatenate([np.arange(-70, 9, 2.3), np.arange(47, 170, 2.3), np.arange(10.5, 46, 2.3)]):
        q = Bv * np.array([0.21, 0.52, 0.30]) * r.uniform(0.92, 1.08, 3); q = q + Bv * fbm(q[:, 0] * 4 + s, q[:, 1] * 4 + q[:, 2] * 5, 1.0, 3, 0.55, 2)[:, None] * 0.05; h = float(road(np.array([s]), 'h')[0][0]) - math.pi / 2 + r.normal(0, 0.05); c, k = math.cos(h), math.sin(h); p = place(np.array([s + r.normal(0, 0.1)]), HALF + 0.42 + r.normal(0, 0.03))[0]; q = q @ np.array(Euler((r.normal(0, 0.04) + 0.139, r.normal(0, 0.04), h)).to_matrix()).T
        V.append(q + p + [0, 0, 0.12]); F.append(Bf + n); n += len(q)
    o = mesh(sc, 'kerb', np.concatenate(V), np.concatenate(F)); m, nt, b = new_mat('kerb'); t = T(nt, A); P = t.n('TexCoord').outputs['Object']; n1, n2 = t.noise(P, 14, 5, 0.65), t.noise(P, 90, 3, 0.6); t.l(t.mix(t.ramp(n1, 0.35, 0.7), (0.15, 0.145, 0.135), (0.33, 0.32, 0.295)), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.9; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.02; t.l(t.math('ADD', n1, t.math('MULTIPLY', n2, 0.3)), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); o.data.materials.append(m)
    V, F, n = [], [], 0; a = np.linspace(0, 2 * math.pi, 13)[:-1]; ring = np.stack([np.cos(a), np.sin(a)], 1); H = np.array([-0.4, 0.0, 0.7, 1.4, 1.98, 2.0]); W = np.array([0.036, 0.036, 0.034, 0.032, 0.030, 0.0])
    for s, d in [(s, HALF + 0.75) for s in list(np.arange(-62, 6, 11.0)) + list(np.arange(56, 170, 11.0)) + [15.0, 26.0, 36.5, 46.5]] + [(s, -HALF - 0.50) for s in list(np.arange(-56, 170, 11.0))]:
        p = place(np.array([s]), d)[0]; tl = r.normal(0, 0.018, 2); q = np.concatenate([np.concatenate([ring * w + tl * z, np.full((12, 1), z)], 1) for z, w in zip(H, W)]); i = np.arange(12); f = np.concatenate([np.stack([i + 12 * k, (i + 1) % 12 + 12 * k, (i + 1) % 12 + 12 * k + 12, i + 12 * k + 12], 1) for k in range(5)]); V.append(q + p - [0, 0, 0.05]); F.append(f + n); n += len(q)
    o = mesh(sc, 'poles', np.concatenate(V), np.concatenate(F)); m, nt, b = new_mat('pole'); t = T(nt, A); P = t.n('TexCoord').outputs['Object']; mp = t.n('Mapping'); t.l(P, mp.inputs[0]); mp.inputs['Scale'].default_value = (60, 60, 2.5); n1 = t.noise(mp.outputs[0], 1.0, 5, 0.6); t.l(t.mix(t.ramp(n1, 0.35, 0.7), (0.13, 0.105, 0.080), (0.34, 0.30, 0.25)), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.8; o.data.materials.append(m); say('edge')
# ------------------------------------------------------------------ plants and stones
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
def plants(sc, A, G, M):
    """stones of the scree, and the little that grows: short dry tufts here and there"""
    r = np.random.default_rng(11); lt = 0.35 if E('LIGHT') else 1.0; rock = lambda s, d: (d < -HALF - 1.0) & (d > -HALF - 5.5) & (s < CUT[1] - 2)
    def points(n, G, cond):
        x, y = r.uniform(G['xs'][0], G['xs'][-1], n), r.uniform(G['ys'][0], G['ys'][-1], n); z, s, d, sl, gv, sn, b = sample(G, x, y, 'Z', 's', 'd', 'slope', 'gravel', 'snow', 'big'); k = (cond(x, y, s, d, np.abs(d), sl, gv, b) * (1 - 0.93 * ss(0.30, 0.75, sn)) > r.random(n)) & ~((np.abs(d) < HALF + 6) & rock(s, d)); return x[k], y[k], z[k], np.abs(d)[k], s[k]
    g1, bm = bring(A, 'grass_medium_01', r'geonodes_(mid|small)_._LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|small)_.$'); blades(A, g1, 'grass_medium_01', (2.6, 2.3, 1.5), 0.95); blades(A, bm, 'grass_bermuda_01', (1.15, 1.0, 0.62), 0.95)
    st, bo, nb = bring(A, 'namaqualand_rocks_01', r'LOD3$'), bring(A, 'boulder_01', r'LOD1$'), bring(A, 'namaqualand_boulder_04', r'LOD1$'); [soften(q, k, 0.96, far=AIRY) for q, k in ((st, (0.80, 0.78, 0.76)), (bo, (1.05, 1.06, 1.09)), (nb, (0.95, 0.96, 0.99)))]
    c = bpy.data.collections.new('blocks'); [c.objects.link(o) for q in (bo, nb) for o in q.objects]; nc = len(c.objects); tot = 0
    for i, (g, dens, lo, hi, top) in enumerate(((G[0], 42, 0.07, 0.10, 0.9), (G[1], 13.0, 0.17, 0.20, 2.2))):
        ar = (g['xs'][-1] - g['xs'][0]) * (g['ys'][-1] - g['ys'][0]); out = (lambda x, y: 1.0) if i == 0 else (lambda x, y: ~inside(x, y, 0.0, 1))
        x, y, z, ad, s = points(int(ar * dens * lt), g, lambda x, y, s, d, ad, sl, gv, b: ss(HALF + 0.05, HALF + 0.9, ad) * (0.25 + 0.75 * ss(-0.2, 0.25, fbm(x, y, 5, 4, 0.55, 3))) * out(x, y)); n = len(x); sz = np.minimum(hi * r.pareto(2.1, n) + lo, top) * np.where(ad < HALF + 1.0, 0.45, 1.0); scatter(sc, f'stones{i}', st, np.stack([x, y, z - 0.06 * sz], 1), r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, len(st.objects), n)); tot += n
        x, y, z, ad, s = points(int(ar * (0.5 if i == 0 else 0.10)), g, lambda x, y, s, d, ad, sl, gv, b: ss(HALF + 1.6, HALF + 3, ad) * ss(-0.1, 0.25, fbm(x, y, 9, 3, 0.5, 2)) * out(x, y)); n = len(x); sz = np.minimum(0.13 * r.pareto(1.7, n) + 0.10, 0.7 if i == 0 else 1.6); scatter(sc, f'blocks{i}', c, np.stack([x, y, z - 0.10 * sz], 1), r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, nc, n)); tot += n
    x, y, z, ad, s = points(int(1.0e5 * lt), M, lambda x, y, s, d, ad, sl, gv, b: (np.hypot(x, y - 40) < 330) * ~inside(x, y, 1.0) * ss(-0.1, 0.25, fbm(x, y, 30, 4, 0.55, 3))); n = len(x); sz = np.minimum(0.5 * r.pareto(1.9, n) + 0.5, 5.0); scatter(sc, 'blocks2', c, np.stack([x, y, z - 0.15 * sz], 1), r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, nc, n)); say('stones', tot + n)
    for i, (g, dens) in enumerate(((G[0], 26), (G[1], 5))):
        ar = (g['xs'][-1] - g['xs'][0]) * (g['ys'][-1] - g['ys'][0]); out = (lambda x, y: 1.0) if i == 0 else (lambda x, y: ~inside(x, y, 0.0, 1))
        for k, (cc, sc0) in enumerate(((g1, 0.55), (bm, 0.8))): x, y, z, ad, s = points(int(ar * dens * lt), g, lambda x, y, s, d, ad, sl, gv, b: ss(HALF + 0.10, HALF + 0.7, ad) * ss(0.02, 0.30, fbm(x, y, 3.3, 4, 0.55, 4) + 0.35 * (b - 0.5)) * ss(1.1, 0.7, sl) * out(x, y)); n = len(x); scatter(sc, f'tufts{i}{k}', cc, np.stack([x, y, z - 0.01], 1), lie(g, x, y, r), r.uniform(0.6, 1.2, n) * sc0, r.integers(0, len(cc.objects), n)); tot += n
    r = np.random.default_rng(12); g = G[1]; ar = (g['xs'][-1] - g['xs'][0]) * (g['ys'][-1] - g['ys'][0])      # fine scree between the blocks of the last shot (its own dice: nothing else moves)
    x, y, z, ad, s = points(int(ar * 34 * lt), g, lambda x, y, s, d, ad, sl, gv, b: (d < 0) * ss(48, 56, s) * ss(HALF + 1.5, HALF + 4, ad) * ss(60, 35, ad) * (0.2 + 0.8 * ss(-0.15, 0.2, fbm(x, y, 4, 4, 0.6, 7)))); n = len(x); sz = np.minimum(0.07 * r.pareto(2.0, n) + 0.09, 0.8); scatter(sc, 'scree', st, np.stack([x, y, z - 0.05 * sz], 1), r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, len(st.objects), n)); tot += n
    r = np.random.default_rng(13)      # the foot of that rock: scree, blocks and tufts (its own dice: nothing else moves)
    s2, b2 = bring(A, 'namaqualand_rocks_01', r'LOD3$'), bring(A, 'boulder_01', r'LOD1$'); soften(s2, (0.36, 0.38, 0.42), 1.0, far=AIRY); soften(b2, (0.55, 0.58, 0.63), 1.0, far=AIRY)
    end = lambda s, d: (d < 0) * ss(42, 45, s) * ss(70, 62, s) * ss(HALF + 1.0, HALF + 2.2, -d) * ss(26, 18, -d); ar = (g['xs'][-1] - g['xs'][0]) * (g['ys'][-1] - g['ys'][0])
    def on(n): x, y = r.uniform(-32, -2, n), r.uniform(38, 74, n); s, d = near(x, y); u = r.random(n); k = end(s, d) > u; x, y = x[k], y[k]; q = inside(x, y, 0.3, 1); z = np.where(q, sample(G[0], x, y, 'Z')[0], sample(G[1], x, y, 'Z')[0]); sl = np.where(q, sample(G[0], x, y, 'slope')[0], sample(G[1], x, y, 'slope')[0]); return x, y, z, sl
    for nm, cc, dn, lo, hi, top in (('end0', s2, 110, 0.28, 0.32, 2.8), ('end1', b2, 1.2, 0.08, 0.12, 0.45)):
        x, y, z, sl = on(int(30 * 36 * dn * lt)); k = 0.35 + 0.65 * ss(-0.25, 0.2, fbm(x, y, 3.0, 4, 0.6, 7)) > r.random(len(x)); x, y, z = x[k], y[k], z[k]; n = len(x); sz = np.minimum(hi * r.pareto(2.0, n) + lo, top); scatter(sc, nm, cc, np.stack([x, y, z - 0.08 * sz], 1), r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, len(cc.objects), n)); tot += n
    for nm, cc, sc0 in (('end2', g1, 0.55), ('end3', bm, 0.8)):
        x, y, z, sl = on(int(30 * 36 * 16 * lt)); k = ss(0.0, 0.30, fbm(x, y, 2.6, 4, 0.55, 4)) * ss(1.5, 0.9, sl) > r.random(len(x)); x, y, z = x[k], y[k], z[k]; n = len(x); scatter(sc, nm, cc, np.stack([x, y, z - 0.01], 1), lie(G[1], x, y, r), r.uniform(0.6, 1.2, n) * sc0, r.integers(0, len(cc.objects), n)); tot += n
    say('tufts too', tot)
# ------------------------------------------------------------------ camera
def hand(t, a=1.0, o=0): return a * np.array([math.sin(t * 2.1 + o) * 0.5 + math.sin(t * 4.7 + 2 * o + 1) * 0.22 + math.sin(t * 9.1 + o) * 0.06, math.sin(t * 1.7 + 3 + o) * 0.5 + math.sin(t * 5.3 + o) * 0.22 + math.sin(t * 8.3 + 5) * 0.06])
GL = np.linspace(0, 1, 401)
ez = lambda a, b, t: a + (b - a) * (t * t * (3 - 2 * t) * 0.65 + t * 0.35)
def glide(u, r=0.22): m = (GL[1:] + GL[:-1]) / 2; g = np.interp(m, [0, r, 1 - r, 1], [0.12, 1, 1, 0.12]); return float(np.interp(u, GL, np.concatenate([[0], np.cumsum(g)]) / g.sum()))      # slow start, even pace, slow end
LENS = 42.0      # never changes
def shake(t, o=0.0):
    """a car on a rough climb: it rolls softly on its springs, and trembles a little; more when it has to speed up"""
    return (1 + 0.8 * float(smooth(176, 186, t * FPS) - smooth(225, 262, t * FPS))) * (0.60 * math.sin(t * 7.1 + o) * (0.7 + 0.3 * math.sin(t * 1.3 + o)) + 0.40 * math.sin(t * 4.3 + 2 * o + 1) + 0.16 * math.sin(t * 31 + o) * (0.6 + 0.4 * math.sin(t * 2.7 + o)) + 0.10 * math.sin(t * 47 + 3 * o))
def camera(f, k=0.0):
    """picture f (+k) -> where the camera is, where it looks, its lens, what is sharp, its aperture. It stands low at the back of a car that drives in front of them and looks back, always the same lens"""
    f = path.real(f); t = when(f, k); up = np.array([0, 0, 1.0]); st = lambda a, b: float(smooth(a, b, f + k)); W = np.linspace(-0.5, 0.5, 11)
    A, B = (np.mean(ride(np.clip(t + W, -1.9, 15.9), w)['pos'], 0) for w in 'AR'); s, d = path.car(t); c = place(np.array([s]), d)[0] + up * (0.92 + 0.012 * shake(t, 1.0))
    ang = lambda p: math.atan2(p[1] - c[1], p[0] - c[0]); a, b = ang(A), ang(B); b = a + (b - a + math.pi) % (2 * math.pi) - math.pi
    q = 0.50 - 0.10 * st(150, 230); h = a * (1 - q) + b * q + 0.0016 * shake(t, 2.0)      # between the two
    dist = float(np.hypot(*(A - c)[:2])) * (1 - st(130, 200)) + 0; near = float(np.hypot(*(B - c)[:2])); e = st(150, 215); D = near * (1 - e) + float(np.hypot(*(A - c)[:2])) * e
    zt = (B[2] * (1 - e) + A[2] * e) + 0.98; tilt = (zt - c[2]) / D + 0.0020 * shake(t, 3.3); rl = 0.0022 * shake(t, 4.4)
    fd = np.array([math.cos(h), math.sin(h), 0]); x = np.cross(fd, up); y = up; M = np.eye(4); x, y = x * math.cos(rl) + y * math.sin(rl), y * math.cos(rl) - x * math.sin(rl); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, -fd, c
    return M, LENS, D * 1.12, 8.0, tilt * LENS / 36
def bike_matrix(r, j):
    """the bike on the road: turned to where it goes, on the slope, leaning about the line under its tyres"""
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw      # (positive: to the left; the sway is counted to the right, as in the app)
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.012 * (1 - min(1, abs(r['off'][j]) / HALF)); return M
def build(D, A):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; global SUN; SUN = sky(sc, A); make_road(sc, A); G, M = make_ground(sc, A); rocks(sc, A, G, M); edge_things(sc, A)
    if not E('BARE'): plants(sc, A, G, M)
    Z = np.eye(4); Z[1, 3] = -0.09; RR = []
    for who, d, maps in (('A', 'data', 'rider'), ('R', 'data2', 'rider2')):
        R = Rider(f'{D}/{d}', f'{K}/{maps}', 1, dark=who == 'R'); r = ride(path.instants(), who); R.key(R.root, np.array([bike_matrix(r, j) for j in range(len(r['h']))]) @ Z); RR.append(R)
    say('riders')
    cd = bpy.data.cameras.new('camera'); co = bpy.data.objects.new('camera', cd); sc.collection.objects.link(co); sc.camera = co; C = [camera(f, k * path.shut(f)) for f in range(path.N + path.PRE) for k in (-1, 0, 1)]; RR[0].key(co, np.array([c[0] for c in C])); cd.dof.use_dof = True; cd.clip_end = 20000; cd.clip_start = 0.02
    return sc, RR, co, C
def setup(sc, W, H, spp):
    r, c = sc.render, sc.cycles; r.engine = 'CYCLES'; c.device = 'CPU'; r.resolution_x, r.resolution_y = W, H; r.fps = FPS; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = float(E('NOISE', '0.02')); c.adaptive_min_samples = int(E('MINS', '10')); B = int(E('BOUNCE', '3')); c.max_bounces = B + 1; c.diffuse_bounces = B; c.glossy_bounces = 2; c.transmission_bounces = B; c.transparent_max_bounces = int(E('TRANSP', '10')); c.use_light_tree = False; c.use_fast_gi = E('GI', '1') == '1'; c.fast_gi_method = 'REPLACE'; c.ao_bounces_render = 2; sc.world.light_settings.distance = 6;  c.sample_clamp_indirect = 6; c.sample_clamp_direct = 0; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = 0.5
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'; r.use_motion_blur = True; r.motion_blur_shutter = path.SHUT * 2; r.motion_blur_position = 'CENTER'; r.use_persistent_data = True; c.debug_use_spatial_splits = False
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = E('LOOK', 'AgX - Medium High Contrast'); sc.view_settings.exposure = float(E('EXPO', '1.0')); r.image_settings.file_format = 'PNG'; r.image_settings.color_depth = '8'
    n = int(E('THREADS', '0')); r.threads_mode = 'FIXED' if n else 'AUTO'; r.threads = n or r.threads
    if E('CROP'): r.use_border = r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = map(float, E('CROP').split(','))
if __name__ == '__main__':
    D, A, O, fr = sys.argv[1:5]; W, H, spp = map(int, (sys.argv[5:8] + ['960', '540', '32'])[:3]) if len(sys.argv) > 7 else (960, 540, 32)
    F = [int(x) for x in fr.split(',')] if '-' not in fr else list(range(int(fr.split('-')[0]), int(fr.split('-')[1]) + 1)); os.makedirs(O, exist_ok=True); sc, RR, co, C = build(D, A); setup(sc, W, H, spp)
    for m in bpy.data.materials: m.cycles.emission_sampling = 'NONE'      # (the haze is a faint light of every surface: nothing to aim at)
    say('ready')
    for f in F:
        t = time.time(); [R.pose(f) for R in RR]; _, co.data.lens, co.data.dof.focus_distance, co.data.dof.aperture_fstop, co.data.shift_y = C[3 * f + 1]; sc.cycles.seed = f; sc.render.motion_blur_shutter = 2 * path.shut(f); sc.frame_set(f); sc.render.filepath = f'{O}/{f:04d}.png'; bpy.ops.render.render(write_still=True); say('picture', f, round(time.time() - t, 1), 's')
