// Loops looked for on a network of roads (loopnet.js): crossings spread around the start,
// the good ways between them, and a chain of a few of these changed again and again
// (simulated annealing) until it has the distance, the climbing and the side wished.
import { climbOf } from './loopnet.js';
import { climbRange, judge, riddenTwice } from './loopjudge.js';
import { Route } from './route.js';

const RAD = Math.PI / 180, MOST = 190, FAR = 0.17, PART = 180; // crossings, share of the distance between two of them, ms of work in one go
const TILT = 0.85; // (the cosine from which a loop is on the right side)

// Numbers by chance that can be had again
export function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The crossing where the loops start: the nearest one from which one can go everywhere and
// come back (a street with one way only may lead nowhere). Before net.build().
// -> { node, away (m) } or null
export function startOf(net) {
  const n = net.X.length, out = Array.from({ length: n }, () => []), home = Array.from({ length: n }, () => []), hubs = [];
  for (const e of net.raw) {
    if (e.fwd) out[e.a].push(e.b), home[e.b].push(e.a);
    if (e.back) out[e.b].push(e.a), home[e.a].push(e.b);
    if (e.known) hubs.push(e.a);
  }
  const walk = (from, ways) => {
    const seen = new Uint8Array(n), todo = [from];
    seen[from] = 1;
    while (todo.length) for (const v of ways[todo.pop()]) if (!seen[v]) (seen[v] = 1), todo.push(v);
    return seen;
  };
  let main = null, most = 0;
  // (one of these few is on the main part, unless there is none)
  for (let i = 0; i < 12 && hubs.length && most < n * 0.6; i++) {
    const hub = hubs[Math.floor((hubs.length * (i + 0.5)) / 12)];
    if (main && main[hub]) continue;
    const a = walk(hub, out), b = walk(hub, home), both = a.map((v, k) => v & b[k]), size = both.reduce((m, v) => m + v, 0);
    if (size > most) (most = size), (main = both);
  }
  let node = -1, away = Infinity;
  for (let i = 0; main && i < n; i++) {
    const d = Math.hypot(net.X[i], net.Y[i]);
    if (main[i] && d < away) (away = d), (node = i);
  }
  return node < 0 ? null : { node, away };
}

export class Finder {
  constructor(net, start, { random = Math.random, pause = async () => {}, stopped = () => false } = {}) {
    Object.assign(this, { net, start, random, pause, stopped, ways: new Map(), taken: new Set(), measured: 0, tries: 0 });
  }

  // The crossings for loops of km with their middle on these sides
  async spread(km, sides) {
    const { net, start, random } = this, { X, Y } = net, m = km * 1000, ok = [];
    const mids = sides.map((a) => [X[start] + Math.sin(a * RAD) * m * 0.13, Y[start] + Math.cos(a * RAD) * m * 0.13]);
    const out = net.reach(start, m), home = net.reach(start, m, true);
    for (let i = 0; i < net.size; i++) {
      if (net.degree[i] < 3 || !net.known[i] || !Number.isFinite(out.D[i]) || !Number.isFinite(home.D[i])) continue;
      const d = Math.hypot(X[i] - X[start], Y[i] - Y[start]);
      if (d > m * 0.02 && mids.some(([x, y]) => Math.hypot(X[i] - x, Y[i] - y) < m * 0.18)) ok.push(i);
    }
    for (let i = ok.length - 1; i > 0; i--) {
      const k = Math.floor(random() * (i + 1));
      [ok[i], ok[k]] = [ok[k], ok[i]];
    }
    // (as far from each other as needed for them to be everywhere)
    let list = [];
    for (let gap = m * 0.03; gap > m * 0.012 && list.length < MOST * 0.75; gap *= 0.8) {
      list = [];
      for (const i of ok) if (list.length < MOST && list.every((k) => Math.hypot(X[i] - X[k], Y[i] - Y[k]) > gap)) list.push(i);
    }
    this.km = km;
    this.trees = new Map();
    this.ways.clear();
    let t = Date.now();
    for (const a of [start, ...list]) {
      this.trees.set(a, net.reach(a, m * FAR * 2.4));
      if (Date.now() - t > PART) {
        await this.pause();
        if (this.stopped()) return 0;
        t = Date.now();
      }
    }
    const near = (a, b, f) => a !== b && Math.hypot(X[a] - X[b], Y[a] - Y[b]) < m * f && Number.isFinite(this.trees.get(a).D[b]);
    for (let i = 0; i < 4; i++) list = list.filter((a) => list.filter((b) => near(a, b, FAR) && near(b, a, FAR)).length >= 4);
    this.next = new Map(list.map((a) => [a, list.filter((b) => near(a, b, FAR) && near(b, a, FAR))]));
    this.first = list.filter((a) => near(start, a, FAR * 1.3));
    this.home = new Set(list.filter((a) => near(a, start, FAR * 1.3)));
    this.list = list;
    return list.length;
  }

  // The way from one crossing to another, with all that counts in it; null: there is none
  way(a, b) {
    const k = a * 1e7 + b, had = this.ways.get(k);
    if (had !== undefined) return had;
    const { net } = this, tree = this.trees.get(a);
    let w = null;
    if (a !== b && tree && Number.isFinite(tree.D[b])) {
      const path = [];
      for (let v = b; v !== a; v = tree.V[v]) path.push(tree.P[v]);
      path.reverse();
      w = { a, b, path, cost: tree.D[b], long: 0, big: 0, thin: 0, town: 0, turns: 0, mx: 0, my: 0 };
      const line = net.line(path), z = [], x = [], y = [];
      for (let i = 0; i < line.length; i += 3) x.push((line[i] - net.ox) * net.kx), y.push((line[i + 1] - net.oy) * net.ky), z.push(line[i + 2]);
      for (let i = 1; i < x.length; i++) {
        const l = Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
        (w.long += l), (w.mx += (l * (x[i] + x[i - 1])) / 2), (w.my += (l * (y[i] + y[i - 1])) / 2);
      }
      w.up = climbOf(z);
      w.out = this._side(path[0], true);
      w.in = this._side(path[path.length - 1], false);
      path.forEach((p, i) => {
        const e = net.E[p >> 1];
        (w.big += e.big), (w.thin += e.thin), (w.town += e.town);
        if (!i) return;
        const d = net.E[path[i - 1] >> 1];
        if (e.town && d.town && !e.round && !d.round && net.degree[p & 1 ? e.b : e.a] > 2 && cos(this._side(path[i - 1], false), this._side(p, true)) < 0.64) w.turns++;
      });
    }
    this.ways.set(k, w);
    return w;
  }

  // Where a road goes to at its beginning (or at its end): [x, y], over about 30 m
  _side(p, first) {
    const l = this.net.line([p]), n = l.length / 3, { kx, ky } = this.net;
    let i = first ? 0 : n - 1, d = 0;
    const o = i, step = first ? 1 : -1;
    while (i + step >= 0 && i + step < n && d < 30) (d += Math.hypot((l[3 * (i + step)] - l[3 * i]) * kx, (l[3 * (i + step) + 1] - l[3 * i + 1]) * ky)), (i += step);
    return [(l[3 * i] - l[3 * o]) * kx * step, (l[3 * i + 1] - l[3 * o + 1]) * ky * step];
  }

  // What a chain of crossings costs: 0 would be perfect
  score(q, want) {
    const n = 100000 / want.m;
    let long = 0, cost = 0, up = 0, big = 0, thin = 0, town = 0, turns = 0, mx = 0, my = 0, twice = 0, old = 0, sharp = 0, knots = 0, last = null;
    if (!this.seen) (this.seen = new Int32Array(this.net.E.length)), (this.been = new Int32Array(this.net.size)), (this.mark = 0);
    const mark = ++this.mark;
    for (let i = 1; i < q.length; i++) {
      const w = this.way(q[i - 1], q[i]);
      if (!w) return null;
      (long += w.long), (cost += w.cost), (up += w.up), (big += w.big), (thin += w.thin), (town += w.town), (turns += w.turns), (mx += w.mx), (my += w.my);
      if (last && cos(last.in, w.out) < -0.55) sharp++;
      if (i > 1) {
        // (a point that goes far away and comes back beside itself)
        const { X, Y } = this.net, [a, b, c] = [q[i - 2], q[i - 1], q[i]], k = cos([X[b] - X[a], Y[b] - Y[a]], [X[c] - X[b], Y[c] - Y[b]]);
        if (k < -0.2) sharp += (-0.2 - k) * 0.7;
      }
      last = w;
      for (const p of w.path) {
        const e = p >> 1, end = p & 1 ? this.net.E[e].a : this.net.E[e].b;
        // (a crossing it goes through again: it ties a knot)
        if (this.been[end] === mark && end !== this.start) knots++;
        this.been[end] = mark;
        if (this.seen[e] === mark) twice += this.net.E[e].long;
        else {
          this.seen[e] = mark;
          if (this.taken.has(e)) old += this.net.E[e].long;
        }
      }
    }
    const off = Math.abs(long - want.m) / 1000 * n, X = this.net.X[this.start], Y = this.net.Y[this.start], cx = mx / long - X, cy = my / long - Y, h = Math.hypot(cx, cy) || 1;
    const side = want.side === null ? 0 : Math.max(0, TILT - (cx * Math.sin(want.side * RAD) + cy * Math.cos(want.side * RAD)) / h) * want.hold + Math.max(0, 0.09 - h / want.m) * want.hold * 3;
    const k = n / 1000, miss = (Math.max(0, want.lo - up) + Math.max(0, up - want.hi)) * n;
    const v = off * 2.2 + Math.max(0, off - 2) * 8 + miss * 0.3 + Math.min(miss, 120) * 0.35 + Math.abs(up - want.aim) * n * 0.03 + twice * k * 14 + Math.max(0, twice / long - 0.04) * 1500 + thin * k * 1.1 + big * k * 5 + town * k * 0.8 + turns * n * 2 + (cost - long) * k * 0.7 + old * k * 2.4 + Math.max(0, old / long - 0.3) * 260 + 22 * sharp + Math.min(8, knots) * 2.5 + side + q.length * 0.4;
    return { v, long, up, twice, big, thin, town, turns, old, sharp };
  }

  // Chains changed by chance for `ms`: the best ones, cheapest first
  async search(want, ms, step = () => {}) {
    const { random, next, start } = this, any = (l) => l[Math.floor(random() * l.length)], best = new Map(), t0 = Date.now(), end = t0 + ms;
    if (!this.first.length || !this.home.size) return [];
    let part = t0;
    while (Date.now() < end) {
      const q = [start, any(this.first)];
      while (q.length < 5) q.push(any(next.get(q[q.length - 1])));
      for (let i = 0; i < 12 && !this.home.has(q[q.length - 1]); i++) {
        const l = next.get(q[q.length - 1]), far = (a) => Math.hypot(this.net.X[a] - this.net.X[start], this.net.Y[a] - this.net.Y[start]);
        q.push([0, 1, 2, 3].map(() => any(l)).sort((a, b) => far(a) - far(b))[0]);
      }
      q.push(start);
      let now = this.score(q, want), chain = q;
      if (!now) continue;
      for (let i = 0, heat = 25; i < 4200; i++) {
        heat = Math.max(0.3, heat * 0.9985);
        const r = chain.slice(), k = random(), j = 1 + Math.floor(random() * (r.length - 2));
        if (k < 0.55) r[j] = random() < 0.1 || r[j] === start ? any(this.list) : any(next.get(r[j]));
        else if (k < 0.75 && r.length < 13) r.splice(j, 0, any(next.get(r[j])));
        else if (k < 0.93 && r.length > 4) r.splice(j, 1);
        else {
          const m = 1 + Math.floor(random() * (r.length - 2)), a = Math.min(j, m), b = Math.max(j, m);
          r.splice(a, b - a + 1, ...r.slice(a, b + 1).reverse());
        }
        this.tries++;
        const got = this.score(r, want);
        if (got && (got.v < now.v || random() < Math.exp((now.v - got.v) / heat))) {
          (chain = r), (now = got);
          if (heat < 4) {
            const key = chain.join();
            if (!best.has(key)) best.set(key, { q: chain, ...now });
          }
        }
        if (!(i & 63) && Date.now() - part > PART) {
          step(Math.min(1, (Date.now() - t0) / ms));
          await this.pause();
          if (this.stopped()) return [];
          part = Date.now();
          if (part >= end) break;
        }
      }
      if (best.size > 4000) for (const [key] of [...best].sort((a, b) => a[1].v - b[1].v).slice(800)) best.delete(key);
    }
    return [...best.values()].sort((a, b) => a.v - b.v);
  }

  // The roads of a chain, without the ways into a dead end and back
  path(q) {
    const out = [];
    for (let i = 1; i < q.length; i++) for (const p of this.way(q[i - 1], q[i]).path) {
      if (out.length && out[out.length - 1] === (p ^ 1)) out.pop();
      else out.push(p);
    }
    return out;
  }

  // The real figures of a chain, those that the application will show
  measure(c, wish) {
    const path = this.path(c.q);
    if (path.length < 3) return null;
    const pts = this.net.points(path), route = new Route({ id: 'loop', name: '', points: pts }), sum = (k) => path.reduce((m, p) => m + this.net.E[p >> 1][k], 0) / 1000;
    const got = { pts, path, km: route.length / 1000, up: route.stats.ascent, twice: riddenTwice(pts), big: sum('big'), thin: sum('thin'), town: sum('town'), turns: c.turns, v: c.v, old: c.old / 1000 };
    this.measured++;
    return { ...got, route, alike: c.old > c.long * 0.42, judged: judge(got, wish) };
  }

  /**
   * One loop. wish: { km, climb }, side: degrees from the north or null, hold: how much the side counts.
   * -> what measure() gives, the best of all that were tried, or null
   */
  async loop(wish, side, hold, ms, step = () => {}) {
    const [lo, aim, hi] = climbRange(wish), m = wish.km * 1000;
    let f = 1, g = 1, best = null;
    // (one that is mostly on the roads of another is no other proposition)
    const better = (a, b) => !b || (a.alike !== b.alike ? b.alike : (a.judged.ok !== b.judged.ok ? a.judged.ok : a.judged.ok ? a.v < b.v : a.judged.miss < b.judged.miss));
    for (let turn = 0; turn < 2; turn++) {
      const inner = (hi - lo) * 0.12, all = await this.search({ m: m / g, lo: (lo + inner) / f, aim: aim / f, hi: (hi - inner) / f, side, hold }, turn ? ms * 0.45 : ms * 0.55, (p) => step(turn ? 0.55 + p * 0.45 : p * 0.55));
      if (this.stopped() || !all.length) return best;
      const tried = [];
      for (const c of all) {
        const s = new Set(this.path(c.q).map((p) => p >> 1));
        if (tried.some((o) => [...s].filter((e) => o.s.has(e)).length > s.size * 0.85)) continue;
        const got = this.measure(c, wish);
        await this.pause();
        if (this.stopped()) return best;
        if (!got) continue;
        tried.push({ s, up: got.up / Math.max(30, c.up), km: (got.km * 1000) / c.long });
        if (better(got, best)) best = got;
        if (tried.length >= 4) break;
      }
      if (best && best.judged.ok && !best.alike) break;
      if (!tried.length) break;
      // (the climbing counted here and the one of the application are not the same: put right)
      f = Math.max(0.6, Math.min(1.6, tried[0].up));
      g = Math.max(0.9, Math.min(1.1, tried[0].km));
    }
    return best;
  }

  // The roads of this track count against the next loops, but for those near the start
  take(pts) {
    const { X, Y, E, kx, ky, ox, oy } = this.net, s = this.start, on = new Set(pts.map((p) => Math.round(p[1] * 1e6) * 2e8 + Math.round(p[0] * 1e6)));
    E.forEach((e, i) => {
      // (both ends and the middle: the positions are the same to the millionth of a degree)
      const m = e.pts[e.pts.length >> 1], at = m.length > 6 ? 3 * (m.length / 6 | 0) : 0, x = (m[at] - ox) * kx, y = (m[at + 1] - oy) * ky;
      if (on.has(m[at] * 2e8 + m[at + 1]) && on.has(e.pts[0][0] * 2e8 + e.pts[0][1]) && Math.hypot(x - X[s], y - Y[s]) > this.km * 40) this.taken.add(i);
    });
  }
}
const cos = (a, b) => (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1);
