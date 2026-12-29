// The rider's own segments on the road of a ride: where each of them begins
// and ends, and what he does on them while he rides. Pure computations.
import { boxHolds, boxOf, findPasses } from '../stats/segments.js';
import { climbCategory } from '../route/sections.js';

const STEP = 8; // m between two points of the road looked at

/**
 * The passages of a ride over segments, found on its road before riding it,
 * exactly like they are found in a saved ride (direction, laps, way back).
 * @param {RidePath} path
 * @param {{ seg, line }[]} list  summaries of the segments and their lines
 * @returns {{ seg, s0, s1 }[]}   distances of the ride (m), in riding order
 */
export function segmentsOnPath(path, list) {
  if (path.legs) return []; // (its road is decided while riding)
  const cycle = path.cycleLength;
  // laps without end: two of them, for a segment over the line between laps
  const L = path.infinite ? cycle * 2 : Math.min(path.total, 600000);
  const n = Math.floor(L / STEP) + 1;
  if (n < 5) return [];
  const S = { t: new Array(n), dist: new Array(n), speed: new Array(n).fill(STEP), lat: new Array(n), lon: new Array(n) };
  S.speed[0] = 0; // (a ride begins from a standstill: nothing was ridden before)
  const p = {}, loc = {};
  for (let i = 0; i < n; i++) {
    const s = Math.min(L, i * STEP);
    path.route.sample(path.locate(s, loc).d, p);
    const [lat, lon] = path.route.latLon(p.x, p.z);
    S.t[i] = i;
    S.dist[i] = s;
    S.lat[i] = lat;
    S.lon[i] = lon;
  }
  const box = boxOf(S.lat, S.lon);
  const out = [];
  for (const { seg, line } of list) {
    if (!line || !boxHolds(box, seg.box)) continue;
    for (const q of findPasses(line, S)) {
      const s0 = q.t0 * STEP, s1 = Math.min(q.t1 * STEP, path.infinite ? Infinity : path.total);
      if (path.infinite && s0 >= cycle) continue;
      out.push({ seg, s0: s0 < 1 ? 0 : s0, s1 });
    }
  }
  return out.sort((a, b) => a.s0 - b.s0);
}

// climb | descent | up | down | rolling | flat, as for the automatic sections
export function segmentKind({ avg, gain, loss, length }) {
  if (avg >= 2.5) return 'climb';
  if (avg <= -2.5) return 'descent';
  if (avg > 1.2) return 'up';
  if (avg < -1.2) return 'down';
  return (gain || 0) + (loss || 0) > Math.max(30, length / 80) ? 'rolling' : 'flat';
}
export const segmentCategory = (seg) => (seg.avg >= 2.5 ? climbCategory(seg.length, seg.avg) : null);

// What there is to beat: best W/kg and best time, maybe on two different days.
export function recordOf(seg) {
  const off = seg.off || [], E = (seg.efforts || []).filter((e) => e.sec > 0 && !off.some((a) => a.ride === e.ride && Math.abs(a.t0 - e.t0) < 5));
  if (!E.length) return null;
  const best = (v) => E.reduce((a, b) => (v(b) > v(a) ? b : a));
  const power = E.some((e) => e.wkg != null && !e.est) ? best((e) => (e.wkg == null || e.est ? -1 : e.wkg)) : null;
  return { power, time: best((e) => -e.sec), count: E.length };
}

export class SegmentWatch {
  /**
   * @param {{ seg, s0, s1 }[]} places
   * @param {number|null} cycle  length of a lap when they never end
   */
  constructor(places, cycle = null) {
    this.places = places;
    this.cycle = cycle;
    this.open = []; // passages in progress
  }

  // One step of the ride: from (s0, t0) to (s1, t1) at this power. Returns what
  // happened: [{ type: 'in' | 'out', place, sec, w }]
  step(s0, t0, s1, t1, power) {
    const events = [];
    if (!(s1 > s0) || !(t1 > t0)) {
      for (const o of this.open) this._add(o, t1 - t0, power);
      return events;
    }
    const at = (s) => t0 + ((s - s0) / (s1 - s0)) * (t1 - t0);
    for (const o of this.open.slice()) {
      const end = o.from + (o.place.s1 - o.place.s0);
      if (s1 < end) {
        this._add(o, t1 - t0, power);
        continue;
      }
      this._add(o, at(end) - t0, power);
      this.open.splice(this.open.indexOf(o), 1);
      if (o.sec > 0) events.push({ type: 'out', place: o.place, sec: o.sec, w: o.joules / o.sec, drafted: !!o.drafted });
    }
    for (const place of this.places) {
      const k = this.cycle ? Math.max(0, Math.floor((s1 - place.s0) / this.cycle)) : 0;
      const from = place.s0 + k * (this.cycle || 0);
      if (!(from <= s1 && (from > s0 || (from === 0 && s0 === 0)))) continue;
      const o = { place, from, sec: 0, joules: 0 };
      this._add(o, t1 - at(from), power);
      this.open.push(o);
      events.push({ type: 'in', place });
    }
    return events;
  }

  _add(o, dt, power) {
    if (!(dt > 0)) return;
    o.sec += dt;
    o.joules += dt * power;
  }

  // Somebody is in front: the passages in progress do not count
  shelter() {
    for (const o of this.open) o.drafted = true;
  }

  // The passage shown to the rider: the last one entered.
  get current() {
    return this.open[this.open.length - 1] || null;
  }
}
