// Views from above of the routes: which picture goes with which route, and the
// queue that makes the missing ones from map tiles.
//
// The rules: nothing is downloaded before the rider has seen the weight and
// said yes (once, for all the routes); a view whose tiles are already on the
// disk (real relief) is made without asking; nothing at all during a ride.
import { api } from '../api.js';
import { state } from '../state.js';
import { imagerySource } from '../world/geodata.js';
import { decodeOutline, outlineOf, routeOutline } from '../route/outline.js';
import { worldTrack, viewPlan, wantedBox, tilePlan, otherZoom, covers, tileWeight, SOURCES } from './frame.js';
import { drawTiles, fillHoles, enhance, toJpeg, blankShare } from './compose.js';
import { ignCovers } from './france.js';
import { SHIPPED } from './shipped.js';

export const VIEW_CREDITS = {
  ign: { short: '© IGN', long: 'Vue satellite : © IGN – BD ORTHO®, Licence Ouverte Etalab' },
  s2: { short: 'Sentinel-2 cloudless © EOX', long: 'Vue satellite : Sentinel-2 cloudless 2016 par EOX IT Services GmbH, CC BY 4.0 (contient des données Copernicus Sentinel modifiées 2016)' },
  custom: { short: 'Votre source d’images', long: 'Vue satellite : source d’images choisie dans Réglages' },
  demo: { short: 'Relief imaginaire', long: 'Vue du relief 3D de ce parcours de démonstration : un lieu imaginaire' },
};

const listeners = new Set();
let index = null; // route id -> what its picture on the disk shows
let indexing = null;
// route id -> { meta, how: 'disk' | 'net', bytes, ok (asked for by the rider),
// fail (nothing there), miss (tiles got lost: later) }
const jobs = new Map();
const onScreen = new Set(); // ids shown right now: made first
let now = null; // { id, tiles (its download), bytes (of it so far), stopped } the view being made
let batch = null; // { ids, done, bytes, got } the downloads the rider sees moving
let riding = false, held = 0;
let offline = false, retryIn = 60000, retryTimer = 0;

// cb(id): the picture of a route has arrived; cb(null): the queue has moved.
export function onViews(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const emit = (id = null) => [...listeners].forEach((cb) => cb(id));

const prefs = () => {
  const s = state.settings, v = s.views;
  return v && typeof v === 'object' && !Array.isArray(v) ? v : (s.views = {}); // (damaged settings)
};

// ---------------------------------------------------------------- tracks ---
const tracks = new Map(); // id -> { trk, track }, decoded once
export function trackOf(meta) {
  const had = tracks.get(meta.id);
  if (had && had.trk === meta.trk) return had.track;
  const o = decodeOutline(meta.trk);
  const track = o ? { ...worldTrack(o), outline: o } : null;
  tracks.set(meta.id, { trk: meta.trk, track });
  return track;
}

// The same from the whole route, as fine as a large view needs.
export function trackOfRoute(route) {
  const o = outlineOf(route, 1500, 1 / 4000);
  return { ...worldTrack(o), outline: o };
}

// Which photos, best first: the source chosen in Réglages; by default IGN where
// it has photos (a finer outline of France than the relief needs), and the
// satellite everywhere else.
function sourcesFor(track) {
  const o = track.outline, chosen = (state.settings.terrain || {}).imagery;
  let src = imagerySource({ n: o.n, x: o.lon, z: o.lat, latLon: (x, z) => [z, x] }, state.settings);
  if (src === 'custom') return ['custom'];
  if (chosen !== 'ign' && chosen !== 's2') {
    let out = 0;
    for (let i = 0; i < o.n; i++) if (!ignCovers(o.lat[i], o.lon[i])) out++;
    src = out > o.n * 0.03 ? 's2' : 'ign';
  }
  return src === 'ign' ? ['ign', 's2'] : ['s2'];
}

// -------------------------------------------------------------- pictures ---
export function loadIndex() {
  if (index) return Promise.resolve();
  if (!indexing) indexing = api.views.list().catch(() => ({})).then((l) => void (index = l || {}));
  return indexing;
}

// A picture that comes with the app: the same track (box and length), in
// either direction, whatever the route is called.
function shippedFor(track) {
  const b = track.box, m = Math.max(b[2] - b[0], b[3] - b[1]) * 0.01;
  return SHIPPED.find((s) => Math.abs(s.length - track.length) < s.length * 0.02 && s.track.every((v, i) => Math.abs(v - b[i]) < m)) || null;
}

// { key, src, box, w, h } or null (ask again once loadIndex() is done).
export function pictureOf(meta, track = trackOf(meta)) {
  if (!track) return null;
  const own = index && index[meta.id];
  if (own && Array.isArray(own.box) && own.w > 0 && covers(own.box, track.box)) return { key: `${meta.id}@${own.at}`, id: meta.id, src: own.src, box: own.box, w: own.w, h: own.h };
  const s = shippedFor(track);
  return s ? { key: s.file, file: s.file, src: s.src, box: s.box, w: s.w, h: s.h } : null;
}

// The rider has chosen another source of photos since this picture was made: it
// stays until the relief is downloaded again, which makes a new one.
function outdated(meta, track) {
  const own = index && index[meta.id];
  return !!own && !!own.want && own.want !== sourcesFor(track)[0];
}

// The file of a picture. The last ones stay at hand (the file, not its pixels):
// coming back to a card does not read the disk again.
const files = new Map();
async function pictureFile(pic) {
  let f = files.get(pic.key);
  if (!f) {
    const bytes = pic.file ? null : await api.views.read(pic.id);
    f = pic.file ? await (await fetch(`assets/views/${pic.file}`)).blob() : bytes && new Blob([bytes], { type: 'image/jpeg' });
    if (!f) throw new Error('no picture');
  }
  files.delete(pic.key);
  files.set(pic.key, f);
  if (files.size > 40) files.delete(files.keys().next().value);
  return f;
}
// Its address for an <img>: to revoke once it is loaded, when it is a blob.
export const pictureUrl = async (pic) => (pic.file ? `assets/views/${pic.file}` : URL.createObjectURL(await pictureFile(pic)));
// Its pixels, decoded beside the main thread: to close once they are drawn.
export const pictureBitmap = async (pic) => createImageBitmap(await pictureFile(pic));

// ---------------------------------------------------------------- making ---
class Stopped extends Error {}
class NoAnswer extends Error {} // no Internet
class Missed extends Error {} // the server answers, but some tiles do not come
const every = (list) => list.every(Boolean);

// The picture from tiles of the disk, or null when it would show holes. The
// colours of the sea are carried on, land is not made up.
async function compose(plan, tiles, stop, holes = 0) {
  const bytes = await api.tiles.read(tiles);
  stop();
  const r = await drawTiles(plan, tiles.map((t, i) => [t, bytes[i]]));
  stop();
  if (r.missing > Math.max(holes, r.sea ? 0.14 : 0.003)) return null;
  if (r.missing) fillHoles(r.data, r.hole);
  await enhance(r.data, r.hole);
  stop();
  const jpg = new Uint8Array(await (await toJpeg(r.data)).arrayBuffer());
  return { info: { v: 1, src: plan.source, box: plan.box, w: r.data.width, h: r.data.height, at: Date.now() }, jpg };
}

// Plan (zoom of the view, or a neighbour) whose tiles are all on the disk.
async function onDisk(track, source) {
  const plans = plansFor(track, source), there = await api.tiles.has(plans.map(middle));
  return wholeOne(plans, there);
}
const plansFor = (track, source, plan = viewPlan(track, source)) => [0, 1, -1].map((dz) => otherZoom(plan, dz)).filter(Boolean);
// (one tile of the middle says most of the time that there is nothing)
const middle = (p) => p.tiles[p.tiles.length >> 1];
async function wholeOne(plans, there) {
  for (let i = 0; i < plans.length; i++) if (there[i] && every(await api.tiles.has(plans[i].tiles))) return plans[i];
  return null;
}

async function makeFromDisk(track, stop) {
  for (const s of sourcesFor(track)) {
    const plan = await onDisk(track, s);
    stop();
    const made = plan && (await compose(plan, plan.tiles, stop, s === 'custom' ? 0.4 : 0));
    if (made) return made;
  }
  return null;
}

async function makeFromNet(track, stop, job) {
  let none = 0; // tiles of the last call that the source does not have at all
  // -> how many of these tiles are not there in the end
  const fetchTiles = async (list) => {
    none = 0;
    const has = await api.tiles.has(list), need = list.filter((_, i) => !has[i]);
    stop();
    if (!need.length) return 0;
    job.tiles = `view-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const st = await api.tiles.download(job.tiles, need);
    job.tiles = null;
    job.bytes = 0;
    if (batch) batch.got += st.bytes || 0;
    stop();
    if (!st.answers) throw new NoAnswer();
    none = st.none || 0;
    return st.failed;
  };
  const sources = sourcesFor(track);
  for (const s of sources) {
    const last = s === sources[sources.length - 1];
    let plan = viewPlan(track, s);
    // The corners first: they tell at little cost that the photos stop there
    // (blank paper), or that the rider's own source does not go to this zoom.
    let lost = await fetchTiles(cornersOf(plan));
    for (let k = 0; s === 'custom' && k < 5 && lost === cornersOf(plan).length && plan.z > 5; k++) {
      plan = tilePlan(wantedBox(track, s), s, plan.z - 1);
      lost = await fetchTiles(cornersOf(plan));
    }
    if (!last) {
      if (lost - none > 2) throw new Missed();
      const paper = await Promise.all((await api.tiles.read(cornersOf(plan))).filter(Boolean).map(blankShare));
      stop();
      if (none + paper.filter((v) => v > 0.5).length > 1) continue;
    }
    if (lost === cornersOf(plan).length && s === 'custom') continue; // (not there)
    let tiles = plan.tiles;
    lost = await fetchTiles(tiles);
    if (lost > tiles.length / 4 && s !== 'custom') {
      if (!last && none > lost / 2) continue; // (beyond the border)
      throw new Missed(); // a server in trouble: rather later than a poor picture for ever
    }
    if (lost) {
      // others in place of those that do not come: four more detailed ones
      // (the same photo), or else a coarser one
      const lacking = async (list) => {
        const has = await api.tiles.has(list);
        return list.filter((_, i) => !has[i]);
      };
      const fine = plan.z < SOURCES[s].zmax && s !== 'custom';
      let bare = await lacking(tiles);
      if (fine) {
        const four = bare.flatMap((t) => [0, 1, 2, 3].map((k) => ({ s, z: t.z + 1, x: t.x * 2 + (k & 1), y: t.y * 2 + (k >> 1) })));
        await fetchTiles(four);
        tiles = [...tiles, ...four];
        bare = await lacking(four);
      }
      for (let z = plan.z - 1; z >= Math.max(0, plan.z - 3) && bare.length; z--) {
        const under = new Map();
        for (const t of bare) {
          const k = t.z - z, x = t.x >> k, y = t.y >> k;
          under.set(`${x}/${y}`, { s, z, x, y });
        }
        bare = [...under.values()];
        await fetchTiles(bare);
        tiles = [...tiles, ...bare];
        bare = await lacking(bare);
      }
    }
    const made = await compose(plan, tiles, stop, s === 'custom' ? 0.4 : 0);
    if (made) return made;
    if (last && s !== 'custom') throw new Missed(); // (the satellite covers the whole earth)
  }
  return null;
}

function cornersOf(plan) {
  const T = plan.tiles, n = T.length;
  let row = 1;
  while (row < n && T[row].y === T[0].y) row++;
  return [...new Set([T[0], T[row - 1], T[n >> 1], T[n - row], T[n - 1]])];
}

async function keep(meta, made) {
  const info = { ...made.info, want: sourcesFor(trackOf(meta))[0] };
  if (!(await api.views.save(meta.id, info, made.jpg))) return; // (the route was deleted meanwhile)
  await loadIndex();
  index[meta.id] = info;
}

// ----------------------------------------------------------------- queue ---
const fresh = new Map(); // id -> summary of the routes just added: no download before their weight is known
const allowed = (j) => !j.fail && !j.miss && (j.how === 'disk' || ((j.ok || prefs().auto) && !held && !offline && !fresh.has(j.meta.id)));

function nextJob() {
  let best = null, rank = -1;
  for (const [id, j] of jobs) {
    if (!allowed(j)) continue;
    const r = (j.how === 'disk' ? 2 : 0) + (onScreen.has(id) ? 1 : 0);
    if (r > rank) {
      best = id;
      rank = r;
    }
  }
  return best;
}

// (only the main process knows how far a download is)
let following = false;
function follow() {
  if (following) return;
  following = true;
  api.tiles.onProgress((st) => {
    if (!now || st.jobId !== now.tiles) return;
    now.bytes = st.bytes;
    emit();
  });
}

let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const id = riding ? null : nextJob();
      if (!id) break;
      const j = jobs.get(id), track = trackOf(j.meta), net = j.how === 'net';
      if (net) {
        joinBatch();
        follow();
      }
      const me = (now = { id, tiles: null, bytes: 0, stopped: false });
      const stop = () => {
        if (me.stopped) throw new Stopped();
      };
      emit();
      try {
        const made = net ? await makeFromNet(track, stop, me) : await makeFromDisk(track, stop);
        stop();
        if (made) {
          await keep(j.meta, made);
          jobs.delete(id);
          retryIn = 60000;
        } else if (net) j.fail = true; // nothing usable there
        else await weigh(j.meta, true);
        if (net && batch) batch.done.add(id);
        if (made) emit(id);
      } catch (e) {
        if (e instanceof NoAnswer) goOffline();
        else if (e instanceof Missed) j.miss = true; // (the others first)
        else if (!(e instanceof Stopped)) {
          console.warn('view of a route', e);
          j.fail = true;
          if (net && batch) batch.done.add(id);
        }
      }
      now = null;
    }
  } finally {
    now = null;
    pumping = false;
  }
  if (!offline && !riding && !held && !nextJob() && [...jobs.values()].some((j) => j.miss)) goOffline();
  // (a pause keeps the figures: the work goes on later)
  if (batch && !riding && !held && !offline && ![...jobs.values()].some((j) => j.how === 'net' && allowed(j))) batch = null;
  emit();
}

// Every download that is allowed now, counted once.
function joinBatch() {
  if (!batch) batch = { ids: new Set(), done: new Set(), bytes: 0, got: 0 };
  for (const [id, j] of jobs) {
    if (j.how !== 'net' || !allowed(j) || batch.ids.has(id)) continue;
    batch.ids.add(id);
    batch.bytes += j.bytes;
  }
}

function halt(netOnly) {
  if (!now || (netOnly && jobs.get(now.id)?.how !== 'net')) return;
  now.stopped = true;
  if (now.tiles) api.tiles.cancel(now.tiles);
}

function goOffline() {
  offline = true;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(retryViews, retryIn);
  retryIn = Math.min(retryIn * 2, 900000);
}

export function retryViews() {
  clearTimeout(retryTimer);
  if (!offline) return;
  offline = false;
  for (const j of jobs.values()) j.miss = false;
  emit();
  pump();
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', retryViews);

// During a ride (or a replay) nothing is downloaded nor drawn: what is under
// way stops at once and goes on afterwards.
export function viewsRest(on) {
  riding = on;
  if (on) halt();
  else pump();
}
// The relief window has its own download, which includes the view: the queue
// waits, so that no tile comes twice. An import makes it wait too: the weight is
// said once, for all its routes. -> function that lets it go on
export function holdDownloads() {
  held++;
  halt(true);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    held--;
    pump();
  };
}

// ------------------------------------------------------------------ what ---
// Looks at what a route needs: nothing, tiles that are here, or a download.
async function weigh(meta, noDisk = false) {
  const track = trackOf(meta);
  if (!track || meta.source === 'demo' || pictureOf(meta, track)) return void jobs.delete(meta.id);
  const sources = sourcesFor(track), was = jobs.get(meta.id);
  // (everything in one question to the disk)
  const plan = viewPlan(track, sources[0]), plans = noDisk ? [] : sources.flatMap((s, i) => plansFor(track, s, i ? undefined : plan));
  const all = await api.tiles.has([...plan.tiles, ...plans.map(middle)]), has = all.slice(0, plan.tiles.length);
  if (await wholeOne(plans, all.slice(plan.tiles.length))) return void jobs.set(meta.id, { meta, how: 'disk', bytes: 0 });
  jobs.set(meta.id, { meta, how: 'net', bytes: Math.max(1, has.filter((h) => !h).length) * tileWeight(sources[0], plan.z), ok: !!(was && was.ok), fail: was && was.fail, miss: was && was.miss });
}

// The routes of the library: finds those without a view, once per route.
let looking = 0;
export async function lookAt(metas) {
  const run = ++looking;
  await loadIndex();
  const ids = new Set(metas.map((m) => m.id));
  for (const id of [...jobs.keys()]) if (!ids.has(id)) jobs.delete(id); // (deleted routes)
  for (const m of metas) {
    const j = jobs.get(m.id);
    if (j) j.meta = m;
    else if (m.trk) await weigh(m);
    if (run !== looking) return; // (the library was drawn again: that one goes on)
  }
  emit();
  pump();
}

// A route has just been added: at once when the rider agreed to it. Not for a
// whole directory of routes: more than LOT bytes in one go, and the question is
// put again, with that weight.
const LOT = 20 * 1048576;
let looksSoon = false;
export function viewAdded(meta) {
  fresh.set(meta.id, meta);
  if (looksSoon) return;
  looksSoon = true;
  setTimeout(lookAtNew, 250);
}
async function lookAtNew() {
  if (held) return void setTimeout(lookAtNew, 250);
  looksSoon = false;
  const l = [...fresh.values()];
  try {
    await loadIndex();
    for (const m of l) if (!jobs.has(m.id)) await weigh(m);
    const net = l.map((m) => jobs.get(m.id)).filter((j) => j && j.how === 'net' && !j.fail), bytes = net.reduce((s, j) => s + j.bytes, 0);
    if (bytes > LOT && prefs().auto) {
      Object.assign(prefs(), { auto: false, later: false });
      await state.save();
    } else if (net.length && prefs().auto && !offline && onStart) onStart(net.length, bytes);
  } catch (e) {
    console.warn('view of a new route', e);
  }
  for (const m of l) fresh.delete(m.id);
  emit();
  pump();
}
let onStart = null; // (number, bytes): to tell the rider when a download starts by itself
export const onAutoDownload = (cb) => void (onStart = cb);

// For the banner of the library:
//   ask: the question is still to be put; n, bytes: what is missing
//   batch: { n, done, bytes, got, name (of a view on its own) } under way
export function viewStatus() {
  const net = [...jobs.values()].filter((j) => j.how === 'net' && !j.fail && !fresh.has(j.meta.id));
  const wanted = net.some((j) => j.ok || prefs().auto);
  const one = batch && batch.ids.size === 1 ? jobs.get([...batch.ids][0]) : null;
  return {
    ask: !prefs().auto && !prefs().later,
    n: net.length,
    bytes: net.reduce((s, j) => s + j.bytes, 0),
    offline: offline && wanted,
    batch: batch && !offline ? { n: batch.ids.size, done: batch.done.size, bytes: batch.bytes, got: batch.got + ((now && now.bytes) || 0), name: one ? one.meta.name : '' } : null,
  };
}
// { how, bytes, busy } for a route without a view, or null
export function viewNeeds(id) {
  const j = jobs.get(id);
  return j ? { how: j.how, bytes: j.bytes, fail: !!j.fail, busy: allowed(j) && !riding } : null;
}

export async function acceptViews() {
  Object.assign(prefs(), { auto: true, later: false });
  pump();
  await state.save();
}
export async function laterViews() {
  prefs().later = true;
  emit();
  await state.save();
}
// The rider stops the downloads: nothing more until they ask again.
export async function stopViews() {
  Object.assign(prefs(), { auto: false, later: true });
  for (const j of jobs.values()) j.ok = false;
  batch = null;
  halt(true);
  emit();
  await state.save();
}
// This route only, asked for on its sheet.
export async function makeViewOf(meta) {
  await loadIndex();
  if (!jobs.has(meta.id)) await weigh(meta);
  const j = jobs.get(meta.id);
  if (!j) return;
  j.ok = true;
  j.fail = j.miss = false;
  offline = false;
  emit();
  pump();
}

// For the relief window: what it needs to know of a route, the tiles of the
// view to add to its own, then the view made from them.
export const viewMeta = (doc, route) => ({ id: doc.id, name: doc.name, source: doc.source, trk: routeOutline(route) });
export async function viewTiles(meta) {
  await loadIndex();
  const track = trackOf(meta);
  if (!track || meta.source === 'demo' || (pictureOf(meta, track) && !outdated(meta, track))) return [];
  return viewPlan(track, sourcesFor(track)[0]).tiles;
}
export function addTiles(list, more) {
  const key = (t) => `${t.s}/${t.z}/${t.x}/${t.y}`, had = new Set(list.map(key));
  return [...list, ...more.filter((t) => !had.has(key(t)))];
}
export async function viewFromDisk(meta) {
  await loadIndex();
  const track = trackOf(meta);
  if (!track || meta.source === 'demo' || (pictureOf(meta, track) && !outdated(meta, track))) return false;
  try {
    const made = await makeFromDisk(track, () => {});
    if (!made) return false;
    await keep(meta, made);
    jobs.delete(meta.id);
    emit(meta.id);
    return true;
  } catch (e) {
    console.warn('view of a route', e);
    return false;
  }
}

export const setOnScreen = (id, on) => void (on ? onScreen.add(id) : onScreen.delete(id));
