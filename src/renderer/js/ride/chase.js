// « L'échappée »: a bunch of the computer is after me. It has my weight and my bike, so
// its watts are the ones I need to stay ahead; they rise all the time, with sudden
// accelerations. How long do I hold? It speaks to the screen as the room of a ride does
// (cloud/live.js): ride/together.js shows it.
import { BikePhysics } from '../sim/physics.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtTime } from '../ui/format.js';
import { Peloton } from './peloton.js';

// [id, name, part of the threshold at the start, what comes on top each minute, about how long at one's limit]
export const CHASES = [
  ['short', 'Courte et violente', 0.72, 0.045, 'une dizaine de minutes'],
  ['normal', 'Classique', 0.68, 0.022, 'une vingtaine de minutes'],
  ['long', 'Longue haleine', 0.66, 0.007, 'environ une heure'],
];
const LEAD = 20, HELD = 20; // s: the head start; the bunch never loses me from sight more than that
const CLOSE = 7, SURGE = 12, MOST = 19.5; // s; s; m/s in the descents
const SHIRTS = ['#e8c41c', '#2f7fd0', '#d0303c', '#1fa35c', '#8a4fd0', '#f28c28'];

export class Chase {
  // me: { ftp, kg, bikeKg, cda, crr }
  constructor(path, { kind = 'normal', me, random = Math.random }) {
    this.path = path;
    this.me = me;
    this.random = random;
    [this.kind, , this.first, this.rise] = CHASES.find((c) => c[0] === kind) || CHASES[1];
    this.start(0);
  }
  // From where I am (m)
  start(mine) {
    const { kg, bikeKg, cda, crr } = this.me;
    this.bike = new BikePhysics({ riderKg: kg, bikeKg, cda, crr });
    Object.assign(this, { t: 0, rest: 0, s: mine, from: mine, mine, been: [[0, mine]], gap: LEAD, runs: false, caught: null, surge: 0, next: 100 + 50 * this.random(), w: 0, near: false });
  }
  get level() {
    const t = Math.max(0, this.t - LEAD);
    return this.first + (this.rise * t) / 60;
  }
  // the watts that keep me ahead
  get watts() {
    return Math.round(this.me.ftp * this.level * (this.t < this.surge ? 1.18 : 1));
  }
  // when I was at a place (s of the chase)
  _when(s) {
    const b = this.been;
    while (b.length > 2 && b[1][1] <= s) b.shift();
    const [t0, s0] = b[0], [t1, s1] = b[1] || b[0];
    return s1 > s0 ? t0 + (t1 - t0) * Math.max(0, Math.min(1, (s - s0) / (s1 - s0))) : t0;
  }
  // -> what has just happened: 'go', 'surge', 'close', 'free', 'caught'
  step(dt, mine) {
    const out = [], H = 0.1;
    this.rest += dt;
    while (this.rest >= H) {
      this.rest -= H;
      this.t += H;
      const s = (this.mine += (mine - this.mine) * Math.min(1, H / Math.max(H, this.rest + H)));
      if (this.t - this.been[this.been.length - 1][0] >= 0.5) this.been.push([this.t, s]);
      if (this.t < LEAD) {
        this.gap = LEAD;
        continue;
      }
      if (!this.runs) {
        this.runs = true;
        this.bike.v = 7;
        out.push('go');
      }
      if (this.caught === null && this.t > this.next) {
        this.surge = this.t + SURGE;
        this.next = this.t + 80 + 70 * this.random();
        out.push('surge');
      }
      const g = this.path.gradeAt(this.s), y = this.path.elevationAt(this.s);
      this.w = g < -4 ? Math.min(this.watts, this.me.ftp * 0.5) : this.watts;
      this.s += this.bike.step(H, this.w, g, y);
      if (this.bike.v > MOST) this.bike.v = Math.max(MOST, this.bike.v - 0.4 * H);
      if (this.caught !== null) continue;
      if (s - this.s <= 1.5) {
        this.caught = { sec: Math.round(this.t), dist: Math.round(s - this.from), level: Math.round(this.level * 100) };
        this.gap = 0;
        out.push('caught');
        continue;
      }
      this.gap = this.t - this._when(this.s);
      // too far behind: it is brought back where I was, out of sight
      if (this.gap > HELD) {
        const at = this.t - HELD, b = this.been, k = b.findIndex((q) => q[0] >= at);
        if (k > 0) this.s = Math.max(this.s, b[k][1]);
        this.gap = HELD;
      }
      if (this.gap < CLOSE !== this.near && (this.near ? this.gap > CLOSE + 4 : true)) out.push((this.near = !this.near) ? 'close' : 'free');
    }
    return out;
  }
  // stopped before being caught (the end of the road, or of the ride)
  result(won) {
    const c = this.caught || { sec: Math.round(this.t), dist: Math.round(this.mine - this.from), level: Math.round(this.level * 100) };
    return { kind: this.kind, ...c, won: !this.caught && won };
  }
}

/** best: my longest time (s) with this kind of chase, 0 for none; counts: it may be a record */
export function openChase(path, { kind, me, best = 0, many = 5, counts = true }) {
  const chase = new Chase(path, { kind, me }), others = new Peloton(), on = new EventTarget(), shirts = SHIRTS.slice(0, many);
  let clock = 1, was = 0, runs = false, go = Infinity, longest = null, record = false;
  const here = () => clock + (runs ? Math.min(1000, performance.now() - was) : 0);
  const news = () => others.take({ now: clock, all: shirts.map((_, i) => [i + 1, chase.runs ? chase.s - i * 1.3 : -9, chase.runs ? chase.bike.v : 0, 88 + i, chase.runs ? 1 : 0, clock, 0, 0]) }, clock);
  others.take({ you: 0, now: clock, who: shirts.map((c, i) => [i + 1, i ? '' : 'Peloton', c, null]) }, clock);
  news();
  const keep = (won) => {
    const r = chase.result(won);
    if (r.sec > LEAD && (!longest || r.sec > longest.sec)) longest = r;
  };
  const live = {
    chase, others, on, connected: true, virtual: true, laps: path.laps, here,
    get at() {
      return go;
    },
    time: () => here(),
    arm(sec) {
      if (go < Infinity) return;
      go = clock + sec * 1000;
      runs = true;
      was = performance.now();
    },
    put([s, , , state]) {
      if (go === Infinity) return;
      const t = performance.now(), dt = runs ? Math.min(1, (t - was) / 1000) : 0;
      was = t;
      clock += dt * 1000;
      runs = state === 1;
      if (clock <= go || !dt) return;
      for (const what of chase.step(Math.min(dt, (clock - go) / 1000), s)) {
        if (what === 'caught') keep(false);
        on.dispatchEvent(new CustomEvent('chase', { detail: what }));
      }
      if (counts && !record && best && chase.caught === null && chase.t > best) {
        record = true;
        on.dispatchEvent(new CustomEvent('chase', { detail: 'record' }));
      }
      news();
    },
    // once caught: another one, from here
    again(s) {
      best = Math.max(best, longest ? longest.sec : 0);
      record = false;
      chase.start(s);
      for (const r of others.riders.values()) r.shown = null;
      news();
    },
    // the longest one of the ride; won: the road ended before
    end(won) {
      if (chase.caught === null) keep(won);
      return longest && { ...longest, record: counts && longest.sec > best };
    },
    // in place of the list of the riders
    title: 'L’échappée',
    card() {
      const c = chase.caught, near = !c && chase.near, wait = !chase.runs, gap = Math.max(0, chase.gap);
      if (c) return `<div class="ch-big over">Rattrapé</div><div class="ch-line"><span>Tenu</span><b>${fmtTime(c.sec)}</b></div><div class="ch-line"><span>Sur</span><b>${fmtKm(c.dist, 1)}</b></div><button class="btn sm primary ch-again" data-again>${icon('repeat', 14)} Repartir</button>`;
      return `<div class="ch-big${near ? ' near' : ''}">${wait ? `${Math.max(1, Math.ceil(LEAD - chase.t))} s` : `${gap >= HELD ? '+' : ''}${Math.floor(gap)} s`}</div><div class="ch-bar"><i style="width:${Math.round((100 * Math.min(HELD, gap)) / HELD)}%"${near ? ' class="near"' : ''}></i></div>
        <div class="ch-line"><span>${wait ? 'avant la poursuite' : 'Leur puissance'}</span>${wait ? '' : `<b>${chase.watts} W</b>`}</div><div class="ch-line"><span>Échappée</span><b>${fmtTime(Math.floor(chase.t))}</b></div>${best ? `<div class="ch-line"><span>Record</span><b>${fmtTime(best)}</b></div>` : ''}`;
    },
    close() {},
  };
  return live;
}
// The longest one of all my rides, for one kind
export const bestChase = (metas, kind) => metas.reduce((s, m) => (m.chase && m.chase.kind === kind && !m.sim ? Math.max(s, m.chase.sec) : s), 0);
