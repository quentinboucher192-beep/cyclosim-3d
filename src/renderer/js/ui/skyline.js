// The mountains behind the name of a folder: the outlines of its own routes, one
// behind the other. The heights are real ones: the Alps fill the tile, a folder
// of flat rides keeps a low horizon.
const W = 240, H = 80, STEPS = 64;
const FULL = 1500; // metres from the bottom to the top of a full tile
// where each outline stands (middle, width, part of the height): the highest
// climb at the back, on the side the name leaves free
const PLACES = [[178, 200, 0.94], [70, 190, 0.66], [226, 150, 0.5]];

// The altitudes as a mountain: a climb that ends at its top is given a way down.
function mountain(e) {
  const n = e.length, range = Math.max(...e) - Math.min(...e);
  if (e[n - 1] - e[0] > range * 0.6) return e.concat(e.slice(0, -1).reverse());
  return e[0] - e[n - 1] > range * 0.6 ? e.slice(1).reverse().concat(e) : e;
}

function outline(alt, [middle, width, part]) {
  const e = mountain(alt), lo = Math.min(...e), range = Math.max(...e) - lo, last = e.length - 1;
  if (last < 1 || !(range >= 0)) return '';
  // (square root: a hill of 100 m is still seen beside a pass)
  const h = H * part * Math.sqrt(Math.min(1, range / FULL)), x0 = middle - width / 2;
  let d = `M${x0} ${H}`;
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS, end = Math.min(1, Math.min(t, 1 - t) * 5); // (the foot of the slope: no cliff at the ends)
    const y = ((e[Math.round(t * last)] - lo) / (range || 1)) * end * end * (3 - 2 * end);
    d += `L${(x0 + t * width).toFixed(1)} ${(H - h * y).toFixed(1)}`;
  }
  return d;
}

/** @param {Array<{e:number[]}>} profs mini profiles, the highest climb first */
export function skyline(profs) {
  const paths = profs.slice(0, PLACES.length).map((p, i) => (p && Array.isArray(p.e) ? outline(p.e, PLACES[i]) : '')).filter(Boolean);
  return paths.length ? `<svg class="fo-sky" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>` : '';
}
