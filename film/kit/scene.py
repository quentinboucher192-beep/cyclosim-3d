"""The whole scene, and the pictures of it.
  python scene.py <data> <assets> <out> <frames: 12,40 or 0-44> [W H samples] ; env: SKY=8k CROP=x0,x1,y0,y1 LIGHT=1 BARE=1 THREADS"""
import sys, os, math, time, re, json, numpy as np
K = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, K)
import bpy; from mathutils import Matrix, Vector, Euler
import path, land; from path import place, road, ride, ROAD, FPS, SHOTS, V0, when, smooth, HALF; from land import *; from rider import Rider, curves; from riders import LOOKS; from crops import *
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
AIRY = 42000.0      # dry, cold air: one sees the summits as they are
def air(t, b):
    """the air between the eye and what is far; its colour is that of the sky low down in the same direction"""
    lp, cam, geo = t.n('LightPath'), t.n('CameraData'), t.n('NewGeometry'); i = t.n('SeparateXYZ'); t.l(geo.outputs['Incoming'], i.inputs[0]); f = t.math('MULTIPLY', t.math('SUBTRACT', 1.0, t.math('POWER', 2.718, t.math('DIVIDE', cam.outputs['View Distance'], -AIRY))), lp.outputs['Is Camera Ray']); q = t.n('CombineXYZ'); t.l(t.math('MULTIPLY', i.outputs[0], -1.0), q.inputs[0]); t.l(t.math('MULTIPLY', i.outputs[1], -1.0), q.inputs[1]); q.inputs[2].default_value = 0.05
    e = t.n('TexEnvironment'); e.image = bpy.data.images['air']; t.l(q.outputs[0], e.inputs[0]); s = b.inputs['Base Color']; src = s.links[0].from_socket if s.links else tuple(s.default_value); t.l(t.mix(f, src, (0, 0, 0)), s); t.l(e.outputs[0], b.inputs['Emission Color']); t.l(f, b.inputs['Emission Strength']); return f
# ------------------------------------------------------------------ sky
def read_hdr(f):
    im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; w, h = im.size; a = np.empty(w * h * 4, 'f4'); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[..., :3]
def put_image(n, a):
    h, w = a.shape[:2]; im = bpy.data.images.new(n, w, h, float_buffer=True, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1), 'f4')], 2).astype('f4').ravel()); im.update(); im.pack(); return im
LOW, SIDE = 23.0, -63.0      # the sun: height, and how far to the right of where they go (degrees)
SUNC, SUNK = np.array([1.0, 0.90, 0.76]), 6.5
def sky(sc, A):
    a = read_hdr(f'{A}/sky_{E("SKY", "2k")}.hdr'); h, w = a.shape[:2]; k = max(1, w // 1024); b = a[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3)); L = b.max(2); j, i = np.unravel_index(L.argmax(), L.shape); se = (j + 0.5) / (h // k) * math.pi - math.pi / 2
    want = (0.5 - (math.pi / 2 - math.radians(SIDE)) / (2 * math.pi)) * w; a = np.roll(a, round(want - (i + 0.5) * k), 1); up = math.radians(LOW) - se; el = (np.arange(h) + 0.5) / h * math.pi - math.pi / 2; az = -((np.arange(w) + 0.5) / w - 0.5) * 2 * math.pi
    # the photograph was taken when the sun touched the ground: it is lifted by a few degrees, the zenith stays
    src = np.where(el > 0, el - up * np.clip(1 - el / math.radians(60), 0, 1), el); q_ = math.radians(1.7); src = np.where(el > 0, math.radians(0.6) + q_ * np.logaddexp(0, (src - math.radians(0.6)) / q_), src);      # (never a sharp stop: that would draw a line across the sky)
    r = (src + math.pi / 2) / math.pi * h - 0.5; r0 = np.clip(np.floor(r).astype(int), 0, h - 2); f = (r - r0)[:, None, None]; a = a[r0] * (1 - f) + a[r0 + 1] * f
    from scipy.ndimage import gaussian_filter1d as g1; lu = a.mean(2, keepdims=True); soft_ = g1(a * np.minimum(1, np.median(lu, 1, keepdims=True) * 2.0 / np.maximum(lu, 1e-6)), w / 360 * 2.5, axis=1, mode='wrap'); lw = np.clip((math.radians(11) - el) / math.radians(7), 0, 1)[:, None, None] * (el > 0)[:, None, None]; a = (a * (1 - lw) + soft_ * lw).astype('f4'); del soft_
    sd = np.array([math.cos(math.radians(LOW)) * math.sin(math.radians(SIDE)), math.cos(math.radians(LOW)) * math.cos(math.radians(SIDE)), math.sin(math.radians(LOW))])
    D = np.stack([np.cos(el)[:, None] * np.cos(az)[None], np.cos(el)[:, None] * np.sin(az)[None], np.repeat(np.sin(el)[:, None], w, 1)], -1).astype('f4'); ang = np.degrees(np.arccos(np.clip(D @ sd.astype('f4'), -1, 1))); ring = np.median(a[(ang > 8) & (ang < 9)], 0); hb = ss(3.5, 10.0, ang)[..., None].astype('f4'); a = a * hb + ring.astype('f4') * (1 - hb)      # (the burnt place of the photograph: smoothed out, the glow is drawn below)
    keep = np.where((ang < 3.5)[..., None], np.minimum(a, ring), a); q = np.median(keep[(el > 0.05) & (el < 1.0)]) * 5.0; y = keep.mean(2, keepdims=True); keep = keep * np.where(y > q, (q + (y - q) * 1.6 * q / (y - q + 1.6 * q)) / np.maximum(y, 1e-6), 1.0); lum = keep.mean(2, keepdims=True); warm = np.clip(lum / q - 0.6, 0, 1); keep = keep * (1 - warm) + warm * (keep * 0.45 + 0.55 * lum * np.array([1.18, 1.0, 0.72]));      # (round the sun the picture is burnt: softened, so that the disc stands out)
    dO = (np.cos(el) * (math.pi / h) * (2 * math.pi / w))[:, None]; E0 = (keep * np.maximum(D[..., 2:], 0) * dO[..., None]).sum((0, 1)); gain = 1.0 / E0.mean(); keep *= gain; ring = ring * gain; E0 = E0 * gain; say('sky on flat ground', E0.round(2), 'round the sun', ring.round(2))
    sun = SUNC * SUNK; keep[:h // 2] = (E0 + sun * sd[2]) * np.array([0.30, 0.23, 0.13]) / math.pi; j = h // 2; keep[j - int(h * 6 / 180):j] = keep[j + 2:j + 5].mean(0)[None] * 0.9
    lo = keep.reshape(h // k, k, w // k, k, 3).mean((1, 3)); n = lo.shape[0]; band = lo[n // 2 + n * 2 // 180:n // 2 + n * 6 // 180].mean(0); from_ = np.concatenate([band] * 3); g = np.exp(-0.5 * (np.arange(-120, 121) / 30) ** 2); g /= g.sum(); band = np.stack([np.convolve(from_[:, c], g, 'same') for c in range(3)], 1)[len(band):2 * len(band)]; put_image('air', np.repeat(band[None], 8, 0) * E_AIR)
    glow = np.exp(-ang / 0.8) * 3.0 + np.exp(-ang / 3.0) * 0.8; keep = keep + glow[..., None].astype('f4') * SUNC * (el > -0.02)[:, None, None]; keep = np.where((ang < 0.42)[..., None], np.maximum(keep, 60 * np.array([1.0, 0.80, 0.52])), keep)      # (the disc: a little large, as the eye and a lens see it)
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
def box(t, A, name, size, vec=None, data=False):
    x = t.n('TexImage', projection='BOX', projection_blend=0.3); x.image = bpy.data.images.load(f'{A}/tex/{name}.jpg', check_existing=True); x.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; t.l(t.scale(vec or t.n('NewGeometry').outputs['Position'], 1 / size), x.inputs[0]); return x.outputs[0]
def snow_mat(A, name, kind):
    """snow: `kind` wall (with its layers, its dirt), field, lump, far (with rock where it is steep)"""
    m, nt, b = new_mat(name); t = T(nt, A); geo = t.n('NewGeometry'); P = geo.outputs['Position']; col = (0.845, 0.865, 0.885); b.inputs['Roughness'].default_value = 0.62; b.inputs['Specular IOR Level'].default_value = 0.22; big, fine = t.noise(P, 0.9, 4, 0.6), t.noise(P, 34, 5, 0.68)
    if kind in ('far', 'near'):
        sn = t.n('SeparateXYZ'); t.l(geo.outputs['Normal'], sn.inputs[0]); n1, n2 = t.noise(P, 0.012, 7, 0.66), t.noise(P, 0.0022, 5, 0.6); up = t.math('ADD', sn.outputs[2], t.math('MULTIPLY', t.math('SUBTRACT', n1, 0.5), 0.42)); up = t.math('ADD', up, t.math('MULTIPLY', t.math('SUBTRACT', n2, 0.5), 0.35)); rk = t.ramp(up, 0.80, 0.70) if kind == 'far' else t.ramp(up, 0.86, 0.79); st = t.noise(t.scale(P, 1.0), 0.035, 6, 0.7); rc = t.mix(st, (0.060, 0.056, 0.055), (0.200, 0.180, 0.165)); t.l(t.mix(rk, col, rc), b.inputs['Base Color'])
        bp = t.n('Bump'); bp.inputs['Distance'].default_value = 9.0 if kind == 'far' else 1.3; t.l(t.math('MULTIPLY', t.noise(P, 0.03, 8, 0.66), t.math('ADD', 0.25, rk)), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); air(t, b); return m
    dep = 0.004
    if kind == 'wall':
        at = t.n('Attribute', attribute_name='wall'); q = t.n('SeparateColor'); t.l(at.outputs['Color'], q.inputs[0]); z, under, back = q.outputs; s = at.outputs['Alpha']; cv = t.n('CombineXYZ'); t.l(t.math('MULTIPLY', s, 0.16), cv.inputs[0]); t.l(t.math('ADD', z, t.math('MULTIPLY', big, 0.10)), cv.inputs[1]); L1 = t.n('TexNoise'); t.l(cv.outputs[0], L1.inputs[0]); L1.inputs['Scale'].default_value = 3.6; L1.inputs['Detail'].default_value = 4; L1.inputs['Roughness'].default_value = 0.68; lay = L1.outputs[0]; face = t.ramp(back, 0.10, 0.0)
        # layers: old dense snow a little darker and bluer, two or three thin ones with the dust of a storm in them
        col = t.mix(t.math('MULTIPLY', t.ramp(lay, 0.42, 0.66), t.math('MULTIPLY', face, 0.65)), col, (0.70, 0.755, 0.80))
        for h, w, k in ((1.02, 0.045, 0.55), (2.30, 0.030, 0.75), (3.32, 0.05, 0.45)): line = t.math('ABSOLUTE', t.math('SUBTRACT', t.math('ADD', z, t.math('MULTIPLY', t.math('SUBTRACT', t.noise(P, 0.35, 5, 0.6), 0.5), 0.42)), h)); col = t.mix(t.math('MULTIPLY', t.math('MULTIPLY', t.ramp(line, w, w * 0.2), face), t.math('MULTIPLY', t.ramp(t.noise(P, 1.3, 4, 0.65), 0.34, 0.60), k)), col, (0.50, 0.435, 0.355))
        # what the wheels and the plough throw: grey at the foot, less and less higher up
        dirt = t.math('MULTIPLY', t.ramp(t.math('ADD', z, t.math('MULTIPLY', t.math('SUBTRACT', t.noise(P, 2.2, 6, 0.7), 0.5), 1.5)), 0.85, -0.10), face); spots = t.ramp(t.noise(P, 26, 4, 0.7), 0.60, 0.70); low = t.ramp(z, 1.9, 0.1); col = t.mix(t.math('MULTIPLY', dirt, 0.62), col, (0.305, 0.270, 0.235)); col = t.mix(t.math('MULTIPLY', t.math('MULTIPLY', spots, low), t.math('MULTIPLY', face, 0.7)), col, (0.17, 0.145, 0.12)); dep = 0.012
        t.l(t.mix(t.math('MULTIPLY', t.ramp(lay, 0.50, 0.62), face), (0.62, 0.62, 0.62), (0.34, 0.34, 0.34)), b.inputs['Roughness'])
    elif kind == 'lump': rnd = t.n('ObjectInfo').outputs['Random']; col = t.mix(t.math('MULTIPLY', rnd, t.ramp(t.noise(P, 6, 4, 0.7), 0.35, 0.7)), col, (0.42, 0.38, 0.335)); dep = 0.008
    elif kind == 'slush': col = t.mix(t.ramp(t.noise(P, 5, 5, 0.7), 0.30, 0.66), (0.50, 0.50, 0.50), (0.22, 0.205, 0.185)); t.l(t.ramp(big, 0.4, 0.6, 0.12, 0.5), b.inputs['Roughness']); dep = 0.012
    t.put(b.inputs['Base Color'], (*col, 1) if isinstance(col, tuple) else col); b.inputs['Subsurface Weight'].default_value = 0.0; bp = t.n('Bump'); bp.inputs['Distance'].default_value = dep; t.l(t.math('ADD', fine, t.math('MULTIPLY', t.noise(P, 7, 5, 0.62), 1.6)), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); air(t, b); return m
def attr4(o, n, a): o.data.attributes.new(n, 'FLOAT_COLOR', 'POINT').data.foreach_set('color', a.astype('f4').ravel())
def make_road(sc, A):
    """black asphalt, wet from the snow that melts: a thin film that runs down, drier backs, grit"""
    s = np.concatenate([np.arange(-190, -30, 0.5), np.arange(-30, 110, 0.08), np.arange(110, 470, 0.7)]); d = np.linspace(-HALF - 0.7, HALF + 0.7, 70); S, D = np.meshgrid(s, d, indexing='ij'); S, D = S.ravel(), D.ravel(); p = place(S, D); form = lambda S, D: 0.006 * fbm(S, D, 1.5, 3, 0.5, 2) + 0.012 * fbm(S, D, 6, 2, 0.5, 4) + 0.035 * (1 - ss(0, HALF, np.abs(D))); relief = form(S, D); line = path._R['A']; p[:, 2] += relief - form(S, np.interp(S, line['s'], line['off']))      # (nought where the wheels roll)
    if True: pass
    a, b_ = len(s), len(d); i = (np.arange(a - 1)[:, None] * b_ + np.arange(b_ - 1)[None]).ravel(); o = mesh(sc, 'road', p, np.stack([i, i + 1, i + b_ + 1, i + b_], 1)[:, ::-1])
    # how wet: water runs from the feet of the walls, across and down; more of it where it lies lower
    run = fbm(S / 9 + 0.25 * D, D / 0.55, 1, 4, 0.55, 3); w = 0.55 * fbm(S, D, 4.5, 4, 0.55, 1) + 0.35 * run + 0.35 * ss(1.4, HALF, np.abs(D)) - 9 * relief + 0.12; attr4(o, 'wet', np.stack([w * 0.5 + 0.5, np.abs(D), 0 * S, 0 * S + 1], 1))
    m, nt, b = new_mat('asphalt'); t = T(nt, A); P = t.n('NewGeometry').outputs['Position']; c, h = box(t, A, 'asphalt_02_diff', 2.4), box(t, A, 'asphalt_02_disp', 2.4, None, True); q = t.n('SeparateColor'); at = t.n('Attribute', attribute_name='wet'); t.l(at.outputs['Color'], q.inputs[0]); wet = t.ramp(t.math('ADD', q.outputs[0], t.math('MULTIPLY', t.math('SUBTRACT', t.noise(P, 1.9, 6, 0.66), 0.5), 0.45)), 0.40, 0.62); film = t.ramp(t.math('SUBTRACT', t.math('ADD', q.outputs[0], t.math('MULTIPLY', t.math('SUBTRACT', t.noise(P, 1.2, 5, 0.6), 0.5), 0.35)), t.math('MULTIPLY', h, 0.10)), 0.56, 0.68)
    dark = t.mix(1.0, c, t.mix(wet, (0.36, 0.36, 0.375), (0.135, 0.135, 0.142)), 'MULTIPLY'); grit = t.math('MULTIPLY', t.ramp(q.outputs[1], HALF - 0.75, HALF + 0.15), t.ramp(t.noise(P, 4.5, 6, 0.72), 0.44, 0.62)); col = t.mix(t.math('MULTIPLY', grit, 0.75), dark, t.mix(t.noise(P, 60, 3, 0.7), (0.05, 0.043, 0.036), (0.21, 0.185, 0.155))); t.l(col, b.inputs['Base Color']); r = t.mix(wet, (0.72, 0.72, 0.72), (0.27, 0.27, 0.27)); t.l(t.mix(film, r, (0.045, 0.045, 0.045)), b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = 0.42
    bp = t.n('Bump'); bp.inputs['Distance'].default_value = 0.006; t.l(t.math('MULTIPLY', h, t.math('SUBTRACT', 1.0, t.math('MULTIPLY', film, 0.93))), bp.inputs['Height']); t.l(bp.outputs[0], b.inputs['Normal']); air(t, b); o.data.materials.append(m); say('road')
def make_snow(sc, A):
    c = 2.0 if E('LIGHT') else 1.0; wm = snow_mat(A, 'wall', 'wall'); fine = np.arange(-24, 100, 0.045 * c); zs = np.concatenate([np.linspace(0, 0.94, int(100 / c)), np.linspace(0.945, 1.0, 14)]); back = np.concatenate([np.arange(0.05, 1.5, 0.06 * c), np.geomspace(1.55, 30, int(90 / c))])
    for sg in (-1, 1):
        for nm, s, z, bk in (('a', np.arange(-175, -23.9, 0.35), zs[::3], back[::3]), ('b', fine, zs, back), ('c', np.arange(99.9, 460, 0.7), zs[::3], back[::3])): z = np.append(z, 1.0) if z[-1] < 1 else z; p, f, a, _, _ = wall(s, sg, z, bk); o = mesh(sc, f'wall{nm}{sg}', p, f); attr4(o, 'wall', a); o.data.materials.append(wm)
    say('walls'); fm = snow_mat(A, 'far', 'far'); nm_ = snow_mat(A, 'field', 'near')
    def grid(name, x, y, mat, keep):
        X, Y = np.meshgrid(x, y, indexing='ij'); X, Y = X.ravel(), Y.ravel(); z, a = country(X, Y); z = np.where(a < 26, z - 0.35 - 5.0 * ss(26, 12, a), z); j = keep(X, Y, a); b_ = len(y); i = (np.arange(len(x) - 1)[:, None] * b_ + np.arange(b_ - 1)[None]).ravel(); q = np.stack([i, i + b_, i + b_ + 1, i + 1], 1); q = q[j[q].all(1)]; mesh(sc, name, np.stack([X, Y, z], 1), q).data.materials.append(mat)
    grid('field', np.arange(-330, 331, 2.0 * c), np.arange(-330, 420, 2.0 * c), nm_, lambda X, Y, a: a > 14); u = np.sinh(np.linspace(-4.0, 4.0, int(1100 / c))) / math.sinh(4.0) * 8900; grid('summits', u, u, fm, lambda X, Y, a: (np.abs(X) > 300) | (Y > 390) | (Y < -300)); say('summits')
    # what lies at the feet of the walls: lumps that fell, crumbs, slush
    r = np.random.default_rng(8); lm, sm = snow_mat(A, 'lump', 'lump'), snow_mat(A, 'slush', 'slush'); C = variants('lump', [lump(np.random.default_rng(40 + i), i) for i in range(12)], lm); D_ = variants('slush', [lump(np.random.default_rng(60 + i), i) for i in range(6)], sm); lt = 0.5 if E('LIGHT') else 1.0
    n = int(26000 * lt); s, sg = r.uniform(-30, 105, n), r.choice([-1, 1], n); d = FOOT - 0.10 - np.abs(r.normal(0, 0.20, n)) * (1 + 1.2 * ss(0.1, 0.5, fbm(s, sg * 4.0, 5, 3, 0.55, 2))); sz = np.minimum(0.016 * r.pareto(1.75, n) + 0.014, 0.30); ok = d > HALF - 0.55 - 0.9 * (sz < 0.03); s, sg, d, sz = s[ok], sg[ok], d[ok], sz[ok]; p = place(s, sg * d); p[:, 2] += sz * 0.28; k = len(s); scatter(sc, 'lumps', C, p, r.uniform(0, 6.28, (k, 3)), sz[:, None] * r.uniform(0.7, 1.2, (k, 3)), r.integers(0, 12, k)); tot = k
    n = int(17000 * lt); s, sg = r.uniform(-30, 105, n), r.choice([-1, 1], n); d = HALF + 0.30 - np.abs(r.normal(0, 0.16, n)); p = place(s, sg * d); sz = r.uniform(0.03, 0.10, n); p[:, 2] += 0.002; scatter(sc, 'slush', D_, p, np.stack([r.normal(0, 0.1, n), r.normal(0, 0.1, n), r.uniform(0, 6.28, n)], 1), np.stack([sz, sz, sz * 0.32], 1), r.integers(0, 6, n)); tot += n
    n = int(5000 * lt); s, sg = r.uniform(-30, 100, n), r.choice([-1, 1], n); a = np.abs(r.normal(0, 1.1, n)) + 0.1; edge = FOOT + 0.045 * top(s, 1) + 0.36; h = np.where(sg > 0, top(s, 1) + beyond(s, a, 1), top(s, -1) + beyond(s, a, -1)); p = place(s, sg * (edge + a)); sz = np.minimum(0.02 * r.pareto(1.9, n) + 0.015, 0.22); p[:, 2] += h - 0.02 + sz * 0.15; scatter(sc, 'blown', C, p, r.uniform(0, 6.28, (n, 3)), sz, r.integers(0, 12, n)); say('lumps', tot + n)
    # tall poles that mark the road in winter
    pm = plain_mat('pole', None, 0.7, attr=1, spread=0.1); H = Heap()
    for k, s in enumerate(np.arange(-90, 150, 18.0)):
        for sg in (-1, 1): s1 = s + 4 * (sg > 0) + r.normal(0, 0.6); e = FOOT + 1.15 + r.uniform(0, 0.5); z = float(top(np.array([s1]), sg)[0] + beyond(np.array([s1]), np.array([0.8]), sg)[0]); p = place(np.array([s1]), sg * e)[0] + [0, 0, z]; l = np.array([r.normal(0, 0.05), r.normal(0, 0.05), 1.0]); h = r.uniform(1.3, 1.9); [H.add(*tube((p + l * np.linspace(a, b, 3)[:, None])[None], np.full(3, 0.028), 9), c) for a, b, c in ((-0.6, h * 0.55, (0.24, 0.16, 0.095)), (h * 0.55, h * 0.86, (0.50, 0.045, 0.025)), (h * 0.86, h, (0.24, 0.16, 0.095)))]
    v, f, c_ = H.out(); o = mesh(sc, 'poles', v, f); o.data.materials.append(pm); attr4(o, 'col', np.concatenate([c_, np.ones((len(c_), 1))], 1)); return C
# ------------------------------------------------------------------ snow that lets go of the top of the wall
class Falls:
    def __init__(s, sc, C):
        r = np.random.default_rng(14); s.o = []; dt = 1 / 240
        for f0, at in path.FALLS:
            for i in range(34):
                sz = float(np.clip(0.05 * (r.pareto(1.5) + 1), 0.04, 0.26)); o = bpy.data.objects.new('fall', C.objects[r.integers(0, 12)].data); sc.collection.objects.link(o); t0 = f0 / FPS + abs(r.normal(0, 0.22)); H = float(top(np.array([at]), 1)[0]); q = np.array([at + r.normal(0, 0.30), FOOT + 0.045 * H + 0.30, H - r.uniform(0.0, 0.25)]); v = np.array([r.normal(0, 0.15), -r.uniform(0.2, 0.7), 0.0]); g = -9.81; tr = []; wall_ = lambda z: FOOT + 0.045 * z + 0.17 * (z > 1.42) + 0.13 * (z > 2.85) - sz * 0.6
                for k in range(int(4.6 / dt)):
                    if k * dt > t0 - f0 / FPS + 0: v[2] += g * dt; q = q + v * dt
                    if q[2] < sz * 0.45: q[2] = sz * 0.45; v[2] = -v[2] * 0.22 if v[2] < -0.5 else 0; v[:2] *= 0.72 if v[2] else 0.965
                    if q[1] > wall_(q[2]) and q[2] < H - 0.35: q[1] = wall_(q[2]); v[1] = -abs(v[1]) * 0.5 - r.uniform(0.05, 0.30); v[2] *= 0.86
                    tr.append(q.copy())
                s.o.append((o, sz, r.uniform(0.75, 1.2, 3), r.uniform(0, 6.28, 3), r.normal(0, 5, 3), f0 / FPS, np.array(tr)))
        T_ = path.instants()
        for o, sz, sh, e0, om, t0, tr in s.o:
            k = np.clip(((T_ - t0) / dt).astype(int), 0, len(tr) - 1); q = tr[k]; p = place(q[:, 0], q[:, 1]); p[:, 2] += q[:, 2]; roll = np.linalg.norm(np.diff(tr, axis=0, prepend=tr[:1]), axis=1).cumsum()[k]; M = np.array([np.array(Matrix.LocRotScale(Vector(p[j]), Euler(e0 + om * 0.35 * roll[j]), Vector(sh * sz))) for j in range(len(T_))]); Rider.key(None, o, M); o.scale = sh * sz
    def pose(s, f): pass
class Powder:
    """the dust of snow that goes with it, and hangs in the light"""
    def __init__(s, sc, A):
        r = np.random.default_rng(15); n = 9000; s.sc = sc; s.t, s.p, s.v, s.r = [], [], [], []
        for f0, at in path.FALLS: H = float(top(np.array([at]), 1)[0]); t = f0 / FPS + np.abs(r.normal(0, 0.35, n)); s.t.append(t); s.p.append(np.stack([at + r.normal(0, 0.35, n), FOOT + 0.36 - np.abs(r.normal(0, 0.10, n)), H - r.uniform(0, 1.8, n)], 1)); s.v.append(np.stack([r.normal(0.1, 0.25, n), -np.abs(r.normal(0.35, 0.3, n)), -np.abs(r.normal(1.1, 0.7, n))], 1)); s.r.append(np.clip(r.lognormal(0, 0.5, n) * 0.0040, 0.0012, 0.013))
        s.t, s.p, s.v, s.r = (np.concatenate(x) for x in (s.t, s.p, s.v, s.r)); s.m = snow_mat(A, 'powder', 'plain'); s.o = bpy.data.objects.new('powder', bpy.data.meshes.new('powder')); sc.collection.objects.link(s.o)
    def pose(s, f):
        a = when(f) - s.t; j = (a > 0) & (a < 2.6); a, p, v, r = a[j][:, None], s.p[j], s.v[j], s.r[j]; k = 1.3; e = (1 - np.exp(-k * a)) / k; q = p + v * e + np.array([0, 0, -0.55]) * a * a / (1 + 0.6 * a); j = q[:, 2] > 0; q, r, a = q[j], r[j], a[j]; me = bpy.data.meshes.new(f'powder{f}')
        if len(q): P = place(q[:, 0], q[:, 1]); P[:, 2] += q[:, 2]; r = r * np.clip(1.25 - a[:, 0] / 2.4, 0.2, 1); V = P[:, None] + OCT_V[None] * r[:, None, None]; me.from_pydata(V.reshape(-1, 3), [], (OCT_F[None] + np.arange(len(P))[:, None, None] * 6).reshape(-1, 3).tolist())
        me.materials.append(s.m); old = s.o.data; s.o.data = me; bpy.data.meshes.remove(old)
# ------------------------------------------------------------------ helpers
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
# ------------------------------------------------------------------ camera
def hand(t, a=1.0, o=0): return a * np.array([math.sin(t * 2.1 + o) * 0.5 + math.sin(t * 4.7 + 2 * o + 1) * 0.22 + math.sin(t * 9.1 + o) * 0.06, math.sin(t * 1.7 + 3 + o) * 0.5 + math.sin(t * 5.3 + o) * 0.22 + math.sin(t * 8.3 + 5) * 0.06])
GL = np.linspace(0, 1, 401)
ez = lambda a, b, t: a + (b - a) * (t * t * (3 - 2 * t) * 0.65 + t * 0.35)
def glide(u, r=0.22): m = (GL[1:] + GL[:-1]) / 2; g = np.interp(m, [0, r, 1 - r, 1], [0.12, 1, 1, 0.12]); return float(np.interp(u, GL, np.concatenate([[0], np.cumsum(g)]) / g.sum()))      # slow start, even pace, slow end
def camera(f, k=0.0):
    """picture f (+k) -> where the camera is, where it looks, its lens, what is sharp, its aperture"""
    i, (f0, n) = [(i, x) for i, x in enumerate(SHOTS) if x[0] <= f][-1]; t = when(f, k); u = (f - f0 + k) / n; up = np.array([0, 0, 1.0]); hw = hand(t); e = glide(u); m = lambda a, b, e=e: a + (b - a) * e; W = np.linspace(-0.45, 0.45, 13)
    A = np.array([np.mean(ride(t + W, 'A')[q]) for q in ('s', 'off')]); at = lambda s, d, z: place(np.array([s]), d)[0] + up * z
    if i == 0:      # from over the snow: a small rider at the bottom of the cut, the summits; the camera comes down along the edge of the wall
        c = at(A[0] + m(-17.5, -7.6), m(2.6, 1.95), m(7.6, 3.4)); a = at(A[0] + m(14, 8), m(-0.7, 0.0), m(2.7, 1.5)); lens = m(27, 27); focus = at(A[0], A[1], 0.8); fst = 8; w = 0.04
    elif i == 1:    # close, along the wall: chain, wet wheel, then up to the hands and the face
        q = float(smooth(0.05, 0.95, u)); c = at(A[0] + 0.10 + 1.55 * q, A[1] - 1.90 + 0.55 * q, 0.40 + 0.62 * q); a = at(A[0] - 0.08 + 0.42 * q, A[1] + 0.05, 0.42 + 0.74 * q); lens = m(38, 46); focus = at(A[0] + 0.02 + 0.30 * q, A[1] - 0.08, 0.6); fst = 3.5; w = 0.006
    elif i == 2:    # in front of them, going back, low on the wet road: out of the saddle, a lump of snow lets go behind
        c = at(A[0] + m(4.9, 3.5), m(-0.95, -1.05), m(0.44, 0.70)); a = at(A[0] - 0.2, A[1] + m(0.25, 0.10), m(1.36, 1.22)); lens = m(31, 33); focus = at(A[0] + 0.4, A[1], 1.0); fst = 5.0; w = 0.010
    else:           # from behind in the shadow, round and up while they come into the sun
        q = float(smooth(0.10, 1.0, u)); c = at(A[0] - 4.3 + 0.5 * q, A[1] + 0.75 + 1.25 * q, 0.62 + 1.40 * q); a = at(A[0] + 1.6 + 0.4 * q, A[1] - 0.25 - 0.55 * q, 1.22 - 0.16 * q); lens = m(31, 26); focus = at(A[0], A[1], 1.0); fst = 5.6; w = 0.010
    sd = np.cross(a - c, up); sd /= np.linalg.norm(sd); D = np.linalg.norm(a - c); c = c + sd * hw[0] * w + up * hw[1] * w; a = a + (sd * hw[1] * 0.9 + up * hw[0]) * 0.006 * D
    M = np.eye(4); fd = a - c; tilt = fd[2] / math.hypot(fd[0], fd[1]); fd[2] = 0; fd /= np.linalg.norm(fd); rl = 0.0      # (the camera stays level: uprights stay upright; the picture is moved up or down behind the lens)
    x = np.cross(fd, up); x /= np.linalg.norm(x); y = np.cross(x, fd); x, y = x * math.cos(rl) + y * math.sin(rl), y * math.cos(rl) - x * math.sin(rl); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, -fd, c
    return M, lens, float((focus - c) @ fd), fst, tilt * lens / 36
def bike_matrix(r, j, size=1.0):
    """the bike on the road: turned to where it goes, on the slope, leaning about the line under its tyres"""
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw      # (positive: to the left; the sway is counted to the right, as in the app)
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.020 * 0; M[:3, :3] *= size; return M
def build(D, A):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sky(sc, A); make_road(sc, A); C = make_snow(sc, A); RR = []
    for who, q in path.RIDERS.items(): R = Rider(D, who, f'{K}/rider', LOOKS[who], 1); r = ride(path.instants(), who); Z = np.eye(4); Z[1, 3] = -0.09; R.key(R.root, np.array([bike_matrix(r, j, q['size']) for j in range(len(r['h']))]) @ Z); RR.append(R)
    say('riders'); RR += [Falls(sc, C), Powder(sc, A)]
    cd = bpy.data.cameras.new('camera'); co = bpy.data.objects.new('camera', cd); sc.collection.objects.link(co); sc.camera = co; C = [camera(f, k * path.shut(f)) for f in range(path.N) for k in (-1, 0, 1)]; Rider.key(RR[0], co, np.array([c[0] for c in C])); cd.dof.use_dof = True; cd.clip_end = 60000; cd.clip_start = 0.02
    return sc, RR, co, C
EXPO = (0.25, 0.46, 0.36, 0.32)      # one exposure for each shot, as with a real camera
def setup(sc, W, H, spp):
    r, c = sc.render, sc.cycles; r.engine = 'CYCLES'; c.device = 'CPU'; r.resolution_x, r.resolution_y = W, H; r.fps = FPS; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = float(E('NOISE', '0.02')); c.adaptive_min_samples = int(E('MINS', '10')); B = int(E('BOUNCE', '5')); c.max_bounces = B + 1; c.diffuse_bounces = B; c.glossy_bounces = 2; c.transmission_bounces = B; c.transparent_max_bounces = int(E('TRANSP', '10')); c.use_light_tree = False; c.use_fast_gi = E('GI', '0') == '1'; c.fast_gi_method = 'REPLACE'; c.ao_bounces_render = 2; sc.world.light_settings.distance = 6;  c.sample_clamp_indirect = 6; c.sample_clamp_direct = 0; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = 0.5
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'; r.use_motion_blur = True; r.motion_blur_shutter = path.SHUT * 2; r.motion_blur_position = 'CENTER'; r.use_persistent_data = True; c.debug_use_spatial_splits = False
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = E('LOOK', 'AgX - Medium High Contrast'); sc.view_settings.exposure = float(E('EXPO', '0.6')); r.image_settings.file_format = 'PNG'; r.image_settings.color_depth = '8'
    n = int(E('THREADS', '0')); r.threads_mode = 'FIXED' if n else 'AUTO'; r.threads = n or r.threads
    if E('CROP'): r.use_border = r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = map(float, E('CROP').split(','))
if __name__ == '__main__':
    D, A, O, fr = sys.argv[1:5]; W, H, spp = map(int, (sys.argv[5:8] + ['960', '540', '32'])[:3]) if len(sys.argv) > 7 else (960, 540, 32)
    F = [int(x) for x in fr.split(',')] if '-' not in fr else list(range(int(fr.split('-')[0]), int(fr.split('-')[1]) + 1)); os.makedirs(O, exist_ok=True); sc, RR, co, C = build(D, A); setup(sc, W, H, spp)
    for m in bpy.data.materials: m.cycles.emission_sampling = 'NONE'      # (the haze is a faint light of every surface: nothing to aim at)
    say('ready'); peak = lambda: int(open('/proc/self/status').read().split('VmHWM:')[1].split()[0]) // 1024
    for f in F:
        t = time.time(); [R.pose(f) for R in RR]; _, co.data.lens, co.data.dof.focus_distance, co.data.dof.aperture_fstop, co.data.shift_y = C[3 * f + 1]; sc.cycles.seed = f; sc.view_settings.exposure = float(E('EXPO', EXPO[sum(f >= c for c in path.CUTS) - 1])); sc.render.motion_blur_shutter = 2 * path.shut(f); sc.frame_set(f); sc.render.filepath = f'{O}/{f:04d}.png'; bpy.ops.render.render(write_still=True); say('picture', f, round(time.time() - t, 1), 's, memory', peak(), 'MB')
