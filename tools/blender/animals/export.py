# python export.py <folder of the .npz> <folder of the pictures> <out.glb>: all the shapes, and the
# picture of the hair and of the wool, in one packed file (read by world/animals.js).
import sys, os, json, gzip, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import numpy as np
from PIL import Image
from build import ORDER, weights

UNIT = 12000
src, pics, out = sys.argv[1:4]
raw = []


def steps(a, kind):
    """Each column as the steps from one number to the next: it packs better."""
    a = np.asarray(a).reshape(len(a), -1).astype(np.int64)
    raw.append(np.diff(a, axis=0, prepend=0).astype(kind).T.tobytes())


def oct(n):
    n = n / np.abs(n).sum(1, keepdims=True)
    f = n[:, :2].copy()
    b = n[:, 2] < 0
    f[b] = (1 - np.abs(n[b][:, 1::-1])) * np.where(n[b][:, :2] >= 0, 1, -1)
    return np.round((f * .5 + .5) * 255)


byte = lambda v: np.clip(np.round(np.asarray(v) * 255), 0, 255)
shapes = []
for name in ('cow', 'cowlie', 'sheep', 'sheeplie', 'marmot', 'marmotlie'):
    f = os.path.join(src, name + '.npz')
    if not os.path.exists(f):
        continue
    Z = np.load(f)
    M = importlib.import_module(name.replace('lie', ''))
    levels = []
    for l in range(sum(k[0] == 'p' for k in Z.files)):
        P, I, N, A = (Z[k + str(l)] for k in 'pina')
        B, W = weights(P + [0, M.DOWN, 0] if name.endswith('lie') else P, M, name.endswith('lie'))
        if (P[I[:, 0]] * np.cross(P[I[:, 1]], P[I[:, 2]])).sum() < 0:  # (seen from outside)
            I, N = I[:, ::-1], -N
        steps(np.round(P * UNIT), np.int16)
        steps(I, np.int16)
        steps(oct(N), np.uint8)
        steps(byte(np.concatenate([np.sqrt(A[:, :3].clip(0)), A[:, 3:7], (A[:, 7:9] + .25) / 1.5], 1)), np.uint8)
        steps(B, np.uint8)
        steps(byte(W), np.uint8)
        levels.append(dict(n=len(P), t=len(I)))
    lie = name.endswith('lie')
    shapes.append(dict(name=name, levels=levels, down=M.DOWN if lie else 0, bones={k: [[round(float(x), 4) for x in v[0]], v[1]] for k, v in (M.LOW if lie and hasattr(M, 'LOW') else M.BONES).items()}, order=getattr(M, 'ORDER', ORDER)))

# ---- the picture, 256 x 256: red, short hair; green, wool; blue, soft blotches
S = 256


def level(a, dev):
    # (even: no light nor dark side)
    a = np.asarray(a, float)
    F = np.fft.fft2(a)
    k = np.hypot(np.fft.fftfreq(S)[:, None], np.fft.fftfreq(S)[None]) * S
    a = np.fft.ifft2(F * (1 - np.exp(-(k / 5) ** 2))).real
    return .5 + dev * np.clip((a - a.mean()) / a.std(), -2.6, 2.6)


pic = lambda f: np.asarray(Image.open(os.path.join(pics, f)).convert('L').resize((S, S), Image.LANCZOS), float)
hair = level(level(pic('f084_disp.jpg'), .15) + level(pic('f084_col.jpg'), .10), .15)
wool = level(level(pic('curly_teddy_natural_disp.jpg'), .15) + level(pic('curly_teddy_natural_diff.jpg'), .15), .17)
r = np.random.default_rng(7)
k = np.hypot(np.fft.fftfreq(S)[:, None], np.fft.fftfreq(S)[None]) * S
soft = np.fft.ifft2(np.fft.fft2(r.normal(size=(S, S))) / np.maximum(k, 3) ** 1.5 * (k > 1) * (k < 70)).real
soft = .5 + .19 * np.clip(soft / soft.std(), -2.6, 2.6)
px = np.stack([byte(hair), byte(wool), byte(soft), np.full((S, S), 255)], -1).astype(np.uint8)
for c in range(3):
    raw.append(np.diff(px[..., c].astype(int), axis=1, prepend=0).astype(np.uint8).tobytes())
Image.fromarray(px[..., :3]).save(os.path.join(src, 'hair.png'))

pack = gzip.compress(b''.join(raw), 9, mtime=0)
js = json.dumps(dict(asset=dict(version='2.0'), extras=dict(unit=UNIT, size=S, shapes=shapes), buffers=[dict(byteLength=len(pack))]), separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
body = pack + b'\0' * (-len(pack) % 4)
with open(out, 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(body)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(body), b'BIN\0') + body)
print(len(pack), [(s['name'], s['levels']) for s in shapes])
