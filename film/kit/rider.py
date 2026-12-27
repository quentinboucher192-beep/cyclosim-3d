"""The rider and the bike in Blender: shape once, bent for each picture."""
import bpy, json, os, numpy as np
from mathutils import Matrix, Vector
from path import shut
SHOT_A = 0
TO_B = np.array([[-1, 0, 0], [0, 0, 1], [0, 1, 0]], 'f8')     # frame of the app (Z forward, Y up) -> ours (Y forward, Z up)
B4 = np.eye(4); B4[:3, :3] = TO_B
BODY = {}
def body_of(D):
    if not BODY: Z = np.load(D + '/body.npz'); BODY.update({k: Z[k] for k in Z.files if k != 'meta'}); BODY['meta'] = json.loads(str(Z['meta']))
    return BODY
MESH = {}      # (two riders on the same model share its shape)
class Rider:
    """who: his movement; look: his colours (see riders.py)"""
    def __init__(s, D, who, maps, look, sub=1):
        s.D, s.maps, s.sub, s.look, s.who = D, maps, sub, look, who; B = body_of(D); s.arrays = B; s.fixm = B['meta']['fix']
        Z = np.load(f'{D}/move-{who}.npz'); s.m = json.loads(str(Z['meta'])); n, nb = Z['bones'].shape[:2]
        s.bones = np.zeros((n, nb, 4, 4), 'f4'); s.bones[..., :3, :3] = Z['bones'] / 32767 * 2; s.bones[..., :3, 3] = Z['at'] / 32767 * 4; s.bones[..., 3, 3] = 1; s.mats = np.zeros((n, len(s.m['parts']), 4, 4), 'f4'); s.mats[..., :3, :] = Z['mats']; s.mats[..., 3, 3] = 1
        s.chain = Z['chain'].astype('f4') / 32767 * 2; s.fixat = Z['fix']; s.inv = s.arr('inverses').reshape(-1, 4, 4).transpose(0, 2, 1)
        s.root = bpy.data.objects.new('bike_' + who, None); bpy.context.scene.collection.objects.link(s.root)
        s.body = {}
        for k in ('fabric', 'skin', 'gear', 'lens'): s._body(k)
        s._bike()
    def arr(s, n): return s.arrays[n]
    # -------- the body
    def _body(s, k):
        g = lambda n: s.arr(f'body.{k}.{n}'); b = dict(p=g('position').astype('f8'), n=g('normal').astype('f8'), uv=g('uv'), j=g('skinIndex').astype(int), w=g('skinWeight').astype('f8'), tri=g('index').astype(int))
        b['w'] /= b['w'].sum(1, keepdims=True)
        if k in s.fixm:
            b['fix'] = g('fix'); F = s.fixm[k]; t = s.arr('fix.' + k).astype('u2'); b['tab'] = np.frombuffer(t.tobytes(), '<f2').reshape(F['h'], F['w'], 4).astype('f8'); b['cols'] = F['n']
        # one level finer, rounded after the normals (Phong tessellation); twins of a seam move together
        _, weld = np.unique(np.round(b['p'] * 2e4).astype('i8'), axis=0, return_inverse=True); weld = weld.ravel()
        tri = b['tri']; b['steps'] = []; nv = len(b['p']); uv = b['uv']; kind = g('kind') if k == 'fabric' else (b['p'][:, 1] - (1.550 + (b['p'][:, 2] - 0.222) * 0.045 if k == 'skin' else 0)).astype('f4')      # (skin: height above the edge of the cap worn under the helmet)
        if k == 'fabric': s._calm(b, weld, tri)
        for _ in range(s.sub if k != 'lens' else 1):
            e = np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), axis=1); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.ravel() + nv; m = len(tri)
            we = np.sort(weld[u], axis=1); _, tw = np.unique(we, axis=0, return_inverse=True); tw = tw.ravel()
            b['steps'].append((u, tw, np.bincount(tw))); ab, bc, ca = inv[:m], inv[m:2 * m], inv[2 * m:]
            tri = np.concatenate([np.stack(x, 1) for x in ((tri[:, 0], ab, ca), (ab, tri[:, 1], bc), (ca, bc, tri[:, 2]), (ab, bc, ca))])
            uv = np.concatenate([uv, uv[u].mean(1)]); kind = np.concatenate([kind, kind[u[:, 0]]]); weld = np.concatenate([weld, weld.max() + 1 + tw]); nv += len(u)
        s.body0 = float(b['p'][:, 1].min())
        me = bpy.data.meshes.new(k); me.from_pydata(np.zeros((nv, 3)), [], tri.tolist()); lay = me.uv_layers.new(name='UVMap'); lay.data.foreach_set('uv', uv[tri.ravel()].astype('f4').ravel())
        me.polygons.foreach_set('use_smooth', np.ones(len(tri), bool)); me.attributes.new('kind', 'FLOAT', 'POINT').data.foreach_set('value', kind.astype('f4'))
        q = b['p']
        for u, _, _ in b['steps']: q = np.concatenate([q, q[u].mean(1)])
        me.attributes.new('rest', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', (q @ TO_B.T).astype('f4').ravel())
        if k == 'fabric': me.attributes.new('zone', 'FLOAT', 'POINT').data.foreach_set('value', zone(uv).astype('f4'))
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
    def bend(s, k, i):
        b = s.body[k]; p, n = b['p'], b['n']
        if 'tab' in b:
            mv, tn = np.zeros_like(p), np.zeros_like(p); at = s.fixat[i][:2] if k == 'fabric' else s.fixat[i][2:]
            for c in range(2):
                r = b['fix'][:, c]; v = np.nonzero(r)[0]; q = (np.abs(r[v]) - 0.5).astype(int); t = float(at[c]); kk = int(t); fr = t - kk; y, x = q % 1024, 2 * (q // 1024 * b['cols'] + kk); T = b['tab']
                side = np.stack([np.sign(r[v]), np.ones(len(v)), np.ones(len(v))], 1)
                mv[v] += (T[y, x, :3] * (1 - fr) + T[y, x + 2, :3] * fr) * side; tn[v] += (T[y, x + 1, :3] * (1 - fr) + T[y, x + 3, :3] * fr) * side
            p = p + mv; n = n + tn; n /= np.linalg.norm(n, axis=1, keepdims=True)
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
        e = s.crisp(f); s._keys(o, ch(3 * f + 1), [ch(3 * f + 1) * (1 - e) + ch(3 * f + j) * e for j in (0, 2)] if blur else None, f)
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
        f = f"{s.D}/bike-{s.look['model']}.npz"; Z = np.load(f); s.parts = {}; mats = {}; NM = [str(q) for q in Z['names']]
        def mesh(name, node):
            key = (f, node)
            if key not in MESH:
                p, n, tri = Z[node + '.v'].astype('f8') @ TO_B.T, Z[node + '.n'].astype('f8') @ TO_B.T, Z[node + '.f'].astype(int); me = bpy.data.meshes.new(node); me.from_pydata(p, [], tri.tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(tri), bool)); me.uv_layers.new(name='UVMap').data.foreach_set('uv', Z[node + '.uv'][tri.ravel()].astype('f4').ravel())
                ids = Z[node + '.m'].astype(int); used = np.unique(ids); [me.materials.append(None) for _ in used]; me.polygons.foreach_set('material_index', np.searchsorted(used, ids).astype('i4')); me.normals_split_custom_set_from_vertices(n.astype('f4')); me.update(); MESH[key] = (me, used)
            me, used = MESH[key]; o = bpy.data.objects.new(f'{name}_{s.who}', me); bpy.context.scene.collection.objects.link(o); o.parent = s.root
            for j, i in enumerate(used):
                nm = NM[i]; k = nm + ('_fork' if name == 'steer' and nm in ('paint', 'decal') else '_cogs' if name == 'cassette' and nm in ('metal', 'cog') else '')
                if k not in mats: mats[k] = s._mat_bike(nm, k)
                o.material_slots[j].link = 'OBJECT'; o.material_slots[j].material = mats[k]
            return o
        for i, n in enumerate(s.m['parts']):
            o = mesh(n, n); s.parts[n] = o; o.rotation_mode = 'QUATERNION'; M = np.einsum('ij,fjk,kl->fil', B4, s.mats[:, i].astype('f8'), B4.T); s.key(o, M)
        # the chain: one mesh of all its links
        s.link = Z['chain_link.v'].astype('f8'); L = s.m['links']; tri = Z['chain_link.f'].astype(int); nv = len(s.link)
        me = bpy.data.meshes.new('chain'); T = (tri[None] + np.arange(L)[:, None, None] * nv).reshape(-1, 3); me.from_pydata(np.zeros((nv * L, 3)), [], T.tolist()); me.materials.append(mats.get('chain') or s._mat_bike('chain', 'chain'))
        s.chain_o = o = bpy.data.objects.new('chain_' + s.who, me); bpy.context.scene.collection.objects.link(o); o.parent = s.root
        tone = np.where(np.arange(L) % 2 == 1, 0.42, 1.0)[:, None] * np.where(np.abs(s.link[:, 0]) > 0.0026, 1.0, 0.8)[None]; me.attributes.new('tone', 'FLOAT', 'POINT').data.foreach_set('value', tone.astype('f4').ravel())      # (inner links dark with oil)
        for n in ('c', 'a', 'b'): o.shape_key_add(name=n)
    crisp = staticmethod(lambda f: 1.0)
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
    def _rgb(s, t, c): x = t.nodes.new('ShaderNodeRGB'); x.outputs[0].default_value = (*c, 1); return x.outputs[0]
    def _mx(s, t, f, a, b, blend='MIX'):
        x = t.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = blend
        for k, q in ((0, f), (6, a), (7, b)):
            if isinstance(q, (int, float)): x.inputs[k].default_value = q
            elif isinstance(q, tuple): x.inputs[k].default_value = (*q, 1)
            else: t.links.new(q, x.inputs[k])
        return x.outputs[2]
    def _step(s, t, v, a, b): x = t.nodes.new('ShaderNodeMapRange'); x.interpolation_type = 'SMOOTHSTEP'; x.inputs['From Min'].default_value = a; x.inputs['From Max'].default_value = b; t.links.new(v, x.inputs[0]); return x.outputs[0]
    def _mat_fabric(s):
        """the picture of the kit holds three masks: how light (r), what is dyed (g), the dark panels (b); `zone` tells the garment"""
        m, t, b, c, nm, r = s._pbr('fabric', 'kit', 1.2); q = s.look; sp = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(c.outputs[0], sp.inputs[0]); c.image.colorspace_settings.name = 'Non-Color'; g = _m(t, 'POWER', sp.outputs[0], 2.2); dye, pan = s._step(t, sp.outputs[1], 0.4, 0.6), s._step(t, sp.outputs[2], 0.4, 0.6)
        at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'zone'; is_ = lambda v: s._near(t, at.outputs['Fac'], v)
        top = s._mx(t, pan, s._mx(t, is_(1), q['jersey'], q.get('sleeve', q['jersey'])), q.get('panel', (0.016, 0.017, 0.020))); band = q.get('band', (0.80, 0.80, 0.78)); col = s._mx(t, dye, band, top)                       # jersey: dye, dark panels, bands
        bib = q.get('bib', (0.014, 0.015, 0.018)); col = s._mx(t, is_(2), col, s._mx(t, dye, bib, q.get('cuff', bib))); lum = s._mx(t, is_(2), g, _m(t, 'ADD', _m(t, 'MULTIPLY', dye, g), _m(t, 'SUBTRACT', 1.0, dye)))
        col = s._mx(t, is_(3), col, q.get('sock', (0.80, 0.80, 0.78))); col = s._mx(t, is_(4), col, q.get('glove', (0.014, 0.015, 0.018))); lum = s._mx(t, is_(4), lum, (1.0, 1.0, 1.0)); col = s._mx(t, 1.0, col, lum, 'MULTIPLY'); t.links.new(col, b.inputs['Base Color'])
        b.inputs['Sheen Weight'].default_value = 0.22; b.inputs['Sheen Roughness'].default_value = 0.45; b.inputs['Specular IOR Level'].default_value = 0.32
        s._bump(t, b, nm, 900, 0.00025); s.grime(t, b, 'fabric'); return m
    def _near(s, t, v, w): x = t.nodes.new('ShaderNodeMath'); x.operation = 'COMPARE'; t.links.new(v, x.inputs[0]); x.inputs[1].default_value = w; x.inputs[2].default_value = 0.5; return x.outputs[0]
    MUD, DRY = (0.075, 0.052, 0.033), (0.150, 0.112, 0.076)
    def grime(s, t, b, kind):
        """mud: a film of it low down and up the back, thrown drops everywhere, smaller and rarer higher up; `rest` is the place on the body at rest"""
        if not s.look.get('mud'): return
        N = lambda k, **p: (lambda x: ([setattr(x, a, v) for a, v in p.items()], x)[1])(t.nodes.new('ShaderNode' + k)); L = t.links.new; M = lambda *a: _m(t, *a)
        if kind == 'bike': tc = N('TexCoord').outputs['Object']; ge = N('NewGeometry').outputs['Position']; low = None
        else: at = N('Attribute'); at.attribute_name = 'rest'; tc = at.outputs['Vector']
        sp = N('SeparateXYZ'); L(tc, sp.inputs[0]); x, y, z = sp.outputs; ax = M('ABSOLUTE', x, 0.0)
        def noise(k, d, r=0.6): n = N('TexNoise'); L(tc, n.inputs['Vector']); n.inputs['Scale'].default_value = k; n.inputs['Detail'].default_value = d; n.inputs['Roughness'].default_value = r; return n.outputs[0]
        def drops(k, size):      # round spots of unequal size, not in every cell
            v = N('TexVoronoi'); wv = N('VectorMath', operation='ADD'); nz = N('TexNoise'); L(tc, nz.inputs['Vector']); nz.inputs['Scale'].default_value = k * 2.5; sc = N('VectorMath', operation='SCALE'); L(nz.outputs[1], sc.inputs[0]); sc.inputs[3].default_value = 0.35 / k; L(tc, wv.inputs[0]); L(sc.outputs[0], wv.inputs[1]); L(wv.outputs[0], v.inputs['Vector']); v.inputs['Scale'].default_value = k; cs = N('SeparateColor'); L(v.outputs['Color'], cs.inputs[0]); r = M('MULTIPLY', M('POWER', cs.outputs[0], 2.5), size); return v.outputs['Distance'], r, cs.outputs[1]
        g = s.look['mud']
        if kind == 'bike': amount = M('ADD', 0.30 * g, M('MULTIPLY', noise(9, 5), 0.35)); film = s._step(t, M('ADD', M('MULTIPLY', noise(14, 8, 0.68), 1.0), M('MULTIPLY', noise(3.5, 2), 0.5)), 0.95 - 0.16 * g, 1.10 - 0.10 * g)
        else:
            leg = s._step(t, z, 0.95, 0.15); back = M('MULTIPLY', s._step(t, ax, 0.13, 0.03), s._step(t, y, -0.02, -0.10)); face = s._step(t, z, 1.45, 1.60); amount = M('ADD', M('MULTIPLY', leg, 0.75), M('ADD', M('MULTIPLY', back, 0.8), M('ADD', M('MULTIPLY', face, 0.26), 0.20))); film = s._step(t, M('ADD', noise(16, 8, 0.70), M('MULTIPLY', M('MAXIMUM', leg, back), 0.42 * g)), 0.80, 0.98)
        m = film
        for k, size, w in ((38, 0.60, 1.0), (95, 0.62, 1.0), (210, 0.60, 0.8)): d, r, pick = drops(k, size); on = M('LESS_THAN', pick, M('MULTIPLY', amount, w * g)); e = N('MapRange'); L(M('SUBTRACT', r, d), e.inputs[0]); e.inputs['From Min'].default_value = 0.0; e.inputs['From Max'].default_value = 0.05; m = M('MAXIMUM', m, M('MULTIPLY', e.outputs[0], on))
        i = b.inputs['Base Color']; src = i.links[0].from_socket if i.links else tuple(i.default_value)[:3]; mud = s._mx(t, noise(30, 4), s.MUD, s.DRY); L(s._mx(t, M('MULTIPLY', m, 0.94), src, mud), i)
        ro = b.inputs['Roughness']; sr = ro.links[0].from_socket if ro.links else None; q = N('Mix'); q.data_type = 'FLOAT'; L(m, q.inputs[0]); q.inputs[3].default_value = 0.42
        if sr: L(sr, q.inputs[2])
        else: q.inputs[2].default_value = ro.default_value
        L(q.outputs[0], ro)
        for n, v in (('Metallic', None), ('Coat Weight', None), ('Subsurface Weight', None)):
            k = b.inputs[n]
            if not k.links and k.default_value > 0: q = N('Mix'); q.data_type = 'FLOAT'; L(m, q.inputs[0]); q.inputs[2].default_value = k.default_value; q.inputs[3].default_value = 0.0; L(q.outputs[0], k)
        bp = N('Bump'); bp.inputs['Distance'].default_value = 0.0012; L(m, bp.inputs['Height']); k = b.inputs['Normal']; [L(k.links[0].from_socket, bp.inputs['Normal']) for _ in range(1) if k.links]; L(bp.outputs[0], k)
    def _mat_skin(s):
        m, t, b, c, nm, r = s._pbr('skin', 'skin', 1.0); t.links.new(s._mx(t, 1.0, c.outputs[0], tuple(s.look.get('skin', (1, 1, 1))), 'MULTIPLY'), b.inputs['Base Color']); b.subsurface_method = 'RANDOM_WALK'; b.inputs['Subsurface Weight'].default_value = 1.0; b.inputs['Subsurface Radius'].default_value = (1.0, 0.42, 0.26); b.inputs['Subsurface Scale'].default_value = 0.0020; b.inputs['Specular IOR Level'].default_value = 0.42
        s._bump(t, b, nm, 420, 0.00026, 6); hi = t.nodes.new('ShaderNodeTexImage'); hi.image = s._img('skin_height.jpg', True); bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.0050; bp.inputs['Strength'].default_value = 0.8
        t.links.new(hi.outputs[0], bp.inputs['Height']); t.links.new(b.inputs['Normal'].links[0].from_socket, bp.inputs['Normal']); t.links.new(bp.outputs[0], b.inputs['Normal']); b.inputs['Coat Weight'].default_value = 0.10; b.inputs['Coat Roughness'].default_value = 0.38
        # a thin dark cap under the helmet
        at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'kind'; mr = t.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -0.0006; mr.inputs['From Max'].default_value = 0.0006; t.links.new(at.outputs['Fac'], mr.inputs[0])
        k = t.nodes.new('ShaderNodeBsdfPrincipled'); k.inputs['Base Color'].default_value = (0.012, 0.012, 0.013, 1); k.inputs['Roughness'].default_value = 0.85; k.inputs['Specular IOR Level'].default_value = 0.2; mx = t.nodes.new('ShaderNodeMixShader'); out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL')
        t.links.new(mr.outputs[0], mx.inputs[0]); t.links.new(b.outputs[0], mx.inputs[1]); t.links.new(k.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], out.inputs['Surface']); s.grime(t, b, 'skin')
        return m
    def _mat_gear(s):
        # (road dust on the soles and the lower edge of the shoes: `kind` is the height at rest)
        m, t, b, c, nm, r = s._pbr('gear', 'gear', 1.0); at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'kind'; no = t.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 60; no.inputs['Detail'].default_value = 6; uv = t.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'; t.links.new(uv.outputs[0], no.inputs['Vector'])
        mr = t.nodes.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'; lo = float(s.body0); mr.inputs['From Min'].default_value = lo + 0.050; mr.inputs['From Max'].default_value = lo + 0.004; t.links.new(at.outputs['Fac'], mr.inputs[0]); mu = t.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; t.links.new(mr.outputs[0], mu.inputs[0]); t.links.new(no.outputs[0], mu.inputs[1])
        lu = t.nodes.new('ShaderNodeRGBToBW'); t.links.new(c.outputs[0], lu.inputs[0]); tint = s._mx(t, s._step(t, at.outputs['Fac'], 0.9, 1.0), tuple(s.look.get('shoe', (1, 1, 1))), tuple(s.look.get('helmet', (1, 1, 1)))); ct = s._mx(t, s._step(t, lu.outputs[0], 0.18, 0.45), c.outputs[0], s._mx(t, 1.0, c.outputs[0], tint, 'MULTIPLY'))
        mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[7].default_value = (0.20, 0.175, 0.14, 1); t.links.new(mu.outputs[0], mx.inputs[0]); t.links.new(ct, mx.inputs[6]); t.links.new(mx.outputs[2], b.inputs['Base Color']); s.grime(t, b, 'gear'); return m
    def _mat_lens(s):
        m = bpy.data.materials.new('lens'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.012, 0.013, 0.016, 1); b.inputs['Roughness'].default_value = 0.04; b.inputs['IOR'].default_value = 2.1; b.inputs['Coat Weight'].default_value = 1.0; b.inputs['Coat Roughness'].default_value = 0.02; b.inputs['Specular Tint'].default_value = (0.75, 0.85, 1, 1); return m
    PAINT, SHADE, BOTTLE = (0.72, 0.71, 0.68), (0.022, 0.024, 0.027), (0.55, 0.57, 0.58)
    def _mat_bike(s, nm, key):
        l = s.m['look'][nm]; m = bpy.data.materials.new('bike_' + key); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; I = b.inputs
        base = [*l[0], 1]; rough, metal, coat, coatr = l[1:5]
        film = s.look['model'] == 'film'
        if nm in ('paint', 'decal') and s.look.get('plain'): metal, rough, coat, coatr, base = (l[2], l[1], l[3], l[4], (*s.look.get('paint', s.PAINT), 1)) if s.look['plain'] == 'bare' else (0.0, 0.32, 1.0, 0.03, (*s.look.get('paint', s.PAINT), 1))
        elif nm in ('paint', 'decal'):
            # pearl white in front, graphite towards the bottom bracket and the rear; the fork gets dark towards its tips
            metal, rough, coat, coatr = 0.0, 0.32, 1.0, 0.03; tc = t.nodes.new('ShaderNodeTexCoord'); vm = t.nodes.new('ShaderNodeVectorMath'); vm.operation = 'DOT_PRODUCT'; t.links.new(tc.outputs['Object'], vm.inputs[0]); fork = key.endswith('_fork')
            n, lo, hi = ((0, -0.42, 0.9), -0.30, -0.14) if fork else ((0, 0.72, 0.69), 0.30, 0.50); vm.inputs[1].default_value = n
            mr = t.nodes.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'; mr.inputs['From Min'].default_value = lo; mr.inputs['From Max'].default_value = hi; t.links.new(vm.outputs['Value'], mr.inputs[0])
            mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (*s.look.get('shade', s.SHADE), 1); mx.inputs[7].default_value = (*s.look.get('paint', s.PAINT), 1); t.links.new(mr.outputs[0], mx.inputs[0]); t.links.new(mx.outputs[2], I['Base Color']); base = (*s.look.get('paint', s.PAINT), 1)
        if nm == 'screen': base = (0.10, 0.11, 0.10, 1)
        if nm == 'tape' and 'tape' in s.look: base = (*s.look['tape'], 1)
        if nm == 'bottle': base = (*s.look.get('bottle', s.BOTTLE), 1)
        I['Base Color'].default_value = base; I['Roughness'].default_value = rough; I['Metallic'].default_value = metal; I['Coat Weight'].default_value = coat; I['Coat Roughness'].default_value = max(coatr, 0.04)
        # a little dust and wear: the varnish is never even
        no = t.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 60; no.inputs['Detail'].default_value = 6; tc = t.nodes.new('ShaderNodeTexCoord'); t.links.new(tc.outputs['Object'], no.inputs['Vector'])
        mr = t.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.35; mr.inputs['From Max'].default_value = 0.7; mr.inputs['To Min'].default_value = rough; mr.inputs['To Max'].default_value = min(1, rough + (0.05 if nm in ('paint', 'decal', 'carbon', 'rim') else 0.14)); t.links.new(no.outputs[0], mr.inputs[0]); t.links.new(mr.outputs[0], I['Roughness'])
        if nm in ('tape', 'hood', 'saddle', 'tyre'):
            bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.0004; n2 = t.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 900; t.links.new(tc.outputs['Object'], n2.inputs['Vector']); t.links.new(n2.outputs[0], bp.inputs['Height']); t.links.new(bp.outputs[0], I['Normal'])
        if nm in ('chain', 'metal') and film: I['Base Color'].default_value = (*(np.array(l[0]) * (0.55 if nm == 'chain' else 0.50)), 1)      # (oil and dust)
        if nm == 'chain':
            I['Metallic'].default_value = 1.0
            at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'tone'; mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (0, 0, 0, 1); mx.inputs[7].default_value = (0.17, 0.165, 0.158, 1); t.links.new(at.outputs['Fac'], mx.inputs[0]); t.links.new(mx.outputs[2], I['Base Color'])
        if key.endswith('_cogs'):
            # every cog has its own tone, darker and lighter in turn; the pitch of the cogs is 3.57 mm
            sp = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Object'], sp.inputs[0]); M = lambda op, a, b: s._m(t, op, a, b)
            i = M('FLOOR', M('DIVIDE', M('SUBTRACT', M('ABSOLUTE', sp.outputs[0], 0), 0.0245), 0.00357), 0); odd = M('MODULO', i, 2.0)
            v = M('ADD', 0.13, M('MULTIPLY', odd, 0.11)); mx = t.nodes.new('ShaderNodeCombineColor'); [t.links.new(v, q) for q in mx.inputs]; t.links.new(mx.outputs[0], I['Base Color']); mr.inputs['To Min'].default_value = 0.40; mr.inputs['To Max'].default_value = 0.52
        if nm == 'rim': I['Specular IOR Level'].default_value = 0.22; I['Coat Weight'].default_value = 0.55
        if nm in ('chain', 'metal', 'cog'): I['Roughness'].default_value = 0.4
        if nm == 'tyre': I['Base Color'].default_value = (0.030, 0.0295, 0.029, 1); I['Specular IOR Level'].default_value = 0.3
        s.grime(t, b, 'bike')
        return m
def zone(uv):
    """which garment a point of the kit's picture belongs to: 0 jersey, 1 sleeve, 2 bib shorts, 3 sock, 4 glove (places read in the picture, 600 wide)"""
    x, y = uv[:, 0] * 600, (1 - uv[:, 1]) * 600; o = np.full(len(x), 2.0); box = lambda a, b, c, d: (x > a) & (x < b) & (y > c) & (y < d)
    o[box(0, 258, 292, 575)] = 0; o[box(0, 20, 292, 570)] = 0; o[box(222, 415, 343, 600)] = 0; o[box(30, 170, 5, 45)] = 0; o[box(450, 600, 0, 104)] = 0
    o[box(376, 600, 45, 345) & ((x + y > 455) | (y > 170)) & ~box(376, 408, 230, 345) & ~box(376, 400, 100, 200)] = 1; o[box(440, 524, 300, 368)] = 1; o[box(378, 452, 44, 170) & (x + 0.55 * y > 425)] = 1
    o[box(266, 345, 0, 95)] = 3; o[box(525, 600, 358, 456)] = 3; o[box(341, 424, 8, 92) & (x + 0.55 * y < 452)] = 4; o[box(523, 594, 284, 357)] = 4; return o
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
