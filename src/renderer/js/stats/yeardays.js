// The rides of a year, day by day, for the calendar of the history. Pure.
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayOf = (m) => key(new Date(m.createdAt));
export const MEASURES = { time: ['Temps', (m) => m.duration / 60], km: ['Distance', (m) => m.distance / 1000], up: ['Dénivelé', (m) => m.ascent || 0], load: ['Charge', (m) => m.tss || 0] };
export const yearsIn = (list, now) => [...new Set([now.getFullYear(), ...list.map((m) => new Date(m.createdAt).getFullYear())])].sort((a, b) => b - a);

/**
 * list: metas, year, what: a measure
 * -> { days: [{ key, col, row, v, level 0..4, ids }], cols, months: [{ m, col, total, n }], total, n, active, weeks (longest run), best }
 */
export function yearDays(list, year, what, now) {
  const value = MEASURES[what][1], by = new Map();
  for (const m of list) {
    const k = dayOf(m);
    if (+k.slice(0, 4) !== year) continue;
    const q = by.get(k) || { v: 0, ids: [] };
    q.v += value(m) || 0;
    q.ids.push(m.id);
    by.set(k, q);
  }
  // (levels by quarters of the days that were ridden: one huge day does not dull the others)
  const sorted = [...by.values()].map((q) => q.v).filter((v) => v > 0).sort((a, b) => a - b), at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const steps = [at(0.25), at(0.5), at(0.75)], today = key(now), first = (new Date(year, 0, 1).getDay() + 6) % 7, days = [], months = Array.from({ length: 12 }, (_, m) => ({ m, col: 0, total: 0, n: 0 }));
  let total = 0, n = 0, best = null, run = 0, weeks = 0;
  const ridden = new Set();
  for (let i = 0, d = new Date(year, 0, 1, 12); d.getFullYear() === year; i++, d = new Date(year, 0, 1 + i, 12)) {
    const k = key(d), q = by.get(k), col = Math.floor((i + first) / 7), month = months[d.getMonth()];
    if (d.getDate() === 1) month.col = col;
    const v = q ? q.v : 0;
    days.push({ key: k, col, row: (i + first) % 7, v, level: q ? 1 + steps.filter((s) => v >= s && v > sorted[0]).length : 0, ids: q ? q.ids : [], next: k > today });
    if (!q) continue;
    total += v;
    n += q.ids.length;
    month.total += v;
    month.n += q.ids.length;
    ridden.add(col);
    if (!best || v > best.v) best = days[days.length - 1];
  }
  const cols = days[days.length - 1].col + 1;
  for (let c = 0; c < cols; c++) (run = ridden.has(c) ? run + 1 : 0), (weeks = Math.max(weeks, run));
  return { days, cols, months, total, n, active: by.size, weeks, best };
}

const plain = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// The rides that hold every word typed: name, route, session, note
export function searched(list, text) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return words.length ? list.filter((m) => {
    const all = plain([m.name, m.routeName, m.workout, m.note && m.note.text].join(' '));
    return words.every((w) => all.includes(w));
  }) : list;
}
