// What the home trainer is asked to do, shown as a small gauge.
//
// The application sends a gradient, never a "resistance": the trainer works out
// its own braking force from it. The percentage is therefore the share of the
// steepest slope the trainer can imitate (8 % on a trainer that goes up to 20 %
// = 40 %), negative in the descents, where the brake lets go.
import { fmtNum } from './format.js';
import { gradeColor } from './charts.js';

// Limits given by the makers, from the name the trainer shows over Bluetooth.
const LIMITS = [
  [/KICKR\s*CORE/i, 16, -10],
  [/KICKR\s*SNAP/i, 12, -10],
  [/KICKR\s*BIKE/i, 20, -15],
];
export function trainerLimits(name = '') {
  const m = LIMITS.find(([re]) => re.test(name));
  return m ? { up: m[1], down: m[2] } : { up: 20, down: -10 };
}

export function resistanceShare(grade, { up, down }) {
  return Math.round(grade >= 0 ? Math.min(100, (grade / up) * 100) : -Math.min(100, (grade / down) * 100));
}

// Force of the slope and of the tyres against the rider (N), without the air.
export function slopeForce(grade, kg, crr = 0.004) {
  const a = Math.atan(grade / 100);
  return kg * 9.80665 * (Math.sin(a) + crr * Math.cos(a));
}

export const resistanceGauge = () =>
  `<div class="res"><div class="res-top"><span>Résistance</span><b class="res-v"></b></div><div class="res-bar"><i class="res-fill"></i><em class="res-zero"></em></div></div>`;

/**
 * @param {Element} el   element holding resistanceGauge()
 * @param {number} grade gradient sent to the trainer (%)
 * @param {object} o     name of the trainer, weight of rider + bike, erg target
 */
export function paintResistance(el, grade, { name = '', kg = 80, crr = 0.004, erg = null } = {}) {
  const lim = trainerLimits(name);
  const v = el.querySelector('.res-v'), fill = el.querySelector('.res-fill'), zero = el.querySelector('.res-zero');
  if (erg != null) {
    // target power: the brake follows the watts, not the road
    v.textContent = `ERG ${Math.round(erg)} W`;
    v.style.color = '';
    fill.style.width = '0';
    zero.style.display = 'none';
    el.title = 'Mode ERG : le home trainer règle lui-même son frein pour tenir cette puissance, quelle que soit la pente.';
    return;
  }
  const pct = resistanceShare(grade, lim);
  // one scale for both sides, so that a slope has the same length up and down
  const span = lim.up - lim.down, z = (-lim.down / span) * 100;
  const w = (Math.min(Math.abs(grade), grade >= 0 ? lim.up : -lim.down) / span) * 100;
  const color = grade < 0 ? '#60a5fa' : gradeColor(grade);
  v.textContent = `${pct < 0 ? '−' : ''}${Math.abs(pct)} %`;
  v.style.color = color;
  fill.style.left = (grade >= 0 ? z : z - w) + '%';
  fill.style.width = w + '%';
  fill.style.background = color;
  zero.style.display = '';
  zero.style.left = z + '%';
  const f = slopeForce(grade, kg, crr);
  el.title = `Pente envoyée au home trainer : ${fmtNum(grade, 1)} %. 100 % = ${lim.up} % de pente, le maximum qu’il sait imiter (−100 % = −${-lim.down} % en descente).\nPour ${fmtNum(kg, 1)} kg avec le vélo, la pente et les pneus ${f >= 0 ? 'retiennent' : 'poussent'} d’environ ${Math.round(Math.abs(f))} N, sans compter l’air.`;
}
