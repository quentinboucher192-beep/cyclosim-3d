"""What every film uses: words for materials, sky and sun, meshes, scattering, the hand that holds the camera."""
import sys, os, math, time, re, json, numpy as np
import bpy; from mathutils import Matrix, Vector, Euler
import path; from path import HALF, FPS, smooth
T0 = time.time(); say = lambda *a: print(f'[{time.time() - T0:6.1f}]', *a, flush=True)
E = os.environ.get
HAZE = [0.46, 0.60, 0.84]; AIR = 0.50
GL = np.linspace(0, 1, 401)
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
def haze(t, b, dist):
    """the air between the eye and what is far: it dims the surface and adds its own light (alpha of the leaves still counts)"""
    lp, cam = t.n('LightPath'), t.n('CameraData'); f = t.math('SUBTRACT', 1.0, t.math('POWER', 2.718, t.math('DIVIDE', cam.outputs['View Distance'], -dist))); f = t.math('MULTIPLY', f, lp.outputs['Is Camera Ray']); i = b.inputs['Base Color']
    src = i.links[0].from_socket if i.links else tuple(i.default_value); t.l(t.mix(f, src, (0, 0, 0)), i); b.inputs['Emission Color'].default_value = (*HAZE, 1); t.l(t.math('MULTIPLY', f, AIR), b.inputs['Emission Strength'])
def read_hdr(f):
    im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; w, h = im.size; a = np.empty(w * h * 4, 'f4'); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[..., :3]
def put_image(n, a):
    h, w = a.shape[:2]; im = bpy.data.images.new(n, w, h, float_buffer=True, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1), 'f4')], 2).astype('f4').ravel()); im.update(); im.pack(); return im
def mesh(sc, n, v, f, uv=None, **at):
    me = bpy.data.meshes.new(n); me.from_pydata(v, [], np.asarray(f).tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    if uv is not None: me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.asarray(uv)[np.asarray(f).ravel()].astype('f4').ravel())
    for k, a in at.items(): me.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(a, 'f4'))
    o = bpy.data.objects.new(n, me); sc.collection.objects.link(o); return o
def quads(a, b): i = (np.arange(a - 1)[:, None] * b + np.arange(b - 1)[None]).ravel(); return np.stack([i, i + 1, i + b + 1, i + b], 1)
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
def hand(t, a=1.0, o=0): return a * np.array([math.sin(t * 2.1 + o) * 0.5 + math.sin(t * 4.7 + 2 * o + 1) * 0.22 + math.sin(t * 9.1 + o) * 0.06, math.sin(t * 1.7 + 3 + o) * 0.5 + math.sin(t * 5.3 + o) * 0.22 + math.sin(t * 8.3 + 5) * 0.06])
def glide(u, r=0.22): m = (GL[1:] + GL[:-1]) / 2; g = np.interp(m, [0, r, 1 - r, 1], [0.12, 1, 1, 0.12]); return float(np.interp(u, GL, np.concatenate([[0], np.cumsum(g)]) / g.sum()))      # slow start, even pace, slow end
def bike_matrix(r, j):
    """the bike on the road: turned to where it goes, on the slope, leaning about the line under its tyres"""
    h, g, ln, sw = r['h'][j], r['g'][j], r['lean'][j], r['sway'][j]; f = np.array([math.cos(h), math.sin(h), g]); f /= np.linalg.norm(f); rt = np.array([math.sin(h), -math.cos(h), 0]); u = np.cross(rt, f); a = ln - sw      # (positive: to the left; the sway is counted to the right, as in the app)
    x, z = rt * math.cos(a) + u * math.sin(a), u * math.cos(a) - rt * math.sin(a); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2] = x, f, z; M[:3, 3] = r['pos'][j] + np.array([0, 0, -0.004]) + np.array([0, 0, 1]) * 0.012 * (1 - min(1, abs(r['off'][j]) / HALF)); return M
def setup(sc, W, H, spp):
    r, c = sc.render, sc.cycles; r.engine = 'CYCLES'; c.device = 'CPU'; r.resolution_x, r.resolution_y = W, H; r.fps = FPS; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = float(E('NOISE', '0.02')); c.adaptive_min_samples = int(E('MINS', '10')); B = int(E('BOUNCE', '3')); c.max_bounces = B + 1; c.diffuse_bounces = B; c.glossy_bounces = 2; c.transmission_bounces = B; c.transparent_max_bounces = int(E('TRANSP', '10')); c.use_light_tree = False; c.use_fast_gi = E('GI', '1') == '1'; c.fast_gi_method = 'REPLACE'; c.ao_bounces_render = 2; sc.world.light_settings.distance = 6;  c.sample_clamp_indirect = 6; c.sample_clamp_direct = 0; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = 0.5
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'; r.use_motion_blur = True; r.motion_blur_shutter = path.SHUT * 2; r.motion_blur_position = 'CENTER'; r.use_persistent_data = True; c.debug_use_spatial_splits = False
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = E('LOOK', 'AgX - Medium High Contrast'); sc.view_settings.exposure = float(E('EXPO', '1.0')); r.image_settings.file_format = 'PNG'; r.image_settings.color_depth = '8'
    n = int(E('THREADS', '0')); r.threads_mode = 'FIXED' if n else 'AUTO'; r.threads = n or r.threads
    if E('CROP'): r.use_border = r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = map(float, E('CROP').split(','))
CLEAR = False
def sky(sc, A, file, az, low=None, gain=(1, 1, 1), sky_gain=(1, 1, 1), ground=(0.20, 0.19, 0.165), soft=0.53, sun_k=1.0, under=0.93):
    """the photographed sky, turned so that the sun stands `az` degrees to the right of +Y; the sun itself is a lamp (low: its height, else that of the photograph)"""
    a = np.array(read_hdr(f'{A}/{file}_{E("SKY", "2k")}.hdr')); h, w = a.shape[:2]; k = max(1, w // 1024); small = lambda q: q[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3)); L = small(a).max(2); j, i = np.unravel_index(L.argmax(), L.shape)
    want = (0.5 - math.radians(90 - az) / (2 * math.pi)) % 1.0; a = np.roll(a, round((want - (i + 0.5) / (w // k)) * w), 1) * np.array(sky_gain); se = (j + 0.5) / (h // k) * math.pi - math.pi / 2; sa = math.radians(90 - az)
    el = (np.arange(h) + 0.5) / h * math.pi - math.pi / 2; aa = -((np.arange(w) + 0.5) / w - 0.5) * 2 * math.pi; D = np.stack([np.cos(el)[:, None] * np.cos(aa)[None], np.cos(el)[:, None] * np.sin(aa)[None], np.repeat(np.sin(el)[:, None], w, 1)], -1); sd = np.array([math.cos(se) * math.cos(sa), math.cos(se) * math.sin(sa), math.sin(se)])
    ang = np.degrees(np.arccos(np.clip(D @ sd, -1, 1))); ring = np.median(a[(ang > 6) & (ang < 8)], 0); m = ang < 6; dO = (np.cos(el) * (math.pi / h) * (2 * math.pi / w))[:, None]
    sun = ((np.maximum(a - ring, 0) * m[..., None]) * dO[..., None]).sum((0, 1)); keep = np.where(m[..., None], np.minimum(a, ring), a); keep = np.minimum(keep, np.maximum(ring * 6, 1e-3)); sk = (keep * np.maximum(D[..., 2:], 0) * dO[..., None]).sum((0, 1)); say('sun', np.degrees([se, sa]).round(1), 'irradiance', sun.round(2), 'sky', sk.round(2))
    if CLEAR: up_ = np.degrees(el)[:, None]; wt = np.exp(-(np.maximum(up_, 0) / 11.0) ** 1.4)[..., None] * (up_ > -1)[..., None]; gr = keep[..., 1:2]; aw = np.clip((ang - 25) / 50, 0, 1)[..., None]; keep = keep * (1 - wt) + wt * (gr ** 4 + 0.78 ** 4) ** 0.25 * (np.array((0.93, 1.0, 1.03)) * (1 - aw) + np.array((0.84, 1.0, 1.19)) * aw)      # (the photograph has brown dust along the horizon away from the sun: clear sea air instead)
    dn = sk + sun * 0.29; keep[:h // 2 - 2] = dn * np.array(ground) / math.pi; j = h // 2; keep[j - int(h * 8 / 180):j] = keep[j + 2:j + 6].mean(0)[None] * under; lo = small(keep)
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; t = T(wd.node_tree, A); bg = wd.node_tree.nodes['Background']; lp = t.n('LightPath'); e1, e2 = t.n('TexEnvironment'), t.n('TexEnvironment'); e1.image, e2.image = put_image('sky', keep), put_image('light', lo); t.l(t.mix(lp.outputs['Is Camera Ray'], e2.outputs[0], e1.outputs[0]), bg.inputs[0]); wd.cycles.sampling_method = 'MANUAL'; wd.cycles.sample_map_resolution = 512
    se = math.radians(low) if low else se; sd = np.array([math.cos(se) * math.cos(sa), math.cos(se) * math.sin(sa), math.sin(se)]); sun = sun * np.array(gain) * sun_k
    if sun.max() > 0.01: l = bpy.data.lights.new('sun', 'SUN'); o = bpy.data.objects.new('sun', l); sc.collection.objects.link(o); o.rotation_euler = Vector(sd).to_track_quat('Z', 'Y').to_euler(); m = float(sun.max()); l.energy = m; l.color = (sun / m).tolist(); l.angle = math.radians(soft)
    return sd
def quadmesh(sc, n, V, F, m, uv=None, **at):
    """a mesh of four-sided faces with one material"""
    o = mesh(sc, n, V, F, uv, **at); o.data.materials.append(m); return o
def proto(c, n, V, F, m, uv=None, **at):
    """a mesh that only exists in a collection, to be scattered"""
    me = bpy.data.meshes.new(n); me.from_pydata(np.asarray(V).tolist(), [], np.asarray(F).tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); me.materials.append(m)
    if uv is not None: me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.asarray(uv)[np.asarray(F).ravel()].astype('f4').ravel())
    for k, a in at.items(): me.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(a, 'f4'))
    o = bpy.data.objects.new(n, me); c.objects.link(o); return o
def aim(c, a, t, w=0.010, roll=0.0):
    """a level camera at c that looks at a, held by a hand -> matrix, forward, shift"""
    up = np.array([0, 0, 1.0]); hw = hand(t); sd = np.cross(a - c, up); sd /= np.linalg.norm(sd); D = np.linalg.norm(a - c); c = c + sd * hw[0] * w + up * hw[1] * w; a = a + (sd * hw[1] * 0.9 + up * hw[0]) * 0.006 * D * (w / 0.010)
    M = np.eye(4); fd = a - c; tilt = fd[2] / math.hypot(fd[0], fd[1]); fd[2] = 0; fd /= np.linalg.norm(fd); x = np.cross(fd, up); x /= np.linalg.norm(x); y = np.cross(x, fd); x, y = x * math.cos(roll) + y * math.sin(roll), y * math.cos(roll) - x * math.sin(roll); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, -fd, c; return M, fd, tilt
def key_camera(sc, camera, R):
    cd = bpy.data.cameras.new('camera'); co = bpy.data.objects.new('camera', cd); sc.collection.objects.link(co); sc.camera = co; C = [camera(f, k * path.shut(f)) for f in range(path.N) for k in (-1, 0, 1)]; R.key(co, np.array([c[0] for c in C])); cd.dof.use_dof = True; cd.clip_end = 30000; cd.clip_start = 0.02; return co, C
def shoot(build, camera):
    """scene.py <folder of the data> <assets> <out> <pictures: 12,40 or 0-44> [W H samples]"""
    D, A, O, fr = sys.argv[1:5]; W, H, spp = map(int, (sys.argv[5:8] + ['960', '540', '32'])[:3]) if len(sys.argv) > 7 else (960, 540, 32); F = [int(x) for x in fr.split(',')] if '-' not in fr else list(range(int(fr.split('-')[0]), int(fr.split('-')[1]) + 1)); os.makedirs(O, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.fps = FPS; RR = build(sc, D, A); co, C = key_camera(sc, camera, RR[0]); setup(sc, W, H, spp)
    for m in bpy.data.materials: m.cycles.emission_sampling = 'NONE' if not m.get('lamp') else 'AUTO'      # (the haze is a faint light of every surface: nothing to aim at)
    say('ready')
    for f in F:
        t = time.time(); [R.pose(f) for R in RR]; _, co.data.lens, co.data.dof.focus_distance, co.data.dof.aperture_fstop, co.data.shift_y = C[3 * f + 1]; sc.cycles.seed = f; sc.render.motion_blur_shutter = 2 * path.shut(f); sc.frame_set(f); sc.render.filepath = f'{O}/{f:04d}.png'; bpy.ops.render.render(write_still=True); say('picture', f, round(time.time() - t, 1), 's')

