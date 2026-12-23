// The file to send: one JSON text that a person can start to read, and that is
// enough to find what to correct without seeing the computer. No personal
// data: no name (rider, route, ride, device, account), no place, no body data.
// Nothing here sends anything: the rider saves the file.
import { COLS, BINS, ETAT, RELEVES } from './recorder.js';
import { CAUSES, PARTIES, VERDICTS, causeName, causesByLoss, partName, verdict } from './causes.js';
import { cardName, cpuName, isSoftware, describe, warnings, QUALITES } from './machine.js';
import { clean, cleanAll, hide } from './clean.js';
import { fmtNum, fmtTime } from '../ui/format.js';
import { busyText } from './programs.js';

export const MAX_BYTES = 2.9e6;

const day = (iso) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('fr-FR')} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
};
const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
const pct = (v) => `${Math.round(v * 100)} %`;
export const kindName = (m) => (m.genre === 'replay' ? 'Replay' : 'Sortie');
// 0,18 s, 1,2 s, 34 s
export const fmtMs = (ms) => `${fmtNum(ms / 1000, ms < 995 ? 2 : ms < 9950 ? 1 : 0).replace(/,0+$/, '')} s`;

// One session in one sentence or two.
export function sessionText(m) {
  const b = m.bilan, top = causesByLoss(b.causes, b.perdu).filter((c) => c.part >= 0.05).slice(0, 4);
  // (the parts that took at least a twentieth of the lost time)
  const main = Object.entries(b.parties || {}).filter(([, p]) => p.perdu >= Math.max(10, b.perdu * 0.05)).sort((x, y) => y[1].perdu - x[1].perdu).slice(0, 3);
  return (
    `${kindName(m)} du ${day(m.debut)}${m.interrompue ? ' (interrompue)' : ''}, qualité ${(QUALITES[m.reglages.qualite] || m.reglages.qualite).toLowerCase()} : ${VERDICTS[verdict(b)].nom}. ` +
    `${fmtTime(b.actif)} de 3D, ${fmtNum(b.moyenne, 1)} images par seconde en moyenne, ${plural(b.ralentissements, 'ralentissement')}` +
    (b.ralentissements ? ` (${fmtMs(b.perdu)} perdues en tout, le plus long : ${fmtMs(b.plus_long)}). Causes : ${top.map((c) => `${causeName(c.cause).toLowerCase()} ${pct(c.part)}`).join(', ')}` : '') +
    (main.length ? `. Travail en cause : ${main.map(([k, p]) => `${partName(k)} ${fmtMs(p.perdu)}`).join(', ')}` : '') +
    (busyText(m.occupation) ? `. ${busyText(m.occupation)}` : '') +
    '.'
  );
}

// The whole summary, one string for each line.
export function summaryLines(metas, { machine: m, card, settings, version, now = new Date() }) {
  const d = Object.fromEntries(describe(m, card, settings).map((x) => [x.label, x]));
  const all = (k) => `${d[k].value}${d[k].more ? ` (${d[k].more})` : ''}`;
  return [
    `CycloSim 3D ${version} · rapport de performances du ${day(now.toISOString())}`,
    `Ordinateur : ${isSoftware(card) ? 'carte graphique non utilisée' : cardName(card)}, ${cpuName(m.processeur.modele)} (${m.processeur.coeurs} cœurs logiques), ${d['Mémoire'].value} de mémoire, écran ${all('Écran')}.`,
    `Qualité 3D actuelle : ${d['Qualité 3D'].value.toLowerCase()}.`,
    ...warnings(m, card, settings).map((w) => `Attention : ${w.title.charAt(0).toLowerCase()}${w.title.slice(1)}.`),
    ...(metas.length ? metas.map(sessionText) : ['Aucune sortie enregistrée.']),
  ];
}

// Lines of figures put together n by n.
export function squeeze(rows, n) {
  if (n < 2) return rows;
  const K = Object.fromEntries(COLS.map((c, i) => [c, i])), out = [];
  for (let a = 0; a < rows.length; a += n) {
    const g = rows.slice(a, a + n), live = g.filter((r) => !(r[K.etat] & (ETAT.pause | ETAT.cache))), u = live.length ? live : g;
    const mean = (k, d = 1) => {
      const v = u.map((r) => r[k]).filter((x) => x >= 0);
      return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * d) / d : -1;
    };
    const r = COLS.map((_, k) => mean(k, k === K.calcul_ms || k === K.carte_ms ? 100 : 1)), last = g[g.length - 1];
    r[K.pire_ms] = Math.max(...u.map((x) => x[K.pire_ms]));
    r[K.distance_m] = last[K.distance_m];
    r[K.temps_s] = last[K.temps_s];
    r[K.ralentis] = g.reduce((s, x) => s + x[K.ralentis], 0);
    r[K.retards] = g.reduce((s, x) => s + x[K.retards], 0);
    r[K.etat] = u.reduce((s, x) => s | x[K.etat], 0);
    out.push(r);
  }
  return out;
}

// Pace and slowdowns, kilometre by kilometre.
export function stretches(doc) {
  const by = new Map(), km = doc.meta.bilan.km || {};
  const at = (k) => by.get(k) || by.set(k, { n: 0, sum: 0, worst: 0 }).get(k);
  for (const r of doc.lignes) {
    if (r[11] & 7) continue;
    const o = at(Math.floor(r[7] / 1000));
    o.n++;
    o.sum += r[0];
    o.worst = Math.max(o.worst, r[1]);
  }
  for (const k of Object.keys(km)) at(+k);
  return [...by.entries()].sort((a, b) => a[0] - b[0]).slice(0, 600).map(([k, o]) => {
    const e = km[k];
    return { km: k, secondes: o.n, images_s: o.n ? Math.round(o.sum / o.n) : 0, pire_ms: Math.round(o.worst), ...(e ? { ralentissements: e.n, perdu_ms: e.perdu, causes: e.causes } : {}) };
  });
}

function sessionJson(doc, step, events, words) {
  const m = doc.meta, b = m.bilan;
  const { causes, parties, km, histogramme, outil, demarrage, ecartes, ...figures } = b;
  void km;
  const worst = doc.ralentis.slice().sort((x, y) => y.perdu - x.perdu).slice(0, events).sort((x, y) => x.t - y.t);
  return {
    genre: m.genre,
    debut: m.debut,
    interrompue: !!m.interrompue,
    verdict: VERDICTS[verdict(b)].nom,
    version: m.version,
    carte: hide(m.carte, words),
    ecran: m.ecran,
    image: m.image,
    batterie: !!m.batterie,
    reglages: m.reglages,
    parcours: m.parcours,
    preparation_ms: m.preparation_ms,
    chargement: m.chargement || null,
    occupation: m.occupation || null,
    demarrage,
    bilan: figures,
    causes: causesByLoss(causes, b.perdu).map((c) => ({ cause: c.cause, ralentissements: c.n, perdu_ms: c.perdu, part: Math.round(c.part * 1000) / 1000, pire_ms: c.pire })),
    parties: Object.fromEntries(Object.entries(parties || {}).sort((x, y) => y[1].moyenne - x[1].moyenne)),
    durees_des_images: Object.fromEntries(histogramme.map((n, i) => [`${i ? BINS[i - 1] : 0}-${BINS[i] === Infinity || BINS[i] == null ? '' : BINS[i]}_ms`, n])),
    ecartes,
    outil,
    ...(m.mesures_absentes && m.mesures_absentes.length ? { mesures_absentes: m.mesures_absentes } : {}),
    troncons: stretches(doc),
    ralentis: worst.map((e) => ({ ...e, pourquoi: clean(e.pourquoi, words), ...(e.scripts ? { scripts: cleanAll(e.scripts, words) } : {}), ...(e.matieres ? { matieres: cleanAll(e.matieres, words) } : {}) })),
    secondes: { pas_s: step, colonnes: COLS, lignes: squeeze(doc.lignes, step) },
    releves: { colonnes: RELEVES, lignes: step > 5 ? doc.releves.filter((_, i) => i % Math.ceil(step / 5) === 0) : doc.releves },
  };
}

const HOW = [
  'Toutes les durées sont en millisecondes, sauf celles qui finissent par _s.',
  'Un ralentissement est une image qui dure plus de 2,2 fois le rythme habituel des 4 dernières secondes, et au moins 20 ms de plus. Les images lentes qui se suivent comptent pour un seul.',
  'bilan : moyenne et mediane en images par seconde ; actif : secondes de 3D hors pause ; perdu : temps des images lentes au-delà du rythme habituel ; retards : images en retard sans être des ralentissements ; lent : secondes sous seuil_lent images.',
  'ralentis : t = secondes depuis le début, temps = temps de la sortie (s), m = distance (m), ms = durée totale, pire = la plus longue image, habituel = durée habituelle d’une image, calcul = temps du processeur dans l’image, carte = temps de la carte graphique (-1 : inconnu).',
  'ralentis.parties : [partie, temps, temps habituel, dont après l’image (minuteries, messages)]. Une partie est mesurée sans celles qu’elle contient. compteurs : ce qui s’est produit pendant ces images.',
  'ralentis.sur : true quand la cause a été mesurée, false quand ce n’est qu’un indice. scripts.ou : position dans dist/renderer/app.js de cette version.',
  'parties : moyenne par image, pire et temps perdu dans les ralentissements. secondes.etat : 1 pause, 2 fenêtre cachée, 4 démarrage.',
  'occupation : part du processeur occupée pendant la sortie (%), dont autres = les autres programmes ; gourmands = leurs noms, leur part du processeur (%) et leur mémoire (Mo), sans_noms = pourquoi ils manquent ; priorite = rang de la page auprès de Windows ; calcul_ms = durée d’un petit calcul toujours identique (1 à 2 ms sur un ordinateur récent). releves.limite_vitesse_pct est une estimation de Chromium qui baisse dès que le processeur est occupé : ce n’est pas un bridage.',
  `causes possibles : ${Object.keys(CAUSES).join(', ')}.`,
  `parties possibles : ${Object.entries(PARTIES).map(([k, p]) => `${k} (${p[0]})`).join(', ')}.`,
];

// docs: whole sessions; journal: { gels, erreurs }; words: names to take out.
export function buildReport(docs, { machine, card, settings, journal, words = [], version, now = new Date() }) {
  const head = {
    rapport: 'CycloSim 3D · Performances logiciel',
    format: 1,
    fait_le: now.toISOString(),
    resume: summaryLines(docs.map((d) => d.meta), { machine, card, settings, version, now }).map((l) => hide(l, words)),
    comment_lire: HOW,
    ordinateur: { ...machine, carte: hide(card, words), avertissements: warnings(machine, card, settings).map((w) => w.title) },
    reglages: {
      qualite: settings.graphics.quality,
      camera: settings.graphics.camera,
      rendu_logiciel: !!settings.graphics.softwareGL,
      photos: settings.terrain.imagery,
      musique: { active: !!settings.music.enabled, adaptee_a_l_effort: !!settings.music.adaptive },
      surveillance: settings.perf ? settings.perf.watch !== false : true,
    },
  };
  const notes = {
    ouverture_de_l_application_ms: journal.ouverture_ms || 0,
    gels_hors_3d: cleanAll(journal.gels || [], words),
    erreurs: cleanAll(journal.erreurs || [], words),
  };
  const total = docs.reduce((s, d) => s + d.lignes.length, 0);
  let step = Math.max(1, Math.ceil(total / 40000)), events = docs.length > 4 ? 150 : 400, text;
  for (;;) {
    text = pretty({ ...head, sessions: docs.map((d) => sessionJson(d, step, events, words)), ...notes });
    if (size(text) <= MAX_BYTES || (step > 600 && events < 10)) break;
    if (events > 60 || step > 60) events = Math.ceil(events / 2);
    step = Math.ceil(step * 1.6);
  }
  return { name: `cyclosim-performances-${local(now)}.json`, text };
}

const size = (t) => new TextEncoder().encode(t).length;
const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// JSON on lines that can be read: what is short stays on one line.
export function pretty(v, pad = '') {
  const flat = JSON.stringify(v);
  if (flat === undefined) return 'null';
  if (v === null || typeof v !== 'object' || flat.length < 130) return flat;
  const more = pad + ' ';
  if (Array.isArray(v)) {
    // (a line of figures is one line, whatever its length)
    if (v.every((x) => x === null || typeof x !== 'object') && typeof v[0] === 'number') return flat;
    return `[\n${v.map((x) => more + pretty(x, more)).join(',\n')}\n${pad}]`;
  }
  return `{\n${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${more}${JSON.stringify(k)}: ${pretty(x, more)}`).join(',\n')}\n${pad}}`;
}
