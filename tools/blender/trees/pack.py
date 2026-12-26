# pack.py <work dir> <assets dir>: writes trees.glb, the 24 geometries: for each
# kind <kind>_0 (detailed), <kind>_1 (light), <kind>_far (the quads of its
# picture) and <kind>2_far (of the one that shows its right side). Vertex data of the meshes: see grow.py. Of the pictures: POSITION
# (z = the depth of the crown), TEXCOORD_0 and _WARP: how the point moves with
# the height of the eye (see follow() in impostor.py), then a and b: light of
# the sky = a + b x mean of the four shares of the sun. In the extras of
# <kind>_far: size, height of the lowest leaves, mean colour, and the square
# metres that each of the three draws.
import sys, os, json, struct
import numpy as np

WORK, OUT = sys.argv[1], sys.argv[2]
KINDS = ['spruce', 'pine', 'oak', 'birch', 'hornbeam', 'box']
# a kind made wider than it was grown (mesh, light mesh and picture alike): the
# spruces of a dense wood look like cypresses in the distance
WIDE = {'spruce': 1.15}


def widen(m, w):
    """x and z times w (of a picture: x, and the depth of the crown)."""
    m['P'] = m['P'] * np.array([w, 1, w], m['P'].dtype)
    if 'N' in m:
        n = m['N'] / np.array([w, 1, w], np.float32)
        m['N'] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
    if 'O' in m:
        m['O'] = m['O'] * (1 + 0.7 * (w - 1))  # (metres toward a sun 35 degrees high)


def write_glb(path, meshes, extras):
    """A plain glTF binary: no material, no texture, quantized attributes
    (KHR_mesh_quantization, which GLTFLoader reads by itself)."""
    buf, views, acc, out = bytearray(), [], [], []

    def add(a, target, ctype, kind, norm=False, bounds=False):
        while len(buf) % 4:
            buf.append(0)
        b = a.tobytes()
        v = {'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(b), 'target': target}
        if target == 34962:
            v['byteStride'] = a.strides[0]
        buf.extend(b)
        views.append(v)
        d = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(a), 'type': kind}
        if norm:
            d['normalized'] = True
        if bounds:
            d['min'], d['max'] = [float(x) for x in a.min(0)], [float(x) for x in a.max(0)]
        acc.append(d)
        return len(acc) - 1

    for name, m in meshes.items():
        P, I = m['P'], m['I']
        at = {'POSITION': add(P.astype(np.float32), 34962, 5126, 'VEC3', bounds=True)}
        if 'N' in m:
            n4 = np.zeros((len(P), 4), np.int8)
            n4[:, :3] = np.round(np.clip(m['N'], -1, 1) * 127)
            at['NORMAL'] = add(n4, 34962, 5120, 'VEC3', True)
        at['TEXCOORD_0'] = add(np.round(np.clip(m['U'], 0, 1) * 65535).astype(np.uint16), 34962, 5123, 'VEC2', True)
        u8 = lambda a: add(np.round(np.clip(a, 0, 1) * 255).astype(np.uint8), 34962, 5121, 'VEC4', True)
        if 'T' in m:
            at['_TREE'], at['_SUN'], at['_OUT'] = u8(m['T']), u8(m['S']), u8(m['O'])
        if 'W' in m:
            at['_WARP'] = add(m['W'].astype(np.float32), 34962, 5126, 'VEC4')
        idx = add(I.astype(np.uint16 if len(P) < 65536 else np.uint32), 34963, 5123 if len(P) < 65536 else 5125, 'SCALAR')
        out.append({'name': name, 'primitives': [{'attributes': at, 'indices': idx, 'mode': 4}], 'extras': extras.get(name, {})})
    js = {'asset': {'version': '2.0', 'generator': 'CYCLOSIM tools/blender/trees'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
          'scene': 0, 'scenes': [{'nodes': list(range(len(out)))}], 'nodes': [{'mesh': i, 'name': m['name']} for i, m in enumerate(out)], 'meshes': out,
          'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': len(buf)}]}
    j = json.dumps(js, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    while len(buf) % 4:
        buf.append(0)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(buf)))
        f.write(struct.pack('<II', len(j), 0x4E4F534A) + j)
        f.write(struct.pack('<II', len(buf), 0x004E4942) + bytes(buf))


meshes, extras = {}, {}
for k in KINDS:
    parts = [k + '_0', k + '_1', k + '_far', k + '2_far']
    for n in parts:
        z = np.load(os.path.join(WORK, n + '.npz'))
        meshes[n] = {q: z[q] for q in z.files if z[q].ndim}
        if k in WIDE:
            widen(meshes[n], WIDE[k])
    for n in parts[2:]:
        e = extras[n] = json.load(open(os.path.join(WORK, n + '.json')))
        if k in WIDE:
            e['width'], e['m2'] = round(e['width'] * WIDE[k], 2), [round(a * WIDE[k], 1) for a in e['m2']]
    print(f"{k:7s} {[len(meshes[n]['I']) // 3 for n in parts]} triangles, {extras[k + '_far']} {extras[k + '2_far']}")
os.makedirs(OUT, exist_ok=True)
write_glb(os.path.join(OUT, 'trees.glb'), meshes, extras)
print('trees.glb', os.path.getsize(os.path.join(OUT, 'trees.glb')) // 1024, 'kB')
