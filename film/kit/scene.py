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
HAZE = (0.50, 0.62, 0.80)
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
def unspot(a):
    """the photograph holds a reflection of its lens (a red disc with a violet dot) low on a wood: it takes the tone of what is around it"""
    h, w = a.shape[:2]; d = np.array([0.34961265, -0.93402512, 0.07326709]); j, i = int((math.asin(d[2]) / math.pi + 0.5) * h), int((0.5 - math.atan2(d[1], d[0]) / 2 / math.pi) * w) % w; r = int(w / 360 * 3.2); J, I = np.ogrid[-r:r + 1, -r:r + 1]; q = a[j - r:j + r + 1, i - r:i + r + 1]; g = np.hypot(I, J) / (w / 360); ring = np.median(q[(g > 2.4) & (g < 3.2)], 0); k = np.clip((2.3 - g) / 0.5, 0, 1)[..., None]
    a[j - r:j + r + 1, i - r:i + r + 1] = q * (1 - k) + k * np.minimum(q, q.min(2, keepdims=True) / ring.min() * ring); return a
LOW = 30.0      # height of the sun, late in the afternoon (the photograph was taken earlier, at 42 degrees)
def sky(sc, A):
    a = read_hdr(f'{A}/sky_{E("SKY", "2k")}.hdr'); h, w = a.shape[:2]; TURN = 197.9                     # (row 0: straight down; TURN: the sky turned so that the sun stands on the left, a little ahead)
    a = unspot(a); a = np.roll(a, -round(TURN / 360 * w), 1); el = (np.arange(h) + 0.5) / h * math.pi - math.pi / 2; az = -((np.arange(w) + 0.5) / w - 0.5) * 2 * math.pi
    k = max(1, w // 1024); b = a[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3)); L = b.max(2); j, i = np.unravel_index(L.argmax(), L.shape); se, sa = (j + 0.5) / (h // k) * math.pi - math.pi / 2, -((i + 0.5) / (w // k) - 0.5) * 2 * math.pi
    D = np.stack([np.cos(el)[:, None] * np.cos(az)[None], np.cos(el)[:, None] * np.sin(az)[None], np.repeat(np.sin(el)[:, None], w, 1)], -1); sd = np.array([math.cos(se) * math.cos(sa), math.cos(se) * math.sin(sa), math.sin(se)])
    ang = np.degrees(np.arccos(np.clip(D @ sd, -1, 1))); ring = np.median(a[(ang > 6) & (ang < 8)], 0); m = ang < 6; dO = (np.cos(el) * (math.pi / h) * (2 * math.pi / w))[:, None]
    sun = ((np.maximum(a - ring, 0) * m[..., None]) * dO[..., None]).sum((0, 1)); keep = np.where(m[..., None], np.minimum(a, ring * 1.0), a); keep = np.minimum(keep, np.maximum(ring * 6, 1e-3))
    say('sun', np.degrees([se, sa]).round(1), 'irradiance', sun.round(2), 'sky', (keep * np.maximum(D[..., 2:], 0) * dO[..., None]).sum((0, 1)).round(2))
    # the photograph stands in a field: what is below the horizon lights like a green slope, only softly
    lo = keep.reshape(h // k, k, w // k, k, 3).mean((1, 3)); hz = lo.shape[0] // 2
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; t = T(wd.node_tree, A); bg = wd.node_tree.nodes['Background']; lp = t.n('LightPath')
    e1, e2 = t.n('TexEnvironment'), t.n('TexEnvironment'); e1.image, e2.image = put_image('sky', keep), put_image('light', lo); t.l(t.mix(lp.outputs['Is Camera Ray'], e2.outputs[0], e1.outputs[0]), bg.inputs[0]); wd.cycles.sampling_method = 'MANUAL'; wd.cycles.sample_map_resolution = 512
    se = math.radians(LOW); sd = np.array([math.cos(se) * math.cos(sa), math.cos(se) * math.sin(sa), math.sin(se)]); sun = sun * np.array([0.97, 0.89, 0.77])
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
    s = np.concatenate([np.arange(-300, -26, 0.4), np.arange(-26, 118, 0.06), np.arange(118, 470, 0.4)]); d = np.concatenate([np.linspace(-HALF - 0.12, -HALF + 0.1, 6), np.linspace(-HALF + 0.2, HALF - 0.2, 40), np.linspace(HALF - 0.1, HALF + 0.12, 6)]); S, D = np.meshgrid(s, d, indexing='ij'); S, D = S.ravel(), D.ravel()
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
def ground_mat(A, far):
    m, nt, b = new_mat('ground' + ('_far' if far else '')); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; out = nt.nodes['Material Output']
    big, mid = t.attr('big'), t.attr('mid')
    g1, h1 = t.tex('leafy_grass_diff', t.scale(P, 1 / 1.7)), t.tex('leafy_grass_disp', t.scale(P, 1 / 1.7), True); v2 = t.scale(P, 1 / (9.0 if not far else 24.0), 0.7); g2, h2 = t.tex('aerial_grass_rock_diff', v2), t.tex('aerial_grass_rock_disp', v2, True); e1 = t.tex('forrest_ground_01_diff', t.scale(P, 1 / 3.1, 1.2)); v4 = t.scale(P, 1 / (5.5 if not far else 22.0), 2.2); k1, h4 = t.tex('rocky_terrain_02_diff', v4), t.tex('rocky_terrain_02_disp', v4, True)
    col = t.mix(t.ramp(mid, 0.40, 0.62), g1, t.mix(0.35, g1, (0.150, 0.130, 0.045))) if not far else t.mix(0.35, g2, (0.085, 0.105, 0.032))
    if not far: col = t.mix(t.ramp(big, 0.46, 0.66, 0.0, 0.75), col, g2)
    away = t.n('VectorMath', operation='LENGTH'); t.l(P, away.inputs[0]); away = t.ramp(away.outputs['Value'], 60, 110)      # (bare earth across the valley: overgrown, not pale)
    sl = t.attr('slope'); w = t.ramp(t.math('ADD', sl, t.math('MULTIPLY', t.math('SUBTRACT', mid, 0.5), 0.9)), 0.98, 1.3); col = t.mix(t.math('MULTIPLY', w, 0.8 if not far else 0.45), col, t.mix(t.ramp(big, 0.4, 0.6), t.mix(1.0, e1, (0.8, 0.95, 0.6), 'MULTIPLY') if far else t.mix(away, e1, t.mix(1.0, e1, (0.6, 0.75, 0.42), 'MULTIPLY')), t.mix(1.0, k1, (0.50, 0.58, 0.36), 'MULTIPLY') if far else t.mix(away, k1, t.mix(1.0, k1, (0.46, 0.55, 0.33), 'MULTIPLY'))))
    if not far: gr = t.math('MULTIPLY', t.attr('gravel'), t.math('SUBTRACT', 1.0, away)); gc = t.tex('gravel_floor_02_diff', t.scale(P, 1 / 1.6))
    col = t.mix(1.0, col, t.mix(big, (0.30, 0.42, 0.22), (0.50, 0.60, 0.34)) if not far else t.mix(big, (0.14, 0.23, 0.075), (0.24, 0.33, 0.12)), 'MULTIPLY')
    if not far: col = t.mix(gr, col, t.mix(1.0, gc, (0.74, 0.70, 0.64), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.92; b.inputs['Specular IOR Level'].default_value = 0.2 if not far else 0.04
    H = h1 if not far else h2; H = t.mix(w, H, h4); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.05 if not far else 0.6; t.l(H, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    haze(t, b, 7000.0); return m
NEAR = [(-26, 20, -36, 126, 0.16), (-84, 40, 126, 226, 0.45), (-40, 34, -136, -36, 0.45)]      # patches in fine meshes: along the film, then ahead of it and behind it
def inside(x, y, m=0.0): return np.any([(x > a + m) & (x < b - m) & (y > c + m) & (y < d - m) for a, b, c, d, _ in NEAR], 0)
def make_ground(sc, A):
    G = [grid(*q[:4], q[4] * (2 if E('LIGHT') else 1)) for q in NEAR]
    for i, g in enumerate(G):
        o = mesh(sc, f'near{i}', np.stack([g['X'], g['Y'], g['Z']], 1), g['F'], gravel=g['gravel'], slope=g['slope'], big=g['big'], mid=g['mid']); o.data.materials.append(bpy.data.materials.get('ground') or ground_mat(A, False))
    say('near ground', sum(len(g['X']) for g in G))
    M = grid(-420, 420, -400, 480, 2.4); M['Z'][inside(M['X'], M['Y'], 2.0)] -= 1.5; M['Z'][np.abs(M['d']) < HALF + 2.0] -= 0.45; o = mesh(sc, 'mid', np.stack([M['X'], M['Y'], M['Z']], 1), M['F'], gravel=M['gravel'], slope=M['slope'], big=M['big'], mid=M['mid']); o.data.materials.append(bpy.data.materials['ground'])
    F = grid(-1700, 1700, -1700, 1900, 14); hole = (np.abs(F['X']) < 400) & (np.abs(F['Y'] - 40) < 420); F['Z'][hole] -= 12; o = mesh(sc, 'far', np.stack([F['X'], F['Y'], F['Z']], 1), F['F'], slope=F['slope'], big=F['big'], mid=F['mid']); o.data.materials.append(ground_mat(A, True)); say('all ground'); return G, M, F
# ------------------------------------------------------------------ wall of stones
def make_wall(sc, A):
    """dry stones laid in courses, each one a body of its own with worn edges"""
    r = np.random.default_rng(3); V, F, C = [], [], []; nv = 0; g = 7; u = np.linspace(-1, 1, g)
    faces = []
    for ax in range(3):
        for sg in (-1, 1):
            a, b = np.meshgrid(u, u, indexing='ij'); q = np.empty((g * g, 3)); q[:, ax] = sg; q[:, (ax + 1) % 3] = a.ravel(); q[:, (ax + 2) % 3] = b.ravel(); f = quads(g, g); faces.append((q, f if sg > 0 else f[:, ::-1]))
    Qv = np.concatenate([q for q, _ in faces]); Qf = np.concatenate([f + i * g * g for i, (_, f) in enumerate(faces)]); n8 = Qv / (np.abs(Qv) ** 9).sum(1, keepdims=True) ** (1 / 9)   # (a cube with round edges)
    def stone(s, d, z, L, Hh, Dp, up=0.0):
        nonlocal nv
        q = n8 * np.array([L, Dp, Hh]) / 2; o = r.random(3) * 60; k = 5.5; q = q + n8 * (fbm(q[:, 0] * k + o[0] + q[:, 1] * 3, q[:, 2] * k + o[1] + q[:, 1] * 4, 1.0, 4, 0.55, int(o[2]) % 5)[:, None] * 0.055)
        t = r.normal(0, 0.035, 3); q = q @ np.array(Euler(t).to_matrix()).T; S = s + q[:, 0]; p = place(S, d + q[:, 1]); z0, bk = road(S, 'z', 'bank'); p[:, 2] = z0 + bk * HALF + z + q[:, 2]; V.append(p); F.append(Qf + nv); C.append(np.full(len(p), r.random())); nv += len(p)
    for y in range(9):                                                      # (from the foot up, as high as the bank is there)
        s = WALL[0] - 1 + r.random() * 0.3; hh = 0.165 + 0.03 * math.sin(y * 2.1)
        while s < WALL[1] + 1:
            L = r.uniform(0.18, 0.52); zt = -0.16 + (y + 1) * 0.172; H0 = float(wallh(np.array([s + L / 2]))[0])
            if zt < H0 + 0.02 and H0 > 0.10: stone(s + L / 2, WD + 0.10 + r.normal(0, 0.018) + 0.020 * y, zt - hh / 2, L * 0.985, hh * r.uniform(0.95, 1.10), 0.42)
            s += L
    s = WALL[0] - 1
    while s < WALL[1] + 1:                                                  # the flat stones on top
        L = r.uniform(0.45, 0.85); H0 = float(wallh(np.array([s + L / 2]))[0])
        if H0 > 0.10: stone(s + L / 2, WD + 0.24, (math.floor((H0 + 0.02 + 0.16) / 0.172) * 0.172 - 0.16) + 0.045, L * 0.985, 0.11, 0.54)
        s += L
    o = mesh(sc, 'wall', np.concatenate(V), np.concatenate(F), tone=np.concatenate(C), w1=0.5 + 0.36 * fbm(np.concatenate(V)[:, 0] + np.concatenate(V)[:, 2] * 1.3, np.concatenate(V)[:, 1] + np.concatenate(V)[:, 2], 0.33, 5, 0.6, 1), w2=0.5 + 0.36 * fbm(np.concatenate(V)[:, 0] + np.concatenate(V)[:, 2] * 1.3, np.concatenate(V)[:, 1] - np.concatenate(V)[:, 2], 0.13, 4, 0.7, 2), w3=0.5 + 0.36 * fbm(np.concatenate(V)[:, 0] - np.concatenate(V)[:, 2], np.concatenate(V)[:, 1] + np.concatenate(V)[:, 2], 0.6, 4, 0.6, 3)); m, nt, b = new_mat('stone'); t = T(nt, A); P = t.n('TexCoord').outputs['Object']; tone = t.attr('tone')
    x = t.n('TexImage', projection='BOX', projection_blend=0.3); x.image = bpy.data.images.load(f'{A}/tex/rocky_terrain_02_diff.jpg', check_existing=True); t.l(t.scale(P, 0.55), x.inputs[0]); n1, n2 = t.attr('w1'), t.noise(P, 26, 4, 0.62)
    gray = t.n('RGBToBW'); t.l(x.outputs[0], gray.inputs[0]); base = t.mix(tone, (0.125, 0.115, 0.10), (0.28, 0.265, 0.24)); col = t.mix(1.0, base, t.mix(n2, (0.45, 0.45, 0.45), (1.5, 1.5, 1.5)), 'MULTIPLY'); col = t.mix(t.ramp(n1, 0.52, 0.64, 0, 0.55), col, (0.085, 0.082, 0.074)); lic = t.ramp(t.attr('w2'), 0.60, 0.66, 0, 0.7); col = t.mix(lic, col, (0.42, 0.42, 0.34)); col = t.mix(t.ramp(t.attr('w3'), 0.55, 0.7, 0, 0.45), col, (0.075, 0.088, 0.030))
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.9; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.02; t.l(t.math('ADD', n2, t.math('MULTIPLY', n1, 1.5)), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); o.data.materials.append(m); say('wall', len(V), 'stones')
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
    me = bpy.data.meshes.new(name); me.from_pydata(P, [], []); me.attributes.new('rot', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', rot.astype('f4').ravel()); me.attributes.new('scl', 'FLOAT', 'POINT').data.foreach_set('value', scl.astype('f4')); me.attributes.new('idx', 'INT', 'POINT').data.foreach_set('value', idx.astype('i4'))
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); g = bpy.data.node_groups.new(name, 'GeometryNodeTree'); g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    n = lambda k, **p: (lambda x: ([setattr(x, a, v) for a, v in p.items()], x)[1])(g.nodes.new(k)); gi, go, ip, ci = n('NodeGroupInput'), n('NodeGroupOutput'), n('GeometryNodeInstanceOnPoints'), n('GeometryNodeCollectionInfo'); L = g.links.new
    ci.inputs[0].default_value = coll; ci.inputs[1].default_value = True; ci.inputs[2].default_value = True; ip.inputs['Pick Instance'].default_value = True
    def at(nm, ty): x = n('GeometryNodeInputNamedAttribute', data_type=ty); x.inputs[0].default_value = nm; return x.outputs[0]
    e = n('FunctionNodeEulerToRotation'); L(at('rot', 'FLOAT_VECTOR'), e.inputs[0]); L(gi.outputs[0], ip.inputs['Points']); L(ci.outputs[0], ip.inputs['Instance']); L(at('idx', 'INT'), ip.inputs['Instance Index']); L(e.outputs[0], ip.inputs['Rotation']); L(at('scl', 'FLOAT'), ip.inputs['Scale']); L(ip.outputs[0], go.inputs[0]); o.modifiers.new('g', 'NODES').node_group = g; return o
def lie(G, x, y, r, tilt=1.0):
    gx, gy = sample(G, x, y, 'gx', 'gy'); a = r.uniform(0, 2 * math.pi, len(x)); return np.stack([np.arctan(gy) * tilt, -np.arctan(gx) * tilt, a], 1)
def plants(sc, A, G, M, F):
    r = np.random.default_rng(11); lt = 0.35 if E('LIGHT') else 1.0
    G, G1 = G[0], G[1:]; cam = place(np.arange(-10, 95, 1.0), 0)[:, :2]; wood = lambda s, d: np.maximum(ss(5, 9, d) * ss(70, 50, s + 8 * np.sin(d * 0.4)), ss(-5, -9, d) * ss(-2, -14, s))      # (where the undergrowth is in the shade of the trees)
    def points(n, G, cond):
        x, y = r.uniform(G['xs'][0], G['xs'][-1], n), r.uniform(G['ys'][0], G['ys'][-1], n); z, s, d, sl, gv, cut = sample(G, x, y, 'Z', 's', 'd', 'slope', 'gravel', 'cut'); ad = np.abs(d); k = cond(x, y, s, d, ad, sl, gv, cut) > r.random(n); k &= ~((d > WD - 0.30) & (d < WD + 0.62) & (wallh(s) > 0.05)); return x[k], y[k], z[k], ad[k], s[k]
    g1, g2, w1, dn, bm = bring(A, 'grass_medium_01', r'geonodes_(large|mid|small|tall)_._LOD1$'), bring(A, 'grass_medium_02', r'grass_medium_02_[a-e]$'), bring(A, 'weed_plant_02', r'LOD1$'), bring(A, 'dandelion_01', r'_[a-e]_LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|seedling|small)_.$')
    blades(A, g1, 'grass_medium_01', (2.1, 2.9, 1.9), 0.75); blades(A, g2, 'grass_medium_02', (0.36, 0.46, 0.24), 0.85); blades(A, bm, 'grass_bermuda_01', (0.95, 1.05, 0.7), 0.85)
    tuft = lambda x, y: 0.5 + 0.5 * ss(-0.35, 0.35, fbm(x, y, 2.4, 3, 0.5, 3))
    A0 = (G['xs'][-1] - G['xs'][0]) * (G['ys'][-1] - G['ys'][0])
    dist = lambda x, y: np.min(np.hypot(x[:, None] - cam[None, ::4, 0], y[:, None] - cam[None, ::4, 1]), 1)
    grass = lambda near, far: lambda x, y, s, d, ad, sl, gv, cut: tuft(x, y) * ss(HALF + 0.12, HALF + 0.75, ad + 0.25 * fbm(x, y, 0.9, 2, 0.5, 6)) * (1 - 0.5 * ss(0.95, 1.4, sl)) * np.where(dist(x, y) < 9, near, far)
    x, y, z, ad, s = points(int(A0 * 95 * lt), G, grass(1, 0.55)); n = len(x); scatter(sc, 'grass1', g1, np.stack([x, y, z - 0.02], 1), lie(G, x, y, r), r.uniform(0.7, 1.35, n) * (0.55 + 0.45 * ss(HALF + 0.2, HALF + 1.6, ad)), r.integers(0, len(g1.objects), n)); a = n
    x, y, z, ad, s = points(int(A0 * 40 * lt), G, grass(1, 0.6)); n = len(x); scatter(sc, 'grass2', g2, np.stack([x, y, z - 0.02], 1), lie(G, x, y, r, 0.6), r.uniform(0.55, 1.25, n) * (0.5 + 0.5 * ss(HALF + 0.3, HALF + 2.2, ad)), r.integers(0, len(g2.objects), n)); a += n
    x, y, z, ad, s = points(int(A0 * 26 * lt), G, lambda x, y, s, d, ad, sl, gv, cut: ss(HALF + 0.02, HALF + 0.35, ad) * (ad < HALF + 2.0) * ss(-0.1, 0.4, fbm(x, y, 1.3, 3, 0.5, 5))); n = len(x); scatter(sc, 'grass3', bm, np.stack([x, y, z - 0.005], 1), lie(G, x, y, r), r.uniform(0.6, 1.4, n), r.integers(0, len(bm.objects), n)); a += n
    x, y, z, ad, s = points(int(A0 * 3.2 * lt), G, lambda x, y, s, d, ad, sl, gv, cut: ss(HALF + 0.25, HALF + 0.7, ad) * (ad < 11) * ss(0.0, 0.3, fbm(x, y, 3.0, 3, 0.5, 4))); n = len(x); scatter(sc, 'weeds', w1, np.stack([x, y, z], 1), lie(G, x, y, r), r.uniform(0.7, 1.5, n), r.integers(0, len(w1.objects), n))
    x, y, z, ad, s = points(int(A0 * 2.2 * lt), G, lambda x, y, s, d, ad, sl, gv, cut: ss(HALF + 0.35, HALF + 0.9, ad) * (ad < 14) * ss(0.05, 0.3, fbm(x, y, 4.0, 3, 0.5, 7))); n = len(x); scatter(sc, 'dandelions', dn, np.stack([x, y, z], 1), lie(G, x, y, r), r.uniform(0.8, 1.4, n), r.integers(0, len(dn.objects), n)); say('grass', a)
    # stones: small ones on the verge, some blocks on the slope
    st, bo, ms, nb = bring(A, 'namaqualand_rocks_01', r'LOD3$'), bring(A, 'boulder_01', r'LOD1$'), bring(A, 'rock_moss_set_01', r'rock0[1-6]$'), bring(A, 'namaqualand_boulder_04', r'LOD1$')
    x, y, z, ad, s = points(int(A0 * 9 * lt), G, lambda x, y, s, d, ad, sl, gv, cut: ss(HALF - 0.02, HALF + 0.2, ad) * (0.35 * (ad < HALF + 1.2) + 0.05 + 0.5 * ss(0.75, 1.0, sl))); n = len(x); sz = np.minimum(0.10 * r.pareto(2.2, n) + 0.08, 1.1); scatter(sc, 'stones', st, np.stack([x, y, z - 0.012 * sz / 0.2], 1), r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, len(st.objects), n))
    [soften(q, (0.92, 0.90, 0.86), 0.82) for q in (st, bo, nb)]; soften(ms, (0.85, 0.85, 0.82), 0.3); c = bpy.data.collections.new('blocks'); [c.objects.link(o) for q in (bo, ms, nb) for o in q.objects]; names = sorted(o.name for o in c.objects)
    x, y, z, ad, s = points(int(A0 * 0.05), G, lambda x, y, s, d, ad, sl, gv, cut: ss(HALF + 2.2, HALF + 4, ad) * (0.25 + 0.75 * ss(0.0, 0.3, fbm(x, y, 9, 3, 0.5, 2)))); n = len(x); sz = np.minimum(0.16 * r.pareto(1.8, n) + 0.12, 0.85); scatter(sc, 'blocks', c, np.stack([x, y, z - 0.12 * sz], 1), np.stack([r.normal(0, 0.2, n), r.normal(0, 0.2, n), r.uniform(0, 6.28, n)], 1), sz, r.integers(0, len(names), n)); say('blocks', n)
    for j, P1 in enumerate(G1):
        A1 = (P1['xs'][-1] - P1['xs'][0]) * (P1['ys'][-1] - P1['ys'][0]); x, y, z, ad, s = points(int(A1 * 22 * lt), P1, lambda x, y, s, d, ad, sl, gv, cut: tuft(x, y) * ss(HALF + 0.15, HALF + 0.9, ad)); n = len(x); scatter(sc, f'grass5{j}', g1, np.stack([x, y, z - 0.02], 1), lie(P1, x, y, r), r.uniform(0.9, 1.8, n) * (0.55 + 0.45 * ss(HALF + 0.2, HALF + 1.6, ad)), r.integers(0, len(g1.objects), n)); say('grass', n)
    # further away: larger tufts, fewer
    am = 840 ** 2; x, y, z, ad, s = points(int(am * 1.5 * lt), M, lambda x, y, s, d, ad, sl, gv, cut: ss(HALF + 0.4, HALF + 1.4, ad) * ~inside(x, y, 0.4) * (np.hypot(x + 4, y - 60) < 170) * tuft(x, y)); n = len(x); scatter(sc, 'grass4', g1, np.stack([x, y, z - 0.03], 1), lie(M, x, y, r), r.uniform(1.4, 2.8, n), r.integers(0, len(g1.objects), n)); say('far grass', n)
    # conifers: a few near ones, groups on the slopes, a forest on the other side of the valley
    t0, t1 = bring(A, 'fir_sapling_medium', r'_[abc]_LOD0$'), bring(A, 'fir_sapling_medium', r'_[abc]_LOD1$'); soften(t0, (0.80, 0.86, 0.72), far=7000.0); soften(t1, (2.9, 3.0, 1.75), far=7000.0, stands=True)
    X = near_trees(r); z = np.empty(len(X)); z[:] = sample(M, X[:, 0], X[:, 1], 'Z')[0]
    for P1 in [G] + G1: i = (X[:, 0] > P1['xs'][0]) & (X[:, 0] < P1['xs'][-1]) & (X[:, 1] > P1['ys'][0]) & (X[:, 1] < P1['ys'][-1]); z[i] = sample(P1, X[i, 0], X[i, 1], 'Z')[0]
    n = len(X); scatter(sc, 'firs', t0, np.stack([X[:, 0], X[:, 1], z - 0.15], 1), np.stack([r.normal(0, 0.02, n), r.normal(0, 0.02, n), r.uniform(0, 6.28, n)], 1), X[:, 2], np.arange(n) % 3); say('near trees', n)
    x, y, z, ad, s = points(60000, M, lambda x, y, s, d, ad, sl, gv, cut: ~((np.abs(d) < 46) & (s > -70) & (s < 175)) * (ad > 9) * np.where(d > 0, ss(-0.25, 0.0, fbm(x, y, 60, 4, 0.55, 6)), ss(0.0, 0.18, fbm(x, y, 60, 4, 0.55, 6) + 0.25 * ss(-60, -140, d))) * 0.55 * (1 - 0.97 * ss(120, 200, y) * ss(-210, -150, x) * ss(75, 30, x))); n = len(x); scatter(sc, 'forest1', t1, np.stack([x, y, z - 0.3], 1), np.stack([0 * x, 0 * x, r.uniform(0, 6.28, n)], 1), r.uniform(0.8, 1.9, n), r.integers(0, 3, n)); a = n
    x, y, z, ad, s = points(340000 if not E('LIGHT') else 80000, F, lambda x, y, s, d, ad, sl, gv, cut: (np.maximum(np.abs(x) - 5, np.abs(y - 40) - 25) > 412) * np.maximum(ss(-0.26, 0.02, fbm(x, y, 240, 5, 0.55, 5)), 0.10)); n = len(x); scatter(sc, 'forest2', t1, np.stack([x, y, z - 0.5], 1), np.stack([0 * x, 0 * x, r.uniform(0, 6.28, n)], 1), r.uniform(1.3, 2.6, n), r.integers(0, 3, n)); say('trees', a, n)
def near_trees(r):
    """conifers near the road, by place along it (s) and beside it (d): a wood above the wall, a few below the first metres, then meadows with small groups"""
    T = []
    def add(s, d, k, gap=2.6):
        p = place(np.array([s]), d)[0]
        if all((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 > (gap * (k + q[2]) / 2) ** 2 for q in T): T.append((p[0], p[1], k))
    for s in np.arange(-66, 64, 1.7): add(s + r.normal(0, 0.7), 6.6 + r.random() * 2.4, r.uniform(0.45, 0.95))
    for _ in range(900):
        s, d = r.uniform(-70, 74), r.uniform(9, 46); add(s, d, r.uniform(0.7, 1.35), 3.0)
    for _ in range(300):
        s, d = r.uniform(-70, -6), -r.uniform(6.5, 46); add(s, d, r.uniform(0.6, 1.25), 3.2)
    for s, d, k in ((1.5, -8.5, 0.7), (6.5, -11.5, 0.95), (13, -16, 0.8), (31, -21, 0.7), (35, -24, 0.95), (39, -20.5, 0.6), (74, 13, 0.7), (79, 16, 1.0), (76, 20, 0.9), (92, 9.5, 0.6), (108, 14, 0.95), (112, 11, 0.7), (115, 17, 1.1), (150, 21, 0.9), (155, 18, 0.7), (96, -27, 0.8), (101, -30, 1.0), (104, -25, 0.65), (128, -36, 0.9), (133, -39, 1.1)): add(s, d, k)
    for _ in range(420):
        s, d = r.uniform(76, 118), r.uniform(26, 46); add(s, d, r.uniform(0.7, 1.3), 3.0)
    return np.array(T)
# ------------------------------------------------------------------ camera
def hand(t, a=1.0, o=0): return a * np.array([math.sin(t * 2.1 + o) * 0.5 + math.sin(t * 4.7 + 2 * o + 1) * 0.22 + math.sin(t * 9.1 + o) * 0.06, math.sin(t * 1.7 + 3 + o) * 0.5 + math.sin(t * 5.3 + o) * 0.22 + math.sin(t * 8.3 + 5) * 0.06])
GL = np.linspace(0, 1, 401)
ez = lambda a, b, t: a + (b - a) * (t * t * (3 - 2 * t) * 0.65 + t * 0.35)
def glide(u, r=0.22): m = (GL[1:] + GL[:-1]) / 2; g = np.interp(m, [0, r, 1 - r, 1], [0.12, 1, 1, 0.12]); return float(np.interp(u, GL, np.concatenate([[0], np.cumsum(g)]) / g.sum()))      # slow start, even pace, slow end
def camera(f, k=0.0):
    """picture f (+k) -> where the camera is, where it looks, its lens, what is sharp, its aperture"""
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; up = np.array([0, 0, 1.0]); hw = hand(t)
    W = np.linspace(-0.4, 0.4, 9); A, B = (np.mean(ride(t + W, w)['pos'], 0) for w in 'AR'); sa = float(ride(np.array([t]))['s'][0]); h, g = road(sa, 'h', 'g'); fw, rt = np.array([math.cos(h), math.sin(h), g]), np.array([math.sin(h), -math.cos(h), 0]); st = lambda a, b: float(smooth(a, b, u))
    at = lambda p, b, dist, z, o=0.0: p + fw * o + dist * (fw * math.cos(math.radians(b)) + rt * math.sin(math.radians(b))) + up * z      # b: degrees to the right of where they go
    e = glide(u); m = lambda a, b, e=e: a + (b - a) * e
    if i == 0:      # low in front of the two, moving back with them, from the one who leads to the one who waits behind him
        c = B + fw * m(3.7, 2.65) + rt * m(-0.95, -1.80) + up * m(0.62, 1.04); q = st(0.02, 0.62); a = (B + up * 0.90) * (1 - q) + (A + fw * 0.15 + up * 0.98) * q; lens = m(33, 48); focus = (B + up * 1.1 + fw * 0.2) * (1 - q) + (A + up * 1.1 + fw * 0.3) * q; fst = 4.0; w = 0.012
    elif i == 1:    # at the height of the pedals, from the rear wheel to the front wheel
        c = at(A, m(-112, -58), m(2.35, 2.0), m(0.40, 0.52)); a = A + fw * m(-0.05, 0.42) + up * m(0.58, 0.64); lens = m(38, 40); focus = A + fw * m(0, 0.3) - rt * 0.08 + up * 0.5; fst = 4.0; w = 0.010
    elif i == 2:    # beside them, then round to the front of the one who goes away
        q = st(0.0, 0.42); p = (A * 0.55 + B * 0.45) * (1 - q) + A * q; c = at(p, m(-97, -46), m(4.7, 3.8), m(0.80, 1.08)); a = p + fw * m(-0.1, 0.1) + up * m(0.84, 0.94); lens = m(33, 45); focus = A - rt * 0.1 + up * 1.0 + fw * 0.2 * e; fst = 4.0; w = 0.014
    else:           # over the shoulder of the one who stays, past him and up: the other one is alone
        q = glide(u, 0.35); c = B + fw * m(-2.35, 3.2, q) + rt * m(-0.35, -1.15, q) + up * m(1.72, 3.7, q ** 1.2); a = A + fw * m(0.5, 6.0, q) + up * m(0.95, 2.6, q) + rt * m(0.35, -0.6, q); lens = m(30, 33, q); focus = A + up * 0.9; fst = 5.6; w = 0.010
    sd = np.cross(a - c, up); sd /= np.linalg.norm(sd); D = np.linalg.norm(a - c); c = c + sd * hw[0] * w + up * hw[1] * w; a = a + (sd * hw[1] * 0.9 + up * hw[0]) * 0.006 * D
    M = np.eye(4); fd = (a - c) / np.linalg.norm(a - c); rl = 0.008 * math.sin(t * 1.3); x = np.cross(fd, up); x /= np.linalg.norm(x); y = np.cross(x, fd); x, y = x * math.cos(rl) + y * math.sin(rl), y * math.cos(rl) - x * math.sin(rl); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, -fd, c
    return M, lens, float((focus - c) @ fd), fst
def bike_matrix(r, j):
    """the bike on the road: turned to where it goes, on the slope, leaning about the line under its tyres"""
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw      # (positive: to the left; the sway is counted to the right, as in the app)
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.012 * (1 - min(1, abs(r['off'][j]) / HALF)); return M
def build(D, A):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; global SUN; SUN = sky(sc, A); make_road(sc, A); G, M, F = make_ground(sc, A); make_wall(sc, A)
    if not E('BARE'): plants(sc, A, G, M, F)
    Z = np.eye(4); Z[1, 3] = -0.09; RR = []
    for who, d, maps in (('A', 'data', 'rider'), ('R', 'data2', 'rider2')):
        R = Rider(f'{D}/{d}', f'{K}/{maps}', 1, dark=who == 'R'); r = ride(path.instants(), who); R.key(R.root, np.array([bike_matrix(r, j) for j in range(len(r['h']))]) @ Z); RR.append(R)
    say('riders')
    cd = bpy.data.cameras.new('camera'); co = bpy.data.objects.new('camera', cd); sc.collection.objects.link(co); sc.camera = co; C = [camera(f, k * path.shut(f)) for f in range(path.N) for k in (-1, 0, 1)]; RR[0].key(co, np.array([c[0] for c in C])); cd.dof.use_dof = True; cd.clip_end = 9000; cd.clip_start = 0.02
    return sc, RR, co, C
def setup(sc, W, H, spp):
    r, c = sc.render, sc.cycles; r.engine = 'CYCLES'; c.device = 'CPU'; r.resolution_x, r.resolution_y = W, H; r.fps = FPS; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = float(E('NOISE', '0.02')); c.adaptive_min_samples = int(E('MINS', '10')); B = int(E('BOUNCE', '3')); c.max_bounces = B + 1; c.diffuse_bounces = B; c.glossy_bounces = 2; c.transmission_bounces = B; c.transparent_max_bounces = int(E('TRANSP', '10')); c.use_light_tree = False; c.use_fast_gi = E('GI', '1') == '1'; c.fast_gi_method = 'REPLACE'; c.ao_bounces_render = 2; sc.world.light_settings.distance = 6;  c.sample_clamp_indirect = 6; c.sample_clamp_direct = 0; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = 0.5
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'; r.use_motion_blur = True; r.motion_blur_shutter = path.SHUT * 2; r.motion_blur_position = 'CENTER'; r.use_persistent_data = True; c.debug_use_spatial_splits = False
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = E('LOOK', 'AgX - Medium High Contrast'); sc.view_settings.exposure = float(E('EXPO', '0')); r.image_settings.file_format = 'PNG'; r.image_settings.color_depth = '8'
    n = int(E('THREADS', '0')); r.threads_mode = 'FIXED' if n else 'AUTO'; r.threads = n or r.threads
    if E('CROP'): r.use_border = r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = map(float, E('CROP').split(','))
if __name__ == '__main__':
    D, A, O, fr = sys.argv[1:5]; W, H, spp = map(int, (sys.argv[5:8] + ['960', '540', '32'])[:3]) if len(sys.argv) > 7 else (960, 540, 32)
    F = [int(x) for x in fr.split(',')] if '-' not in fr else list(range(int(fr.split('-')[0]), int(fr.split('-')[1]) + 1)); os.makedirs(O, exist_ok=True); sc, RR, co, C = build(D, A); setup(sc, W, H, spp)
    for m in bpy.data.materials: m.cycles.emission_sampling = 'NONE'      # (the haze is a faint light of every surface: nothing to aim at)
    say('ready')
    for f in F:
        t = time.time(); [R.pose(f) for R in RR]; _, co.data.lens, co.data.dof.focus_distance, co.data.dof.aperture_fstop = C[3 * f + 1]; sc.cycles.seed = f; sc.render.motion_blur_shutter = 2 * path.shut(f); sc.frame_set(f); sc.render.filepath = f'{O}/{f:04d}.png'; bpy.ops.render.render(write_still=True); say('picture', f, round(time.time() - t, 1), 's')
