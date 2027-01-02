// Durations added up in a few numbers: how many, the total, the longest, and a
// histogram whose steps grow with the value (6 %: what is read from it is
// right to 3 %). Two of them can be put together: the days of a fortnight.
const STEP = Math.log(1.06);

export const tenth = (v) => Math.round(v * 10) / 10;
export const dist = () => ({ n: 0, total: 0, pire: 0, h: {} });

export function put(d, v) {
  if (!(v >= 0)) return;
  const k = v < 1 ? 0 : 1 + Math.round(Math.log(v) / STEP);
  d.n++;
  d.total = tenth(d.total + v);
  if (v > d.pire) d.pire = tenth(v);
  d.h[k] = (d.h[k] || 0) + 1;
}

export function join(a, b) {
  const out = { n: a.n + b.n, total: tenth(a.total + b.total), pire: Math.max(a.pire, b.pire), h: { ...a.h } };
  for (const k of Object.keys(b.h)) out.h[k] = (out.h[k] || 0) + b.h[k];
  return out;
}

// The value that a part q of them does not pass. under: how many more there
// were, too short to be timed (0 is the answer when it falls on them).
export function quantile(d, q, under = 0) {
  let rank = Math.ceil(q * (d.n + under)) - under;
  if (rank <= 0) return 0;
  for (const k of Object.keys(d.h).map(Number).sort((x, y) => x - y)) {
    rank -= d.h[k];
    if (rank <= 0) return Math.min(d.pire, k ? Math.exp((k - 1) * STEP) : 1);
  }
  return d.pire;
}
