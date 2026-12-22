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

export function paceOf(quality, w, h) {
  const o = store()[nameOf(quality, w, h)];
  return o && o.scale >= 0.5 && o.scale <= 1 && Date.now() - o.at < WEEK ? new Pace(o.scale, Math.min(2, o.light | 0)) : new Pace();
}

export function keepPace(quality, w, h, { scale, light }) {
  const all = store(), k = nameOf(quality, w, h), old = all[k];
  // (what it is at the end of the ride; its date only when it changes)
  if (old && Math.abs(old.scale - scale) < 0.02 && (old.light | 0) === light && Date.now() - old.at < WEEK) return;
  all[k] = { scale: Math.round(scale * 1000) / 1000, light, at: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}
