// The climbs of a route: those of its portions (sections.js), so that every
// screen speaks of the same climbs.
import { computeSections } from './sections.js';

export function findClimbs(route, { places = null } = {}) {
  if (!(route.length > 200)) return [];
  return computeSections((d) => route.elevationAt(d), route.length, { places })
    .filter((s) => s.kind === 'climb')
    .map((s) => ({ start: s.start, end: s.end, length: s.length, gain: s.e1 - s.e0, avg: s.avg, max: s.max, top: s.top, name: s.name }));
}
