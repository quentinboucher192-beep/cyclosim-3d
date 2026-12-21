// Road ribbon along the route + roadside props (start/finish arches, km signs).
import * as THREE from 'three';
import { ROAD_HALF } from './terrain.js';
import { mulberry32 } from './noise.js';

const VERGE = 0.9;
const TEX_LEN = 12; // metres of road per texture repeat
export const ROAD_SURFACE = 0.06; // asphalt height above the route elevation

function roadTexture() {
  const W = 512, H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const total = 2 * (ROAD_HALF + VERGE);
  const px = (m) => Math.round((m / total) * W);
  const rnd = mulberry32(7);
  g.fillStyle = '#8a7e66';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#3b3d40';
  g.fillRect(px(VERGE), 0, W - 2 * px(VERGE), H);
  // asphalt grain
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * W, y = rnd() * H;
    const l = 40 + rnd() * 50;
    g.fillStyle = `rgba(${l},${l},${l + 4},0.5)`;
    g.fillRect(x, y, 2, 2);
  }
  // gravel grain
  for (let i = 0; i < 3000; i++) {
    const side = rnd() < 0.5;
    const x = side ? rnd() * px(VERGE) : W - rnd() * px(VERGE);
    const l = 90 + rnd() * 80;
    g.fillStyle = `rgba(${l},${l - 10},${l - 30},0.8)`;
    g.fillRect(x, rnd() * H, 2, 2);
  }
  g.fillStyle = '#e9e9e4';
  const lw = Math.max(5, px(0.15));
  g.fillRect(px(VERGE + 0.12), 0, lw, H);
  g.fillRect(W - px(VERGE + 0.12) - lw, 0, lw, H);
  g.fillRect(W / 2 - lw / 2, 0, lw, (H * 4) / TEX_LEN); // 4 m dash, 8 m gap
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildRoad(scene, route) {
  const group = new THREE.Group();
  const tex = roadTexture();
  const mat = new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const total = 2 * (ROAD_HALF + VERGE);
  const us = [0, VERGE / total, 1 - VERGE / total, 1];
  const offs = [-(ROAD_HALF + VERGE), -ROAD_HALF, ROAD_HALF, ROAD_HALF + VERGE];
  const ys = [-0.12, ROAD_SURFACE, ROAD_SURFACE, -0.12];
  const CH = 300;
  for (let s0 = 0; s0 < route.n - 1; s0 += CH) {
    const s1 = Math.min(route.n - 1, s0 + CH);
    const cnt = s1 - s0 + 1;
    const ox = route.x[s0], oz = route.z[s0];
    const pos = new Float32Array(cnt * 4 * 3), uv = new Float32Array(cnt * 4 * 2), nor = new Float32Array(cnt * 4 * 3);
    for (let k = 0; k < cnt; k++) {
      const i = s0 + k;
      const rx = -route.tz[i], rz = route.tx[i];
      const v = (i * route.ds) / TEX_LEN;
      for (let c = 0; c < 4; c++) {
        const o = (k * 4 + c) * 3;
        pos[o] = route.x[i] + rx * offs[c] - ox;
        pos[o + 1] = route.y[i] + ys[c];
        pos[o + 2] = route.z[i] + rz * offs[c] - oz;
        nor[o + 1] = 1;
        uv[(k * 4 + c) * 2] = us[c];
        uv[(k * 4 + c) * 2 + 1] = v;
      }
    }
    const idx = [];
    for (let k = 0; k < cnt - 1; k++) {
      for (let c = 0; c < 3; c++) {
        const a = k * 4 + c, b = a + 1, d = a + 4, e = a + 5;
        idx.push(a, b, d, b, e, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.position.set(ox, 0, oz);
    m.receiveShadow = true;
    group.add(m);
  }
  scene.add(group);
  return {
    group,
    dispose() {
      scene.remove(group);
      group.traverse((o) => o.isMesh && o.geometry.dispose());
      mat.dispose();
      tex.dispose();
    },
  };
}

// ----------------------------------------------------------------- props ---
function textTexture(lines, { w = 1024, h = 192, bg = '#e8501b', fg = '#ffffff', font = 'bold 110px "Segoe UI", Arial' } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const arr = Array.isArray(lines) ? lines : [lines];
  arr.forEach((l, i) => g.fillText(l, w / 2, (h * (i + 0.5)) / arr.length));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildProps(scene, path) {
  const group = new THREE.Group();
  const disposables = [];
  const route = path.route;
  const postMat = new THREE.MeshLambertMaterial({ color: '#20242c' });
  disposables.push(postMat);

  const arch = (s, label, color) => {
    const p = path.sample(s);
    const tex = textTexture(label, { bg: color });
    const bannerMat = new THREE.MeshLambertMaterial({ map: tex });
    disposables.push(tex, bannerMat);
    const g = new THREE.Group();
    const span = ROAD_HALF + 1.6;
    const postGeo = new THREE.BoxGeometry(0.35, 6, 0.35);
    disposables.push(postGeo);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(side * span, 3, 0);
      post.castShadow = true;
      g.add(post);
    }
    const bannerGeo = new THREE.BoxGeometry(span * 2 + 0.35, 1.3, 0.25);
    disposables.push(bannerGeo);
    const banner = new THREE.Mesh(bannerGeo, [postMat, postMat, postMat, postMat, bannerMat, bannerMat]);
    banner.position.set(0, 5.6, 0);
    g.add(banner);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = Math.atan2(p.tx, p.tz);
    group.add(g);
  };

  arch(0.5, path.mode === 'outback' ? 'DÉPART · DEMI-TOUR' : 'DÉPART', '#e8501b');
  if (!path.infinite && path.mode !== 'outback' && !(path.mode === 'loop' && !path.teleports)) {
    arch(path.cycleLength - 0.5, 'ARRIVÉE', '#1f8f5a');
  } else if (path.mode === 'loop' && path.teleports) {
    arch(path.cycleLength - 0.5, 'FIN DE BOUCLE', '#1f8f5a');
  }
  if (path.mode === 'outback') arch(path.legLength - 1, 'DEMI-TOUR', '#2563eb');

  // km signs along the first cycle, on the right-hand side
  const signGeo = new THREE.PlaneGeometry(1.1, 0.55);
  const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6).translate(0, 0.8, 0);
  const signBackMat = new THREE.MeshLambertMaterial({ color: '#c9ccc4' });
  disposables.push(signGeo, poleGeo, signBackMat);
  const maxSigns = 400;
  const step = path.cycleLength / 1000 > maxSigns ? 5000 : 1000;
  for (let s = step, k = 0; s < path.cycleLength - 50 && k < maxSigns; s += step, k++) {
    const p = path.sample(s);
    const tex = textTexture(`${Math.round(s / 1000)} km`, { w: 256, h: 128, bg: '#f5f5f0', fg: '#1d2430', font: 'bold 64px "Segoe UI", Arial' });
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    disposables.push(tex, mat);
    const g = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, postMat);
    const sign = new THREE.Mesh(signGeo, mat);
    sign.position.set(0, 1.75, 0);
    const back = new THREE.Mesh(signGeo, signBackMat); // plain back, no mirrored text
    back.position.set(0, 1.75, -0.01);
    back.rotation.y = Math.PI;
    g.add(pole, sign, back);
    const rx = -p.tz, rz = p.tx;
    const off = ROAD_HALF + 1.6;
    g.position.set(p.x + rx * off, p.y - 0.15, p.z + rz * off);
    g.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI;
    group.add(g);
  }

  scene.add(group);
  return {
    group,
    dispose() {
      scene.remove(group);
      for (const d of disposables) d.dispose();
    },
  };
}
