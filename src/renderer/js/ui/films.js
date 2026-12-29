// The films of the loading screen, each with its place and its own music. One is drawn at
// random at each loading; none comes back before all the others were seen.
import { state } from '../state.js';

// frames: pictures of one pass (24 a second). music: two passes of the film, its beats on what is
// seen; from the end it goes back to `again` (s), where the last notes have died away.
export const FILMS = [
  { id: 'lacet', name: 'Le lacet', text: 'En danseuse dans l’épingle, au milieu des alpages', video: 'chargement.mp4', frames: 284, again: 4.6129375, music: () => import('../../../../assets/film/musique.ogg') },
  { id: 'attaque', name: 'L’attaque', text: 'Il se retourne, il descend les mains, il part', video: 'attaque.mp4', frames: 332, again: 5, music: () => import('../../../../assets/film/attaque.ogg') },
  { id: 'nuit', name: 'Le retour', text: 'L’heure bleue, un pont de pierre et la maison au bout', video: 'nuit.mp4', frames: 330, again: 5.125438, music: () => import('../../../../assets/film/nuit.ogg') },
  { id: 'tempo', name: 'Papa fait du tempo', text: 'Une main sur l’épaule de l’échappé, puis il s’en va au train', video: 'tempo.mp4', frames: 336, again: 5.494979, music: () => import('../../../../assets/film/tempo.ogg') },
  { id: 'chrono', name: 'Contre la montre', text: 'Gros braquet, 60 km/h sur le plat, et trois touristes avalés', video: 'chrono.mp4', frames: 334, again: 5.152687, music: () => import('../../../../assets/film/chrono.ogg') },
  { id: 'sprint', name: 'Le sprint', text: 'Côte à côte jusqu’à la ligne, au coup de vélo', video: 'sprint.mp4', frames: 336, again: 5.336625, music: () => import('../../../../assets/film/sprint.ogg') },
  { id: 'paves', name: 'Les pavés', text: 'Un secteur pavé après la pluie, et ses flaques', video: 'paves.mp4', frames: 324, again: 4.553729, music: () => import('../../../../assets/film/paves.ogg') },
  { id: 'descente', name: 'La descente', text: 'Une corniche, un long virage couché, puis la relance', video: 'descente.mp4', frames: 342, again: 5.499917, music: () => import('../../../../assets/film/descente.ogg') },
  { id: 'neige', name: 'Le mur de neige', text: 'Seul entre deux murs de neige, puis le soleil', video: 'neige.mp4', frames: 320, again: 5.130813, music: () => import('../../../../assets/film/neige.ogg') },
  { id: 'aube', name: 'L’aube du peloton', text: 'Dix coureurs dans les blés au lever du soleil', video: 'aube.mp4', frames: 336, again: 4.824042, music: () => import('../../../../assets/film/aube.ogg') },
  { id: 'scooter', name: 'Derrière le scooter', text: 'À l’abri à 60 km/h, puis il déboîte et passe à 70', video: 'scooter.mp4', frames: 474, again: 2.930208, music: () => import('../../../../assets/film/scooter.ogg') },
];

/** Ticked in the settings (all of them until one is taken away) */
export const kept = (f) => !(state.settings.graphics.filmsOff || []).includes(f.id);

/** The film of this loading, or null when none is ticked */
export function draw() {
  const g = state.settings.graphics, mine = FILMS.filter(kept), last = (g.filmsSeen || []).at(-1);
  let left = mine.filter((f) => !(g.filmsSeen || []).includes(f.id));
  if (!left.length) {
    left = mine.length > 1 ? mine.filter((f) => f.id !== last) : mine;
    g.filmsSeen = [];
  }
  const f = left[Math.floor(Math.random() * left.length)] || null;
  if (f) g.filmsSeen = [...(g.filmsSeen || []), f.id];
  void state.save();
  return f;
}
