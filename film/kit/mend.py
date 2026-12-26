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
