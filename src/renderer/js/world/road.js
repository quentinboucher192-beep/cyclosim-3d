// Road ribbon along the route + roadside props (start/finish arches, km signs).
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { NOISE_GLSL } from './sky.js';
import { roadPhotoHead, roadPhotoUniforms } from './photomats.js';
import { ROAD_HALF } from './terrain.js';
import { mulberry32 } from './noise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const VERGE = 0.9;
const TEX_LEN = 48; // metres of road per texture repeat
export const ROAD_SURFACE = 0.06; // asphalt height above the route elevation
export const ROAD_VERGE = VERGE, ROAD_TEX_LEN = TEX_LEN;

// One texture per kind, shared by the route and the roads drawn on the
// ground (the roads that branch off wear the same asphalt).
const SHARED = {};
export function sharedRoadTexture(urban = false) {
  const k = urban ? 'u' : 'r';
  return SHARED[k] || (SHARED[k] = roadTexture(urban));
}

// A real mountain road: grey asphalt with its grain and gravel, lighter
// wheel paths, repaired patches, cracks sealed with black tar, worn paint,
// and a ragged edge where the asphalt meets the gravel.
export function roadTexture(urban = false) {
  // 1024 x 4096: about 8 mm a texel across, 12 mm along (sharp up close)
  const K = 2, W = 512 * K, H = 2048 * K;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const total = 2 * (ROAD_HALF + VERGE);
  const px = (m) => Math.round((m / total) * W);
  const py = (m) => Math.round((m / TEX_LEN) * H);
  const rnd = mulberry32(7);
  // seamless along the road: whatever crosses the top or the bottom is drawn
  // again on the other side (the texture repeats every TEX_LEN metres)
  const wrapY = (y, h, f) => {
    f(0);
    if (y - h < 0) f(H);
    if (y + h > H) f(-H);
  };
  if (urban) {
    // in town: concrete pavement in slabs, a granite kerb at the road
    g.fillStyle = '#a9a7a1';
    g.fillRect(0, 0, W, H);
    // concrete: a fine, crisp grain (sand and gravel of the mix)
    for (let i = 0; i < 70000 * K * K; i++) {
      const side = rnd() < 0.5;
      const x = side ? rnd() * px(VERGE) : W - rnd() * px(VERGE);
      const dark = rnd() < 0.5;
      const l = dark ? 105 + rnd() * 40 : 175 + rnd() * 60;
      g.fillStyle = `rgba(${l},${l - 2},${l - 8},${dark ? 0.55 : 0.45})`;
      const y = rnd() * H, w = 1 + rnd() * 2, h = 1 + rnd() * 2;
      wrapY(y, h + 1, (o) => g.fillRect(x, y + o, w, h));
    }
    // joints between the slabs, and a few stains
    g.fillStyle = 'rgba(55,55,53,0.6)';
    for (let y = 0; y < H; y += py(1.5)) {
      g.fillRect(0, y, px(VERGE), 2 * K);
      g.fillRect(W - px(VERGE), y, px(VERGE), 2 * K);
    }
    for (let i = 0; i < 40; i++) {
      const side = rnd() < 0.5, r = (6 + rnd() * 16) * K;
      const x = side ? rnd() * px(VERGE) : W - rnd() * px(VERGE), y = rnd() * H;
      g.fillStyle = `rgba(70,68,62,${0.06 + rnd() * 0.1})`;
      wrapY(y, r, (o) => {
        g.beginPath();
        g.ellipse(x, y + o, r, r * 0.7, 0, 0, Math.PI * 2);
        g.fill();
      });
    }
    for (const x of [px(VERGE) - 7 * K, W - px(VERGE) + K]) {
      g.fillStyle = '#8e8d89';
      g.fillRect(x, 0, 6 * K, H);
      g.fillStyle = 'rgba(40,40,40,0.5)';
      g.fillRect(x + (x < W / 2 ? 5 * K : 0), 0, K, H);
    }
  } else {
    // gravel verge
    g.fillStyle = '#857a63';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 16000 * K * K; i++) {
      const side = rnd() < 0.5;
      const x = side ? rnd() * px(VERGE + 0.2) : W - rnd() * px(VERGE + 0.2);
      const l = 70 + rnd() * 100;
      g.fillStyle = `rgba(${l},${l - 8},${l - 26},0.85)`;
      const y = rnd() * H, w = 1 + rnd() * 2.5, h = 1 + rnd() * 2.5;
      wrapY(y, h + 1, (o) => g.fillRect(x, y + o, w, h));
    }
  }
  // asphalt, with a ragged edge
  // (the jitter of the edge is periodic: the same at the top and bottom)
  const nj = H / (16 * K), jl = [], jr = [];
  for (let k = 0; k < nj; k++) {
    jl.push((-2 + rnd() * 5) * K);
    jr.push((2 - rnd() * 5) * K);
  }
  g.fillStyle = '#4d4f52';
  g.beginPath();
  g.moveTo(px(VERGE) + jl[0], 0);
  for (let k = 0; k <= nj; k++) g.lineTo(px(VERGE) + jl[k % nj], k * 16 * K);
  for (let k = nj; k >= 0; k--) g.lineTo(W - px(VERGE) + jr[k % nj], k * 16 * K);
  g.closePath();
  g.fill();
  const a0 = px(VERGE) + 3 * K, a1 = W - px(VERGE) - 3 * K;
  // large soft variations of the surface
  for (let i = 0; i < 60; i++) {
    const x = a0 + rnd() * (a1 - a0), y = rnd() * H, r = (30 + rnd() * 90) * K;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const l = rnd() < 0.5 ? '255,255,255' : '0,0,0';
    gr.addColorStop(0, `rgba(${l},0.05)`);
    gr.addColorStop(1, `rgba(${l},0)`);
    g.fillStyle = gr;
    wrapY(y, r, (o) => {
      g.save();
      g.translate(0, o);
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
      g.restore();
    });
  }
  // wheel paths: polished, a little lighter
  for (const m of [-ROAD_HALF * 0.72, -ROAD_HALF * 0.28, ROAD_HALF * 0.28, ROAD_HALF * 0.72]) {
    const x = px(ROAD_HALF + VERGE + m);
    const gr = g.createLinearGradient(x - 22 * K, 0, x + 22 * K, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.07)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(x - 22 * K, 0, 44 * K, H);
  }
  // repaired patches (darker, newer asphalt)
  for (let i = 0; i < 5; i++) {
    const w = px(0.8 + rnd() * 2.2), h = py(1.5 + rnd() * 5);
    const x = a0 + rnd() * (a1 - a0 - w), y = rnd() * (H - h);
    g.fillStyle = `rgba(34,35,38,${0.16 + rnd() * 0.16})`;
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(20,20,22,0.3)';
    g.lineWidth = 1.5 * K;
    g.strokeRect(x, y, w, h);
  }
  // grain: dark binder and light aggregate
  for (let i = 0; i < 90000 * K * K; i++) {
    const x = a0 + rnd() * (a1 - a0), y = rnd() * H;
    const light = rnd() < 0.45;
    const l = light ? 105 + rnd() * 70 : 25 + rnd() * 30;
    g.fillStyle = `rgba(${l},${l},${l + 3},${light ? 0.55 : 0.6})`;
    const w = 1 + (rnd() < 0.2), h = 1 + (rnd() < 0.2);
    wrapY(y, h + 1, (o) => g.fillRect(x, y + o, w, h));
  }
  // cracks sealed with tar: long wavy black lines
  // (thin and not pitch black: from the saddle they are details, not scribbles)
  g.strokeStyle = 'rgba(20,20,22,0.5)';
  for (let i = 0; i < 6; i++) {
    g.lineWidth = (0.9 + rnd() * 0.9) * K;
    let x = a0 + rnd() * (a1 - a0), y = rnd() * H;
    const along = rnd() < 0.6;
    const pts = [[x, y]];
    for (let k = 0; k < 14; k++) {
      if (along) {
        x += (rnd() - 0.5) * 14 * K;
        y += (14 + rnd() * 20) * K;
      } else {
        x += (10 + rnd() * 16) * K;
        y += (rnd() - 0.5) * 18 * K;
      }
      x = Math.max(a0, Math.min(a1, x));
      pts.push([x, y]);
    }
    // (drawn three times: a crack running over the seam goes on beyond it)
    for (const o of [-H, 0, H]) {
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1] + o);
      for (const p of pts) g.lineTo(p[0], p[1] + o);
      g.stroke();
    }
  }
  // paint, worn: edge lines and the 3 m / 10 m centre dashes
  const paint = (x, y, w, h) => {
    g.fillStyle = '#ecece6';
    g.fillRect(x, y, w, h);
    for (let i = 0; i < (w * h) / (9 * K); i++) {
      g.fillStyle = `rgba(70,72,75,${0.25 + rnd() * 0.5})`;
      const dx = x + rnd() * w, dy = y + rnd() * h, dw = 1 + rnd() * 2, dh = 1 + rnd() * 3;
      wrapY(dy, dh + 1, (o) => g.fillRect(dx, dy + o, dw, dh));
    }
  };
  const lw = Math.max(6 * K, px(0.15));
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
  const total = (2 * (ROAD_HALF + VERGE)).toFixed(4);
  m.onBeforeCompile = (sh) => {
    // where a road joins: no verge nor edge line, asphalt up to the edge
    // (aRep: how many times the texture has been repeated before this piece
    // of road; uv.y counts from there, to stay exact 100 km from the start)
    sh.vertexShader = 'attribute float aJunc;\nattribute float aRep;\nvarying float vJunc;\nvarying float vAlong;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvJunc = aJunc;\nvAlong = uv.y + aRep;');
    sh.fragmentShader = 'varying float vJunc;\nvarying float vAlong;\n' + NOISE_GLSL + roadPhotoHead() + sh.fragmentShader;
    Object.assign(sh.uniforms, roadPhotoUniforms());
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      // (junction: the verge and edge line give way to asphalt; on a
      // roundabout's ring, the centre dashes too. The asphalt there is the
      // texture's own, mirrored from the clean part of the lane.)
      float eu = (${VERGE.toFixed(4)} + 0.42) / ${total};
      float jx = min(vMapUv.x, 1.0 - vMapUv.x);
      float ringz = smoothstep(1.2, 1.8, vJunc);
      float dw = ${(Math.max(6, Math.round((0.15 / (2 * (ROAD_HALF + VERGE))) * 512)) / 2 / 512 + 0.006).toFixed(4)};
      float jxr = jx < eu ? 2.0 * eu - jx : jx;
      float cdw = 0.5 - jxr;
      float jxr2 = cdw < dw ? 0.5 - (2.0 * dw - cdw) : jxr;
      jxr = mix(jxr, jxr2, step(0.5, ringz));
      float jverge = 1.0 - smoothstep(eu - 0.004, eu + 0.002, jx);
      float jz = max(smoothstep(0.15, 0.6, min(vJunc, 1.0)) * jverge, ringz * max(jverge, 1.0 - step(dw, 0.5 - jx)));
      vec2 jgx = dFdx(vMapUv), jgy = dFdy(vMapUv);
      float xm = abs(vMapUv.x - 0.5) * ${total}; // metres from the middle
      ${rural ? `// the borders are no straight cuts: some gravel on the edge of the
      // asphalt, soil and grass biting into the gravel, and the outer edge
      // torn (the ground is just under it). Each size of detail only as long
      // as the screen can show it.
      float over = xm - ${ROAD_HALF.toFixed(4)};
      vec2 foot2 = (abs(jgx) + abs(jgy)) * vec2(${total}, ${TEX_LEN.toFixed(1)});
      if (over > -0.12 && jz < 0.95) {
        vec2 ep = vec2(vMapUv.y * ${TEX_LEN.toFixed(1)}, vMapUv.x * ${total});
        float foot = max(foot2.x, foot2.y);
        float en = (vnoise(ep * 1.3 + 7.0) - 0.5) * 0.9 * (1.0 - smoothstep(0.3, 1.0, foot)) + (vnoise(ep * 6.1 + 3.0) - 0.5) * 0.7 * (1.0 - smoothstep(0.07, 0.22, foot)) + (vnoise(ep * 23.0) - 0.5) * 0.5 * (1.0 - smoothstep(0.018, 0.06, foot));
        en *= 1.0 - jz;
        if (over + en * 0.5 + smoothstep(${(VERGE - 0.2).toFixed(3)}, ${VERGE.toFixed(3)}, over) * 0.5 > ${(VERGE - 0.26).toFixed(3)}) discard;
        xm = ${ROAD_HALF.toFixed(4)} + max(over + en * smoothstep(-0.12, 0.02, over) * mix(0.16, 0.5, smoothstep(0.05, 0.5, over)), -0.1);
        diffuseColor.rgb = textureGrad(map, vec2(0.5 + (vMapUv.x < 0.5 ? -xm : xm) / ${total}, vMapUv.y), jgx, jgy).rgb * diffuse;
      }` : ''}
      if (jz > 0.0) {
        vec3 ja = textureGrad(map, vec2(vMapUv.x < 0.5 ? jxr : 1.0 - jxr, vMapUv.y), jgx, jgy).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, ja * diffuse, jz);
      }
      {
        vec2 q = vec2(vAlong * ${(TEX_LEN / 30).toFixed(3)}, vMapUv.x * 3.0);
        float n = vnoise(q) * 0.6 + vnoise(q * 3.7 + 11.0) * 0.4;
        diffuseColor.rgb *= 0.88 + 0.24 * n;
        // the photographed asphalt (and gravel on the verge)
        vec2 pm = vec2(vMapUv.x * ${total}, vMapUv.y * ${TEX_LEN.toFixed(1)});
        diffuseColor.rgb *= roadPhoto(roadLook(pm), xm, ${ROAD_HALF.toFixed(4)}, ${rural ? '1.0' : '0.0'}, jz);
        ${rural ? `// the gravel verge: grass creeping over it in patches, more on its
        // outer edge where it meets the field
        float vu = min(vMapUv.x, 1.0 - vMapUv.x) / ${vw};
        if (vu < 1.0) {
          float gn = vnoise(vec2(vAlong * ${(TEX_LEN / 5).toFixed(3)}, vMapUv.x * 40.0)) * 0.6 + vnoise(vec2(vAlong * ${(TEX_LEN / 1.2).toFixed(3)}, vMapUv.x * 120.0 + 5.0)) * 0.4;
          float grassy = smoothstep(0.52, 0.66, gn + 0.16 * (1.0 - vu)) * (1.0 - smoothstep(0.4, 0.9, vu)) * (1.0 - jz);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.78, 0.36), grassy * 0.9);
        }` : ''}
      }`,
    );
  };
  m.customProgramCacheKey = () => 'road-var6' + (rural ? 'r' : 'u');
  return withCloudShadow(m, 'road');
}

// Points of the route that go through a village or a town (houses on
// both sides within ~35 m), smoothed over ±60 m.
// Per point of the route: a house close to the road on the left / on the
// right (within 15 m of its edge, ±15 m along), smoothed: there, a pavement.
function pavementSides(route, geo) {
  const n = route.n, L = new Float32Array(n), R = new Float32Array(n);
  if (!geo || !geo.nBuildings) return { left: L, right: R };
  const rawL = new Uint8Array(n), rawR = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = route.x[i], z = route.z[i], tx = route.tx[i], tz = route.tz[i];
    const ci = Math.floor(x / 250), cj = Math.floor(z / 250);
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const list = geo.buildingsIn(ci + a, cj + b);
        if (!list) continue;
        for (const bl of list) {
          const dx = bl.cx - x, dz = bl.cz - z;
          if (Math.abs(dx) > 40 || Math.abs(dz) > 40) continue;
          const along = dx * tx + dz * tz, lat = dx * -tz + dz * tx;
          if (Math.abs(along) > 15 || Math.abs(lat) > ROAD_HALF + 15) continue;
          if (lat > 0) rawR[i] = 1;
          else rawL[i] = 1;
        }
      }
    }
  }
  const w = Math.max(1, Math.round(20 / route.ds));
  for (let i = 0; i < n; i++) {
    let l = 0, r = 0;
    for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) {
      l = Math.max(l, rawL[k]);
      r = Math.max(r, rawR[k]);
    }
    L[i] = l;
    R[i] = r;
  }
  return { left: L, right: R };
}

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

export function buildRoad(scene, route, geo = null, junc = null) {
  const group = new THREE.Group();
  const tex = sharedRoadTexture();
  const mat = roadMaterial(tex);
  const urban = urbanPoints(route, geo);
  // in a village, a pavement only on a side with houses: elsewhere the
  // asphalt runs to the edge (the verge gives way, as at a junction)
  const pave = pavementSides(route, geo);
  let texU = null, matU = null;
  if (urban.some((u) => u)) {
    texU = sharedRoadTexture(true);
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
    const ox = route.x[s0], oz = route.z[s0];
    // the stations of the ribbon: the route's points, and on a roundabout's
    // ring more of them, on the true circle (no facets on the curve)
    const st = [];
    for (let i = s0; i <= s1; i++) {
      let jl = junc ? junc.left[i] : 0, jr = junc ? junc.right[i] : 0;
      if (urban[s0]) {
        jl = Math.max(jl, 1 - pave.left[i]);
        jr = Math.max(jr, 1 - pave.right[i]);
      }
      st.push({ x: route.x[i], z: route.z[i], y: route.y[i], tx: route.tx[i], tz: route.tz[i], v: (i * route.ds) / TEX_LEN, jl, jr });
      const id = route.ringId ? route.ringId[i] : -1;
      if (i < s1 && id >= 0 && route.ringId[i + 1] === id) {
        const rb = route.rings[id], R = rb.ringR;
        const ang = (k) => Math.atan2(-(route.z[k] - rb.z), route.x[k] - rb.x);
        const a0 = ang(i);
        let da = ang(i + 1) - a0;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const sub = Math.max(1, Math.ceil((Math.abs(da) * R) / 0.6));
        for (let q = 1; q < sub; q++) {
          const f = q / sub, a = a0 + da * f, sg = Math.sign(da) || 1;
          st.push({
            x: rb.x + Math.cos(a) * R, z: rb.z - Math.sin(a) * R, y: route.y[i] + (route.y[i + 1] - route.y[i]) * f,
            tx: -Math.sin(a) * sg, tz: -Math.cos(a) * sg, v: ((i + f) * route.ds) / TEX_LEN,
            jl: junc ? Math.max(junc.left[i], junc.left[i + 1]) : 0, jr: junc ? Math.max(junc.right[i], junc.right[i + 1]) : 0,
          });
        }
      }
    }
    const cnt = st.length, rep = Math.floor((s0 * route.ds) / TEX_LEN);
    const pos = new Float32Array(cnt * 4 * 3), uv = new Float32Array(cnt * 4 * 2), nor = new Float32Array(cnt * 4 * 3), jn = new Float32Array(cnt * 4), rp = new Float32Array(cnt * 4).fill(rep);
    for (let k = 0; k < cnt; k++) {
      const p = st[k];
      const rx = -p.tz, rz = p.tx;
      for (let c = 0; c < 4; c++) {
        const o = (k * 4 + c) * 3;
        pos[o] = p.x + rx * offs[c] - ox;
        pos[o + 1] = p.y + ys[c];
        pos[o + 2] = p.z + rz * offs[c] - oz;
        nor[o + 1] = 1;
        uv[(k * 4 + c) * 2] = us[c];
        uv[(k * 4 + c) * 2 + 1] = p.v - rep;
        jn[k * 4 + c] = c < 2 ? p.jl : p.jr;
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
    g.setAttribute('aJunc', new THREE.BufferAttribute(jn, 1));
    g.setAttribute('aRep', new THREE.BufferAttribute(rp, 1));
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

// A tube between two points (for the trusses and barriers).
function tube(a, b, r, sides = 6) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

// A square aluminium truss along +y (4 chords, zigzag braces on each face).
function trussGeometry(len, w = 0.38) {
  const h = w / 2, parts = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
  for (const [x, z] of corners) parts.push(tube(V(x, 0, z), V(x, len, z), 0.028, 8));
  const n = Math.max(1, Math.round(len / w));
  const st = len / n;
  for (let f = 0; f < 4; f++) {
    const [x0, z0] = corners[f], [x1, z1] = corners[(f + 1) % 4];
    for (let k = 0; k < n; k++) {
      const flip = k % 2;
      parts.push(tube(V(flip ? x1 : x0, k * st, flip ? z1 : z0), V(flip ? x0 : x1, (k + 1) * st, flip ? z0 : z1), 0.012, 5));
    }
  }
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

// Crowd barrier ("barrière Vauban"), 2.2 m, its feet at y = 0, along +x.
function barrierGeometry() {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const L = 2.2, H = 1.1, parts = [];
  parts.push(tube(V(-L / 2, 0.12, 0), V(L / 2, 0.12, 0), 0.02));
  parts.push(tube(V(-L / 2, H, 0), V(L / 2, H, 0), 0.02));
  for (const x of [-L / 2, L / 2]) {
    parts.push(tube(V(x, 0, 0), V(x, H, 0), 0.02));
    // the flat feet
    parts.push(tube(V(x, 0.02, -0.32), V(x, 0.02, 0.32), 0.022));
  }
  for (let k = 1; k < 14; k++) {
    const x = -L / 2 + (k * L) / 14;
    parts.push(tube(V(x, 0.12, 0), V(x, H, 0), 0.009, 4));
  }
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

// A painted line across the road: the start (white) or the finish (chequered).
function lineTexture(finish) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#efefe9';
  g.fillRect(0, 0, 512, 64);
  if (finish) {
    g.fillStyle = '#16181b';
    for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) g.fillRect(i * 16, j * 16, 16, 16);
  }
  // worn paint
  const rnd = mulberry32(finish ? 3 : 4);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `rgba(80,82,85,${0.15 + rnd() * 0.35})`;
    g.fillRect(rnd() * 512, rnd() * 64, 1 + rnd() * 3, 1 + rnd() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Start / finish arches, crowd barriers, km signs.
 * @param {Function} groundAt (x, z) -> height of the ground (the arches stand on it)
 */
export function buildProps(scene, path, groundAt = null) {
  const group = new THREE.Group();
  const disposables = [];
  const route = path.route;
  const postMat = new THREE.MeshLambertMaterial({ color: '#20242c' });
  const metalMat = new THREE.MeshLambertMaterial({ color: '#b8bdc4' });
  const ballastMat = new THREE.MeshLambertMaterial({ color: '#6d6e6a' });
  const barrierMat = new THREE.MeshLambertMaterial({ color: '#a9aeb4' });
  disposables.push(postMat, metalMat, ballastMat, barrierMat);
  const ground = (x, z, fallback) => {
    const h = groundAt ? groundAt(x, z) : NaN;
    return Number.isFinite(h) ? h : fallback;
  };
  const barrierGeo = barrierGeometry();
  disposables.push(barrierGeo);
  const barriers = [];

  const arch = (s, label, color, finish) => {
    const p = path.sample(s);
    const tex = textTexture(label, { bg: color });
    const bannerMat = new THREE.MeshLambertMaterial({ map: tex });
    disposables.push(tex, bannerMat);
    const g = new THREE.Group();
    const rx = -p.tz, rz = p.tx;
    const span = ROAD_HALF + VERGE + 0.75;
    const top = 6.4;
    for (const side of [-1, 1]) {
      // the foot: a ballast block sitting on the ground, whatever its slope
      const wx = p.x + rx * side * span, wz = p.z + rz * side * span;
      let hmin = Infinity, hmax = -Infinity;
      for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, 0]]) {
        const h = ground(wx + rx * a + p.tx * b, wz + rz * a + p.tz * b, p.y) - p.y;
        hmin = Math.min(hmin, h);
        hmax = Math.max(hmax, h);
      }
      const b0 = hmin - 0.25, b1 = Math.max(hmax + 0.45, b0 + 0.6);
      const block = new THREE.Mesh(new THREE.BoxGeometry(1.0, b1 - b0, 1.0), ballastMat);
      disposables.push(block.geometry);
      block.position.set(side * span, (b0 + b1) / 2, 0);
      block.castShadow = block.receiveShadow = true;
      g.add(block);
      // the truss, from the block up to the top
      const tg = trussGeometry(top - b1);
      disposables.push(tg);
      const truss = new THREE.Mesh(tg, metalMat);
      truss.position.set(side * span, b1, 0);
      truss.castShadow = true;
      g.add(truss);
    }
    // the top truss, lying across the road, and the banner under it
    const cross = trussGeometry(span * 2 + 0.38);
    disposables.push(cross);
    const ct = new THREE.Mesh(cross, metalMat);
    ct.rotation.z = -Math.PI / 2;
    ct.position.set(-span - 0.19, top + 0.19, 0);
    ct.castShadow = true;
    g.add(ct);
    const bannerGeo = new THREE.BoxGeometry(span * 2 - 0.4, 1.35, 0.08);
    disposables.push(bannerGeo);
    const banner = new THREE.Mesh(bannerGeo, [postMat, postMat, postMat, postMat, bannerMat, bannerMat]);
    banner.position.set(0, top - 0.75, 0);
    banner.castShadow = true;
    g.add(banner);
    // the line painted across the road under the arch
    const lt = lineTexture(finish);
    const lm = new THREE.MeshLambertMaterial({ map: lt, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const lg = new THREE.PlaneGeometry(ROAD_HALF * 2 - 0.3, finish ? 0.5 : 0.3).rotateX(-Math.PI / 2);
    disposables.push(lt, lm, lg);
    const line = new THREE.Mesh(lg, lm);
    line.position.set(0, ROAD_SURFACE + 0.02, 0);
    line.rotation.x = -Math.atan((p.grade || 0) / 100);
    line.receiveShadow = true;
    g.add(line);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = Math.atan2(p.tx, p.tz);
    group.add(g);
    // crowd barriers on both verges, before and after the arch: each one
    // stands on two points of the verge, so it climbs and turns with the road
    for (let d = -26; d <= 10; d += 2.25) {
      const sb = s + d;
      if (sb < 1.2 || sb > path.cycleLength - 1.2) continue;
      const a = path.sample(sb - 1.1, {}), b = path.sample(sb + 1.1, {});
      for (const side of [-1, 1]) {
        const off = (ROAD_HALF + 0.62) * side;
        barriers.push({
          a: new THREE.Vector3(a.x - a.tz * off, a.y - 0.02, a.z + a.tx * off),
          b: new THREE.Vector3(b.x - b.tz * off, b.y - 0.02, b.z + b.tx * off),
        });
      }
    }
  };

  arch(0.5, path.mode === 'outback' ? 'DÉPART · DEMI-TOUR' : 'DÉPART', '#e8501b', false);
  if (!path.infinite && path.mode !== 'outback' && !(path.mode === 'loop' && !path.teleports)) {
    arch(path.cycleLength - 0.5, 'ARRIVÉE', '#1f8f5a', true);
  } else if (path.mode === 'loop' && path.teleports) {
    arch(path.cycleLength - 0.5, 'FIN DE BOUCLE', '#1f8f5a', true);
  }
  if (path.mode === 'outback') arch(path.legLength - 1, 'DEMI-TOUR', '#2563eb', false);
  if (barriers.length) {
    const im = new THREE.InstancedMesh(barrierGeo, barrierMat, barriers.length);
    const m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    barriers.forEach(({ a, b }, i) => {
      X.subVectors(b, a).normalize();
      Z.crossVectors(X, up).normalize();
      Y.crossVectors(Z, X);
      m4.makeBasis(X, Y, Z).setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      im.setMatrixAt(i, m4);
    });
    im.castShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }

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
