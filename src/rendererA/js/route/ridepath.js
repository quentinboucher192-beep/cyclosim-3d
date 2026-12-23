// The path actually ridden on a route: whole route or a portion, once, in
// laps (back to the start of the portion) or out-and-back, N times or forever.
// Maps the ridden distance `s` to a position `d` on the route and a direction.

export class RidePath {
  constructor(route, opts = {}) {
    this.route = route;
    const start = Math.max(0, Math.min(route.length - 20, opts.start || 0));
    let end = opts.end == null ? route.length : Math.min(route.length, opts.end);
    if (end - start < 20) end = Math.min(route.length, start + 20);
    this.start = start;
    this.end = end;
    this.mode = opts.mode || 'once'; // once | loop | outback
    this.laps = this.mode === 'once' ? 1 : opts.laps === Infinity || opts.laps === 'inf' ? Infinity : Math.max(1, opts.laps | 0 || 1);
    this.legLength = end - start;
    this.cycleLength = this.mode === 'outback' ? 2 * this.legLength : this.legLength;
    this.total = this.laps === Infinity ? Infinity : this.cycleLength * this.laps;
    // In "loop" mode, going from the end of the portion back to its start is a
    // jump unless both points are close (closed circuit).
    const a = route.sample(start), b = route.sample(end);
    this.loopGap = Math.hypot(a.x - b.x, a.z - b.z);
    this.teleports = this.mode === 'loop' && this.loopGap > 30;
  }

  get infinite() {
    return this.total === Infinity;
  }

  // -> { d, dir, lap }
  locate(s, out = {}) {
    s = Math.max(0, s);
    if (!this.infinite) s = Math.min(s, this.total);
    const L = this.legLength;
    if (this.mode === 'once') {
      out.d = this.start + Math.min(s, L);
      out.dir = 1;
      out.lap = 1;
      return out;
    }
    let k = Math.floor(s / this.cycleLength);
    let r = s - k * this.cycleLength;
    if (!this.infinite && k >= this.laps) {
      k = this.laps - 1;
      r = this.cycleLength;
    }
    out.lap = k + 1;
    if (this.mode === 'loop') {
      out.d = this.start + r;
      out.dir = 1;
    } else if (r <= L) {
      out.d = this.start + r;
      out.dir = 1;
    } else {
      out.d = this.end - (r - L);
      out.dir = -1;
    }
    return out;
  }

  // Position / heading / signed gradient at ridden distance s.
  sample(s, out = {}) {
    const loc = this.locate(s, this._loc || (this._loc = {}));
    this.route.sample(loc.d, out);
    if (loc.dir < 0) {
      out.tx = -out.tx;
      out.tz = -out.tz;
      out.grade = -out.grade;
    }
    out.d = loc.d;
    out.dir = loc.dir;
    out.lap = loc.lap;
    return out;
  }

  gradeAt(s) {
    const loc = this.locate(s, this._loc2 || (this._loc2 = {}));
    return this.route.gradeAt(loc.d) * loc.dir;
  }

  elevationAt(s) {
    return this.route.elevationAt(this.locate(s, this._loc3 || (this._loc3 = {})).d);
  }

  // Length shown on profiles: whole ride, or one cycle when infinite.
  get displayLength() {
    return this.infinite ? this.cycleLength : this.total;
  }

  // Elevation profile of the ride (or one cycle) as {s[], e[], g[]}
  profile(points = 600) {
    const L = this.displayLength;
    const n = Math.max(2, Math.min(points, Math.ceil(L / this.route.ds) + 1));
    const s = new Float64Array(n), e = new Float64Array(n), g = new Float64Array(n);
    // gradient of a column: its average, on steps of 10 m at most
    const w = L / (n - 1), k = Math.max(1, Math.min(60, Math.ceil(w / 10)));
    for (let i = 0; i < n; i++) {
      s[i] = (L * i) / (n - 1);
      e[i] = this.elevationAt(s[i]);
      for (let q = 0; q < k; q++) g[i] += this.gradeAt(Math.max(0, Math.min(L, s[i] + ((q + 0.5) / k - 0.5) * w))) / k;
    }
    return { s, e, g, length: L };
  }

  // Does going from s0 to s1 cross a teleport point (loop mode lap change)?
  crossesTeleport(s0, s1) {
    if (!this.teleports) return false;
    return Math.floor(s0 / this.cycleLength) !== Math.floor(s1 / this.cycleLength) && s1 < this.total;
  }

  describe() {
    const km = (m) => (m / 1000).toFixed(1).replace('.', ',') + ' km';
    const portion = this.start > 1 || this.end < this.route.length - 1 ? ` (portion ${km(this.start)} → ${km(this.end)})` : '';
    const laps = this.laps === Infinity ? '∞' : this.laps;
    if (this.mode === 'once') return 'Parcours une fois' + portion;
    if (this.mode === 'loop') return `Boucle × ${laps}` + portion;
    return `Aller-retour × ${laps}` + portion;
  }
}
