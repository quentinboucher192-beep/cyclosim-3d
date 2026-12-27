// The birds and the animals of the night: recordings (assets/sounds, see CREDITS.txt), a phrase
// at a time. Each singer has its place beside the road, a few phrases to sing with the rests of
// its kind, and is left behind as one rides on: never the same scene twice, nothing goes round.
// The insects are a long recording read by pieces taken at random, laid one over the other.
// Read when their time comes (a day ride never reads the night), given back at the end.
import { DAY } from '../world/day.js';

export const RATE = 32000; // (nothing here is above 16 kHz: a third less memory and work)
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const between = (a, b) => a + (b - a) * Math.random();
// (from one hour to another, through midnight if it must)
export const byDay = (h) => smooth(5.1, 6.1, h) * (1 - smooth(18.7, 19.6, h));
export const atNight = (h) => (h > 12 ? smooth(18.9, 20.2, h) : 1 - smooth(4.4, 5.6, h));
// how much they sing by day: most of all at dawn, little in the heat, again before the evening
export const choir = (h) => byDay(h) * (0.5 + 0.5 * Math.max(1 - smooth(7.5, 11, h), 0.8 * smooth(15.5, 17.5, h)));

// Who sings: where (when(): from the hour and what is around), how (gain; rest: s between two
// phrases; times: how many), from where (ahead, side: m; high: m above; far: no longer heard;
// dull: how fast the distance takes the high notes), and its phrases: [from, how long] (s)
const KINDS = [
  { name: 'merle', read: () => import('../../../../assets/sounds/merle.ogg'), gain: 0.62, rest: [2.2, 6], times: [2, 5], ahead: [10, 70], side: [7, 32], high: 7, far: 110, dull: 70, clips: [[0.1, 2.4], [2.62, 2.7], [5.44, 2.6], [8.16, 2.4]], when: (a) => a.day * (0.22 + 0.5 * a.wood + 0.5 * a.town) * (1 - a.high) },
  { name: 'moineaux', read: () => import('../../../../assets/sounds/moineaux.ogg'), gain: 0.42, many: true, rest: [0.15, 1.6], times: [4, 9], ahead: [8, 45], side: [6, 22], high: 4, far: 75, dull: 60, clips: [[0.1, 1.35], [1.57, 1.05], [2.74, 1.15], [4.01, 1.1], [5.23, 1.25], [6.6, 1.35], [8.07, 1.85]], when: (a) => a.day * (1.1 * a.town + 0.04 * a.open) * (1 - a.high) },
  { name: 'mesange', read: () => import('../../../../assets/sounds/mesange.ogg'), gain: 0.4, rest: [1.6, 4.5], times: [2, 5], ahead: [8, 55], side: [6, 26], high: 6, far: 90, dull: 65, clips: [[0.1, 1.95]], when: (a) => a.day * (0.08 + 0.55 * a.wood + 0.3 * a.town) * (1 - a.high) },
];
// The insects of the meadows: one long recording each, no phrase
const DAY_INSECTS = { name: 'criquets', read: () => import('../../../../assets/sounds/criquets.ogg'), gain: 0.05 };
const NIGHT_INSECTS = { name: 'criquets', read: DAY_INSECTS.read, gain: 0.12 };

export class Calls {
  constructor(ctx, to) {
    this.ctx = ctx;
    this.day = this._gain(to, 0);
    this.night = this._gain(to, 0);
    this.sung = [];
    this.last = null;
    this.next = 1; // (s) before the next singer
    this.levels = [0, 0];
    this.beds = new Map(); // the insects
  }
  kinds() {
    return [...KINDS, NIGHT_INSECTS, DAY_INSECTS];
  }
  _gain(to, v) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  }
  // A recording, once: null as long as it is not there
  _sound(kind) {
    if (kind.of !== this.ctx) {
      kind.of = this.ctx;
      kind.buffer = null;
      kind
        .read()
        .then(({ default: b }) => new OfflineAudioContext(1, 1, RATE).decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)))
        .then((b) => kind.of === this.ctx && !this.over && (kind.buffer = b))
        .catch((e) => console.warn('sound', kind.name, e));
    }
    return kind.buffer;
  }

  // dt (s); o: what is around (earshot.js); L: the weather that is seen; v: the speed (m/s);
  // birds, night: the volumes chosen
  tick(dt, o, L, v, birds, night, hour = DAY.hour) {
    const { ctx } = this, wet = 1 - 0.85 * L.rain, cold = 1 - 0.8 * Math.max(L.snow, L.flakes), sun = choir(hour), dark = atNight(hour) * wet;
    const D = birds * wet * cold, N = night * (1 - Math.max(L.snow, L.flakes));
    [D, N].forEach((x, i) => {
      if (Math.abs(x - this.levels[i]) < 0.004) return;
      this.levels[i] = x;
      (i ? this.night : this.day).gain.setTargetAtTime(x, ctx.currentTime, 0.7);
    });
    // (in the grass: the fewer the houses and the trees; none high in the mountain, by day when it is warm)
    const grass = (1 - smooth(1300, 1900, o.height)) * (1 - 0.6 * o.town) * (1 - 0.45 * o.wood);
    this._insects(NIGHT_INSECTS, this.night, N > 0.01 ? dark * grass : 0);
    this._insects(DAY_INSECTS, this.day, D > 0.01 ? wet * grass * grass * smooth(9.5, 12, hour) * (1 - smooth(17.5, 19.2, hour)) : 0);
    // ---- who comes to sing
    if ((this.next -= dt) <= 0) {
      this.next = between(1.2, 3.4);
      const open = 1 - smooth(0.18, 0.55, o.wood), there = KINDS.map((k) => k.when({ day: sun, dark, wood: o.wood, firs: o.firs, open, town: o.town, high: smooth(1700, 2300, o.height), hour }) * (k.night ? N > 0.01 : D > 0.01) * (k === this.last ? 0.35 : 1));
      const all = there.reduce((a, b) => a + b, 0), most = 0.6 + 2.6 * Math.max(sun, 0.4 * dark);
      if (all > 0.03 && this.sung.length < most && Math.random() < Math.min(0.85, all)) {
        let x = Math.random() * all, i = 0;
        while (i < there.length - 1 && (x -= there[i]) > 0) i++;
        this._come(KINDS[i], o);
      }
    }
    for (let i = this.sung.length - 1; i >= 0; i--) if (!this._sing(this.sung[i], dt, o)) this._leave(i);
  }

  _come(kind, o) {
    if (!this._sound(kind) || this.sung.some((s) => s.kind === kind && !kind.many)) return; // (read meanwhile: another time)
    const { ctx } = this, ahead = between(...kind.ahead), side = (Math.random() < 0.5 ? -1 : 1) * between(...kind.side);
    const tone = ctx.createBiquadFilter(), gain = this._gain(kind.night ? this.night : this.day, 0), pan = ctx.createStereoPanner();
    tone.type = 'lowpass';
    tone.Q.value = 0.3;
    tone.connect(pan).connect(gain);
    this.last = kind;
    this.sung.push({ kind, tone, pan, gain, x: o.x + o.fx * ahead - o.fz * side, z: o.z + o.fz * ahead + o.fx * side, left: Math.round(between(...kind.times)), wait: between(0.1, 0.8), rate: between(0.965, 1.03), clip: -1, fresh: true });
  }

  // -> false: it has finished, or it is far behind
  _sing(s, dt, o) {
    const { ctx } = this, t = ctx.currentTime, { kind } = s, dx = s.x - o.x, dz = s.z - o.z, d = Math.hypot(dx, dz), up = kind.high || 4;
    if (d > kind.far) s.left = 0;
    else {
      const far = Math.hypot(d, up), g = (kind.gain * 16) / (16 + far) * (1 - smooth(0.7 * kind.far, kind.far, d)), at = Math.max(-0.85, Math.min(0.85, (0.95 * (dx * o.rx + dz * o.rz)) / (far + 5)));
      const soon = s.fresh ? 0 : 0.35;
      // (heard from further, it is duller)
      const hz = Math.max(1800, 15000 * Math.exp(-far / kind.dull));
      if (soon) s.gain.gain.setTargetAtTime(g, t, soon), s.pan.pan.setTargetAtTime(at, t, soon), s.tone.frequency.setTargetAtTime(hz, t, soon);
      else (s.gain.gain.value = g), (s.pan.pan.value = at), (s.tone.frequency.value = hz);
      s.fresh = false;
    }
    if ((s.wait -= dt) > 0) return true;
    if (s.left-- <= 0) return false;
    // ---- a phrase: not the same twice running, its ends softened
    let i = Math.floor(Math.random() * kind.clips.length);
    if (i === s.clip) i = (i + 1) % kind.clips.length;
    s.clip = i;
    const [from, long] = kind.clips[i], q = ctx.createBufferSource(), env = ctx.createGain(), a = kind.soft || 0.06, rate = s.rate * between(0.985, 1.015), e = long / rate, at = t + 0.04;
    q.buffer = kind.buffer;
    q.playbackRate.value = rate; // (nor quite as high as the last time)
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(1, at + a);
    env.gain.setValueAtTime(1, at + e - 2 * a);
    env.gain.linearRampToValueAtTime(0, at + e);
    q.connect(env).connect(s.tone);
    q.start(at, from, long);
    q.onended = () => env.disconnect();
    s.wait = e + between(...kind.rest);
    return true;
  }
  _leave(i) {
    const s = this.sung.splice(i, 1)[0], t = this.ctx.currentTime;
    s.gain.gain.setTargetAtTime(0, t, 0.4);
    setTimeout(() => s.gain.disconnect(), 2500);
  }

  _insects(kind, to, much) {
    let b = this.beds.get(kind);
    if (much < 0.02) {
      if (b && !b.end) (b.end = setTimeout(() => (b.gain.disconnect(), this.beds.delete(kind)), 6000)), b.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 1.2);
      return;
    }
    const sound = this._sound(kind);
    if (!sound || (b && b.end)) return;
    const { ctx } = this, t = ctx.currentTime;
    if (!b) {
      b = { gain: this._gain(to, 0), much: 0, sides: [-0.7, 0.65].map((at) => ({ pan: ctx.createStereoPanner(), at, next: t + 0.05 })) };
      this.beds.set(kind, b);
      for (const s of b.sides) (s.pan.pan.value = s.at), s.pan.connect(b.gain);
    }
    if (Math.abs(much - b.much) > 0.01) b.gain.gain.setTargetAtTime((b.much = much) * kind.gain, t, 1.5);
    for (const s of b.sides) {
      if (s.next > t + 0.5) continue;
      // (each piece from somewhere else, over the end of the one before)
      const at = Math.max(t + 0.02, s.next), long = Math.min(sound.duration * 0.6, between(4.5, 8)), q = ctx.createBufferSource(), env = ctx.createGain();
      q.buffer = sound;
      q.playbackRate.value = between(0.97, 1.03);
      env.gain.value = 0;
      env.gain.setValueCurveAtTime(UP, at, LAP);
      env.gain.setValueCurveAtTime(DOWN, at + long - LAP, LAP);
      q.connect(env).connect(s.pan);
      q.start(at, Math.random() * (sound.duration - long * 1.04), long * 1.04);
      q.stop(at + long);
      q.onended = () => env.disconnect();
      s.next = at + long - LAP;
    }
  }

  close() {
    this.over = true;
    for (const k of this.kinds()) if (k.of === this.ctx) k.of = k.buffer = null;
  }
}
const LAP = 1.4, UP = Float32Array.from({ length: 33 }, (_, i) => Math.sin((i / 32) * Math.PI / 2)), DOWN = UP.slice().reverse(); // (s; as loud all along)
