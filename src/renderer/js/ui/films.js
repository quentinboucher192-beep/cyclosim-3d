// The films of the loading screen, each with its place and its own music. One is drawn at
// random at each loading; none comes back before all the others were seen.
import { state } from '../state.js';

// frames: pictures of one pass (24 a second). music: two passes of the film, its beats on what is
// seen; from the end it goes back to `again` (s), where the last notes have died away.
export const FILMS = [
  { id: 'lacet', name: 'Le lacet', text: 'En danseuse dans l’épingle, au milieu des alpages', video: 'chargement.mp4', frames: 284, again: 4.6129375, music: () => import('../../../../assets/film/musique.ogg') },
  { id: 'attaque', name: 'L’attaque', text: 'Il se retourne, il descend les mains, il part', video: 'attaque.mp4', frames: 332, again: 5, music: () => import('../../../../assets/film/attaque.ogg') },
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
