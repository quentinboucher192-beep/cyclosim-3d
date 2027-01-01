// Every ride there is, once each: those of the History and those that only « Mon plan » has
// (Strava without a power meter, files of a watch, typed in). For whatever counts kilometres,
// hours, climbing, load or days. What asks for a ride second by second keeps loadRideMetas().
import { api } from '../api.js';
import { state } from '../state.js';
import { fromPlan, linkSent } from '../workout/allrides.js';
import { loadOfRide } from '../workout/planadapt.js';
import { loadOutside } from './colrides.js';
import { loadRideMetas, newRecords } from './records.js';
import { traceOf } from './trace.js';

export const traceOfPoints = (points) => traceOf({ lat: points.map((p) => p[0]), lon: points.map((p) => p[1]) });

/** Those that only the plan has, as summaries of the History (id « plan:… », sent: what the plan keeps of it),
 *  with the road they took ('' without a GPS track) and their best powers when they were measured */
export async function planRides(own) {
  const plan = state.settings.ftpPlan, P = state.settings.profile || {};
  if (linkSent(plan, own)) void state.save();
  const only = fromPlan(plan, own), out = [];
  if (!only.length) return out;
  await loadOutside(own).catch((e) => console.warn('climbs of the plan', e)); // (those kept before the climbs were looked for)
  const [tracks, seen] = await Promise.all([api.tracks.list(), api.outside.list().catch(() => [])]), kept = new Map(tracks.map((t) => [t.id, t])), runs = new Map(seen.map((m) => [m.id, m]));
  for (const r of only) {
    const t = kept.get(r.sent.id), run = runs.get(`out-${r.sent.id}`);
    if (t && t.trace === undefined) {
      // (kept before its road was written with it)
      const doc = await api.tracks.get(t.id).catch(() => null);
      t.trace = doc ? traceOfPoints(doc.points) : '';
      await api.tracks.patchMeta(t.id, { trace: t.trace }).catch((e) => console.warn('track', e));
    }
    out.push({ ...r, createdAt: r.sent.at || (run && run.createdAt) || r.createdAt, trace: (t && t.trace) || '', cols: r.sent.cols || [], weightKg: r.weightKg || P.weightKg || null, tss: r.tss || Math.round(loadOfRide(r.sent, P.maxHr)) || 0 });
  }
  return out;
}

/** Newest first, as loadRideMetas(). The summary of a ride of the plan has « sent » */
export async function loadEveryRide(onProgress) {
  const own = await loadRideMetas(onProgress), more = await planRides(own).catch((e) => (console.warn('rides of the plan', e), []));
  if (!more.length) return own;
  const all = [...own, ...more].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  // (the records that each of them has beaten on its day)
  all.forEach((r, i) => r.sent && r.curve[1] && (r.prs = newRecords(r.curve, all.slice(i + 1))));
  return all;
}
