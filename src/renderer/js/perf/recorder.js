// The figures of one ride, picture by picture: the usual pace, the pictures
// that lasted too long (slowdowns), the figures of each second, the sums.
// Nothing here touches the page or the disk (see session.js), so that the
// tests can feed it with made-up pictures.
import { perf } from './perf.js';
import { explain, isFull } from './causes.js';

const RING = 1024; // last pictures (the times of the graphics card come later)
const PACE = 512; // last intervals, for the usual pace…
const PACE_MS = 4000; // …and the time they go back to
const PER_MINUTE = 25; // slowdowns kept with their details in a minute: the worst ones
const WAIT = 1200; // before a slowdown is explained (ms): late figures are in
const SPAN = 64; // room for the parts of a slowdown
const LONG = 10000; // no picture for that long: the computer slept, or it is stuck (ms)
const JUMP = 2000; // after a jump, the scenery is built for a moment (ms)
const RESET = 5000; // after a stop of the graphics card, everything is sent again (ms)
const FREEZE = 200; // so much more than the usual pace is a freeze of its own (ms)
// what makes a drawing long for the graphics card, noted for every picture
const SENT = ['shadersPrepares', 'pixelsEnvoyes', 'ombresLointaines', 'taillesImage'];

// Figures of each second (the order of the columns in the file too).
// images: pictures a second (over the time that was really covered)
export const COLS = ['images', 'pire_ms', 'calcul_ms', 'carte_ms', 'appels', 'triangles_k', 'memoire_mo', 'distance_m', 'temps_s', 'ralentis', 'retards', 'etat'];
const NC = COLS.length;
export const ETAT = { pause: 1, cache: 2, demarrage: 4 };
// Figures of the computer, read every 5 seconds (session.js).
export const RELEVES = ['s', 'processeur_pct', 'memoire_libre_mo', 'cpu_principal', 'cpu_page', 'cpu_graphique', 'mo_principal', 'mo_page', 'mo_graphique', 'retard_principal_ms', 'batterie', 'limite_vitesse_pct', 'programmes', 'textures', 'geometries', 'autres_programmes_pct', 'taille_image_pct', 'images_par_decor', 'allegement'];
// Intervals between two pictures, by length (ms)
export const BINS = [9, 14, 18, 22, 28, 36, 45, 60, 90, 140, 250, 500, 1000, Infinity];

const round = (v, d = 1) => Math.round(v * d) / d;

export class Recorder {
  // seconds: how many seconds can be kept
  constructor({ seconds = 6 * 3600 } = {}) {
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
    this.rT = new Float64Array(RING);
    this.rCard = new Float32Array(RING).fill(-1);
    this.rSent = new Float32Array(RING * SENT.length);
    // usual pace: median of the last seconds
    this.pace = new Float32Array(PACE);
    this.paceN = 0;
    this.sorted = new Float32Array(PACE);
    this.usual = 0;
    this.warm = false;
    this.jumpAt = -Infinity; // last time that the rider was put elsewhere
    this.lostAt = -Infinity; // last stop of the graphics card
    // usual time of each part, and of the card
    this.avg = new Float64Array(48);
    this.card0 = -1;
    this.calls = this.tris = 0;
    this.last = { programs: 0, textures: 0, geometries: 0 };
    this.fresh = new Float64Array(3); // new ones in this picture
    this.freshNames = [];
    this.heap = this.heap0 = 0; // memory in use (MB), told from time to time; at the start of the picture
    // seconds
    this.rows = new Float32Array(seconds * NC);
    this.maxRows = seconds;
    this.nRows = 0;
    this.looked = 0; // (rows already given by lastSecond)
    this.sec = 0;
    this.before = 0; // state of the start of this second, when it was left out
    this.c = new Float64Array(NC); // the second that is running
    this.covered = 0; // (ms of it that were drawn: less after a pause of the measures)
    this.cardSum = this.cardN = 0;
    this.cardAll = this.cardAllN = 0; // (of the whole session)
    this.loads = this.loadsHigh = 0; // times the computer was looked at, and was full of other programs
    this.sentRows = 0;
    // slowdowns
    this.pending = [];
    this.fresh60 = []; // of the last minute, not written yet
    this.signs = { long: [], main: [], window: [], load: [], memory: [] };
    this.toolMs = 0;
    this.sum = {
      duree: 0, actif: 0, images: 0, distance: 0,
      pire: 0, plus_long: 0, // the longest picture and the longest slowdown (ms)
      ralentissements: 0, perdu: 0, retards: 0, lent: 0, seuil_lent: this.low, // (retards: pictures out of step)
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
    else if (this.skip || this.away) this._gap(t);
    else this._close(t);
    this.skip = false;
    this.out = this.away;
    this.away = this.hidden;
    this.seq++;
    const i = this.seq & (RING - 1);
    this.rSeq[i] = this.seq;
    this.rT[i] = t;
    this.rCard[i] = -1;
    this.t = t;
    this.s = s;
    this.time = time;
    this.still = still || this.hidden;
    this.cpu = 0;
    this.heap0 = this.heap;
    this.calls = this.tris = 0;
    this.fresh[0] = this.fresh[1] = this.fresh[2] = 0;
    perf.clear();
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
    if (p > l.programs && this.warm) {
      for (let i = l.programs; i < p; i++) this.freshNames.push([this.seq, f.programs[i]]);
      if (this.freshNames.length > 60) this.freshNames.splice(0, this.freshNames.length - 60);
    }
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
    if (this.warm && !this.still) {
      this.cardAll += ms;
      this.cardAllN++;
    }
    // (the first pictures, much longer, say nothing of the usual ones)
    if (this.card0 < 0 || !this.warm) this.card0 = this.card0 < 0 ? ms : Math.min(ms, this.card0);
    else this.card0 += (Math.min(ms, this.card0 * 3) - this.card0) * 0.05;
  }

  // The card stopped (a driver that hangs is started again by the system), or it
  // is back: its new counters and its new timer.
  lost(t, info = this.info, timer = this.timer) {
    this.lostAt = t;
    this.info = info;
    this.timer = timer;
    this.last = { programs: 0, textures: 0, geometries: 0 };
  }

  // Memory in use (MB), every 5 seconds and after a whole clean-up.
  memory(mb) {
    this.heap = mb;
  }

  // Load of the computer (%), every 5 seconds: all of it, and the other programs.
  load(all, others) {
    this.signs.load.push({ t: performance.now(), load: all, others });
    if (this.signs.load.length > 20) this.signs.load.shift();
    this.loads++;
    if (isFull(all, others)) this.loadsHigh++;
  }

  // ------------------------------------------------- end of one picture ---
  // Time that is nobody's fault: a video was being exported, the window was
  // hidden (the pictures may go on, for nobody).
  _gap(t) {
    if (!this.skip && !this.out) this.sum.ecartes.fenetre++;
    this._aside(t, this.away);
    this.paceN = 0;
  }

  // The seconds until t are left out.
  _aside(t, hidden) {
    const old = { still: this.still, hidden: this.hidden };
    this.still = true;
    this.hidden = hidden;
    this._second(Math.floor((t - this.t0) / 1000));
    this.before = ETAT.pause | (hidden ? ETAT.cache : 0);
    Object.assign(this, old);
  }

  _close(t) {
    const dur = t - this.t, long = dur > LONG;
    if (!(dur > 0)) return;
    const sec = Math.floor((t - this.t0) / 1000);
    if (long) this._aside(t, false); // (until it is known what it was, see _explain)
    else if (sec !== this.sec) this._second(sec);
    const S = this.sum, c = this.c, usual = this.usual;
    const limit = usual + Math.max(20, 1.2 * usual);
    const slow = this.warm && !this.still && dur > limit;
    if (!long) this._pace(dur);
    if (perf.counted('sauts')) this.jumpAt = t;
    const o = (this.seq & (RING - 1)) * SENT.length;
    for (let k = 0; k < SENT.length; k++) this.rSent[o + k] = perf.counted(SENT[k]);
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
    if (slow) this._slow(t, dur, usual);
    else if (!long) {
      const w = this.warm ? 0.05 : 0.3;
      for (let k = 0; k < n; k++) this.avg[k] += (P[k] + B[k] - this.avg[k]) * w;
      // out of step, too little for a slowdown: the eye sees it when it comes
      // often. (Every other picture late: the usual one is late, so the good
      // ones are early. A fast screen can miss a turn, nobody sees 14 ms.)
      if (this.warm && !this.still && (dur > Math.max(24, usual * 1.5) || (usual > 24 && dur < usual / 1.5))) {
        S.retards++;
        c[10]++;
      }
    }
    if (long) return;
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
    const all = Math.min(this.paceN, PACE), v = this.sorted;
    let n = 0, span = 0;
    while (n < all && (n < 16 || span < PACE_MS)) {
      v[n] = this.pace[(this.paceN - 1 - n) & (PACE - 1)];
      span += v[n++];
    }
    v.fill(Infinity, n);
    v.sort();
    this.usual = v[n >> 1];
  }

  // A picture that lasted too long. Close ones make one slowdown, except a long
  // freeze that is made by the work of the application in the middle of pictures
  // that something else holds up (or the reverse): two troubles, two causes.
  _slow(t, dur, usual) {
    const P = perf.inPic, B = perf.between, T = perf.tally, more = dur - usual;
    let work = 0;
    for (let k = 0; k < perf.names.length; k++) work += Math.max(0, P[k] + B[k] - this.avg[k]);
    const ours = work >= more / 2;
    let e = this.pending.length ? this.pending[this.pending.length - 1] : null;
    if (!e || this.t - e.end > 300 || e.end - e.start > 5000 || (ours !== e.ours && (more > FREEZE || (e.worst - e.usual > FREEZE && this.t - e.peak > 300)))) {
      if (this.pending.length > 40) this._explain(this.pending.shift()); // (never a long queue)
      e = {
        start: this.t, end: t, seq: this.seq, seq1: this.seq, time: this.time, s: this.s,
        n: 0, worst: 0, peak: 0, ours, lost: 0, spent: 0, usual, cpu: 0, calls: 0, tris: 0, heap: this.heap0, card0: this.card0,
        pic: new Float32Array(SPAN), gap: new Float32Array(SPAN), avg: new Float32Array(SPAN), tally: new Float64Array(SPAN), fresh: new Float64Array(3),
        call: '', callMs: 0, bigW: 0, bigH: 0,
        jump: this.t - this.jumpAt < JUMP, reset: this.t - this.lostAt < RESET, stuck: null,
      };
      this.pending.push(e);
    }
    e.end = t;
    e.seq1 = this.seq;
    e.n++;
    if (dur > LONG) e.stuck = [this.t, t];
    e.lost += more;
    e.spent += dur;
    if (dur > e.worst) {
      e.worst = dur; // (the longest one says what the slowdown is made of)
      e.peak = t;
      e.ours = ours;
    }
    if (perf.longest > e.callMs) {
      e.callMs = perf.longest;
      e.call = perf.longestName;
    }
    if (perf.sentW * perf.sentH > e.bigW * e.bigH) {
      e.bigW = perf.sentW;
      e.bigH = perf.sentH;
    }
    e.cpu += this.cpu;
    e.calls = Math.max(e.calls, this.calls);
    e.tris = Math.max(e.tris, this.tris);
    for (let k = 0; k < perf.names.length; k++) {
      e.pic[k] += P[k];
      e.gap[k] += B[k];
      e.avg[k] += this.avg[k];
    }
    for (let k = 0; k < perf.tallyNames.length; k++) e.tally[k] += T[k];
    for (let k = 0; k < 3; k++) e.fresh[k] += this.fresh[k];
    this.c[9]++;
    if (e.n === 1) this.sum.ralentissements++;
    this.sum.perdu += more;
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
        R[o + 6] = this.heap;
        R[o + 7] = this.s;
        R[o + 8] = this.time;
        // (no picture in what was left of a second that began aside: still aside)
        R[o + 11] = (this.still ? ETAT.pause : 0) | (this.hidden ? ETAT.cache : 0) | (this.warm ? 0 : ETAT.demarrage) | (first && !n ? this.before : 0);
      }
      if (!this.still && this.warm && (n || !first)) {
        const f = first ? rate : 0;
        this.fps[Math.min(399, f)]++;
        if (f < this.low) S.lent++;
      }
      this.nRows++;
    }
    this.sec = sec;
    this.before = 0;
    S.duree = sec;
    S.distance = Math.max(S.distance, this.s);
    c.fill(0);
    this.covered = this.cardSum = this.cardN = 0;
  }

  // The last second that is over and has a picture (a slow one can last several
  // seconds). null: none since the last call, a pause, the start.
  // { t (s), m (distance), card (ms, -1: not known), calls, tris (thousands) }
  lastSecond() {
    const R = this.rows, from = this.looked, end = this.nRows;
    this.looked = end;
    if (end > this.maxRows) return null;
    for (let i = end - 1; i >= from; i--) {
      const o = i * NC;
      if (R[o + 4] > 0 && !R[o + 11]) return { t: i, m: Math.round(R[o + 7]), card: R[o + 3], calls: R[o + 4], tris: R[o + 5] };
    }
    return null;
  }

  // ------------------------------------- once a second, between pictures ---
  // Explains the slowdowns whose late figures are in. all: at the end.
  settle(now, all = false) {
    while (this.pending.length && (all || this.pending[0].end + WAIT < now)) this._explain(this.pending.shift());
  }

  _explain(e) {
    const g = this.signs, S = this.sum;
    // the window was resized, hidden or left, the computer slept: the system did it
    const out = g.window.find((w) => w.t + (w.ms || 0) > e.start - 300 && w.t < e.end + 400);
    if (out) {
      S.ecartes[out.what === 'veille' ? 'veille' : 'fenetre']++;
      S.ralentissements--;
      S.perdu -= e.lost;
      return;
    }
    if (e.stuck) this._stuck(...e.stuck);
    const parties = [];
    for (let k = 0; k < perf.names.length; k++) {
      const ms = e.pic[k] + e.gap[k];
      if (ms > 0.4) parties.push([perf.names[k], round(ms, 10), round(e.avg[k], 10), round(e.gap[k], 10)]);
    }
    parties.sort((a, b) => b[1] - a[1]);
    // The card works behind, one drawing after the other: what holds this picture
    // up can be the drawing of one of the pictures before it.
    let carte = -1, enPlus = 0, over = 0, first = e.seq; // (the longest, and what all of them took more than usual)
    const compteursAvant = {};
    for (let q = Math.max(0, e.seq - 8); q <= e.seq1; q++) {
      const i = q & (RING - 1), ms = this.rCard[i];
      if (this.rSeq[i] !== q || ms < 0) continue;
      over = Math.max(over, this.rT[i]) + ms;
      if (over < e.start) continue;
      carte = Math.max(carte, ms);
      if (e.card0 < 0 || ms < e.card0 * 1.3) continue; // (it always varies a little)
      enPlus += Math.min(ms - e.card0, over - e.start);
      if (q >= e.seq) continue;
      first = Math.min(first, q);
      for (let k = 0; k < SENT.length; k++) {
        const v = this.rSent[i * SENT.length + k];
        if (v) compteursAvant[SENT[k]] = (compteursAvant[SENT[k]] || 0) + v;
      }
    }
    const compteurs = {};
    for (let k = 0; k < perf.tallyNames.length; k++) if (e.tally[k]) compteurs[perf.tallyNames[k]] = e.tally[k];
    // (these were just before)
    if (e.jump && !compteurs.sauts) compteurs.sauts = 1;
    if (e.reset && !compteurs.carteArretee) compteurs.carteArretee = 1;
    ['programmes', 'textures', 'geometries'].forEach((k, i) => e.fresh[i] && (compteurs[k] = e.fresh[i]));
    // what the browser saw of these pictures: the scripts, the page layout
    const long = g.long.filter((l) => l.start < e.end && l.end > e.start);
    const ran = long.flatMap((l) => l.scripts || []).filter((s) => s.start < e.end && s.start + s.ms > e.start).sort((a, b) => b.ms - a.ms);
    const scripts = ran.slice(0, 3).map((s) => ({ ms: Math.round(s.ms), quoi: s.who, ou: s.where, ...(s.layout > 1 ? { mise_en_page_ms: Math.round(s.layout) } : {}) }));
    // (all of them, without the pictures at the usual pace in the middle)
    const scripts_ms = Math.max(0, ran.reduce((sum, s) => sum + Math.min(e.end, s.start + s.ms) - Math.max(e.start, s.start), 0) - (e.end - e.start - e.spent));
    const page = long.reduce((sum, l) => sum + (l.layout || 0), 0);
    const main = g.main.filter((m) => m.at < e.end + 30 && m.at + m.ms > e.start - 30).sort((a, b) => b.ms - a.ms);
    let charge = 0, autres = 0;
    for (const l of g.load) {
      if (l.t < e.start - 1000 || l.t > e.end + 6000) continue;
      charge = Math.max(charge, l.load);
      autres = Math.max(autres, l.others || 0);
    }
    // (told by a task that comes after it: in the next picture or two)
    const menage = g.memory.some((m) => m > e.start && m < e.end + Math.max(150, 2 * e.usual));
    const matieres = [];
    for (const [q, p] of this.freshNames) if (q >= first && q <= e.seq1) matieres.push(programName(p));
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
      carteEnPlus: round(enPlus, 10),
      parties,
      ...(e.callMs >= Math.max(4, e.lost * 0.1) ? { methode: [e.call, round(e.callMs, 10)] } : {}), // (where to look first)
      compteurs,
      ...(Object.keys(compteursAvant).length ? { compteursAvant } : {}),
      ...(e.bigW ? { plusGrandeImage: [e.bigW, e.bigH] } : {}),
      appels: Math.round(e.calls),
      triangles: Math.round(e.tris),
      tas: [Math.round(e.heap), Math.round(this.heap)],
      ...(menage ? { menage } : {}),
      page: Math.round(page),
      charge: Math.round(charge),
      autres: Math.round(autres),
      ...(scripts.length ? { scripts_ms: Math.round(scripts_ms), scripts } : {}),
      ...(main.length ? { principal: { ms: Math.round(main.reduce((sum, m) => sum + m.ms, 0)), ...(main[0].canal ? { canal: main[0].canal } : {}) } } : {}),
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
    this._note(ev);
    if (g.stacks) g.stacks(e.start, e.end, ev); // (its functions are written there a moment later)
  }

  // No picture for so long, and the computer did not sleep: these seconds were
  // those of the ride after all.
  _stuck(from, to) {
    const S = this.sum, a = Math.floor((from - this.t0) / 1000), b = Math.floor((to - this.t0) / 1000);
    S.images++;
    S.actif += (to - from) / 1000;
    S.lent += b - a;
    this.fps[0] += b - a;
    this.histo[BINS.length - 1]++;
    for (let r = a; r <= b && r < this.nRows && r < this.maxRows; r++) {
      const o = r * NC;
      this.rows[o + 11] &= ~ETAT.pause;
      if (r > a) this.rows[o] = 0;
      if (r === b) this.rows[o + 1] = to - from;
    }
  }

  // For the file: one bad minute does not hide the others.
  _note(ev) {
    if (keep(this.fresh60, ev, PER_MINUTE)) this.sum.non_detailles++;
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
    let work = 0;
    for (let k = 0; k < perf.names.length; k++) work += this.partSum[k];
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
      calcul_moyen: round(work / n, 10), // (ms for each picture: the processor…
      carte_moyenne: this.cardAllN ? round(this.cardAll / this.cardAllN, 10) : -1, // …and the graphics card)
      occupe_part: this.loads ? round(this.loadsHigh / this.loads, 100) : 0, // (share of the time with a computer full of other programs)
      parties: parts,
      histogramme: Array.from(this.histo),
      outil: { ms_par_image: round(this.toolMs / Math.max(1, this.seq), 10000), parties_ouvertes: perf.broken, erreurs: perf.failures, ...(perf.failure ? { erreur: perf.failure } : {}) },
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

// "MeshLambertMaterial · bird0.4": its kind, then what the application calls it
// (customProgramCacheKey, after the figures of three.js in the key).
function programName(p) {
  const own = String(p.cacheKey || '').replace(/^.*,\d+,(?=[^\d,]|$)/s, '').replace(/\s+/g, ' ');
  return `${p.name || p.type || '?'}${own && !/^onBeforeCompile/.test(own) ? ` · ${own.slice(0, 90)}` : ''}`;
}
