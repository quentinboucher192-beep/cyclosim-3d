// The sharp shadows around the rider. All of their map at once was the dearest
// moment of a picture (the leaves of a wood cover it four times over, each point
// of them read in a photograph): here it is drawn a band at each picture of the
// screen, beside the one that is shown, which it takes the place of once it is
// whole. A new one is begun when the rider has gone on or the leaves have moved.
//
//   const near = new NearShade(world);   near.enter();  …  near.leave();
//   near.begin(all)    another map, from where the sun is held now (all: at once)
//   near.next()        before each go of the landscape (first: its first go)
import * as THREE from 'three';
import { SUN_DIR } from './light.js';
import { WEATHER } from './weather.js';
import { shadeMap, toGrid } from './landshade.js';

const BANDS = 4;
// in a picture of fewer pixels (or a lighter landscape): the same size of pixel on
// the ground, but no further than it can tell from the wide shadows (half, m; size)
const LESS = [28, 2816], FEWER = 0.8;

export class NearShade {
  constructor(world) {
    this.world = world;
    this.whole = [world.sun.shadow.camera.right, world.sun.shadow.mapSize.x];
    this.back = null; // the map being drawn
    this.k = -1; // its next band (-1: none is being drawn)
    this.n = 1; // in so many
    this.done = false; // it is whole, and not shown yet
    this.armed = false;
    this.at = new THREE.Vector3();
    this.turn = new THREE.Quaternion();
    this.half = 0;
    this.time = 0;
    this.matrix = new THREE.Matrix4();
    this.sides = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    // The engine draws a shadow map at the start of a picture, when it knows the
    // lights and the programs: that is where a band is drawn too.
    const map = world.renderer.shadowMap, draw = map.render;
    // (the tiles that the picture does not see are hidden by then: each map has its own)
    const { terrain } = world;
    terrain.apart = true;
    map.render = (lights, scene, camera) => {
      const all = scene === world.scene;
      if (this.armed && all) this._band((l) => {
        terrain.only(this.sides);
        draw.call(map, l, scene, camera);
      });
      if (all && (map.autoUpdate || map.needsUpdate) && lights.some((l) => l.shadow.autoUpdate || l.shadow.needsUpdate)) terrain._unhide();
      draw.call(map, lights, scene, camera);
    };
  }

  enter() {
    this.world.sun.shadow.autoUpdate = false;
    this.k = -1;
    this.done = false;
  }

  // (as three.js has it: all of it, at each picture)
  leave() {
    const { sun } = this.world, s = sun.shadow;
    this.k = -1;
    this.done = this.armed = false;
    if (this.back) this._drop(this.back);
    this.back = null;
    if (s.map.width !== this.whole[1]) {
      this._drop(s.map);
      s.map = shadeMap(this.world.renderer, this.whole[1], this.whole[1]);
    }
    s.mapSize.set(s.map.width, s.map.height);
    this._box(s.camera, this.whole[0]);
    s.autoUpdate = true;
  }

  get busy() {
    return this.k >= 0 || this.done;
  }

  begin(all) {
    const { world: W } = this, { sun, terrain, q, renderer } = W, s = sun.shadow, [half, size] = this.whole[1] > LESS[1] && (W.light > 0 || W.pipe.scale < FEWER) ? LESS : this.whole;
    if (this.back && this.back.width !== size) {
      this._drop(this.back);
      this.back = null;
    }
    this.back = this.back || shadeMap(renderer, size, size);
    this.back.scissorTest = true;
    // (by whole pixels: the edges of the shadows stay where they are)
    const c = toGrid(this._c = (this._c || new THREE.Vector3()).copy(sun.target.position), (2 * half) / size), cam = s.camera;
    this.half = half;
    this.at.copy(c).addScaledVector(SUN_DIR, 200);
    this._box(cam, half);
    cam.position.copy(this.at);
    cam.lookAt(c);
    this.turn.copy(cam.quaternion);
    this._pose(cam);
    s._updateMatrix(cam, this.matrix, this.sides);
    this.time = WEATHER.uWindTime.value;
    if (terrain.crowd && q.shadows) terrain.crowd.shade(0, c.x, c.y, c.z, half, 10);
    this.k = 0;
    this.n = all ? 1 : BANDS;
    this.done = false;
  }

  // first: the first go of a landscape, which is seen in one light from its first
  // go to its last: the new map waits for it.
  next(first) {
    if (first && this.done) this._show();
    this.armed = this.k >= 0;
    this.first = first;
  }

  // One band of it, with what draws a shadow map.
  _band(draw) {
    const { world: W, back, k, n } = this, s = W.sun.shadow, cam = s.camera, N = back.width, y0 = Math.floor((k * N) / n), y1 = Math.floor(((k + 1) * N) / n), map = W.renderer.shadowMap, color = W.renderer.state.buffers.color;
    const old = { map: s.map, matrix: s.matrix, frustum: s._frustum, w: s.mapSize.x, more: map.needsUpdate, time: WEATHER.uWindTime.value };
    this.armed = false;
    back.scissor.set(0, y0, N, y1 - y0);
    this._box(cam, this.half);
    cam.position.copy(this.at);
    cam.quaternion.copy(this.turn);
    this._pose(cam);
    // (only what is in this band: seen as if it were all of the map)
    const a = (2 * y0) / N - 1, b = (2 * y1) / N - 1, P = this._m.set(1, 0, 0, 0, 0, 2 / (b - a), 0, -(a + b) / (b - a), 0, 0, 1, 0, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    this.sides.setFromProjectionMatrix(P, cam.coordinateSystem, cam.reversedDepth);
    Object.assign(s, { map: back, matrix: this.matrix, _frustum: this.sides, needsUpdate: true, updateMatrices: () => {} });
    s.mapSize.set(N, N);
    WEATHER.uWindTime.value = this.time; // (the same leaves in all its bands)
    map.needsUpdate = true;
    // (only its depths are read)
    color.setMask(false);
    color.setLocked(true);
    try {
      draw([W.sun]);
    } finally {
      color.setLocked(false);
      color.setMask(true);
      delete s.updateMatrices;
      Object.assign(s, { map: old.map, matrix: old.matrix, _frustum: old.frustum, needsUpdate: false });
      s.mapSize.set(old.w, old.w);
      WEATHER.uWindTime.value = old.time;
      map.needsUpdate = old.more;
    }
    this.k++;
    if (this.k < n) return;
    this.k = -1;
    this.done = true;
    if (this.first) this._show();
  }

  _show() {
    const s = this.world.sun.shadow, was = s.map;
    s.map = this.back;
    s.map.scissorTest = false;
    s.mapSize.set(s.map.width, s.map.height);
    s.matrix.copy(this.matrix);
    this.back = was;
    this.done = false;
  }

  _box(c, half) {
    if (c.right === half) return;
    Object.assign(c, { left: -half, right: half, top: half, bottom: -half });
    c.updateProjectionMatrix();
  }

  _pose(c) {
    c.updateMatrixWorld(true);
  }

  _drop(t) {
    t.depthTexture.dispose();
    t.dispose();
  }

  dispose() {
    if (this.back) this._drop(this.back);
    this.back = null;
    this.armed = false;
  }
}
