// Procedural geometry helpers for the rider and bike: smooth swept bodies,
// tubes, lathes, limb orientation, two-bone IK and per-material batching.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const AX = new THREE.Vector3(1, 0, 0);
export const AY = new THREE.Vector3(0, 1, 0);
export const AZ = new THREE.Vector3(0, 0, 1);
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const _C = V(), _P = V(), _Q = V(), _T = V(), _N = V(), _B = V(), _S = V();

// ---- paths: (t in 0..1, out) => out ----
export function curveOf(points, { closed = false, type = 'centripetal' } = {}) {
  const c = new THREE.CatmullRomCurve3(points, closed, type);
  return (t, o) => c.getPointAt(Math.min(1, Math.max(0, t)), o);
}
export function lineOf(a, b) {
  return (t, o) => o.lerpVectors(a, b, t);
}
// Piecewise-linear path parameterised by arc length.
export function polyOf(points) {
  const acc = [0];
  for (let i = 1; i < points.length; i++) acc.push(acc[i - 1] + points[i].distanceTo(points[i - 1]));
  const total = acc[acc.length - 1];
  return (t, o) => {
    const d = Math.min(1, Math.max(0, t)) * total;
    let i = 1;
    while (i < acc.length - 1 && acc[i] < d) i++;
    const seg = acc[i] - acc[i - 1] || 1;
    return o.lerpVectors(points[i - 1], points[i], (d - acc[i - 1]) / seg);
  };
}

// Interpolated profile table: rows of [t, a, b, c, ...] -> f(t) = [a, b, c, ...],
// smoothstep-eased between rows so the silhouette stays soft.
export function table(rows) {
  return (t) => {
    let i = 1;
    while (i < rows.length - 1 && rows[i][0] < t) i++;
    const r0 = rows[i - 1], r1 = rows[i];
    let k = (t - r0[0]) / (r1[0] - r0[0] || 1);
    k = Math.min(1, Math.max(0, k));
    k = k * k * (3 - 2 * k);
    const out = [];
    for (let j = 1; j < r0.length; j++) out.push(r0[j] + (r1[j] - r0[j]) * k);
    return out;
  };
}
// Round an end of a profile: scale factor that goes to 0 at the very ends.
export function capScale(t, c0 = 0, c1 = 0) {
  let s = 1;
  if (c0 > 0 && t < c0) { const u = 1 - t / c0; s *= Math.sqrt(Math.max(0, 1 - u * u)); }
  if (c1 > 0 && t > 1 - c1) { const u = 1 - (1 - t) / c1; s *= Math.sqrt(Math.max(0, 1 - u * u)); }
  return s;
}

// Sweep elliptical (or super-elliptical) sections along a path.
//  section(t) -> [rx, ry, ox = 0, oy = 0, e = 1]
//   rx is measured along N (the `side` vector made perpendicular to the path),
//   ry along B = T x N; ox / oy shift the section centre; e < 1 squares it off.
//  side: a Vector3, or 'rmf' for a rotation-minimising frame (any path shape).
//  groups: [[tEnd, materialIndex], ...] splits the index buffer into groups.
export function sweep(path, section, opt = {}) {
  const { rings = 16, radial = 16, side = AX, spacing = 'cos', caps = [0, 0], groups = null } = opt;
  if (Array.isArray(path)) path = curveOf(path);
  const n = rings, m = radial, W = m + 1;
  const pos = new Float32Array((n + 1) * W * 3);
  const uv = new Float32Array((n + 1) * W * 2);
  const ts = [];
  for (let i = 0; i <= n; i++) ts.push(spacing === 'cos' ? 0.5 - 0.5 * Math.cos((Math.PI * i) / n) : i / n);
  const tangents = [];
  const degenerate = [];
  let haveN = false;
  for (let i = 0; i <= n; i++) {
    const t = ts[i];
    path(t, _C);
    path(Math.max(0, t - 1e-3), _P);
    path(Math.min(1, t + 1e-3), _Q);
    _T.subVectors(_Q, _P).normalize();
    tangents.push(_T.clone());
    if (side === 'rmf') {
      if (!haveN) {
        _S.copy(Math.abs(_T.x) < 0.9 ? AX : AY);
        _N.copy(_S).addScaledVector(_T, -_S.dot(_T)).normalize();
        haveN = true;
      } else {
        _N.addScaledVector(_T, -_N.dot(_T)).normalize();
      }
    } else {
      _S.copy(Math.abs(side.dot(_T)) > 0.985 ? (Math.abs(_T.y) < 0.9 ? AY : AZ) : side);
      _N.copy(_S).addScaledVector(_T, -_S.dot(_T)).normalize();
    }
    _B.crossVectors(_T, _N);
    const s = section(t);
    const k = capScale(t, caps[0], caps[1]);
    const rx = s[0] * k, ry = s[1] * k, ox = s[2] || 0, oy = s[3] || 0, e = s[4] || 1;
    degenerate.push(rx < 1e-5 && ry < 1e-5);
    for (let j = 0; j <= m; j++) {
      const a = (j / m) * Math.PI * 2;
      let c = Math.cos(a), sn = Math.sin(a);
      if (e !== 1) {
        c = Math.sign(c) * Math.pow(Math.abs(c), e);
        sn = Math.sign(sn) * Math.pow(Math.abs(sn), e);
      }
      const px = ox + c * rx, py = oy + sn * ry;
      const idx = (i * W + j) * 3;
      pos[idx] = _C.x + _N.x * px + _B.x * py;
      pos[idx + 1] = _C.y + _N.y * px + _B.y * py;
      pos[idx + 2] = _C.z + _N.z * px + _B.z * py;
      uv[(i * W + j) * 2] = j / m;
      uv[(i * W + j) * 2 + 1] = t;
    }
  }
  // Index buffer ordered by segment so material groups stay contiguous.
  const index = [];
  const geo = new THREE.BufferGeometry();
  let gStart = 0, gi = 0;
  for (let i = 0; i < n; i++) {
    if (groups) {
      const tm = (ts[i] + ts[i + 1]) / 2;
      while (gi < groups.length - 1 && tm > groups[gi][0]) {
        geo.addGroup(gStart, index.length - gStart, groups[gi][1]);
        gStart = index.length;
        gi++;
      }
    }
    for (let j = 0; j < m; j++) {
      const a = i * W + j, b = a + W, c = b + 1, d = a + 1;
      index.push(a, d, b, d, c, b);
    }
  }
  if (groups) geo.addGroup(gStart, index.length - gStart, groups[Math.min(gi, groups.length - 1)][1]);
  geo.setIndex(index);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  // Weld the seam and give closed ends a proper pole normal.
  const nor = geo.attributes.normal.array;
  for (let i = 0; i <= n; i++) {
    const a = i * W * 3, b = (i * W + m) * 3;
    if (degenerate[i]) {
      const t = tangents[i].clone().multiplyScalar(i === 0 ? -1 : 1);
      for (let j = 0; j <= m; j++) nor.set([t.x, t.y, t.z], (i * W + j) * 3);
      continue;
    }
    _P.set(nor[a] + nor[b], nor[a + 1] + nor[b + 1], nor[a + 2] + nor[b + 2]).normalize();
    nor.set([_P.x, _P.y, _P.z], a);
    nor.set([_P.x, _P.y, _P.z], b);
  }
  return geo;
}

// Straight tapered tube from a to b.
export function tube(a, b, r0, r1 = r0, { ex = 1, ey = 1, radial = 10, side = AX, e = 1 } = {}) {
  return sweep(lineOf(a, b), (t) => {
    const r = r0 + (r1 - r0) * t;
    return [r * ex, r * ey, 0, 0, e];
  }, { rings: 1, radial, side, spacing: 'lin' });
}

// Lathe around the X axis (wheels, hubs, rings). profile: [[radius, x], ...]
export function latheX(profile, segments = 32) {
  const g = new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), segments);
  g.rotateZ(-Math.PI / 2); // lathe axis Y -> X
  return g;
}
// Cylinder whose axis runs along X.
export function cylX(r, len, seg = 16, r2 = r) {
  const g = new THREE.CylinderGeometry(r2, r, len, seg);
  g.rotateZ(-Math.PI / 2);
  return g;
}

// ---- runtime helpers ----
const _y = V(), _x = V(), _z = V(), _m = new THREE.Matrix4();
// Point obj's +Y from a to b, keeping +X as close as possible to `lateral`.
export function orient(obj, a, b, lateral = AX) {
  _y.subVectors(b, a);
  const len = _y.length() || 1;
  _y.divideScalar(len);
  _x.copy(lateral).addScaledVector(_y, -lateral.dot(_y)).normalize();
  _z.crossVectors(_x, _y);
  _m.makeBasis(_x, _y, _z);
  obj.quaternion.setFromRotationMatrix(_m);
  obj.position.copy(a);
  return len;
}
// Matrix that maps +Y (unit length) onto segment a->b, for static batching.
export function segMatrix(a, b, lateral = AX) {
  const o = new THREE.Object3D();
  const len = orient(o, a, b, Math.abs(lateral.dot(_y.subVectors(b, a).normalize())) > 0.98 ? AZ : lateral);
  o.scale.set(1, len, 1);
  o.updateMatrix();
  return o.matrix;
}
// Orthonormal basis quaternion from forward (+Z) and up (+Y) hints.
export function basisQuat(forward, up, out = new THREE.Quaternion()) {
  _z.copy(forward).normalize();
  _y.copy(up).addScaledVector(_z, -up.dot(_z)).normalize();
  _x.crossVectors(_y, _z);
  _m.makeBasis(_x, _y, _z);
  return out.setFromRotationMatrix(_m);
}

const _d = V(), _p = V();
// Two-bone IK in 3D: joint position for bones l1 (root side) and l2.
export function twoBoneIK(root, end, l1, l2, pole, out) {
  _d.subVectors(end, root);
  let c = _d.length() || 1e-6;
  _d.divideScalar(c);
  c = Math.min(Math.max(c, Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4);
  const a = (l1 * l1 - l2 * l2 + c * c) / (2 * c);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  return out.copy(root).addScaledVector(_d, a).addScaledVector(_p, h);
}

// Collects static geometries per material and merges them into few meshes.
export class Batcher {
  constructor() {
    this.map = new Map();
  }
  add(mat, geo, matrix = null) {
    if (matrix) geo.applyMatrix4(matrix);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    if (!geo.index) {
      const idx = [];
      for (let i = 0; i < geo.attributes.position.count; i++) idx.push(i);
      geo.setIndex(idx);
    }
    geo.clearGroups();
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(geo);
    return geo;
  }
  build(parent, { cast = true, receive = true } = {}) {
    const meshes = [];
    for (const [mat, list] of this.map) {
      const g = mergeGeometries(list, false);
      for (const x of list) x.dispose();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.map.clear();
    return meshes;
  }
}
