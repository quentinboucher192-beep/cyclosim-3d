// Plants drawn from thousands of ribbons, seen from the side (no perspective):
// carpets of grass, of leaves, of stubble, of wheat, that repeat without a seam
// both ways, and single plants with their outline.
//   plants carpet <kind> <N> <out.bin> [ss]      N x N points
//   plants tuft <kind> <w px> <h px> <out.bin> [level] [ss]
// out: int32 w, h, channels; float32 (r g b light-included, height 0..1, cover,
// then what is petals: r g b, cover)
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cmath>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;
typedef float F;
struct V { F x, y, z; };
static V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static V operator*(V a, F k) { return {a.x * k, a.y * k, a.z * k}; }
static V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static F dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static V norm(V a) { F l = sqrtf(dot(a, a)) + 1e-12f; return a * (1 / l); }
static V mix(V a, V b, F t) { return a * (1 - t) + b * t; }
static F clampf(F v, F a, F b) { return v < a ? a : v > b ? b : v; }

static unsigned long long rs = 88172645463325252ull;
static F rnd() { rs ^= rs << 13; rs ^= rs >> 7; rs ^= rs << 17; return (F)((rs >> 11) * (1.0 / 9007199254740992.0)); }
static F rr(F a, F b) { return a + (b - a) * rnd(); }

struct Vert { V p, n, c; F thin; };
struct Tri { Vert a, b, c; };
static vector<Tri> T;

static void quad(Vert a, Vert b, Vert c, Vert d) { T.push_back({a, b, c}); T.push_back({a, c, d}); }

// a ribbon along a curve (three points), so wide at the foot, in the middle, at the tip
static void ribbon(V p0, V p1, V p2, V side, F w0, F w1, F w2, V c0, V c1, int seg = 6, F fold = 0, F thin = 1) {
  Vert la{}, ra{}, ma{};
  for (int i = 0; i <= seg; i++) {
    F t = (F)i / seg;
    V p = mix(mix(p0, p1, t), mix(p1, p2, t), t), tg = norm(mix(p1 - p0, p2 - p1, t) + V{0, 1e-5f, 0});
    V s = norm(side - tg * dot(side, tg)), n = norm(cross(s, tg));
    F w = t < .5f ? w0 + (w1 - w0) * t * 2 : w1 + (w2 - w1) * (t * 2 - 1);
    V c = mix(c0, c1, t), up = n * (fold * w);
    Vert l{p - s * w + up, norm(n - s * fold), c, thin}, r{p + s * w + up, norm(n + s * fold), c, thin}, m{p, n, c, thin};
    if (i) {
      if (fold != 0) { quad(la, ma, m, l); quad(ma, ra, r, m); }
      else quad(la, ra, r, l);
    }
    la = l; ra = r; ma = m;
  }
}
// a leaf: a flat outline (in its own plane: along, across), folded along its middle
static void leaf(V p, V along, V across, F len, F wide, V c, F curl = 0.2f, int lobes = 0, F thin = 1) {
  along = norm(along); across = norm(across - along * dot(across, along));
  V n = norm(cross(across, along));
  const int S = lobes ? 14 : 6;
  Vert pl{}, pr{}, pm{};
  for (int i = 0; i <= S; i++) {
    F t = (F)i / S, w = lobes ? 0 : powf(max(0.f, sinf(3.1416f * powf(t, .75f))), .9f);
    if (lobes) w = max(0.f, sinf(3.1416f * powf(t, .6f))) * (0.72f + 0.38f * fabsf(cosf(t * 3.1416f * lobes)));
    V m = p + along * (len * t) + n * (curl * len * (t - 1) * t * -1.2f);
    V o = across * (wide * w), u = n * (wide * w * curl);
    V cc = c * (0.92f + 0.16f * t);
    Vert l{m - o + u, norm(n - across * curl * 1.4f), cc, thin}, r{m + o + u, norm(n + across * curl * 1.4f), cc, thin}, k{m, n, cc * 0.93f, thin};
    if (i) { quad(pl, pm, k, l); quad(pm, pr, r, k); }
    pl = l; pr = r; pm = k;
  }
}
static V dirA(F a) { return {cosf(a), 0, sinf(a)}; }

// --------------------------------------------------------------- colours ---
// (linear, as outdoors)
static V FRESH{.075f, .135f, .03f}, DEEP{.045f, .09f, .02f}, PALE{.15f, .18f, .06f}, STRAW{.36f, .28f, .14f}, HAY{.27f, .22f, .1f}, BROWN{.12f, .07f, .035f}, SOIL{.07f, .05f, .032f};
static V vary(V c, F k = .25f) { F l = 1 + (rnd() - .5f) * 2 * k, w = (rnd() - .5f) * k; return {c.x * l * (1 + w), c.y * l, c.z * l * (1 - w)}; }

static F W = 1.6f, D = 1.6f, H = 0.1f; // the patch: width, depth, height of the tallest
static F FAT = 1; // (wider and fewer, for the small versions)
static bool TUFT = false;

// one blade of grass
static void blade(F x, F z, F top, F bend, F wide, V col, F dry, F arch, int seg = 5) {
  F a = rnd() * 6.2832f, a2 = a + rr(-.8f, .8f);
  V d = dirA(a), r{x, -0.004f, z};
  F out = top * bend, hi = top * (1 - .38f * arch);
  V p1 = r + d * (out * .22f) + V{0, top * .72f, 0}, p2 = r + d * out + V{0, hi, 0};
  V foot = mix(col, HAY, .35f + .3f * dry) * .8f, tip = mix(col, STRAW, dry * rnd()) * 1.08f;
  // (never seen quite edge on)
  V s = dirA(a2 + 1.5708f);
  if (fabsf(s.x) < .45f) s.x = s.x < 0 ? -.45f : .45f;
  ribbon(r, p1, p2, norm(s), wide * .5f, wide * .48f, wide * .06f, foot, tip, seg);
}
// a stem and its ear
static void ear(F x, F z, F top, F lean, F earLen, V stem, V grain, F fat, int kind) {
  F a = rnd() * 6.2832f;
  V d = dirA(a), r{x, 0, z}, tip = r + d * (top * lean) + V{0, top, 0}, mid = r + d * (top * lean * .3f) + V{0, top * .6f, 0};
  ribbon(r, mid, tip, V{1, 0, .2f}, .0016f * fat, .0014f * fat, .0011f * fat, stem * .8f, stem, 5);
  V ax = norm(tip - mid);
  if (kind == 1) { // wheat: a dense ear that nods, short awns
    ax = norm(ax + d * .5f + V{0, -.2f * rnd(), 0});
    int n = 11;
    for (int i = 0; i < n; i++) for (int e = -1; e <= 1; e += 2) {
      F t = (F)i / n;
      V b = tip + ax * (earLen * t), o = norm(V{(F)e, 0, .5f * (rnd() - .5f)});
      leaf(b, norm(ax + o * .55f), cross(ax, o), earLen * .26f, .0042f * fat, vary(grain, .22f), .3f, 0, .5f);
      if (i % 2 == 0) ribbon(b, b + ax * (earLen * .3f) + o * (earLen * .1f), b + ax * (earLen * .62f) + o * (earLen * .22f), V{1, 0, 0}, .0006f * fat, .0005f * fat, .0002f * fat, grain, grain * 1.15f, 2);
    }
  } else { // a grass in flower: a loose plume
    int n = 12;
    for (int i = 0; i < n; i++) {
      F t = (F)i / n, l = earLen * .3f * (1 - .7f * t);
      V b = tip + ax * (earLen * (t - .75f)), o = dirA(rnd() * 6.2832f);
      leaf(b, norm(ax + o * .8f), V{1, 0, .1f}, l, .0016f * fat, vary(grain, .2f), .1f, 0, .8f);
    }
  }
}
// (its petals are marked by a long normal)
static void flower(F x, F z, F top, F size, V c, V heart, int petals = 8, F wide = .3f) {
  F a = rnd() * 6.2832f;
  V r{x, 0, z}, tip = r + dirA(a) * (top * .15f) + V{0, top, 0};
  ribbon(r, mix(r, tip, .5f), tip, V{1, 0, 0}, .0012f, .0011f, .0009f, DEEP, FRESH, 3);
  V up = norm(V{rr(-.4f, .4f), .8f, rr(-1.2f, -.45f)}), s = norm(cross(up, V{0, 0, 1})), q = cross(s, up);
  size_t t0 = T.size();
  for (int i = 0; i < petals; i++) { F b = i * 6.2832f / petals + rr(-.08f, .08f); V d = s * cosf(b) + q * sinf(b); leaf(tip, d, cross(up, d), size * rr(.9f, 1.05f), size * wide, vary(c, .1f), .05f, 0, .4f); }
  leaf(tip + up * (size * .12f) - s * size * .3f, s, q, size * .6f, size * .26f, heart, .3f, 0, 0);
  for (size_t i = t0; i < T.size(); i++) { T[i].a.n = T[i].a.n * 10; T[i].b.n = T[i].b.n * 10; T[i].c.n = T[i].c.n * 10; }
}
static void clover(F x, F z, F top, F size, V c) {
  V tip{x + rr(-.02f, .02f), top, z + rr(-.02f, .02f)};
  ribbon({x, 0, z}, mix({x, 0, z}, tip, .5f), tip, V{1, 0, 0}, .0008f, .0008f, .0008f, DEEP, FRESH, 2);
  F a = rnd() * 6.28f;
  V up = norm(V{rr(-.3f, .3f), 1, rr(-.5f, .1f)});
  for (int i = 0; i < 3; i++) leaf(tip, dirA(a + i * 2.094f) + up * .15f, cross(up, dirA(a + i * 2.094f)), size, size * .48f, vary(c, .15f), .15f);
}
static void rosette(F x, F z, F size, V c, int n = 9) {
  F a0 = rnd() * 6.28f;
  for (int i = 0; i < n; i++) {
    F a = a0 + i * 2.4f, l = size * rr(.6f, 1);
    V d = dirA(a), p{x, .005f, z}, m = p + d * (l * .45f) + V{0, l * rr(.35f, .7f), 0}, e = p + d * l + V{0, l * rr(.1f, .4f), 0}, s = cross(d, V{0, 1, 0});
    V k = vary(c, .2f);
    ribbon(p, m, e, s, l * .04f, l * .13f, l * .02f, k * .75f, k, 6, .3f);
  }
}
static V LITTERC[6] = {{.2f, .1f, .04f}, {.13f, .065f, .03f}, {.29f, .16f, .065f}, {.085f, .05f, .03f}, {.24f, .15f, .08f}, {.17f, .11f, .06f}};
static void deadLeaf(F x, F y, F z, F size) {
  F a = rnd() * 6.2832f, tilt = rr(-.55f, .75f), roll = rr(-.7f, .7f);
  V al = norm(dirA(a) + V{0, tilt, 0}), ac = norm(cross(V{0, 1, 0}, al) + V{0, roll, 0});
  leaf({x, y, z}, al, ac, size, size * rr(.26f, .36f), vary(LITTERC[(int)(rnd() * 5.99f)], .25f), rr(-.1f, .55f), rnd() < .5f ? 3 : 0, .5f);
}
static void twig(F x, F y, F z, F len, F w) {
  F a = rnd() * 6.2832f; V d = dirA(a) + V{0, rr(-.05f, .22f), 0}, p{x, y, z};
  V c = vary({.1f, .075f, .055f}, .3f);
  ribbon(p, p + d * (len * .5f) + dirA(a + 1.5f) * (len * rr(-.08f, .08f)), p + d * len, cross(d, V{0, 1, 0}), w, w * .8f, w * .4f, c, c, 5, .8f, 0);
}
// (fronds that arch to both sides of a short stock, half open to the eye, each
// with its pairs of leaflets; daylight between them, or it is a cabbage)
static void fern(F x, F z, F size) {
  const int n = 10, m = 19;
  for (int i = 0; i < n; i++) {
    F u = (i + .5f) / n * 2 - 1 + rr(-.07f, .07f), out = fabsf(u), L = size * rr(.9f, 1.08f), deep = rr(-.4f, .3f);
    V d = norm(V{u + (u < 0 ? -.05f : .05f), 0, deep}), b{x + u * .02f, 0, z}, p1 = b + d * (L * (.06f + .3f * out)) + V{0, L * (.86f - .3f * out), 0}, p2 = b + d * (L * (.2f + .72f * out)) + V{0, L * (.98f - .72f * out + rr(-.07f, .07f)), 0};
    V green = vary(mix(FRESH, PALE, .15f + rnd() * .55f), .2f) * (.3f + 1.4f * (.3f - deep)); // (the fronds behind stand in the shade of the others)
    ribbon(b, p1, p2, V{1, 0, 0}, .004f, .003f, .0015f, BROWN, green * .75f, 9);
    for (int j = 4; j < m; j++) {
      F t = (F)j / m, len = L * .17f * powf(max(0.f, sinf(3.1416f * powf(t, .8f))), .75f);
      V p = mix(mix(b, p1, t), mix(p1, p2, t), t), tg = norm(mix(p1 - b, p2 - p1, t)), q = norm(cross(tg, V{0, .35f, 1}));
      for (int sd = -1; sd < 2; sd += 2) leaf(p, norm(q * (F)sd + tg * .42f + V{0, -.12f, 0}), tg, len * rr(.9f, 1.06f), .0028f + len * .055f, vary(green, .12f) * (.45f + .85f * t), .15f, 0);
    }
  }
}
static void maize(F x, F z, F h) {
  V c = vary({.055f, .115f, .028f}, .12f), r{x, 0, z}, top{x + rr(-.05f, .05f), h, z + rr(-.05f, .05f)};
  ribbon(r, mix(r, top, .5f), top, V{1, 0, .2f}, .013f, .011f, .005f, {.12f, .15f, .05f}, c, 8, .8f, 0);
  F a0 = rnd() * 6.28f;
  int n = 13;
  for (int i = 0; i < n; i++) {
    F t = .1f + .85f * i / n, a = a0 + (i & 1) * 3.1416f + rr(-.5f, .5f), L = h * .42f * sinf(3.1416f * (.22f + .66f * t)) * rr(.85f, 1.1f), up = rr(.32f, .5f) * L;
    V p = mix(r, top, t), d = dirA(a), s = cross(d, V{0, 1, 0});
    V k = i < 2 ? vary(HAY, .2f) : vary(c, .18f);
    ribbon(p, p + d * (L * .45f) + V{0, up * 1.5f, 0}, p + d * L + V{0, -L * rr(.05f, .42f), 0}, s + V{0, .25f, 0}, .018f, .042f, .003f, k * .9f, k * 1.12f, 12, .35f);
  }
  // the ears and the tassel
  for (int i = 0; i < 1; i++) { F a = rnd() * 6.28f; V p = mix(r, top, .48f); leaf(p, dirA(a) * .4f + V{0, 1, 0}, V{1, 0, 0}, .22f, .032f, PALE, .5f, 0, 0); }
  for (int i = 0; i < 9; i++) { V d = dirA(rnd() * 6.28f); ribbon(top, top + V{0, .12f, 0} + d * .03f, top + V{0, rr(.16f, .26f), 0} + d * rr(.03f, .13f), V{1, 0, 0}, .003f, .004f, .002f, HAY, STRAW, 3); }
}
static void vine(F w, F h) {
  { V c{.13f, .11f, .085f}, p{.05f, 0, 0}; ribbon(p, p + V{0, h * .5f, 0}, p + V{.01f, h * .99f, 0}, V{1, 0, 0}, .034f, .032f, .03f, c * .8f, c, 4, .8f, 0); }
  // a trunk every metre, two wires, shoots that climb, hundreds of leaves
  for (F x = -w / 2 + .3f; x < w / 2; x += .95f) {
    V p{x, 0, 0}; V c{.075f, .055f, .04f};
    ribbon(p, p + V{rr(-.06f, .06f), h * .2f, 0}, p + V{rr(-.05f, .05f), h * .42f, 0}, V{1, 0, 0}, .028f, .02f, .024f, c, c * 1.1f, 6, .8f, 0);
  }
  for (int i = 0; i < 26; i++) { F x = rr(-w / 2, w / 2) * .94f; V p{x, h * .4f, rr(-.05f, .05f)}; ribbon(p, p + V{rr(-.1f, .1f), h * .3f, rr(-.1f, .1f)}, p + V{rr(-.18f, .18f), h * rr(.45f, .62f), rr(-.12f, .12f)}, V{1, 0, 0}, .004f, .0035f, .002f, {.12f, .09f, .04f}, FRESH, 5); }
  int n = (int)(1050 * w / FAT / FAT);
  for (int i = 0; i < n; i++) {
    F v = powf(rnd(), .8f), y = h * (.3f + .68f * v), x = rr(-w / 2, w / 2), e = rr(-.2f, .2f) * (1.15f - .5f * v);
    // (ragged on top and at its ends)
    if (y > h * (.86f + .1f * sinf(x * 9.f) * sinf(x * 4.3f + 1))) continue;
    F s = rr(.045f, .085f) * FAT, a = rnd() * 6.28f;
    V n1 = norm(V{rr(-.6f, .6f), rr(.1f, .9f), e > 0 ? .8f : -.8f}), al = norm(cross(n1, V{cosf(a) * .4f, .2f, sinf(a) * .4f}) + V{0, -.7f, 0});
    V c = rnd() < .025f ? V{.17f, .14f, .04f} : vary({.07f, .125f, .028f}, .3f);
    leaf({x, y, e}, al, cross(n1, al), s * 1.35f, s * .8f, c, .18f, 3, .9f);
  }
}
static void sunflower(F x, F z, F h) {
  V r{x, 0, z}, top{x + rr(-.03f, .03f), h, z}; V c = vary({.07f, .125f, .03f}, .12f);
  ribbon(r, mix(r, top, .5f), top, V{1, 0, 0}, .012f, .011f, .009f, PALE, c, 6, .8f, 0);
  for (int i = 0; i < 22; i++) {
    F t = .1f + .82f * i / 22, a = i * 2.4f + rr(-.3f, .3f), L = .24f * (1.1f - .35f * t) * rr(.8f, 1.1f);
    V p = mix(r, top, t), d = dirA(a), m = p + d * (L * .45f) + V{0, L * .25f, 0};
    ribbon(p, mix(p, m, .5f), m, V{0, 1, .2f}, .004f, .003f, .003f, c, c, 3);
    leaf(m, d + V{0, -.55f, 0}, cross(d, V{0, 1, 0}), L, L * .42f, vary(c, .18f), .15f);
  }
  V up = norm(V{rr(-.7f, .7f), .15f, -.9f}), s = norm(cross(up, V{0, 1, 0})), q = cross(s, up), k = top + V{0, .02f, 0};
  for (int ring = 0; ring < 2; ring++) for (int i = 0; i < 18; i++) { F b = i * .349f + ring * .17f; leaf(k + (s * cosf(b) + q * sinf(b)) * .055f, s * cosf(b) + q * sinf(b) + up * .15f, up, .075f, .016f, vary({.62f, .36f, .02f}, .12f), .05f, 0, .6f); }
  for (int i = 0; i < 10; i++) { F b = i * .628f; leaf(k + up * .006f, s * cosf(b) + q * sinf(b), cross(up, s * cosf(b) + q * sinf(b)), .068f, .03f, vary({.05f, .03f, .015f}, .3f), .05f, 0, 0); }
}

static void grass(int n, F lo, F hi, F bend, F wide, F dry, F arch, F clump = 0) {
  n = (int)(n / FAT);
  // (in clumps: taller in their middle)
  int cells = clump > 0 ? max(1, (int)(W * D / (clump * clump))) : 0;
  vector<V> cs; for (int i = 0; i < cells; i++) cs.push_back({rnd() * W, rnd(), rnd() * D});
  for (int i = 0; i < n; i++) {
    F x = rnd() * W, z = rnd() * D, k = 1;
    if (cells && rnd() < .72f) {
      V c = cs[(int)(rnd() * cells * .9999f)]; F r = clump * .55f * sqrtf(-2 * logf(rnd() + 1e-6f)) * .6f, a = rnd() * 6.2832f;
      x = c.x + cosf(a) * r; z = c.z + sinf(a) * r; k = (.75f + .5f * c.y) * (1.12f - .35f * min(1.f, r / clump));
      x -= floorf(x / W) * W; z -= floorf(z / D) * D;
    }
    F q = rnd(), top = H * (lo + (hi - lo) * powf(rnd(), 1.4f)) * k;
    V c = q < dry ? STRAW : q < dry + .2f ? PALE : q < .78f ? FRESH : DEEP;
    blade(x, z, top, bend * rr(.3f, 1.2f), wide * FAT * rr(.7f, 1.3f), vary(c, .22f), q < dry ? 1.f : .15f, arch * rnd());
  }
}

static void build(const string &k) {
  F A = W * D; (void)A;
  if (k == "lawn") { // mown or grazed, a few days ago
    grass((int)(A * 14500), .35f, 1, .6f, .0036f, .08f, .7f, .16f);
    for (int i = 0; i < A * 60; i++) clover(rnd() * W, rnd() * D, H * rr(.35f, .7f), .009f, mix(DEEP, FRESH, rnd()));
    for (int i = 0; i < A * 2.2f; i++) rosette(rnd() * W, rnd() * D, rr(.05f, .09f), mix(DEEP, FRESH, rnd()), 9);
    for (int i = 0; i < A * 3.5f; i++) flower(rnd() * W, rnd() * D, H * rr(.7f, 1.1f), .008f, {.55f, .55f, .52f}, {.5f, .35f, .03f});
  } else if (k == "meadow") { // before the hay
    grass((int)(A * 2300), .2f, .72f, .6f, .0046f, .14f, .8f, .3f);
    grass((int)(A * 700), .5f, .95f, .4f, .0042f, .22f, .7f, .3f);
    for (int i = 0; i < A * 120; i++) ear(rnd() * W, rnd() * D, H * rr(.62f, 1.f), rr(.05f, .3f), .07f, vary(HAY, .2f), vary({.25f, .19f, .1f}, .25f), 1.3f, 0);
    for (int i = 0; i < A * 5; i++) rosette(rnd() * W, rnd() * D, rr(.09f, .18f), mix(DEEP, FRESH, rnd()), 9);
    for (int i = 0; i < A * 2.2f; i++) flower(rnd() * W, rnd() * D, H * rr(.5f, .95f), .013f, {.6f, .6f, .57f}, {.5f, .35f, .03f});
    for (int i = 0; i < A * 2.2f; i++) flower(rnd() * W, rnd() * D, H * rr(.4f, .8f), .01f, {.6f, .42f, .02f}, {.5f, .3f, .02f});
  } else if (k == "wheat") { // ripe, ears nodding, all as high
    grass((int)(A * 260), .3f, .7f, .5f, .007f, .92f, 1);
    for (int i = 0; i < A * 420; i++) { F x = rnd() * W, z = rnd() * D; ear(x, z, H * (.84f + .1f * rnd() + .03f * sinf(x * 4.02f) * sinf(z * 1.05f)), rr(.02f, .1f), .085f, vary({.34f, .25f, .11f}, .15f), {.4f, .27f, .115f}, 1.25f, 1); }
  } else if (k == "stubble") {
    for (int i = 0; i < A * 1700; i++) { V c = vary({.4f, .31f, .16f}, .22f); F x = rnd() * W, z = (floorf(rnd() * 10) + .5f + rr(-.16f, .16f) + rr(-.12f, .12f)) * D / 10, h = H * rr(.35f, .7f); ribbon({x, 0, z}, {x + rr(-.01f, .01f), h * .5f, z}, {x + rr(-.03f, .03f), h, z + rr(-.03f, .03f)}, V{1, 0, .1f}, .0022f, .0021f, .002f, c * .7f, c * 1.1f, 3, .4f, 0); }
    for (int i = 0; i < A * 1150; i++) { V c = vary({.38f, .29f, .15f}, .25f); F a = rnd() * 6.28f, l = rr(.05f, .22f), y = H * .5f * rnd() * rnd(); V p{rnd() * W, .006f + y, rnd() * D}, d = dirA(a) + V{0, rr(-.12f, .12f), 0}; ribbon(p, p + d * (l * .5f), p + d * l, cross(d, V{0, 1, 0}), .0017f, .0018f, .0016f, c, c, 2, .4f, 0); }
    grass((int)(A * 300), .2f, .6f, .6f, .003f, .15f, .5f, .4f);
  } else if (k == "litter") { // the floor of a wood: dead leaves, twigs, a few green things
    for (int i = 0; i < A * 1500; i++) deadLeaf(rnd() * W, .004f + H * .42f * rnd() * rnd(), rnd() * D, rr(.035f, .075f));
    for (int i = 0; i < A * 26; i++) twig(rnd() * W, rr(.01f, .03f), rnd() * D, rr(.1f, .5f), rr(.0018f, .005f));
    for (int i = 0; i < A * 26; i++) rosette(rnd() * W, rnd() * D, rr(.04f, .1f), mix(DEEP, FRESH, rnd()), 5);
    grass((int)(A * 60), .4f, 1, .7f, .003f, .1f, 1);
  } else if (k == "needles") { // under firs and pines: needles by the thousand, twigs, cones
    // (heaps of them, and thinner places)
    F fx[4], fz[4], ph[4]; for (int i = 0; i < 4; i++) { fx[i] = floorf(rr(-2.9f, 2.99f)); fz[i] = floorf(rr(1.f, 3.99f)); ph[i] = rnd() * 6.28f; }
    auto heap = [&](F x, F z) { F q = 0; for (int i = 0; i < 4; i++) q += sinf(6.28318f * (fx[i] * x / W + fz[i] * z / D) + ph[i]); return clampf(.5f + .2f * q, 0, 1); };
    for (int i = 0; i < A * 26000; i++) {
      F x = rnd() * W, z = rnd() * D, q = heap(x, z); if (rnd() > .45f + .55f * q) continue;
      bool pine = rnd() < .55f; F l = pine ? rr(.035f, .06f) : rr(.012f, .02f), a = rnd() * 6.2832f, y = .001f + H * (.1f + .3f * q) * rnd(), t = rnd();
      V c = vary(t < .52f ? V{.2f, .098f, .042f} : t < .8f ? V{.275f, .165f, .082f} : t < .955f ? V{.125f, .085f, .055f} : V{.075f, .1f, .03f}, .28f) * (.62f + .5f * (y / (H * .4f)));
      V r{x, y, z};
      for (int e = 0; e < (pine ? 2 : 1); e++) { V d = dirA(a + e * rr(.08f, .35f)) + V{0, rr(-.07f, .1f), 0}; ribbon(r, r + d * (l * .5f) + V{0, l * .05f, 0}, r + d * l, cross(d, V{0, 1, 0}), .00075f, .0008f, .0003f, c, c * 1.12f, 2, .5f, 0); }
    }
    for (int i = 0; i < A * 34; i++) twig(rnd() * W, rr(.006f, .02f), rnd() * D, rr(.06f, .34f), rr(.0012f, .0036f));
    for (int i = 0; i < A * 6; i++) deadLeaf(rnd() * W, .01f + .01f * rnd(), rnd() * D, rr(.025f, .045f));
    for (int i = 0; i < A * 7; i++) { // a cone, lying there
      F len = rr(.04f, .075f), rad = len * .27f, a = rnd() * 6.2832f; V o{rnd() * W, rad * .8f, rnd() * D}, ax = dirA(a), u = cross(ax, V{0, 1, 0}), v{0, 1, 0}; int n = 90;
      for (int j = 0; j < n; j++) { F t = (j + .5f) / n, b = j * 2.39996f, R = rad * powf(sinf(3.1416f * (.08f + .86f * powf(t, .8f))), .7f); V ou = u * cosf(b) + v * sinf(b); if (ou.y < -.35f) continue; leaf(o + ax * (len * (t - .5f)) + ou * (R * .55f), norm(ax * .75f + ou), cross(ax, ou), rad * .8f, rad * .34f, vary({.17f, .095f, .05f}, .2f) * (.75f + .5f * t), .25f, 0, 0); }
    }
    for (int i = 0; i < A * 14; i++) { F x = rnd() * W, z = rnd() * D; for (int j = 0; j < 14; j++) clover(x + rr(-.03f, .03f), z + rr(-.03f, .03f), H * rr(.2f, .5f), .006f, mix(DEEP, FRESH, rnd()) * .8f); }
  } else if (k == "moss") { // cushions of it, stars side by side
    F fx[6], fz[6], ph[6]; for (int i = 0; i < 6; i++) { fx[i] = floorf(rr(-4.9f, 4.99f)); fz[i] = floorf(rr(1.f, 5.99f)); ph[i] = rnd() * 6.28f; }
    auto heap = [&](F x, F z) { F q = 0; for (int i = 0; i < 6; i++) q += sinf(6.28318f * (fx[i] * x / W + fz[i] * z / D) + ph[i]); return clampf(.5f + .19f * q, 0, 1); };
    for (int i = 0; i < A * 15000; i++) {
      F x = rnd() * W, z = rnd() * D, q = heap(x, z), h = H * (.18f + .8f * q * q * (3 - 2 * q)), a = rnd() * 6.2832f; V r{x, h * rr(.86f, 1.f), z}, c = vary(rnd() < .3f ? V{.115f, .135f, .026f} : V{.062f, .098f, .02f}, .2f) * (.55f + .6f * q);
      for (int e = 0; e < 5; e++) { V d = dirA(a + e * 1.2566f + rr(-.2f, .2f)) + V{0, rr(.05f, .55f), 0}; F l = rr(.004f, .0085f); ribbon(r, r + d * (l * .5f), r + d * l, cross(d, V{0, 1, 0}), .0009f, .001f, .0003f, c * .75f, c * 1.2f, 2, .3f, .5f); }
    }
    for (int i = 0; i < A * 500; i++) { F l = rr(.012f, .05f), a = rnd() * 6.2832f, x = rnd() * W, z = rnd() * D; V r{x, H * (.2f + .8f * heap(x, z)) + .003f, z}, d = dirA(a); V c = vary({.2f, .11f, .05f}, .3f); ribbon(r, r + d * (l * .5f), r + d * l, cross(d, V{0, 1, 0}), .0008f, .0008f, .0003f, c, c, 2, .4f, 0); }
    for (int i = 0; i < A * 6; i++) deadLeaf(rnd() * W, H * rr(.5f, .8f), rnd() * D, rr(.03f, .055f));
  } else if (k == "heath") { // the high pastures: short, coarse, mixed with low woody plants
    grass((int)(A * 5200), .2f, .75f, .7f, .0032f, .32f, .8f, .22f);
    for (int i = 0; i < A * 34; i++) { // bilberry, heather
      F x = rnd() * W, z = rnd() * D, h = H * rr(.5f, 1.f); V c = rnd() < .3f ? V{.12f, .05f, .04f} : mix(DEEP, V{.06f, .08f, .03f}, rnd());
      for (int j = 0; j < 7; j++) { V d = dirA(rnd() * 6.28f), r{x, 0, z}, t = r + d * (h * .55f) + V{0, h * rr(.6f, 1.f), 0}; ribbon(r, mix(r, t, .5f), t, V{1, 0, 0}, .0014f, .0011f, .0007f, BROWN, BROWN, 3); for (int q = 2; q < 12; q++) { V p = mix(r, t, q / 12.f); leaf(p, dirA(rnd() * 6.28f) + V{0, .5f, 0}, V{1, 0, .2f}, .011f, .0036f, vary(c, .25f), .1f); } }
    }
    for (int i = 0; i < A * 5; i++) flower(rnd() * W, rnd() * D, H * rr(.5f, .9f), .008f, rnd() < .5f ? V{.55f, .42f, .03f} : V{.5f, .5f, .5f}, {.5f, .3f, .02f});
  }
  // ------------------------------------------------ plants one by one ---
  else if (k == "t_pasture") { grass((int)(A * 13000), .3f, .95f, .75f, .0034f, .08f, .8f, .2f); for (int i = 0; i < A * 420; i++) clover(rnd() * W, rnd() * D, H * rr(.25f, .6f), .011f, mix(DEEP, FRESH, rnd())); for (int i = 0; i < 4; i++) rosette(rnd() * W, rnd() * D * .4f, H * rr(.4f, .6f), mix(DEEP, FRESH, rnd()), 9); for (int i = 0; i < 3; i++) flower(rnd() * W, rnd() * D * .5f, H * rr(.5f, .8f), .007f, {.5f, .5f, .47f}, {.45f, .32f, .03f}); }
  else if (k == "t_meadow") { grass((int)(A * 4200), .25f, .7f, .6f, .0046f, .1f, .8f, .3f); grass((int)(A * 900), .55f, .95f, .4f, .0042f, .16f, .6f, .3f); for (int i = 0; i < 5; i++) rosette(rnd() * W, rnd() * D * .5f, H * rr(.35f, .6f), mix(DEEP, FRESH, rnd()), 9); }
  else if (k == "t_ears") { grass((int)(A * 2600), .15f, .5f, .6f, .005f, .16f, .8f, .4f); for (int i = 0; i < A * 210; i++) ear(rnd() * W, rnd() * D, H * rr(.5f, .92f), rr(.05f, .3f), .08f, vary(HAY, .15f), vary({.27f, .2f, .11f}, .22f), 1.45f, 0); }
  else if (k == "t_dry") { grass((int)(A * 2600), .2f, .6f, .7f, .0044f, .62f, 1, .3f); grass((int)(A * 800), .5f, .95f, .5f, .0036f, .95f, .8f, .3f); }
  else if (k == "t_broad") { grass((int)(170 * W * D / .1f), .3f, .8f, .7f, .0034f, .05f, .7f); for (int i = 0; i < 6; i++) rosette(rr(.2f, .8f) * W, rnd() * D, H * rr(.7f, 1.05f), mix(DEEP, FRESH, rnd()), 10); }
  else if (k == "t_clover") { grass((int)(200 * W * D / .1f), .25f, .9f, .8f, .0032f, .08f, .7f); for (int i = 0; i < 150 / FAT; i++) clover(rnd() * W, rnd() * D, H * rr(.3f, .85f), .013f * sqrtf(FAT), mix(DEEP, FRESH, rnd())); for (int i = 0; i < 5; i++) flower(rnd() * W, rnd() * D, H * rr(.7f, .95f), .008f, {.5f, .42f, .45f}, {.45f, .3f, .35f}); }
  else if (k == "t_fern") { for (int i = 0; i < 2; i++) fern((i + .5f) * W / 2, D * .5f, H * (i ? .86f : .94f)); }
  else if (k == "t_litter") { for (int i = 0; i < A * 2600; i++) deadLeaf(rnd() * W, .004f + H * .5f * rnd() * rnd(), rnd() * D, rr(.035f, .07f)); for (int i = 0; i < 7; i++) twig(rnd() * W, rr(.01f, .035f), rnd() * D, rr(.1f, .3f), .0022f); grass((int)(A * 90), .4f, .95f, .8f, .003f, .3f, 1); }
  else if (k == "t_wheat") { grass((int)(A * 330), .3f, .72f, .5f, .0085f, .92f, 1); for (int i = 0; i < A * 330; i++) ear(rnd() * W, rnd() * D, H * (.8f + .085f * rnd()), rr(.02f, .1f), .085f, vary({.34f, .25f, .11f}, .15f), {.4f, .27f, .115f}, 1.35f, 1); }
  else if (k == "t_maize") { for (int i = 0; i < 26; i++) maize((i + rr(.2f, .8f)) * W / 26, D * .5f + rr(-.05f, .05f), H * rr(.78f, .87f)); }
  else if (k == "t_vine") { for (auto dummy : {0}) { (void)dummy; vector<Tri> keep; keep.swap(T); vine(W, H); for (auto &t : T) for (Vert *v : {&t.a, &t.b, &t.c}) { v->p.x += W / 2; v->p.z += D / 2; } for (auto &t : keep) T.push_back(t); } }
  else if (k == "t_stubble") { for (int i = 0; i < A * 900; i++) { V c = vary({.4f, .31f, .16f}, .22f); F x = rnd() * W, z = rnd() * D, h = H * rr(.5f, .92f); ribbon({x, 0, z}, {x, h * .5f, z}, {x + rr(-.03f, .03f), h, z}, V{1, 0, .1f}, .0024f, .0022f, .002f, c * .7f, c * 1.1f, 3, .4f, 0); } grass((int)(A * 500), .15f, .5f, .7f, .003f, .2f, .8f, .4f); }
  else if (k == "t_sunflower") { for (int i = 0; i < 13; i++) sunflower((i + rr(.2f, .8f)) * W / 13, D * .5f + rr(-.08f, .08f), H * rr(.78f, .9f)); }
  else if (k == "t_flowers") { grass((int)(A * 3300), .22f, .62f, .6f, .0046f, .1f, .8f, .35f); for (int i = 0; i < A * 60; i++) ear(rnd() * W, rnd() * D, H * rr(.5f, .9f), rr(.05f, .3f), .06f, vary(HAY, .15f), vary({.27f, .2f, .11f}, .22f), 1.2f, 0); for (int i = 0; i < 34; i++) flower((i < 22 ? .3f + .16f * (rnd() + rnd() + rnd() - 1.5f) : rnd()) * W, rnd() * D, H * rr(.52f, .9f), rr(.015f, .02f), {.6f, .6f, .57f}, {.5f, .33f, .02f}, 13, .15f); for (int i = 0; i < 40; i++) flower((i < 24 ? .74f + .2f * (rnd() + rnd() + rnd() - 1.5f) : rnd()) * W, rnd() * D, H * rr(.45f, .82f), rr(.01f, .0135f), {.6f, .41f, .02f}, {.5f, .3f, .02f}, 5, .46f); for (int i = 0; i < 16; i++) flower(rnd() * W, rnd() * D, H * rr(.5f, .88f), rr(.011f, .015f), {.27f, .11f, .34f}, {.24f, .09f, .27f}, 16, .13f); }
  else if (k == "t_heath") { grass((int)(A * 6500), .2f, .72f, .8f, .0032f, .34f, .8f, .2f); for (int i = 0; i < A * 60; i++) { F x = rnd() * W, z = rnd() * D, h = H * rr(.45f, .92f); V c = rnd() < .3f ? V{.13f, .055f, .04f} : mix(DEEP, V{.07f, .075f, .03f}, rnd()); for (int j = 0; j < 9; j++) { V d = dirA(rnd() * 6.28f), r{x, 0, z}, t = r + d * (h * .5f) + V{0, h * rr(.6f, 1.f), 0}; ribbon(r, mix(r, t, .5f), t, V{1, 0, 0}, .0014f, .0011f, .0007f, BROWN, BROWN, 3); for (int q = 2; q < 12; q++) leaf(mix(r, t, q / 12.f), dirA(rnd() * 6.28f) + V{0, .5f, 0}, V{1, 0, .2f}, .012f, .004f, vary(c, .25f), .1f); } } for (int i = 0; i < 9; i++) flower(rnd() * W, rnd() * D * .5f, H * rr(.45f, .85f), .0085f, i % 3 ? V{.55f, .4f, .03f} : V{.55f, .55f, .52f}, {.5f, .3f, .02f}, 5, .45f); }
  else if (k == "t_reed") { for (int i = 0; i < 60 / FAT; i++) blade(rnd() * W, rnd() * D, H * rr(.5f, 1.f), rr(.1f, .35f), .012f * FAT, vary(mix(FRESH, PALE, rnd()), .2f), .4f, rnd() * .6f, 8); }
  else { fprintf(stderr, "kind? %s\n", k.c_str()); exit(1); }
}

// ------------------------------------------------------------ the picture ---
template <class Pix> static void raster(F ax, F ay, F bx, F by, F cx, F cy, int w, int h, Pix pix) {
  F den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (fabsf(den) < 1e-9f) return;
  int x0 = max(0, (int)floorf(min(ax, min(bx, cx)) - .5f)), x1 = min(w - 1, (int)ceilf(max(ax, max(bx, cx)) - .5f)), y0 = max(0, (int)floorf(min(ay, min(by, cy)) - .5f)), y1 = min(h - 1, (int)ceilf(max(ay, max(by, cy)) - .5f));
  F id = 1 / den;
  for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
    F px = x + .5f, py = y + .5f, u = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) * id, v = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) * id, k = 1 - u - v;
    if (u < 0 || v < 0 || k < 0) continue;
    pix(x, y, u, v, k);
  }
}

int main(int argc, char **argv) {
  if (argc < 5) return 1;
  string mode = argv[1], kind = argv[2];
  TUFT = mode == "tuft";
  int w, h, ss, level = 0; string out; F th;
  bool above = false;
  if (!TUFT) { w = h = atoi(argv[3]); out = argv[4]; ss = argc > 5 ? atoi(argv[5]) : 2; above = argc > 6; }
  else { w = atoi(argv[3]); h = atoi(argv[4]); out = argv[5]; level = argc > 6 ? atoi(argv[6]) : 0; ss = argc > 7 ? atoi(argv[7]) : 4; }
  for (size_t i = 0; i < kind.size(); i++) rs = rs * 31 + kind[i];
  for (int i = 0; i < 20; i++) rnd();
  if (!TUFT) {
    th = (above ? 89.9f : 15.f) * 3.14159f / 180; F deep = 1;
    if (kind == "lawn") { W = 1.6f; H = .075f; } else if (kind == "meadow") { W = 3.2f; H = .42f; } else if (kind == "wheat") { W = 2.4f; H = .9f; } else if (kind == "stubble") { W = 1.6f; H = .17f; } else if (kind == "litter") { W = 1.6f; H = .11f; } else if (kind == "heath") { W = 1.6f; H = .13f; } else if (kind == "needles") { W = 1.6f; H = .04f; } else if (kind == "moss") { W = 1.6f; H = .05f; }
    if (above) W = 1.5625f;
    D = W / sinf(th) * deep;
  } else {
    th = 6 * 3.14159f / 180;
    struct K { const char *n; F w, h, d; } ks[] = {{"t_pasture", .68f, .17f, .24f}, {"t_meadow", 1.28f, .32f, .3f}, {"t_ears", 2.08f, .52f, .34f}, {"t_dry", 1.6f, .4f, .28f}, {"t_flowers", 1.6f, .4f, .3f}, {"t_fern", 2.f, .5f, .5f}, {"t_litter", .52f, .13f, .3f}, {"t_wheat", 3.8f, .95f, .5f}, {"t_stubble", .8f, .2f, .3f}, {"t_heath", .88f, .22f, .3f}, {"t_maize", 5.f, 2.5f, .7f}, {"t_vine", 3.5f, 1.75f, .5f}, {"t_sunflower", 3.6f, 1.8f, .7f}};
    for (auto &q : ks) if (kind == q.n) { W = q.w; H = q.h; D = q.d; }
    FAT = powf(2.f, (F)level * .8f);
    if (kind == "t_maize" || kind == "t_sunflower") FAT = 1;
  }
  build(kind);
  int X = w * ss, Y = h * ss;
  F st = sinf(th), ct = cosf(th), sx = X / W, vh = TUFT ? (H * ct + D * st) : D * st, sy = Y / vh;
  vector<F> zb((size_t)X * Y, 1e9f), hy((size_t)X * Y, 0);
  vector<V> col((size_t)X * Y), nor((size_t)X * Y);
  vector<F> thin((size_t)X * Y, 0), hit((size_t)X * Y, 0);
  // the ground itself
  if (!TUFT) for (int y = 0; y < Y; y++) for (int x = 0; x < X; x++) {
    size_t o = (size_t)y * X + x; F z = (y + .5f) / sy / st; zb[o] = z * ct; col[o] = kind == "litter" || kind == "needles" ? V{.05f, .032f, .02f} : kind == "moss" ? V{.03f, .035f, .014f} : SOIL; nor[o] = {0, 1, 0}; hit[o] = 1;
  }
  for (auto &t : T) {
    const Vert *q[3] = {&t.a, &t.b, &t.c};
    int kz = TUFT ? 0 : 1, kx = 1;
    for (int a = -kx; a <= kx; a++) for (int b = -kz; b <= kz; b++) {
      F px[3], py[3], dz[3];
      for (int i = 0; i < 3; i++) { V p = q[i]->p; p.x += a * W; p.z += b * D; px[i] = p.x * sx; py[i] = (p.y * ct + p.z * st) * sy; dz[i] = p.z * ct - p.y * st; }
      if (max(px[0], max(px[1], px[2])) < 0 || min(px[0], min(px[1], px[2])) > X || max(py[0], max(py[1], py[2])) < 0 || min(py[0], min(py[1], py[2])) > Y) continue;
      raster(px[0], py[0], px[1], py[1], px[2], py[2], X, Y, [&](int x, int y, F u, F v, F k) {
        size_t o = (size_t)y * X + x; F d = dz[0] * u + dz[1] * v + dz[2] * k;
        if (d >= zb[o]) return;
        zb[o] = d; hy[o] = q[0]->p.y * u + q[1]->p.y * v + q[2]->p.y * k;
        col[o] = q[0]->c * u + q[1]->c * v + q[2]->c * k; nor[o] = q[0]->n * u + q[1]->n * v + q[2]->n * k; thin[o] = q[0]->thin; hit[o] = 1;
      });
    }
  }
  // the light: how much of the sky each point sees (a map of what is highest
  // seen from each of so many directions), and a high soft sun behind the eye
  vector<V> acc((size_t)X * Y, V{0, 0, 0});
  const int ND = 18; int mw = TUFT ? 512 : 1024, mh = TUFT ? 256 : 2048;
  F PX = W, PZ = TUFT ? D * 3 + .3f : D; F total = 0;
  vector<F> top((size_t)mw * mh);
  for (int q = 0; q <= ND; q++) {
    V L; F e;
    if (q < ND) { F r = sqrtf((q + .5f) / ND) * .94f, a = q * 2.39996f; L = {r * cosf(a), sqrtf(1 - r * r), r * sinf(a)}; e = 1.f / ND; }
    else { L = norm({-.55f, 1.15f, -.75f}); e = .85f; } // (toward the viewer: z grows away from the eye)
    fill(top.begin(), top.end(), 0.f);
    F ux = mw / PX, uz = mh / PZ, lx = L.x / L.y, lz = L.z / L.y;
    for (auto &t : T) {
      const Vert *p[3] = {&t.a, &t.b, &t.c}; F a[3], b[3];
      for (int i = 0; i < 3; i++) { a[i] = (p[i]->p.x - p[i]->p.y * lx) * ux; b[i] = (p[i]->p.z - p[i]->p.y * lz) * uz; }
      // (moved into the map, wrapped point by point)
      F ox = floorf(min(a[0], min(a[1], a[2]))), oz = floorf(min(b[0], min(b[1], b[2])));
      int bx = (int)ceilf(max(a[0], max(a[1], a[2])) - ox) + 1, bz = (int)ceilf(max(b[0], max(b[1], b[2])) - oz) + 1;
      if (bx > mw * 2 || bz > mh * 2) continue;
      raster(a[0] - ox, b[0] - oz, a[1] - ox, b[1] - oz, a[2] - ox, b[2] - oz, bx, bz, [&](int x, int z, F u, F v, F k) {
        int i = (int)(((long long)ox + x) % mw), j = (int)(((long long)oz + z) % mh); if (i < 0) i += mw; if (j < 0) j += mh;
        F y = p[0]->p.y * u + p[1]->p.y * v + p[2]->p.y * k; F &m = top[(size_t)j * mw + i]; if (y > m) m = y;
      });
    }
    for (int y = 0; y < Y; y++) for (int x = 0; x < X; x++) {
      size_t o = (size_t)y * X + x; if (!hit[o]) continue;
      F Yh = hy[o], xw = (x + .5f) / sx, zw = ((y + .5f) / sy - Yh * ct) / st;
      if (TUFT) zw = clampf(zw, -.1f, D + .1f);
      int i = (int)floorf((xw - Yh * lx) * ux) % mw, j = (int)floorf((zw - Yh * lz) * uz) % mh; if (i < 0) i += mw; if (j < 0) j += mh;
      F over = top[(size_t)j * mw + i] - Yh, see = 1 - clampf((over - H * .02f) / (H * .05f), 0, 1);
      V n = norm(nor[o]); if (n.z > 0 && thin[o] >= 0 && hy[o] > 0) n = n * -1.f; // (its face turned to the eye)
      F c = dot(n, L), lit = max(0.f, c) + thin[o] * .45f * max(0.f, -c);
      // (a crowd around a single tuft: darker toward the foot)
      if (TUFT) see *= .25f + .75f * clampf(Yh / H * 1.25f + .1f, 0, 1);
      if (q < ND) lit = .35f + .65f * lit;
      F g = see * lit * e;
      acc[o] = acc[o] + V{g, g, g * (q < ND ? 1.06f : .94f)};
    }
    total += e;
  }
  // smaller
  const int CH = 9; FILE *f = fopen(out.c_str(), "wb"); int hd[3] = {w, h, CH}; fwrite(hd, 4, 3, f);
  vector<F> line(w * CH);
  for (int y = h - 1; y >= 0; y--) { // (its top row first)
    fill(line.begin(), line.end(), 0.f);
    for (int j = 0; j < ss; j++) for (int x = 0; x < X; x++) {
      size_t o = (size_t)(y * ss + j) * X + x; if (!hit[o]) continue;
      F *l = &line[(x / ss) * CH]; V c = col[o] * (acc[o] * (1 / total) + V{.05f, .05f, .05f});
      int p = dot(nor[o], nor[o]) > 20 ? 5 : 0;
      l[p] += c.x; l[p + 1] += c.y; l[p + 2] += c.z; l[3] += clampf(hy[o] / H, 0, 1); l[4] += 1; if (p) l[8] += 1;
    }
    for (int x = 0; x < w; x++) {
      F *l = &line[x * CH], n = l[4], b = l[8], g = n - b;
      for (int i = 0; i < 3; i++) { if (g > 0) l[i] /= g; if (b > 0) l[5 + i] /= b; }
      if (n > 0) l[3] /= n;
      l[4] /= ss * ss; l[8] /= ss * ss;
    }
    fwrite(line.data(), 4, line.size(), f);
  }
  fclose(f);
  fprintf(stderr, "%s: %zu triangles\n", kind.c_str(), T.size());
}
