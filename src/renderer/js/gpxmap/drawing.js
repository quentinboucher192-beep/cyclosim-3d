// A GPX being drawn: points put by the rider, and the way between two of them (by the
// roads, or straight). A leg holds all its positions, both ends included.
const R = 6371008.8, RAD = Math.PI / 180;
export const metres = (a, b) => {
  const x = (b[1] - a[1]) * RAD * Math.cos(((a[0] + b[0]) / 2) * RAD), y = (b[0] - a[0]) * RAD;
  return Math.hypot(x, y) * R;
};
const STEP = 25; // m between two positions, so that the altitude follows the ground
const FAR = 400; // m: a road further away than this is not the one that was meant

export function dense(pts, step = STEP) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(metres(a, b) / step));
    for (let k = 1; k <= n; k++) out.push(k === n ? b : [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] != null && b[2] != null ? a[2] + ((b[2] - a[2]) * k) / n : null]);
  }
  return out;
}

// The altitudes are those of the ground: over a long tunnel the road would climb the
// hill. A cliff at each end (22 m in 100 m, no road does that) and the same height on
// both sides: between them, it goes straight. The rest, Route does it for every GPX.
const LONGEST = 2500, CLIFF = 22;
export function throughHills(pts) {
  if (pts.some((p) => p[2] == null)) return pts;
  const m = [0], out = pts.map((p) => [...p]);
  for (let i = 1; i < pts.length; i++) m.push(m[i - 1] + metres(pts[i - 1], pts[i]));
  const cliff = (i, dir) => {
    let k = i;
    while (k + dir >= 0 && k + dir < pts.length && Math.abs(m[k + dir] - m[i]) <= 101) k += dir;
    return k !== i && pts[k][2] - pts[i][2] > CLIFF && (pts[i + dir][2] - pts[i][2]) / Math.max(5, Math.abs(m[i + dir] - m[i])) > 0.15;
  };
  for (let a = 0; a < pts.length - 1; a++) {
    if (!cliff(a, 1)) continue;
    let b = a + 1;
    while (b + 1 < pts.length && m[b + 1] - m[a] < LONGEST) b++;
    while (m[b] - m[a] > 100 && !(cliff(b, -1) && Math.abs(pts[b][2] - pts[a][2]) / (m[b] - m[a]) < 0.07)) b--;
    if (m[b] - m[a] <= 100) continue;
    for (let i = a + 1; i < b; i++) out[i][2] = pts[a][2] + ((pts[b][2] - pts[a][2]) * (m[i] - m[a])) / (m[b] - m[a]);
    a = b;
  }
  return out;
}

export class Drawing {
  /** find(a, b) -> [[lat, lon], …] by the roads, or null; heights(pts) -> altitudes */
  constructor({ find, heights, changed = () => {} }) {
    Object.assign(this, { find, heights, changed, anchors: [], legs: [], past: [], waiting: 0, line: Promise.resolve(), from: null, name: '', straight: 0 });
  }

  get points() {
    if (!this.legs.length) return this.anchors.map((a) => [...a]);
    return this.legs.flatMap((l, i) => (i ? l.slice(1) : l));
  }

  // One change after the other: each needs the ends the one before gave
  _do(fn) {
    this.waiting++;
    this.changed();
    const run = this.line.then(async () => {
      const was = { anchors: this.anchors, legs: this.legs };
      this.anchors = [...was.anchors];
      this.legs = [...was.legs];
      try {
        if ((await fn()) === false) Object.assign(this, was);
        else this.past = [...this.past.slice(-49), was];
      } catch (e) {
        Object.assign(this, was);
        throw e;
      }
    }).finally(() => {
      this.waiting--;
      this.changed();
    });
    this.line = run.catch(() => {});
    return run;
  }

  async _leg(a, b) {
    let way = null;
    if (metres(a, b) > 3) way = await this.find(a, b).catch(() => null);
    if (way && (way.length < 2 || metres(way[0], a) > FAR || metres(way[way.length - 1], b) > FAR)) way = null;
    if (!way) this.straight++;
    const pts = dense(way ? way.map((p) => [p[0], p[1], null]) : [[a[0], a[1], null], [b[0], b[1], null]]);
    const h = await this.heights(pts).catch(() => null);
    return throughHills(pts.map((p, i) => [p[0], p[1], h && h[i] != null ? h[i] : null]));
  }

  // The leg i made again from its two ends. An end that nothing else holds goes on the
  // road; the others are joined as they are.
  async _join(i) {
    const a = this.anchors[i], b = this.anchors[i + 1], l = await this._leg(a, b);
    if (i === 0) this.anchors[0] = l[0];
    else if (metres(l[0], a) > 0.5) l.unshift(a);
    if (i === this.anchors.length - 2) this.anchors[i + 1] = l[l.length - 1];
    else if (metres(l[l.length - 1], b) > 0.5) l.push(b);
    this.legs[i] = l;
  }

  add(lat, lon) {
    return this._do(async () => {
      this.anchors.push([lat, lon, null]);
      if (this.anchors.length > 1) await this._join(this.anchors.length - 2);
    });
  }

  move(i, lat, lon) {
    return this._do(async () => {
      if (!this.anchors[i]) return false;
      this.anchors[i] = [lat, lon, null];
      // (put on the road by the first of its two legs, the second starts from there)
      if (i > 0) {
        const l = await this._leg(this.anchors[i - 1], this.anchors[i]);
        if (i === 1) this.anchors[0] = l[0];
        else if (metres(l[0], this.anchors[i - 1]) > 0.5) l.unshift(this.anchors[i - 1]);
        this.anchors[i] = l[l.length - 1];
        this.legs[i - 1] = l;
      }
      if (i < this.anchors.length - 1) await this._join(i);
    });
  }

  // A new point on the track, at the position k of the leg i
  split(i, k) {
    return this._do(async () => {
      const l = this.legs[i];
      if (!l || k <= 0 || k >= l.length - 1) return false;
      this.anchors.splice(i + 1, 0, l[k]);
      this.legs.splice(i, 1, l.slice(0, k + 1), l.slice(k));
    });
  }

  remove(i) {
    return this._do(async () => {
      if (!this.anchors[i]) return false;
      const last = this.anchors.length - 1;
      this.anchors.splice(i, 1);
      if (last === 0) return;
      if (i === 0) this.legs.shift();
      else if (i === last) this.legs.pop();
      else {
        this.legs.splice(i, 1);
        await this._join(i - 1);
      }
    });
  }

  reverse() {
    return this._do(async () => {
      this.anchors.reverse();
      this.legs = this.legs.map((l) => [...l].reverse()).reverse();
    });
  }

  // Back to the start: by the roads, or by the same way
  close(same = false) {
    return this._do(async () => {
      if (this.anchors.length < 2) return false;
      if (same) {
        this.legs.push(...this.legs.map((l) => [...l].reverse()).reverse());
        this.anchors.push(...this.anchors.slice(0, -1).reverse());
        return;
      }
      if (metres(this.anchors[0], this.anchors[this.anchors.length - 1]) < 5) return false;
      const start = this.anchors[0];
      this.anchors.push(start);
      await this._join(this.anchors.length - 2);
      // (the loop ends where it starts)
      const l = this.legs[this.legs.length - 1];
      if (metres(l[l.length - 1], start) > 0.5) l.push(start);
      this.anchors[this.anchors.length - 1] = start;
    });
  }

  undo() {
    this.line = this.line.then(() => {
      const was = this.past.pop();
      if (was) Object.assign(this, was);
      this.changed();
    });
    return this.line;
  }

  // A route of the library: its own positions, and a point to hold every so often
  open(doc) {
    const pts = doc.points.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1], Number.isFinite(p[2]) ? p[2] : null]);
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += metres(pts[i - 1], pts[i]);
    const every = Math.max(300, total / 60);
    this.anchors = [pts[0]];
    this.legs = [];
    let at = 0, d = 0, left = total;
    for (let i = 1; i < pts.length; i++) {
      const m = metres(pts[i - 1], pts[i]);
      d += m;
      left -= m;
      if (i < pts.length - 1 && (d < every || left < every / 2)) continue;
      this.legs.push(pts.slice(at, i + 1));
      this.anchors.push(pts[i]);
      at = i;
      d = 0;
    }
    this.past = [];
    this.from = { id: doc.id, name: doc.name };
    this.name = `${doc.name} (modifié)`;
    this.changed();
  }
}
