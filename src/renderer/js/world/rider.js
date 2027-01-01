// The cyclist on the road bike: how they move together. What is seen is
// modelled in Blender (tools/blender): bike3d.js draws the bike, body3d.js the
// rider, bent to the joints that are worked out here.
//  - pedalling with ankling, seated upper-body rock, hoods <-> drops posture,
//    out-of-the-saddle climbing with bike sway, coasting with level cranks
//   await preloadRider(quality, model); // before the first one is built
//   const rider = new RiderModel({ jersey, helmet, skin, bike, model, position }, { quality });
//   rider.update(dt, speed, cadence, { grade, power, heart, distance });
// Local frame: +Z forward, +Y up, -X = drive side (rider's right),
// origin on the ground roughly mid-wheelbase.
import * as THREE from 'three';
import { V, AX, twoBoneIK } from './shapes.js';
import { Bike3D, preloadBike } from './bike3d.js';
import { Body3D, preloadBody } from './body3d.js';
import { LAYER_SHADE } from './fuse.js';
import { LAND, riderU, riderV, riderAt, riderF, RIDER_IN } from './landlight.js';
import { atOnce } from './slices.js';

const DEG = Math.PI / 180;
const R = 0.336; // wheel radius (700x25c)
const BBY = 0.27; // bottom bracket height
const CRANK = 0.1725;
const L_THIGH = 0.44, L_SHIN = 0.42;
const BASE_TORSO = 40; // degrees, torso angle the upper body is modelled at
const PAINT = '#1e2a3a';
// Riding positions (Settings > Position sur le vélo) -> hand placement + torso angle.
const POSITIONS = {
  upright: { hands: 'tops', torso: 45 },
  hoods: { hands: 'hoods', torso: 40 },
  drops: { hands: 'drops', torso: 31 },
  aero: { hands: 'drops', torso: 25 },
};
const HAND_KEYS = ['tops', 'hoods', 'drops'];

// The lighter versions of the shapes: how far their surface is from the true one
// (m), and how much of a pixel of the screen that may be.
const OFF = [0.0007, 0.0024, 0.006], SEEN = 0.45;

const damp = (k, dt) => 1 - Math.exp(-k * dt);
const lerp = (a, b, t) => a + (b - a) * t;

// The rider and his bikes (one model of BIKES, or a list), and the pictures of the
// body for one quality.
export const preloadRider = (quality = 'medium', models) => Promise.all([preloadBody({ quality }), ...[models].flat().map((m) => preloadBike(m))]).then(() => undefined);

// The light that the landscape lets through (see landlight.js), read when the
// programs are written.
const LANDSCAPE = {
  get key() { return LAND.on ? 'L' : ''; },
  get uniforms() { return riderU(); },
  get vertex() { return riderV(); },
  at: (point) => riderAt(point),
  get fragment() { return riderF(); },
  get value() { return LAND.on ? 'vLit' : '1.0'; },
  end: RIDER_IN,
};

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class RiderModel extends THREE.Group {
  // look: { jersey, helmet, bike (its colour), model (one of BIKES), skin, position };
  // quality: of the pictures of
  // the body; shadows: it may cast one; slowly: the work is left to who asked
  // for it (see `job` and slices.js)
  constructor(look = {}, opts = {}) {
    super();
    this.job = this._build(look, opts);
    if (!opts.slowly) atOnce(this.job);
  }

  *_build(look, { quality = 'medium', shadows = true }) {
    this.position0 = POSITIONS[look.position] ? look.position : 'hoods';
    const shadeLayer = shadows ? LAYER_SHADE : undefined;
    // everything that sways with the bike when standing
    const inner = (this.inner = new THREE.Group());
    inner.position.z = -0.09;
    this.add(inner);
    this._bike = (color, model, after) => new Bike3D({ color, model, shadeLayer, land: LANDSCAPE, after });
    this.bike = this._bike(look.bike || PAINT, look.model);
    inner.add(this.bike);
    yield;
    this.body = new Body3D({ jersey: look.jersey, helmet: look.helmet, skin: look.skin, bike: 'new', quality, shadeLayer, land: LANDSCAPE });
    inner.add(this.body);
    yield;
    // what only casts the shadow, on a layer of its own (see twospeed.js)
    this._casts = () => {
      this.casters = [];
      if (shadows) inner.traverse((o) => o.isMesh && o.layers.mask === 1 << LAYER_SHADE && this.casters.push(o));
    };
    this._casts();

    // ---- the joints: they are not drawn, the body is bent to them
    this.upper = new THREE.Object3D(); // turns about the hips
    this.upper.rotation.order = 'ZXY';
    this.head = new THREE.Object3D(); // (in the frame of `upper`)
    this.shoulders = [-1, 1].map((s) => V(s * 0.172, 0.315, 0.375));
    this.arms = [-1, 1].map((s) => ({ s, shoulder: V() }));
    this.legs = [-1, 1].map((s) => ({ s, hip: V(), knee: V(), foot: new THREE.Object3D(), pole: V(s * 0.08, 0.25, 1) }));
    this._ankle = V(0, 0.095, -0.115); // above the axle of the pedal
    this._toe = [0, 0]; // turn of the right and left shoe, and of the pedals under them

    // soft contact shadow (helps when shadow maps are off)
    const blob = (this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(0.75, 1.9),
      new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.8 }),
    ));
    blob.rotation.x = -Math.PI / 2;
    blob.position.set(0, 0.012, 0);
    blob.renderOrder = 1;
    this.add(blob);

    // the lamps, white in front and red at the back: on when it is dark
    const lens = new THREE.SphereGeometry(1, 12, 8), glass = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), fog: false });
    this.lamps = [[glass(0.9, 0.86, 0.78), 0, 0.985, 0.52, 0.021], [glass(1, 0.02, 0.012), 0, 0.79, -0.235, 0.019]].map(([mat, x, y, z, r]) => {
      const m = new THREE.Mesh(lens, mat);
      m.position.set(x, y, z);
      m.scale.set(r, r * 1.25, r * 0.7);
      m.visible = false;
      this.inner.add(m);
      return m;
    });

    this.level = 0;
    this.begin();
  }

  // Before the first metre of a ride.
  begin() {
    this.crankAngle = 0.4;
    this.wheelAngle = 0;
    this.time = 0;
    const base = POSITIONS[this.position0];
    this.pose = { stand: 0, torso: base.torso, w: Object.fromEntries(HAND_KEYS.map((k) => [k, k === base.hands ? 1 : 0])) };
    this.joints = { upper: this.upper, head: this.head, pose: this.pose, arms: this.arms, legs: this.legs };
    this.standing = false;
    this._standTimer = 4;
    this._seed = 1;
    this.bike.shutter = 1 / 60;
    this.bike.screen.shown = ''; // (its figures are drawn again)
    this.visible = true;
    this.setLamps(0);
    this.update(0, 0, 0);
  }

  setLamps(k) {
    if (this.lit === k) return;
    this.lit = k;
    for (const [i, m] of this.lamps.entries()) {
      m.visible = k > 0.02;
      m.material.color.setRGB(...(i ? [2.6, 0.03, 0.02] : [9, 8.4, 7.4])).multiplyScalar(Math.max(k, 0.15));
    }
  }

  // Drawn apart from the landscape, with a shadow map of its own ({ map: seen
  // from the sun, matrix: from the world to it }), or not (null): see twospeed.js.
  apart(o) {
    this.bike.apart(o);
    this.body.apart(o);
    this.blob.visible = !o; // (its true shadow is on the road)
  }

  // How many pixels one metre of the rider has on the screen: fewer triangles
  // when nobody can see them. (Infinity: all of them.)
  sized(px) {
    let k = 0;
    while (k < OFF.length && OFF[k] * px < SEEN * (k < this.level ? 1.15 : 1)) k++;
    if (k === this.level) return;
    this.level = k;
    this.bike.detail(k);
    this.body.detail(k);
  }

  // Another bike under the same rider (see preloadRider). Returns the one before:
  // to be disposed of once this one has been drawn, whose programs it then keeps.
  setBike({ bike, model }, env, intensity = 0.9) {
    const old = this.bike;
    this.bike = this._bike(bike || PAINT, model, old);
    if (env) this.bike.setEnvironment(env, intensity);
    this.bike.detail(this.level);
    this.inner.remove(old);
    this.inner.add(this.bike);
    this._casts();
    return old;
  }

  // Other colours, at once: nothing is built again. (Another position: the hands
  // go there.)
  setLook(look) {
    this.position0 = POSITIONS[look.position] ? look.position : 'hoods';
    this.bike.setColor(look.bike || PAINT);
    this.body.setLook(look);
  }

  setEnvironment(tex, intensity = 0.9) {
    this.bike.setEnvironment(tex, intensity);
    this.body.setEnvironment(tex, intensity);
  }

  _rand() {
    this._seed = (this._seed * 16807) % 2147483647;
    return this._seed / 2147483647;
  }

  // opts: { grade (%), power (W), heart, distance (m) } – all optional
  update(dt, speed, cadence, opts = {}) {
    this.time += dt;
    const grade = opts.grade || 0;
    const pedalling = cadence > 5;

    // posture: out of the saddle on steep climbs now and then, drops when fast
    this._standTimer -= dt;
    if (!pedalling || grade < 5.5) {
      if (this.standing) this._standTimer = 6;
      this.standing = false;
    } else if (this._standTimer <= 0) {
      if (this.standing) {
        this.standing = false;
        this._standTimer = 14 + this._rand() * 22;
      } else if (grade > 7 && speed > 1) {
        this.standing = true;
        this._standTimer = 5 + this._rand() * 6;
      } else this._standTimer = 2;
    }
    const P = this.pose;
    P.stand += ((this.standing ? 1 : 0) - P.stand) * damp(2.5, dt);
    // hands: chosen position, drops when going fast, hoods when standing
    const base = POSITIONS[this.position0];
    let hands = base.hands, torsoT = base.torso;
    if (this.standing) { hands = 'hoods'; torsoT = 45; }
    else if (speed > 11.5 && hands !== 'drops') { hands = 'drops'; torsoT = POSITIONS.drops.torso; }
    const kh = dt > 0 ? damp(1.4, dt) : 0;
    for (const k of HAND_KEYS) P.w[k] += ((k === hands ? 1 : 0) - P.w[k]) * kh;
    P.torso += (torsoT - P.torso) * kh;
    const stand = P.stand;

    // crank + wheels
    if (pedalling) this.crankAngle += (cadence / 60) * Math.PI * 2 * dt;
    else {
      // coasting: bring the cranks level
      const target = Math.round((this.crankAngle - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
      this.crankAngle += (target - this.crankAngle) * damp(2, dt);
    }
    const phi = this.crankAngle;
    this.wheelAngle += (speed / R) * dt;

    // bike sways under the rider when standing
    const sway = -0.085 * stand * Math.sin(phi);
    this.inner.rotation.z = sway;
    this.blob.rotation.y = this.rotation.z; // (it stays on the road when the rider leans)

    // hips and upper body
    const effort = pedalling ? Math.min(1.4, 0.5 + (opts.power || 200) / 400) : 0;
    const pivY = lerp(1.04, 1.07 + 0.025 * (1 - Math.abs(Math.cos(phi))), stand);
    const pivZ = lerp(-0.215, -0.055, stand);
    const up = this.upper, turn = up.rotation, head = this.head.rotation;
    up.position.set(0, pivY, pivZ);
    turn.x = (BASE_TORSO - P.torso) * DEG + 0.006 * Math.sin(this.time * 2.4); // (it breathes)
    turn.z = -sway * 0.85 + 0.022 * effort * (1 - stand) * Math.sin(phi);
    turn.y = 0.018 * effort * Math.sin(phi) * (1 - stand * 0.4);
    head.x = 0.03 - turn.x * 0.85 + 0.01 * Math.sin(phi * 2) * effort;
    head.z = -turn.z * 0.9;
    head.y = -turn.y * 0.8;
    up.updateMatrix();
    this.arms.forEach((a, i) => a.shoulder.copy(this.shoulders[i]).applyMatrix4(up.matrix));

    const ankle = this._ank || (this._ank = V());
    this.legs.forEach((l, i) => {
      const a = phi + (l.s < 0 ? 0 : Math.PI);
      l.foot.position.set(l.s * 0.112, BBY + Math.cos(a) * CRANK, Math.sin(a) * CRANK);
      // ankling: heel drops over the top, toes point down through the bottom
      const seated = 0.1745 - 0.1745 * Math.cos(a - 0.5236), stood = 0.06 - 0.09 * Math.cos(a - 0.5236);
      const toe = (this._toe[i] = l.foot.rotation.x = lerp(seated, stood, stand));
      ankle.copy(this._ankle).applyAxisAngle(AX, toe).add(l.foot.position);
      l.hip.set(l.s * 0.09, pivY - 0.005, pivZ);
      twoBoneIK(l.hip, ankle, L_THIGH, L_SHIN, l.pole, l.knee);
    });
    this.bike.update(dt, { speed, cadence: pedalling ? cadence : 0, crankAngle: phi, wheelAngle: this.wheelAngle, toe: this._toe, power: opts.power, heart: opts.heart, distance: opts.distance });
    this.body.pose(this.joints);
  }

  dispose() {
    this.body.dispose(); // (first: it leaves the group, riders share its shape)
    this.bike.dispose();
    this.blob.geometry.dispose();
    this.blob.material.map.dispose();
    this.blob.material.dispose();
  }
}
