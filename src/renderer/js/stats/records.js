// Ride summaries for the statistics: loading (with a one-time upgrade of rides
// saved by older versions), period filters and personal records.
import { api } from '../api.js';
import { state } from '../state.js';
import { withSent } from '../workout/allrides.js';
import { rideMeta, computeSummary, RIDE_META_VERSION } from '../ride/session.js';
import { bestOf, RECORD_DURATIONS } from './power.js';
import { simulated } from './simulated.js';

let upgraded = null;
const tried = new Set(); // summaries that could not be rebuilt: not asked for again

// All ride summaries, newest first. Older summaries without a power curve are
// rebuilt once from the full ride documents.
export async function loadRideMetas(onProgress) {
  while (upgraded) {
    const was = upgraded;
    await was;
    const list = await api.rides.list();
    // (older rides came since: a backup put back)
    if (!list.some((m) => (m.v || 0) < RIDE_META_VERSION && !tried.has(m.id))) return list;
    if (was === upgraded) break;
  }
  upgraded = upgrade(onProgress);
  upgraded.catch(() => (upgraded = null));
  return upgraded;
}

async function upgrade(onProgress) {
  const list = await api.rides.list(), date = (m) => +new Date(m.createdAt);
  // (the oldest first: the records that a ride has beaten are those of its day)
  const old = list.filter((m) => (m.v || 0) < RIDE_META_VERSION && !tried.has(m.id)).sort((a, b) => date(a) - date(b));
  let done = 0;
  for (const m of old) {
    onProgress && onProgress(++done, old.length);
    tried.add(m.id);
    try {
      const doc = await api.rides.get(m.id);
      if (!doc || !doc.samples) continue;
      if (!doc.summary) doc.summary = computeSummary(doc.samples, doc.profile?.ftp || 0);
      const meta = rideMeta(doc), prs = meta.sim ? [] : newRecords(meta.curve, withSent(state.settings.ftpPlan, list).filter((x) => date(x) < date(m)));
      if (prs.join() !== (doc.prs || []).join()) {
        doc.prs = prs;
        meta.prs = meta.sim ? null : prs;
        await api.rides.save(doc, meta);
      } else await api.rides.saveMeta(meta);
      list[list.indexOf(m)] = meta;
    } catch (e) {
      console.warn('upgrade', m.id, e);
    }
  }
  return list;
}

export const PERIODS = [
  { id: '7', label: '7 jours', days: 7 },
  { id: '30', label: '30 jours', days: 30 },
  { id: '90', label: '90 jours', days: 90 },
  { id: '365', label: '12 mois', days: 365 },
  { id: 'all', label: 'Tout', days: null },
];

export function periodStart(id, now = new Date()) {
  const p = PERIODS.find((x) => x.id === id);
  if (!p || !p.days) return null;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - p.days + 1);
  return d;
}

export function inPeriod(list, id) {
  const from = periodStart(id);
  return from ? list.filter((m) => new Date(m.createdAt) >= from) : list.slice();
}

export function asCurveItems(list) {
  return list.map((m) => ({ curve: m.curve, weightKg: m.weightKg, id: m.id, name: m.name, date: m.createdAt }));
}

// (what the simulator gave is never a record: stats/simulated.js)
export function recordsOf(list) {
  return bestOf(asCurveItems(list.filter((m) => !m.sim)));
}

// Durations (from RECORD_DURATIONS) where `curve` beats every other ride.
// A first ever value is not counted as a record.
export function newRecords(curve, others) {
  const prev = recordsOf(others);
  return RECORD_DURATIONS.filter((d) => curve[d] != null && prev[d] && curve[d] > prev[d].w);
}

export function totals(list) {
  const t = { rides: list.length, distance: 0, duration: 0, ascent: 0, kj: 0, tss: 0 };
  for (const m of list) {
    t.distance += m.distance || 0;
    t.duration += m.duration || 0;
    t.ascent += m.ascent || 0;
    t.kj += m.kj || 0;
    t.tss += m.tss || 0;
  }
  return t;
}

// Monday 00:00 of the week containing `date`.
export function weekStart(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

// Buckets (weeks or months) covering the period, oldest first, with the
// summed `metric` ('duration' | 'distance' | 'tss' | 'ascent').
export function buckets(list, periodId, metric) {
  const now = new Date();
  const byMonth = periodId === '365' || periodId === 'all';
  const out = [];
  if (byMonth) {
    let first = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    if (periodId === 'all' && list.length) {
      const oldest = new Date(Math.min(...list.map((m) => +new Date(m.createdAt))));
      const o = new Date(oldest.getFullYear(), oldest.getMonth(), 1);
      if (o < first) first = o;
    }
    for (let d = new Date(first); d <= now; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      out.push({ start: d, end: new Date(d.getFullYear(), d.getMonth() + 1, 1), value: 0, rides: 0, kind: 'month' });
    }
  } else {
    const weeks = periodId === '7' ? 4 : periodId === '30' ? 8 : 13;
    const cur = weekStart(now);
    for (let i = weeks - 1; i >= 0; i--) {
      const s = new Date(cur);
      s.setDate(s.getDate() - 7 * i);
      const e = new Date(s);
      e.setDate(e.getDate() + 7);
      out.push({ start: s, end: e, value: 0, rides: 0, kind: 'week' });
    }
  }
  for (const m of list) {
    const t = new Date(m.createdAt);
    const b = out.find((x) => t >= x.start && t < x.end);
    if (!b) continue;
    b.value += m[metric] || 0;
    b.rides++;
  }
  return out;
}

/** The durations (s) where a ride holds the record of the rider: more than in any other of the rides */
export function beatenIn(doc, curve, metas) {
  return simulated(doc) ? [] : newRecords(curve, metas.filter((m) => m.id !== doc.id));
}
