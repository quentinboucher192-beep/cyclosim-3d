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
import { DAY } from './day.js';
import { reversed } from './temporal.js';
import { LAYER_SHADE } from './fuse.js';
import { RIDER_SKY } from './landlight.js';
import { LAYER_GRASS, LAYER_TALL } from './terrain.js';
import { NearShade } from './nearshade.js';
import { compileCopy } from './groundbands.js';

const ALL = [0, LAYER_GRASS, LAYER_TALL];
const GOES = { 1: [ALL], 2: [[LAYER_TALL, LAYER_GRASS], [0]], 3: [[LAYER_TALL], [LAYER_GRASS], [0]] };
const SHADE = 512, HALF = 1.5; // the shadow map of the rider: its size, and half the metres it covers
const FELT = new THREE.Vector3(2 * HALF, 2 * HALF, 7); // (all of it in metres: see VIEW in pipeline.js)
const BOX = [new THREE.Vector3(-0.5, 0, -1.02), new THREE.Vector3(0.5, 1.98, 1.22)]; // around the rider and the bike
// places at the edge of the screen (-1 to 1), and how close things can be there (m)
const EDGES = [];
for (const k of [-1, -1 / 3, 1 / 3, 1]) EDGES.push([k, -1], [k, 1], [-1, k], [1, k]);
const CLOSE = 6, WIDEST = 0.16;
const CLOSER = 1.5; // the most what the screen shows may have come closer, or gone further, since the landscape was drawn
// A rider who goes fast (more than FAST metres from one picture to the next: a
// replay at x4): what is close goes by too quickly to be looked at. It may come
// closer than that, and the landscape is drawn wider. In a bend, where nobody
// knows where the eye will be, all of it at once, but only at every second
// picture: at each one it would be slower still, and the eye further each time.
// (off for now, FAST was 0.8: the posts and the front of the road were smeared)
const FAST = Infinity, FASTER = 6, WIDER = 0.5, SECOND = 2, BEND = 8; // (BEND: pictures)
const STILL = 3, LEAVES = 0.2; // the shadows around the rider are drawn again after so many metres, or seconds
const LATE = 2; // goes that the map of the ground waits for the shadows
const QUICK = 0.8; // (so many metres at each picture, a replay at x4: nobody sees their leaves move)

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
    this.on = false;
    this.land = world.camera.clone(); // the eye of the landscape
    this.eye = world.camera.clone(); // the one of the rider: its part of the screen
    this.begin();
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
    // (nothing moves there but the rider, whose places are worked out once: _shadow)
    stage.updateMatrixWorld();
    stage.matrixWorldAutoUpdate = false;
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
    this.shades = world.q.shadows ? new NearShade(world) : null;
    this.fit = [1, 1]; // the screen in the landscape being drawn
    this._at = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this._to = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.large = 0;
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix4();
  }

  // For each ride: nothing has been drawn yet.
  begin() {
    this.turns = 2; // pictures of the screen for one of the landscape
    this.go = 0;
    this.goes = GOES[2];
    this.fresh = true;
    this.still = false; // (true: the landscape is not drawn again: a measure)
    this.since = 0; // since the last landscape (s)
    this.fast = false; // the rider goes fast: see FASTER
    this.rest = 0; // pictures before another landscape can be drawn at once
    this.bend = 0; // pictures to come in a bend
    this.steps = []; // the last times between two pictures of the screen (s)
    this.last = { p: new THREE.Vector3(), q: new THREE.Quaternion(), rider: new THREE.Vector3(), set: false };
    this.far = 0; // how far the rider goes from one picture to the next (m)
    this.ahead = 0; // how far ahead the landscape is drawn (in pictures of the screen)
    this.near = { x: 0, z: 0, t: 0, set: false };
    this.late = 0; // goes since the ground from above went on (see blades.js)
  }

  enter() {
    const { rider } = this.world;
    this.on = true;
    this.fresh = true;
    this.stage.add(rider);
    rider.apart({ map: this.shade.depthTexture, matrix: this.toShade });
    if (this.shades) this.shades.enter();
    this.near.set = false;
  }

  leave() {
    const { rider, scene } = this.world;
    this.on = false;
    scene.add(rider);
    rider.apart(null);
    rider.sized(Infinity);
    if (this.shades) this.shades.leave();
  }

  // One picture of the screen. dt: since the last one (s); null: a jump
  render(dt) {
    const { pipe, camera, rider, scene, sunDir, renderer } = this.world, jump = dt === null || this.fresh || pipe.temporal.fresh, map = renderer.shadowMap, auto = map.autoUpdate;
    // (another size of picture: what lights it, and the ground around, stay)
    this.leap = dt === null || this.fresh;
    reversed(camera);
    camera.updateMatrixWorld();
    this._follow(dt);
    this.since += dt || 0;
    if (this.rest) this.rest--;
    if (this.bend) this.bend--;
    // Would something be missing in what this picture shows (the last landscape,
    // or the one that this go ends)? One that took long: the eye is further than
    // was thought. Then all of it at once, instead of this go.
    const { land } = this, ends = this.go > 0 && this.go === this.goes.length - 1;
    const short = !jump && !this.still && this.rest < SECOND && !this._fills(ends ? this._m.multiplyMatrices(land.projectionMatrix, land.matrixWorldInverse) : pipe.temporal.view);
    if (short) {
      this.go = 0;
      if (this.fast) this.bend = BEND;
    }
    if (jump || !this.still) this._landscape(jump, short, scene, pipe, sunDir, map);
    // ---- the rider, now
    map.autoUpdate = false;
    let shown = null;
    if (rider.visible) {
      this._shadow(rider);
      shown = this._rider(rider);
    }
    // ---- those of other passages, laid over it (see ghosts.js)
    const { ghosts } = this.world;
    if (ghosts) ghosts.draw(camera, ...pipe.out);
    map.autoUpdate = auto;
    pipe.view(camera, shown);
    if (ghosts) ghosts.lay(camera, pipe.screen || null, shown);
    if (pipe.weather) pipe.weather.fall(camera, pipe.screen || null, pipe.seen, this.world.pipe.mats.view.uniforms.uFit.value.toArray(), shown);
  }

  // the next go of the landscape (the whole of it after a jump, or when it is
  // needed at once)
  _landscape(jump, whole, scene, pipe, sunDir, map) {
    if (jump) this.go = 0;
    if (!this.go && !this._start(jump, whole)) return;
    this.land.layers.mask = this.goes[this.go].reduce((m, l) => m | (1 << l), 0);
    map.autoUpdate = !this.go; // (the shadows: with the first go)
    // (the ground from above, a piece at a time too: at the other pictures, or
    // when it has waited)
    const { shades } = this, { meadow } = this.world;
    if (meadow && (!shades || shades.k < 0 || ++this.late > LATE) && meadow.step(this.world.renderer)) this.late = 0;
    if (shades) shades.next(!this.go);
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
    renderer.compile({ traverse: (f) => this.stage.traverse((o) => !rider.casters.includes(o) && f(o)), traverseVisible() {} }, this.eye, this.stage);
    renderer.setRenderTarget(this.shade);
    renderer.compile({ traverse: (f) => rider.casters.forEach(f), traverseVisible() {} }, this.sunEye);
    renderer.setRenderTarget(old);
    if (this.world.meadow) compileCopy(renderer, this.world.meadow.maps[0]);
    yield* pipe.compile();
  }

  // how the eye moves
  _follow(dt) {
    const c = this.world.camera, l = this.last;
    if (dt === null || !l.set || !(dt > 0)) this.k = 0;
    else {
      // (the usual one: a freeze is not one, a slow computer has long ones)
      const a = this.steps;
      a.push(Math.min(dt, 0.5));
      if (a.length > 5) a.shift();
      this.k = Math.min(2, [...a].sort((x, y) => x - y)[a.length >> 1] / dt);
    }
    this.was = this.was || { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.was.p.copy(l.p);
    this.was.q.copy(l.q);
    l.p.copy(c.position);
    l.q.copy(c.quaternion);
    const r = this.world.rider.position;
    this.far = r.distanceTo(l.rider) * this.k;
    l.rider.copy(r);
    l.set = true;
  }

  // (false: not at this picture)
  _start(jump, whole) {
    const W = this.world, land = this.land, { camera, terrain, pipe } = W;
    let turns = jump || whole ? 1 : this.turns;
    // (a replay at x4: in two goes rather than all at once, if that is enough:
    // the slower the pictures, the further the eye goes from one to the next)
    if (turns > 2 && Math.min(...[2, 3, 4].map((a) => this._wide(a, 2))) > WIDEST) turns = 2;
    this.goes = GOES[turns];
    // where the eye will be while this picture is shown: it goes on as it does.
    // Drawn for the beginning of that time, or later when more comes in at the
    // edges than goes out (an eye that goes backwards).
    const n = this.goes.length - 1;
    let ahead = n, wide = n ? this._wide(n, n) : 0;
    for (const a of n && wide > 0.004 ? [1.5 * n, 2 * n] : []) {
      const w = this._wide(a, n);
      if (w < wide - 0.002) {
        ahead = a;
        wide = w;
      }
    }
    let look = ahead, widest = WIDEST;
    // (two or three pictures a second: that is not going fast, all is drawn anew)
    if (!whole) this.fast = wide > WIDEST && this.far > FAST && W._turn < 0.35;
    if (this.fast) {
      // seen from where the eye will be at first (all that comes closer is in
      // it), turned as it will be in the middle of that time
      ahead = n;
      look = 1.5 * n;
      widest = WIDER;
      wide = this.bend || !n ? 1 : 1.4 * this._wide(n, n, look) + 0.03; // (it turns more, or less, than was thought)
      if (wide > WIDER) {
        // (at once, for where the eye is now and at the next picture, even if
        // it turns more by then)
        if (this.rest && !whole) return false;
        this.goes = GOES[1];
        ahead = 0;
        look = 0.7;
        wide = this._wide(0, 0, look) + 0.03;
      }
    } else if (wide > WIDEST) {
      // (too much would be missing at the edges: at once, for where the eye is)
      this.goes = GOES[1];
      ahead = look = wide = 0;
    }
    this.rest = !this.fast || jump || this.goes.length > 1 ? 0 : Math.min(this.turns, SECOND);
    this._pose(ahead, land.position, land.quaternion, look);
    land.fov = camera.fov;
    land.aspect = camera.aspect;
    land._reversedDepth = camera._reversedDepth;
    // (a little wider than the screen: what comes in at its edges)
    land.projectionMatrix.copy(camera.projectionMatrix);
    const [w, h] = pipe.out, H = pipe.temporal.both[0], P = land.projectionMatrix.elements, most = 1 / (1 + Math.min(wide, widest));
    this.fit = [Math.min(w / H.width, most), Math.min(h / H.height, most)];
    P[0] *= this.fit[0];
    P[5] *= this.fit[1];
    land.projectionMatrixInverse.copy(land.projectionMatrix).invert();
    land.updateMatrixWorld();
    pipe.open();
    terrain.lod(land);
    this._shadows(this.leap);
    W._around(land, this.leap);
    return true;
  }

  // where the eye will be in f pictures of the screen (and in g, how it is turned)
  _pose(f, p, q, g = f) {
    const c = this.world.camera;
    p.copy(c.position).addScaledVector(this._v.copy(c.position).sub(this.was.p), f * this.k);
    q.slerpQuaternions(this.was.q, c.quaternion, 1 + g * this.k);
  }

  // By how much a landscape drawn for `ahead` has to be wider than the screen,
  // which shows it from n pictures ahead to 2 n: what is close to the eye, at the
  // edges of the screen, must still be in it. (n = 0: now and at the next one.)
  // look: for a rider who goes fast, when the eye is turned as the landscape is.
  _wide(ahead, n, look = -1) {
    const { camera, field } = this.world, P = camera.projectionMatrix.elements, v = this._v, L = this._at, E = this._to, closer = look < 0 ? CLOSER : FASTER;
    this._pose(ahead, L.p, L.q, look < 0 ? ahead : look);
    L.q.invert();
    let most = 0;
    for (const f of [n, 2 * n || 1]) {
      this._pose(f, E.p, E.q);
      const up = Math.max(0.4, E.p.y - field.height(E.p.x, E.p.z));
      for (const [x, y] of EDGES) {
        const far = this._edge(x, y, P, E.q, up);
        v.add(E.p).sub(L.p).applyQuaternion(L.q);
        most = Math.max(most, v.z * -CLOSER < far || -v.z > far * closer ? 1 : Math.max(Math.abs(P[0] * v.x + P[8] * v.z), Math.abs(P[5] * v.y + P[9] * v.z)) / -v.z - 1);
      }
    }
    return most;
  }

  // Is what the screen shows in the landscape seen so (view), all of it, even
  // what is close to the eye at its edges? (almost, between two in a bend)
  _fills(view) {
    const { camera, field } = this.world, P = camera.projectionMatrix.elements, e = view.elements, v = this._v, o = camera.position;
    const up = Math.max(0.4, o.y - field.height(o.x, o.z)), most = this.rest ? 1.1 : 1.03, closer = this.fast ? 1.5 * FASTER : CLOSER;
    for (const [x, y] of EDGES) {
      const far = this._edge(x, y, P, camera.quaternion, up);
      v.add(o);
      const w = e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15];
      if (w * closer < far || w > far * closer) return false;
      if (!(Math.abs(e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12]) <= w * most && Math.abs(e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13]) <= w * most)) return false;
    }
    return true;
  }

  // From the eye to the closest thing there can be at (x, y) on the screen (this._v),
  // and how far that is ahead. up: the height of the eye over the ground.
  _edge(x, y, P, q, up) {
    const v = this._v.set((x + P[8]) / P[0], (y + P[9]) / P[5], -1), l = v.length();
    v.divideScalar(l).applyQuaternion(q);
    const d = v.y < 0 ? Math.min(CLOSE, -up / v.y) : CLOSE;
    v.multiplyScalar(d);
    return d / l;
  }

  // the shadows of the landscape around the rider: now and then, a band at each
  // picture (see nearshade.js)
  _shadows(jump) {
    const W = this.world, { sun, time } = W, n = this.near, at = sun.target.position, all = jump || !n.set;
    W._light(this.land, jump);
    if (!this.shades || (this.shades.busy && !all)) return;
    if (all || Math.hypot(at.x - n.x, at.z - n.z) > STILL || (this.far < QUICK && Math.abs(time - n.t) > LEAVES)) {
      Object.assign(n, { x: at.x, z: at.z, t: time, set: true });
      this.shades.begin(all);
    }
  }

  // the rider seen from the sun
  _shadow(rider) {
    const { renderer, sunDir } = this.world, c = this.sunEye;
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
    renderer.setRenderTarget(this.shade);
    rider.matrixWorldAutoUpdate = false; // (they are)
    renderer.render(rider, c); // (its casters: all there is on that layer)
    rider.matrixWorldAutoUpdate = true;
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
    rider.sized((h * P[5]) / 2 / near);
    s.ahead = (P[14] - P[10] * near) / near;
    // the shade on the ground: what the sky alone gives
    const { sun } = W;
    shadeLeft(sun.intensity, s.dark, DAY.left);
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
      this.suns.forEach((l) => {
        l.intensity = sun.intensity;
        l.color.copy(sun.color);
        l.position.copy(W.sunDir);
        l.updateMatrixWorld();
      });
      const a = renderer.getClearAlpha(), c = renderer.getClearColor(this._c || (this._c = new THREE.Color()));
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(t);
      renderer.render(this.stage, e);
      renderer.setClearColor(c, a);
    }
    return s;
  }

  dispose() {
    if (this.shades) this.shades.dispose();
    this.picture.dispose();
    this.shade.depthTexture.dispose();
    this.shade.dispose();
  }
}
