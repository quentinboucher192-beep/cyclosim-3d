"""Smooth noise for shapes and masks."""
import numpy as np
rnd = np.random.default_rng(7); LAT = rnd.random((8, 256, 256))
def noise(x, y, o=0):
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - xi, y - yi; fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10); L = LAT[o % 8]
    g = lambda a, b: L[(yi + b) & 255, (xi + a) & 255]
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy
def fbm(x, y, size, octaves=5, gain=0.5, o=0):
    a, s, t, c, d = 1.0, 0.0, 0.0, 0.8, 0.6; x, y = x / size + 13.7 * o, y / size + 5.1 * o
    for i in range(octaves): s = s + a * (noise(x, y, o + i) * 2 - 1); t += a; a *= gain; x, y = (c * x - d * y) * 2.03 + 3.1, (d * x + c * y) * 2.03 + 1.7
    return s / t
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
