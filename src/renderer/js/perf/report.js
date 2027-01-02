// The file to send: one JSON text that a person can start to read, and that is
// enough to find what to correct without seeing the computer. No personal
// data: no name (rider, route, ride, device, account), no place, no body data.
// Nothing here sends anything: the rider saves the file.
import { COLS, BINS, ETAT, RELEVES } from './recorder.js';
import { CAUSES, PARTIES, TAB, VERDICTS, causeName, causesByLoss, fmtLong, fmtMs, holdsBack, lower, partName, troubles, verdict } from './causes.js';
import { cardName, cpuName, isSoftware, describe, warnings, QUALITES } from './machine.js';
import { clean, cut, hide } from './clean.js';
import { placeOf } from './worldparts.js';
import { plainMaterial } from './materials.js';
import { busyText } from './programs.js';
import { screensBlock, screensLines, screenCount, SCREENS_HOW } from './screenreport.js';
import { culprit } from './stacks.js';
import { fmtNum } from '../ui/format.js';

export const MAX_BYTES = 7.5e6; // (it goes in a message)

const day = (iso) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('fr-FR')} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
};
const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
const pct = (v) => `${Math.round(v * 100)} %`;
export const kindName = (m) => ({ replay: 'Replay', apercu: 'Aperçu' })[m.genre] || 'Sortie';
// (in a sentence: this one, the one, of the one, the one that was chosen)
const RIDE = ['cette sortie', 'la sortie', 'de la sortie', 'la sortie choisie'];
export const kindWords = (m) => ({ replay: ['ce replay', 'le replay', 'du replay', 'le replay choisi'], apercu: ['cet aperçu', 'l’aperçu', 'de l’aperçu', 'l’aperçu choisi'] })[m && m.genre] || RIDE;

// What a report holds, counted: metas (rides and replays), ecrans (documents of
// the tabs), journal; seule: one ride and nothing of the tabs. The functions:
// how many different ones have their time in it.
export function contents(metas, { ecrans = [], journal = {}, seule = false } = {}) {
  const c = screenCount(seule ? [] : ecrans), gels = seule ? [] : journal.gels || [], names = new Set(c.functions), replays = metas.filter((m) => m.genre !== 'sortie').length; // (previews of a route too)
  for (const m of metas) {
    const f = m.bilan.fonctions;
    for (const g of [f, f && f.chargement]) for (const l of g ? [g.propre, g.total] : []) for (const [name] of l || []) names.add(name);
  }
  // (a long freeze is in both lists)
  const freezes = new Set([...c.freezes, ...gels.map((g) => g.quand)]);
  return { sorties: metas.length - replays, replays, onglets: c.tabs, autres_ecrans: c.others, fonctions: names.size, blocages_hors_3d: freezes.size, erreurs: (journal.erreurs || []).length };
}

// « 11 sorties et replays · 10 onglets et 4 fenêtres du logiciel · 214 fonctions · 3 erreurs »
export function contentsText(c) {
  const rides = c.sorties && c.replays ? `${plural(c.sorties, 'sortie')} et ${plural(c.replays, 'replay')}` : c.replays ? plural(c.replays, 'replay') : plural(c.sorties, 'sortie');
  return [
    c.sorties + c.replays ? rides : 'aucune sortie',
    c.onglets || c.autres_ecrans ? `${[c.onglets ? plural(c.onglets, 'onglet') : '', c.autres_ecrans ? plural(c.autres_ecrans, 'autre écran', 'autres écrans') : ''].filter(Boolean).join(' et ')} du logiciel` : '',
    c.fonctions ? plural(c.fonctions, 'fonction') : '',
    c.blocages_hors_3d ? `${plural(c.blocages_hors_3d, 'blocage')} hors de la 3D` : '',
    c.erreurs ? plural(c.erreurs, 'erreur') : 'aucune erreur',
  ].filter(Boolean).join(' · ');
}

// One session in one sentence or two.
export function sessionText(m, words = []) {
  const b = m.bilan, v = verdict(b), t = troubles(b), top = causesByLoss(b.causes, b.perdu).filter((c) => c.part >= 0.05).slice(0, 4);
  // (the parts that took at least a twentieth of the lost time)
  const main = Object.entries(b.parties || {}).filter(([, p]) => p.perdu >= Math.max(10, b.perdu * 0.05)).sort((x, y) => y[1].perdu - x[1].perdu).slice(0, 3);
  return (
    `${kindName(m)} du ${day(m.debut)}${m.interrompue ? (m.genre !== 'sortie' ? ' (interrompu)' : ' (interrompue)') : ''}, qualité 3D ${lower(QUALITES[m.reglages.qualite] || m.reglages.qualite)} : « ${VERDICTS[v].nom} ». ` +
    `${fmtLong(b.actif)} de 3D, ${fmtNum(b.moyenne, 1)} images par seconde en moyenne, ${plural(b.ralentissements, 'ralentissement')}` +
    (b.ralentissements ? ` (image figée ${fmtMs(b.perdu)} en tout, ${fmtMs(b.plus_long)} au plus). Causes : ${top.map((c) => `${lower(causeName(c.cause))} ${pct(c.part)}`).join(', ')}` : '') +
    (main.length ? `. Travail en cause : ${main.map(([k, p]) => `${partName(k)} ${fmtMs(p.perdu)}`).join(', ')}` : '') +
    (v !== 'lent' && t.lent ? `. Sous ${b.seuil_lent} images par seconde pendant ${pct(t.lent)} du temps` : '') +
    (v !== 'lent' && t.irregulier ? `. Rythme irrégulier : ${pct(t.irregulier)} des images à contretemps` : '') +
    (v === 'lent' && holdsBack(b) ? `. Ce qui limite : ${{ 'carte graphique': 'la carte graphique', processeur: 'le processeur', 'autres programmes': 'les autres programmes' }[holdsBack(b)]}` : '') +
    ((holdsBack(b) === 'carte graphique' || top.some((c) => c.cause === 'carte')) && cardSteps(b.images_lourdes) ? `. ${cardSteps(b.images_lourdes)}` : '') +
    (busyText(m.occupation) ? `. ${clean(busyText(m.occupation), words)}` : '') +
    (lightened(b.reglages_automatiques) ? `. ${lightened(b.reglages_automatiques)}` : '') +
    '.'
  );
}

// « Temps de la carte dans les moments chargés : effets de l’image 62 %, décor 21 % »
export function cardSteps(list) {
  const by = {};
  let all = 0;
  for (const o of list || []) for (const [k, x] of Object.entries(o.passes || {})) if (x[2] > 0) {
    by[k] = (by[k] || 0) + x[2];
    all += x[2];
  }
  const top = Object.entries(by).filter((x) => x[1] >= all * 0.1).sort((x, y) => y[1] - x[1]).slice(0, 3);
  return top.length ? `Temps de la carte dans les moments chargés : ${top.map(([k, ms]) => `${k} ${pct(ms / all)}`).join(', ')}` : '';
}

// « L’application a réduit l’image à 50 % et allégé le décor au bout de 11 s »: the
// most that it did by itself to keep the pace.
export function lightened(list) {
  const all = (list || []).filter((x) => x.a);
  if (!all.length) return '';
  const cost = (a) => (a.taille_pct / 100) ** 2 / a.images_par_decor - a.allegement * 0.1;
  const least = all.reduce((x, y) => (cost(y.a) < cost(x.a) - 1e-3 ? y : x)), first = all[0].de || all[0].a, a = least.a, did = [];
  if (a.taille_pct < first.taille_pct) did.push(`réduit l’image à ${a.taille_pct} %`);
  if (a.images_par_decor > first.images_par_decor) did.push(`redessiné le décor une image sur ${a.images_par_decor}`);
  if (a.allegement > first.allegement) did.push('allégé le décor');
  // (nothing less since the beginning: was it already little?)
  if (!did.length) return first.taille_pct <= 55 || first.allegement ? `Dès le départ, l’application ne dessinait que ${first.taille_pct} % de l’image${first.allegement ? ' et un décor allégé' : ''}` : '';
  const last = all[all.length - 1].a, back = cost(last) > cost(a) + 1e-3 ? `, puis l’a remontée à ${last.taille_pct} %` : '';
  return `L’application a ${did.length > 1 ? `${did.slice(0, -1).join(', ')} et ${did[did.length - 1]}` : did[0]} au bout de ${fmtLong(least.t)}${back}`;
}

// The whole summary, one string for each line.
export function summaryLines(metas, { machine: m, card, settings, version, words = [], ecrans = [], journal = {}, seule = false, now = new Date() }) {
  const d = Object.fromEntries(describe(m, card, settings).map((x) => [x.label, x]));
  const all = (k) => `${d[k].value}${d[k].more ? ` (${d[k].more})` : ''}`;
  return [
    `CycloSim 3D ${version} · performances, rapport ${seule ? 'd’une seule sortie (sans les onglets)' : 'complet (sorties, replays et onglets)'} du ${day(now.toISOString())}`,
    `Contient : ${contentsText(contents(metas, { ecrans, journal, seule }))}.`,
    `Ordinateur : ${isSoftware(card) ? 'carte graphique non utilisée' : cardName(card)}, ${cpuName(m.processeur.modele)} (${m.processeur.coeurs} cœurs logiques), ${d['Mémoire'].value} de mémoire, écran ${all('Écran')}.`,
    `Qualité 3D actuelle : ${lower(d['Qualité 3D'].value)}.`,
    ...warnings(m, card, settings).map((w) => `Attention : ${w.title.startsWith('Cyclo') ? w.title : lower(w.title)}.`),
    ...(metas.length ? metas.map((x) => sessionText(x, words)) : ['Aucune sortie mesurée.']),
    ...(seule ? [] : screensLines(ecrans).map((l) => hide(l, words))),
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

// Only the free texts are cleaned: a route called « Replay » does not take the
// names of the screens away.
const scriptsJson = (list, words) => list.map((s) => ({ ...s, quoi: clean(s.quoi, words), ou: clean(s.ou, words) }));
// (« bird0.450.6125 » is the name of a material, not a place)
const materialJson = (t, words) => (/ · [a-z][\w|.+-]*$/i.test(t) ? hide(t, words) : clean(t, words));

// The steps of the loading, with the names of the programs in plain words.
function loading(c) {
  const plain = (l) => l.filter(Array.isArray).map(([k, ...x]) => [plainMaterial(k), ...x]), o = { ...c };
  if (Array.isArray(c.programmes_derniers)) o.programmes_derniers = plain(c.programmes_derniers);
  if (c.avance && Array.isArray(c.avance.pires)) o.avance = { ...c.avance, pires: plain(c.avance.pires) };
  return o;
}

// (the names of the other programs, and what Windows answers)
// (…but not the names of our own functions: « routes.js:341 » is not a file of the rider)
const CODE = new Set(['pile', 'propre', 'total']);
const deep = (v, words) => (typeof v === 'string' ? clean(v, words) : Array.isArray(v) ? v.map((x) => deep(x, words)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, CODE.has(k) ? x : deep(x, words)])) : v);

function sessionJson(doc, step, events, words) {
  const m = doc.meta, b = m.bilan;
  const { causes, parties, km, histogramme, outil, demarrage, ecartes, fonctions, reglages_automatiques: changes, images_lourdes: heavy, ...figures } = b;
  void km;
  // (which functions ran: see stacks.js; nothing in the older recordings)
  const ran = (f, n) => ({ releve_s: f.releve_s, hors_script: f.hors_script, propre: f.propre.slice(0, n), total: f.total.slice(0, n) });
  const before = fonctions && fonctions.chargement;
  const worst = doc.ralentis.slice().sort((x, y) => y.perdu - x.perdu).slice(0, events).sort((x, y) => x.t - y.t);
  return {
    genre: m.genre,
    debut: m.debut,
    interrompue: !!m.interrompue,
    verdict: VERDICTS[verdict(b)].nom,
    ...(verdict(b) === 'lent' ? { ce_qui_limite: holdsBack(b) || 'inconnu' } : {}),
    version: m.version,
    carte: m.carte,
    ecran: m.ecran,
    image: m.image,
    batterie: !!m.batterie,
    reglages: m.reglages,
    parcours: m.parcours,
    preparation_ms: m.preparation_ms,
    chargement: m.chargement ? { ...loading(m.chargement), ...(before ? { fonctions: ran(before, 12), gels: before.gels } : {}) } : null,
    occupation: deep(m.occupation, words) || null,
    demarrage,
    bilan: { ...figures, non_detailles: Math.max(0, b.ralentissements - worst.length) },
    causes: causesByLoss(causes, b.perdu).map((c) => ({ cause: c.cause, ralentissements: c.n, perdu_ms: c.perdu, part: Math.round(c.part * 1000) / 1000, pire_ms: c.pire })),
    parties: Object.fromEntries(Object.entries(parties || {}).sort((x, y) => y[1].moyenne - x[1].moyenne)),
    durees_des_images: Object.fromEntries(histogramme.map((n, i) => [`${i ? BINS[i - 1] : 0}-${BINS[i] === Infinity || BINS[i] == null ? '' : BINS[i]}_ms`, n])),
    ...(fonctions ? { fonctions: ran(fonctions, 25) } : {}),
    ecartes,
    outil: { ...outil, ...(outil.erreur ? { erreur: cut(clean(outil.erreur, words), 500) } : {}), ...(fonctions ? { piles: fonctions.cout } : {}) },
    ...(changes ? { reglages_automatiques: changes } : {}),
    ...(heavy && heavy.length ? { images_lourdes: heavy } : {}),
    ...(m.mesures_absentes && m.mesures_absentes.length ? { mesures_absentes: m.mesures_absentes } : {}),
    troncons: stretches(doc),
    ralentis: worst.map((e) => ({ ...e, ...(e.scripts ? { scripts: scriptsJson(e.scripts, words) } : {}), ...(e.matieres ? { matieres: e.matieres.map((x) => materialJson(x, words)) } : {}) })),
    secondes: { pas_s: step, colonnes: COLS, lignes: squeeze(doc.lignes, step) },
    releves: { colonnes: RELEVES, lignes: step > 5 ? doc.releves.filter((_, i) => i % Math.ceil(step / 5) === 0) : doc.releves },
  };
}

const HOW = [
  'Les durées sont en millisecondes, sauf celles dont le nom finit par _s ou dont l’unité est précisée ici.',
  'Un ralentissement est une image qui dure plus de 2,2 fois la durée habituelle (la médiane des 4 dernières secondes), et au moins 20 ms de plus. Les images lentes qui se suivent comptent pour un seul ralentissement.',
  'bilan : moyenne et mediane en images par seconde ; actif : secondes de 3D hors pause ; perdu : ce que les images lentes ont duré de plus que d’habitude ; retards : images à contretemps sans être des ralentissements (une fois et demie trop longues, ou trop courtes) ; non_detailles : ralentissements comptés qui ne sont pas dans la liste ralentis (elle garde les pires) ; lent : secondes passées sous seuil_lent images par seconde ; calcul_moyen et carte_moyenne : temps du processeur et de la carte graphique pour une image (-1 : inconnu) ; occupe_part : part du temps (0 à 1) où d’autres programmes remplissaient le processeur.',
  'ce_qui_limite (seulement quand tout est trop lent) : la carte graphique ou le processeur s’ils travaillent pendant les trois quarts de chaque image ; les autres programmes s’ils remplissent le processeur plus de la moitié du temps.',
  'image.pixels : taille de l’image ; image.taille : part qui est vraiment dessinée quand elle est réduite pour suivre la carte graphique (1 : tout) ; image.images_par_decor : le décor est redessiné toutes les 1, 2 ou 3 images, et complété entre-temps à partir des précédentes ; image.allegement : 0 décor complet, 1 ou 2 allégé. preparation_ms : du clic à la première image. ecartes : moments laissés de côté (fenêtre cachée ou redimensionnée, veille). outil : ce que coûte la mesure elle-même.',
  'releves : une ligne toutes les 5 secondes, avec le processeur et la mémoire de chaque processus de l’application ; taille_image_pct, images_par_decor et allegement disent comment l’image était dessinée à ce moment. Une mémoire, des textures ou des géométries dont le nombre ne fait que monter révèlent une fuite. limite_vitesse_pct est une estimation de Chromium qui baisse dès que le processeur est occupé : ce n’est pas la preuve d’un bridage.',
  'ralentis.pile : les fonctions en cours pendant le ralentissement, regardées toutes les 10 à 16 ms. [chaîne d’appels, ms] : la première appelle la suivante, « … » = noms sautés, fichier.js:ligne = fonction sans nom ; chaque ms ne compte que dans une chaîne, les plus lourdes d’abord. hors_script = ms sans aucune fonction (navigateur, carte graphique, autres programmes) ; sans_releve = ms où même les regards se sont arrêtés (tout l’ordinateur était occupé ailleurs). Attendre la carte graphique compte pour la fonction qui l’a appelée.',
  'fonctions : [nom, propre, total] en % du temps regardé (releve_s), hors pause. propre = la fonction elle-même, total = avec celles qu’elle appelle ; les 25 premières de chaque sorte. chargement.fonctions : la même chose avant la première image ; chargement.gels : ses blocages de plus de 200 ms (t = secondes depuis l’ouverture). outil.piles : ce que coûtent ces relevés (ms, en tout et le plus long).',
  'occupation : part du processeur occupée pendant la sortie (%), dont autres = les autres programmes ; gourmands = leurs noms, leur part du processeur (%) et leur mémoire (Mo), sans_noms = pourquoi ils manquent ; priorite = rang de la page auprès de Windows ; calcul_ms = durée d’un petit calcul toujours identique (1 à 2 ms sur un ordinateur récent). chargement : durée des étapes de la préparation (ms).',
  'ralentis : t = secondes depuis le début, temps = temps de la sortie (s), m = distance (m), ms = durée totale, images = nombre d’images lentes à la suite, pire = la plus longue, habituel = durée habituelle d’une image, calcul = temps du processeur dans ces images, carte = temps de la carte graphique pour la plus lourde des images qu’elle dessinait à ce moment (-1 : inconnu), carteHabituelle = son temps habituel, carteEnPlus = ce que ces images lui ont toutes demandé en plus. appels et triangles : ce qu’elle a dessiné dans la plus chargée. page : mise en page par le navigateur. charge et autres : processeur occupé (%), en tout et par les autres programmes. principal : temps pendant lequel le processus principal (src/main) était bloqué, canal = la demande en cours.',
  'ralentis.parties : [partie, temps, temps habituel, dont entre deux images (minuteries, messages)]. Une partie est mesurée sans celles qu’elle contient. compteurs : ce qui s’est produit pendant ces images (carteArretee : le système a arrêté puis relancé la carte graphique) ; compteursAvant : la même chose pour les images d’avant, que la carte graphique dessinait encore. tas : mémoire occupée au plus 5 secondes avant, et après (Mo). menage : toute la mémoire de la page a été nettoyée à ce moment. scripts_ms : temps de tous les scripts vus par le navigateur ; ce qui dépasse la somme des parties n’est mesuré par aucune.',
  'ralentis.methode : [méthode, temps] : l’appel mesuré le plus long de ces images, sans les appels mesurés qu’il contient ; c’est là qu’il faut chercher d’abord. plusGrandeImage : [largeur, hauteur] de la plus grande image envoyée à la carte graphique ; compteurs.imagesEnvoyees et pixelsEnvoyes : combien. matieres : les matériaux qui ont été préparés, avec le nom que l’application leur donne (customProgramCacheKey).',
  'ralentis.sur : true quand la cause a été mesurée, false quand ce n’est qu’un indice. scripts.ou et erreurs.ou : position dans dist/renderer/app.js de la version indiquée (« app.js:caractère » pour un script, « app.js:ligne:colonne » pour une erreur). code.extraits : le code à ces endroits, /*ICI*/ marque la position ; il est réduit, mais les noms des méthodes et des propriétés, ainsi que les textes, sont ceux de src/renderer/js.',
  'contient : ce que ce fichier renferme (choix : tout, ou une seule sortie si l’utilisateur l’a voulu). Rien n’en est retiré, sauf s’il devient trop gros : secondes.pas_s dit alors combien de secondes une ligne des plus anciennes sorties résume, et bilan.non_detailles combien de ralentissements, les plus légers, n’ont pas leur détail.',
  'reglages_automatiques : ce que l’application a changé d’elle-même dans l’image pour suivre l’ordinateur. t = secondes depuis le début ; de → a : taille_pct (part de l’image vraiment dessinée), images_par_decor, allegement ; ms = temps habituel entre deux images à ce moment. images_lourdes : les 5 moments les plus chargés de la sortie (au moins 20 s entre deux), comptés sur un décor complet (« images » : en combien d’images il est dessiné) : passes = [appels de dessin, milliers de triangles, ms de la carte graphique] de chaque étape de l’image (sans le troisième nombre : la carte n’a pas donné ses temps ; -1 : étape dessinée avant l’image, pas mesurée) ; familles = [appels, milliers de triangles] par sorte d’objet. chargement.programmes_derniers : les derniers matériaux prêts, et le moment (ms).',
  'chargement.film : le film montré pendant la préparation, dans un processus à part : images = combien sont arrivées à l’écran, perdues, arret_ms = son plus long arrêt (42 ms : aucun), arrets = ceux de plus de 100 ms, duree_s ; null : pas de film, ou dans la page.',
  'chargement.programmes_prets : au bout de combien de ms un quart, la moitié, les trois quarts puis tous les programmes de la carte graphique étaient prêts (quelques ms : ils étaient déjà sur le disque). avance : les programmes écrits derrière les menus avant le départ (programmes = combien, ms = en combien de temps, donnes = combien cette sortie en a trouvé, pires = les plus longs ; null : aucun). compression : photos compressées par la carte à leur arrivée, leur mémoire avant → après ; « carte sans ces formats » : gardées telles quelles.',
  'sessions.parties : pour chaque partie du travail, moyenne par image, pire et temps perdu dans les ralentissements. secondes.etat : 1 pause, 2 fenêtre cachée, 4 démarrage ; secondes.ralentis : images lentes, même celles qui ont été laissées de côté ensuite (voir ecartes).',
  `causes possibles : ${Object.keys(CAUSES).join(', ')}.`,
  'Les parties, et où les trouver dans src/renderer/js :',
  ...Object.entries(PARTIES).map(([k, p]) => `- ${k} (${p[0]})${placeOf(k) ? ` : ${placeOf(k)}` : ''}`),
];

// The positions in the code that the report talks about: errors, then the
// scripts that took the most time. Only those of this version: the others can
// only be found in the version they come from.
export function places(docs, journal, version, ecrans = []) {
  const by = new Map();
  const add = (ou, weight) => (String(ou || '').match(/\bapp\.js:\d+(?::\d+)?/g) || []).slice(0, 3).forEach((p, i) => by.set(p, (by.get(p) || 0) + weight / (i + 1)));
  for (const e of journal.erreurs || []) if (e.version === version) add(e.ou, 1e6 * e.n);
  for (const g of journal.gels || []) if (g.version === version) for (const s of g.scripts || []) add(s.ou, s.ms);
  for (const d of docs) if (d.meta.version === version) for (const e of d.ralentis) for (const s of e.scripts || []) add(s.ou, s.ms);
  for (const d of ecrans) if (d.version === version) for (const x of Object.values(d.ecrans)) for (const box of [x.images.fonctions, x.ouvertures.travail]) for (const [k, t] of Object.entries(box)) add(k, t[1]);
  return [...by].sort((a, b) => b[1] - a[1]).slice(0, 300).map(([p]) => p);
}

// The places of the scripts get the name of their function: « app.js:5655536 go »
// -> « app.js:5655536 Slices.go ». noms: { place: name }, see perf:code in main.
function withNames(v, noms) {
  const named = (t) => t.replace(/\bapp\.js:\d+\b(?!:)(?: [\w$.#]+(?= \(|$))?/g, (m) => {
    const place = m.split(' ')[0];
    return noms[place] ? `${place} ${noms[place]}` : m;
  });
  if (typeof v === 'string') return v.startsWith('app.js:') || v.includes(' app.js:') ? named(v) : v;
  if (Array.isArray(v)) return v.map((x) => withNames(x, noms));
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.startsWith('app.js:') ? named(k) : k, withNames(x, noms)])) : v;
}

// docs: whole sessions; journal: { gels, erreurs }; words: names to take out;
// code: what the main process says of places(); seule: one ride only, on purpose.
export function buildReport(docs, { machine, card, settings, journal, ecrans = [], words = [], version, code = null, seule = false, now = new Date() }) {
  const metas = docs.map((d) => d.meta), noms = (code && code.noms) || {};
  const head = {
    rapport: `CycloSim 3D · ${TAB}`,
    format: 2, // (2: with the screens; the rest was only added since)
    fait_le: now.toISOString(),
    resume: summaryLines(metas, { machine, card, settings, version, words, ecrans, journal, seule, now }),
    contient: { choix: seule ? 'une seule sortie' : 'tout', ...contents(metas, { ecrans, journal, seule }) },
    comment_lire: [...HOW, ...(seule ? [] : SCREENS_HOW)],
    ordinateur: { ...machine, ...(machine.programmes ? { programmes: deep(machine.programmes, words) } : {}), carte: card, avertissements: warnings(machine, card, settings).map((w) => w.title) },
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
    ...(seule ? {} : {
      gels_hors_3d: withNames((journal.gels || []).map((g) => ({ ...g, ...(g.scripts ? { scripts: scriptsJson(g.scripts, words) } : {}) })), noms),
      ecrans: deep(withNames(screensBlock(ecrans, words), noms), words),
    }),
    erreurs: (journal.erreurs || []).map((e) => ({ ...e, texte: cut(clean(e.texte, words), 500), ou: cut(clean(e.ou, words), 900) })),
    ...(code ? { code: { ...code, noms: undefined } } : {}),
  };
  // Everything is kept when it fits. If not, only the rides get shorter, and the
  // oldest ones first: their lines of figures second by second, then their
  // lightest slowdowns. The tabs, the functions and the calls stay whole.
  const some = (o) => Object.entries(o).filter(([, x]) => x !== undefined).map(([k, x]) => ` ${JSON.stringify(k)}: ${pretty(x, ' ')}`).join(',\n');
  const before = some(head), after = some(notes);
  let left = MAX_BYTES - size(before) - size(after) - 1000, room = 90000; // (room: lines of figures)
  const list = docs.map((doc) => ({ doc, step: 1, events: 400 })), old = list.slice().sort((a, b) => String(a.doc.meta.debut).localeCompare(String(b.doc.meta.debut)));
  for (const x of old.slice().reverse()) {
    const n = x.doc.lignes.length;
    x.step = Math.max(1, Math.ceil(n / Math.max(600, room)));
    room -= n / x.step;
  }
  const write = (x) => {
    if (x.size) left += x.size;
    x.text = pretty(sessionJson(x.doc, x.step, x.events, words), '  ');
    left -= x.size = size(x.text) + 5;
  };
  list.forEach(write);
  // [longest step (s), most slowdowns], for all of them in turn
  for (const [step, events] of [[5, 400], [15, 400], [60, 400], [60, 150], [60, 60], [300, 25], [900, 10]]) {
    for (const x of old) {
      if (left >= 0) break;
      if (x.step >= step && x.events <= events) continue;
      x.step = Math.max(x.step, step);
      x.events = Math.min(x.events, events);
      write(x);
    }
  }
  const text = `{\n${before},\n "sessions": ${list.length ? `[\n${list.map((x) => '  ' + x.text).join(',\n')}\n ]` : '[]'},\n${after}\n}`;
  return { name: `cyclosim-performances-${local(now)}${seule ? '-une-sortie' : ''}.json`, text };
}

const size = (t) => new TextEncoder().encode(t).length;
const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// More than a line, for sure (seen without writing it: a ride has thousands of
// lines, and they are in a list, which is in a ride, which is in a list).
const long = (v) => Array.isArray(v) ? v.length > 64 && typeof v[0] !== 'number' : !!v && typeof v === 'object' && Object.values(v).some((x) => x && typeof x === 'object' && long(x));

// JSON on lines that can be read: what is short stays on one line.
export function pretty(v, pad = '') {
  const flat = long(v) ? '' : JSON.stringify(v);
  if (flat === undefined) return 'null';
  if (v === null || typeof v !== 'object' || (flat && flat.length < 130)) return flat;
  const more = pad + ' ';
  if (Array.isArray(v)) {
    // (a line of figures is one line, whatever its length)
    if (v.every((x) => x === null || typeof x !== 'object') && typeof v[0] === 'number') return flat;
    return `[\n${v.map((x) => more + pretty(x, more)).join(',\n')}\n${pad}]`;
  }
  return `{\n${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${more}${JSON.stringify(k)}: ${pretty(x, more)}`).join(',\n')}\n${pad}}`;
}
