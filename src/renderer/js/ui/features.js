// What the application can do, in one list: for « Quoi de neuf ? » and for the quick search.
// v: the version that brought it; tab, then: at (shown) or press (clicked); words: other names one may type.
export const FAMILIES = { ride: 'Rouler', train: 'S’entraîner', go: 'Explorer', see: 'Se mesurer', with: 'Avec les autres', day: 'Au quotidien' };
export const FEATURES = [
  { v: '1.64.0', f: 'ride', icon: 'moon', name: 'Rouler de jour ou de nuit', text: 'Aube, plein midi, soir doré, nuit sous les étoiles, grand soleil, couvert ou brume : à choisir avant de partir, ou en roulant avec la touche J.', tab: 'settings', words: 'heure météo nuit jour soleil lune étoiles brume brouillard couvert crépuscule aube lumière phare lampe' },
  { v: '1.63.0', f: 'go', icon: 'wind', name: 'Météo et vent sur le parcours', text: 'Dans Mon plan, choisissez un parcours : une note pour chaque heure de départ, la pluie, et le vent dessiné sur la carte à l’heure où vous passez.', tab: 'plan', words: 'météo pluie vent prévisions face dos rafales température heure départ note flèches' },
  { v: '1.62.0', f: 'ride', icon: 'bike', name: 'Soixante vélos', text: 'La catégorie Classique est complète : années 50, 70 et 90, titane, pionnier, porteur, pignon fixe. Six catégories de dix vélos à construire avec les pièces de vos sorties.', tab: 'profile', at: '#myBikes', words: 'classique acier vintage retro titane pionnier porteur pignon fixe carbone garage' },
  { v: '1.61.0', f: 'ride', icon: 'bike', name: 'Dix vélos Gravel', text: 'Sacoches de voyage, fourche suspendue, garde-boue, pneus à crampons : huit nouveaux vélos Gravel à construire avec les pièces de vos sorties. L’or de « Hors des routes » donne « Boue ».', tab: 'profile', at: '#myBikes', words: 'gravel sacoche bikepacking crampons monstre aventure boue garage' },
  { v: '1.60.0', f: 'ride', icon: 'bike', name: 'Endurance et Chrono complets', text: 'Dix vélos Endurance et dix vélos Chrono à construire avec les pièces de vos sorties : garde-boue, sacoches, roues pleines, vélos de piste. L’or de chaque catégorie donne un vélo rare.', tab: 'profile', at: '#myBikes', words: 'garage vélo endurance chrono piste triathlon randonneur pièces trophée' },
  { v: '1.58.0', f: 'see', icon: 'strava', name: 'Vos sorties dehors dans les segments', text: 'Vos activités Strava qui passent sur un de vos segments y apparaissent, même sans capteur : la puissance est estimée à chaque seconde. Un passage estimé peut être ignoré.', tab: 'segments', words: 'strava segment sans capteur watts estimés puissance ignorer record dehors' },
  { v: '1.57.0', f: 'go', icon: 'mountain', name: 'Tous les cols de France', text: 'Des centaines de montées, triées par pente ou par difficulté, à chercher par % et par distance. Roulez-en une d’un clic.', tab: 'routes', at: '#filter', words: 'col cols montée ascension pente hors catégorie difficulté classement grands classiques massif alpes pyrénées' },
  { v: '1.57.0', f: 'see', icon: 'flag', name: 'Succès des cols', text: 'Seize nouveaux trophées. Une activité Strava roulée dehors valide aussi les cols qu’elle monte en entier.', tab: 'palmares', words: 'col trophée succès strava dehors importer valider palmarès' },
  { v: '1.56.0', f: 'ride', icon: 'mountain', name: 'Roches et éboulis au bord de la route', text: 'En montagne, le talus a de vraies parois fendues, avec des pierres tombées à leur pied.', tab: 'routes', words: 'roche rocher falaise éboulis pierre montagne décor' },
  { v: '1.55.0', f: 'train', icon: 'swap', name: 'Échanger deux séances', text: 'Dans Mon plan, glissez une séance sur un autre jour du calendrier : les deux changent de place, avec leur parcours.', tab: 'plan', at: '.fp-hint', words: 'glisser déposer déplacer échanger séance jour calendrier plan switch' },
  { v: '1.54.0', f: 'ride', icon: 'bike', name: 'Vingt nouveaux vélos', text: 'Dix aéro et dix grimpeurs à construire avec les pièces de vos sorties, et des trophées pour ceux qui les roulent. L’or de chaque catégorie donne un vélo rare.', tab: 'profile', at: '#myBikes', words: 'garage vélo aéro grimpeur chrono classique collection trophée récompense pièces' },
  { v: '1.53.0', f: 'train', icon: 'check', name: 'Plan et Historique réunis', text: 'Chaque sortie apparaît aux deux endroits, et ne compte qu’une fois.', tab: 'history', words: 'synchroniser plan historique sorties calendrier' },
  { v: '1.52.0', f: 'with', icon: 'mic', name: 'Se parler en roulant', text: 'Dans une sortie à plusieurs, ouvrez votre micro et discutez. Il s’ouvre tout seul quand vous parlez, ou en maintenant la touche V.', tab: 'devices', at: '#tkCard', words: 'vocal chat micro voix discuter parler amis groupe casque' },
  { v: '1.51.0', f: 'train', icon: 'strava', name: 'Strava dans le plan', text: 'Ajoutez vos sorties Strava au plan, même sans capteur de puissance, et plusieurs le même jour.', tab: 'plan', at: '#fpSend', words: 'strava plan calendrier sortie sans watts plusieurs jour import' },
  { v: '1.51.0', f: 'see', icon: 'map', name: 'Routes à 1, 2, 3 ou 4 voies', text: 'La largeur et les marquages suivent la vraie route, et vous roulez à droite. Retéléchargez le relief de vos parcours pour les voir.', tab: 'routes', words: 'voies marquage signalisation lignes route pont largeur' },
  { v: '1.49.0', f: 'ride', icon: 'mic', name: 'ERG à la voix', text: 'Dites « Cyclo, active l’ERG » ou « Cyclo, coupe l’ERG » pendant une séance.', tab: 'devices', words: 'commande vocale erg home trainer séance' },
  { v: '1.49.0', f: 'with', icon: 'users', name: 'Aspiration à plusieurs', text: 'Dans la roue de quelqu’un, vous roulez plus vite pour les mêmes watts. Le gain est affiché.', tab: 'friends', words: 'drafting aspiration abri roue peloton segments records' },
  { v: '1.48.0', f: 'with', icon: 'users', name: 'Mon clan voit mes sorties', text: 'Dans Profil, montrez vos sorties à votre clan et choisissez les chiffres un par un.', tab: 'profile', at: '#clanShow', words: 'partager sorties statistiques membres visible confidentialité' },
  { v: '1.47.0', f: 'go', icon: 'watch', name: 'Un parcours sur la montre', text: 'Dans la fiche d’un parcours, « Sur ma montre » prépare le fichier pour votre montre Garmin, avec les montées.', tab: 'routes', words: 'garmin forerunner montre fit gpx compteur dehors edge fenix' },
  { v: '1.46.0', f: 'see', icon: 'flag', name: 'Segments : s’y retrouver', text: 'Recherche, filtres, tri, favoris et groupes par parcours : même avec 200 segments, le bon se trouve en deux secondes.', tab: 'segments', words: 'segment recherche filtre tri favori groupe parcours montee descente' },
  { v: '1.45.0', f: 'with', icon: 'talk', name: 'Messages', text: 'Écrivez à une personne ou à tout votre clan, et suivez les nouvelles du clan.', tab: 'friends', words: 'discussion chat privé message notification annonce écrire' },
  { v: '1.45.0', f: 'day', icon: 'info', name: 'Chiffres sur les onglets', text: 'Un nombre entre parenthèses dans le menu dit combien de nouveautés vous y attendent.', words: 'compteur nouveau notification menu badge' },
  { v: '1.44.0', f: 'ride', icon: 'bike', name: 'Mes vélos', text: 'Des pièces attendent sur vos parcours. Six pièces font un nouveau vélo, à choisir dans Profil. Seule l’image change, jamais la vitesse.', tab: 'profile', at: '#myBikes', words: 'garage vélo acier chrono gravel grimpeur collection pièces débloquer couleur' },
  { v: '1.42.1', f: 'train', icon: 'map', name: 'Partie roulée d’un parcours', text: 'Dans « Mon plan », une sortie arrêtée avant la fin montre en orange ce qui a été roulé et en gris le reste.', tab: 'plan', words: 'parcours pas fini terminé distance carte profil calendrier' },
  { v: '1.42.0', f: 'train', icon: 'bolt', name: 'Watts et zones dans le plan', text: 'Chaque sortie du calendrier et chaque semaine montrent leurs watts moyens et le temps passé dans chaque zone de puissance.', tab: 'plan', at: '.fp-cal', words: 'puissance moyenne intensité semaine calendrier zone z1 z2 z3 z4 z5' },
  { v: '1.41.0', f: 'train', icon: 'target', name: 'Un plan à votre mesure', text: 'Votre objectif, vos jours, votre temps, votre niveau : le logiciel écrit l’entraînement. À refaire quand vous voulez.', tab: 'plan', at: '#fpWish', words: 'objectif programme débutant semaines créer changer' },
  { v: '1.40.0', f: 'day', icon: 'home', name: 'Accueil', text: 'Votre journée d’un coup d’œil : séance, semaine, condition, défis et objectif.', tab: 'home', words: 'tableau de bord résumé jour' },
  { v: '1.39.0', f: 'see', icon: 'scale', name: 'Comparer deux sorties', text: 'Où avez-vous gagné du temps par rapport à une autre fois ? Bouton « Comparer » dans la fiche d’une sortie.', tab: 'history', words: 'écart versus fantôme temps gagné' },
  { v: '1.38.0', f: 'ride', icon: 'heart', name: 'Manger et boire', text: 'Sur les longues sorties, des rappels au bon moment, et le compte de ce que vous avez pris.', tab: 'settings', at: '#fuelBox', words: 'ravitaillement glucides gel eau rappel' },
  { v: '1.36.0', f: 'go', icon: 'map', name: 'Le grand voyage', text: 'Vos kilomètres vous font traverser la France, et vous roulez la suite sur la vraie route.', tab: 'mymap', press: '#voGo', words: 'alpes pyrénées tour étapes' },
  { v: '1.35.0', f: 'day', icon: 'download', name: 'Sauvegarde', text: 'Toutes vos données dans un seul fichier, à la main ou chaque semaine.', tab: 'settings', at: '#backupBox', words: 'restaurer copie clé usb nouvel ordinateur' },
  { v: '1.34.0', f: 'see', icon: 'clock', name: 'Calendrier et carnet', text: 'Votre année jour par jour, une note par sortie, et la recherche dans l’Historique.', tab: 'history', at: '#hcBox', words: 'notes sensations année historique' },
  { v: '1.33.0', f: 'day', icon: 'bike', name: 'Mon garage', text: 'L’usure de la chaîne, des pneus et des freins, comptée sur vos kilomètres.', tab: 'profile', at: '#garage', words: 'chaîne pneu frein entretien usure' },
  { v: '1.32.0', f: 'train', icon: 'target', name: 'Votre grande sortie : où en êtes-vous ?', text: 'Trois repères avant le jour J, et la liste de ce qu’il faut emporter.', tab: 'plan', at: '#reMore', words: 'objectif longue distance liste préparation dérive cardiaque' },
  { v: '1.31.0', f: 'go', icon: 'camera', name: 'Photos des lieux', text: 'De vraies photos des endroits traversés, montrées en roulant. À chercher dans la fiche d’un parcours.', tab: 'settings', at: '#placesOn', words: 'images wikimedia paysage' },
  { v: '1.30.0', f: 'see', icon: 'scale', name: 'Et si… ?', text: 'Vos temps probables sur les grands cols, avec un kilo de moins ou dix watts de plus.', tab: 'progress', press: '#whatIf', words: 'profil de coureur simulation poids watts col temps' },
  { v: '1.29.0', f: 'ride', icon: 'trophy', name: 'Mon Tour', text: 'Votre course par étapes : classement général, points et montagne.', tab: 'routes', press: '#tourNew', words: 'course étapes maillot' },
  { v: '1.28.0', f: 'train', icon: 'check', name: 'Que faire aujourd’hui ?', text: 'Des propositions selon votre fatigue, votre plan et le temps que vous avez.', tab: 'routes', at: '#tdBand', words: 'conseil séance du jour repos' },
  { v: '1.27.0', f: 'ride', icon: 'bolt', name: 'Réserve', text: 'Pendant la sortie, ce qu’il vous reste au-dessus du seuil.', tab: 'settings', at: '#reserveOn', words: 'batterie jauge w prime' },
  { v: '1.26.0', f: 'see', icon: 'check', name: 'Défis de la semaine', text: 'Trois défis à votre mesure chaque lundi, et le bilan de la semaine.', tab: 'palmares', at: '#pmWeek', words: 'bilan semaine objectif' },
  { v: '1.25.0', f: 'ride', icon: 'music', name: 'Musique au rythme des jambes', text: 'Les ambiances suivent votre cadence, ou vous en donnent une à tenir.', tab: 'settings', at: '#musicBox', words: 'cadence tempo ambiance playlist' },
  { v: '1.24.0', f: 'go', icon: 'pin', name: 'Ma carte', text: 'Chaque commune que vous traversez se colorie sur la carte de France.', tab: 'mymap', words: 'communes départements' },
  { v: '1.23.0', f: 'ride', icon: 'flag', name: 'Échappée', text: 'Un peloton vous prend en chasse. À cocher en préparant une sortie avec « Rouler ».', tab: 'routes', words: 'poursuite chasse peloton' },
  { v: '1.22.0', f: 'go', icon: 'shuffle', name: 'Inventer un parcours', text: 'Un lieu, une distance, du relief : le logiciel trouve de vraies boucles.', tab: 'routes', press: '#inventRoute', words: 'boucle créer générer gpx' },
  { v: '1.21.0', f: 'day', icon: 'undo', name: 'Sortie jamais perdue', text: 'Après une panne, la sortie reprend au même endroit. Rien à faire : c’est toujours actif.', words: 'plantage coupure reprendre' },
  { v: '1.20.0', f: 'go', icon: 'clock', name: 'Feuille de route', text: 'Pour rouler dehors : watts, horaires, vent et ravitaillement, col par col. Dans la fiche d’un parcours.', tab: 'routes', words: 'vent ravitaillement horaires dehors' },
  { v: '1.19.0', f: 'see', icon: 'medal', name: 'Palmarès', text: 'Votre niveau, vos trophées, les grands cols gravis et le récit de votre année.', tab: 'palmares', words: 'trophées niveau cols année' },
  { v: '1.18.0', f: 'ride', icon: 'phone', name: 'Téléphone en télécommande', text: 'Un code à scanner, et le téléphone montre vos chiffres et commande la sortie.', words: 'qr code wifi écran', run: 'phone' },
  { v: '1.17.0', f: 'ride', icon: 'talk', name: 'Coach vocal', text: 'Une voix annonce les côtes, les intervalles et vos records. Bouton du coach pendant la sortie.', tab: 'devices', words: 'voix parle annonces' },
  { v: '1.16.0', f: 'ride', icon: 'users', name: 'Course contre des adversaires', text: 'De 2 à 11 coureurs virtuels, à votre niveau. À cocher en préparant une sortie avec « Rouler ».', tab: 'routes', words: 'compétition virtuels peloton' },
  { v: '1.15.0', f: 'with', icon: 'users', name: 'Rouler ensemble', text: 'Donnez rendez-vous à votre clan et roulez côte à côte, en direct.', tab: 'friends', words: 'amis groupe direct multijoueur' },
  { v: '1.14.0', f: 'with', icon: 'trophy', name: 'Saison entre clans', text: 'Chaque mois, les clans marquent des points sur les parcours et les segments.', tab: 'friends', words: 'classement mois' },
  { v: '1.12.0', f: 'with', icon: 'flag', name: 'Clans', text: 'Public, sur demande ou privé : un chef, un blason, vos parcours partagés.', tab: 'friends', words: 'faction groupe amis invitation' },
  { v: '1.11.0', f: 'go', icon: 'satellite', name: 'Dessiner un parcours', text: 'Créez, corrigez et regardez vos GPX sur la carte.', tab: 'gpxmap', words: 'éditeur tracer gpx carte' },
  { v: '1.10.0', f: 'ride', icon: 'mic', name: 'Commandes vocales', text: 'Dites « cyclo », puis « pause », « plus dur », « vue de face »…', tab: 'devices', words: 'micro parler voix' },
  { v: '1.9.0', f: 'day', icon: 'strava', name: 'Strava', text: 'Envoyer et importer vos sorties.', tab: 'settings', at: '#stravaBox', words: 'connexion envoyer' },
  { v: '1.8.0', f: 'train', icon: 'target', name: 'Mon plan FTP', text: 'Vos séances jusqu’au jour J, adaptées à ce que vous faites vraiment.', tab: 'plan', words: 'entraînement planning ftp' },
  { v: '1.3.0', f: 'train', icon: 'chart', name: 'Séance sur mesure', text: 'Un but, une durée, un niveau : la séance est faite.', tab: 'workouts', press: '#custom', words: 'intervalles créer séance' },
  { v: '1.3.0', f: 'go', icon: 'upload', name: 'Importer un GPX', text: 'Ajoutez vos propres parcours.', tab: 'routes', press: '#importGpx', words: 'fichier ajouter' },
  { v: '1.3.0', f: 'ride', icon: 'bt', name: 'Connecter un appareil', text: 'Home trainer, capteurs, ceinture ou montre, en Bluetooth.', tab: 'devices', words: 'bluetooth home trainer cardio cadence capteur' },
];

export const newer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
export const since = (seen, now) => FEATURES.filter((q) => newer(q.v, seen) && !newer(q.v, now));

const plain = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').toLowerCase();
/** list: [{ name, more }] -> those that hold every word, the best first */
export function match(list, text, most = 8) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return list.map((q) => {
    const name = plain(q.name), all = `${name} ${plain(q.more)}`;
    if (!words.every((w) => all.includes(w))) return null;
    return { q, n: words.reduce((a, w) => a + (name.startsWith(w) ? 5 : name.includes(` ${w}`) ? 3 : name.includes(w) ? 2 : 0), 0) - name.length / 200 };
  }).filter(Boolean).sort((a, b) => b.n - a.n).slice(0, most).map((x) => x.q);
}
