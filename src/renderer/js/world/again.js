// The 3D of the last ride, kept for the next one: the same route twice in a row does not wait for
// its landscape a second time.
//   const kept = await stillThere(route);   before a ride: the one of the last ride when it was
//                                           here, else it is given back and waited for (worldsGone)
//   … createWorld(…)                        takes it (takeBack), or makes another one; prepare()
//                                           then only does what is missing (settle)
//   rest(world)                             after a ride: kept, or given back as before (release)
// Only one world lives at a time: whatever else shows a 3D calls worldsGone(), or makes a World, and
// this one goes first (letGo). Nothing is kept once a graphics card has let go of a 3D, nor when the
// computer is short of memory; and not for longer than KEPT.
// Out of the page nothing of it runs: no picture, no thread, nothing that listens but to the loss of
// the card. First, behind the summary, the landscape goes back to where the ride began, a little at a
// time, as it would have been given back: a ride ends elsewhere, and the next one begins there.
//
// What a ride leaves in a world, and who puts it back: World._begin (place, speed, camera, lean,
// lamp, lightness, ghosts…), and begin() of the parts that have such things: twospeed.js (goes of the
// landscape, shadows around), pipeline.js (pictures put together, glare, effects), downpour.js (what
// has fallen), birds.js, animals.js, rider.js (legs, posture, lamps, figures of its computer),
// terrain.js (what was asked for, how late), opensky.js. A new pace, day, shadows, reflections, arches: here.
import * as THREE from 'three';
import { api } from '../api.js';
import { perf } from '../perf/perf.js';
import { DAY, shine } from './day.js';
import { askEnvironment } from './envmap.js';
import { imagerySource, routeTiles } from './geodata.js';
import { SUN_DIR } from './light.js';
import { letGoTimes, lightSince, refused } from './losses.js';
import { keepPace } from './pace.js';
import { holdPrograms } from './programs.js';
import { propsJob } from './props.js';
import { SEASON } from './season.js';
import { seasonOf } from './seasons.js';
import { spread, turn } from './slices.js';
import { still } from './still.js';
import { around, cardDone, landscape, sendAll } from './warmup.js';
import { worldsGone } from './world.js';

const KEPT = 15 * 60e3, LOOK = 60e3; // (ms) given back after that long; how often the memory is looked at
const CALM = 10; // (ms) between two pieces of work behind the summary
const SPARE = 1000; // (MB) the computer keeps at least that much free, or this goes

let kept = null; // { world, canvas, done, stop, timer, since }

// ------------------------------------------------------------- which one ---
// The road, as it was before a world put it round its roundabouts (once for each route).
const shapes = new WeakMap();
function shapeOf(route) {
  if (!shapes.has(route)) {
    let a = 7, b = 11;
    const one = new Float64Array(1), two = new Int32Array(one.buffer), add = (v) => {
      one[0] = v;
      a = Math.imul(a ^ two[0], 2654435761) ^ (a >>> 13);
      b = Math.imul(b ^ two[1], 1597334677) ^ (b >>> 15);
      a = (a + b) | 0;
    };
    for (const v of [route.lat0, route.lon0, route.ds, route.n]) add(v);
    for (const list of [route.x, route.y, route.z]) for (let i = 0; i < route.n; i++) add(list[i]);
    shapes.set(route, { is: `${route.id} ${route.n} ${a} ${b}`, tiles: null });
  }
  return shapes.get(route);
}
// Its relief and its photos: which of them are on the computer.
async function groundOf(route, settings) {
  const o = shapeOf(route), source = imagerySource(route, settings), T = settings.terrain || {};
  if (!o.tiles || o.source !== source) Object.assign(o, { source, tiles: routeTiles(route, { imagery: true, source, vector: true }) });
  const have = api.tiles && api.tiles.has ? await api.tiles.has(o.tiles) : [];
  let a = 7;
  have.forEach((x, i) => x && (a = Math.imul(a ^ (i + 1), 2654435761) ^ (a >>> 13)));
  return `${source} ${JSON.stringify(T)} ${a}`;
}

// To call before a world is made of this route: what will tell it again. how: all that a landscape is
// made with and that cannot change afterwards.
export function named(route, settings, how) {
  return { shape: shapeOf(route).is, how: JSON.stringify([how, route.stops || 0]), ground: groundOf(route, settings).catch(() => NaN) };
}

const dead = (w) => !!w._gone || w.lost || !w.renderer || w.renderer.getContext().isContextLost();
// (the arches and the stones of the kilometres: the only things that stand where the ride goes)
const signs = (p) => [p.mode, p.start, p.end, p.cycleLength, p.legLength, p.infinite, p.teleports, p.legs ? p.legs.map((q) => [q.start, q.end, q.s0]) : 0].join();

/** The 3D of the last ride when this route, with these settings, is seen in it; null: there is none, and
 * nothing is left of the others. */
export async function stillThere(route, settings, how) {
  const k = kept, name = k && named(route, settings, how);
  if (k && !dead(k.world) && k.world.name && k.world.name.shape === name.shape && k.world.name.how === name.how && (await k.world.name.ground) === (await name.ground) && kept === k) {
    k.since = performance.now();
    return k.world;
  }
  await worldsGone();
  return null;
}

// -------------------------------------------------------------- after a ride ---
/** The ride is over (path: its own, nothing is done to a world that serves for another one): this
 * world is kept, or given back. A promise: once it is given back (at once when it is kept: what is left
 * to do does not go before the other programs). */
export function rest(world, path) {
  if (world._gone) return world._gone;
  if (world.path !== path || (kept && kept.world === world)) return Promise.resolve();
  if (!world.complete || !world.name || !world.two || !world.two.on || world.exportSize || dead(world) || lightSince() || letGoTimes() || refused().size || world.season !== SEASON.id) return world.release();
  const k = (kept = { world, stop: false, timer: 0, since: performance.now(), done: null, canvas: world.canvas }), { canvas, pace } = world;
  if (window.__cycloWorld === world) delete window.__cycloWorld;
  perf.apart = true; // (its memory is no leak)
  window.__cycloKept = world; // (looked at by the automated tests)
  holdPrograms(true); // (its own are there: no other picture for them meanwhile)
  // ---- out of the page
  if (pace && pace.found) keepPace(world.quality, canvas.width, canvas.height, pace);
  world.pace = world.home = null; // (home: where the landscape has gone back to)
  world._ro.disconnect();
  world._noLimit();
  world._noLimit = null;
  void world.setGhosts(null);
  world.container = null;
  canvas.remove();
  world.onLost = letGo;
  k.lost = () => {
    world.lost = true;
    letGo();
  };
  canvas.addEventListener('webglcontextlost', k.lost);
  addEventListener('pagehide', k.lost);
  k.done = back(k).catch((e) => {
    console.warn('kept', e);
    if (kept === k) letGo();
  });
  world._preparing = k.done; // (release waits for it)
  k.timer = setTimeout(look, 2000, k);
  return Promise.resolve();
}

// The landscape goes back to the start.
async function back(k) {
  const { world } = k, p = world.path.sample(0), over = () => k.stop || dead(world);
  const calm = () => new Promise((r) => setTimeout(r, CALM));
  // what is as large as the screen (once the card has drawn all it was asked: the page would wait for it)
  await cardDone(world.renderer.getContext());
  if (over()) return;
  world.renderer.setPixelRatio(1);
  world.renderer.setSize(16, 16, false);
  world.pipe.begin(true);
  world.two.picture.setSize(64, 64);
  await calm();
  // … and what is on its way to where the rider was
  home(world, p.x, p.z);
  await landscape(world, p, world.terrain.radius, over, undefined, CALM);
  await around(world, p, Infinity, over, calm);
  if (!over()) await sendAll(world, [world.scene, world.two.stage], over, calm);
}
function home(world, x, z) {
  world.terrain.begin(x, z);
  world.openSky.begin();
  world.home = [x, z];
}

// Is there enough memory left, and has it not been too long?
async function look(k) {
  if (kept !== k) return;
  const { memory } = await api.video.room('.').catch(() => ({}));
  if (kept !== k) return;
  if ((memory && memory < SPARE) || performance.now() - k.since > KEPT) return void letGo();
  k.timer = setTimeout(look, LOOK, k);
}

function leave(k) {
  kept = null;
  perf.apart = false;
  k.stop = true;
  clearTimeout(k.timer);
  k.canvas.removeEventListener('webglcontextlost', k.lost);
  removeEventListener('pagehide', k.lost);
  if (window.__cycloKept === k.world) delete window.__cycloKept;
}

/** The one that is kept is given back. */
export function letGo() {
  const k = kept;
  if (!k) return;
  leave(k);
  k.world.release().then(() => holdPrograms(false));
}

// ------------------------------------------------------------- before another ---
/** The world that is kept, for this ride: as a new one would be, but for its landscape. Null: it does
 * not suit (or there is none). */
export async function takeBack(container, path, opts) {
  const k = kept, w = k && k.world;
  if (!k || dead(w) || !w.name || w.name.shape !== shapeOf(path.route).is || w.season !== seasonOf(opts.day && opts.day.season)) return null;
  leave(k);
  holdPrograms(false);
  try {
    await k.done;
    if (!dead(w)) return await fresh(w, container, path, opts);
  } catch (e) {
    console.warn('again', e);
  }
  w.release();
  return null;
}
async function fresh(w, container, path, opts) {
  w.onLost = null;
  // the road of the landscape, round the roundabouts, in its lanes
  const { route } = w, { id, name } = path.route;
  if (path.route !== route) Object.assign(path.route, route, { id, name });
  const was = signs(w.path), { look } = w;
  w.again = (w.again || 0) + 1;
  w.known = w.loaded || w.known; // (what the loading had measured)
  w.loaded = undefined;
  // ---- all that the last ride has left
  shine(new THREE.Vector3(), new THREE.Vector3(), 0);
  w.lighten(0);
  w._begin(path, opts);
  w._into(container);
  w.pipe.begin();
  if (w.pipe.weather) w.pipe.weather.begin();
  w.setEffects(opts.fx);
  w.birds.begin();
  if (w.animals) w.animals.begin();
  // ---- the hour and the weather
  w._dayOf = -1;
  w.setDay(opts.day);
  if (w.landShade) w.landShade.faults = 0;
  if (w._envDay !== DAY.id && w.envRT) {
    w.envRT.dispose();
    w.envRT = null;
    w.env = askEnvironment(w.renderer, SUN_DIR, true);
    w._envAll = DAY.air;
    w._envDay = DAY.id;
    w.reflections();
  } else if (w.envRT) w.rider.setEnvironment(w.envRT.texture);
  // ---- the rider
  w.old = [];
  if ((look.model || '') !== (w.look.model || '')) w.old.push(w.rider.setBike(w.look, w.envRT && w.envRT.texture));
  w.rider.setLook(w.look);
  w.rider.begin();
  w.two.begin();
  w.two.enter();
  // ---- the arches
  if (signs(path) !== was) {
    w.old.push(w.props);
    w.props = await spread(propsJob(w.scene, path, (x, z) => w.field.height(x, z)));
    still(w.props.group);
    w.scene.remove(w.old.at(-1).group);
  }
  return w;
}

// What prepare() does for it: what is not there yet around the start (see warmUp), and a picture.
export async function settle(world, report = () => {}, stopped = () => false) {
  const { renderer, pipe, terrain, old, known } = world, gl = renderer.getContext(), t0 = performance.now(), took = { reprise: world.again }, over = () => stopped() || dead(world);
  let last = t0;
  const lap = (name) => {
    const t = performance.now();
    took[name] = Math.round(t - last);
    last = t;
  };
  const p = world.path.sample(world.s || 0);
  if (!world.home || Math.hypot(p.x - world.home[0], p.z - world.home[1]) > 1) home(world, p.x, p.z);
  await landscape(world, p, Math.min(700, world.q.radius), over, (k) => (report(0.8 * k, `Construction du décor ${Math.round(k * 100)} %`), true));
  await around(world, p, Infinity, over, turn);
  lap('decor');
  report(0.8, 'Envoi des images à la carte graphique');
  took.images = await sendAll(world, [world.scene, world.two.stage], over, turn);
  lap('images_ms');
  // (it rains already: with its programs)
  if (pipe.weather) while (pipe.weather.on && !pipe.weather._ready() && !over()) await new Promise((r) => setTimeout(r, 20));
  world.warming = true;
  try {
    for (let i = 0; i < 2 && !over(); i++) {
      report(0.9 + 0.05 * i, 'Premières images');
      world.update(0);
      world.render();
      await cardDone(gl);
    }
  } finally {
    world.warming = false;
  }
  for (const o of old) o.dispose(); // (after the first picture: what took their place has their programs)
  world.old = [];
  lap('dessin');
  Object.assign(took, { mesure: known && known.mesure, total: Math.round(performance.now() - t0), nombre: renderer.info.programs.length });
  report(1, 'C’est prêt');
  return took;
}
