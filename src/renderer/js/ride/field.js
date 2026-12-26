// A race against riders of the computer. Each of them obeys the same physics as the
// real rider, has a weight, a threshold and a reserve above it that empties and fills
// again, and a way of its own to ride: climber, roller, puncher, sprinter. It speaks
// to the screen as the room of a ride does (cloud/live.js): ride/together.js shows both.
import { BikePhysics } from '../sim/physics.js';
import { Peloton } from './peloton.js';

export const LEVELS = [
  ['easy', 'Tranquilles', 0.78], ['close', 'Au coude à coude', 0], ['same', 'De mon niveau', 0.98], ['hard', 'Plus forts que moi', 1.1], ['pro', 'Professionnels', 0],
];
export const FIELD_MOST = 11;
const NAMES = ['Camille', 'Sacha', 'Noa', 'Charlie', 'Eden', 'Lou', 'Alix', 'Maé', 'Andrea', 'Yaël', 'Morgan', 'Robin', 'Swann', 'Ariel', 'Loïs', 'Maxence', 'Ange', 'Dany', 'Kim', 'Sasha'];
const SHIRTS = ['#2f7fd0', '#e8c41c', '#1fa35c', '#d0303c', '#8a4fd0', '#f28c28', '#17b3b3', '#d0509a', '#f2f2f2', '#2b2f3a', '#8fbf2a'];
// kg: more than I weigh; up: more on the climbs; flat: more elsewhere; reserve: J/kg above the threshold;
// bite: how often one attacks; kick: how strong the last sprint is
const KINDS = {
  climber: { word: 'grimpe', kg: -5, power: 1.02, up: 1.07, flat: 0.93, reserve: 210, bite: 1, kick: 0.8 },
  roller: { word: 'roule', kg: 8, power: 0.94, up: 0.96, flat: 1.06, reserve: 250, bite: 0.4, kick: 1 },
  puncher: { word: 'attaque', kg: 0, power: 0.99, up: 1.03, flat: 0.98, reserve: 320, bite: 2.4, kick: 1.15 },
  sprinter: { word: 'sprinte', kg: 6, power: 0.95, up: 0.93, flat: 1.03, reserve: 340, bite: 0.5, kick: 1.5 },
};
const ORDER = ['climber', 'roller', 'puncher', 'sprinter'];

// A small generator that can be played again (tests)
export function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// What one can hold for a time, as a part of the threshold
export const lasting = (sec, reserve, cp) => (sec < 3600 ? 1 + reserve / (cp * Math.max(120, sec)) : Math.max(0.6, 1 - 0.075 * Math.log2(sec / 3600)));

class Bot {
  constructor(i, { turn, level, ftp, kg, bikeKg, random, name, shirt }) {
    const kind = ORDER[(i + turn) % 4], K = KINDS[kind], mine = ftp / kg;
    const scale = (LEVELS.find((l) => l[0] === level) || LEVELS[2])[2], base = level === 'pro' ? 5.9 : level === 'close' ? mine : mine * scale;
    // (a field is spread: some are a little better than others)
    Object.assign(this, { i, k: i + 1, name, shirt, kind, K, kg: Math.max(45, Math.min(95, (level === 'pro' ? 65 : kg) + K.kg + random() * 4 - 2)), wkg: base * K.power * (0.95 + 0.09 * random()), close: level === 'close', s: 0, t: 0, w: 0, work: 0, done: 0, attack: 0, next: 60 + random() * 240, sway: random() * 6.28, day: random(), cadence: 82 + random() * 12 });
    this.cp = this.wkg * this.kg;
    this.most = K.reserve * this.kg; // J
    this.left = this.most;
    this.bike = new BikePhysics({ riderKg: this.kg, bikeKg, cda: 0.29 + 0.0004 * this.kg, crr: 0.004 });
  }
}

function makeBots({ many, level, me }, random) {
  const names = [...NAMES], shirts = [...SHIRTS], turn = Math.floor(random() * 4), pick = (list) => list.splice(Math.floor(random() * list.length), 1)[0];
  return Array.from({ length: Math.min(FIELD_MOST, many) }, (_, i) => new Bot(i, { turn, level, ftp: me.ftp, kg: me.kg, bikeKg: me.bikeKg || 8, random, name: pick(names), shirt: pick(shirts) }));
}
// Who they are, for the rankings of a Tour
export const castOf = ({ cast, ...o }) => makeBots(o, dice(cast)).map((b) => ({ k: b.k, name: b.name, shirt: b.shirt, kind: b.K.word }));

export class Field {
  // path: a RidePath with an end. level: see LEVELS. me: { ftp, kg, bikeKg }
  constructor(path, { many = 5, level = 'close', me, seed = Date.now(), cast = null, marks = [] }) {
    const random = (this.random = dice(seed));
    this.path = path;
    this.total = path.total;
    this.me = me;
    this.marks = marks; // (m, in order: when each of them goes over it is kept)
    this.bots = makeBots({ many, level, me }, cast == null ? random : dice(cast));
    for (const b of this.bots) {
      b.over = [];
      if (cast == null) continue;
      // the same riders as on the other days, a little better or worse
      b.cp *= 0.985 + 0.03 * random();
      b.day = random();
      b.sway = random() * 6.28;
      b.next = 60 + random() * 240;
    }
    this.t = 0;
    this.rest = 0;
    this.onAttack = null;
    for (const b of this.bots) b.pace = lasting(this.estimate(b), b.most, b.cp);
  }

  // About how long the whole way takes at the threshold (s)
  estimate(b) {
    const bike = new BikePhysics({ riderKg: b.kg, bikeKg: this.me.bikeKg || 8, cda: b.bike.cda, crr: b.bike.crr });
    const STEPS = 160, d = this.total / STEPS;
    let t = 0;
    for (let i = 0; i < STEPS; i++) {
      const g = this.path.gradeAt((i + 0.5) * d), y = this.path.elevationAt((i + 0.5) * d);
      let lo = 1.2, hi = 25;
      for (let k = 0; k < 18; k++) {
        const v = (lo + hi) / 2;
        if (bike.powerFor(v, g, y) > b.cp * 0.95) hi = v;
        else lo = v;
      }
      t += d / lo;
    }
    return t;
  }

  // The watts of one of them now. mine: my place (m)
  watts(b, mine) {
    const { K, cp } = b, g = this.path.gradeAt(b.s), to = this.total - b.s, v = Math.max(2.5, b.bike.v), climbing = g > 3, fresh = b.left / b.most;
    let part = b.pace * (climbing ? K.up * (1 + Math.min(0.08, (g - 3) * 0.012)) : g < -2 ? Math.max(0.3, 0.75 + g * 0.09) : K.flat);
    part *= 1 + 0.03 * Math.sin(b.t / 37 + b.sway);
    // an attack: on a climb rather, half a minute to a minute, and only with something left
    if (b.t > b.next) {
      b.next = b.t + (240 + 500 * this.random()) / K.bite;
      if (fresh > 0.55 && to > 1500 && b.t > 90 && (climbing || this.random() < 0.35)) {
        b.attack = b.t + 25 + 35 * this.random();
        if (this.onAttack && Math.abs(mine - b.s) < 60) this.onAttack(b);
      }
    }
    if (b.t < b.attack) part = Math.max(part, 1.35 + 0.15 * K.kick);
    // close to me: it waits a little when it is ahead, and comes back when it is behind
    // (however easy I ride: it is a few seconds away at most)
    const lead = b.close ? (b.s - mine) / v - (this.bots.length / 2 - b.i) * 1.3 : 0;
    if (b.close) part *= lead > 0 ? 1 - Math.min(0.7, lead / 12) : 1 + Math.min(0.12, -lead / 22);
    // the finish: all that is left, for some twenty seconds
    if (to < v * 22 && lead < 5) part = Math.max(part, (1.25 + 0.75 * K.kick * Math.min(1, fresh * 1.4)) * (b.close ? 0.72 + 0.28 * b.day : 1));
    else if (to < v * 120 && !b.close) part *= 1 + 0.06 * fresh;
    // nothing left above the threshold: it has to come back under it
    if (part > 1) part = Math.min(part, 1 + (0.9 * fresh + 0.02) * 1.6);
    return b.bike.enough(cp * part, g, this.path.elevationAt(b.s));
  }

  // The race goes on. mine: my place (m)
  step(dt, mine) {
    this.rest += dt;
    const H = 0.1;
    while (this.rest >= H) {
      this.rest -= H;
      this.t += H;
      for (const b of this.bots) {
        if (b.done) continue;
        b.t += H;
        const w = (b.w = this.watts(b, mine)), v = b.bike.v;
        b.work += w * H;
        // the reserve: emptied above the threshold, filled again under it, more slowly when it is nearly full
        b.left = w > b.cp ? Math.max(0, b.left - (w - b.cp) * H) : Math.min(b.most, b.left + (b.cp - w) * H * (1 - b.left / b.most) * 1.1);
        b.s += b.bike.step(H, w, this.path.gradeAt(b.s), this.path.elevationAt(b.s));
        while (b.over.length < this.marks.length && b.s >= this.marks[b.over.length]) b.over.push(this.t);
        // one brakes for the bends of a descent
        if (b.bike.v > 19.5) b.bike.v = Math.max(19.5, b.bike.v - 0.4 * H);
        if (b.s >= this.total) {
          b.done = Math.max(1, this.t - (b.s - this.total) / Math.max(1, v));
          b.s = this.total;
        }
      }
    }
  }
}

// The ranking once I am there: those behind me ride on to the line. sec: my time
export function fieldRanking(field, sec, mine) {
  for (let i = 0; i < 40000 && field.bots.some((b) => !b.done); i++) field.step(0.5, field.total);
  const rows = field.bots.map((b) => ({ k: b.k, name: b.name, shirt: b.shirt, kind: b.K.word, sec: Math.round(b.done * 10) / 10, wkg: Math.round((b.work / b.t / b.kg) * 100) / 100 }));
  return [...rows, { ...mine, sec, mine: true }].filter((r) => r.sec).sort((a, b) => a.sec - b.sec);
}

// The same thing as a room, without a server: nobody leaves before I am ready, and
// everybody waits for me while I am on pause.
export function openField(path, opts) {
  const field = new Field(path, opts), others = new Peloton(), on = new EventTarget();
  let clock = 1, was = 0, runs = false, go = Infinity;
  let spoke = -1e9;
  field.onAttack = (b) => {
    if (clock - spoke < 45000) return;
    spoke = clock;
    on.dispatchEvent(new CustomEvent('attack', { detail: b.name }));
  };
  const here = () => clock + (runs ? Math.min(1000, performance.now() - was) : 0);
  const news = () => others.take({ now: clock, all: field.bots.map((b) => [b.k, b.s, b.bike.v, b.w > 40 ? b.cadence + (b.t < b.attack ? 12 : 0) : 0, b.done ? 3 : field.t > 0 ? 1 : 0, clock, 0, b.done]) }, clock);
  others.take({ you: 0, now: clock, who: field.bots.map((b) => [b.k, b.k === opts.lead ? `★ ${b.name}` : b.name, b.shirt, null]) }, clock);
  news();
  return {
    field, others, on, connected: true, virtual: true, laps: path.laps, here,
    get at() {
      return go;
    },
    time: () => here(),
    // I am ready: they leave in so many seconds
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
      runs = state !== 2;
      if (clock <= go || !dt) return;
      field.step(Math.min(dt, (clock - go) / 1000), s);
      news();
    },
    close() {},
  };
}
