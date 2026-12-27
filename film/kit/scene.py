"""The whole scene, and the pictures of it.
  python scene.py <data> <assets> <out> <frames: 12,40 or 0-44> [W H samples] ; env: SKY=8k CROP=x0,x1,y0,y1 LIGHT=1 BARE=1 THREADS"""
import sys, os, math, time, re, json, numpy as np
K = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, K)
import bpy; from mathutils import Matrix, Vector, Euler
import path, land; from path import place, road, ride, HALF, ROAD, FPS, SHOTS, V0, when, smooth; from land import *; from rider import Rider, curves; from riders import LOOKS; from mend import mend; from crops import *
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
AIRY, MIST, RHO = 5200.0, -5.4, 1 / 75.0      # how far one sees; height of the top of the mist (the road is at 0); how thick it is
def air(t, b):
    """the air between the eye and what is far, and the mist that lies in the hollows (counted along the ray, below its top); its colour is that of the sky low down in the same direction, so it warms towards the sun"""
    lp, cam, geo = t.n('LightPath'), t.n('CameraData'), t.n('NewGeometry'); D = cam.outputs['View Distance']; p, i = t.n('SeparateXYZ'), t.n('SeparateXYZ'); t.l(geo.outputs['Position'], p.inputs[0]); t.l(geo.outputs['Incoming'], i.inputs[0]); z = p.outputs[2]
    zc = t.math('ADD', z, t.math('MULTIPLY', i.outputs[2], D)); up = t.math('MAXIMUM', t.math('SUBTRACT', zc, z), 0.05); wave = t.math('MULTIPLY', t.math('SUBTRACT', t.noise(t.scale(geo.outputs['Position'], 1 / 110), 1.0, 2), 0.5), 5.0); tau = t.math('DIVIDE', D, AIRY)
    for h, w in ((1.6, 0.22), (0.0, 0.40), (-1.6, 0.38)): tau = t.math('ADD', tau, t.math('MULTIPLY', t.math('MULTIPLY', D, RHO * w), t.math('DIVIDE', t.math('SUBTRACT', t.math('ADD', wave, MIST + h), z), up, clamp=True)))
    f = t.math('MULTIPLY', t.math('SUBTRACT', 1.0, t.math('POWER', 2.718, t.math('MULTIPLY', tau, -1.0))), lp.outputs['Is Camera Ray']); q = t.n('CombineXYZ'); t.l(t.math('MULTIPLY', i.outputs[0], -1.0), q.inputs[0]); t.l(t.math('MULTIPLY', i.outputs[1], -1.0), q.inputs[1]); q.inputs[2].default_value = 0.05
    e = t.n('TexEnvironment'); e.image = bpy.data.images['air']; t.l(q.outputs[0], e.inputs[0]); s = b.inputs['Base Color']; src = s.links[0].from_socket if s.links else tuple(s.default_value); t.l(t.mix(f, src, (0, 0, 0)), s); t.l(e.outputs[0], b.inputs['Emission Color']); t.l(t.math('MULTIPLY', f, 0.92), b.inputs['Emission Strength']); return f
# ------------------------------------------------------------------ sky and sun
def read_hdr(f):
    im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; w, h = im.size; a = np.empty(w * h * 4, 'f4'); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[..., :3]
def put_image(n, a):
    h, w = a.shape[:2]; im = bpy.data.images.new(n, w, h, float_buffer=True, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1), 'f4')], 2).astype('f4').ravel()); im.update(); im.pack(); return im
SKYNAME = 'syferfontein_1d_clear_puresky'; LOW, SIDE = 5.0, 76.0      # the sun: height, and how far to the right of where they go (degrees)
SUNC, SUNK = np.array([1.0, 0.66, 0.37]), 5.2      # its colour so low; its strength next to that of the sky
def sky(sc, A):
    from scipy.ndimage import gaussian_filter1d
    a = read_hdr(f'{A}/sky_{E("SKY", "2k")}.hdr'); h, w = a.shape[:2]; k = max(1, w // 1024); b = a[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3)); L = b.max(2); j, i = np.unravel_index(L.argmax(), L.shape); se = (j + 0.5) / (h // k) * math.pi - math.pi / 2
    want = (0.5 - (math.pi / 2 - math.radians(SIDE)) / (2 * math.pi)) * w; a = np.roll(a, round(want - (i + 0.5) * k), 1); up = math.radians(LOW) - se; el = (np.arange(h) + 0.5) / h * math.pi - math.pi / 2; az = -((np.arange(w) + 0.5) / w - 0.5) * 2 * math.pi
    # the photograph was taken when the sun touched the ground: it is lifted by a few degrees, the zenith stays
    src = np.where(el > 0, el - up * np.clip(1 - el / math.radians(60), 0, 1), el); q_ = math.radians(1.7); src = np.where(el > 0, math.radians(0.6) + q_ * np.logaddexp(0, (src - math.radians(0.6)) / q_), src);      # (never a sharp stop: that would draw a line across the sky)
    r = (src + math.pi / 2) / math.pi * h - 0.5; r0 = np.clip(np.floor(r).astype(int), 0, h - 2); f = (r - r0)[:, None, None]; a = a[r0] * (1 - f) + a[r0 + 1] * f
    from scipy.ndimage import gaussian_filter1d as g1; lu = a.mean(2, keepdims=True); soft_ = g1(a * np.minimum(1, np.median(lu, 1, keepdims=True) * 1.3 / np.maximum(lu, 1e-6)), w / 360 * 2.5, axis=1, mode='wrap'); lw = np.clip((math.radians(11) - el) / math.radians(7), 0, 1)[:, None, None] * (el > 0)[:, None, None]; a = (a * (1 - lw) + soft_ * lw).astype('f4'); del soft_
    sd = np.array([math.cos(math.radians(LOW)) * math.sin(math.radians(SIDE)), math.cos(math.radians(LOW)) * math.cos(math.radians(SIDE)), math.sin(math.radians(LOW))])
    D = np.stack([np.cos(el)[:, None] * np.cos(az)[None], np.cos(el)[:, None] * np.sin(az)[None], np.repeat(np.sin(el)[:, None], w, 1)], -1).astype('f4'); ang = np.degrees(np.arccos(np.clip(D @ sd.astype('f4'), -1, 1))); ring = np.median(a[(ang > 8) & (ang < 9)], 0); hb = ss(4.0, 17.0, ang)[..., None].astype('f4'); row = np.repeat(ring[None], h, 0).astype('f4')
    for y in np.nonzero((el > -0.02) & (el < math.radians(26)))[0]:      # (the burnt place of the photograph: each height takes the colour that it has beside it; the glow is drawn below)
        q = (ang[y] > 15) & (ang[y] < 30)
        if q.sum() > 8: row[y] = np.median(a[y][q], 0)
    row = gaussian_filter1d(row, h / 180 * 0.8, axis=0); a = a * hb + row[:, None] * (1 - hb)
    keep = np.where((ang < 3.5)[..., None], np.minimum(a, ring), a); q = np.median(keep[(el > 0.05) & (el < 1.0)]) * 5.0; y = keep.mean(2, keepdims=True); keep = keep * np.where(y > q, (q + (y - q) * 1.6 * q / (y - q + 1.6 * q)) / np.maximum(y, 1e-6), 1.0); lum = keep.mean(2, keepdims=True); warm = np.clip(lum / q - 0.6, 0, 1); keep = keep * (1 - warm) + warm * (keep * 0.45 + 0.55 * lum * np.array([1.18, 1.0, 0.72]));      # (round the sun the picture is burnt: softened, so that the disc stands out)
    away = (ss(25, 85, ang) * (1 - ss(math.radians(16), math.radians(48), el))[:, None])[..., None].astype('f4'); keep = keep * (1 + away * np.array([0.13, 0.22, 0.36], 'f4'))      # (opposite the sun the low sky was a flat grey violet: clearer, bluer)
    dO = (np.cos(el) * (math.pi / h) * (2 * math.pi / w))[:, None]; E0 = (keep * np.maximum(D[..., 2:], 0) * dO[..., None]).sum((0, 1)); gain = 1.0 / E0.mean(); keep *= gain; ring = ring * gain; E0 = E0 * gain; say('sky on flat ground', E0.round(2), 'round the sun', ring.round(2))
    sun = SUNC * SUNK; keep[:h // 2] = (E0 + sun * sd[2]) * np.array([0.30, 0.23, 0.13]) / math.pi; j = h // 2; keep[j - int(h * 6 / 180):j] = keep[j + 2:j + 5].mean(0)[None] * 0.9
    lo = keep.reshape(h // k, k, w // k, k, 3).mean((1, 3)); n = lo.shape[0]; band = lo[n // 2 + n * 2 // 180:n // 2 + n * 6 // 180].mean(0); from_ = np.concatenate([band] * 3); g = np.exp(-0.5 * (np.arange(-120, 121) / 30) ** 2); g /= g.sum(); band = np.stack([np.convolve(from_[:, c], g, 'same') for c in range(3)], 1)[len(band):2 * len(band)]; put_image('air', np.repeat(band[None], 8, 0) * E_AIR)
    glow = np.exp(-ang / 0.8) * 3.0 + np.exp(-ang / 5.0) * 0.55; keep = keep + glow[..., None].astype('f4') * SUNC * (el > -0.02)[:, None, None]; keep = np.where((ang < 0.42)[..., None], np.maximum(keep, 60 * np.array([1.0, 0.80, 0.52])), keep)      # (the disc: a little large, as the eye and a lens see it)
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; t = T(wd.node_tree, A); bg = wd.node_tree.nodes['Background']; lp = t.n('LightPath')
    e1, e2 = t.n('TexEnvironment'), t.n('TexEnvironment'); e1.image, e2.image = put_image('sky', keep), put_image('light', lo); t.l(t.mix(lp.outputs['Is Camera Ray'], e2.outputs[0], e1.outputs[0]), bg.inputs[0]); wd.cycles.sampling_method = 'MANUAL'; wd.cycles.sample_map_resolution = 512
    l = bpy.data.lights.new('sun', 'SUN'); o = bpy.data.objects.new('sun', l); sc.collection.objects.link(o); o.rotation_euler = Vector(sd).to_track_quat('Z', 'Y').to_euler(); m = float(sun.max()); l.energy = m; l.color = (sun / m).tolist(); l.angle = math.radians(0.53); return sd
E_AIR = 1.0
# ------------------------------------------------------------------ road
def mesh(sc, n, v, f, uv=None, **at):
    me = bpy.data.meshes.new(n); me.from_pydata(v, [], np.asarray(f).tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    if uv is not None: me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.asarray(uv)[np.asarray(f).ravel()].astype('f4').ravel())
    for k, a in at.items(): me.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(a, 'f4'))
    o = bpy.data.objects.new(n, me); sc.collection.objects.link(o); return o
def quads(a, b): i = (np.arange(a - 1)[:, None] * b + np.arange(b - 1)[None]).ravel(); return np.stack([i, i + 1, i + b + 1, i + b], 1)
def make_road(sc, A):
    """a small country road: old grey asphalt with coarse stones, patched, its edges eaten by the grass"""
    mend(A); s = np.concatenate([np.arange(-1400, -60, 1.0), np.arange(-60, 260, 0.07), np.arange(260, 1400, 1.0)]); d = np.concatenate([np.linspace(-HALF - 0.12, -HALF + 0.1, 6), np.linspace(-HALF + 0.2, HALF - 0.2, 36), np.linspace(HALF - 0.1, HALF + 0.12, 6)]); S, D = np.meshgrid(s, d, indexing='ij'); S, D = S.ravel(), D.ravel()
    e = np.sign(D) * np.where(np.abs(D) > HALF - 0.12, (0.10 * fbm(S, np.sign(D) * 9, 0.8, 4, 0.6, 3) + 0.10 * fbm(S, np.sign(D) * 5, 5, 2, 0.5, 1)) * ss(HALF - 0.12, HALF, np.abs(D)), 0); D2 = D + e
    p = place(S, D2); p[:, 2] += 0.006 * fbm(S, D, 1.7, 3, 0.5, 2) + 0.012 * fbm(S, D, 7, 2, 0.5, 4) - 0.05 * ss(HALF - 0.02, HALF + 0.12, np.abs(D)) + 0.02 * (1 - ss(0, HALF, np.abs(D)))
    n = lambda k, z, o: 0.5 + 0.36 * fbm(S, D, k, z, 0.58, o); o = mesh(sc, 'road', p, quads(len(s), len(d)), np.stack([D2, S], 1), off=D2, big=n(2.8, 5, 1), mk=n(1.25, 4, 2), side=n(0.45, 4, 4), m1=n(3.2, 3, 5), long=0.5 + 0.36 * fbm(S / 14, D, 1.1, 4, 0.55, 7))
    m, nt, b = new_mat('asphalt'); t = T(nt, A); uv = t.n('UVMap', uv_map='UVMap').outputs[0]; ao = t.math('ABSOLUTE', t.attr('off'))
    c1, r1, h1 = t.pbr('asphalt_mended', t.scale(uv, 1 / 2.6)); c2, r2, h2 = t.pbr('asphalt_mended', t.scale(uv, 1 / 3.7, 2.1, (0.37, 0.61, 0))); mk = t.ramp(t.attr('mk'), 0.42, 0.58); col = t.mix(mk, c1, c2); h = t.math('ADD', t.math('MULTIPLY', h1, t.math('SUBTRACT', 1.0, mk)), t.math('MULTIPLY', h2, mk)); big = t.attr('big')
    col = t.mix(1.0, col, t.mix(t.ramp(big, 0.3, 0.72), (0.92, 0.90, 0.88), (1.50, 1.45, 1.38)), 'MULTIPLY'); tr = t.math('ADD', t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', ao, 0.80)), 0.45, 0.1), t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', ao, 1.95)), 0.4, 0.1), clamp=True); col = t.mix(t.math('MULTIPLY', tr, 0.45), col, t.mix(1.0, col, (0.68, 0.68, 0.70), 'MULTIPLY'))
    # patches of newer, darker asphalt; cracks
    pt = t.math('MULTIPLY', t.ramp(t.attr('long'), 0.585, 0.60), 0.55); col = t.mix(pt, col, t.mix(1.0, col, (0.48, 0.48, 0.50), 'MULTIPLY')); wv = t.n('VectorMath', operation='ADD'); nz = t.n('TexNoise'); t.l(uv, nz.inputs[0]); nz.inputs['Scale'].default_value = 1.6; nz.inputs['Detail'].default_value = 3; sc3 = t.n('VectorMath', operation='SCALE'); t.l(nz.outputs[1], sc3.inputs[0]); sc3.inputs[3].default_value = 0.7; t.l(uv, wv.inputs[0]); t.l(sc3.outputs[0], wv.inputs[1])
    vo = t.n('TexVoronoi', feature='DISTANCE_TO_EDGE'); t.l(wv.outputs[0], vo.inputs['Vector']); vo.inputs['Scale'].default_value = 0.6; cr = t.math('MULTIPLY', t.ramp(vo.outputs[0], 0.0055, 0.0012), t.ramp(t.attr('m1'), 0.50, 0.62)); col = t.mix(t.math('MULTIPLY', cr, 0.6), col, (0.012, 0.011, 0.010))
    fine = t.math('ADD', 0.12, t.math('MULTIPLY', h1, 0.75)); dirt = t.math('MULTIPLY', t.ramp(t.math('ADD', ao, t.math('MULTIPLY', t.attr('side'), 0.9)), HALF - 0.05, HALF + 0.52), t.ramp(fine, 0.35, 0.6)); gc = t.tex('gravel_floor_02_diff', t.scale(uv, 1 / 1.6)); col = t.mix(dirt, col, t.mix(1.0, gc, (0.86, 0.72, 0.52), 'MULTIPLY'))
    t.l(col, b.inputs['Base Color']); t.l(t.math('ADD', t.math('MULTIPLY', r1, 0.35), 0.50), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.35; H = t.math('SUBTRACT', h, t.math('MULTIPLY', cr, 1.2)); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.008; t.l(H, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); air(t, b); o.data.materials.append(m)
# ------------------------------------------------------------------ ground
TINT = np.array([(0.47, 0.305, 0.115), (0.52, 0.40, 0.21), (0.085, 0.13, 0.035), (0.13, 0.088, 0.055), (0.13, 0.17, 0.055)])      # wheat, stubble, maize, ploughed, meadow
def ground_mat(A, near):
    m, nt, b = new_mat('ground_near' if near else 'fields'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']
    if near:      # verge: earth and short grass; under the wheat: earth and straw
        g, h = t.tex('leafy_grass_diff', t.scale(P, 1 / 2.2)), t.tex('leafy_grass_disp', t.scale(P, 1 / 2.2), True); e = t.tex('gravel_floor_02_diff', t.scale(P, 1 / 1.3)); col = t.mix(t.attr('verge'), t.mix(1.0, e, (0.75, 0.56, 0.36), 'MULTIPLY'), t.mix(1.0, g, (1.10, 0.95, 0.62), 'MULTIPLY')); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.04; t.l(h, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    else:
        c = t.n('Attribute', attribute_name='tint').outputs['Color']; n1, n2 = t.noise(P, 1 / 26, 5, 0.6), t.noise(P, 1 / 3.2, 4, 0.65); col = t.mix(1.0, c, t.mix(n1, (0.70, 0.72, 0.74), (1.28, 1.24, 1.18)), 'MULTIPLY'); col = t.mix(1.0, col, t.mix(n2, (0.72, 0.72, 0.72), (1.26, 1.26, 1.26)), 'MULTIPLY')
        w = t.math('MULTIPLY', t.attr('row'), 1.0); tr = t.ramp(t.math('ABSOLUTE', t.math('SUBTRACT', t.math('MODULO', t.math('ADD', w, 24000.0), 24.0), 12.0)), 1.1, 0.5); col = t.mix(t.math('MULTIPLY', tr, t.math('MULTIPLY', t.attr('crop'), 0.35)), col, (0.10, 0.075, 0.04)); bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.5; t.l(n2, bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal'])
    t.l(col, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.95; b.inputs['Specular IOR Level'].default_value = 0.1; air(t, b); return m
NEARX, NEARY = (-13.0, 14.0), (-60.0, 262.0)
def in_near(x, y, m=0.0): return (x > NEARX[0] + m) & (x < NEARX[1] - m) & (y > NEARY[0] + m) & (y < NEARY[1] - m)
TALL = 150.0      # up to here the wheat is made of stalks; beyond, the ground stands at its height
def make_ground(sc, A):
    G = grid(*NEARX, *NEARY, 0.2 * (2 if E('LIGHT') else 1)); ad = np.abs(G['d']); v = ss(HALF - 0.2, HALF + 0.3, ad) * np.where(G['d'] > 0, ss(WR + 0.5, WR - 0.3, ad), ss(WL + 0.4, WL - 0.2, ad)); o = mesh(sc, 'near', np.stack([G['X'], G['Y'], G['Z']], 1), G['F'], verge=v); o.data.materials.append(ground_mat(A, True)); fm = ground_mat(A, False)
    def put(name, M, z):
        k, e, h = fields(M['X'], M['Y'], M['s'], M['d']); c = TINT[k]; r = np.arange(len(k)); hedge = ss(5, 1.5, e)[:, None] * (np.hypot(M['X'], M['Y']) > 700)[:, None]; c = c * (1 - hedge) + np.array([0.07, 0.085, 0.03]) * hedge; o = mesh(sc, name, np.stack([M['X'], M['Y'], z], 1), M['F'], row=M['X'] * np.cos(h) + M['Y'] * np.sin(h) if name == 'far' else M['d'], crop=(k == 0) * 1.0)
        o.data.attributes.new('tint', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.concatenate([c, np.ones((len(c), 1))], 1).astype('f4').ravel()); o.data.materials.append(fm); return k
    M = grid(-420, 420, -600, 780, 3.0); z = M['Z'].copy(); far = (np.abs(M['d']) > TALL) | (M['s'] > 430) | (M['s'] < -330); k, _, _ = fields(M['X'], M['Y'], M['s'], M['d']); off = np.abs(M['d']) > HALF + 5; z += np.where(far & (k == 0) & off, 0.78, 0); z -= 0.6 * in_near(M['X'], M['Y'], 3.0) + 0.35 * (np.abs(M['d']) < HALF + 3) * ~in_near(M['X'], M['Y'], 3.0); put('mid', M, z)
    F = grid(-8000, 8000, -8000, 8000, 40.0); z = F['Z'].copy(); z -= 9.0 * ((np.abs(F['X']) < 370) & (F['Y'] > -550) & (F['Y'] < 730)); put('far', F, z); say('ground'); return G, M, F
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
    tp = t.n('BsdfTransparent'); m2 = t.n('MixShader'); t.l(im('alpha', True), m2.inputs[0]); air(t, b); t.l(tp.outputs[0], m2.inputs[1]); t.l(mx.outputs[0], m2.inputs[2]); t.l(m2.outputs[0], out.inputs[0])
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
def crops(sc, A, G, M, F):
    r = np.random.default_rng(11); lt = 0.4 if E('LIGHT') else 1.0; wm = plain_mat('wheat', None, 0.62, 0.42, (1.25, 1.02, 0.62), attr=1, spread=0.07)
    fine = variants('wheat', [wheat_patch(np.random.default_rng(100 + i), 0.55, 118) for i in range(10)], wm); far = variants('wheatfar', [wheat_far(np.random.default_rng(200 + i), 2.2, 1150) for i in range(5)], wm); n = 0
    def field(st, y0, y1, d0, d1, coll, name, G):
        ys, ds = np.arange(y0, y1, st), np.arange(d0, d1, st); Y, D = np.meshgrid(ys, ds); s = Y.ravel() + r.uniform(-0.1, 0.1, Y.size) * st; d = D.ravel() + r.uniform(-0.1, 0.1, Y.size) * st; e = np.where(d > 0, d - WR, -d - WL) + 0.20 * fbm(s, d, 8, 2, 0.5, 2); k, _, _ = fields(place(s, d)[:, 0], place(s, d)[:, 1], s, d); ok = (e > 0.1) & (k == 0) & ((tram(d, s) < 0.5) | (st > 1)); s, d = s[ok], d[ok]; p = place(s, d); z, = sample(G, p[:, 0], p[:, 1], 'Z'); h = road(s, 'h')[0]
        m = len(s); rot = np.stack([0.03 * fbm(s, d, 6, 2, 0.5, 1), 0.03 * fbm(s, d, 7, 2, 0.5, 3), h - math.pi / 2 + r.uniform(-0.3, 0.3, m) + math.pi * (r.random(m) < 0.25)], 1); sc_ = 1 + 0.10 * fbm(s, d, 9, 3, 0.5, 5) + r.uniform(-0.015, 0.015, m); scatter(sc, name, coll, np.stack([p[:, 0], p[:, 1], z - 0.02], 1), rot, np.stack([np.ones(m), np.ones(m), sc_], 1), r.integers(0, len(coll.objects), m)); return m
    for nm, a, b_ in (('r', WR, 26.0), ('l', -22.0, -WL)): n += field(0.5, -42, 250, a, b_, fine, 'wheat_' + nm, GM(G, M))
    for sg, w_ in ((1, WR), (-1, WL)):      # the edge itself: a close row that follows it, or the patches would show as blocks
        s = np.sort(np.concatenate([np.arange(-42, 250, 0.19)] * 2) + r.uniform(-0.06, 0.06, 2 * len(np.arange(-42, 250, 0.19)))); m = len(s); d = np.full(m, w_ + 0.0)
        for _ in range(8): d = w_ + 0.20 - 0.20 * fbm(s, sg * d, 8, 2, 0.5, 2)
        d = sg * (d + r.uniform(-0.12, 0.20, m)); k, _, _ = fields(place(s, d)[:, 0], place(s, d)[:, 1], s, d); j = k == 0; s, d = s[j], d[j]; m = len(s); p = place(s, d); z, = sample(GM(G, M), p[:, 0], p[:, 1], 'Z'); scatter(sc, f'wheat_edge{sg}', fine, np.stack([p[:, 0], p[:, 1], z - 0.02], 1), np.stack([r.normal(0, 0.03, m), r.normal(0, 0.03, m), r.uniform(0, 6.28, m)], 1), np.stack([np.ones(m) * 0.8, np.ones(m) * 0.8, 1 + 0.10 * fbm(s, d, 9, 3, 0.5, 5) + r.uniform(-0.05, 0.03, m)], 1), r.integers(0, len(fine.objects), m)); n += m
    for nm, y0, y1, a, b_ in (('fr', -330, 430, 26.0, TALL + 4), ('fl', -330, 430, -TALL - 4, -22.0), ('br', -330, -42, WR + 0.8, 26.0), ('bl', -330, -42, -22.0, -WL - 0.8), ('ar', 250, 430, WR + 0.8, 26.0), ('al', 250, 430, -22.0, -WL - 0.8)): n += field(2.0, y0, y1, a, b_, far, 'wheat_' + nm, M)
    say('wheat', n)
    # round bales on the field that is cut
    bm = plain_mat('bale', (0.50, 0.37, 0.18), 0.9, spread=0.12); bc = variants('bale', [bale(np.random.default_rng(i)) for i in range(3)], bm); k = 90; s, d = r.uniform(-300, 420, k), np.round(r.uniform(136, 300, k) / 14) * 14 + r.normal(0, 1, k); p = place(s, d); z, = sample(M, p[:, 0], p[:, 1], 'Z'); scatter(sc, 'bales', bc, np.stack([p[:, 0], p[:, 1], z], 1), np.stack([0 * s, 0 * s, r.uniform(0, 6.28, k)], 1), r.uniform(0.92, 1.05, k), r.integers(0, 3, k))
    # trees: a line along the bottom of the hollow, hedges between the far fields, small woods
    tm = plain_mat('leaves', None, 0.6, 0.35, (1.3, 1.25, 0.55), attr=1, spread=0.28); tc = variants('tree', [tree(np.random.default_rng(300 + i), k) for i, k in enumerate(('oak', 'oak', 'oak', 'poplar', 'poplar', 'bush', 'bush'))], tm); P = []
    for s in np.arange(-420, 700, 7.5):
        if fbm(np.array([s]), np.array([3.0]), 120, 3, 0.55, 2)[0] > -0.12: P.append((s + r.normal(0, 2), 178 + 12 * math.sin(s / 90) + r.normal(0, 3), r.choice([0, 1, 2, 3, 4, 5, 6]), r.uniform(0.65, 1.05)))
    q = np.array(P); p = place(q[:, 0], q[:, 1]); X, Y, I, S = [p[:, 0]], [p[:, 1]], [q[:, 2]], [q[:, 3]]; c = r.uniform(-3600, 3600, (90000, 2)); s, d = near(c[:, 0], c[:, 1]); k, e, h = fields(c[:, 0], c[:, 1], s, d); R = np.hypot(c[:, 0], c[:, 1]); w = fbm(c[:, 0], c[:, 1], 420, 3, 0.5, 6)
    ok = (R > 420) & (np.abs(d) > 60) & (((e < 5) & (fbm(c[:, 0], c[:, 1], 200, 2, 0.5, 1) > 0.0) & (r.random(len(R)) < 0.85)) | ((w > 0.40) & (r.random(len(R)) < 0.30))) & ((np.abs(d) > 335) | (s > 760) | (s < -560)); X.append(c[ok, 0]); Y.append(c[ok, 1]); I.append(r.choice([0, 1, 2, 3, 5, 6], ok.sum(), p=[.24, .24, .2, .06, .13, .13])); S.append(r.uniform(0.6, 1.15, ok.sum()))
    q = np.array([(s, d, r.integers(0, 3), k) for s, d, k in ((-352, -13, 0.9), (-338, 15, 1.0), (-405, -17, 1.1), (-392, 12, 0.8), (-470, 14, 1.0), (520, 13, 1.0), (560, -12, 1.1), (610, 14, 0.9))]); p = place(q[:, 0], q[:, 1]); X.append(p[:, 0]); Y.append(p[:, 1]); I.append(q[:, 2]); S.append(q[:, 3])
    X, Y, I, S = map(np.concatenate, (X, Y, I, S)); z, _, _ = ground(X, Y); m = len(X); scatter(sc, 'trees', tc, np.stack([X, Y, z - 0.2], 1), np.stack([0 * X, 0 * X, r.uniform(0, 6.28, m)], 1), S, I.astype(int)); say('trees', m)
def GM(G, M):
    """the fine ground where there is one, the coarse one elsewhere"""
    return dict(both=(G, M))
_sample = sample
def sample(G, x, y, *names):
    if 'both' not in G: return _sample(G, x, y, *names)
    a, b = (_sample(g, x, y, *names) for g in G['both']); i = in_near(x, y, 0.3); return [np.where(i, p, q) for p, q in zip(a, b)]
def verges(sc, A, G):
    """the grass between road and wheat, some of it dry; poppies at the edge of the field"""
    r = np.random.default_rng(12); lt = 0.4 if E('LIGHT') else 1.0; g1, bm = bring(A, 'grass_medium_01', r'geonodes_(mid|small)_._LOD1$'), bring(A, 'grass_bermuda_01', r'grass_bermuda_01_(medium|small)_.$'); blades(A, g1, 'grass_medium_01', (1.9, 1.75, 1.0), 0.85); blades(A, bm, 'grass_bermuda_01', (1.0, 0.95, 0.55), 0.80); tot = 0
    def pts(dens, lo, hi, side, s0=-40, s1=246):
        n = int(dens * lt * (s1 - s0) * (hi - lo)); s, d = r.uniform(s0, s1, n), side * (HALF + r.uniform(lo, hi, n)); p = place(s, d); return s, d, p[:, 0], p[:, 1], _sample(G, p[:, 0], p[:, 1], 'Z')[0]
    for side, w in ((1, WR - HALF + 0.3), (-1, WL - HALF + 0.3)):
        for cc, dens, k in ((g1, 26, 0.75), (bm, 34, 1.0)):
            s, d, x, y, z = pts(dens, 0.02, w, side); a = np.abs(d) - HALF; ok = (0.35 + 0.65 * ss(-0.25, 0.1, fbm(s, d, 1.6, 4, 0.55, 4))) * ss(-0.05, 0.35, a + 0.25 * fbm(s, d, 0.7, 2, 0.5, 1)) > r.random(len(s)); x, y, z, a = x[ok], y[ok], z[ok], a[ok]; n = len(x); scatter(sc, f'tufts{side}{dens}', cc, np.stack([x, y, z - 0.01], 1), lie(G, x, y, r), r.uniform(0.55, 1.15, n) * k * (0.55 + 0.45 * ss(0, 0.8, a)), r.integers(0, len(cc.objects), n)); tot += n
    pm = plain_mat('poppy', None, 0.55, 0.5, (1.3, 0.8, 0.7), attr=1, spread=0.15); pc = variants('poppy', [poppy(np.random.default_rng(400 + i)) for i in range(6)], pm)
    for side, a in ((1, WR - HALF), (-1, WL - HALF)): s, d, x, y, z = pts(5.0, a - 0.7, a + 1.6, side); ok = ss(0.02, 0.35, fbm(s, d, 7, 3, 0.6, 3 + side)) > r.random(len(s)); n = ok.sum(); scatter(sc, f'poppies{side}', pc, np.stack([x[ok], y[ok], z[ok]], 1), np.stack([0 * x[ok], 0 * x[ok], r.uniform(0, 6.28, n)], 1), r.uniform(0.75, 1.15, n), r.integers(0, 6, n)); tot += n
    say('verges', tot)
# ------------------------------------------------------------------ camera
def hand(t, a=1.0, o=0): return a * np.array([math.sin(t * 2.1 + o) * 0.5 + math.sin(t * 4.7 + 2 * o + 1) * 0.22 + math.sin(t * 9.1 + o) * 0.06, math.sin(t * 1.7 + 3 + o) * 0.5 + math.sin(t * 5.3 + o) * 0.22 + math.sin(t * 8.3 + 5) * 0.06])
GL = np.linspace(0, 1, 401)
ez = lambda a, b, t: a + (b - a) * (t * t * (3 - 2 * t) * 0.65 + t * 0.35)
def glide(u, r=0.22): m = (GL[1:] + GL[:-1]) / 2; g = np.interp(m, [0, r, 1 - r, 1], [0.12, 1, 1, 0.12]); return float(np.interp(u, GL, np.concatenate([[0], np.cumsum(g)]) / g.sum()))      # slow start, even pace, slow end
def camera(f, k=0.0):
    """picture f (+k) -> where the camera is, where it looks, its lens, what is sharp, its aperture"""
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; up = np.array([0, 0, 1.0]); hw = hand(t); sb = V0 * t; e = glide(u); m = lambda a, b, e=e: a + (b - a) * e
    at = lambda s, d, z: place(np.array([sb + s]), d)[0] + up * z
    if i == 0:      # low on the left edge of the road, from the last wheel to the first; they stand against the light
        c = at(m(-12.6, -1.9), -2.45, m(0.36, 0.44)); a = at(m(-9.0, 2.6), m(1.0, 1.5), m(0.72, 0.86)); lens = m(27, 29); focus = at(m(-9.6, 0.6), -0.1, 0.6); fst = 5.6; w = 0.008
    elif i == 1:    # the chain and the calves of the leader of the right line, in full sun
        c = at(m(-0.92, -0.16), 2.30, m(0.40, 0.50)); a = at(m(-0.34, 0.00), 0.80, m(0.37, 0.53)); lens = m(56, 50); focus = at(m(-0.3, 0.05), 0.90, 0.4); fst = 4.0; w = 0.005
    elif i == 2:    # from in front, going back with them
        c = at(m(5.6, 5.0), m(-0.35, 1.45), m(1.12, 1.30)); a = at(m(-0.6, -1.4), m(0.30, -0.10), m(0.98, 1.00)); lens = m(37, 42); focus = at(m(0.4, 0.2), 0.3, 1.1); fst = 4.5; w = 0.010
    else:           # from the side, over the ears, the sun behind them
        c = at(m(-2.8, -6.7), m(-6.8, -7.7), m(1.68, 1.94)); y = math.radians(m(9.0, 10.0)); h = float(road(np.array([sb]), 'h')[0][0]); a = c + 10 * (np.array([math.sin(h), -math.cos(h), 0]) * math.cos(y) + np.array([math.cos(h), math.sin(h), 0]) * math.sin(y)) + up * m(-0.75, -0.45); lens = m(29, 23); focus = at(-3.0, 0.0, 1.0); fst = 5.6; w = 0.012
    sd = np.cross(a - c, up); sd /= np.linalg.norm(sd); D = np.linalg.norm(a - c); c = c + sd * hw[0] * w + up * hw[1] * w; a = a + (sd * hw[1] * 0.9 + up * hw[0]) * 0.006 * D
    M = np.eye(4); fd = a - c; tilt = fd[2] / math.hypot(fd[0], fd[1]); fd[2] = 0; fd /= np.linalg.norm(fd); rl = 0.0      # (the camera stays level: uprights stay upright; the picture is moved up or down behind the lens)
    x = np.cross(fd, up); x /= np.linalg.norm(x); y = np.cross(x, fd); x, y = x * math.cos(rl) + y * math.sin(rl), y * math.cos(rl) - x * math.sin(rl); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, -fd, c
    return M, lens, float((focus - c) @ fd), fst, tilt * lens / 36
def bike_matrix(r, j, size=1.0):
    """the bike on the road: turned to where it goes, on the slope, leaning about the line under its tyres"""
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw      # (positive: to the left; the sway is counted to the right, as in the app)
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.020 * (1 - min(1, abs(r['off'][j]) / HALF)); M[:3, :3] *= size; return M
def build(D, A):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sky(sc, A); make_road(sc, A); G, M, F = make_ground(sc, A)
    if not E('BARE'): crops(sc, A, G, M, F); verges(sc, A, G)
    RR = []
    for who, q in path.RIDERS.items():
        if E('WHO') and who not in E('WHO').split(','): continue
        R = Rider(D, who, f'{K}/rider', LOOKS[who], 1); r = ride(path.instants(), who); Z = np.eye(4); Z[1, 3] = -0.09; R.key(R.root, np.array([bike_matrix(r, j, q['size']) for j in range(len(r['h']))]) @ Z); RR.append(R)
    say('riders')
    cd = bpy.data.cameras.new('camera'); co = bpy.data.objects.new('camera', cd); sc.collection.objects.link(co); sc.camera = co; C = [camera(f, k * path.shut(f)) for f in range(path.N) for k in (-1, 0, 1)]; Rider.key(RR[0], co, np.array([c[0] for c in C])); cd.dof.use_dof = True; cd.clip_end = 20000; cd.clip_start = 0.02
    return sc, RR, co, C
EXPO = (0.90, -0.20, 0.65, 0.72)      # each shot has its own exposure, as with a real camera (the second looks away from the sun)
def setup(sc, W, H, spp):
    r, c = sc.render, sc.cycles; r.engine = 'CYCLES'; c.device = 'CPU'; r.resolution_x, r.resolution_y = W, H; r.fps = FPS; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = float(E('NOISE', '0.02')); c.adaptive_min_samples = int(E('MINS', '10')); B = int(E('BOUNCE', '3')); c.max_bounces = B + 1; c.diffuse_bounces = B; c.glossy_bounces = 2; c.transmission_bounces = B; c.transparent_max_bounces = int(E('TRANSP', '10')); c.use_light_tree = False; c.use_fast_gi = E('GI', '1') == '1'; c.fast_gi_method = 'REPLACE'; c.ao_bounces_render = 2; sc.world.light_settings.distance = 6;  c.sample_clamp_indirect = 6; c.sample_clamp_direct = 0; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = 0.5
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'; r.use_motion_blur = True; r.motion_blur_shutter = path.SHUT * 2; r.motion_blur_position = 'CENTER'; r.use_persistent_data = True; c.debug_use_spatial_splits = False
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = E('LOOK', 'AgX - Medium High Contrast'); sc.view_settings.exposure = float(E('EXPO', '0.8')); r.image_settings.file_format = 'PNG'; r.image_settings.color_depth = '8'
    n = int(E('THREADS', '0')); r.threads_mode = 'FIXED' if n else 'AUTO'; r.threads = n or r.threads
    if E('CROP'): r.use_border = r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = map(float, E('CROP').split(','))
if __name__ == '__main__':
    D, A, O, fr = sys.argv[1:5]; W, H, spp = map(int, (sys.argv[5:8] + ['960', '540', '32'])[:3]) if len(sys.argv) > 7 else (960, 540, 32)
    F = [int(x) for x in fr.split(',')] if '-' not in fr else list(range(int(fr.split('-')[0]), int(fr.split('-')[1]) + 1)); os.makedirs(O, exist_ok=True); sc, RR, co, C = build(D, A); setup(sc, W, H, spp)
    for m in bpy.data.materials: m.cycles.emission_sampling = 'NONE'      # (the haze is a faint light of every surface: nothing to aim at)
    say('ready'); peak = lambda: int(open('/proc/self/status').read().split('VmHWM:')[1].split()[0]) // 1024
    for f in F:
        t = time.time(); [R.pose(f) for R in RR]; _, co.data.lens, co.data.dof.focus_distance, co.data.dof.aperture_fstop, co.data.shift_y = C[3 * f + 1]; sc.cycles.seed = f; sc.view_settings.exposure = float(E('EXPO', EXPO[sum(f >= c for c in path.CUTS) - 1])); sc.render.motion_blur_shutter = 2 * path.shut(f); sc.frame_set(f); sc.render.filepath = f'{O}/{f:04d}.png'; bpy.ops.render.render(write_still=True); say('picture', f, round(time.time() - t, 1), 's, memory', peak(), 'MB')
