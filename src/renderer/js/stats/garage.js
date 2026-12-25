// The parts of the bike and how much they have been used, from the kilometres of the rides.
// Usual lifetimes, which each rider corrects: they depend on the weather and on the care.
const DAY = 864e5;
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// id, name, where it wears ('all' | 'out' outside only | 'in' home trainer only), km or days, what to look at
export const PARTS = [
  ['chain', 'Chaîne', 'all', 4000, 0, 'Mesurez-la avec un calibre : à 0,5 % d’allongement, changez-la avant qu’elle n’use la cassette.'],
  ['cassette', 'Cassette', 'all', 12000, 0, 'Une chaîne neuve qui saute sur un pignon : la cassette est usée.'],
  ['rear', 'Pneu arrière', 'all', 4000, 0, 'Bande de roulement plate, coupures ou témoins disparus : changez-le.'],
  ['front', 'Pneu avant', 'out', 7000, 0, 'C’est lui qui tient la route : ne le laissez jamais finir usé.'],
  ['pads', 'Plaquettes ou patins de frein', 'out', 3000, 0, 'Vérifiez l’épaisseur : sous la pluie et en montagne, ils fondent bien plus vite.'],
  ['tape', 'Guidoline', 'all', 10000, 0, 'La sueur du home trainer attaque aussi le cintre : regardez dessous.'],
  ['clean', 'Nettoyage et graissage', 'all', 300, 0, 'Chaîne essuyée, une goutte d’huile par maillon, l’excès essuyé.'],
  ['service', 'Révision complète', 'all', 0, 365, 'Roulements, câbles, serrages, voile des roues.'],
];
export const starter = (now) => PARTS.map(([id, name, on, km, days]) => ({ id, name, on, km, days, since: now.toISOString(), base: 0 }));
export const tipOf = (id) => (PARTS.find((p) => p[0] === id) || [])[5] || '';

/** Every ride once: [{ at (ms), day, km, out }]. rides: metas, sent: rides sent to the plan */
export function wheels(rides, sent) {
  const list = rides.filter((m) => !m.sim && m.distance > 0).map((m) => ({ at: +new Date(m.createdAt), day: key(new Date(m.createdAt)), km: m.distance / 1000, out: m.from === 'strava', id: m.id }));
  const known = new Set(list.map((x) => x.id));
  for (const x of sent) {
    // (one that came both from Strava and from a file counts once)
    if (!x.km || known.has(x.ride) || list.some((q) => q.out && q.day === x.date && Math.abs(q.km - x.km) < 0.05 * x.km + 1)) continue;
    list.push({ at: +new Date(x.date + 'T23:59:00'), day: x.date, km: x.km, out: true, id: x.id, whole: true });
  }
  return list;
}

// part -> { km, days, share (1 = its usual lifetime), tone, left }
export function usedOf(part, list, now) {
  const from = +new Date(part.since), first = key(new Date(from));
  const km = (part.base || 0) + list.reduce((a, x) => a + ((x.whole ? x.day > first : x.at >= from) && (part.on === 'all' || (part.on === 'out') === x.out) ? x.km : 0), 0);
  const days = Math.max(0, Math.floor((now - from) / DAY)), share = part.days ? days / part.days : km / part.km;
  return { km, days, share, tone: share >= 1 ? 'low' : share >= 0.85 ? 'mid' : 'ok', left: part.days ? part.days - days : part.km - km };
}

// The parts that this ride takes past their usual lifetime
export function wornBy(parts, rides, sent, id, now) {
  const all = wheels(rides, sent), before = all.filter((x) => x.id !== id);
  return parts.filter((p) => !p.days && usedOf(p, all, now).share >= 1 && usedOf(p, before, now).share < 1);
}
