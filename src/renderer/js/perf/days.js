// What the watch of the screens keeps: one document for each day and version.
// Only sums, worst cases and histograms, so that two of them can be put
// together: two runs of the same day, the days of a fortnight.
//   [n, ms, worst]: how many times, in all, the longest
import { dist, join, tenth } from './dist.js';

export const FORMAT = 2;
export const KEEP = { fonctions: 14, travail: 16, commandes: 8, appels: 40, lignes: 160, propre: 30, total: 40, piles: 8, blocages: 12 };
// the columns of the memory over the day. moment: 0 just opened, 1 shown for a
// while, 2 leaving; the processor in % of one core since the line before
export const MEMOIRE = ['minute', 'ecran', 'moment', 'tas_mo', 'elements', 'page_mo', 'graphique_mo', 'principal_mo', 'page_pc', 'graphique_pc', 'principal_pc', 'images_s', 'charge_pc'];

export const newDay = (jour, version = '') => ({
  format: FORMAT, jour, version, hz: 0, ouvert_s: 0,
  demarrage: { d: dist(), etapes: {}, pire: null },
  ecrans: {},
  memoire: [],
  // what the watch itself costs (regards: reading which functions ran, over vu_s)
  outil: { ms: 0, n: 0, pire: 0, octets: 0, regards: 0, regards_ms: 0, regards_pire: 0, vu_s: 0 },
});

// Some openings. fin: until everything is there, vu: until the content is seen.
// Then the part of its time (1 for each opening, so that a very long one does
// not hide the others) spent awaiting the calls, in the scripts, in layout and
// drawing; what is missing waited for the display.
const openings = () => ({ fin: dist(), vu: dist(), appels: 0, calcul: 0, dessin: 0 });

export const newScreen = () => ({
  affiche_s: 0,
  // premieres: the first one since the application was started, suivantes: the
  // others. attente, fermeture (ms): what came before them, the click waiting
  // for its turn, then the closing of the screen that was there. abandons: left
  // before the end, and after how long.
  // piles: the chains of calls of the `releves` openings that were looked at (stacks.js)
  ouvertures: { premieres: openings(), suivantes: openings(), attente: 0, fermeture: 0, abandons: [0, 0, 0], travail: {}, pire: null, piles: {}, releves: 0 },
  quitter: [0, 0, 0], // leaving it: from the click until the next screen can start
  clics: { n: 0, lents: 0, d: dist(), commandes: {} }, // (d: those of 16 ms and more)
  images: { n: 0, bloque: 0, pire: 0, fonctions: {} }, // longer than 50 ms
  // tard: over 1.5 picture of the screen, saccades: those that show (25 ms)
  defile: { fois: 0, ms: 0, images: 0, tard: 0, saccades: 0, perdu: 0, pire: 0 },
  appels: {},
  principal: {}, // the time these calls held the main process: [n, ms, worst, until their answer (ms), the longest]
  // the functions that ran (stacks.js), over `ms` of looks; vide: without any
  fonctions: { ms: 0, vide: 0, propre: {}, total: {} }, // (ms by name: alone, and with those that they call)
  blocages: [], // the worst freezes: { quand, ms, pendant, commande, pile, hors_script }
  memoire: {
    tas: dist(), page: dist(), elements: [0, 0, 0], // (MB, MB, elements of the page)
    garde: [0, 0, 0], // memory kept after leaving: visits, MB, sum of the squares
    repos: { n: 0, page: 0, graphique: 0, principal: 0, images: 0, css: 0 }, // while nothing is touched
  },
});

// Once more, that long.
export function more(t, ms) {
  t[0]++;
  t[1] = tenth(t[1] + ms);
  if (ms > t[2]) t[2] = tenth(ms);
  return t;
}
export const tally = (o, k, ms) => more(o[k] || (o[k] = [0, 0, 0]), ms);

// The heaviest ones stay. by: 1 the total, 2 the worst.
export function top(o, n, by = 1) {
  const keys = Object.keys(o);
  if (keys.length <= n) return o;
  return Object.fromEntries(keys.sort((a, b) => o[b][by] - o[a][by]).slice(0, n).map((k) => [k, o[k]]));
}

const rounded = (o) => Object.fromEntries(Object.entries(o).map(([k, ms]) => [k, tenth(ms)]).filter(([, ms]) => ms >= 0.5));
const heavy = (o, n) => Object.fromEntries(Object.entries(rounded(o)).sort((a, b) => b[1] - a[1]).slice(0, n));

// The longest freezes stay.
export function hardest(list, n = KEEP.blocages) {
  return list.length <= n ? list : list.slice().sort((a, b) => b.ms - a.ms).slice(0, n);
}

export function trim(day) {
  for (const s of Object.values(day.ecrans)) {
    const f = s.fonctions;
    f.ms = tenth(f.ms);
    f.vide = tenth(f.vide);
    f.propre = heavy(f.propre, KEEP.propre);
    f.total = heavy(f.total, KEEP.total);
    s.ouvertures.piles = top(s.ouvertures.piles, KEEP.piles);
    s.blocages = hardest(s.blocages);
    s.ouvertures.travail = top(s.ouvertures.travail, KEEP.travail);
    s.images.fonctions = top(s.images.fonctions, KEEP.fonctions);
    s.clics.commandes = top(s.clics.commandes, KEEP.commandes, 2);
    s.appels = top(s.appels, KEEP.appels);
    s.principal = top(s.principal, KEEP.appels);
  }
  // (a long day: one line out of two, the first and the last stay)
  while (day.memoire.length > KEEP.lignes) day.memoire = day.memoire.filter((_, i, a) => i % 2 === 0 || i === a.length - 1);
  return day;
}

// ------------------------------------------------------- read from the disk ---
// What a file holds, put in the shape of a new document: whatever is missing or
// is not of the right kind is empty. null: not a day of this format.
const number = (v) => typeof v === 'number' && Number.isFinite(v);
const numbers = (v, n) => Array.isArray(v) && v.length >= n && v.every(number);
const FLAT = new Set(['h', 'etapes', 'propre', 'total']); // lists of numbers by name; the others hold [n, ms, worst]
const chained = (l) => l === undefined || (Array.isArray(l) && l.every((c) => Array.isArray(c) && typeof c[0] === 'string' && number(c[1]))); // [[calls, ms], …]

function fit(v, like, name) {
  if (name === 'pire' && like === null) return v && number(v.ms) && chained(v.pile) ? v : null;
  if (name === 'memoire' && Array.isArray(like)) return Array.isArray(v) ? v.filter((l) => Array.isArray(l) && l.length > 4 && number(l[0])) : [];
  if (name === 'blocages') return Array.isArray(v) ? v.filter((b) => b && number(b.ms) && typeof b.pendant === 'string' && typeof b.quand === 'string' && chained(b.pile)) : [];
  if (Array.isArray(like)) return numbers(v, like.length) ? v : like;
  if (typeof like !== 'object') return typeof v === typeof like && (typeof v !== 'number' || number(v)) ? v : like;
  const from = v && typeof v === 'object' ? v : {}, keys = Object.keys(like);
  if (!keys.length) return Object.fromEntries(Object.entries(from).filter(([, x]) => (FLAT.has(name) ? number(x) : numbers(x, 3))));
  return Object.fromEntries(keys.map((k) => [k, fit(from[k], like[k], k)]));
}

export function mend(d) {
  if (!d || d.format !== FORMAT || !/^\d{4}-\d\d-\d\d$/.test(d.jour)) return null;
  const out = fit({ ...d, ecrans: {} }, newDay(d.jour));
  if (d.ecrans && typeof d.ecrans === 'object') for (const [id, s] of Object.entries(d.ecrans)) out.ecrans[id] = fit(s, newScreen());
  return out;
}

// ------------------------------------------------------------- together ---
const tallies = (a, b) => {
  const out = { ...a };
  // (what follows the three numbers belongs to the worst one)
  for (const [k, t] of Object.entries(b)) out[k] = out[k] ? [...three(out[k], t), ...(t[2] > out[k][2] ? t : out[k]).slice(3)] : t;
  return out;
};
const three = (a, b) => [a[0] + b[0], tenth(a[1] + b[1]), Math.max(a[2], b[2])];
const sums = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, tenth(a[k] + (b[k] || 0))]));
const added = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = tenth((out[k] || 0) + v);
  return out;
};
// [n, ms, worst, ms, worst]: all of them are sums or worst cases
const fives = (a, b) => {
  const out = { ...a };
  for (const [k, t] of Object.entries(b)) out[k] = out[k] ? [...three(out[k], t), ...(t.length > 4 || out[k].length > 4 ? [tenth((out[k][3] || 0) + (t[3] || 0)), Math.max(out[k][4] || 0, t[4] || 0)] : [])] : t;
  return out;
};
const worst = (a, b) => (!a || (b && b.ms > a.ms) ? b : a);
export const parts = (a, b) => ({ appels: thousandth(a.appels + b.appels), calcul: thousandth(a.calcul + b.calcul), dessin: thousandth(a.dessin + b.dessin) });
const thousandth = (v) => Math.round(v * 1000) / 1000;
const opened = (a, b) => ({ fin: join(a.fin, b.fin), vu: join(a.vu, b.vu), ...parts(a, b) });

function joinScreen(a, b) {
  const o = a.ouvertures, p = b.ouvertures, c = a.clics, d = b.clics, m = a.memoire, n = b.memoire;
  return {
    affiche_s: a.affiche_s + b.affiche_s,
    ouvertures: {
      premieres: opened(o.premieres, p.premieres), suivantes: opened(o.suivantes, p.suivantes), attente: tenth(o.attente + p.attente), fermeture: tenth(o.fermeture + p.fermeture),
      abandons: three(o.abandons, p.abandons), travail: tallies(o.travail, p.travail), pire: worst(o.pire, p.pire), piles: tallies(o.piles, p.piles), releves: o.releves + p.releves,
    },
    quitter: three(a.quitter, b.quitter),
    clics: { n: c.n + d.n, lents: c.lents + d.lents, d: join(c.d, d.d), commandes: tallies(c.commandes, d.commandes) },
    images: { n: a.images.n + b.images.n, bloque: tenth(a.images.bloque + b.images.bloque), pire: Math.max(a.images.pire, b.images.pire), fonctions: tallies(a.images.fonctions, b.images.fonctions) },
    defile: { ...sums(a.defile, b.defile), pire: Math.max(a.defile.pire, b.defile.pire) },
    appels: tallies(a.appels, b.appels),
    principal: fives(a.principal, b.principal),
    fonctions: { ms: tenth(a.fonctions.ms + b.fonctions.ms), vide: tenth(a.fonctions.vide + b.fonctions.vide), propre: added(a.fonctions.propre, b.fonctions.propre), total: added(a.fonctions.total, b.fonctions.total) },
    blocages: hardest(a.blocages.concat(b.blocages)),
    memoire: { tas: join(m.tas, n.tas), page: join(m.page, n.page), elements: [m.elements[0] + n.elements[0], m.elements[1] + n.elements[1], Math.max(m.elements[2], n.elements[2])], garde: m.garde.map((x, i) => tenth(x + n.garde[i])), repos: sums(m.repos, n.repos) },
  };
}

// (b is the most recent one)
export function joinDays(a, b) {
  const ecrans = { ...a.ecrans };
  for (const [id, s] of Object.entries(b.ecrans)) ecrans[id] = ecrans[id] ? joinScreen(ecrans[id], s) : s;
  const etapes = { ...a.demarrage.etapes };
  for (const [k, v] of Object.entries(b.demarrage.etapes)) etapes[k] = (etapes[k] || 0) + v;
  return {
    format: FORMAT, jour: b.jour, version: b.version || a.version, hz: b.hz || a.hz, ouvert_s: a.ouvert_s + b.ouvert_s,
    demarrage: { d: join(a.demarrage.d, b.demarrage.d), etapes, pire: worst(a.demarrage.pire, b.demarrage.pire) },
    ecrans,
    memoire: a.memoire.concat(b.memoire),
    outil: { ...sums(a.outil, b.outil), pire: Math.max(a.outil.pire, b.outil.pire), regards_pire: Math.max(a.outil.regards_pire, b.outil.regards_pire) },
  };
}
