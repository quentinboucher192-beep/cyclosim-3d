// The rain and the snow of a world: what falls, and what it leaves on the landscape (the
// pictures: wetland.js; how much of it at each moment of a ride: fallen.js). Only for the
// eyes: nothing of it reaches the ride nor the trainer.
//   const it = new Downpour(world);
//   it.want(day, now)      the weather that was chosen
//   it.update(dt, ride)    at each picture, once the eye is in its place
//   it.cover(camera, jit)  the landscape just drawn, with what lies on it (or as it is)
//   it.fall(camera, …)     what falls, over the picture of the screen
// While it is dry nothing is made, drawn nor read. Its four programs are written the first
// time (with the others when the ride begins so; otherwise on the way: it begins to rain when
// they are there, no freeze).
import * as THREE from 'three';
import { DAY } from './day.js';
import { DRY, fallen, settled } from './fallen.js';
import { roadPhotoUniforms } from './photomats.js';
import { ROAD_HALF } from './terrain.js';
import { wider } from './lanes.js';
import { ROAD_SURFACE } from './road.js';
import { WIND } from './sky.js';
import { WETLAND, FALL_VERT, FALL_FRAG, MIRROR_VERT, MIRROR_FRAG } from './wetland.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// a quarter of the size, for what is seen in the asphalt
const SMALL = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uPx;
vec3 g(float x, float y) { vec3 c = textureLod(tMap, vUv + vec2(x, y) * uPx, 0.0).rgb; return c.r + c.g + c.b < 1e6 ? clamp(c, 0.0, 16.0) : vec3(0.0); }
void main() { gl_FragColor = vec4((g(-1.0, -1.0) + g(1.0, -1.0) + g(-1.0, 1.0) + g(1.0, 1.0)) * 0.25, 1.0); }`;
const MOST = { low: 2600, medium: 4600, high: 7000 }; // drops or flakes, at the most (two triangles each)
// three boxes, one within the other (m)
const RAIN = [[7, 6, 7], [18, 11, 18], [44, 22, 44]], SNOW = [[6, 4.5, 6], [17, 10, 17], [46, 24, 46]];
const SIDE = 256, STEP = 1, REACH = 12; // the road around the eye: points, metres from one to the next, metres on each side

export class Downpour {
  constructor(world) {
    this.world = world;
    this.L = { ...DRY };
    this.sky = 'few';
    this.goal = null; // (what the changes of the ride say)
    this.first = true;
    this.mats = null;
    this.time = 0;
    this.off = [0, 1, 2].map(() => new THREE.Vector3());
    this.go = [0, 1, 2].map(() => new THREE.Vector3());
    this.was = new THREE.Vector3();
    this.speed = new THREE.Vector3();
    this.snowy = false;
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix3();
  }

  // something lies there, or falls
  get on() {
    const L = this.L;
    return L.rain + L.flakes + L.wet + L.snow > 0.002;
  }

  want(day, now = false) {
    this.sky = day.sky;
    this.goal = day.fallen || null;
    if (now || this.first) this.L = { ...(this.goal || settled(this.sky)) };
    this.first = false;
  }

  // dt: s of this picture; ride: of the ride; jump: it went elsewhere
  update(dt, ride, jump) {
    const { world, L } = this, c = world.camera.position;
    // (elsewhere in a ride that is known; another camera alone changes nothing)
    if (jump && this.goal) this.L = { ...this.goal };
    else if (this.on || this.sky === 'rain' || this.sky === 'snow') {
      // (it begins when all it needs is there)
      if (!this.on && !this._ready()) return;
      const G = this.goal || settled(this.sky);
      // (a picture that stands still, a preview or a replay in pause: at once)
      if (!ride) this.L = { ...G };
      else this.L = fallen(L, this.sky, this.goal ? ride * 1.5 : ride, this.goal ? G : null);
    }
    if (!this.on) {
      if (this.told) this._tell(false);
      this.last = null;
      return;
    }
    if (!this.told) this._tell(true);
    this.time = world.time;
    // how fast the eye goes (a jump, or a replay at x4: no faster than one rides)
    if (this.last && dt > 0 && !jump) {
      const v = this._v.copy(c).sub(this.was).divideScalar(dt), l = v.length();
      if (l > 18) v.multiplyScalar(18 / l);
      this.speed.lerp(v, 1 - Math.exp(-dt * 12));
    } else this.speed.set(0, 0, 0);
    this.was.copy(c);
    this.last = true;
    // ---- which way it falls: with the wind of the landscape, in slow gusts
    const white = (this.snowy = L.flakes > 0 || (L.rain <= 0 && this.snowy)), t = this.time, gust = 0.5 + 0.5 * Math.sin(t * 0.31) * Math.sin(t * 0.13 + 1), boxes = white ? SNOW : RAIN;
    for (let k = 0; k < 3; k++) {
      const w = white ? 0.7 + 1.9 * gust : 1.4 + 2.4 * gust, side = white ? 0.35 * Math.sin(t * 0.21 + k * 2) : 0.1 * (k - 1), y = white ? -(0.95 + 0.17 * k + 0.25 * Math.sin(t * 0.47 + k)) : -(7.4 + 0.8 * k);
      const g = this.go[k].set(WIND.x * w - WIND.z * side * w, y, WIND.z * w + WIND.x * side * w), o = this.off[k], B = boxes[k];
      this.gone = this.gone || [0, 1, 2].map(() => new THREE.Vector3());
      const d = this.gone[k].addScaledVector(g, dt);
      ['x', 'y', 'z'].forEach((a, i) => {
        d[a] %= B[i];
        o[a] = (((d[a] - c[a]) / B[i]) % 1 + 1) % 1;
      });
    }
    this._rider();
  }

  // the rider is wet too: a little darker, and it shines more
  _rider() {
    const { world, L } = this, k = Math.round(L.wet * 20) / 20;
    if (this.soaked === k || !world.rider) return;
    this.soaked = k;
    if (world.two) world.two.stage.children.forEach((o) => o.isHemisphereLight && (o.intensity = 1 - 0.2 * k));
    world.shine = 1 + 0.55 * k;
    if (world.envRT || world.env) world._reflect();
  }

  // (what lies there has to be known: in the lowest quality the picture has no place for it)
  _tell(on) {
    const { pipe } = this.world;
    this.told = on;
    // (its grass too: it is laid without a word on what is behind)
    for (const { mesh } of (this.world.meadow || {}).list || []) {
      const m = mesh.material;
      if (m.blending === THREE.CustomBlending) Object.assign(m, on ? { blendSrcAlpha: THREE.ConstantAlphaFactor, blendDstAlpha: THREE.ZeroFactor, blendAlpha: 0.95 } : { blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, blendAlpha: 0 });
    }
    for (const t of [pipe.scene, pipe.scene1]) {
      if (!t || (t.texture.format === THREE.RGBAFormat && !t.poor)) continue;
      t.poor = true;
      t.texture.format = on ? THREE.RGBAFormat : THREE.RGBFormat;
      t.texture.type = on ? THREE.HalfFloatType : THREE.UnsignedInt101111Type;
      t.dispose();
      t.drawn = false;
    }
    if (!on) for (const t of [this.over, this.small]) if (t) t.dispose(); // (its place is given back)
  }

  // ------------------------------------------------------------- made once ---
  _make() {
    if (this.mats) return this.mats;
    const v = (x) => ({ value: x }), v2 = () => v(new THREE.Vector2()), v4 = () => v(new THREE.Vector4()), three = (f) => v([0, 1, 2].map(f));
    const { pipe, quality } = this.world, S = pipe.mats.show.uniforms;
    const flat = (name, fragmentShader, uniforms) => new THREE.ShaderMaterial({ name, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    const target = (o) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...o });
    this.over = target({});
    this.small = target({ generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const px = (this.px = new Uint16Array(SIDE * SIDE * 4)), route = (this.route = new THREE.DataTexture(px, SIDE, SIDE, THREE.RGBAFormat, THREE.HalfFloatType));
    route.minFilter = route.magFilter = THREE.LinearFilter;
    this.near = new Float32Array(SIDE * SIDE);
    this.at = null;
    const land = flat('weather land', WETLAND, { tScene: v(null), tDepth: v(null), tSoft: v(this.small.texture), tPack: roadPhotoUniforms().uPhPack, tRoute: v(route), uCam: v4(), uProj: v4(), uTurn: v(new THREE.Matrix3()), uEye: v4(), uRoute: v4(), uHow: v4(), uAir: v(new THREE.Vector3()), uMe: v4(), uLampAt: v4(), uLie: v(new THREE.Vector3(0, 1, 0)) });
    if (quality === 'low') land.defines = { MUTE: 1 }; // (its trees have no alpha of their own, see OPAQUE in three)
    const small = flat('weather small', SMALL, { tMap: v(null), uPx: v2() });
    const u = { uBox: three(() => new THREE.Vector3()), uOff: v(this.off), uShift: three(() => new THREE.Vector3()), uGo: three(() => new THREE.Vector3()), uView: v(new THREE.Matrix3()), uProj: v4(), uKind: v4(), uScreen: v4(), uFitCam: v4(), uLampAt: v4(), uRiderAt: v4(), tDepth: v(null), tEye: S.tEye, tRider: v(pipe.white), uRider: v4() };
    const falls = new THREE.ShaderMaterial({ name: 'weather falls', vertexShader: FALL_VERT.replace('FILM\n', `${this.world.pipe.FILM}\n`), fragmentShader: FALL_FRAG, uniforms: u, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
    const mirror = new THREE.ShaderMaterial({ name: 'weather rider', vertexShader: MIRROR_VERT, fragmentShader: MIRROR_FRAG.replace('FILM\n', `${pipe.FILM}\n`), uniforms: { tRider: v(pipe.white), tEye: S.tEye, uAt: v4(), uRider: v4(), uScreen: v4() }, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, toneMapped: false });
    this.pane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mirror);
    this.pane.frustumCulled = false;
    // ---- the strips
    const n = MOST[quality] || MOST.medium, g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(n * 4);
    let a = 12345;
    const random = () => (a = (a * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) {
      // (a quarter of them in the small box, close to the eye)
      const k = i % 8 < 1 ? 0 : i % 8 < 4 ? 1 : 2;
      seed.set([random(), random(), random(), (k + 0.02 + 0.96 * random()) / 2.999], i * 4);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = n;
    this.strips = new THREE.Mesh(g, falls);
    this.strips.frustumCulled = false;
    return (this.mats = { land, small, falls, mirror });
  }

  _ask(k) {
    const { renderer: r, pipe } = this.world, m = this._make()[k], old = r.getRenderTarget(), was = pipe.quad.material;
    const own = { falls: this.strips, mirror: this.pane }[k];
    if (!own) pipe.quad.material = m;
    r.setRenderTarget(own ? pipe.screen || null : this.over);
    r.compile(own || pipe.quad, pipe.cam);
    r.setRenderTarget(old);
    pipe.quad.material = was;
  }

  // Are its programs written? If not they are asked for, one at each picture.
  _ready() {
    const P = this.world.renderer.properties;
    let all = true, asked = false;
    for (const k of Object.keys(this._make())) {
      const p = P.get(this.mats[k]).currentProgram;
      if (p) all = all && p.isReady();
      else {
        all = false;
        if (!asked) this._ask(k);
        asked = true;
      }
    }
    return all;
  }

  // With those of the landscape, when the ride begins so. (a job, see slices.js)
  *compile() {
    if (!this.on) return;
    for (const k of Object.keys(this._make())) {
      yield;
      this._ask(k);
    }
  }

  // ------------------------------------------------- the road around the eye ---
  _lay(c) {
    const at = this.at, half = (SIDE * STEP) / 2;
    if (at && Math.hypot(c.x - at.x - half, c.z - at.z - half) < 34) return;
    const { route } = this.world, { n, ds, x: X, y: Y, z: Z } = route, px = this.px, near = this.near, H = THREE.DataUtils.toHalfFloat;
    const x0 = Math.round(c.x - half), z0 = Math.round(c.z - half), y0 = c.y;
    this.at = { x: x0, z: z0, y: y0 };
    px.fill(0);
    near.fill(1e9);
    for (let i = 0; i + 1 < n; i++) {
      const ax = X[i] - x0, az = Z[i] - z0, bx = X[i + 1] - x0, bz = Z[i + 1] - z0;
      if (Math.max(ax, bx) < -REACH || Math.min(ax, bx) > SIDE + REACH || Math.max(az, bz) < -REACH || Math.min(az, bz) > SIDE + REACH) continue;
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1e-9, l = Math.sqrt(l2), w0 = wider(route, i), w1 = wider(route, i + 1), lanes = (route.lanes && route.lanes[i]) || 2;
      for (let z = Math.max(0, Math.floor(Math.min(az, bz) - REACH)); z <= Math.min(SIDE - 1, Math.max(az, bz) + REACH); z++) {
        for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - REACH)); x <= Math.min(SIDE - 1, Math.max(ax, bx) + REACH); x++) {
          const dx = x + 0.5 - ax, dz = z + 0.5 - az, u = Math.max(0, Math.min(1, (dx * vx + dz * vz) / l2)), ex = dx - vx * u, ez = dz - vz * u, d = ex * ex + ez * ez, k = z * SIDE + x;
          if (d >= near[k] || d > REACH * REACH) continue;
          near[k] = d;
          const lat = (vx * dz - vz * dx) / l, q = k * 4; // (to the right: more than 0)
          px[q] = H(Math.sign(lat || 1) * Math.sqrt(d));
          px[q + 1] = H(ROAD_HALF + w0 + (w1 - w0) * u);
          px[q + 2] = H(Y[i] + (Y[i + 1] - Y[i]) * u + ROAD_SURFACE - y0);
          px[q + 3] = H(lanes);
        }
      }
    }
    this.route.needsUpdate = true;
  }

  // the lamp of the bike, from the eye
  _lamp(to, c) {
    const { _lampAt: at, _lamp: k = 0 } = this.world;
    if (k > 0 && at) to.set(at[0].x - c.x, at[0].y - c.y, at[0].z - c.z, k * 1.5);
    else to.set(0, 0, 0, 0);
  }

  // ---------------------------------------------------- what lies there ---
  // The target that holds the landscape with it, or the one it was drawn in. jitter: how far
  // that picture was moved (its pixels)
  cover(scene, camera, jitter = null) {
    const { L } = this, { pipe } = this.world;
    if (!this.on) return scene;
    const { land, small } = this._make(), { width: w, height: h } = scene, P = camera.projectionMatrix.elements, e = camera.matrixWorld.elements, u = land.uniforms, c = this._v.setFromMatrixPosition(camera.matrixWorld);
    this._lay(c);
    const jx = jitter ? (2 * jitter[0]) / w : 0, jy = jitter ? (2 * jitter[1]) / h : 0;
    if (L.wet > 0.004) {
      this.small.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
      small.uniforms.tMap.value = scene.texture;
      small.uniforms.uPx.value.set(1 / w, 1 / h);
      pipe._pass(small, this.small);
    }
    this.over.setSize(w, h);
    u.tScene.value = scene.texture;
    u.tDepth.value = scene.depthTexture;
    u.uCam.value.set(P[10], P[14], 0, camera.far);
    u.uProj.value.set(P[0], P[5], P[8] - jx, P[9] - jy);
    u.uTurn.value.set(e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]);
    const square = (x) => x - Math.floor(x / 250) * 250;
    u.uEye.value.set(square(c.x), square(c.z), c.y, 2 / (P[5] * h));
    u.uRoute.value.set(this.at.x - c.x, this.at.z - c.z, SIDE * STEP, this.at.y - c.y);
    u.uHow.value.set(L.wet, L.snow, L.rain, this.time % 600);
    u.uAir.value.set(0.00075 * L.rain + 0.0016 * L.flakes, jitter ? pipe.temporal.seed : 0, 0);
    const { rider } = this.world, me = u.uMe.value;
    if (this.world.two && this.world.two.on) me.set(0, 0, 0, 0);
    else me.set(rider.position.x - c.x, rider.position.y - c.y, rider.position.z - c.z, rider.visible ? 1 : 0);
    this._lamp(u.uLampAt.value, c);
    // (the road there, along it and level across)
    const p = this.world._p, g = p.grade / 100;
    u.uLie.value.set(-p.tx * g, 1, -p.tz * g).normalize();
    pipe._pass(land, this.over);
    return this.over;
  }

  // the rider in the wet road (when it is in the landscape, the landscape's own ray finds it)
  _mirror(camera, to, rider) {
    const { renderer: r, pipe, rider: me } = this.world, m = this._make().mirror, u = m.uniforms, auto = r.autoClear, [w, h] = pipe.out, c = camera.position, P = camera.projectionMatrix.elements;
    // (where the wheel stands that is the lowest on the screen)
    let x = 0, y = 1e9, z = 1;
    for (const along of [-0.41, 0.59]) {
      const v = this._v.set(0, 0, along).applyMatrix4(me.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      if (v.z > -0.6) return;
      const at = ((P[5] * v.y + P[9] * v.z) / -v.z) * 0.5 + 0.5;
      if (at * h < y) [x, y, z] = [(((P[0] * v.x + P[8] * v.z) / -v.z) * 0.5 + 0.5) * w, at * h, -v.z];
    }
    const far = me.position.distanceTo(c), one = 1 - Math.min(1, Math.max(0, c.y - me.position.y) / far), F = Math.min(0.5, 1.6 * (0.02 + 0.98 * one ** 5) + 0.03);
    u.uAt.value.set(x, y, ((P[5] * h) / 2 / z) * 1.9, 0);
    u.uRider.value.copy(rider.place);
    u.tRider.value = rider.map;
    u.uScreen.value.set(w, h, F * 0.8 * this.L.wet * (1 - 0.6 * this.L.snow), pipe.mats.show.uniforms.uExposure.value);
    r.autoClear = false;
    r.setRenderTarget(to);
    r.render(this.pane, pipe.cam);
    r.autoClear = auto;
  }

  // ------------------------------------------------------- what falls ---
  // to: where the picture is (null: the screen); scene: the landscape (its depth), fit: the
  // part of it that is shown; rider: see TwoSpeeds, or null when it is in the landscape
  fall(camera, to, scene, fit, rider = null) {
    const { L } = this, much = Math.max(L.rain, L.flakes);
    if (this.on && rider && L.wet > 0.05) this._mirror(camera, to, rider);
    if (!this.on || much < 0.01) return;
    const { renderer: r, pipe } = this.world, u = this._make().falls.uniforms, white = this.snowy, P = camera.projectionMatrix.elements, e = camera.matrixWorld.elements, auto = r.autoClear;
    const [w, h] = to ? [to.width, to.height] : pipe.out, boxes = white ? SNOW : RAIN;
    for (let k = 0; k < 3; k++) {
      const B = boxes[k];
      u.uBox.value[k].set(...B);
      // (two thirds of it in front of the eye)
      const l = Math.hypot(e[8], e[10]) || 1, s = u.uShift.value[k].set((-e[8] / l) * B[0] * 0.33, -e[9] * B[1] * 0.25, (-e[10] / l) * B[2] * 0.33);
      // (its place in the box stays the same when the eye turns)
      u.uGo.value[k].copy(this.go[k]).sub(this.speed);
      this._offs = this._offs || [0, 1, 2].map(() => new THREE.Vector3());
      const o = this._offs[k], f = this.off[k];
      o.set(f.x - s.x / B[0], f.y - s.y / B[1], f.z - s.z / B[2]).addScalar(0.5);
    }
    u.uOff.value = this._offs;
    u.uView.value.set(e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]);
    u.uProj.value.set(P[0], P[5], P[8], P[9]);
    u.uKind.value.set(white ? 1 : 0, much, white ? 0.0045 : 0.02, this.time % 600);
    u.uScreen.value.set(w, h, (P[5] * h) / 2, pipe.mats.show.uniforms.uExposure.value);
    u.uFitCam.value.set(fit[0], fit[1], P[10], P[14]);
    u.tDepth.value = scene.depthTexture;
    const c = this._v.setFromMatrixPosition(camera.matrixWorld);
    this._lamp(u.uLampAt.value, c);
    if (rider) {
      u.uRiderAt.value.set(this.world.rider.position.distanceTo(c) - 0.2, 1, 0, 0);
      u.tRider.value = rider.map;
      u.uRider.value.copy(rider.place);
    } else u.uRiderAt.value.set(0, 0, 0, 0);
    r.autoClear = false;
    r.setRenderTarget(to);
    r.render(this.strips, pipe.cam);
    r.autoClear = auto;
  }

  dispose() {
    if (!this.mats) return;
    for (const m of Object.values(this.mats)) m.dispose();
    for (const o of [this.over, this.small, this.route, this.strips.geometry, this.pane.geometry]) o.dispose();
    this.mats = null;
  }
}
