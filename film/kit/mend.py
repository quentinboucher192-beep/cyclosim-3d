"""The photographed asphalt has long cracks in it: they are filled until a fifth of their darkness is left, the grain stays."""
import os, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as blur
def mend(A, src='asphalt_02', dst='asphalt_mended'):
    p = f'{A}/tex/{src}_'; q = f'{A}/tex/{dst}_'
    if os.path.exists(q + 'rough.jpg'): return
    Image.MAX_IMAGE_PIXELS = None
    d = np.asarray(Image.open(p + 'diff.jpg').convert('RGB')).astype('f4') / 255; g = d.mean(2); k = g.shape[0] / 4096
    a, b = blur(g, 6 * k, mode='wrap'), blur(g, 70 * k, mode='wrap'); m = np.clip((0.80 - a / b) / 0.10, 0, 1); m = blur((m > 0.3).astype('f4'), 8 * k, mode='wrap'); m = np.clip(m * 4.0, 0, 1)
    b = blur(g * (1 - m), 60 * k, mode='wrap') / np.maximum(blur(1 - m, 60 * k, mode='wrap'), 1e-3); m = blur(m, 4 * k, mode='wrap')[..., None]      # where a crack is; the tone of what is around it
    print('asphalt: share mended', round(float((m > 0.5).mean()), 3), flush=True)
    grain = np.roll(d, (int(1731 * k), int(907 * k)), (0, 1)); gb = np.roll(b, (int(1731 * k), int(907 * k)), (0, 1))[..., None]; mg = np.roll(m, (int(1731 * k), int(907 * k)), (0, 1)); f = np.where(mg > 0.3, b[..., None], grain / gb * b[..., None]); w = m * 0.80
    Image.fromarray((np.clip(d * (1 - w) + f * w, 0, 1) * 255 + 0.5).astype('u1')).save(q + 'diff.jpg', quality=95)
    for n in ('disp', 'rough', 'nor'):
        x = Image.open(p + n + '.jpg'); x = np.asarray(x.convert('RGB') if n == 'nor' else x.convert('L')).astype('f4'); x = x[..., None] if x.ndim == 2 else x
        M = m if x.shape[0] == m.shape[0] else np.asarray(Image.fromarray((m[..., 0] * 255).astype('u1')).resize(x.shape[1::-1])).astype('f4')[..., None] / 255
        y = np.roll(x, (x.shape[0] * 1731 // 4096, x.shape[1] * 907 // 4096), (0, 1)); mg = np.roll(M, (x.shape[0] * 1731 // 4096, x.shape[1] * 907 // 4096), (0, 1)); y = np.where(mg > 0.3, x.mean((0, 1)), y); w = M * 0.85; z = x * (1 - w) + y * w
        Image.fromarray((np.clip(z, 0, 255) + 0.5).clip(0, 255).astype('u1').squeeze()).save(q + n + '.jpg', quality=95)
def iron(K):
    """the front of both shoulders of the jersey: creases painted for arms held up look like two small holes when the arms are down"""
    C, N = (np.asarray(Image.open(f'{K}/kit_{n}.jpg').convert('RGB')).astype('f4') for n in ('color', 'normal')); h, w = C.shape[:2]; Y, X = np.mgrid[:h, :w].astype('f4')
    red = (C[..., 0] > 95) & (C[..., 1] < 60) & (C[..., 2] < 60); red = red | (blur(red.astype('f4'), 2) > 0.7); g = np.zeros((h, w), 'f4')
    for u, v in ((0.6150, 0.3883), (0.4426, 0.3909)): d = np.hypot((X / w - u) / 0.050, (Y / h - (1 - v)) / 0.050); x = np.clip((1.0 - d) / 0.35, 0, 1); g = np.maximum(g, x * x * (3 - 2 * x))
    g = (g * (blur(red.astype('f4'), 1.0) > 0.98))[..., None]; r = red[..., None].astype('f4'); soft = np.stack([blur(C[..., c] * r[..., 0], 14) for c in range(3)], -1) / np.maximum(blur(r[..., 0], 14), 1e-3)[..., None]
    Image.fromarray((C * (1 - g) + soft * g + 0.5).clip(0, 255).astype('u1')).save(f'{K}/kit_color.jpg', quality=96, subsampling=0)
    flat = np.array([128, 128, 255], 'f4'); Image.fromarray((N * (1 - 0.88 * g) + flat * 0.88 * g + 0.5).clip(0, 255).astype('u1')).save(f'{K}/kit_normal.jpg', quality=96, subsampling=0)
