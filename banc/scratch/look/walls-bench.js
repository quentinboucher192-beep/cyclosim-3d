// A small test place for the walls and the roofs: one house for each surface.
import * as THREE from 'three';
import { setPhotoLevel } from 'proj/world/photomats.js';
import { makeBuildingMaterials, buildTileBuildings } from 'proj/world/buildings.js';
import { SUN_DIR, SUN_E, SUN_COLOR, installAir, installSkyLight, makeSkyLight } from 'proj/world/light.js';
import { Sky, HORIZON } from 'proj/world/sky.js';
import { updateWeather, withCloudShadow, FINE } from 'proj/world/weather.js';
import { installLightShare } from 'proj/world/pipeline.js';
window.THREE = THREE;
window.build = async ({ houses, quality = 'low', w = 960, h = 504, lat = 45.3, lon = 5.5, alt = 300 }) => {
  setPhotoLevel(quality);
  const r = (window.R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }));
  r.setSize(w, h);
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.8;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(r.domElement);
  installAir(); installSkyLight(); installLightShare();
  const scene = (window.S = new THREE.Scene()), cam = (window.C = new THREE.PerspectiveCamera(62, w / h, 0.1, 5000));
  scene.background = new THREE.Color(0.55, 0.68, 0.85);
  scene.fog = new THREE.Fog(HORIZON.clone(), 350, 6000);
  scene.add(makeSkyLight());
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_E);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  const c = sun.shadow.camera; c.left = c.bottom = -60; c.right = c.top = 60; c.near = 1; c.far = 600; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target); window.SUN = sun;
  const tile = (f, n) => { const t = new THREE.TextureLoader().load('assets/materials/' + f); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(n, n); t.anisotropy = 8; return t; };
  const gm = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600, 400, 400).rotateX(-Math.PI / 2), withCloudShadow(new THREE.MeshLambertMaterial({ map: tile('leafy_grass_col.jpg', 640), color: new THREE.Color(0.75, 0.8, 0.55) }), 'gr'));
  gm.position.x = 300; gm.receiveShadow = true; scene.add(gm);
  const yard = new THREE.Mesh(new THREE.PlaneGeometry(1600, 6, 400, 2).rotateX(-Math.PI / 2), withCloudShadow(new THREE.MeshLambertMaterial({ map: (() => { const t = tile('gravel_floor_02_col.jpg', 1); t.repeat.set(640, 2.4); return t; })(), color: new THREE.Color(0.9, 0.86, 0.8) }), 'gr'));
  yard.position.set(300, 0.01, 6.5); yard.receiveShadow = true; scene.add(yard);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(1600, 6, 400, 2).rotateX(-Math.PI / 2), withCloudShadow(new THREE.MeshLambertMaterial({ color: new THREE.Color(0.09, 0.09, 0.09) }), 'gr'));
  road.position.set(300, 0.02, 12); road.receiveShadow = true; scene.add(road);
  const field = { height: (x, z, i) => { i.d = Math.abs(z - 12); return alt; }, geo: { latLon: () => [lat, lon] } };
  const mats = (window.M = makeBuildingMaterials(true));
  updateWeather(0, 0, 0);
  const t0 = performance.now();
  for (const o of houses) {
    const { x, z = 0, L = 10, D = 8, wall = 5.4, roof = 2.6, use = 'R', look = null, lookRoof = null, turn = 0 } = o;
    const cs = Math.cos(turn), sn = Math.sin(turn), P = [[-L / 2, -D / 2], [L / 2, -D / 2], [L / 2, D / 2], [-L / 2, D / 2]].flatMap(([a, b]) => [x + a * cs - b * sn, z + a * sn + b * cs]);
    const px = o.rc ? new Uint8ClampedArray([...o.rc, 255]) : null;
    const it = buildTileBuildings([{ pts: P, wall, roof, use, nat: '', cx: x, cz: z, look, lookRoof }], { ...field, geo: { latLon: () => [o.lat ?? lat, o.lon ?? lon] }, height: (a, b, i) => { i.d = Math.abs(b - 12); return (o.alt ?? alt) + (o.slope ? (a - x) * o.slope : 0); } }, mats, { cx: x, cz: z, x0: x - 125, z0: z - 125, S: 250, pixels: px, P: px ? 1 : 0, shadows: true });
    let q; do q = it.next(); while (!q.done);
    q.value.group.position.set(x, -(o.alt ?? alt), z);
    scene.add(q.value.group);
    // where its door, its garage and its windows are, on the side of the road
    const g = q.value.group.children[0].geometry, N = g.attributes.normal, A = g.attributes.aWal, B = g.attributes.aWaB;
    for (let i = 0; i < N.count; i += 3) if (N.getZ(i) > 0.99) {
      const c2 = A.getZ(i), bw = B.getY(i), len = B.getZ(i), nb = Math.round(len / bw), door = c2 & 31, garage = (c2 >> 10) & 31, X = (c) => x + len / 2 - (c + 0.5) * bw;
      const free = [...Array(nb).keys()].filter((c) => c !== door && c !== garage);
      (window.PLACES ||= []).push({ x, D, bw, nb, door: X(door), garage: X(garage), window: free.length ? X(free[o.pick || 0]) : x });
      break;
    }
  }
  const ms = performance.now() - t0;
  await new Promise((s) => setTimeout(s, 300));
  const un = mats.walls[0];
  r.compile(scene, cam);
  await (window.wallsReady ? window.wallsReady() : new Promise((s) => setTimeout(s, 4500)));
  return { ms: Math.round(ms), programs: r.info.programs.length, tris: (r.render(scene, cam), r.info.render.triangles) };
};
// the pictures that the application puts together: each one looks elsewhere in the pixel
const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) r += (f /= b) * (i % b); return r; };
window.snap = ({ from, to, on, house = 0, out = 1.7, side = 0.5, y = 1.6, ty = 1.2, fov = 62, n = 8, fine = 0.6 }) => {
  if (on) {
    const q = PLACES[house], X = q[on], z = q.D / 2;
    from = [X + side, y, z + out];
    to = [X, ty, z];
  }
  C.fov = fov; C.updateProjectionMatrix();
  C.position.set(...from); C.lookAt(...to); C.updateMatrixWorld();
  SUN.target.position.set(...to); SUN.position.set(...to).addScaledVector(SUN_DIR, 200); SUN.target.updateMatrixWorld();
  const t = performance.now(), w = R.domElement.width, h = R.domElement.height, gl = R.getContext();
  const px = new Uint8Array(w * h * 4), sum = new Float32Array(w * h * 3);
  let err = 0;
  for (let i = 0; i < n; i++) {
    FINE.value.set(fine, Math.log2(fine), (i * 5.588238) % 64, 1);
    C.setViewOffset(w, h, halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5, w, h);
    R.render(S, C);
    err = err || gl.getError();
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (let p = 0, q = 0; p < px.length; p += 4, q += 3) { sum[q] += px[p]; sum[q + 1] += px[p + 1]; sum[q + 2] += px[p + 2]; }
  }
  C.clearViewOffset();
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, q = ((h - 1 - y) * w + x) * 3; for (let k = 0; k < 3; k++) im.data[o + k] = sum[q + k] / n; im.data[o + 3] = 255; }
  g.putImageData(im, 0, 0);
  return { img: c.toDataURL('image/png'), err, ms: Math.round(performance.now() - t) };
};
