// Where the rider is among the portions of his ride, lap after lap, and which
// banner he sees. Pure logic: the screen is in portionhud.js.

export class PortionWatch {
  /**
   * @param {object[]} list  portionsOnPath(): the portions of one cycle
   * @param {number} cycle   one lap, or one way out and back (m)
   * @param {number} total   the whole ride (Infinity: laps without end)
   */
  constructor(list, cycle, total) {
    this.list = list;
    this.cycle = cycle;
    this.total = total;
  }

  // { cur, left, next, to }: the portion ridden (the last one entered when some
  // overlap) and the metres left in it; the next one and the metres before it.
  at(s) {
    const { list, cycle, total } = this;
    const last = total === Infinity ? Infinity : Math.max(0, Math.round(total / cycle) - 1);
    const lap = Math.min(last, Math.floor(Math.max(0, s) / cycle));
    const r = Math.min(cycle - 0.01, Math.max(0, s) - lap * cycle);
    let cur = null, next = null, to = 0;
    for (const q of list) {
      if (q.start <= r) {
        if (r < q.end) cur = q;
      } else if (!next) (next = q), (to = q.start - r);
    }
    if (!next && lap < last && list.length) (next = list[0]), (to = cycle - r + next.start);
    return { cur, left: cur ? cur.end - r : 0, next, to };
  }

  // The portions whose start is passed from s0 to s1: [{ portion, at }]. Not
  // the ones that a ride enters in their middle.
  passed(s0, s1) {
    const out = [];
    if (!(s1 > s0)) return out;
    for (const portion of this.list) {
      if (!portion.entry) continue;
      const at = portion.start + Math.max(0, Math.floor((s1 - portion.start) / this.cycle)) * this.cycle;
      if (at <= s1 && at < this.total - 1 && (at > s0 || (at === 0 && s0 === 0))) out.push({ portion, at });
    }
    return out.sort((a, b) => a.at - b.at);
  }
}

// Metres before the start of the next segment (watch: a SegmentWatch, or null
// while the segments are being read).
export function segmentAhead(watch, s) {
  if (!watch) return Infinity;
  const { places, cycle } = watch, r = cycle ? s % cycle : s;
  return Math.min(Infinity, ...places.map((p) => (p.s0 > r ? p.s0 - r : p.s0 - r + (cycle || Infinity))));
}

const NEAR = 60; // m, two starts closer than that are the same place
const LATE = 400; // m, a portion is not announced any more after that
const SHORT = 4; // s, a banner replaced sooner than that was not read

/**
 * One banner at a time in the middle of the screen. What happens on the rider's
 * own segments comes first and at once; a portion that starts at the same place
 * joins it as a second line, any other one waits for its turn.
 */
export class BannerDesk {
  /**
   * @param {(what: { segment: object|null, portions: object[] }, seconds: number) => void} show
   * @param {{ watch: PortionWatch, segmentAhead?: (s: number) => number }} opts
   *   segmentAhead(s): metres before the start of the next segment
   */
  constructor(show, { watch, segmentAhead: ahead = () => Infinity }) {
    this.show = show;
    this.watch = watch;
    this.segmentAhead = ahead;
    this.waiting = []; // portions passed, not shown yet: [{ portion, at }]
    this.told = []; // starts already announced, with a segment just before them
    this.early = null; // a segment that began while another message was shown
    this.now = null; // what is on the screen: { segment, portions, since, until, at }
    this.held = 0; // the middle of the screen is taken until then
  }

  // Another message is in the middle of the screen until this time (s).
  hold(until) {
    this.held = Math.max(this.held, until);
  }

  _put(t, s, segment, portions, seconds) {
    this.now = { segment, portions, since: t, until: t + seconds, at: s };
    this.show({ segment, portions: portions.map((w) => w.portion) }, seconds);
  }

  // A segment begins or ends: { seconds, … }, whatever the screen needs to draw it.
  segment(t, s, segment) {
    if (t < this.held) {
      this.early = segment;
      return;
    }
    const join = [], old = this.now;
    if (old && !old.segment && t < old.until && (t - old.since < SHORT || s - old.at <= NEAR)) join.push(...old.portions);
    join.push(...this.waiting.filter((w) => s - w.at <= NEAR));
    this.waiting = this.waiting.filter((w) => s - w.at > NEAR);
    // the portion that starts just after it, before it is reached
    const { next, to } = this.watch.at(s);
    if (next && to > 0 && to <= NEAR && next.banner && next.entry) {
      const at = s + to;
      this.told.push(at);
      join.push({ portion: next, at });
    }
    this._put(t, s, segment, join.slice(0, 2), segment.seconds + (join.length ? 1.5 : 0));
  }

  // One step of the ride, from s0 to s at the time t (s, never going back).
  step(t, s0, s) {
    for (const w of this.watch.passed(s0, s)) {
      if (!w.portion.banner) continue;
      const told = this.told.findIndex((at) => Math.abs(at - w.at) < 2);
      if (told >= 0) {
        this.told.splice(told, 1);
        continue;
      }
      const on = this.now;
      if (on && on.segment && t < on.until && w.at - on.at <= NEAR && on.portions.length < 2) {
        // the segment that begins here was drawn an instant ago
        on.portions.push(w);
        this.show({ segment: on.segment, portions: on.portions.map((q) => q.portion) }, on.until - t);
      } else this.waiting.push(w);
    }
    if (t < this.held) return;
    if (this.early) {
      const segment = this.early;
      this.early = null;
      this.segment(t, s, segment);
    }
    if (!this.waiting.length || (this.now && t < this.now.until)) return;
    // a portion left behind, or nearly over, is not worth a banner any more
    this.waiting = this.waiting.filter((w) => s - w.at < Math.min(LATE, 0.7 * (w.portion.end - w.portion.start)));
    const first = this.waiting[0];
    if (!first || this.segmentAhead(s) <= NEAR) return;
    const join = this.waiting.filter((w) => w.at - first.at <= NEAR).slice(0, 2);
    this.waiting = this.waiting.filter((w) => !join.includes(w));
    this._put(t, s, null, join, 8);
  }
}
