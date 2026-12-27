// A plan made for one rider: what he or she wants, the days, the time, the level and
// where each day is ridden. Worked out again from these wishes each time (always the
// same for the same wishes): nothing but the wishes is stored, in plan.custom.
//
// wish: { goal: 'long' | 'ftp' | 'col' | 'forme', level: 0 | 1 | 2, weeks, start (Monday),
//         made (day), date (of the great ride, or ''), km, test (FTP not known),
//         days: [{ d: 0..6, where: 'in' | 'out', min }] }
import { S, R, WARM, COOL, efforts, overs, shorts, test, endu, easy, wake, calm, spin, long, climbs } from './planparts.js';

export const GOALS = {
  long: { name: 'Réussir une longue sortie', icon: 'flag', text: 'Une date, une distance : on allonge peu à peu, puis on arrive frais.', title: 'réussir votre longue sortie' },
  ftp: { name: 'Gagner en puissance', icon: 'bolt', text: 'Faire monter la FTP, avec des tests pour mesurer.', title: 'gagner en puissance' },
  col: { name: 'Mieux grimper', icon: 'mountain', text: 'Tenir longtemps au seuil, et relancer dans la pente.', title: 'mieux grimper' },
  forme: { name: 'Garder la forme', icon: 'heart', text: 'Rouler régulièrement, reprendre en douceur, sans se faire mal.', title: 'garder la forme' },
};
export const LEVELS = [['Je débute ou je reprends', 'Moins de 2 h de vélo par semaine'], ['Je roule régulièrement', 'Environ 2 à 6 h par semaine'], ['Je m’entraîne', 'Plus de 6 h par semaine, habitué aux efforts durs']];
export const SLOTS = { in: [30, 45, 60, 75, 90, 120], out: [60, 90, 120, 150, 180, 240, 300, 360] };
export const LENGTHS = [4, 6, 8, 10, 12];
const NAMES = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
const EAT = 'Mangez dès la première demi-heure et buvez régulièrement : c’est aussi ça qui s’entraîne.';

const lasts = (list) => list.reduce((a, x) => a + (x.type === 'intervals' ? x.repeat * (x.onDuration + x.offDuration) : x.duration), 0) / 60;
const LITTLE = () => [R(6, 45, 75, 'Échauffement'), S(1, 95, 'Accélération'), S(2, 55, 'Souple')];

// An effort inside that lasts just as long as the time of the day
function inside(kind, name, min, body, text) {
  const small = min < 55, warm = small ? LITTLE() : [...WARM(), S(3, 50, 'Souple')], cool = small ? 5 : 8, left = Math.round(min - lasts(warm) - lasts(body) - cool);
  return { kind, name, text, segments: [...warm, ...body, ...(left >= 3 ? [S(left, 62, 'Endurance')] : []), COOL(cool + (left > 0 && left < 3 ? left : 0))] };
}
const room = (min) => min - (min < 55 ? 14 : 25.5);
// n efforts of so many minutes that fill what there is, up to so much work
function fill(space, most, sizes, rest) {
  let best = [1, sizes[0]], work = 0;
  for (const b of sizes) for (let n = 1; n <= 6; n++) {
    const w = n * b;
    if (w + (n - 1) * rest <= space && w <= most + 0.01 && (w > work || (w === work && n <= 4 && b < best[1] && n > best[0]))) (best = [n, b]), (work = w);
  }
  return best;
}
const HARD = {
  tempo(min, k) {
    const [n, b] = fill(room(min), 45 * k, [5, 6, 8, 10, 12, 15, 20], 4);
    return inside('tempo', `Sous le seuil ${n} × ${b} min`, min, efforts(n, b, 88, 4, 'Rythme soutenu'), 'Soutenu, mais on pourrait encore dire une phrase courte. Beaucoup de temps utile pour une fatigue raisonnable. Cadence 75 à 90.');
  },
  seuil(min, k) {
    const [n, b] = fill(room(min), 40 * k, [4, 5, 6, 8, 10, 12, 15, 20], 4);
    return inside('seuil', `Seuil ${n} × ${b} min`, min, efforts(n, b, b > 12 ? 95 : 97, 4, 'Effort'), 'La séance qui fait monter la FTP. Dur mais maîtrisé, respiration profonde et régulière. Si vous ne finissez pas, baissez de 5 % : la durée compte plus que les watts.');
  },
  overs(min, k) {
    const [n, b] = fill(room(min), 33 * k, [6, 9, 12], 5), sets = b / 3;
    return inside('overs', `Autour du seuil ${n} × ${b} min`, min, overs(n, sets, 92, 104), '2 min juste sous le seuil, 1 min juste au-dessus, sans s’arrêter : apprendre à relancer dans la pente et à récupérer sans ralentir.');
  },
  vo2(min, k) {
    const space = room(min);
    if (k < 0.75 || space < 18) {
      const n = Math.max(6, Math.min(12, Math.floor((space - (space > 20 ? 4 : 0)) / (space > 20 ? 2 : 1) / 0.75))), sets = space > 20 ? 2 : 1;
      return inside('vo2', `VO2max ${sets} × (${n} × 30 s / 15 s)`, min, shorts(sets, n, k < 0.75 ? 112 : 118), '30 s fort, 15 s souple. Le souffle monte et reste haut tout au long de la série. Cadence 90 et plus.');
    }
    const [n, b] = fill(space, 22 * k, [3, 4, 5], 3);
    return inside('vo2', `VO2max ${n} × ${b} min`, min, efforts(n, b, b > 3 ? 109 : 112, 3, 'Effort'), 'Très dur mais régulier : on respire à fond à la fin de chaque effort. Si vous ne finissez pas, baissez de 5 %.');
  },
};
const CLIMB = {
  tempo: (min, k) => climbs('tempo', `Côtes au train ${k > 0.8 ? 4 : 3} × 8 min`, min, k > 0.8 ? 4 : 3, '8 min', '6 à 7', 75, 85, 'la descente', 'Des côtes régulières, assis, sans jamais s’essouffler. Pas de côte assez longue ? Face au vent, au même ressenti.'),
  seuil: (min, k) => climbs('col', `Côtes ${k > 0.8 ? 3 : 2} × 10 min`, min, k > 0.8 ? 3 : 2, '10 min', '7 à 8', 82, 90, 'la descente', 'Partez en dedans : la dernière montée doit être aussi rapide que la première.'),
  overs: (min, k) => climbs('col', `Côtes avec relances ${k > 0.8 ? 3 : 2} × 8 min`, min, k > 0.8 ? 3 : 2, '8 min', '7, relances à 9', 80, 92, 'la descente', 'Au train, avec une relance de 20 s toutes les 2 min. L’important est de revenir au rythme sans s’arrêter.'),
  vo2: (min, k) => climbs('col', `Côtes courtes ${k > 0.8 ? 6 : 4} × 3 min`, min, k > 0.8 ? 6 : 4, '3 min', '8 à 9', 88, 95, 'la descente', 'Des côtes courtes montées fort, sans sprinter au départ. Récupérez vraiment dans la descente.'),
};
// The test, shorter when there is less than an hour
const measure = (min) => (min >= 58 ? test() : { ...test(), name: 'Test 20 min', segments: [...LITTLE(), S(3, 100, 'Ouverture'), S(3, 50, 'Récupération'), { type: 'free', duration: 1200, label: 'TEST : 20 min à fond' }, COOL(Math.max(4, min - 35))] });

// The hard work of each week, by goal: first choice, second choice
const WORK = {
  long: [['tempo', 'tempo'], ['seuil', 'tempo'], ['seuil', 'tempo']],
  ftp: [['seuil', 'tempo'], ['vo2', 'seuil'], ['overs', 'seuil']],
  col: [['tempo', 'seuil'], ['seuil', 'overs'], ['vo2', 'overs']],
  forme: [['tempo', 'tempo'], ['tempo', 'vo2'], ['vo2', 'tempo']],
};
const SAY = [['Mise en route', 'Prendre le rythme'], ['Construire', 'Un peu plus à chaque fois'], ['Pousser', 'Le cœur du travail']];

const gap = (a, b) => Math.min((a - b + 7) % 7, (b - a + 7) % 7);
/** The part of each day: { long, hard: [d], easy: [d], test: d or null } */
export function share(w) {
  const days = [...w.days].sort((a, b) => a.d - b.d);
  const far = days.length > 1 ? [...days].sort((a, b) => b.min - a.min || (a.where === 'out' ? 0 : 1) - (b.where === 'out' ? 0 : 1) || b.d - a.d)[0] : null;
  const rest = days.filter((x) => x !== far), most = days.length < 3 ? 1 : w.level === 0 || w.goal === 'forme' ? 1 : 2, hard = [];
  while (hard.length < most) {
    // (far from each other and from the long ride; inside, where the watts are held)
    const next = rest.filter((x) => !hard.includes(x)).map((x) => ({ x, v: Math.min(3, ...[far, ...hard].filter(Boolean).map((y) => gap(x.d, y.d))) * 2 + (x.where === 'in' ? 1.5 : 0) + (x.min >= 45 ? 1 : 0) })).sort((a, b) => b.v - a.v)[0];
    if (!next || (hard.length && [far, ...hard].some((y) => y && gap(next.x.d, y.d) < 2))) break;
    hard.push(next.x);
  }
  const spot = hard.find((x) => x.where === 'in' && x.min >= 45) || days.find((x) => x.where === 'in' && x.min >= 45) || null;
  return { long: far, hard, easy: rest.filter((x) => !hard.includes(x)), test: spot };
}

const known = new Map();
/** { weeks: [{ title, goal, label, tag, days: { lun: session } }] }, in the form ftpplan.js knows */
export function makeWeeks(w) {
  const id = JSON.stringify(w);
  if (known.has(id)) return known.get(id);
  const role = share(w), base = [0.6, 0.8, 1][w.level], every = w.level === 0 ? 3 : 4, n = w.weeks, out = [], end = w.date ? dayOf(w.date) : 7;
  const peak = w.date ? n - 3 : n - 1; // (the longest ride: two weeks before the great one)
  let turn = 0;
  for (let i = 0; i < n; i++) {
    const last = i === n - 1, taper = !!w.date && last, before = !!w.date && i === n - 2 && n > 3, rest = !last && !before && (i + 1) % every === 0, light = rest || before || taper;
    const at = Math.min(2, Math.floor((3 * i) / Math.max(1, n - (w.date ? 2 : 0)))), step = n < 2 ? 1 : Math.min(1, i / Math.max(1, peak)), k = Math.min(1, base * (light ? 0.6 : 0.8 + 0.25 * step)), days = {};
    const put = (x, s) => (days[NAMES[x.d]] = { ...s, slot: x.min });
    const wantsTest = role.test && w.goal !== 'forme' && !taper && ((last && !w.date) || (rest && n - i > 2));
    // (the first test in the first week that still has its day: a plan is made any day)
    const from = role.test && w.made && i < 2 && n > 3 && role.test.d < dayOf(w.made) ? 1 : 0, first = role.test && i === from && !taper && (w.test || w.goal === 'ftp' || w.goal === 'col');
    if (role.long) {
      // (60 % of the time there is at first, all of it at the top)
      const m = role.long.min, from = [0.55, 0.65, 0.75][w.level], q = Math.round((m * (taper ? 0.4 : light ? Math.min(0.65, from) : from + (1 - from) * step)) / 15) * 15, min = Math.max(Math.min(m, role.long.where === 'out' ? 60 : 30), q);
      put(role.long, role.long.where === 'in' ? { ...endu(min), text: 'La plus longue de la semaine, facile du début à la fin. C’est elle qui construit le fond.' } : min >= 120 || w.goal === 'long' ? { ...long(min / 60, `Régulier et facile, on peut parler tout du long. ${EAT}`), ...(min < 120 ? short(min) : {}) } : calm(min));
    }
    const kinds = WORK[w.goal][at];
    role.hard.forEach((x, j) => {
      const kind = kinds[(j + (role.hard.length === 1 ? turn : 0)) % 2];
      if (taper) return put(x, x.where === 'in' ? { ...wakeFor(x.min) } : spin(Math.min(60, x.min)));
      put(x, x.where === 'in' ? HARD[kind](x.min, k) : CLIMB[kind](x.min, k));
    });
    turn++;
    role.easy.forEach((x, j) => put(x, x.where === 'out' ? (light || (j === 0 && role.easy.length > 2) ? spin(Math.min(90, x.min)) : calm(light ? Math.min(90, x.min) : x.min)) : (light || (j === 0 && role.easy.length > 1)) ? easy(Math.min(50, x.min)) : endu(x.min)));
    if (first || wantsTest) put(role.test, measure(role.test.min));
    // (nothing the day before the great ride but a short turn, and nothing after it)
    if (taper) for (const [name, s] of Object.entries(days)) {
      const d = NAMES.indexOf(name);
      if (d >= end) delete days[name];
      else if (d === end - 1) days[name] = { ...(s.out ? spin(60) : easy(30)), slot: s.slot };
    }
    const [title, goal] = taper ? ['Le grand jour', 'Fraîcheur avant tout'] : before ? ['Lever le pied', 'Garder du rythme, moins de fatigue'] : rest ? ['Souffler', 'C’est au repos que le corps progresse'] : last ? ['Récolter', role.test && w.goal !== 'forme' ? 'Mesurer les progrès' : 'Finir en forme'] : SAY[at];
    out.push({ title, goal, tag: `${i + 1}`, label: `Semaine ${i + 1}`, days });
  }
  known.set(id, out);
  return out;
}
const dayOf = (key) => (new Date(`${key}T12:00:00`).getDay() + 6) % 7;
const short = (min) => ({ out: { min, steps: [{ label: 'Du début à la fin', time: `${min} min`, feel: '3 à 4', hr: [65, 75] }] } });
const wakeFor = (min) => (min >= 50 ? wake() : { ...wake(), segments: [...LITTLE(), ...efforts(2, 1, 110, 3, 'Ouverture'), S(Math.max(3, min - 19), 60, 'Souple'), COOL(5)] });

/** What to know before starting: [text]; the plan is made all the same */
export function warnings(w, longest = 0) {
  const out = [], role = share(w), time = (w.km / 25) * 60;
  if (w.goal === 'long' && w.km) {
    if (w.weeks < 4) out.push('C’est court pour s’entraîner vraiment : le plan sert surtout à arriver reposé.');
    if (role.long && role.long.min < 0.4 * time) out.push(`${w.km} km, c’est environ ${Math.round(time / 60)} h de selle. Libérez si possible un jour plus long de temps en temps : ${Math.ceil((0.5 * time) / 60)} h au moins une fois.`);
    if (w.level === 0 && w.km > Math.max(100, 2.5 * longest)) out.push('Pour une première, une distance plus courte serait plus sûre : vous pourrez changer l’objectif à tout moment.');
  }
  if (w.days.length === 1) out.push('Un seul jour par semaine entretient, mais fait peu progresser : même 30 min un autre jour changent tout.');
  if (w.goal !== 'forme' && !w.days.some((x) => x.where === 'in')) out.push('Sans jour sur le home trainer, il n’y a pas de test : vos progrès se mesureront sur vos côtes habituelles.');
  if (w.level === 0) out.push('Si vous reprenez après une longue pause ou un souci de santé, parlez-en à un médecin avant les séances dures.');
  return out;
}
