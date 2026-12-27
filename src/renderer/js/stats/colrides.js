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

export const colsOfTrack = (points, t = null, cols = undefined) => {
  const lat = points.map((p) => p[0]), lon = points.map((p) => p[1]);
  return climbedCols({ lat, lon, t }, boxOf(lat, lon), cols);
};

/** A climb just made (or changed): the rides that went up it before. -> how many */
export async function lookBack(id) {
  const c = colOf(id), box = c && [Math.min(...c.marks.map((m) => m[0])), Math.min(...c.marks.map((m) => m[1])), Math.max(...c.marks.map((m) => m[0])), Math.max(...c.marks.map((m) => m[1]))];
  if (!c) return 0;
  const holds = (b) => b && b[0] <= box[0] + 0.002 && b[1] <= box[1] + 0.003 && b[2] >= box[2] - 0.002 && b[3] >= box[3] - 0.003;
  let n = 0;
  // (what the ride had of it before is replaced)
  const put = (cols, found) => {
    if (found.length) n++;
    return [...(cols || []).filter((x) => x.id !== id), ...found];
  };
  const changes = (cols, found) => found.length || (cols || []).some((x) => x.id === id);
  for (const m of await api.rides.list()) {
    try {
      const doc = holds(m.box) ? await api.rides.get(m.id) : null, found = doc ? climbedCols(doc.samples || {}, m.box, [c]) : [];
      if (changes(m.cols, found)) await api.rides.patchMeta(m.id, { cols: put(m.cols, found) });
    } catch (e) {
      console.warn('climb of a ride', e);
    }
  }
  const plan = state.settings.ftpPlan, sent = ((plan && plan.sent) || []).filter((x) => !x.ride && x.cols);
  if (!sent.length) return n;
  const kept = new Set((await api.tracks.list()).map((t) => t.id));
  let saved = false;
  for (const x of sent) {
    try {
      const doc = kept.has(x.id) ? await api.tracks.get(x.id) : null, found = doc ? colsOfTrack(doc.points, null, [c]) : [];
      if (changes(x.cols, found)) (x.cols = put(x.cols, found)), (saved = true);
    } catch (e) {
      console.warn('climb of a ride', e);
    }
  }
  if (saved) await state.save();
  return n;
}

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
