// Before the start: all that would freeze a picture if it came on the road.
// - The graphics card writes the programs of every material the route may show,
//   several at once, on threads of their own (on Windows one of them can take
//   more than a second).
// - Meanwhile the landscape around the start is built, a slice at a time, and the
//   pictures that are there already are sent to the card, one after the other.
// - Then the other pictures.
// - Each material is drawn once, then a few whole pictures.
// The page is never held up for long: a progress bar can move.
import * as THREE from 'three';
import { painting, paintWith, spread, turn } from './slices.js';
import { boulderJob } from './boulders.js';
import { coming, pixelsOf, withPixels } from './decoded.js';
import { bench } from './bench.js';
import { cardString } from '../perf/gpu.js';
import { preparedFor } from './programs.js';
import { closeBeside } from './beside.js';

const LONGEST = 180000; // (ms) after that the ride starts: the rest comes on the road (a program written then stops the picture for up to a second)
const BREATH = 8; // (ms) of work between two turns of the page
const PART = 4 << 20; // (bytes) sent to the graphics card in one go
const AHEAD = 3; // pictures being decoded while another one is sent
export const LAYER_WARM = 9; // (only what is drawn here to be drawn once)

// The next picture of the page (or a little later when it is not shown).
const breathe = () =>
  new Promise((res) => {
    let t = 0;
    const go = () => {
      clearTimeout(t);
      res();
    };
    t = setTimeout(go, 60);
    requestAnimationFrame(() => setTimeout(go, 0));
  });

// Until the graphics card has done all it was asked.
export async function cardDone(gl, limit = 20000) {
  if (gl.isContextLost()) return;
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), end = performance.now() + limit;
  gl.flush();
  if (!sync) return;
  do await breathe();
  while (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED && !gl.isContextLost() && performance.now() < end);
  gl.deleteSync(sync);
}

// A small square with all that the materials may ask of a geometry.
let SQUARE = null;
export function square() {
  if (SQUARE) return SQUARE;
  const g = new THREE.BufferGeometry(), set = (name, size, v) => g.setAttribute(name, new THREE.Float32BufferAttribute(v, size));
  const each = (a) => [a, a, a, a].flat();
  set('position', 3, [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
  set('normal', 3, each([0, 0, 1]));
  set('uv', 2, [0, 0, 1, 0, 1, 1, 0, 1]);
  set('uv1', 2, [0, 0, 1, 0, 1, 1, 0, 1]);
  set('color', 3, each([0.4, 0.4, 0.4]));
  set('aBed', 2, each([0, 0])); // ground
  set('aBld', 4, each([3, 0, 9, 0])); // walls
  set('aWal', 4, each([0, 0, 1048575, 0]));
  set('aWaB', 4, each([0, 3, 3, 0]));
  set('aGnd', 4, each([0, 0, 0, 0]));
  set('aRoof', 4, each([0, 0, 0, 0])); // roofs
  set('aKind', 1, each([2])); // fronts
  set('aBank', 2, each([0.2, 0])); // rivers
  set('aFlow', 2, each([1, 0]));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeBoundingSphere();
  return (SQUARE = g);
}

// An object for each of these materials.
export function patch(material, depth = null) {
  const m = new THREE.Mesh(square(), material);
  if (depth) m.customDepthMaterial = depth;
  return m;
}
export function instance(geometry, material, depth = null) {
  const m = new THREE.InstancedMesh(geometry, material, 1);
  m.setMatrixAt(0, new THREE.Matrix4());
  m.setColorAt(0, new THREE.Color(1, 1, 1));
  if (depth) m.customDepthMaterial = depth;
  return m;
}

// (it will give a shadow: a program more)
export function casting(o) {
  o.castShadow = true;
  return o;
}

const lists = (m) => (Array.isArray(m) ? m : m ? [m] : []);

// The pictures these objects need and the graphics card does not have yet.
function pictures(renderer, roots) {
  const out = new Set(), P = renderer.properties;
  const see = (t) => t && t.isTexture && !t.isRenderTargetTexture && t.version > 0 && P.get(t).__version !== t.version && out.add(t);
  for (const root of roots) {
    root.traverse((o) => {
      see(o.userData.photo && o.userData.photo.map); // (a far tile: see eachItsPhoto in farland.js)
      for (const m of [...lists(o.material), ...lists(o.customDepthMaterial)]) {
        see(m.map);
        const u = P.has(m) && P.get(m).uniforms;
        for (const k in u || {}) for (const t of lists(u[k] && u[k].value)) see(t);
      }
    });
  }
  return [...out];
}

// Asks for the programs of all that is in `root` (a job, see slices.js). target:
// what it will be drawn in (another one: other programs). list: of the pictures
// they need and that are still to be painted.
function* asking(renderer, root, camera, scene, target, list) {
  const all = [], seen = new Set();
  root.traverse((o) => (o.isMesh || o.isPoints || o.isLine || o.isSprite) && all.push(o));
  let some = [], fresh = 0;
  for (const o of all) {
    some.push(o);
    for (const m of lists(o.material)) {
      if (!seen.has(m)) fresh++;
      seen.add(m);
    }
    if (fresh < 2 && some.length < 60 && o !== all[all.length - 1]) continue;
    const old = renderer.getRenderTarget(), part = some;
    renderer.setRenderTarget(target);
    painting.on(list, () => renderer.compile({ traverse: (f) => part.forEach(f), traverseVisible() {} }, camera, scene)); // (all it asks of a scene)
    renderer.setRenderTarget(old);
    some = [];
    fresh = 0;
    yield;
  }
}

// Sends a picture to the graphics card (a job): the large ones a part at a
// time, each call holds the page while it copies.
function* sending(renderer, t, packed = false) {
  const im = t.image, data = im && im.data, depth = (im && im.depth) || 1;
  if (!data || (packed && t.userData.pack) || data.byteLength <= PART * 1.5 || !(t.isDataTexture || t.isDataArrayTexture) || t.mipmaps.length || renderer.properties.get(t).__webglTexture) return renderer.initTexture(t);
  const told = t.onUpdate, rows = Math.max(1, Math.floor(PART / (data.byteLength / depth / im.height)));
  t.onUpdate = null;
  t.source.dataReady = false;
  renderer.initTexture(t); // (its place, empty)
  t.source.dataReady = true;
  t.mipmapsAutoUpdate = false;
  const from = new THREE.DataTexture(data, im.width, im.height, t.format, t.type), box = new THREE.Box3(), to = new THREE.Vector3();
  for (let z = 0; z < depth; z++) {
    for (let y = 0; y < im.height; y += rows) {
      yield;
      const end = Math.min(im.height, y + rows);
      if (z === depth - 1 && end === im.height) t.mipmapsAutoUpdate = true; // (its smaller sizes at the end)
      box.min.set(0, y, z);
      box.max.set(im.width, end, z + 1);
      renderer.copyTextureToTexture(from, t, box, to.set(0, y, z));
    }
  }
  t.onUpdate = told;
  if (told) told(t);
}

// The landscape within `near` metres of p, a little at a time, until it is there. calm: ms between
// two pieces of work (0: nothing else has to be done meanwhile); told(share of it, is the water made): false
// when something else is waited for.
export async function landscape(world, p, near, over, told = () => true, calm = 0) {
  const { terrain, water, packer } = world;
  terrain.slices.beside = true; // (the land far away: see beside.js)
  water.at = true; // (nothing at once: a piece at a time)
  for (let done = 0; !over(); ) {
    const now = performance.now(), b = terrain.share(p.x, p.z, near), c = water.making ? 0 : 1, ready = told(b, c);
    // (and the photographs are there, or something is wrong with them)
    if (ready && b >= 1 && c && (!coming() || now > (done ||= now) + 15000)) break;
    terrain.update(p.x, p.z, calm ? BREATH / 2 : BREATH);
    water.update(0, 1, p.x, p.z);
    packer.update(4);
    // (nothing to do but wait for the card, or for files: until the next picture)
    await (calm ? new Promise((r) => setTimeout(r, calm)) : performance.now() - now < 2 ? breathe() : turn());
  }
  terrain.slices.beside = false;
  closeBeside();
}
// … then what is made around the rider from all this: the first picture would do it at once.
export async function around(world, p, end, over, rest) {
  const { terrain, water } = world;
  for (const limit = Math.min(end, performance.now() + 8000); !over() && performance.now() < limit; ) {
    water.update(0, 1, p.x, p.z);
    if (water.busy) terrain.update(p.x, p.z, BREATH);
    if (!world.openSky.step(p.x, p.z) && !water.busy) break;
    await rest();
  }
}

// Sends one picture to the graphics card, decoded already or not. rest: see warmUp
const sender = ({ renderer, packer }, over, rest) => (t, pixels) => withPixels(t, async () => {
  if (t.userData.pack && (await packer.send(t, over))) return; // (packed on the card)
  for (const _ of sending(renderer, t, packer.on)) await rest(4);
}, pixels);
// All those that are not there yet, one after the other: how many. (Not those of the tiles that have
// gone, which a material still holds until it is drawn again: the page has nothing of them any more.)
export async function sendAll(world, roots, over, rest) {
  const { packer } = world, list = pictures(world.renderer, roots).filter(({ image: i }) => i && i.data !== null && i.width > 0), send = sender(world, over, rest);
  for (const t of list) {
    if (over()) break;
    await send(t);
    await rest();
  }
  await packer.all(over);
  packer.rest();
  return list.length;
}

// report(k, what): 0 to 1, and what is going on. stopped(): the rider went back.
// Returns how long each part took (ms).
export async function warmUp(world, report = () => {}, stopped = () => false, version = '') {
  const { renderer, scene, camera, terrain, water, packer, first } = world, gl = renderer.getContext();
  const stage = world.two && world.two.on ? [world.two.stage] : []; // (the rider is drawn apart: see twospeed.js)
  const t0 = performance.now(), end = t0 + LONGEST, took = {};
  const over = () => stopped() || gl.isContextLost() || performance.now() > end;
  let last = t0;
  const lap = (name) => {
    const t = performance.now();
    took[name] = Math.round(t - last);
    last = t;
  };
  const p = world.path.sample(world.s || 0), near = Math.min(700, world.q.radius);
  let at = t0;
  // (between two pieces of work, `ms` after the last one)
  const rest = async (ms = BREATH) => {
    if (performance.now() - at < ms) return;
    await turn();
    at = performance.now();
  };

  // ---- an object of each kind that may come later
  const extra = new THREE.Group(), stones = [], toPaint = [];
  for (const o of painting.on(toPaint, () => [...terrain.samples(), ...(water.samples ? water.samples() : [])])) extra.add(o);
  try {
    // (they come in two sizes, each with its shade on the ground)
    const g = await spread(boulderJob([0.2, 1.3].map((s, i) => ({ x: i * 3, y: 0, z: 0, s, seed: 7 + i })), { shadows: world.q.shadows, ground: () => 0 }));
    stones.push(g);
    extra.add(g);
  } catch (e) {
    console.warn('stones', e);
  }

  if (world.q.shadows) shades(scene, extra);

  // ---- the programs: all asked for, one after the other
  const target = world.pipe ? world.pipe.scene : null; // (the same as for the pictures: the same programs)
  try {
    packer.compile(); // (first: the photos of the tiles are packed as they come)
    if (world.q.shadows) await drawOnce(world, extra, () => {}, over, true);
    for (const job of [asking(renderer, scene, camera, scene, target, toPaint), asking(renderer, extra, camera, scene, target, toPaint), world.two && world.two.on ? world.two.compile() : world.pipe ? world.pipe.compile() : []]) {
      for (const _ of job) {
        await rest();
        if (over()) break;
      }
    }
  } catch (e) {
    console.warn('programs', e);
  }
  paintWith(terrain.slices, toPaint);
  lap('demande');

  // ---- they are written while the landscape is built, and the pictures sent
  const send = sender(world, over, rest);
  let built = false, sent = 0;
  const early = (async () => {
    // (then those that have come in the meantime, once each)
    for (const had = new Set(); !built && !over(); await new Promise((f) => setTimeout(f, 300))) {
      for (const t of pictures(renderer, [scene, extra, ...stage])) {
        if (had.has(t) || (packer.on && t.userData.pack)) continue; // (packed on the card: it needs a program for that)
        if (built || over()) return;
        had.add(t);
        await send(t);
        sent++;
        await rest(4);
      }
    }
  })().catch((e) => console.warn('pictures', e));
  const programs = renderer.info.programs, wait = 1.5; // (a program counts more than a tile)
  const came = new Map(); // (when each was ready)
  let looked = -1, all = false;
  await landscape(world, p, near, over, (b, c) => {
    const now = performance.now();
    if (now - looked > 40) {
      looked = now;
      let ready = 0;
      for (const x of programs) {
        if (!x.isReady()) continue;
        ready++;
        if (!came.has(x)) came.set(x, Math.round(now - last));
      }
      if (ready === programs.length && !took.programmes) took.programmes = Math.round(now - last);
      const a = programs.length ? ready / programs.length : 1;
      report(0.72 * ((wait * a + b * (0.9 + 0.1 * c)) / (wait + 1)), a < 1 ? `Préparation des matières ${ready} / ${programs.length}` : `Construction du décor ${Math.round(b * 100)} %`);
      all = a >= 1;
    }
    return all;
  });
  built = true;
  await early;
  await around(world, p, end, over, rest);
  lap('decor');
  const order = [...came].sort((a, b) => a[1] - b[1]);
  took.programmes_prets = [0.25, 0.5, 0.75, 1].map((k) => (order[Math.ceil(k * order.length) - 1] || [0, 0])[1]); // (a quarter of them, half…: all at once when they were on the disk)
  took.programmes_derniers = order.slice(-6).reverse().map(([x, ms]) => {
    const own = x.cacheKey.split(',').pop(); // (the name given by its material, if it has one)
    return [(/^onBeforeCompile|^$/.test(own) ? x.name || x.type : own).slice(0, 40), ms];
  });
  took.avance = preparedFor(gl); // (what was ready before it started)
  first.start(scene); // (a card that refuses something: what, see firstdraw.js)
  first.step('programmes et décor');
  try {
    if (!over()) world.reflections();
    first.step('reflets');
  } catch (e) {
    console.warn('environment map unavailable', e);
  }
  await breathe();

  // ---- their addresses, then the pictures, one by one
  at = performance.now();
  for (const x of [...programs]) {
    if (over()) break;
    x.getUniforms();
    await rest();
  }
  const todo = pictures(renderer, [scene, extra, ...stage]), next = [];
  for (let i = 0; i < todo.length && !over(); i++) {
    report(0.72 + (0.14 * i) / todo.length, `Envoi des images à la carte graphique ${i + 1} / ${todo.length}`);
    for (let j = i; j < Math.min(todo.length, i + 1 + AHEAD); j++) next[j] ||= pixelsOf(todo[j]);
    try {
      await send(todo[i], next[i]);
    } catch (e) {
      console.warn('picture', e);
    }
    next[i] = null;
    await rest();
  }
  await packer.all(over);
  packer.rest();
  for (const p of next) if (p) p.then((x) => x && x.b.close()); // (the rider went back)
  took.images = sent + todo.length;
  took.compression = packer.summary;
  lap('images_ms');

  // ---- a little of each material (the driver does its last work at the first
  // drawing), then whole pictures
  world.warming = true;
  try {
    first.step('envoi des images');
    if (!over()) {
      world.update(0);
      first.step('mise à jour du décor');
      await drawOnce(world, extra, (k) => report(0.86 + 0.08 * k, 'Premières images'), over);
    }
    for (let i = 0; i < 4 && !over(); i++) {
      report(0.94 + 0.002 * i, 'Premières images');
      world.update(0);
      world.render();
      first.step('image entière');
      await cardDone(gl);
    }
  } catch (e) {
    console.warn('first pictures', e);
  }
  first.step('premières images');
  lap('dessin');
  // ---- what each part of the picture costs here, once for each version
  if (version && !over()) {
    try {
      took.mesure = await bench(world, version, cardString(gl), (k) => report(0.95 + 0.04 * k, 'Réglage pour votre ordinateur'), over);
      if (took.mesure && !took.mesure.le) lap('mesure_ms');
    } catch (e) {
      console.warn('measure', e);
    }
    first.step('mesure');
  }
  first.stop();
  world.warming = false;
  // (the materials stay: their programs too)
  world.kept = extra;
  took.total = Math.round(performance.now() - t0);
  took.nombre = programs.length;
  report(1, 'C’est prêt');
  return took;
}

// What gives a shadow is drawn from the sun with programs of its own, and not
// all of it is around the start (a sign, further on): one of each kind.
function shades(scene, extra) {
  const seen = new Set(), list = [];
  const kind = (o) => {
    const m = o.material, g = o.geometry.attributes;
    return [!!o.isInstancedMesh, !!o.instanceColor, m.side, m.shadowSide, !!m.map, !!m.alphaMap, m.alphaTest > 0, !!g.normal, !!g.color, !!g.tangent].join();
  };
  for (const from of [extra, scene]) {
    from.traverse((o) => {
      if (!o.isMesh || !o.castShadow || o.customDepthMaterial || Array.isArray(o.material) || seen.has(kind(o))) return;
      seen.add(kind(o));
      if (from === scene) list.push(o);
    });
  }
  for (const o of list) {
    const m = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, o.material, 1) : new THREE.Mesh(o.geometry, o.material);
    if (m.isInstancedMesh) {
      m.setMatrixAt(0, new THREE.Matrix4());
      if (o.instanceColor) m.setColorAt(0, new THREE.Color(1, 1, 1));
    }
    m.castShadow = true;
    m.receiveShadow = o.receiveShadow;
    extra.add(m);
  }
}

// three.js has one shadow material for all plain objects, and looks for its
// program again only when an object differs in certain ways from the one drawn
// before it: ask for it at each sample, or one of them would be missing until
// the ride. Their picture does not matter to it, but would make more programs.
const bare = new WeakSet();
function plainShadow(m) {
  if (!m.isMeshDepthMaterial || m.alphaTest > 0) return;
  if (!bare.has(m)) {
    bare.add(m);
    Object.defineProperty(m, 'map', { get: () => null, set() {} });
  }
  m.needsUpdate = true;
}

// The programs of the shadows are chosen by the engine while it draws them: one
// that is written at that moment stops the page for up to a second. The same
// pass here, which asks for them with the others and draws nothing.
function askShades(renderer, suns, scene, camera) {
  const draw = renderer.renderBufferDirect, lights = { traverseVisible: (f) => suns.at.forEach(f) };
  renderer.renderBufferDirect = (c, none, geometry, material, object) => {
    renderer.compile({ traverse: (f) => f(Object.create(object, { material: { value: material } })), traverseVisible() {} }, camera, lights);
  };
  try {
    renderer.shadowMap.render(suns.cast, scene, camera);
  } finally {
    renderer.renderBufferDirect = draw;
  }
}

// Draws each object of `group` once, very small, three at a time, apart from
// the scene (its lights only). ask: only asks for the programs of its shadows
async function drawOnce(world, group, report, over, ask = false) {
  const { renderer, scene, camera } = world, gl = renderer.getContext(), box = new THREE.Box3(), size = new THREE.Vector3(), mid = new THREE.Vector3();
  const cam = camera.clone(), hold = new THREE.Group(), all = [], lamps = [], shady = [], suns = { at: [], cast: [] };
  cam.layers.set(LAYER_WARM);
  cam.aspect = 1;
  cam.updateProjectionMatrix();
  scene.traverse((o) => {
    if (!o.isLight) return;
    suns.at.push(o);
    if (o.castShadow) suns.cast.push(o);
    if (!o.layers.isEnabled(LAYER_WARM)) lamps.push(o);
    if (o.castShadow) shady.push([o, o.shadow.camera.layers.mask]);
  });
  for (const l of lamps) l.layers.enable(LAYER_WARM);
  for (const [l] of shady) l.shadow.camera.layers.set(LAYER_WARM); // (it chooses by itself what it sees)
  camera.matrixWorld.decompose(hold.position, hold.quaternion, hold.scale);
  const back = scene.background, auto = renderer.shadowMap.autoUpdate, rt = new THREE.WebGLRenderTarget(64, 64, { type: world.pipe ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: world.pipe ? world.pipe.scene.samples : 0 });
  scene.background = null;
  scene.add(hold);
  for (const o of [...group.children]) {
    const g = new THREE.Group();
    g.add(o);
    box.setFromObject(o);
    const r = Math.max(1e-3, box.getSize(size).length() / 2) || 1;
    box.getCenter(mid);
    g.scale.setScalar(0.5 / r);
    g.position.set(-mid.x, -mid.y, -mid.z).multiplyScalar(0.5 / r);
    g.position.z -= 3;
    o.traverse((x) => {
      const own = Object.hasOwn(x, 'onBeforeShadow') ? x.onBeforeShadow : null;
      x.userData.warm = [x.layers.mask, x.frustumCulled, x.castShadow, own];
      x.onBeforeShadow = (...a) => {
        if (own) own.apply(x, a);
        if (!x.customDepthMaterial) plainShadow(a[5]);
      };
      x.layers.set(LAYER_WARM);
      x.frustumCulled = false;
      if (world.q.shadows && x.isMesh && x.customDepthMaterial) x.castShadow = true;
    });
    all.push(g);
  }
  try {
    for (let i = 0; i < all.length && !over(); i += 3) {
      const some = all.slice(i, i + 3);
      for (const g of some) hold.add(g);
      renderer.setRenderTarget(rt);
      for (const [l] of shady) l.shadow.needsUpdate = true; // (their shadows too)
      if (ask) askShades(renderer, suns, scene, cam);
      else renderer.render(scene, cam);
      renderer.setRenderTarget(null);
      for (const g of some) hold.remove(g);
      report(i / all.length);
      await (ask ? turn() : cardDone(gl));
    }
  } finally {
    renderer.setRenderTarget(null);
    scene.remove(hold);
    scene.background = back;
    renderer.shadowMap.autoUpdate = auto;
    for (const l of lamps) l.layers.disable(LAYER_WARM);
    for (const g of all) {
      const o = g.children[0];
      o.traverse((x) => {
        const [mask, culled, cast, own] = x.userData.warm;
        x.layers.mask = mask;
        x.frustumCulled = culled;
        x.castShadow = cast;
        if (own) x.onBeforeShadow = own;
        else delete x.onBeforeShadow;
        delete x.userData.warm;
      });
      group.add(o);
    }
    rt.dispose();
    // (and those of the landscape again)
    for (const [l, mask] of shady) {
      l.shadow.camera.layers.mask = mask;
      l.shadow.needsUpdate = true;
    }
    if (world.two) world.two.near.set = false;
  }
}
