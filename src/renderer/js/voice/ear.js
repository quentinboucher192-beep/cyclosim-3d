// The microphone, and what is understood of it. One ear at a time: a ride, or the
// test of the Appareils screen.
import { api } from '../api.js';
import { state } from '../state.js';
import { OTHERS, PHRASES, commandOf } from './commands.js';
import { alike, thin } from '../cloud/talkpack.js';

const RATE = 16000, ECHO = 0.35;
// What the loudspeakers said of the other riders these last seconds (cloud/talk.js): a
// « Cyclo, pause » said by one of them must not stop me too.
export const around = {
  said: [], // { at (ms), x (4 kHz) }
  // t: when it is played, by the clock of its own sound (s). That clock is followed as it is:
  // the one of the computer, read each time, would move the pieces by some ms
  add(ctx, t, sound) {
    const off = Date.now() - ctx.currentTime * 1000;
    if (this.ctx !== ctx || Math.abs(off - this.off) > 60) Object.assign(this, { ctx, off });
    const at = t * 1000 + this.off;
    this.said.push({ at, x: thin(sound, 12) });
    while (this.said[0].at < at - 6000) this.said.shift();
  },
};
export const isBluetooth = (label) => /bluetooth|hands-?free|mains[ -]libres|airpods|headset \(/i.test(label || '');
const CLEAN = { default: 'Micro par défaut de Windows', communications: '' };

// -> { mics: [{ id, label, bluetooth }], outs: [...] }, the names once the microphone
// was allowed
export async function soundDevices() {
  const all = await navigator.mediaDevices.enumerateDevices(), seen = new Set();
  const pick = (kind) => all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && !seen.has(kind + d.deviceId) && seen.add(kind + d.deviceId))
    .map((d, i) => ({ id: d.deviceId, label: d.label || `${kind === 'audioinput' ? 'Micro' : 'Sortie'} ${i + 1}`, bluetooth: isBluetooth(d.label) }));
  return { mics: pick('audioinput'), outs: pick('audiooutput'), usual: CLEAN.default };
}

const why = (e) => {
  if (e && e.name === 'NotAllowedError') return 'Windows ne laisse pas le logiciel utiliser le micro : autorisez les applications de bureau dans Confidentialité › Microphone.';
  if (e && e.name === 'NotFoundError') return 'Aucun micro trouvé.';
  if (e && e.name === 'NotReadableError') return 'Le micro est pris par un autre logiciel.';
  return (e && e.message) || String(e);
};

export async function openMic(id = '') {
  // (the music that comes out of the software is taken away from what is heard)
  const audio = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: id ? { ...audio, deviceId: { exact: id } } : audio });
  } catch (e) {
    // a headset that is not there today: the usual microphone
    if (id && e && e.name === 'OverconstrainedError') return openMic('');
    throw new Error(why(e));
  }
}

let current = null;
// (does the microphone hear what comes out of the loudspeakers? see audio/place.js)
export const listening = () => !!current;

/** Events: heard { text, command, sure }, level (0..1), stopped (why) */
export class Ear extends EventTarget {
  // is it somebody else, heard through the loudspeakers?
  _echo() {
    const from = this.past.length ? this.past[0].at - 1000 : Infinity, said = around.said.filter((q) => q.at > from);
    return said.length > 0 && alike(this.past, said) > ECHO;
  }
  async open(mic = (state.settings.voice || {}).mic || '') {
    if (current) current.close();
    current = this;
    this.past = []; // the last 4 seconds: { at (ms), x (4 kHz) }
    try {
      this.off = api.voice.onHeard((m) => {
        if (m.stopped) return this.close(m.stopped);
        const echo = !!m.command && this._echo();
        this._tell('heard', { text: m.heard, command: m.command && !echo ? commandOf(m.command) : null, sure: m.sure, echo });
      });
      this.stream = await openMic(mic);
      if (this.over) return this._free();
      this.name = this.stream.getAudioTracks()[0].label;
      this.stream.getAudioTracks()[0].onended = () => this.close('Le micro a été débranché.');
      await api.voice.start(PHRASES, OTHERS);
      if (this.over) return this._free();
      this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'playback' });
      await this.ctx.audioWorklet.addModule('voice-tap.js');
      if (this.over) return this._free();
      const tap = new AudioWorkletNode(this.ctx, 'tap', { numberOfOutputs: 0 });
      tap.port.onmessage = ({ data }) => {
        if (this.over) return;
        const x = new Int16Array(data.sound);
        // (one piece follows the other, whenever it comes)
        const last = this.past[this.past.length - 1], next = last ? last.at + 100 : 0;
        this.past.push({ at: Math.abs(data.at - next) < 150 ? next : data.at, x: thin(x, 4).map((v) => v / 32768) });
        if (this.past.length > 40) this.past.shift();
        let m = 0;
        for (let i = 0; i < x.length; i += 4) m = Math.max(m, Math.abs(x[i]));
        this._tell('level', m / 32768);
        api.voice.sound(data.sound);
      };
      this.ctx.createMediaStreamSource(this.stream).connect(tap);
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    } catch (e) {
      this.close();
      throw new Error(why(e));
    }
  }

  _tell(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  _free() {
    if (this.off) this.off();
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {});
    this.off = this.stream = this.ctx = null;
  }

  close(reason = '') {
    if (this.over) return;
    this.over = true;
    this._free();
    if (current === this) {
      current = null;
      api.voice.stop().catch(() => {});
    }
    if (reason) this._tell('stopped', reason);
  }
}
