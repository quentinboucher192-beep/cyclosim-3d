// The other side of beside.js: the threads that work beside the page. A file of its own
// (dist/renderer/beside.js). Only what works out numbers: no page here, no graphics card.
import { TerrainField, sownAt } from './terrain.js';
import { GeoData } from './geodata.js';
import { Noise2D } from './noise.js';
import { Hillside } from './hillside.js';
import { Fields } from './land.js';
import { INVENTED, makeRelief, paint } from './farland.js';
import { drawWood, drawFront } from './canopy.js';
import { layers } from './walls.js';
import { cleaned } from './groundphoto.js';
import { SideRoads } from './sideroads.js';
import { atOnce } from './slices.js';

const as = (Type, o) => Object.assign(Object.create(Type.prototype), o);

// The ground again, from its numbers (see groundOf in beside.js).
function ground({ geo, hill, noise, noise2, ...o }) {
  const f = as(TerrainField, { ...o, noise: as(Noise2D, noise), noise2: as(Noise2D, noise2), geo: null });
  if (hill) f.hill = as(Hillside, { ...hill, last: null, lastKey: null });
  if (geo) {
    f.geo = new GeoData(o.route);
    f.geo.hasDem = true;
    f.geo.water = { length: geo.water };
    f.geo._wg = geo.wet;
    f.geo.dem.forEach((L, k) => Object.assign(L, geo.dem[k]));
  }
  return f;
}

const sheets = {}; // (to draw the roads on: they go with the thread)
const WORK = {
  async land({ cx, cz, squares, reach, ribs, knots, invented, sown, size, ground: g, photo }) {
    const pixels = new Promise((f) => (photo.onmessage = (e) => f(e.data)));
    const field = ground(g), L = atOnce(makeRelief(field, cx, cz, squares, reach, ribs)), seen = await pixels;
    if (!seen) return [null, []]; // (it is of no use any more)
    // (128 rows in each part)
    const row = size * 4, read = seen.all.length ? (y, rows) => seen.all[y >> 7].subarray((y & 127) * row, ((y & 127) + rows) * row) : null;
    // (INVENTED itself: paint knows it by that)
    const data = atOnce(paint(field, L, cx, cz, invented ? INVENTED : knots, read, sown ? sownAt(new Fields(field)) : null));
    // (what the page still needs of the relief)
    const out = L.map(({ h, s, n, W, H, A, T }, k) => ({ h, s, n, W, H, A, T: k ? null : T }));
    return [{ L: out, data }, [data.buffer, ...out.flatMap((G) => [G.H, G.A, G.T].filter(Boolean).map((a) => a.buffer))]];
  },
  wood() {
    const d = atOnce(drawWood());
    return [d, [d.buffer]];
  },
  front() {
    const d = atOnce(drawFront());
    return [d, [d.buffer]];
  },
  tile({ roads, streets }) {
    const r = roads && atOnce(SideRoads.drawn(roads, sheets)), s = streets && atOnce(cleaned(streets));
    return [{ drawn: r, clean: s }, [...(r ? [r.data, r.uv] : []), ...(s ? [s.px, s.tp, s.paved] : [])].map((a) => a.buffer)];
  },
  async walls({ blobs, size }) {
    const d = await layers(blobs, size);
    return [d, d ? [d.buffer] : []];
  },
};

self.onmessage = async ({ data: { what, data } }) => {
  try {
    const [out, give] = await WORK[what](data);
    self.postMessage({ out }, give);
  } catch (e) {
    self.postMessage({ wrong: String((e && e.stack) || e).slice(0, 600) });
  }
};
