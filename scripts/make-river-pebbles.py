# The pebbles of the beds and banks of the rivers (assets/materials/ground/
# ganges_river_pebbles_c.jpg and _n.jpg, 1024 px), made once from the scan
# "ganges_river_pebbles" of Poly Haven (CC0, 2048 px):
#   python3 scripts/make-river-pebbles.py <folder of the scan> [<folder>]
# Colours calmed towards the grey limestones and granites of the Alps, relief
# (red, green) and height (blue) together, as ground.js reads them. They repeat
# without a seam, like the scan. Needs numpy and Pillow.
import os, sys
import numpy as np
from PIL import Image
SCAN = os.path.join(sys.argv[1], 'ganges_river_pebbles_')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'materials', 'ground')
LIGHT = np.array([.2126, .7152, .0722])

def shrink(a):  # by two (the mean of four: a tile stays a tile)
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4

def linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)

def screen(x):
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)

def save(a, name, quality):
    Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + 0.5)).save(os.path.join(OUT, 'ganges_river_pebbles_' + name), quality=quality, subsampling=0, optimize=True, progressive=True)

c = shrink(linear(np.asarray(Image.open(SCAN + 'Diffuse.jpg').convert('RGB')) / 255.0))
ao = shrink(np.asarray(Image.open(SCAN + 'AO.jpg').convert('L')) / 255.0)
L = (c * LIGHT).sum(2, keepdims=True)
# (one red stone in the picture is a red dot every few metres)
k = np.abs(c / np.maximum(L, 1e-4) - 1).max(2, keepdims=True)
c = L + (c - L) * 0.6 / np.maximum(1, (0.6 * k / 0.34) ** 0.8)
# (white against black glitters from far away)
c *= np.clip(L / L.mean(), 0.05, 9) ** -0.18
c *= [1.0, 0.985, 0.93]
c *= (0.55 + 0.45 * ao)[..., None]
c *= 0.25 / (c @ LIGHT).mean()
print('mean (linear)', c.mean((0, 1)).round(4))

g = shrink(np.asarray(Image.open(SCAN + 'nor_gl.jpg').convert('RGB')) / 127.5 - 1)
g /= np.maximum(1e-6, np.sqrt((g * g).sum(2, keepdims=True)))
d = np.asarray(Image.open(SCAN + 'Displacement.png')).astype(float)
d = shrink(d if d.ndim == 2 else d[..., 0])
lo, hi = np.percentile(d, [0.3, 99.7])
save(screen(c), 'c.jpg', 89)
save(np.dstack([g[..., :2] * 0.5 + 0.5, np.clip((d - lo) / (hi - lo), 0, 1)]), 'n.jpg', 89)
