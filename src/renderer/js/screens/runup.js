// The road that leads to a segment, for a duel: found once, kept with the route that is ridden.
import { api } from '../api.js';
import { boxOfTrack } from '../cloud/group.js';
import { readRide } from '../cloud/ownstrava.js';
import { fromMap, fromRide, fromRoute, long, RUN_UP } from '../route/runup.js';
import { isOff } from '../stats/segmentlib.js';
import { outsideRuns } from '../stats/outside.js';
import { loadRideMetas } from '../stats/records.js';
import { boxHolds, findPasses } from '../stats/segments.js';
import { toast } from '../ui/dom.js';
import { replaceTrack } from './retrack.js';

const ENOUGH = RUN_UP * 0.95, READ = 40; // m; rides read at most
const lengthTo = (points, segment) => Math.round(long([...points, segment[0]]));

/**
 * q: { line, box } of the segment, points: its road. own: the passage one rides against, when it
 * is mine ({ ride, t0 }); seg: the same one in my « Segments ».
 * -> { points, m, from: 'record' | 'ride' | 'route' | 'map' } or null
 */
export async function findLead(q, points, { own = null, seg = null } = {}) {
  let best = null;
  const keep = (got, from) => {
    const m = got ? lengthTo(got, points) : 0;
    if (m > (best ? best.m : 0)) best = { points: got, m, from };
    return best && best.m >= ENOUGH;
  };
  // the passage itself, then my best ones
  const runs = [...(own ? [own] : []), ...((seg && seg.efforts) || []).filter((e) => !isOff(seg, e)).sort((a, b) => a.sec - b.sec).slice(0, 8)], read = new Set();
  for (const e of runs) {
    const doc = await readRide(e.ride).catch(() => null);
    if (doc && doc.samples && keep(fromRide(doc.samples, e.t0, points), 'record')) return best;
    if (e === own && best) return best; // (the same road as in the record, even if it is shorter)
  }
  // any ride of mine that goes over it
  const metas = await loadRideMetas(), near = [...metas, ...(await outsideRuns(metas))].filter((r) => boxHolds(r.box, q.box)).slice(0, READ);
  for (const r of near) {
    if (read.has(r.id)) continue;
    read.add(r.id);
    const doc = await readRide(r.id).catch(() => null);
    if (!doc || !doc.samples || (doc.route && doc.route.synthetic)) continue;
    for (const p of findPasses(q.line, doc.samples)) if (keep(fromRide(doc.samples, p.t0, points), 'ride')) return best;
    await new Promise((ok) => setTimeout(ok)); // (the page stays usable)
  }
  // a route of the library
  for (const r of await api.routes.list()) {
    if (r.source === 'demo' || r.lead || !boxHolds(boxOfTrack(r.trk), q.box, 0.002)) continue;
    const doc = await api.routes.get(r.id).catch(() => null);
    if (doc && keep(fromRoute(doc.points, q.line, points), 'route')) return best;
  }
  if (best) return best;
  keep(await fromMap(points, api.roads).catch((e) => (console.warn('road to a segment', e.message), null)), 'map');
  return best;
}

/** What is written in the route that holds it */
export const leadOf = (lead, segment, relief = false) => ({ m: lead.m, from: lead.from, to: segment[0].slice(0, 2), ...(relief ? { relief } : {}) });

/** The route of the library gets this road before its segment. (Its rides keep the road they were made on) */
export async function putLead(id, lead, segment) {
  const { cloud, runFor } = (await api.routes.list()).find((r) => r.id === id) || {}, was = await api.routes.get(id);
  await replaceTrack(id, [...lead.points, ...segment]);
  const doc = await api.routes.get(id), meta = (await api.routes.list()).find((r) => r.id === id);
  // (nobody changed this route by hand: there is no « track as it was imported » to go back to)
  if (!was.edited) delete doc.first, delete doc.edited;
  doc.lead = leadOf(lead, segment, !!was.terrain || !!(was.lead && was.lead.relief));
  await api.routes.save(doc, { ...meta, lead: lead.m, ...(cloud ? { cloud } : {}), ...(runFor ? { runFor } : {}) });
}

export const sameStart = (lead, segment) => !!lead && Math.abs(lead.to[0] - segment[0][0]) < 2e-5 && Math.abs(lead.to[1] - segment[0][1]) < 2e-5;
export const noLead = () => void toast('Aucune route n’a été trouvée avant ce segment : vous partirez arrêté, sur la ligne.', 'warn', 8000);
