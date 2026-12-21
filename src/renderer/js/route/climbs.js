// Finds the main climbs of a route (to describe it and to ride one in a loop).
// A climb runs from a low point to a high point without dropping more than a
// small tolerance on the way up.
export function findClimbs(route, { minGain = 25, minGrade = 3, minLength = 400, step = 50 } = {}) {
  const n = Math.floor(route.length / step) + 1;
  if (n < 3) return [];
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) e[i] = route.elevationAt(Math.min(route.length, i * step));
  const climbs = [];
  let i = 0;
  while (i < n - 1) {
    let lo = i, hi = i, j = i;
    while (j < n - 1) {
      j++;
      if (hi === lo && e[j] <= e[lo]) {
        lo = hi = j; // still descending: move the start down
        continue;
      }
      if (e[j] > e[hi]) hi = j;
      const tol = Math.max(10, 0.1 * (e[hi] - e[lo]));
      if (e[hi] - e[j] > tol) break;
    }
    const gain = e[hi] - e[lo], length = (hi - lo) * step;
    if (hi > lo && gain >= minGain && length >= minLength && (gain / length) * 100 >= minGrade) {
      let max = -Infinity;
      for (let k = lo; k <= hi; k++) max = Math.max(max, route.gradeAt(k * step));
      climbs.push({ start: lo * step, end: Math.min(route.length, hi * step), length, gain, avg: (gain / length) * 100, max, top: e[hi] });
    }
    i = Math.max(i + 1, hi > lo ? hi : j);
  }
  return climbs;
}
