// Riding against the passages of friends: where each of them is on the road of
// this ride, and by how much one is ahead. A rival starts when the rider goes by
// the start of the segment. Pure computations.
import { segmentsOnPath } from './segmentwatch.js';
import { placeOn, timeAt } from '../cloud/trace.js';

const GONE = 4; // s: how long one stays there once the segment is over

export class Rivals {
  // list: [{ name, shirt, seg: { id, name, box }, line, track: { step, d }, sec }]
  constructor(path, list) {
    this.cycle = path.infinite ? path.cycleLength : null;
    this.all = list.map((r) => ({ ...r, len: r.track.d[r.track.d.length - 1], places: segmentsOnPath(path, [{ seg: r.seg, line: r.line }]), on: null }));
    this.clock = 0;
  }
  get some() {
    return this.all.some((r) => r.places.length);
  }

  // One step of the ride, from (s0, t0) to (s1, t1).
  // -> [{ type: 'in' | 'out', rival, gap }] gap: seconds ahead of that one (+) or behind
  step(s0, t0, s1, t1) {
    const out = [];
    if (!(t1 > t0)) return out;
    const when = (s) => (s1 > s0 ? t0 + ((s - s0) / (s1 - s0)) * (t1 - t0) : t1);
    for (const r of this.all) {
      const o = r.on;
      if (o && !o.done && s1 >= o.to - 0.5) { // (the last metre of a ride)
        o.done = when(o.to);
        o.gap = r.sec - (o.done - o.t);
        out.push({ type: 'out', rival: r, gap: o.gap });
      }
      for (const p of r.places) {
        const k = this.cycle ? Math.max(0, Math.floor((s1 - p.s0) / this.cycle)) : 0, from = p.s0 + k * (this.cycle || 0);
        if (!(from <= s1 && (from > s0 || (from === 0 && s0 === 0 && !(o && o.from === 0))))) continue;
        r.on = { from, to: from + (p.s1 - p.s0), t: Math.max(t0, when(from)), done: 0, gap: 0 };
        out.push({ type: 'in', rival: r });
      }
    }
    return out;
  }

  // Where they are at this moment of the ride, for the picture: [{ s, v, shown }]
  at(t) {
    return this.all.map((r) => {
      const o = r.on;
      if (!o) return { s: 0, v: 0, shown: 0 };
      const e = t - o.t, p = placeOn(r.track, r.sec, e), over = Math.max(r.sec, o.done ? o.done - o.t : 0);
      return { s: o.from + (p.d / r.len) * (o.to - o.from), v: p.v, shown: Math.max(0, Math.min(1, GONE - (e - over))) };
    });
  }

  // Seconds ahead of each of them (+) at this place of the ride; null: not started
  gaps(s, t) {
    return this.all.map((r) => {
      const o = r.on;
      if (!o) return null;
      return o.done ? (t - o.done < 60 ? o.gap : null) : timeAt(r.track, r.sec, ((s - o.from) / (o.to - o.from)) * r.len) - (t - o.t);
    });
  }
}
