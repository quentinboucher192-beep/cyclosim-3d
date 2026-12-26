// The sounds of the place that are made, not recorded (js/audio/place.js): the wind of the
// speed, the leaves, the tyres, the rain, the water, the freewheel, the chain. All of it is
// noise that never comes back the same, in one small program on the thread of the sound:
// nothing is written nor thrown away there while one rides.
/* global sampleRate, AudioWorkletProcessor, registerProcessor */
//
// What it is told (a few times a second), one number each; it goes there little by little:
const V = 0, WIND = 1, LEAVES = 2, TYRES = 3, WET = 4, SNOW = 5, RAIN = 6, WOOD = 7, STREAM = 8, STREAM_AT = 9, FALL = 10, FALL_AT = 11, NEAR = 12, FREE = 13, CHAIN = 14, TURNS = 15, PUSH = 16;
const N = 17, B = 128, QUIET = 2e-5;
//            v  wind leav tyre wet snow rain wood strm at  fall at near free chai turn push
const SLOW = [0.5, 0.9, 1.4, 0.7, 1.2, 1.2, 1.3, 1.5, 0.9, 0.9, 0.9, 0.9, 0.9, 0.09, 0.5, 0.4, 0.4]; // (s)
const DROPS = 20, BUBBLES = 14;

class Place extends AudioWorkletProcessor {
  constructor({ processorOptions: o = {} } = {}) {
    super();
    this.goal = new Float32Array(N);
    this.now = new Float32Array(N);
    this.was = new Float32Array(N);
    this.ease = SLOW.map((s) => 1 - Math.exp(-B / (s * sampleRate)));
    this.seed = (o.seed || (Math.random() * 2 ** 31)) | 1;
    if (o.now) this.now.set(o.now), this.goal.set(o.now);
    this.port.onmessage = ({ data }) => {
      if (data === 'end') this.over = true;
      else this.goal.set(data);
    };
    this.L = new Float32Array(B);
    this.R = new Float32Array(B);
    // slow, uneven movements: [value, where it goes, how long until the next, speed]
    this.waves = Array.from({ length: 9 }, () => [1, 1, 0, 0]);
    this.f = new Float64Array(64); // (the memory of the filters)
    // the drops, then the bubbles: a small sound that dies away
    this.drop = Array.from({ length: DROPS }, () => ({ a: 0, y1: 0, y2: 0, c: 0, d: 0, l: 0, r: 0, left: 0 }));
    this.bubble = Array.from({ length: BUBBLES }, () => ({ a: 0, p: 0, w: 0, up: 1, d: 0, rise: 0, l: 0, r: 0 }));
    this.nd = this.nb = 0;
    // the freewheel: where the next click is, the ring of its teeth
    this.tooth = 0;
    this.at = 0;
    this.gap = 1;
    this.teeth = Float32Array.from({ length: 20 }, () => 0.75 + 0.4 * Math.abs(this.noise()));
    this.hit = 0;
    this.mesh = this.stroke = 0;
    this.grain = this.grainL = 0;
  }
  // -1 to 1
  noise() {
    let s = this.seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.seed = s;
    return s * 4.656612873077393e-10;
  }
  // The movement k, around 1: from 1 - deep to 1 + deep, another one every `long` s or so
  wave(k, deep, long) {
    const w = this.waves[k];
    w[2] -= B / sampleRate;
    if (w[2] <= 0) {
      w[1] = 1 + deep * this.noise();
      w[2] = long * (0.5 + Math.abs(this.noise()));
    }
    // (twice softened: no corner)
    const e = 1 - Math.exp(-B / (0.45 * long * sampleRate));
    w[3] += (w[1] - w[3]) * e;
    return (w[0] += (w[3] - w[0]) * e);
  }

  process(_, [out]) {
    if (this.over) return false;
    const { now, was, goal, ease, L, R } = this;
    let any = 0;
    for (let i = 0; i < N; i++) {
      was[i] = now[i];
      now[i] += (goal[i] - now[i]) * ease[i];
    }
    for (let q = 0; q < LOUD.length; q++) any = Math.max(any, now[LOUD[q]], was[LOUD[q]], goal[LOUD[q]]);
    if (any < QUIET) return true; // (what goes out is silent already)
    L.fill(0);
    R.fill(0);
    if (now[WIND] + was[WIND] > QUIET) this._wind();
    if (now[LEAVES] + was[LEAVES] > QUIET) this._leaves();
    if (now[TYRES] + was[TYRES] > QUIET) this._tyres();
    if (now[RAIN] + was[RAIN] > QUIET) this._rain();
    if (now[STREAM] + was[STREAM] > QUIET) this._stream();
    if (now[FALL] + was[FALL] > QUIET) this._fall();
    if (now[FREE] + was[FREE] > QUIET || this.hit > 1e-4) this._free();
    if (now[CHAIN] + was[CHAIN] > QUIET) this._chain();
    const l = out[0], r = out[1] || out[0];
    for (let i = 0; i < l.length; i++) {
      // (never over the top, whatever comes together: rounded there, untouched below)
      let x = L[i], y = R[i];
      if (x > 0.5 || x < -0.5) x = Math.sign(x) * (0.5 + 0.27 * Math.tanh((Math.abs(x) - 0.5) / 0.27));
      if (y > 0.5 || y < -0.5) y = Math.sign(y) * (0.5 + 0.27 * Math.tanh((Math.abs(y) - 0.5) / 0.27));
      l[i] = x;
      r[i] = y;
    }
    return true;
  }

  // In the ears of who rides: a deep, uneven breath that rises and clears up with the speed
  _wind() {
    const { L, R, f, now, was } = this, k = 6.2831853 / sampleRate, v = Math.min(24, now[V]);
    const lo = 1 - Math.exp(-k * (110 + 16 * v)), cut = 1 - Math.exp(-k * 55), hi = 1 - Math.exp(-k * (420 + 55 * v)), under = 1 - Math.exp(-k * (260 + 25 * v));
    const both = this.wave(0, 0.42, 1.1), a = both * this.wave(1, 0.2, 0.35), b = both * this.wave(2, 0.2, 0.35), air = 0.16 + 0.011 * v;
    let g = was[WIND] * 3.4;
    const dg = (now[WIND] * 3.4 - g) / B;
    let l1 = f[0], l2 = f[1], l3 = f[2], h1 = f[3], h2 = f[4], r1 = f[5], r2 = f[6], r3 = f[7], j1 = f[8], j2 = f[9], ga = f[10], gb = f[11];
    const da = (a - ga) / B, db = (b - gb) / B;
    for (let i = 0; i < B; i++) {
      const m = this.noise(), x = 0.75 * this.noise() + 0.45 * m, y = 0.75 * this.noise() + 0.45 * m;
      l1 += (x - l1) * lo;
      l2 += (l1 - l2) * lo;
      l3 += (l2 - l3) * cut;
      h1 += (x - h1) * hi;
      h2 += (h1 - h2) * under;
      r1 += (y - r1) * lo;
      r2 += (r1 - r2) * lo;
      r3 += (r2 - r3) * cut;
      j1 += (y - j1) * hi;
      j2 += (j1 - j2) * under;
      g += dg;
      ga += da;
      gb += db;
      L[i] += g * ga * (l2 - l3 + air * (h1 - h2));
      R[i] += g * gb * (r2 - r3 + air * (j1 - j2));
    }
    f.set([l1, l2, l3, h1, h2, r1, r2, r3, j1, j2, ga, gb]);
  }

  // The breeze in the trees: it swells and falls, higher than the wind of the speed
  _leaves() {
    const { L, R, f, now, was } = this, k = 6.2831853 / sampleRate, top = 1 - Math.exp(-k * 2600), low = 1 - Math.exp(-k * 700);
    const w = this.wave(3, 0.75, 2.7), a = w * w * this.wave(4, 0.25, 0.8), b = w * w * this.wave(5, 0.25, 0.8);
    let g = was[LEAVES] * 0.62, l1 = f[12], l2 = f[13], r1 = f[14], r2 = f[15], ga = f[16], gb = f[17];
    const dg = (now[LEAVES] * 0.62 - g) / B, da = (a - ga) / B, db = (b - gb) / B;
    for (let i = 0; i < B; i++) {
      l1 += (this.noise() - l1) * top;
      l2 += (l1 - l2) * low;
      r1 += (this.noise() - r1) * top;
      r2 += (r1 - r2) * low;
      g += dg;
      ga += da;
      gb += db;
      L[i] += g * ga * (l1 - l2);
      R[i] += g * gb * (r1 - r2);
    }
    f[12] = l1, f[13] = l2, f[14] = r1, f[15] = r2, f[16] = ga, f[17] = gb;
  }

  // Dry: a soft roll. Wet: a hiss over it. Snow: hushed, and it creaks
  _tyres() {
    const { L, R, f, now, was } = this, k = 6.2831853 / sampleRate, v = Math.min(24, now[V]), wet = now[WET] * (1 - 0.8 * now[SNOW]), snow = now[SNOW];
    const top = 1 - Math.exp(-k * (620 + 34 * v)), low = 1 - Math.exp(-k * (230 + 12 * v)), h1 = 1 - Math.exp(-k * 6800), h2 = 1 - Math.exp(-k * 2300), c1 = 1 - Math.exp(-k * 2100), c2 = 1 - Math.exp(-k * 420);
    const roll = (1 - 0.72 * snow) * 1.25 * this.wave(6, 0.22, 0.5), hiss = 0.05 + 0.62 * wet, crunch = 2.6 * snow, some = (60 + 26 * v) / sampleRate, die = Math.exp(-1 / (0.0035 * sampleRate));
    let g = was[TYRES], l1 = f[18], l2 = f[19], r1 = f[20], r2 = f[21], a1 = f[22], a2 = f[23], b1 = f[24], b2 = f[25], s1 = f[26], s2 = f[27], e = this.grain, el = this.grainL;
    const dg = (now[TYRES] - g) / B, whole = 1 - Math.exp(-1 / (0.0009 * sampleRate));
    for (let i = 0; i < B; i++) {
      const m = this.noise(), x = 0.5 * this.noise(), y = 0.5 * this.noise();
      l1 += (m + x - l1) * top;
      l2 += (l1 - l2) * low;
      r1 += (m + y - r1) * top;
      r2 += (r1 - r2) * low;
      a1 += (x - y * 0.3 - a1) * h1;
      a2 += (a1 - a2) * h2;
      b1 += (y - x * 0.3 - b1) * h1;
      b2 += (b1 - b2) * h2;
      let c = 0;
      if (crunch > 0.01) {
        const z = this.noise();
        // (grains of ice that give way, each of its own size)
        if (z > 1 - 2 * some) e = Math.min(1.4, e + 0.25 + 0.75 * Math.abs(x * 2) ** 3);
        e *= die;
        el += (e - el) * whole;
        s1 += (z * el - s1) * c1;
        s2 += (s1 - s2) * c2;
        c = crunch * (s1 - s2);
      }
      g += dg;
      L[i] += g * (roll * (l1 - l2) + hiss * (a1 - a2) + c);
      R[i] += g * (roll * (r1 - r2) + hiss * (b1 - b2) + c);
    }
    f[18] = l1, f[19] = l2, f[20] = r1, f[21] = r2, f[22] = a1, f[23] = a2, f[24] = b1, f[25] = b2, f[26] = s1, f[27] = s2;
    this.grain = e;
    this.grainL = el;
  }

  // A veil of rain far around, and the drops that fall close by: on the road, the helmet, the leaves
  _rain() {
    const { L, R, f, now, was, drop } = this, k = 6.2831853 / sampleRate, wood = now[WOOD], many = Math.min(1, now[RAIN] * 6);
    const top = 1 - Math.exp(-k * (4300 - 1700 * wood)), low = 1 - Math.exp(-k * (800 - 350 * wood)), both = this.wave(7, 0.22, 2.2);
    let g = was[RAIN], l1 = f[28], l2 = f[29], r1 = f[30], r2 = f[31], ga = f[32];
    const dg = (now[RAIN] - g) / B, da = (both - ga) / B;
    // (one block in a few has a drop, some have two)
    for (let n = 0; n < 3; n++) if (Math.abs(this.noise()) < (B / sampleRate) * (38 + 26 * wood) * many) this._drip(wood);
    for (let i = 0; i < B; i++) {
      l1 += (this.noise() - l1) * top;
      l2 += (l1 - l2) * low;
      r1 += (this.noise() - r1) * top;
      r2 += (r1 - r2) * low;
      g += dg;
      ga += da;
      L[i] += g * ga * 0.52 * (l1 - l2);
      R[i] += g * ga * 0.52 * (r1 - r2);
    }
    for (let j = 0; j < DROPS; j++) {
      const q = drop[j];
      if (q.left <= 0) continue;
      let { a, y1, y2 } = q;
      const { c, d, l, r } = q, z = was[RAIN];
      for (let i = 0; i < B; i++) {
        // (the splash itself, a millisecond of noise, rings in what it falls on)
        const y = a * this.noise() + c * y1 - d * y2;
        a *= 0.982;
        y2 = y1;
        y1 = y;
        L[i] += z * l * y;
        R[i] += z * r * y;
      }
      q.a = a;
      q.y1 = y1;
      q.y2 = y2;
      q.left -= B;
    }
    f[28] = l1, f[29] = l2, f[30] = r1, f[31] = r2, f[32] = ga;
  }
  _drip(wood) {
    const q = this.drop[(this.nd = (this.nd + 1) % DROPS)];
    if (q.left > 0) return;
    const kind = Math.abs(this.noise()), soft = kind < 0.12 + 0.6 * wood, hz = soft ? 500 + 1300 * Math.abs(this.noise()) : 1800 + 4200 * Math.abs(this.noise()), t = soft ? 0.0045 : 0.002;
    const e = Math.exp(-1 / (t * sampleRate)), big = Math.abs(this.noise()) ** 3, pan = this.noise();
    q.a = (soft ? 0.42 : 0.5) * (0.12 + 0.88 * big);
    q.y1 = q.y2 = 0;
    q.c = 2 * e * Math.cos((6.2831853 * hz) / sampleRate);
    q.d = e * e;
    q.l = Math.sqrt(0.5 - 0.42 * pan) * (1 - e) * (soft ? 9 : 6);
    q.r = Math.sqrt(0.5 + 0.42 * pan) * (1 - e) * (soft ? 9 : 6);
    q.left = Math.ceil((t * 12 + 0.004) * sampleRate);
  }

  // A torrent among its stones: three voices of the water that come and go, and bubbles
  _stream() {
    const { L, R, f, now, was, bubble } = this, k = 6.2831853 / sampleRate, near = now[NEAR], at = now[STREAM_AT];
    const t1 = 1 - Math.exp(-k * (900 + 5200 * near)), t2 = 1 - Math.exp(-k * 1500), t3 = 1 - Math.exp(-k * 520), t4 = 1 - Math.exp(-k * 190);
    const a = this.wave(8, 0.3, 0.28), hiss = 0.34 * (0.3 + 0.7 * near), l = Math.sqrt(0.5 - 0.4 * at) * 1.4, r = Math.sqrt(0.5 + 0.4 * at) * 1.4;
    let g = was[STREAM], l1 = f[33], l2 = f[34], l3 = f[35], l4 = f[36], r1 = f[37], r2 = f[38], r3 = f[39], r4 = f[40], ga = f[41];
    const dg = (now[STREAM] - g) / B, da = (a - ga) / B;
    for (let i = 0; i < B; i++) {
      const m = 0.4 * this.noise();
      l1 += (this.noise() + m - l1) * t1;
      l2 += (l1 - l2) * t2;
      l3 += (l2 - l3) * t3;
      l4 += (l3 - l4) * t4;
      r1 += (this.noise() + m - r1) * t1;
      r2 += (r1 - r2) * t2;
      r3 += (r2 - r3) * t3;
      r4 += (r3 - r4) * t4;
      g += dg;
      ga += da;
      L[i] += g * l * (hiss * (l1 - l2) + 0.8 * ga * (l2 - l3) + 0.75 * (l3 - l4));
      R[i] += g * r * (hiss * (r1 - r2) + 0.8 * (2 - ga) * (r2 - r3) + 0.75 * (r3 - r4));
    }
    f[33] = l1, f[34] = l2, f[35] = l3, f[36] = l4, f[37] = r1, f[38] = r2, f[39] = r3, f[40] = r4, f[41] = ga;
    if (Math.abs(this.noise()) < (B / sampleRate) * 42) {
      const q = bubble[(this.nb = (this.nb + 1) % BUBBLES)], hz = 380 + 1500 * Math.abs(this.noise()) ** 1.6, pan = Math.max(-1, Math.min(1, at + 0.5 * this.noise()));
      if (q.a < 6e-4) {
        q.a = 0.06 + 0.6 * Math.abs(this.noise()) ** 3;
        q.p = 0;
        q.w = (2 * hz) / sampleRate; // (in half turns)
        q.up = 1 + (0.15 + 0.9 * Math.abs(this.noise())) / (0.05 * sampleRate) * 0.35; // (it rises as it comes up)
        q.d = Math.exp(-1 / ((0.006 + 6 / hz) * sampleRate));
        q.rise = 0;
        q.l = Math.sqrt(0.5 - 0.42 * pan);
        q.r = Math.sqrt(0.5 + 0.42 * pan);
      }
    }
    const z = was[STREAM] * (0.25 + 0.75 * near), soon = 1 - Math.exp(-1 / (0.0012 * sampleRate));
    for (let j = 0; j < BUBBLES; j++) {
      const q = bubble[j];
      if (q.a < 6e-4) continue;
      let { a, w, p, rise } = q;
      const { d, up, l, r } = q;
      for (let i = 0; i < B; i++) {
        a *= d;
        w *= up;
        p += w;
        if (p > 1) p -= 2;
        rise += (a - rise) * soon;
        // (a sine, near enough)
        let y = 4 * p * (1 - (p < 0 ? -p : p));
        y = z * rise * (y + 0.225 * (y * (y < 0 ? -y : y) - y));
        L[i] += l * y;
        R[i] += r * y;
      }
      q.a = w > 0.38 ? 0 : a;
      q.w = w;
      q.p = p;
      q.rise = rise;
    }
  }

  // A waterfall: wide and deep, almost still
  _fall() {
    const { L, R, f, now, was } = this, k = 6.2831853 / sampleRate, near = now[NEAR], at = now[FALL_AT];
    const t1 = 1 - Math.exp(-k * (700 + 3400 * near)), t2 = 1 - Math.exp(-k * 700), t3 = 1 - Math.exp(-k * 95), l = Math.sqrt(0.5 - 0.36 * at) * 1.4, r = Math.sqrt(0.5 + 0.36 * at) * 1.4;
    let g = was[FALL], l1 = f[42], l2 = f[43], l3 = f[44], r1 = f[45], r2 = f[46], r3 = f[47];
    const dg = (now[FALL] - g) / B, top = 0.4 + 0.25 * near;
    for (let i = 0; i < B; i++) {
      l1 += (this.noise() - l1) * t1;
      l2 += (l1 - l2) * t2;
      l3 += (l2 - l3) * t3;
      r1 += (this.noise() - r1) * t1;
      r2 += (r1 - r2) * t2;
      r3 += (r2 - r3) * t3;
      g += dg;
      L[i] += g * l * (top * (l1 - l2) + 1.5 * (l2 - l3));
      R[i] += g * r * (top * (r1 - r2) + 1.5 * (r2 - r3));
    }
    f[42] = l1, f[43] = l2, f[44] = l3, f[45] = r1, f[46] = r2, f[47] = r3;
  }

  // The pawls over the teeth of the ring: as many clicks as the wheel turns, no two alike
  _free() {
    const { L, R, f, now, was, teeth } = this, step = (now[V] / 2.105) * teeth.length / sampleRate;
    let g = was[FREE], a1 = f[48], a2 = f[49], b1 = f[50], b2 = f[51], c1 = f[52], c2 = f[53], { at, hit } = this;
    const dg = (now[FREE] - g) / B, die = Math.exp(-1 / (0.00045 * sampleRate));
    for (let i = 0; i < B; i++) {
      at += step;
      if (at >= this.gap) {
        at -= this.gap;
        this.gap = 1 + 0.05 * this.noise();
        this.tooth = (this.tooth + 1) % teeth.length;
        hit = teeth[this.tooth] * (0.82 + 0.3 * Math.abs(this.noise()));
      }
      const x = hit * this.noise();
      hit *= die;
      const a = 0.36 * x + MODE[0] * a1 - MODE[1] * a2, b = 0.46 * x + MODE[2] * b1 - MODE[3] * b2, c = 0.42 * x + MODE[4] * c1 - MODE[5] * c2;
      a2 = a1, a1 = a, b2 = b1, b1 = b, c2 = c1, c1 = c;
      g += dg;
      const y = g * 0.16 * (a + b + c);
      L[i] += y * 0.94;
      R[i] += y * 1.06;
    }
    f[48] = a1, f[49] = a2, f[50] = b1, f[51] = b2, f[52] = c1, f[53] = c2;
    this.at = at;
    this.hit = hit;
  }

  // The chain on its teeth, heard a little when one pushes: with each stroke of the legs
  _chain() {
    const { L, R, f, now, was } = this, k = 6.2831853 / sampleRate, top = 1 - Math.exp(-k * 3900), low = 1 - Math.exp(-k * 1700), turn = now[TURNS] / 60 / sampleRate;
    let g = was[CHAIN], l1 = f[54], l2 = f[55], l3 = f[56], { mesh, stroke } = this;
    const dg = (now[CHAIN] - g) / B, push = 0.35 + 0.5 * now[PUSH];
    for (let i = 0; i < B; i++) {
      mesh += turn * 50;
      if (mesh >= 1) mesh -= 1;
      stroke += turn * 2;
      if (stroke >= 1) stroke -= 1;
      // (a parabola instead of a cosine: 0 to 1 and back)
      const t = 4 * mesh * (1 - mesh), s = 4 * stroke * (1 - stroke);
      l1 += (this.noise() - l1) * top;
      l2 += (l1 - l2) * low;
      l3 += (l2 - l3) * low;
      g += dg;
      const y = g * (l1 - l2 + 0.5 * (l2 - l3)) * (0.3 + 0.7 * t * t * t) * (1 - push + push * s * s);
      L[i] += y;
      R[i] += y;
    }
    f[54] = l1, f[55] = l2, f[56] = l3;
    this.mesh = mesh;
    this.stroke = stroke;
  }
}
const LOUD = [WIND, LEAVES, TYRES, RAIN, STREAM, FALL, FREE, CHAIN];
// (three small modes of the hub, short: how high, how long)
const MODE = Float64Array.from([[1600, 0.0008], [3300, 0.0006], [5400, 0.00042]].flatMap(([hz, t]) => [2 * Math.exp(-1 / (t * sampleRate)) * Math.cos((6.2831853 * hz) / sampleRate), Math.exp(-2 / (t * sampleRate))]));
registerProcessor('place', Place);
