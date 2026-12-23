// What the curves show: the samples of one passage over a segment, or of a
// whole ride, each quantity in a short array of its own, and the place of a
// passage among the others. Pure computations (no DOM, no storage).

const HOLE = 5; // s: a shorter hole in the measures is bridged by the line

const num = (v) => (v == null || !Number.isFinite(+v) ? NaN : +v);
// (a strap that says 0 says nothing; the feet that stop are a real cadence of 0)
const READ = { power: num, hr: (v) => num(v) || NaN, cad: num, speed: (v) => num(v) * 3.6 };
const NAMES = Object.keys(READ);

// Did this sensor give something during the ride?
const measured = (A) => Array.isArray(A) && A.some((v) => v > 0);

// The samples a to b of a quantity, each one averaged with its neighbours (half
// on each side). No measure: NaN.
function read(A, k, a, b, half) {
  const at = READ[k], out = new Float32Array(b - a + 1), last = A.length - 1;
  for (let i = a; i <= b; i++) {
    let v = at(A[i]);
    if (half && v === v) {
      let sum = 0, n = 0;
      for (let j = Math.max(0, i - half); j <= Math.min(last, i + half); j++) {
        const w = at(A[j]);
        if (w === w) (sum += w), n++;
      }
      v = sum / n;
    }
    out[i - a] = v;
  }
  return out;
}

function bridge(V) {
  let known = -1;
  for (let i = 0; i < V.length; i++) {
    if (V[i] !== V[i]) continue;
    const hole = i - known - 1;
    if (known >= 0 && hole > 0 && hole <= HOLE) for (let j = 1; j <= hole; j++) V[known + j] = V[known] + ((V[i] - V[known]) * j) / (hole + 1);
    known = i;
  }
  return V;
}

// { v, mean, max }, or null without any measure. The mean of the cadence leaves
// out the moments without pedalling, as in the summary of a ride.
function quantity(V, k, mean = null) {
  let sum = 0, n = 0, max = -Infinity, some = false;
  for (const v of V) {
    if (v !== v) continue;
    some = true;
    if (v > max) max = v;
    if (v > 0 || k !== 'cad') (sum += v), n++;
  }
  return some && max > 0 ? { v: bridge(V), mean: mean ?? (n ? sum / n : 0), max } : null;
}

// Value of a profile { e[], g[] } (regular steps over the length) at a distance.
function along(list, length, d) {
  const x = Math.max(0, Math.min(1, d / length)) * (list.length - 1), i = Math.min(list.length - 2, Math.floor(x));
  return list[i] + (list[i + 1] - list[i]) * (x - i);
}

// First index whose time is after t.
function after(T, t) {
  let lo = 0, hi = T.length;
  while (lo < hi) {
    const q = (lo + hi) >> 1;
    if (T[q] <= t) lo = q + 1;
    else hi = q;
  }
  return lo;
}

/**
 * The curves of one passage. Its distance goes from 0 to the length of the
 * segment, whatever the ride has measured: two passages can be compared place by
 * place.
 * @param {object} S samples of the ride
 * @param {object} e the passage { t0, sec, w, hr, kmh }
 * @param {object} seg the segment { length, prof }
 * @returns {{ n, t, d, alt, grade, sec, length, q }|null} t in seconds since its start, d in metres
 */
export function passageCurves(S, e, seg) {
  const T = (S && S.t) || [], n = T.length, t1 = e.t0 + e.sec, length = seg.length;
  if (n < 3 || !(e.sec > 0) || e.t0 >= T[n - 1]) return null;
  // each sample stands for the time since the one before: a is the first of the
  // passage, b the last one, that its end cuts
  const a = Math.min(n - 1, after(T, e.t0)), b = Math.min(n - 1, Math.max(a, after(T, t1 - 1e-6)));
  const m = b - a + 2, t = new Float32Array(m), D = new Float64Array(m), d = new Float32Array(m);
  t[m - 1] = e.sec;
  for (let i = a; i < b; i++) t[i - a + 1] = T[i] - e.t0;
  const own = measured(S.dist), when = (i, at) => {
    const i0 = Math.max(0, i - 1), dt = T[i] - T[i0];
    return S.dist[i0] + (S.dist[i] - S.dist[i0]) * (dt > 0 ? Math.max(0, Math.min(1, (at - T[i0]) / dt)) : 1);
  };
  if (own) D[0] = when(a, e.t0);
  for (let j = 1; j < m; j++) {
    const i = a + j - 1, go = own ? (j === m - 1 ? when(b, t1) : S.dist[i]) : D[j - 1] + (+(S.speed && S.speed[i]) || 0) * (t[j] - t[j - 1]);
    D[j] = Math.max(D[j - 1], +go || 0);
  }
  const total = D[m - 1] - D[0];
  for (let j = 0; j < m; j++) d[j] = total > 0 ? ((D[j] - D[0]) * length) / total : (t[j] * length) / e.sec;

  const q = {}, given = { power: e.w, hr: e.hr, speed: e.kmh };
  for (const k of NAMES) {
    if (!measured(S[k])) continue;
    const V = read(S[k], k, a, b, k === 'hr' ? 0 : 1), W = new Float32Array(m);
    W[0] = V[0];
    W.set(V, 1);
    const found = quantity(W, k, given[k]);
    if (found) q[k] = found;
  }
  const at = (list, own) => Float32Array.from(d, (x, j) => (seg.prof ? along(list, length, x) : num(own && own[Math.min(b, a + Math.max(0, j - 1))])));
  return { n: m, t, d, alt: at(seg.prof && seg.prof.e, S.alt), grade: at(seg.prof && seg.prof.g, S.grade), sec: e.sec, length, q };
}

/**
 * The curves of a whole ride, one value for each sample, so that they fall under
 * the power drawn above them.
 * @param {object} S samples
 * @param {object} s summary of the ride (its means are those of the sheet)
 */
export function rideCurves(S, s = {}) {
  const n = S && S.t ? S.t.length : 0;
  if (n < 2) return null;
  // (the times as recorded: a second may have been lost here and there)
  const T = S.t, sound = T.every((v, i) => Number.isFinite(v) && (!i || v >= T[i - 1])) && T[n - 1] > T[0];
  const t = Float32Array.from({ length: n }, (_, i) => (sound ? T[i] - T[0] : i)), d = new Float32Array(n);
  const own = measured(S.dist);
  for (let i = 1; i < n; i++) d[i] = Math.max(d[i - 1], own ? S.dist[i] - S.dist[0] || 0 : d[i - 1] + (+(S.speed && S.speed[i]) || 0));
  const q = {}, given = { hr: s.avgHr, cad: s.avgCadence, speed: s.avgSpeed ? s.avgSpeed * 3.6 : null };
  for (const k of ['hr', 'cad', 'speed']) {
    if (!measured(S[k])) continue;
    const found = quantity(read(S[k], k, 0, n - 1, k === 'hr' ? 0 : 2), k, given[k] || null);
    if (found) q[k] = found;
  }
  const line = (A) => (Array.isArray(A) && A.length === n ? Float32Array.from(A, num) : null);
  return { n, t, d, alt: line(S.alt), grade: line(S.grade), sec: t[n - 1], length: d[n - 1], q };
}

// ---------------------------------------------------------- the ranking ---

// The place of a passage among all those of the segment, by time as well as in
// W/kg: { place, of, best, gap, wkg }. gap: seconds behind the best one, as the
// two times are written (whole seconds), or a tenth when they look the same.
export function standing(efforts, e) {
  const best = efforts.reduce((a, b) => (b.sec < a.sec || (b.sec === a.sec && String(b.date) < String(a.date)) ? b : a), e);
  const gap = Math.round(e.sec) - Math.round(best.sec);
  return {
    place: 1 + efforts.filter((x) => x.sec < e.sec).length,
    of: efforts.length,
    best,
    gap: gap || Math.round((e.sec - best.sec) * 10) / 10,
    wkg: e.wkg == null ? null : 1 + efforts.filter((x) => x.wkg != null && x.wkg > e.wkg).length,
  };
}
