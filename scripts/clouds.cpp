// clouds <out.raw> <columns> <rows> <samples a side> <threads> [seed]
// A sky of fair weather cumulus, drawn once: for each direction above the horizon,
// how much light the cloud sends back (0: its grey base, 1: full sun) and how much of
// the sky it hides (the haze of the distance taken off). Two floats a point.
// Across: the direction (0 east, a quarter: south); up: the sine of the height.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>
using namespace std;
typedef float F;
static const F PI = 3.14159265f;
struct V { F x, y, z; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator*(V a, F k) { return {a.x * k, a.y * k, a.z * k}; }
static inline F dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline F clamp01(F x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
static inline F smooth(F a, F b, F x) { F t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
static inline F mix(F a, F b, F t) { return a + (b - a) * t; }

struct Rnd { uint32_t a; F operator()() { a += 0x6D2B79F5u; uint32_t t = (a ^ (a >> 15)) * (1u | a); t = (t + (t ^ (t >> 7)) * (61u | t)) ^ t; return (F)((t ^ (t >> 14)) / 4294967296.0); } };

// ------------------------------------------------------------- the noises ---
// Bumps like those of a cauliflower: 1 at the heart of each cell, 0 between them. They repeat.
static const int VN = 128, CELLS = 8;
static vector<F> BUMP;
static void makeBumps(uint32_t seed) {
  Rnd r{seed};
  vector<V> p(CELLS * CELLS * CELLS);
  for (auto &q : p) q = {r(), r(), r()};
  BUMP.resize(VN * VN * VN);
  for (int k = 0; k < VN; k++) for (int j = 0; j < VN; j++) for (int i = 0; i < VN; i++) {
    F x = (F)i * CELLS / VN, y = (F)j * CELLS / VN, z = (F)k * CELLS / VN, best = 9;
    int cx = (int)x, cy = (int)y, cz = (int)z;
    for (int c = -1; c <= 1; c++) for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
      const V &q = p[((cz + c + CELLS) % CELLS) * CELLS * CELLS + ((cy + b + CELLS) % CELLS) * CELLS + (cx + a + CELLS) % CELLS];
      F dx = cx + a + q.x - x, dy = cy + b + q.y - y, dz = cz + c + q.z - z;
      best = min(best, dx * dx + dy * dy + dz * dz);
    }
    BUMP[(k * VN + j) * VN + i] = sqrtf(max(0.f, 1 - best)); // (the top of a ball)
  }
}
static inline F bump(F x, F y, F z) {
  x *= (F)VN / CELLS; y *= (F)VN / CELLS; z *= (F)VN / CELLS;
  int i = (int)floorf(x), j = (int)floorf(y), k = (int)floorf(z);
  F u = x - i, v = y - j, w = z - k;
  const int M = VN - 1;
  int i0 = i & M, i1 = (i + 1) & M, j0 = (j & M) * VN, j1 = ((j + 1) & M) * VN, k0 = (k & M) * VN * VN, k1 = ((k + 1) & M) * VN * VN;
  const F *B = BUMP.data();
  F a = mix(mix(B[k0 + j0 + i0], B[k0 + j0 + i1], u), mix(B[k0 + j1 + i0], B[k0 + j1 + i1], u), v);
  F b = mix(mix(B[k1 + j0 + i0], B[k1 + j0 + i1], u), mix(B[k1 + j1 + i0], B[k1 + j1 + i1], u), v);
  return mix(a, b, w);
}
static F hash2(int x, int y) { uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; return ((h ^ (h >> 16)) & 0xffffff) / 16777215.f; }
static F noise2(F x, F y) {
  int i = (int)floorf(x), j = (int)floorf(y);
  F u = x - i, v = y - j;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return mix(mix(hash2(i, j), hash2(i + 1, j), u), mix(hash2(i, j + 1), hash2(i + 1, j + 1), u), v);
}
static F fbm2(F x, F y, int n) { F s = 0, a = 0.5; for (int i = 0; i < n; i++) { s += a * noise2(x, y); F X = 1.6f * x - 1.2f * y + 7.3f; y = 1.2f * x + 1.6f * y + 7.3f; x = X; a *= 0.5; } return s; }

// ------------------------------------------------------------- the clouds ---
static const F BASE = 1.5f, TOP = 3.3f, REACH = 74, CELL = 0.125f, FLOOR = BASE - 0.1f; // km
static const int GN = (int)(2 * REACH / CELL), GY = 16; // (cells of 125 m, 16 of them one above the other)
struct Puff { F x, y, z, r; };
static vector<Puff> PUFFS;
static vector<int> START, LIST;
static vector<F> ROOF; // the highest point of each column of cells
static const V SUN = {-0.69468f, 0.57358f, 0.43408f};

static void cloud(F cx, F cz, F R, F high, Rnd &r, F least) {
  // (a heap of towers on one flat base, the tallest near the middle, leaning with the wind)
  int n = min(22, 4 + (int)(R / 0.055f));
  F way = r() * PI, cw = cosf(way), sw = sinf(way), lean = 0.1f + 0.18f * r(), ox = 0.35f * (r() - 0.5f), oz = 0.35f * (r() - 0.5f);
  vector<Puff> own;
  for (int t = 0; t < n; t++) {
    F a = 2.39996f * t + 6.28f * r() * 0.35f, d = R * 0.86f * sqrtf((t + 0.5f * r()) / n), ex = cosf(a) * d * 1.45f, ez = sinf(a) * d * 0.85f;
    F x = cx + ex * cw - ez * sw, z = cz + ex * sw + ez * cw, k = hypotf(cosf(a) * d / R - ox, sinf(a) * d / R - oz);
    F h = high * max(0.12f, 1 - 0.95f * k * k) * (0.5f + 0.65f * r()), q = min(R * (0.2f + 0.17f * r()) * (1 - 0.35f * min(1.f, k)), 0.34f);
    q = max(0.035f, q);
    h = min(h, q * 3.6f); // (no chimney)
    F y = BASE + 0.12f * q;
    for (int s = 0; s < 24; s++) {
      own.push_back({x, y, z, q});
      if (y + q * 0.9f > BASE + h) break;
      y += q * (0.42f + 0.3f * r());
      x += q * (lean + 0.5f * (r() - 0.5f)); // (the wind is stronger higher up)
      z += q * (lean * 0.7f + 0.5f * (r() - 0.5f));
      q *= 0.87f + 0.15f * r();
    }
  }
  // (smaller heads all over them, and smaller ones again on those)
  size_t from = 0;
  for (int g = 0; g < 2; g++) {
    size_t m = own.size();
    for (size_t i = from; i < m; i++) {
      Puff p = own[i];
      int c = g ? 5 : 6 + (int)(6 * p.r / 0.3f);
      for (int s = 0; s < c; s++) {
        F e = -0.2f + 1.2f * r(), a = 6.2832f * r(), l = sqrtf(max(0.f, 1 - min(1.f, e * e)));
        F q = p.r * (0.3f + 0.24f * r());
        if (q < least) continue;
        own.push_back({p.x + cosf(a) * l * p.r * 0.86f, p.y + min(1.f, e) * p.r * 0.86f, p.z + sinf(a) * l * p.r * 0.86f, q});
      }
    }
    from = m;
  }
  PUFFS.insert(PUFFS.end(), own.begin(), own.end());
}

static void makeClouds(uint32_t seed) {
  Rnd r{seed};
  // (where the air rises: more of them in some places, long streets of blue between)
  const F S = 1.45f;
  int n = (int)(REACH / S);
  for (int j = -n; j <= n; j++) for (int i = -n; i <= n; i++) {
    F x = (i + 0.15f + 0.7f * r()) * S, z = (j + 0.15f + 0.7f * r()) * S, a = r(), b = r(), d = hypotf(x, z);
    F want = fbm2(x * 0.115f + 31, z * 0.115f + 9, 3); // about 0.44
    F p = clamp01((want - 0.33f) * 3.6f);
    if (d > REACH - 2 || a > p) continue;
    // (near the rider they are smaller: a large one would be all the sky)
    F R = (0.16f + 0.95f * powf(b, 1.9f)) * (0.5f + 0.75f * p) * (0.6f + 0.4f * smooth(3, 13, d)), high = R * (0.4f + 0.9f * smooth(0.2f, 0.75f, R)) * (0.65f + 0.7f * r()) + 0.03f;
    if (d < 1.6f || hypotf(x + 1.82f, z - 1.14f) < 1.1f + R) continue; // (nothing right above the rider, nor on the sun)
    cloud(x, z, R, min(high, 1.35f), r, max(0.022f, d * 0.0032f));
  }
  // each cell knows the balls that reach it
  vector<int> count((size_t)GN * GN * GY + 1, 0);
  const F M = 0.09f; // (what the bumps add)
  auto each = [&](const Puff &p, auto f) {
    F R = p.r + M;
    int i0 = max(0, (int)((p.x - R + REACH) / CELL)), i1 = min(GN - 1, (int)((p.x + R + REACH) / CELL)), j0 = max(0, (int)((p.z - R + REACH) / CELL)), j1 = min(GN - 1, (int)((p.z + R + REACH) / CELL));
    int k0 = max(0, (int)((p.y - R - FLOOR) / CELL)), k1 = min(GY - 1, (int)((p.y + R - FLOOR) / CELL));
    for (int j = j0; j <= j1; j++) for (int i = i0; i <= i1; i++) for (int k = k0; k <= k1; k++) {
      // (does it reach this cell at all?)
      F dx = max(0.f, fabsf(p.x - ((i + 0.5f) * CELL - REACH)) - CELL / 2), dz = max(0.f, fabsf(p.z - ((j + 0.5f) * CELL - REACH)) - CELL / 2), dy = max(0.f, fabsf(p.y - ((k + 0.5f) * CELL + FLOOR)) - CELL / 2);
      if (dx * dx + dy * dy + dz * dz < R * R) f(((size_t)j * GN + i) * GY + k, j * GN + i);
    }
  };
  for (auto &p : PUFFS) each(p, [&](size_t c, int) { count[c + 1]++; });
  for (size_t c = 0; c < (size_t)GN * GN * GY; c++) count[c + 1] += count[c];
  START = count;
  LIST.resize(START[(size_t)GN * GN * GY]);
  ROOF.assign(GN * GN, 0);
  vector<int> at(START.begin(), START.end() - 1);
  // (the largest first: deep inside, the first one tells)
  vector<int> by(PUFFS.size());
  for (size_t i = 0; i < by.size(); i++) by[i] = i;
  sort(by.begin(), by.end(), [&](int a, int b) { return PUFFS[a].r > PUFFS[b].r; });
  for (int i : by) each(PUFFS[i], [&](size_t c, int col) { LIST[at[c]++] = i; ROOF[col] = max(ROOF[col], PUFFS[i].y + PUFFS[i].r + M); });
}

// How far inside a cloud a point is (km), below 0 outside; then how thick it is there.
// size: of what the eye can tell apart from there: no bump smaller than that.
static F thick(V p, F size) {
  int i = (int)((p.x + REACH) / CELL), j = (int)((p.z + REACH) / CELL);
  if (i < 0 || j < 0 || i >= GN || j >= GN) return 0;
  int h = (int)((p.y - FLOOR) / CELL);
  if (p.y < BASE - 0.05f || h >= GY || p.y > ROOF[j * GN + i]) return 0;
  size_t c = ((size_t)j * GN + i) * GY + h;
  if (START[c] == START[c + 1]) return 0;
  F f = -1, big = 0.1f;
  for (int k = START[c]; k < START[c + 1]; k++) {
    const Puff &q = PUFFS[LIST[k]];
    F dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, d2 = dx * dx + dy * dy + dz * dz, R = q.r + 0.09f;
    if (d2 > R * R) continue;
    F d = q.r - sqrtf(d2);
    if (d > f) { f = d; big = q.r; if (f > 0.14f) break; }
  }
  if (f < -0.09f) return 0;
  if (f < 0.13f) {
    // the bumps, each size half of the one before
    F a = 1, s = 0;
    s += 0.07f * (bump(p.x / 0.26f, p.y / 0.26f, p.z / 0.26f) - 0.62f);
    F k = clamp01(2 - size / 0.05f);
    if (k > 0) s += k * 0.05f * (bump(p.x / 0.121f + 3.1f, p.y / 0.121f + 1.7f, p.z / 0.121f) - 0.62f);
    k = clamp01(2 - size / 0.024f);
    if (k > 0) s += k * 0.041f * (bump(p.z / 0.057f + 5.3f, p.x / 0.057f, p.y / 0.057f + 2.9f) - 0.62f);
    k = clamp01(2 - size / 0.012f);
    if (k > 0) s += k * 0.027f * (bump(p.y / 0.027f, p.z / 0.027f + 1.3f, p.x / 0.027f) - 0.62f);
    f += a * s;
  }
  // a flat base, all at the same height, a little ragged
  F up = p.y - BASE, rag = 1;
  if (up < 0.2f) {
    F b = 0.6f * bump(p.x / 0.31f, up / 0.31f + 4.4f, p.z / 0.31f) + 0.4f * bump(p.x / 0.13f + 2.2f, up / 0.13f, p.z / 0.13f);
    rag = smooth(-0.02f, 0.10f, up + 0.11f * (b - 0.55f));
  }
  // (sharp heads, torn edges here and there, mostly low down)
  F soft = 0.02f + 0.07f * smooth(0.45f, 0.75f, noise2(p.x * 1.9f + 40, p.z * 1.9f + 7)) * (1 - 0.7f * smooth(0.1f, 0.5f, up));
  F edge = smooth(-0.3f * soft, soft, f) * rag * (0.3f + 0.7f * smooth(0.04f, 0.13f, big)); // (small shreds are thin)
  return edge * (0.5f + 0.5f * smooth(0, 0.3f, up));
}

static const F SIGMA = 46; // (light goes through 22 m of it)
// How much cloud between a point and the sun.
static F sunDepth(V p, F size) {
  static const F at[] = {0.012f, 0.032f, 0.062f, 0.108f, 0.18f, 0.29f, 0.46f, 0.72f, 1.1f}, w[] = {0.02f, 0.025f, 0.036f, 0.056f, 0.088f, 0.136f, 0.21f, 0.31f, 0.44f};
  F s = 0;
  for (int k = 0; k < 9; k++) {
    s += w[k] * thick(p + SUN * at[k], max(size, at[k] * 0.35f));
    if (s * SIGMA > 45) break;
  }
  return s * SIGMA;
}
static F skyDepth(V p) {
  static const F at[] = {0.03f, 0.09f, 0.2f, 0.42f}, w[] = {0.05f, 0.08f, 0.16f, 0.3f};
  F s = 0;
  for (int k = 0; k < 4; k++) s += w[k] * thick({p.x, p.y + at[k], p.z}, 0.05f);
  return s * SIGMA;
}
static F phase(F c, F g) { F k = 1 + g * g - 2 * g * c; return (1 - g * g) / (4 * PI * k * sqrtf(k)); }

// One ray: light and cover.
static void ray(V d, F pix, F jitter, F &light, F &cover) {
  F T = 1, sum = 0, weight = 0, hides = 0;
  const F E = 6371;
  // from the base of the clouds to their tops (the land curves away under them)
  F c2 = (d.x * d.x + d.z * d.z) / (2 * E);
  auto reach = [&](F y) { return c2 < 1e-9f ? y / d.y : (-d.y + sqrtf(d.y * d.y + 4 * c2 * y)) / (2 * c2); };
  F t = reach(BASE - 0.05f), end = min(reach(TOP), REACH - 1);
  F mu = dot(d, SUN);
  F ph[4];
  for (int k = 0; k < 4; k++) { F q = powf(0.55f, (F)k); ph[k] = 4 * PI * (0.7f * phase(mu, 0.72f * q) + 0.3f * phase(mu, -0.25f * q)); }
  bool in = false;
  F back = 0;
  t += jitter * max(0.02f, t * pix * 1.5f);
  while (t < end && T > 0.01f) {
    V p = d * t;
    p.y += c2 * t * t;
    int i = (int)((p.x + REACH) / CELL), j = (int)((p.z + REACH) / CELL);
    if (i < 0 || j < 0 || i >= GN || j >= GN) break;
    int c = j * GN + i;
    if (p.y > ROOF[c]) {
      // (on to the next cell)
      F bx = d.x > 0 ? ((i + 1) * CELL - REACH - p.x) / d.x : d.x < 0 ? (i * CELL - REACH - p.x) / d.x : 1e9f, bz = d.z > 0 ? ((j + 1) * CELL - REACH - p.z) / d.z : d.z < 0 ? (j * CELL - REACH - p.z) / d.z : 1e9f;
      t += max(0.004f, min(bx, bz) + 0.001f);
      in = false;
      continue;
    }
    F size = max(0.004f, t * pix), step = in ? max(0.010f, size * 0.8f) : max(0.022f, size * 1.4f), den = thick(p, size);
    if (den > 0.001f) {
      if (!in) {
        in = true;
        if (t > back) { back = t; t -= step * 0.6f; continue; } // (back a little, once, for finer steps)
        step = max(0.010f, size * 0.8f);
      }
      F a = 1 - expf(-den * SIGMA * step), sd = sunDepth(p, size), up = skyDepth(p);
      // the sun, scattered once, twice, … each time from all around a little more
      F s = 0, k1 = 1, k2 = 1;
      for (int k = 0; k < 4; k++) { s += k1 * ph[k] * expf(-sd * k2); k1 *= 0.62f; k2 *= 0.36f; }
      s *= 0.62f * (1 - 0.45f * expf(-sd * 1.6f - den * 1.2f)); // (thin edges, just at the surface, send back less)
      F h = clamp01((p.y - BASE) / 0.8f), sky = 0.16f + 0.28f * expf(-up * 0.09f) * (0.45f + 0.55f * h) + 0.06f * h;
      if (h < 0.3f) sky *= 1 + (0.3f - h) * (1.7f * (bump(p.x / 0.5f + 1.1f, 3.3f, p.z / 0.5f) - 0.55f) + 1.3f * (bump(p.x / 0.17f, 1.3f, p.z / 0.17f) - 0.55f)); // (the base is not one flat grey)
      F far = expf(-t * 0.043f); // the air in between
      F b = T * a;
      sum += b * (s + sky);
      weight += b;
      hides += b * far;
      T *= 1 - a;
    } else if (in && den <= 0) in = false;
    t += step;
  }
  light = weight > 0 ? sum / weight : 0;
  cover = hides * smooth(REACH - 2, REACH - 30, min(t, REACH - 2));
}

int main(int n, char **a) {
  const char *out = a[1];
  int W = atoi(a[2]), H = atoi(a[3]), Q = atoi(a[4]), TH = atoi(a[5]);
  uint32_t seed = n > 6 ? atoi(a[6]) : 7;
  makeBumps(911);
  makeClouds(seed);
  printf("%d balls, %d in the cells\n", (int)PUFFS.size(), (int)LIST.size());
  fflush(stdout);
  vector<F> img((size_t)W * H * 2);
  atomic<int> next(0);
  F pix = 2 * PI / W;
  auto work = [&]() {
    for (int y; (y = next++) < H;) {
      Rnd r{(uint32_t)y * 7919u + 3u};
      for (int x = 0; x < W; x++) {
        F l = 0, c = 0;
        for (int q = 0; q < Q * Q; q++) {
          F u = (x + ((q % Q) + 0.5f) / Q) / W, v = (y + ((q / Q) + 0.5f) / Q) / H, h = v, e = sqrtf(max(0.f, 1 - h * h)), L, C;
          h = max(h, 1e-5f);
          ray({cosf(u * 2 * PI) * e, h, sinf(u * 2 * PI) * e}, pix, r(), L, C);
          l += L * C;
          c += C;
        }
        img[((size_t)y * W + x) * 2] = c > 0 ? l / c : -1;
        img[((size_t)y * W + x) * 2 + 1] = c / (Q * Q);
      }
      if (y % 16 == 0) { printf("row %d\n", y); fflush(stdout); }
    }
  };
  vector<thread> th;
  for (int i = 0; i < TH; i++) th.emplace_back(work);
  for (auto &t : th) t.join();
  FILE *f = fopen(out, "wb");
  fwrite(img.data(), 4, img.size(), f);
  fclose(f);
  printf("END\n");
}
