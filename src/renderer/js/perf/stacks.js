// Which functions were running when a picture was late. While a 3D screen is
// open, the browser looks at the page 60 to 100 times a second, from a thread of
// its own, and notes the functions in progress (JS Self-Profiling API; the page
// is allowed to use it by src/main/stacks.js). Each look is worth the time around
// it. Only the page is seen: when none of its functions runs (hors_script), it is
// waiting for the browser, the graphics card or the other programs.
//
// The looks come as recordings. One is read every few seconds, at a quiet moment
// between two pictures, once the next one is running: nothing is waited for. The
// time of each function is added up; the looks themselves stay half a minute, for
// the slowdowns, which are explained a moment after they happened. When the page
// has no quiet moment the recording fills up and stops by itself: what follows is
// not known (sans_releve), and no picture was held up.
//
// Outside the 3D the same looks are taken only while something happens (a click,
// a key, a scrolling, a tab that opens, a freeze) and a few seconds more: see
// poke(). When nothing happens nothing runs. screens.js keeps what comes out.
import { perf } from './perf.js';

const STEP = 10; // between two looks (ms; Windows makes it 16)
const FULL = 3000; // looks in one recording, at most
const TURN = 8000; // a recording is read after that long (ms)…
const LATE = 20000; // …or that long without a quiet moment, if reading is quick:
const QUICK = 5; // (ms)
const KEEP = 30000; // the looks stay that long, for the slowdowns (ms)
const FREEZE = 200; // of the loading, explained like a slowdown (ms)
const PART = 0.1; // a chain of calls goes on while a branch has that part of the time
const LONGEST = 9; // names in a chain
const CALM = 10; // between two looks outside the 3D (ms; Windows makes it 16)
const LONG = 60000; // a tab that opens is looked at that long, at most (ms)
// (what measures the other functions is not shown between them)
const TOOL = /^(perf|gpu)\.js:/;

let names = null; // { line: { column: 'World.render' } } (scripts/function-names.mjs)
let coming = null;
const learn = () => (coming = coming || import('./functions.js').then((m) => (names = m.default), () => {}));

export class Stacks {
  constructor() {
    this.p = null; // the recording that is running…
    this.from = 0; // …since then
    this.timer = 0; // (a 3D screen is open)
    this.kept = []; // the last recordings that were read
    this.asked = []; // the slowdowns to explain: { start, end, into }
    this.ids = new Map(); // the functions met so far, one number each
    this.labels = [];
    this.sum = new Sum(0);
    this.took = 2; // to read a recording (ms)
    // outside the 3D
    this.calm = false; // (the recording that is running is one of these)
    this.until = 0; // looked at until then
    this.since = 0; // without a stop since then
    this.turn = 0;
    this.reading = 0; // recordings that are being read
    this.refused = 0;
    this.tell = null; // told of every recording that was read (screens.js)
    this.busy = null; // is a tab still opening?
    this.paid = { n: 0, ms: 0, pire: 0, vu_s: 0 }; // what it costs, and the time looked at
  }

  // Something happens in a tab: the page is looked at for `ms` more.
  poke(ms = 4000) {
    if (this.timer || !this.tell || this.refused > 2) return;
    const now = performance.now();
    if (now + ms > this.until) this.until = now + ms;
    if (this.p) return;
    this.since = now;
    this._start(true);
    if (!this.p) {
      this.refused++; // (not allowed)
      this.until = 0;
      return;
    }
    this._cost(performance.now() - now, 0);
    this._wait();
  }

  // Nobody looks at the window any more: it stops at once.
  rest() {
    if (this.timer || !this.p) return;
    clearTimeout(this.turn);
    this.until = 0;
    this.read();
  }

  _wait() {
    clearTimeout(this.turn);
    this.turn = setTimeout(() => this._over(), Math.max(100, Math.min(this.until, this.from + TURN) - performance.now()));
  }

  // The time has come to read, unless something happened since.
  _over() {
    if (this.timer || !this.p) return;
    const now = performance.now();
    if (this.busy && now - this.since < LONG && this.busy()) this.until = Math.max(this.until, now + 1000);
    if (now < Math.min(this.until, this.from + TURN)) return void this._wait();
    // (at a quiet moment)
    requestIdleCallback(() => !this.timer && this.p && this.read(), { timeout: 3000 });
  }

  _cost(ms, seen) {
    const p = this.paid;
    p.ms += ms;
    p.pire = Math.max(p.pire, ms);
    p.vu_s += seen / 1000;
  }

  // A 3D screen opens: its loading is looked at too.
  open() {
    clearTimeout(this.turn);
    this.until = 0; // (the looks of the tabs are over)
    if (!perf.on) this.read(true); // (after a video, the same replay goes on)
    if (this.timer) return;
    this._start();
    if (!this.p) return; // (not allowed: nothing here will do anything)
    this.timer = setInterval(() => this._tick(), 1000);
    learn();
    if ((PerformanceObserver.supportedEntryTypes || []).includes('longtask')) {
      this.tasks = new PerformanceObserver((l) => this._freezes(l.getEntries()));
      this.tasks.observe({ type: 'longtask' });
    }
  }

  close() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = 0;
    if (this.tasks) this.tasks.disconnect();
    this.tasks = null;
    this.read();
  }

  // The functions between two moments: { pile, hors_script } will be written in
  // `into`, when the recording is read. done: then told, whatever is known.
  want(start, end, into, done = null) {
    const q = { start, end, into, done };
    if (this.p || (done && this.reading)) this.asked.push(q);
    else if (done && this.kept.length && this.kept[this.kept.length - 1].to > start) this._explain(q);
    else if (done) done(into);
  }

  // The time of each function since the last cut, as the report has it, or null.
  // cut: they start from zero again.
  async figures(cut = false) {
    const sum = this.sum;
    await this.read(cut);
    return sum.figures(this.labels);
  }

  // The same without the last seconds, at once.
  known() {
    return this.sum.figures(this.labels);
  }

  // Reads what was recorded until now, and answers what was asked.
  async read(cut = false) {
    const t0 = performance.now(), { p, from, sum, calm } = this;
    if (this.tasks) this._freezes(this.tasks.takeRecords());
    const to = performance.now(), counts = !(perf.on && perf.sink.still); // (a pause says nothing)
    if (cut) this.sum = new Sum(to);
    // (the next one first: the thread that looks goes on, its end is not waited for)
    this.p = null;
    if (this.timer) this._start();
    else if (to < this.until) {
      this._start(true);
      this._wait();
    }
    if (!p) return;
    this.reading++;
    try {
      const done = p.stop(), t1 = performance.now();
      const trace = await Promise.race([done, new Promise((res) => setTimeout(res, 2000))]);
      if (!trace) return;
      if (!names) await learn(); // (218 KB: not while a tab opens)
      const t2 = performance.now();
      this._add(trace, from, to, p.sampleInterval, counts && !calm ? sum : null);
      const ms = t1 - t0 + performance.now() - t2;
      if (calm) {
        this.paid.n++;
        this._cost(ms, to - from);
        return;
      }
      this.took += (Math.min(ms, this.took * 2) - this.took) / 3; // (one slow reading on a busy computer is not the rule)
      sum.reads++;
      sum.cost += ms;
      sum.worst = Math.max(sum.worst, ms);
    } catch (e) {
      console.warn('stacks', e);
      this.refused = 9; // (nor outside the 3D)
      this.close(); // (the ride goes on without it)
    } finally {
      this.reading--;
      // (nothing runs any more: what was asked is answered with what is known)
      if (!this.p && !this.reading) for (const q of this.asked.splice(0)) if (q.done) this._explain(q);
    }
  }

  _start(calm = false) {
    this.from = performance.now();
    this.calm = calm;
    try {
      this.p = new Profiler({ sampleInterval: calm ? CALM : STEP, maxBufferSize: FULL });
    } catch {
      this.p = null;
    }
  }

  // Once a second: time to read?
  _tick() {
    if (this.waiting || performance.now() - this.from < TURN) return;
    if (!perf.on) return void this.read(); // (nothing moves yet: any moment will do)
    this.waiting = true;
    const quiet = (d) => {
      this.waiting = false;
      const late = performance.now() - this.from > LATE;
      if (d.timeRemaining() > this.took + 1 || (late && this.took < QUICK)) this.read();
    };
    requestIdleCallback(quiet, { timeout: LATE });
  }

  // The freezes of the loading (a ride has its own recorder).
  _freezes(list) {
    if (perf.on) return;
    for (const e of list) {
      if (e.duration < FREEZE || e.startTime < this.sum.from || this.sum.freezes.length > 200) continue;
      const f = { t: Math.round((e.startTime - this.sum.from) / 100) / 10, ms: Math.round(e.duration) };
      this.sum.freezes.push(f);
      this.want(e.startTime, e.startTime + e.duration, f);
    }
  }

  // One recording: what the browser gives, between two moments.
  _add(trace, from, to, step, sum) {
    const F = trace.frames.map((f) => this._id(f)), lists = new Map();
    // (the first look is taken by _start() itself: it says nothing of the application)
    const [first] = trace.samples, top = first && trace.stacks[first.stackId], samples = top && trace.frames[top.frameId].name === '_start' ? trace.samples.slice(1) : trace.samples;
    const r = {
      from, to, step,
      at: samples.map((s) => s.timestamp),
      stack: samples.map((s) => (s.stackId === undefined ? -1 : s.stackId)),
      // the functions of a stack, the innermost first
      list: (k) => {
        let l = lists.get(k);
        if (l) return l;
        lists.set(k, (l = []));
        for (let s = k < 0 ? undefined : trace.stacks[k]; s; s = trace.stacks[s.parentId]) if (F[s.frameId] >= 0) l.push(F[s.frameId]);
        return l;
      },
      // the functions between two moments, added to { ms, vide, propre, total }
      // (vide: without any; the two others: { name: ms }, alone and in all)
      add: (a, b, into) => {
        const more = (box, f, ms) => (box[this.labels[f]] = (box[this.labels[f]] || 0) + ms);
        for (const [k, ms] of looks(r, a, b)) {
          const l = r.list(k);
          into.ms += ms;
          if (l.length) more(into.propre, l[0], ms);
          else into.vide += ms;
          for (const f of new Set(l)) more(into.total, f, ms);
        }
      },
    };
    if (sum) sum.add(r);
    this.kept.push(r);
    while (this.kept[0].to < to - KEEP) this.kept.shift();
    const ready = this.asked.filter((q) => q.end <= to);
    this.asked = this.asked.filter((q) => q.end > to);
    for (const q of ready) this._explain(q);
    if (this.tell) this.tell(r);
  }

  _id(f) {
    const key = `${f.line}:${f.column}:${f.name}`;
    let k = this.ids.get(key);
    if (k === undefined) {
      const label = (names && names[f.line] && names[f.line][f.column]) || f.name || `app.js:${f.line}:${f.column}`;
      this.ids.set(key, (k = TOOL.test(label) ? -1 : this.labels.push(label) - 1));
    }
    return k;
  }

  _explain({ start, end, into, done }) {
    const parts = [];
    let none = 0, lost = end - start;
    for (const r of this.kept) {
      const a = Math.max(start, r.from), b = Math.min(end, r.to);
      if (a >= b) continue;
      for (const [k, ms] of looks(r, a, b)) {
        const l = r.list(k);
        lost -= ms;
        if (l.length) parts.push([l.map((f) => this.labels[f]).reverse(), ms]);
        else none += ms;
      }
    }
    into.pile = chains(parts);
    into.hors_script = Math.round(none);
    if (lost > (end - start) / 10) into.sans_releve = Math.round(lost);
    if (done) done(into);
  }
}

// The time of each stack between two moments. A look is worth half of the time
// to the one before and to the one after, unless they are far: when the whole
// computer stops, so do the looks, and nobody knows what was running.
function looks({ at, stack, step }, a, b) {
  const by = new Map(), reach = step * 1.5;
  for (let i = 0; i < at.length; i++) {
    const t = at[i], x = Math.max(a, t - reach, i ? (at[i - 1] + t) / 2 : a), y = Math.min(b, t + reach, i + 1 < at.length ? (t + at[i + 1]) / 2 : b);
    if (y > x) by.set(stack[i], (by.get(stack[i]) || 0) + y - x);
  }
  return by;
}

class Sum {
  constructor(from) {
    this.from = from;
    this.ms = this.none = 0; // looked at, and without any function
    this.own = new Map(); // ms in each function itself…
    this.all = new Map(); // …and with those that it calls
    this.freezes = [];
    this.reads = this.cost = this.worst = 0;
  }

  add(r) {
    const more = (box, f, ms) => box.set(f, (box.get(f) || 0) + ms);
    for (const [k, ms] of looks(r, r.from, r.to)) {
      const l = r.list(k);
      this.ms += ms;
      if (!l.length) this.none += ms;
      else more(this.own, l[0], ms);
      for (const f of new Set(l)) more(this.all, f, ms); // (once, even if it calls itself)
    }
  }

  // As the report has them: [name, itself, with those that it calls], in % of
  // the time that was looked at.
  figures(labels, most = 25) {
    if (!this.ms) return null;
    const pct = (ms = 0) => Math.round((ms / this.ms) * 1000) / 10;
    const first = (box) => [...box].sort((a, b) => b[1] - a[1]).slice(0, most).filter((x) => pct(x[1]) > 0).map(([f]) => [labels[f], pct(this.own.get(f)), pct(this.all.get(f))]);
    return {
      releve_s: Math.round(this.ms / 100) / 10,
      hors_script: pct(this.none),
      propre: first(this.own),
      total: first(this.all),
      gels: this.freezes.slice().sort((a, b) => b.ms - a.ms).slice(0, 6).sort((a, b) => a.t - b.t),
      cout: { lectures: this.reads, ms: Math.round(this.cost), pire: Math.round(this.worst * 10) / 10 },
    };
  }
}

// The heaviest chains of calls: [['World.render › Water.reflect', 34], …], in ms.
// parts: [[names, the outermost first], ms]. A chain goes on as long as one
// branch has a good part of the time; no ms is counted twice.
export function chains(parts, most = 5) {
  const top = { ms: 0, kids: new Map() }, out = new Map();
  for (const [list, ms] of parts) {
    let n = top, last = '';
    n.ms += ms;
    for (const name of list) {
      if (name === last) continue; // (it calls itself)
      last = name;
      if (!n.kids.has(name)) n.kids.set(name, { ms: 0, kids: new Map() });
      n = n.kids.get(name);
      n.ms += ms;
    }
  }
  const down = (n, path) => {
    let rest = n.ms;
    for (const [name, k] of n.kids) {
      if (k.ms < top.ms * PART) continue;
      rest -= k.ms;
      down(k, [...path, name]);
    }
    if (!path.length || rest < top.ms * PART) return;
    const chain = shorten(path).join(' › ');
    out.set(chain, (out.get(chain) || 0) + rest);
  };
  down(top, []);
  return [...out].sort((a, b) => b[1] - a[1]).slice(0, most).map(([chain, ms]) => [chain, Math.round(ms)]);
}

// The function where the time of these chains went: the last one, going down from
// call to call, that still has more than half of it. { nom, ms }, or null.
export function culprit(pile) {
  const list = pile || [], all = list.reduce((s, x) => s + x[1], 0), by = new Map();
  for (const [chain, ms] of list) {
    const names = chain.split(' › ');
    for (const f of new Set(names)) {
      const o = by.get(f) || { nom: f, ms: 0, at: 0 };
      o.ms += ms;
      o.at = Math.max(o.at, names.lastIndexOf(f));
      if (f !== '…') by.set(f, o);
    }
  }
  let best = null;
  for (const o of by.values()) if (o.ms > all / 2 && (!best || o.at > best.at)) best = o;
  return best && { nom: best.nom, ms: Math.round(best.ms) };
}

// The first names say where it comes from, the last ones where the time goes. Of
// a class that calls itself several times, the first and the last.
export function shorten(path, most = LONGEST) {
  if (path.length <= most) return path;
  const of = (i) => (path[i] && /^[A-Z]\w*(?=\.)/.exec(path[i]) || [i])[0], out = [];
  for (let i = 0; i < path.length; i++) {
    if (of(i) !== of(i - 1) || of(i) !== of(i + 1)) out.push(path[i]);
    else if (out[out.length - 1] !== '…') out.push('…');
  }
  const half = (most - 1) / 2;
  return out.length <= most ? out : [...out.slice(0, half), '…', ...out.slice(-half)].filter((x, i, v) => x !== '…' || v[i - 1] !== '…');
}

export const stacks = new Stacks();
