# Pictures of a mesh, to look at it (plain grey, or its colours).
import sys, math, numpy as np, bpy
from mathutils import Vector, Matrix


def scene(V, F, col=None, smooth=True):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new('a')
    P = np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1)
    me.from_pydata(P.tolist(), [], F.tolist())
    me.validate()
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = bpy.data.objects.new('a', me)
    bpy.context.collection.objects.link(o)
    m = bpy.data.materials.new('m')
    m.use_nodes = True
    n = m.node_tree.nodes['Principled BSDF']
    n.inputs['Roughness'].default_value = .75
    n.inputs['Base Color'].default_value = (.42, .40, .37, 1)
    if col is not None:
        a = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', np.concatenate([col, np.ones((len(col), 1))], 1).astype(np.float32).ravel())
        t = m.node_tree.nodes.new('ShaderNodeVertexColor')
        t.layer_name = 'c'
        m.node_tree.links.new(t.outputs[0], n.inputs['Base Color'])
    me.materials.append(m)
    bpy.ops.mesh.primitive_plane_add(size=40)
    g = bpy.data.materials.new('g')
    g.use_nodes = True
    g.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.10, .16, .05, 1)
    bpy.context.object.data.materials.append(g)
    w = bpy.data.worlds.new('w')
    bpy.context.scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.45, .6, .85, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = .8
    s = bpy.data.lights.new('s', 'SUN')
    s.energy, s.angle = 3.5, .01
    so = bpy.data.objects.new('s', s)
    so.rotation_euler = (math.radians(45), math.radians(10), math.radians(35))
    bpy.context.collection.objects.link(so)


def shoot(out, eye, at, lens=50, size=(960, 640), spp=16):
    sc = bpy.context.scene
    c = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    bpy.context.collection.objects.link(c)
    c.data.lens = lens
    e, a = Vector((eye[0], -eye[2], eye[1])), Vector((at[0], -at[2], at[1]))
    c.location = e
    c.rotation_euler = (a - e).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = c
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = spp
    sc.cycles.use_denoising = False
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.image_settings.file_format = 'JPEG'
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)


def sheet(out, V, F, col=None, mid=(.2, .8, 0), far=5.2, spp=12, views=None):
    from PIL import Image
    scene(V, F, col)
    ims = []
    for k, (a, h, z) in enumerate(views or [(90, .15, 1), (35, .25, 1), (-140, .3, 1), (62, .1, 2.6)]):
        a = math.radians(a)
        m = np.array(mid, float)
        d = far
        if z > 2:
            m, d = np.array([1.2, 1.25, 0]) if mid[1] > .7 else np.array(mid) * [2.6, 1.3, 1], far * .36
        shoot(f'{out}-{k}.jpg', m + d * np.array([math.cos(a), h, math.sin(a)]), m, spp=spp)
        ims.append(Image.open(f'{out}-{k}.jpg'))
    S = Image.new('RGB', (1920, 1280))
    for k, i in enumerate(ims):
        S.paste(i, (k % 2 * 960, k // 2 * 640))
    S.save(out + '.jpg', quality=88)
