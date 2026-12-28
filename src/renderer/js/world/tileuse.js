// The 3D tiles that are on the computer, and the routes that use them: which ones
// belong to a single route, which ones to several, and what is lost without them.
// Each tile is one file, whatever the number of routes that go by.
import { api } from '../api.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { DEM_LEVELS, IMAGERY, imagerySource, PHOTO_PART, RELIEF_PART, routeTiles } from './geodata.js';

const SIDE = 2 ** 19, HALF = 2 ** 38;
const keyOf = (z, x, y) => z * HALF + x * SIDE + y;
export const tileOf = (k) => [Math.floor(k / HALF), Math.floor((k % HALF) / SIDE), k % SIDE];
const FOLDERS = { dem: 'terrarium', ign: 'ign-ortho', s2: 's2cloudless', vec: 'bdtopo' };
const NEAR = DEM_LEVELS[0].z, CELL = 11; // (a square of the map: 14 km a side in France)
const turn = () => new Promise((r) => setTimeout(r));

// A set of tiles: name of the folder -> Set of keys
export class Tiles {
  constructor() {
    this.by = new Map();
  }
  add(dir, k) {
    if (!this.by.has(dir)) this.by.set(dir, new Set());
    this.by.get(dir).add(k);
  }
  has(dir, k) {
    const s = this.by.get(dir);
    return !!s && s.has(k);
  }
  join(o) {
    for (const [dir, s] of o.by) for (const k of s) this.add(dir, k);
    return this;
  }
  get size() {
    return [...this.by.values()].reduce((n, s) => n + s.size, 0);
  }
  // (as the main program wants them)
  list() {
    return Object.fromEntries([...this.by].map(([dir, s]) => [dir, [...s].flatMap(tileOf)]));
  }
}
const NONE = new Tiles();

/** progress(part of the work done); stop() -> true to give up (-> null) */
export async function readUse(progress = () => {}, stop = () => false) {
  const [{ custom, folders }, metas] = await Promise.all([api.tiles.inventory(), api.routes.list()]);
  const disk = new Map();
  for (const [dir, a] of Object.entries(folders)) {
    const m = new Map();
    for (let i = 0; i < a.length; i += 4) m.set(keyOf(a[i], a[i + 1], a[i + 2]), a[i + 3]);
    disk.set(dir, m);
  }
  const use = { disk, routes: [], dirOf: (s) => (s === 'custom' ? custom : FOLDERS[s]) };
  for (const [n, meta] of metas.entries()) {
    if (stop()) return null;
    progress(n / metas.length);
    if (meta.source === 'demo') continue;
    try {
      const doc = await api.routes.get(meta.id), r = doc && routeUse(use, meta, doc, new Route(doc));
      if (r) use.routes.push(r);
    } catch (e) {
      console.warn('tiles of a route', e);
    }
    await turn();
  }
  share(use);
  return use;
}

// One route: its tiles that are here, or null when its relief is not usable
function routeUse(use, meta, doc, route) {
  const now = imagerySource(route, state.settings), was = doc.terrain && doc.terrain.source, tiles = new Tiles();
  const mid = midOf(now), need = { first: null, near: [], mid: [], sharp: [], far: [] };
  const dem = use.disk.get(FOLDERS.dem);
  if (!dem) return null;
  const put = (t, dir) => {
    const k = keyOf(t.z, t.x, t.y), m = use.disk.get(dir);
    if (m && m.has(k)) tiles.add(dir, k);
    return k;
  };
  for (const t of routeTiles(route, { imagery: true, source: now })) {
    const dir = use.dirOf(t.s), k = put(t, dir);
    if (t.s === 'dem') {
      if (t.z !== NEAR) need.far.push(k);
      else {
        need.first ??= k;
        need.near.push(k);
      }
    } else if (t.s === now) {
      if (t.z === mid) need.mid.push(k);
      if (t.z > 14) need.sharp.push(k);
    }
    // (nothing of the relief beside the road: no need to go on)
    if (t.s !== 'dem' && t.z >= 12 && !dem.has(need.first)) return null;
  }
  if (was && was !== now && IMAGERY[was]) for (const t of routeTiles(route, { imagery: true, source: was, vector: false })) if (t.s === was) put(t, use.dirOf(was));
  const r = { id: meta.id, name: meta.name, meta, tiles, need, photos: use.dirOf(now) };
  r.state = stateOf(use, r);
  return r.state.dem ? r : null;
}
const midOf = (s) => (IMAGERY[s].levels.find((L) => L.mid) || IMAGERY[s].levels[0]).z;

/** What the scenery of the route has without `gone`: as loadGeoData() decides it */
export function stateOf(use, r, gone = NONE) {
  const part = (dir, list) => {
    const m = use.disk.get(dir), n = m ? list.reduce((c, k) => c + (m.has(k) && !gone.has(dir, k) ? 1 : 0), 0) : 0;
    return list.length ? n / list.length : 1;
  };
  const dem = use.disk.get(FOLDERS.dem), first = !!dem && dem.has(r.need.first) && !gone.has(FOLDERS.dem, r.need.first);
  return { dem: first && part(FOLDERS.dem, r.need.near) >= RELIEF_PART, img: part(r.photos, r.need.mid) >= PHOTO_PART, sharp: part(r.photos, r.need.sharp), far: part(FOLDERS.dem, r.need.far) };
}

/** doc.terrain of a route whose track has just changed. -> { terrain, missing: tiles to download } */
export async function reliefLeft(route, terrain) {
  if (!terrain) return { terrain: null, missing: 0 };
  const source = imagerySource(route, state.settings), list = routeTiles(route, { imagery: !!terrain.imagery, source }), have = await api.tiles.has(list), n = { near: [0, 0], mid: [0, 0] };
  list.forEach((t, i) => {
    const q = t.s === 'dem' ? t.z === NEAR && n.near : t.s === source && t.z === midOf(source) && n.mid;
    if (q) q[0]++, (q[1] += have[i] ? 1 : 0);
  });
  const missing = have.filter((v) => !v).length, dem = have[0] && n.near[1] >= n.near[0] * RELIEF_PART;
  if (!missing) return { terrain, missing };
  return { terrain: dem ? { ...terrain, imagery: !!terrain.imagery && n.mid[1] >= n.mid[0] * PHOTO_PART, gaps: true } : null, missing };
}

// Who holds each tile: use.holders: folder -> key -> number of the list of routes in use.groups
function share(use) {
  const { routes } = use, groups = (use.groups = []), names = new Map(), next = new Map();
  use.holders = new Map([...use.disk.keys()].map((d) => [d, new Map()]));
  const group = (list) => {
    const name = list.join();
    if (!names.has(name)) names.set(name, groups.push(list) - 1);
    return names.get(name);
  };
  routes.forEach((r, i) => {
    r.own = new Tiles();
    r.common = new Tiles();
    for (const [dir, keys] of r.tiles.by) {
      const H = use.holders.get(dir);
      for (const k of keys) {
        const g = H.get(k), step = g === undefined ? `|${i}` : `${g}|${i}`;
        if (!next.has(step)) next.set(step, group(g === undefined ? [i] : [...groups[g], i]));
        H.set(k, next.get(step));
      }
    }
  });
  use.free = new Tiles(); // (used by no route)
  use.map = new Tiles(); // (the background of « Carte GPX »)
  for (const [dir, m] of use.disk) {
    const H = use.holders.get(dir);
    for (const k of m.keys()) {
      const g = H.get(k);
      if (g === undefined) (dir === 'ign-plan' ? use.map : use.free).add(dir, k);
      else for (const i of groups[g]) (groups[g].length > 1 ? routes[i].common : routes[i].own).add(dir, k);
    }
  }
}

export function bytesOf(use, tiles) {
  let n = 0;
  for (const [dir, s] of tiles.by) for (const k of s) n += (use.disk.get(dir) || new Map()).get(k) || 0;
  return n;
}

/** The routes that lose something without these tiles -> [{ route, now, then, bytes }], the hardest hit first */
export function hurt(use, gone) {
  const lost = new Map();
  for (const [dir, s] of gone.by) {
    const H = use.holders.get(dir), size = use.disk.get(dir);
    if (!H) continue;
    for (const k of s) for (const i of use.groups[H.get(k)] || []) lost.set(i, (lost.get(i) || 0) + (size.get(k) || 0));
  }
  return [...lost].map(([i, bytes]) => ({ route: use.routes[i], now: use.routes[i].state, then: stateOf(use, use.routes[i], gone), bytes })).sort((a, b) => a.then.dem - b.then.dem || a.then.img - b.then.img || b.bytes - a.bytes);
}

/** The shared tiles, by place: a square of the map where at least two roads go by, with
 *  what is around it, then what only the horizons share. -> [{ key, at, tiles, routes, bytes }] */
export function sharedZones(use) {
  const by = new Map(), roads = new Map();
  for (const [dir, H] of use.holders) for (const [k, g] of H) {
    if (use.groups[g].length < 2) continue;
    const [z, x, y] = tileOf(k), cell = z < CELL ? 'far' : keyOf(CELL, x >> (z - CELL), y >> (z - CELL));
    if (!by.has(cell)) by.set(cell, { key: String(cell), tiles: new Tiles(), who: new Set() });
    const q = by.get(cell);
    q.tiles.add(dir, k);
    use.groups[g].forEach((i) => q.who.add(i));
    // (beside the road: the finest photos, and the buildings; on the s2 photos, the finest relief)
    if (z > 15 || dir === 'bdtopo' || (z === NEAR && dir === 'terrarium')) {
      if (!roads.has(cell)) roads.set(cell, { fine: [0, 0, 0], rough: [0, 0, 0] });
      const s = roads.get(cell)[z > 15 ? 'fine' : 'rough'], n = 2 ** z;
      s[0]++;
      s[1] += (x + 0.5) / n;
      s[2] += (y + 0.5) / n;
    }
  }
  const out = [], far = { key: 'far', at: null, tiles: new Tiles(), who: new Set() };
  for (const [cell, q] of by) {
    const s = roads.get(cell), m = s && (s.fine[0] ? s.fine : s.rough);
    if (cell === 'far' || !m) {
      far.tiles.join(q.tiles);
      q.who.forEach((i) => far.who.add(i));
      continue;
    }
    const X = m[1] / m[0], Y = m[2] / m[0];
    out.push({ ...q, at: [(Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) * 180) / Math.PI, X * 360 - 180] });
  }
  if (far.who.size) out.push(far);
  return out.map(({ who, ...q }) => ({ ...q, routes: [...who].map((i) => use.routes[i]), bytes: bytesOf(use, q.tiles) })).sort((a, b) => !a.at - !b.at || b.bytes - a.bytes);
}

/** Takes them away, and writes in each route what is left of its scenery. -> { files, bytes, left } */
export async function takeAway(use, gone) {
  const list = hurt(use, gone), done = await api.tiles.remove(gone.list());
  for (const { route, then } of list) {
    try {
      const doc = await api.routes.get(route.id);
      if (!doc || !doc.terrain) continue;
      doc.terrain = then.dem ? { ...doc.terrain, imagery: doc.terrain.imagery && then.img, gaps: true } : null;
      const { terrain } = doc;
      await api.routes.save(doc, { ...(await api.routes.list()).find((m) => m.id === route.id), terrain });
    } catch (e) {
      console.warn('relief of a route', e);
    }
  }
  return done;
}
