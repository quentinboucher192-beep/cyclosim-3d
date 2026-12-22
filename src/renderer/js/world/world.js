// 3D world: renderer, scene, cameras and the rider following a RidePath.
import { installShadowCascades } from './shadows.js';
import * as THREE from 'three';
import { TerrainField, TerrainTiles, ROAD_HALF, LAYER_GRASS, LAYER_TALL } from './terrain.js';
import { setPhotoLevel } from './photomats.js';
import { buildRoad, buildProps, ROAD_SURFACE, sharedRoadTexture, ROAD_VERGE, ROAD_TEX_LEN } from './road.js';
import { RiderModel } from './rider.js';
import { Sky, HORIZON } from './sky.js';
import { updateWeather } from './weather.js';
import { Birds } from './birds.js';
import { Water } from './water.js';
import { Torrents } from './torrents.js';
import { makeEnvironment } from './envmap.js';
import { findRoundabouts, snapRouteToRoundabouts } from './sideroads.js';
import { follow } from '../ride/motion.js';

// Cadence used to animate the legs. Without a cadence sensor (or when the
// trainer reports 0 while power is produced), pedal at a plausible cadence
// instead of leaving the rider frozen in the freewheel pose.
export function animCadence(cadence, power) {
  if (cadence > 5) return cadence;
  return power > 15 ? 85 : 0;
}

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
  low: { radius: 900, shadows: false, pixelRatio: 1, trees: 0.45, grass: 0.25, bumps: 0, antialias: false, photoRes: 512, mirror: 0 },
  medium: { radius: 1250, shadows: true, shadowSize: 2048, pixelRatio: 1, trees: 0.75, grass: 0.6, bumps: 5, antialias: true, photoRes: 1024, mirror: 1 },
  high: { radius: 1600, shadows: true, shadowSize: 4096, pixelRatio: 1.5, trees: 1, grass: 1, bumps: 8, antialias: true, photoRes: 1024, mirror: 2 },
};

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
const damp = (k, dt) => 1 - Math.exp(-k * dt);

export class World {
  constructor(container, path, opts = {}) {
    this.container = container;
    this.path = path;
    this.route = path.route;
    const q = (this.q = QUALITY[opts.quality] || QUALITY.medium);
    setPhotoLevel(QUALITY[opts.quality] ? opts.quality : 'medium');

    this.renderer = new THREE.WebGLRenderer({ antialias: q.antialias, logarithmicDepthBuffer: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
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

    const sunDir = new THREE.Vector3(-0.45, 0.75, -0.35).normalize();
    this.sunDir = sunDir;
    scene.add(new THREE.HemisphereLight('#dceaff', '#5f6b3c', 1.25));
    const sun = (this.sun = new THREE.DirectionalLight('#fff3df', 2.4));
    sun.castShadow = q.shadows;
    if (q.shadows) {
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      const sc = sun.shadow.camera;
      // the trees and houses along the road cast their shadow on it (40 m
      // around the rider; the photo already has the shadows further away)
      const R = q.shadowSize >= 4096 ? 40 : 28;
      sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 1; sc.far = 400;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.04;
    }
    scene.add(sun, sun.target);
    // the far cascade: the same sun, a wide shadow box, drawn again only when
    // the rider has moved on (or new houses and trees were built)
    if (q.shadows) {
      installShadowCascades();
      const far = (this.sunFar = new THREE.DirectionalLight('#fff3df', 2.4));
      far.castShadow = true;
      const S = q.shadowSize >= 4096 ? 4096 : 2048;
      far.shadow.mapSize.set(S, S);
      const R2 = q.shadowSize >= 4096 ? 300 : 220;
      const fc = far.shadow.camera;
      fc.left = -R2; fc.right = R2; fc.top = R2; fc.bottom = -R2; fc.near = 1; fc.far = 1200;
      far.shadow.bias = -0.0008;
      far.shadow.normalBias = 0.25;
      far.shadow.radius = 1.5;
      far.shadow.autoUpdate = false;
      this._farAt = null;
      this._farT = 0;
      sun.shadow.radius = 2;
      scene.add(far, far.target);
    }

    this.sky = new Sky(scene, sunDir);
    // roundabouts (IGN roads): the route goes round the ring
    if (opts.geo && opts.geo.roads && opts.geo.roads.length) {
      try {
        opts.geo.rounds = findRoundabouts(opts.geo.roads);
        this.roundabouts = snapRouteToRoundabouts(this.route, opts.geo.rounds, ROAD_HALF + ROAD_VERGE);
      } catch (e) {
        console.warn('roundabouts', e);
      }
    }
    this.field = new TerrainField(this.route, 1234, opts.geo || null);
    const water = this.field.geo && this.field.geo.water;
    this.torrents = water && water.length ? new Torrents(this.field) : null; // (their beds are dug in the ground)
    this.terrain = new TerrainTiles(scene, this.field, {
      torrents: this.torrents,
      stones: q.trees,
      bumps: q.bumps,
      radius: q.radius,
      shadows: q.shadows,
      treeDensity: q.trees,
      grass: q.grass,
      antialias: q.antialias,
      photoRes: q.photoRes,
      anisotropy: this.renderer.capabilities.getMaxAnisotropy(),
      roadMap: sharedRoadTexture(),
      roadMapUrban: opts.geo && opts.geo.nBuildings ? sharedRoadTexture(true) : null,
      roadVerge: ROAD_VERGE,
      roadTexLen: ROAD_TEX_LEN,
    });
    if (this.field.geo) {
      // real relief: the air itself (see fog_fragment in sky.js)
      scene.fog = new THREE.FogExp2(HORIZON.clone(), 6.8e-5);
    }
    this.birds = new Birds(scene, (x, z) => this.field.height(x, z));
    this.water = new Water(scene, this.field, water, sunDir, { mirror: q.mirror, anisotropy: this.renderer.capabilities.getMaxAnisotropy(), torrents: this.torrents, shadows: !!q.shadows });
    let junc = null;
    try {
      if (this.terrain.sideRoads) junc = this.terrain.sideRoads.junctionsAlong(this.route);
    } catch (e) {
      console.warn('junctions', e);
    }
    this.road = buildRoad(scene, this.route, this.field.geo, junc);
    this.props = buildProps(scene, path, (x, z) => this.field.height(x, z));
    this.rider = new RiderModel(opts.colors || {});
    scene.add(this.rider);
    try {
      this.envRT = makeEnvironment(this.renderer, sunDir);
      this.rider.setEnvironment(this.envRT.texture);
    } catch (e) {
      console.warn('environment map unavailable', e);
    }

    this.cameraMode = opts.cameraMode || 'chase';
    this.autoTimer = 0;
    this.autoIndex = 0;
    this.time = 0;
    this.s = 0;
    this.speed = 0;
    this.cadence = 0;
    this.power = 0;
    this._yawRate = 0;
    this._lean = 0;
    this._prevHeading = null;
    this._p = {};
    this._heading = null;
    this._camHeading = null;
    this._camPos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._camTo = new THREE.Vector3(); // where they were going at the last picture
    this._lookTo = new THREE.Vector3();
    this._snap = true;
    this.exportSize = null;

    const p = path.sample(0);
    this.terrain.ensure(p.x, p.z, Math.min(700, q.radius));
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
  }

  resize() {
    if (this.exportSize) return;
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, true);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    this._snap = true;
  }

  // Call after a jump of the rider (loop restart, scrubbing in replay).
  snap() {
    this._snap = true;
  }

  setState(s, speed, cadence, power) {
    this.s = s;
    this.speed = speed || 0;
    this.cadence = cadence || 0;
    this.power = power || 0;
  }

  terrainHeight(x, z) {
    return this.field.height(x, z);
  }

  update(dt, { sync = false } = {}) {
    // the camera makes up for all of a slow picture, the animations do not
    const span = Math.min(dt, 3);
    dt = Math.min(dt, 0.25);
    this.time += dt;
    const p = this.path.sample(this.s, this._p);
    const targetHeading = Math.atan2(p.tz, p.tx);
    if (this._heading === null || this._snap) this._heading = targetHeading;
    else this._heading += wrapAngle(targetHeading - this._heading) * damp(9, span);
    const fx = Math.cos(this._heading), fz = Math.sin(this._heading);
    const pitch = Math.atan(p.grade / 100);

    // rider in the middle of the road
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
    r.update(dt, this.speed, this.cadence, { grade: p.grade, power: this.power });

    // sun + shadow camera follow the rider
    this.sun.position.set(p.x + this.sunDir.x * 200, ry + this.sunDir.y * 200, p.z + this.sunDir.z * 200);
    this.sun.target.position.set(p.x, ry, p.z);

    this._updateCamera(span, p, ry, fx, fz);
    this._snap = false;

    if (sync) this.terrain.ensure(p.x, p.z);
    else this.terrain.update(p.x, p.z, 6);
    this.sky.update(this.camera, this.time);
    // clouds passing over the rider dim the sun (their shadows move on the ground)
    const sunK = updateWeather(this.time, p.x, p.z);
    this.sun.intensity = 2.4 * sunK;
    if (this.sunFar) {
      const far = this.sunFar;
      far.intensity = this.sun.intensity;
      this._farT += dt;
      if (!this._farAt || Math.hypot(p.x - this._farAt.x, p.z - this._farAt.z) > 40 || this._farT > 4) {
        this._farAt = { x: p.x, z: p.z };
        this._farT = 0;
        far.position.set(p.x + this.sunDir.x * 600, ry + this.sunDir.y * 600, p.z + this.sunDir.z * 600);
        far.target.position.set(p.x, ry, p.z);
        far.target.updateMatrixWorld();
        far.updateMatrixWorld();
        far.shadow.needsUpdate = true;
      }
    }
    this.water.update(this.time, sunK, p.x, p.z, sync);
    this.birds.update(dt, this.time, p.x, p.z, fx, fz);
  }

  _updateCamera(dt, p, ry, fx, fz) {
    let mode = this.cameraMode;
    if (mode === 'auto') {
      this.autoTimer += dt;
      const seq = ['chase', 'side', 'drone', 'front', 'close', 'fpv'];
      if (this.autoTimer > 12) {
        this.autoTimer = 0;
        this.autoIndex = (this.autoIndex + 1) % seq.length;
        this._snap = true;
      }
      mode = seq[this.autoIndex];
    }
    if (this._camHeading === null || this._snap) this._camHeading = this._heading;
    else this._camHeading += wrapAngle(this._heading - this._camHeading) * damp(2.8, dt);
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
      case 'side':
        target.set(p.x + rx * 5.5 + cx * 0.8, ry + 1.4, p.z + rz * 5.5 + cz * 0.8);
        k = 8;
        break;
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
        const ahead = this.path.sample(this.s + 25, {});
        target.set(p.x + fx * 0.2, ry + 1.62, p.z + fz * 0.2);
        look.set(ahead.x, ahead.y + 1.2, ahead.z);
        k = 30;
        break;
      }
      default: // chase
        target.set(p.x - cx * 6.2, ry + 2.3, p.z - cz * 6.2);
        look.set(p.x + fx * 3, ry + 1.0, p.z + fz * 3);
    }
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

  render() {
    this.terrain.lod(this.camera.position);
    if (this.q.mirror) this.water.reflect(this.renderer, this.camera, this.sky, [this.rider, this.road.group, this.props.group, this.birds.group], this.canvas.width * (this.q.mirror > 1 ? 0.5 : 0.34));
    this.renderer.render(this.scene, this.camera);
  }

  // ---- video export helpers ----
  beginExport(w, h) {
    this.exportSize = [w, h];
    this._savedRatio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  endExport() {
    this.exportSize = null;
    this.renderer.setPixelRatio(this._savedRatio || 1);
    this.resize();
  }

  get stats() {
    const i = this.renderer.info;
    return { tiles: this.terrain.loadedCount, calls: i.render.calls, tris: i.render.triangles };
  }

  dispose() {
    this._ro.disconnect();
    this.terrain.dispose();
    this.road.dispose();
    this.props.dispose();
    this.sky.dispose();
    this.birds.dispose();
    this.water.dispose();
    this.scene.remove(this.rider);
    this.rider.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
