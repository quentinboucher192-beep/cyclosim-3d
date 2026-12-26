// The sounds of the place, while one rides, in the 3D preview and in the replay: the rain, the
// wind of the speed, the water beside the road, the tyres, the freewheel, the chain (made on
// the way: ../../place-sound.js), the birds and the insects (recorded: calls.js).
//
//   const sounds = placeSound({ world, ride });
//   sounds.close(s)      it ends, in s seconds, and everything is given back
//
// world(): the 3D, or null; ride(): { v (m/s), legs (turns per minute, or null), watts, rest: all
// is silent, bike: false, the bike itself makes no sound (preview at a stop) }. It only listens:
// nothing of it reaches the ride nor the trainer. It works eight times a second beside the
// pictures, never in them; when all is off, or at rest, the sound itself sleeps.
import { state } from '../state.js';
import { DAY } from '../world/day.js';
import { settled } from '../world/fallen.js';
import { listening } from '../voice/ear.js';
import { getMusic } from './player.js';
import { Calls, RATE } from './calls.js';
import { Earshot } from './earshot.js';
import { levels } from './levels.js';

export const SOUNDS = [
  { id: 'rain', name: 'Pluie', icon: 'rain' },
  { id: 'wind', name: 'Vent', icon: 'wind', about: 'celui de la vitesse, et les feuilles' },
  { id: 'birds', name: 'Oiseaux', icon: 'bird', about: 'le jour, selon les bois, les prés, les maisons et l’heure' },
  { id: 'night', name: 'Animaux de la nuit', icon: 'moon', about: 'les insectes des prés' },
  { id: 'water', name: 'Torrents et cascades', icon: 'drop', about: 'quand la route passe tout près' },
  { id: 'tyres', name: 'Pneus', icon: 'bike', about: 'route sèche, mouillée ou enneigée' },
  { id: 'free', name: 'Roue libre', icon: 'gear', about: 'quand vous cessez de pédaler' },
  { id: 'chain', name: 'Chaîne', icon: 'repeat', about: 'à peine, pendant l’effort' },
];
const usual = Object.fromEntries(SOUNDS.map((s) => [s.id, 70]));
// { on, volume (0 to 100), mix: { rain: 0 to 100, … }, off: [the families that are silent] }
export function soundSettings() {
  const s = state.settings.sounds || {};
  return { on: s.on !== false, volume: Number.isFinite(s.volume) ? s.volume : 50, mix: { ...usual, ...(s.mix || {}) }, off: Array.isArray(s.off) ? s.off : [] };
}
const curve = (v) => Math.max(0, Math.min(100, v) / 100) ** 1.6;
const share = (S, id) => (S.off.includes(id) ? 0 : curve(S.mix[id]) / curve(70));
export const silent = (S = soundSettings()) => !S.on || S.volume <= 0 || SOUNDS.every((q) => share(S, q.id) <= 0);

const TICK = 125, LOOK = 4; // ms; the place is looked at once in so many
const WHOLE = 1; // (how loud all of it is at the volume 100)
const SPOKEN = 0.2, COACH = 0.42, HEARD = 0.65; // what is left: somebody of the ride speaks, the coach does, the microphone listens

let now = null; // the one of the screen that is open
// The choices have changed (settings, panel, voice): heard at once
export function soundsChanged() {
  if (now) now.changed();
}
export const soundsHere = () => !!now;

class PlaceSound {
  // scene: only to listen to them, without a ride (listen.js)
  constructor({ world, ride, mic = null, scene = null }) {
    Object.assign(this, { world, ride, mic, scene, seen: 0, turn: 0, coast: 0, ear: new Earshot(), told: new Float32Array(17), L: { rain: 0, flakes: 0, wet: 0, snow: 0 }, lone: 0 });
    this.awake = () => this._sleep();
    document.addEventListener('visibilitychange', this.awake);
    this.changed();
  }

  // On, off, or another volume
  changed() {
    if (this.over) return;
    this.S = soundSettings();
    this.part = Object.fromEntries(SOUNDS.map((q) => [q.id, share(this.S, q.id)]));
    if (this.scene) this.scene.choose(this.part, (id) => curve(this.S.mix[id]) / curve(70));
    else if (silent(this.S)) return void this._free(0.5);
    if (!this.timer) this.timer = setInterval(() => this.tick(), TICK);
    if (this.ctx) this._volume(0.15);
  }

  async _open() {
    if (this.opening) return;
    const mine = (this.opening = {});
    const ctx = new AudioContext({ latencyHint: 'playback', sampleRate: RATE });
    this.ctx = ctx;
    try {
      const out = (state.settings.voice || {}).out;
      if (out && ctx.setSinkId) await ctx.setSinkId(out).catch(() => {}); // (a headset that is not there: the usual output)
      await ctx.audioWorklet.addModule('place-sound.js');
      if (this.opening !== mine) return void (ctx.state !== 'closed' && ctx.close().catch(() => {}));
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(ctx.destination);
      this.node = new AudioWorkletNode(ctx, 'place', { numberOfInputs: 0, outputChannelCount: [2] });
      this.node.connect(this.master);
      this.calls = new Calls(ctx, this.master);
      this.level = -1;
      this.rest = false;
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    } catch (e) {
      console.warn('sounds of the place', e);
      if (this.opening === mine) this._free(0), clearInterval(this.timer), (this.timer = 0);
    }
  }

  // How loud all of it is now: the volume, and who speaks. (The rule of the music is its own:
  // only looked at here.)
  _volume(soon = 0.35) {
    const M = getMusic(), k = M.cut ? SPOKEN : M.low ? COACH : 1, hears = listening() || (this.mic && this.mic()) ? HEARD : 1, v = this.rest ? 0 : WHOLE * curve(this.S.volume) * k * hears;
    if (!this.master || (v === this.level && soon >= 0.3)) return;
    // (down quickly under a word, up again slowly)
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, v < this.level ? Math.min(soon, 0.12) : soon);
    this.level = v;
  }

  // At rest (pause, window hidden): it fades, then the sound itself sleeps
  _sleep() {
    const rest = document.hidden || !!(this.facts && this.facts.rest);
    if (!this.master || rest === this.rest) return;
    this.rest = rest;
    clearTimeout(this.nap);
    if (rest) {
      this._volume(0.3);
      this.nap = setTimeout(() => this.rest && this.ctx && this.ctx.suspend().catch(() => {}), 1600);
    } else {
      void this.ctx.resume().catch(() => {});
      this._volume(0.5);
    }
  }

  tick() {
    const R = (this.facts = this.ride()), t0 = performance.now();
    if (!this.ctx) {
      if (!R.rest && !document.hidden) void this._open();
      return;
    }
    if (!this.calls) return; // (it opens)
    this._sleep();
    if (this.rest) return;
    this._volume();
    const w = this.world(), { part, told: q, L } = this, o = this.ear.out;
    // (without the 3D for a while, only the bike is heard)
    this.lone = w || this.scene ? 0 : this.lone + TICK / 1000;
    if (w) {
      const now = w.pipe && w.pipe.weather ? w.pipe.weather.L : settled(DAY.sky);
      for (const k in L) L[k] = now[k];
      if (this.turn++ % LOOK === 0) this.ear.look(w);
    } else if (this.lone > 5) o.wood = o.stream = o.fall = o.town = L.rain = L.flakes = 0;
    if (this.scene) this.scene.set(L, o, this.calls);
    if (!this.calls) return; // (that was the end of it)
    const v = R.bike === false ? 0 : Math.max(0, R.v || 0), far = w && w.cameraMode === 'drone' ? 0.4 : 1; // (seen from up there, the bike is far)
    const legs = R.legs == null ? (R.watts || 0) > 12 : R.legs > 12;
    // (half a second without pedalling: not between two strokes)
    this.coast = legs || v < 1.2 ? 0 : this.coast + TICK / 1000;
    levels(q, { v, far, legs: R.legs, watts: R.watts || 0, turning: legs, coast: this.coast > 0.45, L, o, part });
    this.node.port.postMessage(q);
    this.calls.tick(TICK / 1000, o, L, v, part.birds, part.night, this.scene ? this.scene.hour : DAY.hour);
    this.took = (this.took || 0) + performance.now() - t0; // (for the tests)
    this.ticks = (this.ticks || 0) + 1;
  }

  // Everything back: nothing is left of it, not even its thread
  _free(s) {
    const { ctx, master, node, calls } = this;
    clearInterval(this.timer);
    clearTimeout(this.nap);
    this.timer = 0;
    this.ctx = this.master = this.node = this.calls = this.opening = null;
    if (!ctx) return;
    const end = () => {
      if (calls) calls.close();
      if (node) node.port.postMessage('end'), node.port.close(), node.disconnect();
      if (ctx.state !== 'closed') ctx.close().catch(() => {});
    };
    if (!master || !s || ctx.state !== 'running') return end();
    master.gain.setTargetAtTime(0, ctx.currentTime, s / 4);
    setTimeout(end, s * 1000 + 150);
  }
  close(s = 1.5) {
    if (this.over) return;
    this.over = true;
    if (now === this) now = null;
    if (this.scene) this.scene.end();
    document.removeEventListener('visibilitychange', this.awake);
    this._free(s);
  }
}

export function placeSound(what) {
  if (now) now.close(0.3);
  return (now = window.__cycloSound = new PlaceSound(what)); // (looked at by the automated tests)
}
