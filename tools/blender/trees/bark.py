# bark.py <sources dir> <work dir> <assets dir>
# The barks, in one texture of four columns, each 1 m wide and 4 m tall, that
# repeats round the trunk (the shader wraps the column) and along it:
#   bark_col.jpg  colour      bark_nrm.jpg  tangent-space normals (R, G)
# Photographs (CC0): spruce = ambientCG Bark014, pine = Poly Haven pine_bark,
# oak = ambientCG Bark001. Birch: painted here over the grain of ambientCG
# Bark006 (white bark, dark lenticels), no free photograph of one was found.
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage

SRC, WORK, OUT = sys.argv[1:4]
PPM = 256
W, H = 256, 1024
lin = lambda x: np.where(x < 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
srgb = lambda x: np.where(x < 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)


def read(path, metres, normal=False):
    """A photograph at 256 pixels per metre, `metres` = its width."""
    im = Image.open(path).convert('RGB')
    w = round(metres * PPM)
    im = im.resize((w, round(w * im.height / im.width)), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    return a if normal else lin(a)


def blend(a, b, n, axis, detail_a=None, detail_b=None):
    """Joins two pieces over n pixels, along an irregular line rather than a fade."""
    a, b = np.moveaxis(a, axis, 0), np.moveaxis(b, axis, 0)
    la, lb = a[-n:].mean(-1), b[:n].mean(-1)
    t = np.linspace(0, 1, n)[:, None]
    m = np.clip((t - 0.5) * 3.2 + (lb - la) / (abs(lb - la).mean() * 4 + 1e-6) * 0.5 + 0.5, 0, 1)
    m = ndimage.gaussian_filter(m, 1.2)[..., None]
    return np.moveaxis(np.concatenate([a[:-n], a[-n:] * (1 - m) + b[:n] * m, b[n:]]), 0, axis), m


def column(img, rng, join=48):
    """Cuts pieces of the photograph and joins them into a column that repeats
    in both directions. The same cuts are used for the normals."""
    h, w = img.shape[:2]
    pw = W + join
    big = np.tile(img, (2, 2 + pw // w, 1))  # the photographs repeat
    rows = []
    n = 0
    y = 0
    while True:
        ph = min(h, 640)
        x0 = (int(rng.integers(0, w))) % w
        y0 = int(rng.integers(0, h))
        piece = big[y0:y0 + ph, x0:x0 + pw]
        rows.append(piece)
        n += ph - join
        if n >= H + join:
            break
    out = rows[0]
    for r in rows[1:]:
        out, _ = blend(out, r, join, 0)
    out = out[:H + join]
    # wrap along the trunk, then round it
    out, _ = blend(out, out[:join * 2], join, 0)
    out = out[join: H + join]
    out, _ = blend(out, out[:, :join * 2], join, 1)
    return out[:, join: W + join]


def tone(c, mean, contrast, sat=1.0):
    """Brings the photograph to the wanted mean colour (linear)."""
    l = c.mean(-1, keepdims=True)
    c = l + (c - l) * sat
    m = c.reshape(-1, 3).mean(0)
    c = np.power(np.maximum(c, 1e-4) / m, contrast) * np.array(mean)
    return c * (np.array(mean) / c.reshape(-1, 3).mean(0))


def pair(col, nor, metres, mean, contrast, seed, sat=1.0):
    c = column(read(col, metres), np.random.default_rng(seed))
    n = column(read(nor, metres, True), np.random.default_rng(seed))
    return tone(c, mean, contrast, sat), n


A = lambda n, m: os.path.join(SRC, 'acg', n, f'{n}_1K-JPG_{m}.jpg')
B = lambda n, m: os.path.join(SRC, 'bark', f'{n}_{m}_1k.jpg')
cols = []
cols.append(pair(A('Bark014', 'Color'), A('Bark014', 'NormalGL'), 1.3, (0.150, 0.116, 0.092), 1.05, 3, 0.62))
cols.append(pair(B('pine_bark', 'Diffuse'), B('pine_bark', 'nor_gl'), 1.7, (0.176, 0.117, 0.084), 1.15, 5, 0.85))
cols.append(pair(A('Bark001', 'Color'), A('Bark001', 'NormalGL'), 0.85, (0.172, 0.152, 0.124), 0.95, 7, 0.9))


def birch(seed):
    """White bark that peels in thin bands, with dark lenticels and, here and
    there, the black diamond of an old branch."""
    rng = np.random.default_rng(seed)
    grain = column(read(A('Bark006', 'Color'), 1.0), rng).mean(-1)
    grain = ndimage.gaussian_filter(grain, (0.6, 1.6), mode='wrap')
    grain = (grain - grain.mean()) / grain.std()
    noise = lambda sy, sx: (lambda n: n / n.std())(ndimage.gaussian_filter(rng.normal(0, 1, (H, W)), (sy, sx), mode='wrap'))
    bands = noise(2.2, 60) * 0.6 + noise(9, 90) * 0.7
    warm = noise(40, 40)
    base = 0.47 * (1 + 0.055 * grain + 0.085 * bands)
    c = np.stack([base * (1.05 + 0.03 * warm), base * 1.0, base * (0.90 - 0.04 * warm)], -1)
    yy, xx = np.mgrid[0:H, 0:W]
    dark = np.zeros((H, W))
    height = 0.10 * grain + 0.25 * bands
    # lenticels: thin horizontal lenses, in loose groups
    for i in range(520):
        x, y = rng.uniform(0, W), rng.uniform(0, H)
        l, t = rng.uniform(3, 15) * (2.0 if rng.random() < 0.12 else 1), rng.uniform(0.7, 1.7)
        dx = (xx - x + W / 2) % W - W / 2
        dy = (yy - y + H / 2) % H - H / 2 + 0.02 * dx * rng.normal(0, 1)
        e = np.clip(1.25 - np.sqrt((dx / l) ** 2 + (dy / t) ** 2), 0, 1)
        dark = np.maximum(dark, e * rng.uniform(0.45, 0.95))
    # scars of branches: dark triangles with ragged edges, wider than tall
    for i in range(8):
        x, y = rng.uniform(0, W), (i + rng.uniform(0.1, 0.9)) / 8 * H
        s = rng.uniform(7, 19)
        dx = (xx - x + W / 2) % W - W / 2 + noise(2, 6) * 2.2
        dy = (yy - y + H / 2) % H - H / 2 + noise(5, 9) * 1.6
        rough = noise(2, 5) * 0.24
        e = np.clip(1.5 - (np.abs(dx) / (s * 1.5) + np.abs(dy + np.abs(dx) * 0.30) / (s * 0.55)) + rough, 0, 1)
        dark = np.maximum(dark, np.clip(e * 1.3, 0, 1) * 0.86)
    d = dark[..., None]
    c = c * (1 - d) + np.array([0.055, 0.047, 0.040]) * (1 + 0.3 * grain[..., None] * 0.3) * d
    height = height - 1.4 * dark
    gy, gx = np.gradient(ndimage.gaussian_filter(height, 0.7, mode='wrap'))
    n = np.stack([-gx * 0.9, gy * 0.9, np.ones_like(gx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.clip(c, 0, 1), n * 0.5 + 0.5


cols.append(birch(11))
col = np.concatenate([c for c, _ in cols], 1)
nrm = np.concatenate([n for _, n in cols], 1)
os.makedirs(OUT, exist_ok=True)
Image.fromarray((np.clip(srgb(col), 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'bark_col.jpg'), quality=86, subsampling=0, optimize=True)
half = nrm.reshape(H // 2, 2, W * 2, 2, 3).mean((1, 3))
Image.fromarray((np.clip(half, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'bark_nrm.jpg'), quality=86, subsampling=0, optimize=True)
np.savez_compressed(os.path.join(WORK, 'bark.npz'), col=col.astype(np.float16), nrm=nrm.astype(np.float16))
print('bark', col.shape, {f: os.path.getsize(os.path.join(OUT, f)) // 1024 for f in ('bark_col.jpg', 'bark_nrm.jpg')}, 'kB')
