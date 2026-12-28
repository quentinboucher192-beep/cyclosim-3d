"""The air he drags along: dry leaves that jump up behind his wheel, the grass at the edge of the road that bends after him."""
import bpy, math, numpy as np
import path, trees; from path import V, LANE, FPS, when, shut
def passed(t, y): return t - (y + 0.35) / V      # seconds since his rear wheel was level with y
class Leaves:
    """leaves on the road near his line, moved picture by picture (seconds t -> places), with their own blur"""
    def __init__(s, sc, root, keys, mat, height, n=900):
        r = np.random.default_rng(23); s.keys = keys; x = LANE + r.normal(0, 0.75, n); x = np.where(x < -2.9, x + 2.2, x); s.x, s.y = x, r.uniform(-14, 250, n); s.z = height(s.x, s.y) + 0.010; s.yaw, s.size = r.uniform(0, 6.28, n), r.uniform(0.075, 0.150, n); s.tilt = r.normal(0, 0.20, (n, 2))
        d = np.abs(s.x - LANE); s.k = np.exp(-(d / 0.75) ** 2) * r.uniform(0.35, 1.0, n); s.side = np.sign(s.x - LANE + r.normal(0, 0.12, n)); s.up, s.long, s.spin = r.uniform(0.10, 0.42, n), r.uniform(0.6, 1.9, n), r.normal(0, 9, (n, 3)); s.dur = r.uniform(0.55, 1.15, n)
        L = trees.LEAF.copy(); L[:, 1] -= 0.36; L[:, 2] += 0.16 * (np.abs(L[:, 0]) * 1.6) ** 1.6 + 0.10 * L[:, 1] ** 2; s.L = L; m = len(L); F = (trees.LEAF_F[None] + np.arange(n)[:, None, None] * m).reshape(-1, 3)
        me = bpy.data.meshes.new('wake'); me.from_pydata(np.zeros((n * m, 3)).tolist(), [], F.tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); me.attributes.new('tone', 'FLOAT', 'POINT').data.foreach_set('value', np.repeat(r.random(n), m).astype('f4')); me.materials.append(mat)
        s.o = bpy.data.objects.new('wake', me); sc.collection.objects.link(s.o); [s.o.shape_key_add(name=k) for k in ('c', 'a', 'b')]
    def at(s, t):
        q = np.clip(passed(t, s.y), 0, None); u = np.clip(q / s.dur, 0, 1); go = s.k * (1 - np.exp(-q / 0.28)); x = s.x + s.side * go * 0.55; y = s.y + s.long * go; z = s.z + s.k * s.up * 4 * u * (1 - u) ** 1.5 * 1.35      # (up at once, down slowly)
        a = s.spin * (go * (u < 1) + s.k * (1 - np.exp(-s.dur / 0.28)) * (u >= 1))[:, None]; f = np.where(u < 1, 1.0, 0.0) * np.sin(np.pi * u) ** 0.5; rx, ry, rz = s.tilt[:, 0] + a[:, 0] * f, s.tilt[:, 1] + a[:, 1] * f, s.yaw + a[:, 2] * 0.5
        cx, sx, cy, sy, cz, sz = np.cos(rx), np.sin(rx), np.cos(ry), np.sin(ry), np.cos(rz), np.sin(rz); R = np.stack([np.stack([cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx], 1), np.stack([sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx], 1), np.stack([-sy, cy * sx, cy * cx], 1)], 1)
        return (np.einsum('nij,mj->nmi', R, s.L) * s.size[:, None, None] + np.stack([x, y, z], 1)[:, None]).reshape(-1, 3)
    def pose(s, f, blur=True): c, a, b = (s.at(when(f, k * shut(f))) for k in (0, -1, 1)); s.keys(s.o, c, [a, b] if blur else None, f); s.o.data.update()
def stir(o, reach=1.9):
    """a scatter of tufts (base.scatter) that bend forward when he has gone by, tremble, and stand up again"""
    g = o.modifiers['g'].node_group; n = lambda k, **p: (lambda x: ([setattr(x, a, v) for a, v in p.items()], x)[1])(g.nodes.new(k)); L = g.links.new
    def m(op, a, b=0.0, c=0.0):
        x = n('ShaderNodeMath', operation=op)
        for i, v in enumerate((a, b, c)):
            if isinstance(v, (int, float)): x.inputs[i].default_value = v
            else: L(v, x.inputs[i])
        return x.outputs[0]
    p = n('ShaderNodeSeparateXYZ'); L(n('GeometryNodeInputPosition').outputs[0], p.inputs[0]); t = n('GeometryNodeInputSceneTime').outputs['Seconds']; X, Y = p.outputs[0], p.outputs[1]
    q = m('SUBTRACT', t, m('DIVIDE', m('ADD', Y, 0.35), V)); near = m('EXPONENT', m('MULTIPLY', m('SUBTRACT', m('ABSOLUTE', m('SUBTRACT', X, LANE)), 1.3), -1 / reach)); env = m('MULTIPLY', m('MULTIPLY', m('MINIMUM', m('MAXIMUM', m('DIVIDE', q, 0.09), 0.0), 1.0), m('EXPONENT', m('DIVIDE', m('MAXIMUM', q, 0.0), -0.5))), near)
    w = m('ADD', 0.42, m('MULTIPLY', m('SINE', m('ADD', m('MULTIPLY', q, 24.0), m('ADD', m('MULTIPLY', X, 9.0), m('MULTIPLY', Y, 7.0)))), 0.22)); c = n('ShaderNodeCombineXYZ'); L(m('MULTIPLY', m('MULTIPLY', env, w), -1.0), c.inputs[0]); e = n('FunctionNodeEulerToRotation'); L(c.outputs[0], e.inputs[0])
    ip = [x for x in g.nodes if x.bl_idname == 'GeometryNodeInstanceOnPoints'][0]; old = ip.inputs['Rotation'].links[0].from_socket; r = n('FunctionNodeRotateRotation'); r.rotation_space = 'GLOBAL'; L(old, r.inputs[0]); L(e.outputs[0], r.inputs[1]); L(r.outputs[0], ip.inputs['Rotation']); return o
