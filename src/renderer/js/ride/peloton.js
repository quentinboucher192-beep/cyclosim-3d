// Where the others are, from what each of them says, with the moment when they were there:
// between two messages they go on at their own speed, and never go back. All the clocks
// are set on that of the server, or each screen would show the others a little too far
// behind. Pure computations.
const FAR = 60, BLIND = 6; // m: farther than that they jump; s: how long one is believed without news

export class Peloton {
  constructor() {
    this.riders = new Map(); // k -> { k, name, shirt, tag, s, v, c, state, from, sec, at, shown }
    this.off = null; // the clock of the server, less mine (ms)
    this.asks = []; // [how long an answer took, off] of the last questions
    this.me = null;
  }
  // here: my clock (ms)
  time(here) {
    return here + (this.off ?? 0);
  }
  // An answer of the server, now, to a question I asked took ms before: it was written half
  // way. The quickest one of the last ones tells the best.
  sync(now, took, here) {
    this.asks.push([took, now + took / 2 - here]);
    if (this.asks.length > 12) this.asks.shift();
    const best = this.asks.reduce((a, b) => (b[0] < a[0] ? b : a));
    this.off = this.off === null || !this.exact ? best[1] : this.off + (best[1] - this.off) * 0.5;
    this.exact = true;
  }
  // Before the first answer: a message takes some time to come, the quickest one tells the best
  _clock(now, here) {
    this.off = this.off === null ? now - here : Math.max(this.off, now - here);
  }
  take(m, here) {
    if (typeof m.now === 'number' && !this.exact) this._clock(m.now, here);
    if (m.who) {
      this.me = m.you;
      // (somebody who arrived and went stays in the ranking)
      for (const r of this.riders.values()) if (r.state !== 3) r.away = true;
      for (const w of m.who) this._card(w);
    }
    if (m.in) this._card(m.in);
    if ('out' in m) {
      const r = this.riders.get(m.out);
      if (r && r.state === 3) this.riders.delete(m.out), this.riders.set(`x${m.out} ${r.name}`, { ...r, away: true });
      else this.riders.delete(m.out);
    }
    for (const [k, s, v, c, state, at, from, sec, x] of m.all || []) {
      const r = this.riders.get(k);
      if (r && k !== this.me) Object.assign(r, { s, v, c, state, at, from, sec, to: typeof x === 'number' ? x : 0, news: true });
    }
    if (m.who) for (const [k, r] of this.riders) if (r.away && r.state !== 3) this.riders.delete(k);
  }
  _card([k, name, shirt, tag]) {
    if (k === this.me) return;
    const was = this.riders.get(k);
    this.riders.set(k, was && was.name === name ? Object.assign(was, { shirt, tag, away: false }) : { k, name, shirt: /^#[0-9a-f]{6}$/i.test(shirt || '') ? shirt : '#9aa7c7', tag, s: 0, v: 0, c: 0, state: 0, from: 0, sec: 0, at: 0, shown: null, away: false });
  }
  // Moves them to now
  step(here) {
    const now = this.time(here), dt = this.last == null ? 0 : Math.max(0, Math.min(1, (here - this.last) / 1000));
    this.last = here;
    for (const r of this.riders.values()) {
      if (!r.news) continue;
      const age = Math.min(BLIND, Math.max(0, (now - r.at) / 1000)), to = r.state === 1 ? r.s + r.v * age : r.s, was = r.shown;
      const next = was === null || Math.abs(to - was) > FAR ? to : was + (r.state === 1 ? r.v * dt : 0) + (to - was - (r.state === 1 ? r.v * dt : 0)) * (1 - Math.exp(-dt * 3));
      r.jumped = was === null || Math.abs(to - was) > FAR;
      r.shown = r.jumped ? to : Math.max(was, next);
      // (their place across the lane, as they say it)
      r.x = r.x == null || r.jumped ? r.to || 0 : r.x + ((r.to || 0) - r.x) * (1 - Math.exp(-dt * 4));
      r.quiet = now - r.at > BLIND * 1000;
    }
  }
  get others() {
    return [...this.riders.values()].filter((r) => r.news && !r.away);
  }
  // Everybody in order, me included: who arrived first, then who is the farthest.
  // Who joined on the way arrives without a place.
  order(me) {
    const all = [...[...this.riders.values()].filter((r) => r.news || r.state === 3).map((r) => ({ ...r, s: r.shown ?? r.s })), { ...me, k: this.me, mine: true }];
    const rank = (r) => (r.state === 3 && !(r.from > 0) ? 0 : 1);
    return all.sort((a, b) => rank(a) - rank(b) || (rank(a) ? b.s - a.s : a.sec - b.sec));
  }
}
