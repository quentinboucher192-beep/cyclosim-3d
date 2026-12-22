// Road ribbon along the route + roadside props (start/finish arches, km signs).
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { ROAD_HALF } from './terrain.js';
import { mulberry32 } from './noise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const VERGE = 0.9;
const TEX_LEN = 48; // metres of road per texture repeat
export const ROAD_SURFACE = 0.06; // asphalt height above the route elevation

// A real mountain road: grey asphalt with its grain and gravel, lighter
// wheel paths, repaired patches, cracks sealed with black tar, worn paint,
// and a ragged edge where the asphalt meets the gravel.
export function roadTexture(urban = false) {
  const W = 512, H = 2048;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const total = 2 * (ROAD_HALF + VERGE);
  const px = (m) => Math.round((m / total) * W);
  const py = (m) => Math.round((m / TEX_LEN) * H);
  const rnd = mulberry32(7);
  if (urban) {
    // in town: concrete pavement in slabs, a granite kerb at the road
    g.fillStyle = '#a9a7a1';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 12000; i++) {
      const side = rnd() < 0.5;
      const x = side ? rnd() * px(VERGE) : W - rnd() * px(VERGE);
      const l = 130 + rnd() * 70;
      g.fillStyle = `rgba(${l},${l - 2},${l - 8},0.5)`;
      g.fillRect(x, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    g.fillStyle = 'rgba(60,60,58,0.45)';
    for (let y = 0; y < H; y += py(1.5)) {
      g.fillRect(0, y, px(VERGE), 2);
      g.fillRect(W - px(VERGE), y, px(VERGE), 2);
    }
    for (const x of [px(VERGE) - 7, W - px(VERGE) + 1]) {
      g.fillStyle = '#8e8d89';
      g.fillRect(x, 0, 6, H);
      g.fillStyle = 'rgba(40,40,40,0.5)';
      g.fillRect(x + (x < W / 2 ? 5 : 0), 0, 1, H);
    }
  } else {
    // gravel verge
    g.fillStyle = '#857a63';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 16000; i++) {
      const side = rnd() < 0.5;
      const x = side ? rnd() * px(VERGE + 0.2) : W - rnd() * px(VERGE + 0.2);
      const l = 70 + rnd() * 100;
      g.fillStyle = `rgba(${l},${l - 8},${l - 26},0.85)`;
      g.fillRect(x, rnd() * H, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
    }
  }
  // asphalt, with a ragged edge
  g.fillStyle = '#4d4f52';
  g.beginPath();
  g.moveTo(px(VERGE), 0);
  for (let y = 0; y <= H; y += 16) g.lineTo(px(VERGE) - 2 + rnd() * 5, y);
  for (let y = H; y >= 0; y -= 16) g.lineTo(W - px(VERGE) + 2 - rnd() * 5, y);
  g.closePath();
  g.fill();
  const a0 = px(VERGE) + 3, a1 = W - px(VERGE) - 3;
  // large soft variations of the surface
  for (let i = 0; i < 60; i++) {
    const x = a0 + rnd() * (a1 - a0), y = rnd() * H, r = 30 + rnd() * 90;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const l = rnd() < 0.5 ? '255,255,255' : '0,0,0';
    gr.addColorStop(0, `rgba(${l},0.05)`);
    gr.addColorStop(1, `rgba(${l},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // wheel paths: polished, a little lighter
  for (const m of [-ROAD_HALF * 0.72, -ROAD_HALF * 0.28, ROAD_HALF * 0.28, ROAD_HALF * 0.72]) {
    const x = px(ROAD_HALF + VERGE + m);
    const gr = g.createLinearGradient(x - 22, 0, x + 22, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.07)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(x - 22, 0, 44, H);
  }
  // repaired patches (darker, newer asphalt)
  for (let i = 0; i < 5; i++) {
    const w = px(0.8 + rnd() * 2.2), h = py(1.5 + rnd() * 5);
    const x = a0 + rnd() * (a1 - a0 - w), y = rnd() * (H - h);
    g.fillStyle = `rgba(34,35,38,${0.16 + rnd() * 0.16})`;
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(20,20,22,0.3)';
    g.lineWidth = 1.5;
    g.strokeRect(x, y, w, h);
  }
  // grain: dark binder and light aggregate
  for (let i = 0; i < 90000; i++) {
    const x = a0 + rnd() * (a1 - a0), y = rnd() * H;
    const light = rnd() < 0.45;
    const l = light ? 105 + rnd() * 70 : 25 + rnd() * 30;
    g.fillStyle = `rgba(${l},${l},${l + 3},${light ? 0.55 : 0.6})`;
    g.fillRect(x, y, 1 + (rnd() < 0.2), 1 + (rnd() < 0.2));
  }
  // cracks sealed with tar: long wavy black lines
  // (thin and not pitch black: from the saddle they are details, not scribbles)
  g.strokeStyle = 'rgba(20,20,22,0.5)';
  for (let i = 0; i < 6; i++) {
    g.lineWidth = 0.9 + rnd() * 0.9;
    let x = a0 + rnd() * (a1 - a0), y = rnd() * H;
    const along = rnd() < 0.6;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 14; k++) {
      if (along) {
        x += (rnd() - 0.5) * 14;
        y += 14 + rnd() * 20;
      } else {
        x += 10 + rnd() * 16;
        y += (rnd() - 0.5) * 18;
      }
      x = Math.max(a0, Math.min(a1, x));
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // paint, worn: edge lines and the 3 m / 10 m centre dashes
  const paint = (x, y, w, h) => {
    g.fillStyle = '#ecece6';
    g.fillRect(x, y, w, h);
    for (let i = 0; i < (w * h) / 9; i++) {
      g.fillStyle = `rgba(70,72,75,${0.25 + rnd() * 0.5})`;
      g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 2, 1 + rnd() * 3);
    }
  };
  const lw = Math.max(6, px(0.15));
  if (!urban) {
    paint(px(VERGE + 0.12), 0, lw, H);
    paint(W - px(VERGE + 0.12) - lw, 0, lw, H);
  }
  for (let k = 0; k < 4; k++) paint(W / 2 - lw / 2, py(k * 12), lw, py(3));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

// Long-range variation of the asphalt (no visible repeat every 48 m).
function roadMaterial(tex, rural = true) {
  const vw = (VERGE / (2 * (ROAD_HALF + VERGE))).toFixed(4);
  const m = new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (sh) => {
    // (vnoise comes with the cloud shadows, added just after)
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      {
        vec2 q = vec2(vMapUv.y * ${(TEX_LEN / 30).toFixed(3)}, vMapUv.x * 3.0);
        float n = vnoise(q) * 0.6 + vnoise(q * 3.7 + 11.0) * 0.4;
        diffuseColor.rgb *= 0.88 + 0.24 * n;
        ${rural ? `// the gravel verge: grass creeping over it in patches, more on its
        // outer edge where it meets the field
        float vu = min(vMapUv.x, 1.0 - vMapUv.x) / ${vw};
        if (vu < 1.0) {
          float gn = vnoise(vec2(vMapUv.y * ${(TEX_LEN / 5).toFixed(3)}, vMapUv.x * 40.0)) * 0.6 + vnoise(vec2(vMapUv.y * ${(TEX_LEN / 1.2).toFixed(3)}, vMapUv.x * 120.0 + 5.0)) * 0.4;
          float grassy = smoothstep(0.52, 0.66, gn + 0.16 * (1.0 - vu)) * (1.0 - smoothstep(0.4, 0.9, vu));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.78, 0.36), grassy * 0.9);
        }` : ''}
      }`,
    );
  };
  m.customProgramCacheKey = () => 'road-var' + (rural ? 'r' : 'u');
  return withCloudShadow(m, 'road');
}

// Points of the route that go through a village or a town (houses on
// both sides within ~35 m), smoothed over ±60 m.
function urbanPoints(route, geo) {
  const n = route.n, raw = new Uint8Array(n), out = new Uint8Array(n);
  if (!geo || !geo.nBuildings) return out;
  for (let i = 0; i < n; i++) {
    const x = route.x[i], z = route.z[i];
    const ci = Math.floor(x / 250), cj = Math.floor(z / 250);
    let c = 0;
    for (let a = -1; a <= 1 && c < 3; a++) {
      for (let b = -1; b <= 1 && c < 3; b++) {
        const list = geo.buildingsIn(ci + a, cj + b);
        if (!list) continue;
        for (const bl of list) if (Math.abs(bl.cx - x) < 35 && Math.abs(bl.cz - z) < 35 && ++c >= 3) break;
      }
    }
    raw[i] = c >= 3 ? 1 : 0;
  }
  const w = Math.max(2, Math.round(60 / route.ds));
  let sum = 0;
  for (let i = 0; i < Math.min(n, w); i++) sum += raw[i];
  for (let i = 0; i < n; i++) {
    if (i + w < n) sum += raw[i + w];
    if (i - w - 1 >= 0) sum -= raw[i - w - 1];
    const cnt = Math.min(n - 1, i + w) - Math.max(0, i - w) + 1;
    out[i] = sum >= cnt * 0.4 ? 1 : 0;
  }
  return out;
}

// A roadside delineator post as French mountain roads have them: white, a
// black band near the top with a reflector (orange on the right of the
// road, white on the left), about a metre out of the ground. y = 0 is the
// road; the ground beside it is 0.3 m lower.
function postGeometry(reflector) {
  const box = (w, h, d, y, color) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(0, y + h / 2, 0);
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  return mergeGeometries([
    box(0.11, 0.8, 0.08, -0.4, '#e9ebe6'),
    box(0.112, 0.22, 0.082, 0.4, '#16171a'),
    box(0.11, 0.08, 0.08, 0.62, '#e9ebe6'),
    box(0.05, 0.12, 0.09, 0.45, reflector),
  ]);
}

// Posts every 50 m on both sides (25 m in the bends), none in villages.
function delineators(route, urban) {
  const ds = route.ds, step = Math.max(1, Math.round(25 / ds)), look = Math.max(1, Math.round(15 / ds));
  const sides = [[], []];
  let next = Math.round(30 / ds);
  for (let i = next; i < route.n - Math.round(30 / ds); i++) {
    if (i < next) continue;
    const a = Math.max(0, i - look), b = Math.min(route.n - 1, i + look);
    const turn = Math.abs(Math.atan2(route.tx[a] * route.tz[b] - route.tz[a] * route.tx[b], route.tx[a] * route.tx[b] + route.tz[a] * route.tz[b]));
    next = i + (turn > 0.2 ? step : step * 2);
    if (urban[i]) continue;
    const rx = -route.tz[i], rz = route.tx[i], off = ROAD_HALF + VERGE + 0.35, rot = Math.atan2(route.tx[i], route.tz[i]);
    for (let k = 0; k < 2; k++) {
      const sd = k ? -1 : 1;
      sides[k].push([route.x[i] + rx * off * sd, route.y[i], route.z[i] + rz * off * sd, rot]);
    }
  }
  if (!sides[0].length) return [];
  const mat = withCloudShadow(new THREE.MeshLambertMaterial({ vertexColors: true }), 'post');
  const meshes = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  ['#ff7a1a', '#f2f2ea'].forEach((refl, k) => {
    const list = sides[k], geo = postGeometry(refl);
    // in pieces of ~2 km, so the ones out of sight are culled
    for (let c = 0; c < list.length; c += 40) {
      const part = list.slice(c, c + 40);
      const im = new THREE.InstancedMesh(geo, mat, part.length);
      part.forEach(([x, y, z, r], j) => im.setMatrixAt(j, m4.compose(v.set(x, y, z), q.setFromAxisAngle(up, r), one)));
      im.computeBoundingSphere();
      im.castShadow = true;
      im.receiveShadow = true;
      meshes.push(im);
    }
  });
  meshes.disposeAll = () => {
    mat.dispose();
    for (const m of meshes) m.geometry.dispose();
  };
  return meshes;
}

export function buildRoad(scene, route, geo = null) {
  const group = new THREE.Group();
  const tex = roadTexture();
  const mat = roadMaterial(tex);
  const urban = urbanPoints(route, geo);
  let texU = null, matU = null;
  if (urban.some((u) => u)) {
    texU = roadTexture(true);
    matU = roadMaterial(texU, false);
  }
  const total = 2 * (ROAD_HALF + VERGE);
  const us = [0, VERGE / total, 1 - VERGE / total, 1];
  const offs = [-(ROAD_HALF + VERGE), -ROAD_HALF, ROAD_HALF, ROAD_HALF + VERGE];
  const ys = [-0.12, ROAD_SURFACE, ROAD_SURFACE, -0.12];
  const CH = 300;
  for (let s0 = 0, s1; s0 < route.n - 1; s0 = s1) {
    // a new piece where the road enters or leaves a village
    s1 = s0 + 1;
    while (s1 < route.n - 1 && s1 - s0 < CH && urban[s1] === urban[s0]) s1++;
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
    const m = new THREE.Mesh(g, urban[s0] ? matU : mat);
    m.position.set(ox, 0, oz);
    m.receiveShadow = true;
    group.add(m);
  }
  const posts = delineators(route, urban);
  for (const p of posts) group.add(p);
  scene.add(group);
  return {
    group,
    dispose() {
      scene.remove(group);
      group.traverse((o) => o.isMesh && !o.isInstancedMesh && o.geometry.dispose());
      if (posts.disposeAll) posts.disposeAll();
      mat.dispose();
      tex.dispose();
      if (matU) {
        matU.dispose();
        texU.dispose();
      }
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
