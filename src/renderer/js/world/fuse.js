// One drawing in place of sixty. A model made of many small meshes (a rider on
// a bike: wheels, cranks, forearms…) costs one order to the graphics card for
// each of them, and as many again for the shadow. Here the meshes are put
// together: every point keeps the number of the piece it belongs to, and the
// card moves it with that piece. Their colours come from a table, their small
// pictures from a single one.
//   const f = new Fused(rig, pieces);   rig: a group with all the meshes (not
//                               drawn itself); pieces: its objects that move
//   parent.add(f.group);        …once they have moved: f.update();
import { LAND, riderU, riderV, riderAt, riderF, RIDER_END } from './landlight.js';
import * as THREE from 'three';
import { atOnce } from './slices.js';

export const LAYER_SHADE = 5; // only drawn in the shadow map around the rider
export const LAYER_SHADE_FAR = 6; // only drawn in the wide shadow map
const BONES = 32, SURFACES = 32; // (the same for every model: the same programs)
const PAD = 16; // (pixels around each picture: seen from afar they do not mix)

const HEAD = `attribute vec2 aPart;\nuniform mat4 uBones[${BONES}];\n`;
const PIECE = '  mat4 pieceM = uBones[int(aPart.x + 0.5)];\n';
const MOVE = '#include <begin_vertex>\n  transformed = (pieceM * vec4(transformed, 1.0)).xyz;';

// The point goes with its piece. (No piece is stretched along one side only:
// its rotation is enough for the normals.)
const moved = (src) =>
  HEAD + src.replace('#include <beginnormal_vertex>', PIECE + '  #include <beginnormal_vertex>\n  objectNormal = mat3(pieceM) * objectNormal;').replace('#include <begin_vertex>', MOVE);

// Drawn apart from the landscape (see twospeed.js) it has a shadow map of its
// own, sharper; its alpha then says where it is (1), not how much light it
// gets from the sun.
const OWN_V = () => 'uniform mat4 uOwnM;\nvarying vec3 vOwn;\n' + riderV();
const OWN_AT = () => `#include <project_vertex>\n  { vec4 o = uOwnM * modelMatrix * vec4(transformed + objectNormal * 0.012, 1.0); vOwn = o.xyz / o.w; ${riderAt('(modelMatrix * vec4(transformed, 1.0)).xyz')} }`;
const OWN_F = `uniform highp sampler2DShadow uOwnMap;
uniform float uOwn;
varying vec3 vOwn;
float ownShade() {
  if (uOwn < 0.5) return 1.0;
  float s = 0.0;
  for (int i = 0; i < 4; i++) s += textureLod(uOwnMap, vec3(vOwn.xy + (vec2(i & 1, i >> 1) - 0.5) * 0.0032, vOwn.z + 0.001), 0.0);
  return s * 0.25;
}
`;
const lit = (src) =>
  riderF() + OWN_F + src
    .replace('#include <lights_fragment_end>', RIDER_END)
    .replace('#include <lights_fragment_begin>', `  float ownK = ownShade()${LAND.on ? ' * vLit' : ''};\n` + THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= ownK;'))
    .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n  if (uOwn > 0.5) gl_FragColor.a = 1.0;');

// The shadow: nothing but the shape.
function shadeMaterial(bones) {
  const m = new THREE.MeshDepthMaterial();
  m.name = 'fused shade';
  m.side = m.shadowSide = THREE.BackSide; // (as in every shadow map; without it, turned over each time it is drawn)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBones = bones;
    sh.vertexShader = HEAD + sh.vertexShader.replace('#include <begin_vertex>', PIECE + MOVE);
  };
  m.customProgramCacheKey = () => 'fused-shade';
  return m;
}

// Colour, roughness, metal and varnish of each surface: see the table.
function tableMaterial(map, coat, bones, table, own) {
  const o = { name: 'fused', map, roughness: 1, metalness: 1 };
  const m = coat ? new THREE.MeshPhysicalMaterial({ ...o, clearcoat: 1, clearcoatRoughness: 0.1 }) : new THREE.MeshStandardMaterial(o);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, own, { uBones: bones, uSurfaces: table }, riderU());
    sh.vertexShader = OWN_V() + `uniform vec4 uSurfaces[${SURFACES * 2}];\nvarying vec3 vTint;\nvarying vec3 vSurface;\n` + moved(sh.vertexShader).replace('#include <begin_vertex>', '{ int k = int(aPart.y + 0.5) * 2; vTint = uSurfaces[k].rgb; vSurface = vec3(uSurfaces[k].a, uSurfaces[k + 1].xy); }\n  #include <begin_vertex>').replace('#include <project_vertex>', OWN_AT());
    sh.fragmentShader = 'varying vec3 vTint;\nvarying vec3 vSurface;\n' + lit(sh.fragmentShader)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vTint;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= vSurface.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor *= vSurface.y;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n  material.clearcoat *= vSurface.z;\n#endif');
  };
  m.customProgramCacheKey = () => 'fused-table2' + (LAND.on ? 'L' : '');
  return m;
}

// A material of its own (with other pictures than its colour).
function ownMaterial(src, bones, own) {
  const m = src.clone();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, own, { uBones: bones }, riderU());
    sh.vertexShader = OWN_V() + moved(sh.vertexShader).replace('#include <project_vertex>', OWN_AT());
    sh.fragmentShader = lit(sh.fragmentShader);
  };
  m.customProgramCacheKey = () => 'fused-own2' + (LAND.on ? 'L' : '');
  return m;
}

const OTHERS = ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'lightMap', 'displacementMap'];
const small = (t) => !t || (t.image && typeof HTMLCanvasElement !== 'undefined' && t.image instanceof HTMLCanvasElement);
const simple = (m) => m.isMeshStandardMaterial && !m.transparent && !m.alphaTest && !m.vertexColors && !m.flatShading && OTHERS.every((k) => !m[k]) && small(m.map);

// The pictures side by side in one, each with a border that goes on with it.
function sheet(pictures) {
  const width = 1024, all = [...pictures].sort((a, b) => b.image.height - a.image.height), at = new Map();
  let x = 0, y = 32, row = 0; // (a little white first, for the surfaces without a picture)
  for (const t of all) {
    const w = Math.min(t.image.width, width - 2 * PAD), h = t.image.height;
    if (x + w + 2 * PAD > width) {
      x = 0;
      y += row;
      row = 0;
    }
    at.set(t, { x: x + PAD, y: y + PAD, w, h });
    x += w + 2 * PAD;
    row = Math.max(row, h + 2 * PAD);
  }
  let height = 64;
  while (height < y + row) height *= 2;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = width;
  c.height = height;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, width, height);
  for (const [t, r] of at) {
    const { width: W, height: H } = t.image, turns = t.wrapS === THREE.RepeatWrapping;
    // above and below, then left and right (it goes round, or its edge goes on)
    const draw = (sx, sw, dx, dw) => {
      g.drawImage(t.image, sx, 0, sw, 1, dx, r.y - PAD, dw, PAD);
      g.drawImage(t.image, sx, H - 1, sw, 1, dx, r.y + r.h, dw, PAD);
      g.drawImage(t.image, sx, 0, sw, H, dx, r.y, dw, r.h);
    };
    const p = (PAD * W) / r.w;
    draw(turns ? W - p : 0, turns ? p : 1, r.x - PAD, PAD);
    draw(turns ? 0 : W - 1, turns ? p : 1, r.x + r.w, PAD);
    draw(0, W, r.x, r.w);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.name = 'fused';
  // the place of a point of a picture on the sheet
  const place = (t, u, v) => {
    const r = at.get(t);
    if (!r) return [8 / width, 1 - 8 / height];
    return [(r.x + Math.min(1, Math.max(0, u)) * r.w) / width, 1 - (r.y + (1 - Math.min(1, Math.max(0, v))) * r.h) / height];
  };
  return { map, place };
}

export class Fused {
  // coat: the varnish of the paint is drawn; shadows: it casts one, on the map
  // around the rider (LAYER_SHADE); slowly: the work is left to who asked for it
  // (see `job` and slices.js)
  constructor(rig, pieces, opts = {}) {
    this.job = this._build(rig, pieces, opts);
    if (!opts.slowly) atOnce(this.job);
  }

  *_build(rig, pieces, { coat = true, shadows = true, radius = 1.6, center = new THREE.Vector3(0, 0.9, 0) }) {
    if (pieces.length > BONES) throw new Error('too many pieces');
    this.rig = rig;
    this.pieces = pieces;
    this.group = new THREE.Group();
    this.group.name = 'fused';
    this.materials = [];
    rig.updateMatrixWorld(true);
    const bones = (this.bones = { value: new Float32Array(BONES * 16) });
    const own = (this.own = { uOwn: { value: 0 }, uOwnMap: { value: null }, uOwnM: { value: new THREE.Matrix4() } });
    const table = { value: new Float32Array(SURFACES * 8) };
    const lines = new Map(); // a material -> its line in the table
    const kinds = new Map(); // what is drawn together: 'table', or a material
    const pictures = new Set();
    // the piece a mesh moves with, and its place in it
    const boneOf = (mesh) => {
      for (let o = mesh; o; o = o.parent) {
        const i = pieces.indexOf(o);
        if (i >= 0) return [i, new THREE.Matrix4().copy(o.matrixWorld).invert().multiply(mesh.matrixWorld)];
      }
      throw new Error('a mesh without a piece');
    };
    const lineOf = (m) => {
      if (!lines.has(m)) {
        if (lines.size >= SURFACES) throw new Error('too many surfaces');
        table.value.set([m.color.r, m.color.g, m.color.b, m.roughness, m.metalness, m.clearcoat || 0], lines.size * 8);
        lines.set(m, lines.size);
        if (m.map) pictures.add(m.map);
      }
      return lines.get(m);
    };
    rig.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count, many = Array.isArray(o.material), [bone, at] = boneOf(o);
      for (const part of many ? g.groups : [{ start: 0, count: n, materialIndex: 0 }]) {
        const m = many ? o.material[part.materialIndex] : o.material, own = !simple(m), key = own ? m : 'table';
        if (!kinds.has(key)) kinds.set(key, []);
        kinds.get(key).push({ g, bone, at, line: own ? 0 : lineOf(m), map: own ? null : m.map, own, both: !own && m.side === THREE.DoubleSide, start: part.start, count: Math.min(part.count, n - part.start), cast: o.castShadow });
      }
    });
    const sphere = new THREE.Sphere(center.clone(), radius);
    const put = function* (list, mat, uv, normal) {
      const mesh = new THREE.Mesh(yield* together(list, uv, normal), mat);
      mesh.geometry.boundingSphere = sphere;
      this.materials.push(mat);
      this.group.add(mesh);
      return mesh;
    }.bind(this);
    this.sheet = null;
    for (const [key, list] of kinds) {
      yield;
      if (key === 'table') {
        const s = sheet(pictures);
        this.sheet = s.map;
        yield;
        (yield* put(list, tableMaterial(s.map, coat && [...lines.keys()].some((m) => m.clearcoat), bones, table, own), s.place, true)).receiveShadow = true;
      } else (yield* put(list, ownMaterial(key, bones, own), (t, u, v) => [u, v], true)).receiveShadow = true;
    }
    this.shade = null;
    if (shadows) {
      const mesh = (this.shade = yield* put([...kinds.values()].flat().filter((p) => p.cast), shadeMaterial(bones), null, false));
      mesh.customDepthMaterial = mesh.material;
      mesh.castShadow = true;
      mesh.layers.set(LAYER_SHADE);
    }
    // (the pieces keep their places, their shapes are in the new meshes)
    rig.traverse((o) => o.isMesh && o.geometry.dispose());
    this.update();
  }

  // Drawn apart (map, matrix: its own shadow map), or with the landscape (null).
  apart(o) {
    this.own.uOwn.value = o ? 1 : 0;
    this.own.uOwnMap.value = o && o.map;
    if (o) this.own.uOwnM.value = o.matrix;
  }

  // The pieces have moved.
  update() {
    this.rig.updateMatrixWorld(true);
    const v = this.bones.value;
    for (let i = 0; i < this.pieces.length; i++) this.pieces[i].matrixWorld.toArray(v, i * 16);
  }

  dispose() {
    for (const m of this.group.children) m.geometry.dispose();
    for (const m of this.materials) m.dispose();
    if (this.sheet) this.sheet.dispose();
  }
}

// The listed parts in one geometry. (What is seen from both sides is there
// twice: a back needs no other program.)
function* together(list, place, normal) {
  const parts = [];
  let points = 0, corners = 0, done = 0;
  for (const p of list) {
    for (const back of p.both && normal ? [false, true] : [false]) {
      const I = p.g.index, seen = new Map(), idx = [];
      for (let i = 0; i < p.count; i++) {
        const v = I ? I.getX(p.start + i) : p.start + i;
        let k = seen.get(v);
        if (k === undefined) seen.set(v, (k = points + seen.size)); // (only the points this part uses)
        idx.push(k);
      }
      if (back) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      parts.push([p, seen, idx, back ? -32767 : 32767]);
      points += seen.size;
      corners += idx.length;
      if (corners - done > 4000) {
        done = corners;
        yield;
      }
    }
  }
  const P = new Float32Array(points * 3), N = normal ? new Int16Array(points * 4) : null, T = place ? new Float32Array(points * 2) : null, A = new Uint8Array(points * 4);
  const index = points > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  const w = new THREE.Vector3(), turn = new THREE.Matrix3();
  let c = 0;
  done = 0;
  for (const [p, seen, idx, side] of parts) {
    if (c - done > 4000) {
      done = c;
      yield;
    }
    const pos = p.g.attributes.position, nor = p.g.attributes.normal, uv = p.g.attributes.uv;
    turn.getNormalMatrix(p.at);
    for (const [v, k] of seen) {
      w.fromBufferAttribute(pos, v).applyMatrix4(p.at).toArray(P, k * 3);
      if (N) {
        w.fromBufferAttribute(nor, v).applyMatrix3(turn).normalize().multiplyScalar(side).round().toArray(N, k * 4);
      }
      if (T) T.set(place(p.map, uv ? uv.getX(v) : 0, uv ? uv.getY(v) : 0), k * 2);
      A[k * 4] = p.bone;
      A[k * 4 + 1] = p.line;
    }
    index.set(idx, c);
    c += idx.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  if (N) g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
  if (T) g.setAttribute('uv', new THREE.BufferAttribute(T, 2));
  g.setAttribute('aPart', new THREE.BufferAttribute(A, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}
