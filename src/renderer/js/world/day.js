// The hour and the weather, chosen by the rider: where the sun is, or the moon, what
// light and what colours they give. Everything that is drawn reads it in one block of
// numbers (DAY_GLSL, see light.js): it changes during a ride, at once, without loading
// anything. What is asked for by default, a fine afternoon, 15:00, is the light the whole
// landscape was made in.
import * as THREE from 'three';
import { BALANCE, HORIZON, REF_DIR, REF_SKY, SKY_MID, SKY_TOP, SUN_COLOR, SUN_DIR, SUN_E, refLight, skyHarmonics, skyOver, sunMoved } from './light.js';

const RAD = Math.PI / 180;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, k) => a + (b - a) * k;

export const HOURS = [
  { id: 'dawn', hour: 6.55, name: 'Aube' },
  { id: 'morning', hour: 9, name: 'Matin' },
  { id: 'noon', hour: 12, name: 'Midi' },
  { id: 'day', hour: 15, name: 'Après-midi' },
  { id: 'gold', hour: 17.6, name: 'Soir doré' },
  { id: 'dusk', hour: 18.75, name: 'Crépuscule' },
  { id: 'night', hour: 23, name: 'Nuit' },
];
export const SKIES = [
  { id: 'clear', name: 'Grand soleil' },
  { id: 'few', name: 'Quelques nuages' },
  { id: 'grey', name: 'Couvert' },
  { id: 'mist', name: 'Brume' },
  { id: 'rain', name: 'Pluie' },
  { id: 'snow', name: 'Neige' },
];
export const AFTERNOON = { hour: 15, sky: 'few' };

// The way of the sun over the day: the one that goes through the afternoon of light.js at
// 15:00, at 45 degrees of latitude. (It rises near 6:20 and sets near 18:30.)
const S45 = Math.SQRT1_2;
const DEC = Math.asin(S45 * REF_DIR.y - S45 * REF_DIR.z); // (its height over the equator)
const AT15 = Math.atan2(-REF_DIR.x, S45 * REF_DIR.y + S45 * REF_DIR.z);
function path(angle, dec, out) {
  const c = Math.cos(dec), s = Math.sin(dec);
  return out.set(-c * Math.sin(angle), S45 * s + S45 * c * Math.cos(angle), S45 * c * Math.cos(angle) - S45 * s);
}
const sunNow = (hour, out) => path(AT15 + (hour - 15) * 15 * RAD, DEC, out);
const moonNow = (hour, out) => path(AT15 + (hour - 15) * 15 * RAD - Math.PI, 9 * RAD, out); // (a full moon)

// How much of the light of the sun comes through the air, against the afternoon: it is
// yellow, then red when it is low.
const air = (deg) => 1 / (Math.sin(Math.max(deg, 0) * RAD) + 0.50572 * (Math.max(deg, 0) + 6.07995) ** -1.6364);
const AIR0 = air(Math.asin(REF_DIR.y) / RAD), DEPTH = [0.085, 0.15, 0.27];
const through = (deg) => DEPTH.map((k) => Math.exp(-k * (air(deg) - AIR0)));

// The colours of the sky, by the height of the sun: at the horizon, half way up,
// overhead, and around the sun.
const R = (c) => [c.r, c.g, c.b];
const TABLE = [
  [-18, [0.015, 0.022, 0.039], [0.0085, 0.0137, 0.029], [0.0035, 0.0062, 0.0165], [0, 0, 0]],
  [-9, [0.034, 0.038, 0.062], [0.012, 0.018, 0.043], [0.0045, 0.008, 0.024], [0.03, 0.014, 0.006]],
  [-4, [0.145, 0.108, 0.115], [0.038, 0.05, 0.098], [0.012, 0.023, 0.062], [0.3, 0.12, 0.04]],
  [-0.5, [0.32, 0.225, 0.195], [0.092, 0.122, 0.2], [0.024, 0.05, 0.13], [0.72, 0.27, 0.075]],
  [4, [0.40, 0.335, 0.29], [0.13, 0.195, 0.31], [0.032, 0.078, 0.2], [0.85, 0.42, 0.14]],
  [11, [0.50, 0.51, 0.51], [0.15, 0.255, 0.45], [0.038, 0.105, 0.29], [0.95, 0.63, 0.32]],
  [22, [0.52, 0.62, 0.72], [0.155, 0.305, 0.6], [0.044, 0.13, 0.38], [1, 0.79, 0.5]],
  [35, R(HORIZON), R(SKY_MID), R(SKY_TOP), [1, 0.84, 0.6]],
  [90, R(HORIZON), R(SKY_MID), R(SKY_TOP), [1, 0.84, 0.6]],
];
function colours(deg) {
  let i = 0;
  while (i < TABLE.length - 2 && TABLE[i + 1][0] < deg) i++;
  const a = TABLE[i], b = TABLE[i + 1], k = clamp01((deg - a[0]) / (b[0] - a[0]));
  return [1, 2, 3, 4].map((q) => a[q].map((v, e) => mix(v, b[q][e], k)));
}
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// What it is now, for this side of the program. (The colours are always the same objects.)
export const DAY = {
  hour: 15, sky: 'few', id: '', version: 0,
  E: SUN_E, color: SUN_COLOR.clone(), // the light that gives the shadows
  low: HORIZON.clone(), mid: SKY_MID.clone(), top: SKY_TOP.clone(),
  cover: 0.45, stop: 0.6, // the clouds: how many, how much of the sun they stop
  off: 0, // how far the sun is from the afternoon (0 to 1)
  haze: 1, // the air: so many times thicker
  lamps: 0, // it is dark: the lamps are on (0 to 1)
  see: 1, // what the eye makes of it: so many times brighter
  all: 1, // how much light there is, against the afternoon
  air: 1, // the sky alone
  left: null, // for shadeLeft
};

export const DATA = new Float32Array(23 * 4), PLACE = { sun: 0, sunC: 1, see: 2, low: 3, mid: 4, top: 5, glow: 6, dark: 7, lit: 8, sunK: 9, skyK: 10, allK: 11, lampP: 12, lampD: 13, sh: 14 };
const put = (k, a, w) => DATA.set([a[0], a[1], a[2], w], PLACE[k] * 4);

// ---- the block, one for each screen (its place, 0, is the one every program starts with)
const SCREENS = new Map();
export function lightScreen(renderer) {
  const gl = renderer.getContext();
  if (!gl || !gl.createBuffer || !gl.UNIFORM_BUFFER || SCREENS.has(gl)) return;
  const b = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, b);
  gl.bufferData(gl.UNIFORM_BUFFER, DATA, gl.DYNAMIC_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, b);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  SCREENS.set(gl, b);
}
export function leaveScreen(renderer) {
  const gl = renderer.getContext(), b = SCREENS.get(gl);
  if (b) gl.deleteBuffer(b);
  SCREENS.delete(gl);
}
function send(from = 0, to = DATA.length) {
  for (const [gl, b] of SCREENS) {
    if (gl.isContextLost()) {
      SCREENS.delete(gl);
      continue;
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, b);
    gl.bufferSubData(gl.UNIFORM_BUFFER, from * 4, DATA, from, to - from);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  }
}

// ---- the lamp of the bike (at: where it is, to: where it shines)
let shone = 0;
export function shine(at, to, strong) {
  if (!strong && !shone) return;
  shone = strong;
  put('lampP', [at.x, at.y, at.z], strong);
  put('lampD', [to.x, to.y, to.z], 0);
  send(PLACE.lampP * 4, PLACE.sh * 4);
}

const clean = (d) => ({ hour: Number.isFinite(+(d && d.hour)) ? ((+d.hour % 24) + 24) % 24 : 15, sky: SKIES.some((s) => s.id === (d && d.sky)) ? d.sky : 'few' });
const KEYS = ['E', 'cover', 'stop', 'off', 'haze', 'lamps', 'see', 'all', 'air'];

// Changes the hour and the weather. true: something has changed.
export function setDay(want) {
  const part = want && want.was && want.was !== want.sky ? want.part : 1, id = idOf(want) + (part < 1 ? ` ${want.was} ${part}` : '');
  if (id === DAY.id) return false;
  if (part >= 1) return setSky(want);
  // from one sky to another: both are made, then mixed
  setSky({ hour: want.hour, sky: want.was });
  const D = DATA.slice(), K = KEYS.map((k) => DAY[k]), C = ['color', 'low', 'mid', 'top'].map((k) => DAY[k].clone()), above = DAY.left.above.clone();
  setSky(want);
  for (let i = 0; i < D.length; i++) DATA[i] = mix(D[i], DATA[i], part);
  KEYS.forEach((k, i) => (DAY[k] = mix(K[i], DAY[k], part)));
  ['color', 'low', 'mid', 'top'].forEach((k, i) => DAY[k].copy(C[i].lerp(DAY[k], part)));
  DAY.left.above.copy(above.lerp(DAY.left.above, part));
  DAY.id = id;
  DAY.version++;
  sunMoved();
  send();
  return true;
}
const idOf = (want) => {
  const { hour, sky } = clean(want);
  return `${hour.toFixed(3)} ${sky}`;
};
function setSky(want) {
  const { hour, sky } = clean(want), id = `${hour.toFixed(3)} ${sky}`;
  const sun = sunNow(hour, new THREE.Vector3()), moon = moonNow(hour, new THREE.Vector3());
  const deg = Math.asin(sun.y) / RAD, moonDeg = Math.asin(moon.y) / RAD;
  const same = Math.abs(hour - 15) < 1e-3; // (the very numbers of light.js)
  if (same) sun.copy(REF_DIR);

  // ---- what gives the light: the sun; under the horizon, the moon
  const byMoon = deg < -4;
  const T = same ? [1, 1, 1] : through(deg), rise = smooth(-1.2, 3.5, deg);
  let E = byMoon ? 0.15 * smooth(-4, -9, deg) * smooth(0, 14, moonDeg) : 1;
  let light = byMoon ? [0.62 * E, 0.78 * E, 1.0 * E] : R(SUN_COLOR).map((v, e) => v * T[e] * rise * SUN_E);
  let [low, mid, top, glow] = same ? [R(HORIZON), R(SKY_MID), R(SKY_TOP), [1, 0.84, 0.6]] : colours(deg);
  const up = smooth(-6, 8, deg); // (is it day)

  // ---- the clouds: what lights them is still in the sun when we are not
  let cover = 0.45, stop = 0.6, veil = 0.3, disc = 1, haze = 1;
  const Th = same ? [1, 1, 1] : through(deg + 2.5), riseH = smooth(-3.5, 1.5, deg), dim = lum(low) / lum(R(HORIZON));
  let dark = same ? [0.3, 0.35, 0.43] : [0.3, 0.35, 0.43].map((v, e) => v * mix(dim, low[e] / R(HORIZON)[e], 0.6)), lit = [1.3, 1.22, 1.08].map((v, e) => v * (same ? 1 : 0.82 * Th[e] ** 0.7 * riseH + 0.18 * dim) + (byMoon ? [0.035, 0.044, 0.058][e] * E * 6 : 0));

  if (sky === 'clear') {
    cover = 0.2;
    veil = 0.12;
    light = light.map((v) => v * 1.05);
  } else if (sky === 'grey') {
    // (all of the sky is a cloud, brighter overhead: no shadows)
    const k = dim, c = (v, e) => v * k * mix(1, low[e] / lum(low) , 0.25);
    cover = 1.02;
    stop = 0;
    veil = 0.5;
    light = light.map((v, e) => mix(lum(light), v, 0.4) * 0.1);
    low = [0.55, 0.58, 0.61].map(c);
    mid = [0.6, 0.63, 0.67].map(c);
    top = [0.66, 0.69, 0.73].map(c);
    glow = glow.map((v) => v * 0.12);
    dark = [0.36, 0.385, 0.42].map(c);
    lit = [0.74, 0.77, 0.81].map(c);
    disc = 0;
    haze = 2.2;
  } else if (sky === 'mist') {
    const k = dim, c = (v, e) => v * k * mix(1, low[e] / lum(low), 0.5);
    cover = 0.3;
    veil = 0.4;
    light = light.map((v) => v * 0.3);
    low = [0.62, 0.65, 0.685].map(c);
    mid = mid.map((v, e) => mix(v, [0.52, 0.58, 0.66].map(c)[e], 0.7));
    top = top.map((v, e) => mix(v, [0.36, 0.44, 0.56].map(c)[e], 0.4));
    glow = glow.map((v) => v * 1.15);
    disc = 0.25;
    haze = 85;
  } else if (sky === 'rain' || sky === 'snow') {
    // (as when it is overcast: darker and lower under the rain; paler under the snow, that
    // lies on the ground too, and sends the light back)
    const white = sky === 'snow', k = dim * (white ? 1 : 0.66), c = (v, e) => v * k * mix(1, low[e] / lum(low), white ? 0.3 : 0.22);
    cover = 1.04;
    stop = 0;
    veil = 0.5;
    light = light.map((v, e) => mix(lum(light), v, 0.35) * (white ? 0.08 : 0.05));
    low = (white ? [0.6, 0.617, 0.64] : [0.535, 0.556, 0.582]).map(c);
    mid = (white ? [0.6, 0.62, 0.65] : [0.54, 0.564, 0.595]).map(c);
    top = (white ? [0.62, 0.64, 0.672] : [0.56, 0.586, 0.62]).map(c);
    glow = glow.map((v) => v * 0.08);
    dark = (white ? [0.56, 0.576, 0.6] : [0.43, 0.45, 0.48]).map(c);
    lit = (white ? [0.66, 0.68, 0.71] : [0.63, 0.655, 0.69]).map(c);
    disc = 0;
    haze = white ? 8 : 4.6;
  }
  const dull = sky === 'grey' || sky === 'rain' || sky === 'snow';

  // ---- the direction for the shadows: never quite flat on the ground
  const from = byMoon ? moon : sun, dir = from.clone(), least = Math.sin((byMoon ? 14 : 7) * RAD);
  if (dir.y < least) {
    const h = Math.hypot(dir.x, dir.z) || 1, k = Math.sqrt(1 - least * least) / h;
    dir.set(dir.x * k, least, dir.z * k);
  }
  const E1 = Math.max(...light, 1e-5);
  DAY.E = E1;
  DAY.color.setRGB(light[0] / E1, light[1] / E1, light[2] / E1);
  if (same && sky === 'few') DAY.color.copy(SUN_COLOR), (DAY.E = SUN_E);
  DAY.off = smooth(0.08, 0.7, dir.angleTo(REF_DIR));
  Object.assign(DAY, { hour, sky, id, cover, stop, haze, lamps: smooth(3, -4, deg) });
  if (dull || sky === 'mist') DAY.lamps = Math.max(DAY.lamps, 0.75 * smooth(12, 2, deg));
  if (sky === 'rain' || sky === 'snow') DAY.lamps = Math.max(DAY.lamps, 0.3); // (one is seen from further away)
  DAY.low.setRGB(...low);
  DAY.mid.setRGB(...mid);
  DAY.top.setRGB(...top);

  // ---- the light of the whole sky
  const S = { dir: from, low: DAY.low, mid: DAY.mid, top: DAY.top, land: new THREE.Color(), cloud: new THREE.Color(), glow: new THREE.Color(...glow), veil };
  const flat0 = refLight(), part = REF_SKY.land;
  S.cloud.setRGB(...(same && sky === 'few' ? R(REF_SKY.cloud) : dark.map((v, e) => mix(v, lit[e], 0.46))));
  // (the land sends back what it gets: a first guess of it, from the sky and the sun)
  const got = light.map((v, e) => (v * dir.y + 0.8 * dim) / (SUN_E * R(SUN_COLOR)[e] * REF_DIR.y + 0.8));
  S.land.setRGB(part.r * got[0], part.g * got[1], part.b * got[2]);
  if (sky === 'snow') S.land.lerp(new THREE.Color(...low), 0.45);
  const plain = same && sky === 'few', sh = plain ? skyHarmonics() : skyHarmonics(S, 700), above = skyOver(sh);
  DAY.left = { above, y: dir.y, color: DAY.color };
  const a0 = [flat0.above.x, flat0.above.y, flat0.above.z], a1 = [above.x, above.y, above.z], c0 = R(SUN_COLOR);
  const skyK = plain ? [1, 1, 1] : a1.map((v, e) => v / a0[e]), sunK = plain ? [1, 1, 1] : light.map((v, e) => v / (SUN_E * c0[e]));
  const allK = plain ? [1, 1, 1] : light.map((v, e) => (v * dir.y + a1[e]) / (SUN_E * c0[e] * REF_DIR.y + a0[e]));
  DAY.all = lum(allK);
  DAY.air = lum(skyK);
  // (the eye gets used to the dark, not wholly: a night stays a night)
  DAY.see = plain ? 1 : mix(1, 1.45, smooth(0.25, 0.004, DAY.all));

  put('sun', [dir.x, dir.y, dir.z], DAY.off);
  put('sunC', light, DAY.lamps);
  put('see', [from.x, from.y, from.z], byMoon ? 1 : 0);
  put('low', low, byMoon ? smooth(-4, -7, deg) * (disc < 1 ? disc * 0.6 : 1) : disc * (plain ? 1 : mix(0.12, 1, smooth(0, 14, deg))));
  put('mid', mid, 0.32 * smooth(-5, -12, deg) * (dull ? 0 : sky === 'mist' ? 0.35 : 1));
  put('top', top, cover);
  put('glow', byMoon ? [0.045, 0.055, 0.07].map((v) => v * smooth(-4, -9, deg)).map((v, e) => v + glow[e]) : glow, dull || sky === 'mist' ? 0.35 : 1);
  put('dark', dark, stop);
  put('lit', lit, up);
  put('sunK', sunK, dir.y / REF_DIR.y);
  put('skyK', skyK, sky === 'rain' ? up : 0); // (w: it rains, by day; for the crowns, see trees3d.js)
  put('allK', allK, 0);
  sh.forEach((v, i) => DATA.set([v.x, v.y, v.z, 0], (PLACE.sh + i) * 4));
  SUN_DIR.copy(dir);
  DAY.version++;
  sunMoved();
  send();
  return true;
}
setDay(AFTERNOON);

// « 17 h 36 »
export const clock = (hour) => {
  const m = Math.round((((hour % 24) + 24) % 24) * 60) % 1440;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
// (no bright sun in the night)
const BY_NIGHT = { clear: 'Ciel étoilé', few: 'Quelques nuages' };
export const isNight = (hour) => hour < 6 || hour >= 19;
export const skyName = (id, hour) => (isNight(hour) && BY_NIGHT[id]) || SKIES.find((s) => s.id === id).name;
export const dayName = (d) => {
  const { hour, sky } = clean(d), h = HOURS.find((q) => Math.abs(q.hour - hour) < 0.02);
  return `${h ? h.name : clock(hour)}, ${skyName(sky, hour).toLowerCase()}`;
};
