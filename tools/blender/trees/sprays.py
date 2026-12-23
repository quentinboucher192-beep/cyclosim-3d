# sprays.py <sources dir> <work dir> <group: spruce|pine|leaves|foot> [names,...]
# Run with a Python that has bpy (Blender as a module), pillow and scipy.
#
# Composes real twigs (Poly Haven) and photographed leaves (ambientCG) into
# branch ends ("sprays") of half a metre to three metres, and renders each of
# them in Cycles, straight on, as the picture of a foliage card: colour without
# any light, coverage, normals, the light that reaches the inside (AO), and a
# random number for each leaf (the game can take leaves away one by one).
# A spray grows along +Y; +Z is the side of the sky. Broadleaf sprays are
# rendered from three sides: `_top`, `_side` and `_end` are pictures of the
# very same twigs, for cards that cross each other along the branch.
# The frames are wide: nothing may touch their border, where it would be cut
# along a straight line (atlas.py checks it, and trims the empty part).
import bpy, sys, os, re, math, json
import numpy as np
from mathutils import Vector, Matrix, Euler

SRC, WORK, GROUP = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), sys.argv[3]
ONLY = sys.argv[4].split(',') if len(sys.argv) > 4 else None
PPM = 256  # pixels per metre of the cards
SAMPLES = int(os.environ.get('SAMPLES', 64))
os.makedirs(os.path.join(WORK, 'sprays'), exist_ok=True)

FIR = os.path.join(SRC, 'ph/fir_tree_01/fir_tree_01_1k.blend')
PINE = os.path.join(SRC, 'ph/pine_sapling_medium/pine_sapling_medium_1k.blend')


# ---------------------------------------------------------------- scene ---
def link(o, coll=None):
    (coll or bpy.context.scene.collection).objects.link(o)
    return o


def open_twigs(path, names):
    """Opens a Poly Haven file and keeps only the given twigs, needles realized."""
    bpy.ops.wm.open_mainfile(filepath=path, use_scripts=False, load_ui=False)
    sc = bpy.context.scene
    have = {o.name for o in sc.objects}
    for n in names:
        if n not in have:
            link(bpy.data.objects[n])
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    meshes = {}
    for n in names:
        g = bpy.data.objects[n].evaluated_get(dg).evaluated_geometry()  # (kept while its mesh is copied)
        m = g.mesh.copy()
        m.name = 'twig ' + n
        m.use_fake_user = True
        meshes[n] = m
    return meshes


def clear_objects():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)


def setup_scene():
    sc = bpy.context.scene
    r = sc.render
    r.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = SAMPLES
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    sc.cycles.seed = 7
    sc.cycles.max_bounces = 1
    sc.cycles.transparent_max_bounces = 64
    sc.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
    sc.cycles.filter_width = 1.2  # crisp needles
    r.threads_mode = 'FIXED'
    r.threads = 2
    r.film_transparent = True
    r.use_persistent_data = False
    try:
        r.image_settings.media_type = 'MULTI_LAYER_IMAGE'
    except Exception:
        pass
    r.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
    r.image_settings.color_depth = '16'
    r.resolution_percentage = 100
    vl = sc.view_layers[0]
    vl.use_pass_diffuse_color = True
    vl.use_pass_normal = True
    vl.use_pass_ambient_occlusion = True
    vl.use_pass_z = True
    for a in list(vl.aovs):
        vl.aovs.remove(a)
    for n in ('leaf', 'rnd'):
        a = vl.aovs.add()
        a.name = n
        a.type = 'VALUE'
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    w.light_settings.distance = 0.35
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 100
    link(cam)
    sc.camera = cam
    return sc, cam


# The sides a spray is seen from: the axes of the picture (right, up, toward
# the eye). `side`: the sky is on the left; `end`: from the tip, the sky above.
VIEWS = {'top': ((1, 0, 0), (0, 1, 0), (0, 0, 1)), 'side': ((0, 0, -1), (0, 1, 0), (1, 0, 0)), 'end': ((-1, 0, 0), (0, 0, 1), (0, 1, 0))}


def shoot(name, x0, y0, w, h, view='top', ppm=PPM):
    """Renders the rectangle (x0, y0, w, h) of the plane of a view."""
    PPM = ppm
    sc = bpy.context.scene
    cam = sc.camera
    px, py = round(w * PPM / 8) * 8, round(h * PPM / 8) * 8
    w, h = px / PPM, py / PPM
    right, up, back = (Vector(v) for v in VIEWS[view])
    m = Matrix((right, up, back)).transposed().to_4x4()
    m.translation = right * (x0 + w / 2) + up * (y0 + h / 2) + back * 20
    cam.matrix_world = m
    cam.data.ortho_scale = max(w, h)
    sc.render.resolution_x, sc.render.resolution_y = px, py
    out = os.path.join(WORK, 'sprays', name)
    sc.render.filepath = out + '.exr'
    bpy.ops.render.render(write_still=True)
    json.dump({'name': name, 'x0': x0, 'y0': y0, 'w': w, 'h': h, 'px': [px, py], 'ppm': PPM, 'axes': VIEWS[view]}, open(out + '.json', 'w'))
    print('SPRAY', name, px, py, flush=True)


# ------------------------------------------------------------ materials ---
def image(path, data=False):
    im = bpy.data.images.load(path, check_existing=True)
    im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    return im


def material(name, col, alpha=None, nor=None, leaf=1.0, gain=(1, 1, 1), sat=1.0, var=0.0, uv='UVMap', cut=0.0):
    """Plain matte material: photographed colour, cut-out, normal map.
    var: change of brightness and hue from one piece to the next."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    N, L = t.nodes.new, t.links.new
    uvn = N('ShaderNodeAttribute')
    uvn.attribute_name = uv
    ic = N('ShaderNodeTexImage')
    ic.image = image(col)
    L(uvn.outputs['Vector'], ic.inputs['Vector'])
    hs = N('ShaderNodeHueSaturation')
    hs.inputs['Saturation'].default_value = sat
    L(ic.outputs['Color'], hs.inputs['Color'])
    if var:
        oi = N('ShaderNodeObjectInfo')
        mr = N('ShaderNodeMapRange')
        mr.inputs['To Min'].default_value = 1 - var
        mr.inputs['To Max'].default_value = 1 + var
        L(oi.outputs['Random'], mr.inputs['Value'])
        L(mr.outputs['Result'], hs.inputs['Value'])
        # a second random number, for the hue
        mu = N('ShaderNodeMath')
        mu.operation = 'MULTIPLY'
        mu.inputs[1].default_value = 97.31
        L(oi.outputs['Random'], mu.inputs[0])
        fr = N('ShaderNodeMath')
        fr.operation = 'FRACT'
        L(mu.outputs[0], fr.inputs[0])
        mh = N('ShaderNodeMapRange')
        mh.inputs['To Min'].default_value = 0.5 - 0.05 * var
        mh.inputs['To Max'].default_value = 0.5 + 0.05 * var
        L(fr.outputs[0], mh.inputs['Value'])
        L(mh.outputs['Result'], hs.inputs['Hue'])
    mix = N('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1
    L(hs.outputs['Color'], mix.inputs[6])
    mix.inputs[7].default_value = (*gain, 1)
    d = N('ShaderNodeBsdfDiffuse')
    L(mix.outputs[2], d.inputs['Color'])
    if nor:
        inn = N('ShaderNodeTexImage')
        inn.image = image(nor, True)
        L(uvn.outputs['Vector'], inn.inputs['Vector'])
        nm = N('ShaderNodeNormalMap')
        nm.uv_map = uv
        L(inn.outputs['Color'], nm.inputs['Color'])
        L(nm.outputs['Normal'], d.inputs['Normal'])
    out = N('ShaderNodeOutputMaterial')
    if alpha:
        ia = N('ShaderNodeTexImage')
        ia.image = image(alpha, True)
        L(uvn.outputs['Vector'], ia.inputs['Vector'])
        tr = N('ShaderNodeBsdfTransparent')
        ms = N('ShaderNodeMixShader')
        fac = ia.outputs['Color']
        if cut:
            gt = N('ShaderNodeMath')
            gt.operation = 'GREATER_THAN'
            gt.inputs[1].default_value = cut
            L(fac, gt.inputs[0])
            fac = gt.outputs[0]
        L(fac, ms.inputs[0])
        L(tr.outputs[0], ms.inputs[1])
        L(d.outputs[0], ms.inputs[2])
        L(ms.outputs[0], out.inputs['Surface'])
    else:
        L(d.outputs[0], out.inputs['Surface'])
    ao = N('ShaderNodeOutputAOV')
    ao.aov_name = 'leaf'
    ao.inputs['Value'].default_value = leaf
    # the number of each leaf (nothing to do with its brightness)
    oi = N('ShaderNodeObjectInfo')
    mu = N('ShaderNodeMath')
    mu.operation = 'MULTIPLY'
    mu.inputs[1].default_value = 57.77
    L(oi.outputs['Random'], mu.inputs[0])
    fr = N('ShaderNodeMath')
    fr.operation = 'FRACT'
    L(mu.outputs[0], fr.inputs[0])
    ar = N('ShaderNodeOutputAOV')
    ar.aov_name = 'rnd'
    L(fr.outputs[0], ar.inputs['Value'])
    return m


# --------------------------------------------------------------- pieces ---
def frame(p, d, up=Vector((0, 0, 1)), scale=1.0, roll=0.0, flip=False):
    """Matrix of a piece that grows along its +Y: from p, toward d."""
    y = d.normalized()
    x = y.cross(up)
    if x.length < 1e-4:
        x = Vector((1, 0, 0))
    x.normalize()
    z = x.cross(y)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m = m @ Matrix.Rotation(roll, 4, 'Y')
    s = Matrix.Diagonal((-scale if flip else scale, scale, scale, 1))
    m = m @ s
    m.translation = p
    return m


AREA = [-1e9, 1e9, 1e9, -1e9]  # x min, x max, y max, y min of the card being filled


def inside(p):
    return AREA[0] < p.x < AREA[1] and AREA[3] < p.y < AREA[2]


def area(w, h, margin, bottom=-1e9):
    AREA[:] = [-w / 2 + margin, w / 2 - margin, h - margin, bottom]


def straighten(pts):
    """Brings the end of an axis back above its start (it keeps its bends)."""
    dx = pts[-1].x - pts[0].x
    for i, q in enumerate(pts):
        q.x -= dx * i / (len(pts) - 1)
    return pts


def put(mesh, mat):
    o = bpy.data.objects.new('p', mesh)
    o.matrix_world = mat
    return link(o)


def tube(points, radii, mat, sides=3):
    """A branch: a round curve through the points."""
    cu = bpy.data.curves.new('wood', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 1.0
    cu.bevel_resolution = sides
    s = cu.splines.new('POLY')
    s.points.add(len(points) - 1)
    for q, p, r in zip(s.points, points, radii):
        q.co = (*p, 1)
        q.radius = r
    cu.materials.append(mat)
    return link(bpy.data.objects.new('wood', cu))


def wander(rng, p, d, length, n, bend=0.0, noise=0.05, toward=None):
    """A slightly irregular axis: n+1 points from p along d, `bend` turning it
    toward the vector `toward`."""
    pts = [Vector(p)]
    d = Vector(d).normalized()
    for i in range(n):
        d = d + Vector(rng.normal(0, noise, 3))
        if toward is not None:
            d = d + toward * (bend / n)
        d.normalize()
        pts.append(pts[-1] + d * (length / n))
    return pts


def along(pts, t):
    """Point and direction at t (0..1) of a polyline."""
    f = max(0.0, min(0.9999, t)) * (len(pts) - 1)
    i = int(f)
    return pts[i].lerp(pts[i + 1], f - i), (pts[i + 1] - pts[i]).normalized()


def rot(v, axis, a):
    return Matrix.Rotation(a, 3, axis) @ v


# --------------------------------------------------------------- spruce ---
def spruce(todo):
    P = 'fir_tree_01_twig_'
    names = [P + n for n in ('main_a', 'main_b', 'main_c', 'tip_a', 'tip_b', 'tip_c', 'tip_d')]
    tw = open_twigs(FIR, names)
    tdir = os.path.join(SRC, 'ph/fir_tree_01/textures/fir_tree_01_')
    ext = lambda s: next(f for f in (tdir + s + '_1k.png', tdir + s + '_1k.jpg', tdir + s + '_1k.exr') if os.path.exists(f))
    needles = material('needles', ext('twig_diff'), ext('twig_alpha'), ext('twig_nor_gl'), 1.0, gain=(1.0, 1.0, 1.0), var=0.22)
    bark = material('bark', ext('bark_diff'), None, None, 0.0, uv='none')
    lib = {k[len(P):]: m for k, m in tw.items()}
    for m in lib.values():
        m.materials.clear()
        m.materials.append(needles)
    LEN = {'main_a': 2.14, 'main_b': 1.51, 'main_c': 2.16, 'tip_a': 0.52, 'tip_b': 0.81, 'tip_c': 0.74, 'tip_d': 1.88}

    def shoot_piece(rng, p, d, length, up):
        """A needled shoot of about `length` metres: the scanned twigs, twice
        over with another roll (spruce needles stand all round the shoot)."""
        if length > 0.24:
            k = ['main_a', 'main_c', 'tip_d'][rng.integers(3)]
        elif length > 0.13:
            k = ['main_b', 'main_b', 'tip_d', 'main_c'][rng.integers(4)]
        else:
            k = ['tip_a', 'tip_b', 'tip_c'][rng.integers(3)]
        s = length / LEN[k]
        s = min(max(s, 0.11), 0.19)  # needles of 1.7 to 2.8 cm
        if not inside(p + d.normalized() * LEN[k] * s * 0.9):
            return
        for r in (0.0, 1.0):
            put(lib[k], frame(p, d, up, s * (1 - 0.12 * r), rng.normal(0, 0.25) + r * rng.choice([-1, 1]) * rng.uniform(0.6, 1.2), rng.random() < 0.5))

    def branchlet(rng, p, d, length, up, droop, wood, toward=Vector((0, 0.35, -1))):
        """A secondary branch: an axis dressed with shoots on both sides, that
        bends toward `toward`."""
        n = max(3, int(length / 0.08))
        pts = wander(rng, p, d, length, n, bend=droop, noise=0.045, toward=toward)
        tube(pts, [wood * (1 - 0.75 * i / n) for i in range(n + 1)], bark, 1)
        side = 1 if rng.random() < 0.5 else -1
        s = 0.03 + rng.uniform(0, 0.02)
        while s < length * 0.97:
            q, a = along(pts, s / length)
            left = length - s
            l = min(0.30, 0.07 + 0.55 * left) * rng.uniform(0.75, 1.15)
            b = rot(a, up, side * rng.uniform(0.65, 0.95))
            b = b + up * rng.normal(-0.05, 0.16)
            shoot_piece(rng, q, b, l, up)
            side = -side
            s += rng.uniform(0.032, 0.05)
        q, a = along(pts, 0.96)
        shoot_piece(rng, q, a, 0.16, up)

    def flat(name, seed, L, W, gap):
        """A branch seen from above: a long flat frond."""
        rng = np.random.default_rng(seed)
        clear_objects()
        setup_scene()
        area(1.24, 2.62, 0.015)
        n = 14
        pts = straighten(wander(rng, (0, -0.02, 0), (0, 1, 0), L, n, noise=0.035))
        for q in pts:
            q.z = 0
        tube(pts, [0.016 * (1 - 0.8 * i / n) for i in range(n + 1)], bark, 2)
        side = 1
        s = 0.06
        up = Vector((0, 0, 1))
        while s < L * 0.985:
            t = s / L
            # outline: opens fast near the trunk, longest at a third, then tapers
            env = min(1.0, (t + 0.10) / 0.34) ** 0.8 * (1 - max(0.0, t - 0.22) / 0.80) ** 0.9
            l = W * env * rng.uniform(0.72, 1.12) + 0.05
            if rng.random() < gap:
                l *= 0.45
            q, a = along(pts, t)
            ang = side * (1.05 - 0.42 * t + rng.normal(0, 0.09))
            d = rot(a, up, ang)
            d.z = rng.normal(-0.10, 0.07)
            branchlet(rng, q, d, l, up, 0.28, 0.005)
            side = -side
            s += rng.uniform(0.036, 0.062) * (1.25 - 0.35 * t)
        q, a = along(pts, 0.985)
        shoot_piece(rng, q, a, 0.22, up)
        shoot(name, -0.78, -0.24, 1.56, 3.00)

    def curtain(name, seed, L, H):
        """The same branch from the side: the branchlets hang under it. The
        branch runs along +Y near the left edge, down is +X."""
        rng = np.random.default_rng(seed)
        clear_objects()
        setup_scene()
        AREA[:] = [-0.02, 0.84, 2.27, -1e9]
        n = 14
        pts = [Vector((0.07 + 0.10 * math.sin(math.pi * min(1, i / n * 1.1)) + rng.normal(0, 0.006), L * i / n, 0)) for i in range(n + 1)]
        tube(pts, [0.016 * (1 - 0.8 * i / n) for i in range(n + 1)], bark, 2)
        s = 0.08
        up = Vector((0, 0, 1))
        while s < L * 0.98:
            t = s / L
            env = min(1.0, (t + 0.12) / 0.3) * (1 - max(0.0, t - 0.35) / 0.72) ** 0.8
            l = H * env * rng.uniform(0.45, 1.08) + 0.05
            q, a = along(pts, t)
            q = q + Vector((0, 0, rng.normal(0, 0.10)))
            d = Vector((1, 0.35 + 0.5 * t + rng.normal(0, 0.16), rng.normal(0, 0.12)))
            branchlet(rng, q, d, l, up, 0.0, 0.004)
            # short upright shoots on the back of the branch
            if rng.random() < 0.55:
                shoot_piece(rng, q, Vector((-0.45, 1, rng.normal(0, 0.5))), 0.13, up)
            s += rng.uniform(0.035, 0.055)
        q, a = along(pts, 0.98)
        shoot_piece(rng, q, a, 0.22, up)
        shoot(name, -0.22, -0.24, 1.24, 2.68)

    def end(name, seed, W, H, narrow=1.0):
        """The last metre and a half of a branch, seen from its tip: the
        branchlets of both sides bow down under their weight, others hang
        straight under the branch: a steep roof with a ragged edge, dark
        inside, and the young shoot of the tip in front."""
        rng = np.random.default_rng(seed)
        clear_objects()
        setup_scene()
        AREA[:] = [-1e9, 1e9, 1e9, -1e9]
        L = 1.45
        up, down = Vector((0, 0, 1)), Vector((0, 0, -1))
        axis = lambda s: Vector((0.025 * math.sin(s * 4 + seed), -s, 0.05 * math.exp(-s * 5) - 0.02 * s))
        tube([axis(L * i / 8) for i in range(9)], [0.004 + 0.010 * i / 8 for i in range(9)], bark, 2)
        s, side = 0.05, 1
        while s < L:
            env = min(1.0, 0.24 + s / 0.80)
            # both sides: out, then down
            l = W * env * rng.uniform(0.55, 1.15) + 0.05
            d = Vector((side * rng.uniform(0.45, 0.95), 0.45 + rng.normal(0, 0.15), rng.normal(-0.10, 0.16)))
            branchlet(rng, axis(s), d, l, up, rng.uniform(1.3, 2.3) * narrow, 0.004, down)
            # under the branch
            if s > 0.12 and rng.random() < 0.55:
                l = H * env * rng.uniform(0.35, 1.0) + 0.04
                d = Vector((rng.normal(0, 0.26), 0.20 + rng.normal(0, 0.12), -1))
                branchlet(rng, axis(s) + Vector((rng.normal(0, 0.05), 0, 0)), d, l, Vector((0, 1, 0)), 0.3, 0.003, down)
            # short shoots on its back
            if rng.random() < 0.45:
                shoot_piece(rng, axis(s), Vector((side * rng.uniform(0.1, 0.8), 0.6, rng.uniform(0.25, 0.8))), rng.uniform(0.08, 0.14), up)
            side = -side
            s += rng.uniform(0.038, 0.062)
        # the tip, and the two shoots beside it
        for a in (0.0, 0.75, -0.75):
            shoot_piece(rng, axis(0.0), Vector((math.sin(a), 1.0, 0.18 - 0.2 * abs(a))), 0.17 if a == 0 else 0.13, up)
        shoot(name, -W - 0.36, -H - 0.42, 2 * W + 0.72, H + 0.80, 'end')

    def leader(name, seed):
        """The top of the tree: the leading shoot and its last whorls."""
        rng = np.random.default_rng(seed)
        clear_objects()
        setup_scene()
        area(0.96, 1.76, 0.01)
        L = 1.62
        pts = straighten(wander(rng, (0, -0.02, 0), (0, 1, 0), L, 10, noise=0.012))
        tube(pts, [0.02 * (1 - 0.85 * i / 10) for i in range(11)], bark, 2)
        up = Vector((0, 0, 1))
        for w, y in enumerate((0.03, 0.22, 0.42, 0.66, 0.92, 1.18)):
            l = 0.50 * (1 - y / 1.75)
            for k in range(7):
                a = k / 7 * math.tau + w * 0.7 + rng.normal(0, 0.15)
                d = Vector((math.cos(a), 0.55 + 0.35 * y + rng.normal(0, 0.08), math.sin(a)))
                q, _ = along(pts, (y + 0.02) / L)
                branchlet(rng, q, d, l * rng.uniform(0.8, 1.1), up, -0.2, 0.004)
        s = 0.1
        while s < L:
            q, a = along(pts, s / L)
            b = rng.uniform(0, math.tau)
            shoot_piece(rng, q, Vector((math.cos(b) * 0.75, 1, math.sin(b) * 0.75)), 0.10, up)
            s += 0.03
        q, a = along(pts, 0.98)
        shoot_piece(rng, q, a, 0.14, up)
        shoot(name, -0.62, -0.30, 1.24, 2.16)

    jobs = {
        'spruce_flat_a': lambda n: flat(n, 11, 2.45, 0.57, 0.10),
        'spruce_flat_b': lambda n: flat(n, 12, 2.40, 0.54, 0.18),
        'spruce_side_a': lambda n: curtain(n, 21, 2.15, 0.66),
        'spruce_side_b': lambda n: curtain(n, 22, 2.05, 0.60),
        'spruce_end_a': lambda n: end(n, 25, 0.46, 0.34),
        'spruce_end_b': lambda n: end(n, 26, 0.36, 0.44, 1.2),
        'spruce_end_c': lambda n: end(n, 27, 0.30, 0.26, 0.8),
        'spruce_tip': lambda n: leader(n, 31),
    }
    for n, f in jobs.items():
        if not todo or n in todo:
            f(n)


# ----------------------------------------------------------------- pine ---
def pine(todo):
    P = 'pine_sapling_medium_twig_'
    names = [P + n + '_LOD0' for n in 'abcdefg']
    tw = open_twigs(PINE, names)
    tdir = os.path.join(SRC, 'ph/pine_sapling_medium/textures/pine_sapling_medium_')
    ext = lambda s: next(f for f in (tdir + s + '_1k.png', tdir + s + '_1k.jpg', tdir + s + '_1k.exr') if os.path.exists(f))
    needles = material('needles', ext('twig_diff'), ext('twig_alpha'), ext('twig_nor_gl'), 1.0, var=0.20)
    bark = material('bark', ext('bark_diff'), None, None, 0.0, uv='none')
    lib = {k[len(P):][0]: m for k, m in tw.items()}
    for m in lib.values():
        m.materials.clear()
        m.materials.append(needles)

    def fan(name, seed, L, spread, w, h, count):
        """The end of a limb: forks that turn up to the light, each one
        ending in dense tufts of needles."""
        rng = np.random.default_rng(seed)
        clear_objects()
        setup_scene()
        area(w, h, 0.02)
        up = Vector((0, 0, 1))
        n = 8
        axis = wander(rng, (0, -0.02, 0), (rng.normal(0, 0.05), 1, 0), L * 0.72, n, noise=0.05)
        tube(axis, [0.014 * (1 - 0.6 * i / n) for i in range(n + 1)], bark, 2)
        side = 1
        for k in range(count):
            t = 0.10 + 0.90 * (k + rng.uniform(0, 0.8)) / count
            q, a = along(axis, t)
            ang = side * rng.uniform(0.35, 1.0) * spread * (1.15 - 0.55 * t)
            d = rot(a, up, ang)
            d.z = rng.normal(0.0, 0.33)
            l = L * (0.52 - 0.22 * t) * rng.uniform(0.7, 1.15) + 0.06
            m = 5
            pts = wander(rng, q, d, l, m, bend=0.8, noise=0.06, toward=Vector((0, 1, 0)))
            tube(pts, [0.006 * (1 - 0.6 * i / m) for i in range(m + 1)], bark, 1)
            # tufts: at the tip and along the outer half
            for j in range(int(2 + l / 0.10)):
                u = 1.0 if j == 0 else rng.uniform(0.30, 0.98)
                p, b = along(pts, u)
                e = b if j == 0 else rot(b, up, rng.choice([-1, 1]) * rng.uniform(0.4, 1.0))
                e = e + Vector((0, 0.35, rng.normal(0, 0.35)))
                k2 = 'abcdeabcfg'[rng.integers(10)]
                # only the needled end of the scanned twig is wanted: its
                # bare stalk goes back into the limb
                s = rng.uniform(0.40, 0.56)
                e.normalize()
                stalk = 0.42 * s if k2 in 'abcfg' else 0.12 * s
                if not inside(p + e * ((0.75 if k2 in 'abcfg' else 0.4) * s - stalk * 0.8 + 0.02)):
                    continue
                put(lib[k2], frame(p - e * stalk * 0.8, e, up, s, rng.uniform(-0.6, 0.6), rng.random() < 0.5))
                if k2 in 'de':
                    put(lib[k2], frame(p - e * stalk * 0.8, e, up, s * 0.95, rng.uniform(1.0, 2.0), rng.random() < 0.5))
            side = -side
        shoot(name, -w / 2 - 0.22, -0.02, w + 0.44, h + 0.24)

    jobs = {
        'pine_a': lambda n: fan(n, 41, 1.05, 1.15, 1.28, 1.20, 13),
        'pine_b': lambda n: fan(n, 42, 0.95, 1.25, 1.28, 1.12, 12),
        'pine_c': lambda n: fan(n, 45, 0.85, 1.05, 1.04, 1.04, 10),
        'pine_d': lambda n: fan(n, 47, 0.95, 1.35, 1.36, 1.04, 13),
    }
    for n, f in jobs.items():
        if not todo or n in todo:
            f(n)


# --------------------------------------------------------------- leaves ---
def leaf_boxes(name):
    """Finds the leaves of an ambientCG sheet: for each, the end of its stalk
    and its tip (all stand upright on these sheets) and its half width."""
    from PIL import Image
    from scipy import ndimage
    d = os.path.join(SRC, 'acg', name)
    f = next(x for x in os.listdir(d) if x.endswith('_Opacity.jpg'))
    a = np.asarray(Image.open(os.path.join(d, f)).convert('L')) > 128
    lab, n = ndimage.label(ndimage.binary_closing(a, iterations=2))
    H, W = a.shape
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab)):
        ys, xs = np.nonzero(lab[sl] == i + 1)
        if len(xs) < 0.006 * W * H:
            continue
        ys, xs = ys + sl[0].start, xs + sl[1].start
        yb, yt = ys.max(), ys.min()
        xb, xt = xs[ys >= yb - 3].mean(), xs[ys <= yt + 3].mean()
        out.append({'base': (xb / W, 1 - yb / H), 'tip': (xt / W, 1 - yt / H), 'x': (xs.min() / W, xs.max() / W), 'aspect': W / H, 'order': (round(yt / H * 3), xs.min())})
    out.sort(key=lambda b: b['order'])
    return out


def leaf_mesh(box, mat, fold, curl, nx=4, ny=6):
    """One leaf, 1 unit from the end of the stalk to the tip, along +Y,
    folded along the midrib and curled toward -Z at the tip."""
    (bx, by), (tx, ty), (x0, x1), asp = box['base'], box['tip'], box['x'], box['aspect']
    ln = math.hypot((tx - bx) * asp, ty - by)
    pad = 0.012
    vs, uvs, fs = [], [], []
    for j in range(ny + 1):
        v = j / ny
        cx, cy = bx + (tx - bx) * v, by + (ty - by) * v
        cy += (-pad if j == 0 else pad if j == ny else 0)
        for i in range(nx + 1):
            u = x0 - pad + (x1 - x0 + 2 * pad) * i / nx
            X = (u - cx) * asp / ln
            Y = (cy - by) / ln
            Z = abs(X) * fold - curl * Y * Y
            vs.append((X, Y, Z))
            uvs.append((u, cy))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            fs.append((a, a + 1, a + nx + 2, a + nx + 1))
    m = bpy.data.meshes.new('leaf')
    m.from_pydata(vs, [], fs)
    uvl = m.uv_layers.new(name='UVMap')
    for l in m.loops:
        uvl.data[l.index].uv = uvs[l.vertex_index]
    m.shade_smooth()
    m.materials.append(mat)
    m.use_fake_user = True
    return m


def leaves(todo):
    # (a scene from factory settings writes no passes with Blender 5.3 as a
    # module; the scene of the fir file, emptied, does)
    open_twigs(FIR, ['fir_tree_01_twig_tip_c'])
    cache = {}

    def leafset(name, shapes=((0.18, 0.10), (0.30, 0.22), (0.10, -0.06)), skip=(), **kw):
        if name in cache:
            return cache[name]
        d = os.path.join(SRC, 'acg', name)
        f = lambda s: os.path.join(d, next(x for x in os.listdir(d) if x.endswith(s)))
        mat = material(name, f('_Color.jpg'), f('_Opacity.jpg'), f('_NormalGL.jpg'), 1.0, cut=0.5, **kw)
        boxes = [b for i, b in enumerate(leaf_boxes(name)) if i not in skip]
        cache[name] = [leaf_mesh(b, mat, *s) for b in boxes for s in shapes]
        return cache[name]

    barkf = os.path.join(SRC, 'acg/Bark014')
    barkc = os.path.join(barkf, next(x for x in os.listdir(barkf) if x.endswith('_Color.jpg')))
    wood = material('wood', barkc, None, None, 0.0, uv='none')
    Zp = Vector((0, 0, 1))

    def put_leaf(rng, lib, p, d, size, face=0.45, roll=0.6):
        """A leaf from p toward d; its blade turns to the light (+Z) with some
        disorder, `face` and `roll`."""
        if not inside(p + d.normalized() * size):
            return
        up = (Zp + Vector(rng.normal(0, face, 3))).normalized()
        put(lib[rng.integers(len(lib))], frame(p, d, up, size, rng.normal(0, roll), rng.random() < 0.5))

    def begin(seed):
        clear_objects()
        setup_scene()
        return np.random.default_rng(seed)

    def grow(rng, p, d, L, level, spec, out):
        """Shoots with side shoots: collects the axes, thickest first."""
        n = max(3, int(L / 0.07))
        pts = wander(rng, p, d, L, n, bend=spec['bend'], noise=spec['noise'], toward=spec['toward'])
        out.append((pts, L, level))
        if level >= spec['levels']:
            return
        side = 1 if rng.random() < 0.5 else -1
        s = L * spec['bare'][level]
        while s < L * 0.93:
            q, a = along(pts, s / L)
            l = (L - s) * spec['ratio'] * rng.uniform(0.65, 1.15) + spec['min']
            b = rot(a, Zp, side * rng.uniform(*spec['angle']))
            b.z = rng.normal(0, spec['depth'])
            grow(rng, q, b, l, level + 1, spec, out)
            side = -side
            s += rng.uniform(*spec['step'][level])

    def rosette(rng, lib, q, a, n, size, face, roll, long=(0.072, 0.138)):
        """The leaves gathered at the end of a shoot, spread all round it."""
        X = a.cross(Zp)
        X = X.normalized() if X.length > 0.05 else Vector((1, 0, 0))
        Y = a.cross(X)
        ph = rng.random() * 6.283
        for j in range(n):
            t = (j + 0.5) / n
            th = ph + j * 2.4 + rng.normal(0, 0.25)
            spread = 0.45 + 1.05 * t + rng.normal(0, 0.16)
            d = a * math.cos(spread) + (X * math.cos(th) + Y * math.sin(th)) * math.sin(spread)
            d.z -= 0.14  # (their weight)
            put_leaf(rng, lib, q - a * (0.008 * j), d, rng.uniform(*long) * size * (0.74 + 0.38 * t), face, roll)

    def three(name, views):
        """The same twigs from their three sides."""
        for v, (x0, y0, w, h) in views.items():
            shoot(name + '_' + v, x0, y0, w, h, v)

    def oak(name, seed, L, W, fill):
        """The end of an oak branch: a crooked axis, side shoots all round it
        (more of them on the sides), at the end of each one a bunch of leaves
        of every size, turned in every direction, and air between the
        bunches. W: how far the side shoots go; fill: how many leaves."""
        rng = begin(seed)
        AREA[:] = [-1e9, 1e9, 1e9, -0.16]
        lib = leafset('LeafSet016', shapes=((0.22, 0.12), (0.42, 0.34), (0.10, -0.10), (0.30, 0.02), (0.55, 0.20)), sat=0.92, var=0.24)
        n = max(5, int(L / 0.09))
        pts = [Vector((0, -0.02, 0))]
        d = Vector((0, 1, 0))
        for i in range(n):  # it turns a little at each bud
            d = (d + Vector((rng.normal(0, 0.20), 0.25, rng.normal(0.02, 0.15)))).normalized()
            pts.append(pts[-1] + d * (L / n))
        pts = straighten(pts)
        tube(pts, [0.0085 * (1 - 0.72 * i / n) for i in range(n + 1)], wood, 2)
        q, a = along(pts, 1.0)
        rosette(rng, lib, q, a, 8, 1.0, 0.50, 0.55)
        s, k = L * 0.20, 0
        while s < L * 0.95:
            q, a = along(pts, s / L)
            # round the axis: two rows on the sides, a few above and below
            side = 1 if k % 2 else -1
            az = rng.normal(0, 0.42) if rng.random() < 0.72 else rng.uniform(0.6, 1.5) * rng.choice([-1, 1])
            out = Vector((side * math.cos(az), 0, math.sin(az)))
            b = (a * rng.uniform(0.55, 1.05) + out).normalized()
            l = (0.10 + W * (1 - s / L) ** 0.8) * rng.uniform(0.55, 1.12)
            m = max(3, int(l / 0.06))
            sp = wander(rng, q, b, l, m, bend=0.45, noise=0.13, toward=Vector((0, 0.7, 0.45)))
            tube(sp, [0.0048 * (1 - 0.62 * i / m) for i in range(m + 1)], wood, 1)
            e, c = along(sp, 1.0)
            rosette(rng, lib, e, c, int(rng.integers(5, 9) * fill), rng.uniform(0.82, 1.06), 0.50, 0.55)
            # a second bunch on the longer ones, on a spur
            u = 0.40
            while u < 0.86 and l > 0.16:
                f, c = along(sp, u)
                g = (c * 0.5 + Vector((rng.normal(0, 0.8), rng.normal(0, 0.8), rng.uniform(0.1, 1.0)))).normalized()
                e = f + g * rng.uniform(0.03, 0.08)
                tube([f, e], [0.0024, 0.0018], wood, 1)
                rosette(rng, lib, e, g, int(rng.integers(3, 6) * fill), 0.88, 0.55, 0.6)
                u += rng.uniform(0.14, 0.24) / l * 0.6
            k += 1
            s += rng.uniform(0.036, 0.066)
        # single leaves along the axis
        s, side = L * 0.34, 1
        while s < L * 0.92:
            q, a = along(pts, s / L)
            d = rot(a, Zp, side * rng.uniform(0.7, 1.3))
            d.z = rng.normal(0.05, 0.5)
            put_leaf(rng, lib, q, d, rng.uniform(0.070, 0.120), 0.55, 0.6)
            side = -side
            s += rng.uniform(0.05, 0.10) / fill
        R = W + 0.42
        three(name, {'top': (-R, -0.16, 2 * R, L + 0.38), 'side': (-R, -0.16, 2 * R, L + 0.38), 'end': (-R, -R, 2 * R, 2 * R)})

    BIRCH = dict(shapes=((0.18, 0.10), (0.30, 0.22), (0.10, -0.06), (0.45, 0.10)), sat=0.95, var=0.20)

    def twig_leaves(rng, lib, pts, l, first, step, size, hang):
        """Small leaves on both sides of a thin twig; hang: they dangle from
        their stalk, each turned its own way."""
        s, side = first, 1 if rng.random() < 0.5 else -1
        while s < l + 0.02:
            q, a = along(pts, min(1.0, s / l))
            x = a.cross(Vector(rng.normal(0, 1, 3))).normalized() if hang else rot(a, Zp, side * 1.5708)
            d = a * rng.uniform(0.35, 1.1) + x * rng.uniform(0.5, 1.0) + Vector((0, 0, -0.45 * hang))
            up = Vector(rng.normal(0, 1, 3)) if hang else Zp + Vector(rng.normal(0, 0.55, 3))
            put(lib[rng.integers(len(lib))], frame(q, d, up.normalized(), rng.uniform(*size), rng.normal(0, 0.5), rng.random() < 0.5))
            side = -side
            s += rng.uniform(*step)

    def tress(name, seed, L, H, n):
        """Silver birch: a thin branch that goes out and bows down, with long
        fine twigs hanging from it, all of different lengths and starting
        at different places."""
        rng = begin(seed)
        lib = leafset('LeafSet014', **BIRCH)
        down = Vector((0, 0, -1))
        m = 8
        pts = wander(rng, (0, -0.02, 0), (0, 1, 0.38), L, m, bend=1.15, noise=0.05, toward=Vector((0, 0.35, -1)))
        pts = straighten(pts)
        tube(pts, [0.0050 * (1 - 0.66 * i / m) for i in range(m + 1)], wood, 1)
        twigs = [(pts, L, 0.10)]
        for k in range(n):
            t = 0.10 + 0.90 * (k + rng.uniform(0, 0.9)) / n
            q, a = along(pts, t)
            l = H * rng.uniform(0.42, 1.0) * (0.72 + 0.28 * math.sin(math.pi * min(1, t * 1.15)))
            d = a * 0.55 + Vector((rng.normal(0, 0.55), 0, rng.uniform(-0.6, 0.15)))
            c = max(6, int(l / 0.08))
            tw = wander(rng, q, d, l, c, bend=1.9, noise=0.055, toward=down)
            tube(tw, [0.0026 * (1 - 0.65 * i / c) for i in range(c + 1)], wood, 1)
            twigs.append((tw, l, 0.03))
            s = l * rng.uniform(0.10, 0.25)
            while s < l * 0.85:
                q, a = along(tw, s / l)
                l2 = min(0.32, 0.42 * (l - s) + 0.05) * rng.uniform(0.5, 1.15)
                d = a * 0.8 + Vector((rng.normal(0, 0.7), rng.normal(0, 0.7), 0))
                st = wander(rng, q, d, l2, 4, bend=1.0, noise=0.07, toward=down)
                tube(st, [0.0017 * (1 - 0.6 * i / 4) for i in range(5)], wood, 1)
                twigs.append((st, l2, 0.02))
                s += rng.uniform(0.09, 0.19)
        for tw, l, s0 in twigs:
            twig_leaves(rng, lib, tw, l, s0, (0.020, 0.034), (0.046, 0.074), 1)
        R = 0.62
        shoot(name + '_side', -0.40, -0.40, H + 0.85, L + 0.95, 'side')
        shoot(name + '_end', -R, -H - 0.50, 2 * R, H + 0.95, 'end')

    def birch(name, seed, L, W):
        """The end of a young birch branch that still rises: fine shoots on
        both sides, small leaves, a light and airy frond."""
        rng = begin(seed)
        lib = leafset('LeafSet014', **BIRCH)
        n = max(6, int(L / 0.08))
        pts = straighten(wander(rng, (0, -0.02, 0), (0, 1, 0), L, n, noise=0.06))
        tube(pts, [0.0052 * (1 - 0.7 * i / n) for i in range(n + 1)], wood, 1)
        twigs = [(pts, L, L * 0.16)]
        s, side = L * 0.10, 1
        while s < L * 0.94:
            q, a = along(pts, s / L)
            l = (0.07 + W * (1 - s / L) ** 0.75) * rng.uniform(0.6, 1.12)
            b = rot(a, Zp, side * rng.uniform(0.55, 0.95))
            b.z = rng.normal(0.05, 0.40)
            c = max(4, int(l / 0.07))
            tw = wander(rng, q, b, l, c, bend=0.55, noise=0.07, toward=Vector((0, 0.8, -0.5)))
            tube(tw, [0.0026 * (1 - 0.6 * i / c) for i in range(c + 1)], wood, 1)
            twigs.append((tw, l, 0.03))
            u = l * 0.22
            while u < l * 0.80:
                q2, a2 = along(tw, u / l)
                l2 = (0.05 + 0.42 * (l - u)) * rng.uniform(0.6, 1.1)
                b2 = rot(a2, Zp, rng.choice([-1, 1]) * rng.uniform(0.5, 0.95))
                b2.z = rng.normal(0, 0.40)
                st = wander(rng, q2, b2, l2, 3, bend=0.5, noise=0.07, toward=Vector((0, 0.7, -0.6)))
                tube(st, [0.0017, 0.0014, 0.0011, 0.0008], wood, 1)
                twigs.append((st, l2, 0.02))
                u += rng.uniform(0.07, 0.13)
            side = -side
            s += rng.uniform(0.045, 0.080)
        for tw, l, s0 in twigs:
            twig_leaves(rng, lib, tw, l, s0, (0.022, 0.036), (0.046, 0.072), 0)
        R = W + 0.34
        three(name, {'top': (-R, -0.10, 2 * R, L + 0.32), 'side': (-0.55, -0.10, 1.10, L + 0.32)})

    def leaves_along(rng, lib, pts, l, first, step, size, face, roll, young=1.0):
        """Two rows of leaves along a shoot; `young`: size of the last ones."""
        s, side = first, 1
        while s < l + 0.02:
            t = min(1.0, s / l)
            q, a = along(pts, t)
            d = rot(a, Zp, side * rng.uniform(0.70, 1.08) * (1 - 0.75 * max(0, t - 0.86) / 0.14))
            d.z = rng.normal(-0.06, 0.24)
            k = (0.76 + 0.30 * min(1, t * 2.5)) * (1 - (1 - young) * max(0, t - 0.4) / 0.6)
            put_leaf(rng, lib, q, d, rng.uniform(*size) * k, face, roll)
            side = -side
            s += rng.uniform(*step)

    HORNBEAM = dict(shapes=((0.10, 0.05), (0.22, 0.14), (0.05, -0.06)), sat=0.95, var=0.26)

    def hornbeam(name, seed, w, h, L):
        """The end of a branch: shoots in one plane, pleated pointed leaves."""
        rng = begin(seed)
        area(w, h, 0.012)
        lib = leafset('LeafSet001', **HORNBEAM)
        axes = []
        spec = dict(levels=2, bend=0.25, noise=0.08, toward=Vector((0, 1, 0)), bare=(0.10, 0.20), ratio=0.76, min=0.10, angle=(0.60, 1.05), depth=0.30, step=((0.075, 0.115), (0.14, 0.21)))
        grow(rng, (0, -0.02, 0), (0, 1, 0), L, 0, spec, axes)
        for pts, l, lev in axes:
            r = (0.006, 0.003, 0.002)[lev]
            pts = [q for i, q in enumerate(pts) if i < 2 or inside(q * 1.05)]
            tube(pts, [r * (1 - 0.6 * i / (len(pts) - 1)) for i in range(len(pts))], wood, 1)
            leaves_along(rng, lib, pts, l, 0.05, (0.030, 0.043), (0.082, 0.122), 0.42, 0.48)
        shoot(name, -w / 2 - 0.16, -0.02, w + 0.32, h + 0.18)

    def hornbeam_shoot(name, seed, w, h, L):
        """A long shoot of the year, with a few short side ones."""
        rng = begin(seed)
        area(w, h, 0.012)
        lib = leafset('LeafSet001', **HORNBEAM)
        n = int(L / 0.08)
        pts = straighten(wander(rng, (0, -0.02, 0), (0.05, 1, 0), L, n, noise=0.06))
        tube(pts, [0.005 * (1 - 0.75 * i / n) for i in range(n + 1)], wood, 1)
        leaves_along(rng, lib, pts, L, 0.10, (0.030, 0.042), (0.090, 0.125), 0.40, 0.45, 0.55)
        side = 1
        for t in (0.10, 0.22, 0.33, 0.45):
            q, a = along(pts, t)
            l = (0.24 - 0.2 * t) * rng.uniform(0.8, 1.2)
            d = rot(a, Zp, side * rng.uniform(0.6, 0.9))
            d.z = rng.normal(0, 0.35)
            sp = wander(rng, q, d, l, 3, bend=0.4, noise=0.06, toward=Vector((0, 1, 0)))
            tube(sp, [0.0025, 0.002, 0.0015, 0.001], wood, 1)
            leaves_along(rng, lib, sp, l, 0.03, (0.030, 0.042), (0.075, 0.110), 0.40, 0.45)
            side = -side
        shoot(name, -w / 2 - 0.14, -0.02, w + 0.28, h + 0.16)

    def box(name, seed, w, h, L):
        """The end of a branch with its side shoots, and all round them small
        twigs that were photographed whole."""
        rng = begin(seed)
        area(w, h, 0.01)
        lib = leafset('LeafSet002', shapes=((0.10, 0.12), (0.0, -0.05), (0.15, 0.25)), sat=0.95, var=0.22)
        axes = []
        spec = dict(levels=2, bend=0.35, noise=0.10, toward=Vector((0, 1, 0)), bare=(0.06, 0.12), ratio=0.74, min=0.06, angle=(0.65, 1.20), depth=0.42, step=((0.045, 0.075), (0.075, 0.115)))
        grow(rng, (0, -0.02, 0), (0, 1, 0), L, 0, spec, axes)
        for pts, l, lev in axes:
            r = (0.0045, 0.0025, 0.0016)[lev]
            pts = [q for i, q in enumerate(pts) if i < 2 or inside(q * 1.05)]
            tube(pts, [r * (1 - 0.6 * i / (len(pts) - 1)) for i in range(len(pts))], wood, 1)
            n = int(3 + l / 0.026)
            for j in range(n):
                t = (j + 0.6) / n
                q, a = along(pts, t)
                th = j * 2.4 + rng.normal(0, 0.4)
                spread = (0.95 - 0.70 * max(0, t - 0.5) / 0.5) * rng.uniform(0.75, 1.25)
                d = a * math.cos(spread) + Vector((math.cos(th), 0, math.sin(th) * 0.7)) * math.sin(spread)
                put_leaf(rng, lib, q, d, rng.uniform(0.060, 0.095), 0.45, 0.7)
        shoot(name, -w / 2 - 0.12, -0.10, w + 0.24, h + 0.22)

    jobs = {
        'oak_a': lambda n: oak(n, 61, 1.12, 0.52, 1.0),
        'oak_b': lambda n: oak(n, 62, 0.98, 0.50, 0.85),
        'oak_c': lambda n: oak(n, 64, 0.74, 0.40, 1.1),
        'birch_a': lambda n: tress(n, 71, 0.55, 1.20, 13),
        'birch_b': lambda n: tress(n, 72, 0.45, 0.85, 10),
        'birch_c': lambda n: birch(n, 73, 0.88, 0.40),
        'hornbeam_a': lambda n: hornbeam(n, 81, 0.96, 0.96, 0.86),
        'hornbeam_b': lambda n: hornbeam(n, 82, 0.88, 0.96, 0.88),
        'hornbeam_c': lambda n: hornbeam(n, 84, 0.96, 0.80, 0.70),
        'hornbeam_shoot': lambda n: hornbeam_shoot(n, 86, 0.40, 1.12, 1.02),
        'box_a': lambda n: box(n, 91, 0.80, 0.72, 0.64),
        'box_b': lambda n: box(n, 92, 0.72, 0.72, 0.64),
    }
    for n, f in jobs.items():
        if not todo or n in todo:
            f(n)


# ------------------------------------------------- at the foot of a tree ---
def foot(todo):
    """What grows against a trunk: tufts of grass, ferns, a few dry blades,
    seen from the side, a little from above. The ground is at y = 0."""
    def shoot_foot(name, seed, w, ferns, tufts):
        rng = np.random.default_rng(seed)
        clear_objects()
        setup_scene()
        for k in range(tufts):
            x = ((k + 0.5) / tufts * 2 - 1) * w * 0.5 + rng.normal(0, 0.02)
            e = 1 - 0.45 * abs(x / w * 2) ** 2
            z = rng.uniform(-0.14, 0.14)
            s = rng.uniform(0.75, 1.45) * e
            m = grass[1 + rng.integers(len(grass) - 1)]
            put(m, stand(x, -0.035 - z * 0.20, z, rng.uniform(0, 6.28), s, rng.normal(0, 0.10)))
        for k in range(ferns):
            x = rng.uniform(-0.30, 0.30) * w
            put(fern[rng.integers(len(fern))], stand(x, -0.02, rng.uniform(-0.05, 0.10), rng.uniform(0, 6.28), rng.uniform(0.55, 0.85), rng.normal(0, 0.12)))
        shoot(name, -w / 2 - 0.45, -0.20, w + 0.9, 0.85)

    def stand(x, y, z, turn, s, lean):
        # their up (+Z) becomes the up of the picture (+Y), seen a little from above
        m = Matrix.Rotation(-math.pi / 2 + 0.30, 4, 'X') @ Matrix.Rotation(lean, 4, 'Y') @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Scale(s, 4)
        m.translation = (x, y, z)
        return m

    # (the scene of the fir file, as for the leaves)
    open_twigs(FIR, ['fir_tree_01_twig_tip_c'])
    grass, fern = [], []
    for name, out, kw in (('grass_medium_02', grass, dict(var=0.25, sat=0.95)), ('fern_02', fern, dict(var=0.20))):
        base = os.path.join(SRC, 'ph', name)
        with bpy.data.libraries.load(os.path.join(base, name + '_1k.blend')) as (src, dst):
            dst.objects = [o for o in src.objects if re.fullmatch(name + '_[a-e]', o)]
        t = lambda s: next(f for f in (os.path.join(base, 'textures', f'{name}_{s}_1k.{e}') for e in ('png', 'jpg', 'exr')) if os.path.exists(f))
        mat = material(name, t('diff'), t('alpha'), t('nor_gl'), 1.0, **kw)
        for o in sorted(dst.objects, key=lambda o: o.name):
            m = o.data.copy()
            m.materials.clear()
            m.materials.append(mat)
            m.use_fake_user = True
            out.append(m)

    jobs = {
        'foot_a': lambda n: shoot_foot(n, 101, 0.80, 1, 70),
        'foot_b': lambda n: shoot_foot(n, 102, 0.70, 4, 45),
    }
    for n, f in jobs.items():
        if not todo or n in todo:
            f(n)


{'spruce': spruce, 'pine': pine, 'leaves': leaves, 'foot': foot}[GROUP](ONLY)

