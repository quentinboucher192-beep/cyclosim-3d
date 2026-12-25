// Structured workouts: blocks of steady efforts, ramps, intervals and free riding.
// Power is expressed per block either as % of FTP ('%') or in watts ('W').

export const ZONES = [
  { max: 55, name: 'Z1 Récupération', color: '#8a94a6' },
  { max: 75, name: 'Z2 Endurance', color: '#3b82f6' },
  { max: 90, name: 'Z3 Tempo', color: '#22c55e' },
  { max: 105, name: 'Z4 Seuil', color: '#eab308' },
  { max: 120, name: 'Z5 VO2max', color: '#f97316' },
  { max: 150, name: 'Z6 Anaérobie', color: '#ef4444' },
  { max: Infinity, name: 'Z7 Sprint', color: '#a855f7' },
];

export function zoneOf(pctFtp) {
  return ZONES.find((z) => pctFtp < z.max) || ZONES[ZONES.length - 1];
}
export function zoneColor(watts, ftp) {
  return zoneOf((watts / Math.max(1, ftp)) * 100).color;
}

export const BLOCK_TYPES = {
  steady: 'Palier',
  ramp: 'Rampe',
  intervals: 'Intervalles',
  free: 'Libre',
  ramptest: 'Test en rampe',
};

// Ramp test: 1-minute steps, +20 W each, from about half the FTP (at least
// 100 W) until exhaustion. FTP = 75 % of the best minute.
export const RAMP = { increment: 20, stepSec: 60, ftpFactor: 0.75, cadenceFloor: 50, failSec: 5 };
export function rampStart(ftp) {
  return Math.max(100, Math.round((ftp * 0.5) / 10) * 10);
}
function rampSteps(ftp, b) {
  const start = b.start || rampStart(ftp);
  const inc = b.increment || RAMP.increment;
  // enough steps to go well past the current FTP (2.2 × FTP)
  const count = b.count || Math.max(8, Math.ceil((2.2 * ftp - start) / inc) + 1);
  return { start, inc, count };
}

let uid = 0;
export function newId(prefix = 'w') {
  return prefix + Date.now().toString(36) + (uid++).toString(36) + Math.random().toString(36).slice(2, 6);
}

// Flatten blocks into timed steps (ftp is needed by the ramp test only).
export function expandWorkout(w, ftp = 250) {
  const steps = [];
  let t = 0;
  (w.segments || []).forEach((b, bi) => {
    const unit = b.unit || '%';
    const push = (duration, from, to, kind, label) => {
      duration = Math.max(1, Math.round(duration || 0));
      steps.push({ start: t, duration, from, to, kind, unit, label, block: bi });
      t += duration;
    };
    if (b.type === 'steady') push(b.duration, b.power, b.power, 'steady', b.label || 'Palier');
    else if (b.type === 'ramp') push(b.duration, b.from, b.to, 'ramp', b.label || 'Rampe');
    else if (b.type === 'free') push(b.duration, null, null, 'free', b.label || 'Libre');
    else if (b.type === 'ramptest') {
      const { start, inc, count } = rampSteps(ftp, b);
      for (let i = 0; i < count; i++) {
        const watts = start + i * inc;
        steps.push({ start: t, duration: b.stepSec || RAMP.stepSec, from: watts, to: watts, kind: 'ramptest', unit: 'W', label: `Palier ${i + 1} · ${watts} W`, block: bi });
        t += b.stepSec || RAMP.stepSec;
      }
    }
    else if (b.type === 'intervals') {
      const n = Math.max(1, b.repeat | 0);
      for (let i = 0; i < n; i++) {
        push(b.onDuration, b.onPower, b.onPower, 'on', `Effort ${i + 1}/${n}`);
        if (b.offDuration > 0) push(b.offDuration, b.offPower, b.offPower, 'off', `Récup ${i + 1}/${n}`);
      }
    }
  });
  return { steps, total: t };
}

export function stepWatts(step, frac, ftp) {
  if (step.from == null) return null;
  const v = step.from + (step.to - step.from) * Math.max(0, Math.min(1, frac));
  return step.unit === 'W' ? v : (v / 100) * ftp;
}

export function workoutStats(w, ftp) {
  let { steps, total } = expandWorkout(w, ftp);
  // a ramp test stops at exhaustion: count the steps up to about 1.3 × FTP
  if (steps.some((s) => s.kind === 'ramptest')) {
    const stop = steps.findIndex((s) => s.kind === 'ramptest' && s.from > ftp * 1.3);
    if (stop > 0) {
      const after = steps.slice(stop).filter((s) => s.kind !== 'ramptest');
      steps = [...steps.slice(0, stop), ...after];
      let t = 0;
      steps = steps.map((s) => ({ ...s, start: (t += s.duration) - s.duration }));
      total = t;
    }
  }
  // Normalized power estimate & TSS
  let sum4 = 0, sum = 0, n = 0;
  for (const s of steps) {
    for (let k = 0; k < s.duration; k += 5) {
      const p = stepWatts(s, k / s.duration, ftp) ?? ftp * 0.6;
      sum4 += Math.pow(p, 4) * Math.min(5, s.duration - k);
      sum += p * Math.min(5, s.duration - k);
      n += Math.min(5, s.duration - k);
    }
  }
  const np = n ? Math.pow(sum4 / n, 0.25) : 0;
  const ifac = np / Math.max(1, ftp);
  return { total, avg: n ? sum / n : 0, np, if: ifac, tss: (total * np * ifac) / (ftp * 3600) * 100, steps };
}

// Live execution of a workout during a ride.
export class WorkoutRunner {
  constructor(workout, ftp) {
    this.workout = workout;
    this.ftp = ftp;
    const e = expandWorkout(workout, ftp);
    this.steps = e.steps;
    this.total = e.total;
    this.t = 0;
    this.intensity = 100; // % multiplier set by the rider
    this.idx = 0;
    this.done = false;
    // On a whole route (workout/onroute.js): where each step begins (m), then the end
    // of the road. The easy parts last until the place of the next effort, whatever
    // the speed of the day; the efforts keep their duration.
    this.marks = workout.marks || null;
    this.s = 0;
    this.from = 0; // (m) where the step in progress was entered
    this.real = this.steps.map(() => 0); // seconds really spent in each step
  }
  // Does this step last until a place rather than for a time?
  toPlace(i = this.idx) {
    return !!this.marks && i < this.steps.length && (i === this.steps.length - 1 || !!this.workout.segments[this.steps[i].block].till);
  }
  advance(dt, s = this.s) {
    if (this.done) return;
    this.s = s;
    this.real[this.idx] += dt;
    if (!this.toPlace()) this.t += dt;
    while (this.idx < this.steps.length) {
      const c = this.steps[this.idx], end = c.start + c.duration;
      if (this.toPlace()) {
        const to = this.marks[this.idx + 1];
        // (the clock of the session follows the road here)
        this.t = Math.max(this.t, c.start + c.duration * (to > this.from ? Math.min(1, (s - this.from) / (to - this.from)) : 1));
        if (s < to && this.t < end) return;
        this.t = end;
      } else if (this.t < end) return;
      this.idx++;
      this.from = s;
    }
    this.done = true;
  }
  // What a ride cut by a failure needs to go on at the same moment of its session
  snapshot() {
    const { t, intensity, idx, done, s, from, real, total } = this;
    return { t, intensity, idx, done, s, from, real, total, ...(this.isRamp ? { steps: this.steps } : {}) };
  }
  restore(q) {
    Object.assign(this, q);
  }
  skip() {
    if (this.done) return;
    const s = this.steps[this.idx];
    this.t = s.start + s.duration;
    this.advance(0);
  }
  // The metres left in a step that ends at a place (null: it ends with its time)
  get metresLeft() {
    return this.toPlace() ? Math.max(0, this.marks[this.idx + 1] - this.s) : null;
  }
  // The session as it was ridden, to be kept with the ride: the time spent in each
  // step, and what was planned for those that were not finished
  ridden(over) {
    return this.steps.flatMap((s, i) => {
      const sec = Math.round(i < this.idx || over ? this.real[i] : Math.max(this.real[i], s.duration));
      if (sec < 1) return [];
      return s.from == null ? [{ type: 'free', duration: sec, label: s.label }] : s.from === s.to ? [{ type: 'steady', duration: sec, power: s.from, unit: s.unit, label: s.label }] : [{ type: 'ramp', duration: sec, from: s.from, to: s.to, unit: s.unit, label: s.label }];
    });
  }
  get current() {
    return this.steps[this.idx] || null;
  }
  get isRamp() {
    return this.steps.some((s) => s.kind === 'ramptest');
  }
  get inRamp() {
    return this.current?.kind === 'ramptest';
  }
  // Exhaustion: cut the ramp now and go straight to the cool-down.
  endRamp() {
    let j = this.idx;
    while (j < this.steps.length && this.steps[j].kind === 'ramptest') j++;
    const kept = this.steps.slice(0, this.idx + 1);
    const cur = kept[kept.length - 1];
    if (cur) cur.duration = Math.max(1, Math.round(this.t - cur.start));
    let t = cur ? cur.start + cur.duration : this.t;
    const rest = this.steps.slice(j).map((s) => ({ ...s, start: (t += s.duration) - s.duration }));
    this.steps = [...kept, ...rest];
    this.total = t;
    this.t = cur ? cur.start + cur.duration : this.t;
    this.idx = kept.length;
    if (this.idx >= this.steps.length) this.done = true;
  }
  get next() {
    return this.steps[this.idx + 1] || null;
  }
  get stepRemaining() {
    const s = this.current;
    return s ? s.start + s.duration - this.t : 0;
  }
  // Target in watts at current time (null during free riding / after the end)
  get target() {
    const s = this.current;
    if (!s) return null;
    const w = stepWatts(s, (this.t - s.start) / s.duration, this.ftp);
    return w == null ? null : Math.round((w * this.intensity) / 100);
  }
  targetAt(t) {
    const s = this.steps.find((x) => t >= x.start && t < x.start + x.duration);
    if (!s) return null;
    const w = stepWatts(s, (t - s.start) / s.duration, this.ftp);
    return w == null ? null : Math.round((w * this.intensity) / 100);
  }
}

// ------------------------------------------------------------ presets ---
const S = (duration, power, label) => ({ type: 'steady', duration, power, unit: '%', label });
const R = (duration, from, to, label) => ({ type: 'ramp', duration, from, to, unit: '%', label });
const I = (repeat, onDuration, onPower, offDuration, offPower) => ({ type: 'intervals', repeat, onDuration, onPower, offDuration, offPower, unit: '%' });
const F = (duration, label) => ({ type: 'free', duration, label });

export const PRESET_WORKOUTS = [
  {
    id: 'preset-endurance', preset: true, name: 'Endurance 45 min',
    description: 'Sortie aérobie régulière en zone 2.',
    segments: [R(600, 45, 65, 'Échauffement'), S(1800, 68, 'Endurance'), R(300, 60, 40, 'Retour au calme')],
  },
  {
    id: 'preset-sst', preset: true, name: 'Sweet Spot 3 × 10 min',
    description: 'Trois blocs de 10 min à 90 % de la FTP avec 5 min de récupération.',
    segments: [R(600, 45, 75, 'Échauffement'), I(3, 600, 90, 300, 55), R(480, 60, 40, 'Retour au calme')],
  },
  {
    id: 'preset-threshold', preset: true, name: 'Seuil 2 × 20 min',
    description: 'Deux longs efforts au seuil (FTP).',
    segments: [R(900, 45, 80, 'Échauffement'), I(2, 1200, 97, 360, 55), R(600, 60, 40, 'Retour au calme')],
  },
  {
    id: 'preset-vo2', preset: true, name: 'VO2max 5 × 3 min',
    description: 'Intervalles intenses pour développer la VO2max.',
    segments: [R(720, 45, 80, 'Échauffement'), S(120, 55, 'Récupération'), I(5, 180, 118, 180, 50), R(600, 60, 40, 'Retour au calme')],
  },
  {
    id: 'preset-pyramid', preset: true, name: 'Pyramide',
    description: '1-2-3-4-3-2-1 minutes de plus en plus intenses.',
    segments: [
      R(600, 45, 75, 'Échauffement'),
      S(60, 95, 'Palier 1'), S(120, 55, 'Récup'), S(120, 100, 'Palier 2'), S(120, 55, 'Récup'),
      S(180, 105, 'Palier 3'), S(150, 55, 'Récup'), S(240, 110, 'Sommet'), S(180, 55, 'Récup'),
      S(180, 105, 'Palier 3'), S(150, 55, 'Récup'), S(120, 100, 'Palier 2'), S(120, 55, 'Récup'), S(60, 95, 'Palier 1'),
      R(480, 60, 40, 'Retour au calme'),
    ],
  },
  {
    id: 'preset-sprints', preset: true, name: 'Sprints 8 × 30 s',
    description: 'Accélérations courtes et explosives.',
    segments: [R(900, 45, 75, 'Échauffement'), I(8, 30, 160, 150, 50), R(480, 60, 40, 'Retour au calme')],
  },
  {
    id: 'preset-ramp', preset: true, name: 'Test FTP en rampe (+20 W / min)',
    description: 'Après l’échauffement, la puissance monte de 20 W chaque minute (mode ERG) jusqu’à épuisement. Restez assis, cadence régulière. Le test s’arrête quand vous ne tenez plus la cadence ; FTP = 75 % de votre meilleure minute.',
    segments: [R(300, 40, 50, 'Échauffement'), { type: 'ramptest', label: 'Rampe' }, R(300, 50, 35, 'Retour au calme')],
  },
  {
    id: 'preset-ftp', preset: true, name: 'Test FTP 20 min',
    description: 'Effort maximal de 20 min en mode libre (FTP ≈ 95 % de la moyenne).',
    segments: [R(900, 45, 75, 'Échauffement'), S(300, 105, 'Ouverture'), S(600, 50, 'Récupération'), F(1200, 'Test 20 min à fond'), R(600, 55, 40, 'Retour au calme')],
  },
];

// -------------------------------------------------------- import/export ---
export function parseZwo(text, fileName = 'seance') {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Fichier .zwo illisible');
  const get = (el, a) => {
    const v = el.getAttribute(a);
    return v == null ? null : parseFloat(v);
  };
  const pct = (v) => Math.round((v ?? 0.5) * 1000) / 10;
  const name = (doc.getElementsByTagName('name')[0]?.textContent || fileName.replace(/\.\w+$/, '')).trim();
  const description = (doc.getElementsByTagName('description')[0]?.textContent || '').trim();
  const wk = doc.getElementsByTagName('workout')[0];
  if (!wk) throw new Error('Aucune séance trouvée dans le fichier');
  const segments = [];
  for (const el of Array.from(wk.children)) {
    const d = get(el, 'Duration');
    switch (el.tagName) {
      case 'Warmup':
      case 'Cooldown':
      case 'Ramp':
        segments.push(R(d, pct(get(el, 'PowerLow')), pct(get(el, 'PowerHigh')), el.tagName === 'Warmup' ? 'Échauffement' : el.tagName === 'Cooldown' ? 'Retour au calme' : 'Rampe'));
        break;
      case 'SteadyState':
        segments.push(S(d, pct(get(el, 'Power') ?? get(el, 'PowerLow')), 'Palier'));
        break;
      case 'IntervalsT':
        segments.push(I(get(el, 'Repeat') || 1, get(el, 'OnDuration'), pct(get(el, 'OnPower') ?? get(el, 'PowerOnHigh')), get(el, 'OffDuration') || 0, pct(get(el, 'OffPower') ?? get(el, 'PowerOffLow'))));
        break;
      case 'FreeRide':
      case 'MaxEffort':
        segments.push(F(d, el.tagName === 'MaxEffort' ? 'Effort maximal' : 'Libre'));
        break;
      default:
        break;
    }
  }
  if (!segments.length) throw new Error('La séance ne contient aucun bloc reconnu');
  return { name, description, segments };
}

// .erg (watts) / .mrc (% FTP) course files
export function parseErgMrc(text, fileName) {
  const isMrc = /\.mrc$/i.test(fileName) || /PERCENT/i.test(text);
  const m = /\[COURSE DATA\]([\s\S]*?)\[END COURSE DATA\]/i.exec(text);
  if (!m) throw new Error('Section [COURSE DATA] introuvable');
  const pts = m[1].trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/).map(Number)).filter((a) => a.length >= 2 && a.every(Number.isFinite));
  const segments = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [t0, p0] = pts[i], [t1, p1] = pts[i + 1];
    const d = (t1 - t0) * 60;
    if (d <= 0) continue;
    const unit = isMrc ? '%' : 'W';
    if (Math.abs(p1 - p0) < 0.5) segments.push({ type: 'steady', duration: d, power: p0, unit });
    else segments.push({ type: 'ramp', duration: d, from: p0, to: p1, unit });
  }
  if (!segments.length) throw new Error('Aucune donnée de séance');
  return { name: fileName.replace(/\.\w+$/, ''), description: '', segments };
}

export function toZwo(w, ftp) {
  const f = (b, v) => ((b.unit === 'W' ? v / ftp : v / 100)).toFixed(3);
  const esc = (s) => String(s || '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
  const lines = (w.segments || []).map((b) => {
    if (b.type === 'ramptest') {
      const r = rampSteps(ftp, b);
      return Array.from({ length: r.count }, (_, i) => `    <SteadyState Duration="${b.stepSec || RAMP.stepSec}" Power="${((r.start + i * r.inc) / ftp).toFixed(3)}"/>`).join('\n');
    }
    if (b.type === 'steady') return `    <SteadyState Duration="${b.duration}" Power="${f(b, b.power)}"/>`;
    if (b.type === 'ramp') return `    <Ramp Duration="${b.duration}" PowerLow="${f(b, b.from)}" PowerHigh="${f(b, b.to)}"/>`;
    if (b.type === 'intervals') return `    <IntervalsT Repeat="${b.repeat}" OnDuration="${b.onDuration}" OffDuration="${b.offDuration}" OnPower="${f(b, b.onPower)}" OffPower="${f(b, b.offPower)}"/>`;
    return `    <FreeRide Duration="${b.duration}"/>`;
  });
  return `<workout_file>\n  <author>CycloSim 3D</author>\n  <name>${esc(w.name)}</name>\n  <description>${esc(w.description)}</description>\n  <sportType>bike</sportType>\n  <workout>\n${lines.join('\n')}\n  </workout>\n</workout_file>\n`;
}
