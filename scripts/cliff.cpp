// cliff <out.raw> <points a side> [seed]
// A wall of rock seen from the front, 320 m by 320 m, that repeats without a seam:
// ribs and gullies, beds of hard and soft rock one above the other, blocks, cracks.
// Four floats a point: how it faces along and up (-1 to 1), how much light gets there
// (0 to 1), its tone. The first row is the bottom.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>
using namespace std;
typedef float F;
static const F S = 320, PI = 3.14159265f;
static F clamp01(F x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
static F mix(F a, F b, F t) { return a + (b - a) * t; }
static F smooth(F a, F b, F x) { F t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
struct Rnd { uint32_t a; F operator()() { a += 0x6D2B79F5u; uint32_t t = (a ^ (a >> 15)) * (1u | a); t = (t + (t ^ (t >> 7)) * (61u | t)) ^ t; return (F)((t ^ (t >> 14)) / 4294967296.0); } };
static uint32_t SEED = 5;
static uint32_t mixh(int i, int j, int k) { uint32_t h = SEED * 2654435761u ^ (uint32_t)i * 374761393u ^ (uint32_t)j * 668265263u ^ (uint32_t)k * 2246822519u; h = (h ^ (h >> 13)) * 1274126177u; h = (h ^ (h >> 16)) * 2654435761u; return h ^ (h >> 15); }
static F rnd(int i, int j, int k) { return (mixh(i, j, k) & 0xffffff) / 16777215.f; }
static int wrap(int i, int n) { i %= n; return i < 0 ? i + n : i; }

// Gradient noise, -1 to 1, that repeats every px, py.
static F noise(F x, F y, int px, int py, int k) {
  int i = (int)floorf(x), j = (int)floorf(y);
  F u = x - i, v = y - j, s = u * u * u * (u * (u * 6 - 15) + 10), t = v * v * v * (v * (v * 6 - 15) + 10), g[4];
  for (int q = 0; q < 4; q++) {
    int a = i + (q & 1), b = j + (q >> 1);
    F w = 2 * PI * rnd(wrap(a, px), wrap(b, py), k);
    g[q] = cosf(w) * (x - a) + sinf(w) * (y - b);
  }
  return 1.5f * mix(mix(g[0], g[1], s), mix(g[2], g[3], s), t);
}
// (cells: how many in the 320 m, across and up)
static F fbm(F x, F y, int cx, int cy, int n, int k) {
  F s = 0, a = 1, w = 0;
  for (int i = 0; i < n; i++) { s += a * noise(x / S * cx, y / S * cy, cx, cy, k + i); w += a; a *= 0.5f; cx *= 2; cy *= 2; }
  return s / w * 1.4f;
}

// Blocks: each has its own plane. Gives how far out it is; edge: 0 in the crack between two.
static F blocks(F x, F y, int cx, int cy, int k, F tilt, F &edge) {
  F X = x / S * cx, Y = y / S * cy;
  int i = (int)floorf(X), j = (int)floorf(Y);
  F d1 = 9, d2 = 9, out = 0;
  for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
    int ci = wrap(i + a, cx), cj = wrap(j + b, cy);
    F px = i + a + 0.1f + 0.8f * rnd(ci, cj, k), py = j + b + 0.1f + 0.8f * rnd(ci, cj, k + 1), dx = X - px, dy = Y - py;
    // (more square than round)
    F d = 0.5f * hypotf(dx, dy) + 0.5f * max(fabsf(dx), fabsf(dy));
    if (d < d1) {
      d2 = d1;
      d1 = d;
      out = (rnd(ci, cj, k + 2) - 0.5f) + tilt * ((rnd(ci, cj, k + 3) - 0.5f) * 2.2f * dx - (0.15f + rnd(ci, cj, k + 4) * 0.8f) * dy);
    } else if (d < d2) d2 = d;
  }
  edge = d2 - d1;
  return out;
}

int main(int n, char **a) {
  int N = atoi(a[2]);
  if (n > 3) SEED = atoi(a[3]);
  // the beds, from the bottom to the top: their thickness, how far out they are, their tone
  Rnd r{SEED * 77u + 5};
  vector<F> top, out, tone;
  F y = 0;
  while (y < S - 4) {
    bool soft = r() < 0.38f;
    F t = soft ? 1.6f + 4.5f * r() : 5 + 21 * r() * r();
    if (y + t > S - 3) t = S - y;
    top.push_back(y += t);
    out.push_back(soft ? -2.6f - 2.2f * r() : 0.4f + 2.4f * r());
    tone.push_back(soft ? 0.72f + 0.2f * r() : 0.9f + 0.2f * r());
  }
  int B = top.size();
  auto bed = [&](F v, F &h, F &t) {
    v = v - S * floorf(v / S);
    int i = lower_bound(top.begin(), top.end(), v) - top.begin();
    if (i >= B) i = B - 1;
    int up = (i + 1) % B, dn = (i + B - 1) % B;
    F lo = i ? top[i - 1] : 0, hi = top[i], w = min(0.9f, (hi - lo) * 0.25f);
    // (its lower edge is sharp, the top a little worn)
    F k1 = smooth(-0.25f * w, 0.25f * w, v - lo), k2 = smooth(0, 1.4f * w, hi - v);
    h = out[i] * k1 + out[dn] * (1 - k1);
    h = h * k2 + mix(h, out[up], 0.5f) * (1 - k2);
    t = tone[i];
  };
  vector<F> D(N * N), T(N * N);
  #pragma omp parallel for
  for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) {
    F x = (i + 0.5f) * S / N, v = (j + 0.5f) * S / N;
    F wx = 11 * fbm(x, v, 4, 3, 3, 10), wy = 9 * fbm(x, v, 3, 3, 3, 20), sx = x + wx + 1.2f * fbm(x, v, 26, 26, 2, 90), sy = v + wy + 1.2f * fbm(x, v, 24, 24, 2, 95);
    // ribs, the gullies between them sharp
    F h = 34 * fabsf(fbm(sx, sy, 3, 1, 2, 30)) + 17 * fabsf(fbm(sx, sy, 7, 2, 2, 35)) + 6 * fabsf(fbm(sx, sy, 17, 6, 2, 40));
    // the beds (they bend, and are not as clear everywhere)
    F bh, bt, by = v + 13 * noise(x / S * 2, v / S * 1, 2, 1, 50) + 4 * noise(x / S * 7, v / S * 4, 7, 4, 51) + 0.9f * fbm(x, v, 40, 30, 2, 52);
    bed(by, bh, bt);
    F clear = 0.12f + 0.88f * smooth(-0.15f, 0.45f, fbm(x, v, 4, 3, 2, 55));
    h += bh * clear;
    // the blocks, large to small, taller than they are wide
    F e, c = 0;
    h += 8.5f * blocks(sx, sy, 13, 7, 60, 1, e); c += 0.5f * expf(-e * e / 0.004f);
    h += 3.6f * blocks(sx + 3, sy, 37, 21, 65, 1, e); c += 0.25f * expf(-e * e / 0.005f);
    h += 1.35f * blocks(sx, sy + 5, 100, 61, 70, 1, e); c += 0.08f * expf(-e * e / 0.009f);
    // (some of the cracks go deep)
    F deep = fabsf(fbm(sx, sy, 11, 2, 3, 80));
    c += 3.6f * expf(-deep * deep / 0.0016f) * smooth(-0.1f, 0.35f, fbm(x, v, 6, 4, 2, 83));
    h -= c;
    h += 0.35f * fbm(x, v, 150, 130, 2, 85);
    D[j * N + i] = h;
    T[j * N + i] = mix(1, bt, clear) * (1 + 0.16f * fbm(sx, sy, 6, 9, 4, 86)) * (1 - 0.1f * min(1.f, c));
  }
  vector<F> img((size_t)N * N * 4);
  const F m = S / N;
  #pragma omp parallel for
  for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) {
    int o = j * N + i;
    F h = D[o];
    auto at = [&](F di, F dj) { return D[wrap((int)lrintf(j + dj), N) * N + wrap((int)lrintf(i + di), N)]; };
    F gx = (at(1, 0) - at(-1, 0)) / (2 * m), gy = (at(0, 1) - at(0, -1)) / (2 * m), l = sqrtf(1 + gx * gx + gy * gy);
    // what stands around it, in 16 directions: how much of the sky ahead and above is seen
    F sky = 0, all = 0, sun = 0, suns = 0;
    for (int q = 0; q < 16; q++) {
      F w = 2 * PI * q / 16, cx = cosf(w), cy = sinf(w), t = 0;
      for (F d = 1; d * m < 60; d = d * 1.28f + 0.6f) t = max(t, (at(cx * d, cy * d) - h) / (d * m));
      F s = 1 - t / sqrtf(1 + t * t), k = 1 + 0.75f * cy;
      sky += k * s;
      all += k;
      // the sun, 35 degrees high, from the front or from the sides
      if (cy > 0.35f) { sun += clamp01((1.35f - t) / 0.5f); suns += 1; }
    }
    sky /= all;
    sun /= suns;
    img[o * 4] = -gx / l;
    img[o * 4 + 1] = -gy / l;
    img[o * 4 + 2] = clamp01(powf(sky, 1.25f) * (0.45f + 0.55f * sun) * 1.18f);
    img[o * 4 + 3] = T[o];
  }
  FILE *f = fopen(a[1], "wb");
  fwrite(img.data(), 4, img.size(), f);
  fclose(f);
  printf("%d beds, relief %.1f to %.1f m\n", B, *min_element(D.begin(), D.end()), *max_element(D.begin(), D.end()));
}
