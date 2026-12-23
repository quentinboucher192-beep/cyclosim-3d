// What the water mirrors where the scene is not drawn a second time: the land
// all around as it is seen from the water near the rider (its outline, its
// colours in the haze, the trees where the photo shows a forest), in a small
// picture made again on the way, a little at a time. Across: the direction;
// upwards: how high (the root of its sine). Alpha: land (1) or sky (0).
import * as THREE from 'three';
import { HORIZON } from './sky.js';

const AZ = 256, EL = 32, FAR = 14000;
export const LAND_TOP = 0.8, LAND_ROWS = EL; // sine of the highest row
const AGAIN = 70; // made again every so many metres
const STEPS = 14; // from one to the next, in so many steps

const srgb = (v) => 255 * (v <= 0.0031308 ? Math.max(0, v) * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055);
const linear = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

export class Skyline {
  constructor(field, slices) {
    this.field = field;
    this.slices = slices;
    this.px = new Uint8Array(AZ * EL * 4);
    this.next = new Uint8Array(AZ * EL * 4);
    const t = (this.tex = new THREE.DataTexture(this.px, AZ, EL, THREE.RGBAFormat, THREE.UnsignedByteType));
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    this.at = new THREE.Vector3(); // from where it is seen
    this.c = null;
    this.left = 0;
    this.busy = false;
  }

  // Open water near the rider, whose level is y: seen from the road, the bank
  // on which he stands (12 m over a lake) would hide the whole sky.
  *_afloat(x, y, z) {
    const f = this.field, geo = f.geo, wet = (X, Z) => geo.waterAt(X, Z) > 0.6 && Math.abs(f.height(X, Z, null, true) - y) < 2.5;
    if (geo) for (const r of [0, 30, 60, 100, 150, 220, 320]) {
      let best = null, most = 5;
      yield;
      for (let k = 0; k < (r ? 16 : 1); k++) {
        const X = x + r * Math.cos((k * Math.PI) / 8), Z = z + r * Math.sin((k * Math.PI) / 8);
        if (!wet(X, Z)) continue;
        let n = 0;
        for (let q = 0; q < 8; q++) if (wet(X + 35 * Math.cos((q * Math.PI) / 4), Z + 35 * Math.sin((q * Math.PI) / 4))) n++;
        if (n > most) {
          most = n;
          best = [X, Z];
        }
      }
      if (best) return best;
    }
    return [x, z];
  }

  // (a job, see slices.js)
  *_draw(x, y, z) {
    [x, z] = yield* this._afloat(x, y, z);
    this.to = new THREE.Vector3(x, y, z);
    const f = this.field, geo = f.geo, px = this.next, rgb = [0, 0, 0], col = [0, 0, 0], H = [HORIZON.r, HORIZON.g, HORIZON.b];
    const own = [0, 0, 0], plain = [58, 74, 42];
    for (let i = 0; i < AZ; i++) {
      if (i % 2 === 0) yield;
      const a = ((i + 0.5) / AZ) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      let row = 0, top = 0, afloat = false;
      for (let v = 0; v < EL; v++) px[(v * AZ + i) * 4 + 3] = 0;
      for (let t = 10; t < FAR; t = t * 1.1 + 3) {
        const X = x + c * t, Z = z + s * t, water = geo ? geo.waterAt(X, Z) : 0;
        let h = f.height(X, Z, null, true) - y;
        // (a river too narrow for that: what comes before it does not count)
        if (!afloat && water > 0.5 && h < 2.5 && t < 400) {
          afloat = true;
          for (let v = 0; v <= Math.min(EL - 1, row + 1); v++) px[(v * AZ + i) * 4 + 3] = 0;
          row = top = 0;
        }
        const [r, g, b] = geo && geo.color(X, Z, rgb) ? rgb : plain;
        // (dark and green: a forest stands there)
        const l = 0.3 * r + 0.59 * g + 0.11 * b, wood = b > g + 6 ? 0 : Math.max(0, Math.min(1, (92 - l) / 30));
        if (geo && water < 0.3) h += 1.2 + 12 * wood;
        const e = h / Math.hypot(t, h);
        if (e <= top) continue;
        top = e;
        const to = Math.min(EL, Math.sqrt(e / LAND_TOP) * EL);
        // (its light, then the air in between: see light.js)
        const far = t * 6.8e-5, dim = 0.86 - 0.3 * wood;
        own[0] = linear[r | 0] * dim * 1.05;
        own[1] = linear[g | 0] * dim;
        own[2] = linear[b | 0] * dim * 0.85;
        for (let q = 0; q < 3; q++) {
          const k = 1 - Math.exp(-far * [0.78, 1, 1.4][q]);
          col[q] = srgb(own[q] * (1 - k) + H[q] * [0.62, 0.8, 1][q] * k);
        }
        for (let v = row; v < EL; v++) {
          const o = (v * AZ + i) * 4, k = Math.max(0, Math.min(1, to - v));
          if (v > row && k === 0 && v > to + 1) break;
          px[o] = col[0];
          px[o + 1] = col[1];
          px[o + 2] = col[2];
          px[o + 3] = Math.max(v === row ? px[o + 3] : 0, 255 * k);
        }
        row = Math.floor(to);
        if (row >= EL) break;
      }
      // (above it: sky, with the colours of the land below: no dark hair)
      for (let v = row + 1; v < EL; v++) {
        const o = (v * AZ + i) * 4, q = o - AZ * 4;
        px[o] = px[q];
        px[o + 1] = px[q + 1];
        px[o + 2] = px[q + 2];
        px[o + 3] = 0;
      }
    }
  }

  update(x, y, z, sync = false) {
    if (this.left && !this.busy) {
      const k = 1 / this.left--, a = this.px, b = this.next;
      for (let i = 0; i < a.length; i++) a[i] += Math.round((b[i] - a[i]) * k);
      this.at.lerp(this.to, k);
      this.tex.needsUpdate = true;
    }
    if (this.busy || (this.c && Math.hypot(x - this.c[0], z - this.c[1]) < AGAIN)) return;
    if (typeof y === 'function') y = y(); // (the level of the water, only when it is needed)
    const first = !this.c;
    this.c = [x, z];
    this.busy = true;
    const done = () => {
      this.busy = false;
      this.left = first ? 1 : STEPS;
    }, job = this._draw(x, y, z);
    if (sync || !this.slices) {
      while (!job.next().done);
      done();
      if (first) this.update(x, y, z);
    } else this.slices.do(job, 'eau').then(done, () => (this.busy = false));
  }

  dispose() {
    this.tex.dispose();
  }
}
