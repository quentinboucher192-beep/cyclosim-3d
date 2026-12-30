// How one rides among real people. Each rider decides for oneself, on one's own computer,
// where to go on the lane, and tells the others: all the screens show the same thing.
//   - in the wheel of the one in front, as long as one's own watts would not go faster than
//     them alone in the wind; then one moves out to the left and goes past;
//   - never through somebody: who comes from behind moves aside, or waits when there is no room;
//   - a few people ride one behind the other. In a large group the second one comes beside
//     the first, when strong enough for the wind: then the others follow two by two.
// Nothing here ever makes anybody go faster: it only takes away speed. Pure computations.
import { LEVEL, REACH, WHEEL, draftOf, mates, savedAt } from './draft.js';

const BODY = 1.75, SIDE = 0.8; // m: two bikes closer than that, along and across, touch each other
const FILES = [[0], [-0.42, 0.42], [-0.85, 0, 0.85]];
const STEP = 0.07, SPEED = 0.75; // m; m/s from one side to the other
const EASY = 1.3; // m/s², how hard one slows down behind a wheel

export class Pack {
  constructor(x = 0) {
    this.x = x;
    this.want = x;
    this.past = false; // going past those in front
    this.sure = 0; // for how long I could (s)
    this.mean = null; // my watts over some ten seconds
    this.pace = new Map(); // how each of the others speeds up: k -> [m/s, m/s²]
    this.out = null;
  }

  // Watts that hold this speed; under 0 when one must brake
  static watts(phys, v, grade, altitude, save) {
    return (phys.force(v, grade, altitude, save) * v) / phys.eff;
  }

  /**
   * @param {number} dt
   * @param {{ k, s, v, w, phys, grade, altitude, riding }} me  w: my watts, over some seconds
   * @param {object[]} others  see draft.js; x: metres to the right of the middle of the lane
   * @param {{ left, right }} room  what there is on each side of it (m)
   * @returns what draftOf() says, and hold: { gap, v } the wheel I am in, need: watts that keep
   *   me there, alone: the same without anybody; null when nobody is around
   */
  step(dt, me, others, room = {}) {
    const { s, v } = me, right = Math.max(0.3, room.right ?? 1.1), left = Math.max(0.3, room.left ?? 1.6);
    const there = others.filter((r) => r.state !== 3 && r.shown != null && !r.jumped && Math.abs(r.shown - s) < 25);
    if (!there.length || !me.riding) {
      this.past = false;
      this.sure = 0;
      this.want = me.riding ? 0 : this._start(me, there, left, right);
      this._go(dt);
      return (this.out = null);
    }
    const near = mates(s, others), d = draftOf(s, others, this.x), ahead = near.filter((r) => r.shown - s > LEVEL).sort((a, b) => a.shown - b.shown);
    this.mean = this.mean === null ? me.w : this.mean + (me.w - this.mean) * (1 - Math.exp(-dt / 8));
    for (const r of near) {
      const p = this.pace.get(r.k) || [r.v, 0], q = 1 - Math.exp(-dt / 0.8), was = p[0];
      p[0] += (r.v - p[0]) * q;
      p[1] += ((dt ? (p[0] - was) / dt : 0) - p[1]) * (1 - Math.exp(-dt / 1.5));
      this.pace.set(r.k, p);
    }
    // ---- the group: no hole of more than eight metres
    let many = 1, front = s;
    for (const r of ahead) if (r.shown - front < 8) (many++, (front = r.shown));
    let back = s;
    for (const r of near.filter((q) => q.shown <= s + LEVEL).sort((a, b) => b.shown - a.shown)) if (back - r.shown < 8) (many++, (back = r.shown));
    const files = FILES[many <= 4 ? 0 : many <= 14 || right < 0.95 ? 1 : 2];
    // ---- whose wheel: in my own line
    const line = (c) => ahead.find((r) => Math.abs((r.x || 0) - c) < 0.41 && r.shown - s > 1) || null;
    let wheel = line(this.want);
    // ---- faster than them, alone in the wind? For two seconds: past them
    const first = ahead.find((r) => r.shown - s < 7) || null;
    if (first) {
      // (what they need to speed up as well; a sprint is seen at once, a few watts more only after a while)
      const cost = Pack.watts(me.phys, first.v, me.grade, me.altitude, 0) + (me.phys.inertialMass * Math.max(0, this.pace.get(first.k)[1]) * first.v) / me.phys.eff;
      const more = this.mean - cost, now = me.w - cost, sprint = now > Math.max(60, 0.3 * me.w);
      if (sprint || more > Math.max(12, 0.07 * this.mean)) this.sure = Math.min(6, this.sure + dt * (sprint ? 3 : 1));
      else if (more < 4) this.sure = Math.max(0, this.sure - dt * (more < -8 ? 4 : 1.5));
      if (!this.past && this.sure > 4) this.past = true;
      else if (this.past && this.sure <= 0) this.past = false;
    } else (this.past = false), (this.sure = 0);
    // ---- where on the lane
    const free = (x, from, to) => !there.some((r) => r.shown - s > from && r.shown - s < to && Math.abs((r.x || 0) - x) < SIDE - 0.05);
    let home = files.reduce((a, c) => (Math.abs(c - this.want) < Math.abs(a - this.want) ? c : a), files[0]);
    let up = false;
    if (!this.past && many >= 7 && first && first.shown - s < 5 && ahead.filter((r) => r.shown - s < 9).length === 1 && this.mean > Pack.watts(me.phys, first.v, me.grade, me.altitude, 0) * 0.98) {
      const c = files.reduce((a, q) => (Math.abs(q - (first.x || 0)) > Math.abs(a - (first.x || 0)) ? q : a), files[0]);
      if (free(c, -BODY, first.shown - s + BODY)) (home = c), (up = true);
    }
    if (!up && !this.past && files.length > 1 && line(home)) {
      // (a shorter line beside mine: I go up in it, behind its last one)
      const at = (c) => (line(c) ? line(c).shown : -1e9), mine = at(home);
      for (const c of files) if (Math.abs(c - home) > 0.1 && at(c) > at(home) + 1.2 && at(c) > mine + 1.2 && at(c) - s < 14 && free(c, -BODY, BODY)) (home = c), (up = true);
    }
    const cost = (x) => {
      let n = 0.5 * Math.abs(x - this.want) + 0.9 * Math.abs(x - (this.past ? -0.4 : home));
      for (const r of there) {
        const gap = r.shown - s, near = Math.max(0, SIDE + 0.03 - Math.abs((r.x || 0) - x));
        if (!near) continue;
        // (going past, or closing fast on somebody: earlier. Else I slow down behind their wheel)
        const fast = v - r.v - 1.2, long = this.past || r.state !== 1 ? 6 : BODY + Math.max(0, Math.min(5, fast * 2));
        if (gap > LEVEL ? gap < long : gap > -BODY) n += 30 * near * near * (gap < -LEVEL ? 0.12 : gap <= LEVEL && r.k > me.k ? 0.3 : 1) + (gap > 0 ? 0.4 : 0);
      }
      return this.past ? n : n - (up ? 1.5 : 9) * savedAt(s, x, ahead);
    };
    // (after a start all over the road: back to the lane when there is a place, not before)
    const L = Math.min(this.x, -Math.min(left + (this.past ? 0.8 : -0.15), 2.6)), was = cost(this.want);
    let best = this.want, least = was - 0.12;
    for (let x = L; x <= right + 1e-6; x += STEP) {
      const n = cost(x);
      if (n < least) (least = n), (best = x);
    }
    this.want = Math.max(L, Math.min(right, best));
    this._go(dt);
    wheel = this.past ? null : line(this.want);
    // ---- behind a wheel, or behind the first ones of a group when nobody is in my line
    let hold = wheel && wheel.shown - s < 9 ? { gap: wheel.shown - s, v: wheel.v, keep: WHEEL } : null;
    // (somebody I would touch, and no room beside: I wait)
    for (const r of there) {
      const gap = r.shown - s;
      if (r.state !== 1 || Math.abs((r.x || 0) - this.x) > SIDE - 0.22 || gap > BODY || gap < -LEVEL || (gap <= LEVEL && r.k > me.k)) continue;
      if (!hold || gap < hold.gap) hold = { gap, v: r.v, keep: WHEEL };
    }
    const lead = wheel || first, at = lead ? lead.v : v, save = lead && lead.shown - s < REACH ? savedAt(wheel ? Math.min(s, wheel.shown - WHEEL) : s, this.want, ahead) : 0;
    const w = (q) => Math.max(0, Math.round(Pack.watts(me.phys, at, me.grade, me.altitude, q)));
    return (this.out = d && { ...d, many, hold, past: this.past, need: w(save), alone: w(0) });
  }

  // Before the start: side by side
  _start(me, there, left, right) {
    const row = [...there.filter((r) => Math.abs(r.shown - me.s) < BODY).map((r) => r.k), me.k].sort((a, b) => a - b), n = row.length;
    if (n < 2) return 0;
    const wide = Math.min(SIDE + 0.1, (left + right + 1.4) / (n - 1));
    return Math.max(-left - 1.4, Math.min(right, right - wide * (n - 1 - row.indexOf(me.k))) + (n < 5 ? -right + (wide * (n - 1)) / 2 : 0));
  }

  _go(dt) {
    const to = this.want - this.x;
    this.x += Math.sign(to) * Math.min(Math.abs(to), Math.min(SPEED, 0.12 + 1.6 * Math.abs(to)) * dt);
  }
}

// The speed one keeps behind a wheel: never more than v
export function held(v, hold, age, dt) {
  if (!hold) return v;
  const gap = hold.gap + (hold.v - v) * age, most = Math.max(0, hold.v + 0.9 * (gap - hold.keep));
  return v > most ? Math.max(most, v - EASY * dt) : v;
}
