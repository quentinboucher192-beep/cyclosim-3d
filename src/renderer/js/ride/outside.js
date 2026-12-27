// « Comme dehors »: the sky of the ride is the one of outside, at the place of the route, now
// or at the hour that was chosen. Only for the eyes: no wind, no watt, no speed comes from it.
// The forecast is that of src/main/weather.js, that sends a place rounded to about a kilometre.
import { hourNow, choice, wallOf } from './daylight.js';

export const EVERY = 900; // (s of riding, between two looks outside)
const KEPT = 14 * 60e3, had = new Map(); // (one answer serves for all the hours of a place)

// What the forecast says -> one of our skies. code: WMO; cloud: %; rain: mm in the hour; temp: °C
export function skyOf({ code, cloud, rain, temp }) {
  const c = code == null ? -1 : code, ice = c === 56 || c === 57 || c === 66 || c === 67;
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95) {
    if (!ice && temp != null && temp <= 0.3) return 'snow';
    if (!(c === 51 && rain != null && rain < 0.1)) return 'rain'; // (a few drops only: it is grey)
  }
  if (c === 45 || c === 48) return 'mist';
  if (c >= 51) return 'grey';
  if (cloud != null) return cloud < 20 ? 'clear' : cloud < 70 ? 'few' : 'grey';
  return c < 0 ? null : c === 0 ? 'clear' : c < 3 ? 'few' : 'grey';
}

// Where one is, s metres after the start (of the route, or of the way that is ridden on it): [lat, lon]
export function spotOf(route, s = 0, path = route) {
  const a = path.sample(s, {});
  return route.latLon(a.x, a.z).map((v) => Math.round(v * 100) / 100);
}

// The sky there. ask(points): api.weather.along; c: what is chosen (its hour, or the real one)
export async function skyThere(ask, spot, c, now = new Date()) {
  const key = spot.join(), old = had.get(key);
  let got = old && now - old.at < KEPT ? old.got : null;
  if (!got) {
    got = await ask([spot]);
    had.set(key, { at: +now, got });
    if (had.size > 12) had.delete(had.keys().next().value);
  }
  const d = choice(c), at = new Date(now);
  if (!d.real) at.setHours(0, Math.round(wallOf(d.hour, now) * 60), 0, 0);
  const H = got.hours, p = got.points[0];
  let k = 0;
  while (k < H.length - 1 && H[k + 1] - at / 1000 <= 1800) k++; // (the nearest hour)
  // (what falls in an hour is written at its end)
  const sky = skyOf({ code: p.code[k], cloud: p.cloud[k], rain: p.rain[Math.min(k + 1, H.length - 1)], temp: p.temp[k] });
  if (!sky) throw new Error('pas de prévision pour cette heure.');
  return sky;
}

export const sorry = (e) => `Météo de dehors indisponible : ${String((e && e.message) || e).replace(/^.*Error: /, '')} Le ciel choisi reste.`;

// The choice with the sky of outside in it, when it follows it: before the 3D is made.
// Never longer than `most` ms: the ride does not wait for the network.
export async function lookOutside(ask, spot, c, fail, most = 5000) {
  const d = choice(c);
  if (!d.live) return d;
  let late;
  try {
    const sky = await Promise.race([skyThere(ask, spot, d), new Promise((r, no) => (late = setTimeout(() => no(new Error('pas de réponse du service.')), most)))]);
    return { ...d, sky };
  } catch (e) {
    fail(sorry(e));
    return d;
  } finally {
    clearTimeout(late);
  }
}

// While riding: o: { ask, spot(), chosen(), change(choice), fail(text), seen: it was asked just before }
// tick(t): each second of the ride, or more often. soon(): the hour has just been changed.
export function outside(o) {
  let next = o.seen ? EVERY : 0, busy = false, told = false, asked = 0;
  return {
    soon: () => ((next = 0), asked++),
    async tick(t) {
      if (busy || t < next || !o.chosen().live) return;
      busy = true;
      next = t + EVERY;
      const c = o.chosen(), mine = asked;
      try {
        const sky = await skyThere(o.ask, o.spot(), c), now = o.chosen();
        told = false;
        // (chosen by hand meanwhile, or another hour: that one counts)
        if (mine === asked && now.live && now.sky !== sky) o.change({ ...now, sky });
      } catch (e) {
        if (!told && o.chosen().live) o.fail(sorry(e));
        told = true; // (once, not each quarter of an hour)
      }
      busy = false;
    },
  };
}
