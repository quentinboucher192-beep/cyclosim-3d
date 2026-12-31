// Speaking to each other during a ride together. The voice goes through the room of the
// ride (serveur/src/room.js), never from one computer to another: nobody learns the
// address of anybody, and nothing is kept.
import { state } from '../state.js';
import { getMusic } from '../audio/player.js';
import { around, openMic } from '../voice/ear.js';
import { Pace, packVoice, readVoice } from './talkpack.js';

const RATE = 48000, IDLE = 15000; // ms without a word before the sound rests
const TAIL = 200, HEAD = 120; // ms kept after the key and before it
const OLD = 1500, HEAP = 20, PER_MS = 0.022; // ms; packets at once, then for each ms (the room takes 25, then 25 a second)
const CALM = 1000; // ms without a word before the music comes back
export const talkSettings = () => ({ hear: true, volume: 80, way: 'auto', ...(state.settings.talk || {}) });
export const canTalk = () => typeof window.AudioEncoder === 'function' && typeof window.AudioDecoder === 'function';

/** The music is silent while anybody speaks. Each word says until when: whatever happens to
 *  the one who speaks, it comes back. */
export class MusicRest {
  constructor() {
    this.music = getMusic();
    this.by = new Map(); // who -> until when
    this.timer = 0;
  }
  speaks(who, ms) {
    this.by.set(who, Math.max(this.by.get(who) || 0, performance.now() + ms));
    this.music.hush(true);
    this.timer ||= setInterval(() => {
      const now = performance.now();
      for (const [k, until] of this.by) if (now > until + CALM) this.by.delete(k);
      if (!this.by.size) this.clear();
    }, 100);
  }
  // this one does not count any more, at once (gone, or silenced here)
  drop(who) {
    if (this.by.delete(who) && !this.by.size) this.clear();
  }
  clear() {
    this.by.clear();
    clearInterval(this.timer);
    this.timer = 0;
    this.music.hush(false);
  }
}

/** My voice. send(packet) for each 60 ms; Events: level (0..1), saying (bool), stopped (why) */
export class TalkMic extends EventTarget {
  constructor(send) {
    super();
    this.send = send;
    this.n = Math.floor(Math.random() * 60000);
    this.t = 0;
    this.saying = false;
    this.fed = this.made = this.at = 0;
    this.left = HEAP;
    this.ends = []; // after which packet of the coder something said was over
    this.out = []; // what waits to leave
    this.gaps = []; // when the key was not held: { from, to } (ms, clock of the computer)
  }
  async open({ way = 'auto', meter = false } = {}) {
    try {
      this.stream = await openMic((state.settings.voice || {}).mic || '');
      if (this.over) return this._free();
      this.stream.getAudioTracks()[0].onended = () => this.close('Le micro a été débranché.');
      this.coder = new window.AudioEncoder({
        output: (c) => {
          const b = new Uint8Array(c.byteLength);
          c.copyTo(b);
          if (this.over) return;
          if (!this.saying) this._tell('saying', (this.saying = true));
          this._leave(packVoice(this.n++, b));
          this.made++;
          this._ends();
        },
        error: () => this.close('Ce PC n’arrive pas à préparer votre voix.'),
      });
      this.coder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 24000, opus: { frameDuration: 60000, application: 'voip', signal: 'voice', complexity: 5 } });
      this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
      await this.ctx.audioWorklet.addModule('voice-talk.js');
      if (this.over) return this._free();
      this.node = new AudioWorkletNode(this.ctx, 'talk', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      this.node.port.onmessage = ({ data }) => this._take(data);
      this.node.port.postMessage({ way, meter, held: !!this.held });
      this.ctx.createMediaStreamSource(this.stream).connect(this.node);
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    } catch (e) {
      this.close();
      throw e;
    }
  }
  _take(d) {
    if (this.over) return;
    if (d.end) {
      if (!this.talking) return;
      const mark = this.fed;
      this.talking = false;
      this.ends.push(mark);
      this.coder.flush().then(() => {
        this.made = Math.max(this.made, mark);
        this._ends();
      }, () => {});
      return;
    }
    if ('level' in d) return this._tell('level', d.level);
    // (a slow picture can hide the end of the key: what was heard since then never leaves)
    // (nor what is too old to be of use after a long stop)
    if (Date.now() - d.at > OLD || this.gaps.some((g) => d.at > g.from && d.at < g.to)) return;
    const x = d.sound;
    this.talking = true;
    this.fed++;
    const a = new window.AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: x.length, numberOfChannels: 1, timestamp: this.t, data: x });
    this.t += (x.length / RATE) * 1e6;
    this.coder.encode(a);
    a.close();
  }
  _ends() {
    while (!this.over && this.ends.length && this.ends[0] <= this.made) {
      this.ends.shift();
      if (!this.saying) continue;
      this._leave(packVoice(this.n++, null, true));
      this._tell('saying', (this.saying = false));
    }
  }
  // Many at once (after a slow picture) would be refused by the room: they leave at its pace
  _leave(packet) {
    if (packet) this.out.push(packet);
    const now = performance.now();
    this.left = Math.min(HEAP, this.left + (now - this.at) * PER_MS);
    this.at = now;
    for (; this.out.length && this.left >= 1; this.left--) this.send(this.out.shift());
    clearTimeout(this.next);
    if (this.out.length) this.next = setTimeout(() => this.over || this._leave(), 50);
  }
  // at: when the key itself moved (the time of its event), not when it is known here
  hold(on, at = performance.now()) {
    const t = Date.now() - (performance.now() - at), last = this.gaps[this.gaps.length - 1];
    if (!on) this.gaps = [...this.gaps.slice(-9), { from: t + TAIL, to: Infinity }];
    else if (last && last.to === Infinity) last.to = t - HEAD;
    this.held = on;
    if (this.node) this.node.port.postMessage({ held: on });
  }
  _tell(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
  _free() {
    if (this.stream) this.stream.getTracks().forEach((t) => ((t.onended = null), t.stop()));
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {});
    if (this.coder && this.coder.state !== 'closed') this.coder.close();
    this.stream = this.ctx = this.coder = this.node = null;
  }
  close(why = '') {
    if (this.over) return;
    if (this.saying) this.send(packVoice(this.n++, null, true));
    this.over = true;
    this.saying = false;
    clearTimeout(this.next);
    this._free();
    if (why) this._tell('stopped', why);
  }
}

/** The voices of the others. rest: the music that is silent meanwhile */
export class TalkVoices {
  constructor({ volume = 80, rest = null, off = () => false } = {}) {
    this.off = off; // (k) -> is this person silenced here?
    this.all = new Map(); // who -> { coder, pace, gain, line, end }
    this.volume = volume;
    this.rest = rest;
    this.timer = 0;
  }
  _sound() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      const even = this.ctx.createDynamicsCompressor(); // (who is far from their microphone, and who shouts)
      even.threshold.value = -28;
      even.ratio.value = 4;
      this.master.connect(even).connect(this.ctx.destination);
      this.setVolume(this.volume);
      const out = (state.settings.voice || {}).out;
      if (out && this.ctx.setSinkId) this.ctx.setSinkId(out).catch(() => {}); // (a headset that is not there: the usual output)
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  setVolume(v) {
    this.volume = Math.max(0, Math.min(100, Math.round(v)));
    if (this.master) this.master.gain.setTargetAtTime(1.8 * (this.volume / 100) ** 1.6, this.ctx.currentTime, 0.03);
  }
  // a packet of the room
  take(bytes) {
    const p = readVoice(bytes);
    if (p) this.hear(p.k, p);
  }
  hear(k, { n, end, opus }) {
    if (this.over) return;
    let v = this.all.get(k);
    if (end || !opus.length) {
      if (v) v.line.push({ end: true }), v.coder.flush().then(() => this._ended(v), () => {});
      return;
    }
    if (!v) {
      const ctx = this._sound(), gain = ctx.createGain();
      gain.connect(this.master);
      this.all.set(k, (v = { k, pace: new Pace(), gain, line: [], until: 0, t: 0, off: this.off(k) }));
      if (v.off) gain.gain.value = 0;
    } else this._sound();
    if (v.pace.last === null) this.mute(k, this.off(k)); // (the number of who left may be somebody else's now)
    if (!v.coder || v.coder.state === 'closed') {
      v.line = [];
      v.coder = new window.AudioDecoder({ output: (a) => this._play(v, a), error: () => {} });
      v.coder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });
    }
    v.line.push({ n });
    v.coder.decode(new window.EncodedAudioChunk({ type: 'key', timestamp: v.t, data: opus }));
    v.t += 60000;
    this._watch();
  }
  _play(v, a) {
    this._ended(v);
    const q = v.line.shift(), ctx = this.ctx;
    if (q && !this.over && ctx) {
      const at = v.pace.next(q.n, ctx.currentTime, a.numberOfFrames / RATE);
      if (at !== null) {
        const b = ctx.createBuffer(1, a.numberOfFrames, RATE), s = ctx.createBufferSource();
        a.copyTo(b.getChannelData(0), { planeIndex: 0, format: 'f32-planar' });
        if (!v.off) around.add(ctx, Math.round(at * RATE) / RATE, b.getChannelData(0));
        s.buffer = b;
        s.connect(v.gain);
        s.start(Math.round(at * RATE) / RATE);
        // (by the clock of the computer: that of the sound stops when its output is gone)
        v.until = performance.now() + (at + b.duration - ctx.currentTime) * 1000;
        if (this.rest && !v.off) this.rest.speaks(v.k, v.until - performance.now());
      }
    }
    a.close();
  }
  _ended(v) {
    while (v.line[0] && v.line[0].end) v.line.shift(), v.pace.end();
  }
  // is this person being heard now?
  says(k) {
    const v = this.all.get(k);
    return !!v && !v.off && v.until > performance.now();
  }
  _watch() {
    this.heard = performance.now();
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (performance.now() - this.heard < IDLE) return;
      // nobody speaks: no work at all until the next word
      clearInterval(this.timer);
      this.timer = 0;
      if (this.ctx) this.ctx.suspend().catch(() => {});
    }, 1000);
  }
  mute(k, off) {
    const v = this.all.get(k);
    if (!v || v.off === off) return;
    v.off = off;
    v.gain.gain.setTargetAtTime(off ? 0 : 1, this.ctx.currentTime, 0.02);
    if (off && this.rest) this.rest.drop(k);
  }
  // this person has left
  drop(k) {
    const v = this.all.get(k);
    if (v) this._stop(v);
    this.all.delete(k);
    if (this.rest) this.rest.drop(k);
  }
  _stop(v) {
    if (v.coder && v.coder.state !== 'closed') v.coder.close();
    v.gain.disconnect();
  }
  // (another connection: the numbers of the people may have changed)
  reset() {
    for (const v of this.all.values()) this._stop(v);
    this.all.clear();
    if (this.rest) this.rest.clear();
  }
  close() {
    if (this.over) return;
    this.over = true;
    clearInterval(this.timer);
    this.reset();
    if (this.ctx) this.ctx.close().catch(() => {});
    this.ctx = null;
  }
}
