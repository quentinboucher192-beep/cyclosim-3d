// Riding against friends, on the screen: their ghosts beside the rider, a name over
// each of them, and the gap in seconds. (Where they are: rivals.js)
import { Rivals } from './rivals.js';
import { animCadence } from '../world/world.js';
import { gapText, gapWords } from '../ui/overlay.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';

const SIDES = [-0.9, 0.9, -1.8]; // m to the right of the rider
const WATTS = 200; // (only for the way they move: how hard they pushed is not known)

// rivals: made by rivalOf() of cloud/group.js
export function startDuel(root, path, rivals) {
  const R = new Rivals(path, rivals), hud = root.querySelector('.hud');
  if (!R.some) {
    toast('Le segment choisi n’est pas sur la portion que vous roulez : personne à suivre cette fois.', 'warn', 8000);
    return null;
  }
  hud.insertAdjacentHTML('afterbegin', `<div class="rv-tags">${R.all.map((r) => `<div class="rv-tag" style="--k:${esc(r.shirt)}" hidden><b>${esc(r.name)}</b></div>`).join('')}</div>
    <div class="glass hud-rivals"><div class="muted small">${icon('users', 14)} Vous roulez contre</div>${R.all.map((r) => `<div class="rv-row" title="${esc(r.seg.name)}"><i style="background:${esc(r.shirt)}"></i><span>${esc(r.name)}</span><b></b></div>`).join('')}</div>`);
  const tags = [...hud.querySelectorAll('.rv-tag')], gaps = [...hud.querySelectorAll('.rv-row b')];
  const seen = { s: 0, t: 0 };
  let clock = 0, at = [];
  return {
    looks: R.all.map((r) => ({ jersey: r.shirt })),
    // the ride went on
    step(s, t) {
      const over = R.step(seen.s, seen.t, s, t).filter((e) => e.type === 'out');
      seen.s = s;
      seen.t = t;
      if (over.length) toast(`Fin de « ${over[0].rival.seg.name} » : ${over.map((e) => (Math.abs(e.gap) < 0.05 ? `à égalité avec ${e.rival.name}` : e.gap > 0 ? `vous battez ${e.rival.name} de ${gapText(e.gap).slice(1)}` : `${e.rival.name} devant de ${gapText(e.gap).slice(1)}`)).join(', ')}.`, over.some((e) => e.gap > 0) ? 'ok' : 'info', 12000);
    },
    // for each picture, after world.update(). t: seconds ridden, still: on pause
    move(world, dt, t, still) {
      // (the ride advances in its own steps: a clock that runs evenly follows them)
      clock = Math.abs(t - clock) > 1 ? t : clock + (still ? 0 : dt) + (t - clock) * Math.min(1, dt * 3);
      at = R.at(clock);
      if (!world.ghosts) return;
      world.ghosts.move(at.map((x, i) => ({ s: x.s, side: SIDES[i], speed: x.v, cadence: still || x.v < 0.5 ? 0 : animCadence(85, WATTS), power: WATTS, heart: null, shown: x.shown })), still ? 0 : dt);
    },
    // after world.render()
    names(world) {
      const P = world && world.ghosts ? world.ghosts.places() : [];
      tags.forEach((el, i) => {
        const p = P[i], on = !!p && p.shown > 0.05 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1;
        if (el.hidden === on) el.hidden = !on;
        if (on) el.style.transform = `translate(${(p.x * hud.clientWidth).toFixed(1)}px, ${(p.y * hud.clientHeight).toFixed(1)}px) translate(-50%, -100%)`;
      });
    },
    // the figures, ten times a second
    figures(s, t) {
      R.gaps(s, t).forEach((g, i) => {
        const o = R.all[i].on, text = g == null ? (o ? 'fini' : 'au départ') : gapText(g), kind = g == null ? '' : g >= 0 ? 'up' : 'down';
        if (gaps[i].textContent !== text) gaps[i].textContent = text;
        if (gaps[i].className !== kind) gaps[i].className = kind;
        gaps[i].title = g == null ? '' : `Vous êtes ${gapWords(-g)}`;
      });
    },
  };
}
