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
import { soakAnimals } from './animals.js';
import { ROCK_WHITE } from './cliffs.js';
import { STONE_RAIN } from './boulders.js';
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
const SIDE = 256, STEP = 1, REACH = 12, BESIDE = 5, FAR = 9; // the road around the eye: points, metres from one to the next, metres on each side of it (of the others); further than all
const step = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const LAP = 150; // (m of the ride after which it is on this road again)
const SUNK = 0.17; // (m: how deep the grass stands in the snow)

export class Downpour {
  constructor(world) {
    this.world = world;
    this.mats = null;
    this.begin();
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix3();
  }

  // For each ride: nothing has fallen yet (what was wet or white in the last one is as it was made).
  begin() {
    const { two } = this.world;
    this.L = { ...DRY };
    this.sky = 'few';
    this.goal = null; // (what the changes of the ride say)
    this.first = true;
    this.time = 0;
    this.off = [0, 1, 2].map(() => new THREE.Vector3());
    this.go = [0, 1, 2].map(() => new THREE.Vector3());
    this.was = new THREE.Vector3();
    this.speed = new THREE.Vector3();
    this.snowy = false;
    this.gone = this.last = null;
    ROCK_WHITE.value = 0;
    if (this.told) this._tell(false);
    if (!this.soaked) return;
    this.soaked = undefined;
    soakAnimals(0);
    if (two) two.stage.children.forEach((o) => o.isHemisphereLight && (o.intensity = 1));
  }

  // something lies there, or falls
  get on() {
    const L = this.L;
    return L.rain + L.flakes + L.wet + L.snow > 0.002;
  }

  // snow lies there (the land far away tells how it lies: landTell in weather.js)
  get white() {
    return this.on && this.L.snow > 0.004;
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
      ROCK_WHITE.value = STONE_RAIN.value = 0;
      this._mist(false);
      if (this.told) this._tell(false);
      this.last = null;
      return;
    }
    if (!this.told) this._tell(true);
    this._sink(L.snow);
    STONE_RAIN.value = L.wet * (1 - L.snow);
    this._mist(!(L.snow > 0.004));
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
    soakAnimals(L.wet * (1 - L.snow));
    if (this.soaked === k || !world.rider) return;
    this.soaked = k;
    if (world.two) world.two.stage.children.forEach((o) => o.isHemisphereLight && (o.intensity = 1 - 0.2 * k));
    world.shine = 1 + 0.55 * k;
    if (world.envRT || world.env) world._reflect();
  }

  // (the grass stands in the snow: only its ends are seen. No program knows of it)
  _sink(snow) {
    const { meadow } = this.world, y = -SUNK * step(0.1, 1, snow);
    if (meadow && Math.abs(meadow.group.position.y - y) > 0.002) meadow.group.position.y = y;
    ROCK_WHITE.value = snow > 0.004 ? snow : 0;
  }

  // (the mist of a fall, in the rain: it lets what is behind say what it is. What it mixed into that was read as
  // anything at all, a rock with an edge drawn across it. What is seen of it is the same)
  _mist(on) {
    const m = this.world.water && this.world.water.torrentMats && this.world.water.torrentMats.mist;
    if (m && on !== (m.blending === THREE.CustomBlending)) Object.assign(m, on ? { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } : { blending: THREE.NormalBlending });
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
    // (the pictures share their colours: changed once, then each of them is made again around
    // them. One that is not goes on drawing in what was thrown away)
    const colour = pipe.scene.texture;
    if (colour.format !== THREE.RGBAFormat || pipe.poor) {
      pipe.poor = true;
      colour.format = on ? THREE.RGBAFormat : THREE.RGBFormat;
      colour.type = on ? THREE.HalfFloatType : THREE.UnsignedInt101111Type;
      for (const t of [pipe.scene, pipe.scene1]) {
        if (!t) continue;
        pipe._resize(t, t.width, t.height, true);
        t.drawn = false;
      }
    }
    if (!on && this.world.meadow) this.world.meadow.group.position.y = 0;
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
    const edge = (this.edge = new THREE.DataTexture((this.rim = new Uint16Array(SIDE * SIDE * 2)), SIDE, SIDE, THREE.RGFormat, THREE.HalfFloatType));
    edge.minFilter = edge.magFilter = THREE.LinearFilter;
    for (const k of ['own', 'near', 'next', 'group', 'across', 'dirX', 'dirZ', 'lap', 'held']) this[k] = new Float32Array(SIDE * SIDE);
    this.done = new Int32Array(SIDE * SIDE);
    this.at = null;
    const land = flat('weather land', WETLAND, { tScene: v(null), tDepth: v(null), tSoft: v(this.small.texture), tPack: roadPhotoUniforms().uPhPack, tRoute: v(route), tEdge: v(edge), uCam: v4(), uProj: v4(), uTurn: v(new THREE.Matrix3()), uEye: v4(), uRoute: v4(), uHow: v4(), uAir: v(new THREE.Vector3()), uMe: v4(), uLampAt: v4(), uLie: v(new THREE.Vector3(0, 1, 0)) });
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
  // (the one that is ridden, and the others: where they meet, the edge of all the asphalt
  // together, and no wheel track of either)
  _lay(c) {
    const at = this.at, half = (SIDE * STEP) / 2;
    if (at && Math.hypot(c.x - at.x - half, c.z - at.z - half) < 34) return;
    const { route, terrain } = this.world, { n, x: X, y: Y, z: Z } = route, { px, rim, own, near, next, group, across, dirX, dirZ, lap, held } = this, H = THREE.DataUtils.toHalfFloat;
    const x0 = Math.round(c.x - half), z0 = Math.round(c.z - half), y0 = c.y, roads = terrain && terrain.sideRoads;
    this.at = { x: x0, z: z0, y: y0 };
    px.fill(0);
    own.fill(-FAR); // metres inside the asphalt of the route (less than 0: beside it)
    near.fill(-FAR); // the same, of the nearest of the others
    next.fill(-FAR); // and of the next one
    group.fill(-9);
    lap.fill(-1e9); // (where the ride was, when it left these tracks; metres inside that road)
    // the points of the map near one piece of road
    const along = (ax, az, bx, bz, reach, put) => {
      ax -= x0;
      az -= z0;
      bx -= x0;
      bz -= z0;
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1e-9, l = Math.sqrt(l2);
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx) - reach)), i1 = Math.min(SIDE - 1, Math.max(ax, bx) + reach), j0 = Math.max(0, Math.floor(Math.min(az, bz) - reach)), j1 = Math.min(SIDE - 1, Math.max(az, bz) + reach);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx = i + 0.5 - ax, dz = j + 0.5 - az, u = Math.max(0, Math.min(1, (dx * vx + dz * vz) / l2)), ex = dx - vx * u, ez = dz - vz * u, d = ex * ex + ez * ez;
        if (d < reach * reach) put(j * SIDE + i, Math.sqrt(d), vx * dz - vz * dx < 0 ? -1 : 1, u, vx / l, vz / l); // (to the right: more than 0)
      }
    };
    let gone = 0;
    for (let i = 0; i + 1 < n; i++) {
      gone += Math.hypot(X[i + 1] - X[i], Z[i + 1] - Z[i]);
      if (Math.abs(X[i] - c.x) > half + 40 || Math.abs(Z[i] - c.z) > half + 40) continue;
      const w0 = ROAD_HALF + wider(route, i), w1 = ROAD_HALF + wider(route, i + 1), lanes = (route.lanes && route.lanes[i]) || 2;
      along(X[i], Z[i], X[i + 1], Z[i + 1], REACH, (k, d, side, u, vx, vz) => {
        const h = w0 + (w1 - w0) * u, q = k * 4;
        if (h - d <= own[k]) return;
        own[k] = h - d;
        px[q + 2] = H(Y[i] + (Y[i + 1] - Y[i]) * u + ROAD_SURFACE - y0);
        // (a road that is ridden again, a metre further to one side: one row of tracks, not two that mix)
        // (nor a bit of the second row beside the first one: where the two rows met, snow lay in single spots)
        if (gone - lap[k] > LAP && lap[k] >= 0 && (held[k] > 0 || (held[k] > -2 && Math.abs(dirX[k] * vx + dirZ[k] * vz) > 0.95))) return;
        lap[k] = gone;
        held[k] = h - d;
        across[k] = side * d;
        dirX[k] = vx;
        dirZ[k] = vz;
        px[q + 1] = H(h);
        px[q + 3] = H(lanes);
      });
    }
    if (roads) {
      const C = roads.cell, some = new Set();
      for (let j = Math.floor(z0 / C); j <= Math.floor((z0 + SIDE) / C); j++) for (let i = Math.floor(x0 / C); i <= Math.floor((x0 + SIDE) / C); i++) for (const g of roads.grid.get(i + ',' + j) || []) if (g.asphalt && g.group >= 0) some.add(g);
      for (const g of some) {
        const lanes = g.edge || (g.ha > 2.2 ? 2 : 1);
        along(g.ax, g.az, g.bx, g.bz, Math.max(g.ha, g.hb) + BESIDE, (k, d, side, u, vx, vz) => {
          const h = g.ha + (g.hb - g.ha) * u, e = h - d;
          if (e <= near[k]) {
            if (g.group !== group[k] && e > next[k]) next[k] = e;
            return;
          }
          if (g.group !== group[k]) next[k] = near[k];
          near[k] = e;
          group[k] = g.group;
          if (own[k] > 0 || e <= own[k]) return; // (the ridden one goes straight on)
          const q = k * 4;
          across[k] = side * d;
          dirX[k] = vx;
          dirZ[k] = vz;
          px[q + 1] = H(h);
          if (own[k] <= -FAR) px[q + 2] = H(1000);
          px[q + 3] = H(lanes);
        });
      }
      for (const o of roads.rounds) {
        const R = (o.R || o.r) + (o.hw || 4) + BESIDE;
        along(o.x, o.z, o.x, o.z, R, (k) => (near[k] = Math.max(near[k], -BESIDE)));
      }
    }
    for (let k = 0; k < SIDE * SIDE; k++) {
      const a = own[k], b = near[k];
      let e = a, f = 1;
      if (b > -FAR) {
        e = -roads.edgeAt(x0 + (k % SIDE) + 0.5, z0 + Math.floor(k / SIDE) + 0.5, -a);
        if (a > 0) f = b > -1.5 ? step(0.3, 1.6, a) : 1;
        else f = step(0.2, 2.5, -a) * step(0.2, 1.5, b - next[k]);
        // (between two roads that meet: in the middle of the asphalt, however near both edges are)
        const second = a > b ? b : Math.max(a, next[k]);
        e += 2.2 * step(-3.2, -0.4, second) * step(0, 0.5, e);
      }
      rim[k * 2] = H(Math.max(e, -FAR));
      next[k] = e > -1 ? f : e > -3 ? 8 : 9; // (how much the wheels keep to the lanes; 8: beside the road, 9: no road there)
    }
    this._oneWay();
    this._parted();
    for (let k = 0; k < SIDE * SIDE; k++) {
      rim[k * 2 + 1] = H(Math.min(next[k], 1));
      if (px[k * 4 + 3]) px[k * 4] = H(across[k]);
    }
    this.route.needsUpdate = this.edge.needsUpdate = true;
  }

  // A road that is ridden both ways has two right sides: from one point of the map to the next
  // the distance across it changed its sign, and between the two all the tracks of the road
  // were drawn once more, as rings one within the other. Each road keeps one side.
  _oneWay() {
    const { px, own, next, group, across: A, dirX, dirZ, done } = this, seen = (this.seen ||= new Uint8Array(SIDE * SIDE)).fill(0), road = (k) => (own[k] > -FAR ? -1 : group[k]);
    // (on the asphalt and just beside it: not over the grass from one arm of a bend to the other)
    for (let k = 0; k < SIDE * SIDE; k++) if (!px[k * 4 + 3] || next[k] > 8) seen[k] = 1;
    for (let s = 0; s < SIDE * SIDE; s++) {
      if (seen[s]) continue;
      let all = 0, back = 0;
      seen[s] = 1;
      done[all++] = s;
      for (let j = 0; j < all; j++) {
        const k = done[j], i = k % SIDE, r = road(k);
        for (let w = 0; w < 4; w++) {
          const o = w === 0 ? (i > 0 ? k - 1 : -1) : w === 1 ? (i < SIDE - 1 ? k + 1 : -1) : w === 2 ? k - SIDE : k + SIDE;
          if (o < 0 || o >= SIDE * SIDE || seen[o] || road(o) !== r) continue;
          // (only from one point to the next of the same road)
          const t = this._joined(k, o);
          if (!t) continue;
          seen[o] = 1;
          done[all++] = o;
          if (t < 0) {
            back++;
            A[o] = -A[o];
            dirX[o] = -dirX[o];
            dirZ[o] = -dirZ[o];
          }
        }
      }
      // (it goes the way of most of it, wherever this began)
      if (back * 2 > all) for (let j = 0; j < all; j++) (A[done[j]] *= -1), (dirX[done[j]] *= -1), (dirZ[done[j]] *= -1);
    }
  }

  // Do the tracks go on from one point of the map to the next? 1: yes, -1: yes, but one of the two
  // counts from the other side, 0: no. (The two arms of a hairpin go opposite ways, two roads that
  // part go the same way: there it is no. Of two laps one may lie a metre or two beside the other.)
  _joined(k, o) {
    const { across: A, dirX, dirZ, lap } = this, c = dirX[k] * dirX[o] + dirZ[k] * dirZ[o], t = c < 0 ? -1 : 1;
    return Math.abs(c) > 0.3 && Math.abs(t * A[o] - A[k]) < (Math.abs(lap[k] - lap[o]) > LAP ? 2 : 1.3) ? t : 0;
  }

  // Where one road gives way to another from one point to the next, no track of either; they
  // come back over two metres.
  _parted() {
    const { px, own, group, across: A, next: f } = this, N = SIDE * SIDE, cut = (k, o) => {
      if (f[k] > 1 && f[o] > 1) return;
      const a = k * 4, b = o * 4, ride = own[k] > -FAR; // (the one that is ridden)
      if (Math.abs(A[k] - A[o]) > 1.5 || ride !== own[o] > -FAR || (!ride && group[k] !== group[o]) || !this._joined(k, o) || Math.abs(px[a + 1] - px[b + 1]) > 300 || px[a + 3] !== px[b + 3]) {
        if (f[k] <= 1) f[k] = 0;
        if (f[o] <= 1) f[o] = 0;
      }
    };
    for (let k = 0; k < N; k++) {
      if (k % SIDE < SIDE - 1) cut(k, k + 1);
      if (k + SIDE < N) cut(k, k + SIDE);
    }
    const less = (k, o) => f[k] <= 1 && f[o] + 0.5 < f[k] && (f[k] = f[o] + 0.5);
    for (let k = SIDE + 1; k < N; k++) less(k, k - 1), less(k, k - SIDE);
    for (let k = N - SIDE - 2; k >= 0; k--) less(k, k + 1), less(k, k + SIDE);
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
    u.uCam.value.set(P[10], P[14], scene.samples ? 1 : 0, camera.far);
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
    for (const o of [this.over, this.small, this.route, this.edge, this.strips.geometry, this.pane.geometry]) o.dispose();
    this.mats = null;
  }
}
