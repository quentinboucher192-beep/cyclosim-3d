// What the graphics card can follow: the size of the picture and, before it gets
// so small that it looks blurred, a lighter landscape (see World.lighten()).
const SMALLEST = [0.7, 0.6, 0.5]; // the size, for each lightness

export class Pace {
  // scale, light: the size (1: every pixel) and the lightness to begin with
  constructor(scale = 1, light = 0) {
    this.scale = scale;
    this.light = light; // 0, 1 or 2
    this.top = 1; // the largest size worth trying
    this.waits = [];
    this.sum = this.slow = this.fine = this.rest = 0;
    this.before = null; // [size, wait] before the last cuts
    this.from = 0; // the wait before the landscape was made lighter
    this.vain = this.full = false; // it did not help: smaller pictures, a lighter landscape
    this.found = false; // (it has been judged)
  }

  // ms: since the last picture; returns true when something has to change
  next(ms) {
    if (!(ms > 0) || ms > 1000) return false;
    this.waits.push(ms);
    this.sum += ms;
    if (this.sum < 1200 || this.waits.length < 5) return false;
    // the usual wait of the last second: a long one alone (another programme)
    // does not count
    const w = this.waits.sort((a, b) => a - b), n = Math.ceil(w.length * 0.88), secs = this.sum / 1000;
    let m = 0;
    for (let i = 0; i < n; i++) m += w[i] / n;
    this.waits = [];
    this.sum = 0;
    this.found = true;
    this.rest = Math.max(0, this.rest - secs);
    if (m > 21) {
      this.fine = 0;
      if (++this.slow < 2 || this.rest > 0) return false;
      this.slow = 0;
      // a lighter landscape did not help: it is not the graphics card
      if (this.from && m > this.from * 0.96) {
        this.from = 0;
        this.light--;
        this.full = true;
        this.rest = 60;
        return true;
      }
      this.from = 0;
      // smaller pictures did not help: the pixels are not what is slow
      if (this.before && this.before[0] / this.scale > 1.3 && m > this.before[1] * 0.93) {
        const s = this.before[0];
        this.before = null;
        const more = this._lighter(m);
        if (!more) {
          this.rest = this.vain ? 1800 : 120;
          this.vain = true;
        }
        return this._to(s) || more;
      }
      // (30 pictures a second and sharp, rather than 60 and blurred)
      const least = m < 30 ? Math.max(0.6, SMALLEST[this.light]) : SMALLEST[this.full ? 2 : this.light];
      if (this.scale <= least + 1e-3) return this._lighter(m);
      if (!this.before) this.before = [this.scale, m];
      this.top = Math.max(least, this.scale - 0.04);
      return this._to(Math.max(least, this.scale * Math.min(0.94, Math.max(0.8, Math.sqrt(17.5 / m)))));
    }
    this.slow = this.from = 0;
    this.before = null;
    if (m > 18.5 || this.scale >= 1) return false;
    this.fine += secs;
    if (this.fine > 90) this.top = 1; // (try again, one day)
    if (this.fine < 10 || this.scale >= this.top) return false;
    this.fine = 0;
    return this._to(Math.min(this.top, this.scale * 1.07));
  }

  _to(s) {
    if (Math.abs(s - this.scale) < 1e-3) return false;
    this.scale = s;
    return true;
  }

  _lighter(m) {
    if (this.light >= 2 || this.full) return false;
    this.light++;
    this.from = m;
    this.before = null;
    this.top = 1; // (there may be room for a larger one now)
    return true;
  }
}

// The same when the landscape is drawn in several goes, a part at each picture
// of the screen, and carried in between (see twospeed.js). There is more to
// choose from: how many pictures of the screen for one landscape (all the work
// is divided, the processor's too), its size, its lightness.
const LIGHTS = [1, 0.85, 0.75]; // what is left of the work, for each lightness
// From the best to the least, each with less work than the one before: [turns,
// size, lightness]. As sharp as can be: a third go rather than fewer pixels,
// fewer pixels rather than a barer landscape.
const at = (turns, ...sizes) => sizes.map((s) => [turns, s, 0]);
const LEVELS = [...at(1, 1, 0.85), ...at(2, 1, 0.92, 0.85, 0.78, 0.72, 0.66), ...at(3, 0.85, 0.78, 0.72, 0.66, 0.6, 0.55, 0.5), [3, 0.5, 1], [3, 0.5, 2]];
const work = ([n, s, l]) => ((0.31 + 0.69 * s * s) * LIGHTS[l]) / n;
const FIRST = { low: 0.72, medium: 0.66, high: 0.66 };
const REFRESH = 1000 / 60; // (ms) 60 pictures a second are enough
const SMOOTH = 6; // (s) of smooth pictures before a better one is tried
const HOLDS = 3; // (s) … and before that one is trusted
const AGAIN = [45, 2.5, 900]; // one that failed on trial: not before so long (s), times so much each time, at most
const WORSE = [20, 2, 240]; // the same for one that had held (a wood, another programme)

export class Rhythm {
  constructor(turns = 2, scale = 0.66, light = 0, known = false) {
    Object.assign(this, { turns, scale, light, known }); // (known: it has suited this computer)
    this.waits = [];
    this.sum = this.slow = this.fine = this.rest = this.clock = 0;
    this.not = LEVELS.map(() => ({ until: 0, wait: 0 })); // the levels that have failed
    this.tried = null; // the level before, while a better one is on trial
    this.before = null; // [level, wait] before the last cuts
    this.found = false;
    this.skip = 0; // (the first pictures after a change make their own targets)
  }

  // What the loading has measured (bench.js) tells where to begin.
  guess(table) {
    if (this.known || !table || !table.entiere || !table.moitie) return false;
    const [E, P] = table.entiere, H = table.moitie[0], [V, Q] = table.vue || [1.5, 1];
    if (!(E > 0) || !(H > 0) || E < H) return false;
    // (the work grows with the number of pixels; what is drawn at every
    // picture; the processor's work)
    const b = (E - H) / 0.75, a = Math.max(0, E - b - V), page = Math.max(0, P - Q);
    const fits = ([n, s, l]) => ((a + b * s * s) * LIGHTS[l]) / n + V < 13 && page / n + Q < 13;
    const k = LEVELS.findIndex(fits);
    return this._to(k < 0 ? LEVELS.length - 1 : k);
  }

  // where it is among the levels (the closest one)
  get level() {
    const w = work([this.turns, this.scale, this.light]), k = LEVELS.findIndex(([n, s, l]) => n === this.turns && Math.abs(s - this.scale) < 0.01 && l === this.light);
    if (k >= 0) return k;
    const next = LEVELS.findIndex((l) => work(l) <= w + 1e-3);
    return next < 0 ? LEVELS.length - 1 : next;
  }

  // ms: since the last picture; returns true when something has to change
  next(ms) {
    if (!(ms > 0) || ms > 1000) return false;
    if (this.skip) return this.skip--, false;
    this.waits.push(ms);
    this.sum += ms;
    if (this.sum < (this.tried ? 500 : 1200) || this.waits.length < 5) return false;
    // the usual wait, and how many pictures came late (a few long ones alone
    // are another programme's)
    const w = this.waits.sort((a, b) => a - b), n = Math.ceil(w.length * 0.94), secs = this.sum / 1000;
    let m = 0, late = 0;
    for (let i = 0; i < w.length; i++) {
      if (i < n) m += w[i] / n;
      if (w[i] > REFRESH * 1.4) late++;
    }
    // (on trial: one, no more)
    const bad = this.tried !== null ? late > Math.max(1, w.length * 0.04) : late > w.length * 0.1;
    this.waits = [];
    this.sum = 0;
    this.found = true;
    this.clock += secs;
    this.rest = Math.max(0, this.rest - secs);
    if (m > 21 || bad) return this._slower(m);
    this.slow = 0;
    this.before = null;
    if (m > 18.5) return false;
    this.fine += secs;
    if (this.tried !== null) {
      if (this.fine < HOLDS) return false;
      this.tried = null; // (it holds)
    }
    if (this.fine > 120) this.not[this.level].wait = 0;
    return this.fine > SMOOTH && this._better();
  }

  _slower(m) {
    const k = this.level;
    // a better picture was on trial: back at once, and not again so soon
    if (this.tried !== null) {
      const old = this.tried;
      this.tried = null;
      this.fine = 0;
      this._fails(k, AGAIN);
      return this._to(old);
    }
    // (one bad second alone does not undo the good ones before)
    this.fine /= 2;
    if (++this.slow < 2 || this.rest > 0) return false;
    this.slow = this.fine = 0;
    const b = this.before, last = LEVELS.length - 1;
    // much less to draw, and it did not help: the pixels are not what is slow
    if (b && m > b[1] * 0.93 && (k === last || work(LEVELS[b[0]]) / work(LEVELS[k]) > 1.8)) {
      // the computer is busy with something else: as sharp as before, but in
      // three goes, which spare the processor too
      this.before = null;
      this.rest = 120;
      return this._to(Math.max(b[0], LEVELS.findIndex(([n]) => n === 3)));
    }
    if (k === last) return false;
    if (!b) this.before = [k, m];
    this._fails(k, WORSE);
    return this._to(Math.min(last, k + (m > 32 ? 3 : m > 25 ? 2 : 1)));
  }

  _fails(k, [first, times, most]) {
    const o = this.not[k];
    o.wait = Math.min(most, o.wait ? o.wait * times : first);
    o.until = this.clock + o.wait;
  }

  // one level up, unless it has just failed
  _better() {
    const k = this.level;
    if (!k || this.clock < this.not[k - 1].until) return false;
    this.fine = 0;
    this.tried = k;
    return this._to(k - 1);
  }

  _to(k) {
    const [turns, scale, light] = LEVELS[k];
    if (turns === this.turns && Math.abs(scale - this.scale) < 1e-3 && light === this.light) return false;
    Object.assign(this, { turns, scale, light });
    this.skip = 3;
    return true;
  }
}

// What suited this computer is kept from one ride to the next, for each quality
// and size of window: no search at every start. (After a week it starts from
// the whole picture again: the computer may have changed.)
const KEY = 'cyclo:pace', WEEK = 7 * 864e5;
const store = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
};
const nameOf = (quality, w, h) => `${quality} ${Math.round(Math.log2(w * h) * 4)}`;

export function rhythmOf(quality, w, h) {
  const o = store()['2 ' + nameOf(quality, w, h)];
  return o && o.scale >= 0.5 && o.scale <= 1 && o.turns >= 1 && o.turns <= 3 && Date.now() - o.at < WEEK ? new Rhythm(o.turns, o.scale, Math.min(2, o.light | 0), true) : new Rhythm(2, FIRST[quality] || 0.66);
}

export function paceOf(quality, w, h) {
  const o = store()[nameOf(quality, w, h)];
  return o && o.scale >= 0.5 && o.scale <= 1 && Date.now() - o.at < WEEK ? new Pace(o.scale, Math.min(2, o.light | 0)) : new Pace();
}

export function keepPace(quality, w, h, { scale, light, turns }) {
  const all = store(), k = (turns ? '2 ' : '') + nameOf(quality, w, h), old = all[k];
  // (what it is at the end of the ride; its date only when it changes)
  if (old && Math.abs(old.scale - scale) < 0.02 && (old.light | 0) === light && old.turns === turns && Date.now() - old.at < WEEK) return;
  all[k] = { scale: Math.round(scale * 1000) / 1000, light, turns, at: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}
