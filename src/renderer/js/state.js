// Application settings (persisted through the API) with defaults.
import { bikeLook } from './stats/parts.js';
import { api } from './api.js';

export const OVERLAY_FIELDS = [
  { id: 'power', label: 'Puissance (W)' },
  { id: 'wkg', label: 'Watts / kg' },
  { id: 'hr', label: 'Fréquence cardiaque' },
  { id: 'cadence', label: 'Cadence' },
  { id: 'speed', label: 'Vitesse' },
  { id: 'distance', label: 'Distance' },
  { id: 'time', label: 'Temps' },
  { id: 'grade', label: 'Pente' },
  { id: 'altitude', label: 'Altitude' },
  { id: 'ascent', label: 'Dénivelé +' },
  { id: 'target', label: 'Objectif de séance' },
];

// Generated ambiences shipped with the app (original music made on the fly by audio/gen.js).
export const GEN_TRACKS = [
  ['chill', 'Récup Chill'],
  ['lofi', 'Lo-fi Échauffement'],
  ['synth', 'Synthwave Rouleur'],
  ['electro', 'Tempo Électro'],
  ['epic', 'Montée Épique'],
  ['dnb', 'Sprint Drum & Bass'],
];
export function defaultPlaylist() {
  return GEN_TRACKS.map(([style, name]) => ({ id: 'gen:' + style, kind: 'gen', style, name, on: true }));
}

export const DEFAULT_SETTINGS = {
  profile: { name: 'Cycliste', weightKg: 75, bikeKg: 8.5, ftp: 230, maxHr: 185, jersey: '#ff6a2b', helmet: '#f2f2f2', bike: '#1e2a3a', skin: '#e0b18f', weightLog: [] },
  // difficulty: share of the slope of a climb sent to the trainer; descentFactor:
  // of that, what is left in a descent (as the well-known applications do)
  sim: { difficulty: 50, descentFactor: 50, feel: 1, position: 'hoods', crr: 0.004 },
  graphics: { quality: 'medium', camera: 'chase', softwareGL: false, fps: true, twoSpeed: true, packed: true, animals: true, day: { real: false, hour: 15, sky: 'few', pace: 0 }, fx: {} }, // (fx: the effects of the picture, none; see world/effects.js)
  terrain: { imagery: 'auto', imageryUrl: '', offerOnImport: true },
  devices: { trainer: '', power: '', hr: '', cadence: '' },
  overlay: {
    fields: { power: true, wkg: true, hr: true, cadence: true, speed: true, distance: true, time: true, grade: true, altitude: false, ascent: true, target: true },
    layout: 'bottom',
    profile: true,
    minimap: true,
    title: true,
    compare: true, // (passages over a segment ridden together: their gaps, and the labels of the ghosts)
    ghosts: 55, // % how solid the ghosts are
    scale: 100,
  },
  // look: best (as fine as can be, whatever the quality of the game) or quick
  video: { resolution: '1080', fps: 30, speed: 10, look: 'best' },
  strava: { autoUpload: false },
  photos: true, // pictures taken during the rides
  updates: { auto: true },
  perf: { watch: true }, // the recorder of the slowdowns
  customWorkout: { goal: 'sweetspot', minutes: 60, level: 2 },
  sounds: { on: true, volume: 50, mix: {}, off: [] }, // (of the place: audio/place.js)
  music: { enabled: true, volume: 55, shuffle: true, adaptive: true, tempo: 'free', hold: 90, pauseWithRide: true, playlist: defaultPlaylist() },
  firstRun: true,
};

function merge(def, val) {
  if (Array.isArray(def)) return val === undefined ? structuredClone(def) : val;
  if (typeof def !== 'object' || def === null) return val === undefined ? def : val;
  const out = {};
  for (const k of Object.keys(def)) out[k] = merge(def[k], val ? val[k] : undefined);
  if (val) for (const k of Object.keys(val)) if (!(k in out)) out[k] = val[k];
  return out;
}

export const state = {
  settings: merge(DEFAULT_SETTINGS, {}),
  async load() {
    const saved = (await api.settings.get()) || {};
    this.settings = merge(DEFAULT_SETTINGS, saved);
    // 1.5: the slope sent is half of the real one, a quarter in the descents;
    // a value chosen by the rider is kept
    if (saved.sim && !saved.sim.feel) {
      const sim = this.settings.sim, d = sim.difficulty;
      sim.difficulty = d === 100 ? 50 : Math.max(0, Math.min(100, d));
      if (sim.descentFactor === 100) sim.descentFactor = 50;
      sim.feel = 1;
      await this.save();
    }
    return this.settings;
  },
  async save() {
    await api.settings.set(this.settings);
  },
};

// Appearance of the 3D rider (colours from the profile, posture from the simulation settings).
export function riderLook(S = state.settings) {
  const P = S.profile;
  return { jersey: P.jersey, helmet: P.helmet, skin: P.skin, position: S.sim.position, ...bikeLook(S) };
}
