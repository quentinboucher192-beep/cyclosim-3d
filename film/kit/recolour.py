"""kit/rider2: from the dark blue of the other film to pale sand and petrol green (once; reads the maps of attaque2)"""
import numpy as np, sys; from PIL import Image
S, O = sys.argv[1:3]
for n, main, band in (('kit_color', (186, 178, 160), (34, 84, 84)), ('gear_color', (50, 88, 88), (50, 88, 88))):
    a = np.asarray(Image.open(f'{S}/{n}.jpg').convert('RGB'), 'f4'); r, g, b = a[..., 0], a[..., 1], a[..., 2]; w = np.clip((b - r - 10) / 14, 0, 1)[..., None]; L = a.mean(2)
    if n == 'kit_color': hi = np.clip((L - 40) / 9, 0, 1)[..., None]; c = np.array(main) * (1 - hi) + np.array(band) * hi; k = np.where(hi[..., 0] < 0.5, L / 34.0, L / 52.0)
    else: c = np.array(main) * np.ones_like(a); k = L / 55.0
    Image.fromarray((a * (1 - w) + np.clip(c * np.clip(k, 0.55, 1.25)[..., None], 0, 235) * w).clip(0, 255).astype('u1')).save(f'{O}/{n}.jpg', quality=93)
