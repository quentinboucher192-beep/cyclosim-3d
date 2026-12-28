// My best time over a shared segment in the rides that come from Strava. Strava lets its
// activities be shown to their own rider only: this is worked out here and shown here, it
// is never sent. (The times that everybody sees come from group.js.)
import { api } from '../api.js';
import { loadRideMetas } from '../stats/records.js';
import { getRun, outsideRuns } from '../stats/outside.js';
import { boxHolds, effortsOf } from '../stats/segments.js';
import { isOff } from '../stats/segmentlib.js';

const known = new Map(); // « segment ride » -> its best passage or null, as long as the app is open
const quicker = (a, b) => (!a || (b && b.sec < a.sec) ? b : a);

/**
 * q: a segment with its line, its box and its profile (group.detailOf); stop(): true to give up.
 * mine: the same one in my « Segments », whose passages are already known.
 * -> { sec, w, wkg, est, date, ride } or null
 */
export async function ownStrava(q, mine = null, stop = () => false) {
  const metas = await loadRideMetas(), rides = [...metas.filter((r) => r.strava && r.strava.imported), ...(await outsideRuns(metas)).filter((r) => r.activity)];
  let best = null;
  for (const r of rides) {
    if (!boxHolds(r.box, q.box)) continue;
    const key = `${q.id} ${r.id}`, read = mine && (mine.seen || {})[r.id];
    if (!read && !known.has(key)) {
      const doc = await (r.outside ? getRun(r.id) : api.rides.get(r.id)).catch(() => null);
      known.set(key, (doc ? effortsOf(q.line, q.length, doc, false, q.prof) : []).reduce(quicker, null));
      await new Promise((ok) => setTimeout(ok)); // (the page stays usable)
      if (stop()) return null;
    }
    // (without those that the rider leaves out)
    const e = read ? (mine.efforts || []).filter((x) => x.ride === r.id && !isOff(mine, x)).reduce(quicker, null) : known.get(key);
    if (e) best = quicker(best, { ...e, date: r.createdAt });
  }
  return best;
}
