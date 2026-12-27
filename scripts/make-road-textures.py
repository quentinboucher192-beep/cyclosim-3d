# The pictures of the roads (assets/materials/road), made once from the CC0
# photographs of the project: python3 scripts/make-road-textures.py
#   grain.jpg   the asphalt without its cracks nor its large stains, 3.125 m
#   ground.jpg  one above the other: gravel (3.125 m), cracks and soft patches (12.5 m)
#   wear.jpg    52 m of road, 6.5 m wide, one above the other: cracks, tone, paint that is left
# All of them repeat without a seam. Needs numpy and Pillow.
import os, time
import numpy as np
from PIL import Image, ImageDraw
P = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'materials', '')
OUT = os.environ.get('OUT') or os.path.join(P, 'road', '')
rng = np.random.default_rng(52)
t0 = time.time()
def log(*a): print(round(time.time() - t0, 1), *a, flush=True)
def lin(path, size=None):
    im = Image.open(path).convert('RGB')
    if size and im.size[0] != size: im = im.resize((size, size), Image.LANCZOS)
    x = np.asarray(im).astype(np.float32) / 255
    x = np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
    return (x @ np.array([.2126, .7152, .0722], np.float32)).astype(np.float32)
def freq(shape):
    return np.fft.fftfreq(shape[0])[:, None], np.fft.rfftfreq(shape[1])[None, :]
def blur(a, sy, sx=None):
    sx = sy if sx is None else sx
    fy, fx = freq(a.shape)
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * np.pi ** 2 * ((fy * sy) ** 2 + (fx * sx) ** 2)), a.shape).astype(np.float32)
def noise(shape, wy, wx, lo, hi, slope=1.0):
    """periodic noise; wy, wx: metres per pixel; wavelengths lo..hi (m); amplitude ~ wavelength^(slope) per octave (0: equal)"""
    fy, fx = freq(shape)
    f = np.sqrt((fy / wy) ** 2 + (fx / wx) ** 2) + 1e-9
    amp = f ** (-1.0 - slope) * np.exp(-(f * lo) ** 4 * 0.7) * (1 - np.exp(-(f * hi) ** 4))
    amp[0, 0] = 0
    a = np.fft.irfft2(np.fft.rfft2(rng.standard_normal(shape)) * amp, shape)
    return (a / a.std()).astype(np.float32)
def save(name, chans, q=90):
    s = np.concatenate([np.clip(c * 255 + 0.5, 0, 255).astype(np.uint8) for c in chans], 0)
    Image.fromarray(s, 'L').save(OUT + name, quality=q, optimize=True)
    log(name, s.shape)

# ------------------------------------------------------------- cracks ---
def walk(x, s, ang, length, jag=1.0, step=0.011, home=0.1):
    n = max(8, int(length / step))
    a, base, pts, k = ang, ang, np.empty((n, 2), np.float32), 0.0
    dev = 0.0
    for i in range(n):
        dev = dev * (1 - home * 0.25) + rng.normal(0, 0.27) * jag
        k = k * 0.55 + rng.normal(0, 0.42) * jag
        t = base + dev * 0.55 + k * 0.8
        x += np.cos(t) * step; s += np.sin(t) * step
        pts[i] = (x, s)
    return pts
def smooth1(n, w):
    k = np.interp(np.linspace(0, max(2, n / w), n), np.arange(int(max(2, n / w)) + 2), rng.standard_normal(int(max(2, n / w)) + 2))
    return k
def crack(out, x, s, ang, length, width, force=1.0, jag=1.0, twigs=3, depth=0, holes=0.35):
    pts = walk(x, s, ang, length, jag)
    n = len(pts)
    w = width * np.clip(0.75 + 0.5 * smooth1(n, 9) + 0.35 * smooth1(n, 60) - holes * 0.4, 0, 2.2)
    w *= np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / (0.18 * n + 4), 0, 1) ** 0.6
    out.append((pts, w.astype(np.float32), np.full(n, force, np.float32)))
    if depth < 2:
        for _ in range(rng.poisson(twigs)):
            i = rng.integers(n // 8, n)
            crack(out, pts[i, 0], pts[i, 1], ang + rng.choice([-1, 1]) * rng.uniform(0.35, 1.25), length * rng.uniform(0.04, 0.2), width * 0.65, force * 0.9, jag * 1.1, twigs * 0.35, depth + 1, holes)
def net(out, x, s, rx, rs, cell, width, force):
    """crazed asphalt: the edges of cells"""
    m = int(rx * rs * 3.1 / cell ** 2) + 4
    r, a = np.sqrt(rng.random(m)), rng.random(m) * 6.283
    P0 = np.stack([x + rx * r * np.cos(a), s + rs * r * np.sin(a)], 1)
    for i in range(m):
        d = np.hypot(*(P0 - P0[i]).T)
        for j in np.argsort(d)[1:4]:
            if j < i and d[j] < cell * 1.9: continue
            v = P0[j] - P0[i]
            L = min(d[j], cell * 1.7)
            crack(out, P0[i, 0], P0[i, 1], np.arctan2(v[1], v[0]), L, width * rng.uniform(0.6, 1.1), force * rng.uniform(0.6, 1), 0.7, 0, 2, 0.1)
def raster(out, shape, wy, wx, wrapx):
    """coverage of the cracks; shape rows (s) x columns (x), metres per pixel"""
    H, W = shape
    a = np.zeros(H * W, np.float32)
    px = np.sqrt(wx * wy)
    for pts, w, f in out:
        # (points close enough for the finest pixel)
        ix, iy = np.floor(pts[:, 0] / wx - 0.5).astype(int), np.floor(pts[:, 1] / wy - 0.5).astype(int)
        for dy in range(-1, 3):
            for dx in range(-1, 3):
                X, Y = ix + dx, iy + dy
                ex, ey = np.maximum(np.abs((X + 0.5) * wx - pts[:, 0]) - 0.0055, 0), np.maximum(np.abs((Y + 0.5) * wy - pts[:, 1]) - 0.0055, 0)
                d = np.sqrt(ex ** 2 + ey ** 2)
                c = np.clip(0.5 + (w / 2 - d) / px, 0, 1) * np.minimum(1, w / px) ** 0.5 * f
                ok = c > 0.02
                if wrapx: X = X % W
                else: ok &= (X >= 0) & (X < W)
                np.maximum.at(a, ((Y % H) * W + X)[ok], c[ok])
    return a.reshape(shape)
def sealed(sh, wy, wx):
    """cracks filled with bitumen: smooth black ribbons, a hand wide, along the
    joint, along the wheel paths and across a lane"""
    global rng
    keep, rng = rng, np.random.default_rng(11)
    H, W = sh
    px = 0.005 # (square pixels, then averaged)
    im = Image.new('L', (round(W * wx / px), round(H * wy / px)), 0)
    g, L, half = ImageDraw.Draw(im), H * wy, W * wx / 2
    lines = [(0.04, 3, 11, 0), (1.95, 17, 10, 0), (-2.5, 27, 13, 0), (0.95, 45, 6, 0)]
    lines += [(-3.1, 6.5, 3.3, 1), (0.1, 21, 3.1, 1), (-3.1, 36.5, 6.3, 1)]
    for x, s, l, across in lines:
        pts = walk(x + half, s, (0.0 if l > 0 else np.pi) if across else np.pi / 2, abs(l), 0.5, 0.011, 0.16)
        n = len(pts)
        w = 0.021 * np.clip(1 + 0.25 * smooth1(n, 40) + 0.08 * smooth1(n, 8), 0.5, 1.6) * np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / 12, 0.5, 1)
        for (a, b), q in zip(pts, w):
            for k in (-L, 0, L):
                y = b + k
                if -0.1 < y < L + 0.1: g.ellipse([(a - q) / px, (y - q) / px, (a + q) / px, (y + q) / px], fill=255)
    rng = keep
    return np.asarray(im.resize((W, H), Image.BOX), np.float32) / 255
def halve(a, fy, fx):
    H, W = a.shape
    return a.reshape(H // fy, fy, W // fx, fx).mean((1, 3))

# ------------------------------------------- the asphalt, without its cracks
def grain():
    L = lin(P + 'asphalt_02_col.jpg')
    N = L.shape[0]
    L /= blur(L, 60)
    dark = blur(L, 12, 2.2)
    m = (blur((dark < 0.80).astype(np.float32), 5) > 0.12).astype(np.float32)
    m = np.clip(blur(m, 9) * 3, 0, 1)
    log('cracks cover', m.mean())
    out, left = L.copy(), m.copy()
    for dy, dx in [(311, 402), (733, -391), (129, 620), (901, 255), (-407, -777), (613, 907), (77, -511), (1111, 333)]:
        s, sm = np.roll(L, (dy, dx), (0, 1)), np.roll(m, (dy, dx), (0, 1))
        k = left * np.clip(1 - sm * 4, 0, 1)
        out = out * np.sqrt(1 - k) + s * np.sqrt(k) - (np.sqrt(1 - k) + np.sqrt(k) - 1) # (the contrast of a mix of two noises stays)
        left *= 1 - np.clip(1 - sm * 4, 0, 1)
    log('left', left.mean())
    # the same tone everywhere over more than half a metre: no pattern that comes back
    out /= blur(out, 34)
    out = np.clip(out, 0.02, 3)
    return out / out.mean()
def main_a():
    g = grain()
    std = [round(float(halve(g, 2 ** k, 2 ** k).std()), 3) for k in range(9)]
    log('grain contrast by size', std)
    v = lin(P + 'gravel_floor_02_col.jpg')
    v /= blur(v, 60)
    v /= v.mean()
    N = 1024
    w = 12.5 / N
    big = 2
    cr = []
    for _ in range(7): crack(cr, rng.random() * 12.5, rng.random() * 12.5, rng.random() * 6.283, rng.uniform(2.0, 6.5), rng.uniform(0.006, 0.010), rng.uniform(0.55, 1.0), 1.0, 5)
    for _ in range(3): net(cr, rng.random() * 12.5, rng.random() * 12.5, rng.uniform(0.4, 0.9), rng.uniform(0.5, 1.4), 0.2, 0.006, rng.uniform(0.6, 0.9))
    c = halve(raster(cr, (N * big, N * big), w / big, w / big, True), big, big)
    log('cracks', c.mean(), c.max())
    # tone: soft patches of every size, and the borders of older coats
    a = noise((N, N), w, w, 0.10, 9, 0.35)
    e = noise((N, N), w, w, 0.25, 8, 0.8)
    a = 0.115 * a + 0.05 * np.tanh(e * 3)
    a = np.clip(0.5 + a, 0, 1)
    log('tone', a.std())
    save('grain.jpg', [np.clip(g[:, :] / 3, 0, 1)], 90)
    save('ground.jpg', [np.clip(v / 3, 0, 1), np.clip(c * 1.6, 0, 1), a], 90)

# ---------------------------------------------- the wear along the road ---
W2, L2, NX, NS = 6.5, 52.0, 1024, 2048
def main_b():
    wx, ws = W2 / NX, L2 / NS
    x = ((np.arange(NX) + 0.5) * wx - W2 / 2)[None, :]
    s = ((np.arange(NS) + 0.5) * ws)[:, None]
    sh = (NS, NX)
    cr, H = [], W2 / 2
    A = lambda v: v + H
    up = np.pi / 2
    # the joint of the two lanes, open here and there
    p = 0.0
    while p < L2:
        l = rng.uniform(3, 9)
        crack(cr, A(0.03 + rng.normal(0, 0.02)), p, up, l, rng.uniform(0.005, 0.010), rng.uniform(0.55, 1), 0.55, 2.5)
        p += l + rng.exponential(2.2)
    # along the wheel paths
    for _ in range(9):
        c = rng.choice([-2.55, -2.15, -0.95, 0.75, 1.0, 2.2, 2.6])
        crack(cr, A(c + rng.normal(0, 0.1)), rng.random() * L2, up + rng.normal(0, 0.03), rng.uniform(1.5, 7), rng.uniform(0.004, 0.009), rng.uniform(0.3, 1), 0.8, 5)
    # across
    for _ in range(6):
        d = rng.choice([-1, 1])
        crack(cr, A(-d * rng.uniform(2.2, 3.2)), rng.random() * L2, 0 if d > 0 else np.pi, rng.uniform(1.6, 6.2), rng.uniform(0.004, 0.009), rng.uniform(0.3, 1), 0.85, 4)
    # near the edges
    for _ in range(8):
        d = rng.choice([-1, 1])
        crack(cr, A(d * rng.uniform(2.75, 3.05)), rng.random() * L2, up + rng.normal(0, 0.03), rng.uniform(1.5, 5), rng.uniform(0.005, 0.010), rng.uniform(0.4, 1), 0.9, 5)
    for _ in range(6):
        d = rng.choice([-1, 1])
        net(cr, A(d * rng.uniform(2.1, 2.9)), rng.random() * L2, rng.uniform(0.18, 0.4), rng.uniform(0.6, 1.9), 0.17, 0.006, rng.uniform(0.35, 0.95))
    fy, fx = 4, 2
    cr = [(p, w * 1.7, f) for p, w, f in cr]
    c = halve(raster(cr, (NS * fy, NX * fx), ws / fy, wx / fx, False), fy, fx)
    log('wear cracks', c.mean(), c.max())
    # --- tone (log)
    slow = lambda w, a: np.interp(s[:, 0], np.linspace(0, L2, int(L2 / w) + 1), (lambda v: np.r_[v, v[:1]])(rng.standard_normal(int(L2 / w)))).astype(np.float32)[:, None] * a
    t = np.zeros(sh, np.float32)
    drift = blur(np.repeat(slow(5, 1.0), 4, 1), 40, 0)[:, :1] * 0.05
    for q in (-2.32, -0.88, 0.88, 2.32):
        k = blur(np.repeat(slow(4, 1.0), 4, 1), 50, 0)[:, :1]
        t -= (0.175 + 0.03 * k) * np.exp(-((x - q - drift) / 0.27) ** 2)
    oil = noise(sh, ws, wx, 0.12, 5, 0.4)
    for q in (-1.6, 1.6):
        t -= (0.045 + 0.05 * np.clip(oil, 0, 2)) * np.exp(-((x - q - drift) / 0.17) ** 2)
    t += 0.06 * np.exp(-(x / 0.33) ** 2)
    ax = np.abs(x)
    q = np.clip((ax - 2.6) / 0.6, 0, 1)
    t += 0.10 * q * q * (3 - 2 * q)
    # streaks drawn by the tyres: long ones, seen from the saddle anything short
    # is a smear across the road
    st = rng.standard_normal(sh).astype(np.float32)
    for (sg, l, a) in ((0.010, 1.6, 0.024), (0.025, 4.0, 0.034), (0.06, 9.0, 0.042), (0.15, 13.0, 0.036)):
        b = blur(st, l / ws, sg / wx)
        t += a * b / b.std()
        st = np.roll(st, 377)
    t += 0.026 * noise(sh, ws, wx, 0.05, 2.5, 0.05)
    t += 0.026 * noise(sh, ws, wx, 0.4, 9, 0.4)
    # stains and drips
    wob = noise(sh, ws, wx, 0.05, 0.5, 0.4)
    X, S = np.broadcast_to(x, sh), np.broadcast_to(s, sh)
    for _ in range(46):
        cx = rng.choice([-1.6, 1.6, 0, 0]) + rng.normal(0, 0.5) if rng.random() < 0.6 else rng.uniform(-3, 3)
        cs, r, a = rng.random() * L2, 0.03 + 0.17 * rng.random() ** 2.5, rng.uniform(0.08, 0.3)
        ds = np.abs(S - cs); ds = np.minimum(ds, L2 - ds)
        i0, i1 = max(0, int((cx - 0.6 + H) / wx)), min(NX, int((cx + 0.6 + H) / wx))
        if i1 <= i0: continue
        d = np.hypot(X[:, i0:i1] - cx, ds[:, i0:i1] / rng.uniform(1, 1.9)) + wob[:, i0:i1] * r * 0.3
        t[:, i0:i1] -= a * np.clip((r - d) / (0.35 * r) + 0.5, 0, 1)
    dr = np.zeros(sh, np.float32)
    n = 1500
    dx = np.clip(((rng.choice([-1.6, 1.6], n) + rng.normal(0, 0.28, n) + H) / wx).astype(int), 0, NX - 1)
    dr[rng.integers(0, NS, n), dx] = rng.random(n) ** 2
    dr = blur(dr, 0.55, 2.0)
    t -= 0.35 * np.clip(dr / 0.12, 0, 1)
    # tyre marks
    for _ in range(3):
        cs, l, c0, k = rng.random() * L2, rng.uniform(4, 9), rng.choice([-1.5, 1.5]) + rng.normal(0, 0.2), rng.normal(0, 0.05)
        u = (S - cs) % L2
        on = np.clip(u / 1.0, 0, 1) * np.clip((l - u) / 0.6, 0, 1)
        for w in (-0.74, 0.74):
            t -= 0.13 * on * np.clip((0.09 - np.abs(X - c0 - w - k * u)) / 0.03 + 0.5, 0, 1)
    log('tone', t.mean(), t.std())
    tar = sealed(sh, ws, wx)
    log('sealed cracks cover', tar.mean())
    t = t * (1 - tar) + (t.mean() - 0.55) * tar
    c *= 1 - tar
    tone = np.clip(0.5 * np.exp(t - t.mean()), 0, 1)
    # --- paint that is left (1: new)
    p = 0.70 + 0.17 * noise(sh, ws, wx, 0.012, 0.35, 0.0) + 0.13 * noise(sh, ws, wx, 0.3, 6, 0.3)
    b = blur(rng.standard_normal(sh).astype(np.float32), 0.6 / ws, 0.008 / wx)
    p += 0.09 * b / b.std()
    save('wear.jpg', [np.clip(c * 1.5, 0, 1), tone, np.clip(p, 0, 1)], 90)
os.makedirs(OUT, exist_ok=True)
main_a()
main_b()
log('done')
