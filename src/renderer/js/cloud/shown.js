// « Mon clan voit mes sorties »: the rides of this computer that the clan may see,
// with the figures ticked in « Profil » and nothing else. Off until it is asked for,
// for one clan at a time: in another clan it has to be asked for again.
import { state } from '../state.js';
import { loadRideMetas } from '../stats/records.js';
import { call, consent, keep, markOf, remember, resting, saltOf, where } from './group.js';

const MOST = 300, PACK = 40;
export const day = (iso) => {
  const d = new Date(iso), two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const per = (v, digits = 0) => (v > 0 ? Math.round(v * 10 ** digits) / 10 ** digits : null);
// [key, name, ticked at first, how it is read in the summary of a ride]
export const FIGURES = [
  ['km', 'Distance', true, (m) => per(m.distance / 1000, 1)],
  ['sec', 'Durée', true, (m) => per(m.duration)],
  ['up', 'Dénivelé', true, (m) => Math.round(m.ascent || 0)],
  ['kmh', 'Vitesse moyenne', true, (m) => per((m.distance / m.duration) * 3.6, 1)],
  ['watts', 'Watts moyens', false, (m) => per(m.avgPower)],
  ['np', 'Puissance normalisée', false, (m) => per(m.np)],
  ['wkg', 'W/kg moyens', false, (m) => (m.weightKg > 0 ? per(m.avgPower / m.weightKg, 2) : null)],
  ['max', 'Watts maximum', false, (m) => per(m.maxPower)],
  ['zones', 'Temps par zone de puissance', false, (m) => (m.zones && m.zones.some(Boolean) ? m.zones.map(Math.round) : null)],
  ['kj', 'Énergie', false, (m) => per(m.kj)],
  ['hr', 'Fréquence cardiaque moyenne', false, (m) => (m.avgHr >= 20 ? per(m.avgHr) : null)],
  ['prs', 'Records battus', false, (m) => (m.prs && m.prs.length) || null],
  ['name', 'Nom du parcours', false, (m) => (m.routeName ? String(m.routeName).slice(0, 80) : null)],
];

// What is chosen: { on, clan, since: the first day shown or null, keys: [...] }
export function chosen() {
  const v = consent().rides;
  return v && typeof v === 'object' ? { on: !!v.on, clan: v.clan || null, since: v.since || null, keys: FIGURES.map((f) => f[0]).filter((k) => (v.keys || []).includes(k)) } : { on: false, clan: null, since: null, keys: FIGURES.filter((f) => f[2]).map((f) => f[0]) };
}
// One ride, as the clan sees it
export function statsOf(m, keys) {
  const out = {};
  for (const [k, , , read] of FIGURES) {
    const v = keys.includes(k) ? read(m) : null;
    if (v != null && (Array.isArray(v) || typeof v === 'string' || Number.isFinite(v))) out[k] = v;
  }
  return out;
}
// (what comes from Strava belongs to Strava, and the simulator is not a ride)
export const showable = (all, since = null) => all.filter((m) => !m.sim && m.from !== 'strava' && !(m.strava && m.strava.imported) && m.duration >= 120 && m.distance > 0 && (!since || day(m.createdAt) >= since)).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, MOST);

let running = null, again = false;
/** Sends what is new or changed, takes away what is gone. -> { sent, gone } or null */
export function syncShown() {
  if (running) again = true;
  return (running ||= work().finally(() => {
    running = null;
    if (again) {
      again = false;
      void syncShown().catch(() => {});
    }
  }));
}
async function work() {
  const c = chosen(), link = await where();
  if (!c.on || resting() || !link.joined) return null;
  const { clan } = await call('GET', 'me');
  if (!clan || clan.id !== c.clan) return null; // (another clan: nothing leaves)
  const m = await remember(), salt = await saltOf(), had = m.shown && m.shown.clan === clan.id ? m.shown.rides : {}, now = {}, puts = [];
  for (const r of showable(await loadRideMetas(), c.since)) {
    const mark = await markOf(salt, r.id, 'sortie'), ride = { mark, day: day(r.createdAt), stats: statsOf(r, c.keys) }, stamp = JSON.stringify([ride.day, ride.stats]);
    now[mark] = stamp;
    if (had[mark] !== stamp) puts.push([ride, stamp]);
  }
  const gone = Object.keys(had).filter((k) => !(k in now)), kept = { ...had };
  for (let i = 0; i < puts.length || (i === 0 && gone.length); i += PACK) {
    if (resting() || !chosen().on) return null;
    const part = puts.slice(i, i + PACK);
    await call('POST', 'rides', { rides: part.map((p) => p[0]), gone: i ? [] : gone.slice(0, 400) });
    if (!i) for (const k of gone) delete kept[k];
    for (const [r, stamp] of part) kept[r.mark] = stamp;
    m.shown = { clan: clan.id, rides: { ...kept } };
    await keep();
  }
  return { sent: puts.length, gone: gone.length };
}

/** The choice of the rider. What was sent is erased first when it is turned off: when
 *  that fails, nothing has changed. */
export async function choose({ on, keys, since }) {
  const { clan } = await call('GET', 'me'), m = await remember(), before = chosen();
  if (on && !clan) throw new Error('Rejoignez d’abord un clan.');
  if (running) await running.catch(() => {});
  if (!on && (before.on || m.shown)) {
    await call('DELETE', 'rides');
    delete m.shown;
    await keep();
  }
  consent().rides = { on: !!on, clan: on ? clan.id : null, since: since || null, keys };
  await state.save();
  return on ? syncShown() : null;
}
