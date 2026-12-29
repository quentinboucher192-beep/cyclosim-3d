// What the application is doing, measured part by part while a ride is drawn.
//
//   perf.begin('decor'); … perf.end('decor');   a part of the work. Parts can be
//                                               nested: each one has its own time.
//                                               Never across an await.
//   perf.count('tuiles', 1);                    something happened
//
// These lines do nothing while nobody records (perf.on is false). While a ride
// is recorded they add up into fixed arrays, without making any object. A new
// name can be used without declaring it anywhere (causes.js gives it a cause).
const MAX = 48; // different names of parts, and of counters

class Meter {
  constructor() {
    this.on = false;
    this.sink = null; // the recorder: told of every picture
    this.apart = false; // a 3D is kept for the next ride (see world/again.js)
    this.names = ['autre'];
    this.inPic = new Float64Array(MAX); // time of the parts in the picture…
    this.between = new Float64Array(MAX); // …and after it, in timers and events
    this.tallyNames = [];
    this.tally = new Float64Array(MAX); // counters since the start of the picture
    this.longest = 0; // the longest call of a measured method in the picture (without the measured ones that it calls)…
    this.longestName = ''; // …and which one
    this.sentW = this.sentH = 0; // the largest image sent to the card
    this.broken = 0; // parts left open by an error
    this.failures = 0; // errors of the recorder itself…
    this.failure = ''; // …and the first one
    this.screenName = 'demarrage'; // for the freezes outside the rides
    this.screenAt = 0;
    this.watch = null; // the watch of the screens (pagewatch.js): told of every change
    this.riding = false; // a ride (or a replay) goes on, recorded or not
    this._slots = new Map([['autre', 0]]);
    this._tallies = new Map();
    this._stack = new Uint8Array(64);
    this._depth = 0;
    this._last = 0;
    this._cur = this.between;
    this._inside = new Float64Array(64); // time of the measured calls made by each one that is running
    this._level = 0;
  }

  // (a new picture)
  clear() {
    this.inPic.fill(0);
    this.between.fill(0);
    this.tally.fill(0);
    this.longest = this.sentW = this.sentH = 0;
    this.longestName = '';
  }

  begin(name) {
    if (!this.on) return;
    const t = performance.now(), d = this._depth;
    if (d) this._cur[this._stack[d - 1]] += t - this._last;
    else if (this._cur === this.inPic) this.inPic[0] += t - this._last;
    let k = this._slots.get(name);
    if (k === undefined) k = this._add(this._slots, this.names, name, 0);
    if (d < 64) {
      this._stack[d] = k;
      this._depth = d + 1;
    }
    this._last = t;
  }

  end(name) {
    const d = this._depth;
    if (!this.on || !d) return;
    const k = this._slots.get(name);
    let i = d - 1;
    while (i >= 0 && this._stack[i] !== k) i--;
    if (i < 0) return; // (its begin came before the recording)
    const t = performance.now();
    this._cur[this._stack[d - 1]] += t - this._last;
    this._depth = i;
    this._last = t;
  }

  // Time that the code measured itself (work cut in slices, between awaits).
  add(name, ms) {
    if (!this.on) return;
    let k = this._slots.get(name);
    if (k === undefined) k = this._add(this._slots, this.names, name, 0);
    this._cur[k] += ms;
  }

  count(name, n = 1) {
    if (!this.on) return;
    let k = this._tallies.get(name);
    if (k === undefined) k = this._add(this._tallies, this.tallyNames, name, -1);
    if (k >= 0) this.tally[k] += n;
  }

  // How many since the start of the picture.
  counted(name) {
    const k = this._tallies.get(name);
    return k >= 0 ? this.tally[k] : 0;
  }

  _add(map, names, name, full) {
    const k = names.length < MAX ? names.push(name) - 1 : full;
    map.set(name, k);
    return k;
  }

  // ---- one picture: frame(…) first thing, frameEnd() last thing.
  // s: place on the road (m); time: of the ride (s); still: paused, not
  // started, finished: nothing to report. The pictures are timed from here and
  // not with the time that requestAnimationFrame gives: this one is when the
  // picture was asked for, so work that holds it up would count for the next.
  frame(s = 0, time = 0, still = false) {
    if (!this.on) return;
    const a = performance.now();
    if (this._depth || this._cur === this.inPic) this._lost();
    try {
      this.sink.picture(a, s, time, still);
    } catch (e) {
      this._fail(e);
    }
    this._cur = this.inPic;
    this._last = performance.now(); // (the work of the recorder is not the ride's)
  }

  // An error came out before end() or frameEnd(): what was left open has taken
  // the idle time since then. Better no figure than a false one.
  _lost() {
    for (let i = 0; i < this._depth; i++) this._cur[this._stack[i]] = 0;
    if (this._cur === this.inPic) this.inPic[0] = 0;
    this._depth = 0;
    this.broken++;
  }

  frameEnd() {
    if (this._cur !== this.inPic) return;
    const t = performance.now(), d = this._depth;
    this.inPic[d ? this._stack[d - 1] : 0] += t - this._last;
    this._depth = 0;
    this._cur = this.between;
    try {
      this.sink.pictureEnd(t);
    } catch (e) {
      this._fail(e);
    }
  }

  // Around the drawing itself: also timed on the graphics card.
  draw() {
    if (!this.on) return;
    this.begin('rendu');
    try {
      this.sink.drawBegin();
    } catch (e) {
      this._fail(e);
    }
  }

  drawEnd() {
    if (!this.on) return;
    try {
      this.sink.drawEnd();
    } catch (e) {
      this._fail(e);
    }
    this.end('rendu');
  }

  // The interval that is running does not count (a video was being exported…).
  skip() {
    if (this.on) this.sink.skip = true;
  }

  // The screen shown (freezes outside the rides are noted with its name).
  // Returns what ready() needs to know this opening from the next one.
  screen(name) {
    this.screenName = name;
    this.screenAt = performance.now();
    this.riding = false;
    return this.watch ? this.watch.open(name) : 0;
  }

  // It has all its content: its render() is over.
  ready(name, ticket) {
    if (this.watch) this.watch.ready(name, ticket);
  }

  _ride(on) {
    this.riding = on;
    if (this.watch) this.watch.ride(on); // (a ride has its own recorder)
  }

  // Measures a method of an object from outside: no line in its file. name: how
  // the report calls it. Returns what puts the method back, or null when there
  // is no such method.
  wrap(obj, method, part, tally = null, name = method) {
    const f = obj && obj[method];
    if (typeof f !== 'function') return null;
    const own = Object.prototype.hasOwnProperty.call(obj, method), m = this;
    obj[method] = function () {
      if (!m.on) return f.apply(this, arguments);
      if (tally) m.count(tally, 1);
      if (!part) return f.apply(this, arguments);
      const level = m._level < 63 ? m._level++ : 63;
      m._inside[level] = 0;
      m.begin(part);
      const from = m._last;
      try {
        return f.apply(this, arguments);
      } finally {
        m.end(part);
        m._level = level;
        const all = m._last - from, own = all - m._inside[level];
        if (level) m._inside[level - 1] += all;
        if (own > m.longest) {
          m.longest = own;
          m.longestName = name;
        }
      }
    };
    return () => {
      if (own) obj[method] = f;
      else delete obj[method];
    };
  }

  start(sink) {
    this._ride(true);
    this.clear();
    this.broken = this.failures = 0;
    this.failure = '';
    this._depth = this._level = 0;
    this._cur = this.between;
    this.sink = sink;
    this.on = true;
  }

  stop() {
    // (a ride whose recorder gives up, or could not start, goes on without it:
    // it is still one for the watch of the screens)
    const gaveUp = this.on && this.failures > 5;
    if (!gaveUp) this._ride(!this.riding);
    this.on = false;
    this.sink = null;
    this._depth = 0;
    this._cur = this.between;
  }

  // An error of the recorder never reaches the ride; after a few, it gives up.
  _fail(e) {
    if (!this.failures++) {
      this.failure = String((e && e.message) || e);
      console.warn('perf', e);
    }
    if (this.failures > 5) this.stop();
  }
}

export const perf = new Meter();
