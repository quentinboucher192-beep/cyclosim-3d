// A ride in progress: reads the sensors, runs the physics on the ride path,
// drives the home trainer (gradient or ERG), runs the workout and records.
import { zonesOf } from '../stats/zones.js';
import { simulated } from '../stats/simulated.js';
import { partsOf } from '../stats/parts-ridden.js';
import { traceOf } from '../stats/trace.js';
import { climbedCols } from '../route/climbedcols.js';
import { wattsSaved } from '../sim/draft.js';
import { held } from '../sim/pack.js';
import { BikePhysics } from '../sim/physics.js';
import { WorkoutRunner, RAMP } from '../workout/workout.js';
import { newId } from '../workout/workout.js';
import { powerCurve } from '../stats/power.js';
import { reviewRide } from '../stats/review.js';
import { boxOf } from '../stats/segments.js';

export const CDA_PRESETS = {
  upright: { label: 'Relâché (mains en haut)', cda: 0.4 },
  hoods: { label: 'Cocottes', cda: 0.32 },
  drops: { label: 'En bas du cintre', cda: 0.28 },
  aero: { label: 'Position aéro', cda: 0.24 },
};

export class RideSession extends EventTarget {
  constructor({ path, devices, settings, workout = null, erg = true, routeDoc }) {
    super();
    this.path = path;
    this.devices = devices;
    this.settings = settings;
    this.routeDoc = routeDoc;
    const prof = settings.profile;
    const sim = settings.sim;
    this.physics = new BikePhysics({ riderKg: prof.weightKg, bikeKg: prof.bikeKg, cda: (CDA_PRESETS[sim.position] || CDA_PRESETS.hoods).cda, crr: sim.crr });
    devices.setRider(prof.weightKg, prof.bikeKg);
    this.difficulty = sim.difficulty;
    this.descentFactor = sim.descentFactor;
    this.workout = workout ? new WorkoutRunner(workout, prof.ftp) : null;
    this.workoutDoc = workout;
    this.erg = !!(workout && erg);
    this.s = 0;
    this.elapsed = 0;
    this.paused = true;
    this.finished = false;
    this.ascent = 0;
    this.kj = 0;
    this.maxPower = 0;
    this.maxSpeed = 0;
    this.power = 0;
    this.cadence = null;
    this.hr = null;
    this.grade = 0;
    this.trainerGrade = 0;
    this.altitude = path.elevationAt(0);
    this._pbuf = [];
    this._acc = { p: 0, c: 0, cn: 0, hr: 0, hn: 0, n: 0 };
    this._nextSample = 1;
    this.samples = {
      t: [], dist: [], pos: [], speed: [], power: [], cad: [], hr: [], grade: [], alt: [], lat: [], lon: [], target: [],
      // home-trainer diagnostics (analysis file): gradient sent / confirmed by the
      // trainer, its own speed and power, sim|erg mode, resistance state
      tgrade: [], tconf: [], tspeed: [], tpower: [], mode: [], ctl: [],
      // riding with others: null alone or in front, else the air saved by those in front (%)
      draft: [],
    };
    this.shelter = 0; // (the same, 0 to 1, now)
    this._draft = null;
    this._behind = false; // since the last sample
    this.day = null; // the hour and the weather, with their changes (see daylight.js)
    this.events = [];
    this._onLog = (e) => this.events.length < 2000 && this.events.push({ t: Math.round(this.elapsed), msg: String(e.detail).replace(/^\S+ /, '') });
    this._tacc = { g: 0, n: 0, sp: 0, spn: 0, tp: 0, tpn: 0 };
    this.startedAt = null;
    this._last = 0;
    this._timer = null;
    this._loc = {};
    this.lap = 1;
  }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  // The figures of the ride at this moment, for its journal (ride/journal.js)
  snapshot() {
    const { s, elapsed, ascent, kj, maxPower, maxSpeed, difficulty, descentFactor, erg } = this;
    return {
      s, elapsed, ascent, kj, maxPower, maxSpeed, difficulty, descentFactor, erg,
      day: this.day,
      ramp: this.workout?.isRamp ? { from: this._rampFrom ?? null, result: this.rampResult || null } : null,
      workout: this.workout ? this.workout.snapshot() : null,
      legs: this.path.legs ? this.path.legs.slice(0, this.path.now + 1).map((q) => [q.s0, q.t || 0]) : null,
    };
  }

  // The same ride goes on: r = joined() of the journal
  restore(r) {
    const { workout, ramp, legs, erg, ...figures } = r.st;
    Object.assign(this, figures);
    if (legs && this.path.legs) this.path.back(legs);
    if (workout && this.workout) this.workout.restore(workout);
    if (ramp && ramp.from != null) {
      this._rampFrom = ramp.from;
      this._rampFail = 0;
      if (ramp.result) this.rampResult = ramp.result;
    }
    for (const k in this.samples) this.samples[k] = r.samples[k] || r.samples.t.map(() => null);
    this.events = r.events.slice();
    this.startedAt = r.head.startedAt;
    this.devicesAtStart = r.head.devices;
    this.altitude = this.path.elevationAt(this.s);
    this.lap = this.path.locate(this.s, {}).lap;
    this._nextSample = Math.floor(this.elapsed) + 1;
    this.resumed = true;
  }

  start() {
    this.startedAt = this.startedAt || new Date().toISOString();
    this.devices.addEventListener('log', this._onLog);
    const st = this._devicesSnapshot();
    this.devicesAtStart = this.devicesAtStart || st;
    const name = st.trainer ? `${st.trainer.name} (${st.trainer.kind})` : 'aucun home trainer';
    this.events.push({ t: Math.round(this.elapsed), msg: `${this.resumed ? 'Reprise' : 'Départ'} – ${name}, résistance ${st.control.text}${st.control.message ? ' : ' + st.control.message : ''}` });
    this.paused = false;
    this._last = performance.now();
    this._timer = setInterval(() => this._tick(), 50);
    if (!this.resumed) this._record(0); // first point
  }

  pause() {
    if (this.paused || this.finished) return;
    this.paused = true;
    this.devices.setMode('sim');
    this.devices.setSimulation({ grade: 0 });
    this._emit('pause', true);
  }

  resume() {
    if (!this.paused || this.finished) return;
    this.paused = false;
    this._last = performance.now();
    this._emit('pause', false);
  }

  togglePause() {
    if (this.paused) this.resume();
    else this.pause();
  }

  setErg(on) {
    this.erg = !!on && !!this.workout;
  }

  // Who is around, ten times a second (draft.js), or null
  follow(d) {
    this._draft = d && { save: d.save, behind: d.behind, hold: d.hold || null, t: performance.now() };
  }

  // Somebody of my group is in front of me
  get behind() {
    return !!this._draft && this._draft.behind && performance.now() - this._draft.t < 2000;
  }

  get savedWatts() {
    return this.shelter > 0.005 ? wattsSaved(this.physics, this.shelter, this.altitude) : 0;
  }

  // Where the ride is at the time t (performance.now()), between two steps.
  positionAt(t) {
    if (this.paused || this.finished) return this.s;
    const s = this.s + this.physics.v * Math.max(-0.1, Math.min(0.5, (t - this._last) / 1000));
    // (a lap restart or the finish is decided by the ride, not by the picture)
    const end = this.path.nextCut(this.s) - (this.path.teleports || this.path.legs ? 0.01 : 0);
    return Math.min(s, Math.max(this.s, end));
  }

  get power3s() {
    const b = this._pbuf;
    if (!b.length) return 0;
    let s = 0;
    for (const x of b) s += x.p;
    return s / b.length;
  }

  get speed() {
    return this.physics.v;
  }

  get target() {
    const w = this.workout && !this.workout.done ? this.workout.target : null;
    // (an easy part that lasts until a place must get there, however steep the road)
    return w == null || !this.workout.marks ? w : Math.round(this.physics.enough(w, this.path.gradeAt(this.s), this.path.elevationAt(this.s)));
  }

  _tick() {
    const now = performance.now();
    let dt = (now - this._last) / 1000;
    this._last = now;
    if (this.paused || this.finished) return;
    dt = Math.min(dt, 0.5);
    const d = this.devices;
    const power = d.getPower();
    this.power = power;
    this.cadence = d.getCadence();
    this.hr = d.getHr();
    this._pbuf.push({ t: now, p: power });
    while (this._pbuf.length && now - this._pbuf[0].t > 3000) this._pbuf.shift();

    // workout / ERG
    let target = null;
    if (this.workout && !this.workout.done) {
      this.workout.advance(dt, this.s);
      if (this.workout.isRamp) this._rampWatch(dt, power);
      target = this.target;
      if (this.workout.done) this._emit('workoutDone');
      // (a session laid on the route: its next part has its own stretch of road)
      const k = this.path.legs ? this.path.legOfStep(this.workout.idx) : 0;
      if (this.path.legs && k > this.path.now) {
        const from = this.path.locate(this.s, {}).d;
        this.path.enter(k, this.s, this.elapsed);
        this._emit('leg', k);
        if (this.path.apart(from, this.path.legs[k].start)) this._emit('teleport');
      }
    }
    if (this.erg && target != null) {
      d.setMode('erg');
      d.setTargetPower(target);
    } else d.setMode('sim');

    // gradient sent to the trainer
    this.grade = this.path.gradeAt(this.s);
    let g = this.grade * (this.difficulty / 100);
    if (g < 0) g *= this.descentFactor / 100;
    this.trainerGrade = g;
    d.setSimulation({ grade: g, crr: this.physics.crr, cw: Math.round(this.physics.cda * 122.5) / 100 });

    // virtual speed
    const altBefore = this.path.elevationAt(this.s);
    const prevS = this.s;
    const behind = this.behind;
    this._behind ||= behind;
    this.shelter += ((behind ? this._draft.save : 0) - this.shelter) * Math.min(1, dt * 3);
    if (this.shelter < 0.002) this.shelter = 0;
    const before = this.physics.v;
    let gone = this.physics.step(dt, power, this.grade, altBefore, this.shelter);
    // (behind a wheel one does not ride through it: never faster, only slower. See sim/pack.js)
    const hold = this._draft && now - this._draft.t < 1000 ? this._draft.hold : null;
    if (hold) {
      const v = held(this.physics.v, hold, (now - this._draft.t) / 1000, dt);
      if (v < this.physics.v) (this.physics.v = v), (gone = ((before + v) / 2) * dt);
    }
    this.s += gone;
    if (!this.path.infinite && this.s >= this.path.total) this.s = this.path.total;
    const loc = this.path.locate(this.s, this._loc);
    if (loc.lap !== this.lap) {
      this.lap = loc.lap;
      this._emit('lap', loc.lap);
    }
    if (this.path.crossesTeleport(prevS, this.s)) this._emit('teleport');
    else {
      const altAfter = this.path.elevationAt(this.s);
      if (altAfter > altBefore) this.ascent += altAfter - altBefore;
    }
    this.altitude = this.path.elevationAt(this.s);
    this.elapsed += dt;
    this.kj += (power * dt) / 1000;
    this.maxPower = Math.max(this.maxPower, power);
    this.maxSpeed = Math.max(this.maxSpeed, this.physics.v);

    const ta = this._tacc;
    ta.g += this.trainerGrade;
    ta.n++;
    const tv = d.values.trainer;
    if (!d.simulator && tv.t && now - tv.t < 3000) {
      if (tv.speed != null) { ta.sp += tv.speed; ta.spn++; }
      if (tv.power != null) { ta.tp += tv.power; ta.tpn++; }
    }
    const a = this._acc;
    a.p += power;
    a.n++;
    if (this.cadence != null) { a.c += this.cadence; a.cn++; }
    if (this.hr) { a.hr += this.hr; a.hn++; }
    if (this.elapsed >= this._nextSample) {
      this._record(target);
      this._nextSample = Math.floor(this.elapsed) + 1;
    }

    if (!this.path.infinite && this.s >= this.path.total) {
      this.finished = true;
      d.setMode('sim');
      d.setSimulation({ grade: 0 });
      this._emit('finish');
    }
    this._emit('tick');
  }

  // ---- ramp test: stop when the cadence (or the power) collapses ----------
  _rampWatch(dt, power) {
    const w = this.workout;
    if (w.inRamp) {
      if (this._rampFrom == null) {
        this._rampFrom = this.samples.power.length;
        this._rampFail = 0;
      }
      const cur = w.current;
      const stepNo = w.steps.indexOf(cur) - w.steps.findIndex((s) => s.kind === 'ramptest');
      if (stepNo < 2) return; // the first two steps are easy
      const target = w.target;
      const failing = this.cadence != null ? this.cadence < RAMP.cadenceFloor : target != null && power < target * 0.5;
      this._rampFail = failing ? this._rampFail + dt : 0;
      if (this._rampFail >= RAMP.failSec) this.endRamp('exhaustion');
    } else if (this._rampFrom != null && !this.rampResult) {
      // went through every step without giving up
      this.rampResult = this.computeRamp('complete');
      this._emit('rampDone', this.rampResult);
    }
  }

  endRamp(reason = 'exhaustion') {
    if (!this.workout?.isRamp || this.rampResult || this._rampFrom == null) return null;
    const cur = this.workout.current;
    this.rampResult = this.computeRamp(reason, cur);
    if (this.workout.inRamp) this.workout.endRamp();
    this._emit('rampDone', this.rampResult);
    return this.rampResult;
  }

  computeRamp(reason, step = null) {
    const P = this.samples.power.slice(this._rampFrom ?? 0);
    // include the seconds not recorded yet
    if (this._acc.n) P.push(this._acc.p / this._acc.n);
    let best = 0;
    if (P.length >= 60) {
      let sum = 0;
      for (let i = 0; i < P.length; i++) {
        sum += P[i];
        if (i >= 60) sum -= P[i - 60];
        if (i >= 59) best = Math.max(best, sum / 60);
      }
    } else best = P.length ? P.reduce((a, b) => a + b, 0) / P.length : 0;
    const w = this.workout;
    const s = step && step.kind === 'ramptest' ? step : w.steps.filter((x) => x.kind === 'ramptest').pop();
    return {
      reason,
      best1min: Math.round(best),
      ftp: Math.round(best * RAMP.ftpFactor),
      lastStepW: s ? s.from : null,
      lastStepSec: s ? Math.max(0, Math.round(Math.min(w.t, s.start + s.duration) - s.start)) : null,
      rampSeconds: P.length,
      valid: P.length >= 180 && best > 0,
      previousFtp: this.settings.profile.ftp,
    };
  }

  _record(target) {
    const a = this._acc;
    const S = this.samples;
    const p = this.path.route.sample(this.path.locate(this.s, this._loc).d, {});
    const [lat, lon] = this.path.route.latLon(p.x, p.z);
    S.t.push(Math.round(this.elapsed));
    S.dist.push(Math.round(this.s * 10) / 10);
    S.pos.push(Math.round(this._loc.d * 10) / 10);
    S.speed.push(Math.round(this.physics.v * 100) / 100);
    S.power.push(Math.round(a.n ? a.p / a.n : this.power));
    S.cad.push(a.cn ? Math.round(a.c / a.cn) : null);
    S.hr.push(a.hn ? Math.round(a.hr / a.hn) : null);
    S.grade.push(Math.round(this.path.gradeAt(this.s) * 10) / 10);
    S.alt.push(Math.round(this.altitude * 10) / 10);
    S.lat.push(Math.round(lat * 1e6) / 1e6);
    S.lon.push(Math.round(lon * 1e6) / 1e6);
    S.target.push(target == null ? null : Math.round(target));
    const ta = this._tacc;
    const ci = this.devices.controlInfo();
    const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
    S.tgrade.push(ta.n ? r1(ta.g / ta.n) : r1(this.trainerGrade));
    S.tconf.push(this.devices.mode === 'erg' ? r1(ci.confirmedPower) : r1(ci.confirmedGrade));
    const tv = this.devices.values.trainer;
    const fresh = !this.devices.simulator && tv.t && performance.now() - tv.t < 3000;
    S.tspeed.push(ta.spn ? r1(ta.sp / ta.spn) : fresh ? r1(tv.speed) : null);
    S.tpower.push(ta.tpn ? Math.round(ta.tp / ta.tpn) : fresh && tv.power != null ? Math.round(tv.power) : null);
    S.mode.push(this.devices.mode === 'erg' ? 'erg' : 'sim');
    S.ctl.push(ci.state);
    S.draft.push(this._behind ? Math.round(this.shelter * 100) : null);
    this._behind = false;
    this._acc = { p: 0, c: 0, cn: 0, hr: 0, hn: 0, n: 0 };
    this._tacc = { g: 0, n: 0, sp: 0, spn: 0, tp: 0, tpn: 0 };
  }

  // Which devices were used and how the trainer was driven (analysis file).
  _devicesSnapshot() {
    const d = this.devices;
    const slot = (r) => (d.slots[r].status === 'connected' ? { name: d.slots[r].name, kind: d.slots[r].kind } : null);
    const ci = d.controlInfo();
    return {
      trainer: d.simulator ? { name: 'Simulateur', kind: 'sim' } : slot('trainer'),
      power: slot('power'),
      hr: slot('hr'),
      cadence: slot('cadence'),
      control: { state: ci.state, text: ci.text, message: ci.message, stats: ci.stats, features: ci.features ? { sim: ci.features.sim, power: ci.features.power } : null },
    };
  }

  stop() {
    clearInterval(this._timer);
    this._timer = null;
    if (!this._stopped && this.startedAt) {
      this._stopped = true;
      this.devicesAtEnd = this._devicesSnapshot();
      this.devices.removeEventListener('log', this._onLog);
      if (!this.finished) this._record(this.target);
    }
    this.devices.setMode('sim');
    this.devices.setSimulation({ grade: 0 });
  }

  _legs() {
    const legs = this.path.legs.slice(0, this.path.now + 1);
    return { start: Math.min(...legs.map((q) => q.start)), end: Math.max(...legs.map((q) => q.end)), mode: 'seance', laps: 1, legs, total: this.s };
  }

  // Build the document saved in the history.
  toRideDoc() {
    const S = this.samples;
    const summary = computeSummary(S, this.settings.profile.ftp);
    summary.ascent = Math.round(this.ascent);
    const name = this.workoutDoc ? `${this.workoutDoc.name} — ${this.routeDoc.name}` : this.routeDoc.name;
    return {
      id: newId('r'),
      name,
      createdAt: this.startedAt,
      startedAt: this.startedAt,
      routeId: this.routeDoc.id,
      routeName: this.routeDoc.name,
      route: { name: this.routeDoc.name, points: this.routeDoc.points },
      pathOpts: this.path.legs ? this._legs() : { start: this.path.start, end: this.path.end, mode: this.path.mode, laps: this.path.laps === Infinity ? 'inf' : this.path.laps },
      profile: { ...this.settings.profile },
      bike: this.bike || null, // (its look: for the trophies, never for the speed)
      workout: this.workoutDoc ? { name: this.workoutDoc.name, segments: this.workout.marks ? this.workout.ridden(this.finished) : this.workoutDoc.segments } : null,
      day: this.day,
      samples: S,
      summary,
      rampTest: this.rampResult || null,
      sim: { difficulty: this.difficulty, descentFactor: this.descentFactor, position: this.settings.sim.position, cda: this.physics.cda, crr: this.physics.crr },
      devices: { start: this.devicesAtStart || null, end: this.devicesAtEnd || this._devicesSnapshot() },
      events: this.events,
    };
  }
}

export function computeSummary(S, ftp) {
  const n = S.t.length;
  const duration = n ? S.t[n - 1] : 0;
  const distance = n ? S.dist[n - 1] : 0;
  let pSum = 0, pMax = 0, cSum = 0, cN = 0, cMax = 0, hSum = 0, hN = 0, hMax = 0, vMax = 0, up = 0, down = 0;
  for (let i = 0; i < n; i++) {
    pSum += S.power[i];
    pMax = Math.max(pMax, S.power[i]);
    if (S.cad[i]) { cSum += S.cad[i]; cN++; cMax = Math.max(cMax, S.cad[i]); }
    if (S.hr[i]) { hSum += S.hr[i]; hN++; hMax = Math.max(hMax, S.hr[i]); }
    vMax = Math.max(vMax, S.speed[i]);
    if (i) {
      const dz = S.alt[i] - S.alt[i - 1];
      if (Math.abs(dz) < 30) (dz > 0 ? (up += dz) : (down -= dz));
    }
  }
  // normalized power: 30 s rolling average ^4
  let np = 0;
  if (n > 30) {
    let roll = 0, sum4 = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
      roll += S.power[i];
      if (i >= 30) roll -= S.power[i - 30];
      if (i >= 29) {
        sum4 += Math.pow(roll / 30, 4);
        cnt++;
      }
    }
    np = Math.pow(sum4 / cnt, 0.25);
  } else np = n ? pSum / n : 0;
  const avgPower = n ? pSum / n : 0;
  const kj = (avgPower * duration) / 1000;
  const ifac = ftp ? np / ftp : 0;
  return {
    duration,
    distance,
    avgSpeed: duration ? distance / duration : 0,
    maxSpeed: vMax,
    avgPower: Math.round(avgPower),
    maxPower: Math.round(pMax),
    np: Math.round(np),
    if: Math.round(ifac * 100) / 100,
    tss: ftp ? Math.round(((duration * np * ifac) / (ftp * 3600)) * 100) : 0,
    avgCadence: cN ? Math.round(cSum / cN) : null,
    maxCadence: cMax || null,
    avgHr: hN ? Math.round(hSum / hN) : null,
    maxHr: hMax || null,
    ascent: Math.round(up),
    descent: Math.round(down),
    kj: Math.round(kj),
    kcal: Math.round(kj * 1.05),
  };
}

// Light summary stored next to each ride, used by the lists and the statistics
// (v2 adds the power curve, the weight at the time of the ride and the load).
export const RIDE_META_VERSION = 14; // 14: the rides of a real trainer count again; 13: no record on the simulator; 3: session analysis score; 4: records over 1 s; 5: simulator, great climbs; 6: its road, for the map; 7: drift of the heart; 8: where it comes from; 9: time in each power zone; 10: which parts of its route; 11: on which bike
export function rideMeta(doc) {
  const s = doc.summary, box = rideBox(doc), sim = simulated(doc);
  return {
    v: RIDE_META_VERSION,
    id: doc.id,
    name: doc.name,
    createdAt: doc.createdAt,
    routeId: doc.routeId || null,
    routeName: doc.routeName,
    duration: s.duration,
    distance: s.distance,
    avgPower: s.avgPower,
    maxPower: s.maxPower,
    np: s.np,
    tss: s.tss,
    kj: s.kj,
    ascent: s.ascent,
    avgHr: s.avgHr,
    weightKg: doc.profile?.weightKg || null,
    ftp: doc.profile?.ftp || null,
    curve: powerCurve(doc.samples?.power || []).curve,
    zones: zonesOf(doc.samples, doc.profile?.ftp),
    parts: partsOf(doc.samples),
    // (the first one of all for the rides older than the garage, none for the ones made elsewhere)
    bike: doc.source === 'strava' ? null : doc.bike || 'route',
    prs: sim ? null : doc.prs || null,
    ...(doc.note ? { note: doc.note } : {}),
    chase: doc.chase ? { kind: doc.chase.kind, sec: doc.chase.sec, won: !!doc.chase.won } : null,
    race: doc.race ? { place: doc.race.place, many: doc.race.rows.length, ...(doc.race.tour ? { tour: { of: doc.race.tour.of, place: doc.race.tour.place, last: doc.race.tour.last } } : {}) } : null,
    workout: doc.workout ? doc.workout.name : null,
    strava: doc.strava || null,
    ...reviewFacts(doc),
    ...(doc.source === 'strava' ? { from: 'strava' } : {}),
    box,
    sim,
    cols: climbedCols(doc.samples || {}, box),
    trace: box ? traceOf(doc.samples) : '',
  };
}

// Area covered by the ride [minLat, minLon, maxLat, maxLon], to know at once
// which segments it can hold; null without a real position.
export function rideBox(doc) {
  if (!doc.samples || (doc.route && doc.route.synthetic)) return null;
  return boxOf(doc.samples.lat || [], doc.samples.lon || []);
}

function reviewFacts(doc) {
  try {
    const r = reviewRide(doc), { hrDrift, even, duration } = r.facts;
    return { review: r.score == null ? null : { score: r.score, grade: r.grade }, ...(even && hrDrift != null && duration >= 2400 ? { drift: hrDrift } : {}) };
  } catch {
    return { review: null };
  }
}
