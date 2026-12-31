// What the microphone hears during a ride together, by packets of 60 ms at 48 kHz, and
// only while somebody speaks (js/cloud/talk.js). A voice has a pitch: breath, wind and
// the noise of a home trainer do not open it, however loud they are.
const FRAME = 960, PACKET = 3, PAST = 15; // samples (20 ms); frames in a packet; frames kept from before (0.3 s)
const HANG = 25, PITCH_HANG = 50, PART = 25, PARTS = 6; // frames: silence, then no voice, before it closes; the calm is looked for in 6 half seconds
const LEAST = 0.004, OVER = 2.5, PITCHED = 0.6;

export class Gate {
  constructor() {
    this.open = false;
    this.lows = [];
    this.low = 1;
    this.n = this.quiet = this.flat = 0;
    this.smooth = 0;
    this.voiced = [];
    this.near = new Float32Array(320); // the last 40 ms at 8 kHz
  }
  get floor() {
    return Math.min(this.low, ...this.lows);
  }
  // one frame -> is somebody speaking?
  take(x) {
    const near = this.near;
    near.copyWithin(0, 160);
    let sum = 0;
    for (let i = 0; i < 160; i++) {
      let v = 0;
      for (let j = 0; j < 6; j++) v += x[i * 6 + j];
      near[160 + i] = v / 6;
      sum += (v / 6) ** 2;
    }
    const loud = (this.level = Math.sqrt(sum / 160));
    this.smooth += (loud - this.smooth) * 0.4;
    this.low = Math.min(this.low, this.smooth);
    const above = loud > Math.max(LEAST, this.floor * OVER);
    if (++this.n % PART === 0) {
      this.lows.push(this.low);
      if (this.lows.length > PARTS) this.lows.shift();
      this.low = 1;
    }
    this.voiced.push(above && this._pitch() > PITCHED);
    if (this.voiced.length > 4) this.voiced.shift();
    const voice = this.voiced[this.voiced.length - 1];
    if (!this.open) this.open = this.voiced.filter(Boolean).length > 1;
    else {
      this.quiet = above ? 0 : this.quiet + 1;
      this.flat = voice ? 0 : this.flat + 1;
      if (this.quiet > HANG || this.flat > PITCH_HANG) this.open = false;
    }
    if (!this.open) this.quiet = this.flat = 0;
    return this.open;
  }
  // how much the sound repeats itself between 80 and 400 times a second, 0..1
  _pitch() {
    const x = this.near, N = 220;
    let mean = 0, best = 0;
    for (let i = 0; i < 320; i++) mean += x[i] / 320;
    let a = 0;
    for (let i = 0; i < N; i++) a += (x[i] - mean) ** 2;
    for (let lag = 20; lag <= 100; lag++) {
      let c = 0, b = 0;
      for (let i = 0; i < N; i++) {
        const u = x[i + lag] - mean;
        c += (x[i] - mean) * u;
        b += u * u;
      }
      best = Math.max(best, c / Math.sqrt(a * b + 1e-12));
    }
    return best;
  }
}

// send(packet) for each 60 ms of voice; send(null) when it is over
export class Cutter {
  constructor(send) {
    this.send = send;
    this.gate = new Gate();
    this.way = 'auto'; // or 'hold': as long as a key is held
    this.held = this.on = false;
    this.after = 0;
    this.past = [];
    this.out = [];
  }
  frame(x) {
    const heard = this.gate.take(x);
    if (this.held) this.after = 10; // (0.2 s after the key: the end of the word)
    const on = this.way === 'hold' ? this.held || this.after-- > 0 : heard;
    if (on) {
      if (!this.on) this.out = this.way === 'hold' ? this.past.slice(-6) : this.past;
      this.past = [];
      this.out.push(x);
      while (this.out.length >= PACKET) this._packet();
    } else {
      if (this.on) this.stop();
      this.past.push(x);
      if (this.past.length > PAST) this.past.shift();
    }
    this.on = on;
  }
  _packet() {
    const p = new Float32Array(FRAME * PACKET);
    this.out.splice(0, PACKET).forEach((f, i) => p.set(f, i * FRAME));
    this.send(p);
  }
  stop() {
    if (this.out.length) this._packet();
    this.send(null);
    this.on = false;
  }
}

class Talk extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cut = new Cutter((p) => (p ? this.port.postMessage({ sound: p, at: Date.now() }, [p.buffer]) : this.port.postMessage({ end: true })));
    this.x = new Float32Array(FRAME);
    this.n = this.frames = this.top = 0;
    this.port.onmessage = ({ data }) => Object.assign(this.cut, data);
  }
  process([input]) {
    const x = input[0];
    if (!x) return true;
    for (let i = 0; i < x.length; i++) {
      this.x[this.n++] = x[i];
      if (this.n < FRAME) continue;
      this.n = 0;
      this.cut.frame(this.x);
      this.x = new Float32Array(FRAME);
      this.top = Math.max(this.top, this.cut.gate.level);
      if (++this.frames % 5 === 0) {
        if (this.cut.meter) this.port.postMessage({ level: this.top });
        this.top = 0;
      }
    }
    return true;
  }
}
registerProcessor('talk', Talk);
