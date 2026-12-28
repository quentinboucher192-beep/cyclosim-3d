"""The rider and the bike in Blender: shape once, bent for each picture."""
import bpy, json, os, numpy as np
from mathutils import Matrix, Vector
from path import shut, N, T as TT_
def wv(w): return round(w * TT_ / 2 / np.pi) * 2 * np.pi / TT_      # (swings that come round with the film)
SHOT_A = 0
TO_B = np.array([[-1, 0, 0], [0, 0, 1], [0, 1, 0]], 'f8')     # frame of the app (Z forward, Y up) -> ours (Y forward, Z up)
B4 = np.eye(4); B4[:3, :3] = TO_B
class Rider:
    def __init__(s, data, maps, sub=1, dark=False, bike='bike.npz', plain=None, hat=None, extra=None, look={}):
        """plain: {kind: colour} loose clothes of one colour (0 shirt, 1 shorts, 2 socks, 3 hands); hat: function that gives a mesh worn on the head in place of helmet and glasses; look: other values for PAINT, SHADE, ..."""
        s.bikefile, s.plain, s.hat = bike, plain, hat; [setattr(s, k, v) for k, v in look.items()]
        if dark: s.PAINT, s.SHADE, s.BOTTLE = (0.022, 0.034, 0.060), (0.012, 0.014, 0.018), (0.10, 0.11, 0.12)
        s.D = data; s.m = json.load(open(data + '/shape.json')); s.m['look'].update(getattr(s, 'looks', {})); s.bin = open(data + '/shape.bin', 'rb').read(); s.maps = maps; s.sub = sub
        f = lambda n: np.fromfile(f'{data}/{n}.f32', 'f4')
        nb, np_, nl = s.m['bones'], len(s.m['parts']), s.m['links']
        s.bones = f('bones').reshape(-1, nb, 4, 4).transpose(0, 1, 3, 2); s.mats = f('mats').reshape(-1, np_, 4, 4).transpose(0, 1, 3, 2); s.chain = f('chain').reshape(-1, nl, 4); s.fixat = f('fix').reshape(-1, 4)
        s.inv = s.arr('inverses').reshape(-1, 4, 4).transpose(0, 2, 1)
        s.root = bpy.data.objects.new('bike', None); bpy.context.scene.collection.objects.link(s.root)
        s.body = {}
        for k in ('fabric', 'skin', 'gear') + (() if hat else ('lens',)): s._body(k)
        if hat: s._hat(hat)
        s._bike()
    def arr(s, n):
        a = s.m['arrays'][n]; t = {'Float32Array': '<f4', 'Uint32Array': '<u4', 'Uint16Array': '<u2'}[a['type']]
        x = np.frombuffer(s.bin, t, a['n'], a['at']); return x.reshape(-1, a['size']) if a['size'] > 1 else x
    # -------- the body
    def _body(s, k):
        part = None; g = lambda n: s.arr(f'body.{k}.{n}'); b = dict(p=g('position').astype('f8'), n=g('normal').astype('f8'), uv=g('uv'), j=g('skinIndex').astype(int), w=g('skinWeight').astype('f8'), tri=g('index').astype(int))
        b['w'] /= b['w'].sum(1, keepdims=True)
        if k == 'gear' and s.hat:      # (no helmet: the shoes alone)
            t = b['tri']; b['tri'] = t[b['p'][t, 1].max(1) < 1.2]
        if k == 'fabric' and s.plain: s._loose(b, g('kind'))
        if k == 'skin' and getattr(s, 'moto', None): s._loose(b, None, 'skin'); part = s.part
        if k in s.m['fix']:
            b['fix'] = g('fix'); F = s.m['fix'][k]; t = s.arr('fix.' + k).astype('u2'); b['tab'] = np.frombuffer(t.tobytes(), '<f2').reshape(F['h'], F['w'], 4).astype('f8'); b['cols'] = F['n']
        # one level finer, rounded after the normals (Phong tessellation); twins of a seam move together
        _, weld = np.unique(np.round(b['p'] * 2e4).astype('i8'), axis=0, return_inverse=True); weld = weld.ravel()
        tri = b['tri']; b['steps'] = []; nv = len(b['p']); uv = b['uv']; kind = g('kind') if k == 'fabric' else (b['p'][:, 1] - (1.550 + (b['p'][:, 2] - 0.222) * 0.045 if k == 'skin' else 0)).astype('f4')      # (skin: height above the edge of the cap worn under the helmet)
        if k == 'fabric': s._calm(b, weld, tri)
        for _ in range(s.sub if k != 'lens' else 1):
            e = np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), axis=1); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.ravel() + nv; m = len(tri); part = np.concatenate([part, part[u[:, 0]]]) if part is not None else None
            we = np.sort(weld[u], axis=1); _, tw = np.unique(we, axis=0, return_inverse=True); tw = tw.ravel()
            b['steps'].append((u, tw, np.bincount(tw))); ab, bc, ca = inv[:m], inv[m:2 * m], inv[2 * m:]
            tri = np.concatenate([np.stack(x, 1) for x in ((tri[:, 0], ab, ca), (ab, tri[:, 1], bc), (ca, bc, tri[:, 2]), (ab, bc, ca))])
            uv = np.concatenate([uv, uv[u].mean(1)]); kind = np.concatenate([kind, kind[u[:, 0]]]); weld = np.concatenate([weld, weld.max() + 1 + tw]); nv += len(u)
        s.body0 = float(s.arr('body.gear.position')[:, 1].min())
        me = bpy.data.meshes.new(k); me.from_pydata(np.zeros((nv, 3)), [], tri.tolist()); lay = me.uv_layers.new(name='UVMap'); lay.data.foreach_set('uv', uv[tri.ravel()].astype('f4').ravel())
        me.polygons.foreach_set('use_smooth', np.ones(len(tri), bool)); me.attributes.new('kind', 'FLOAT', 'POINT').data.foreach_set('value', kind.astype('f4'))
        if part is not None: me.attributes.new('part', 'FLOAT', 'POINT').data.foreach_set('value', part.astype('f4'))
        if k in getattr(s, 'rest', {}):      # (where each point of the cloth is on the body at rest: for bands and seams)
            q = s.rest[k]
            for u, tw, cnt in b['steps']: q = np.concatenate([q, q[u].mean(1)])
            me.attributes.new('rest', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', q.astype('f4').ravel())
        o = bpy.data.objects.new(k, me); bpy.context.scene.collection.objects.link(o); o.parent = s.root; b['o'] = o; b['nv'] = nv; b['weld'] = weld; s.body[k] = b
        for n in ('c', 'a', 'b'): o.shape_key_add(name=n)
        me.materials.append(getattr(s, '_mat_' + k)())
    # the front of both shoulders: when the arm comes down to the bar the cloth creases into two little pits there; it is ironed
    CALM = ((0.107, 1.400, 0.207), (-0.107, 1.400, 0.207)); CALM_R = (0.022, 0.045); CALM_N = 8
    def _calm(s, b, weld, tri):
        d = np.min([np.linalg.norm(b['p'] - c, axis=1) for c in s.CALM], 0); x = np.clip((s.CALM_R[1] - d) / (s.CALM_R[1] - s.CALM_R[0]), 0, 1); x = x * x * (3 - 2 * x); n = weld.max() + 1; T = weld[tri]
        e = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), axis=1), axis=0); e = e[e[:, 0] != e[:, 1]]; e = np.concatenate([e, e[:, ::-1]]); wt = np.zeros(n); np.maximum.at(wt, weld, x); e = e[wt[e[:, 0]] > 0]
        b['calm'] = (weld, T[(wt[T] > 0).any(1)], e, np.maximum(np.bincount(e[:, 0], minlength=n), 1), wt[:, None], np.maximum(np.bincount(weld, minlength=n), 1)[:, None])
    def _iron(s, b, P, N):
        weld, T, e, cnt, wt, tw = b['calm']; mean = lambda a, i, n: np.stack([np.bincount(i, a[:, c], n) for c in range(3)], 1); n = len(wt); Q = mean(P, weld, n) / tw
        for _ in range(s.CALM_N): Q = Q + (mean(Q[e[:, 1]], e[:, 0], n) / cnt[:, None] - Q) * 0.6 * wt
        A = np.cross(Q[T[:, 1]] - Q[T[:, 0]], Q[T[:, 2]] - Q[T[:, 0]]); F = sum(mean(A, T[:, c], n) for c in range(3)); F /= np.maximum(np.linalg.norm(F, axis=1, keepdims=True), 1e-12); w = np.minimum(wt * 1.5, 1)[weld]
        N = N * (1 - w) + F[weld] * w; return np.where(wt[weld] > 0, Q[weld], P), N / np.linalg.norm(N, axis=1, keepdims=True)
    def _loose(s, b, kind):
        """a shirt and shorts that hang: the cloth stands off the body, more at the waist, the hems and the back, with long soft folds"""
        p, n = b['p'], b['n']; y = p[:, 1]; kd = np.round(kind); w = np.where(kd == 0, 0.016 + 0.020 * np.clip((1.40 - y) / 0.30, 0, 1), np.where(kd == 1, 0.013 + 0.014 * np.clip((1.02 - y) / 0.18, 0, 1), 0.0))
        a = np.arctan2(p[:, 0], p[:, 2]); f = np.sin(a * 7 + y * 9) * 0.5 + np.sin(a * 13 - y * 23 + 1) * 0.3 + np.sin(p[:, 0] * 60 + y * 31) * 0.2; b['loose'] = n * (w * (1 + 0.35 * f))[:, None]
        _, wl = np.unique(np.round(p * 2e4).astype('i8'), axis=0, return_inverse=True); wl = wl.ravel(); c = np.bincount(wl); b['loose'] = np.stack([np.bincount(wl, b['loose'][:, q]) for q in range(3)], 1)[wl] / c[wl][:, None]
    def _hat(s, make):
        """what is worn on the head, modelled on the head at rest and turned with it"""
        import json as J; s.head = make(s)
    def bend(s, k, i):
        b = s.body[k]; p, n = b['p'], b['n']
        if 'tab' in b:
            mv, tn = np.zeros_like(p), np.zeros_like(p); at = s.fixat[i][:2] if k == 'fabric' else s.fixat[i][2:]
            for c in range(2):
                r = b['fix'][:, c]; v = np.nonzero(r)[0]; q = (np.abs(r[v]) - 0.5).astype(int); t = float(at[c]); kk = int(t); fr = t - kk; y, x = q % 1024, 2 * (q // 1024 * b['cols'] + kk); T = b['tab']
                side = np.stack([np.sign(r[v]), np.ones(len(v)), np.ones(len(v))], 1)
                mv[v] += (T[y, x, :3] * (1 - fr) + T[y, x + 2, :3] * fr) * side; tn[v] += (T[y, x + 1, :3] * (1 - fr) + T[y, x + 3, :3] * fr) * side
            if 'loose' in b: g = s.gust[i] if hasattr(s, 'gust') else 0.0; p = p + (b['loose'] if g < 1e-3 else b['loose'] * (1 + g * (0.7 + 0.3 * np.sign(p[:, 0])) * (0.62 * np.sin(p[:, 1] * 24 + p[:, 0] * 9 - i * 2 * np.pi * round(0.72 * 3 * N / 2 / np.pi) / 3 / N) + 0.38 * np.sin(p[:, 1] * 41 - p[:, 0] * 23 - i * 2 * np.pi * round(1.13 * 3 * N / 2 / np.pi) / 3 / N)))[:, None])      # (gust: the shirt flaps)
            p = p + mv; n = n + tn; n /= np.linalg.norm(n, axis=1, keepdims=True)
        if k == 'fabric' and hasattr(s, 'flutter'):      # (a tight suit in the wind: the cloth trembles by a millimetre, most on the back, the flanks and the sleeves)
            if 'wind' not in b: kd = np.round(s.arr('body.fabric.kind')); b['wind'] = np.where(kd == 0, 0.0011 * np.clip(0.5 - 0.8 * n[:, 2], 0.25, 1), np.where(kd == 1, 0.0003, 0.0))
            T = s.flutter[i]; p = p + n * (b['wind'] * (np.sin(p[:, 1] * 95 + p[:, 0] * 60 + T * wv(71)) * 0.6 + np.sin(p[:, 1] * 150 - p[:, 0] * 115 + T * wv(97) + 1) * 0.4))[:, None]
        M = np.einsum('bij,bjk->bik', s.bones[i].astype('f8'), s.inv.astype('f8')); W = np.einsum('vk,vkij->vij', b['w'], M[b['j']])
        P = np.einsum('vij,vj->vi', W[:, :3, :3], p) + W[:, :3, 3]; Nn = np.einsum('vij,vj->vi', W[:, :3, :3], n); Nn /= np.linalg.norm(Nn, axis=1, keepdims=True)
        if 'calm' in b: P, Nn = s._iron(b, P, Nn)
        for u, tw, cnt in b['steps']:
            A, B, na, nb = P[u[:, 0]], P[u[:, 1]], Nn[u[:, 0]], Nn[u[:, 1]]; q = (A + B) / 2
            d = -(((q - A) * na).sum(1)[:, None] * na + ((q - B) * nb).sum(1)[:, None] * nb) / 2 * 0.75
            lim = 0.25 * np.linalg.norm(B - A, axis=1)[:, None]; l = np.linalg.norm(d, axis=1)[:, None]; d *= np.minimum(1, lim / np.maximum(l, 1e-12))
            d = np.stack([np.bincount(tw, d[:, c]) for c in range(3)], 1) / cnt[:, None]; q = q + d[tw]; m = na + nb; m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)
            P = np.concatenate([P, q]); Nn = np.concatenate([Nn, m])
        return P @ TO_B.T, Nn @ TO_B.T
    def headed(s, T):
        """matrices of the head for every instant (our frame), for things worn on it"""
        sk = s.body['skin']; hv = np.nonzero(sk['p'][:, 1] > 1.60)[0]; hb = int(np.bincount(sk['j'][hv, 0]).argmax()); M = np.einsum('fij,jk->fik', s.bones[:, hb].astype('f8'), s.inv[hb].astype('f8')); return np.einsum('ij,fjk,kl->fil', B4, M, B4.T)
    def pose(s, f, blur=True):
        """picture f: the shape at its middle, and at both ends of the exposure"""
        for k, b in s.body.items():
            me = b['o'].data; P, Nn = s.bend(k, 3 * f + 1); s._keys(b['o'], P, [s.bend(k, 3 * f + j)[0] for j in (0, 2)] if blur else None, f)
            me.normals_split_custom_set_from_vertices(Nn.astype('f4')); me.update()
        L = s.link; o = s.chain_o
        def ch(i):
            c = s.chain[i]; x = np.where(np.arange(len(c)) % 2 == 1, 0.62, 1.0)[:, None] * L[None, :, 0]
            # columns of the instance matrix: y' = (0, cz, -cy), z' = (0, cy, cz)
            y = L[None, :, 1] * c[:, 2:3] - L[None, :, 2] * c[:, 3:4] * -1 * 1 if False else L[None, :, 1] * c[:, 2:3] + L[None, :, 2] * -c[:, 3:4]
            z = L[None, :, 1] * c[:, 3:4] + L[None, :, 2] * c[:, 2:3]
            return np.stack([x + s.m['chainX'], y + c[:, 0:1], z + c[:, 1:2]], -1).reshape(-1, 3) @ TO_B.T
        e = s.CRISP if f < SHOT_A else 1.0; s._keys(o, ch(3 * f + 1), [ch(3 * f + 1) * (1 - e) + ch(3 * f + j) * e for j in (0, 2)] if blur else None, f)
    def _keys(s, o, P, AB, f):
        kb = o.data.shape_keys.key_blocks; o.data.vertices.foreach_set('co', P.astype('f4').ravel()); kb['c'].data.foreach_set('co', P.astype('f4').ravel())
        if AB is None: AB = (P, P)
        for n, Q, w in (('a', AB[0], (1, 0, 0)), ('b', AB[1], (0, 0, 1))):
            kb[n].data.foreach_set('co', Q.astype('f4').ravel()); kb[n].driver_remove('value')
            o.data.shape_keys.animation_data_clear() if n == 'a' else None
        for n, w in (('a', (1, 0, 0)), ('b', (0, 0, 1))):
            for j in range(3): kb[n].value = w[j]; kb[n].keyframe_insert('value', frame=f + (j - 1) * shut(f))
        for fc in curves(o.data.shape_keys): 
            for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
    # -------- the bike
    def _bike(s):
        s.parts = {}; mats = {}; Z = np.load(os.path.join(s.D, s.bikefile)); NM = [str(q) for q in Z['names']]
        def mesh(name, node):
            p, n, tri = Z[node + '.v'].astype('f8') @ TO_B.T, Z[node + '.n'].astype('f8') @ TO_B.T, Z[node + '.f'].astype(int)
            me = bpy.data.meshes.new(name); me.from_pydata(p, [], tri.tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(tri), bool))
            uv = Z[node + '.uv']; me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv[tri.ravel()].astype('f4').ravel())
            ids = Z[node + '.m'].astype(int); used = np.unique(ids)
            for i in used:
                nm = NM[i]; key = nm + ('_fork' if name == 'steer' and nm == 'paint' else '_cogs' if name == 'cassette' and nm == 'metal' else '')
                if key not in mats: mats[key] = s._mat_bike(nm, key)
                me.materials.append(mats[key])
            me.polygons.foreach_set('material_index', np.searchsorted(used, ids).astype('i4')); me.normals_split_custom_set_from_vertices(n.astype('f4')); me.update()
            o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); o.parent = s.root; return o
        for i, n in enumerate(s.m['parts']):
            o = mesh(n, n); s.parts[n] = o; o.rotation_mode = 'QUATERNION'
            M = np.einsum('ij,fjk,kl->fil', B4, s.mats[:, i].astype('f8'), B4.T); s.key(o, M, s.CRISP if n in ('crank', 'cassette', 'jockey_up', 'jockey_low') else 1.0)
        # the chain: one mesh of all its links
        s.link = Z['chain_link.v'].astype('f8'); L = s.m['links']; tri = Z['chain_link.f'].astype(int); nv = len(s.link)
        me = bpy.data.meshes.new('chain'); T = (tri[None] + np.arange(L)[:, None, None] * nv).reshape(-1, 3); me.from_pydata(np.zeros((nv * L, 3)), [], T.tolist()); me.materials.append(mats.get('chain') or s._mat_bike('chain', 'chain'))
        s.chain_o = o = bpy.data.objects.new('chain', me); bpy.context.scene.collection.objects.link(o); o.parent = s.root
        tone = np.where(np.arange(L) % 2 == 1, 0.42, 1.0)[:, None] * np.where(np.abs(s.link[:, 0]) > 0.0026, 1.0, 0.8)[None]; me.attributes.new('tone', 'FLOAT', 'POINT').data.foreach_set('value', tone.astype('f4').ravel())      # (inner links dark with oil)
        for n in ('c', 'a', 'b'): o.shape_key_add(name=n)
    CRISP = 0.25      # shot A, the close view of the drive: teeth and links keep a quarter of their blur, or they melt into a band
    def key(s, o, M, crisp=1.0):
        """M: a matrix for each instant (three by picture); written as linear curves at once"""
        n = len(M); T = np.array([(i // 3) + (i % 3 - 1) * shut(i // 3) for i in range(n)], 'f4'); qs = []; last = None
        for m in M:
            q = Matrix(m[:3, :3].tolist()).to_quaternion()
            if last is not None and q.dot(last) < 0: q.negate()
            qs.append(q); last = q
        if crisp < 1 and SHOT_A:
            for i in range(0, 3 * SHOT_A, 3): qs[i], qs[i + 2] = qs[i + 1].slerp(qs[i], crisp), qs[i + 1].slerp(qs[i + 2], crisp)
        o.rotation_mode = 'QUATERNION'; o.location = M[0][:3, 3]; o.rotation_quaternion = qs[0]; o.keyframe_insert('location', frame=-1); o.keyframe_insert('rotation_quaternion', frame=-1)
        V = {'location': M[:, :3, 3], 'rotation_quaternion': np.array([list(q) for q in qs])}
        for fc in curves(o):
            v = V[fc.data_path][:, fc.array_index]; fc.keyframe_points.clear(); fc.keyframe_points.add(n); fc.keyframe_points.foreach_set('co', np.stack([T, v], 1).astype('f4').ravel()); fc.keyframe_points.foreach_set('interpolation', np.ones(n, 'i4')); fc.update()
    # -------- what it is made of
    def _img(s, f, data=False):
        im = bpy.data.images.load(os.path.join(s.maps, f), check_existing=True); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return im
    def _pbr(s, name, k, normal=1.0):
        m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; L = t.links.new
        c, r, n = (t.nodes.new('ShaderNodeTexImage') for _ in range(3)); c.image, r.image, n.image = s._img(k + '_color.jpg'), s._img(k + '_rough.jpg', True), s._img(k + '_normal.jpg', True)
        nm = t.nodes.new('ShaderNodeNormalMap'); nm.uv_map = 'UVMap'; nm.inputs['Strength'].default_value = normal; L(c.outputs[0], b.inputs['Base Color']); L(r.outputs[0], b.inputs['Roughness']); L(n.outputs[0], nm.inputs['Color']); L(nm.outputs[0], b.inputs['Normal'])
        return m, t, b, c, nm, r
    def _bump(s, t, b, nm, scale, height, detail=2.0, kind='ShaderNodeTexNoise', src=None):
        tx = t.nodes.new(kind); tx.inputs['Scale'].default_value = scale
        if kind == 'ShaderNodeTexNoise': tx.inputs['Detail'].default_value = detail
        co = t.nodes.new('ShaderNodeUVMap'); co.uv_map = 'UVMap'; t.links.new(co.outputs[0], tx.inputs['Vector'])
        bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = height; bp.inputs['Strength'].default_value = 1; t.links.new(tx.outputs[0], bp.inputs['Height']); t.links.new(nm.outputs[0], bp.inputs['Normal']); t.links.new(bp.outputs[0], b.inputs['Normal'])
    def _mat_fabric(s):
        m, t, b, c, nm, r = s._pbr('fabric', 'kit', 1.2); b.inputs['Sheen Weight'].default_value = 0.22; b.inputs['Sheen Roughness'].default_value = 0.45; b.inputs['Specular IOR Level'].default_value = 0.32
        s._bump(t, b, nm, 900, 0.00025)
        if s.plain:
            at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'kind'; rp = t.nodes.new('ShaderNodeValToRGB'); rp.color_ramp.interpolation = 'CONSTANT'; q = t.nodes.new('ShaderNodeMath'); q.operation = 'DIVIDE'; q.inputs[1].default_value = 4; ad = t.nodes.new('ShaderNodeMath'); ad.inputs[1].default_value = 0.1; t.links.new(at.outputs['Fac'], ad.inputs[0]); t.links.new(ad.outputs[0], q.inputs[0]); t.links.new(q.outputs[0], rp.inputs[0])
            el = rp.color_ramp.elements; el[0].position, el[0].color = 0, (*s.plain[0], 1); el[1].position, el[1].color = 0.25, (*s.plain[1], 1)
            for i in (2, 3): e = el.new(i / 4); e.color = (*s.plain[i], 1)
            t.links.new(rp.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.85; [t.links.remove(l) for l in list(b.inputs['Roughness'].links)]; b.inputs['Specular IOR Level'].default_value = 0.2
        return m
    def _mat_skin(s):
        m, t, b, c, nm, r = s._pbr('skin', 'skin', 1.0); b.subsurface_method = 'RANDOM_WALK'; b.inputs['Subsurface Weight'].default_value = 1.0; b.inputs['Subsurface Radius'].default_value = (1.0, 0.42, 0.26); b.inputs['Subsurface Scale'].default_value = 0.0020; b.inputs['Specular IOR Level'].default_value = 0.42
        s._bump(t, b, nm, 420, 0.00026, 6); hi = t.nodes.new('ShaderNodeTexImage'); hi.image = s._img('skin_height.jpg', True); bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.0050; bp.inputs['Strength'].default_value = 0.8
        t.links.new(hi.outputs[0], bp.inputs['Height']); t.links.new(b.inputs['Normal'].links[0].from_socket, bp.inputs['Normal']); t.links.new(bp.outputs[0], b.inputs['Normal']); b.inputs['Coat Weight'].default_value = 0.10; b.inputs['Coat Roughness'].default_value = 0.38
        # a thin dark cap under the helmet
        at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'kind'; mr = t.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -0.0006; mr.inputs['From Max'].default_value = 0.0006; t.links.new(at.outputs['Fac'], mr.inputs[0])
        k = t.nodes.new('ShaderNodeBsdfPrincipled'); k.inputs['Base Color'].default_value = (0.012, 0.012, 0.013, 1); k.inputs['Roughness'].default_value = 0.85; k.inputs['Specular IOR Level'].default_value = 0.2; mx = t.nodes.new('ShaderNodeMixShader'); out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL')
        t.links.new(mr.outputs[0], mx.inputs[0]); t.links.new(b.outputs[0], mx.inputs[1]); t.links.new(k.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], out.inputs['Surface'])
        return m
    def _mat_gear(s):
        # (road dust on the soles and the lower edge of the shoes: `kind` is the height at rest)
        m, t, b, c, nm, r = s._pbr('gear', 'gear', 1.0); at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'kind'; no = t.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 60; no.inputs['Detail'].default_value = 6; uv = t.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'; t.links.new(uv.outputs[0], no.inputs['Vector'])
        mr = t.nodes.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'; lo = float(s.body0); mr.inputs['From Min'].default_value = lo + 0.050; mr.inputs['From Max'].default_value = lo + 0.004; t.links.new(at.outputs['Fac'], mr.inputs[0]); mu = t.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; t.links.new(mr.outputs[0], mu.inputs[0]); t.links.new(no.outputs[0], mu.inputs[1])
        mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[7].default_value = (0.20, 0.175, 0.14, 1); t.links.new(mu.outputs[0], mx.inputs[0]); t.links.new(c.outputs[0], mx.inputs[6]); t.links.new(mx.outputs[2], b.inputs['Base Color']); return m
    def _mat_lens(s):
        m = bpy.data.materials.new('lens'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.012, 0.013, 0.016, 1); b.inputs['Roughness'].default_value = 0.04; b.inputs['IOR'].default_value = 2.1; b.inputs['Coat Weight'].default_value = 1.0; b.inputs['Coat Roughness'].default_value = 0.02; b.inputs['Specular Tint'].default_value = (0.75, 0.85, 1, 1); return m
    PAINT, SHADE, BOTTLE = (0.72, 0.71, 0.68), (0.022, 0.024, 0.027), (0.55, 0.57, 0.58)
    def _mat_bike(s, nm, key):
        l = s.m['look'][nm]; m = bpy.data.materials.new('bike_' + key); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; I = b.inputs
        base = [*l[0], 1]; rough, metal, coat, coatr = l[1:5]
        if nm in ('paint', 'decal'):
            # pearl white in front, graphite towards the bottom bracket and the rear; the fork gets dark towards its tips
            metal, rough, coat, coatr = 0.0, 0.32, 1.0, 0.03; tc = t.nodes.new('ShaderNodeTexCoord'); vm = t.nodes.new('ShaderNodeVectorMath'); vm.operation = 'DOT_PRODUCT'; t.links.new(tc.outputs['Object'], vm.inputs[0]); fork = key.endswith('_fork')
            n, lo, hi = ((0, -0.42, 0.9), -0.30, -0.14) if fork else ((0, 0.72, 0.69), 0.30, 0.50); vm.inputs[1].default_value = n
            mr = t.nodes.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'; mr.inputs['From Min'].default_value = lo; mr.inputs['From Max'].default_value = hi; t.links.new(vm.outputs['Value'], mr.inputs[0])
            mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (*s.SHADE, 1); mx.inputs[7].default_value = (*s.PAINT, 1); t.links.new(mr.outputs[0], mx.inputs[0]); t.links.new(mx.outputs[2], I['Base Color']); base = (*s.PAINT, 1)
        if nm == 'screen': base = (0.25, 0.27, 0.24, 1)
        if nm == 'bottle': base = (*s.BOTTLE, 1)
        I['Base Color'].default_value = base; I['Roughness'].default_value = rough; I['Metallic'].default_value = metal; I['Coat Weight'].default_value = coat; I['Coat Roughness'].default_value = max(coatr, 0.04)
        # a little dust and wear: the varnish is never even
        no = t.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 60; no.inputs['Detail'].default_value = 6; tc = t.nodes.new('ShaderNodeTexCoord'); t.links.new(tc.outputs['Object'], no.inputs['Vector'])
        mr = t.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.35; mr.inputs['From Max'].default_value = 0.7; mr.inputs['To Min'].default_value = rough; mr.inputs['To Max'].default_value = min(1, rough + (0.05 if nm in ('paint', 'decal', 'carbon', 'rim') else 0.14)); t.links.new(no.outputs[0], mr.inputs[0]); t.links.new(mr.outputs[0], I['Roughness'])
        if nm in ('tape', 'hood', 'saddle', 'tyre'):
            bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.0004; n2 = t.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 900; t.links.new(tc.outputs['Object'], n2.inputs['Vector']); t.links.new(n2.outputs[0], bp.inputs['Height']); t.links.new(bp.outputs[0], I['Normal'])
        if nm in ('chain', 'metal'): I['Base Color'].default_value = (*(np.array(l[0]) * (0.55 if nm == 'chain' else 0.85)), 1)      # (oil and dust)
        if nm == 'chain':
            at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'tone'; mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (0, 0, 0, 1); mx.inputs[7].default_value = (0.30, 0.295, 0.285, 1); t.links.new(at.outputs['Fac'], mx.inputs[0]); t.links.new(mx.outputs[2], I['Base Color'])
        if key.endswith('_cogs'):
            # every cog has its own tone, darker and lighter in turn; the pitch of the cogs is 3.57 mm
            sp = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Object'], sp.inputs[0]); M = lambda op, a, b: s._m(t, op, a, b)
            i = M('FLOOR', M('DIVIDE', M('SUBTRACT', M('ABSOLUTE', sp.outputs[0], 0), 0.0245), 0.00357), 0); odd = M('MODULO', i, 2.0)
            v = M('ADD', 0.13, M('MULTIPLY', odd, 0.11)); mx = t.nodes.new('ShaderNodeCombineColor'); [t.links.new(v, q) for q in mx.inputs]; t.links.new(mx.outputs[0], I['Base Color']); mr.inputs['To Min'].default_value = 0.40; mr.inputs['To Max'].default_value = 0.52
        if nm == 'tyre': I['Base Color'].default_value = (0.030, 0.0295, 0.029, 1); I['Specular IOR Level'].default_value = 0.3
        return m
def _m(t, op, a, b):
    x = t.nodes.new('ShaderNodeMath'); x.operation = op
    for k, q in enumerate((a, b)):
        if isinstance(q, (int, float)): x.inputs[k].default_value = q
        else: t.links.new(q, x.inputs[k])
    return x.outputs[0]
Rider._m = staticmethod(_m)
def curves(id):
    a = id.animation_data
    if not a or not a.action: return []
    if hasattr(a.action, 'fcurves'): return a.action.fcurves
    return [c for l in a.action.layers for st in l.strips for b in st.channelbags for c in b.fcurves]
