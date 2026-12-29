// « Rouler ce segment »: on its GPX, or, when it has none (drawn on the map, or its GPX was
// deleted), on a GPX made of its own line the first time.
import { api } from '../api.js';
import { toast } from '../ui/dom.js';
import { giveRoute } from '../stats/segmentlib.js';
import { saveRouteFromPoints } from './routes.js';
import { openSetup } from './setup.js';

export async function rideSegment(s) {
  try {
    if (!(await api.routes.list()).some((r) => r.id === s.routeId)) {
      const line = await api.segments.get(s.id), { doc, route } = await saveRouteFromPoints(s.name, line.points, 'gpx');
      await giveRoute(s, doc, route.length);
      toast(`« ${s.name} » a maintenant son GPX dans vos parcours.`, 'ok', 5000);
    }
    await openSetup(s.routeId, { start: s.start, end: s.end, mode: 'once' });
  } catch (e) {
    toast(`Ce segment ne peut pas être roulé : ${e.message || e}`, 'error', 7000);
  }
}
