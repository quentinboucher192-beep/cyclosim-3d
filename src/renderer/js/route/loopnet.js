// The roads read from the IGN (main/roadnet.js) made into a network to look for loops in:
// crossings, and between two crossings one road with its length, its climbing and what it
// costs to ride it (a big road costs more than its length, a small numbered one does not).
const RAD = Math.PI / 180, KY = 111195;
export const WIDE = 0.25, HIGH = 0.2; // degrees: the squares of main/roadnet.js
const REACH = 0.13, ROUND = (km) => (km > 120 ? 0.14 : 0.17); // of the distance: how far the middle of a loop is from the start, and what is around it

// The squares where loops of `km` may go, their middle on one of these sides (degrees from
// the north): ['x_y', …], the nearest first
export function squaresFor([lat, lon], km, sides) {
  const kx = KY * Math.cos(lat * RAD), out = new Map(), r = km * 1000 * ROUND(km);
  for (const a of sides) {
    const x = lon * kx + Math.sin(a * RAD) * km * 1000 * REACH, y = lat * KY + Math.cos(a * RAD) * km * 1000 * REACH;
    for (let i = Math.floor((x - r) / kx / WIDE); i <= Math.floor((x + r) / kx / WIDE); i++) for (let k = Math.floor((y - r) / KY / HIGH); k <= Math.floor((y + r) / KY / HIGH); k++) {
      // (the nearest point of the square to the middle)
      const dx = Math.max(i * WIDE * kx - x, 0, x - (i + 1) * WIDE * kx), dy = Math.max(k * HIGH * KY - y, 0, y - (k + 1) * HIGH * KY);
      if (Math.hypot(dx, dy) < r) out.set(`${i}_${k}`, Math.hypot((i + 0.5) * WIDE * kx - lon * kx, (k + 0.5) * HIGH * KY - lat * KY));
    }
  }
  return [...out].sort((a, b) => a[1] - b[1]).map((q) => q[0]);
}
export const nearKey = ([lat, lon]) => `d_${Math.round(lat * 100)}_${Math.round(lon * 100)}`;

// What a road costs, for one of its metres; Infinity: never. [id, importance, width, number, nature, way, town, km/h, level, winter]
function costOf([, imp, width, num, nature, , town, speed, level], long) {
  if (nature === 2 && speed >= 70) return Infinity; // (two carriageways and fast: often forbidden to bikes)
  if (nature === 1 && speed > 82) return Infinity;
  let k = { 2: 3.2, 3: 1.12, 4: 1, 5: 1.35 }[imp] || 3.2;
  if (/^[NA]/.test(num)) k = Math.max(k, 3.2);
  if (nature === 2) k *= imp === 2 ? 1.2 : 2;
  if (nature === 4) k *= 2;
  if (!num && nature !== 3) k *= 1.15;
  if (width && width < 45) k *= 1.25;
  else if (width && width < 50) k *= 1.08;
  if (town) k *= 1.2;
  if (level < 0 && long > 250) k *= 4; // (a long tunnel)
  return k;
}

// The climbing of altitudes in decimetres, without the small bumps
export function climbOf(z, h = 20) {
  let up = 0, ref = null;
  for (const v of z) {
    if (v < -1000) continue;
    if (ref === null) ref = v;
    else if (v > ref + h) (up += v - ref), (ref = v);
    else if (v < ref - h) ref = v;
  }
  return up / 10;
}

export class Net {
  // winter: the passes that close then are left out
  constructor([lat, lon], { winter = false } = {}) {
    Object.assign(this, { lat, lon, winter, ids: new Set(), nodes: new Map(), X: [], Y: [], raw: [], closed: 0 });
    this.kx = KY * Math.cos(lat * RAD) / 1e6;
    this.ky = KY / 1e6;
    this.ox = Math.round(lon * 1e6);
    this.oy = Math.round(lat * 1e6);
  }

  _node(x, y) {
    const k = x * 2e8 + y, had = this.nodes.get(k);
    if (had !== undefined) return had;
    this.nodes.set(k, this.X.length);
    this.X.push((x - this.ox) * this.kx);
    this.Y.push((y - this.oy) * this.ky);
    return this.X.length - 1;
  }

  add(rows) {
    for (const r of rows) {
      if (this.ids.has(r[0])) continue;
      this.ids.add(r[0]);
      if (r[9] && this.winter) {
        this.closed++;
        continue;
      }
      const d = r[10], n = d.length / 3, pts = new Int32Array(d.length);
      let long = 0;
      for (let i = 0; i < d.length; i++) pts[i] = d[i] + (i > 2 ? pts[i - 3] : 0);
      for (let i = 1; i < n; i++) long += Math.hypot((pts[3 * i] - pts[3 * i - 3]) * this.kx, (pts[3 * i + 1] - pts[3 * i - 2]) * this.ky);
      const k = costOf(r, long);
      if (!Number.isFinite(k) || !(long > 0)) continue;
      const a = this._node(pts[0], pts[1]), b = this._node(pts[3 * n - 3], pts[3 * n - 2]);
      this.raw.push({ a, b, long, cost: k * long, pts: [pts], turned: [false], fwd: r[5] >= 0, back: r[5] <= 0, big: r[1] === 2 || k >= 3.2 ? long : 0, thin: (r[2] && r[2] < 45) || (r[1] === 5 && !r[3]) ? long : 0, town: r[6] ? long : 0, known: !!r[3] && (r[1] === 3 || r[1] === 4), round: r[4] === 3 });
    }
  }

  // Roads that follow each other without a crossing become one: ten times fewer to look at
  build(keep = []) {
    const n = this.X.length, at = Array.from({ length: n }, () => []), stay = new Set(keep), E = this.raw.slice();
    E.forEach((e, i) => (at[e.a].push(i), at[e.b].push(i)));
    for (let v = 0; v < n; v++) {
      if (at[v].length !== 2 || stay.has(v)) continue;
      const [i, k] = at[v], p = E[i], q = E[k];
      if (i === k || p.a === p.b || q.a === q.b) continue;
      const pf = p.b === v, qf = q.a === v, a = pf ? p.a : p.b, b = qf ? q.b : q.a;
      if (a === b) continue;
      const fwd = (pf ? p.fwd : p.back) && (qf ? q.fwd : q.back), back = (pf ? p.back : p.fwd) && (qf ? q.back : q.fwd);
      const one = (e, f) => (f ? [e.pts, e.turned] : [e.pts.slice().reverse(), e.turned.slice().reverse().map((t) => !t)]), [pp, pt] = one(p, pf), [qp, qt] = one(q, qf);
      const e = { a, b, long: p.long + q.long, cost: p.cost + q.cost, pts: pp.concat(qp), turned: pt.concat(qt), fwd, back, big: p.big + q.big, thin: p.thin + q.thin, town: p.town + q.town, known: p.known || q.known, round: p.round && q.round };
      E[i] = e;
      E[k] = null;
      at[v] = [];
      at[b] = at[b].map((j) => (j === k ? i : j));
    }
    this.E = E.filter((e) => e && (e.fwd || e.back));
    // the ways out of each crossing, one after the other in flat lists
    const deg = new Int32Array(n + 1);
    for (const e of this.E) (e.fwd && deg[e.a + 1]++), e.back && deg[e.b + 1]++;
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    const put = deg.slice(), m = deg[n];
    Object.assign(this, { from: deg, to: new Int32Array(m), edge: new Int32Array(m), price: new Float64Array(m), size: n, degree: new Uint8Array(n), known: new Uint8Array(n) });
    this.E.forEach((e, i) => {
      const go = (u, v, back) => {
        const p = put[u]++;
        this.to[p] = v;
        this.edge[p] = i * 2 + back; // (even: as it is written, odd: the other way)
        this.price[p] = e.cost;
      };
      if (e.fwd) go(e.a, e.b, 0);
      if (e.back) go(e.b, e.a, 1);
      for (const v of [e.a, e.b]) (this.degree[v] = Math.min(250, this.degree[v] + 1)), e.known && (this.known[v] = 1);
    });
    this.raw = [];
    return this;
  }

  // The cheapest ways from (or to, back) a crossing, no further than `most`
  reach(s, most, back = false) {
    if (back && !this.rfrom) this._reverse();
    const [from, to, edge, price] = back ? [this.rfrom, this.rto, this.redge, this.rprice] : [this.from, this.to, this.edge, this.price];
    const D = new Float64Array(this.size).fill(Infinity), P = new Int32Array(this.size).fill(-1), V = new Int32Array(this.size), heap = [], cost = [];
    const push = (c, v) => {
      let i = heap.length;
      while (i) {
        const p = (i - 1) >> 1;
        if (cost[p] <= c) break;
        (heap[i] = heap[p]), (cost[i] = cost[p]), (i = p);
      }
      (heap[i] = v), (cost[i] = c);
    };
    D[s] = 0;
    push(0, s);
    while (heap.length) {
      const u = heap[0], c = cost[0], lv = heap.pop(), lc = cost.pop();
      if (heap.length) {
        let i = 0;
        for (;;) {
          let k = 2 * i + 1;
          if (k >= heap.length) break;
          if (k + 1 < heap.length && cost[k + 1] < cost[k]) k++;
          if (cost[k] >= lc) break;
          (heap[i] = heap[k]), (cost[i] = cost[k]), (i = k);
        }
        (heap[i] = lv), (cost[i] = lc);
      }
      if (c > D[u] || c > most) continue;
      for (let p = from[u]; p < from[u + 1]; p++) {
        const v = to[p], d = c + price[p];
        if (d < D[v]) (D[v] = d), (P[v] = edge[p]), (V[v] = u), push(d, v);
      }
    }
    return { D, P, V };
  }

  _reverse() {
    const deg = new Int32Array(this.size + 1), m = this.to.length;
    for (let p = 0; p < m; p++) deg[this.to[p] + 1]++;
    for (let i = 0; i < this.size; i++) deg[i + 1] += deg[i];
    const put = deg.slice();
    Object.assign(this, { rfrom: deg, rto: new Int32Array(m), redge: new Int32Array(m), rprice: new Float64Array(m) });
    for (let u = 0; u < this.size; u++) for (let p = this.from[u]; p < this.from[u + 1]; p++) {
      const q = put[this.to[p]]++;
      (this.rto[q] = u), (this.redge[q] = this.edge[p]), (this.rprice[q] = this.price[p]);
    }
  }

  // The positions of a way (its roads in order): flat [x, y, z, …], millionths of a degree and decimetres
  line(way) {
    const out = [];
    for (const w of way) {
      const e = this.E[w >> 1], odd = w & 1, n = e.pts.length;
      for (let i = 0; i < n; i++) {
        const j = odd ? n - 1 - i : i, p = e.pts[j], turned = e.turned[j] !== !!odd, m = p.length / 3;
        for (let k = out.length ? 1 : 0; k < m; k++) {
          const t = 3 * (turned ? m - 1 - k : k);
          out.push(p[t], p[t + 1], p[t + 2]);
        }
      }
    }
    return out;
  }

  points(way) {
    const l = this.line(way), out = [];
    for (let i = 0; i < l.length; i += 3) out.push([l[i + 1] / 1e6, l[i] / 1e6, l[i + 2] > -1000 ? l[i + 2] / 10 : null]);
    return out;
  }
}
