// How loud each of the sounds that are made is, now: what ../../place-sound.js is told (its
// numbers, in its order), from the speed, the legs, the weather and what is around.
const clamp = (x) => Math.max(0, Math.min(1, x));

// q: the numbers, written over. v (m/s), far: 1 on the bike, less seen from high up; legs (turns per
// minute, null without a sensor), watts, turning, coast: does one pedal, or let it run; L: the
// weather (rain, flakes, wet, snow); o: the place (earshot.js); part: the choices, 1 = as at first
export function levels(q, { v, far, legs, watts, turning, coast, L, o, part }) {
  const hush = 1 - 0.45 * Math.max(L.snow, L.flakes * 0.6); // (under the snow all is muffled)
  // (0 to 1 each)
  const on = (id, x) => (part[id] > 0 ? x : 0);
  const wind = on('wind', hush * clamp((v - 1.5) / 15) ** 1.2 * (0.55 + 0.45 * far)), tyres = on('tyres', far * clamp(v / 14) ** 1.15), rain = on('rain', L.rain), stream = on('water', o.stream), fall = on('water', o.fall);
  // (a descent under the storm beside a waterfall: together they are hardly louder than one)
  const all = wind * wind + 0.4 * tyres * tyres + rain * rain + stream * stream + fall * fall, k = all > 1.2 ? Math.sqrt(1.2 / all) : 1;
  q[0] = v;
  q[1] = 0.21 * k * part.wind * wind;
  q[2] = 0.06 * k * part.wind * hush * o.wood * (1 + 0.5 * L.rain);
  q[3] = 0.17 * k * part.tyres * tyres;
  q[4] = L.wet;
  q[5] = L.snow;
  q[6] = 0.2 * k * part.rain * rain;
  q[7] = o.wood;
  q[8] = 0.23 * k * part.water * stream;
  q[9] = o.streamAt;
  q[10] = 0.16 * k * part.water * fall;
  q[11] = o.fallAt;
  q[12] = o.near;
  q[13] = coast ? 0.55 * part.free * far * (0.75 + 0.25 * clamp(v / 12)) : 0;
  q[14] = turning && v > 0.5 ? 0.028 * part.chain * far * clamp((watts - 40) / 260) : 0;
  q[15] = legs == null ? 82 : Math.min(140, legs);
  q[16] = clamp(watts / 320);
  return q;
}
