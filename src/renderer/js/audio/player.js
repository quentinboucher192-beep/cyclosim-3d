// Music player for rides: plays the playlist from the settings (generated
// ambiences + the rider's own audio files), shuffles with variety, follows the
// effort, fades between tracks. One instance for the whole app (getMusic()).
import { api } from '../api.js';
import { state } from '../state.js';
import { GenSong, STYLES, strain } from './gen.js';

export const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'webm'];

export function trackLabel(t) {
  if (!t) return '';
  return t.kind === 'gen' ? STYLES[t.style]?.name || t.name : t.name;
}
export function trackKind(t) {
  return t?.kind === 'gen' ? 'Ambiance générée' : 'Mon morceau';
}

export class MusicPlayer extends EventTarget {
  constructor() {
    super();
    this.ctx = null;
    this.current = null; // { track, song?, audio?, gain?, url? }
    this.history = [];
    this.playing = false;
    this.energy = 0.4;
    this._energyTarget = 0.4;
    this.failures = 0;
    this.preview = false;
  }

  get settings() {
    return state.settings.music;
  }
  get enabledTracks() {
    return (this.settings.playlist || []).filter((t) => t.on !== false);
  }

  _ensureCtx() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      this.ctx = new C({ latencyHint: 'playback' });
      this.master = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 3;
      this.master.connect(comp).connect(this.ctx.destination);
      this.setVolume(this.settings.volume);
      void this.setOutput((state.settings.voice || {}).out || '').catch(() => {}); // (a headset that is not there: the usual output)
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  // The device the sound comes out of (Appareils); '' the one of Windows
  async setOutput(id) {
    if (this.ctx && this.ctx.setSinkId && (this.ctx.sinkId || '') !== id) await this.ctx.setSinkId(id);
  }

  setVolume(v) {
    const vol = Math.max(0, Math.min(100, Math.round(v)));
    this.settings.volume = vol;
    this._gain(0.05);
    this._emit();
    return vol;
  }
  _gain(soon) {
    if (this.master) this.master.gain.setTargetAtTime(Math.pow(this.settings.volume / 100, 1.6) * (this.cut ? 0 : this.low ? 0.3 : 1), this.ctx.currentTime, soon);
  }
  // Silent while people of the same ride speak (cloud/talk.js); it goes on meanwhile
  hush(on) {
    if (!!this.cut === on) return;
    this.cut = on;
    this._gain(on ? 0.02 : 0.2);
  }
  // Lower while the coach speaks
  duck(on) {
    if (!!this.low === on) return;
    this.low = on;
    this._gain(on ? 0.08 : 0.35);
  }

  // effort 0..1, smoothed; generated ambiences get brighter / busier
  setEnergy(e) {
    this._energyTarget = Math.max(0, Math.min(1, e));
    this.energy += (this._energyTarget - this.energy) * 0.02;
    if (this.settings.adaptive && this.current?.song) this.current.song.setEnergy(this.energy);
  }

  // The rhythm of the ambiences: free, that of the legs, or the one to hold.
  // legs: turns per minute, null without a sensor; still: not riding
  setCadence(legs, still = false) {
    const way = this.settings.tempo;
    if (way === 'hold') this.rpm = Math.max(50, Math.min(120, this.settings.hold || 90));
    else if (way !== 'legs') this.rpm = null;
    // (freewheeling or a stop: the music goes on as it was)
    else if (legs == null) this.rpm = null;
    else if (!still && legs >= 50) this.rpm = this.rpm ? this.rpm + (Math.min(125, legs) - this.rpm) * 0.05 : Math.min(125, legs);
    if (this.rpm && this.current?.song) this.current.song.setCadence(this.rpm);
  }

  _pickNext() {
    const list = this.enabledTracks;
    if (!list.length) return null;
    const lastId = this.current?.track.id || this.history[this.history.length - 1];
    if (!this.settings.shuffle) {
      const i = list.findIndex((t) => t.id === lastId);
      return list[(i + 1) % list.length];
    }
    // shuffle: avoid recent tracks, favour ambiences that match the effort
    const recent = this.history.slice(-Math.min(list.length - 1, 3));
    let pool = list.filter((t) => !recent.includes(t.id));
    if (!pool.length) pool = list;
    const w = pool.map((t) => {
      const fits = this.rpm && t.kind === 'gen' && STYLES[t.style] ? Math.exp(-((strain(t.style, this.rpm) / 0.16) ** 2)) + 0.03 : 1;
      if (!this.settings.adaptive) return fits;
      const se = t.kind === 'gen' ? STYLES[t.style]?.energy ?? 0.5 : 0.5;
      const spread = t.kind === 'gen' ? 0.28 : 0.6;
      return fits * (0.05 + Math.exp(-((se - this.energy) ** 2) / (2 * spread * spread)));
    });
    let x = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) if ((x -= w[i]) <= 0) return pool[i];
    return pool[pool.length - 1];
  }

  async start() {
    if (this.preview) this.stop(0.4); // a settings preview never carries into a ride
    if (this.playing && this.current) return;
    if (this.current && !this.playing) return this.resume();
    const t = this._pickNext();
    if (!t) {
      this._emit('empty');
      return;
    }
    await this.play(t);
  }

  async play(track, { preview = false } = {}) {
    const ctx = this._ensureCtx();
    this._stopCurrent(1.2);
    this.preview = preview;
    this.playing = true;
    const cur = (this.current = { track });
    if (this.history[this.history.length - 1] !== track.id) this.history.push(track.id);
    if (this.history.length > 50) this.history.shift();
    if (track.kind === 'gen') {
      const song = new GenSong(ctx, this.master, track.style, {
        duration: preview ? 40 : 150 + Math.random() * 90,
        energy: this.settings.adaptive ? this.energy : STYLES[track.style]?.energy ?? 0.5,
      });
      cur.song = song;
      if (this.rpm && !preview) song.setCadence(this.rpm, true);
      song.addEventListener('ended', () => this.current === cur && this._ended());
      song.start();
      this.failures = 0;
    } else {
      cur.loading = true;
      this._emit(); // show the upcoming title right away ("Chargement…")
      try {
        const bytes = await api.music.read(track.file);
        if (this.current !== cur) return;
        const blob = new Blob([bytes]);
        cur.url = URL.createObjectURL(blob);
        const a = (cur.audio = new Audio());
        a.src = cur.url;
        a.preload = 'auto';
        cur.gain = ctx.createGain();
        cur.gain.gain.value = 0.0001;
        ctx.createMediaElementSource(a).connect(cur.gain).connect(this.master);
        a.onended = () => this.current === cur && this._ended();
        a.onerror = () => this._failed(cur);
        let timer;
        await Promise.race([a.play(), new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('délai dépassé')), 10000)))]).finally(() => clearTimeout(timer));
        if (this.current !== cur) {
          a.pause(); // skipped while it was loading
          return;
        }
        cur.loading = false;
        if (!this.playing) a.pause(); // paused while it was loading
        cur.gain.gain.setTargetAtTime(0.9, ctx.currentTime, 0.4);
        this.failures = 0;
      } catch (e) {
        this._failed(cur, e);
        return;
      }
    }
    this._media();
    this._emit('track');
  }

  // a broken file can report twice (element error + rejected play()): handle once
  _failed(cur, err) {
    if (this.current !== cur || cur.failed) return;
    cur.failed = true;
    const track = cur.track;
    console.warn('music: cannot play', track.name, err);
    this.failures++;
    this._emit('error', `Lecture impossible : ${track.name}`);
    if (this.failures < Math.max(3, this.enabledTracks.length)) setTimeout(() => this.next(), 300);
    else this.stop();
  }

  _ended() {
    if (this.preview) return this.stop(0.3);
    this.next();
  }

  _stopCurrent(fade = 1) {
    const cur = this.current;
    if (!cur) return;
    this.current = null;
    if (cur.song) cur.song.stop(fade);
    if (cur.audio) {
      const a = cur.audio;
      if (cur.gain) {
        cur.gain.gain.cancelScheduledValues(this.ctx.currentTime);
        cur.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, fade / 4);
      }
      setTimeout(() => {
        a.pause();
        a.removeAttribute('src');
        a.load();
        if (cur.url) URL.revokeObjectURL(cur.url);
        try {
          cur.gain && cur.gain.disconnect();
        } catch {
          /* gone */
        }
      }, fade * 1000 + 100);
    }
  }

  async next() {
    const t = this._pickNext();
    if (!t) return this.stop();
    await this.play(t);
  }

  async prev() {
    // restart the track if it has been playing for a while, else go back
    const cur = this.current;
    const pos = cur?.audio ? cur.audio.currentTime : cur?.song ? cur.song.position : 0;
    let target = cur?.track;
    if (pos < 5 && this.history.length > 1) {
      this.history.pop();
      const id = this.history.pop();
      target = (this.settings.playlist || []).find((t) => t.id === id) || cur?.track;
    }
    if (target) await this.play(target);
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    if (this.current?.audio) this.current.audio.pause();
    if (this.ctx) this.ctx.suspend().catch(() => {});
    this._emit();
  }

  async resume() {
    if (!this.current) return this.start();
    this.playing = true;
    this._emit();
    if (this.ctx) await this.ctx.resume().catch(() => {});
    if (this.current?.audio) await this.current.audio.play().catch(() => {});
    this._emit();
  }

  toggle() {
    return this.playing ? this.pause() : this.current ? this.resume() : this.start();
  }

  stop(fade = 1.5) {
    this._stopCurrent(fade);
    this.playing = false;
    this.preview = false;
    if (navigator.mediaSession) navigator.mediaSession.playbackState = 'none';
    this._emit();
  }

  get nowPlaying() {
    const c = this.current;
    return c ? { track: c.track, label: trackLabel(c.track), kind: c.loading ? 'Chargement…' : trackKind(c.track), playing: this.playing, loading: !!c.loading, preview: this.preview } : { track: null, playing: false };
  }

  _media() {
    const ms = navigator.mediaSession;
    if (!ms || typeof MediaMetadata === 'undefined' || !this.current) return;
    try {
      ms.metadata = new MediaMetadata({ title: trackLabel(this.current.track), artist: 'CycloSim 3D', album: trackKind(this.current.track) });
      ms.playbackState = 'playing';
      ms.setActionHandler('play', () => this.resume());
      ms.setActionHandler('pause', () => this.pause());
      ms.setActionHandler('nexttrack', () => this.next());
      ms.setActionHandler('previoustrack', () => this.prev());
    } catch {
      /* not supported */
    }
  }

  _emit(type = 'change', detail = null) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
    if (type !== 'change') this.dispatchEvent(new CustomEvent('change'));
  }
}

let instance = null;
export function getMusic() {
  if (!instance) instance = new MusicPlayer();
  return instance;
}
