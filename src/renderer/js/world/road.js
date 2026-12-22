// Road ribbon along the route + roadside props (start/finish arches, km signs).
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { NOISE_GLSL } from './sky.js';
import { roadPhotoHead, roadPhotoUniforms } from './photomats.js';
import { ROAD_HALF } from './terrain.js';
import { mulberry32 } from './noise.js';
import { urbanPoints } from './groundphoto.js';
import { CAPTURE } from './ground.js';
import { pavements } from './pavement.js';
import { LAYER_GROUND } from './blades.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const VERGE = 0.9;
const BROKEN = 0.3; // the asphalt ends within that much of its edge
const TEX_LEN = 48; // metres of road per texture repeat
export const ROAD_SURFACE = 0.06; // asphalt height above the route elevation
export const ROAD_VERGE = VERGE, ROAD_TEX_LEN = TEX_LEN;

// One texture, shared by the route and the roads drawn on the ground (the
// roads that branch off wear the same asphalt).
let shared = null;
export const sharedRoadTexture = () => shared || (shared = roadTexture());

// A real mountain road: grey asphalt with its grain and gravel, lighter
// wheel paths, repaired patches, cracks sealed with black tar, worn paint,
// and a ragged edge where the asphalt meets the gravel.
function roadTexture() {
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
  paint(px(VERGE + 0.12), 0, lw, H);
  paint(W - px(VERGE + 0.12) - lw, 0, lw, H);
  for (let k = 0; k < 4; k++) paint(W / 2 - lw / 2, py(k * 12), lw, py(3));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

// Long-range variation of the asphalt (no visible repeat every 48 m).
function roadMaterial(tex) {
  const m = new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const total = (2 * (ROAD_HALF + VERGE)).toFixed(4);
  m.onBeforeCompile = (sh) => {
    // vJunc: 1 where a road joins (no edge line, asphalt up to the edge), 2 on
    // the ring of a roundabout, -1 in a village (no edge line)
    // (aRep: how many times the texture has been repeated before this piece
    // of road; uv.y counts from there, to stay exact 100 km from the start)
    sh.vertexShader = 'attribute float aJunc;\nattribute float aRep;\nvarying float vJunc;\nvarying float vAlong;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvJunc = aJunc;\nvAlong = uv.y + aRep;');
    sh.fragmentShader = 'varying float vJunc;\nvarying float vAlong;\n' + NOISE_GLSL + roadPhotoHead() + sh.fragmentShader;
    Object.assign(sh.uniforms, roadPhotoUniforms(), { uCapture: CAPTURE });
    sh.fragmentShader = 'uniform float uCapture;\n' + sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      // (without its edge line, and on a roundabout's ring without its centre
      // dashes: the texture's own asphalt, mirrored from the clean part of
      // the lane)
      float eu = (${VERGE.toFixed(4)} + 0.42) / ${total};
      float jx = min(vMapUv.x, 1.0 - vMapUv.x);
      float ringz = smoothstep(1.2, 1.8, vJunc), town = smoothstep(0.3, 0.7, -vJunc), joins = smoothstep(0.15, 0.6, vJunc);
      float dw = ${(Math.max(6, Math.round((0.15 / (2 * (ROAD_HALF + VERGE))) * 512)) / 2 / 512 + 0.006).toFixed(4)};
      float jxr = jx < eu ? 2.0 * eu - jx : jx;
      float cdw = 0.5 - jxr;
      float jxr2 = cdw < dw ? 0.5 - (2.0 * dw - cdw) : jxr;
      jxr = mix(jxr, jxr2, step(0.5, ringz));
      float jverge = 1.0 - smoothstep(eu - 0.004, eu + 0.002, jx);
      float jz = max(max(joins, town) * jverge, ringz * max(jverge, 1.0 - step(dw, 0.5 - jx)));
      vec2 jgx = dFdx(vMapUv), jgy = dFdy(vMapUv);
      float xm = abs(vMapUv.x - 0.5) * ${total}; // metres from the middle
      float dust = 0.0;
      // the asphalt crumbles along its edge, sand and gravel lie on it; what
      // is beyond (gravel, soil, grass) is the ground's own. Each size of
      // detail only as long as the screen can show it.
      float over = xm - ${ROAD_HALF.toFixed(4)};
      if (over > -0.75 && ringz < 0.5) {
        vec2 ep = vec2(vMapUv.y * ${TEX_LEN.toFixed(1)}, vMapUv.x * ${total}), f2 = (abs(jgx) + abs(jgy)) * vec2(${total}, ${TEX_LEN.toFixed(1)});
        float foot = max(f2.x, f2.y);
        float e1 = (vnoise(ep * 0.9 + 7.0) - 0.5) * 0.26 * (1.0 - smoothstep(0.4, 1.2, foot)), e2 = (vnoise(ep * 5.1 + 3.0) - 0.5) * 0.19 * (1.0 - smoothstep(0.08, 0.25, foot)), e3 = (vnoise(ep * 21.0) - 0.5) * 0.1 * (1.0 - smoothstep(0.02, 0.07, foot));
        if (over - 0.04 + (e1 + e2 + e3) * (1.0 - joins) > 0.25 * joins) discard;
        dust = smoothstep(-0.55, 0.02, over + e1 * 2.4 + e2 * 2.0) * (0.35 + 0.65 * vnoise(ep * 2.3 + 1.7)) * (1.0 - joins);
        // (what the texture has beyond: the clean asphalt inside its line)
        if (over > -0.115) diffuseColor.rgb = textureGrad(map, vec2(0.5 + (vMapUv.x < 0.5 ? -1.0 : 1.0) * (${(ROAD_HALF - 0.45).toFixed(4)} - (over + 0.115)) / ${total}, vMapUv.y), jgx, jgy).rgb * diffuse;
      }
      if (jz > 0.0) {
        vec3 ja = textureGrad(map, vec2(vMapUv.x < 0.5 ? jxr : 1.0 - jxr, vMapUv.y), jgx, jgy).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, ja * diffuse, jz);
      }
      {
        vec2 q = vec2(vAlong * ${(TEX_LEN / 30).toFixed(3)}, vMapUv.x * 3.0);
        float n = vnoise(q) * 0.6 + vnoise(q * 3.7 + 11.0) * 0.4;
        diffuseColor.rgb *= 0.88 + 0.24 * n;
        // the photographed asphalt
        vec2 pm = vec2(vMapUv.x * ${total}, vMapUv.y * ${TEX_LEN.toFixed(1)});
        diffuseColor.rgb *= roadPhoto(roadLook(pm), xm, ${ROAD_HALF.toFixed(4)}, 0.0, 1.0);
        // sand, then gravel, from the side of the road
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.138, 0.098) * clamp(roadLook(pm + 3.1).y * 3.0, 0.4, 1.9), clamp(dust * 0.85, 0.0, 1.0));
        if (uCapture > 0.5) { gl_FragColor = vec4(diffuseColor.rgb, 0.0); return; }
      }`,
    );
  };
  m.customProgramCacheKey = () => 'road-var9';
  return withCloudShadow(m, 'road');
}

// A roadside delineator post as French mountain roads have them: white, a
// black band near the top with a reflector (orange on the right of the
// road, white on the left), about a metre out of the ground. y = 0 is
// 0.3 m above the ground.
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
      sides[k].push([route.x[i] + rx * off * sd, route.y[i] + 0.2, route.z[i] + rz * off * sd, rot]);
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
  const total = 2 * (ROAD_HALF + VERGE);
  // the ribbon is the asphalt alone, wider on the ring of a roundabout
  const wide = [ROAD_HALF + VERGE, -0.12], bare = [ROAD_HALF + BROKEN, ROAD_SURFACE - 0.01];
  const CH = 300;
  for (let s0 = 0, s1; s0 < route.n - 1; s0 = s1) {
    s1 = Math.min(route.n - 1, s0 + CH);
    const ox = route.x[s0], oz = route.z[s0];
    // the stations of the ribbon: the route's points, and on a roundabout's
    // ring more of them, on the true circle (no facets on the curve)
    const st = [];
    for (let i = s0; i <= s1; i++) {
      const jl = (junc && junc.left[i]) || -urban[i], jr = (junc && junc.right[i]) || -urban[i];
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
        const o = (k * 4 + c) * 3, jc = c < 2 ? p.jl : p.jr, [W, Y] = jc > 1.2 ? wide : bare;
        const off = (c < 2 ? -1 : 1) * (c === 0 || c === 3 ? W : ROAD_HALF);
        pos[o] = p.x + rx * off - ox;
        pos[o + 1] = p.y + (c === 0 || c === 3 ? Y : ROAD_SURFACE);
        pos[o + 2] = p.z + rz * off - oz;
        nor[o + 1] = 1;
        uv[(k * 4 + c) * 2] = 0.5 + off / total;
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
    const m = new THREE.Mesh(g, mat);
    m.position.set(ox, 0, oz);
    m.receiveShadow = true;
    m.layers.enable(LAYER_GROUND);
    group.add(m);
  }
  const posts = delineators(route, urban), walks = pavements(route, geo, junc);
  for (const p of posts) group.add(p);
  for (const p of walks) group.add(p);
  scene.add(group);
  return {
    group,
    dispose() {
      scene.remove(group);
      group.traverse((o) => o.isMesh && !o.isInstancedMesh && o.geometry.dispose());
      if (posts.disposeAll) posts.disposeAll();
      mat.dispose();
      tex.dispose();
      if (walks.length) walks[0].material.dispose();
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
  const signBackMat = new THREE.MeshLambertMaterial({ color: '#7d8280' });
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
