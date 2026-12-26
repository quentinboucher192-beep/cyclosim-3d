// Riding in the wheels of real people: the air saved by who follows. The one in front
// is never helped, not even by somebody close behind. Pure computations.
//
// Places are those of the bikes: s along the road, x to the right of the middle of the
// lane (m). Behind one rider about 30 % of the resistance of the air is gone, at the back
// of a group of eight some 45 %, never more than 55 % (measured on the road and in wind
// tunnels: McCole 1990, Blocken 2018).
export const GROUP = 50; // m: farther than that, they are not riding together
export const REACH = 10; // m: farther than that, there is no shelter left
export const LEVEL = 0.5; // m: side by side, nobody shelters nobody
export const WHEEL = 2.1; // m from bike to bike, when one is in the wheel (40 cm between the tyres)
const FULL = 2.6, ONE = 0.31, MOST = 0.55, MORE = 1.4;

// Share of the shelter that is left at this gap: 0 to 1
export function shelterAt(gap) {
  if (gap <= LEVEL || gap >= REACH) return 0;
  if (gap < 1.4) return (gap - LEVEL) / (1.4 - LEVEL);
  return gap <= FULL ? 1 : (REACH - gap) / (REACH - FULL);
}
// The wake is narrow behind a wheel and opens a little farther back
const across = (gap, dx) => Math.exp(-((dx / (0.45 + 0.05 * gap)) ** 2));

// What is saved at a place by all those who ride in front of it (0 to 1)
export function savedAt(s, x, riders) {
  let best = 0, all = 0;
  for (const r of riders) {
    const gap = r.shown - s;
    if (gap <= LEVEL || gap >= REACH) continue;
    const one = ONE * shelterAt(gap) * across(gap, (r.x || 0) - x);
    all += one;
    if (one > best) best = one;
  }
  return best ? best + (MOST - best) * (1 - Math.exp(-MORE * (all - best))) * (best / ONE) : 0;
}

// Those who ride with me now (state 1: riding)
export const mates = (s, others) => others.filter((r) => r.state === 1 && r.v > 1 && !r.quiet && !r.jumped && r.shown != null && Math.abs(r.shown - s) <= GROUP);

/**
 * @param {number} s  where I am (m)
 * @param {{ name, shown, x, v, state, quiet, jumped }[]} others
 * @param {number} x  where I am on the lane (m)
 * @returns {{ save, behind, gap, name, wheels, wheel } | null}  null: riding alone
 *   save: share of the resistance of the air that is taken away (0 to 1)
 *   behind: somebody of the group is in front of me
 *   gap, name: the closest one in front; wheels, wheel: how many follow me, the first one
 */
export function draftOf(s, others, x = 0) {
  const near = mates(s, others);
  if (!near.length) return null;
  const ahead = near.filter((r) => r.shown - s > LEVEL).sort((a, b) => a.shown - b.shown);
  const wheels = near.filter((r) => s - r.shown > LEVEL && s - r.shown < REACH).sort((a, b) => b.shown - a.shown), first = ahead[0];
  return { save: savedAt(s, x, ahead), behind: !!first, gap: first ? first.shown - s : null, name: first ? first.name : null, wheels: wheels.length, wheel: wheels.length ? wheels[0].name : null };
}

// The watts that it would take to go as fast without anybody in front
export const wattsSaved = (phys, save, altitude) => (0.5 * phys.constructor.airDensity(altitude) * phys.cda * phys.v ** 3 * save) / phys.eff;
