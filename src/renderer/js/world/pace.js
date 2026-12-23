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
// is divided, the processor's too), then its size, then its lightness.
const SIZES = [1, 0.92, 0.85, 0.78, 0.72, 0.66, 0.6, 0.55, 0.5];
const LIGHTS = [1, 0.85, 0.75]; // what is left of the work, for each lightness
// from the best to the least: [turns, size, lightness]
const LEVELS = [[1, 1, 0], [1, 0.85, 0], ...SIZES.map((s) => [2, s, 0]), [2, 0.5, 1], [2, 0.5, 2], ...[0.72, 0.6, 0.5].map((s) => [3, s, 0]), [3, 0.5, 2]];
const FIRST = { low: 0.72, medium: 0.6, high: 0.6 };
const REFRESH = 1000 / 60; // (ms) 60 pictures a second are enough

export class Rhythm {
  constructor(turns = 2, scale = 0.6, light = 0, known = false) {
    Object.assign(this, { turns, scale, light, known }); // (known: it has suited this computer)
    this.waits = [];
    this.sum = this.slow = this.fine = this.rest = this.clock = 0;
    const p = known ? 40 : 10; // (s) of smooth pictures before a better one is tried
    this.wait = { turns: p, size: p };
    this.not = { turns: 0, size: 0 }; // (not before this time)
    this.tried = null; // what there was before, while a better one is on trial
    this.before = null; // [turns, size, lightness, wait] before the last cuts
    this.found = false;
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
    return this._to(...(LEVELS.find(fits) || LEVELS[LEVELS.length - 1]));
  }

  // ms: since the last picture; returns true when something has to change
  next(ms) {
    if (!(ms > 0) || ms > 1000) return false;
    this.waits.push(ms);
    this.sum += ms;
    if (this.sum < (this.tried ? 600 : 1200) || this.waits.length < 5) return false;
    // the usual wait, and how many pictures came late (a few long ones alone
    // are another programme's)
    const w = this.waits.sort((a, b) => a - b), n = Math.ceil(w.length * 0.94), secs = this.sum / 1000;
    let m = 0, late = 0;
    for (let i = 0; i < n; i++) {
      m += w[i] / n;
      if (w[i] > REFRESH * 1.4) late++;
    }
    this.waits = [];
    this.sum = 0;
    this.found = true;
    this.clock += secs;
    this.rest = Math.max(0, this.rest - secs);
    if (m > 21 || late > n * 0.08) return this._slower(m);
    this.slow = 0;
    this.before = null;
    if (m > 18.5) return false;
    this.fine += secs;
    if (this.tried && this.fine > 8) this.tried = null; // (it holds)
    return !this.tried && this.fine > 10 && this._better();
  }

  _slower(m) {
    this.fine = 0;
    // a better picture was on trial: back at once, and not again so soon
    if (this.tried) {
      const { what, old } = this.tried;
      this.tried = null;
      this.not[what] = this.clock + this.wait[what];
      this.wait[what] = Math.min(900, this.wait[what] * 2.5);
      return this._to(...old);
    }
    if (++this.slow < 2 || this.rest > 0) return false;
    this.slow = 0;
    if (this.turns < 2) return this._to(2, this.scale, this.light);
    const b = this.before, here = [this.turns, this.scale, this.light];
    // much less to draw, and it did not help: the pixels are not what is slow.
    // Fewer landscapes may help: they spare the processor too
    const vain = b && m > b[3] * 0.93 && this._work(b) / this._work(here) > 1.4;
    if (vain || (this.scale <= 0.501 && this.light > 1)) {
      if (this.turns < 3) {
        const [, s, l] = vain ? b : here;
        this.before = [2, s, l, m];
        return this._to(3, s, l);
      }
      // nothing helps: the computer is busy with something else
      this.before = null;
      this.rest = 120;
      return vain && this._to(b[0], b[1], b[2]);
    }
    if (!b) this.before = [...here, m];
    if (this.scale <= 0.501) return this._to(this.turns, this.scale, this.light + 1);
    const i = SIZES.findIndex((s) => s <= this.scale + 1e-3);
    return this._to(this.turns, SIZES[Math.min(SIZES.length - 1, i + (m > 32 ? 3 : m > 25 ? 2 : 1))], this.light);
  }

  _work([n, s, l]) {
    return ((0.31 + 0.69 * s * s) * LIGHTS[l]) / n;
  }

  // one step up: the first that has not just failed
  _better() {
    const { turns, scale, light } = this, i = SIZES.findIndex((s) => s <= scale + 1e-3);
    const steps = [
      turns > 2 && ['turns', [2, scale, light]],
      light > 0 ? ['size', [turns, scale, light - 1]] : i > 0 && ['size', [turns, SIZES[i - 1], 0]],
      turns === 2 && !i && !light && ['turns', [1, 1, 0]],
    ];
    const step = steps.find((x) => x && this.clock >= this.not[x[0]]);
    if (!step) return false;
    this.fine = 0;
    this.tried = { what: step[0], old: [turns, scale, light] };
    return this._to(...step[1]);
  }

  _to(turns, scale, light) {
    if (turns === this.turns && Math.abs(scale - this.scale) < 1e-3 && light === this.light) return false;
    Object.assign(this, { turns, scale, light });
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
  return o && o.scale >= 0.5 && o.scale <= 1 && o.turns >= 1 && o.turns <= 3 && Date.now() - o.at < WEEK ? new Rhythm(o.turns, o.scale, Math.min(2, o.light | 0), true) : new Rhythm(2, FIRST[quality] || 0.6);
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
