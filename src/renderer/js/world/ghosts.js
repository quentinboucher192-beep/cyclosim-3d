// The riders of other passages, seen through, beside the one that is followed (a
// comparison). Each of them is drawn solid, in a picture of its own; that picture
// is then laid over the screen, with one even transparency (nobody sees the far
// leg through the near one). What stands in front hides it: the landscape, the
// rider, another ghost.
// Nothing of all this is there without them: no shape, no program, no picture.
//   await world.setGhosts([{ jersey: '#2f7fd0' }, …], report);   (null: none any more)
//   world.ghosts.opacity = 0.55;
//   world.ghosts.move([{ s, side, speed, cadence, power, heart, grade, shown }, …], dt);
//                     for each picture, after world.update(). s: on the path (m);
//                     side: how far to the right of its middle (m); shown: 0 to 1
//   world.ghosts.places();       [{ x, y, shown, far }, …]: over the helmet, from the
//                     top left corner of the picture (0 to 1); far: from the eye (m)
import * as THREE from 'three';
import { makeSkyLight } from './light.js';
import { RiderModel, preloadRider } from './rider.js';
import { ROAD_SURFACE } from './road.js';
import { shadeMap } from './landshade.js';
import { GLSL } from './pipeline.js';
import { HEAD } from './effects.js';
import { spread, turn } from './slices.js';

const FOOT = [-0.408, 0.588]; // where the wheels touch the ground
const BODY = new THREE.Box3(new THREE.Vector3(-0.46, -0.07, -0.84), new THREE.Vector3(0.46, 2, 1.04)); // around one of them, with the dark patches under its tyres when it leans
const SHADE = new THREE.Box3(new THREE.Vector3(-0.62, 0, FOOT[0] - 0.62), new THREE.Vector3(0.62, 0, FOOT[1] + 0.62)); // and its shade on the road
const LOW = new THREE.Vector3(0, 0.45, 0), HIGH = new THREE.Vector3(0, 1.6, 0.15); // from the hub to the head
const LABEL = new THREE.Vector3(0, 1.95, 0.2); // over the helmet
const NEAR = 0.25; // (m from the eye: that of the camera)
// closer than the first of these (m from the eye) one fades, at the second it is
// gone: behind the rider; from his own eyes (they ride beside him)
const FADES = [2.7, 1.15], BESIDE = [0.95, 0.45];
// the picture of one: at most this part of the screen, and so many points (a film
// may be very large). Closer to the eye it has fewer of them than the screen
const MOST = 0.25, POINTS = 6e5;
const LEAST = 7; // pixels: it is a speck, nobody sees whether it is there
// the shapes of a ghost: those of a rider so many times as large on the screen, and
// never one of more pixels for a metre (23000 triangles, however close it comes)
const LIGHTER = 0.4, FINEST = 180;
const SMALL = 70, TINY = 32; // (pixels for a metre) from there on without the chain; without the pedals either
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const turned = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

const VERT = `uniform vec4 uPlace;
uniform vec2 uWhole; // the picture it is laid on (pixels)
varying vec2 vUv;
void main() { vUv = (uPlace.xy + position.xy * uPlace.zw) / uWhole; gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }`;

// One of them laid over the picture. WHOLE: that one was drawn at once, with the
// rider in it, each point has its depth; else see VIEW in pipeline.js. fx: with the
// effects of the picture, see effects.js.
const fragText = (fx) => `varying vec2 vUv;
uniform sampler2D tGhost;       // all of them, each in its own corner
uniform vec4 uBody;             // the place of this one on the screen: corner, size (pixels)
uniform vec4 uCorner;           // its own one, in tGhost
uniform float uOpacity;
uniform highp sampler2D tDepth; // how far the landscape is (1: close, 0: far away)
uniform vec2 uCam;              // (projection: 10, 14)
uniform mat3 uRay;              // from a place on the screen to what is seen there, for the ghost
uniform vec3 uEye;              // the eye, for the ghost
uniform sampler2D tGlow;
uniform sampler2D tSoft;
uniform sampler2D tEye;
uniform float uExposure;
uniform float uGlow;
uniform float uClear;
${GLSL.IGN}
${GLSL.LUM}
${GLSL.FILM}${fx ? `\n${GLSL.UNFILM}${HEAD}` : ''}
#ifdef WHOLE
uniform highp sampler2D tOwn;   // how far each point of the ghosts is
uniform float uSlack;           // (the wheels may be a little under the road)
#else
uniform vec2 uSize;
uniform vec2 uLow;
uniform vec2 uJit;
uniform vec2 uFit;
uniform mat4 uTo;
uniform float uMoves;
uniform float uAhead;           // the depth of its nearest point
uniform sampler2D tRider;       // the one that is followed
uniform vec4 uRider;            // the place of that one on the screen
uniform float uBehind;          // 1: that one is in front
${GLSL.DEEP}
#endif
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 at = (gl_FragCoord.xy - uBody.xy) / uBody.zw;
  bool inside = all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0))); // (else only its shade)
  at = uCorner.xy + clamp(at * uCorner.zw, vec2(0.5), uCorner.zw - 0.5);
  vec4 t = inside ? textureLod(tGhost, at / vec2(textureSize(tGhost, 0)), 0.0) : vec4(0.0);
  float free = 1.0; // (of the rider)
  #ifdef WHOLE
  vec2 s = vUv;
  float land = texelFetch(tDepth, p, 0).r, own = 0.0;
  // (at its edges: as far as what is beside)
  if (t.a > 0.0) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) own = max(own, texelFetch(tOwn, ivec2(clamp(at + vec2(i, j), uCorner.xy, uCorner.xy + uCorner.zw - 0.5)), 0).r);
  float k = own * uSlack >= land ? 1.0 : 0.0;
  #else
${GLSL.SEARCH}
  vec4 to = uTo * vec4(s * 2.0 - 1.0, d, 1.0);
  float land = to.z / to.w, k = land < uAhead ? 1.0 : 0.0;
  ivec2 r = p - ivec2(uRider.xy);
  if (all(greaterThanEqual(r, ivec2(0))) && all(lessThan(r, ivec2(uRider.zw)))) free = 1.0 - min(texelFetch(tRider, r, 0).a, 1.0);
  k *= mix(1.0, free, uBehind);
  #endif
  k *= min(t.a, 1.0) * uOpacity;
  // ---- a soft shade on the road where it stands
  float dark = 0.0;
  vec3 ray = uRay * vec3(vUv * 2.0 - 1.0, 1.0);
  if (ray.y < 0.0) {
    float far = -uEye.y / ray.y, z = uCam.y / max(land + uCam.x, 1e-9);
    vec2 g = (uEye + ray * far).xz;
    g.y -= clamp(g.y, ${FOOT[0].toFixed(3)}, ${FOOT[1].toFixed(3)});
    float r2 = dot(g, g);
    // (the road there, and nothing that stands on it)
    dark = (0.3 * exp(-r2 * 90.0) + 0.36 * exp(-r2 * 8.0)) * smoothstep(0.62, 0.3, sqrt(r2)) * smoothstep(1.0, 0.5, abs(z - far) / (0.25 + 0.06 * far));
    dark = (1.0 - pow(1.0 - dark, 0.4545)) * free * uOpacity;
  }
  float a = k + dark * (1.0 - k);
  if (a < 0.004) discard;
  vec3 c = vec3(0.0);
  if (k > 0.0) {
    float eye = exp(textureLod(tEye, vec2(0.5), 0.0).r);
    c = shown(t.rgb / t.a, textureLod(tGlow, s, 0.0).rgb, lum(textureLod(tSoft, s, 0.0).rgb), uExposure * clamp(sqrt(0.24 / eye), 0.75, 3.0), uGlow, uClear);
    c = max(${fx ? 'fxGrain(fxLens(sRGBTransferOETF(vec4(c, 1.0)).rgb, vUv, s, 8.0), gl_FragCoord.xy, uFxGrain.x, uFxGrain.y)' : 'sRGBTransferOETF(vec4(c, 1.0)).rgb'} + (ign(gl_FragCoord.xy) - 0.5) / 255.0, 0.0);
  }
  gl_FragColor = vec4(c * k, a);
}`;

export class Ghosts {
  constructor(world) {
    this.world = world;
    this.opacity = 0.55;
    this.list = [];
    this.seen = []; // those of this picture, the furthest first
    this.large = 0;
    // in the light of the rider: the same lamps, with the same shadows (so the
    // same programs), see twospeed.js
    const stage = (this.stage = new THREE.Scene()), { sun, sunFar, renderer } = world;
    stage.fog = world.scene.fog;
    stage.matrixWorldAutoUpdate = false;
    stage.add(makeSkyLight());
    this.suns = [sun, sunFar].filter(Boolean).map((l) => {
      const t = new THREE.DirectionalLight(l.color, l.intensity);
      t.castShadow = l.castShadow;
      t.shadow = l.shadow;
      t.position.copy(world.sunDir);
      stage.add(t, t.target);
      return t;
    });
    stage.traverse((o) => o.layers.enableAll());
    stage.updateMatrixWorld();
    // (no shadow of their own on themselves: a map with nothing in it)
    this.none = shadeMap(renderer, 1, 1);
    this.apart = { map: this.none.depthTexture, matrix: new THREE.Matrix4().set(0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.9, 0, 0, 0, 1) };
    // one eye for each, all drawn in one go
    this.eyes = new THREE.ArrayCamera([]);
    this.eyes.layers.enableAll();
    this.eyes.matrixAutoUpdate = this.eyes.matrixWorldAutoUpdate = false;
    this.eyes._reversedDepth = renderer.capabilities.reversedDepthBuffer;
    this.whole = !(world.two && world.two.on);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._n = new THREE.Matrix4();
    this._c = new THREE.Color();
    this._size(64, 64);
    this.mat = this.quad.material = this.material();
    this.matFx = null; // (the same with the effects of the picture, once there are some)
  }

  // the picture they are all drawn in
  _size(w, h) {
    const { pipe } = this.world, old = this.picture;
    if (old && old.width === w && old.height === h) return;
    if (old) return old.setSize(w, h);
    const depth = this.whole && new THREE.DepthTexture(w, h, THREE.FloatType);
    if (depth) depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.picture = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.whole ? pipe.scene.samples : 4, generateMipmaps: false, ...(depth ? { depthTexture: depth } : {}) });
    this.picture.scissorTest = true;
  }

  // how they are laid over the picture (fx: what its effects are told)
  material(fx = null) {
    const { pipe } = this.world, S = pipe.mats.show.uniforms, V = this.whole ? null : pipe.mats.view.uniforms, v = (value) => ({ value });
    return new THREE.ShaderMaterial({
      name: fx ? 'effect ghost' : 'ghost',
      vertexShader: VERT,
      fragmentShader: fragText(!!fx),
      defines: this.whole ? { WHOLE: '' } : {},
      uniforms: {
        tGhost: v(this.picture.texture), uPlace: v(new THREE.Vector4()), uWhole: v(new THREE.Vector2()), uBody: v(new THREE.Vector4()), uCorner: v(new THREE.Vector4()), uOpacity: v(1), uCam: v(new THREE.Vector2()), uRay: v(new THREE.Matrix3()), uEye: v(new THREE.Vector3()),
        tGlow: S.tGlow, tSoft: S.tSoft, tEye: S.tEye, uExposure: S.uExposure, uGlow: S.uGlow, uClear: S.uClear,
        ...(V
          ? { tDepth: V.tDepth, uSize: V.uSize, uLow: V.uLow, uJit: V.uJit, uFit: V.uFit, uTo: V.uTo, uMoves: V.uMoves, uAhead: v(0), tRider: v(null), uRider: v(new THREE.Vector4()), uBehind: v(0) }
          : { tDepth: v(null), tOwn: v(this.picture.depthTexture), uSlack: v(1) }),
        ...fx,
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  }

  // As many as there are looks: those that are there take the new colours at
  // once, the others are made a little at a time. over(): given up (then false).
  // (without a word about it they ride the same bike as the one that is followed)
  async set(looks, report, over) {
    const { world } = this, { quality } = world, { model } = world.rider.bike;
    looks = looks.map((l) => ({ model, ...l }));
    await preloadRider(quality, looks.map((l) => l.model));
    if (over()) return false;
    for (const g of this.list.splice(looks.length)) this._drop(g);
    this.list.forEach((g, i) => g.rider.setLook(looks[i]));
    const had = this.list.length, fresh = [];
    for (let i = had; i < looks.length && !over(); i++) {
      const rider = new RiderModel(looks[i], { quality, shadows: false, slowly: true });
      await spread(rider.job);
      rider.apart(this.apart);
      rider.blob.removeFromParent(); // (its shade: see FRAG)
      const shapes = this._share(rider.bike);
      const { bike, body } = rider, part = (l) => l.map((o) => o.mesh);
      const g = { rider, shapes, k: i + 1, cam: new THREE.PerspectiveCamera(), road: new THREE.Matrix4(), eye: new THREE.Vector3(), p: {}, shown: 0, fade: 0, set: false, hidden: false, query: null, asked: false, small: [bike.chain, ...part([bike.cassette, ...bike.jockeys]), body.meshes.find((m) => m.name === 'lens')], tiny: part(bike.pedals) };
      rider.traverse((o) => {
        o.layers.set(g.k);
        o.frustumCulled = false;
      });
      g.cam.matrixAutoUpdate = g.cam.matrixWorldAutoUpdate = false;
      g.cam._reversedDepth = this.eyes._reversedDepth;
      g.cam.layers.set(g.k);
      g.cam.viewport = new THREE.Vector4(0, 0, 8, 8);
      this._env(g);
      rider.visible = false;
      this.stage.add(rider);
      fresh.push(g);
      report((0.8 * (i + 1 - had)) / (looks.length - had));
      await turn();
    }
    const drop = () => fresh.forEach((g) => this._drop(g));
    if (over()) return drop(), false;
    try {
      await this._ready(fresh, report, over);
    } catch (e) {
      console.warn('ghosts', e);
      return drop(), false;
    }
    if (over()) return drop(), false;
    this.list.push(...fresh);
    report(1);
    return true;
  }

  // One bike on the graphics card is enough: the pictures and the points of the
  // one that is followed (another model has points of its own). Returns the shapes
  // that have none of their own.
  _share(bike) {
    const one = this.world.rider.bike, own = (b) => [...[b.frame, b.steer, b.crank, ...b.pedals, b.cassette, ...b.jockeys, ...b.wheels].map((o) => o.mesh), ...b.veils, b.chain].map((m) => m.geometry);
    for (const k of ['uAtlas', 'uDetail', 'uBump']) bike.uniforms[k].value = one.uniforms[k].value;
    if (bike.model !== one.model) return [];
    const all = own(one), shapes = own(bike);
    shapes.forEach((g, i) => {
      g.attributes = { ...all[i].attributes };
      g.index = all[i].index;
    });
    return shapes;
  }

  _env(g) {
    const { envRT, env } = this.world, t = envRT ? envRT.texture : env ? env.texture : null;
    if (g.env === t) return;
    g.env = t;
    g.rider.setEnvironment(t);
  }

  _drop(g) {
    this.stage.remove(g.rider);
    for (const s of g.shapes) {
      s.attributes = {}; // (they are not its own)
      s.index = null;
    }
    g.rider.dispose();
    if (g.query) this.world.renderer.getContext().deleteQuery(g.query);
  }

  // The programs, then each of them drawn once (what it needs goes to the card)
  // before the first picture that shows it.
  async _ready(fresh, report, over) {
    const { renderer, pipe } = this.world, old = renderer.getRenderTarget(), to = this.whole ? pipe.ldr : null, programs = renderer.info.programs;
    for (const g of fresh) g.rider.visible = true;
    renderer.setRenderTarget(this.picture);
    renderer.compile(this.stage, this.eyes);
    renderer.setRenderTarget(to);
    renderer.compile(this.quad, this.cam);
    renderer.setRenderTarget(old);
    for (const end = performance.now() + 30000; !over() && performance.now() < end && !programs.every((p) => p.isReady()); ) await new Promise((r) => setTimeout(r, 15));
    for (const g of fresh) g.rider.visible = false;
    for (const [i, g] of fresh.entries()) {
      if (over()) return;
      g.rider.visible = true;
      g.rider.updateMatrixWorld(true);
      this._picture([g], 8, 8);
      g.rider.visible = false;
      report(0.85 + (0.15 * (i + 1)) / fresh.length);
      await turn();
    }
  }

  // Where they are now, how they pedal. dt: since the last picture (s)
  move(states, dt) {
    const W = this.world, { path } = W, jump = W._dt === null;
    dt = Math.min(dt, 0.25);
    this.list.forEach((g, i) => {
      const o = states[i], r = g.rider;
      g.shown = o ? Math.min(1, Math.max(0, o.shown ?? 1)) : 0;
      if (!(g.shown > 0)) return void (g.set = false);
      const p = path.sample(Math.max(0, o.s), g.p), to = Math.atan2(p.tz, p.tx), snap = jump || !g.set, speed = o.speed || 0;
      // (seconds of the ride: more than dt when a replay goes faster)
      const ride = Math.min(3, Math.max(dt, speed > 0.5 && !snap ? Math.abs(o.s - g.s) / speed : 0));
      const was = g.heading;
      g.heading = snap ? to : was + turned(to - was) * damp(9, ride);
      if (snap) g.yaw = 0;
      else if (dt > 0) g.yaw += (turned(g.heading - was) / ride - g.yaw) * damp(5, dt);
      const lean = Math.max(-0.5, Math.min(0.5, Math.atan((speed * g.yaw) / 9.81)));
      g.lean = snap ? lean : g.lean + (lean - g.lean) * damp(4, dt);
      g.s = o.s;
      g.set = true;
      const x = Math.cos(g.heading), z = Math.sin(g.heading), side = W.lane.beside(p, o.side || 0);
      r.position.set(p.x - z * side, p.y + ROAD_SURFACE, p.z + x * side);
      r.rotation.set(-Math.atan(p.grade / 100), Math.atan2(x, z), 0, 'YXZ');
      r.updateMatrix();
      g.road.copy(r.matrix); // (without its lean)
      r.rotation.z = g.lean;
      r.update(snap ? 0 : dt, speed, o.cadence || 0, { grade: o.grade ?? p.grade, power: o.power || 0 });
      r.bike.screen.age = -Infinity; // (nobody reads the computer of a ghost)
      r.updateMatrixWorld(true);
    });
  }

  // How much of one is left (0 to 1): it fades close to the eye, which it may
  // ride through.
  _near(g, camera) {
    const e = g.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this._m.copy(g.road).invert()), v = this._v, [all, none] = this.world.rider.visible ? FADES : BESIDE;
    v.lerpVectors(LOW, HIGH, Math.max(0, Math.min(1, (e.y - LOW.y) / (HIGH.y - LOW.y)))).setZ(Math.max(-0.7, Math.min(0.8, e.z)));
    return (g.fade = g.shown * smooth(none, all, v.distanceTo(e)));
  }

  // Where a box is on the screen: [corner, size, how close it comes], or null.
  _place(box, at, camera, w, h) {
    const P = camera.projectionMatrix.elements, m = this._m.multiplyMatrices(camera.matrixWorldInverse, at), c = this._corners || (this._corners = Array.from({ length: 8 }, () => new THREE.Vector3()));
    let x0 = 9, y0 = 9, x1 = -9, y1 = -9, near = 1e9;
    c.forEach((v, i) => {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(m);
      near = Math.min(near, -v.z);
    });
    const see = (x, y, z) => {
      const u = (P[0] * x + P[8] * -z) / z, t = (P[5] * y + P[9] * -z) / z;
      x0 = Math.min(x0, u);
      x1 = Math.max(x1, u);
      y0 = Math.min(y0, t);
      y1 = Math.max(y1, t);
    };
    // (its twelve edges, as far as they are before the eye)
    for (let i = 0; i < 8; i++) for (const b of [1, 2, 4]) {
      if (i & b) continue;
      const a = c[i], e = c[i | b], za = -a.z, ze = -e.z;
      if (za >= NEAR) see(a.x, a.y, za);
      if (ze >= NEAR) see(e.x, e.y, ze);
      if (za < NEAR === ze < NEAR) continue;
      const f = (NEAR - za) / (ze - za);
      see(a.x + (e.x - a.x) * f, a.y + (e.y - a.y) * f, NEAR);
    }
    if (x1 < x0) return null;
    const px = (k, n) => Math.max(0, Math.min(n, k)), X = px(Math.floor((x0 * 0.5 + 0.5) * w) - 1, w), Y = px(Math.floor((y0 * 0.5 + 0.5) * h) - 1, h), DX = px(Math.ceil((x1 * 0.5 + 0.5) * w) + 1, w) - X, DY = px(Math.ceil((y1 * 0.5 + 0.5) * h) + 1, h) - Y;
    return DX > 2 && DY > 2 ? [X, Y, DX, DY, Math.max(near, camera.near)] : null;
  }

  // Each of them solid, in its own corner of the picture. w, h: of the screen.
  draw(camera, w, h) {
    const W = this.world, P = camera.projectionMatrix.elements, seen = (this.seen = []);
    if (!(this.opacity > 0)) return;
    for (const g of this.list) {
      g.rider.visible = false;
      if (!g.set || !(this._near(g, camera) > 0.01) || !(g.at = this._place(BODY, g.rider.matrixWorld, camera, w, h))) continue;
      const [, , DX, DY] = g.at, k = Math.min(1, Math.sqrt(Math.min(MOST * w * h, POINTS) / (DX * DY)));
      if (DY < LEAST) {
        g.hidden = true;
        continue;
      }
      g.size = [Math.ceil(DX * k), Math.ceil(DY * k)];
      g.order = this._v.set(0, 0.9, 0.1).distanceTo(g.eye);
      seen.push(g);
    }
    if (!seen.length) return;
    seen.sort((a, b) => b.order - a.order);
    // ---- their corners: in rows, the highest ones first
    const rows = [...seen].sort((a, b) => b.size[1] - a.size[1]), area = seen.reduce((n, g) => n + g.size[0] * g.size[1], 0), wide = Math.max(...seen.map((g) => g.size[0]), Math.min(w, Math.ceil(Math.sqrt(area * 1.5))));
    let x = 0, y = 0, high = 0, W1 = 0;
    for (const g of rows) {
      const [DX, DY] = g.size;
      if (x + DX > wide) {
        x = 0;
        y += high;
        high = 0;
      }
      g.cam.viewport.set(x, y, DX, DY);
      x += DX;
      W1 = Math.max(W1, x);
      high = Math.max(high, DY);
    }
    y += high;
    // ---- their eyes: each looks at its part of the screen
    for (const g of seen) {
      const [X, Y, DX, DY, near] = g.at, c = g.cam, E = c.projectionMatrix.copy(camera.projectionMatrix).elements, px = ((h * P[5]) / 2 / near) * (g.size[1] / DY);
      E[0] *= w / DX;
      E[5] *= h / DY;
      E[8] = (w / DX) * (E[8] + (2 * X + DX) / w - 1);
      E[9] = (h / DY) * (E[9] + (2 * Y + DY) / h - 1);
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
      c.matrixWorld.copy(camera.matrixWorld);
      c.matrixWorldInverse.copy(camera.matrixWorldInverse);
      c.near = camera.near;
      c.far = camera.far;
      this._env(g);
      g.rider.sized(Math.min(px * LIGHTER, FINEST));
      if (g.sized !== (px < TINY ? 2 : px < SMALL ? 1 : 0)) {
        g.sized = px < TINY ? 2 : px < SMALL ? 1 : 0;
        for (const o of g.small) o.visible = g.sized < 1;
        for (const o of g.tiny) o.visible = g.sized < 2;
      }
      g.rider.visible = true;
    }
    for (const l of this.suns) {
      l.intensity = W.sun.intensity;
      l.color.copy(W.sun.color);
      l.position.copy(W.sunDir);
      l.updateMatrixWorld();
    }
    this._picture(seen, W1, y, camera);
    for (const g of seen) g.rider.visible = false;
  }

  _picture(list, w, h, camera = list[0].cam) {
    const { renderer } = this.world, t = this.picture, up = (k) => Math.ceil(k / 64) * 64, short = t.width < w || t.height < h;
    if (short || (t.width * t.height > 4 * up(w) * up(h) && ++this.large > 120)) {
      this._size(Math.max(up(w), short ? t.width : 0), Math.max(up(h), short ? t.height : 0));
      this.large = 0;
    }
    t.viewport.set(0, 0, w, h);
    t.scissor.set(0, 0, w, h);
    const { eyes } = this, a = renderer.getClearAlpha(), c = renderer.getClearColor(this._c), old = renderer.getRenderTarget(), map = renderer.shadowMap, auto = map.autoUpdate, clear = renderer.autoClear;
    eyes.cameras = list.map((g) => g.cam);
    eyes.matrixWorld.copy(camera.matrixWorld);
    eyes.matrixWorldInverse.copy(camera.matrixWorldInverse);
    eyes.projectionMatrix.copy(camera.projectionMatrix);
    eyes.near = camera.near;
    eyes.far = camera.far;
    map.autoUpdate = false;
    renderer.autoClear = true;
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(t);
    renderer.render(this.stage, eyes);
    renderer.setRenderTarget(old);
    renderer.setClearColor(c, a);
    renderer.autoClear = clear;
    map.autoUpdate = auto;
  }

  // Laid over what is on `target` (null: the screen), the furthest first. rider:
  // the picture of the one that is followed (see twospeed.js), or null.
  lay(camera, target, rider) {
    if (!this.seen.length) return;
    const W = this.world, { renderer, pipe } = W, mat = (this.quad.material = pipe.more ? pipe.more.ghost(this) : this.mat), u = mat.uniforms, P = camera.projectionMatrix.elements, gl = renderer.getContext(), auto = renderer.autoClear, old = renderer.getRenderTarget();
    const [w, h] = this.whole ? [pipe.ldr.width, pipe.ldr.height] : pipe.out, L = this._n, v = this._v, R = u.uRay.value.elements;
    u.uWhole.value.set(w, h);
    u.uCam.value.set(P[10], P[14]);
    if (this.whole) u.tDepth.value = pipe.scene.depthTexture;
    else {
      u.uRider.value.set(0, 0, 0, 0);
      if (rider) {
        u.tRider.value = rider.map;
        u.uRider.value.copy(rider.place);
      }
    }
    const one = rider ? v.set(0, 0.9, 0.1).applyMatrix4(W.rider.matrixWorld).distanceTo(camera.position) : 0;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    for (const g of this.seen) {
      const [X, Y, DX, DY, near] = g.at, s = this._place(SHADE, g.road, camera, w, h) || [X, Y, 0, 0], x = Math.min(X, s[0]), y = Math.min(Y, s[1]);
      u.uBody.value.set(X, Y, DX, DY);
      u.uCorner.value.copy(g.cam.viewport);
      u.uPlace.value.set(x, y, Math.max(X + DX, s[0] + s[2]) - x, Math.max(Y + DY, s[1] + s[3]) - y);
      u.uOpacity.value = Math.min(1, this.opacity * g.fade);
      // (from the screen to the road under it)
      const l = L.copy(g.road).invert().multiply(camera.matrixWorld).elements;
      u.uEye.value.set(l[12], l[13], l[14]);
      for (let i = 0; i < 3; i++) {
        R[i] = l[i] / P[0];
        R[3 + i] = l[4 + i] / P[5];
        R[6 + i] = (l[i] * P[8]) / P[0] + (l[4 + i] * P[9]) / P[5] - l[8 + i];
      }
      if (this.whole) u.uSlack.value = 1 + 0.05 / near;
      else {
        u.uAhead.value = (P[14] - P[10] * near) / near;
        u.uBehind.value = rider && g.order > one ? 1 : 0;
      }
      this._ask(g, gl);
      renderer.render(this.quad, this.cam);
      if (g.asking) gl.endQuery(gl.ANY_SAMPLES_PASSED);
      g.asking = false;
    }
    renderer.setRenderTarget(old);
    renderer.autoClear = auto;
  }

  // Is anything of it seen? The card says so a picture or two later.
  _ask(g, gl) {
    if (g.asked) {
      if (!gl.getQueryParameter(g.query, gl.QUERY_RESULT_AVAILABLE)) return;
      g.hidden = !gl.getQueryParameter(g.query, gl.QUERY_RESULT);
      g.asked = false;
    }
    if (this.quiet || !(g.query = g.query || gl.createQuery())) return;
    gl.beginQuery(gl.ANY_SAMPLES_PASSED, g.query);
    g.asking = g.asked = true;
  }

  // Over a picture that was drawn whole (a film; no two speeds). first: of the
  // drawings of a picture; to: that one, or the same with its effects
  over(camera, first, to = this.world.pipe.ldr) {
    const { ldr } = this.world.pipe;
    this.quiet = !first;
    this.draw(camera, ldr.width, ldr.height);
    this.lay(camera, to, null);
    this.quiet = false;
  }

  places() {
    const { camera } = this.world, P = camera.projectionMatrix.elements, v = this._v, m = this._m;
    camera.updateMatrixWorld();
    return this.list.map((g) => {
      if (!g.set) return { x: 0, y: 0, shown: false, far: 0 };
      v.copy(LABEL).applyMatrix4(m.multiplyMatrices(camera.matrixWorldInverse, g.rider.matrixWorld));
      const far = -v.z;
      if (far < 0.3) return { x: 0, y: 0, shown: false, far };
      const x = 0.5 + (0.5 * (P[0] * v.x + P[8] * v.z)) / far, y = 0.5 - (0.5 * (P[5] * v.y + P[9] * v.z)) / far;
      return { x, y, shown: this._near(g, camera) > 0.3 && !g.hidden && x > 0 && x < 1 && y > 0 && y < 1, far };
    });
  }

  dispose() {
    for (const g of this.list.splice(0)) this._drop(g);
    this.seen = [];
    if (this.picture.depthTexture) this.picture.depthTexture.dispose();
    this.picture.dispose();
    this.none.depthTexture.dispose();
    this.none.dispose();
    this.mat.dispose();
    if (this.matFx) this.matFx.dispose();
    this.quad.geometry.dispose();
  }
}
