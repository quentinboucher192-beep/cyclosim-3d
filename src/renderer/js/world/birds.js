// Life in the sky: birds of prey circling in the thermals above the valley
// (gliding, a few wing beats now and then) and a flock of small birds that
// crosses the road from time to time.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { DAY } from './day.js';

// A bird: body + two wings (the wing tips flap in the vertex shader).
function birdGeometry(span, body) {
  const h = span / 2;
  // x: right, y: up, z: forward
  const pos = [
    // body (a thin diamond)
    0, 0, body * 0.6, -body * 0.09, 0, 0, 0, 0, -body * 0.45,
    0, 0, body * 0.6, 0, 0, -body * 0.45, body * 0.09, 0, 0,
    // tail
    0, 0, -body * 0.35, -body * 0.16, 0, -body * 0.62, body * 0.16, 0, -body * 0.62,
    // left wing (inner, outer)
    -body * 0.06, 0, body * 0.18, -h * 0.5, 0, body * 0.12, -body * 0.06, 0, -body * 0.16,
    -h * 0.5, 0, body * 0.12, -h, 0, -body * 0.1, -h * 0.5, 0, -body * 0.2,
    -body * 0.06, 0, -body * 0.16, -h * 0.5, 0, body * 0.12, -h * 0.5, 0, -body * 0.2,
    // right wing
    body * 0.06, 0, body * 0.18, body * 0.06, 0, -body * 0.16, h * 0.5, 0, body * 0.12,
    h * 0.5, 0, body * 0.12, h * 0.5, 0, -body * 0.2, h, 0, -body * 0.1,
    body * 0.06, 0, -body * 0.16, h * 0.5, 0, -body * 0.2, h * 0.5, 0, body * 0.12,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill([0.0242, 0.0203, 0.0160]).flat(), 3)); // (#2b2722)
  g.computeVertexNormals();
  return g;
}

// A bird of prey seen from below or from the side: a round body, broad wings that
// end in fingers, a fan for its tail; brown, gold on the nape, paler behind the wing.
// (half its span: 1.05 m)
function raptorGeometry() {
  const P = [], C = [], I = [], add = (x, y, z, c) => (P.push(x, y, z), C.push(...c), P.length / 3 - 1);
  const DARK = [0.030, 0.021, 0.014], BACK = [0.052, 0.036, 0.024], PALE = [0.105, 0.082, 0.060], GOLD = [0.17, 0.092, 0.034], BEAK = [0.12, 0.09, 0.03], TIP = [0.017, 0.013, 0.010];
  // ---- the body: rings from the beak to the tail (z, height of its middle, radius)
  const rings = [[0.375, -0.012, 0.004, BEAK], [0.345, 0.0, 0.016, BEAK], [0.315, 0.008, 0.033, GOLD], [0.27, 0.01, 0.038, GOLD], [0.21, 0.004, 0.047, GOLD], [0.11, -0.004, 0.078, BACK], [0.0, -0.008, 0.086, DARK], [-0.13, -0.004, 0.066, DARK], [-0.27, 0.0, 0.03, BACK], [-0.34, 0.0, 0.008, BACK]], N = 8;
  rings.forEach(([z, y, q, c], i) => {
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      add(Math.cos(a) * q, y + Math.sin(a) * q * 0.9, z, c);
      if (!i) continue;
      const b = i * N, l = (k + 1) % N;
      I.push(b - N + k, b + k, b - N + l, b - N + l, b + k, b + l);
    }
  });
  // ---- the wings: [out, front, back], then six feathers apart from each other
  const wing = [[0.03, 0.15, -0.19], [0.13, 0.17, -0.215], [0.28, 0.20, -0.25], [0.44, 0.245, -0.262], [0.58, 0.25, -0.235], [0.70, 0.225, -0.175], [0.78, 0.19, -0.115]];
  const tips = [[0.985, 0.185], [1.045, 0.115], [1.05, 0.03], [1.015, -0.05], [0.95, -0.115], [0.87, -0.155]];
  for (const e of [1, -1]) {
    const from = P.length / 3, flat = (a, b, c) => I.push(...(e > 0 ? [a, b, c] : [a, c, b]));
    for (const [x, f, b] of wing) for (const [t, y, c] of [[0, 0, DARK], [0.3, 0.028, BACK], [0.62, 0.014, PALE], [1, -0.006, DARK]]) add(e * x, y * (1 - x * 0.5) + 0.012, f + (b - f) * t, c);
    for (let i = 0; i + 1 < wing.length; i++) for (let k = 0; k < 3; k++) {
      const a = from + i * 4 + k;
      flat(a, a + 1, a + 4);
      flat(a + 4, a + 1, a + 5);
    }
    const [x0, f0, b0] = wing[6];
    tips.forEach(([x, z], k) => {
      const at = (t) => f0 + (b0 - f0) * t, a = at(k / 6 + 0.005), b = at((k + 1) / 6 - 0.005), up = 0.035 + 0.012 * (5 - k), dx = x - x0, dz = z - (a + b) / 2, l = Math.hypot(dx, dz), w = 0.021;
      const A = add(e * x0, 0.014, a, BACK), B = add(e * x0, 0.010, b, PALE), m = [x0 + dx * 0.62, (a + b) / 2 + dz * 0.62], D = add(e * (m[0] + (w * -dz) / l), up * 0.4, m[1] + (w * dx) / l, TIP), E = add(e * (m[0] + (w * dz) / l), up * 0.4, m[1] - (w * dx) / l, TIP), F = add(e * x, up, z, TIP);
      flat(A, B, D);
      flat(D, B, E);
      flat(D, E, F);
    });
  }
  // ---- the tail
  const mid = add(0, 0.004, -0.22, BACK), fan = [];
  for (let k = 0; k <= 6; k++) {
    const a = (k / 6 - 0.5) * 0.92;
    fan.push([add(Math.sin(a) * 0.2, 0.004, -0.2 - Math.cos(a) * 0.29, PALE), add(Math.sin(a) * 0.29, 0.0, -0.2 - Math.cos(a) * (0.4 + 0.012 * (k % 2)), TIP)]);
    if (k) I.push(mid, fan[k][0], fan[k - 1][0], fan[k - 1][0], fan[k][0], fan[k][1], fan[k - 1][0], fan[k][1], fan[k - 1][1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

function birdMaterial(span, flap) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    // (half its span, how fast it beats: one program for all the birds)
    sh.uniforms.uTime = BIRD_TIME;
    sh.uniforms.uBird = { value: new THREE.Vector2(span / 2, flap) };
    sh.vertexShader =
      'uniform float uTime;\nuniform vec2 uBird;\nattribute float aPhase;\nattribute float aFlap;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float w = abs(transformed.x) / uBird.x;
          // flapping: aFlap 0 = gliding (wings slightly raised), 1 = beating
          float beat = sin(uTime * uBird.y + aPhase);
          float lift = mix(0.12, beat * 0.75, aFlap);
          transformed.y += w * lift * uBird.x * (0.6 + 0.4 * w);
          transformed.z -= w * w * 0.08 * uBird.x * aFlap * beat;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'bird';
  return m;
}

const BIRD_TIME = { value: 0 };

export class Birds {
  constructor(scene, heightAt) {
    this.scene = scene;
    this.heightAt = heightAt;
    this.rnd = mulberry32(2024);
    this.group = new THREE.Group();
    scene.add(this.group);
    // birds of prey (eagles in the mountains, 2.1 m; buzzards lower down)
    this.raptors = this._mesh(raptorGeometry(), birdMaterial(2.1, 4.2), 3);
    // small birds (finches, swallows) in a flock
    this.flockN = 16;
    this.small = this._mesh(birdGeometry(0.32, 0.16), birdMaterial(0.32, 26), this.flockN);
    this.begin();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
  }

  // For each ride: the same birds, at the same moments.
  begin() {
    this.rnd = mulberry32(2024);
    for (let k = 3 + this.flockN; k--; ) this.rnd(); // (those of the wings: see _mesh)
    this.aloft = [];
    this.asked = null;
    this.flock = { active: false, t: 0, wait: 6 + this.rnd() * 10 };
    this.offsets = Array.from({ length: this.flockN }, () => new THREE.Vector3((this.rnd() - 0.5) * 14, (this.rnd() - 0.5) * 4, (this.rnd() - 0.5) * 10));
  }

  _mesh(geo, mat, n) {
    const im = new THREE.InstancedMesh(geo, mat, n);
    const phase = new Float32Array(n), flap = new Float32Array(n);
    for (let i = 0; i < n; i++) phase[i] = this.rnd() * 6.28;
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    geo.setAttribute('aFlap', new THREE.InstancedBufferAttribute(flap, 1));
    im.frustumCulled = false;
    im.castShadow = false;
    this.group.add(im);
    return im;
  }

  _set(im, i, x, y, z, yaw, bank, pitch = 0) {
    this._e.set(pitch, yaw, bank, 'YXZ');
    this._q.setFromEuler(this._e);
    this._p.set(x, y, z);
    this._m.compose(this._p, this._q, this._s);
    im.setMatrixAt(i, this._m);
  }

  // x, z: the rider; fx, fz: direction of travel; dt: seconds
  update(dt, time, x, z, fx, fz) {
    BIRD_TIME.value = time;
    // ---- birds of prey: each valley has its own, always over the same slopes; the
    // three nearest to where the rider goes. Where they are on their circle only
    // depends on the time.
    const flapAttr = this.raptors.geometry.getAttribute('aFlap');
    if (!this.asked || Math.hypot(x - this.asked.x, z - this.asked.z) > 40) {
      this.asked = { x, z };
      this.aloft = this._homes(x + fx * 160, z + fz * 160);
    }
    for (let i = 0; i < 3; i++) {
      const b = DAY.lamps > 0.6 ? null : this.aloft[i]; // (none by night)
      this._s.setScalar(b ? b.size : 0);
      if (!b) {
        this._set(this.raptors, i, x, -999, z, 0, 0);
        continue;
      }
      const a = b.a + b.w * time, sg = Math.sign(b.w), beat = (time / b.every + b.a) % 1;
      // (a few beats from time to time, otherwise it glides)
      flapAttr.array[i] = beat < 0.1 ? Math.sin((beat / 0.1) * Math.PI) ** 0.5 : 0;
      // heading along the circle (forward = +z), banked into the turn
      this._set(this.raptors, i, b.x + Math.cos(a) * b.r, b.y + Math.sin(a * 0.5 + b.a) * 6, b.z + Math.sin(a) * b.r, Math.atan2(-Math.sin(a) * sg, Math.cos(a) * sg), 0.32 * sg);
    }
    this._s.setScalar(1);
    flapAttr.needsUpdate = true;
    this.raptors.instanceMatrix.needsUpdate = true;

    // ---- the flock: crosses in front of the rider every 20 to 50 s
    const f = this.flock;
    if (!f.active) {
      f.wait -= dt;
      if (f.wait <= 0) {
        f.active = true;
        f.t = 0;
        const d = 60 + this.rnd() * 90, s = this.rnd() < 0.5 ? -1 : 1;
        // from one side of the road to the other, ahead of the rider
        f.ox = x + fx * d - fz * s * 160;
        f.oz = z + fz * d + fx * s * 160;
        f.vx = fz * s * 13 + fx * 3;
        f.vz = -fx * s * 13 + fz * 3;
        f.h = 12 + this.rnd() * 22;
      }
      this.small.visible = f.active;
    }
    if (f.active) {
      f.t += dt;
      const flapS = this.small.geometry.getAttribute('aFlap');
      const yaw = Math.atan2(f.vx, f.vz);
      for (let i = 0; i < this.flockN; i++) {
        const o = this.offsets[i];
        const tt = f.t + i * 0.07;
        // undulating flight
        const px = f.ox + f.vx * tt + o.x * Math.cos(yaw) + o.z * Math.sin(yaw);
        const pz = f.oz + f.vz * tt - o.x * Math.sin(yaw) + o.z * Math.cos(yaw);
        const py = this.heightAt(px, pz) + f.h + o.y + Math.sin(tt * 2.2 + i) * 1.5;
        flapS.array[i] = Math.sin(tt * 2.2 + i) > -0.2 ? 1 : 0;
        this._set(this.small, i, px, py, pz, yaw, Math.sin(tt * 3 + i) * 0.3);
      }
      flapS.needsUpdate = true;
      this.small.instanceMatrix.needsUpdate = true;
      this.small.visible = true;
      if (f.t > 26) {
        f.active = false;
        f.wait = 18 + this.rnd() * 30;
        this.small.visible = false;
      }
    }
  }

  // The three nearest to a place, of those that live around.
  _homes(x, z) {
    const S = 430, list = [], ci = Math.floor(x / S), cj = Math.floor(z / S);
    for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) {
      const rnd = mulberry32((i * 73856093) ^ (j * 19349663) ^ 0x2545f491), there = rnd(), px = (i + rnd()) * S, pz = (j + rnd()) * S, d = Math.hypot(px - x, pz - z);
      if (d > 760) continue;
      const g = this.heightAt(px, pz), high = g > 800;
      if (there > (high ? 0.75 : 0.4)) continue;
      const r = 26 + 34 * rnd(), up = (high ? 55 : 42) + 45 * rnd(), size = high ? 0.95 + 0.12 * rnd() : 0.6 + 0.08 * rnd(), w = ((rnd() < 0.5 ? -1 : 1) * (8.5 + 2 * rnd())) / r;
      list.push({ x: px, z: pz, y: g + up, d, r, w, size, a: rnd() * 6.28, every: 14 + 12 * rnd() });
    }
    return list.sort((a, b) => a.d - b.d).slice(0, 3);
  }

  dispose() {
    this.scene.remove(this.group);
    for (const im of [this.raptors, this.small]) {
      im.geometry.dispose();
      im.material.dispose();
      im.dispose();
    }
  }
}
