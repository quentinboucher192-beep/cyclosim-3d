// The parts of « Mes vélos » on the road: one waits further on, it is picked up by
// riding through it. Drawn as a label over the 3D: nothing more for the graphics card.
import { esc } from '../ui/dom.js';
import { state } from '../state.js';
import { find, leave, nextPart, PARTS, shedOf } from '../stats/parts.js';

const SEEN = 170, HIGH = 1.15; // m ahead, m above the road
const svg = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PARTS[p][1]}</svg>`;

/** Pure: the metres that are left, step after step. -> true when the part is reached */
export class PartWatch {
  constructor(left) {
    this.left = left;
    this.was = null;
  }
  step(s) {
    const d = this.was == null ? 0 : s - this.was;
    this.was = s;
    if (d > 0 && d < 400) this.left -= d; // (a ride taken up again jumps)
    return this.left <= 0;
  }
}

export function partsHud({ root, path, session }) {
  const S = state.settings, tag = root.querySelector('#partTag'), card = root.querySelector('#partCard'), hud = tag.parentNode, found = [], at = {};
  let next = nextPart(S), timer = 0;
  const watch = new PartWatch(shedOf(S).left);
  const dress = () => next && (tag.innerHTML = `<i>${svg(next.part)}</i><b></b>`);
  dress();
  const onTick = () => {
    if (!next || !watch.step(session.s)) return;
    const f = find(S);
    void state.save();
    found.push(f);
    card.innerHTML = `<i>${svg(f.part)}</i><div><b>${f.done ? `Vélo ${esc(f.bike.name)} terminé !` : `${esc(f.name)} : trouvé en route`}</b><small>${f.done ? 'Il vous attend dans Profil, « Mes vélos ».' : `Vélo ${esc(f.bike.name)} : ${f.n} pièce${f.n > 1 ? 's' : ''} sur ${f.of}`}</small></div>`;
    card.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => card.classList.remove('show'), 7000);
    tag.hidden = true;
    next = nextPart(S);
    watch.left = shedOf(S).left;
    dress();
  };
  session.addEventListener('tick', onTick);
  return {
    found,
    // once per picture, after the 3D. s: place of the rider in this picture
    draw(world, s) {
      const left = next && watch.was != null ? watch.left + watch.was - s : 1e9;
      let on = left < SEEN && left > 0.5 && !(s + left > path.total) && path.nextCut(s) > s + left;
      if (on) {
        const p = path.sample(s + left, at), { camera } = world, V = camera.matrixWorldInverse.elements, P = camera.projectionMatrix.elements, y = p.y + HIGH;
        const X = V[0] * p.x + V[4] * y + V[8] * p.z + V[12], Y = V[1] * p.x + V[5] * y + V[9] * p.z + V[13], Z = V[2] * p.x + V[6] * y + V[10] * p.z + V[14], far = -Z;
        const x = 0.5 + (0.5 * (P[0] * X + P[8] * Z)) / far, top = 0.5 - (0.5 * (P[5] * Y + P[9] * Z)) / far;
        on = far > 0.5 && x > 0 && x < 1 && top > 0 && top < 1;
        if (on) {
          const size = Math.max(0.68, Math.min(1.5, (P[5] * hud.clientHeight * 0.0062) / far));
          tag.style.transform = `translate(${(x * hud.clientWidth).toFixed(1)}px, ${(top * hud.clientHeight).toFixed(1)}px) translate(-50%, -50%) scale(${size.toFixed(3)})`;
          tag.style.opacity = Math.min(1, (SEEN - left) / 30).toFixed(2);
          const say = `${Math.max(1, Math.round(left / 5) * 5)} m`;
          if (tag.lastChild.textContent !== say) tag.lastChild.textContent = say;
        }
      }
      if (tag.hidden === on) tag.hidden = !on;
    },
    // at the end: what is left is kept for the next ride
    close() {
      session.removeEventListener('tick', onTick);
      clearTimeout(timer);
      if (next) leave(S, watch.left);
      return found;
    },
  };
}

export function partsSaid(found) {
  const done = found.filter((f) => f.done).map((f) => f.bike.name), n = found.length;
  return `${n} pièce${n > 1 ? 's' : ''} trouvée${n > 1 ? 's' : ''} en route : ${found.map((f) => `${f.name.toLowerCase()} (${f.bike.name})`).join(', ')}.${done.length ? ` Vélo ${done.join(' et ')} terminé, à choisir dans Profil !` : ''}`;
}
