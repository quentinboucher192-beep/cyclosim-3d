// What the microphone hears, by tenths of a second, in 16 bits (js/voice/ear.js).
class Tap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.out = new Int16Array(1600);
    this.n = 0;
  }

  process([input]) {
    const x = input[0];
    if (!x) return true;
    for (let i = 0; i < x.length; i++) {
      this.out[this.n++] = Math.max(-32768, Math.min(32767, x[i] * 32767));
      if (this.n === this.out.length) {
        const b = this.out.buffer;
        this.port.postMessage({ sound: b, at: Date.now() - 100 }, [b]);
        this.out = new Int16Array(1600);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('tap', Tap);
