// The seconds of a ride that are worth a short film: the strongest ones, the top of
// the greatest climb, the fastest ones.
import { fmtNum, fmtTime } from '../ui/format.js';
import { climbedIn } from './climbed.js';

// -> { from, mean } the `sec` seconds where the mean of the list is the highest
export function bestStretch(T, V, sec) {
  let best = null, sum = 0, a = 0;
  for (let b = 1; b < T.length; b++) {
    sum += (+V[b] || 0) * (T[b] - T[b - 1]);
    while (T[b] - T[a + 1] >= sec) sum -= (+V[a + 1] || 0) * (T[++a] - T[a - 1]);
    const span = T[b] - T[a];
    if (span >= sec - 0.01 && (!best || sum / span > best.mean)) best = { from: T[a], mean: sum / span };
  }
  return best;
}

export async function moments(doc, sec = 10) {
  const S = doc.samples, end = S.t[S.t.length - 1] || 0, out = [], at = (v) => Math.max(0, Math.min(end - sec, v));
  if (end < sec + 1) return out;
  const p = bestStretch(S.t, S.power, sec), v = bestStretch(S.t, S.speed, sec);
  if (p && p.mean > 0) out.push({ id: 'power', from: at(p.from), label: `Ma pointe de puissance : ${fmtNum(p.mean)} W à ${fmtTime(p.from)}` });
  const climbs = (await climbedIn(doc).catch(() => [])).filter((c) => c.avg >= 2).sort((a, b) => b.length * b.avg - a.length * a.avg);
  if (climbs.length) {
    const e = climbs[0].passes.reduce((a, b) => (b.sec < a.sec ? b : a));
    out.push({ id: 'climb', from: at(e.t0 + e.sec - sec), label: `En haut : ${climbs[0].name}` });
  }
  if (v && v.mean > 0) out.push({ id: 'speed', from: at(v.from), label: `Ma pointe de vitesse : ${fmtNum(v.mean * 3.6, 1)} km/h à ${fmtTime(v.from)}` });
  return out;
}
