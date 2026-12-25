// Riding in the wheels of real people: the air saved by who follows. The one in front
// is never helped, not even by somebody close behind. Pure computations.
//
// Gaps are measured from bike to bike (m), as on the road of the ride.
export const GROUP = 50; // m: farther than that, they are not riding together
export const REACH = 10; // m: farther than that, there is no shelter left
const LEVEL = 0.5; // m: side by side, nobody shelters nobody
const FULL = 2.5; // m: in the wheel
const LINE = 5; // m between two riders of one line
const SAVED = [0.3, 0.34, 0.36]; // second, third, fourth and next of the line

// Share of the shelter that is left at this gap: 0 to 1
export function shelterAt(gap) {
  if (gap <= LEVEL || gap >= REACH) return 0;
  if (gap < 1.5) return gap - LEVEL;
  return gap <= FULL ? 1 : ((REACH - gap) / (REACH - FULL)) ** 1.5;
}

/**
 * @param {number} s  where I am (m)
 * @param {{ name, shown, v, state, quiet, jumped }[]} others  (state 1: riding)
 * @returns {{ save, behind, gap, name, wheels, wheel } | null}  null: riding alone
 *   save: share of the resistance of the air that is taken away (0 to 1)
 *   behind: somebody of the group is in front of me
 *   gap, name: the closest one in front; wheels, wheel: how many follow me, the first one
 */
export function draftOf(s, others) {
  const near = others.filter((r) => r.state === 1 && r.v > 1 && !r.quiet && !r.jumped && r.shown != null && Math.abs(r.shown - s) <= GROUP);
  if (!near.length) return null;
  const ahead = near.filter((r) => r.shown - s > LEVEL).sort((a, b) => a.shown - b.shown);
  const wheels = near.filter((r) => s - r.shown > LEVEL && s - r.shown < REACH).sort((a, b) => b.shown - a.shown);
  let line = 0, at = s;
  for (const r of ahead) {
    if (r.shown - at > (line ? LINE : REACH)) break;
    line++;
    at = r.shown;
  }
  const first = ahead[0], gap = first ? first.shown - s : null;
  return {
    save: line ? SAVED[Math.min(line, SAVED.length) - 1] * shelterAt(gap) : 0,
    behind: !!first, gap, name: first ? first.name : null, wheels: wheels.length, wheel: wheels.length ? wheels[0].name : null,
  };
}

// The watts that it would take to go as fast without anybody in front
export const wattsSaved = (phys, save, altitude) => (0.5 * phys.constructor.airDensity(altitude) * phys.cda * phys.v ** 3 * save) / phys.eff;
