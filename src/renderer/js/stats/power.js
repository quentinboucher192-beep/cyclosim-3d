// Best average power over fixed durations ("power curve" / mean-maximal power).
// Ride samples are recorded at 1 Hz of moving time, so a window of d samples
// is d seconds of riding.

// Durations shown in the records table (seconds).
export const RECORD_DURATIONS = [1, 5, 15, 30, 60, 120, 300, 480, 600, 900, 1200, 1800, 2700, 3600, 7200];

// Denser set used to draw the curve (includes every record duration).
export const CURVE_DURATIONS = [
  1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 420, 480, 600, 720, 900, 1200, 1500, 1800, 2400, 2700, 3600, 4500, 5400, 7200, 9000,
  10800, 14400, 18000,
];

export function durLabel(d) {
  if (d < 60) return `${d} s`;
  if (d < 3600) return d % 60 ? `${Math.floor(d / 60)} min ${d % 60} s` : `${d / 60} min`;
  const h = Math.floor(d / 3600), m = Math.round((d % 3600) / 60);
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

// Short label for chart axes.
export function durTick(d) {
  if (d < 60) return `${d}s`;
  if (d < 3600) return `${Math.round(d / 60)}min`;
  return `${Math.round((d / 3600) * 10) / 10}h`.replace('.', ',');
}

// power: array of watts at 1 Hz. Returns { curve: {d: W}, at: {d: startSecond} }
// for every duration that fits in the ride.
export function powerCurve(power, durations = CURVE_DURATIONS) {
  const n = power ? power.length : 0;
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + (Number(power[i]) || 0);
  const curve = {}, at = {};
  for (const d of durations) {
    if (d > n) break;
    let best = -1, bestI = 0;
    for (let i = 0; i + d <= n; i++) {
      const s = pre[i + d] - pre[i];
      if (s > best) {
        best = s;
        bestI = i;
      }
    }
    curve[d] = Math.round(best / d);
    at[d] = bestI;
  }
  return { curve, at };
}

// Best value per duration over several rides.
// items: [{ curve, weightKg, id, name, date }] -> { d: { w, wkg, id, name, date } }
export function bestOf(items, durations = CURVE_DURATIONS) {
  const out = {};
  for (const it of items) {
    if (!it || !it.curve) continue;
    for (const d of durations) {
      const w = it.curve[d];
      if (w == null) continue;
      if (!out[d] || w > out[d].w) out[d] = { w, wkg: it.weightKg ? w / it.weightKg : null, id: it.id, name: it.name, date: it.date };
    }
  }
  return out;
}

// Classic estimate: 95 % of the best 20-minute power.
export function ftpFrom20min(w20) {
  return w20 ? Math.round(w20 * 0.95) : null;
}
