// The shadows of the landscape, kept from one picture to the next. The sun does
// not move, nor do the houses and the trees: their shadows are drawn once, seen
// from the sun, in a map. Further on they are drawn again, a few objects in each
// picture, beside the ones that are shown, which they then take the place of: no
// picture waits for them.
//
//   const land = new LandShade(world);
//                      for a modest graphics card: all the shadows there are, in
//                      two views (how they are read: landlight.js)
//   const land = new LandShade(world, light);
//                      those of this light only, the far one of the two suns
//                      (see world.js): its map is never drawn all at once
//   land.step(camera, all);   before each picture of the landscape, from where
//                             the eye will be. all: at once (a jump, a film)
import * as THREE from 'three';
import { SUN_DIR, whenSun } from './light.js';
import { WEATHER } from './weather.js';
import { TREE, sunTrees } from './treepool.js';
import { LAND, GROUND, PART, PARTS, WIDE_DEPTH, noLand } from './landlight.js';
import { shadeAt } from './shadows.js';

// The sharp view, then the wide one: half the metres it covers, how far ahead
// of the eye its middle is, how far that may be from where it should, half its
// depth.
const VIEWS = [
  { half: 44, ahead: 26, late: 10, deep: 180 },
  { half: 190, ahead: 100, late: 38, deep: WIDE_DEPTH / 2 },
];
const FAR = { ahead: 0.5, late: 40, deep: 600 }; // (the far sun: ahead by a part of what it covers)
const TREES = 420, CORNERS = 40000, MESHES = 8; // at most in one picture
const BANDS = 2; // (the sun on the ground: in so many pictures)
const CROWN = 9, TALL = 27; // (m) no tree is larger
const STONES = new Set(['st', 'rk', 'street']); // (what gives a shadow without having been told: by the tag of its material)
const CALM = 0.6; // (s) new houses and trees: once nothing more has come for so long

// the axes of the maps
const X = new THREE.Vector3(), Y = new THREE.Vector3();
whenSun(() => Y.crossVectors(SUN_DIR, X.set(SUN_DIR.z, 0, -SUN_DIR.x).normalize()));
const ONE = new THREE.Matrix4();
// a place, moved by less than a pixel (cell: its size, m) to the whole pixels
// of a map seen from the sun: the edges of the shadows do not move
export function toGrid(v, cell) {
  for (const a of [X, Y]) {
    const d = v.dot(a);
    v.addScaledVector(a, Math.round(d / cell) * cell - d);
  }
  return v;
}

// A shadow map: depths in 2 bytes, read with the comparison of the card.
// Colours only when they are asked for (see the ground, below): a third of its
// memory, that nothing reads. (Those that three.js makes take 8 bytes a pixel.)
// Nothing in it yet: all in the sun.
export function shadeMap(renderer, w, h, format = null, filter = THREE.NearestFilter) {
  const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedShortType), old = renderer.getRenderTarget();
  depthTexture.compareFunction = renderer.capabilities.reversedDepthBuffer ? THREE.GreaterEqualCompare : THREE.LessEqualCompare;
  depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
  const t = new THREE.WebGLRenderTarget(w, h, { depthTexture, format: format || THREE.RedFormat, generateMipmaps: false, minFilter: filter, magFilter: filter });
  renderer.setRenderTarget(t);
  if (!format) {
    // (three.js cannot make a target without any)
    const gl = renderer.getContext();
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.deleteTexture(renderer.properties.get(t.texture).__webglTexture);
  }
  renderer.clear(false, true, false);
  renderer.setRenderTarget(old);
  return t;
}

// Sun between the leaves. In the pictures of the trees a crown is as closed as
// a wall, and so was its shade. Holes of 20 to 60 cm, a sixth of the leaves,
// always the same ones for a tree: under one crown there are flecks of sun on
// the road, under three hardly any. (m: the material that draws the pictures
// seen from the sun, before its program is made)
const HOLES = 0.30; // (pictures of trees that are more open need fewer: 0.30)
function between(m) {
  if (m.userData.holes) return;
  m.userData.holes = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.fragmentShader = `varying vec3 vTreeTint;
float holeAt(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float holeIn(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f *= f * (3.0 - 2.0 * f);
  return mix(mix(holeAt(i), holeAt(i + vec2(1.0, 0.0)), f.x), mix(holeAt(i + vec2(0.0, 1.0)), holeAt(i + 1.0), f.x), f.y);
}
` + sh.fragmentShader.replace('#include <alphatest_fragment>', `if (diffuseColor.g > 1.04 * max(diffuseColor.r, diffuseColor.b)) {
    vec2 p = vMapUv * vec2(98.0, 39.0) + floor(vTreeTint.xy * 64.0 + 0.5);
    if (0.6 * holeIn(p) + 0.4 * holeIn(p * 2.3 + 5.0) < ${HOLES}) discard;
  }
  #include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => key + '|holes';
}

export class LandShade {
  constructor(world, light = null) {
    this.world = world;
    this.light = light;
    const { renderer } = world, rev = renderer.capabilities.reversedDepthBuffer, size = (this.size = light ? light.shadow.mapSize.x : PART);
    // (the parts of one map, or a map for each part)
    this.maps = light ? [shadeMap(renderer, size, size), shadeMap(renderer, size, size)] : [shadeMap(renderer, PART * PARTS, PART, THREE.RGFormat, THREE.LinearFilter)];
    const views = light ? [{ ...FAR, half: light.shadow.camera.right, ahead: FAR.ahead * light.shadow.camera.right }] : VIEWS;
    this.free = views.length; // the part that is not shown
    this.views = views.map((v, k) => {
      const cam = new THREE.OrthographicCamera(-v.half, v.half, v.half, -v.half, 1, 2 * v.deep);
      cam._reversedDepth = rev;
      cam.updateProjectionMatrix();
      return { ...v, cam, wide: !!light || k > 0, part: k, at: null, version: -1, matrix: new THREE.Matrix4() };
    });
    // (from -1…1 to 0…1; the depth as the card keeps it)
    this.half = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, rev ? 1 : 0.5, rev ? 0 : 0.5, 0, 0, 0, 1);
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    // The sides away from the sun only: nothing gives a shadow on itself. One
    // program for all: what stands alone is a crowd of one.
    this.plain = new THREE.ShaderMaterial({
      name: 'land shade',
      vertexShader: 'void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'void main() {}',
      side: THREE.BackSide,
      colorWrite: false,
    });
    // (a house: all its sides in the sharp view, or light comes through where two
    // walls meet. `side` is no part of a program once it is made: see compile)
    this.house = this.plain.clone();
    this.pool = [];
    this.used = 0;
    this.trees = world.terrain.crowd ? sunTrees(world.terrain.trees, TREES) : null;
    if (this.trees) {
      between(this.trees.material);
      this.trees.material.colorWrite = false;
      this.trees.matrixAutoUpdate = this.trees.matrixWorldAutoUpdate = false;
      this.scene.add(this.trees);
    }
    this.job = null;
    this.seen = -1;
    this.since = 0; // (when the landscape last changed)
    this.faults = 0;
    this._v = new THREE.Vector3();
    // (all in the sun)
    if (light) {
      light.shadow.map = this.maps[0];
      light.shadow.matrix.set(0, 0, 0, 5, 0, 0, 0, 5, 0, 0, 0, 0.5, 0, 0, 0, 1);
      return;
    }
    this.shown = { map: this.maps[0], matrix: new THREE.Matrix4() }; // (for twospeed.js: like the shadow of a light)
    LAND.toSun = rev ? 1 : -1;
    LAND.uniforms.uLandMap.value = this.maps[0].depthTexture;
    // How much of the sun gets to the ground: the ground itself, drawn from the
    // sun, reads the map around each of its points. Kept in the colours of the
    // map (r: the ground, g: the roads, which pass over it).
    this.soft = new THREE.WebGLRenderTarget(PART * PARTS, PART, { depthBuffer: false });
    this.soft.texture.dispose();
    this.soft.texture = LAND.uniforms.uLandSoft.value = this.maps[0].texture;
    this.soft.scissorTest = true;
    const U = (this.sift = { uMap: { value: this.maps[0].depthTexture }, uTo: { value: new THREE.Matrix4() }, uUp: { value: new THREE.Vector2() } });
    this.sifts = [[0, 1], [1, 0]].map((other) => new THREE.ShaderMaterial({
      name: 'sun on the ground',
      uniforms: { ...U, uOther: { value: new THREE.Vector2(...other) } },
      // (a little above itself: the light does not pass under the walls)
      vertexShader: `uniform mat4 uTo;
uniform vec2 uUp;
varying vec3 vAt;
void main() {
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * w;
  w.y += uUp.y;
  vAt = (uTo * w).xyz;
}`,
      fragmentShader: `uniform highp sampler2DShadow uMap;
uniform vec2 uUp, uOther;
varying vec3 vAt;
float lit(vec2 d) { return ${shadeAt('uMap', `vec3(uUp.x + (vAt.x + d.x) * ${(1 / PARTS).toFixed(9)}, vAt.y + d.y, clamp(vAt.z, 0.0, 1.0))`)}; }
void main() {
  const vec2 d = vec2(${(0.5 / PART).toFixed(9)}, ${(-0.5 / PART).toFixed(9)});
  gl_FragColor = vec4(max(vec2(0.25 * (lit(d.xx) + lit(d.xy) + lit(d.yx) + lit(d.yy))), uOther), 1.0, 1.0);
}`,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MinEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
    }));
    this._sun(0, PARTS * PART);
    noLand();
  }

  get ready() {
    return !!this.views[0].at;
  }

  // The sun has moved: all of it again (it shows the old shadows until then).
  turned() {
    for (const v of this.views) v.version = -1;
    this.job = null;
    this.since = -9;
  }

  step(camera, all = false) {
    if (this.faults > 3) return;
    const { terrain, time } = this.world;
    if (terrain.version !== this.seen) {
      this.seen = terrain.version;
      this.since = time;
    }
    if (!this.ready) all = true;
    if (all) this.job = null;
    for (let n = 0; n < 9; n++) {
      if (!this.job) {
        // (the sharp one first)
        const calm = all || time - this.since > CALM, v = this.views.find((o) => (o.version !== terrain.version && calm) || this._late(o, camera) > (all ? 0.4 : 1));
        if (!v) return;
        this.job = this._draw(v, this._place(v, camera), terrain.version);
      }
      do if (this._done()) this.job = null;
      while (all && this.job);
      if (!all) return;
    }
  }

  // a little of the job (a ride never stops for a shadow)
  _done() {
    try {
      return this.job.next().done;
    } catch (e) {
      console.warn('land shade', e);
      for (const m of this.pool) m.visible = false;
      this.used = 0;
      this.faults++;
      return true;
    }
  }

  // where the middle of a view should be
  _place(v, camera) {
    const e = camera.matrixWorld.elements, k = -v.ahead / Math.max(Math.hypot(e[8], e[10]), 0.35), x = e[12] + e[8] * k, z = e[14] + e[10] * k;
    return new THREE.Vector3(x, this.world.field.height(x, z), z);
  }

  _late(v, camera) {
    if (!v.at) return 9;
    const p = this._place(v, camera);
    return Math.hypot(p.x - v.at.x, p.z - v.at.z) / v.late;
  }

  // Draws a view in the part of the map that is not shown (a job).
  *_draw(v, at, version) {
    const { terrain, props, road } = this.world, { cam, half } = v, cell = (2 * half) / this.size, part = this.free;
    v.version = version;
    const c = toGrid(at.clone(), cell);
    cam.position.copy(c).addScaledVector(SUN_DIR, v.deep);
    cam.lookAt(c);
    cam.updateMatrixWorld();
    this.now = [cam, part];
    const inside = (x, y, z, r) => Math.abs((x - c.x) * X.x + (z - c.z) * X.z) < half + r && Math.abs((x - c.x) * Y.x + (y - c.y) * Y.y + (z - c.z) * Y.z) < half + r;
    // ---- what stands on the tiles, and along the road
    const list = [], s = this._v, M = terrain.bmats, small = M && M.fronts, houses = new Set(M ? [...M.walls, M.roof] : []);
    this.house.side = v.wide ? THREE.BackSide : THREE.DoubleSide;
    const look = (from, tile) => from.traverseVisible((o) => {
      // (what is cut out of a picture would need a program more; what is small
      // is not seen in the wide view)
      if (!o.isMesh || !(o.castShadow || (o.material.userData && STONES.has(o.material.userData.tag))) || o.customDepthMaterial || (v.wide && (o.isInstancedMesh || (small && o.material === small.solid)))) return;
      const g = o.geometry, B = o.isInstancedMesh ? o : g;
      if (!B.boundingSphere) {
        if (!g.attributes.position || !g.attributes.position.array) return;
        B.computeBoundingSphere();
      }
      o.updateWorldMatrix(true, false);
      s.copy(B.boundingSphere.center).applyMatrix4(o.matrixWorld);
      if (inside(s.x, s.y, s.z, B.boundingSphere.radius)) list.push([o, tile]);
    });
    for (const t of terrain.tiles.values()) if (inside(t.cx, c.y, t.cz, 200)) look(t.group, t);
    if (props && props.group) look(props.group, null);
    if (!v.wide && road && road.group) look(road.group, null);
    this._go(true);
    yield;
    let n = 0;
    for (const [o, tile] of list) {
      if (tile ? tile.disposed : !o.parent) continue;
      this._add(o, houses.has(o.material) ? this.house : this.plain);
      const g = o.geometry;
      n += Math.max(0, Math.min(g.drawRange.count, (g.index || g.attributes.position).count)) * (o.isInstancedMesh ? o.count : 1);
      if (n < CORNERS && this.used < MESHES) continue;
      this._go(false);
      n = 0;
      yield;
    }
    if (this.used) {
      this._go(false);
      yield;
    }
    // ---- the trees, so many at a time
    if (this.trees) {
      const cells = [], g = this.trees.geometry, b = g.attributes.aTree.data, to = b.array;
      for (const t of terrain.crowd.tiles.values()) {
        if (t.cast) for (const q of t.cells) if (inside(q.x, (q.low + q.high) / 2, q.z, t.r + CROWN + TALL + (q.high - q.low) / 2)) cells.push(q);
      }
      let o = 0;
      const send = () => {
        b.clearUpdateRanges();
        b.addUpdateRange(0, o);
        b.needsUpdate = true;
        g.instanceCount = o / TREE;
        this.trees.matrixWorld.makeTranslation(c.x, 0, c.z);
        this.trees.visible = true;
        this._go(false);
        this.trees.visible = false;
        o = 0;
      };
      for (const q of cells) {
        const from = q.data;
        for (let i = q.a * TREE, e = q.b * TREE; i < e; i += TREE) {
          const x = from[i] + q.cx, y = from[i + 1], z = from[i + 2] + q.cz;
          if (!inside(x, y + TALL / 2, z, CROWN + (TALL / 2) * Y.y)) continue;
          to[o] = x - c.x;
          to[o + 1] = y;
          to[o + 2] = z - c.z;
          to[o + 3] = from[i + 3];
          to[o + 4] = from[i + 4];
          to[o + 5] = from[i + 5];
          o += TREE;
          if (o < TREES * TREE) continue;
          send();
          yield;
        }
      }
      if (o) send();
    }
    const matrix = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).premultiply(this.half);
    // ---- what the ground gets
    if (this.soft) {
      const lies = [], lay = (o, tile) => {
        const g = o.geometry, k = o.isMesh && o.visible && !o.isInstancedMesh && o.material.userData ? GROUND[o.material.userData.tag] : null;
        if (!k) return;
        if (!g.boundingSphere) {
          if (!g.attributes.position.array) return;
          g.computeBoundingSphere();
        }
        o.updateWorldMatrix(true, false);
        s.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
        if (inside(s.x, s.y, s.z, g.boundingSphere.radius)) lies.push([o, this.sifts[k === 'r' ? 0 : 1], tile]);
      };
      for (const t of terrain.tiles.values()) {
        if (!inside(t.cx, c.y, t.cz, 260)) continue;
        lay(t.mesh, t);
        if (t.ways) lay(t.ways, t);
      }
      if (road && road.group) for (const o of road.group.children) lay(o, null);
      this.sift.uTo.value.copy(matrix);
      this.sift.uUp.value.set(part / PARTS, v.wide ? 0.3 : 0.07);
      for (let b = 0; b < BANDS; b++) {
        yield;
        this._sun(part * PART, PART, (b * PART) / BANDS, PART / BANDS, lies);
      }
    }
    // ---- shown from the next picture on
    this.free = v.part;
    v.part = part;
    v.at = at;
    v.matrix.copy(matrix);
    this._show();
  }

  // The sun on the ground, in a rectangle of the map: all of it, less the shade
  // on these pieces of ground.
  _sun(x, w, y = 0, h = PART, lies = null) {
    const r = this.world.renderer, old = r.getRenderTarget(), auto = r.autoClear, color = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha(), to = this.soft;
    to.viewport.set(x, 0, w, PART);
    to.scissor.set(x, y, w, h);
    r.autoClear = false;
    r.setRenderTarget(to);
    r.setClearColor(0xffffff, 1);
    r.clear(true, false, false);
    r.setClearColor(color, alpha);
    if (lies) {
      for (const [o, m, tile] of lies) if (tile ? !tile.disposed : o.parent) this._add(o, m);
      if (this.used) {
        r.render(this.scene, this.now[0]);
        this._free();
      }
    }
    r.setRenderTarget(old);
    r.autoClear = auto;
  }

  _show() {
    const [near, wide] = this.views, U = LAND.uniforms;
    if (this.light) {
      this.light.shadow.map = this.maps[near.part];
      this.light.shadow.matrix.copy(near.matrix);
      return;
    }
    if (!near.at) return;
    U.uLandM.value.copy(near.matrix);
    U.uLandAt.value.set(near.part / PARTS, wide.part / PARTS);
    this.shown.matrix.set(1 / PARTS, 0, 0, near.part / PARTS, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1).multiply(near.matrix);
    if (!wide.at) return;
    const e = near.matrix.clone().invert().premultiply(wide.matrix).elements;
    U.uLandS.value.set(e[0], e[5], e[10]);
    U.uLandO.value.set(e[12], e[13], e[14]);
  }

  // One more object for the next drawing.
  _add(o, material) {
    let m = this.pool[this.used];
    if (!m) {
      m = this.pool[this.used] = new THREE.InstancedMesh(o.geometry, this.plain, 1);
      m.setMatrixAt(0, ONE);
      m.userData.one = m.instanceMatrix;
      m.matrixAutoUpdate = m.matrixWorldAutoUpdate = m.frustumCulled = false;
      this.scene.add(m);
    }
    m.geometry = o.geometry;
    m.material = material;
    m.instanceMatrix = o.isInstancedMesh ? o.instanceMatrix : m.userData.one;
    m.count = o.isInstancedMesh ? o.count : 1;
    m.matrixWorld.copy(o.matrixWorld);
    m.visible = true;
    // (it may have a simpler shape for this)
    m.userData.of = o;
    o.onBeforeShadow(this.world.renderer, o, this.world.camera, this.now[0], o.geometry, material, null);
    this.used++;
  }

  // Draws what was chosen. first: over nothing
  _go(first) {
    const r = this.world.renderer, auto = r.autoClear, old = r.getRenderTarget(), U = WEATHER.uWindTime, t = U.value, [cam, part] = this.now;
    const to = this.light ? this.maps[part] : this.maps[0];
    if (!this.light) {
      to.viewport.set(part * PART, 0, PART, PART);
      to.scissor.copy(to.viewport);
      to.scissorTest = true;
    }
    U.value = 40; // (always the same wind: a tree has the same shadow the next time)
    r.autoClear = false;
    r.setRenderTarget(to);
    if (first) r.clear(false, true, false);
    r.render(this.scene, cam);
    r.setRenderTarget(old);
    r.autoClear = auto;
    U.value = t;
    this._free();
  }

  _free() {
    while (this.used) {
      const m = this.pool[--this.used], o = m.userData.of;
      m.visible = false;
      m.userData.of = null;
      o.onAfterShadow(this.world.renderer, o, this.world.camera, this.now[0], o.geometry, m.material, null);
    }
  }

  // The programs of all this, asked for with the others before the start.
  compile() {
    const r = this.world.renderer, old = r.getRenderTarget(), box = new THREE.InstancedMesh(new THREE.BoxGeometry(), this.plain, 1), seen = this.trees && this.trees.visible;
    if (this.trees) this.trees.visible = true;
    this.scene.add(box);
    r.setRenderTarget(this.maps[0]);
    r.compile(this.scene, this.views[0].cam);
    // (what has no normals, the shade of the stones: a program apart)
    box.geometry.deleteAttribute('normal');
    r.compile(this.scene, this.views[0].cam);
    box.geometry.dispose();
    box.geometry = new THREE.BoxGeometry();
    box.material = this.house;
    this.house.side = THREE.BackSide;
    r.compile(this.scene, this.views[0].cam);
    // (compile leaves this out: the first drawing would then look at `side` again
    // and write a program more, late, where the first house is met in the sharp view)
    r.properties.get(this.house).__version = this.house.version;
    if (this.soft) {
      box.material = this.sifts[0];
      r.setRenderTarget(this.soft);
      r.compile(this.scene, this.views[0].cam);
    }
    r.setRenderTarget(old);
    this.scene.remove(box);
    if (this.trees) this.trees.visible = seen;
    box.geometry.dispose();
    box.dispose();
  }

  dispose() {
    this.job = null;
    if (this.light) this.light.shadow.map = null;
    else if (LAND.uniforms.uLandMap.value === this.maps[0].depthTexture) {
      // (unless another ride has already begun)
      LAND.uniforms.uLandMap.value = LAND.uniforms.uLandSoft.value = null;
      noLand();
    }
    if (this.soft) {
      this.soft.dispose();
      for (const m of this.sifts) m.dispose();
    }
    for (const t of this.maps) {
      t.depthTexture.dispose();
      t.dispose();
    }
    this.plain.dispose();
    this.house.dispose();
    for (const m of this.pool) m.geometry = null; // (they belong to the tiles)
    if (this.trees) this.trees.geometry.dispose();
  }
}
