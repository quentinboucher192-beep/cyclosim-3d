// « Prêt pour la grande sortie ? »: what the last weeks say, against usual landmarks of
// endurance (half of the distance once, the hours of the plan, a heart that stays calm).
// Landmarks, not a verdict: nothing here measures a day of twelve hours.
import { shareFor, sunOf, foodFor } from './pacing.js';

const DAY = 864e5, WEEKS = 8;
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const back = (day, n) => key(new Date(+new Date(day + 'T12:00:00') - n * DAY));
const middle = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];

// Everything ridden, inside and outside, each ride once: { date, min, km, out }
export function outings(rides, sent) {
  const told = new Set(sent.filter((x) => x.ride).map((x) => x.ride));
  return [
    ...sent.map((x) => ({ date: x.date, min: x.min || 0, km: x.km || 0, out: !x.ride, id: x.id })),
    ...rides.filter((m) => !m.sim && !told.has(m.id)).map((m) => ({ date: key(new Date(m.createdAt)), min: m.duration / 60, km: m.distance / 1000, out: false, ride: m.id })),
  ];
}

// The heart of the steady rides: [{ date, drift (%), ef (W per beat), id, name, min }], oldest first
export const heartOf = (rides) => rides.filter((m) => !m.sim && m.drift != null && m.avgHr).map((m) => ({ date: key(new Date(m.createdAt)), drift: m.drift, ef: m.avgPower / m.avgHr, id: m.id, name: m.name, min: m.duration / 60 })).sort((a, b) => (a.date < b.date ? -1 : 1));
export const driftWord = (d) => (d < 5 ? 'Cœur stable' : d < 8 ? 'Dérive modérée' : 'Dérive marquée');

/**
 * o: { km, day (of the ride), today, rides, sent, planned: [{ date, min }] }
 * -> { left, items: [{ id, tone: 'ok'|'mid'|'low'|'none', part 0..1, value, text }], time: { sec, kmh, from }, dark, food }
 */
export function readiness({ km, day, today, rides, sent, planned }) {
  const all = outings(rides, sent).filter((x) => x.date <= today && x.date > back(today, WEEKS * 7)), items = [];
  // the time it should take: his or her own speed outside, less on a day that is much longer
  const road = all.filter((x) => x.out && x.km >= 25 && x.min >= 45), sum = road.reduce((a, x) => [a[0] + x.km, a[1] + x.min], [0, 0]);
  const own = sum[1] ? (sum[0] / sum[1]) * 60 : 0;
  let kmh = own || 26, sec = (km / kmh) * 3600;
  if (own) {
    // (power follows the time that is held; on the road the speed is about its square root)
    const usual = sum[1] / 60 / road.length;
    for (let i = 0; i < 12; i++) (sec = (km / kmh) * 3600), (kmh = own * Math.min(1, Math.sqrt(shareFor(sec / 3600) / shareFor(usual))));
  }
  const best = all.reduce((a, x) => (!a || x.km > a.km ? x : a), null), half = km / 2, far = best ? best.km / half : 0;
  items.push({ id: 'long', part: Math.min(1, far), tone: far >= 1 ? 'ok' : far >= 0.65 ? 'mid' : 'low', best, half });
  // the hours of the last four weeks, against those of the plan on the same days
  const since = back(today, 28), inPlan = planned.filter((p) => p.date > since && p.date < today), from = inPlan.reduce((a, p) => (p.date < a ? p.date : a), today);
  const did = all.filter((x) => x.date > since).reduce((a, x) => a + x.min, 0), same = all.filter((x) => x.date >= from).reduce((a, x) => a + x.min, 0), asked = inPlan.reduce((a, p) => a + p.min, 0);
  const rate = asked >= 180 ? same / asked : null; // (nothing to say after one or two sessions)
  items.push({ id: 'hours', week: did / 4, asked: rate == null ? 0 : asked, same, part: rate == null ? 0 : Math.min(1, rate), tone: rate == null ? 'none' : rate >= 0.85 ? 'ok' : rate >= 0.6 ? 'mid' : 'low' });
  const heart = heartOf(rides).filter((x) => x.date > back(today, 42) && x.min >= 45), last = heart.slice(-3), drift = last.length ? middle(last.map((x) => x.drift)) : null;
  items.push({ id: 'heart', drift, n: last.length, part: drift == null ? 0 : Math.max(0.05, Math.min(1, 1 - (drift - 5) / 10)), tone: drift == null ? 'none' : drift < 5 ? 'ok' : drift < 8 ? 'mid' : 'low' });
  const sun = sunOf(46.5, 2.5, new Date(day + 'T12:00:00')), light = sun ? sun.down - sun.up : 43200, stops = sec > 6 * 3600 ? 3600 : 1200;
  return { left: Math.round((new Date(day + 'T12:00:00') - new Date(today + 'T12:00:00')) / DAY), items, time: { sec, kmh, own, n: road.length }, light, dark: Math.max(0, sec + stops - light), food: foodFor({ share: shareFor(sec / 3600), kj: 0 }, sec + stops) };
}

// The list to tick before leaving. [group, [[id, text]…]]
export const CHECKS = (r) => [
  ['Le vélo', [['pneus', 'Pneus en bon état, pression vérifiée'], ['freins', 'Freins et vitesses essayés'], ['chaine', 'Chaîne propre et huilée'], ['reparer', 'Deux chambres à air, démonte-pneus, pompe, multi-outil, attache rapide']]],
  ['Voir et être visible', [...(r.dark > 600 ? [['avant', 'Éclairage avant chargé pour toute la nuit, et un second'], ['arriere', 'Feu arrière chargé, et un de secours']] : [['feux', 'Feux avant et arrière, même de jour']]), ['gilet', 'Gilet réfléchissant'], ['batterie', 'Batterie externe et câbles']]],
  ['Manger et boire', [['manger', `De quoi manger toutes les 30 min (environ ${r.food.per} g de glucides par heure)`], ['boire', 'Deux gourdes, et les points d’eau repérés'], ['argent', 'Carte bancaire et un peu de monnaie'], ['sale', 'Du salé, pour changer du sucré']]],
  ['S’habiller', [['couches', 'Trois couches, et de quoi en enlever'], ['mains', 'Gants chauds et une paire sèche'], ['pieds', 'Couvre-chaussures'], ['pluie', 'Veste contre la pluie et le vent'], ['cuir', 'Crème pour la selle']]],
  ['Au cas où', [['trace', 'Trace chargée dans le compteur et dans le téléphone'], ['meteo', 'Météo et vent vérifiés la veille'], ['proche', 'Un proche connaît le trajet et l’heure de retour'], ['papiers', 'Pièce d’identité, carte Vitale, numéro d’urgence 112'], ['gare', 'Les gares du parcours, si la journée tourne mal']]],
];
