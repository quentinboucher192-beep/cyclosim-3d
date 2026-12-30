// 3D world: renderer, scene, cameras and the rider following a RidePath.
import { installShadowCascades } from './shadows.js';
import * as THREE from 'three';
import { atOnce, spread, painting, paintWith } from './slices.js';
import { still } from './still.js';
import { routeLanes } from './lanes.js';
import { RightSide } from './rightside.js';
import { TerrainField, TerrainTiles, ROAD_HALF, LAYER_GRASS, LAYER_TALL } from './terrain.js';
import { setPhotoLevel } from './photomats.js';
import { propsJob } from './props.js';
import { roadJob, ROAD_SURFACE, sharedRoadTexture, ROAD_VERGE, ROAD_TEX_LEN } from './road.js';
import { RiderModel } from './rider.js';
import { Sky, HORIZON } from './sky.js';
import { updateWeather } from './weather.js';
import { Birds } from './birds.js';
import { Animals, haveAnimals } from './animals.js';
import { Water } from './water.js';
import { Torrents } from './torrents.js';
import { askEnvironment } from './envmap.js';
import { SUN_DIR, SUN_E, SUN_COLOR, installAir, installSkyLight, makeSkyLight } from './light.js';
import { AFTERNOON, DAY, leaveScreen, lightScreen, setDay, shine } from './day.js';
import { LAND } from './landlight.js';
import { LandShade, shadeMap, toGrid } from './landshade.js';
import { OpenSky } from './opensky.js';
import { Pipeline, installLightShare } from './pipeline.js';
import { Downpour } from './downpour.js';
import { Meadow, LAYER_GROUND } from './blades.js';
import { BLADES, forgetGround, groundGrain } from './ground.js';
import { findRoundabouts, snapRouteToRoundabouts, SideRoads } from './sideroads.js';
import { follow } from '../ride/motion.js';
import { paceOf, rhythmOf, keepPace } from './pace.js';
import { warmUp, cardDone, LAYER_WARM } from './warmup.js';
import { SEASON, painted, setSeason } from './season.js';
import { seasonOf } from './seasons.js';
import { dressWorld, wearSeason } from './seasonchange.js';
import { FirstDraws } from './firstdraw.js';
import { LAYER_SHADE, LAYER_SHADE_FAR } from './fuse.js';
import { TwoSpeeds, steady } from './twospeed.js';
import { Ghosts } from './ghosts.js';
import { Packer } from './packed.js';
import { firstCorner, spareScreen } from './programs.js';
import { limit, onLimit } from './limit.js';
import { letGo, settle } from './again.js';

// Cadence used to animate the legs. Without a cadence sensor (or when the
// trainer reports 0 while power is produced), pedal at a plausible cadence
// instead of leaving the rider frozen in the freewheel pose.
export function animCadence(cadence, power) {
  if (cadence > 5) return cadence;
  return power > 15 ? 85 : 0;
}

const EYE = 1.1; // m over the road: what the mode « free » turns around

export const CAMERA_MODES = [
  { id: 'chase', label: 'Poursuite' },
  { id: 'close', label: 'Proche' },
  { id: 'side', label: 'Côté' },
  { id: 'front', label: 'Face' },
  { id: 'drone', label: 'Drone' },
  { id: 'fpv', label: 'Vue cycliste' },
  { id: 'auto', label: 'TV (auto)' },
];

const QUALITY = {
  low: { radius: 900, shadows: false, pixels: 2.1e6, shade: 0, samples: 0, trees: 0.45, grass: 0.25, bumps: 4, antialias: false, photoRes: 512, mirror: 0 },
  medium: { radius: 1250, shadows: true, shadowSize: 2048, pixels: 3.7e6, shade: 0.5, samples: 4, trees: 0.75, grass: 0.6, bumps: 5, antialias: true, photoRes: 1024, mirror: 1 },
  high: { radius: 1600, shadows: true, shadowSize: 4096, pixels: 8.3e6, shade: 1, samples: 4, trees: 1, grass: 1, bumps: 8, antialias: true, photoRes: 1024, mirror: 2 },
};

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
const damp = (k, dt) => 1 - Math.exp(-k * dt);

// The worlds being given back: the next one waits for them (two of them do not
// fit in the memory of every computer). The one that was kept for another ride goes too.
let leaving = Promise.resolve(), waited = false; // (waited: somebody stands in front of a loading screen)
export const worldsGone = () => {
  letGo();
  waited = true;
  return leaving.finally(() => (waited = false));
};

export class World {
  // Everything at once. (slowly: see make below)
  constructor(container, path, opts = {}) {
    const job = this._build(container, path, opts);
    if (opts.slowly) this._job = job;
    else atOnce(job);
  }

  // The same a few milliseconds at a time: the page is never held up, whatever
  // the length of the route. report(0 to 1); stopped(): the rider went back
  // (what is made so far is to be released). The pictures that the page paints
  // come with the landscape, see prepare().
  static async make(container, path, opts, report = () => {}, stopped = () => false) {
    const world = new World(container, path, { ...opts, slowly: true }), job = world._job, list = [];
    world._job = null;
    await spread({ next: () => (stopped() ? { done: true } : painting.on(list, () => job.next())) }, report);
    if (!stopped()) paintWith(world.terrain.slices, list);
    return world;
  }

  // (a job, see slices.js: a number says how far it is)
  *_build(container, path, opts) {
    letGo(); // (two worlds never live together)
    this.container = container;
    this.path = path;
    this.route = path.route;
    this.geo = opts.geo || null;
    const q = (this.q = { ...(QUALITY[opts.quality] || QUALITY.medium), ...opts.film }); // (film: what one asks for beyond, see film.js)
    this.quality = QUALITY[opts.quality] ? opts.quality : 'medium';
    setPhotoLevel(this.quality);
    LAND.on = !q.shadows && !opts.light; // (still shadows in place of those that are drawn all the time; opts.light: the least a card can be asked for)

    // (depth: reversed, in floats, or logarithmic on older graphics cards)
    const spare = opts.light ? null : spareScreen(); // (its programs are already there)
    this.renderer = new THREE.WebGLRenderer({ ...spare, antialias: false, reversedDepthBuffer: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (spare) this.renderer.setClearAlpha(1); // (as in a picture of its own)
    firstCorner(this.renderer.getContext());
    yield;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.8;
    this.renderer.info.autoReset = false;
    // (pictures compressed on the card, see packed.js)
    const force = opts.packed === 'force' || localStorage.getItem('cyclo:packed') === 'force';
    this.packer = new Packer(this.renderer, { on: force || opts.packed !== false, force });
    installAir();
    installSkyLight();
    setDay(opts.day || AFTERNOON); // (the hour and the weather, see day.js)
    this._dayOf = DAY.version;
    setSeason((this.season = seasonOf(opts.day && opts.day.season))); // (before any program is written)
    painted(SEASON.id !== 'summer');
    lightScreen(this.renderer);
    installLightShare();
    this.first = new FirstDraws(this.renderer); // (what the card refuses is left out)
    this.pipe = this.renderer.extensions.has('EXT_color_buffer_float') ? new Pipeline(this.renderer, { samples: q.samples, shade: q.shade, thrifty: !q.shade, temporal: opts.temporal !== false }) : null;
    if (this.pipe) this.pipe.grounds(groundGrain());
    if (this.pipe) this.pipe.effects(this);
    if (this.pipe && this.renderer.capabilities.reversedDepthBuffer) (this.pipe.weather = new Downpour(this)).want(opts.day || AFTERNOON); // (the rain, the snow)
    this.setEffects(opts.fx);
    yield;
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'world-canvas';
    container.appendChild(this.canvas);

    const scene = (this.scene = new THREE.Scene());
    scene.background = HORIZON.clone();
    scene.fog = new THREE.Fog(HORIZON.clone(), 350, Math.max(6000, q.radius * 5));
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 30000);
    this.camera.layers.enable(LAYER_GRASS);
    this.camera.layers.enable(LAYER_TALL);

    const sunDir = (this.sunDir = SUN_DIR);
    const skyLight = makeSkyLight();
    // (each part of the landscape may be drawn alone, always in the same light)
    const light = (o) => [LAYER_GROUND, LAYER_GRASS, LAYER_TALL].forEach((l) => o.layers.enable(l));
    skyLight.traverse(light);
    scene.add(skyLight);
    const sun = (this.sun = new THREE.DirectionalLight(SUN_COLOR, SUN_E));
    sun.castShadow = q.shadows;
    if (q.shadows) {
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      const sc = sun.shadow.camera;
      // the trees and houses along the road cast their shadow on it (40 m
      // around the rider; the photo already has the shadows further away)
      const R = q.shadowSize >= 4096 ? 40 : 28;
      sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 1; sc.far = 400;
      sun.shadow.bias = -0.0001; // (4 cm)
      sun.shadow.normalBias = 0.04;
      // (made here: a third of the memory that three.js takes for it)
      sc._reversedDepth = this.renderer.capabilities.reversedDepthBuffer;
      sc.updateProjectionMatrix();
      sun.shadow.map = shadeMap(this.renderer, q.shadowSize, q.shadowSize);
    }
    // (what a shadow map draws: what the camera sees, and what is only there to
    // cast a shadow on it)
    const casts = (light, layer) => {
      const l = light.shadow.camera.layers;
      l.mask = this.camera.layers.mask;
      l.enable(layer);
      l.enable(LAYER_WARM);
    };
    casts(sun, LAYER_SHADE);
    light(sun); // (the same lights everywhere: the same shaders)
    scene.add(sun, sun.target);
    // the far cascade: the same sun, a wide shadow box, drawn a little in each
    // picture when the eye has moved on or new houses and trees were built (see
    // landshade.js)
    if (q.shadows) {
      installShadowCascades();
      const far = (this.sunFar = new THREE.DirectionalLight(SUN_COLOR, SUN_E));
      far.castShadow = true;
      const S = q.shadowSize >= 4096 ? 4096 : 2048;
      far.shadow.mapSize.set(S, S);
      const R2 = q.shadowSize >= 4096 ? 300 : 220;
      const fc = far.shadow.camera;
      fc.left = -R2; fc.right = R2; fc.top = R2; fc.bottom = -R2; fc.near = 1; fc.far = 1200;
      // (the shadows start at the feet of what gives them)
      far.shadow.bias = -0.00005;
      far.shadow.normalBias = 0.3;
      far.shadow.radius = 1.5;
      far.shadow.autoUpdate = false;
      far.position.copy(sunDir).multiplyScalar(600);
      sun.shadow.radius = 1.6;
      casts(far, LAYER_SHADE_FAR);
      light(far);
      scene.add(far, far.target);
    }

    yield 0.1;
    this.sky = new Sky(scene, this.renderer.capabilities.reversedDepthBuffer);
    yield;
    // roundabouts (IGN roads): the route goes round the ring
    if (opts.geo && opts.geo.roads && opts.geo.roads.length) {
      try {
        opts.geo.rounds = yield* findRoundabouts(opts.geo.roads);
        this.roundabouts = snapRouteToRoundabouts(this.route, opts.geo.rounds, ROAD_HALF + ROAD_VERGE);
      } catch (e) {
        console.warn('roundabouts', e);
      }
    }
    yield;
    try {
      yield* routeLanes(this.route, opts.geo);
    } catch (e) {
      console.warn('lanes', e);
      this.route.extra = this.route.lanes = null;
    }
    yield;
    this.field = new TerrainField(this.route, 1234, opts.geo || null, true);
    yield* this.field.job;
    const geo = this.field.geo, water = geo && geo.water;
    this.torrents = water && water.length ? new Torrents(this.field) : null; // (their beds are dug in the ground)
    yield 0.3;
    let side = null; // (the other roads)
    if (geo && geo.roads && geo.roads.length) {
      try {
        side = new SideRoads(geo.roads, this.field, ROAD_HALF, geo.rounds || [], true);
        yield* side.job;
      } catch (e) {
        console.warn('side roads', e);
        side = null;
      }
    }
    yield 0.5;
    const terrain = new TerrainTiles(scene, this.field, {
      slowly: true,
      sideRoads: side,
      torrents: this.torrents,
      stones: q.trees,
      bumps: q.bumps,
      radius: q.radius,
      shadows: q.shadows,
      treeDensity: q.trees,
      quality: this.quality,
      grass: q.grass,
      blades: !!this.pipe,
      antialias: q.antialias && !!this.pipe,
      photoRes: q.photoRes,
      anisotropy: this.renderer.capabilities.getMaxAnisotropy(),
      roadMap: sharedRoadTexture(),
      roadVerge: ROAD_VERGE,
      roadTexLen: ROAD_TEX_LEN,
      depthFirst: this.renderer.capabilities.reversedDepthBuffer, // (else each point writes its own depth: nothing hidden is skipped)
    });
    yield* terrain.job;
    this.terrain = terrain;
    if (opts.animals !== false && haveAnimals()) terrain.animals = this.animals = new Animals(scene, { field: this.field, shadows: q.shadows, quality: this.quality, layer: LAYER_TALL });
    yield 0.6;
    const meadow = this.pipe ? new Meadow(scene, { quality: this.quality, shadows: q.shadows, height: (x, z) => this.field.height(x, z), slowly: true }) : null;
    if (meadow) yield* meadow.job;
    this.meadow = meadow;
    BLADES.value = this.meadow ? 1 : 0;
    if (this.meadow) this.meadow.group.traverse((o) => o.layers.set(LAYER_GRASS));
    if (this.field.geo) {
      // real relief: the air itself (see fog_fragment in sky.js)
      scene.fog = new THREE.FogExp2(HORIZON.clone(), 6.8e-5);
    }
    yield;
    this.birds = new Birds(scene, (x, z) => this.field.height(x, z));
    yield;
    this.air = scene.fog.density;
    this._relight();
    this.water = new Water(scene, this.field, water, sunDir, { mirror: q.mirror, anisotropy: this.renderer.capabilities.getMaxAnisotropy(), torrents: this.torrents, shadows: !!q.shadows, slices: this.terrain.slices, slowly: true });
    yield 0.62;
    yield* this.water.job;
    yield 0.65;
    if (opts.wait && !opts.film) {
      // (the land far away is the longest: begun now, on threads beside the page, see beside.js)
      const { slices, far, mid } = terrain, at = path.sample(0);
      slices.beside = true;
      for (const f of [far, mid]) if (f) f.update(at.x, at.z);
    }
    let junc = null;
    try {
      if (this.terrain.sideRoads) junc = this.terrain.sideRoads.junctionsAlong(this.route);
    } catch (e) {
      console.warn('junctions', e);
    }
    this.road = yield* roadJob(scene, this.route, this.field.geo, junc);
    yield 0.85;
    this.props = yield* propsJob(scene, path, (x, z) => this.field.height(x, z));
    yield 0.9;
    for (const part of [this.terrain, this.road, this.props]) still(part.group);
    const rider = new RiderModel(opts.colors || {}, { quality: this.quality, shadows: q.shadows || !!(this.pipe && this.pipe.temporal), slowly: true });
    yield* rider.job;
    scene.add((this.rider = rider));
    yield 0.95;
    try {
      // (its programs with the others, see finish and warmup.js)
      this.env = askEnvironment(this.renderer, sunDir, !!opts.slowly);
      this._envAll = DAY.air;
      this._envDay = DAY.id;
      if (opts.slowly) this.rider.setEnvironment(this.env.texture);
      else this.reflections();
    } catch (e) {
      console.warn('environment map unavailable', e);
    }

    yield;
    this.two = this.pipe && this.pipe.temporal ? new TwoSpeeds(this) : null;
    if (this.two) this.two.enter();

    this.landShade = LAND.on || this.sunFar ? new LandShade(this, this.sunFar) : null;
    this.openSky = new OpenSky(this.terrain);
    this._begin(path, opts);

    // (wait: the landscape is left to prepare(), behind a progress bar)
    const p = path.sample(0);
    if (!opts.wait) this.terrain.ensure(p.x, p.z, Math.min(700, q.radius));
    // A graphics card that lost everything (its driver restarted) gets a whole
    // new 3D from the screen: what the page gave back cannot be sent again.
    // (It does not always come back: a card that fell three times is given up by
    // the browser, until the application is opened again.)
    const back = () => {
      if (this.lost) return;
      this.lost = true;
      if (!this._gone && this.onLost) this.onLost();
    };
    this.canvas.addEventListener('webglcontextrestored', back);
    this.canvas.addEventListener('webglcontextlost', () => setTimeout(back, 6000));
    this._into(container);
  }

  // All that belongs to one ride and not to the landscape: as it is before the first
  // picture. (Also when the landscape serves for another ride: see again.js, where
  // the parts that have such things too are listed.)
  _begin(path, opts) {
    this.path = path;
    this.cameraMode = opts.cameraMode || 'chase';
    this.autoTimer = 0;
    this.autoIndex = 0;
    this.time = 0;
    this.s = 0;
    this.speed = 0;
    this.cadence = 0;
    this.power = 0;
    this.heart = 0;
    this._yawRate = 0;
    this._lean = 0;
    this._prevHeading = null;
    this._p = {};
    this._heading = null;
    this.lane = new RightSide(path);
    this._right = 0;
    this.aside = 0; // (among other people: metres to the right of my own place, see sim/pack.js)
    this._camHeading = null;
    this._camPos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._camTo = new THREE.Vector3(); // where they were going at the last picture
    this._lookTo = new THREE.Vector3();
    this._snap = true;
    this._dt = this._drawn = 0;
    this._lamp = 0;
    this.shine = 0; // (how much more it does when it is wet, see downpour.js)
    this.exportSize = null;
    this.ghosts = null; // see setGhosts
    this.orbit = { yaw: 0, pitch: 0.2, far: 6.4 }; // the eye of the mode « free », see goRound()
    this.glance = { yaw: 0, pitch: 0 }; // the head of the rider turned aside (mode « fpv »)
    this._took = 16; // time of a picture, lately (ms)
    this.light = 0; // see lighten()
    this.fine = false; // see finest
    this.look = opts.colors || {};
    this.born = performance.now();
  }

  // The place of the page where it is seen.
  _into(container) {
    this.container = container;
    if (this.canvas.parentNode !== container) container.appendChild(this.canvas);
    // (it also speaks when it begins, and nothing has changed)
    const now = () => [container.clientWidth, container.clientHeight, window.devicePixelRatio].join();
    let size = now();
    this._ro = new ResizeObserver(() => size !== (size = now()) && this.resize());
    this._ro.observe(container);
    this._noLimit = onLimit(() => this.resize());
    this.resize();
  }

  // What shines mirrors the sky: drawn once its programs are ready.
  reflections() {
    const o = this.env;
    this.env = null;
    if (!o) return;
    this.envRT = o.draw();
    this.rider.setEnvironment(this.envRT.texture);
  }

  // Before the start: all that would freeze a picture on the road (see
  // warmup.js). report(0 to 1, what is going on); stopped(): the rider went
  // back; version: to measure what each part of the picture costs (bench.js).
  get ready() { return (this._worn ||= SEASON.id !== 'summer' ? dressWorld(this) : Promise.resolve()); }
  async prepare(report, stopped, version) {
    if (SEASON.id !== 'summer' && !this.again) await dressWorld(this);
    this._preparing = (this.again ? settle : warmUp)(this, report, stopped, version);
    this.loaded = await this._preparing;
    this.complete ||= !stopped(); // (it may be kept for the next ride)
    if (this.pace && this.pace.guess && this.loaded && this.pace.guess(this.loaded.mesure)) this._fit(); // (where to begin)
    this._drawn = 0;
    this._took = 16;
    this._snap = true;
    return this.loaded;
  }

  resize() {
    if (this.exportSize) return;
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    // every pixel of the screen, unless that is more than the quality allows
    const all = Math.max(1, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(Math.min(all, Math.max(1, Math.sqrt(this.q.pixels / (w * h))), limit.pixels ? Math.sqrt(limit.pixels / (w * h)) : 9));
    this.renderer.setSize(w, h, true);
    if (this.pipe) this.pipe.setSize(this.canvas.width, this.canvas.height, this.pace && !this.fine ? this.pace.scale : 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    this.glance.yaw = this.glance.pitch = 0;
    this._snap = true;
  }

  // The eye goes round the rider by hand (mode « free »: yaw from behind him,
  // pitch, in radians, far in metres), first from where it is now. In the view of
  // the rider the head turns instead.
  goRound(yaw, pitch, zoom = 1) {
    const between = (v, a, b) => Math.max(a, Math.min(b, v));
    if (this.cameraMode === 'fpv' && zoom === 1) {
      const g = this.glance;
      g.yaw = wrapAngle(g.yaw + yaw);
      g.pitch = between(g.pitch - pitch, -1.2, 1.2);
      return;
    }
    const o = this.orbit;
    if (this.cameraMode !== 'free') {
      if (this.cameraMode === 'fpv' || this._camHeading === null) Object.assign(o, { yaw: 0, pitch: 0.2, far: 3 });
      else {
        const p = this.rider.position, c = this._camPos, x = c.x - p.x, y = c.y - p.y - EYE, z = c.z - p.z;
        o.far = Math.hypot(x, y, z);
        o.yaw = wrapAngle(Math.atan2(z, x) - this._camHeading - Math.PI);
        o.pitch = Math.asin(between(y / o.far, -1, 1));
      }
      this.cameraMode = 'free';
      this.rider.visible = true;
    }
    o.yaw = wrapAngle(o.yaw + yaw);
    o.pitch = between(o.pitch + pitch, -0.35, 1.5);
    o.far = between(o.far * zoom, 1.6, 90);
  }

  // Call after a jump of the rider (loop restart, scrubbing in replay).
  snap() {
    this._snap = true;
  }

  // sec: which second of the ride this is, for the traffic lights: the same ones in the
  // ride, its replay and its film (null: they follow the clock of the world)
  setState(s, speed, cadence, power, heart, sec = null) {
    this.s = s;
    this.speed = speed || 0;
    this.cadence = cadence || 0;
    this.power = power || 0;
    this.heart = heart || 0;
    this.rideSec = sec;
  }

  terrainHeight(x, z) {
    return this.field.height(x, z);
  }

  // ride: seconds of the ride since the last picture, more than dt when a replay
  // goes faster (the camera stays as close to the rider, who leans as he did).
  update(dt, { sync = false, ride = dt } = {}) {
    // the camera makes up for all of a slow picture, the animations do not
    const span = Math.min(ride, 3);
    this._turn = Math.min(dt, 3);
    dt = Math.min(dt, 0.25);
    this.time += dt;
    // (null: a jump. One that no picture has shown yet is still one.)
    this._dt = this._snap || this._dt === null ? null : (this._dt || 0) + dt;
    const p = this.path.sample(this.s, this._p);
    const targetHeading = Math.atan2(p.tz, p.tx);
    if (this._heading === null || this._snap) this._heading = targetHeading;
    else this._heading += wrapAngle(targetHeading - this._heading) * damp(9, span);
    const fx = Math.cos(this._heading), fz = Math.sin(this._heading);
    const pitch = Math.atan(p.grade / 100);
    // the rider keeps to the right (see rightside.js)
    const right = (this._right = this.aside ? this.lane.beside(p, this.aside) : this.lane.at(p));
    p.x -= fz * right;
    p.z += fx * right;

    const ry = p.y + ROAD_SURFACE;
    const r = this.rider;
    r.position.set(p.x, ry, p.z);
    r.rotation.set(0, 0, 0);
    r.rotation.order = 'YXZ';
    r.rotation.y = Math.atan2(fx, fz);
    r.rotation.x = -pitch;
    // lean into bends: tan(lean) = v * yaw rate / g
    if (this._snap || this._prevHeading === null || dt <= 0) this._yawRate = 0;
    else this._yawRate += (wrapAngle(this._heading - this._prevHeading) / span - this._yawRate) * damp(5, dt);
    this._prevHeading = this._heading;
    const lean = Math.max(-0.5, Math.min(0.5, Math.atan((this.speed * this._yawRate) / 9.81)));
    this._lean = this._snap ? lean : this._lean + (lean - this._lean) * damp(4, dt);
    r.rotation.z = this._lean;
    r.update(dt, this.speed, this.cadence, { grade: p.grade, power: this.power, heart: this.heart, distance: this.s });

    const jumped = this._snap;
    this._updateCamera(span, p, ry, fx, fz);
    // sun + shadow camera follow the rider, and look where the eye looks
    {
      const dx = this._look.x - this._camPos.x, dz = this._look.z - this._camPos.z, a = this.q.shadows ? (this.sun.shadow.camera.right * (this.q.shadowSize >= 4096 ? 0.55 : 0.45)) / (Math.hypot(dx, dz) || 1) : 0, x = p.x + dx * a, z = p.z + dz * a;
      const c = this.sun.target.position.set(x, ry, z);
      if (this.q.shadows) toGrid(c, (2 * this.sun.shadow.camera.right) / this.q.shadowSize);
      this.sun.position.copy(c).addScaledVector(this.sunDir, 200);
    }
    this._snap = false;

    if (sync) this.terrain.ensure(p.x, p.z);
    else {
      // the landscape is made a little in each picture: a quarter of the time of
      // a picture at most while riding (a third when it is late), more before the start
      this._took += (Math.min(60, span * 1000) - this._took) * 0.05;
      this.terrain.update(p.x, p.z, this.speed > 0.5 ? Math.max(1.5, Math.min(8, this._took * 0.25)) : 12, this._took * 0.35);
    }
    this.sky.update(this.camera, this.time);
    // clouds passing over the rider dim the sun (their shadows move on the ground)
    const sunK = updateWeather(this.time, p.x, p.z);
    this.sun.intensity = DAY.E * sunK;
    if (this.sunFar) {
      const far = this.sunFar;
      far.intensity = this.sun.intensity;
    }
    this.water.update(this.time, sunK, p.x, p.z, sync);
    this.birds.update(dt, this.time, p.x, p.z, fx, fz);
    if (this.animals) this.animals.update(dt, this.time, p);
    this.props.update(p.x, p.z, this.rideSec ?? this.time);
    // the lamp of the bike, when it is dark
    if (DAY.lamps > 0 || this._lamp) {
      const k = (this._lamp = DAY.lamps * (this.lamp === false ? 0 : 1)), at = this._lampAt || (this._lampAt = [new THREE.Vector3(), new THREE.Vector3()]);
      at[0].set(p.x + fx * 0.62, ry + 0.98, p.z + fz * 0.62);
      at[1].set(fx, Math.sin(pitch) - 0.075, fz).normalize();
      shine(at[0], at[1], k * 1.5);
      this.rider.setLamps(k);
      if (this.pipe.temporal) this.pipe.temporal.lamp = k;
    }
    if (this.pipe && this.pipe.weather) this.pipe.weather.update(dt, span, jumped);
  }

  // Another hour, another weather, at once (see day.js). false: they are the same.
  setDay(day, soft = false) {
    setDay(day);
    if (seasonOf(day.season) !== this.season) this.seasonJob = wearSeason(this, seasonOf(day.season));
    if (this.pipe && this.pipe.weather) this.pipe.weather.want(day, !soft);
    if (this._dayOf === DAY.version) return false;
    this._dayOf = DAY.version; // (another world may have changed it)
    this._relight();
    const { terrain } = this;
    if (terrain && terrain.crowd) terrain.crowd.relight();
    if (this.landShade) this.landShade.turned();
    if (this.water.mirror) this.water.mirror.level = null;
    if (this.two) this.two.near.set = false;
    if (!soft) this._dt = null; // (nothing of the last pictures is right any more)
    return true;
  }
  _relight() {
    const { sun, sunFar, scene, pipe, renderer } = this;
    sun.color.copy(DAY.color);
    sun.intensity = DAY.E;
    if (sunFar) {
      sunFar.color.copy(DAY.color);
      sunFar.position.copy(SUN_DIR).multiplyScalar(600).add(sunFar.target.position);
    }
    if (scene.fog.isFogExp2) scene.fog.density = this.air * DAY.haze;
    scene.fog.color.copy(DAY.low);
    if (scene.background) scene.background.copy(DAY.low);
    if (pipe) {
      const u = pipe.mats.show.uniforms.uExposure;
      this._seen = this._seen || u.value;
      u.value = this._seen * DAY.see;
      if (pipe.mats.shade) pipe.mats.shade.uniforms.uMist.value = DAY.haze > 5 && scene.fog.isFogExp2 ? scene.fog.density * 0.4 : 0;
    } else renderer.toneMappingExposure = 0.8 * Math.min(4, Math.sqrt(1 / Math.max(DAY.all, 0.03)));
    if (this.rider && (this.envRT || this.env)) this._reflect();
  }
  // (shine: how much more it does when it is wet, see downpour.js)
  _reflect() {
    this.rider.setEnvironment((this.envRT || this.env).texture, 0.9 * Math.min(3, DAY.air / this._envAll) * (1 + 0.5 * DAY.lamps) * (this.shine || 1));
  }

  _updateCamera(dt, p, ry, fx, fz) {
    let mode = this.cameraMode;
    if (mode === 'auto') {
      this.autoTimer += this._turn;
      const seq = ['chase', 'side', 'drone', 'front', 'close', 'fpv'];
      if (this.autoTimer > 12) {
        this.autoTimer = 0;
        this.autoIndex = (this.autoIndex + 1) % seq.length;
        this._snap = true;
        this._dt = null; // (nor is anything of the last picture right in this one)
      }
      mode = seq[this.autoIndex];
    }
    if (this._camHeading === null || this._snap) this._camHeading = this._heading;
    else this._camHeading += wrapAngle(this._heading - this._camHeading) * damp(2.8, this._turn);
    const cx = Math.cos(this._camHeading), cz = Math.sin(this._camHeading);
    const rx = -cz, rz = cx; // right vector
    const target = new THREE.Vector3();
    const look = new THREE.Vector3(p.x, ry + 1.1, p.z);
    let k = 6;
    switch (mode) {
      case 'close':
        target.set(p.x - cx * 3.2, ry + 1.55, p.z - cz * 3.2);
        look.set(p.x + fx * 2, ry + 1.0, p.z + fz * 2);
        break;
      case 'side': {
        // (beside the road, not further in the trees)
        const far = 5.5 - 0.6 * this._right, { route } = this, over = route.bridge && route.bridge[Math.min(route.n - 1, Math.round(p.d / route.ds))];
        target.set(p.x + rx * far + cx * 0.8, ry + (over ? 2.7 : 1.4), // (above the railing of a bridge)
          p.z + rz * far + cz * 0.8);
        k = 8;
        break;
      }
      case 'front':
        target.set(p.x + cx * 6, ry + 1.5, p.z + cz * 6);
        k = 8;
        break;
      case 'drone':
        target.set(p.x - cx * 22 + rx * 6, ry + 16, p.z - cz * 22 + rz * 6);
        look.set(p.x + fx * 8, ry, p.z + fz * 8);
        k = 3;
        break;
      case 'fpv': {
        const ahead = this.path.sample(this.s + 25, {}), right = this.aside ? this.lane.beside(ahead, this.aside) : this.lane.at(ahead);
        ahead.x -= ahead.tz * right;
        ahead.z += ahead.tx * right;
        target.set(p.x + fx * 0.2, ry + 1.62, p.z + fz * 0.2);
        look.set(ahead.x, ahead.y + 1.2, ahead.z);
        const { yaw, pitch } = this.glance;
        if (yaw || pitch) {
          const x = look.x - target.x, y = look.y - target.y, z = look.z - target.z, h = Math.hypot(x, z), a = Math.atan2(z, x) + yaw, e = Math.max(-1.4, Math.min(1.4, Math.atan2(y, h) + pitch));
          look.set(target.x + 25 * Math.cos(e) * Math.cos(a), target.y + 25 * Math.sin(e), target.z + 25 * Math.cos(e) * Math.sin(a));
        }
        k = 30;
        break;
      }
      case 'free': {
        const { yaw, pitch, far } = this.orbit, a = this._camHeading + Math.PI + yaw, h = far * Math.cos(pitch);
        look.set(p.x, ry + EYE, p.z);
        target.set(p.x + h * Math.cos(a), look.y + far * Math.sin(pitch), p.z + h * Math.sin(a));
        k = 30;
        break;
      }
      default: // chase
        target.set(p.x - cx * 6.2, ry + 2.3, p.z - cz * 6.2);
        look.set(p.x + fx * 3, ry + 1.0, p.z + fz * 3);
    }
    if (this.field.cuts) this.field.cuts.free(target); // (nor in the rock beside the road)
    // never below the ground
    const gh = this.field.height(target.x, target.z) + 0.8;
    if (target.y < gh) target.y = gh;
    if (this._snap) {
      this._camPos.copy(target);
      this._look.copy(look);
    } else {
      follow(this._camPos, this._camTo, target, k, dt);
      follow(this._look, this._lookTo, look, k * 1.5, dt);
    }
    this._camTo.copy(target);
    this._lookTo.copy(look);
    this.camera.position.copy(this._camPos);
    this.rider.visible = mode !== 'fpv';
    this.camera.lookAt(this._look);
  }

  // a picture as large as the graphics card can draw smoothly (ride, replay)
  set auto(on) {
    this.pace = on ? (this.two ? rhythmOf : paceOf)(this.quality, this.canvas.width, this.canvas.height) : null;
    this._fit();
  }

  _fit() {
    if (!this.pipe || this.exportSize) return;
    const p = this.fine ? null : this.pace;
    if (this.two) this.two.turns = (p && p.turns) || 1;
    this.pipe.setSize(this.canvas.width, this.canvas.height, p ? p.scale : 1);
    this.lighten(p ? p.light : 0);
  }

  // Nothing moves (a replay on pause): nothing has to be quick, the whole of the
  // landscape is drawn, in every pixel.
  set finest(on) {
    if (on === this.fine) return;
    this.fine = on;
    this._drawn = 0;
    this._fit();
  }

  // What is really on the screen: the quality, and what is taken from it to keep
  // the pace (see ui/quality.js).
  get shown() {
    const p = this.fine ? null : this.pace;
    return { quality: this.quality, size: p ? p.scale : 1, turns: (p && p.turns) || 1, light: this.light };
  }

  // A lighter landscape for a graphics card that cannot follow: fewer blades of
  // grass and fewer trees in 3D, no shades in the corners (1), then no smooth
  // edges either (2). Nothing here makes a new shader: no freeze.
  lighten(level) {
    if (level === this.light) return;
    this.light = level;
    const k = [1, 0.6, 0.4][level];
    this.pipe.lighten(level);
    if (this.meadow) this.meadow.thin(k);
    if (this.terrain.near) this.terrain.near.thin(k);
  }

  render() {
    if (this.pace && this.pipe && !this.fine && !this.exportSize && !this.warming) {
      const now = performance.now(), change = this.pace.next(now - (this._drawn || now));
      this._drawn = now;
      if (change) this._fit();
    }
    this.packer.update();
    this.renderer.info.reset();
    if (this.two && this.two.on) this.two.render(this._dt);
    else {
      this.terrain.lod(this.camera);
      this._light(this.camera, true);
      this._shades();
      this._around(this.camera);
      if (this.pipe) this.pipe.render(this.scene, this.camera, this.sunDir, this._dt, this.ghosts && ((to) => this.ghosts.over(this.camera, true, to)));
      else this.renderer.render(this.scene, this.camera);
    }
    this._dt = 0;
  }

  // What is made around the eye just before the landscape is drawn from there
  // (all: at once, else a little at each picture).
  _around(camera, all = true) {
    if (this.meadow) {
      this.meadow.version = this.terrain.version;
      this.meadow.update(this.renderer, camera, all ? null : this.terrain.touched);
    }
    if (this.q.mirror) this.water.reflect(this.renderer, camera, this.sky, [this.rider, this.road.group, this.props.group, this.birds.group], (this.exportSize ? this.exportSize[0] : this.canvas.width) * (this.q.mirror > 1 ? 0.5 : 0.34), !!this.exportSize);
  }

  // The light that is left in each place, before the landscape is drawn from
  // there: a little of the work at each picture, or all of it.
  _light(camera, all) {
    if (this.landShade) this.landShade.step(camera, all);
    this.openSky.step(camera.position.x, camera.position.z, all);
    this.openSky.rider(this.rider.position.x, this.rider.position.z, all);
  }

  // The trees that give a shadow on the map about to be drawn.
  _shades() {
    const { terrain, sun } = this;
    if (!terrain.crowd || !this.q.shadows) return;
    const near = sun.target.position;
    if (sun.shadow.autoUpdate || sun.shadow.needsUpdate) terrain.crowd.shade(0, near.x, near.y, near.z, sun.shadow.camera.right, 10);
  }

  // The effects of the picture, at any time: see effects.js (null: none).
  setEffects(fx) {
    if (this.pipe) this.pipe.more.set(fx);
  }

  // Riders of other passages beside this one, seen through (a comparison): looks:
  // [{ jersey: '#…' }, …], none any more: null. A little at a time, report(0 to 1);
  // false: this graphics card cannot. Then, for each picture, ghosts.move() after
  // update(): see ghosts.js.
  async setGhosts(looks, report = () => {}) {
    const all = looks || [], ask = (this._ghostsAsked = (this._ghostsAsked || 0) + 1), over = () => ask !== this._ghostsAsked || !!this._gone;
    if (!all.length) {
      if (this.ghosts) this.ghosts.dispose();
      this.ghosts = null;
      return true;
    }
    if (!this.pipe) return false;
    const g = this.ghosts || new Ghosts(this);
    if (!(await g.set(all, report, over))) {
      if (g !== this.ghosts) g.dispose();
      return false;
    }
    this.ghosts = g;
    return true;
  }

  // Each picture whole, on its own (a film), or the landscape and the rider each
  // at its own pace (see twospeed.js).
  whole(on) {
    if (!this.two || this.two.on !== on) return;
    if (on) this.two.leave();
    else this.two.enter();
    this.pipe.single(on);
  }

  // ---- video export helpers ----
  beginExport(w, h) {
    this.exportSize = [w, h];
    this._savedRatio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    if (this.pipe) {
      this.whole(true);
      this.pipe.setSize(w, h, 1);
      this.lighten(0);
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  endExport() {
    this.exportSize = null;
    this.renderer.setPixelRatio(this._savedRatio || 1);
    this.whole(false);
    this.resize();
    this._fit();
  }

  get stats() {
    const i = this.renderer.info;
    return { tiles: this.terrain.loadedCount, calls: i.render.calls, tris: i.render.triangles };
  }

  // The last picture as a plain image, in the place of the 3D: it stays behind
  // the summary of the ride while the 3D goes.
  still() {
    const c = document.createElement('canvas'), k = Math.min(1, 1280 / this.canvas.width);
    c.className = this.canvas.className;
    c.width = Math.max(1, Math.round(this.canvas.width * k));
    c.height = Math.max(1, Math.round(this.canvas.height * k));
    this.render();
    c.getContext('2d').drawImage(this.canvas, 0, 0, c.width, c.height);
    this.canvas.replaceWith(c);
  }

  // The end. Nothing is drawn any more, and what this world holds is given back
  // little by little while the next screen is already there: in one go, a
  // computer short of memory stayed frozen for up to a minute.
  release() {
    if (this._gone) return this._gone;
    const work = async () => {
      if (this._preparing) await this._preparing.catch(() => {});
      if (this.lost) this.renderer.forceContextLoss(); // (nothing of it is on the card any more)
      const job = this._ending(), gl = this.renderer.getContext();
      for (let done = false; !done; ) {
        const end = performance.now() + (waited ? 24 : 4);
        while (!done && performance.now() < end) done = job.next().done;
        await new Promise((r) => setTimeout(r, waited ? 0 : 10));
      }
      // (the graphics card has done all this: closing does not have to wait for it)
      await cardDone(gl);
      this._close();
    };
    this._gone = work().catch((e) => {
      console.warn('3d', e);
      this._close();
    });
    leaving = Promise.all([leaving, this._gone]).then(() => {});
    return this._gone;
  }

  // One part after the other. (The materials of `kept` go with the parts they
  // belong to.)
  *_ending() {
    if (this._ro) this._ro.disconnect();
    if (this._noLimit) this._noLimit();
    if (this.pace && this.pace.found) keepPace(this.quality, this.canvas.width, this.canvas.height, this.pace);
    if (this.landShade) this.landShade.dispose();
    if (this.openSky) this.openSky.dispose(); // (given up while it was being built)
    if (this.kept) this.kept.traverse((o) => o.isInstancedMesh && o.dispose());
    if (this.env) this.env.dispose();
    yield;
    if (this.terrain) yield* this.terrain.ending();
    for (const part of [this.meadow, this.road, this.props, this.sky, this.birds, this.animals, this.water, this.two, this.ghosts, this.rider, this.envRT, this.pipe && this.pipe.weather, this.pipe, this.packer]) {
      if (part) part.dispose();
      yield;
    }
    forgetGround();
  }

  _close() {
    if (!this.renderer) return;
    leaveScreen(this.renderer);
    this.renderer.dispose();
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
    if (this.canvas) this.canvas.remove(); // (given up in the very first moments: not there yet, and the next 3D waits for the end of this)
    // (whoever still has this world in hand does not keep all it held)
    for (const k of Object.keys(this)) if (k !== '_gone') this[k] = null;
    if (window.__cycloWorld === this) delete window.__cycloWorld;
  }
}
