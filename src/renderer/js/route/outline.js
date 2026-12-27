// Light outline of a track: the points that give its shape (about 200) with
// their distance from the start. It is kept in the summary of the route, so
// that a card of the library draws the track without reading the whole file.

const MAX_POINTS = 340;
const FINE = 1 / 1000; // smallest detail kept, as a share of the size of the track

// How much each point matters for the shape (Douglas-Peucker): the distance to
// the chord it was split from, never more than that of its parent.
function weights(xs, zs) {
  const n = xs.length;
  const w = new Float64Array(n);
  w[0] = w[n - 1] = Infinity;
  const stack = [0, n - 1, Infinity];
  while (stack.length) {
    const top = stack.pop(), b = stack.pop(), a = stack.pop();
    if (b - a < 2) continue;
    const ax = xs[a], az = zs[a], dx = xs[b] - ax, dz = zs[b] - az, l2 = dx * dx + dz * dz;
    let far = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = xs[i] - ax, pz = zs[i] - az;
      // (to the segment, not to the endless line: out and back on one road)
      const t = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + pz * dz) / l2)) : 0;
      const ex = px - t * dx, ez = pz - t * dz, d = ex * ex + ez * ez;
      if (d > far) {
        far = d;
        at = i;
      }
    }
    if (far < 0.01) continue; // 10 cm: straight
    w[at] = Math.min(top, far);
    stack.push(a, at, w[at], at, b, w[at]);
  }
  return w;
}

// The points of a Route that matter most: { lat, lon, d, n }.
export function outlineOf(route, max = MAX_POINTS, fine = FINE) {
  const w = weights(route.x, route.z);
  const tol = (Math.max(route.maxX - route.minX, route.maxZ - route.minZ) * fine) ** 2;
  let keep = [];
  for (let i = 0; i < route.n; i++) if (w[i] > tol) keep.push(i);
  if (keep.length > max) {
    const least = keep.map((i) => w[i]).sort((a, b) => b - a)[max - 1];
    keep = keep.filter((i) => w[i] >= least).slice(0, max - 1);
    if (keep[keep.length - 1] !== route.n - 1) keep.push(route.n - 1);
  }
  const n = keep.length;
  const out = { n, lat: new Float64Array(n), lon: new Float64Array(n), d: new Float64Array(n) };
  keep.forEach((i, k) => {
    const [lat, lon] = route.latLon(route.x[i], route.z[i]);
    out.lat[k] = lat;
    out.lon[k] = lon;
    out.d[k] = i * route.ds;
  });
  return out;
}

// As a short string: differences from point to point (millionths of a degree,
// decimetres), written like Google's encoded polylines. About 1.5 kB.
const DEG_UNIT = 1e6, M_UNIT = 10;

function put(v) {
  let s = '', q = v < 0 ? ~(v << 1) : v << 1;
  while (q >= 32) {
    s += String.fromCharCode((32 | (q & 31)) + 63);
    q >>>= 5;
  }
  return s + String.fromCharCode(q + 63);
}

export function encodeOutline(o) {
  let s = '', a = 0, b = 0, c = 0;
  for (let i = 0; i < o.n; i++) {
    const la = Math.round(o.lat[i] * DEG_UNIT), lo = Math.round(o.lon[i] * DEG_UNIT), d = Math.round(o.d[i] * M_UNIT);
    s += put(la - a) + put(lo - b) + put(d - c);
    a = la;
    b = lo;
    c = d;
  }
  return s;
}

// null when the text is not a usable outline
export function decodeOutline(s) {
  if (typeof s !== 'string' || s.length < 6) return null;
  const v = [];
  let q = 0, shift = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i) - 63;
    if (c < 0 || c > 63) return null;
    q |= (c & 31) << shift;
    if (c & 32) shift += 5;
    else {
      v.push(q & 1 ? ~(q >>> 1) : q >>> 1);
      q = shift = 0;
    }
  }
  const n = Math.floor(v.length / 3);
  if (n < 2) return null;
  const o = { n, lat: new Float64Array(n), lon: new Float64Array(n), d: new Float64Array(n) };
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) {
    o.lat[i] = (a += v[i * 3]) / DEG_UNIT;
    o.lon[i] = (b += v[i * 3 + 1]) / DEG_UNIT;
    o.d[i] = (c += v[i * 3 + 2]) / M_UNIT;
  }
  return o;
}

export const routeOutline = (route) => encodeOutline(outlineOf(route));
