// A film: each of its pictures as fine as the graphics card can make it, at its
// own pace. The landscape is drawn several times for every one of them, moved
// each time by a part of a pixel, and the drawings are put together: leaves,
// grass and railings are as fine as in a photograph, and do not flicker from one
// picture to the next. Nothing is taken from the pictures before (on a film
// they may be metres apart): the first one is as clean as the hundredth.
//
//   const film = await openFilm(box, path, { w, h, ... })
//   film.go(state, { dt }) the rider and the landscape, there and complete
//   film.picture(dt)       one picture, put together on the graphics card
//   film.bytes()           the same, as a video wants it (see NV12 below)
//   film.close()
import * as THREE from 'three';
import { World, worldsGone } from './world.js';
import { FINE } from './weather.js';
import { reversed } from './temporal.js';
import { steady } from './twospeed.js';
import { preloadTrees } from './trees3d.js';
import { preloadGround } from './ground.js';
import { preloadRider } from './rider.js';
import { forgetPhotos, photosThere } from './photomats.js';
import { GRAIN } from './effects.js';

const EDGE = 8; // (pixels of the landscape drawn around the picture)
const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// One drawing more: the light of each pixel, where it falls in the picture.
const ADD = `
uniform highp sampler2D tMap;
uniform ivec2 uAt;
uniform float uShare;
void main() { gl_FragColor = vec4(sRGBTransferEOTF(vec4(clamp(texelFetch(tMap, ivec2(gl_FragCoord.xy) + uAt, 0).rgb, 0.0, 1.0), 1.0)).rgb * uShare, uShare); }`;

// The picture that is finished: a little sharpened (like the one of the screen,
// see pipeline.js), the figures over it.
const DONE = `
uniform highp sampler2D tSum;
uniform sampler2D tOver;
uniform float uSharp;
uniform vec2 uGrain; // (that of the effects: how much, which one)
#ifdef CODED
#define CODE(c) (c)
#else
#define CODE(c) sRGBTransferOETF(vec4(c, 1.0)).rgb
#endif
${GRAIN}
vec3 at(ivec2 p) { return CODE(texelFetch(tSum, clamp(p, ivec2(0), textureSize(tSum, 0) - 1), 0).rgb); }
vec3 done(ivec2 p) {
  vec3 e = at(p), a = at(p + ivec2(0, -1)), b = at(p + ivec2(-1, 0)), c = at(p + ivec2(1, 0)), d = at(p + ivec2(0, 1));
  vec3 lo = min(e, min(min(a, b), min(c, d))), hi = max(e, max(max(a, b), max(c, d)));
  vec3 k = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, 1e-3), 0.0, 1.0)) * -uSharp;
  vec4 o = texelFetch(tOver, clamp(p, ivec2(0), textureSize(tOver, 0) - 1), 0);
  e = clamp(((a + b + c + d) * k + e) / (1.0 + 4.0 * k), 0.0, 1.0);
  if (uGrain.x > 0.0) e = fxGrain(e, vec2(p), uGrain.x, uGrain.y);
  return e * (1.0 - o.a) + o.rgb;
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

// As a video keeps it (NV12, BT.709, 16 to 235): the light of each pixel, then
// the colours of the squares of four, four bytes in each pixel of this target,
// the top line first. Done here, the colours of the file are those of the screen
// whatever the encoder; and there is a third as much to read back.
const NV12 = `
${DONE}
uniform ivec2 uSize;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec4 v = vec4(0.0);
  if (q.y < uSize.y) {
    for (int k = 0; k < 4; k++) {
      ivec2 p = ivec2(q.x * 4 + k, uSize.y - 1 - q.y);
      // (a grain of half a step, or a clear sky would show its steps)
      v[k] = 16.0 + 219.0 * dot(done(p), LUMA) + (ign(vec2(p)) - 0.5) * 0.9;
    }
  } else {
    int y = uSize.y - 1 - 2 * (q.y - uSize.y);
    for (int k = 0; k < 2; k++) {
      // (they stand on the even columns, half-way between two lines)
      int x = q.x * 4 + k * 2;
      vec3 c = vec3(0.0);
      for (int j = 0; j < 2; j++) c += done(ivec2(x, y - j)) * 0.25 + (done(ivec2(max(x - 1, 0), y - j)) + done(ivec2(x + 1, y - j))) * 0.125;
      float l = dot(c, LUMA);
      v[k * 2] = 128.0 + 224.0 * (c.b - l) / 1.8556;
      v[k * 2 + 1] = 128.0 + 224.0 * (c.r - l) / 1.5748;
    }
  }
  gl_FragColor = clamp(v, 1.0, 254.0) / 255.0;
}`;

// With less of its finest details (a file that has to stay small, see
// export/video.js): each pixel with those around it, uWide pixels away.
const SOFT = `
uniform highp sampler2D tSum;
uniform float uWide;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), most = textureSize(tSum, 0) - 1;
  vec4 sum = vec4(0.0);
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    float k = exp(-float(x * x + y * y) / (2.0 * uWide * uWide));
    sum += vec4(texelFetch(tSum, clamp(p + ivec2(x, y), ivec2(0), most), 0).rgb, 1.0) * k;
  }
  gl_FragColor = vec4(sum.rgb / sum.a, 1.0);
}`;
const WIDE = [0, 0.7, 1.1, 1.7];

// A smaller one, to be looked at meanwhile.
const LOOK = `
varying vec2 vUv;
uniform highp sampler2D tSum;
uniform sampler2D tOver;
void main() {
  vec4 o = texture2D(tOver, vUv);
  vec3 c = texture2D(tSum, vUv).rgb;
#ifndef CODED
  c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
#endif
  gl_FragColor = vec4(c * (1.0 - o.a) + o.rgb, 1.0);
}`;

const part = (x) => x - Math.floor(x);
// (a bell curve: how far from the middle, for a share u of it on the left)
const bell = (u) => {
  const x = 2 * u - 1, l = Math.log(1 - x * x), t = 4.3307 + l / 2;
  return Math.SQRT2 * Math.sign(x) * Math.sqrt(Math.sqrt(t * t - l / 0.147) - t);
};
// How each of the n drawings of a picture is moved, the same way in all of them.
// By a part of a pixel (soft: how wide the bell is; pixels overlap a little, so
// that an edge that goes by does not jump from one to the next), and by whole
// pixels: the grain of the shadows and of the corners belongs to the pixels of a
// drawing; falling n times elsewhere, in even steps, it goes. So does the lattice
// that a graphics card makes of leaves half seen through (one pixel out of two):
// each drawing stands on another square of it.
const SQUARE = [[0, 0], [1, 0], [1, 1], [0, 1]];
export function moves(n, soft) {
  if (n < 2) return [{ x: 0, y: 0, dx: 0, dy: 0 }];
  const rank = (g) => {
    const v = Array.from({ length: n }, (_, i) => part(0.5 + i * g));
    return v.map((a) => v.filter((b) => b < a).length);
  };
  const X = rank(0.7548776662466927), Y = rank(0.5698402909980532), G = rank(0.6180339887498949), used = new Set(), R = EDGE - 2;
  return X.map((k, i) => {
    const a = SQUARE[i % 4], b = SQUARE[(i >> 2) % 4], every = n > 8 ? 4 : 2;
    let best = null, least = 9;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        if (used.has(dx * 99 + dy) || (dx - a[0] - 2 * b[0]) % every || (dy - a[1] - 2 * b[1]) % every) continue;
        const far = Math.abs(part(52.9829189 * (0.06711056 * dx + 0.00583715 * dy) - G[i] / n + 0.5) - 0.5) + 0.0004 * (Math.abs(dx) + Math.abs(dy));
        if (far < least) [least, best] = [far, [dx, dy]];
      }
    }
    used.add(best[0] * 99 + best[1]);
    return { x: bell((k + 0.5) / n) * soft, y: bell((Y[i] + 0.5) / n) * soft, dx: best[0], dy: best[1] };
  });
}

export class Film {
  // world: one that nothing else draws; w, h: size of the film; draws: how many
  // drawings there are in a picture; game: drawn as the game does, each picture
  // with what the last ones already hold; ahead: a picture is drawn while the last one is
  // read back
  constructor(world, { w, h, draws = 8, game = false, ahead = false }) {
    Object.assign(this, { world, w, h, game, ahead });
    const r = world.renderer, pipe = world.pipe;
    // the canvas of the world only shows how it goes
    const k = 2 ** Math.ceil(Math.log2(Math.max(w, h) / 1000));
    world.exportSize = [w, h];
    r.setPixelRatio(1);
    r.setSize(Math.round(w / k), Math.round(h / k), false);
    world.camera.aspect = w / h;
    world.camera.updateProjectionMatrix();
    if (game) pipe.setSize(w, h, 1);
    else pipe.setSize(w + 2 * EDGE, h + 2 * EDGE, 1);
    const target = (W, H, type, filter = THREE.NearestFilter) => new THREE.WebGLRenderTarget(W, H, { type, depthBuffer: false, minFilter: filter, magFilter: filter, generateMipmaps: false });
    // (what is shown of a drawing keeps all its shades until they are together)
    let ldr = pipe.ldr;
    if (!game) {
      ldr = target(pipe.ldr.width, pipe.ldr.height, THREE.HalfFloatType, THREE.LinearFilter);
      pipe.ldr.dispose();
      pipe.ldr = ldr;
      pipe.mats.sharp.uniforms.tMap.value = ldr.texture;
    }
    this.sum = target(w, h, game ? THREE.UnsignedByteType : THREE.HalfFloatType, THREE.LinearFilter);
    if (game) pipe.screen = this.sum;
    this.out = target(w / 4, h * 1.5, THREE.UnsignedByteType);
    // (one more than those on their way: the video copies it before the next)
    this.data = Array.from({ length: ahead ? 3 : 1 }, () => new Uint8Array(w * h * 1.5));
    this.turn = 0;
    this.sent = []; // (what the graphics card has not drawn yet)
    // the figures, drawn by the page
    this.sheet = document.createElement('canvas');
    this.sheet.width = w;
    this.sheet.height = h;
    this.over = new THREE.CanvasTexture(this.sheet);
    this.over.premultiplyAlpha = true;
    this.over.generateMipmaps = false;
    this.over.minFilter = this.over.magFilter = THREE.LinearFilter;
    const v = (value) => ({ value }), sum = v(this.sum.texture), over = v(this.over);
    const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines: game ? { CODED: 1 } : {}, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    this.mats = {
      add: mat(ADD, { tMap: v(ldr.texture), uAt: v(new THREE.Vector2()), uShare: v(1) }),
      nv12: mat(NV12, { tSum: sum, tOver: over, uSharp: v(0.2), uGrain: v([0, 0]), uSize: v([w, h]) }),
      look: mat(LOOK, { tSum: sum, tOver: over }),
      soft: mat(SOFT, { tSum: sum, uWide: v(1) }),
    };
    for (const k in this.mats) this.mats[k].name = 'film ' + k;
    Object.assign(this.mats.add, { blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.set(draws);
  }

  // n drawings in each picture from now on
  set(n) {
    const samples = this.pipe.scene.samples;
    this.draws = n;
    this.moves = moves(n, samples ? 0.28 : 0.4);
    // (the textures are read finer: as much as n points of a pixel can show)
    this.finer = n < 2 ? 1 : Math.max(0.5, n ** -0.5 * 1.15);
    // (as in the game: what is put together from several drawings is softer)
    this.mats.nv12.uniforms.uSharp.value = n < 2 ? 0.16 : 0.2;
    this.grain = samples ? 0 : 1;
    if (this.game) this.mats.nv12.uniforms.uSharp.value = 0; // (it is already)
  }

  // k: 0 (all the details) to 3
  soften(k) {
    if (k && !this.smooth) this.smooth = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    this.mats.soft.uniforms.uWide.value = WIDE[k] || 1;
    this.mats.nv12.uniforms.tSum = { value: (k ? this.smooth : this.sum).texture };
    this.softer = k;
  }

  get pipe() {
    return this.world.pipe;
  }

  get lost() {
    return !this.world.renderer || this.world.lost || this.world.renderer.getContext().isContextLost();
  }

  // The rider and the eye move on by dt seconds (ride: as many of the ride, more
  // of them when the film goes faster; time: of the wind and of the clouds), then
  // the landscape there is made, all of it, with its photographs.
  async go(state, { dt, ride = dt, jump = false, time = null }) {
    const W = this.world;
    if (time !== null) W.time = time - Math.min(dt, 0.25);
    W.setState(state.s, state.speed, state.cadence, state.power, state.hr, state.t);
    if (state.day) W.setDay(state.day, true);
    await W.seasonJob;
    if (jump) W.snap();
    W.update(dt, { sync: true, ride });
    if (W.ghosts && state.ghosts) {
      if (state.opacity != null) W.ghosts.opacity = state.opacity;
      W.ghosts.move(state.ghosts, dt);
    }
    await W.terrain.whenDraped();
    if (W.packer) W.packer.update(4); // (the photographs that came, compressed)
  }

  // dt: seconds since the last picture (null: a jump, the eye is used to the
  // light at once); over(): it is given up. Returns false then.
  async picture(dt, over = () => false) {
    const W = this.world, r = W.renderer, { pipe, w, h } = this, { scene, camera, sun, sunDir } = W, gl = r.getContext();
    if (this.game) {
      W.render();
      this.sent.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
      gl.flush();
      await this._drawn(1);
      return !over() && !gl.isContextLost();
    }
    if (r.capabilities.reversedDepthBuffer) reversed(camera);
    r.info.reset();
    camera.updateMatrixWorld();
    // what is the same for all the drawings: the trees, the light in each place,
    // the shadows, the ground from above, the mirror of the lakes
    W.terrain.lod(camera);
    if (W._light) W._light(camera, true);
    if (sun.castShadow) {
      steady(sun, sunDir);
      sun.shadow.autoUpdate = false;
      sun.shadow.needsUpdate = true;
    }
    W._shades();
    W._around(camera);
    if (W.meadow) W.meadow.update(r, camera); // (the second of its two maps)
    const P = camera.projectionMatrix, plain = P.clone(), back = camera.projectionMatrixInverse.clone(), FW = w + 2 * EDGE, FH = h + 2 * EDGE, add = this.mats.add, n = this.moves.length;
    add.uniforms.uShare.value = 1 / n;
    for (let i = 0; i < n; i++) {
      const m = this.moves[i], auto = r.autoClear;
      P.elements[0] *= w / FW;
      P.elements[5] *= h / FH;
      P.elements[8] = (P.elements[8] * w - 2 * (m.x + m.dx)) / FW;
      P.elements[9] = (P.elements[9] * h - 2 * (m.y + m.dy)) / FH;
      camera.projectionMatrixInverse.copy(P).invert();
      FINE.value.set(this.finer, Math.log2(this.finer), (i * 0.6180339887498949) % 1, this.grain + pipe.tells);
      r.setRenderTarget(pipe.scene);
      r.render(scene, camera);
      FINE.value.set(1, 0, 0, 0);
      r.autoClear = false;
      pipe._passes(camera, sunDir, i ? 0 : dt, 0);
      const done = pipe.more.whole(camera); // (the same with its effects, or itself)
      if (W.ghosts) W.ghosts.over(camera, !i, done);
      if (pipe.weather) pipe.weather.fall(camera, done, pipe.scene, [1, 1]);
      add.uniforms.tMap.value = done.texture;
      add.uniforms.uAt.value.set(EDGE + m.dx, EDGE + m.dy);
      add.blending = i ? THREE.CustomBlending : THREE.NoBlending;
      pipe._pass(add, this.sum);
      r.autoClear = auto;
      P.copy(plain);
      camera.projectionMatrixInverse.copy(back);
      // (the graphics card has one more to do while it draws one, never a long
      // list: the computer stays usable, and the film can be given up)
      this.sent.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
      gl.flush();
      await this._drawn(1);
      if (over() || gl.isContextLost()) return false;
    }
    W._dt = 0;
    this.mats.nv12.uniforms.uGrain.value = pipe.more.grain(); // (after it is sharpened)
    return true;
  }

  // Until the graphics card has at most `left` drawings to do.
  async _drawn(left = 0) {
    const gl = this.world.renderer.getContext(), { sent } = this;
    while (sent.length > left) {
      if (gl.isContextLost() || !sent[0] || gl.clientWaitSync(sent[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(sent.shift());
      else await new Promise((r) => setTimeout(r, 1));
    }
  }

  // The figures, in their own picture. draw(ctx, w, h)
  write(draw) {
    const ctx = this.sheet.getContext('2d');
    ctx.clearRect(0, 0, this.w, this.h);
    draw(ctx, this.w, this.h);
    this.over.needsUpdate = true;
  }

  // On the canvas of the world, smaller.
  show() {
    const r = this.world.renderer, auto = r.autoClear;
    r.autoClear = false;
    this.pipe._pass(this.mats.look, null);
    r.autoClear = auto;
  }

  // What goes to the video (the same bytes are used again for the next one, or
  // for the third one after it when some are read ahead).
  async bytes() {
    const r = this.world.renderer, auto = r.autoClear;
    r.autoClear = false;
    if (this.softer) this.pipe._pass(this.mats.soft, this.smooth);
    this.pipe._pass(this.mats.nv12, this.out);
    r.autoClear = auto;
    r.setRenderTarget(null);
    const data = this.data[this.turn++ % this.data.length];
    await r.readRenderTargetPixelsAsync(this.out, 0, 0, this.out.width, this.out.height, data);
    return data;
  }

  close() {
    for (const t of [this.sum, this.out, this.over, ...Object.values(this.mats)]) t.dispose();
    if (this.smooth) this.smooth.dispose();
    this.data = [];
    if (this.pipe && this.pipe.screen) this.pipe.screen = null;
    this.sheet.width = this.sheet.height = 0;
    return this.world.release();
  }
}

// Without the passes of pipeline.js (an old graphics card): the picture of the
// canvas, as the game shows it.
class Plain {
  constructor(world, { w, h }) {
    Object.assign(this, { world, w, h, draws: 1 });
    world.beginExport(w, h);
    this.sheet = document.createElement('canvas');
    this.sheet.width = w;
    this.sheet.height = h;
  }

  get lost() {
    return !this.world.renderer || this.world.lost || this.world.renderer.getContext().isContextLost();
  }

  async picture() {
    this.world.render();
    const ctx = this.sheet.getContext('2d', { alpha: false });
    ctx.drawImage(this.world.canvas, 0, 0);
    this.draw(ctx, this.w, this.h);
    return true;
  }

  write(draw) {
    this.draw = draw;
  }

  set() {}
  async bytes() {
    return this.sheet;
  }

  close() {
    this.sheet.width = this.sheet.height = 0;
    return this.world.release();
  }
}
Plain.prototype.go = Film.prototype.go;

// The landscapes a film can be made in: the finest one, whatever the quality of
// the game; the same for a computer short of memory (it ends a little nearer; a
// pixel has no samples of its own: more drawings make up for them; smaller maps
// for the shadows); the one of the game, when the graphics card holds nothing
// else.
export const LANDS = {
  best: () => ({ quality: 'high', film: { samples: 4 } }),
  light: () => ({ quality: 'high', film: { samples: 0, shadowSize: 2048, radius: 1250 } }),
  game: (quality) => ({ quality }),
};
// A film made quickly: the landscape of the medium quality and one drawing for
// each picture, as the game does it.
const EXPRESS = { quality: 'medium' };
// How much of the size of the film the landscape is drawn in, at least: what is
// missing comes from the pictures before, as in the game (there is less of it in
// them when the film goes much faster than the ride). EACH: ms for a picture.
const small = (speed) => (speed > 2 ? 0.82 : 0.67), EACH = 30;

// Its world, ready for the first picture. land: one of LANDS; quality: of the
// game; first: state of the rider; quick: one drawing for each picture (or as
// few as it takes); pace: milliseconds of drawing it may take; ghosts: what those
// of other passages wear (see ghosts.js); say(k, what), stopped(): as for
// World.prepare().
// express: each picture drawn once, as in the game; speed: how many times faster
// than the ride the film goes.
export async function openFilm(box, path, { land, quality, first, w, h, quick, express, speed = 1, pace = 600, ghosts, say, stopped, ...opts }) {
  const what = express ? EXPRESS : LANDS[land](quality), game = !!express;
  await Promise.all([preloadTrees(), preloadGround(what.quality, path.route), preloadRider(what.quality, opts.colors && opts.colors.model)]);
  forgetPhotos(); // (those of the game)
  const all = { ...opts, day: first.day, ...what, temporal: game, wait: true }, made = World.make ? 0.08 : 0;
  const world = made ? await World.make(box, path, all, (k) => say(made * k, 'Construction du décor'), stopped) : new World(box, path, all);
  try {
    if (stopped()) throw new Error('given up');
    const near = world.terrain.near;
    if (!express && land === 'best' && near) {
      // (nobody waits for the next picture: twice as many trees in 3D, with all
      // their leaves further away; beyond, their pictures are as fine)
      near.all = { triangles: near.triangles * 1.9, shade: Math.round(near.shade * 1.9), r: [near.r[0] * 1.6, near.r[1], near.r[2] * 1.6] };
      near.thin(1);
    }
    world.setState(first.s, first.speed, first.cadence, first.power, first.hr, first.t);
    await world.prepare((k, what) => say(made + (0.88 - made) * k, what), stopped);
    const lost = () => !world.renderer || world.lost || world.renderer.getContext().isContextLost();
    // all of the landscape, up to where it ends, a slice at a time
    const p = world.path.sample(world.s), R = world.q.radius, end = performance.now() + 60000;
    for (let k = 0; k < 1 && !stopped() && !lost() && performance.now() < end; ) {
      world.terrain.update(p.x, p.z, 20);
      k = world.terrain.share(p.x, p.z, R);
      say(0.88 + 0.08 * k, `Construction du décor au loin ${Math.round(k * 100)} %`);
      await new Promise((r) => setTimeout(r, 0));
    }
    await photosThere(stopped);
    if (ghosts && ghosts.length && !stopped()) await world.setGhosts(ghosts);
    if (lost()) throw new Error('graphics card lost');
    const film = world.pipe ? new Film(world, { w, h, draws: express ? 1 : 2, game: game && !!world.two, ahead: !!express }) : new Plain(world, { w, h });
    if (film.game && !stopped()) {
      // (every second picture has a new landscape, the rider is in all of them)
      world.two.turns = 2;
      say(0.97, 'Premières images');
      await film.go(first, { dt: 0, jump: true });
      for (let i = 0; i < 9; i++) {
        if (i === 1) await film._drawn();
        const t = i === 1 ? performance.now() : film.each;
        film.each = i ? t : 0;
        if (i) await film.go({ ...first, s: first.s + (i * first.speed) / 30 }, { dt: 1 / 30 });
        await film.picture();
      }
      await film._drawn();
      film.each = (performance.now() - film.each) / 8;
      if (film.each > EACH) world.pipe.setSize(w, h, Math.max(small(speed), Math.sqrt(EACH / film.each)));
    } else if (express) {
      // (nothing to choose)
    } else if (world.pipe && !stopped()) {
      // how long one drawing takes here: each picture has as many as `pace` (ms) allows,
      // the same number in all of them (four are fine already, and more than
      // eight are not seen once in the video)
      const [least, most] = world.pipe.scene.samples ? (quick ? [1, 1] : [pace < 300 ? 2 : 4, 8]) : quick ? [4, 4] : [8, 12];
      for (let i = 0; i < 2; i++) {
        say(0.97 + 0.01 * i, 'Premières images');
        await film.go(first, { dt: 0, jump: true });
        const t = performance.now();
        await film.picture(null, stopped);
        await film._drawn();
        film.each = (performance.now() - t) / 2;
      }
      const n = Math.max(least, Math.min(most, Math.floor(pace / film.each)));
      film.set(n < 4 ? n : n - (n % 4)); // (see SQUARE)
    }
    if (film.lost) throw new Error('graphics card lost');
    say(1, 'C’est prêt');
    return film;
  } catch (e) {
    world.release();
    await worldsGone();
    throw e;
  }
}
