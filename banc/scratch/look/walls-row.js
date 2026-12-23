// The houses across the street, as the panes mirror them: a picture 64 m long
// and 16 m high of these houses, facing the eye, without any light (albedo).
import * as THREE from 'three';
import { setPhotoLevel } from 'proj/world/photomats.js';
import { makeBuildingMaterials, buildTileBuildings } from 'proj/world/buildings.js';
import { installAir, installSkyLight } from 'proj/world/light.js';
import { updateWeather, FINE } from 'proj/world/weather.js';
import { installLightShare } from 'proj/world/pipeline.js';
window.row = async ({ houses, w = 2048, h = 512, n = 16, light = [1, 1, 1] }) => {
  setPhotoLevel('high');
  const r = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  r.setSize(16, 16);
  installAir(); installSkyLight(); installLightShare();
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-32, 32, 16, 0, 1, 400);
  scene.fog = new THREE.Fog(0xffffff, 1e6, 2e6);
  scene.add(new THREE.AmbientLight(new THREE.Color(...light), Math.PI));
  const field = { height: (x, z, i) => { i.d = 8; return 300; } };
  const mats = makeBuildingMaterials(true);
  updateWeather(0, 0, 0);
  for (const o of houses) for (const sh of [-64, 0, 64]) {
    const { x, L, D = 8, wall, roof, use = 'R', look = null, lookRoof = null } = o;
    const X = x + sh;
    if (X - L / 2 > 36 || X + L / 2 < -36) continue;
    // (the same house, not another one: its numbers come from where it is)
    const P = [[-L / 2, -D / 2], [L / 2, -D / 2], [L / 2, D / 2], [-L / 2, D / 2]].flatMap(([a, b]) => [x + a, b]);
    const it = buildTileBuildings([{ pts: P, wall, roof, use, nat: '', cx: x, cz: 0, look, lookRoof }], { ...field, geo: { latLon: () => [o.lat ?? 45.3, o.lon ?? 5.5] } }, mats, { cx: x, cz: 0, x0: x - 125, z0: -125, S: 250, pixels: o.rc ? new Uint8ClampedArray([...o.rc, 255]) : null, P: o.rc ? 1 : 0, shadows: false });
    let q; do q = it.next(); while (!q.done);
    q.value.group.position.set(X, -300, 0);
    scene.add(q.value.group);
  }
  cam.position.set(0, 0, 110); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  await new Promise((s) => setTimeout(s, 9000));
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const sum = new Float32Array(w * h * 4), px = new Float32Array(w * h * 4);
  const halton = (i, b) => { let f = 1, v = 0; for (; i > 0; i = Math.floor(i / b)) v += (f /= b) * (i % b); return v; };
  r.setClearColor(0, 1); // (the alpha of what is drawn is its share of sun: none here)
  for (let i = 0; i < n; i++) {
    FINE.value.set(1, 0, (i * 5.588238) % 64, 1);
    cam.setViewOffset(w, h, halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5, w, h);
    r.setRenderTarget(rt);
    r.clear();
    r.render(scene, cam);
    r.readRenderTargetPixels(rt, 0, 0, w, h, px);
    for (let k = 0; k < px.length; k++) sum[k] += px[k] / n;
  }
  // rows from the top, sixteen bits
  const out = new Uint16Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let k = 0; k < w * 4; k++) out[y * w * 4 + k] = Math.max(0, Math.min(65535, Math.round((k % 4 === 3 ? 1 - sum[(h - 1 - y) * w * 4 + k] : sum[(h - 1 - y) * w * 4 + k]) * 65535)));
  let s = ''; const b = new Uint8Array(out.buffer);
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return { raw: btoa(s), err: r.getContext().getError() };
};
