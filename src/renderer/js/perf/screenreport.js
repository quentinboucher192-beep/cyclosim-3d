// The watch of the screens put into words: how fast each screen is, what slows
// it down, and the same thing for the report and for the short summary.
import { quantile, tenth } from './dist.js';
import { joinDays, KEEP, MEMOIRE } from './days.js';
import { waits } from './calls.js';
import { hide } from './clean.js';
import { TAB } from './causes.js';
import { culprit } from './stacks.js';
import { fmtNum } from '../ui/format.js';

export const SCREENS = {
  demarrage: 'Ouverture de l’application', home: 'Accueil', routes: 'Parcours', gpxmap: 'Carte GPX', workouts: 'Séances', plan: 'Mon plan', devices: 'Appareils', history: 'Historique', stats: 'Statistiques',
  progress: 'Progression', palmares: 'Palmarès', mymap: 'Ma carte', segments: 'Segments', friends: 'Clans', profile: 'Profil', perf: TAB, settings: 'Réglages', sortie: 'Démarrage d’une sortie', bilan: 'Fin d’une sortie', replay: 'Démarrage d’un replay', apercu: 'Démarrage d’un aperçu',
  // the dialogs
  comparer: 'Comparer deux sorties',
  nouveautes: 'Quoi de neuf ?', recherche: 'Recherche',
  'voyage-choix': 'Choix d’un grand voyage', voyage: 'Le grand voyage',
  'sortie-reglages': 'Réglages d’une sortie', 'sortie-detail': 'Détail d’une sortie', 'sortie-correction': 'Correction d’une sortie',
  'parcours-detail': 'Détail d’un parcours', relief: 'Relief et photos d’un parcours', 'seance-editeur': 'Éditeur de séance', 'seance-mesure': 'Séance sur mesure',
  'segment-editeur': 'Éditeur de segment', 'portion-editeur': 'Éditeur de portion', 'portion-coupe': 'Coupe d’une portion', 'dossier-nom': 'Nom d’un dossier', 'dossier-deplacer': 'Déplacement vers un dossier', 'appareils-choix': 'Choix d’un appareil', 'appareils-test': 'Test de résistance', 'strava-import': 'Import Strava', 'video-export': 'Export vidéo', 'groupe-partage': 'Partage d’un parcours', 'groupe-parcours': 'Classements d’un parcours',
};
export const screenName = (id) => SCREENS[id] || 'Autre fenêtre';

// What the calls to the main process bring, in plain words.
const BRINGS = {
  'routes:list': 'la liste des parcours', 'routes:get': 'le tracé des parcours', 'rides:list': 'la liste des sorties', 'rides:get': 'les sorties en entier',
  'workouts:list': 'la liste des séances', 'workouts:get': 'les séances', 'segments:list': 'la liste des segments', 'segments:get': 'les segments',
  'settings:get': 'les réglages', 'settings:set': 'les réglages', 'app:info': 'la version du logiciel', 'updates:state': 'l’état des mises à jour', 'strava:status': 'le compte Strava',
  'perf:machine': 'le matériel de l’ordinateur', 'perf:list': 'les mesures des sorties', 'perf:get': 'les mesures des sorties', 'perf:journal': 'le relevé des blocages', 'perf:days': 'les temps des écrans',
};
const GROUPS = { routes: 'les parcours', folders: 'les dossiers', views: 'les petites cartes des parcours', rides: 'les sorties', workouts: 'les séances', segments: 'les segments', tiles: 'les cartes téléchargées', music: 'les musiques', perf: 'les mesures', settings: 'les réglages', photos: 'les photos des sorties', towns: 'les communes', voice: 'les commandes vocales', roads: 'les routes de la carte', cloud: 'le groupe d’amis' };
const brings = (name) => BRINGS[name] || GROUPS[name.split(':')[0]] || 'des fichiers';

// 0: fast, 1: a little slow, 2: slow
export const PACE = [{ nom: 'Rapide', cls: 's1' }, { nom: 'Un peu lent', cls: 's3' }, { nom: 'Lent', cls: 's4' }];
// The limits between them. vu: until the content is seen, fin: until all of it
// is there, clics: the slowest answers, tard: part of the pictures of a
// scrolling that are late, quitter: from the click until the next screen can
// start, depart: the start of the application (ms)
const LIMITS = { vu: [400, 1000], fin: [1000, 2500], clics: [200, 500], tard: [0.1, 0.25], quitter: [300, 1000], depart: [5000, 10000] };
const FEW = { clics: 3, images: 20, garde: 6, repos: 2 }; // too few to judge

// 0,18 s, 1,2 s, 34 s
export const s = (ms) => `${fmtNum(ms / 1000, ms < 995 ? 2 : ms < 9950 ? 1 : 0).replace(/,0+$/, '')} s`;
const times = (n, one, many = one + 's') => `${fmtNum(n)} ${n > 1 ? many : one}`;

// The days of one version put together, the most recent version first.
export function byVersion(days) {
  const out = [];
  for (const d of days.slice().sort((a, b) => a.jour.localeCompare(b.jour))) {
    if (!d || !d.ecrans) continue;
    const v = out.find((x) => x.version === d.version);
    if (v) {
      v.sum = joinDays({ ...v.sum, memoire: [] }, d); // (the memory: of the last day)
      v.au = d.jour;
      v.jours++;
    } else out.push({ version: d.version, sum: d, du: d.jour, au: d.jour, jours: 1 });
  }
  return out.sort((a, b) => b.au.localeCompare(a.au) || out.indexOf(b) - out.indexOf(a));
}

// The usual time: the median, or the average of the first two.
const usual = (d) => (d.n ? Math.round(d.n < 3 ? d.total / d.n : quantile(d, 0.5)) : 0);
const average = ([n, ms]) => (n ? Math.round(ms / n) : 0);
// The openings that tell what is usual: not the first one since the start of
// the application, unless there is nothing else.
const usualOnes = (o) => (o.suivantes.fin.n ? o.suivantes : o.premieres);

// ------------------------------------------- which function took the time ---
// The chains of calls of one opening, on average: [[chain, ms], …]
const openingChains = (x) => {
  const o = x.ouvertures, n = o.releves || 0;
  return n ? Object.entries(o.piles).map(([k, t]) => [k, Math.round(t[1] / n)]).filter((c) => c[1] >= 5).sort((a, b) => b[1] - a[1]) : [];
};
const named = (list, words) => (list || []).map(([k, ...v]) => [hide(k, words), ...v]);
const worstFirst = (x) => x.blocages.slice().sort((a, b) => b.ms - a.ms);
// What was being done during a freeze, in words.
const WHEN = { ouverture: 'pendant l’ouverture', clic: 'après un clic', touche: 'après une touche', 'défilement': 'pendant le défilement', 'sans geste': 'sans que rien soit touché' };
export const whenOf = (b) => WHEN[b.pendant] || 'on ne sait quand';

// The figures of one screen, as they are shown and judged.
export function figures(x) {
  const o = x.ouvertures, c = x.clics, m = x.memoire, d = x.defile, under = Math.max(0, c.n - c.d.n), n = c.d.n + under, r = m.repos;
  const ms = (dist, q, u = 0) => Math.round(quantile(dist, q, u));
  const { premieres: first, suivantes: later } = o, main = usualOnes(o), worst = (k) => Math.round(Math.max(first[k].pire, later[k].pire));
  const out = {
    ouvertures: first.fin.n + later.fin.n,
    vu: { habituel: usual(main.vu.n ? main.vu : later.vu), pire: worst('vu') },
    fin: { habituel: usual(main.fin), pire: worst('fin') },
    premiere: { n: first.fin.n, habituel: usual(first.fin), seule: !later.fin.n },
    abandons: { n: o.abandons[0], moyen: average(o.abandons) },
    // (the answers under 16 ms are not timed: 16 is the most they took)
    clics: { n, habituel: n ? Math.max(16, ms(c.d, 0.5, under)) : 0, lent: n ? Math.max(16, ms(c.d, n < 10 ? 0.75 : 0.95, under)) : 0, pire: n ? Math.max(16, Math.round(c.d.pire)) : 0, lents: c.lents },
    // (the late pictures that show: a fast screen has shorter ones)
    defile: { images: Math.round(d.images), tard: d.images ? d.saccades / d.images : 0, pire: Math.round(d.pire) },
    quitter: average(x.quitter),
    memoire: Math.round(quantile(m.page.n ? m.page : m.tas, 0.5)),
    elements: m.elements[2],
    repos: r.n ? { n: r.n, processeur: Math.round((r.page + r.graphique + r.principal) / r.n), images: Math.round(r.images / r.n), css: Math.round(r.css / r.n) } : null,
    garde: 0,
  };
  // What a visit leaves in the memory: said only when it cannot be chance.
  const [k, sum, squares] = m.garde, mean = k ? sum / k : 0, error = k ? Math.sqrt(Math.max(0, squares / k - mean * mean) / k) : 0;
  if (k >= FEW.garde && mean >= 3 && mean > 3 * error) out.garde = Math.round(mean);
  return out;
}

const level = (v, [a, b]) => (v > b ? 2 : v > a ? 1 : 0);

// The part of its time that an opening spends on each thing, on average (0 to 1).
function shares(set) {
  const n = set.fin.n || 1, out = { appels: set.appels / n, calcul: set.calcul / n, dessin: set.dessin / n };
  return { ...out, affichage: Math.max(0, 1 - out.appels - out.calcul - out.dessin) };
}
const PARTS = { appels: 'lecture des fichiers', calcul: 'calculs', dessin: 'mise en page', affichage: 'attente de l’image' };
const pc = (v) => `${Math.round(v * 100)} %`;

// Why the openings take this long.
function openingCause(x, f) {
  const o = x.ouvertures, n = f.ouvertures, parts = Object.entries(shares(usualOnes(o))).sort((a, b) => b[1] - a[1]);
  const [main, share] = parts[0], took = `${pc(share)} du temps`;
  if (share < 0.4) return `pour plusieurs raisons : ${parts.slice(0, 3).map(([k, v]) => `${PARTS[k]} ${pc(v)}`).join(', ')}`;
  const work = Object.entries(o.travail).sort((a, b) => b[1][1] - a[1][1]), isCall = (k) => /^[a-z]+:[A-Za-z]+$/.test(k);
  if (main === 'appels') {
    const t = work.find(([k]) => isCall(k) && !waits(k)), reads = t ? Math.round(t[1][0] / n) : 0;
    return `surtout pour lire ${t ? brings(t[0]) : 'des fichiers'} (${reads > 1 ? `${times(reads, 'lecture')}${n > 1 ? ' en moyenne' : ''}, ` : ''}${took})`;
  }
  if (main === 'calcul') {
    const t = work.find(([k]) => k.startsWith('après ')), sum = work.reduce((a, [k, w]) => a + (isCall(k) ? 0 : w[1]), 0);
    return `surtout pour des calculs${t && t[1][1] > sum / 2 ? ` après avoir lu ${brings(t[0].slice(6))}` : ''} (${took})`;
  }
  if (main === 'dessin') return `surtout pour mettre la page en forme${f.elements > 3000 ? `, avec ${fmtNum(f.elements)} éléments à placer` : ''} (${took})`;
  return `surtout pour attendre l’affichage de l’image : l’ordinateur ou la carte graphique était occupé (${took})`;
}

function judge(id, x) {
  const f = figures(x), why = []; // [level, how far over the limit, text]
  const add = (v, limits, text) => {
    const l = level(v, limits);
    if (l) why.push([l, v / limits[0], text]);
    return v / limits[0];
  };
  let over = 0;
  if (f.ouvertures) {
    const seen = level(f.vu.habituel, LIMITS.vu), late = level(f.fin.habituel, LIMITS.fin), { premiere: first } = f, once = first.seule ? ' la première fois' : '';
    over = Math.max(over, f.vu.habituel / LIMITS.vu[0], f.fin.habituel / LIMITS.fin[0]);
    if (seen >= late && seen) why.push([seen, f.vu.habituel / LIMITS.vu[0], `S’ouvre en ${s(f.fin.habituel)}${once}, ${openingCause(x, f)}.`]);
    else if (late) why.push([late, f.fin.habituel / LIMITS.fin[0], f.vu.habituel < f.fin.habituel * 0.6 ? `S’affiche en ${s(f.vu.habituel)}${once}, mais n’a fini qu’au bout de ${s(f.fin.habituel)}, ${openingCause(x, f)}.` : `S’ouvre en ${s(f.fin.habituel)}${once}, ${openingCause(x, f)}.`]);
    // (once for each start of the application: never worse than a little slow)
    if (!first.seule && first.habituel > LIMITS.fin[0] && first.habituel > 2 * f.fin.habituel) why.push([1, 1, `La première fois après le démarrage du logiciel, il faut ${s(first.habituel)} au lieu de ${s(f.fin.habituel)}.`]);
  }
  // (left while it was still loading: it takes longer than that)
  if (f.abandons.moyen > LIMITS.fin[0] && f.abandons.moyen > f.fin.habituel) over = Math.max(over, add(f.abandons.moyen, LIMITS.fin, `Quitté avant la fin ${times(f.abandons.n, 'fois', 'fois')}, après ${s(f.abandons.moyen)} d’attente${f.abandons.n > 1 ? ' en moyenne' : ''}.`));
  if (f.clics.n >= FEW.clics) over = Math.max(over, add(f.clics.lent, LIMITS.clics, `Répond tard aux clics et aux touches : ${s(f.clics.lent)} pour les plus lents, ${times(f.clics.lents, 'attente')} de plus de 0,2 s sur ${fmtNum(f.clics.n)}.`));
  if (f.defile.images >= FEW.images) over = Math.max(over, add(f.defile.tard, LIMITS.tard, `Défile par à-coups : ${f.defile.tard > 0.4 ? `${Math.round(f.defile.tard * 100)} % des images arrivent` : `une image sur ${Math.round(1 / f.defile.tard)} arrive`} en retard, jusqu’à ${s(f.defile.pire)}.`));
  over = Math.max(over, add(f.quitter, LIMITS.quitter, `Long à quitter : l’écran suivant doit attendre ${s(f.quitter)}${x.quitter[0] > 1 ? ' en moyenne' : ''}.`));
  why.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const notes = why.slice(0, 2).map((w) => w[2]);
  // (not slow, but worth knowing)
  if (f.repos && f.repos.n >= FEW.repos && (f.repos.images >= 20 || f.repos.processeur >= 20)) notes.push(`Travaille même quand rien ne bouge : ${f.repos.images >= 20 ? `${times(f.repos.images, 'image')} par seconde, ` : ''}${f.repos.processeur} % d’un cœur du processeur.`);
  if (f.garde) notes.push(`Garde environ ${f.garde} Mo de mémoire après chaque visite.`);
  return { id, nom: screenName(id), ...f, note: why.length ? why[0][0] : 0, over, causes: notes, fonction: culprit(openingChains(x)), blocages: worstFirst(x) };
}

const STEPS = { programme: 'le lancement du programme', fenetre: 'la création de la fenêtre', code: 'le chargement de l’application', lecture: 'la lecture du logiciel et sa préparation par le moteur', execution: 'la mise en route du logiciel', reglages: 'la lecture des réglages', ecran: 'l’affichage du premier écran' };
function judgeStart(sum) {
  const d = sum.demarrage, n = d.d.n;
  if (!n) return null;
  const ms = usual(d.d), note = level(ms, LIMITS.depart), [k, step] = Object.entries(d.etapes).sort((a, b) => b[1] - a[1])[0] || [];
  return {
    id: 'demarrage', nom: SCREENS.demarrage, ouvertures: n, vu: { habituel: ms, pire: Math.round(d.d.pire) }, fin: { habituel: ms, pire: Math.round(d.d.pire) },
    abandons: { n: 0 }, clics: { n: 0 }, defile: { images: 0 }, memoire: 0, note, over: ms / LIMITS.depart[0], fonction: null, blocages: sum.ecrans.demarrage ? worstFirst(sum.ecrans.demarrage) : [],
    causes: note && STEPS[k] ? [`Le plus long est ${STEPS[k]} : ${s(step / n)} en moyenne.`] : [],
  };
}

// One line for each screen, the slowest first.
export function screenRows(sum) {
  const used = (x) => x.ouvertures.premieres.fin.n || x.ouvertures.suivantes.fin.n || x.ouvertures.abandons[0] || x.clics.n || x.defile.images;
  const rows = Object.entries(sum.ecrans).filter(([id, x]) => id !== 'demarrage' && used(x)).map(([id, x]) => judge(id, x));
  const start = judgeStart(sum);
  if (start) rows.push(start);
  return rows.sort((a, b) => b.note - a.note || b.over - a.over);
}

// ------------------------------------------------------------- the report ---
const triple = ([n, ms, pire]) => ({ n, ms: Math.round(ms), pire_ms: Math.round(pire) });
// (words: names of the rider; those of the code are what is wanted here)
const listed = (o, words) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1][1] - a[1][1]).map(([k, t]) => [hide(k, words), triple(t)]));
// (the main process knows two of the groups by another name)
const CHANNEL = { 'app:toggleFullscreen': 'win:fullscreen', 'app:setSoftwareRendering': 'app:softwareRendering' };
const channel = (name) => CHANNEL[name] || name.replace(/^updates:/, 'update:');

function openingsBlock(set) {
  const ms = Math.round;
  return { n: set.fin.n, habituel_ms: usual(set.fin), pire_ms: ms(set.fin.pire), contenu_vu_habituel_ms: usual(set.vu), contenu_vu_pire_ms: ms(set.vu.pire), parts_pc: Object.fromEntries(Object.entries(shares(set)).map(([k, v]) => [k, set.fin.n ? ms(v * 100) : 0])) };
}

// The functions that ran while this screen was in use (stacks.js), in ms.
// (only the longest of each kind are kept: one can be missing in the other list)
function ranBlock(f, words) {
  if (!(f.ms > 0)) return null;
  const list = (box, n) => named(Object.entries(box).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => [k, Math.round(f.propre[k] || 0), Math.round(Math.max(f.total[k] || 0, f.propre[k] || 0))]).filter((r) => r[1] || r[2]), words);
  return { releve_s: tenth(f.ms / 1000), sans_fonction_pc: tenth((100 * f.vide) / f.ms), propre: list(f.propre, 25), total: list(f.total, 25) };
}
const freezeBlock = ({ pile, commande, ...b }, words) => ({ ...b, ...(commande ? { commande: hide(commande, words) } : {}), ...(pile && pile.length ? { pile: named(pile, words) } : {}) });

function screenBlock(x, row, words) {
  const o = x.ouvertures, n = row.ouvertures || 1, c = x.clics, i = x.images, d = x.defile, m = x.memoire, r = m.repos, ms = (v) => Math.round(v);
  return {
    verdict: PACE[row.note].nom.toLowerCase(),
    ...(row.causes.length ? { causes: row.causes } : {}),
    affiche_min: tenth(x.affiche_s / 60),
    ouvertures: {
      n: row.ouvertures, premieres: openingsBlock(o.premieres), suivantes: openingsBlock(o.suivantes), quittees_avant_la_fin: triple(o.abandons),
      avant_en_moyenne: { attente_ms: ms(o.attente / n), fermeture_ms: ms(o.fermeture / n) },
      travail: listed(o.travail, words),
      ...(o.releves ? { releves: o.releves, pile: named(openingChains(x), words) } : {}),
      pire: o.pire ? { ...o.pire, ...(o.pire.pile ? { pile: named(o.pire.pile, words) } : {}) } : null,
    },
    blocages: row.blocages.map((b) => freezeBlock(b, words)),
    fonctions: ranBlock(x.fonctions, words),
    quitter: triple(x.quitter),
    clics: { n: row.clics.n, habituel_ms: row.clics.habituel, lent_ms: row.clics.lent, pire_ms: row.clics.pire, plus_de_200_ms: c.lents, commandes: Object.fromEntries(Object.entries(c.commandes).sort((a, b) => b[1][2] - a[1][2]).map(([k, t]) => [hide(k, words), { ...triple(t), attente_ms: t[3], calcul_ms: t[4], affichage_ms: t[5] }])) },
    images_longues: { n: i.n, bloque_ms: ms(i.bloque), pire_ms: ms(i.pire), fonctions: listed(i.fonctions, words) },
    defilement: { mouvements: d.fois, secondes: tenth(d.ms / 1000), images: ms(d.images), en_retard: ms(d.tard), saccades: ms(d.saccades), perdu_ms: ms(d.perdu), pire_ms: ms(d.pire) },
    appels: Object.fromEntries(Object.entries(x.appels).sort((a, b) => b[1][1] - a[1][1]).map(([k, t]) => {
      const p = x.principal[channel(k)];
      // (until its answer was ready in the main process: the disk, the queue of the files; the rest: on the way)
      const whole = p && p.length > 4 && !waits(k) ? { disque_ms: tenth(Math.max(0, p[3] - p[1])), disque_pire_ms: tenth(p[4]), trajet_ms: tenth(Math.max(0, t[1] - p[3])) } : {};
      return [k, { ...triple(t), ...(p ? { principal_ms: tenth(p[1]), principal_pire_ms: tenth(p[2]) } : {}), ...whole, ...(waits(k) ? { attend: 'l’utilisateur ou internet' } : {}) }];
    })),
    memoire: {
      page_mo: ms(quantile(m.page, 0.5)), page_pire_mo: ms(m.page.pire), tas_mo: ms(quantile(m.tas, 0.5)), tas_pire_mo: ms(m.tas.pire), elements: m.elements[0] ? ms(m.elements[1] / m.elements[0]) : 0, elements_max: m.elements[2],
      garde_par_visite_mo: m.garde[0] ? tenth(m.garde[1] / m.garde[0]) : null, visites: m.garde[0],
      au_repos: r.n ? { releves: r.n, page_pc: tenth(r.page / r.n), graphique_pc: tenth(r.graphique / r.n), principal_pc: tenth(r.principal / r.n), images_s: ms(r.images / r.n), animations_css: tenth(r.css / r.n) } : null,
    },
  };
}

export const SCREENS_HOW = [
  'ecrans : tous les écrans du logiciel, mesurés tant qu’il est ouvert (les sorties et les replays sont dans sessions). Un bloc par version, sur 14 jours au plus. tableau : par identifiant d’écran, du plus lent au plus rapide ; les fenêtres au-dessus des onglets ont leur propre ligne.',
  'ouvertures : du clic (une fois l’écran d’avant fermé) jusqu’à la deuxième image qui suit la fin de render() ; contenu_vu : jusqu’à ce que le contenu soit à l’écran, sans l’animation d’attente. premieres : la première de cet écran depuis le démarrage du logiciel ; suivantes : les autres. parts_pc : ce que fait la page pendant ce temps, chaque ouverture comptant autant : attendre au moins un appel sans rien faire d’autre, calculer (tâches de 50 ms et plus), mettre en page et dessiner, attendre l’affichage. avant : ce qui a précédé, en plus : le clic qui attend son tour, puis la fermeture de l’écran d’avant. quittees_avant_la_fin : ms = temps attendu. travail : appels et fonctions, « après x:y » = ce qui suit la réponse de cet appel. quitter : du clic sur un autre écran jusqu’au moment où celui-ci peut commencer.',
  'clics : clics et touches, du geste à l’image suivante (moins de 16 ms : comptés 16) ; lent_ms : 95 sur 100 sont plus rapides (75 sur 100 sous 10 clics) ; commandes : celles de 100 ms et plus, nommées par leur code.',
  'images_longues : plus de 50 ms. fonctions : position dans app.js de cette version, puis ce qui l’a appelée. defilement : pendant les mouvements seulement ; en_retard : plus de 1,5 fois la durée d’une image de l’écran ; saccades : plus de 25 ms, cela se voit. appels : attente vue de la page, sans le temps où elle était elle-même occupée ; principal : temps où cet appel a bloqué le processus principal ; disque : ce qu’il y a attendu ensuite (disque, file des lectures ; disque_pire : le plus long, en tout) ; trajet : le reste de l’attente (file du processus principal, envoi des données, page occupée).',
  'blocages : les 12 plus longs de chaque écran, à partir de 100 ms, du plus long au plus court : ce que l’utilisateur a senti. pendant : ce qui se passait (ouverture, clic, touche, défilement, sans geste), commande : ce qui a été touché, apres_ms : combien de temps avant, reponse_ms : du geste à l’image suivante. pile : les fonctions en cours, comme ralentis.pile des sorties : [chaîne d’appels, ms], la première appelle la suivante. hors_script = ms sans aucune fonction ; sans_releve = ms où rien n’était regardé.',
  'ouvertures.pile : les chaînes d’appels d’une ouverture, en ms par ouverture (moyenne sur « releves » ouvertures) ; ouvertures.pire.pile : celles de la plus longue. fonctions : [nom, ms propre, ms en tout] pendant releve_s secondes regardées (l’écran n’est regardé que quand il se passe quelque chose, et quelques secondes après) ; propre = la fonction elle-même, total = avec celles qu’elle appelle ; sans_fonction_pc : part de ce temps sans aucune fonction. Un nom comme routes.js:341 est une fonction sans nom, à cette ligne de src/renderer/js.',
  'gels_hors_3d : les mêmes blocages à partir de 200 ms, un par un et pour toutes les versions, dans l’ordre où ils sont arrivés (les derniers seulement) : ecran, depuis_s = secondes depuis son ouverture, scripts = ce que le navigateur en dit, pile comme ci-dessus (rien avant la version 1.6.0).',
  'memoire : processus de la page et tas JavaScript (médianes) ; garde_par_visite : mémoire en plus après avoir quitté l’écran, parlante seulement sur beaucoup de visites. au_repos : sans aucun geste depuis le relevé précédent ; _pc = % d’un cœur ; images_s : images demandées par seconde.',
];

// days: the documents of days.js; words: names to take out
export function screensBlock(days, words = []) {
  return byVersion(days).map((v) => {
    const { sum } = v, d = sum.demarrage, n = d.d.n, rows = screenRows(sum), started = sum.ecrans.demarrage;
    return {
      version: v.version, du: v.du, au: v.au, jours: v.jours, ouvert_min: Math.round(sum.ouvert_s / 60), ecran_hz: sum.hz,
      demarrage: n ? { n, habituel_ms: usual(d.d), pire_ms: Math.round(d.d.pire), etapes_moyennes_ms: Object.fromEntries(Object.entries(d.etapes).map(([k, t]) => [k, Math.round(t / n)])), pire: d.pire, ...(started ? { appels: listed(started.appels, words), blocages: worstFirst(started).map((b) => freezeBlock(b, words)), fonctions: ranBlock(started.fonctions, words) } : {}) } : null,
      tableau: Object.fromEntries(rows.filter((r) => r.id !== 'demarrage').map((r) => [r.id, screenBlock(sum.ecrans[r.id], r, words)])),
      memoire_du_dernier_jour: { colonnes: MEMOIRE, lignes: sum.memoire },
      outil: {
        ms: Math.round(sum.outil.ms), appels: sum.outil.n, pire_ms: sum.outil.pire, par_minute_ms: sum.ouvert_s > 60 ? tenth(sum.outil.ms / (sum.ouvert_s / 60)) : null, ecrit_ko: Math.round(sum.outil.octets / 1024),
        // (reading which functions ran)
        regards: { lectures: sum.outil.regards, ms: Math.round(sum.outil.regards_ms), pire_ms: sum.outil.regards_pire, vu_s: Math.round(sum.outil.vu_s) },
      },
    };
  });
}

// The function that took the time of a freeze, or of an opening.
const inside = (c) => (c && c.ms >= 20 ? `dans ${c.nom} ${fmtNum(c.ms)} ms` : '');
const FROZEN = 200; // (ms) a screen that froze that long has its line, even if it is fast

// A line for each screen that is slow or that froze, for the short summary.
export function screensLines(days) {
  const v = byVersion(days)[0];
  if (!v) return [];
  const rows = screenRows(v.sum), slow = rows.filter((r) => r.note), fast = rows.length - slow.length;
  if (!rows.length) return [];
  const worst = (r) => (r.blocages[0] ? r.blocages[0].ms : 0), told = rows.filter((r) => r.note || worst(r) >= FROZEN), { tabs } = screenCount([v.sum]);
  const line = (r) => {
    const cause = (r.causes[0] || '').replace(/\.$/, ''), said = /^S’(?:ouvre|affiche) /.test(cause), b = r.blocages[0], n = r.blocages.length, out = [];
    if (r.note) out.push(PACE[r.note].nom.toLowerCase());
    // (the opening: what the cause says of it, or its time)
    const opened = said ? cause : r.ouvertures ? `ouverture ${s(r.fin.habituel)}` : '';
    if (opened) out.push(`${opened}${r.fin.pire > r.fin.habituel * 1.3 ? `, au pire ${s(r.fin.pire)}` : ''}${inside(r.fonction) ? ` ; ${inside(r.fonction)}` : ''}`);
    if (cause && !said) out.push(cause);
    if (b) out.push(`${n > 1 ? `${n}${n >= KEEP.blocages ? ' blocages ou plus' : ' blocages'}, le plus long` : 'un blocage'} de ${s(b.ms)} ${whenOf(b)}${b.commande ? ` (${b.commande})` : ''}${inside(culprit(b.pile)) ? ` ; ${inside(culprit(b.pile))}` : ''}`);
    return `- ${r.nom} : ${out.map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x)).join('. ')}.`;
  };
  return [
    `Écrans du logiciel, onglets et fenêtres (version ${v.version}, ${times(v.jours, 'jour')}, ${times(tabs, 'onglet')}, ${times(rows.reduce((n, r) => n + (r.id === 'demarrage' ? 0 : r.ouvertures), 0), 'ouverture')}) : ${slow.length ? `${times(slow.length, 'lent ou un peu lent', 'lents ou un peu lents')}, ${times(fast, 'rapide')}` : 'tous rapides'}.`,
    ...told.slice(0, 14).map(line),
  ];
}

// How many tabs, and how many other screens and dialogs, were measured; the
// functions seen in them. sums: documents of days.js.
const TABS = new Set(['home', 'routes', 'gpxmap', 'tiles', 'workouts', 'plan', 'devices', 'history', 'stats', 'progress', 'palmares', 'mymap', 'segments', 'friends', 'profile', 'perf', 'settings']);
export function screenCount(sums) {
  const ids = new Set(), functions = new Set(), freezes = new Set(); // (freezes: their moments)
  for (const d of sums) {
    for (const [id, x] of Object.entries(d.ecrans)) {
      if (id !== 'demarrage') ids.add(id);
      for (const b of x.blocages) freezes.add(b.quand);
      for (const k of [...Object.keys(x.fonctions.propre), ...Object.keys(x.fonctions.total)]) functions.add(k);
    }
  }
  const tabs = [...ids].filter((k) => TABS.has(k)).length;
  return { tabs, others: ids.size - tabs, freezes, functions };
}
