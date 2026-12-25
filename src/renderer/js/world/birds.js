// Life in the sky: birds of prey circling in the thermals above the valley
// (gliding, a few wing beats now and then) and a flock of small birds that
// crosses the road from time to time.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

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
  g.computeVertexNormals();
  return g;
}

function birdMaterial(span, flap) {
  const m = new THREE.MeshLambertMaterial({ color: '#2b2722', side: THREE.DoubleSide });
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
    // birds of prey (kites, buzzards): 1.5 m wingspan
    // (golden eagles and bearded vultures of the Alps: up to 2.5 m)
    this.raptors = this._mesh(birdGeometry(2.3, 0.9), birdMaterial(2.3, 4.2), 3);
    this.raptorState = Array.from({ length: 3 }, (_, i) => ({ cx: 0, cz: 0, r: 30 + i * 12, h: 38 + i * 20, w: (0.2 + i * 0.03) * (i % 2 ? -1 : 1), a: i * 2.1, flapT: 0, init: false }));
    // small birds (finches, swallows) in a flock
    this.flockN = 16;
    this.small = this._mesh(birdGeometry(0.32, 0.16), birdMaterial(0.32, 26), this.flockN);
    this.flock = { active: false, t: 0, wait: 6 + this.rnd() * 10 };
    this.offsets = Array.from({ length: this.flockN }, () => new THREE.Vector3((this.rnd() - 0.5) * 14, (this.rnd() - 0.5) * 4, (this.rnd() - 0.5) * 10));
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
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
    // ---- birds of prey: circle above a point ahead of the rider; a new
    // point further on once the rider has passed it
    const flapAttr = this.raptors.geometry.getAttribute('aFlap');
    this.raptorState.forEach((b, i) => {
      const dx = b.cx - x, dz = b.cz - z;
      const ahead = dx * fx + dz * fz;
      if (!b.init || ahead < -120 || Math.hypot(dx, dz) > 900) {
        const d = 90 + this.rnd() * 260, side = (this.rnd() - 0.5) * 240;
        b.cx = x + fx * d - fz * side;
        b.cz = z + fz * d + fx * side;
        b.init = true;
      }
      b.a += b.w * dt;
      // flap a few beats from time to time, otherwise glide
      b.flapT -= dt;
      if (b.flapT < -6 - this.rnd() * 8) b.flapT = 1.2 + this.rnd() * 1.5;
      flapAttr.array[i] = b.flapT > 0 ? 1 : 0;
      const px = b.cx + Math.cos(b.a) * b.r, pz = b.cz + Math.sin(b.a) * b.r;
      const ground = this.heightAt(b.cx, b.cz);
      const py = ground + b.h + Math.sin(b.a * 0.5 + i) * 6;
      // heading along the circle (forward = +z), banked into the turn
      const sg = Math.sign(b.w);
      this._set(this.raptors, i, px, py, pz, Math.atan2(-Math.sin(b.a) * sg, Math.cos(b.a) * sg), 0.32 * sg);
    });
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

  dispose() {
    this.scene.remove(this.group);
    for (const im of [this.raptors, this.small]) {
      im.geometry.dispose();
      im.material.dispose();
      im.dispose();
    }
  }
}
