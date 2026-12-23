// A small street of test, with the light and the last passes of the application.
import * as THREE from 'three';
import { installShadowCascades } from 'proj/world/shadows.js';
import { setPhotoLevel } from 'proj/world/photomats.js';
import { makeBuildingMaterials, buildTileBuildings, disposeBuildingMaterials } from 'proj/world/buildings.js';
import { Fronts } from 'proj/world/fronts.js';
import { Sky, HORIZON } from 'proj/world/sky.js';
import { updateWeather } from 'proj/world/weather.js';
import { SUN_DIR, SUN_E, SUN_COLOR, installAir, installSkyLight, makeSkyLight } from 'proj/world/light.js';
import { Pipeline, installLightShare } from 'proj/world/pipeline.js';
import { atOnce } from 'proj/world/slices.js';
import * as terrain from 'proj/world/terrain.js';
window.THREE = THREE;
// how many triangles each kind of piece takes (COUNTS)
let COUNTS = {}, inside = false;
for (const k of ['balcony', 'awning', 'sign', 'flowers', 'railing', 'console', 'slab', 'box', 'panel']) {
  const f = Fronts.prototype[k];
  if (!f) continue;
  Fronts.prototype[k] = function (...a) {
    const n = () => (this.solid.p.length + this.cut.p.length) / 3, v = n(), top = !inside;
    if (top) inside = k;
    const r = f.apply(this, a);
    if (top) inside = false;
    const name = top ? k : inside + '.' + k, q = this.solid.n.length / 4 === this.solid.p.length / 3 ? 2 : 3; // (indexed or not)
    COUNTS[name] = (COUNTS[name] || 0) + (n() - v) / (q === 2 ? 2 : 3);
    COUNTS['n.' + name] = (COUNTS['n.' + name] || 0) + 1;
    return r;
  };
}
let coming = 0;
{ const M = THREE.DefaultLoadingManager, a = M.itemStart, b = M.itemEnd; M.itemStart = (u) => { coming++; a(u); }; M.itemEnd = (u) => { coming--; b(u); }; }
const LAYER_TALL = terrain.LAYER_TALL;
const Q = {
  low: { shadows: false, samples: 0, shade: 0, antialias: false, shadowSize: 0 },
  medium: { shadows: true, samples: 4, shade: 0.5, antialias: true, shadowSize: 2048 },
  high: { shadows: true, samples: 4, shade: 1, antialias: true, shadowSize: 4096 },
};
let S = null;
const mb = (a, b, s) => { let h = (a * 374761393 + b * 668265263 + s) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

window.make = async ({ quality = 'medium', w = 1280, h = 672, alt = 100, slope = 0, scale = 1, seed = 0, use = 'C', temporal = true, kind = 'town' }) => {
  const t0 = performance.now(), q = Q[quality];
  setPhotoLevel(quality);
  if (S) {
    // (as the application does when a ride ends)
    disposeBuildingMaterials(S.mats);
    S.renderer.dispose();
    S.renderer.domElement.remove();
  }
  const renderer = new THREE.WebGLRenderer({ antialias: false, reversedDepthBuffer: true, logarithmicDepthBuffer: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
  installAir(); installSkyLight(); installLightShare();
  const pipe = new Pipeline(renderer, { samples: q.samples, shade: q.shade, thrifty: !q.shade, temporal });
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.innerHTML = '';
  document.body.appendChild(renderer.domElement);
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, true);
  pipe.setSize(w, h, scale);
  const scene = new THREE.Scene();
  scene.background = HORIZON.clone();
  scene.fog = new THREE.FogExp2(HORIZON.clone(), 6.8e-5);
  const camera = new THREE.PerspectiveCamera(62, w / h, 0.25, 30000);
  camera.layers.enable(1); camera.layers.enable(2); camera.layers.enable(3);
  const all = (o) => [1, 2, 3].forEach((l) => o.layers.enable(l));
  const sky = makeSkyLight(); all(sky); scene.add(sky);
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_E); all(sun);
  const suns = [sun];
  if (q.shadows) {
    installShadowCascades();
    const one = (l, size, R, far, bias, nb, radius) => {
      l.castShadow = true;
      l.shadow.mapSize.set(size, size);
      const c = l.shadow.camera;
      c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.near = 1; c.far = far;
      l.shadow.bias = bias; l.shadow.normalBias = nb; l.shadow.radius = radius;
      c.layers.mask = camera.layers.mask;
    };
    one(sun, q.shadowSize, q.shadowSize >= 4096 ? 40 : 28, 400, -0.0005, 0.04, 2);
    const far = new THREE.DirectionalLight(SUN_COLOR, SUN_E); all(far);
    one(far, q.shadowSize >= 4096 ? 4096 : 2048, q.shadowSize >= 4096 ? 300 : 220, 1200, -0.0008, 0.25, 1.5);
    suns.push(far);
  }
  for (const l of suns) scene.add(l, l.target);
  const theSky = new Sky(scene, renderer.capabilities.reversedDepthBuffer);
  // ---- the ground: a road, its pavements, a square of paving
  const hAt = (x, z) => alt + slope * z;
  const strip = (x0, x1, y, col) => {
    const g = new THREE.PlaneGeometry(x1 - x0, 400, 1, 200);
    g.rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, 0, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, hAt(0, p.getZ(i)) + y);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(...col) }));
    m.receiveShadow = q.shadows; m.layers.set(3); scene.add(m);
  };
  strip(-3, 3, 0.02, [0.075, 0.075, 0.078]);
  strip(-200, -3, 0.12, [0.2, 0.19, 0.175]);
  strip(3, 200, 0.12, [0.2, 0.19, 0.175]);
  // ---- the houses
  const list = [], flats = kind === 'flats', alps = kind === 'alps';
  const rect = (x0, x1, z0, z1, wall, u, roof = -1) => list.push({ pts: [x0, z0, x1, z0, x1, z1, x0, z1], cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, wall, use: u, nat: '', roof });
  const X = 5.6;
  let z = -78, k = 0;
  while (z < 84) {
    const len = kind === 'village' ? 8 + 6 * mb(k, 1, seed) : 9.7 + 3.2 * Math.round(2 * mb(k, 1, seed));
    const town = kind !== 'village';
    if (flats || alps) {
      const L = 16 + 3.2 * Math.round(2 * mb(k, 1, seed)), hh = 12 + 3 * Math.floor(2 * mb(k, 2, seed));
      rect(X, X + 12, z, z + L, hh, 'R'); rect(-X - 12, -X, z, z + L, hh, 'R');
      z += L + 5; k++;
      continue;
    }
    rect(X, X + 11, z, z + len, town ? 9.6 + 3 * Math.floor(2 * mb(k, 2, seed)) : 5.8 + 1.6 * mb(k, 2, seed), town ? use : 'R');
    rect(-X - 11, -X, z + (town ? 0 : 2), z + len, town ? 9.6 + 3 * Math.floor(2 * mb(k, 3, seed)) : 5.6 + 1.6 * mb(k, 3, seed), town ? (k % 3 === 2 ? 'R' : use) : 'R');
    z += len + (town ? (k % 4 === 3 ? 4 : 0) : 2.5);
    k++;
  }
  const field = { height: (x, zz, info) => { if (info) info.d = Math.abs(x); return hAt(x, zz) + (Math.abs(x) > 3 ? 0.12 : 0.0); } };
  COUNTS = {};
  const mats = makeBuildingMaterials(q.antialias);
  let r = buildTileBuildings(list, field, mats, { cx: 0, cz: 0, x0: -125, z0: -125, S: 250, pixels: null, P: 0, shadows: q.shadows });
  if (typeof r.next === 'function') { let s; do s = r.next(); while (!s.done); r = s.value; }
  r.group.traverse((o) => o.layers.set(LAYER_TALL));
  scene.add(r.group);
  let tris = 0, bytes = 0, meshes = 0;
  r.group.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; for (const a of Object.values(o.geometry.attributes)) bytes += a.array ? a.array.byteLength : 0; } });
  S = { list, renderer, pipe, scene, camera, suns, sky: theSky, group: r.group, mats, hAt, w, h, scale };
  window.S = S;
  for (let n = 0; n < 200 && (n < 5 || coming > 0); n++) await new Promise((ok) => setTimeout(ok, 100));
  await new Promise((ok) => setTimeout(ok, 600));
  return { ms: Math.round(performance.now() - t0), tris, meshes, KB: Math.round(bytes / 1024), houses: list.length, COUNTS };
};

window.shoot = ({ cam, at, fov = 62, frames = 1, only = false }) => {
  const { renderer, pipe, scene, camera, suns, hAt, w, h } = S, t0 = performance.now();
  camera.fov = fov;
  camera.position.set(cam[0], cam[1] + hAt(cam[0], cam[2]), cam[2]);
  camera.updateProjectionMatrix();
  camera.lookAt(at[0], at[1] + hAt(at[0], at[2]), at[2]);
  camera.updateMatrixWorld();
  const p = camera.position;
  for (const l of suns) {
    l.position.set(at[0] + SUN_DIR.x * 200, hAt(0, at[2]) + SUN_DIR.y * 200, at[2] + SUN_DIR.z * 200);
    if (l !== suns[0]) l.position.set(at[0] + SUN_DIR.x * 600, hAt(0, at[2]) + SUN_DIR.y * 600, at[2] + SUN_DIR.z * 600);
    l.target.position.set(at[0], hAt(0, at[2]), at[2]);
    l.updateMatrixWorld(); l.target.updateMatrixWorld();
  }
  const dim = updateWeather(12, p.x, p.z);
  for (const l of suns) l.intensity = SUN_E * dim;
  if (S.sky.update) try { S.sky.update(12, camera); } catch (e) {}
  renderer.info.reset();
  if (frames > 1 && pipe.temporal) {
    pipe.alone = false; pipe._samples(); pipe.setSize(w, h, S.scale);
    const E = 12, fit = [w / (w + 2 * E), h / (h + 2 * E)];
    const f0 = camera.fov;
    camera.fov = (2 * Math.atan(Math.tan((f0 * Math.PI) / 360) * ((h + 2 * E) / h)) * 180) / Math.PI;
    camera.aspect = (w + 2 * E) / (h + 2 * E);
    camera.updateProjectionMatrix();
    for (let i = 0; i < frames; i++) { pipe.open(); pipe.part(scene, camera, true); pipe.close(camera, SUN_DIR, i ? 0.033 : null, fit); }
    camera.fov = f0; camera.aspect = w / h; camera.updateProjectionMatrix();
    pipe.view(camera, null);
  } else {
    pipe.alone = true; pipe._samples(); pipe.setSize(w, h, S.scale);
    pipe.render(scene, camera, SUN_DIR, null);
  }
  const img = renderer.domElement.toDataURL('image/png');
  return { img, ms: Math.round(performance.now() - t0), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, progs: renderer.info.programs.length, err: renderer.getContext().getError() };
};
// the shops of the street: which room, which layout, where
window.shops = () => {
  const out = S.list.map((b, i) => ({ house: i, x0: +b.pts[0].toFixed(2), x1: +b.pts[2].toFixed(2), z0: +b.pts[1].toFixed(2), z1: +b.pts[5].toFixed(2), wall: b.wall, use: b.use }));
  S.group.traverse((o) => {
    if (!o.isMesh || !o.material.customProgramCacheKey || !String(o.material.customProgramCacheKey()).startsWith('shop-front')) return;
    const p = o.geometry.attributes.position, b = o.geometry.attributes.aBld, n = o.geometry.attributes.normal, u = o.geometry.attributes.uv, seen = new Set();
    for (let i = 0; i < p.count; i += 3) {
      const is = b.getX(i), k = [b.getX(i), b.getY(i).toFixed(3), b.getZ(i).toFixed(2), Math.round(p.getX(i)), n.getX(i).toFixed(0)].join();
      if (seen.has(k) || (is & 7) === 0) continue;
      seen.add(k);
      let x = 0, z = 0;
      for (let j = 0; j < 3; j++) { x += p.getX(i + j); z += p.getZ(i + j); }
      // (the middle of the quad: from the two ends met)
      const xs = [], zs = [];
      for (let j = 0; j < 3; j++) { xs.push(p.getX(i + j)); zs.push(p.getZ(i + j)); }
      if (Math.abs(n.getX(i)) < 0.5) continue;
      out.push({ x: +xs[0].toFixed(2), z: +((Math.min(...zs) + Math.max(...zs)) / 2).toFixed(2), n: Math.sign(n.getX(i)), w: +b.getW(i).toFixed(2), lay: is & 7, canvas: !!(is & 8), lamps: !!(is & 64), room: Math.floor(b.getY(i)) % 8, foot: +b.getZ(i).toFixed(2) });
    }
  });
  return out;
};
window.ready1 = true;
