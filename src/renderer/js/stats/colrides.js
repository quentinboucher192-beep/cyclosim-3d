// The climbs of the rides that only « Mon plan » has (Strava without a power
// meter, files of a watch): what the trophies count beside the History.
import { api } from '../api.js';
import { state } from '../state.js';
import { climbedCols } from '../route/climbedcols.js';
import { boxOf } from './segments.js';
import { colOf } from '../route/cols.js';
import { fromPlan } from '../workout/allrides.js';
import { setOutside } from './palmares.js';
import { toast } from '../ui/dom.js';

export const colsOfTrack = (points, t = null) => {
  const lat = points.map((p) => p[0]), lon = points.map((p) => p[1]);
  return climbedCols({ lat, lon, t }, boxOf(lat, lon));
};

// Reads once the tracks that were kept before the climbs were looked for
export async function loadOutside(rides) {
  const plan = state.settings.ftpPlan, sent = (plan && plan.sent) || [];
  const old = sent.filter((x) => !x.ride && !x.cols);
  if (old.length) {
    const kept = new Set((await api.tracks.list()).map((t) => t.id));
    for (const x of old) {
      try {
        const doc = kept.has(x.id) ? await api.tracks.get(x.id) : null;
        x.cols = doc ? colsOfTrack(doc.points) : [];
      } catch (e) {
        console.warn('climbs of a ride', e);
      }
    }
    await state.save();
  }
  const list = fromPlan(plan, rides).filter((r) => r.sent.cols && r.sent.cols.length);
  setOutside(list.map((r) => ({ id: r.id, createdAt: r.createdAt, cols: r.sent.cols, only: true })));
}

/** Says the climbs that rides just imported have validated. had: the ids known before */
export function sayCols(cols, had) {
  const names = [...new Set(cols.filter((c) => !had.has(c.id)).map((c) => (colOf(c.id) || {}).name).filter(Boolean))];
  if (names.length) toast(`${names.length > 1 ? `${names.length} cols validés` : 'Col validé'} : ${names.slice(0, 5).join(', ')}${names.length > 5 ? '…' : ''}`, 'ok', 14000);
}
