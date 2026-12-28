"""The air he drags along: dry leaves that jump up behind his wheel, the grass at the edge of the road that bends after him."""
import bpy, math, numpy as np
import path, trees; from path import FPS, N, LOOP, V0, when, shut
class Leaves:
    """leaves (or grit) on the road near the line of `who`, moved picture by picture (seconds t -> places), with their own blur; go(seconds): how hard he stirs at that moment"""
    def __init__(s, sc, who, keys, mat, height, n=900, go=None, seed=23, wide=0.75, size=(0.075, 0.150), up=(0.10, 0.42)):
        r = np.random.default_rng(seed); s.keys, s.who = keys, who; y = r.uniform(0, LOOP, n)
        if go: tt = r.uniform(150, 232, n) / FPS; y = np.mod(path.ride(tt, who)['s'], LOOP)      # (only where he sprints)
        t0 = -path.passed(0.0, y, who); lane = path.ride(np.mod(t0, path.T), who)['off']; x = lane + r.normal(0, wide, n); x = np.where(x > 2.95, x - 1.6, x); k = np.exp(-((x - lane) / 0.75) ** 2) * r.uniform(0.35, 1.0, n) * (go(np.mod(t0, path.T)) if go else 1.0)
        s.x, s.k, s.side, s.yaw, s.size = x, k, np.sign(x - lane + r.normal(0, 0.12, n)), r.uniform(0, 6.28, n), r.uniform(*size, n); s.tilt = r.normal(0, 0.20, (n, 2)); s.up, s.long, s.spin = r.uniform(*up, n), r.uniform(0.6, 1.9, n), r.normal(0, 9, (n, 3)); s.dur = r.uniform(0.55, 1.15, n)
        Y = np.concatenate([y - LOOP, y, y + LOOP]); i = np.tile(np.arange(n), 3); q = (Y > -90) & (Y < LOOP + 14); s.y, i = Y[q], i[q]; n = len(i)
        for a in ('x', 'k', 'side', 'yaw', 'size', 'tilt', 'up', 'long', 'spin', 'dur'): setattr(s, a, getattr(s, a)[i])
        s.z = height(s.x, s.y) + 0.010; tone = r.random(3 * len(y))[:n]
        L = trees.LEAF.copy(); L[:, 1] -= 0.36; L[:, 2] += 0.16 * (np.abs(L[:, 0]) * 1.6) ** 1.6 + 0.10 * L[:, 1] ** 2; s.L = L; m = len(L); F = (trees.LEAF_F[None] + np.arange(n)[:, None, None] * m).reshape(-1, 3)
        me = bpy.data.meshes.new('wake'); me.from_pydata(np.zeros((n * m, 3)).tolist(), [], F.tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); me.attributes.new('tone', 'FLOAT', 'POINT').data.foreach_set('value', np.repeat(tone, m).astype('f4')); me.materials.append(mat)
        s.o = bpy.data.objects.new('wake', me); sc.collection.objects.link(s.o); [s.o.shape_key_add(name=k) for k in ('c', 'a', 'b')]
    def at(s, t):
        q = np.clip(path.passed(t, s.y, s.who), 0, None); u = np.clip(q / s.dur, 0, 1); go = s.k * (1 - np.exp(-q / 0.28)); x = s.x + s.side * go * 0.55; y = s.y + s.long * go; z = s.z + s.k * s.up * 4 * u * (1 - u) ** 1.5 * 1.35      # (up at once, down slowly)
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
    p = n('ShaderNodeSeparateXYZ'); L(n('GeometryNodeInputPosition').outputs[0], p.inputs[0]); X, Y = p.outputs[0], p.outputs[1]
    v = n('ShaderNodeValue')      # where the rear wheel of the scooter is, picture by picture
    for f in range(-1, N + 1): v.outputs[0].default_value = float(path.ride(when(f), 'M')['s']) - 0.35; v.outputs[0].keyframe_insert('default_value', frame=f)
    q = m('DIVIDE', m('SUBTRACT', v.outputs[0], Y), V0); near = m('EXPONENT', m('MULTIPLY', m('SUBTRACT', m('ABSOLUTE', m('SUBTRACT', X, 1.9)), 1.3), -1 / reach)); env = m('MULTIPLY', m('MULTIPLY', m('MINIMUM', m('MAXIMUM', m('DIVIDE', q, 0.09), 0.0), 1.0), m('EXPONENT', m('DIVIDE', m('MAXIMUM', q, 0.0), -0.5))), near)
    w = m('ADD', 0.42, m('MULTIPLY', m('SINE', m('ADD', m('MULTIPLY', q, 24.0), m('ADD', m('MULTIPLY', X, 9.0), m('MULTIPLY', Y, 2 * math.pi * 377 / LOOP)))), 0.22)); c = n('ShaderNodeCombineXYZ'); L(m('MULTIPLY', m('MULTIPLY', env, w), -1.0), c.inputs[0]); e = n('FunctionNodeEulerToRotation'); L(c.outputs[0], e.inputs[0])
    ip = [x for x in g.nodes if x.bl_idname == 'GeometryNodeInstanceOnPoints'][0]; old = ip.inputs['Rotation'].links[0].from_socket; r = n('FunctionNodeRotateRotation'); r.rotation_space = 'GLOBAL'; L(old, r.inputs[0]); L(e.outputs[0], r.inputs[1]); L(r.outputs[0], ip.inputs['Rotation']); return o
