// The track of a route of the library is changed in place: same route, same folder.
// The rides made on it keep the line that was ridden (each has its own copy); what
// hangs on the route by a distance follows (route/retrack.js).
import { sharedOf } from '../cloud/group.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { miniProfile, Route, routeMeta } from '../route/route.js';
import { follow, followPortions, followStretch, sameWay } from '../route/retrack.js';
import { DRAWN, listSegments } from '../stats/segmentlib.js';
import { viewAdded } from '../views/manager.js';
import { reliefLeft } from '../world/tileuse.js';

/** The road of a ride, when its route is no longer the same or has gone: for its scenery; else null */
export async function ownRoad(doc) {
  const own = doc.route && !doc.route.synthetic && Array.isArray(doc.route.points) ? doc.route : null;
  if (!own) return null;
  const now = doc.routeId ? await api.routes.get(doc.routeId).catch(() => null) : null;
  return now && sameWay(now.points, own.points) ? null : { id: `road-${doc.id}`, name: own.name || doc.routeName || doc.name, points: own.points };
}

/** -> { route, segments: [kept, of], lost: portions of the rider that are gone, missing: tiles of its scenery to download, shared: it was in the clan } */
export async function replaceTrack(id, points, { back = false } = {}) {
  const [doc, metas] = await Promise.all([api.routes.get(id), api.routes.list()]), meta = metas.find((m) => m.id === id);
  if (!doc || !meta) throw new Error('Ce parcours n’est plus dans la bibliothèque.');
  const was = new Route(doc), now = new Route({ id, name: doc.name, points }), at = follow(was, now);
  const next = { ...doc, points, edited: new Date().toISOString() };
  // (the track that was imported stays at hand, whatever the number of changes)
  if (back) delete next.first, delete next.edited;
  else next.first ??= { at: doc.createdAt, points: doc.points, ...(doc.gpxEle ? { gpxEle: doc.gpxEle, relief: doc.relief } : {}) };
  // (the altitudes are those of the new points)
  delete next.gpxEle;
  delete next.relief;
  if (back && doc.first && doc.first.gpxEle) Object.assign(next, { gpxEle: doc.first.gpxEle, relief: doc.first.relief });
  const { portions, lost } = followPortions(doc.portions, at);
  if (portions) next.portions = portions;
  if (doc.places && doc.places.list) next.places = { ...doc.places, list: doc.places.list.map((p) => ({ ...p, d: at(p.d) })).filter((p) => p.d != null).sort((a, b) => a.d - b.d) };
  // (it may go where nothing was downloaded)
  const { terrain, missing } = await reliefLeft(now, doc.terrain);
  if (doc.terrain) next.terrain = terrain;
  // the figures of the card; the kinds of road are counted again; a route shared with
  // the clan is no longer the one of its ranking
  const { surface, cloud, ...kept } = meta, there = sharedOf(meta);
  const fresh = { ...kept, ...(there.length ? { wasShared: there } : {}), ...routeMeta(now), name: doc.name, prof: miniProfile(now), terrain, reliefFromDem: !!next.gpxEle };
  await api.routes.save(next, fresh);
  // the pictures of the places
  const pics = await api.places.list(id).catch(() => []);
  if (pics.length) await api.places.move(id, pics.map((p) => at(p.d))).catch((e) => console.warn('pictures of the route', e));
  // the segments: at their new place on the route; those whose road changed keep their own
  // line, and all their passages
  const segs = (await listSegments()).filter((s) => s.routeId === id);
  let stay = 0;
  for (const s of segs) {
    const w = followStretch(at, s.start, s.end), r1 = (v) => Math.round(v * 10) / 10;
    if (w) stay++;
    await api.segments.saveMeta(w ? { ...s, start: r1(w.start), end: r1(w.end) } : { ...s, routeId: DRAWN, routeName: 'Tracé sur la carte', start: 0, end: s.length, relief: null });
  }
  // the sessions of the plan prepared on it: worked out again when they are opened
  const plan = state.settings.ftpPlan;
  let touched = false;
  for (const [k, c] of Object.entries((plan && plan.routes) || {})) {
    if (!c || c.routeId !== id) continue;
    const { sec, dist, load, ...rest } = c;
    plan.routes[k] = { ...rest, picks: {}, ...(c.pick != null ? { pick: 0 } : {}) };
    touched = true;
  }
  if (touched) await state.save();
  viewAdded(fresh);
  return { route: now, segments: [stay, segs.length], lost, missing, shared: !!cloud };
}

/** The track as it was imported */
export async function restoreTrack(id) {
  const doc = await api.routes.get(id);
  return doc && doc.first ? replaceTrack(id, doc.first.points, { back: true }) : null;
}
