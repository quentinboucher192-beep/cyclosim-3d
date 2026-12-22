// The figures of one ride, picture by picture: the usual pace, the pictures
// that lasted too long (slowdowns), the figures of each second, the sums.
// Nothing here touches the page or the disk (see session.js), so that the
// tests can feed it with made-up pictures.
import { perf } from './perf.js';
import { explain } from './causes.js';

const RING = 1024; // last pictures (the times of the graphics card come later)
const PACE = 256; // last intervals, for the usual pace
const KEPT = 400; // slowdowns kept with their details: the worst ones
const PER_MINUTE = 25; // …and in one minute, so that one bad moment does not hide the others
const WAIT = 1200; // before a slowdown is explained (ms): late figures are in
const SPAN = 64; // room for the parts of a slowdown
const SLEEP = 20000; // no picture for that long: the computer slept (ms)

// Figures of each second (the order of the columns in the file too).
// images: pictures a second (over the time that was really covered)
export const COLS = ['images', 'pire_ms', 'calcul_ms', 'carte_ms', 'appels', 'triangles_k', 'memoire_mo', 'distance_m', 'temps_s', 'ralentis', 'retards', 'etat'];
const NC = COLS.length;
export const ETAT = { pause: 1, cache: 2, demarrage: 4 };
// Figures of the computer, read every 5 seconds (session.js).
export const RELEVES = ['s', 'processeur_pct', 'memoire_libre_mo', 'cpu_principal', 'cpu_page', 'cpu_graphique', 'mo_principal', 'mo_page', 'mo_graphique', 'retard_principal_ms', 'batterie', 'limite_vitesse_pct', 'programmes', 'textures', 'geometries', 'autres_programmes_pct', 'taille_image_pct'];
// Intervals between two pictures, by length (ms)
export const BINS = [9, 14, 18, 22, 28, 36, 45, 60, 90, 140, 250, 500, 1000, Infinity];

const round = (v, d = 1) => Math.round(v * d) / d;

export class Recorder {
  // seconds: how many seconds can be kept; heap: () => MB used, or null
  constructor({ seconds = 6 * 3600, heap = null } = {}) {
    this.heap = heap;
    this.low = 36;
    this.timer = null; // CardTimer
    this.info = null; // renderer.info
    this.skip = false;
    this.hidden = false; // the window is not shown…
    this.away = false; // …or was not at some time since the last picture
    this.out = false; // …nor the time before: the same absence
    this.seq = -1;
    this.t = this.t0 = 0; // start of this picture, and of the first one
    this.s = this.time = 0;
    this.still = true;
    this.cpu = 0;
    // last pictures
    this.rSeq = new Float64Array(RING).fill(-1);
    this.rCard = new Float32Array(RING).fill(-1);
    // usual pace: median of the last seconds
    this.pace = new Float32Array(PACE);
    this.paceN = 0;
    this.sorted = new Float32Array(PACE);
    this.usual = 0;
    this.warm = false;
    // usual time of each part, and of the card
    this.avg = new Float64Array(48);
    this.card0 = -1;
    this.calls = this.tris = 0;
    this.last = { programs: 0, textures: 0, geometries: 0 };
    this.fresh = new Float64Array(3); // new ones in this picture
    this.freshNames = [];
    this.heapNow = this.heapAt = 0;
    // seconds
    this.rows = new Float32Array(seconds * NC);
    this.maxRows = seconds;
    this.nRows = 0;
    this.sec = 0;
    this.c = new Float64Array(NC); // the second that is running
    this.covered = 0; // (ms of it that were drawn: less after a pause of the measures)
    this.cardSum = this.cardN = 0;
    this.sentRows = 0;
    // slowdowns
    this.pending = [];
    this.events = [];
    this.fresh60 = []; // of the last minute, not written yet
    this.signs = { long: [], main: [], window: [], load: [] };
    this.toolMs = 0;
    this.sum = {
      duree: 0, actif: 0, images: 0, distance: 0,
      pire: 0, plus_long: 0, // the longest picture and the longest slowdown (ms)
      ralentissements: 0, perdu: 0, retards: 0, lent: 0, seuil_lent: this.low,
      causes: {}, parties: {}, km: {}, ecartes: { fenetre: 0, veille: 0 },
      demarrage: { pire: 0, perdu: 0, s: 0 },
      non_detailles: 0,
    };
    this.histo = new Float64Array(BINS.length);
    this.partSum = new Float64Array(48);
    this.partMax = new Float64Array(48);
    this.fps = new Float64Array(400); // seconds by number of pictures (for the median)
  }

  // hz: pictures a second that the screen can show (0: not known). A second
  // with fewer pictures than `low` is slow: 30 regular pictures a second are a
  // low pace, not a series of slowdowns.
  setScreen(hz) {
    this.low = this.sum.seuil_lent = Math.round(Math.min(36, hz > 20 ? hz * 0.7 : 36));
  }

  // ------------------------------------------------- called by the ride ---
  // A new picture starts (t: now), so the previous one is over: it lasted from
  // its own start to this one, with all that was done in between.
  picture(t, s, time, still) {
    if (this.timer) this.timer.read(this);
    if (this.seq < 0) this.t0 = t;
    else if (this.skip || this.away || t - this.t > SLEEP) this._gap(t);
    else this._close(t);
    this.skip = false;
    this.out = this.away;
    this.away = this.hidden;
    this.seq++;
    const i = this.seq & (RING - 1);
    this.rSeq[i] = this.seq;
    this.rCard[i] = -1;
    this.t = t;
    this.s = s;
    this.time = time;
    this.still = still || this.hidden;
    this.cpu = 0;
    this.calls = this.tris = 0;
    this.fresh[0] = this.fresh[1] = this.fresh[2] = 0;
    perf.inPic.fill(0);
    perf.between.fill(0);
    perf.tally.fill(0);
    this.toolMs += performance.now() - t;
  }

  pictureEnd(b) {
    this.cpu = b - this.t;
  }

  drawBegin() {
    const f = this.info;
    if (f) {
      // the shadows and the reflections are drawings of the same picture
      f.autoReset = false;
      f.reset();
    }
    if (this.timer) this.timer.begin(this.seq);
  }

  drawEnd() {
    if (this.timer) this.timer.end();
    const f = this.info;
    if (!f) return;
    this.calls = f.render.calls;
    this.tris = f.render.triangles;
    const p = f.programs ? f.programs.length : 0, l = this.last;
    this.fresh[0] += p - l.programs;
    this.fresh[1] += f.memory.textures - l.textures;
    this.fresh[2] += f.memory.geometries - l.geometries;
    if (p > l.programs && this.warm && this.freshNames.length < 60) for (let i = l.programs; i < p; i++) this.freshNames.push([this.seq, f.programs[i]]);
    l.programs = p;
    l.textures = f.memory.textures;
    l.geometries = f.memory.geometries;
  }

  // Time of the graphics card for a picture of a moment ago.
  card(seq, ms) {
    const i = seq & (RING - 1);
    if (this.rSeq[i] !== seq) return;
    this.rCard[i] = ms;
    this.cardSum += ms;
    this.cardN++;
    // (the first pictures, much longer, say nothing of the usual ones)
    if (this.card0 < 0 || !this.warm) this.card0 = this.card0 < 0 ? ms : Math.min(ms, this.card0);
    else this.card0 += (Math.min(ms, this.card0 * 3) - this.card0) * 0.05;
  }

  // ------------------------------------------------- end of one picture ---
  // Time that is nobody's fault: a video was being exported, the window was
  // hidden (the pictures may go on, for nobody), the computer slept.
  _gap(t) {
    if (!this.skip && !(this.away && this.out)) this.sum.ecartes[this.away ? 'fenetre' : 'veille']++;
    const { still, hidden } = this;
    this.still = true;
    this.hidden = this.away;
    this._second(Math.floor((t - this.t0) / 1000));
    this.still = still;
    this.hidden = hidden;
    this.paceN = 0;
  }

  _close(t) {
    const dur = t - this.t;
    if (!(dur > 0)) return;
    const sec = Math.floor((t - this.t0) / 1000);
    if (sec !== this.sec) this._second(sec);
    const S = this.sum, c = this.c, usual = this.usual;
    const limit = usual + Math.max(20, 1.2 * usual);
    const slow = this.warm && !this.still && dur > limit;
    let h0 = this.heapNow;
    if (this.heap && (slow || t - this.heapAt > 250)) {
      this.heapNow = this.heap();
      this.heapAt = t;
    }
    this._pace(dur);
    const n = perf.names.length, P = perf.inPic, B = perf.between;
    if (!this.warm) {
      if (dur > S.demarrage.pire) S.demarrage.pire = dur;
      if (dur > 100) S.demarrage.perdu += dur - 33;
      // (the first pictures prepare everything: the pace is not known yet)
      if (this.seq >= 12 && t - this.t0 > 3000) {
        this.warm = true;
        S.demarrage.s = (t - this.t0) / 1000;
        for (let k = 0; k < n; k++) this.avg[k] = Math.min(this.avg[k], usual);
      }
    }
    if (slow) this._slow(t, dur, usual, h0);
    else {
      const w = this.warm ? 0.05 : 0.3;
      for (let k = 0; k < n; k++) this.avg[k] += (P[k] + B[k] - this.avg[k]) * w;
      if (this.warm && !this.still && dur > usual * 1.5 && dur > usual + 6) {
        S.retards++;
        c[10]++;
      }
    }
    c[0]++;
    this.covered += dur;
    if (dur > c[1]) c[1] = dur;
    c[2] += this.cpu;
    c[4] += this.calls;
    c[5] += this.tris / 1000;
    if (this.still) return;
    // the sums: only while the rider rides
    S.images++;
    S.actif += dur / 1000;
    for (let k = 0; k < n; k++) {
      const ms = P[k] + B[k];
      this.partSum[k] += ms;
      if (ms > this.partMax[k]) this.partMax[k] = ms;
    }
    let b = 0;
    while (dur >= BINS[b]) b++;
    this.histo[b]++;
  }

  // The usual pace: the median of the last 4 seconds (16 pictures at least).
  _pace(dur) {
    this.pace[this.paceN++ & (PACE - 1)] = dur;
    if (this.usual && this.paceN & 7) return;
    const all = Math.min(this.paceN, PACE);
    const n = Math.min(all, Math.max(16, Math.min(PACE, Math.round(4000 / (this.usual || 16)))));
    const v = this.sorted;
    for (let i = 0; i < n; i++) v[i] = this.pace[(this.paceN - 1 - i) & (PACE - 1)];
    for (let i = n; i < PACE; i++) v[i] = Infinity;
    v.sort();
    this.usual = v[n >> 1];
  }

  // A picture that lasted too long. Close ones make one slowdown.
  _slow(t, dur, usual, h0) {
    let e = this.pending.length ? this.pending[this.pending.length - 1] : null;
    if (!e || this.t - e.end > 300 || e.end - e.start > 5000) {
      if (this.pending.length > 40) this._explain(this.pending.shift()); // (never a long queue)
      e = {
        start: this.t, end: t, seq: this.seq, seq1: this.seq, time: this.time, s: this.s,
        n: 0, worst: 0, lost: 0, usual, cpu: 0, calls: 0, tris: 0, heap: [h0, this.heapNow], card0: this.card0,
        pic: new Float32Array(SPAN), gap: new Float32Array(SPAN), avg: new Float32Array(SPAN), tally: new Float64Array(SPAN), fresh: new Float64Array(3),
      };
      this.pending.push(e);
    }
    const P = perf.inPic, B = perf.between, T = perf.tally;
    e.end = t;
    e.seq1 = this.seq;
    e.n++;
    e.lost += dur - usual;
    if (dur > e.worst) e.worst = dur;
    e.cpu += this.cpu;
    e.calls = Math.max(e.calls, this.calls);
    e.tris = Math.max(e.tris, this.tris);
    e.heap[1] = this.heapNow;
    for (let k = 0; k < perf.names.length; k++) {
      e.pic[k] += P[k];
      e.gap[k] += B[k];
      e.avg[k] += this.avg[k];
    }
    for (let k = 0; k < perf.tallyNames.length; k++) e.tally[k] += T[k];
    for (let k = 0; k < 3; k++) e.fresh[k] += this.fresh[k];
    this.c[9]++;
    if (e.n === 1) this.sum.ralentissements++;
    this.sum.perdu += dur - usual;
  }

  _second(sec) {
    const c = this.c, n = c[0], S = this.sum, rate = n ? Math.round((n * 1000) / this.covered) : 0;
    while (this.nRows < sec) {
      const first = this.nRows === this.sec;
      if (this.nRows < this.maxRows) {
        const o = this.nRows * NC, R = this.rows;
        if (first) {
          R[o] = rate;
          R[o + 1] = c[1];
          R[o + 2] = n ? c[2] / n : 0;
          R[o + 4] = n ? c[4] / n : 0;
          R[o + 5] = n ? c[5] / n : 0;
          R[o + 9] = c[9];
          R[o + 10] = c[10];
        }
        // (no picture at all during a freeze: the line is there, with zeros)
        R[o + 3] = first && this.cardN ? this.cardSum / this.cardN : -1;
        R[o + 6] = this.heapNow;
        R[o + 7] = this.s;
        R[o + 8] = this.time;
        R[o + 11] = (this.still ? ETAT.pause : 0) | (this.hidden ? ETAT.cache : 0) | (this.warm ? 0 : ETAT.demarrage);
      }
      if (!this.still && this.warm && (n || !first)) {
        const f = first ? rate : 0;
        this.fps[Math.min(399, f)]++;
        if (f < this.low) S.lent++;
      }
      this.nRows++;
    }
    this.sec = sec;
    S.duree = sec;
    S.distance = Math.max(S.distance, this.s);
    c.fill(0);
    this.covered = this.cardSum = this.cardN = 0;
  }

  // ------------------------------------- once a second, between pictures ---
  // Explains the slowdowns whose late figures are in. all: at the end.
  settle(now, all = false) {
    while (this.pending.length && (all || this.pending[0].end + WAIT < now)) this._explain(this.pending.shift());
  }

  _explain(e) {
    const g = this.signs, S = this.sum;
    // the window was resized, hidden or left: the system did it
    if (g.window.some((w) => w.t > e.start - 300 && w.t < e.end + 400)) {
      S.ecartes.fenetre++;
      S.ralentissements--;
      S.perdu -= e.lost;
      return;
    }
    const parties = [];
    for (let k = 0; k < perf.names.length; k++) {
      const ms = e.pic[k] + e.gap[k];
      if (ms > 0.4) parties.push([perf.names[k], round(ms, 10), round(e.avg[k], 10), round(e.gap[k], 10)]);
    }
    parties.sort((a, b) => b[1] - a[1]);
    let carte = -1;
    for (let q = Math.max(0, e.seq - 1); q <= e.seq1; q++) {
      const i = q & (RING - 1);
      if (this.rSeq[i] === q && this.rCard[i] >= 0) carte = Math.max(carte, this.rCard[i]);
    }
    const compteurs = {};
    for (let k = 0; k < perf.tallyNames.length; k++) if (e.tally[k]) compteurs[perf.tallyNames[k]] = e.tally[k];
    ['programmes', 'textures', 'geometries'].forEach((k, i) => e.fresh[i] && (compteurs[k] = e.fresh[i]));
    // what the browser saw of these pictures: the scripts, the page layout
    const long = g.long.filter((l) => l.start < e.end && l.end > e.start);
    const scripts = long.flatMap((l) => l.scripts || []).filter((s) => s.start < e.end + 5 && s.start + s.ms > e.start - 5).sort((a, b) => b.ms - a.ms).slice(0, 3)
      .map((s) => ({ ms: Math.round(s.ms), quoi: s.who, ou: s.where, ...(s.layout > 1 ? { mise_en_page_ms: Math.round(s.layout) } : {}) }));
    const page = long.reduce((m, l) => Math.max(m, l.layout || 0), 0);
    const main = g.main.filter((m) => m.at < e.end + 30 && m.at + m.ms > e.start - 30).sort((a, b) => b.ms - a.ms)[0];
    let charge = 0, autres = 0;
    for (const l of g.load) {
      if (l.t < e.start - 1000 || l.t > e.end + 6000) continue;
      charge = Math.max(charge, l.load);
      autres = Math.max(autres, l.others || 0);
    }
    const matieres = [];
    for (const [q, p] of this.freshNames) if (q >= e.seq && q <= e.seq1) matieres.push(programName(p));
    const ev = {
      t: round((e.start - this.t0) / 1000, 10),
      temps: Math.round(e.time),
      m: Math.round(e.s),
      ms: Math.round(e.end - e.start),
      pire: Math.round(e.worst),
      images: e.n,
      perdu: Math.round(e.lost),
      habituel: round(e.usual, 10),
      calcul: round(e.cpu, 10),
      carte: round(carte, 10),
      carteHabituelle: round(e.card0, 10),
      parties,
      compteurs,
      appels: Math.round(e.calls),
      triangles: Math.round(e.tris),
      tas: [Math.round(e.heap[0]), Math.round(e.heap[1])],
      page: Math.round(page),
      charge: Math.round(charge),
      autres: Math.round(autres),
      ...(scripts.length ? { scripts } : {}),
      ...(main ? { principal: { ms: Math.round(main.ms), ...(main.canal ? { canal: main.canal } : {}) } } : {}),
      ...(matieres.length ? { matieres } : {}),
    };
    const why = explain(ev);
    ev.cause = why.cause;
    ev.sur = why.sur;
    ev.pourquoi = why.pourquoi;
    // the sums of all the slowdowns, kept with details or not
    S.pire = Math.max(S.pire, ev.pire);
    S.plus_long = Math.max(S.plus_long, ev.ms);
    add(S.causes, why.cause, ev);
    const km = Math.floor(e.s / 1000);
    if (S.km[km] || Object.keys(S.km).length < 600) {
      const k = add(S.km, km, ev);
      k.causes = k.causes || {};
      k.causes[why.cause] = (k.causes[why.cause] || 0) + ev.perdu;
    }
    for (const [name, ms, usual] of parties) if (ms - usual > 0.5) S.parties[name] = round((S.parties[name] || 0) + ms - usual, 10);
    if (keep(this.events, ev, KEPT)) S.non_detailles++;
    keep(this.fresh60, ev, PER_MINUTE);
  }

  // Pictures a second that half of the seconds do better than.
  median() {
    let n = 0;
    for (const v of this.fps) n += v;
    let k = 0, x = 0;
    while (k < 400 && (x += this.fps[k]) < n / 2) k++;
    return n ? k : 0;
  }

  // The sums so far, as they are written.
  summary() {
    const S = this.sum, n = Math.max(1, S.images), parts = {};
    for (let k = 0; k < perf.names.length; k++) if (this.partSum[k] > 0) parts[perf.names[k]] = { moyenne: round(this.partSum[k] / n, 100), pire: Math.round(this.partMax[k]), perdu: Math.round(S.parties[perf.names[k]] || 0) };
    return {
      ...S,
      duree: Math.round(S.duree),
      actif: round(S.actif, 10),
      distance: Math.round(S.distance),
      perdu: Math.round(S.perdu),
      demarrage: { s: round(S.demarrage.s, 10), pire: Math.round(S.demarrage.pire), perdu: Math.round(S.demarrage.perdu) },
      moyenne: round(S.actif > 0 ? S.images / S.actif : 0, 10),
      mediane: this.median(),
      parties: parts,
      histogramme: Array.from(this.histo),
      outil: { ms_par_image: round(this.toolMs / Math.max(1, this.seq), 10000), parties_ouvertes: perf.broken, erreurs: perf.failures },
    };
  }

  // What was not written yet: { lignes, ralentis }
  take(all = false) {
    const from = this.sentRows, to = Math.min(this.nRows, this.maxRows), lignes = [];
    for (let r = from; r < to; r++) lignes.push(rowOf(this.rows, r));
    this.sentRows = to;
    const ralentis = this.fresh60;
    this.fresh60 = [];
    return { depuis: from, lignes, ralentis, bilan: this.summary(), ...(all ? { fin: true } : {}) };
  }
}

const DIGITS = [1, 1, 100, 100, 1, 1, 1, 1, 1, 1, 1, 1];
function rowOf(R, r) {
  const out = new Array(NC);
  for (let k = 0; k < NC; k++) out[k] = round(R[r * NC + k], DIGITS[k]);
  return out;
}

function add(box, key, ev) {
  const c = (box[key] = box[key] || { n: 0, perdu: 0, pire: 0 });
  c.n++;
  c.perdu += ev.perdu;
  c.pire = Math.max(c.pire, ev.pire);
  return c;
}

// Keeps the worst ones, in the order of time. Returns true when one was dropped.
export function keep(list, ev, max) {
  list.push(ev);
  if (list.length <= max) return false;
  let k = 0;
  for (let i = 1; i < list.length; i++) if (list[i].perdu < list[k].perdu) k = i;
  list.splice(k, 1);
  return true;
}

// "MeshLambertMaterial" and the end of its key: enough to find it in the code.
function programName(p) {
  const key = String(p.cacheKey || '');
  return `${p.name || p.type || '?'} · ${key.slice(-60).replace(/\s+/g, ' ')}`;
}
