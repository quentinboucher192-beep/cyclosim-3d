// The hour and the weather of a ride. What the rider chooses:
//   { real: the hour of the clock on the wall, live: the sky of outside (see outside.js), hour, sky, pace }
// pace: how many hours go by in one hour of riding (0: the light does not change).
// What a ride keeps: its changes, [[t (s), hour, sky, pace, 1: gently], ...], so that the replay
// and the film have the same light at the same place.
import { AFTERNOON, SKIES } from '../world/day.js';
import { fallenAt } from '../world/fallen.js';
import { sunOf } from '../stats/pacing.js';

export const PACES = [
  [0, 'L’heure reste la même'],
  [1, 'L’heure avance comme la vraie'],
  [6, '1 h de vélo = 6 h de jour'],
  [24, 'Un jour et une nuit en 1 h'],
];
export const DEFAULT_DAY = { real: false, live: false, hour: AFTERNOON.hour, sky: AFTERNOON.sky, pace: 0 };

const GENTLY = 40; // (s)
const round = (hour) => (((Math.round(hour * 50) / 50) % 24) + 24) % 24; // (each 1.2 minutes)
export function choice(c) {
  const d = { ...DEFAULT_DAY, ...(c || {}) };
  if (!Number.isFinite(d.hour)) d.hour = DEFAULT_DAY.hour;
  if (!SKIES.some((s) => s.id === d.sky)) d.sky = DEFAULT_DAY.sky;
  if (!PACES.some(([p]) => p === d.pace)) d.pace = 0;
  return d;
}
export const wallClock = (now = new Date()) => now.getHours() + now.getMinutes() / 60;
// The hour of the application that has the light of outside now: its sun rises near 6:20
// and sets near 18:30 all the year, the real one follows the season (middle of France).
const UP = 6.33, DOWN = 18.5;
export function hourNow(now = new Date()) {
  const h = wallClock(now), sun = sunOf(46.5, 2.5, now), up = sun.up / 3600, down = sun.down / 3600;
  if (!(up > 0 && down < 24 && down > up)) return h; // (a clock of another part of the world)
  if (h >= up && h <= down) return UP + ((h - up) / (down - up)) * (DOWN - UP);
  const night = (h > down ? h - down : h + 24 - down) / (24 - down + up);
  return (DOWN + night * (24 - DOWN + UP)) % 24;
}
// The other way: the hour on the wall that has the light of this one (today)
export function wallOf(hour, now = new Date()) {
  const sun = sunOf(46.5, 2.5, now), up = sun.up / 3600, down = sun.down / 3600;
  if (!(up > 0 && down < 24 && down > up)) return hour;
  if (hour >= UP && hour <= DOWN) return up + ((hour - UP) / (DOWN - UP)) * (down - up);
  const night = (hour > DOWN ? hour - DOWN : hour + 24 - DOWN) / (24 - DOWN + UP);
  return (down + night * (24 - down + up)) % 24;
}
// The change to keep when this is chosen at t
export function changeAt(t, c, now) {
  const d = choice(c);
  return [Math.round(t), +(d.real ? hourNow(now) : d.hour).toFixed(3), d.sky, d.pace];
}
// The light at t, or null (a ride from before: the afternoon)
export function dayAt(list, t) {
  if (!Array.isArray(list) || !list.length) return null;
  let q = list[0];
  for (const c of list) if (c[0] <= t) q = c;
  const hour = q[1] + (Math.max(0, t - q[0]) / 3600) * q[3];
  // (fallen: how wet it is by then, how much snow lies there: see world/fallen.js)
  const day = { hour: q[3] ? round(hour) : ((hour % 24) + 24) % 24, sky: q[2] }, left = fallenAt(list, t);
  // (the sky of outside comes over the one before, in small steps)
  const was = q[4] ? list[list.indexOf(q) - 1] : null, part = was && was[2] !== q[2] ? Math.floor(((t - q[0]) / GENTLY) * 40) / 40 : 1;
  if (part < 1) Object.assign(day, { was: was[2], part: Math.max(0, part) });
  return left ? { ...day, fallen: left } : day;
}
// Another change in the list (two within a few seconds: only the last one is kept)
export function change(list, t, c, now, gently = false) {
  const q = changeAt(t, c, now);
  if (gently && list.length && t > 4) q.push(1);
  while (list.length && list[list.length - 1][0] > q[0] - 4 && list.length > 1) list.pop();
  if (list.length === 1 && q[0] - list[0][0] < 4) list.pop();
  list.push(q);
  if (list.length > 400) list.splice(1, 1);
  return list;
}
