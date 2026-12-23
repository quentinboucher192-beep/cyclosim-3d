// The box and the sphere around a shape: the same ones as those of three.js,
// but read straight from the list of its points. Point by point through its
// objects, it takes 5 ms for the ground of one tile, a tenth of that here.
import * as THREE from 'three';

// (only for a plain list: the others are left to three.js)
const plain = (g) => {
  const p = g.attributes.position;
  return p && p.isBufferAttribute && !p.isInterleavedBufferAttribute && p.itemSize === 3 && !p.normalized && p.array instanceof Float32Array && !g.morphAttributes.position ? p : null;
};
const LO = new THREE.Vector3(), HI = new THREE.Vector3();
function corners(a, n) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let o = 0; o < n; o += 3) {
    const x = a[o], y = a[o + 1], z = a[o + 2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  LO.set(x0, y0, z0);
  HI.set(x1, y1, z1);
}

const G = THREE.BufferGeometry.prototype, boxOf = G.computeBoundingBox, sphereOf = G.computeBoundingSphere;
G.computeBoundingBox = function () {
  const p = plain(this);
  if (!p || !p.count) return void boxOf.call(this);
  corners(p.array, p.count * 3);
  if (!this.boundingBox) this.boundingBox = new THREE.Box3();
  this.boundingBox.min.copy(LO);
  this.boundingBox.max.copy(HI);
};
G.computeBoundingSphere = function () {
  const p = plain(this);
  if (!p || !p.count) return void sphereOf.call(this);
  const a = p.array, n = p.count * 3;
  corners(a, n);
  if (!this.boundingSphere) this.boundingSphere = new THREE.Sphere();
  const c = this.boundingSphere.center.addVectors(LO, HI).multiplyScalar(0.5), { x, y, z } = c;
  let r = 0;
  for (let o = 0; o < n; o += 3) {
    const dx = x - a[o], dy = y - a[o + 1], dz = z - a[o + 2], d = dx * dx + dy * dy + dz * dz;
    if (d > r) r = d;
  }
  // (a point that is not a number: three.js says so)
  if (!(r < Infinity)) return void sphereOf.call(this);
  this.boundingSphere.radius = Math.sqrt(r);
};
