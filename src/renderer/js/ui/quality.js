// What the 3D really shows at this moment: the quality that was chosen, and what
// the application takes from it by itself when the computer cannot follow (a
// smaller picture, less grass, fewer trees). A dot, a word, and the reason.
import { toast } from './dom.js';
import { QUALITES } from '../perf/machine.js';

const SMALL = 0.59; // (above that size the picture is as sharp: see temporal.js)
const LEVELS = ['complète', 'allégée', 'très allégée'];

export const nameOf = (quality) => QUALITES[quality] || quality;
// shown: see World.shown
export const levelOf = ({ size, light }) => (light > 1 ? 2 : light || size < SMALL ? 1 : 0);

const said = (shown, more) => {
  const { quality, size, light } = shown, pct = Math.round(size * 100), name = nameOf(quality).toLowerCase();
  const now = levelOf(shown)
    ? `Qualité ${name}, allégée en ce moment parce que l’ordinateur ne suit pas : image dessinée à ${pct} % puis reconstituée${light ? ', moins d’herbe et moins d’arbres en 3D' : ''}. Elle remonte toute seule dès que l’ordinateur suit.`
    : `Qualité ${name}, complète : rien n’est allégé en ce moment${size < 0.99 ? ` (image dessinée à ${pct} % puis reconstituée)` : ''}.`;
  return more ? `${now} ${more}` : now;
};

// el: a button; more: what else is worth knowing on this screen. Returns what is
// called with World.shown as often as wanted: the page is only touched when
// something has changed.
export function qualityBadge(el, more = '') {
  let key = '', text = '';
  el.type = 'button';
  el.innerHTML = '<i></i><b></b><span></span>';
  const [, name, state] = el.children;
  el.onclick = () => {
    el.blur(); // (the space bar stays the one of the pause)
    toast(text, 'info', 9000);
  };
  return (shown) => {
    const k = `${shown.quality} ${shown.size.toFixed(2)} ${shown.light}`;
    if (k === key) return;
    key = k;
    const level = levelOf(shown);
    el.classList.remove('q0', 'q1', 'q2');
    el.classList.add(`q${level}`);
    name.textContent = nameOf(shown.quality);
    state.textContent = LEVELS[level];
    el.title = text = said(shown, more);
    el.hidden = false;
  };
}
