// Which parts of its route a ride went over: the route can be longer than the ride.

/** -> [[from, to], …] in metres along the route, in order; null when it is not known */
export function partsOf(samples) {
  const pos = (samples && samples.pos) || [], runs = [];
  let run = null, last = null;
  for (const d of pos) {
    if (!Number.isFinite(d)) continue;
    // (a jump: another lap, another portion)
    if (!run || Math.abs(d - last) > 100) runs.push((run = [d, d]));
    run[0] = Math.min(run[0], d);
    run[1] = Math.max(run[1], d);
    last = d;
  }
  if (!runs.length) return null;
  const out = [];
  for (const r of runs.sort((a, b) => a[0] - b[0])) {
    const p = out[out.length - 1];
    if (p && r[0] <= p[1] + 60) p[1] = Math.max(p[1], r[1]);
    else out.push([...r]);
  }
  return out.map((r) => r.map(Math.round));
}

/** The summary of the route, with what the ride did of it when that is not all of it */
export function withParts(route, ride) {
  const parts = route && ride && ride.parts, all = route && route.distance;
  // (the route has been changed since)
  if (!parts || !parts.length || !(all > 0) || parts[parts.length - 1][1] > all + 100) return route;
  const rode = parts.reduce((s, [a, b]) => s + b - a, 0);
  return rode < Math.min(all * 0.97, all - 200) ? { ...route, parts, rode } : route;
}
