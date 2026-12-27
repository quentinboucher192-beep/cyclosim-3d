// Original generative music made with the Web Audio API (no samples).
// Each play of a style composes a new piece from a random seed: key, mode,
// chord progression, tempo, patterns and arrangement all change, so the
// playlist never repeats itself. setEnergy(0..1) makes the current piece
// brighter and busier (used to follow the rider's effort).

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const lerp = (a, b, t) => a + (b - a) * t;

export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
};
// chord progressions as scale degrees (0 = tonic)
const PROGRESSIONS = {
  minor: [[0, 5, 2, 6], [0, 6, 5, 6], [0, 3, 5, 4], [0, 5, 3, 4], [5, 6, 0, 0], [0, 2, 5, 6], [0, 3, 0, 4]],
  dorian: [[0, 3, 0, 3], [0, 6, 3, 0], [0, 1, 3, 6]],
  major: [[0, 4, 5, 3], [0, 5, 3, 4], [3, 4, 0, 5], [0, 3, 0, 4], [5, 3, 0, 4]],
};

export const STYLES = {
  chill: { name: 'Récup Chill', energy: 0.1, bpm: [70, 78], swing: 0.1, scales: ['major', 'dorian'] },
  lofi: { name: 'Lo-fi Échauffement', energy: 0.3, bpm: [80, 90], swing: 0.2, scales: ['dorian', 'minor', 'major'] },
  synth: { name: 'Synthwave Rouleur', energy: 0.5, bpm: [98, 110], swing: 0, scales: ['minor'] },
  electro: { name: 'Tempo Électro', energy: 0.65, bpm: [118, 125], swing: 0.03, scales: ['minor', 'dorian'] },
  epic: { name: 'Montée Épique', energy: 0.82, bpm: [126, 136], swing: 0, scales: ['minor'] },
  dnb: { name: 'Sprint Drum & Bass', energy: 0.95, bpm: [168, 174], swing: 0, scales: ['minor'] },
};

const KICKS = {
  four: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  break: [1, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 1, 0, 0, 0, 0, 0],
  two: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  soft: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0],
};

const noiseCache = new WeakMap();
function noiseBuffer(ctx) {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

// The music follows the legs: a turn of the pedals is a beat, two beats, one beat and a
// half or half a beat, whatever keeps the piece nearest to its own tempo.
const TURNS = [0.5, 1, 1.5, 2];
const middle = (style) => Math.sqrt(STYLES[style].bpm[0] * STYLES[style].bpm[1]);
export function beatsPerTurn(style, rpm) {
  const off = (k) => Math.abs(Math.log((rpm * k) / middle(style)));
  return TURNS.reduce((a, b) => (off(b) < off(a) ? b : a));
}
// how far a style would be from its own tempo at this cadence (0: exactly there)
export const strain = (style, rpm) => Math.abs(Math.log((rpm * beatsPerTurn(style, rpm)) / middle(style)));

export class GenSong extends EventTarget {
  constructor(ctx, dest, styleId, { seed = (Math.random() * 2 ** 31) | 0, duration = 180, energy = 0.5 } = {}) {
    super();
    this.ctx = ctx;
    this.styleId = STYLES[styleId] ? styleId : 'electro';
    const st = (this.style = STYLES[this.styleId]);
    const r = (this.rand = seededRandom(seed));
    const pick = (a) => a[Math.floor(r() * a.length)];
    this.bpm = Math.round(lerp(st.bpm[0], st.bpm[1], r()));
    this.stepDur = 60 / this.bpm / 4;
    this.barDur = this.stepDur * 16;
    this.bars = Math.max(12, Math.round(duration / this.barDur / 4) * 4);
    this.duration = this.bars * this.barDur;
    const mode = pick(st.scales);
    this.scale = SCALES[mode];
    this.prog = pick(PROGRESSIONS[mode]);
    if (r() < 0.35) this.prog = this.prog.concat(pick(PROGRESSIONS[mode])); // 8-bar progression
    this.root = 45 + Math.floor(r() * 8); // A2 .. E3
    this.energy = energy;
    // per-piece patterns
    this.arp = Array.from({ length: 8 }, () => Math.floor(r() * 6));
    this.arpDir = pick(['up', 'updown', 'seq']);
    this.comp = [0, 3, 6, 7, 10, 11, 14].filter(() => r() < 0.4);
    if (!this.comp.length) this.comp = [0, 10];
    this.motif = Array.from({ length: 16 }, () => (r() < 0.3 ? Math.floor(r() * 5) : -1));
    this.bassOct = r() < 0.5;
    this.plan = this._arrange(r);

    // audio graph: voices -> tone (energy filter) -> out (fades) -> dest
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.4;
    this.tone.connect(this.out);
    this.out.connect(dest);
    this.delay = ctx.createDelay(1.5);
    this.delay.delayTime.value = this.stepDur * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    this.delayWet = ctx.createGain();
    this.delayWet.gain.value = 0.28;
    this.delay.connect(fb).connect(this.delay);
    this.delay.connect(this.delayWet).connect(this.tone);
    this.setEnergy(energy, true);
  }

  _arrange(r) {
    const plan = [];
    const add = (n, f) => {
      for (let i = 0; i < n && plan.length < this.bars; i++) plan.push({ ...f, fill: false });
      if (f.kick) plan[plan.length - 1].fill = true;
    };
    add(4, { pad: 1, hat: 0.5 });
    add(4, { pad: 1, hat: 1, kick: 1, bass: 1 });
    while (plan.length < this.bars - 4) {
      add(r() < 0.5 ? 8 : 12, { pad: 1, hat: 1, kick: 1, snare: 1, bass: 1, lead: 1 });
      if (plan.length < this.bars - 8) add(4, { pad: 1, lead: 1, hat: r() < 0.5 ? 0.5 : 0 });
    }
    add(this.bars - plan.length, { pad: 1, hat: 0.5, bass: 1, outro: 1 });
    return plan;
  }

  // ---------------------------------------------------------------- voices
  _env(g, t, a, peak, d, sustain = 0, rel = 0, end = null) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (end == null) g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    else {
      g.gain.setTargetAtTime(Math.max(0.0001, peak * sustain), t + a, d / 3);
      g.gain.setValueAtTime(Math.max(0.0001, peak * sustain), end);
      g.gain.exponentialRampToValueAtTime(0.0001, end + rel);
    }
  }
  _osc(type, f, t, stop, dest) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.connect(dest);
    o.start(t);
    o.stop(stop);
    return o;
  }
  _gain(dest) {
    const g = this.ctx.createGain();
    g.connect(dest);
    return g;
  }
  _noise(t, dur, dest) {
    const s = this.ctx.createBufferSource();
    s.buffer = noiseBuffer(this.ctx);
    s.connect(dest);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur);
    return s;
  }

  kick(t, v) {
    const g = this._gain(this.tone);
    this._env(g, t, 0.002, 0.95 * v, 0.42);
    const o = this._osc('sine', 150, t, t + 0.5, g);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
  }
  snare(t, v, clap = false) {
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = clap ? 1400 : 1900;
    f.Q.value = 0.8;
    const g = this._gain(this.tone);
    f.connect(g);
    if (clap) {
      g.gain.setValueAtTime(0.0001, t);
      for (let k = 0; k < 3; k++) {
        g.gain.setValueAtTime(0.32 * v, t + k * 0.012);
        g.gain.exponentialRampToValueAtTime(0.05 * v, t + k * 0.012 + 0.01);
      }
      g.gain.setValueAtTime(0.28 * v, t + 0.036);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    } else this._env(g, t, 0.001, 0.36 * v, 0.17);
    this._noise(t, 0.25, f);
    if (!clap) {
      const tg = this._gain(this.tone);
      this._env(tg, t, 0.001, 0.22 * v, 0.09);
      this._osc('triangle', 190, t, t + 0.12, tg);
    }
  }
  hat(t, v, open = false) {
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7200;
    const g = this._gain(this.tone);
    f.connect(g);
    this._env(g, t, 0.001, 0.11 * v, open ? 0.22 : 0.045);
    this._noise(t, open ? 0.3 : 0.08, f);
  }
  bass(t, m, dur, v, type = 'sawtooth') {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 3;
    const base = 180 + this.energy * 260;
    f.frequency.setValueAtTime(base * 3.5, t);
    f.frequency.exponentialRampToValueAtTime(base, t + Math.min(0.25, dur));
    const g = this._gain(this.tone);
    f.connect(g);
    const end = t + dur;
    this._env(g, t, 0.006, 0.3 * v, 0.2, 0.7, 0.06, end);
    this._osc(type, midiHz(m), t, end + 0.1, f);
    if (type !== 'sine') this._osc('sine', midiHz(m - 12), t, end + 0.1, f);
  }
  pad(t, notes, dur, v = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900 + this.energy * 1600;
    const g = this._gain(this.tone);
    f.connect(g);
    const end = t + dur;
    this._env(g, t, Math.min(0.8, dur / 3), 0.07 * v, 0.6, 0.85, 0.9, end);
    for (const m of notes) {
      for (const det of [-7, 6]) {
        const o = this._osc('sawtooth', midiHz(m), t, end + 1, f);
        o.detune.value = det;
      }
    }
  }
  pluck(t, m, v, type = 'square') {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(2500 + this.energy * 3500, t);
    f.frequency.exponentialRampToValueAtTime(400, t + 0.25);
    const g = this._gain(this.tone);
    g.connect(this.delay);
    f.connect(g);
    this._env(g, t, 0.003, 0.11 * v, 0.28);
    this._osc(type, midiHz(m), t, t + 0.35, f);
  }
  keys(t, notes, dur, v) {
    const g = this._gain(this.tone);
    const end = t + dur;
    this._env(g, t, 0.01, 0.075 * v, 1.2, 0.35, 0.5, end);
    for (const m of notes) {
      this._osc('sine', midiHz(m), t, end + 0.6, g);
      const h = this._gain(g);
      h.gain.value = 0.25;
      this._osc('triangle', midiHz(m + 12), t, end + 0.6, h);
    }
  }
  bell(t, m, v) {
    const g = this._gain(this.tone);
    g.connect(this.delay);
    this._env(g, t, 0.004, 0.12 * v, 1.6);
    const car = this._osc('sine', midiHz(m), t, t + 1.8, g);
    const mod = this.ctx.createOscillator();
    mod.frequency.value = midiHz(m) * 3.5;
    const idx = this.ctx.createGain();
    idx.gain.setValueAtTime(midiHz(m) * 1.4, t);
    idx.gain.exponentialRampToValueAtTime(1, t + 1.2);
    mod.connect(idx).connect(car.frequency);
    mod.start(t);
    mod.stop(t + 1.8);
  }

  // ------------------------------------------------------------- harmony
  note(deg, oct = 0) {
    const d = ((deg % 7) + 7) % 7;
    return this.root + this.scale[d] + 12 * (oct + Math.floor(deg / 7));
  }
  chord(deg, oct = 1, seventh = false) {
    const n = [this.note(deg, oct), this.note(deg + 2, oct), this.note(deg + 4, oct)];
    if (seventh) n.push(this.note(deg + 6, oct));
    return n;
  }

  // ------------------------------------------------------------ sequencer
  _step(step, t) {
    const bar = Math.floor(step / 16), s = step % 16;
    const sec = this.plan[bar];
    if (!sec) return;
    const id = this.styleId, e = this.energy, sd = this.stepDur;
    const deg = this.prog[bar % this.prog.length];
    const r = this.rand;

    if (s === 0 && sec.pad && id !== 'dnb') this.pad(t, this.chord(deg, 1, id === 'lofi' || id === 'chill'), this.barDur * 1.02, id === 'chill' ? 1.3 : 1);
    if (s === 0 && sec.pad && id === 'dnb' && bar % 2 === 0) this.pad(t, this.chord(deg, 1), this.barDur * 2, 0.8);

    // drums
    const fillBar = sec.fill && s >= 12;
    if (sec.kick) {
      let k = id === 'electro' ? KICKS.four : id === 'dnb' ? KICKS.two : id === 'lofi' ? KICKS.break : id === 'chill' ? KICKS.soft : id === 'epic' ? (e > 0.7 ? KICKS.four : KICKS.two) : bar % 2 ? KICKS.break : KICKS.four;
      if (k[s]) this.kick(t, k[s]);
    }
    if (sec.snare || fillBar) {
      const half = id === 'epic' && e <= 0.7;
      const back = half ? s === 8 : s === 4 || s === 12;
      if (back && id !== 'chill') this.snare(t, 1, id === 'electro');
      else if (id === 'chill' && s === 12) this.snare(t, 0.5);
      else if (fillBar && sec.kick && id !== 'chill' && (s === 13 || s === 14 || s === 15)) this.snare(t, 0.4 + (s - 12) * 0.15);
      else if (id === 'dnb' && (s === 7 || s === 15) && r() < 0.35) this.snare(t, 0.25);
    }
    if (sec.hat) {
      const busy = e > 0.6 && (id === 'electro' || id === 'dnb' || id === 'epic');
      if (id === 'electro' && s % 4 === 2) this.hat(t, 0.9 * sec.hat, true);
      else if (busy && s % 2 === 1) this.hat(t, 0.35 * sec.hat);
      else if (s % 2 === 0 && !(id === 'electro' && s % 4 === 0)) this.hat(t, (s % 4 === 2 ? 0.8 : 0.5) * sec.hat * (id === 'chill' ? 0.6 : 1));
    }

    // bass
    if (sec.bass) {
      const R = this.note(deg, 0);
      if (id === 'electro' && s % 4 === 2) this.bass(t, R + (this.bassOct && s === 14 ? 12 : 0), sd * 1.6, 1);
      else if (id === 'synth' && s % 2 === 0) this.bass(t, R + (s % 4 === 2 && this.bassOct ? 12 : 0), sd * 1.7, s % 4 ? 0.75 : 1);
      else if (id === 'epic' && (s === 0 || s === 8)) this.bass(t, R, sd * 7.5, 1);
      else if (id === 'dnb' && (s === 0 || s === 10)) this.bass(t, R - 12, sd * 5.5, 1.2, 'sine');
      else if (id === 'lofi' && (s === 0 || s === 7 || s === 10)) this.bass(t, s === 7 ? this.note(deg + 4, 0) : R, sd * (s === 7 ? 2 : 4), 0.9, 'triangle');
      else if (id === 'chill' && s === 0) this.bass(t, R, this.barDur * 0.9, 0.9, 'sine');
    }

    // lead
    if (sec.lead) {
      if (id === 'lofi') {
        if (this.comp.includes(s)) this.keys(t, this.chord(deg, 1, true), sd * 2.5, 0.8 + r() * 0.3);
      } else if (id === 'chill') {
        const m = this.motif[(bar % 2) * 8 + (s >> 1)];
        if (s % 2 === 0 && m >= 0) this.bell(t, this.note(deg + [0, 2, 4, 7, 9][m], 2), 0.8);
      } else if (id === 'dnb') {
        if (s === 6 || s === 14) this.pluck(t, this.chord(deg, 2)[s === 6 ? 0 : 1], 0.8, 'sawtooth');
      } else {
        const every = id === 'electro' && e < 0.6 ? 2 : 1;
        if (s % every === 0) {
          const tones = this.chord(deg, 2).concat(this.chord(deg, 3));
          const i = s / every;
          let idx;
          if (this.arpDir === 'up') idx = i % 6;
          else if (this.arpDir === 'updown') idx = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1][i % 10];
          else idx = this.arp[i % 8];
          this.pluck(t, tones[idx], 0.7 + 0.3 * e, id === 'synth' ? 'sawtooth' : 'square');
        }
      }
    }
  }

  // rpm: the turns per minute to follow, null to stay as it is
  setCadence(rpm, now = false) {
    if (!rpm) return;
    // (not another way of counting for a small change of rhythm)
    if (!this.turns || Math.abs(Math.log((rpm * this.turns) / middle(this.styleId))) > 0.42) this.turns = beatsPerTurn(this.styleId, rpm);
    this.wanted = rpm * this.turns;
    if (now) this._tempo(this.wanted);
  }
  _tempo(bpm) {
    this.bpm = bpm;
    this.stepDur = 60 / bpm / 4;
    this.barDur = this.stepDur * 16;
    this.delay.delayTime.setTargetAtTime(Math.min(1.4, this.stepDur * 3), this.ctx.currentTime, 0.4);
  }

  setEnergy(e, now = false) {
    this.energy = Math.max(0, Math.min(1, e));
    const f = 1800 + Math.pow(this.energy, 1.5) * 14000;
    if (now) this.tone.frequency.value = f;
    else this.tone.frequency.setTargetAtTime(f, this.ctx.currentTime, 1.5);
  }

  start(level = 0.55) {
    const c = this.ctx;
    this.level = level;
    this.next = c.currentTime + 0.08;
    this.t0 = this.next;
    this.step = 0;
    this.out.gain.setValueAtTime(0.0001, this.next);
    this.out.gain.linearRampToValueAtTime(level, this.next + 1.2);
    const total = this.bars * 16;
    const tick = () => {
      if (this.stopped) return;
      const ahead = c.currentTime + 0.18;
      while (this.next < ahead && this.step < total) {
        const swing = this.step % 2 ? this.style.swing * this.stepDur : 0;
        this._step(this.step, this.next + swing);
        // fade out over the last two bars
        if (this.step === total - 32) {
          this.out.gain.setValueAtTime(level, this.next);
          this.out.gain.linearRampToValueAtTime(0.0001, this.next + this.barDur * 2);
        }
        this.next += this.stepDur;
        this.step++;
        // (little by little: about two bars to reach a new rhythm)
        if (this.wanted && Math.abs(this.wanted - this.bpm) > 0.05) this._tempo(this.bpm + (this.wanted - this.bpm) * 0.09);
      }
      if (this.step >= total && c.currentTime > this.next + 0.4) {
        this._finish();
        this.dispatchEvent(new Event('ended'));
      }
    };
    this.timer = setInterval(tick, 25);
    tick();
  }

  get position() {
    return this.wanted ? ((this.step || 0) / (this.bars * 16)) * this.duration : Math.max(0, Math.min(this.duration, this.ctx.currentTime - (this.t0 || this.ctx.currentTime)));
  }

  _finish() {
    this.stopped = true;
    clearInterval(this.timer);
    const out = this.out, delay = this.delay;
    setTimeout(() => {
      try {
        out.disconnect();
        delay.disconnect();
      } catch {
        /* already gone */
      }
    }, 2500);
  }

  stop(fade = 1) {
    if (this.stopped) return;
    const c = this.ctx;
    this.out.gain.cancelScheduledValues(c.currentTime);
    this.out.gain.setValueAtTime(Math.max(0.0001, this.out.gain.value), c.currentTime);
    this.out.gain.linearRampToValueAtTime(0.0001, c.currentTime + Math.max(0.05, fade));
    this._finish();
  }
}
