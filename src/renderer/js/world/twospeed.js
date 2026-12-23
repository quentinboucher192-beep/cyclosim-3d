// The landscape and the rider, each at its own pace. The landscape is what
// costs: it is drawn in several goes, one at each picture of the screen, for
// where the eye will be when it is done; then it is carried, at each picture,
// to where the eye really is (every point of it: its distance is known). The
// rider, who hides nothing but the road, is drawn apart, at every picture and
// in all its pixels, with a shadow of its own.
//   const two = new TwoSpeeds(world);  two.enter();  …  two.render(dt);
//   two.leave();                       (the rider back in the landscape: a film)
import * as THREE from 'three';
import { makeSkyLight, shadeLeft } from './light.js';
import { reversed } from './temporal.js';
import { LAYER_SHADE } from './fuse.js';
import { RIDER_SKY } from './landlight.js';
import { LAYER_GRASS, LAYER_TALL } from './terrain.js';

const ALL = [0, LAYER_GRASS, LAYER_TALL];
const GOES = { 1: [ALL], 2: [[LAYER_TALL, LAYER_GRASS], [0]], 3: [[LAYER_TALL], [LAYER_GRASS], [0]] };
const SHADE = 512, HALF = 1.5; // the shadow map of the rider: its size, and half the metres it covers
const FELT = new THREE.Vector3(2 * HALF, 2 * HALF, 7); // (all of it in metres: see VIEW in pipeline.js)
const BOX = [new THREE.Vector3(-0.5, 0, -1.02), new THREE.Vector3(0.5, 1.98, 1.22)]; // around the rider and the bike
// places at the edge of the screen (-1 to 1), and how close and how far things can be there (m)
const EDGES = [];
for (const k of [-1, -1 / 3, 1 / 3, 1]) EDGES.push([k, -1], [k, 1], [-1, k], [1, k]);
const CLOSE = 6, FAR = 3000;
const CLOSER = 5; // the most what the screen shows may have come closer, or gone further, since the landscape was drawn
const ENOUGH = 0.01, WIDEST = 0.5; // how much wider than the screen the landscape can be drawn: as it is; before it is drawn at once
// What may be missing at an edge for a moment (of half the screen; the picture
// goes on there, as in a mirror). To draw all of it at once instead takes long:
// the eye is still further at the next picture, more is missing, and the
// computer never gets out of it.
const MISSING = 0.12;
const AGAIN = 3; // (pictures) all of it at once: not more often
const STILL = 3, LEAVES = 0.1; // the shadows around the rider are drawn again after so many metres, or seconds

// Moves a shadow map by whole pixels only: the edges of the shadows stay where
// they are from one drawing to the next.
export function steady(light, dir) {
  const c = light.shadow.camera, cell = (c.right - c.left) / light.shadow.mapSize.x, at = light.target.position;
  const x = new THREE.Vector3(dir.z, 0, -dir.x).normalize(), y = new THREE.Vector3().crossVectors(dir, x);
  for (const a of [x, y]) {
    const u = at.dot(a), d = Math.round(u / cell) * cell - u;
    at.addScaledVector(a, d);
    light.position.addScaledVector(a, d);
  }
}

export class TwoSpeeds {
  constructor(world) {
    this.world = world;
    this.turns = 2; // pictures of the screen for one of the landscape
    this.go = 0;
    this.goes = GOES[2];
    this.fresh = true;
    this.on = false;
    this.still = false; // (true: the landscape is not drawn again: a measure)
    this.land = world.camera.clone(); // the eye of the landscape
    this.eye = world.camera.clone(); // the one of the rider: its part of the screen
    this.since = 0; // since the last landscape (s)
    this.rest = 0; // pictures before it can be drawn at once again
    this.steps = []; // the last times between two pictures of the screen (s)
    this.last = { p: new THREE.Vector3(), q: new THREE.Quaternion(), set: false };
    this.ahead = 0; // how far ahead the landscape is drawn (in pictures of the screen)
    // what lights the rider: the same lights, with the same shadows
    const stage = (this.stage = new THREE.Scene()), { sun, sunFar } = world;
    stage.fog = world.scene.fog;
    stage.add(makeSkyLight());
    this.suns = [sun, sunFar].filter(Boolean).map((l) => {
      const t = new THREE.DirectionalLight(l.color, l.intensity);
      t.castShadow = l.castShadow;
      t.shadow = l.shadow;
      t.position.copy(world.sunDir);
      stage.add(t, t.target);
      return t;
    });
    this.picture = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.picture.scissorTest = true;
    // the rider seen from the sun
    const map = new THREE.DepthTexture(SHADE, SHADE, THREE.UnsignedIntType);
    map.compareFunction = THREE.GreaterEqualCompare;
    map.minFilter = map.magFilter = THREE.LinearFilter;
    this.shade = new THREE.WebGLRenderTarget(SHADE, SHADE, { depthTexture: map, generateMipmaps: false });
    this.sunEye = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 8);
    this.sunEye.layers.set(LAYER_SHADE);
    reversed(this.sunEye);
    this.toShade = new THREE.Matrix4();
    this.shown = { map: this.picture.texture, place: new THREE.Vector4(), ahead: 0, shade: map, matrix: this.toShade, sun: null, dark: new THREE.Color(), foot: new THREE.Vector3(), wheels: new THREE.Vector3() };
    this.near = { x: 0, z: 0, t: 0, set: false };
    this.fit = [1, 1]; // the screen in the landscape being drawn
    this._at = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this._to = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.large = 0;
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix4();
  }

  enter() {
    const { rider, sun } = this.world;
    this.on = true;
    this.fresh = true;
    this.stage.add(rider);
    rider.apart({ map: this.shade.depthTexture, matrix: this.toShade });
    sun.shadow.autoUpdate = false;
    this.near.set = false;
  }

  leave() {
    const { rider, sun, scene } = this.world;
    this.on = false;
    scene.add(rider);
    rider.apart(null);
    sun.shadow.autoUpdate = true;
  }

  // One picture of the screen. dt: since the last one (s); null: a jump
  render(dt) {
    const { pipe, camera, rider, scene, sunDir, renderer } = this.world, jump = dt === null || this.fresh || pipe.temporal.fresh, map = renderer.shadowMap, auto = map.autoUpdate;
    reversed(camera);
    camera.updateMatrixWorld();
    this._follow(dt);
    this.since += dt || 0;
    if (this.rest) this.rest--;
    if (jump || !this.still) this._landscape(jump, false, scene, pipe, sunDir, map);
    if (!jump && !this.still && !this.rest && !this._fills()) {
      // (a picture that took very long: the eye is further than was thought)
      this.go = 0;
      this._landscape(false, true, scene, pipe, sunDir, map);
    }
    // ---- the rider, now
    map.autoUpdate = false;
    let shown = null;
    if (rider.visible) {
      this._shadow(rider);
      shown = this._rider(rider);
    }
    map.autoUpdate = auto;
    pipe.view(camera, shown);
  }

  // the next go of the landscape (the whole of it after a jump, or when it is
  // needed at once)
  _landscape(jump, whole, scene, pipe, sunDir, map) {
    if (jump) this.go = 0;
    if (!this.go && !this._start(jump, whole)) return;
    this.land.layers.mask = this.goes[this.go].reduce((m, l) => m | (1 << l), 0);
    map.autoUpdate = !this.go; // (the shadows: with the first go)
    pipe.part(scene, this.land, !this.go);
    if (++this.go < this.goes.length) return;
    pipe.close(this.land, sunDir, jump ? null : this.since, this.fit);
    this.go = 0;
    this.since = 0;
    this.fresh = false;
  }

  // The programs of all this: asked for with the others, before the start.
  // (a job, see slices.js)
  *compile() {
    const { renderer, rider, pipe } = this.world, old = renderer.getRenderTarget();
    if (this.world.landShade) this.world.landShade.compile();
    renderer.setRenderTarget(this.picture);
    renderer.compile({ traverse: (f) => this.stage.traverse((o) => o !== rider.shade && f(o)), traverseVisible() {} }, this.eye, this.stage);
    renderer.setRenderTarget(this.shade);
    renderer.compile(rider.shade, this.sunEye);
    renderer.setRenderTarget(old);
    yield* pipe.compile();
  }

  // how the eye moves
  _follow(dt) {
    const c = this.world.camera, l = this.last;
    if (dt === null || !l.set || !(dt > 0)) this.k = 0;
    else {
      this.k = 1 / dt;
      this.steps.push(Math.min(dt, 0.5));
      if (this.steps.length > 9) this.steps.shift();
    }
    this.was = this.was || { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.was.p.copy(l.p);
    this.was.q.copy(l.q);
    l.p.copy(c.position);
    l.q.copy(c.quaternion);
    l.set = true;
  }

  // How long the next m pictures of the screen will take (s): each like those at
  // the same place of the last three landscapes (where much is drawn at once, it
  // takes long; a freeze, once, is not what comes next).
  _time(m) {
    const a = this.steps, g = this.turns;
    let t = 0;
    for (let i = 0; i < m; i++) {
      const l = [0, 1, 2].map((c) => a[a.length - g + (i % g) - c * g]).filter((x) => x).sort((x, y) => x - y);
      t += l.length ? l[l.length >> 1] : a[a.length - 1] || 0;
    }
    return t;
  }

  // (false: not at this picture)
  _start(jump, whole) {
    const W = this.world, land = this.land, { camera, terrain, pipe } = W;
    this.goes = GOES[jump || whole ? 1 : this.turns];
    // Drawn for the first picture that will show it, if that is enough for the
    // others too. If not, the screen shows it from a to b (s from now, a little
    // sooner or later than is thought): turned as the eye will be in the middle
    // of that time, from where it will be at first, in the middle or last (when
    // more comes in at the edges than goes out: an eye that goes backwards).
    const n = this.goes.length - 1, first = this._time(n), a = 0.7 * first;
    let b = 1.2 * this._time(2 * n), at = first, look = first, wide = n ? this._wide(first, first, first, b) : 0;
    if (wide > ENOUGH) {
      look = (a + b) / 2;
      wide = 9;
      for (const t of [a, look, b]) {
        const w = this._wide(t, look, a, b);
        if (w < wide - 0.002) {
          at = t;
          wide = w;
        }
      }
    }
    wide *= 1.2; // (it turns more, or less, than was thought)
    if (!jump && this.turns > 1 && (!n || wide > WIDEST)) {
      // (at once, for now and until the next one is done; not at every picture)
      if (this.rest && !whole) return false;
      this.rest = AGAIN;
      this.goes = GOES[1];
      b = 1.2 * this._time(2 * this.turns - 1);
      at = 0;
      for (look = b / 2; look > 0.01 && this._wide(0, look, 0, 0) > WIDEST; ) look *= 0.6;
      wide = this._wide(0, look, 0, b);
    }
    this._pose(at, land.position, land.quaternion, look);
    land.fov = camera.fov;
    land.aspect = camera.aspect;
    land._reversedDepth = camera._reversedDepth;
    // (a little wider than the screen: what comes in at its edges)
    land.projectionMatrix.copy(camera.projectionMatrix);
    const [w, h] = pipe.out, H = pipe.temporal.both[0], P = land.projectionMatrix.elements, most = 1 / (1 + Math.min(wide, WIDEST));
    this.fit = [Math.min(w / H.width, most), Math.min(h / H.height, most)];
    P[0] *= this.fit[0];
    P[5] *= this.fit[1];
    land.projectionMatrixInverse.copy(land.projectionMatrix).invert();
    land.updateMatrixWorld();
    pipe.open();
    terrain.lod(land);
    this._shadows(jump);
    W._around(land);
    return true;
  }

  // where the eye will be in t seconds, turned as in g: it goes on as it does
  _pose(t, p, q, g = t) {
    const c = this.world.camera;
    p.copy(c.position).addScaledVector(this._v.copy(c.position).sub(this.was.p), Math.min(t * this.k, 9));
    q.slerpQuaternions(this.was.q, c.quaternion, 1 + Math.min(g * this.k, 9));
  }

  // By how much a landscape drawn from where the eye is in `at` seconds, turned
  // as in `look`, has to be wider than the screen, which shows it from a to b:
  // what is close to the eye at the edges of the screen, and what is far, must
  // still be in it.
  _wide(at, look, a, b) {
    const P = this.world.camera.projectionMatrix.elements, v = this._v, L = this._at, E = this._to;
    this._pose(at, L.p, L.q, look);
    L.q.invert();
    let most = 0;
    for (const t of [a, b]) {
      this._pose(t, E.p, E.q);
      most = Math.max(most, this._edges(E.p, E.q, (far) => {
        v.sub(L.p).applyQuaternion(L.q);
        return -v.z * CLOSER < far ? 1 : Math.max(Math.abs(P[0] * v.x + P[8] * v.z), Math.abs(P[5] * v.y + P[9] * v.z)) / -v.z - 1;
      }));
    }
    return most;
  }

  // Is what the screen shows in the landscape that was drawn, almost all of it?
  _fills() {
    const c = this.world.camera, e = this.world.pipe.temporal.view.elements, v = this._v;
    return this._edges(c.position, c.quaternion, (far) => {
      const w = e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15];
      return w * CLOSER < far || w > far * CLOSER ? 1 : Math.max(Math.abs(e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12]), Math.abs(e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13])) / w - 1;
    }) < MISSING;
  }

  // The most of what `is` gives for the things there can be at the edges of the
  // screen, for an eye in p turned like q: the closest ones and those far away
  // (their place: this._v; far: how far they are ahead).
  _edges(p, q, is) {
    const { camera, field } = this.world, P = camera.projectionMatrix.elements, v = this._v, up = Math.max(0.4, p.y - field.height(p.x, p.z));
    let most = 0;
    for (const [x, y] of EDGES) for (const d of [CLOSE, FAR]) {
      v.set((x + P[8]) / P[0], (y + P[9]) / P[5], -1);
      const l = v.length();
      v.divideScalar(l).applyQuaternion(q);
      const e = v.y < 0 ? Math.min(d, -up / v.y) : d;
      v.multiplyScalar(e).add(p);
      most = Math.max(most, is(e / l));
    }
    return most;
  }

  // the shadows of the landscape around the rider: now and then
  _shadows(jump) {
    const W = this.world, { sun, time } = W, n = this.near, at = sun.target.position;
    W._light(this.land, jump);
    if (!W.q.shadows) return;
    if (jump || !n.set || Math.hypot(at.x - n.x, at.z - n.z) > STILL || Math.abs(time - n.t) > LEAVES) {
      Object.assign(n, { x: at.x, z: at.z, t: time, set: true });
      steady(sun, W.sunDir);
      sun.shadow.needsUpdate = true;
    }
    W._shades();
  }

  // the rider seen from the sun
  _shadow(rider) {
    const { renderer, sunDir } = this.world, c = this.sunEye, m = rider.shade;
    rider.updateMatrixWorld(true);
    const at = this._v.set(0, 0.97, 0.1).applyMatrix4(rider.matrixWorld);
    c.position.copy(at).addScaledVector(sunDir, 4);
    c.lookAt(at);
    c.updateMatrixWorld();
    this.toShade.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // (where the wheels touch the ground, in metres of this map)
    const s = this.shown, on = (p, z) => p.set(0, 0, z).applyMatrix4(rider.matrixWorld).applyMatrix4(this.toShade).multiply(FELT);
    on(s.foot, -0.408);
    on(s.wheels, 0.588).sub(s.foot);
    m.material.side = THREE.BackSide; // (as in every shadow map)
    renderer.setRenderTarget(this.shade);
    renderer.render(m, c);
  }

  // the rider, in its part of the screen
  _rider(rider) {
    const W = this.world, { camera, renderer, pipe } = W, [w, h] = pipe.out, s = this.shown, v = this._v, P = camera.projectionMatrix.elements;
    const m = this._m.multiplyMatrices(camera.matrixWorldInverse, rider.matrixWorld);
    let x0 = 1, y0 = 1, x1 = -1, y1 = -1, near = 1e9;
    for (let i = 0; i < 8; i++) {
      v.set(BOX[i & 1].x, BOX[(i >> 1) & 1].y, BOX[i >> 2].z).applyMatrix4(m);
      const z = -v.z;
      near = Math.min(near, z);
      if (z < 0.3) {
        x0 = y0 = -1; // (beside the eye: anywhere)
        x1 = y1 = 1;
        continue;
      }
      const x = (P[0] * v.x + P[8] * v.z) / z, y = (P[5] * v.y + P[9] * v.z) / z;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const px = (k, n) => Math.max(0, Math.min(n, k)), X = px(Math.floor((x0 * 0.5 + 0.5) * w) - 2, w), Y = px(Math.floor((y0 * 0.5 + 0.5) * h) - 2, h), DX = px(Math.ceil((x1 * 0.5 + 0.5) * w) + 2, w) - X, DY = px(Math.ceil((y1 * 0.5 + 0.5) * h) + 2, h) - Y;
    s.place.set(X, Y, DX, DY);
    near = Math.max(camera.near, near - 0.1);
    s.ahead = (P[14] - P[10] * near) / near;
    // the shade on the ground: what the sky alone gives
    const { sun } = W;
    shadeLeft(sun.intensity, s.dark);
    // (less of it in a wood or a street: see opensky.js)
    for (const [c, k] of [['r', 'x'], ['g', 'y'], ['b', 'z']]) s.dark[c] = (s.dark[c] * RIDER_SKY.value[k]) / (1 - s.dark[c] * (1 - RIDER_SKY.value[k]));
    s.sun = W.q.shadows ? sun.shadow : W.landShade && W.landShade.ready ? W.landShade.shown : null;
    if (DX > 0 && DY > 0) {
      const t = this.picture, up = (k) => Math.ceil(k / 64) * 64;
      if (t.width < DX || t.height < DY || (t.width * t.height > 4 * up(DX) * up(DY) && ++this.large > 120)) {
        t.setSize(Math.max(up(DX), t.width < DX || t.height < DY ? t.width : 0), Math.max(up(DY), t.width < DX || t.height < DY ? t.height : 0));
        this.large = 0;
      }
      t.viewport.set(0, 0, DX, DY);
      t.scissor.set(0, 0, DX, DY);
      const e = this.eye;
      e.position.copy(camera.position);
      e.quaternion.copy(camera.quaternion);
      e.fov = camera.fov;
      e.near = camera.near;
      e.far = camera.far;
      e._reversedDepth = camera._reversedDepth;
      e.setViewOffset(w, h, X, h - Y - DY, DX, DY);
      e.updateMatrixWorld();
      this.suns.forEach((l) => (l.intensity = sun.intensity));
      const a = renderer.getClearAlpha(), c = renderer.getClearColor(this._c || (this._c = new THREE.Color()));
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(t);
      renderer.render(this.stage, e);
      renderer.setClearColor(c, a);
    }
    return s;
  }

  dispose() {
    this.picture.dispose();
    this.shade.depthTexture.dispose();
    this.shade.dispose();
  }
}
