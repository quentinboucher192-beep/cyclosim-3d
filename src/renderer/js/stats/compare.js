// Several passages over one segment, ridden again at the same time: where each of
// them is, so many seconds after the line that they all cross together, and what
// separates them at the same place of the road. Pure computations (no DOM, no
// storage).

const STAND = 1.5, GO = 1.5; // s: with nothing left in its ride, one stands still, then fades

const between = (v, a, b) => Math.max(a, Math.min(b, v));

export class Together {
  /**
   * @param {Array<{ replay, t0, sec }>} list replay: a Replay (screens/replay.js);
   *   t0, sec: the passage in it. The road is the one of the first of them.
   */
  constructor(list) {
    this.list = list.map(({ replay, t0, sec }) => {
      const a = replay.stateAt(t0), b = replay.stateAt(t0 + sec), long = Math.max(1, b.s - a.s);
      // its time at each place of the segment: a point for each of its samples
      const t = [0], u = [0];
      for (const v of replay.S.t) {
        if (v <= t0 || v >= t0 + sec) continue;
        t.push(v - t0);
        u.push(between((replay.stateAt(v).s - a.s) / long, u[u.length - 1], 1));
      }
      t.push(sec);
      u.push(1);
      return { replay, t0, sec, s: a.s, long, climbed: [a.ascent, b.ascent], t, u };
    });
    this.s0 = this.list[0].s;
    this.length = this.list[0].long;
  }

  /**
   * One of them, tau seconds after its line (before it: less than 0), as
   * Replay.stateAt says it, with
   *   s: its place on the road of the first one; u: in the segment (0 to 1, less
   *   before, more after); own: metres since its line; shown: 0 once it has gone
   */
  at(i, tau) {
    const p = this.list[i], v = p.t0 + tau, st = p.replay.stateAt(v), late = v - p.replay.duration;
    const own = st.s - p.s, u = own / p.long;
    // (before its first sample and after its last one, it stands there)
    if (late > 0 || v < 0) st.speed = st.power = st.cadence = 0;
    return { ...st, tau, own, u, s: this.s0 + u * this.length, shown: between(1 - (late - STAND) / GO, 0, 1) };
  }

  // Seconds after its line when it came to a place of the segment (0 to 1)
  timeAt(i, u) {
    const p = this.list[i];
    let lo = 0, hi = p.u.length - 1;
    while (hi - lo > 1) {
      const q = (lo + hi) >> 1;
      if (p.u[q] < u) lo = q;
      else hi = q;
    }
    const step = p.u[hi] - p.u[lo];
    return p.t[lo] + (step > 0 ? between((u - p.u[lo]) / step, 0, 1) : 0) * (p.t[hi] - p.t[lo]);
  }

  // What one lacks to another, `who`, at the place where that one is now: seconds,
  // less than 0 when it was there before. (Known for those behind too: the whole
  // passages are there.) At the end: what separates the two times.
  gap(i, who, tau) {
    const w = this.list[who];
    if (i === who || tau <= 0) return 0;
    if (tau >= w.sec) return this.list[i].sec - w.sec;
    return this.timeAt(i, between(this.at(who, tau).u, 0, 1)) - tau;
  }
}

// Jerseys of six passages: apart from one another for every kind of colour vision,
// and from the orange of the application. The fastest one wears the first.
const JERSEYS = ['#ffd23f', '#4aa8ff', '#14b8a6', '#f4f6fb', '#8b45f0', '#d6204a'], ORANGE = '#ff6a2b';
export const MOST = JERSEYS.length; // passages compared at once

const seen = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
};
// own: the jersey that the rider has chosen (the one that is followed wears it).
// The colour that looks most like it is not given to a ghost.
export function jerseys(own) {
  const o = seen(own), far = (c) => Math.hypot(...seen(c).map((v, i) => v - o[i]));
  const near = [ORANGE, ...JERSEYS].reduce((a, b) => (far(b) < far(a) ? b : a));
  return JERSEYS.map((c) => (c === near ? ORANGE : c));
}
