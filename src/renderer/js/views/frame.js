// Geometry of the views from above: which piece of the map goes with a track,
// which tiles cover it, and where the track falls in a frame of the screen.
//
// Everything is in "world" units of the web-mercator map: the whole earth is
// 0..1 eastwards (u) and southwards (v), so a tile of zoom z is 1 / 2^z wide.
import { mercator } from '../world/geodata.js';

const TILE = 256;
const EARTH = 40075016.7; // m, around the equator

// The frames of the app: size and free margin around the track (top, right,
// bottom, left), in css pixels; corner: size of a button in the top right
// corner. A picture covers what all of them show.
export const FRAMES = {
  card: { w: 362, h: 170, pad: [16, 24, 46, 24], corner: 46 },
  cell: { w: 255, h: 120, pad: [16, 20, 42, 20] }, // (a day of the plan)
  sheet: { w: 560, h: 300, pad: [30, 34, 34, 34] },
  setup: { w: 380, h: 224, pad: [24, 26, 28, 26] },
};
const NEED = [['card', 300, 141], ['card', 440, 207], ['sheet', 560, 300], ['setup', 380, 224]];

// Most detailed zoom worth asking for, and typical weight of a tile (bytes,
// measured; on the generous side).
export const SOURCES = {
  ign: { zmax: 18, weight: 19000 },
  s2: { zmax: 14, weight: 18000, weightAt: { 14: 10000 } },
  custom: { zmax: 18, weight: 26000 },
};
const MAX_TILES = 28;
const DPR = 2; // the pictures are made for sharp screens
export const STRETCH = 1.35; // a picture is never enlarged more than this: no blur

export const tileWeight = (source, z) => (SOURCES[source].weightAt || {})[z] || SOURCES[source].weight;

// A track in world units: { n, u, v, d, box: [u0, v0, u1, v1], length }
// (o: outline, see route/outline.js)
export function worldTrack(o) {
  const n = o.n, u = new Float64Array(n), v = new Float64Array(n);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const m = mercator(o.lat[i], o.lon[i], 0);
    u[i] = m.x;
    v[i] = m.y;
    box[0] = Math.min(box[0], m.x);
    box[1] = Math.min(box[1], m.y);
    box[2] = Math.max(box[2], m.x);
    box[3] = Math.max(box[3], m.y);
  }
  return { n, u, v, d: o.d, box, length: o.d[n - 1] };
}

// Metres of one world unit at the height v of the map.
export function metresPerUnit(v) {
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * v)));
  return EARTH * Math.cos(lat);
}

// css pixels per world unit that show the whole track inside the margins
function fitScale(box, w, h, [t, r, b, l]) {
  return Math.min((w - l - r) / Math.max(1e-9, box[2] - box[0]), (h - t - b) / Math.max(1e-9, box[3] - box[1]));
}

// What a frame shows of the world at a given scale, the track in the middle of
// its free area.
function frameBox(box, w, h, [t, r, b, l], s) {
  const u = (box[0] + box[2]) / 2 - (l + (w - l - r) / 2) / s, v = (box[1] + box[3]) / 2 - (t + (h - t - b) / 2) / s;
  return [u, v, u + w / s, v + h / s];
}

// The margins of a frame for this track: more on the right when it would go
// under the button of the corner.
export function padOf(frame, track, w, h) {
  const { pad, corner } = FRAMES[frame];
  if (!corner) return pad;
  const s = fitScale(track.box, w, h, pad), b = frameBox(track.box, w, h, pad, s);
  for (let i = 0; i < track.n; i++) if ((track.u[i] - b[0]) * s > w - corner && (track.v[i] - b[1]) * s < corner) return [pad[0], corner + 8, pad[2], pad[3]];
  return pad;
}

// The piece of the map a picture has to cover for this track.
export function wantedBox(track, source) {
  const most = (TILE * 2 ** SOURCES[source].zmax * STRETCH) / DPR;
  const out = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [f, w, h] of NEED) {
    const pad = padOf(f, track, w, h), b = frameBox(track.box, w, h, pad, Math.min(most, fitScale(track.box, w, h, pad)));
    for (const i of [0, 1]) out[i] = Math.min(out[i], b[i]);
    for (const i of [2, 3]) out[i] = Math.max(out[i], b[i]);
  }
  return out;
}

// Tiles of zoom z for a box: { source, z, x0, y0, w, h (pixels of that zoom),
// box, tiles }. A tile needed for a few pixels only is given up.
export function tilePlan(box, source, z) {
  const n = 2 ** z, N = n * TILE, few = TILE * 0.09;
  const side = (a, b, hi) => {
    let p = Math.round(a * N), q = Math.round(b * N);
    const inTile = ((p % TILE) + TILE) % TILE, over = ((q % TILE) + TILE) % TILE;
    if (q - p > TILE * 2) {
      if (inTile && TILE - inTile < few) p += TILE - inTile;
      if (over && over < few) q -= over;
    }
    return [Math.max(hi ? 0 : -Infinity, p), Math.min(hi || Infinity, Math.max(p + 1, q))];
  };
  const [x0, x1] = side(box[0], box[2], 0), [y0, y1] = side(box[1], box[3], N);
  const tiles = [];
  for (let y = Math.floor(y0 / TILE); y <= Math.floor((y1 - 1) / TILE); y++) {
    for (let x = Math.floor(x0 / TILE); x <= Math.floor((x1 - 1) / TILE); x++) tiles.push({ s: source, z, x: ((x % n) + n) % n, y });
  }
  return { source, z, x0, y0, w: x1 - x0, h: y1 - y0, box: [x0 / N, y0 / N, x1 / N, y1 / N], tiles };
}

// The most detailed plan that stays light.
export function viewPlan(track, source) {
  const box = wantedBox(track, source);
  for (let z = SOURCES[source].zmax; ; z--) {
    const p = tilePlan(box, source, z);
    if (p.tiles.length <= MAX_TILES || z === 0) return p;
  }
}

// The same area from the tiles of another zoom (dz more detailed, or coarser).
export function otherZoom(plan, dz) {
  const z = plan.z + dz, k = 2 ** -dz, n = 2 ** z, tiles = [];
  if (z < 0 || z > 19) return null;
  const S = TILE * k; // size of these tiles in the pixels of the plan
  for (let y = Math.floor(plan.y0 / S); y <= Math.floor((plan.y0 + plan.h - 1) / S); y++) {
    for (let x = Math.floor(plan.x0 / S); x <= Math.floor((plan.x0 + plan.w - 1) / S); x++) tiles.push({ s: plan.source, z, x: ((x % n) + n) % n, y });
  }
  return { ...plan, tiles };
}

// Where a tile of any zoom falls in the pixels of a plan: [x, y, size].
export function tileAt(plan, t) {
  const S = TILE * 2 ** (plan.z - t.z), span = 2 ** t.z * S;
  let x = t.x * S - plan.x0;
  // (a picture across the 180th meridian)
  while (x + S <= 0) x += span;
  while (x >= plan.w) x -= span;
  return [x, t.y * S - plan.y0, S];
}

// Whether a track is where the picture says it is.
export function covers(box, t) {
  const m = (box[2] - box[0]) * 0.002;
  return t[0] >= box[0] - m && t[1] >= box[1] - m && t[2] <= box[2] + m && t[3] <= box[3] + m;
}

// Position of a track (and of its picture) in a frame w x h: { s, u0, v0 }, so
// that x = (u - u0) * s and y = (v - v0) * s.
//   pic: { box, w } the picture (w: its pixels), or null
// The whole track inside the margins, the picture everywhere in the frame, and
// never enlarged to the point of blur.
export function placeTrack(track, w, h, pad, pic, dpr = DPR) {
  let s = fitScale(track.box, w, h, pad);
  if (!pic) {
    const b = frameBox(track.box, w, h, pad, Math.min(s, w / (300 / metresPerUnit(track.box[1])))); // (at least 300 m wide)
    return { s: w / (b[2] - b[0]), u0: b[0], v0: b[1] };
  }
  const pb = pic.box, pw = pb[2] - pb[0], ph = pb[3] - pb[1];
  s = Math.min(s, ((pic.w / pw) * STRETCH) / Math.max(1, dpr));
  s = Math.max(s, w / pw, h / ph);
  const b = frameBox(track.box, w, h, pad, s);
  const u0 = Math.max(pb[0], Math.min(pb[2] - w / s, b[0])), v0 = Math.max(pb[1], Math.min(pb[3] - h / s, b[1]));
  return { s, u0, v0 };
}
