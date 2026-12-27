"""The whole scene, and the pictures of it.
  python scene.py <data> <assets> <out> <frames: 12,40 or 0-44> [W H samples] ; env: SKY=8k CROP=x0,x1,y0,y1 LIGHT=1 BARE=1 THREADS"""
import sys, os, math, time, re, json, numpy as np
K = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, K)
import bpy; from mathutils import Matrix, Vector, Euler
import path, land, stones; from path import place, road, ride, ROAD, FPS, SHOTS, V0, when, smooth; from land import *; from rider import Rider, curves; from riders import LOOKS; from crops import *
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
# ------------------------------------------------------------------ the air
AIRY = 3800.0      # damp air: how far one sees
def air(t, b):
    """the air between the eye and what is far; its colour is that of the sky low down in the same direction"""
    lp, cam, geo = t.n('LightPath'), t.n('CameraData'), t.n('NewGeometry'); i = t.n('SeparateXYZ'); t.l(geo.outputs['Incoming'], i.inputs[0]); f = t.math('MULTIPLY', t.math('SUBTRACT', 1.0, t.math('POWER', 2.718, t.math('DIVIDE', cam.outputs['View Distance'], -AIRY))), lp.outputs['Is Camera Ray']); q = t.n('CombineXYZ'); t.l(t.math('MULTIPLY', i.outputs[0], -1.0), q.inputs[0]); t.l(t.math('MULTIPLY', i.outputs[1], -1.0), q.inputs[1]); q.inputs[2].default_value = 0.05
    e = t.n('TexEnvironment'); e.image = bpy.data.images['air']; t.l(q.outputs[0], e.inputs[0]); s = b.inputs['Base Color']; src = s.links[0].from_socket if s.links else tuple(s.default_value); t.l(t.mix(f, src, (0, 0, 0)), s); t.l(e.outputs[0], b.inputs['Emission Color']); t.l(f, b.inputs['Emission Strength']); return f
# ------------------------------------------------------------------ sky
def read_hdr(f):
    im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; w, h = im.size; a = np.empty(w * h * 4, 'f4'); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[..., :3]
def put_image(n, a):
    h, w = a.shape[:2]; im = bpy.data.images.new(n, w, h, float_buffer=True, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1), 'f4')], 2).astype('f4').ravel()); im.update(); im.pack(); return im
TURN = float(E('TURN', '150'))      # which part of the clouds stands in front of them
def sky(sc, A):
    """a low ceiling of rain clouds; no sun, only a brighter place"""
    a = read_hdr(f'{A}/sky_{E("SKY", "2k")}.hdr'); h, w = a.shape[:2]; a = np.roll(a, round(TURN / 360 * w), 1); el = (np.arange(h) + 0.5) / h * math.pi - math.pi / 2; k = max(1, w // 1024); dO = (np.cos(el) * (math.pi / h) * (2 * math.pi / w))[:, None]; E0 = (a * np.maximum(np.sin(el), 0)[:, None, None] * dO[..., None]).sum((0, 1)); a = a / E0.mean(); E0 = E0 / E0.mean(); say('sky on flat ground', E0.round(2), 'brightest', a.max().round(1))
    keep = a.copy(); keep[:h // 2] = E0 * np.array([0.115, 0.095, 0.072]) / math.pi; j = h // 2; keep[j - int(h * 5 / 180):j] = keep[j + 2:j + 5].mean(0)[None] * 0.9; lo = keep.reshape(h // k, k, w // k, k, 3).mean((1, 3)); n = lo.shape[0]
    band = lo[n // 2 + n // 180:n // 2 + n * 5 // 180].mean(0); g = np.exp(-0.5 * (np.arange(-120, 121) / 30) ** 2); g /= g.sum(); band = np.stack([np.convolve(np.concatenate([band] * 3)[:, c], g, 'same') for c in range(3)], 1)[len(band):2 * len(band)]; put_image('air', np.repeat(band[None] * 0.86, 8, 0))
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; t = T(wd.node_tree, A); bg = wd.node_tree.nodes['Background']; lp = t.n('LightPath'); e1, e2 = t.n('TexEnvironment'), t.n('TexEnvironment'); e1.image, e2.image = put_image('sky', keep), put_image('light', lo); t.l(t.mix(lp.outputs['Is Camera Ray'], e2.outputs[0], e1.outputs[0]), bg.inputs[0]); wd.cycles.sampling_method = 'MANUAL'; wd.cycles.sample_map_resolution = 512
# ------------------------------------------------------------------ road
def mesh(sc, n, v, f, uv=None, **at):
    me = bpy.data.meshes.new(n); me.from_pydata(v, [], np.asarray(f).tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    if uv is not None: me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.asarray(uv)[np.asarray(f).ravel()].astype('f4').ravel())
    for k, a in at.items(): me.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(a, 'f4'))
    o = bpy.data.objects.new(n, me); sc.collection.objects.link(o); return o
def quads(a, b): i = (np.arange(a - 1)[:, None] * b + np.arange(b - 1)[None]).ravel(); return np.stack([i, i + 1, i + b + 1, i + b], 1)
def box(t, A, name, size, vec=None, data=False):
    x = t.n('TexImage', projection='BOX', projection_blend=0.3); x.image = bpy.data.images.load(f'{A}/tex/{name}.jpg', check_existing=True); x.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; t.l(t.scale(vec or t.n('NewGeometry').outputs['Position'], 1 / size), x.inputs[0]); return x.outputs[0]
def stone_mat(A):
    """hard grey and brown stone, polished by wheels, wet; mud in its grain and on its sides"""
    m, nt, b = new_mat('stone'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; oi = t.n('ObjectInfo'); rnd = oi.outputs['Random']; ob = t.n('TexCoord').outputs['Object']; oz = t.n('SeparateXYZ'); t.l(ob, oz.inputs[0]); up = oz.outputs[2]
    grain = box(t, A, 'snow_floor_diff', 0.42); bw = t.n('RGBToBW'); t.l(grain, bw.inputs[0]); gr = t.ramp(bw.outputs[0], 0.10, 0.36, 0.55, 1.35); tone = t.mix(t.ramp(rnd, 0.0, 1.0), (0.062, 0.060, 0.060), (0.165, 0.150, 0.132)); warm = t.math('FRACT', t.math('MULTIPLY', rnd, 7.31)); tone = t.mix(t.ramp(warm, 0.70, 0.80), tone, (0.150, 0.105, 0.078)); n1, n2 = t.noise(P, 9.0, 5, 0.62), t.noise(P, 2.1, 3, 0.6)
    x = t.n('Mix', data_type='RGBA', blend_type='MULTIPLY'); x.inputs[0].default_value = 1.0; sc = t.n('CombineColor'); [t.l(gr, q) for q in sc.inputs]; t.l(tone, x.inputs[6]); t.l(sc.outputs[0], x.inputs[7]); col = x.outputs[2]
    mud = t.math('MAXIMUM', t.ramp(up, 0.62, 0.15), t.math('MULTIPLY', t.ramp(t.math('ADD', n1, t.math('MULTIPLY', n2, 0.7)), 0.90, 1.06), 0.80)); col = t.mix(mud, col, t.mix(n1, (0.050, 0.036, 0.024), (0.105, 0.078, 0.054))); wet = t.ramp(t.math('ADD', n2, t.math('MULTIPLY', n1, 0.35)), 0.40, 0.68); t.l(col, b.inputs['Base Color']); t.l(t.mix(wet, (0.42, 0.42, 0.42), (0.13, 0.13, 0.13)), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.5; b.inputs['Coat Weight'].default_value = 0.6; b.inputs['Coat Roughness'].default_value = 0.10; b.inputs['Coat IOR'].default_value = 1.33
    bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.0035; t.l(t.math('ADD', t.noise(P, 38, 5, 0.65), t.math('MULTIPLY', gr, 0.25)), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); air(t, b); return m
def soil_mat(A, name, size, dark, light, wet=0.3, bump=0.03, far=False):
    m, nt, b = new_mat(name); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; c, h = box(t, A, 'brown_mud_03_diff', size), box(t, A, 'brown_mud_03_disp', size, None, True); n1, n2 = t.noise(P, 0.9 if not far else 0.04, 4, 0.6), t.noise(P, 0.11 if not far else 0.011, 3, 0.55); col = t.mix(1.0, c, t.mix(t.ramp(t.math('ADD', t.math('MULTIPLY', n1, 0.5), t.math('MULTIPLY', n2, 0.5)), 0.38, 0.62), dark, light), 'MULTIPLY')
    if far: tn = t.n('Attribute', attribute_name='tint').outputs['Color']; col = t.mix(1.0, tn, t.mix(n1, (0.7, 0.7, 0.7), (1.3, 1.3, 1.3)), 'MULTIPLY')
    t.l(col, b.inputs['Base Color']); w = t.ramp(t.math('ADD', t.math('MULTIPLY', n1, 0.6), t.math('MULTIPLY', t.math('SUBTRACT', 1.0, h), 0.5)), 0.52, 0.74); t.l(t.mix(t.math('MULTIPLY', w, wet), (0.78, 0.78, 0.78), (0.16, 0.16, 0.16)), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.4; bp = t.n('Bump'); bp.inputs['Distance'].default_value = bump; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); air(t, b); return m
def make_lane(sc, A):
    sm = stone_mat(A); C = variants('sett', [sett(np.random.default_rng(700 + i), i) for i in range(12)], sm); q = stones.STONE; s, d = q['s'], q['d']; ok = (s > -45) & (s < 330) if not E('LIGHT') else (s > -10) & (s < 160); i = np.nonzero(ok)[0]; s, d = s[i], d[i]; p = place(s, d); h, g = road(s, 'h', 'g')
    top = q['z'][i]; p[:, 2] += top - 0.082 + 0.004; rot = np.stack([g + q['ty'][i], -q['tx'][i] - 0.15 * d / HALF ** 2, h - math.pi / 2 + q['turn'][i]], 1); scatter(sc, 'stones', C, p, rot, np.stack([q['w'][i] / 2, q['l'][i] / 2, np.full(len(i), 0.082)], 1), q['pick'][i]); say('stones', len(i))
    # the earth: fine along the film, then in larger and larger sheets
    c = 2 if E('LIGHT') else 1; a = np.arange(-HALF - 1.0, HALF + 1.001, 0.05 * c); o = lambda n, s, d, m: (lambda r: (mesh(sc, n, r[0], r[1]).data.materials.append(m), r)[1])(sheet(s, d)); mud = soil_mat(A, 'mud', 1.5, (0.42, 0.35, 0.28), (0.72, 0.62, 0.52), 0.95, 0.012); fl = soil_mat(A, 'ploughed', 2.6, (0.36, 0.28, 0.215), (0.70, 0.56, 0.44), 0.55, 0.035); fr = soil_mat(A, 'harrowed', 2.2, (0.42, 0.33, 0.255), (0.78, 0.64, 0.50), 0.5, 0.025)
    o('lane', np.arange(-45, 190, 0.05 * c), a, mud); o('lane2', np.concatenate([np.arange(-460, -44, 1.0)]), a[::3], mud); o('lane3', np.arange(189, 900, 1.0), a[::3], mud); w = np.concatenate([np.arange(HALF + 0.98, 9, 0.075 * c), np.arange(9, 22, 0.12 * c), np.geomspace(22, 60, 40)])
    for sg, m in ((-1, fl), (1, fr)): n = 'l' if sg < 0 else 'r'; o('field_' + n, np.arange(-45, 190, 0.11 * c), np.sort(sg * w), m); v = np.concatenate([np.arange(HALF + 0.98, 6, 0.25), np.geomspace(6, 60, 60)]); o('field2_' + n, np.arange(-460, -44, 0.9), np.sort(sg * v), m); o('field3_' + n, np.arange(189, 700, 0.9), np.sort(sg * v), m); o('field4_' + n, np.arange(-460, 700, 4.0), np.sort(sg * np.linspace(59.5, 215, 50)), m)
    X = np.arange(-7000, 7001, 35.0); X, Y = np.meshgrid(X, X); X, Y = X.ravel(), Y.ravel(); near = (np.abs(X) < 260) & (Y > -420) & (Y < 640); z = np.interp(Y, ROAD['y'], ROAD['z']) * ss(900, 300, np.abs(X)) - 0.6 + 5.0 * fbm(X, Y, 1300, 3, 0.5, 2) * ss(250, 900, np.hypot(X, Y - 100)) + 26 * ss(2500, 6500, np.hypot(X, Y)) - 5.0 * near; n = 401; i = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)[None]).ravel(); f = mesh(sc, 'far', np.stack([X, Y, z], 1), np.stack([i, i + 1, i + n + 1, i + n], 1))
    r = np.random.default_rng(4); from scipy.spatial import cKDTree; gx, gy = np.meshgrid(np.arange(-7000, 7001, 380.0), np.arange(-7000, 7001, 380.0)); pt = np.stack([gx.ravel(), gy.ravel()], 1) + r.uniform(-150, 150, (gx.size, 2)); k = r.choice(5, len(pt), p=[.38, .22, .2, .12, .08]); T5 = np.array([(0.075, 0.053, 0.037), (0.095, 0.070, 0.048), (0.055, 0.078, 0.028), (0.115, 0.098, 0.062), (0.045, 0.040, 0.030)]); c5 = T5[k[cKDTree(pt).query(np.stack([X, Y], 1))[1]]]
    f.data.attributes.new('tint', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.concatenate([c5, np.ones((len(c5), 1))], 1).astype('f4').ravel()); f.data.materials.append(soil_mat(A, 'plain', 9, (1, 1, 1), (1, 1, 1), 0.2, 0.3, True)); say('ground')
def waters(sc, A):
    """still water: brown, and the sky in it; small rings run on it where the drops fall"""
    m, nt, b = new_mat('water'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; t.l(t.mix(t.noise(P, 1.6, 3), (0.050, 0.037, 0.025), (0.090, 0.068, 0.047)), b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.025; b.inputs['IOR'].default_value = 1.333; b.inputs['Specular IOR Level'].default_value = 0.5; bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.0012; t.l(t.noise(t.scale(P, 1.0), 16, 3, 0.55), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); air(t, b); V, F, n = [], [], 0
    a = np.arange(40) * 2 * math.pi / 40; wet = []
    def plate(s, d, ls, ld, most):
        """as high as the lowest place of its rim lets it stand: it never hangs over the ground"""
        nonlocal n; g = float(road(np.array([s]), 'g')[0][0]); wob = 1 + 0.10 * np.sin(2 * a + s) + 0.07 * np.sin(3 * a + 2 * s); S_, D_ = s + np.cos(a) * ls * wob, d + np.sin(a) * ld * wob; H = height(S_, D_); lev = min(float(H.min()) - 0.003, most); depth = lev - float(height(np.array([s]), np.array([d]))[0]); wet.append(depth)
        if depth < 0.006: return
        P = place(S_, D_); P[:, 2] = place(np.array([s]), d)[0][2] + g * (S_ - s) + lev; V.append(P); F.append(np.stack([np.full(38, 0), np.arange(1, 39), np.arange(2, 40)], 1)[:, ::-1] + n); n += 40
    for s, d, ls, ld, z in stones.water():
        for k in (1.45, 1.35, 1.25, 1.15, 1.05, 0.95):      # the widest that holds enough water
            m0 = len(wet); plate(s, d, ls * k, ld * k, z)
            if wet[-1] > 0.030 or k == 0.95: break
            if wet[-1] >= 0.006: V.pop(); F.pop(); n -= 40
    say('pools, depth (cm)', (np.array(wet)[-len(stones.POOLS):][:20] * 100).round(1), 'median', round(float(np.median(wet)) * 100, 1)); r = np.random.default_rng(31)      # in the ditch and in the furrows
    for i in range(150):
        s, sg = r.uniform(-60, 420), r.choice([-1, 1]); ditch = r.random() < 0.35; d = sg * (BANK + 1.35 if ditch else FIELD + r.uniform(1.5, 40)); l, w = (r.uniform(1.2, 3), 0.40) if ditch else (r.uniform(1.0, 3.5), r.uniform(0.5, 1.3)); q = np.linspace(-3, 3, 13); H = height(s + q, np.full(13, d)) if ditch else height(np.full(13, s), d + q * 0.6); s = s + q[H.argmin()] if ditch else s; d = d if ditch else d + q[H.argmin()] * 0.6; plate(s, d, l, w if ditch else 0.24, 9.0)
    mesh(sc, 'water', np.concatenate(V), np.concatenate(F)).data.materials.append(m); say('water')
# ------------------------------------------------------------------ what stands and grows
def bring(A, model, pattern):
    """objects of a model whose name fits, brought to the origin, in a collection of their own"""
    with bpy.data.libraries.load(f'{A}/{model}/{model}.blend') as (a, b): b.objects = [n for n in a.objects if re.search(pattern, n)]
    c = bpy.data.collections.new(f'{model}:{pattern}')
    for i, o in enumerate(sorted((o for o in b.objects if o), key=lambda o: o.name)):
        o.modifiers.clear(); o.location = (0, 0, 0); o.name = f'{i:02d}-{o.name}'; c.objects.link(o)
    return c
def blades(A, c, model, gain, dry):
    """leaves of grass: the light passes through them; dry patches here and there"""
    d = f'{A}/{model}/textures/{model}_'; m, nt, b = new_mat('blades_' + model); t = T(nt, A); out = nt.nodes['Material Output']
    def im(n, data): x = t.n('TexImage'); f = d + n + '_1k.png'; f = f if os.path.exists(f) else d + n + '_1k.jpg'; x.image = bpy.data.images.load(f, check_existing=True); x.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return x.outputs[0]
    P = t.n('NewGeometry').outputs['Position']; n1, n2 = t.noise(P, 0.55, 2, 0.6), t.n('ObjectInfo').outputs['Random']
    col = t.mix(1.0, im('diff', False), t.mix(n2, tuple(g * 0.72 for g in gain), tuple(g * 1.30 for g in gain)), 'MULTIPLY'); gb = t.n('RGBToBW'); t.l(col, gb.inputs[0]); col = t.mix(t.ramp(n1, 0.42, 0.68, 0.0, dry), col, t.mix(1.0, gb.outputs[0], (1.75, 1.32, 0.52), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.55; b.inputs['Specular IOR Level'].default_value = 0.22; tr = t.n('BsdfTranslucent'); t.l(t.mix(1.0, col, (1.25, 1.35, 0.60), 'MULTIPLY'), tr.inputs[0]); mx = t.n('MixShader'); mx.inputs[0].default_value = 0.38; t.l(b.outputs[0], mx.inputs[1]); t.l(tr.outputs[0], mx.inputs[2])
    tp = t.n('BsdfTransparent'); m2 = t.n('MixShader'); t.l(im('alpha', True), m2.inputs[0]); air(t, b); air(t, b); t.l(tp.outputs[0], m2.inputs[1]); t.l(mx.outputs[0], m2.inputs[2]); t.l(m2.outputs[0], out.inputs[0])
    for o in c.objects:
        for i in range(len(o.data.materials)): o.data.materials[i] = m
def scatter(sc, name, coll, P, rot, scl, idx):
    me = bpy.data.meshes.new(name); me.from_pydata(P, [], []); me.attributes.new('rot', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', rot.astype('f4').ravel()); scl = np.asarray(scl); scl = scl if scl.ndim == 2 else np.repeat(scl[:, None], 3, 1); me.attributes.new('scl', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', scl.astype('f4').ravel()); me.attributes.new('idx', 'INT', 'POINT').data.foreach_set('value', idx.astype('i4'))
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); g = bpy.data.node_groups.new(name, 'GeometryNodeTree'); g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    n = lambda k, **p: (lambda x: ([setattr(x, a, v) for a, v in p.items()], x)[1])(g.nodes.new(k)); gi, go, ip, ci = n('NodeGroupInput'), n('NodeGroupOutput'), n('GeometryNodeInstanceOnPoints'), n('GeometryNodeCollectionInfo'); L = g.links.new
    ci.inputs[0].default_value = coll; ci.inputs[1].default_value = True; ci.inputs[2].default_value = True; ip.inputs['Pick Instance'].default_value = True
    def at(nm, ty): x = n('GeometryNodeInputNamedAttribute', data_type=ty); x.inputs[0].default_value = nm; return x.outputs[0]
    e = n('FunctionNodeEulerToRotation'); L(at('rot', 'FLOAT_VECTOR'), e.inputs[0]); L(gi.outputs[0], ip.inputs['Points']); L(ci.outputs[0], ip.inputs['Instance']); L(at('idx', 'INT'), ip.inputs['Instance Index']); L(e.outputs[0], ip.inputs['Rotation']); L(at('scl', 'FLOAT_VECTOR'), ip.inputs['Scale']); L(ip.outputs[0], go.inputs[0]); o.modifiers.new('g', 'NODES').node_group = g; return o
def plain_mat(name, col, rough=0.9, through=0.0, tint=None, attr=None, spread=0.3):
    """leaves, stalks, petals: a colour (or one for each value of the attribute `part`), another shade for each plant, the light passes through"""
    m, nt, b = new_mat(name); t = T(nt, ''); rnd = t.n('ObjectInfo').outputs['Random']; c = t.n('Attribute', attribute_name='col').outputs['Color'] if attr else col
    c = t.mix(1.0, c, t.mix(rnd, (1 - spread, 1 - spread, 1 - spread), (1 + spread, 1 + spread * 0.95, 1 + spread * 0.8)), 'MULTIPLY'); t.l(c, b.inputs['Base Color']); b.inputs['Roughness'].default_value = rough; b.inputs['Specular IOR Level'].default_value = 0.25; f = air(t, b)
    if through:
        tr = t.n('BsdfTranslucent'); t.l(t.mix(f, t.mix(1.0, c, tint or (1, 1, 1), 'MULTIPLY'), (0, 0, 0)), tr.inputs[0]); mx = t.n('MixShader'); mx.inputs[0].default_value = through; t.l(b.outputs[0], mx.inputs[1]); t.l(tr.outputs[0], mx.inputs[2]); t.l(mx.outputs[0], nt.nodes['Material Output'].inputs[0])
        t.l(t.math('DIVIDE', t.math('MULTIPLY', f, 0.92), 1 - through), b.inputs['Emission Strength'])
    return m
def variants(name, made, mat):
    c = bpy.data.collections.new(name)
    for i, (v, f, col) in enumerate(made):
        me = bpy.data.meshes.new(f'{name}{i:02d}'); me.from_pydata(v, [], f.tolist()); me.attributes.new('col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.concatenate([col, np.ones((len(col), 1))], 1).astype('f4').ravel()); me.materials.append(mat); o = bpy.data.objects.new(f'{i:02d}-{name}', me); c.objects.link(o)
    return c
def things(sc, A):
    r = np.random.default_rng(12); lt = 0.4 if E('LIGHT') else 1.0; g1, bm = bring(A, 'grass_medium_01', r'geonodes_(mid|small)_._LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|small)_.$'); blades(A, g1, 'grass_medium_01', (1.10, 1.05, 0.62), 0.75); blades(A, bm, 'grass_bermuda_01', (0.60, 0.60, 0.36), 0.55); tot = 0
    def pts(n, lo, hi, s0=-44, s1=260): s, d = r.uniform(s0, s1, n), r.choice([-1, 1], n) * r.uniform(lo, hi, n); p = place(s, d); p[:, 2] += height(s, d); return s, d, p
    for cc, dens, k in ((g1, 46, 0.62), (bm, 70, 0.95)):      # the bank and the sides of the ditch; a few tufts between the stones of the edge
        s, d, p = pts(int(dens * 304 * 4.4 * lt), BANK - 0.25, BANK + 1.95); a = np.abs(d) - BANK; ok = (0.25 + 0.75 * ss(-0.25, 0.12, fbm(s, d, 1.1, 4, 0.55, 4))) * ss(-0.3, 0.15, a + 0.3 * fbm(s, d, 0.6, 2, 0.5, 1)) * ss(2.0, 1.6, a) > r.random(len(s)); p = p[ok]; n = len(p); scatter(sc, f'tufts{dens}', cc, p - [0, 0, 0.01], np.stack([r.normal(0, 0.12, n), r.normal(0, 0.12, n), r.uniform(0, 6.28, n)], 1), r.uniform(0.5, 1.15, n) * k, r.integers(0, len(cc.objects), n)); tot += n
    s, d, p = pts(int(5200 * lt), HALF - 0.25, HALF + 0.9); ok = ss(0.10, 0.4, fbm(s, d, 1.4, 3, 0.6, 7)) > r.random(len(s)); p = p[ok]; n = len(p); scatter(sc, 'tufts_edge', bm, p, np.stack([0 * p[:, 0], 0 * p[:, 0], r.uniform(0, 6.28, n)], 1), r.uniform(0.25, 0.6, n), r.integers(0, len(bm.objects), n))
    # clods on the ploughed side, small stones and lumps of mud beside the lane
    st = bring(A, 'namaqualand_rocks_01', r'LOD3$'); cm = soil_mat(A, 'clod', 0.8, (0.36, 0.28, 0.22), (0.72, 0.58, 0.46), 0.5, 0.01)
    for o in st.objects:
        for i in range(len(o.data.materials)): o.data.materials[i] = cm
    s, d, p = pts(int(90000 * lt), FIELD, 24); ok = ((d < 0) | (r.random(len(s)) < 0.25)) & (ss(-0.2, 0.3, fbm(s, d, 2.5, 3, 0.6, 5)) > r.random(len(s))); p = p[ok]; n = len(p); sz = np.minimum(0.055 * r.pareto(2.4, n) + 0.05, 0.42); scatter(sc, 'clods', st, p - np.stack([0 * sz, 0 * sz, 0.03 * sz], 1), r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, len(st.objects), n)); tot += n
    s, d, p = pts(int(9000 * lt), HALF - 0.6, BANK + 0.3); n = len(p); sz = np.minimum(0.016 * r.pareto(2.2, n) + 0.014, 0.11); scatter(sc, 'lumps', st, p, r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, len(st.objects), n)); say('grass and clods', tot + n)
    # posts and two wires on the left
    pm = plain_mat('post', (0.085, 0.072, 0.058), 0.85, spread=0.3); H = Heap(); W = Heap(); ss_ = np.arange(-80, 330, 3.6); dd = -(BANK + 0.55); tops = []
    for k, s in enumerate(ss_): p = place(np.array([s]), dd)[0]; p[2] += float(height(np.array([s]), np.array([dd]))[0]); l = np.array([r.normal(0, 0.05), r.normal(0, 0.05), 1.0]); h = 1.12 + r.normal(0, 0.05); v, f = tube((p + l * np.linspace(-0.2, h, 4)[:, None])[None], np.array([0.045, 0.043, 0.042, 0.037]), 7); H.add(v, f, (0.085, 0.072, 0.058)); H.add((p + l * h + np.concatenate([[[0, 0, 0.004]], np.stack([np.cos(np.arange(7) * 0.8976), np.sin(np.arange(7) * 0.8976), 0 * np.arange(7)], 1) * 0.037]))[None], np.stack([np.zeros(7, int), np.arange(1, 8), np.arange(1, 8) % 7 + 1], 1), (0.13, 0.115, 0.095)); tops.append((p + l * 1.02, p + l * 0.62))
    for j in (0, 1):
        for a, b in zip(tops[:-1], tops[1:]): t = np.linspace(0, 1, 6)[:, None]; v, f = tube((a[j] * (1 - t) + b[j] * t - np.array([0, 0, 1]) * 0.05 * 4 * t * (1 - t) + [0.045, 0, 0])[None], np.full(6, 0.0016), 3); W.add(v, f, (0.12, 0.10, 0.085))
    v, f, c = H.out(); mesh(sc, 'posts', v, f).data.materials.append(pm); v, f, c = W.out(); mesh(sc, 'wires', v, f).data.materials.append(plain_mat('wire', (0.13, 0.11, 0.095), 0.6))
    # bare trees: a row of poplars, cut willows along a ditch, woods on the edge of the plain; a farm
    tm = plain_mat('wood', None, 0.9, attr=1, spread=0.2); tc = variants('tree', [bare_tree(np.random.default_rng(300 + i), k) for i, k in enumerate(('poplar', 'poplar', 'willow', 'willow', 'oak', 'oak', 'bush'))], tm); P = []
    for s in np.arange(-60, 420, 8.5): P.append((*place(np.array([s]), -128 - 0.10 * s)[0][:2], r.integers(2, 4), r.uniform(0.85, 1.15)))
    for k in range(26): q = place(np.array([335 + k * 9.0]), 60 + k * 1.2)[0]; P.append((q[0], q[1], r.integers(0, 2), r.uniform(0.85, 1.1)))
    for k in range(22): q = place(np.array([-300.0 + k * 1.5]), -95 - k * 11.0)[0]; P.append((q[0], q[1], r.integers(0, 2), r.uniform(0.85, 1.1)))
    c = r.uniform(-3200, 3200, (60000, 2)); R = np.hypot(c[:, 0], c[:, 1] - 100); w = fbm(c[:, 0], c[:, 1], 520, 3, 0.5, 6); ok = (R > 520) & (w > 0.26) & (r.random(len(R)) < 0.16); P += [(x, y, r.choice([4, 5, 6, 4]), r.uniform(0.8, 1.2)) for x, y in c[ok]]
    for x0, y0 in ((-88, 330), (120, 520)): P += [(x0 + r.normal(0, 24), y0 + r.normal(0, 20), r.choice([4, 5, 6]), r.uniform(0.6, 0.9)) for _ in range(9)]
    P = np.array(P); n = len(P); near = (np.abs(P[:, 0]) < 215) & (P[:, 1] > -400) & (P[:, 1] < 640); z = np.interp(P[:, 1], ROAD['y'], ROAD['z']) * ss(900, 300, np.abs(P[:, 0])) - 0.6 + 5.0 * fbm(P[:, 0], P[:, 1], 1300, 3, 0.5, 2) * ss(250, 900, np.hypot(P[:, 0], P[:, 1] - 100)) + 26 * ss(2500, 6500, np.hypot(P[:, 0], P[:, 1])); scatter(sc, 'trees', tc, np.stack([P[:, 0], P[:, 1], z], 1), np.stack([0 * z, 0 * z, r.uniform(0, 6.28, n)], 1), P[:, 3], P[:, 2].astype(int)); say('trees', n)
    fm = plain_mat('farm', None, 0.9, attr=1, spread=0.05); H = variants('farm', [barn(np.random.default_rng(50 + i), *q) for i, q in enumerate(((34, 9, 4.6, 4.2), (22, 8, 3.8, 3.6), (14, 8, 5.4, 3.8)))], fm); Q = [(-80, 345, 0, 0.25), (-98, 322, 1, 1.80), (-66, 326, 2, 1.80), (150, 560, 0, -0.5), (128, 545, 1, 1.0)]; scatter(sc, 'farms', H, np.array([(x, y, np.interp(y, ROAD['y'], ROAD['z']) - 0.5) for x, y, _, _ in Q]), np.array([(0, 0, a) for _, _, _, a in Q]), np.ones(len(Q)), np.array([i for _, _, i, _ in Q]))
# ------------------------------------------------------------------ water thrown by the wheels
class Spray:
    """drops: where and when each leaves, how fast; for each picture those in the air, drawn as streaks as long as the shutter is open"""
    def __init__(s, sc, A):
        r = np.random.default_rng(77); B = []; dt = 1 / FPS
        def leave(who, off, f, n, side, fwd, up, sd, size, z0=0.02, wide=0.05):
            q = ride(np.array([when(f)]), who); h = q['h'][0]; fw, rt = np.array([math.cos(h), math.sin(h), 0]), np.array([math.sin(h), -math.cos(h), 0]); v = float(q['v'][0]); p = q['pos'][0] + fw * off; n = int(n)
            if not n: return
            sg = r.choice([-1, 1], n); P = p + rt * (sg * r.uniform(0.012, 0.03, n))[:, None] + fw * r.normal(0, wide, n)[:, None] + np.array([0, 0, 1]) * (z0 + r.uniform(0, 0.03, n))[:, None]; V = fw * (v * r.normal(fwd, 0.16, n))[:, None] + rt * (sg * np.abs(r.normal(side, sd, n)))[:, None] + np.array([0, 0, 1]) * np.abs(r.normal(up, sd * 0.8, n))[:, None]; B.append((np.full(n, when(f)) + r.uniform(0, dt / 6, n), P, V, np.clip(size * 0.62 * r.lognormal(0, 0.55, n), 0.0005, 0.0048)))
        for w, wh, i, f0, f1 in path.passes():      # through a pool: a low sheet on both sides, drops above it
            big = stones.POOLS[i][2] * stones.POOLS[i][3] / 0.6 * (1.0 if wh == 'front' else 0.8); off = 0.495 if wh == 'front' else -0.490
            for f in np.arange(f0 - 0.3, f1 + 0.3, 1 / 6): k = math.sin(math.pi * np.clip((f - f0 + 0.3) / (f1 - f0 + 0.6), 0.04, 0.96)) ** 0.6; leave(w, off, f, 430 * big * k, 2.3, 0.42, 1.15, 0.75, 0.0030); leave(w, off, f, 170 * big * k, 1.2, 0.55, 2.2, 0.75, 0.0022)
        for w in path.RIDERS:      # wet stones all along: the rear wheel throws a thin tail, the front one a little
            for f in np.arange(-14, path.N, 1 / 4): leave(w, -0.49, f, 7, 0.22, 0.62, 2.6, 0.9, 0.0015, 0.03, 0.10); leave(w, 0.495, f, 3, 0.35, 0.8, 1.3, 0.6, 0.0014, 0.02, 0.05)
        s.t, s.P, s.V, s.r = (np.concatenate([b[k] for b in B]) for k in range(4)); s.sc = sc; say('drops', len(s.t)); m, nt, b = new_mat('drops'); t = T(nt, A); b.inputs['Base Color'].default_value = (0.42, 0.37, 0.31, 1); b.inputs['Roughness'].default_value = 0.08; b.inputs['Specular IOR Level'].default_value = 0.8; tr = t.n('BsdfTranslucent'); tr.inputs[0].default_value = (0.80, 0.75, 0.68, 1); tp = t.n('BsdfTransparent'); m1, m2 = t.n('MixShader'), t.n('MixShader'); m1.inputs[0].default_value = 0.62; m2.inputs[0].default_value = 0.72; t.l(b.outputs[0], m1.inputs[1]); t.l(tr.outputs[0], m1.inputs[2]); t.l(tp.outputs[0], m2.inputs[1]); t.l(m1.outputs[0], m2.inputs[2]); t.l(m2.outputs[0], nt.nodes['Material Output'].inputs[0]); s.m = m; s.o = bpy.data.objects.new('spray', bpy.data.meshes.new('spray')); sc.collection.objects.link(s.o)
    def pose(s, f):
        T_, g, k = when(f), np.array([0, 0, -9.81]), 0.9; a = T_ - s.t; j = (a > 0) & (a < 1.1); a, P0, V0_, r = a[j][:, None], s.P[j], s.V[j], s.r[j]; e = (1 - np.exp(-k * a)) / k; P = P0 + V0_ * e + g * (a - e) / k; V = V0_ * np.exp(-k * a) + g * e; z = np.interp(P[:, 1], ROAD['y'], ROAD['z']); j = P[:, 2] > z - 0.02; P, V, r = P[j], V[j], r[j]; me = bpy.data.meshes.new(f'spray{f}')
        if len(P): c = np.array(camera(f)[0])[:3, 3]; j = np.linalg.norm(P - c, axis=1) > 0.75; P, V, r = P[j], V[j], r[j]      # (none against the lens)
        if len(P):
            d = unit(V); x, y = frame(d); l = np.linalg.norm(V, axis=1) * path.shut(f) / FPS * 0.8 + r; a = np.arange(6) * math.pi / 3; q = np.concatenate([[[0, 0, -1]]] + [np.stack([w * np.cos(a), w * np.sin(a), 0 * a + z], 1) for z, w in ((-0.82, 0.62), (-0.35, 0.97), (0.35, 0.97), (0.82, 0.62))] + [[[0, 0, 1]]]); k = np.arange(6); k1 = (k + 1) % 6
            F = np.concatenate([np.stack([0 * k, 1 + k1, 1 + k], 1)] + [np.concatenate([np.stack([b + k, b + k1, b + 6 + k1], 1), np.stack([b + k, b + 6 + k1, b + 6 + k], 1)]) for b in (1, 7, 13)] + [np.stack([0 * k + 25, 19 + k, 19 + k1], 1)]); v = P[:, None] + x[:, None] * q[None, :, :1] * r[:, None, None] + y[:, None] * q[None, :, 1:2] * r[:, None, None] + d[:, None] * q[None, :, 2:] * l[:, None, None]; T3 = (F[None] + np.arange(len(P))[:, None, None] * 26).reshape(-1, 3)
            me.vertices.add(v.shape[0] * 26); me.vertices.foreach_set('co', v.astype('f4').ravel()); me.loops.add(T3.size); me.loops.foreach_set('vertex_index', T3.astype('i4').ravel()); me.polygons.add(len(T3)); me.polygons.foreach_set('loop_start', np.arange(0, T3.size, 3, dtype='i4')); me.polygons.foreach_set('use_smooth', np.ones(len(T3), bool)); me.update(calc_edges=True)
        me.materials.append(s.m); old = s.o.data; s.o.data = me; bpy.data.meshes.remove(old)
# ------------------------------------------------------------------ camera
def hand(t, a=1.0, o=0): return a * np.array([math.sin(t * 2.1 + o) * 0.5 + math.sin(t * 4.7 + 2 * o + 1) * 0.22 + math.sin(t * 9.1 + o) * 0.06, math.sin(t * 1.7 + 3 + o) * 0.5 + math.sin(t * 5.3 + o) * 0.22 + math.sin(t * 8.3 + 5) * 0.06])
GL = np.linspace(0, 1, 401)
ez = lambda a, b, t: a + (b - a) * (t * t * (3 - 2 * t) * 0.65 + t * 0.35)
def glide(u, r=0.22): m = (GL[1:] + GL[:-1]) / 2; g = np.interp(m, [0, r, 1 - r, 1], [0.12, 1, 1, 0.12]); return float(np.interp(u, GL, np.concatenate([[0], np.cumsum(g)]) / g.sum()))      # slow start, even pace, slow end
_j = np.stack([path.blur(np.random.default_rng(9 + i).standard_normal(len(path.U)), 0.028, 1 / 960) for i in range(2)]); _j /= _j.std()
def camera(f, k=0.0):
    """picture f (+k) -> where the camera is, where it looks, its lens, what is sharp, its aperture"""
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; up = np.array([0, 0, 1.0]); hw = hand(t); e = glide(u); m = lambda a, b, e=e: a + (b - a) * e; W = np.linspace(-0.35, 0.35, 9); st = lambda a, b: float(smooth(a, b, u)); jz = np.array([np.interp(t, path.U, q) for q in _j])
    A, B = (np.array([np.mean(ride(t + W, w)[q]) for q in ('s', 'off')]) for w in 'AR'); at = lambda s, d, z: place(np.array([s]), d)[0] + up * z
    if i == 0:      # on the ground, behind a pool: they come, and go through it
        c = at(28.7, 1.05, m(0.26, 0.27)); q = st(0.0, 0.80); a = at(15.0 + 5.0 * q, 0.35, 0.62 + 0.10 * q); lens = m(66, 34); focus = at(min(A[0] + 0.3, 27.2), A[1], 0.6); fst = 4.0; w = 0.004; jolt = 0.0012 * math.exp(-((f + k - 66) / 5) ** 2) + 0.0002
    elif i == 1:    # the hands on the bar, then down to the wheel that jumps from stone to stone
        q = st(0.18, 0.80); c = at(A[0] + m(1.55, 1.10), A[1] + m(1.05, 1.25), 0.98 - 0.56 * q); a = at(A[0] + 0.42 - 0.02 * q, A[1] + 0.02, 0.95 - 0.60 * q); lens = m(56, 48); focus = at(A[0] + 0.42, A[1] + 0.15, 0.6); fst = 3.5; w = 0.006; jolt = 0.0030
    elif i == 2:    # behind the second one: he goes through the gutter; the camera rises over the lane
        c = at(B[0] + m(-3.1, -3.5), m(1.35, 2.95), m(0.42, 1.45)); q = st(0, 0.6); a = at(B[0] + m(1.2, 3.2), m(0.55, 1.00), m(0.78, 0.62)); lens = m(33, 29); focus = at(B[0] - 0.3, B[1], 0.8); fst = 5.6; w = 0.010; jolt = 0.0016
    else:           # from in front, going back: shoulder to shoulder
        s = (A[0] + B[0]) / 2; c = at(s + m(5.2, 4.1), m(-0.75, -0.35), m(0.55, 0.92)); a = at(s, m(0.62, 0.26), m(0.92, 1.07)); lens = m(48, 54); focus = at(s + 0.45, 0.2, 1.0); fst = 4.0; w = 0.010; jolt = 0.0014
    sd = np.cross(a - c, up); sd /= np.linalg.norm(sd); D = np.linalg.norm(a - c); c = c + sd * hw[0] * w + up * hw[1] * w; a = a + (sd * hw[1] * 0.9 + up * hw[0]) * 0.006 * D + (sd * jz[0] * 0.6 + up * jz[1]) * jolt * D
    M = np.eye(4); fd = a - c; tilt = fd[2] / math.hypot(fd[0], fd[1]); fd[2] = 0; fd /= np.linalg.norm(fd); rl = 0.0      # (the camera stays level: uprights stay upright; the picture is moved up or down behind the lens)
    x = np.cross(fd, up); x /= np.linalg.norm(x); y = np.cross(x, fd); x, y = x * math.cos(rl) + y * math.sin(rl), y * math.cos(rl) - x * math.sin(rl); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, -fd, c
    return M, lens, float((focus - c) @ fd), fst, tilt * lens / 36
def bike_matrix(r, j, size=1.0):
    """the bike on the road: turned to where it goes, on the slope, leaning about the line under its tyres"""
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw      # (positive: to the left; the sway is counted to the right, as in the app)
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.020 * 0; M[:3, :3] *= size; return M
def build(D, A):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sky(sc, A); make_lane(sc, A); waters(sc, A)
    if not E('BARE'): things(sc, A)
    RR = []
    for who, q in path.RIDERS.items(): R = Rider(D, who, f'{K}/rider', LOOKS[who], 1); r = ride(path.instants(), who); Z = np.eye(4); Z[1, 3] = -0.09; R.key(R.root, np.array([bike_matrix(r, j, q['size']) for j in range(len(r['h']))]) @ Z); RR.append(R)
    say('riders'); RR.append(Spray(sc, A))
    cd = bpy.data.cameras.new('camera'); co = bpy.data.objects.new('camera', cd); sc.collection.objects.link(co); sc.camera = co; C = [camera(f, k * path.shut(f)) for f in range(path.N) for k in (-1, 0, 1)]; Rider.key(RR[0], co, np.array([c[0] for c in C])); cd.dof.use_dof = True; cd.clip_end = 20000; cd.clip_start = 0.02
    return sc, RR, co, C
EXPO = (2.20, 2.15, 2.20, 2.38)      # one exposure for each shot
def setup(sc, W, H, spp):
    r, c = sc.render, sc.cycles; r.engine = 'CYCLES'; c.device = 'CPU'; r.resolution_x, r.resolution_y = W, H; r.fps = FPS; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = float(E('NOISE', '0.02')); c.adaptive_min_samples = int(E('MINS', '10')); B = int(E('BOUNCE', '3')); c.max_bounces = B + 1; c.diffuse_bounces = B; c.glossy_bounces = 2; c.transmission_bounces = B; c.transparent_max_bounces = int(E('TRANSP', '10')); c.use_light_tree = False; c.use_fast_gi = E('GI', '1') == '1'; c.fast_gi_method = 'REPLACE'; c.ao_bounces_render = 2; sc.world.light_settings.distance = 6;  c.sample_clamp_indirect = 6; c.sample_clamp_direct = 0; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = 0.5
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'; r.use_motion_blur = True; r.motion_blur_shutter = path.SHUT * 2; r.motion_blur_position = 'CENTER'; r.use_persistent_data = True; c.debug_use_spatial_splits = False
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = E('LOOK', 'AgX - Medium High Contrast'); sc.view_settings.exposure = float(E('EXPO', '2.15')); r.image_settings.file_format = 'PNG'; r.image_settings.color_depth = '8'
    n = int(E('THREADS', '0')); r.threads_mode = 'FIXED' if n else 'AUTO'; r.threads = n or r.threads
    if E('CROP'): r.use_border = r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = map(float, E('CROP').split(','))
if __name__ == '__main__':
    D, A, O, fr = sys.argv[1:5]; W, H, spp = map(int, (sys.argv[5:8] + ['960', '540', '32'])[:3]) if len(sys.argv) > 7 else (960, 540, 32)
    F = [int(x) for x in fr.split(',')] if '-' not in fr else list(range(int(fr.split('-')[0]), int(fr.split('-')[1]) + 1)); os.makedirs(O, exist_ok=True); sc, RR, co, C = build(D, A); setup(sc, W, H, spp)
    for m in bpy.data.materials: m.cycles.emission_sampling = 'NONE'      # (the haze is a faint light of every surface: nothing to aim at)
    say('ready'); peak = lambda: int(open('/proc/self/status').read().split('VmHWM:')[1].split()[0]) // 1024
    for f in F:
        t = time.time(); [R.pose(f) for R in RR]; _, co.data.lens, co.data.dof.focus_distance, co.data.dof.aperture_fstop, co.data.shift_y = C[3 * f + 1]; sc.cycles.seed = f; sc.view_settings.exposure = float(E('EXPO', EXPO[sum(f >= c for c in path.CUTS) - 1])); sc.render.motion_blur_shutter = 2 * path.shut(f); sc.frame_set(f); sc.render.filepath = f'{O}/{f:04d}.png'; bpy.ops.render.render(write_still=True); say('picture', f, round(time.time() - t, 1), 's, memory', peak(), 'MB')
