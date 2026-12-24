// The path actually ridden on a route: whole route or a portion, once, in
// laps (back to the start of the portion) or out-and-back, N times or forever.
// Maps the ridden distance `s` to a position `d` on the route and a direction.

export class RidePath {
  constructor(route, opts = {}) {
    this.route = route;
    if (opts.mode === 'seance') return void this._session(opts);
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

  // A session laid on the route (workout/onroute.js): one stretch after the other,
  // each of them again and again until the next one is entered. While riding, only
  // the clock of the session says when that is; a saved ride knows where it was.
  // legs: { start, end, to (m of the route), s0 (m ridden when it was entered), step }
  _session({ legs, total = null }) {
    this.mode = 'seance';
    this.legs = legs.map((q) => ({ ...q }));
    this.laps = 1;
    this.done = total != null;
    this.now = this.done ? this.legs.length - 1 : 0;
    this.total = this.done ? total : Infinity;
    const last = this.legs[this.legs.length - 1];
    this.cycleLength = this.done ? total : Math.max(1000, last.s0 + last.end - last.start);
    this.legLength = this.cycleLength;
    this.loopGap = 0;
    this.teleports = false;
    this._range();
  }

  _range() {
    const L = this.done ? this.legs : [this.legs[this.now]];
    this.start = Math.min(...L.map((q) => q.start));
    this.end = Math.max(...L.map((q) => (this.done ? q.end : q.to)));
  }

  // The stretch number k begins at the ridden distance s (t: s since the start)
  enter(k, s, t) {
    // (those that were skipped have no length)
    for (let i = this.now + 1; i <= k; i++) Object.assign(this.legs[i], { s0: s, t: Math.round(t) });
    this.now = k;
    this._range();
  }

  // As it was in a ride that is taken up again: places = [[s0, t] of each stretch entered]
  back(places) {
    places.forEach(([s0, t], i) => this.legs[i] && Object.assign(this.legs[i], { s0, t }));
    this.now = Math.max(0, Math.min(this.legs.length, places.length) - 1);
    this._range();
  }

  legOfStep(i) {
    return this.legs.findLastIndex((q) => q.step <= i);
  }

  // How far on the stretch, and its own profile
  along(s) {
    return this.locate(s, this._loc4 || (this._loc4 = {})).d - this.legs[this._loc4.leg].start;
  }

  legProfile(points = 500) {
    const { start, to } = this.legs[this.now];
    return new RidePath(this.route, { start, end: to }).profile(points);
  }

  // The ridden distance at which the next jump comes
  nextCut(s) {
    if (!this.legs) return this.teleports ? (Math.floor(s / this.cycleLength) + 1) * this.cycleLength : this.total;
    const q = this.legs[this.locate(s, this._loc4 || (this._loc4 = {})).leg], len = q.end - q.start;
    return Math.min(this.total, q.s0 + (Math.floor((s - q.s0) / len) + 1) * len);
  }

  get infinite() {
    return this.total === Infinity;
  }

  // -> { d, dir, lap }
  locate(s, out = {}) {
    s = Math.max(0, s);
    if (!this.infinite) s = Math.min(s, this.total);
    if (this.legs) {
      let k = this.now;
      while (k > 0 && this.legs[k].s0 > s) k--;
      const q = this.legs[k], len = q.end - q.start, r = Math.max(0, s - q.s0);
      out.leg = k;
      out.turn = Math.floor(r / len);
      out.d = q.start + (r - out.turn * len);
      out.dir = 1;
      out.lap = 1;
      return out;
    }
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
    if (this.legs) {
      const a = this.locate(s0, {}), b = this.locate(s1, {});
      return (a.leg !== b.leg || a.turn !== b.turn) && this.apart(a.d, b.d);
    }
    if (!this.teleports) return false;
    return Math.floor(s0 / this.cycleLength) !== Math.floor(s1 / this.cycleLength) && s1 < this.total;
  }

  apart(d0, d1) {
    const a = this.route.sample(d0), b = this.route.sample(d1);
    return Math.hypot(a.x - b.x, a.z - b.z) > 30;
  }

  describe() {
    if (this.legs) return `Séance posée sur le parcours · ${this.legs.length} portion${this.legs.length > 1 ? 's' : ''}`;
    const km = (m) => (m / 1000).toFixed(1).replace('.', ',') + ' km';
    const portion = this.start > 1 || this.end < this.route.length - 1 ? ` (portion ${km(this.start)} → ${km(this.end)})` : '';
    const laps = this.laps === Infinity ? '∞' : this.laps;
    if (this.mode === 'once') return 'Parcours une fois' + portion;
    if (this.mode === 'loop') return `Boucle × ${laps}` + portion;
    return `Aller-retour × ${laps}` + portion;
  }
}
