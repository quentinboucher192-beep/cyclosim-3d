// To listen to the sounds of the place without riding (the settings): one of them, or all those
// that are chosen together. They are the very sounds of the ride, at the volumes chosen; only
// what is around the rider is made up, for a few seconds.
import { placeSound, soundSettings, SOUNDS } from './place.js';

// s: how long; hour; at(t, L, o) -> how fast one rides (m/s) after t seconds, the
// weather (L) and the place (o: earshot.js) being written over
const SCENES = {
  rain: { s: 10, at: (t, L, o) => ((L.rain = L.wet = 1), (o.wood = 0.35), 0) },
  wind: { s: 12, at: (t, L, o) => ((o.wood = 0.7), 5 + 11 * Math.sin((Math.PI * Math.min(t, 11)) / 11)) },
  birds: { s: 18, hour: 7, at: (t, L, o) => ((o.wood = 0.7), (o.town = 0.6), 0) },
  night: { s: 12, hour: 22.5, at: () => 0 },
  water: { s: 14, at: (t, L, o) => ((o.near = 1), t < 7 ? ((o.stream = 0.9), (o.streamAt = -0.4)) : ((o.stream = 0.2), (o.fall = 1), (o.fallAt = 0.4)), 0) },
  // a wood in the morning, a torrent, a downhill, then the rain
  all: { s: 24, hour: 7, at: (t, L, o) => ((o.wood = 0.6), (o.town = 0.3), (o.near = 1), (o.stream = t > 5 && t < 13 ? 0.7 : 0), (o.streamAt = -0.4), (L.rain = L.wet = t > 17 ? 0.9 : 0), t > 10 && t < 17 ? 13 : 8) },
};
let heard = null; // [which one, the sound]

// Can it be heard with the volumes chosen? -> '' or why not
export function mute(id) {
  const S = soundSettings();
  if (S.volume <= 0) return 'Le volume général est à 0.';
  return id === 'all' && SOUNDS.every((q) => S.off.includes(q.id)) ? 'Tous les sons sont décochés.' : '';
}
export function stopListening() {
  if (heard) heard[1].close(0.4);
}
// id: one of SOUNDS (heard even if it is not ticked) or 'all'; there(): is the button still
// shown; end(): it is over, by itself or not
export function listen(id, there, end) {
  stopListening();
  const q = SCENES[id];
  let t0 = 0, v = 0;
  const scene = {
    hour: q.hour || 13,
    choose(part, much) {
      for (const k in part) if (id !== 'all') part[k] = k === id ? much(k) : 0;
    },
    set(L, o, calls) {
      const now = performance.now() / 1000, t = now - (t0 = t0 || now);
      if (t > q.s || !there()) return void sound.close(1);
      Object.assign(L, { rain: 0, flakes: 0, wet: 0, snow: 0 });
      Object.assign(o, { wood: 0, firs: 0, town: 0, stream: 0, fall: 0, near: 0, rx: 0, rz: 1 }); // (it looks where it goes)
      v = q.at(t, L, o);
      if (q.hour === 7 && calls.sung.length < 2) calls.next = Math.min(calls.next, 0.4); // (one does not wait for the first bird)
    },
    end() {
      if (heard && heard[1] === sound) heard = null;
      end();
    },
  };
  const sound = placeSound({ world: () => null, ride: () => ({ v }), scene });
  heard = [id, sound];
}
