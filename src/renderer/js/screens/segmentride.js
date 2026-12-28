// « Rouler ce segment »: on its GPX, or, when it has none (drawn on the map, or its GPX was
// deleted), on a GPX made of its own line the first time.
import { api } from '../api.js';
import { segmentLine } from '../stats/segments.js';
import { RUN_UP } from '../route/runup.js';
import { findLead, leadOf, noLead, putLead, sameStart } from './runup.js';
import { toast } from '../ui/dom.js';
import { giveRoute } from '../stats/segmentlib.js';
import { saveRouteFromPoints } from './routes.js';
import { openSetup } from './setup.js';

const LEAST = 300; // m of road before the segment, on its own route: less is not enough to get going

// It begins where its route begins: another route of the library, made for it once, comes from
// further back. (The rider's own GPX is left as it is.) -> its id, or null
async function withLead(s, points, routes, on) {
  const had = routes.find((r) => r.runFor === s.id), doc = had && (await api.routes.get(had.id));
  if (doc && sameStart(doc.lead, points) && Math.abs(had.distance - doc.lead.m - s.length) < 30) return had.id;
  const lead = await findLead({ line: segmentLine(points), box: s.box }, points, { seg: s });
  if (!lead) return null;
  if (had) return await putLead(had.id, lead, points), had.id;
  const made = await saveRouteFromPoints(`${s.name} (avec élan)`, [...lead.points, ...points], 'gpx', { folder: (on && on.folder) || null, lead: leadOf(lead, points, !!(on && on.terrain)) });
  await api.routes.patchMeta(made.doc.id, { lead: lead.m, runFor: s.id });
  return made.doc.id;
}

export async function rideSegment(s) {
  try {
    const line = await api.segments.get(s.id), routes = await api.routes.list(), on = routes.find((r) => r.id === s.routeId);
    if (!on) {
      const { doc, route } = await saveRouteFromPoints(s.name, line.points, 'gpx');
      await giveRoute(s, doc, route.length);
      toast(`« ${s.name} » a maintenant son GPX dans vos parcours.`, 'ok', 5000);
    }
    // its route comes from further back: one starts there
    if (s.start >= LEAST) return void (await openSetup(s.routeId, { start: Math.max(0, s.start - RUN_UP), end: s.end, mode: 'once', lead: { m: Math.min(s.start, RUN_UP), at: s.start, name: s.name } }));
    const id = await withLead(s, line.points, routes, on);
    if (id) return void (await openSetup(id, { mode: 'once' }));
    noLead();
    await openSetup(s.routeId, { start: s.start, end: s.end, mode: 'once' });
  } catch (e) {
    toast(`Ce segment ne peut pas être roulé : ${e.message || e}`, 'error', 7000);
  }
}
