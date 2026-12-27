// The reserve of the rider: what can be spent above the threshold before having to slow
// down, and how it comes back below (critical power and W′; the way it empties and fills is
// the differential model of Froncioni, Clarke and Skiba). An estimate, never a measure.
import { counts } from './palmares.js';

const DAY = 86400000, TIMES = [120, 300, 480, 600, 900, 1200];

/** ftp (W), kg, metas: my rides -> { cp (W), w (J), own: worked out from my best efforts } */
export function batteryOf(ftp, kg, metas = [], now = Date.now()) {
  const F = Math.max(80, ftp || 200), usual = Math.min(26000, Math.max(9000, (kg || 70) * 240)), since = now - 90 * DAY;
  const list = metas.filter((m) => counts(m) && m.curve && +new Date(m.createdAt) >= since && +new Date(m.createdAt) <= now);
  // (work = cp × time + w, through the best efforts of the last three months)
  const pts = TIMES.map((t) => [t, list.reduce((a, m) => Math.max(a, m.curve[t] || 0), 0) * t]).filter((p) => p[1] > 0);
  if (pts.length >= 4) {
    const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
    const cp = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0), w = my - cp * mx;
    // (rides that were not ridden flat out give nothing sensible: the usual figures then)
    if (cp > F * 0.88 && cp < F * 1.12 && w > 6000 && w < 32000) return { cp: Math.round(Math.max(F * 0.94, Math.min(F * 1.05, cp))), w: Math.round(w), own: true };
  }
  return { cp: Math.round(F * 0.98), w: Math.round(usual), own: false };
}

export class Battery {
  constructor({ cp, w }) {
    Object.assign(this, { cp, w, left: w, low: 1 });
  }
  // power (W) during dt (s) -> what is left, 0 to 1
  step(power, dt = 1) {
    const p = power > 0 ? power : 0;
    if (p > this.cp) this.left = Math.max(0, this.left - (p - this.cp) * dt);
    else this.left = this.w - (this.w - this.left) * Math.exp((-(this.cp - p) * dt) / this.w);
    const s = this.left / this.w;
    if (s < this.low) this.low = s;
    return s;
  }
  get share() {
    return this.left / this.w;
  }
  // at this power: seconds before it is empty (> 0), or before it is full again (< 0); 0 near the threshold
  time(power) {
    if (power > this.cp * 1.02) return this.left / (power - this.cp);
    if (power < this.cp * 0.98 && this.share < 0.95) return (Math.log(0.05 / (1 - this.share)) * this.w) / (this.cp - Math.max(0, power));
    return 0;
  }
}
// The whole ride, second by second (0 to 100)
export function reserveOf(power, b) {
  const q = new Battery(b);
  return Array.from(power, (p) => q.step(p) * 100);
}
