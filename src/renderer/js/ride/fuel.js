// Eating and drinking during a long ride: when, how much, and what was really taken.
// (what is taken is written with the events of the ride: it survives a crash with them)
export const RATES = [30, 45, 60, 75, 90];
export const SIP = 120; // ml, a few mouthfuls
export const fuelSettings = (S) => ({ rate: 'auto', portion: 25, ...(S.fuel || {}) });

// Carbohydrates per hour (g) for a ride of so many hours; 0: water is enough
export const rateFor = (S, hours) => (S.rate === 'off' ? 0 : S.rate === 'auto' ? (hours < 1.25 ? 0 : hours < 2.5 ? 45 : 60) : +S.rate);

export class Fuel {
  constructor({ rate = 'auto', portion = 25 } = {}, events = []) {
    Object.assign(this, { rate, portion, g: 0, ml: 0, eatFrom: 0, drinkFrom: 0, ate: 0, asked: { eat: [], drink: [] } });
    for (const e of events) this._count(e);
  }
  _count(e) {
    if (e.g) {
      this.g += e.g;
      this.ate = e.t;
      this.eatFrom += e.g;
      this.asked.eat = [];
    }
    if (e.ml) {
      this.ml += e.ml;
      this.drinkFrom = e.t;
      this.asked.drink = [];
    }
  }
  /** Something taken -> the event to keep */
  take(kind, t) {
    const e = kind === 'eat' ? { t: Math.round(t), msg: `Mangé : ${this.portion} g de glucides`, g: this.portion } : { t: Math.round(t), msg: `Bu : ${SIP} ml`, ml: SIP };
    this._count(e);
    return e;
  }
  per(hours) {
    return rateFor(this, hours);
  }
  /** t: s since the start, hours: how long the ride should last -> { eat, drink } what is due now, { ask } to say aloud now */
  tick(t, hours) {
    const per = this.per(hours), due = { eat: false, drink: false, ask: '' };
    if (!per) return due;
    const ask = [];
    // (the first portion after 25 minutes; asked twice, then the next one is waited for)
    due.eat = t >= 1500 && (per * t) / 3600 - this.eatFrom >= this.portion * 0.9;
    due.drink = t - this.drinkFrom >= 900;
    for (const k of ['eat', 'drink']) {
      const a = this.asked[k];
      if (!due[k]) continue;
      if (!a.length || (a.length === 1 && t - a[0] >= 240)) {
        a.push(t);
        ask.push(k);
      } else if (a.length > 1 && t - a[1] >= 120) {
        a.length = 0;
        due[k] = false;
        if (k === 'eat') this.eatFrom = (per * t) / 3600;
        else this.drinkFrom = t;
      }
    }
    due.ask = ask.join('+');
    return due;
  }
}

/** What was taken during a saved ride: { g, ml, per } or null */
export function takenOf(doc) {
  let g = 0, ml = 0;
  for (const e of doc.events || []) {
    g += e.g || 0;
    ml += e.ml || 0;
  }
  const h = ((doc.summary || {}).duration || 0) / 3600;
  return g || ml ? { g, ml, per: h > 0.25 ? Math.round(g / h) : 0 } : null;
}
