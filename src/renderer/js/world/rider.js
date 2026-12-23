// Detailed procedural cyclist on a modern road bike.
//  - smooth swept body (torso, limbs, hands, shoes) with kit textures
//  - helmet with vents, wrap-around glasses, chin strap
//  - aero frame with decal, deep carbon rims, disc rotors, 2x drivetrain, chain,
//    drop bar with hoods and levers, saddle, bottle, bike computer
//  - pedalling with ankling, seated upper-body rock, hoods <-> drops posture,
//    out-of-the-saddle climbing with bike sway, coasting with level cranks
// Local frame: +Z forward, +Y up, -X = drive side (rider's right),
// origin on the ground roughly mid-wheelbase.
import * as THREE from 'three';
import {
  V, AX, sweep, tube, lineOf, polyOf, table, latheX, cylX, orient, segMatrix,
  basisQuat, twoBoneIK, Batcher,
} from './shapes.js';
import { Fused } from './fuse.js';
import { atOnce } from './slices.js';

const DEG = Math.PI / 180;
const R = 0.336; // wheel radius (700x25c)
const BBY = 0.27; // bottom bracket height
const CRANK = 0.1725;
const L_THIGH = 0.44, L_SHIN = 0.42;
const L_UPPER = 0.31, L_FORE = 0.28;
const BASE_TORSO = 40; // degrees, torso angle the upper body is modelled at
// Riding positions (Settings > Position sur le vélo) -> hand placement + torso angle.
const POSITIONS = {
  upright: { hands: 'tops', torso: 45 },
  hoods: { hands: 'hoods', torso: 40 },
  drops: { hands: 'drops', torso: 31 },
  aero: { hands: 'drops', torso: 25 },
};
const HAND_KEYS = ['tops', 'hoods', 'drops'];

const css = (c) => '#' + c.getHexString();
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const lerp = (a, b, t) => a + (b - a) * t;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}
function texture(c, { repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = THREE.RepeatWrapping;
  return t;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
  g.fill();
}

// Jersey + bib top. u: 0 left side, .25 back, .5 right side, .75 front. v: pelvis -> neck.
function jerseyTexture(color, shorts) {
  const [c, g] = canvas(512, 256);
  const base = new THREE.Color(color);
  const dark = base.clone().lerp(new THREE.Color('#0b0d12'), 0.6);
  const Y = (v) => (1 - v) * 256;
  g.fillStyle = css(base);
  g.fillRect(0, 0, 512, 256);
  // darker side panels on the lower torso
  g.fillStyle = css(dark);
  const side = (x) => {
    g.beginPath();
    g.moveTo(x - 30, Y(0.12));
    g.lineTo(x + 30, Y(0.12));
    g.lineTo(x + 18, Y(0.56));
    g.lineTo(x - 18, Y(0.56));
    g.fill();
  };
  side(0); side(512); side(256);
  // chest / back bands
  g.fillStyle = '#f2f2f2';
  g.fillRect(0, Y(0.66), 512, 8);
  g.fillStyle = css(dark);
  g.fillRect(0, Y(0.62), 512, 4);
  // zip
  g.fillStyle = 'rgba(20,20,24,0.65)';
  g.fillRect(383, 0, 3, Y(0.17));
  // collar
  g.fillStyle = css(dark);
  g.fillRect(0, 0, 512, Y(0.965));
  // back pockets with reflective strip
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.lineWidth = 2;
  for (const x of [88, 128, 168]) {
    g.beginPath();
    g.moveTo(x, Y(0.17));
    g.lineTo(x, Y(0.32));
    g.stroke();
  }
  g.beginPath();
  g.moveTo(66, Y(0.32));
  g.lineTo(190, Y(0.32));
  g.stroke();
  g.fillStyle = '#d9dde2';
  g.fillRect(104, Y(0.215), 48, 4);
  // name on the back (reads correctly seen from behind)
  g.fillStyle = '#ffffff';
  g.font = 'bold 26px Arial, Helvetica, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('CYCLOSIM', 128, Y(0.78));
  // bib shorts below the jersey hem, silicone gripper
  g.fillStyle = shorts;
  g.fillRect(0, Y(0.15), 512, 256);
  g.fillStyle = css(dark);
  g.fillRect(0, Y(0.17), 512, Y(0.15) - Y(0.17));
  return texture(c, { repeat: true });
}

// Helmet shell: u from the nape over the top to the brow, v from left to right.
function helmetTexture() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#262a30';
  const slot = (u0, u1, v, w) => roundRect(g, u0 * 256, (1 - v) * 256 - w / 2, (u1 - u0) * 256, w, w / 2);
  slot(0.3, 0.7, 0.5, 13);
  slot(0.34, 0.66, 0.39, 12);
  slot(0.34, 0.66, 0.61, 12);
  slot(0.4, 0.62, 0.29, 10);
  slot(0.4, 0.62, 0.71, 10);
  for (const v of [0.36, 0.45, 0.55, 0.64]) slot(0.75, 0.83, v, 9);
  g.fillRect(0, 0, 7, 256); // shell edges
  g.fillRect(249, 0, 7, 256);
  g.fillStyle = '#c9ced6';
  g.fillRect(8, 0, 3, 256);
  return texture(c);
}

// Rim decals so the wheel rotation reads at a glance.
function rimTexture() {
  const [c, g] = canvas(1024, 64);
  g.fillStyle = '#15171b';
  g.fillRect(0, 0, 1024, 64);
  g.fillStyle = '#d7dbe0';
  for (let k = 0; k < 4; k++) {
    const x = k * 256 + 40;
    for (const [v0, v1] of [[0.17, 0.28], [0.72, 0.83]]) {
      const y0 = (1 - v1) * 64, y1 = (1 - v0) * 64;
      g.beginPath();
      g.moveTo(x, y1);
      g.lineTo(x + 120, y1);
      g.lineTo(x + 130, y0);
      g.lineTo(x + 10, y0);
      g.fill();
    }
  }
  return texture(c, { repeat: true });
}

// Down tube paint with the brand on both sides. u around the tube, v along it.
function downTubeTexture(paint) {
  const [c, g] = canvas(128, 512);
  g.fillStyle = paint;
  g.fillRect(0, 0, 128, 512);
  g.fillStyle = '#ffffff';
  g.font = 'bold 30px Arial, Helvetica, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [x, rot] of [[64, -Math.PI / 2], [0, Math.PI / 2], [128, Math.PI / 2]]) {
    g.save();
    g.translate(x, 250);
    g.rotate(rot);
    g.fillText('CYCLOSIM', 0, 0);
    g.restore();
  }
  return texture(c);
}

function blobTexture() {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class RiderModel extends THREE.Group {
  // look: { jersey, helmet, bike, skin, position }; coat: the varnish of the
  // paint; shadows: it may cast one; slowly: the work is left to who asked for
  // it (see `job` and slices.js)
  constructor(colors = {}, opts = {}) {
    super();
    this.job = this._build(colors, opts);
    if (!opts.slowly) atOnce(this.job);
  }

  *_build(colors, { coat = true, shadows = true }) {
    this.position0 = POSITIONS[colors.position] ? colors.position : 'hoods';
    this.materials = [];
    this.textures = [];
    const std = (o) => this._mat(new THREE.MeshStandardMaterial(o));
    const jerseyColor = colors.jersey || '#e8501b';
    const shortsColor = '#15171c';
    const skinColor = colors.skin || '#e0b18f';
    const bikeColor = colors.bike || '#1e2a3a';

    const jerseyTex = this._tex(jerseyTexture(jerseyColor, shortsColor));
    const M = (this.mats = {
      jerseyTex: std({ map: jerseyTex, roughness: 0.72 }),
      jersey: std({ color: jerseyColor, roughness: 0.72 }),
      jerseyDark: std({ color: new THREE.Color(jerseyColor).lerp(new THREE.Color('#0b0d12'), 0.6), roughness: 0.7 }),
      shorts: std({ color: shortsColor, roughness: 0.6 }),
      skin: std({ color: skinColor, roughness: 0.62 }),
      sock: std({ color: '#f1f1f1', roughness: 0.85 }),
      shoe: std({ color: '#f4f5f7', roughness: 0.4 }),
      sole: std({ color: '#1a1b1e', roughness: 0.5 }),
      glove: std({ color: '#25282e', roughness: 0.8 }),
      helmet: std({ color: colors.helmet || '#f2f2f2', map: this._tex(helmetTexture()), roughness: 0.32, side: THREE.DoubleSide }),
      lens: std({ color: '#3a5b8f', roughness: 0.1, metalness: 0.7, side: THREE.DoubleSide }),
      strap: std({ color: '#1b1c20', roughness: 0.8 }),
      paint: this._mat(new THREE.MeshPhysicalMaterial({ color: bikeColor, roughness: 0.36, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 })),
      decal: this._mat(new THREE.MeshPhysicalMaterial({ map: this._tex(downTubeTexture(bikeColor)), roughness: 0.36, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 })),
      carbon: std({ color: '#17191d', roughness: 0.3, metalness: 0.3 }),
      rim: std({ map: this._tex(rimTexture()), roughness: 0.28, metalness: 0.25 }),
      tyre: std({ color: '#1c1c1e', roughness: 0.92 }),
      black: std({ color: '#111214', roughness: 0.75 }),
      metal: std({ color: '#c3c8cf', roughness: 0.28, metalness: 0.85 }),
      darkMetal: std({ color: '#43474e', roughness: 0.35, metalness: 0.75 }),
      bottle: std({ color: '#f3f3f3', roughness: 0.35 }),
      screen: std({ color: '#26302a', roughness: 0.2, emissive: '#0c140e' }),
    });

    // Everything that sways with the bike when standing. (These pieces only
    // move: what is drawn is made of them all, see fuse.js.)
    const rig = new THREE.Group(), inner = (this.inner = new THREE.Group());
    inner.position.z = -0.09;
    rig.add(inner);
    yield;
    yield* this._buildBike(inner);
    yield;
    yield* this._buildRider(inner);
    const pieces = [inner, this.upper, this.head, ...this.wheels, this.crank, ...this.arms.flatMap((a) => [a.upper, a.fore, a.elbow, a.hand]), ...this.legs.flatMap((l) => [l.thigh, l.shin, l.knee, l.foot])];
    yield;
    this.fused = new Fused(rig, pieces, { coat, shadows, slowly: true });
    yield* this.fused.job;
    this.add(this.fused.group);

    // soft contact shadow (helps when shadow maps are off)
    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(0.75, 1.9),
      this._mat(new THREE.MeshBasicMaterial({ map: this._tex(blobTexture()), transparent: true, depthWrite: false, opacity: 0.8 })),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.set(0, 0.012, 0.0);
    blob.renderOrder = 1;
    this.add((this.blob = blob));

    this.crankAngle = 0.4;
    this.wheelAngle = 0;
    this.time = 0;
    const base = POSITIONS[this.position0];
    this.pose = { stand: 0, torso: base.torso, w: Object.fromEntries(HAND_KEYS.map((k) => [k, k === base.hands ? 1 : 0])) };
    this.standing = false;
    this._standTimer = 4;
    this._seed = 1;
    this.update(0, 0, 0);
  }

  // Drawn apart from the landscape, with a shadow map of its own (o), or not
  // (null): see twospeed.js.
  apart(o) {
    this.fused.apart(o);
    this.blob.visible = !o; // (its true shadow is on the road)
  }
  get shade() {
    return this.fused.shade;
  }

  _mat(m) {
    this.materials.push(m);
    return m;
  }
  _tex(t) {
    this.textures.push(t);
    return t;
  }

  // ------------------------------------------------------------------ bike
  *_buildBike(root) {
    const M = this.mats;
    const st = new Batcher();
    const sd = V(0, Math.sin(73.5 * DEG), -Math.cos(73.5 * DEG)); // seat tube axis (up)
    const hd = V(0, Math.sin(73 * DEG), -Math.cos(73 * DEG)); // steering axis (up)
    const BB = V(0, BBY, 0);
    const RA = V(0, R, -0.408), FA = V(0, R, 0.588);
    const ST = BB.clone().addScaledVector(sd, 0.52);
    const HT = V(0, 0.825, 0.385);
    const HB = HT.clone().addScaledVector(hd, -0.145);
    this.geom = { BB, RA, FA, ST, HT, HB, sd, hd };

    // frame
    st.add(M.paint, sweep(lineOf(HB.clone().addScaledVector(hd, -0.012), HT.clone().addScaledVector(hd, 0.012)), (t) => [0.024 - 0.004 * t, 0.032 - 0.006 * t], { rings: 4, radial: 16, spacing: 'lin' }));
    const dtA = BB.clone().add(V(0, 0.015, 0.02)), dtB = HB.clone().addScaledVector(hd, 0.03);
    st.add(M.decal, sweep(lineOf(dtA, dtB), (t) => [0.024 - 0.002 * t, 0.031 - 0.004 * t, 0, 0, 0.85], { rings: 6, radial: 18, spacing: 'lin' }));
    st.add(M.paint, sweep(lineOf(HT.clone().addScaledVector(hd, -0.03), ST.clone().addScaledVector(sd, -0.035)), (t) => [0.019 - 0.004 * t, 0.022 - 0.004 * t, 0, 0, 0.9], { rings: 4, radial: 14, spacing: 'lin' }));
    st.add(M.paint, sweep(lineOf(BB, ST.clone().addScaledVector(sd, 0.02)), (t) => [0.018 - 0.002 * t, 0.026 - 0.006 * t, 0, 0, 0.85], { rings: 4, radial: 14, spacing: 'lin' }));
    st.add(M.paint, cylX(0.024, 0.075, 18)).translate(0, BBY, 0);
    const stayTop = ST.clone().addScaledVector(sd, -0.09);
    for (const s of [-1, 1]) {
      st.add(M.paint, sweep([V(s * 0.03, BBY + 0.005, -0.03), V(s * 0.055, (BBY + R) / 2 - 0.005, -0.22), V(s * 0.064, R + 0.002, -0.4)], (t) => [0.011 - 0.003 * t, 0.017 - 0.007 * t], { rings: 8, radial: 10 }));
      st.add(M.paint, sweep([stayTop.clone().add(V(s * 0.016, 0, 0)), V(s * 0.05, 0.52, -0.27), V(s * 0.064, R + 0.012, -0.398)], (t) => [0.009 - 0.002 * t, 0.012 - 0.004 * t], { rings: 8, radial: 10 }));
      // dropouts
      st.add(M.paint, new THREE.BoxGeometry(0.008, 0.04, 0.04)).translate(s * 0.066, R + 0.005, -0.4);
      // fork blades: curved, from the crown to the front dropouts
      const crown = HB.clone().addScaledVector(hd, -0.03).add(V(s * 0.042, 0, 0));
      st.add(M.paint, sweep([crown, V(s * 0.05, 0.5, 0.5), V(s * 0.054, R + 0.005, 0.585)], (t) => [0.013 - 0.004 * t, 0.022 - 0.01 * t, 0, 0, 0.9], { rings: 10, radial: 12 }));
      st.add(M.paint, new THREE.BoxGeometry(0.008, 0.035, 0.035)).translate(s * 0.056, R + 0.004, 0.588);
    }
    yield;
    // fork crown
    st.add(M.paint, sweep(lineOf(V(-0.05, 0, 0), V(0.05, 0, 0)), (t) => [0.024, 0.016 + 0.006 * Math.sin(Math.PI * t)], { rings: 6, radial: 12, side: V(0, 0, 1), spacing: 'lin' }), new THREE.Matrix4().setPosition(HB.clone().addScaledVector(hd, -0.022)));
    // seat post + clamp
    const SC = BB.clone().addScaledVector(sd, 0.695);
    st.add(M.carbon, sweep(lineOf(ST.clone().addScaledVector(sd, -0.06), SC), () => [0.014, 0.02, 0, 0, 0.85], { rings: 2, radial: 12, spacing: 'lin' }));
    st.add(M.black, cylX(0.012, 0.06, 10)).translate(SC.x, SC.y + 0.005, SC.z);
    // saddle
    const saddle = sweep([V(0, 0.968, -0.34), V(0, 0.958, -0.25), V(0, 0.955, -0.15), V(0, 0.957, -0.068)],
      table([[0, 0.068, 0.02, 0, 0.004], [0.3, 0.07, 0.019, 0, 0], [0.55, 0.04, 0.016, 0, -0.002], [0.85, 0.022, 0.014, 0, -0.002], [1, 0.016, 0.012, 0, -0.002]]),
      { rings: 18, radial: 18, caps: [0.05, 0.06] });
    st.add(M.black, saddle);
    for (const s of [-1, 1]) st.add(M.metal, tube(V(s * 0.022, 0.945, -0.3), V(s * 0.018, 0.947, -0.1), 0.0035, 0.0035, { radial: 6 }));
    st.add(M.jersey, new THREE.BoxGeometry(0.06, 0.004, 0.06)).translate(0, 0.977, -0.31); // saddle accent

    yield;
    // cockpit: steerer, spacers, stem, bar, hoods, levers, computer
    st.add(M.black, sweep(lineOf(HT, HT.clone().addScaledVector(hd, 0.03)), () => [0.019, 0.022], { rings: 1, radial: 14, spacing: 'lin' }));
    const stemA = HT.clone().addScaledVector(hd, 0.05), BC = V(0, 0.878, 0.482);
    st.add(M.black, sweep(lineOf(HT.clone().addScaledVector(hd, 0.03), HT.clone().addScaledVector(hd, 0.075)), () => [0.017, 0.019], { rings: 1, radial: 14, spacing: 'lin' }));
    st.add(M.black, sweep(lineOf(stemA.clone().addScaledVector(V(0, 0.1, 1).normalize(), -0.012), BC.clone().add(V(0, 0, 0.01))), (t) => [0.017 - 0.002 * t, 0.02 - 0.003 * t, 0, 0, 0.7], { rings: 3, radial: 12, spacing: 'lin' }));
    const half = (s) => [V(0, 0.878, 0.482), V(s * 0.1, 0.878, 0.482), V(s * 0.168, 0.878, 0.485), V(s * 0.194, 0.876, 0.498), V(s * 0.203, 0.868, 0.527), V(s * 0.205, 0.852, 0.555), V(s * 0.207, 0.826, 0.571), V(s * 0.209, 0.79, 0.573), V(s * 0.21, 0.758, 0.56), V(s * 0.21, 0.742, 0.535), V(s * 0.21, 0.738, 0.5), V(s * 0.21, 0.738, 0.452)];
    const barPts = half(1).reverse().concat(half(-1).slice(1));
    st.add(M.black, sweep(barPts, (t) => {
      const c = Math.abs(t - 0.5);
      const r = c < 0.06 ? 0.0158 : c < 0.1 ? lerp(0.0158, 0.0128, (c - 0.06) / 0.04) : 0.0128;
      return [r, r];
    }, { rings: 110, radial: 10, side: 'rmf', spacing: 'lin' }));
    for (const s of [-1, 1]) {
      st.add(M.black, sweep([V(s * 0.205, 0.856, 0.546), V(s * 0.205, 0.881, 0.583), V(s * 0.205, 0.896, 0.612), V(s * 0.205, 0.894, 0.633)],
        table([[0, 0.016, 0.02], [0.4, 0.018, 0.019], [0.8, 0.015, 0.014], [1, 0.01, 0.008]]), { rings: 12, radial: 12, caps: [0.08, 0.22] }));
      st.add(M.darkMetal, sweep([V(s * 0.205, 0.874, 0.626), V(s * 0.207, 0.84, 0.645), V(s * 0.209, 0.78, 0.64), V(s * 0.21, 0.738, 0.618)],
        (t) => [0.005, 0.012 - 0.004 * t], { rings: 12, radial: 8, caps: [0, 0.12] }));
      st.add(M.black, new THREE.CylinderGeometry(0.0128, 0.0128, 0.004, 10).rotateX(Math.PI / 2).translate(s * 0.21, 0.738, 0.451)); // bar end plug
    }
    const comp = new THREE.BoxGeometry(0.05, 0.014, 0.078);
    st.add(M.black, comp, new THREE.Matrix4().makeRotationX(-0.15).setPosition(0, 0.898, 0.548));
    st.add(M.screen, new THREE.PlaneGeometry(0.04, 0.056), new THREE.Matrix4().makeRotationX(-Math.PI / 2 - 0.15).setPosition(0, 0.9058, 0.5495));
    st.add(M.black, tube(V(0, 0.885, 0.48), V(0, 0.89, 0.53), 0.006));

    // brakes: calipers (rotors spin with the wheels)
    st.add(M.darkMetal, new THREE.BoxGeometry(0.022, 0.05, 0.03), new THREE.Matrix4().makeRotationX(-0.5).setPosition(0.07, R + 0.052, 0.548));
    st.add(M.darkMetal, new THREE.BoxGeometry(0.022, 0.03, 0.05), new THREE.Matrix4().makeRotationX(0.25).setPosition(0.07, R - 0.05, -0.34));

    yield;
    // drivetrain (static parts): BB cups, front derailleur, rear derailleur, chain
    st.add(M.darkMetal, cylX(0.019, 0.09, 14)).translate(0, BBY, 0);
    st.add(M.darkMetal, new THREE.BoxGeometry(0.012, 0.022, 0.07), new THREE.Matrix4().makeRotationX(0.25).setPosition(-0.05, BBY + 0.125, -0.02));
    const chainX = -0.047;
    const ringC = V(chainX, BBY, 0), cogC = V(chainX, R, -0.408);
    const jU = V(chainX, R - 0.06, -0.395), jL = V(chainX, R - 0.135, -0.375);
    st.add(M.darkMetal, new THREE.BoxGeometry(0.02, 0.05, 0.03)).translate(-0.06, R - 0.025, -0.42);
    for (const dx of [-0.006, 0.006]) st.add(M.black, sweep(lineOf(jU, jL), () => [0.003, 0.018, 0, 0, 0.6], { rings: 1, radial: 10, spacing: 'lin' })).translate(dx - 0.003, 0, 0);
    for (const j of [jU, jL]) st.add(M.black, cylX(0.017, 0.008, 14)).translate(j.x, j.y, j.z);
    const chain = [];
    const rr = 0.1;
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * Math.PI;
      chain.push(V(chainX, ringC.y + Math.cos(a) * rr, ringC.z + Math.sin(a) * rr));
    }
    chain.push(V(chainX, jL.y - 0.017, jL.z + 0.004), V(chainX, jL.y - 0.012, jL.z - 0.014), V(chainX, jL.y + 0.004, jL.z - 0.018));
    chain.push(V(chainX, jU.y - 0.004, jU.z + 0.017), V(chainX, jU.y + 0.012, jU.z + 0.014));
    const rc = 0.034;
    for (let k = 0; k <= 6; k++) {
      const a = Math.PI * (0.85 + (k / 6) * 1.15); // under, behind and over the cog
      chain.push(V(chainX, cogC.y + Math.cos(a) * rc, cogC.z + Math.sin(a) * rc));
    }
    chain.push(chain[0].clone());
    st.add(M.darkMetal, sweep(polyOf(chain), () => [0.0028, 0.0045], { rings: 140, radial: 6, side: AX, spacing: 'lin' }));

    // bottle on the down tube
    const dtDir = dtB.clone().sub(dtA).normalize();
    const dtUp = V(0, dtDir.z, -dtDir.y);
    const bPos = dtA.clone().addScaledVector(dtDir, 0.17).addScaledVector(dtUp, 0.066);
    const bottleProf = [[0, 0], [0.033, 0], [0.036, 0.012], [0.036, 0.15], [0.033, 0.168], [0.028, 0.178]].map(([r, y]) => new THREE.Vector2(r, y));
    const capProf = [[0.028, 0.178], [0.018, 0.19], [0.016, 0.208], [0.008, 0.212], [0, 0.213]].map(([r, y]) => new THREE.Vector2(r, y));
    const basis = new THREE.Matrix4().makeBasis(AX, dtDir, AX.clone().cross(dtDir).normalize()).setPosition(bPos);
    st.add(M.bottle, new THREE.LatheGeometry(bottleProf, 18), basis);
    st.add(M.jersey, new THREE.LatheGeometry(capProf, 14), basis);
    for (const s of [-1, 1]) st.add(M.black, tube(dtA.clone().addScaledVector(dtDir, 0.18).addScaledVector(dtUp, 0.025).add(V(s * 0.03, 0, 0)), dtA.clone().addScaledVector(dtDir, 0.33).addScaledVector(dtUp, 0.03).add(V(s * 0.03, 0, 0)), 0.003, 0.003, { radial: 5 }));

    yield;
    st.build(root);

    // wheels (rotating)
    yield;
    const back = this._wheel(RA, true);
    yield;
    this.wheels = [back, this._wheel(FA, false)];
    yield;
    for (const w of this.wheels) root.add(w);

    // crankset (rotating): spider, rings, arms. Pedals belong to the feet.
    const crank = (this.crank = new THREE.Group());
    crank.position.copy(BB);
    const cb = new Batcher();
    const ring = (r0, r1, x) => latheX([[r0, x - 0.002], [r1, x - 0.002], [r1, x + 0.002], [r0, x + 0.002], [r0, x - 0.002]], 40);
    cb.add(M.black, ring(0.088, 0.101, -0.047));
    cb.add(M.darkMetal, ring(0.058, 0.069, -0.04));
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      cb.add(M.black, tube(V(-0.044, 0, 0), V(-0.044, Math.cos(a) * 0.09, Math.sin(a) * 0.09), 0.009, 0.006, { radial: 6 }));
    }
    cb.add(M.darkMetal, cylX(0.012, 0.17, 10));
    const arm = (s) => sweep(lineOf(V(s * 0.072, 0, 0), V(s * 0.078, s > 0 ? -CRANK : CRANK, 0)), (t) => [0.009, 0.019 - 0.007 * t, 0, 0, 0.75], { rings: 4, radial: 10, spacing: 'lin', caps: [0, 0] });
    cb.add(M.black, arm(-1));
    cb.add(M.black, arm(1));
    for (const s of [-1, 1]) cb.add(M.black, cylX(0.011, 0.02, 10)).translate(s * 0.077, s > 0 ? -CRANK : CRANK, 0);
    cb.build(crank);
    root.add(crank);
  }

  _wheel(axle, rear) {
    const M = this.mats;
    const w = new THREE.Group();
    w.position.copy(axle);
    const b = new Batcher();
    const ro = 0.3175, ri = 0.272;
    b.add(M.rim, latheX([[ri, 0], [ri + 0.004, 0.007], [ri + 0.012, 0.0115], [ro - 0.012, 0.0135], [ro - 0.002, 0.0125], [ro, 0.0105], [ro, -0.0105], [ro - 0.002, -0.0125], [ro - 0.012, -0.0135], [ri + 0.012, -0.0115], [ri + 0.004, -0.007], [ri, 0]], 64));
    const tyre = new THREE.TorusGeometry(R - 0.0125, 0.0125, 10, 72);
    tyre.rotateY(Math.PI / 2);
    b.add(M.tyre, tyre);
    b.add(M.darkMetal, latheX([[0.011, -0.05], [0.016, -0.046], [0.016, -0.031], [0.026, -0.03], [0.026, -0.026], [0.017, -0.024], [0.017, 0.024], [0.026, 0.026], [0.026, 0.03], [0.016, 0.031], [0.016, 0.046], [0.011, 0.05]], 16));
    // spokes
    const n = rear ? 24 : 20;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const sx = k % 2 ? 1 : -1;
      const flX = rear ? (sx < 0 ? -0.022 : 0.03) : sx * 0.028;
      const cross = rear ? (k % 4 < 2 ? 0.2 : -0.2) : 0;
      const h = V(flX, Math.cos(a) * 0.024, Math.sin(a) * 0.024);
      const r = V(sx * 0.003, Math.cos(a + cross) * (ri + 0.002), Math.sin(a + cross) * (ri + 0.002));
      const g = new THREE.CylinderGeometry(0.0011, 0.0011, 1, 3, 1, true);
      g.translate(0, 0.5, 0);
      b.add(M.darkMetal, g, segMatrix(h, r));
    }
    // disc rotor on the non-drive side
    b.add(M.metal, latheX([[0.062, 0.06], [0.08, 0.06], [0.08, 0.062], [0.062, 0.062], [0.062, 0.06]], 40));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.add(M.darkMetal, tube(V(0.058, Math.cos(a) * 0.018, Math.sin(a) * 0.018), V(0.059, Math.cos(a + 0.3) * 0.064, Math.sin(a + 0.3) * 0.064), 0.004, 0.003, { radial: 5 }));
    }
    if (rear) {
      for (let k = 0; k < 11; k++) {
        const r = 0.055 - k * 0.0031;
        b.add(k % 2 ? M.darkMetal : M.metal, cylX(r, 0.0018, 28)).translate(-0.021 - k * 0.0034, 0, 0);
      }
    }
    b.build(w);
    return w;
  }

  // ------------------------------------------------------------------ rider
  *_buildRider(root) {
    const M = this.mats;
    const limbMesh = (geo, mats) => {
      const m = new THREE.Mesh(geo, mats);
      m.castShadow = true;
      m.receiveShadow = true;
      root.add(m);
      return m;
    };
    const ball = (r, mat, parent = root, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // ---- upper body (torso, shoulders, neck, head), pivoting on the hips
    const up = (this.upper = new THREE.Group());
    root.add(up);
    const ub = new Batcher();
    const torso = sweep(
      [V(0, -0.06, -0.045), V(0, 0.03, 0.015), V(0, 0.13, 0.135), V(0, 0.24, 0.27), V(0, 0.32, 0.38), V(0, 0.37, 0.445)],
      table([
        [0, 0.125, 0.095, 0, 0.01],
        [0.13, 0.165, 0.118, 0, 0.018],
        [0.33, 0.145, 0.1, 0, 0.004],
        [0.55, 0.156, 0.112, 0, -0.004],
        [0.74, 0.165, 0.115, 0, 0],
        [0.88, 0.148, 0.1, 0, 0.012],
        [1, 0.075, 0.065, 0, 0.01],
      ]),
      { rings: 28, radial: 26, caps: [0.07, 0.06] },
    );
    ub.add(M.jerseyTex, torso);
    ub.add(M.skin, sweep([V(0, 0.3, 0.37), V(0, 0.38, 0.44), V(0, 0.44, 0.49)], () => [0.05, 0.048], { rings: 4, radial: 12, spacing: 'lin' }));
    this.shoulders = [-1, 1].map((s) => V(s * 0.172, 0.315, 0.375));
    for (const S of this.shoulders) ub.add(M.jersey, new THREE.SphereGeometry(0.05, 16, 12).scale(1, 0.95, 1.1).translate(S.x, S.y, S.z));
    ub.build(up);

    yield;
    const head = (this.head = new THREE.Group());
    head.position.set(0, 0.347, 0.414); // neck base
    up.add(head);
    const hm = new THREE.Group();
    hm.position.set(0, 0.139, 0.0975);
    head.add(hm);
    const hb = new Batcher();
    hb.add(M.skin, new THREE.SphereGeometry(0.094, 22, 16).scale(0.84, 0.97, 1).translate(0, 0.012, -0.008));
    hb.add(M.skin, new THREE.SphereGeometry(0.07, 18, 12).scale(0.78, 0.9, 0.86).translate(0, -0.042, 0.03));
    const nose = new THREE.ConeGeometry(0.012, 0.032, 8);
    nose.rotateX(Math.PI / 2 + 0.45);
    hb.add(M.skin, nose.translate(0, -0.012, 0.093));
    for (const s of [-1, 1]) hb.add(M.skin, new THREE.SphereGeometry(0.022, 10, 8).scale(0.4, 1, 0.7).translate(s * 0.079, -0.006, -0.012));
    // helmet shell, pole along X: u runs nape -> brow over the top, v left -> right
    const shell = new THREE.SphereGeometry(0.127, 40, 20, -126 * DEG, 222 * DEG, 0, Math.PI);
    shell.rotateZ(-Math.PI / 2);
    const p = shell.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (z < 0) { const k = -z / 0.127; z *= 1 + 0.2 * k * k; y -= 0.012 * k * k; }
      p.setXYZ(i, x * 0.85, y * 0.8, z * 1.08);
    }
    shell.computeVertexNormals();
    shell.translate(0, 0.026, -0.01);
    const helmet = new THREE.Mesh(shell, M.helmet);
    helmet.castShadow = true;
    hm.add(helmet);
    // chin strap
    for (const s of [-1, 1]) hb.add(M.strap, sweep([V(s * 0.072, 0.0, -0.035), V(s * 0.07, -0.05, -0.005), V(s * 0.045, -0.095, 0.035), V(0, -0.108, 0.048)], () => [0.0045, 0.0028], { rings: 8, radial: 5, side: 'rmf' }));
    // glasses: lens wrap, top frame, temples
    const lens = new THREE.CylinderGeometry(0.109, 0.104, 0.03, 24, 1, true, -1.2, 2.4);
    hb.add(M.lens, lens.translate(0, 0.001, -0.005));
    const frame = new THREE.TorusGeometry(0.109, 0.0038, 5, 24, 2.4);
    frame.rotateX(Math.PI / 2);
    frame.rotateY(-(Math.PI / 2 - 1.2));
    hb.add(M.strap, frame.translate(0, 0.017, -0.005));
    for (const s of [-1, 1]) hb.add(M.strap, tube(V(s * 0.104, 0.02, 0.028), V(s * 0.083, 0.012, -0.04), 0.0035, 0.003, { radial: 5 }));
    hb.build(hm);
    hm.traverse((o) => o.isMesh && (o.castShadow = true));
    this.headMesh = hm;

    yield;
    // ---- arms
    const sleeve = sweep(lineOf(V(0, 0, 0), V(0, L_UPPER, 0)),
      table([[0, 0.053, 0.055], [0.35, 0.048, 0.05, 0, 0.004], [0.75, 0.041, 0.042], [1, 0.038, 0.039]]),
      { rings: 12, radial: 14, spacing: 'lin', groups: [[0.5, 0], [0.56, 1], [1, 2]] });
    const fore = sweep(lineOf(V(0, 0, 0), V(0, L_FORE, 0)),
      table([[0, 0.038, 0.04], [0.28, 0.043, 0.042, 0, 0.003], [0.8, 0.031, 0.026], [1, 0.028, 0.022]]),
      { rings: 10, radial: 14, spacing: 'lin' });
    const handGeo = (s) => {
      const g = new Batcher();
      g.add(M.glove, sweep([V(0, 0, -0.015), V(0, 0.004, 0.04), V(0, 0, 0.08), V(0, -0.022, 0.108), V(0, -0.05, 0.116), V(0, -0.072, 0.104)],
        table([[0, 0.024, 0.018], [0.35, 0.035, 0.019], [0.55, 0.036, 0.016], [0.75, 0.033, 0.013], [1, 0.029, 0.011]]),
        { rings: 14, radial: 12, caps: [0.06, 0.12] }));
      g.add(M.glove, sweep([V(-s * 0.026, -0.006, 0.012), V(-s * 0.042, -0.022, 0.045), V(-s * 0.04, -0.036, 0.07)], () => [0.0095, 0.0085], { rings: 8, radial: 8, caps: [0.2, 0.3], side: 'rmf' }));
      const grp = new THREE.Group();
      g.build(grp);
      root.add(grp);
      return grp;
    };
    this.arms = [-1, 1].map((s) => ({
      s,
      upper: limbMesh(sleeve, [M.jersey, M.jerseyDark, M.skin]),
      fore: limbMesh(fore, M.skin),
      elbow: ball(0.037, M.skin),
      hand: handGeo(s),
      tops: { pos: V(s * 0.15, 0.9, 0.425), q: basisQuat(V(0, -0.55, 1), V(s * 0.1, 1, 0.35)) },
      hoods: { pos: V(s * 0.208, 0.91, 0.528), q: basisQuat(V(0, -0.12, 1), V(s * 0.35, 1, 0)) },
      drops: { pos: V(s * 0.215, 0.79, 0.432), q: basisQuat(V(0, -0.3, 1), V(s * 0.15, 1, 0.1)) },
      pole: V(s * 0.8, -1, -0.15),
    }));

    yield;
    // ---- legs and feet
    const thigh = sweep(lineOf(V(0, 0, 0), V(0, L_THIGH, 0)),
      table([[0, 0.085, 0.08], [0.4, 0.074, 0.076, 0, 0.008], [0.8, 0.056, 0.058, 0, 0.004], [1, 0.05, 0.05]]),
      { rings: 14, radial: 16, spacing: 'lin', groups: [[0.62, 0], [0.68, 1], [1, 2]] });
    const shin = sweep(lineOf(V(0, 0, 0), V(0, L_SHIN, 0)),
      table([[0, 0.048, 0.05], [0.3, 0.052, 0.06, 0, -0.018], [0.7, 0.038, 0.04, 0, -0.004], [1, 0.032, 0.035]]),
      { rings: 14, radial: 16, spacing: 'lin', groups: [[0.7, 0], [1, 1]] });
    const footGeo = () => {
      const fb = new Batcher();
      // shoe upper: flat sole line at y = 0.012, taller at the heel
      const top = table([[0, 0.085], [0.25, 0.092], [0.5, 0.072], [0.78, 0.05], [1, 0.034]]);
      const wid = table([[0, 0.034], [0.3, 0.04], [0.62, 0.046], [0.85, 0.042], [1, 0.03]]);
      fb.add(M.shoe, sweep(lineOf(V(0, 0, -0.17), V(0, 0, 0.098)), (t) => {
        const h = top(t)[0];
        return [wid(t)[0], (h - 0.012) / 2, 0, (h + 0.012) / 2, 0.7];
      }, { rings: 16, radial: 16, side: AX, caps: [0.07, 0.08] }));
      fb.add(M.sole, sweep(lineOf(V(0, 0.008, -0.166), V(0, 0.008, 0.096)), (t) => [wid(t)[0] * 0.97, 0.0055, 0, 0, 0.5], { rings: 12, radial: 12, caps: [0.05, 0.06] }));
      fb.add(M.sole, cylX(0.012, 0.01, 12).rotateZ(Math.PI / 2).rotateX(-0.5).translate(0, 0.082, -0.03)); // dial
      fb.add(M.black, new THREE.BoxGeometry(0.07, 0.012, 0.08).translate(0, -0.006, 0)); // pedal body
      const grp = new THREE.Group();
      fb.build(grp);
      root.add(grp);
      return grp;
    };
    this.legs = [-1, 1].map((s) => ({
      s,
      thigh: limbMesh(thigh, [M.shorts, M.jersey, M.skin]),
      shin: limbMesh(shin, [M.skin, M.sock]),
      knee: ball(0.05, M.skin),
      foot: footGeo(),
      pole: V(s * 0.08, 0.25, 1),
    }));
    this._ankle = V(0, 0.095, -0.115);
  }

  setEnvironment(tex, intensity = 0.9) {
    for (const m of this.fused.materials) {
      if (m.isMeshStandardMaterial) {
        m.envMap = tex;
        m.envMapIntensity = intensity;
        m.needsUpdate = true;
      }
    }
  }

  _rand() {
    this._seed = (this._seed * 16807) % 2147483647;
    return this._seed / 2147483647;
  }

  // opts: { grade (%), power (W) } – both optional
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
    P.torso += (torsoT - P.torso) * (dt > 0 ? damp(1.4, dt) : 0);
    const stand = P.stand;
    const wsum = P.w.tops + P.w.hoods + P.w.drops || 1;
    const wTops = P.w.tops / wsum, wDrops = P.w.drops / wsum;

    // crank + wheels
    if (pedalling) this.crankAngle += (cadence / 60) * Math.PI * 2 * dt;
    else {
      // coasting: bring the cranks level
      const target = Math.round((this.crankAngle - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
      this.crankAngle += (target - this.crankAngle) * damp(2, dt);
    }
    const phi = this.crankAngle;
    this.wheelAngle += (speed / R) * dt;
    for (const w of this.wheels) w.rotation.x = this.wheelAngle;
    this.crank.rotation.x = phi;

    // bike sways under the rider when standing
    const sway = -0.085 * stand * Math.sin(phi);
    this.inner.rotation.z = sway;

    // hips and upper body
    const effort = pedalling ? Math.min(1.4, 0.5 + (opts.power || 200) / 400) : 0;
    const pivY = lerp(1.04, 1.07 + 0.025 * (1 - Math.abs(Math.cos(phi))), stand);
    const pivZ = lerp(-0.215, -0.055, stand);
    const up = this.upper;
    up.position.set(0, pivY, pivZ);
    const torsoAngle = P.torso;
    const breathe = 0.006 * Math.sin(this.time * 2.4);
    up.rotation.order = 'ZXY';
    up.rotation.x = (BASE_TORSO - torsoAngle) * DEG + breathe;
    up.rotation.z = -sway * 0.85 + 0.022 * effort * (1 - stand) * Math.sin(phi);
    up.rotation.y = 0.018 * effort * Math.sin(phi) * (1 - stand * 0.4);
    this.head.rotation.x = 0.03 - up.rotation.x * 0.85 + 0.01 * Math.sin(phi * 2) * effort;
    this.head.rotation.z = -up.rotation.z * 0.9;
    this.head.rotation.y = -up.rotation.y * 0.8;
    up.updateMatrix();

    const sh = this._sh || (this._sh = V());
    const el = this._el || (this._el = V());
    const wr = this._wr || (this._wr = V());
    const q = this._q || (this._q = new THREE.Quaternion());
    for (const a of this.arms) {
      sh.copy(this.shoulders[a.s < 0 ? 0 : 1]).applyMatrix4(up.matrix);
      wr.copy(a.hoods.pos).multiplyScalar(1 - wTops - wDrops).addScaledVector(a.tops.pos, wTops).addScaledVector(a.drops.pos, wDrops);
      q.slerpQuaternions(a.hoods.q, a.tops.q, wTops / Math.max(1e-6, 1 - wDrops));
      q.slerp(a.drops.q, wDrops);
      twoBoneIK(sh, wr, L_UPPER, L_FORE, a.pole, el);
      orient(a.upper, sh, el);
      orient(a.fore, el, wr);
      a.elbow.position.copy(el);
      a.hand.position.copy(wr);
      a.hand.quaternion.copy(q);
    }

    const hip = this._hip || (this._hip = V());
    const pedal = this._pedal || (this._pedal = V());
    const ankle = this._ank || (this._ank = V());
    const knee = this._knee || (this._knee = V());
    for (const l of this.legs) {
      const a = phi + (l.s < 0 ? 0 : Math.PI);
      pedal.set(l.s * 0.112, BBY + Math.cos(a) * CRANK, Math.sin(a) * CRANK);
      // ankling: heel drops over the top, toes point down through the bottom
      const seatedToe = 0.1745 - 0.1745 * Math.cos(a - 0.5236);
      const standToe = 0.06 - 0.09 * Math.cos(a - 0.5236);
      const toe = lerp(seatedToe, standToe, stand);
      l.foot.position.copy(pedal);
      l.foot.rotation.x = toe;
      ankle.copy(this._ankle).applyAxisAngle(AX, toe).add(pedal);
      hip.set(l.s * 0.09, pivY - 0.005, pivZ);
      twoBoneIK(hip, ankle, L_THIGH, L_SHIN, l.pole, knee);
      orient(l.thigh, hip, knee);
      orient(l.shin, knee, ankle);
      l.knee.position.copy(knee);
    }
    this.fused.update();
  }

  dispose() {
    this.traverse((o) => o.isMesh && o.geometry.dispose());
    this.fused.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
