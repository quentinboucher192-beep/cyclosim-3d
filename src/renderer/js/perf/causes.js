// From the figures of a slowdown to its most likely cause, by rules that can
// be explained, and the words for the rider. No access to the page here: the
// same rules run in the tests.

// The fixed list. nom: in the tables; quoi: what it is; conseil: what the
// rider can do (nothing when there is nothing to do).
export const CAUSES = {
  decor: {
    nom: 'Décor',
    quoi: 'Un nouveau morceau du paysage a été construit pendant que vous avanciez : terrain, arbres, maisons, routes ou eau.',
    conseil: 'Une qualité 3D plus basse construit un décor moins étendu et moins fourni.',
  },
  photos: {
    nom: 'Photos du sol',
    quoi: 'Les photos aériennes ont été ouvertes puis posées sur le terrain, au fil de la route.',
    conseil: 'Une qualité 3D plus basse utilise des photos plus légères.',
  },
  materiaux: {
    nom: 'Matières',
    quoi: 'La carte graphique a préparé une matière (eau, feuillage, façade…) affichée pour la première fois.',
    conseil: 'Surtout à la première sortie après une mise à jour : cela disparaît ensuite. Un pilote graphique à jour raccourcit l’attente.',
  },
  textures: {
    nom: 'Envoi d’images',
    quoi: 'De grandes images ou de grands volumes ont été envoyés à la carte graphique.',
    conseil: 'Une qualité 3D plus basse envoie des images plus petites.',
  },
  ombres: {
    nom: 'Ombres',
    quoi: 'Les ombres ont été redessinées pour suivre votre avancée.',
    conseil: 'La qualité 3D « Basse » se passe des ombres.',
  },
  rendu: {
    nom: 'Préparation de l’image',
    quoi: 'Le processeur a mis trop de temps à préparer l’image : beaucoup d’objets à dessiner d’un coup.',
    conseil: 'Baissez la qualité 3D d’un cran.',
  },
  carte: {
    nom: 'Carte graphique',
    quoi: 'La carte graphique n’a pas fini l’image à temps.',
    conseil: 'Baissez la qualité 3D d’un cran, ou réduisez la fenêtre. Sur un portable, branchez le secteur.',
  },
  affichage: {
    nom: 'Affichage',
    quoi: 'La mise à jour des chiffres, du profil ou de la carte a pris trop de temps.',
    conseil: '',
  },
  segments: {
    nom: 'Segments',
    quoi: 'Le suivi de vos segments et des portions du parcours a pris trop de temps.',
    conseil: '',
  },
  calcul: {
    nom: 'Calculs',
    quoi: 'Les calculs de la sortie (vitesse, home trainer, mouvement du cycliste, caméra) ont pris trop de temps.',
    conseil: '',
  },
  son: {
    nom: 'Musique',
    quoi: 'La musique créée en direct a demandé trop de travail au processeur.',
    conseil: 'Essayez une sortie sans musique, ou avec vos propres morceaux.',
  },
  sauvegarde: {
    nom: 'Enregistrement',
    quoi: 'La sortie en cours a été enregistrée sur le disque.',
    conseil: '',
  },
  bluetooth: {
    nom: 'Bluetooth',
    quoi: 'Les messages du home trainer et des capteurs ont pris trop de temps.',
    conseil: '',
  },
  memoire: {
    nom: 'Mémoire',
    quoi: 'L’application a fait le ménage dans sa mémoire, ce qui l’arrête un instant.',
    conseil: 'Fermez les programmes qui occupent beaucoup de mémoire.',
  },
  application: {
    nom: 'Application',
    quoi: 'Une autre partie de l’application travaillait : lecture ou écriture de fichiers.',
    conseil: '',
  },
  ordinateur: {
    nom: 'Ordinateur occupé',
    quoi: 'Le processeur était déjà pris par d’autres programmes.',
    conseil: 'Fermez les autres programmes (navigateur, téléchargements, analyse antivirus…). Sur un portable, branchez le secteur.',
  },
  saut: {
    nom: 'Changement de lieu',
    quoi: 'Retour au départ du parcours ou déplacement dans le replay : tout le décor a été construit d’un coup.',
    conseil: '',
  },
  inconnue: {
    nom: 'Inconnue',
    quoi: 'Rien de ce que l’application mesure ne l’explique : pilote graphique, autre programme ou Windows.',
    conseil: 'Mettez à jour le pilote de la carte graphique et fermez les autres programmes.',
  },
};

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
  photo: ['photos aériennes', 'photos'],
  lecturePhoto: ['relecture des photos', 'photos'],
  rues: ['nettoyage des photos en ville', 'photos'],
  rendu: ['préparation de l’image', 'rendu'],
  ombres: ['ombres', 'ombres'],
  reflets: ['reflets dans l’eau', 'rendu'],
  shaders: ['préparation des matières', 'materiaux'],
  textures: ['envoi d’images', 'textures'],
  geometrie: ['envoi de volumes', 'textures'],
  relecture: ['relecture de la carte', 'rendu'],
  chiffres: ['chiffres affichés', 'affichage'],
  cartes: ['profil et cartes', 'affichage'],
  incrustation: ['données du replay', 'affichage'],
  segments: ['segments et portions', 'segments'],
  son: ['musique', 'son'],
  sauvegarde: ['enregistrement', 'sauvegarde'],
  bluetooth: ['bluetooth', 'bluetooth'],
};
export const partName = (k) => (PARTIES[k] ? PARTIES[k][0] : k);
export const partCause = (k) => (PARTIES[k] ? PARTIES[k][1] : 'decor'); // (new names come from the scenery)
export const causeName = (k) => (CAUSES[k] || CAUSES.inconnue).nom;

const LIGHT = new Set(['calcul', 'affichage', 'segments', 'son', 'bluetooth']);
const SHARE = 0.4; // a cause explains a slowdown when it holds this share of the lost time

// ev: { perdu, parties: [[name, ms, usual ms], …], carte, carteHabituelle, compteurs,
//       tas: [before, after] (MB), page (ms), scripts, principal: { ms }, charge and autres (%: whole
//       computer, other programs) }
// Returns { cause, sur: measured (true) or only a sign (false), pourquoi }.
export function explain(ev) {
  const need = Math.max(4, ev.perdu * SHARE), n = ev.compteurs || {};
  if (n.sauts) return { cause: 'saut', sur: true, pourquoi: 'changement de lieu' };

  // 1. measured: the work that took longer than usual
  const sum = {}, what = {};
  for (const [name, ms, usual] of ev.parties || []) {
    const more = ms - usual;
    if (!(more > 0.3)) continue;
    const c = partCause(name);
    sum[c] = (sum[c] || 0) + more;
    (what[c] = what[c] || []).push([name, more]);
  }
  let best = null;
  for (const c of Object.keys(sum)) if (best === null || sum[c] > sum[best]) best = c;
  const [m0, m1] = ev.tas || [0, 0];
  const freed = m0 - m1 >= 8 || (m0 - m1 >= 3 && m0 - m1 > m0 * 0.1) ? `mémoire libérée : ${Math.round(m0 - m1)} Mo` : '';
  const measured = (c) => what[c].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, ms]) => `${partName(k)} +${Math.round(ms)} ms`).join(', ');
  // (a light work that is suddenly long while the memory is emptied: it was only
  // waiting for the memory)
  if (best && sum[best] >= need && freed && LIGHT.has(best)) return { cause: 'memoire', sur: false, pourquoi: `${freed}, pendant : ${measured(best)}` };
  if (best && sum[best] >= need) return { cause: best, sur: true, pourquoi: measured(best) };

  // 2. measured: the graphics card
  const card = ev.carte >= 0 && ev.carteHabituelle >= 0 ? ev.carte - ev.carteHabituelle : 0;
  if (card >= need) {
    const why = `carte graphique +${Math.round(card)} ms`;
    if (n.shadersPrepares) return { cause: 'materiaux', sur: true, pourquoi: why + ', matières nouvelles' };
    if (n.pixelsEnvoyes > 1e6) return { cause: 'textures', sur: true, pourquoi: why + `, ${mega(n.pixelsEnvoyes)} millions de pixels envoyés` };
    if (n.ombresLointaines) return { cause: 'ombres', sur: true, pourquoi: why + ', ombres lointaines refaites' };
    return { cause: 'carte', sur: true, pourquoi: why };
  }

  // 3. signs: something happened at that moment, without a measured time
  if (n.shadersPrepares) return { cause: 'materiaux', sur: false, pourquoi: `${n.shadersPrepares} matière${n.shadersPrepares > 1 ? 's' : ''} préparée${n.shadersPrepares > 1 ? 's' : ''}` };
  if (freed) return { cause: 'memoire', sur: false, pourquoi: freed };
  if (n.pixelsEnvoyes > 1e6 || n.octetsGeometrie > 4e6) {
    return { cause: 'textures', sur: false, pourquoi: n.pixelsEnvoyes > 1e6 ? `${mega(n.pixelsEnvoyes)} millions de pixels envoyés` : `${mega(n.octetsGeometrie)} Mo de volumes envoyés` };
  }
  if (ev.principal && ev.principal.ms >= need) return { cause: 'application', sur: false, pourquoi: `application occupée ${Math.round(ev.principal.ms)} ms` };
  if (ev.page >= need) return { cause: 'affichage', sur: false, pourquoi: `mise en page ${Math.round(ev.page)} ms` };
  // (the application itself can fill a small processor: only the others count)
  if (ev.charge >= 85 && ev.autres >= 25) return { cause: 'ordinateur', sur: false, pourquoi: `processeur occupé à ${Math.round(ev.charge)} %, dont ${Math.round(ev.autres)} % par d’autres programmes` };
  // two halves of an explanation: the larger one
  if (best && sum[best] + Math.max(0, card) >= need) {
    return card > sum[best] ? { cause: 'carte', sur: false, pourquoi: `carte graphique +${Math.round(card)} ms, ${measured(best)}` } : { cause: best, sur: false, pourquoi: measured(best) + (card > 1 ? `, carte graphique +${Math.round(card)} ms` : '') };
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
  const min = b.actif / 60, perMin = b.ralentissements / min, lost = b.perdu / (b.actif * 1000);
  if (b.mediane < (b.seuil_lent || 36) || b.lent / b.actif > 0.4) return 'lent';
  if (perMin >= 4 || lost >= 0.02) return 'saccade';
  if (perMin >= 0.4 || lost >= 0.002 || b.pire >= 400) return 'acoups';
  return 'fluide';
}

// Causes sorted by lost time: [{ cause, n, perdu, pire, part (0 to 1) }]
export function causesByLoss(causes, total) {
  return Object.entries(causes || {})
    .map(([cause, c]) => ({ cause, ...c, part: total > 0 ? c.perdu / total : 0 }))
    .sort((a, b) => b.perdu - a.perdu);
}
