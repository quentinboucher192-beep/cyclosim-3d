// From the figures of a slowdown to its most likely cause, by rules that can
// be explained, and the words for the rider. No access to the page here: the
// same rules run in the tests.
import { fmtDuration, fmtNum } from '../ui/format.js';
import { QUALITES } from './machine.js';

// 0,18 s, 1,2 s, 34 s (one unit everywhere, never cut from its number)
export const fmtMs = (ms) => `${fmtNum(ms / 1000, ms < 995 ? 2 : ms < 9950 ? 1 : 0).replace(/,0+$/, '')}\u00a0s`;
// 45 s, 49 min, 1 h 18 (whole minutes, so that nothing says « 1 h 60 »)
export const fmtLong = (s) => (s < 90 ? `${Math.round(s)} s` : fmtDuration(Math.round(s / 60) * 60)).replace(/ /g, '\u00a0');
export const lower = (t) => t.charAt(0).toLowerCase() + t.slice(1); // (« capteurs Bluetooth »)

// The name of the tab, wherever it is written.
export const TAB = 'Performances logicielles';

// (replaced by a precise sentence when the ride was on battery)
export const CHARGER = ' Sur un portable, branchez le chargeur.';

// The fixed list, for someone who rides and does not program. nom: in the
// tables; quoi: what it is; qualite: what a lower 3D quality brings (nothing
// when it would not help); conseil: what else the rider can do.
export const CAUSES = {
  decor: {
    nom: 'Décor',
    quoi: 'Un nouveau morceau du paysage (terrain, arbres, maisons, routes ou eau) a été construit pendant que vous avanciez.',
    qualite: 'le paysage sera moins étendu et moins fourni',
  },
  photos: {
    nom: 'Photos aériennes',
    quoi: 'Les photos du sol ont été ouvertes, puis posées sur le terrain au fil de la route.',
    qualite: 'il y aura moins de photos à poser',
  },
  materiaux: {
    nom: 'Premier affichage',
    quoi: 'Un élément du décor (eau, feuillage, façade…) est apparu pour la première fois : la carte graphique a dû préparer sa matière. C’est fréquent juste après une mise à jour, puis cela s’estompe.',
    conseil: 'Installez la dernière version du pilote de votre carte graphique : cette préparation sera plus courte.',
  },
  textures: {
    nom: 'Chargement d’images',
    quoi: 'De grandes images ou de gros éléments du décor ont été envoyés à la carte graphique.',
    qualite: 'il y aura moins d’images à envoyer',
  },
  ombres: {
    nom: 'Ombres',
    quoi: 'Les ombres ont été redessinées pour suivre votre avancée.',
    qualite: 'les ombres seront plus simples, et absentes en « Basse »',
  },
  rendu: {
    nom: 'Image trop chargée',
    quoi: 'Beaucoup d’éléments étaient à dessiner en même temps : le processeur a mis trop de temps à préparer l’image.',
    qualite: 'il y aura moins d’éléments à dessiner',
  },
  carte: {
    nom: 'Carte graphique',
    quoi: 'La carte graphique n’a pas fini de dessiner l’image à temps.',
    qualite: 'la carte graphique aura moins de travail',
    conseil: 'Vous pouvez aussi réduire la fenêtre.' + CHARGER,
  },
  affichage: {
    nom: 'Affichage des données',
    quoi: 'La mise à jour des chiffres, du profil ou du plan a pris trop de temps.',
  },
  segments: {
    nom: 'Segments',
    quoi: 'Le suivi de vos segments et des portions du parcours a pris trop de temps.',
  },
  calcul: {
    nom: 'Calculs de la sortie',
    quoi: 'La vitesse, la résistance du home trainer, le mouvement du cycliste ou la caméra ont demandé trop de calculs.',
  },
  son: {
    nom: 'Musique',
    quoi: 'La musique créée en direct a demandé trop de travail au processeur.',
    conseil: 'Essayez une sortie sans musique, ou avec vos propres morceaux.',
  },
  sauvegarde: {
    nom: 'Sauvegarde de la sortie',
    quoi: 'Votre sortie a été enregistrée sur le disque pendant que vous rouliez, pour ne rien perdre en cas de coupure.',
  },
  bluetooth: {
    nom: 'Capteurs Bluetooth',
    quoi: 'Les messages du home trainer et des capteurs ont pris trop de temps.',
  },
  memoire: {
    nom: 'Ménage de la mémoire',
    quoi: 'L’application a libéré la mémoire dont elle ne se servait plus, ce qui l’arrête un instant.',
    conseil: 'Fermez les programmes qui occupent beaucoup de mémoire.',
  },
  application: {
    nom: 'Tâche de l’application',
    quoi: 'L’application faisait autre chose au même moment : lire ou écrire un fichier, par exemple.',
  },
  ordinateur: {
    nom: 'Autres programmes',
    quoi: 'Le processeur était déjà pris par d’autres programmes.',
    conseil: 'Fermez-les avant de rouler : navigateur, téléchargements, analyse antivirus…' + CHARGER,
  },
  saut: {
    nom: 'Changement de lieu',
    quoi: 'Retour au départ du parcours ou déplacement dans le replay : tout le décor a été construit d’un coup.',
    conseil: 'Rien à faire : cette attente est normale.',
  },
  inconnue: {
    nom: 'Cause inconnue',
    quoi: 'Rien de ce que l’application mesure ne l’explique : ce peut être le pilote graphique, un autre programme ou Windows.',
    conseil: 'Mettez à jour le pilote de la carte graphique et fermez les autres programmes.',
  },
};

// What the rider can do about a cause: { text, act }, act: it is done in the
// settings. was: the 3D quality of that ride, now: the present one. short: in a
// list, where the whole story would come back at each line.
export function advice(cause, was, now, short = false) {
  const k = CAUSES[cause] || CAUSES.inconnue, levels = Object.keys(QUALITES), report = 'envoyez le rapport, c’est à corriger dans l’application';
  if (!k.qualite) return { text: k.conseil || `Rien à régler de votre côté : ${report}.` };
  const more = k.conseil ? ' ' + k.conseil : '';
  if (was === 'low') return { text: `La qualité 3D était déjà au plus bas${more ? '.' + more : ` : ${report}.`}` };
  if (levels.indexOf(now) < levels.indexOf(was)) return { text: (short ? 'C’est fait : la qualité 3D a été baissée depuis.' : `La qualité 3D était sur « ${QUALITES[was] || was} », elle est maintenant sur « ${QUALITES[now]} » : votre prochaine sortie dira si cela suffit.`) + more };
  return { text: `Baissez la qualité 3D d’un cran : ${k.qualite}.${more}`, act: true };
}

// The parts of the work (perf.begin), in words, and the cause each one gives.
export const PARTIES = {
  autre: ['reste de l’image', 'calcul'],
  physique: ['physique et home trainer', 'calcul'],
  cycliste: ['mouvement du cycliste', 'calcul'],
  camera: ['caméra', 'calcul'],
  decor: ['suivi du décor', 'decor'],
  tuile: ['terrain', 'decor'],
  horizon: ['horizon lointain', 'decor'],
  arbres: ['arbres', 'decor'],
  batiments: ['bâtiments', 'decor'],
  routes: ['routes voisines', 'decor'],
  herbe: ['herbe', 'decor'],
  pierres: ['pierres', 'decor'],
  eau: ['eau', 'decor'],
  ciel: ['ciel et oiseaux', 'decor'],
  menage: ['décor retiré', 'decor'],
  photo: ['pose des photos', 'photos'],
  lecturePhoto: ['relecture des photos', 'photos'],
  rues: ['nettoyage des photos en ville', 'photos'],
  rendu: ['préparation de l’image', 'rendu'],
  ombres: ['ombres', 'ombres'],
  reflets: ['reflets dans l’eau', 'rendu'],
  shaders: ['matières préparées', 'materiaux'],
  textures: ['images envoyées', 'textures'],
  geometrie: ['volumes envoyés', 'textures'],
  relecture: ['relecture de l’image', 'rendu'],
  chiffres: ['chiffres affichés', 'affichage'],
  cartes: ['profil et plan', 'affichage'],
  incrustation: ['données du replay', 'affichage'],
  segments: ['segments et portions', 'segments'],
  son: ['musique', 'son'],
  sauvegarde: ['sauvegarde', 'sauvegarde'],
  bluetooth: ['Bluetooth', 'bluetooth'],
};
export const partName = (k) => (PARTIES[k] ? PARTIES[k][0] : k);
export const partCause = (k) => (PARTIES[k] ? PARTIES[k][1] : 'decor'); // (new names come from the scenery)
export const causeName = (k) => (CAUSES[k] || CAUSES.inconnue).nom;

const LIGHT = new Set(['calcul', 'affichage', 'segments', 'son', 'bluetooth']);
const SHARE = 0.4; // a cause explains a slowdown when it holds this share of the lost time
const HELD = 250; // a light work can be held up for that long by the other programs (ms)…
const CLEANUP = 1000; // …and by a whole clean-up of the memory

// ev: one slowdown, of one picture or of several in a row (images). All its times
// are sums over these pictures: { perdu, images, parties: [[name, ms, usual ms], …],
//       carteEnPlus: time of the graphics card more than usual, compteurs, and
//       compteursAvant for the pictures before that the card was still drawing,
//       tas: [a few seconds before, after] (MB), menage: the whole memory was cleaned up, page (ms),
//       scripts, scripts_ms, principal: { ms, canal }, charge and autres (%: whole
//       computer, other programs) }
// Returns { cause, sur: measured (true) or only a sign (false), pourquoi }.
export function explain(ev) {
  const need = Math.max(4, ev.perdu * SHARE), n = ev.compteurs || {};
  if (n.sauts) return { cause: 'saut', sur: true, pourquoi: 'changement de lieu' };
  if (n.carteArretee) return { cause: 'carte', sur: true, pourquoi: 'la carte graphique s’est arrêtée puis a redémarré : tout lui est renvoyé' };

  // the work that took longer than usual, by cause
  const sum = {}, what = {}, late = [];
  let all = 0, seen = 0;
  for (const [name, ms, usual] of ev.parties || []) {
    const extra = ms - usual;
    seen += ms;
    if (!(extra > 0.3)) continue;
    const c = partCause(name);
    sum[c] = (sum[c] || 0) + extra;
    all += extra;
    (what[c] = what[c] || []).push([name, extra]);
    late.push([name, extra]);
  }
  let best = null;
  for (const c of Object.keys(sum)) if (best === null || sum[c] > sum[best]) best = c;
  const more = (ms) => `\u00a0+${fmtMs(Math.max(10, ms))}`; // (stays on the line of its word)
  const list = (l, total) => l.sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, ms]) => ms >= total * 0.05).map(([k, ms]) => `${partName(k)}${more(ms)}`).join(', ');
  const measured = (c) => list(what[c], sum[c]);
  // (the memory is emptied by small pieces all the time, in a few thousandths of
  // a second: only a whole clean-up can be felt)
  const [m0, m1] = ev.tas || [0, 0];
  const freed = ev.menage ? `mémoire nettoyée${m0 - m1 >= 1 ? ` : ${Math.round(m0 - m1)}\u00a0Mo libérés` : ''}` : '';
  const busy = isFull(ev.charge, ev.autres) ? `processeur occupé à ${Math.round(ev.charge)}\u00a0%, dont ${Math.round(ev.autres)}\u00a0% par d’autres programmes` : '';
  // A light work that is suddenly long was only waiting: for the memory, or for
  // a processor taken by the other programs.
  const held = (ms, during) => {
    ms /= ev.images || 1;
    const by = freed && ms < CLEANUP ? ['memoire', freed] : busy && ms < HELD ? ['ordinateur', busy] : null;
    return by && { cause: by[0], sur: false, pourquoi: by[1] + (during ? `, pendant : ${during}` : '') };
  };

  // (a script that is none of the parts and that held the page for longer than what
  // the first rules look at: it gives its name, see 4)
  const other = (ev.scripts_ms || 0) - seen, longer = (ms) => other >= need && other > ms && !held(other, '');

  // 1. measured: one kind of work
  // (the picture made smaller or larger to follow the card: its buffers are new)
  const resized = n.taillesImage ? 'taille de l’image ajustée à la carte graphique' : '';
  if (best && sum[best] >= need && !longer(sum[best])) {
    const h = LIGHT.has(best) ? held(sum[best], measured(best)) : null;
    if (h) return h;
    if (best === 'textures' && resized) return { cause: 'carte', sur: true, pourquoi: resized };
    return { cause: best, sur: true, pourquoi: measured(best) };
  }

  // 2. measured: the graphics card (what it was given just before counts too)
  const card = ev.carteEnPlus || 0, given = (k) => (n[k] || 0) + ((ev.compteursAvant || {})[k] || 0);
  if (card >= need && !longer(card)) {
    const why = `carte graphique${more(card)}`;
    if (given('shadersPrepares')) return { cause: 'materiaux', sur: true, pourquoi: why + ', matières nouvelles' };
    if (given('pixelsEnvoyes') > 1e6) return { cause: 'textures', sur: true, pourquoi: why + `, ${mega(given('pixelsEnvoyes'))} millions de pixels envoyés` };
    if (given('ombresLointaines')) return { cause: 'ombres', sur: true, pourquoi: why + ', ombres lointaines refaites' };
    return { cause: 'carte', sur: true, pourquoi: given('taillesImage') ? `${why}, taille de l’image ajustée à la carte graphique` : why };
  }

  // 3. measured: several works that add up, the largest one gives its name
  if (all >= need && !longer(all)) return (LIGHT.has(best) && held(all, list(late, all))) || { cause: best, sur: true, pourquoi: list(late, all) };

  // 4. measured by the browser: a script of the application that is none of the parts
  if (other >= need) {
    const h = held(other, '');
    if (h) return h;
    const radio = (ev.scripts || []).some((s) => /gatt|characteristic/i.test(s.quoi));
    return { cause: radio ? 'bluetooth' : 'application', sur: true, pourquoi: `${radio ? 'message d’un appareil' : 'autre travail de l’application'}${more(other)}${card >= need / 2 ? `, carte graphique${more(card)}` : ''}` };
  }

  // 5. signs: something happened at that moment, without a measured time
  if (n.shadersPrepares) return { cause: 'materiaux', sur: false, pourquoi: `${n.shadersPrepares} matière${n.shadersPrepares > 1 ? 's' : ''} préparée${n.shadersPrepares > 1 ? 's' : ''}` };
  if (resized) return { cause: 'carte', sur: false, pourquoi: resized };
  if (freed) return { cause: 'memoire', sur: false, pourquoi: freed };
  if (n.pixelsEnvoyes > 1e6 || n.octetsGeometrie > 4e6) {
    return { cause: 'textures', sur: false, pourquoi: n.pixelsEnvoyes > 1e6 ? `${mega(n.pixelsEnvoyes)} millions de pixels envoyés` : `${mega(n.octetsGeometrie)}\u00a0Mo de volumes envoyés` };
  }
  // (on a full computer the main process is late like the rest, unless one of
  // its requests is known to have held it)
  const main = ev.principal;
  if (main && main.ms >= need && (main.canal || main.ms >= HELD || !busy)) return { cause: 'application', sur: false, pourquoi: `application occupée pendant ${fmtMs(main.ms)}` };
  if (ev.page >= need) return { cause: 'affichage', sur: false, pourquoi: `mise en page : ${fmtMs(ev.page)}` };
  if (busy) return { cause: 'ordinateur', sur: false, pourquoi: busy + (card >= need / 2 ? `, carte graphique${more(card)}` : '') };
  // two halves of an explanation: the larger one
  if (best && all + Math.max(0, card) >= need) {
    return card > sum[best] ? { cause: 'carte', sur: false, pourquoi: `carte graphique${more(card)}, ${measured(best)}` } : { cause: best, sur: false, pourquoi: measured(best) + (card > 4 ? `, carte graphique${more(card)}` : '') };
  }
  return { cause: 'inconnue', sur: false, pourquoi: '' };
}
const mega = (v) => (v / 1e6).toFixed(v < 1e7 ? 1 : 0).replace('.', ',');

// ------------------------------------------------------------- verdict ---
export const VERDICTS = {
  fluide: { nom: 'Fluide', cls: 's1' },
  acoups: { nom: 'Quelques à-coups', cls: 's3' },
  saccade: { nom: 'Saccadé', cls: 's4' },
  lent: { nom: 'Trop lent pour cette qualité', cls: 's4' },
  court: { nom: 'Trop court pour juger', cls: 's0' },
};
// A computer that is too slow has a low pace all the time; one that jerks has a
// good pace and pictures that stay on the screen. b: figures of a session.
export function verdict(b) {
  if (!b || b.actif < 15) return 'court';
  const perMin = b.ralentissements / (b.actif / 60), lost = b.perdu / (b.actif * 1000), t = troubles(b);
  if (b.mediane < (b.seuil_lent || 36) || b.lent / b.actif > 0.4) return 'lent';
  // (many tiny ones are not jerks: they must also cost some time)
  if (lost >= 0.02 || (perMin >= 4 && lost >= 0.01)) return 'saccade';
  if (perMin >= 0.4 || lost >= 0.002 || b.pire >= 400 || t.lent || t.irregulier) return 'acoups';
  return 'fluide';
}

// What a good average hides, as shares of the ride (0 when it is too little to
// be seen): the time at a low pace, and the pictures out of step.
export function troubles(b) {
  const lent = b.lent / b.actif, out = (b.retards || 0) / b.images;
  return { lent: lent >= 0.05 ? lent : 0, irregulier: out >= 0.05 ? out : 0 };
}

// A computer full of other programs (%). The application itself can fill a
// small processor: only the others count.
export const isFull = (load, others) => load >= 85 && others >= 25;

// What holds back a computer that is too slow: the graphics card or the
// processor, when one of them works during most of the time of a picture, or
// the other programs, when they take the processor most of the time.
export function holdsBack(b) {
  const pace = b.moyenne > 0 ? 1000 / b.moyenne : Infinity;
  if (b.carte_moyenne >= pace * 0.75) return 'carte graphique';
  if (b.occupe_part >= 0.5) return 'autres programmes';
  if (b.calcul_moyen >= pace * 0.75) return 'processeur';
  return '';
}

// Causes sorted by lost time: [{ cause, n, perdu, pire, part (0 to 1) }]
export function causesByLoss(causes, total) {
  return Object.entries(causes || {})
    .map(([cause, c]) => ({ cause, ...c, part: total > 0 ? c.perdu / total : 0 }))
    .sort((a, b) => b.perdu - a.perdu);
}
