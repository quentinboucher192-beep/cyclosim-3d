// What can be said, after « Cyclo ». Several ways for each; the first one is shown.
// show: how it is written, when it is not what the ear is given
// (« l’erg », said as a word or letter by letter: what the French model hears of it)
const ERG = ['l erg', 'erg', 'le erg', 'la erg', 'le r erg', 'le r g', 'l eux r g', 'l r g', 'la r g'];
const erg = (...verbs) => ({ say: verbs.flatMap((v) => ERG.map((e) => `${v} ${e}`)), show: verbs.map((v) => `${v} l’ERG`) });
export const COMMANDS = [
  { id: 'pause', group: 'Sortie', label: 'Pause', say: ['pause', 'fais une pause', 'mets en pause', 'stop'] },
  { id: 'go', group: 'Sortie', label: 'Départ ou reprise', say: ['reprends', 'reprendre', 'continue', 'démarre'] },
  { id: 'harder', group: 'Sortie', label: 'Plus dur', say: ['plus dur', 'augmente l\'intensité', 'plus d\'intensité', 'monte l\'intensité'] },
  { id: 'easier', group: 'Sortie', label: 'Moins dur', say: ['moins dur', 'plus facile', 'baisse l\'intensité', 'moins d\'intensité', 'diminue l\'intensité'] },
  { id: 'skip', group: 'Sortie', label: 'Étape suivante de la séance', say: ['étape suivante', 'passe à l\'étape suivante'] },
  { id: 'erg:on', group: 'Sortie', label: 'Activer l’ERG', ...erg('active', 'mets', 'remets') },
  { id: 'erg:off', group: 'Sortie', label: 'Couper l’ERG', ...erg('coupe', 'désactive', 'enlève') },
  { id: 'ate', group: 'Ravitaillement', label: 'J’ai mangé', say: ['j\'ai mangé', 'je mange'] },
  { id: 'drank', group: 'Ravitaillement', label: 'J’ai bu', say: ['j\'ai bu', 'je bois'] },
  { id: 'tv:on', group: 'Sortie', label: 'Afficher sur la télé', say: ['affiche sur la télé', 'mets sur la télé'] },
  { id: 'tv:off', group: 'Sortie', label: 'Arrêter la télé', say: ['arrête la télé', 'coupe la télé'] },
  { id: 'next', group: 'Musique', label: 'Musique suivante', say: ['musique suivante', 'change de musique', 'chanson suivante', 'morceau suivant'] },
  { id: 'prev', group: 'Musique', label: 'Musique précédente', say: ['musique précédente', 'chanson précédente', 'morceau précédent'] },
  { id: 'quiet', group: 'Musique', label: 'Couper la musique', say: ['coupe la musique', 'arrête la musique'] },
  { id: 'music', group: 'Musique', label: 'Mettre la musique', say: ['mets la musique', 'remets la musique'] },
  { id: 'louder', group: 'Musique', label: 'Plus fort', say: ['plus fort', 'monte le son', 'augmente le son'] },
  { id: 'softer', group: 'Musique', label: 'Moins fort', say: ['moins fort', 'baisse le son', 'diminue le son'] },
  { id: 'place:off', group: 'Sons du décor', label: 'Couper les sons du décor', say: ['coupe les sons du décor', 'coupe le décor', 'arrête les sons du décor'] },
  { id: 'place:on', group: 'Sons du décor', label: 'Remettre les sons du décor', say: ['remets les sons du décor', 'mets les sons du décor', 'remets le décor'] },
  { id: 'mic:on', group: 'Vocal à plusieurs', label: 'Ouvrir le micro', say: ['ouvre le micro', 'allume le micro'] },
  { id: 'mic:off', group: 'Vocal à plusieurs', label: 'Fermer le micro', say: ['ferme le micro', 'coupe le micro'] },
  { id: 'cam:next', group: 'Caméra', label: 'Changer de vue', say: ['change de vue', 'vue suivante', 'change de caméra'] },
  { id: 'cam:chase', group: 'Caméra', label: 'Poursuite', say: ['vue poursuite', 'mode poursuite', 'caméra poursuite'] },
  { id: 'cam:close', group: 'Caméra', label: 'Proche', say: ['vue proche', 'mode proche', 'caméra proche'] },
  { id: 'cam:side', group: 'Caméra', label: 'Côté', say: ['vue de côté', 'caméra de côté'] },
  { id: 'cam:front', group: 'Caméra', label: 'Face', say: ['vue de face', 'caméra de face'] },
  { id: 'cam:drone', group: 'Caméra', label: 'Drone', say: ['vue drone', 'mode drone', 'caméra drone'] },
  { id: 'cam:fpv', group: 'Caméra', label: 'Vue cycliste', say: ['vue cycliste', 'mode cycliste', 'caméra cycliste'] },
  { id: 'cam:auto', group: 'Caméra', label: 'TV', say: ['vue télé', 'mode télé', 'caméra télé'] },
  { id: 'day:12', group: 'Heure et météo', label: 'Le jour', say: ['mets le jour', 'il fait jour'] },
  { id: 'day:6.55', group: 'Heure et météo', label: 'L’aube', say: ['mets l\'aube', 'lever du soleil'] },
  { id: 'day:17.6', group: 'Heure et météo', label: 'Le soir', say: ['mets le soir', 'coucher du soleil'] },
  { id: 'day:23', group: 'Heure et météo', label: 'La nuit', say: ['mets la nuit', 'il fait nuit'] },
  { id: 'sky:clear', group: 'Heure et météo', label: 'Grand soleil', say: ['grand soleil', 'mets le soleil'] },
  { id: 'sky:few', group: 'Heure et météo', label: 'Quelques nuages', say: ['quelques nuages', 'mets des nuages'] },
  { id: 'sky:grey', group: 'Heure et météo', label: 'Temps couvert', say: ['temps couvert', 'temps gris'] },
  { id: 'sky:mist', group: 'Heure et météo', label: 'Brume', say: ['mets la brume', 'mets du brouillard'] },
  { id: 'sky:rain', group: 'Heure et météo', label: 'Pluie', say: ['mets la pluie', 'il pleut'] },
  { id: 'sky:snow', group: 'Heure et météo', label: 'Neige', say: ['mets la neige', 'il neige'] },
];
export const PHRASES = COMMANDS.flatMap((c) => c.say);
// (so that these are not taken for « Cyclo »)
export const OTHERS = ['cyclone', 'cyclable', 'cycliste', 'cycle', 'vélo', 'c\'est', 'c\'est plus'];
export const commandOf = (phrase) => COMMANDS.find((c) => c.say.includes(phrase)) || null;
