// « Générer une boucle »: three loops on the real roads around a place. The wind of the day
// chooses the side (in the face on the way out, in the back on the way home), the network
// comes from the IGN (main/roadnet.js), and the search is done on a thread (loopwork.js).
import { api } from '../api.js';
import { squaresFor, nearKey } from './loopnet.js';
import { shared } from './loopjudge.js';
import { Sky, isDark } from '../stats/wind.js';

export const LEAST = 20, MOST = 250; // km
const BLOWS = 8, AHEAD = 15.5; // km/h under which the wind does not count; days of forecast
const RAD = Math.PI / 180, forecasts = new Map();

// The forecast at the start and on the four sides, rounded to a tenth of a degree
export async function skyAround([lat, lon], km) {
  const far = Math.max(0.1, (km * 0.2) / 111), at = [[0, 0], [far, 0], [-far, 0], [0, far / Math.cos(lat * RAD)], [0, -far / Math.cos(lat * RAD)]].map(([a, b]) => [Math.round((lat + a) * 10) / 10, Math.round((lon + b) * 10) / 10]);
  const key = at.join(';'), had = forecasts.get(key);
  if (had && Date.now() - had.when < 36e5) return had.around;
  const got = await api.weather.along(at), around = { at, ...got };
  forecasts.set(key, { when: Date.now(), around });
  if (forecasts.size > 8) forecasts.delete(forecasts.keys().next().value);
  return around;
}

// The wind over the hours of the ride: { east, north, kmh, from (degrees) }, or null: not known that far
export function windOf(around, at, hours) {
  const sky = new Sky(around.at.map((p, i) => ({ s: i, lat: p[0], lon: p[1] })), around);
  if (at < sky.from - 3600 || at + hours * 3600 > sky.to) return null;
  let east = 0, north = 0, n = 0;
  for (let h = 0; h <= hours; h += 0.5) around.at.forEach((_, i) => {
    const o = sky.at(i, at + h * 3600);
    (east += o.east), (north += o.north), n++;
  });
  (east /= n), (north /= n);
  return { east, north, kmh: Math.hypot(east, north), from: (Math.atan2(-east, -north) / RAD + 360) % 360 };
}

// The better hour to leave between two times, for a loop: little wind against one on the way
// out, and the wind in the back on the way home (it turns and rises during the day). The wind
// that comes back has the side to start towards in `from`. -> { at, wind } or null: not known that far
export function bestWind(around, from, to, hours) {
  const [lat, lon] = around.at[0], all = [];
  for (let at = Math.ceil(from / 3600) * 3600; at <= to; at += 3600) {
    const wind = windOf(around, at, hours), a = wind && windOf(around, at, hours / 2), b = wind && windOf(around, at + hours * 1800, hours / 2);
    if (!b) continue;
    const east = 0.6 * a.east - b.east, north = 0.6 * a.north - b.north, kmh = Math.hypot(east, north);
    all.push({ at, dark: isDark(lat, lon, at) + isDark(lat, lon, at + hours * 3600), mark: kmh - 0.55 * (a.kmh + b.kmh) / 2, wind: { ...wind, kmh: Math.max(wind.kmh, kmh), from: (Math.atan2(east, north) / RAD + 360) % 360 } });
  }
  return all.sort((a, b) => a.dark - b.dark || b.mark - a.mark)[0] || null;
}

// Where the three loops go: against the wind when there is some, else on three sides
export function sidesOf(wind, km, turn = 0, random = Math.random) {
  if (wind && wind.kmh >= BLOWS) {
    const open = km > 120 ? 42 : 50, a = wind.from + [0, 25, -25][turn % 3];
    return { sides: [a, a - open, a + open], hold: Math.min(110, 50 + wind.kmh * 3), more: [a + 180, a + 110, a - 110] };
  }
  const a = random() * 360, open = km > 120 ? 65 : 120;
  return { sides: [a, a - open, a + open], hold: 25, more: km > 120 ? [a + 180, a + 125, a - 125] : [a + 60, a + 180, a - 60] };
}

// The three to show: those that answer the wish first, no two alike
export function best(list, n = 3, alike = [0.45, 0.6]) {
  const out = [], fair = list.filter((q) => q.twice < 0.12);
  // (rather one or two loops than one that comes back by the same road)
  if (fair.length) list = fair;
  for (const most of alike) for (const q of [...list].sort((a, b) => b.judged.near - a.judged.near || (a.judged.near ? a.nth - b.nth : a.judged.miss - b.judged.miss))) if (out.length < n && !out.includes(q) && out.every((o) => shared(q.pts, o.pts) < most)) out.push(q);
  return out;
}

const WRONG = {
  offline: 'Pas de connexion Internet : les routes de l’IGN ne peuvent pas être lues. Vérifiez la connexion, puis réessayez.',
  silent: 'Le service des routes de l’IGN ne répond pas pour le moment. Réessayez dans quelques minutes.',
  busy: 'Le service des routes de l’IGN est très demandé en ce moment. Réessayez dans quelques minutes.',
  refused: 'Le service des routes de l’IGN a refusé la demande. Réessayez plus tard.',
  far: 'Aucune route connue à cet endroit. Les boucles se font en France seulement, à moins de 2,5 km d’une route.',
  few: 'Trop peu de routes autour de ce départ pour en faire une boucle. Essayez une autre distance ou un autre départ.',
};

/** One search after the other from the same window: the network already read is kept. */
export class LoopMaker {
  constructor() {
    Object.assign(this, { worker: null, run: 0, key: '', had: new Set(), shown: [], turn: 0, job: '' });
  }

  _work(what, tell) {
    if (!this.worker) this.worker = new Worker('loopwork.js');
    const w = this.worker, id = this.run;
    return new Promise((ok, no) => {
      w.onmessage = ({ data }) => {
        if (data.id !== id) return;
        if (data.wrong) {
          console.warn('loops', data.wrong);
          no(new Error('La recherche s’est arrêtée. Réessayez.'));
        } else if (data.done) ok(data.done);
        else tell(data);
      };
      w.onerror = (e) => {
        e.preventDefault();
        this._end();
        no(new Error('La recherche n’a pas pu démarrer.'));
      };
      w.postMessage({ id, find: what }, what.squares.map((b) => b.buffer).filter((b, i, l) => l.indexOf(b) === i));
    });
  }

  _end() {
    if (this.worker) this.worker.terminate();
    Object.assign(this, { worker: null, key: '', had: new Set() });
  }

  /**
   * wish: { start: [lat, lon], km, climb, at (s), best: [from, to] (s: the hour is chosen by the wind) or null }, rider: what paceRoute wants, again: others than those shown
   * -> { list, wind, sky: 'ok' | 'late' | 'off', why, calls, closed } or null when it was stopped
   */
  async make(wish, rider, { again = false, step = () => {}, found = () => {} } = {}) {
    this.stop();
    const mine = this.run, over = () => mine !== this.run, month = new Date(wish.at * 1000).getMonth(), winter = month >= 10 || month <= 4;
    const key = `${wish.start} ${winter}`, out = { list: [], wind: null, sky: 'ok', why: '', calls: 0, closed: 0 };
    if (key !== this.key) Object.assign(this, { key, had: new Set() });
    if (!again) Object.assign(this, { shown: [], turn: 0 });
    else this.turn++;
    let around = null;
    if (wish.at * 1000 > Date.now() + AHEAD * 864e5) out.sky = 'late';
    else {
      step(0, 'Prévision du vent…');
      try {
        around = await skyAround(wish.start, wish.km);
        const top = wish.best && bestWind(around, ...wish.best, wish.km / 22);
        if (top) wish.at = top.at;
        out.wind = wish.best ? top && top.wind : windOf(around, wish.at, wish.km / 22);
        if (!out.wind) (out.sky = 'late'), (around = null);
      } catch (e) {
        Object.assign(out, { sky: 'off', why: String(e.message || e) });
      }
      if (over()) return null;
    }
    const go = sidesOf(out.wind, wish.km, this.turn), all = [];
    const look = async (sides, from, to) => {
      const keys = [nearKey(wish.start), ...squaresFor(wish.start, wish.km, sides)].filter((k) => !this.had.has(k)), mid = from + (to - from) * (keys.length ? 0.55 : 0);
      let bytes = [];
      if (keys.length) {
        const id = (this.job = `boucle-${Date.now()}-${mine}`), off = api.roads.onSquares((p) => p.job === id && !over() && step(from + (mid - from) * (p.done / p.all), `Lecture des routes de l’IGN… ${p.done} sur ${p.all}`));
        step(from, `Lecture des routes de l’IGN… 0 sur ${keys.length}`);
        try {
          const got = await api.roads.squares(id, keys);
          if (over()) return null;
          bytes = got.squares;
          out.calls += got.calls;
        } catch (e) {
          if (over()) return null;
          const m = /\b(offline|silent|busy|refused)\b/.exec(e.message);
          throw new Error(m ? WRONG[m[1]] : e.message, { cause: e });
        } finally {
          off();
          this.job = '';
        }
      }
      keys.forEach((k) => this.had.add(k));
      step(mid, 'Recherche de boucles…');
      const done = await this._work({ start: wish.start, wish: { km: wish.km, climb: wish.climb }, sides, hold: go.hold, squares: bytes.map((b) => new Uint8Array(b)), winter, shown: [...this.shown, ...all.map((q) => q.pts)], rider, around, at: wish.at, best: wish.best || null, seed: Math.floor(Math.random() * 2 ** 31), ms: wish.km > 120 ? 4500 : 3500 }, (m) => {
        if (over()) return;
        if (m.step !== undefined) step(mid + (to - mid) * m.step, `Comparaison des boucles… ${all.length} trouvée${all.length > 1 ? 's' : ''}`);
        if (m.found) {
          all.push({ ...m.found, nth: m.found.rank == null ? all.length : -m.found.rank });
          found(best(all));
        }
      });
      if (over()) return null;
      if (done.none === 'far') this._end();
      return done;
    };
    try {
      let done = await look(go.sides, 0.03, 0.8);
      if (!done) return null;
      if (done.none === 'far') throw new Error(WRONG.far);
      // (not three that answer the wish: the other sides are looked at too, before it is said)
      if (best(all, 3, [0.45]).filter((q) => q.judged.near).length < 3) {
        const more = await look(go.more, 0.8, 1);
        if (!more) return null;
        if (done.none && !more.none) done = more;
      }
      if (!all.length) throw new Error(WRONG.few);
      out.closed = done.closed || 0;
      out.list = best(all);
      this.shown.push(...out.list.map((q) => q.pts));
      return out;
    } catch (e) {
      if (over()) return null;
      throw e;
    }
  }

  // What is going on ends; the network stays for the next one
  stop() {
    this.run++;
    if (this.job) api.roads.stopSquares(this.job).catch(() => {});
    this.job = '';
    if (this.worker) this.worker.postMessage({ stop: true });
  }

  close() {
    this.stop();
    this._end();
  }
}
