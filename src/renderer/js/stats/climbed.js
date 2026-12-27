// What a ride went over: the rider's own segments, and the real climbs of its route
// (from the 4th category), with the time and the mean power of each passage. For
// the description sent to Strava.
import { api } from '../api.js';
import { Route } from '../route/route.js';
import { portionsOf } from '../route/portions.js';
import { sameWay } from '../route/retrack.js';
import { climbCategory } from '../route/sections.js';
import { fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { effortsOf, segmentLine, segmentPoints } from './segments.js';
import { draftedIn, listSegments, updateRide } from './segmentlib.js';

// -> [{ name, length, avg, own, passes: [{ t0, sec, w, wkg }] }] in the order of the ride
export async function climbedIn(doc) {
  const S = doc.samples;
  if (!S || !S.t || !S.t.length || (doc.route && doc.route.synthetic)) return [];
  const out = [];
  const all = await listSegments(), more = await draftedIn(all, doc), went = new Set([...(await updateRide(all, doc)), ...more.map((d) => d.seg)]);
  // (those ridden in the wheels are no records, but they were ridden)
  for (const s of went) out.push({ name: s.name, length: s.length, avg: s.avg, own: true, passes: [...(s.efforts || []).filter((e) => e.ride === doc.id), ...more.filter((d) => d.seg === s).flatMap((d) => d.passes)] });
  // (the route of the library, unless its track was changed since)
  const now = doc.routeId && (await api.routes.get(doc.routeId).catch(() => null)), ridden = doc.route && doc.route.points;
  const taken = out.flatMap((s) => s.passes), lib = now && (!ridden || sameWay(now.points, ridden)) ? now : doc.route;
  if (lib && lib.points && lib.points.length > 1) {
    const route = new Route(lib);
    for (const q of portionsOf(route, lib).list) {
      if (q.kind !== 'climb' || !climbCategory(q.length, q.avg)) continue;
      // (not twice the same road: a segment that covers most of it says it already)
      const passes = effortsOf(segmentLine(segmentPoints(route, q.start, q.end)), q.length, doc, true).filter((e) => !taken.some((o) => Math.min(o.t0 + o.sec, e.t0 + e.sec) - Math.max(o.t0, e.t0) > 0.6 * e.sec));
      if (passes.length) out.push({ name: q.name, length: q.length, avg: q.avg, own: false, passes });
    }
  }
  for (const s of out) s.passes.sort((a, b) => a.t0 - b.t0);
  return out.filter((s) => s.passes.length).sort((a, b) => a.passes[0].t0 - b.passes[0].t0);
}

// The lines of the description. room: how many letters are left
export function climbedText(list, room = 1500) {
  if (!list.length) return '';
  const lines = ['Cols et segments :'], watts = (e) => `${fmtNum(e.w)} W moy.${e.wkg != null ? ` (${fmtNum(e.wkg, 2)} W/kg)` : ''}`;
  for (const s of list) {
    const best = s.passes.reduce((a, b) => (b.sec < a.sec ? b : a)), n = s.passes.length;
    const line = `${s.avg >= 2 ? '▲' : s.avg <= -2 ? '▼' : '•'} ${s.name} · ${fmtKm(s.length, s.length < 10000 ? 2 : 1)}${Math.abs(s.avg) >= 0.3 ? ` à ${fmtNum(s.avg, 1)} %` : ''} · ${n > 1 ? `${n} passages, le meilleur en ` : ''}${fmtTime(best.sec)} · ${watts(best)}`;
    if (lines.join('\n').length + line.length > room - 20) {
      lines.push('…');
      break;
    }
    lines.push(line);
  }
  return lines.join('\n');
}
