// The rider's body and kit: one skin from the shoes to the helmet, modelled in
// Blender (tools/blender/rider) and bent to the joints by the graphics card, with
// what bends far (knees, hips, elbows) corrected point by point.
//   await preloadBody({ quality });     // each time, before riders are built
//   const body = new Body3D({ jersey, helmet, skin, bike: 'new', quality });
//   body.pose({ upper, head, pose, arms: [{ s, shoulder }], legs: [{ s, hip, knee, foot }] });
// quality: 'low', 'medium' or 'high', the size of its pictures. shadeLayer: the
// layer of what only casts its shadow (none: it casts none). land: what the
// landscape lets through of the sun and of the sky (see rider.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { twoBoneIK } from './shapes.js';
import { pack } from './packed.js';

const DIR = 'assets/models/rider/';
const L_UPPER = 0.31, L_FORE = 0.28; // as in rider.js
const ANKLE = new THREE.Vector3(0, 0.095, -0.115); // above the pedal axle, shoe flat
const HANDS = ['tops', 'hoods', 'drops'];
const STEER_AXIS = new THREE.Vector3(0, 0.95630476, -0.2923717), STEER_AT = new THREE.Vector3(0, 0.825, 0.385); // of both bikes
const SKIN_GAIN = 1.75; // the skin map is stored darker, to keep its highlights
const FABRIC_GAIN = 0.8; // dyed fabric returns less light than paint; also keeps the sunny side out of the flat end of the tone curve
const LOOK = { jersey: '#e8501b', helmet: '#f2f2f2', skin: '#e0b18f' };
const CHARCOAL = new THREE.Color().setRGB(0.028, 0.03, 0.036), BROWN = new THREE.Color().setRGB(0.05, 0.03, 0.018);
const LEVELS = {
  // print: the picture of the colours and letters of the kit, the only one that
  // would look coarse at 512. sharp: how much its borders are sharpened at
  // most, and their width in the texture (texels)
  low: { size: 512, print: 1024, anisotropy: 2, weave: false, sheen: false, sharp: [12, 1.8] },
  medium: { size: 1024, print: 1024, anisotropy: 4, weave: true, sheen: false, sharp: [12, 1.8] },
  high: { size: 2048, print: 2048, anisotropy: 8, weave: true, sheen: true, sharp: [40, 3] },
};
const MAPS = ['kit_data.webp', 'kit_normal.jpg', 'kit_aux.jpg', 'skin_color.jpg', 'skin_normal.jpg', 'skin_aux.jpg', 'gear_color.jpg', 'gear_normal.jpg', 'gear_aux.jpg'];

let shape = null; // promise of { rig, geometry: {fabric, skin, gear, lens, shade}, size, fixes }
let model = null; // the same, when it is there
const sets = {}; // the pictures of each quality: { loading, maps, users, asked }
let level = null; // the quality asked for last

// Reads the model (once) and the pictures of one quality. To be awaited each
// time before riders are built: the pictures leave the memory with the last
// rider that used them.
export function preloadBody({ quality = 'medium' } = {}) {
  const k = LEVELS[quality] ? quality : 'medium';
  const set = (sets[k] ||= { loading: null, maps: null, users: 0, asked: 0 });
  set.asked = performance.now();
  // (after a failure another try stays possible)
  shape ||= loadShape().then((m) => (model = m), (e) => {
    shape = null;
    throw e;
  });
  set.loading ||= loadMaps(LEVELS[k]).then((m) => (set.maps = m), (e) => {
    set.loading = null;
    throw e;
  });
  return Promise.all([shape, set.loading]).then(() => {
    level = k;
  });
}

// A picture, decoded away from the main thread: neither the frame that asks
// for it nor the one that first draws it has to wait for the JPEG decoder.
async function picture(url, anisotropy, color) {
  const im = new Image();
  im.src = url;
  await im.decode();
  let t;
  try {
    t = new THREE.Texture(await createImageBitmap(im, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    t.flipY = false; // (WebGL does not turn a bitmap over)
  } catch {
    t = new THREE.Texture(im);
  }
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

async function loadMaps({ size, print, anisotropy, weave }) {
  const list = await Promise.all(MAPS.map((f) => picture(`${DIR}${f.startsWith('kit_data') ? print : size}/${f}`, anisotropy, f.includes('color'))));
  const maps = {};
  MAPS.forEach((f, i) => (maps[f.split('.')[0]] = f.startsWith('kit_data') ? list[i] : pack(list[i], f.includes('normal') ? 'normal' : 'colour')));
  if (weave) maps.weave = weaveTexture();
  return maps;
}

// The lighter versions of a shape: the same vertices, fewer triangles
// (tools/models/lighter.mjs), one list after the other.
// g.userData.levels: [[start, count], …]
async function lighter(g, parser) {
  const lists = [g.index, ...(await Promise.all(g.userData.lods.map((i) => parser.getDependency('accessor', i))))];
  const all = new Uint16Array(lists.reduce((s, l) => s + l.count, 0));
  let at = 0;
  g.userData.levels = lists.map((l) => {
    const start = at;
    all.set(l.array, at);
    at += l.count;
    return [start, l.count];
  });
  g.setIndex(new THREE.BufferAttribute(all, 1));
}

async function loadShape() {
  const glb = (await import('../../../../assets/models/rider/rider.glb')).default; // (a file of its own, see build-renderer.mjs)
  const buf = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
  const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no));
  const geometry = {}, meshes = [];
  gltf.scene.traverse((o) => o.isMesh && meshes.push(o));
  for (const o of meshes) {
    const g = o.geometry;
    for (const k of ['kind', 'fix']) {
      if (!g.attributes['_' + k]) continue;
      g.setAttribute(k, g.attributes['_' + k]);
      g.deleteAttribute('_' + k);
    }
    geometry[o.name] = g;
    o.material.dispose();
    if (g.userData.lods) await lighter(g, gltf.parser);
  }
  const { rig, size } = gltf.scene.userData;
  const fixes = {};
  for (const k of ['fabric', 'skin']) {
    fixes[k] = fixTexture(geometry['fix_' + k], rig.fix[k]);
    geometry['fix_' + k].dispose();
    delete geometry['fix_' + k];
  }
  geometry.shade = shadeShape(['fabric', 'skin', 'gear'].map((k) => geometry[k]));
  return { rig: new Rig(rig), geometry, size, fixes };
}

// What casts its shadow, in one piece: the two lightest versions of each shape,
// and the points that they need. (In `fix`, FLESH more: a row of the skin.)
const FLESH = 16384;
function shadeShape(shapes) {
  const used = [], list = [], levels = [], seen = shapes.map((g) => new Int32Array(g.attributes.position.count).fill(-1));
  for (const l of [2, 3]) {
    const start = list.length;
    shapes.forEach((g, i) => {
      const [from, n] = g.userData.levels[l], ix = g.index.array, to = seen[i];
      for (let j = from; j < from + n; j++) {
        const v = ix[j];
        if (to[v] < 0) to[v] = used.push([g.attributes, v, i === 1 ? FLESH : 0]) - 1;
        list.push(to[v]);
      }
    });
    levels.push([start, list.length - start]);
  }
  const g = new THREE.BufferGeometry();
  for (const [k, from] of Object.entries(shapes[0].attributes)) {
    if (!['position', 'skinIndex', 'skinWeight', 'fix'].includes(k)) continue;
    const d = new THREE.BufferAttribute(new from.array.constructor(used.length * from.itemSize), from.itemSize, from.normalized);
    used.forEach(([a, v, more], i) => {
      if (!a[k]) return; // (0: no joint moves the gear)
      for (let c = 0; c < d.itemSize; c++) {
        const x = a[k].array[v * d.itemSize + c];
        d.array[i * d.itemSize + c] = k === 'fix' && x ? x + Math.sign(x) * more : x;
      }
    });
    g.setAttribute(k, d);
  }
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(list), 1));
  g.userData.levels = [levels[0], levels[0], ...levels];
  return g;
}

// Where a joint bends far, skinning alone is not enough: the thigh would go
// through the hem of the jersey, the back of the knee would end in a dome. A
// table holds, for some angles of the joint, how far each vertex there has to
// move, how its normal turns and how much light is left between the folds of
// the body; the vertex shader reads it. (A row is what one joint does to one
// vertex; no more than FIX_H of them stand on top of each other, for the
// graphics cards that take no bigger pictures.)
const FIX_H = 1024;
function fixTexture(g, { angles: [, , n], rows, scale }) {
  const m = g.attributes._move, t = g.attributes._turn, half = THREE.DataUtils.toHalfFloat;
  const w = 2 * n * Math.ceil(rows / FIX_H), h = Math.min(rows, FIX_H), d = new Uint16Array(w * h * 4);
  for (let r = 0, i = 0; r < rows; r++) {
    let o = 4 * (w * (r % FIX_H) + 2 * n * Math.floor(r / FIX_H));
    for (let k = 0; k < n; k++, i++, o += 8) {
      d[o] = half(m.getX(i) * scale);
      d[o + 1] = half(m.getY(i) * scale);
      d[o + 2] = half(m.getZ(i) * scale);
      d[o + 3] = half(m.getW(i));
      d[o + 4] = half(2 * t.getX(i));
      d[o + 5] = half(2 * t.getY(i));
      d[o + 6] = half(2 * t.getZ(i));
    }
  }
  const tex = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.needsUpdate = true;
  return tex;
}

// The textures and the geometry are shared by all riders. A few seconds after
// the last one is gone their memory is given back; only the shape stays in the
// program. A set of pictures that was asked for and has no rider yet (a ride
// that is still loading) is kept for five minutes.
let timer = 0;
function release() {
  clearTimeout(timer);
  for (const [k, s] of Object.entries(sets)) {
    if (s.users || !s.maps) continue;
    if (performance.now() - s.asked < 300000) {
      timer = setTimeout(release, 60000);
      continue;
    }
    for (const t of Object.values(s.maps)) {
      t.dispose();
      t.image.close?.();
    }
    delete sets[k];
  }
  if (!model || Object.values(sets).some((s) => s.users)) return;
  for (const g of Object.values(model.geometry)) g.dispose();
  for (const t of Object.values(model.fixes)) t.dispose();
}

// ---------------------------------------------------------------- skeleton

const ID = new THREE.Quaternion();
const ONE = new THREE.Vector3(1, 1, 1);
const quat = (a) => new THREE.Quaternion().fromArray(a);
const vec = (a) => new THREE.Vector3().fromArray(a);
const V3 = () => new THREE.Vector3();
const Q4 = () => new THREE.Quaternion();
const back = (q, out) => out.copy(q).conjugate();
const flipQ = (q) => q.set(q.x, -q.y, -q.z, q.w); // the same turn seen in a mirror
const arc = (c) => Math.acos(Math.min(1, Math.max(-1, c)));

const _m = new THREE.Matrix4();
const _x = V3(), _z = V3(), _u = V3(), _f = V3(), _n = V3(), _p = V3(), _r = V3(), _o = V3();
const _q = Q4(), _qa = Q4(), _qb = Q4(), _qc = Q4();

// rotation whose Y axis is y and whose X axis is along n (square to y)
function frame(y, n, out) {
  _x.copy(n).addScaledVector(y, -n.dot(y)).normalize();
  _z.crossVectors(_x, y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, y, _z));
}

// One left and one right arm and leg: what the joints give or what is
// computed from them.
const limbs = () => ({
  pivot: V3(), upper: Q4(), head: Q4(), steer: 0,
  arms: [-1, 1].map((s) => ({ s, shoulder: V3(), elbow: V3(), wrist: V3(), hand: Q4(), pole: new THREE.Vector3(s * 0.8, -1, -0.15) })),
  legs: [-1, 1].map((s) => ({ s, hip: V3(), knee: V3(), ankle: V3(), toe: 0 })),
});

// The bones and how they follow the joints; the same formulas as
// tools/blender/rider/skeleton.py, which fitted the weights to them.
// Beside the bones of the limbs there are helpers at the hips, knees,
// shoulders, elbows and ankles: half-way between the two bones of the joint,
// then corrected by a polynomial of its angle. They keep the volume of the
// joint where plain skinning would crush it.
class Rig {
  constructor(d) {
    this.names = d.bones;
    this.ix = Object.fromEntries(d.bones.map((b, i) => [b, i]));
    this.share = Object.entries(d.share).map(([b, k]) => [this.ix[b], k]);
    this.up = vec(d.up);
    this.neck = vec(d.neck);
    const parts = { hip: ['pelvis', 'thigh'], knee: ['thigh', 'shin'], sh: ['chest', 'upper'], el: ['upper', 'fore'], ank: ['shin', 'foot'] };
    this.helpers = [];
    for (const [name, h] of Object.entries(d.helpers)) {
      const j = name.slice(0, -1);
      for (const side of 'LR') {
        const [a, b] = parts[j].map((n) => (n in this.ix ? this.ix[n] : this.ix[n + side]));
        this.helpers.push({ i: this.ix[name + side], a, b, driver: j + side, mirror: side === 'R', turn: h.turn, move: h.move, vector: j === 'sh' });
      }
    }
    // the hand: joints of the fingers, axes to bend and to spread them
    const H = d.hand;
    this.hand = { joints: [], flex: H.flex.map(vec), spread: H.spread.map(vec), bones: {} };
    for (let i = 0; i < H.joints.length; i++) this.hand.joints.push(vec(H.joints[i]));
    for (const side of 'LR') this.hand.bones[side] = this.hand.joints.map((_, i) => this.ix[`f${1 + Math.floor(i / 3)}${1 + (i % 3)}${side}`]);
    // for each bike: the three grips, and the ways between them
    const key = (g) => ({ wrist: vec(g.wrist), hand: quat(g.hand), fingers: g.fingers });
    this.grips = {};
    for (const [bike, g] of Object.entries(d.grips)) {
      this.grips[bike] = { hub: key(g.hub), hold: {}, leave: {} };
      for (const k of HANDS) {
        this.grips[bike].hold[k] = key(g.hold[k]);
        this.grips[bike].leave[k] = key(g.leave[k]);
      }
    }
    this.fix = d.fix;
    this.curl = new Float64Array(20);
    this.fingers = this.hand.joints.map(() => ({ q: Q4(), t: V3() }));
    this.fingers0 = this.hand.joints.map(() => ({ q: Q4(), t: V3() }));
    this._chain(H.bind, this.fingers0);

    // the bind pose
    const b = d.bind, j = limbs();
    j.pivot.fromArray(b.pivot);
    j.upper.fromArray(b.upper);
    j.head.fromArray(b.head);
    for (const a of j.arms) {
      for (const k of ['shoulder', 'elbow', 'wrist']) a[k].fromArray(b[k]).x *= a.s;
      a.hand.fromArray(b.hand);
      if (a.s < 0) flipQ(a.hand);
    }
    for (const l of j.legs) {
      for (const k of ['hip', 'knee']) l[k].fromArray(b[k]).x *= l.s;
      l.toe = b.toe;
      l.ankle.fromArray(b.pedal);
      l.ankle.x *= l.s;
      l.ankle.add(_p.copy(ANKLE).applyAxisAngle(_x.set(1, 0, 0), b.toe));
    }
    this.bind = this.frames();
    this._main(j, this.bind, null);
    for (const h of this.helpers) {
      this.bind.q[h.i].copy(this.bind.q[h.b]);
      this.bind.t[h.i].copy(this.bind.t[h.b]);
    }
    for (const side of 'LR') {
      for (const i of this.hand.bones[side]) {
        this.bind.q[i].copy(this.bind.q[this.ix['hand' + side]]);
        this.bind.t[i].copy(this.bind.t[this.ix['hand' + side]]);
      }
    }
    this.inverses = this.names.map((_, i) => new THREE.Matrix4().compose(this.bind.t[i], this.bind.q[i], ONE).invert());
  }

  frames() {
    return { q: this.names.map(Q4), t: this.names.map(V3), drivers: Object.fromEntries(['hip', 'knee', 'sh', 'el', 'ank'].flatMap((k) => ['L', 'R'].map((s) => [k + s, V3()]))) };
  }

  // Bones that follow the joints, and the angles that drive the helpers.
  _main(j, F, bind) {
    const ix = this.ix, D = F.drivers;
    // the pelvis takes a part of the turn of the upper body, the spine more
    for (const [i, k] of this.share) {
      F.q[i].slerpQuaternions(ID, j.upper, k);
      F.t[i].copy(j.pivot);
    }
    const base = _p.copy(this.neck).applyQuaternion(j.upper).add(j.pivot);
    F.q[ix.neck].slerpQuaternions(ID, j.head, 0.5).premultiply(j.upper);
    F.q[ix.head].multiplyQuaternions(j.upper, j.head);
    F.t[ix.neck].copy(base);
    F.t[ix.head].copy(base);
    for (const a of j.arms) {
      const c = a.s > 0 ? 'L' : 'R';
      const u = _u.subVectors(a.elbow, a.shoulder).normalize(), f = _f.subVectors(a.wrist, a.elbow).normalize();
      const n = _n.crossVectors(u, f);
      const fore = F.q[ix['fore' + c]];
      frame(u, n, F.q[ix['upper' + c]]);
      frame(f, n, fore);
      F.q[ix['hand' + c]].copy(a.hand);
      F.t[ix['upper' + c]].copy(a.shoulder);
      F.t[ix['fore' + c]].copy(a.elbow);
      F.t[ix['hand' + c]].copy(a.wrist);
      // the forearm twists little by little toward the hand
      let tw = 0;
      if (bind) {
        _q.copy(a.hand).multiply(back(bind.q[ix['hand' + c]], _qa)).multiply(bind.q[ix['fore' + c]]).multiply(back(fore, _qa));
        tw = 2 * Math.atan2(_q.x * f.x + _q.y * f.y + _q.z * f.z, _q.w);
        if (tw > Math.PI) tw -= 2 * Math.PI;
        else if (tw < -Math.PI) tw += 2 * Math.PI;
      }
      F.q[ix['fore2' + c]].setFromAxisAngle(f, tw / 2).multiply(fore);
      F.q[ix['fore3' + c]].setFromAxisAngle(f, tw).multiply(fore);
      F.t[ix['fore2' + c]].copy(a.elbow);
      F.t[ix['fore3' + c]].copy(a.wrist);
      D['el' + c].x = arc(u.dot(f));
      D['sh' + c].copy(u).applyQuaternion(back(F.q[ix.chest], _qa));
    }
    const up = _r.copy(this.up).applyQuaternion(F.q[ix.pelvis]);
    for (const l of j.legs) {
      const c = l.s > 0 ? 'L' : 'R';
      const t = _u.subVectors(l.knee, l.hip).normalize(), h = _f.subVectors(l.ankle, l.knee).normalize();
      const n = _n.crossVectors(t, h);
      frame(t, n, F.q[ix['thigh' + c]]);
      frame(h, n, F.q[ix['shin' + c]]);
      F.q[ix['foot' + c]].setFromAxisAngle(_x.set(1, 0, 0), l.toe);
      F.t[ix['thigh' + c]].copy(l.hip);
      F.t[ix['shin' + c]].copy(l.knee);
      F.t[ix['foot' + c]].copy(l.ankle);
      D['hip' + c].x = arc(-t.dot(up));
      D['knee' + c].x = arc(t.dot(h));
      D['ank' + c].x = arc(h.y * Math.sin(l.toe) - h.z * Math.cos(l.toe));
    }
  }

  _helpers(F) {
    const B = this.bind;
    for (const h of this.helpers) {
      _qa.multiplyQuaternions(F.q[h.a], back(B.q[h.a], _q));
      _qb.multiplyQuaternions(F.q[h.b], back(B.q[h.b], _q));
      const q = F.q[h.i].slerpQuaternions(_qa, _qb, 0.5).multiply(B.q[h.b]);
      // (angle, its square and its cube; or the direction of the upper arm)
      _o.subVectors(F.drivers[h.driver], B.drivers[h.driver]);
      if (!h.vector) _o.set(_o.x, _o.x * _o.x, _o.x * _o.x * _o.x);
      else if (h.mirror) _o.x = -_o.x;
      const { turn: a, move: b } = h;
      _r.set(a[0] * _o.x + a[1] * _o.y + a[2] * _o.z, a[3] * _o.x + a[4] * _o.y + a[5] * _o.z, a[6] * _o.x + a[7] * _o.y + a[8] * _o.z);
      _p.set(b[0] * _o.x + b[1] * _o.y + b[2] * _o.z, b[3] * _o.x + b[4] * _o.y + b[5] * _o.z, b[6] * _o.x + b[7] * _o.y + b[8] * _o.z);
      if (h.mirror) {
        _r.set(_r.x, -_r.y, -_r.z);
        _p.x = -_p.x;
      }
      F.t[h.i].copy(F.t[h.b]).add(_p.applyQuaternion(q));
      const w = _r.length();
      if (w > 1e-9) q.multiply(_q.setFromAxisAngle(_r.divideScalar(w), w));
    }
  }

  // Movement of the fifteen bones of the fingers in the frame of the left
  // hand, for twenty angles: three to bend and one to spread per finger.
  _chain(a, out) {
    const { joints, flex, spread } = this.hand;
    for (let k = 0; k < 5; k++) {
      for (let i = 0; i < 3; i++) {
        const n = 3 * k + i, o = out[n], p = joints[n];
        _q.setFromAxisAngle(flex[k], a[4 * k + i]);
        if (i === 0) {
          _q.premultiply(_qa.setFromAxisAngle(spread[k], a[4 * k + 3]));
          o.t.copy(p);
          o.q.copy(_q);
        } else {
          const b = out[n - 1];
          o.t.copy(p).applyQuaternion(b.q).add(b.t);
          o.q.multiplyQuaternions(b.q, _q);
        }
        o.t.sub(_p.copy(p).applyQuaternion(o.q));
      }
    }
  }

  // One hand (the left one; `curl` gets its fingers) from how far it is on
  // its way to each of the grips.
  _hold(G, e, wrist, hand) {
    const H = G.hub, curl = this.curl;
    wrist.copy(H.wrist);
    hand.copy(H.hand);
    for (let i = 0; i < 20; i++) curl[i] = H.fingers[i];
    for (const k of HANDS) {
      if (e[k] <= 0) continue;
      // on the grip t = 0, in the open air above and outside the bar t = 1:
      // the fingers open first, then the hand moves off along a curve
      const A = G.hold[k], C = G.leave[k], t = 1 - e[k];
      const q = ease(0.1, 1, t), f = ease(0, 0.5, t), g = ease(0.5, 1, t);
      const a = (1 - q) * (1 - q), b = 2 * q * (1 - q), c = q * q;
      for (const x of ['x', 'y', 'z']) wrist[x] += a * A.wrist[x] + b * C.wrist[x] + (c - 1) * H.wrist[x];
      _qa.slerpQuaternions(A.hand, C.hand, q);
      _qb.slerpQuaternions(C.hand, H.hand, q);
      hand.premultiply(_qa.slerp(_qb, q).multiply(back(H.hand, _q)));
      for (let i = 0; i < 20; i++) curl[i] += A.fingers[i] + (C.fingers[i] - A.fingers[i]) * f + (H.fingers[i] - C.fingers[i]) * g - H.fingers[i];
    }
  }

  // joints (see the header) -> matrices of the bones
  solve(joints, hands, j, F, bones) {
    j.pivot.copy(joints.upper.position);
    j.upper.copy(joints.upper.quaternion);
    j.head.copy(joints.head.quaternion);
    joints.legs.forEach((l, i) => {
      const k = j.legs[i];
      k.hip.copy(l.hip);
      k.knee.copy(l.knee);
      k.toe = l.foot.rotation.x;
      k.ankle.copy(ANKLE).applyAxisAngle(_x.set(1, 0, 0), k.toe).add(l.foot.position);
    });
    hands.step(joints.pose.w);
    const steer = joints.steer || 0;
    j.arms.forEach((a, i) => {
      a.shoulder.copy(joints.arms[i].shoulder);
      this._hold(this.grips[hands.bike], hands.sides[i].e, a.wrist, a.hand);
      this._chain(this.curl, this.fingers);
      this._fingers(a.s, F);
      if (a.s < 0) {
        a.wrist.x = -a.wrist.x;
        flipQ(a.hand);
      }
      if (steer) {
        a.wrist.sub(STEER_AT).applyAxisAngle(STEER_AXIS, steer).add(STEER_AT);
        a.hand.premultiply(_q.setFromAxisAngle(STEER_AXIS, steer));
      }
      twoBoneIK(a.shoulder, a.wrist, L_UPPER, L_FORE, a.pole, a.elbow);
    });
    this._main(j, F, this.bind);
    this._helpers(F);
    for (const side of 'LR') {
      const h = this.ix['hand' + side];
      for (const i of this.hand.bones[side]) {
        F.t[i].applyQuaternion(F.q[h]).add(F.t[h]);
        F.q[i].premultiply(F.q[h]);
      }
    }
    for (let i = 0; i < bones.length; i++) bones[i].matrixWorld.compose(F.t[i], F.q[i], ONE);
  }

  // The bones of the fingers of one hand, still in the frame of that hand.
  _fingers(s, F) {
    const ids = this.hand.bones[s > 0 ? 'L' : 'R'];
    for (let n = 0; n < ids.length; n++) {
      const a = this.fingers[n], b = this.fingers0[n], q = F.q[ids[n]], t = F.t[ids[n]];
      q.multiplyQuaternions(a.q, back(b.q, _q));
      t.copy(a.t).sub(_p.copy(b.t).applyQuaternion(q));
      if (s < 0) {
        flipQ(q);
        t.x = -t.x;
      }
    }
  }
}

const ease = (a, b, t) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

// Which grip each hand holds. e: 1 on the grip, 0 in the air. RiderModel moves
// its weights at a rate of 1.4 per second toward the position it wants: the
// weight that grows says where the hands go, and how much time has passed.
const RATE = 1.4; // of RiderModel
const WAY = 0.48; // seconds between a grip and the open air
const PASS = 0.25; // the next grip starts to pull before the last one has quite let go
class Hands {
  constructor(bike) {
    this.bike = bike;
    this.to = null;
    this.w = { tops: 0, hoods: 0, drops: 0 };
    this.sides = [-1, 1].map(() => ({ e: { tops: 0, hoods: 0, drops: 0 }, air: false }));
  }

  step(w) {
    const sum = w.tops + w.hoods + w.drops || 1, last = this.w;
    let grows = null, most = 1e-6, dt = 0;
    for (const k of HANDS) {
      const d = w[k] / sum - last[k];
      if (d > most) {
        most = d;
        grows = k;
      }
    }
    if (!this.to) {
      this.to = HANDS.reduce((a, b) => (w[b] > w[a] ? b : a));
      for (const h of this.sides) h.e[this.to] = 1;
    } else if (grows) {
      this.to = grows;
      dt = Math.min(5, Math.log((1 - last[grows]) / Math.max(1e-9, 1 - w[grows] / sum)) / RATE);
    }
    for (const k of HANDS) last[k] = w[k] / sum;
    for (; dt > 0; dt -= 1 / 60) for (let i = 0; i < 2; i++) this._move(this.sides[i], this.sides[1 - i], Math.min(dt, 1 / 60) / WAY);
  }

  // One hand at a time leaves the bar: the other one steers.
  _move(h, other, d) {
    const { e } = h, to = this.to;
    if (!h.air) {
      if (e[to] >= 1 || other.air) return;
      h.air = true;
    }
    let left = 0;
    for (const k of HANDS) {
      if (k !== to && e[k] > 0) e[k] = Math.max(0, e[k] - d);
      if (k !== to) left = Math.max(left, e[k]);
    }
    if (left < PASS) e[to] = Math.min(1, e[to] + d);
    if (e[to] >= 1 && left === 0) h.air = false;
  }
}

// --------------------------------------------------------------- materials

// Relief of the fabrics up close, one per channel: jersey mesh, lycra, knitted
// sock, palm of the gloves. Fades away by itself in the mip levels.
const WEAVE_SIZE = [0.0068, 0.0084, 0.0088, 0.012]; // metres that one tile covers
const WEAVE_MEAN = [0, 0, 0, 0];
function weaveTexture() {
  const S = 128, d = new Uint8Array(S * S * 4), sum = [0, 0, 0, 0];
  const noise = new Float32Array(S * S);
  let seed = 7;
  for (let i = 0; i < noise.length; i++) noise[i] = (seed = (seed * 16807) % 2147483647) / 2147483647;
  const at = (x, y) => noise[(((y % S) + S) % S) * S + (((x % S) + S) % S)];
  const wave = (t) => 0.5 + 0.5 * Math.cos(2 * Math.PI * t);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S, v = (y + 0.5) / S;
      // mesh: small round holes in staggered rows, between fine threads
      const row = Math.floor(v * 8), cx = u * 4 + (row % 2) * 0.5, dx = (cx - Math.floor(cx) - 0.5) * 1, dy = (v * 8 - row - 0.5) * 0.5;
      const r = Math.hypot(dx, dy);
      const hole = Math.min(1, Math.max(0, (r - 0.1) / 0.16));
      const mesh = hole * hole * (3 - 2 * hole) * (0.82 + 0.18 * wave(u * 32));
      // lycra: fine columns of stitches
      const c = u * 16, k = Math.abs(c - Math.floor(c) - 0.5) * 2;
      const lycra = Math.sqrt(1 - k * k * 0.96) * (0.75 + 0.25 * wave(v * 16 + k * 0.5));
      // sock: larger V stitches
      const e = u * 8, m = Math.abs(e - Math.floor(e) - 0.5) * 2;
      const knit = Math.sqrt(1 - m * m * 0.98) * (0.55 + 0.45 * wave(v * 10 - m * 0.55));
      // suede: soft grain
      const grain = (at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1)) / 8 + (at(x >> 1, y >> 1) + at((x >> 1) + 64, y >> 1)) / 4;
      [mesh, lycra, knit, grain].forEach((h, i) => {
        const b = Math.round(255 * Math.min(1, Math.max(0, h)));
        d[(y * S + x) * 4 + i] = b;
        sum[i] += b;
      });
    }
  }
  for (let i = 0; i < 4; i++) WEAVE_MEAN[i] = sum[i] / S / S / 255;
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// What the three materials share: one look at the aux map (R what the folds
// and the other parts of the body hide of the sky, G roughness, B where the
// colour of the look applies; on the kit how much folds and seams darken it),
// and a sun that does not reach into the folds (the shadow map of the world is
// far too coarse for them).
const PARS = /* glsl */ `
uniform sampler2D auxMap;
uniform vec3 tint;
float bodyAO = 1.0;
vec3 bodyAux;
#ifdef BODY_FIX
varying float vLight;
#endif
float ownLight = 1.0;
void RE_Direct_Body( const in IncidentLight light, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  IncidentLight l = light;
  float nl = saturate( dot( geometryNormal, l.direction ) );
  l.color *= ownLight * mix( 1.0, saturate( nl + 2.0 * bodyAO * bodyAO - 1.0 ), 0.65 );
  RE_Direct_Physical( l, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #ifdef BODY_SKIN
  // light travels under the skin: the shade starts softly, and red
  const vec3 w = vec3( 0.34, 0.17, 0.12 );
  vec3 d = vec3( dot( geometryNormal, l.direction ) ), e = clamp( d + w, 0.0, 1.0 );
  vec3 soft = mix( e * e / ( 4.0 * w ), vec3( nl ), step( w, d ) );
  reflectedLight.directDiffuse += l.color * ( soft - nl ) * BRDF_Lambert( material.diffuseContribution );
  #endif
}
#undef RE_Direct
#define RE_Direct RE_Direct_Body
#ifdef BODY_SKIN
uniform vec3 hair;
#endif
#ifdef BODY_KIT
uniform vec3 panel;
uniform vec3 trim;
uniform vec3 accent;
uniform float mapSize;
uniform vec2 mapSharp;
varying vec4 vKind; // jersey, lycra, sock, glove
#endif
#ifdef BODY_WEAVE
uniform sampler2D weaveMap;
uniform vec4 weaveScale;
uniform vec4 weaveSize;
uniform vec4 weaveMean;
#endif
`;
const MAP = /* glsl */ `
ownLight = ownShade();
bodyAux = texture2D( auxMap, vMapUv ).rgb;
bodyAO = bodyAux.r;
#ifdef BODY_KIT
bodyAO *= 0.2 + 0.8 * vLight; // (a fabric this thin lets some light through)
#elif defined( BODY_FIX )
bodyAO *= vLight;
#endif
#ifdef BODY_KIT
{
  // R: grey of the fabric or of the print, G: where it is dyed in the colour
  // of the look, B: the dark panels. The borders are stored as soft ramps and
  // drawn sharp here, however near the camera comes. (On the lycra B is
  // white print, for nothing there is dyed dark)
  vec3 kit = texture2D( map, vMapUv ).rgb;
  vec2 px = fwidth( vMapUv ) * mapSize;
  vec2 print = saturate( ( kit.gb - 0.5 ) * clamp( mapSharp.y / max( 0.02, max( px.x, px.y ) ), 1.0, mapSharp.x ) + 0.5 );
  float grey = pow( kit.r, 2.2 );
  vec3 ink = mix( vec3( 1.0 ), trim, vKind.x * smoothstep( 0.15, 0.4, grey ) ) * mix( vec3( 0.90, 0.97, 1.16 ), vec3( 1.0 ), smoothstep( 0.02, 0.2, grey ) );
  vec3 dye = mix( mix( tint, accent, vKind.z ), panel, print.y );
  diffuseColor.rgb *= mix( grey * mix( ink, dye, print.x ), vec3( 0.76 ), vKind.y * print.y ) * ( bodyAux.b / 0.75 );
}
#elif defined( BODY_SKIN )
diffuseColor.rgb *= texture2D( map, vMapUv ).rgb * mix( hair, tint, bodyAux.b );
#else
// (a wide step: the mask comes from a JPEG of half the size, and what it lacks
// of 1 would be white on a black helmet)
diffuseColor.rgb *= texture2D( map, vMapUv ).rgb * mix( vec3( 1.0 ), tint, smoothstep( 0.04, 0.25, bodyAux.b ) );
#endif
#ifdef BODY_WEAVE
vec2 weaveUv = vMapUv * dot( weaveScale, vKind );
float weave0 = dot( texture2D( weaveMap, weaveUv ), vKind );
diffuseColor.rgb *= 1.0 + 0.34 * ( weave0 - dot( weaveMean, vKind ) );
#endif
`;
const NORMAL = /* glsl */ `
#ifdef BODY_WEAVE
{
  vec2 dx = dFdx( weaveUv ), dy = dFdy( weaveUv );
  float hx = dot( texture2D( weaveMap, weaveUv + dx ), vKind ) - weave0, hy = dot( texture2D( weaveMap, weaveUv + dy ), vKind ) - weave0;
  vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition );
  vec3 r1 = cross( py, normal ), r2 = cross( normal, px );
  float det = dot( px, r1 );
  // where the pose squeezes the fabric, its grain gets lower, not steeper
  float room = dot( weaveSize, vKind ), loose = abs( det ) / max( 1e-12, room * room * abs( dx.x * dy.y - dx.y * dy.x ) );
  vec3 g = sign( det ) * ( hx * r1 + hy * r2 ) * 0.00017 * min( 1.0, loose * 1.3 );
  normal = normalize( abs( det ) * normal - g );
}
#endif
`;
// The relief of the gear is a JPEG: where nothing is modelled it is still a
// little off flat, in blocks that a glossy helmet would show in the sun.
const RELIEF = /* glsl */ `
vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
mapN.xy *= smoothstep( 0.005, 0.03, length( mapN.xy ) );
normal = normalize( tbn * mapN );
`;
const OCCLUSION = /* glsl */ `
{
  reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion( bodyAO, material.diffuseContribution );
  #ifdef BODY_SKIN
  // the light of the grass loses most of its green under the skin
  vec3 sky = reflectedLight.indirectDiffuse / max( material.diffuseContribution, vec3( 0.004 ) );
  reflectedLight.indirectDiffuse = material.diffuseContribution * mix( sky, vec3( 1.13, 0.96, 0.89 ) * luminance( sky ), 0.8 );
  #endif
  float so = computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), bodyAO, material.roughness );
  reflectedLight.indirectSpecular *= computeMultiBounceOcclusion( so, material.specularColorBlended );
  #ifdef USE_SHEEN
  sheenSpecularIndirect *= bodyAO;
  #endif
}
`;
// The fibres of a light fabric glow at grazing angles, those of black lycra
// hardly do.
const SHEEN = /* glsl */ `
#ifdef USE_SHEEN
material.sheenColor *= mix( 0.12, 1.0, sqrt( saturate( luminance( diffuseColor.rgb ) * 1.4 ) ) );
#endif
`;
// The table of fixTexture. fix: the rows of the vertex for the left and for the
// right joint (0: none, negative: of its mirror image); fixAt: how far each of
// the two is bent, in columns.
const FIX_PARS = /* glsl */ `
attribute vec2 fix;
uniform sampler2D fixMap;
uniform vec2 fixAt;
varying float vLight;
vec3 fixMove = vec3( 0.0 ), fixTurn = vec3( 0.0 );
void bodyFix() {
  vLight = 1.0;
  for ( int b = 0; b < 2; b ++ ) {
    float r = b == 0 ? fix.x : fix.y, t = b == 0 ? fixAt.x : fixAt.y;
    if ( r == 0.0 ) continue;
    int i = int( abs( r ) - 0.5 ), k = int( t ), y = i % ${FIX_H}, x = 2 * ( i / ${FIX_H} * BODY_FIX + k );
    vec3 side = vec3( sign( r ), 1.0, 1.0 );
    vec4 m = mix( texelFetch( fixMap, ivec2( x, y ), 0 ), texelFetch( fixMap, ivec2( x + 2, y ), 0 ), t - float( k ) );
    fixMove += m.xyz * side;
    vLight *= m.w;
    fixTurn += mix( texelFetch( fixMap, ivec2( x + 1, y ), 0 ).xyz, texelFetch( fixMap, ivec2( x + 3, y ), 0 ).xyz, t - float( k ) ) * side;
  }
}
`;

// Drawn apart from the landscape the rider has a shadow map of its own (see
// apart()), and its alpha says where it is.
const OWN_VERTEX = /* glsl */ `
{
  vec4 o = ownMatrix * modelMatrix * vec4( transformed + objectNormal * 0.012, 1.0 );
  vOwn = o.xyz / o.w;
}
`;
const OWN_PARS = /* glsl */ `
uniform highp sampler2DShadow ownMap;
uniform float own;
varying vec3 vOwn;
float ownShade() {
  if ( own < 0.5 ) return 1.0;
  float s = 0.0;
  for ( int i = 0; i < 4; i ++ ) s += textureGrad( ownMap, vec3( vOwn.xy + ( vec2( i & 1, i >> 1 ) - 0.5 ) * 0.0032, vOwn.z + 0.001 ), vec2( 0.0 ), vec2( 0.0 ) );
  return s * 0.25;
}
`;

function dress(material, name, uniforms, land) {
  const kit = material.defines.BODY_KIT !== undefined, fix = material.defines.BODY_FIX !== undefined, gear = name === 'gear';
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, land && land.uniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + OWN_PARS + (land ? land.fragment : '') + PARS)
      .replace('#include <map_fragment>', MAP + (land ? `ownLight *= ${land.value};\n` : ''))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * bodyAux.g;')
      .replace('#include <normal_fragment_maps>', gear ? RELIEF : '#include <normal_fragment_maps>\n' + NORMAL)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + SHEEN)
      .replace('#include <aomap_fragment>', OCCLUSION + (land ? land.end : ''))
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif ( own > 0.5 ) gl_FragColor.a = 1.0;');
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 ownMatrix;\nvarying vec3 vOwn;\n' + (land ? land.vertex : ''))
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + OWN_VERTEX + (land ? land.at('(modelMatrix * vec4(transformed, 1.0)).xyz') : ''));
    if (kit) {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float kind;\nvarying vec4 vKind;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvKind = vec4( equal( vec4( kind ), vec4( 0.0, 1.0, 2.0, 3.0 ) ) );');
    }
    if (fix) {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\n' + FIX_PARS)
        .replace('#include <beginnormal_vertex>', 'bodyFix();\n#include <beginnormal_vertex>\nobjectNormal = normalize( objectNormal + fixTurn );')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += fixMove;');
    }
  };
  material.customProgramCacheKey = () => 'body3d-' + name + (land ? '-land' + land.key : '');
  return material;
}

// The same moves for the shadow map, all in one: see shadeShape().
const SHADE_PARS = /* glsl */ `
attribute vec2 fix;
uniform sampler2D kitMap;
uniform sampler2D skinMap;
uniform vec2 kitAt;
uniform vec2 skinAt;
vec3 shadeFix( float r, float kit, float skin ) {
  if ( r == 0.0 ) return vec3( 0.0 );
  int i = int( abs( r ) - 0.5 );
  bool flesh = i >= ${FLESH};
  if ( flesh ) i -= ${FLESH};
  float t = flesh ? skin : kit;
  int k = int( t ), y = i % ${FIX_H}, x = 2 * ( i / ${FIX_H} * ( flesh ? SKIN_FIX : KIT_FIX ) + k );
  vec3 a, b;
  if ( flesh ) {
    a = texelFetch( skinMap, ivec2( x, y ), 0 ).xyz;
    b = texelFetch( skinMap, ivec2( x + 2, y ), 0 ).xyz;
  } else {
    a = texelFetch( kitMap, ivec2( x, y ), 0 ).xyz;
    b = texelFetch( kitMap, ivec2( x + 2, y ), 0 ).xyz;
  }
  return mix( a, b, t - float( k ) ) * vec3( sign( r ), 1.0, 1.0 );
}
`;
function shadowMaterial({ fabric, skin }, { fix }) {
  // The backs, as in every shadow map. (shadowSide has to say so too: where the
  // caster has no other material than this one, three would turn it over at
  // every drawing of the map, and the rider would be speckled by his own shadow.)
  const m = new THREE.MeshDepthMaterial({ side: THREE.BackSide, shadowSide: THREE.BackSide, colorWrite: false });
  m.defines = { KIT_FIX: fix.fabric.angles[2], SKIN_FIX: fix.skin.angles[2] };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { kitMap: fabric.fixMap, kitAt: fabric.fixAt, skinMap: skin.fixMap, skinAt: skin.fixAt });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\n' + SHADE_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += shadeFix( fix.x, kitAt.x, skinAt.x ) + shadeFix( fix.y, kitAt.y, skinAt.y );');
  };
  m.customProgramCacheKey = () => 'body3d-shadow';
  return m;
}

// Glasses: a dark pane with a coat that mirrors blue in front and warmer
// toward the edges, in the light that is really around; what is behind it
// stays faintly visible.
function lensMaterial() {
  const lens = new THREE.MeshStandardMaterial({ color: '#0a0b0e', roughness: 0.06, metalness: 0, transparent: true, defines: { STANDARD: '', USE_UV: '' } });
  lens.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace('#include <map_fragment>', 'float edge = 1.0 - abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) );\ndiffuseColor.a = mix( 0.80, 1.0, smoothstep( 0.0, 0.75, edge ) );')
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
         vec3 coat = mix( vec3( 0.10, 0.27, 0.52 ), vec3( 0.34, 0.16, 0.42 ), smoothstep( 0.10, 0.62, edge ) );
         coat = mix( coat, vec3( 0.62, 0.30, 0.22 ), smoothstep( 0.45, 0.95, edge ) );
         material.specularColor = material.specularColorBlended = coat;`,
      );
  };
  lens.customProgramCacheKey = () => 'body3d-lens';
  return lens;
}

export class Body3D extends THREE.Group {
  constructor({ jersey, helmet, skin, bike = 'new', quality = level, shadeLayer, land = null } = {}) {
    super();
    const set = sets[quality];
    if (!model || !set?.maps) throw new Error('Body3D: call preloadBody() and wait for it first');
    const { rig, geometry, size, fixes } = model, { maps } = set, { weave, sheen, sharp, print } = LEVELS[quality];
    set.users++;
    set.asked = -1e9; // (from here on it is `users` that keeps the pictures)
    this.quality = quality;
    this._set = set;
    const color = () => ({ value: new THREE.Color() });
    this.tints = { jersey: color(), helmet: color(), skin: color(), hair: color(), panel: color(), trim: color(), accent: color() };
    this.setLook({ jersey, helmet, skin });

    this._own = { own: { value: 0 }, ownMap: { value: null }, ownMatrix: { value: new THREE.Matrix4() } };
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const at = (k, uniforms) => Object.assign(uniforms, this._own, { fixMap: { value: fixes[k] }, fixAt: { value: new THREE.Vector2() } });
    const bend = (k) => ({ BODY_FIX: rig.fix[k].angles[2] });
    const cloth = { color: new THREE.Color().setScalar(FABRIC_GAIN), map: maps.kit_data, normalMap: maps.kit_normal };
    const defines = { STANDARD: '', BODY_KIT: '', ...bend('fabric'), ...(weave && { BODY_WEAVE: '' }) };
    this._fix = {
      fabric: at('fabric', {
        auxMap: { value: maps.kit_aux }, tint: this.tints.jersey, panel: this.tints.panel, trim: this.tints.trim, accent: this.tints.accent, mapSize: { value: print }, mapSharp: { value: new THREE.Vector2(...sharp) },
        ...(weave && {
          weaveMap: { value: maps.weave }, weaveMean: { value: new THREE.Vector4(...WEAVE_MEAN) }, weaveSize: { value: new THREE.Vector4(...WEAVE_SIZE) },
          weaveScale: { value: new THREE.Vector4(...WEAVE_SIZE.map((m) => size.fabric / m)) },
        }),
      }),
      skin: at('skin', { auxMap: { value: maps.skin_aux }, tint: this.tints.skin, hair: this.tints.hair }),
    };
    const fabric = dress(
      sheen
        ? new THREE.MeshPhysicalMaterial({ ...cloth, sheen: 0.28, sheenRoughness: 0.55, sheenColor: '#ffffff', specularIntensity: 0.55, defines: { ...defines, PHYSICAL: '' } })
        : std({ ...cloth, defines }),
      'fabric-' + quality,
      this._fix.fabric,
      land,
    );
    const flesh = dress(std({ map: maps.skin_color, normalMap: maps.skin_normal, defines: { STANDARD: '', BODY_SKIN: '', ...bend('skin') } }), 'skin', this._fix.skin, land);
    const gear = dress(std({ map: maps.gear_color, normalMap: maps.gear_normal, defines: { STANDARD: '' } }), 'gear', { ...this._own, auxMap: { value: maps.gear_aux }, tint: this.tints.helmet }, land);
    this.materials = { fabric, skin: flesh, gear, lens: lensMaterial() };

    // the bones are not in the scene: their matrices, in the frame of this
    // group, are written straight into the skeleton
    this.bones = rig.names.map((n) => Object.assign(new THREE.Bone(), { name: n }));
    this.skeleton = new THREE.Skeleton(this.bones, rig.inverses);
    this._j = limbs();
    this._f = rig.frames();
    this._hands = new Hands(rig.grips[bike] ? bike : 'new');
    this.shapes = []; // [the shape of a mesh, is it only for the shadow]
    const add = (k, material) => {
      // (its own view of the shape, which riders share: how much of it is drawn)
      const g = new THREE.BufferGeometry(), all = geometry[k];
      for (const [name, a] of Object.entries(all.attributes)) g.setAttribute(name, a);
      g.setIndex(all.index);
      g.userData = all.userData;
      this.shapes.push([g, k === 'shade']);
      const m = new THREE.SkinnedMesh(g, material);
      m.name = k;
      m.bindMode = THREE.DetachedBindMode;
      m.bind(this.skeleton, new THREE.Matrix4());
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0.12), 1.15); // holds every posture
      this.add(m);
      return m;
    };
    this.meshes = Object.keys(this.materials).map((k) => {
      const m = add(k, this.materials[k]);
      m.receiveShadow = true;
      return m;
    });
    if (shadeLayer !== undefined) {
      const c = (this.caster = add('shade', shadowMaterial(this._fix, rig)));
      c.customDepthMaterial = c.material;
      c.castShadow = true;
      c.layers.set(shadeLayer);
    }
    this.detail(0);
  }

  // How much is drawn of the shape: see detail() in bike3d.js.
  detail(level) {
    for (const [g, dark] of this.shapes) {
      const { levels } = g.userData;
      if (levels) g.setDrawRange(...levels[Math.min(levels.length - 1, dark ? Math.max(2, level) : level)]);
    }
  }

  // For a picture in which the rider is drawn apart from the landscape. o:
  // { map: depth texture of `shade` seen from the sun, matrix: from the world
  // to its texels }, or null: with the landscape again.
  apart(o) {
    this._own.own.value = o ? 1 : 0;
    this._own.ownMap.value = o ? o.map : null;
    if (o) this._own.ownMatrix.value = o.matrix;
  }

  // Colours only: no need to build another rider for them.
  setLook(look) {
    const T = this.tints;
    for (const k of Object.keys(LOOK)) T[k].value.set((look && look[k]) || LOOK[k]);
    const light = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    // what is white on a coloured jersey turns dark on a light one, and its
    // darker panels turn to charcoal (a darker yellow would be olive)
    const j = T.jersey.value, l = light(j), pale = THREE.MathUtils.smoothstep(l, 0.24, 0.4);
    T.panel.value.copy(j).multiplyScalar(0.36).lerp(CHARCOAL, pale);
    T.trim.value.setRGB(1, 1, 1);
    T.accent.value.copy(j);
    if (l > 0.4) T.trim.value.copy(CHARCOAL).multiplyScalar(1.2);
    if (l > 0.6) T.accent.value.copy(CHARCOAL);
    // brown hair on a fair skin, black on a dark one
    T.hair.value.setRGB(0.012, 0.0095, 0.008).lerp(BROWN, THREE.MathUtils.smoothstep(light(T.skin.value), 0.1, 0.5)).multiplyScalar(SKIN_GAIN);
    T.skin.value.multiplyScalar(SKIN_GAIN);
  }

  // Brings the pictures to the graphics card and compiles the shaders before
  // the first frame that needs them, in small steps. scene: the one whose
  // lights, fog and environment the rider will have.
  async prepare(renderer, camera, scene = null) {
    for (const t of [...Object.values(this._set.maps), ...Object.values(model.fixes)]) {
      renderer.initTexture(t);
      await new Promise((ok) => setTimeout(ok));
    }
    await renderer.compileAsync(this, camera, scene);
  }

  pose(joints) {
    const { rig } = model;
    rig.solve(joints, this._hands, this._j, this._f, this.bones);
    for (const k of ['fabric', 'skin']) {
      const { driver, angles: [from, to, n] } = rig.fix[k];
      const at = (side) => Math.min(n - 1.001, Math.max(0, ((this._f.drivers[driver + side].x - from) / (to - from)) * (n - 1)));
      this._fix[k].fixAt.value.set(at('L'), at('R'));
    }
  }

  setEnvironment(tex, intensity = 0.9) {
    for (const m of Object.values(this.materials)) {
      // (another picture of the same kind needs no other program)
      if (!m.envMap !== !tex || m.envMap?.mapping !== tex?.mapping || m.envMap?.image?.height !== tex?.image?.height) m.needsUpdate = true;
      m.envMap = tex;
      m.envMapIntensity = intensity;
    }
  }

  dispose() {
    if (!this.skeleton) return;
    this.removeFromParent();
    this.skeleton.dispose(); // (its texture of matrices)
    this.skeleton = null;
    this._set.users--;
    // (what belongs to all the riders stays)
    for (const [g] of this.shapes) {
      g.index = null;
      g.attributes = {};
      g.dispose();
    }
    // The materials go a little later: a rider built in the meantime (each new
    // colour in the profile screen) finds the shaders still compiled.
    setTimeout(() => {
      for (const m of Object.values(this.materials)) m.dispose();
      this.caster?.material.dispose();
      release();
    }, 4000);
  }
}
