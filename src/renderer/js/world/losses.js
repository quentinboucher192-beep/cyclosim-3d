// The graphics card that lets go of the 3D. After a long ride it is an accident
// (its driver started again): the same 3D is made once more. In the first
// minutes, or twice in half an hour, something in it is too much: when it is
// known what (firstdraw.js), the 3D comes back without it; otherwise lighter;
// and if that does not hold either, not at all, instead of starting over without
// end. What did not hold is remembered for the next rides, until the next
// version or another choice of quality.
import { app } from '../ctx.js';

const KEY = 'cyclo:pertes';
const YOUNG = 5 * 60e3, SOON = 30 * 60e3, KEPT = 14 * 864e5; // (ms)
const MOST = 3; // (falls: the browser then gives the card up, until the application is opened again)

export const SAME = 1, LIGHT = 2, NONE = 3;
const times = []; // when it let go, since the application was opened
let known; // { version, at, light, out: [names] } (undefined: not read yet)
let guilty = null; // { name, leave }: what was drawn when the card fell
let last = null;

function kept() {
  if (known === undefined) {
    known = null;
    try {
      const k = JSON.parse(localStorage.getItem(KEY));
      if (k && k.version === app.version && Date.now() - k.at < KEPT) known = { ...k, out: Array.isArray(k.out) ? k.out : [] };
    } catch {}
  }
  return known;
}
function keep(what) {
  known = { version: app.version, light: false, out: [], ...kept(), ...what, at: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(known));
  } catch {}
}

// Since when the 3D has to be lighter than what was asked for (0: it has not).
export const lightSince = () => (kept() && known.light ? known.at : 0);
export const qualityNow = (asked) => (lightSince() ? 'low' : asked);
// The materials the card refuses.
export const refused = () => new Set(kept() ? known.out : []);

// How many times it has let go since the application was opened.
export const letGoTimes = () => times.length;
// Its pictures are compressed on the card (packed.js). If it falls then, and nothing
// else is known for it, or if the whole application went away in the first
// minute of it, they are sent as they are from there on.
export const PACKED = 'compression des images';
const TRIAL = 'cyclo:compression';
let packing = false;
// (closed by the rider: nothing went wrong)
addEventListener('pagehide', () => packs(false));
export function packs(on, done = false) {
  packing = on;
  try {
    if (on && !done) localStorage.setItem(TRIAL, app.version);
    else localStorage.removeItem(TRIAL);
  } catch {}
}
export function mayPack() {
  let left = null;
  try {
    left = !packing && localStorage.getItem(TRIAL);
    if (left) localStorage.removeItem(TRIAL);
  } catch {}
  if (left && left === app.version && !refused().has(PACKED)) keep({ out: [...refused(), PACKED] });
  return !refused().has(PACKED);
}

// Told by firstdraw.js. leave: the 3D can be made without it.
export function blame(name, leave) {
  guilty ||= { name, leave };
}
export const lastGuilty = () => last;

// It has let go of a 3D made `age` ms ago. What to do now: SAME, LIGHT or NONE.
export function letGo(age) {
  const now = Date.now(), before = times.filter((t) => now - t < SOON).length;
  last = guilty;
  guilty = null;
  times.push(now);
  if (packing && !(last && last.leave)) last = { name: PACKED, leave: true };
  packs(false);
  if (last && last.leave && !refused().has(last.name)) {
    keep({ out: [...refused(), last.name] });
    return before + 1 < MOST ? SAME : NONE;
  }
  if (lightSince()) return before ? NONE : SAME;
  if (!before && age >= YOUNG) return SAME;
  keep({ light: true });
  return before + 1 < MOST ? LIGHT : NONE;
}

// The one of a film: it takes a simpler landscape by itself (export/make.js).
export function fellInFilm() {
  last = guilty;
  guilty = null;
  times.push(Date.now());
  if (packing && !(last && last.leave)) last = { name: PACKED, leave: true };
  packs(false);
  if (last && last.leave && !refused().has(last.name)) keep({ out: [...refused(), last.name] });
  return last ? last.name : '';
}

// The rider wants to see it again: with a new count.
export function tryAgain() {
  times.length = 0;
}

// Another quality was chosen (what the card refuses stays out).
export function forgetLight() {
  if (lightSince()) keep({ light: false });
}
// Back to what was asked for: whole, in the quality that was chosen.
export function forgetLosses() {
  tryAgain();
  known = guilty = null;
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
