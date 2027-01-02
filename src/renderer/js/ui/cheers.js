// The emojis sent from the side of the road: the ones there are (the server only knows
// their number, serveur/src/stand.js), the bar to choose one, and how they rise on the
// screen. Only moved by the graphics card: nothing is laid out again during a ride.
import { esc } from './dom.js';

export const EMOJIS = [['👏', 'Bravo'], ['💪', 'Costaud'], ['🔥', 'En feu'], ['🚀', 'Fusée'], ['⚡', 'Attaque'], ['❤️', 'Cœur'], ['😂', 'Rire'], ['😮', 'Impressionné'], ['🥵', 'Trop chaud'], ['🥇', 'Champion'], ['👋', 'Salut'], ['🍌', 'Ravitaillement']];
const MOST = 14, LIFE = 4200; // on the screen at the same time; ms
const colour = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#9aa7c7');

// box: where they rise. -> pop(name, shirt, number of the emoji)
export function cheers(box) {
  const lane = document.createElement('div');
  lane.className = 'cheers';
  lane.setAttribute('aria-hidden', 'true');
  box.append(lane);
  let turn = 0;
  return (name, shirt, k) => {
    const e = EMOJIS[k];
    if (!e) return;
    while (lane.childElementCount >= MOST) lane.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'cheer';
    // (side by side, never one over the other)
    el.style.setProperty('--x', `${[0, 86, 172, 43, 129][turn++ % 5]}px`);
    el.innerHTML = `<b>${e[0]}</b><span style="--k:${colour(shirt)}">${esc(name)}</span>`;
    lane.append(el);
    setTimeout(() => el.remove(), LIFE);
  };
}

export const emojiBar = () => `<div class="glass cheer-bar" role="group" aria-label="Encourager">${EMOJIS.map(([e, name], i) => `<button data-e="${i}" title="${name}${i < 9 ? ` (touche ${i + 1})` : ''}" aria-label="${name}">${e}</button>`).join('')}</div>`;
