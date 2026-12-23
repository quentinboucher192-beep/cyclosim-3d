// The picture bench (bench.js), plus cameras set from the edge of the water.
import * as THREE from 'three';
import './bench.js';
import { waterBox, insideOf } from 'proj/world/waterways.js';
import { bankAt, sandAt } from 'proj/world/shores.js';

// (the shapes stay in memory: the cameras are set on the ground as it is drawn)
THREE.BufferAttribute.prototype.onUpload = function () {
  return this;
};

// A route file without heights: those of the scene ({ at: { ele: [...] } }).
const look0 = window.look, fetch0 = window.fetch.bind(window);
window.look = (s) => {
  const e = s.ele;
  window.fetch = !e ? fetch0 : async (u, ...a) => {
    const r = await fetch0(u, ...a);
    if (!String(u).endsWith('.gpx')) return r;
    let i = 0;
    return new Response((await r.text()).replace(/<trkpt ([^>]*?)>\s*<\/trkpt>/g, (m, at) => `<trkpt ${at}><ele>${e[i++]}</ele></trkpt>`));
  };
  return look0(s);
};

// How far the water is (metres, + on it), how high it is, and which one.
const edge = (x, z) => {
  const S = window.W.water.shores, D = new Float32Array(1), Q = new Int16Array(1);
  if (!S.raster(x, z, 1, 1, 1, 20, D, Q).next().value || !Q[0]) return null;
  return { d: D[0], w: S.list[Q[0] - 1] };
};

// A place of the shore of this kind, the nearest to the rider (+ ds metres):
// sand, pebbles, earth, reeds, bank (any). { x, z, nx, nz (to the land), w }
window.spot = (type, ds = 0, skip = 0, kind = null) => {
  const W = window.W, S = W.water.shores, f = W.field, p = W.path.sample(W.s + ds, {}), R = 260, list = [], out = [0, 0, 0, 0];
  if (type === 'reeds') {
    const r = W.water.reeds, all = [];
    for (const l of r.cells.values()) for (let q = 0; q < l.length; q += 6) all.push([l[q], l[q + 2]]);
    for (const a of all) list.push({ x: a[0], z: a[1], s: Math.hypot(a[0] - p.x, a[1] - p.z) - 6 * all.filter((b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3).length });
    list.sort((a, b) => a.s - b.s);
    const c = list[0];
    if (!c) return null;
    // (the way to the land)
    let best = null;
    for (let a = 0; a < 6.28; a += 0.2) {
      const e = edge(c.x + Math.cos(a) * 3, c.z + Math.sin(a) * 3);
      if (e && (!best || e.d < best.d)) best = { d: e.d, nx: Math.cos(a), nz: Math.sin(a), w: e.w };
    }
    return best && { ...c, ...best };
  }
  for (const k of S.near(p.x - R, p.z - R, p.x + R, p.z + R, 0)) {
    if (!S.isShore(k)) continue;
    const [ax, az, bx, bz, n] = S.sides.slice(k * 5, k * 5 + 5), w = S.list[n], l = Math.hypot(bx - ax, bz - az);
    if (kind && (kind === 'l') !== (w.kind === 'l')) continue;
    const nx = ((bz - az) / l) * w.turn, nz = (-(bx - ax) / l) * w.turn;
    for (let s = 0.5; s < l; s += 1.5) {
      const x = ax + ((bx - ax) * s) / l, z = az + ((bz - az) * s) / l, d = Math.hypot(x - p.x, z - p.z);
      if (d > R) continue;
      const y = w.kind === 'l' ? w.level : W.water.shoreY ? W.water.shoreY(w, x, z) : null;
      if (y == null && w.kind === 'l') continue;
      const sand = sandAt(w, x, z), G1 = f.height(x + nx * 4, z + nz * 4), G2 = f.height(x + nx * 1.5, z + nz * 1.5);
      const Y = y ?? G2 - 0.6;
      bankAt(out, -1.6, G2, Y, x + nx * 1.6, z + nz * 1.6, w);
      const stones = out[1], raw = out[2];
      bankAt(out, -2.6, f.height(x + nx * 2.6, z + nz * 2.6), Y, x + nx * 2.6, z + nz * 2.6, w);
      const far = out[1];
      let bad = 0;
      if (type === 'sand') bad = (sand < 0.95) * 300 + (far < 0.6) * 300 + Math.max(0, G1 - Y - 1.2) * 60;
      else if (type === 'pebbles') bad = (sand > 0.02) * 300 + (far < 0.6) * 300 + Math.max(0, G1 - Y - 1.2) * 60;
      else if (type === 'earth') bad = (raw < 0.6) * 300 + (stones > 0.5) * 100 + sand * 300 + Math.max(0, 1 - G1 + Y) * 60;
      const q = f.roadQuery(x, z, 12);
      if (q && q.d < 5) bad += 80;
      list.push({ x, z, nx, nz, w, s: d + bad, sand, stones, raw, far, up: G1 - Y });
    }
  }
  list.sort((a, b) => a.s - b.s);
  const c = list[Math.min(skip * 12, list.length - 1)];
  if (!c) return null;
  // (the true edge, with its small bays)
  let t = 0, bd = 9;
  for (let q = -3; q <= 3; q += 0.1) {
    const e = edge(c.x + c.nx * q, c.z + c.nz * q);
    if (e && Math.abs(e.d) < bd) (bd = Math.abs(e.d)), (t = q);
  }
  return { ...c, x: c.x + c.nx * t, z: c.z + c.nz * t };
};

// The nearest side of a water to the rider.
window.shoreAt = (kind = null, ds = 0, skip = 0) => {
  const W = window.W, p = W.path.sample(W.s + ds, {}), list = [];
  for (const w of W.field.geo.water) {
    if (kind && (kind === 'l') !== (w.kind === 'l')) continue;
    const q = w.src || w.pts, n = q.length;
    let best = null;
    for (let k = 0; k < n; k += 2) {
      const j = (k + 2) % n, ax = q[k], az = q[k + 1], dx = q[j] - ax, dz = q[j + 1] - az, l = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / l)), x = ax + dx * t, z = az + dz * t, d = Math.hypot(x - p.x, z - p.z);
      if (!best || d < best.s) best = { s: d, x, z, tx: dx / Math.sqrt(l), tz: dz / Math.sqrt(l), w };
    }
    if (best) list.push(best);
  }
  list.sort((a, b) => a.s - b.s);
  const b = list[skip];
  if (!b) return null;
  let nx = -b.tz, nz = b.tx;
  if (insideOf(b.w.src || b.w.pts, b.x + nx * 0.7, b.z + nz * 0.7)) (nx = -nx), (nz = -nz);
  return { ...b, nx, nz };
};

// A place in a stream, the nearest to the rider (+ ds metres): 'run' (gentle),
// 'steps' (a torrent), 'fall' (its foot). nx, nz: across, to the right of who
// looks downstream; tx, tz: downstream.
window.streamSpot = (kind, ds = 0, skip = 0) => {
  const W = window.W, T = W.torrents, p = W.path.sample(W.s + ds, {}), list = [];
  if (!T) return null;
  for (const r of T.reaches) {
    if (!r.pools) r._pools && r._pools();
    for (let i = 3; i < r.n - 3; i++) {
      const d = Math.hypot(r.x[i] - p.x, r.z[i] - p.z);
      if (d > 300) continue;
      const q = r.poolAt(i), slope = (r._y(i - 3) - r._y(i + 3)) / 6;
      let bad;
      if (kind === 'fall') bad = q.fall && i - q.s0 < 1 ? -4 * q.h : 900;
      else if (kind === 'steps') bad = slope > 0.07 && slope < 0.5 && !q.fall ? 0 : 900;
      else bad = slope < 0.05 ? 0 : 900;
      const l = Math.hypot(r.x[i + 1] - r.x[i - 1], r.z[i + 1] - r.z[i - 1]) || 1, tx = (r.x[i + 1] - r.x[i - 1]) / l, tz = (r.z[i + 1] - r.z[i - 1]) / l;
      list.push({ x: r.x[i], z: r.z[i], s: d + bad, tx, tz, nx: -tz, nz: tx, r, i, slope, h: q.h || 0, wide: r.hw[i] });
    }
  }
  list.sort((a, b) => a.s - b.s);
  return list[Math.min(skip * 12, list.length - 1)] || null;
};

// What the last picture is made of: [what, objects, triangles], the most first.
window.tally = () => {
  const W = window.W, c = W.camera, by = {};
  c.updateMatrixWorld();
  const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth);
  W.scene.traverseVisible((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.layers.test(c.layers) || !o.geometry) return;
    if (o.frustumCulled && !f.intersectsObject(o)) return;
    const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count, k = o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1;
    let nm = o.name;
    for (let q = o.parent; !nm && q && q !== W.scene; q = q.parent) nm = q.name;
    const m = Array.isArray(o.material) ? o.material[0] : o.material, key = nm + ' ' + (m.name || (m.customProgramCacheKey && String(m.customProgramCacheKey()).slice(0, 26)) || '') + ' ' + m.type.replace('Material', ''), e = (by[key] ??= [0, 0]);
    e[0]++;
    e[1] += (Math.min(n, g.drawRange.count) / 3) * k;
  });
  return Object.entries(by).map(([k, v]) => [k, v[0], Math.round(v[1])]).sort((a, b) => b[2] - a[2]).slice(0, 30);
};

// The ground as it is drawn: what a ray meets first, from above.
const drawn = (q) => {
  const ray = new THREE.Raycaster(new THREE.Vector3(q.x, 3000, q.z), new THREE.Vector3(0, -1, 0)), L = [];
  ray.layers.enableAll();
  window.W.terrain.group.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position && o.geometry.attributes.position.array && o.material && !o.material.transparent) L.push(o);
  });
  let y = -1e9;
  for (const h of ray.intersectObjects(L, false)) y = Math.max(y, h.point.y);
  return y;
};

// v: { shore: [land, along, up, land, along, up] } metres from the nearest
// shore; with spot: 'sand'… from such a place; { eye, to }: in the world;
// anything else: as in look.cjs.
window.shot2 = async (v) => {
  const W = window.W;
  // (a question about the landscape: no picture)
  if (v.js) return { img: 'data:,', ms: 0, stats: {}, info: await new Function('W', 'THREE', 'return (async () => {' + v.js + '})()')(W, THREE) };
  if (!v.shore && !v.eye && !v.stream) return window.shot(v);
  const r0 = window.shot({ cam: 'chase', rider: false, dt: v.dt ?? 0.02, time: v.time, scale: v.scale, light: v.light, jpg: true });
  const f = W.camera, E = new THREE.Vector3(), T = new THREE.Vector3();
  let b = null;
  if (v.eye) {
    E.fromArray(v.eye);
    T.fromArray(v.to);
  } else if (v.stream) {
    b = window.streamSpot(v.kind || 'run', v.ds || 0, v.skip || 0);
    if (!b) return { img: r0.img, ms: 0, err: 'no such stream', stats: {} };
    const [a, l, u, a2, l2, u2] = v.stream, at = (n, t) => new THREE.Vector3(b.x + b.nx * n + b.tx * t, 0, b.z + b.nz * n + b.tz * t);
    E.copy(at(a, l));
    T.copy(at(a2, l2));
    const lev = (l) => b.r.level(b.i + l, 0);
    E.y = Math.max(drawn(E), lev(l)) + u;
    T.y = (v.flat ? E.y - u : v.fall ? lev(l2) : Math.max(drawn(T), lev(l2))) + u2;
  } else {
    b = v.spot ? window.spot(v.spot, v.ds || 0, v.skip || 0, v.kind) : window.shoreAt(v.kind || null, v.ds || 0, v.skip || 0);
    if (!b) return { img: r0.img, ms: 0, err: 'no such place', stats: {} };
    const [a, l, u, a2, l2, u2] = v.shore, at = (n, t) => new THREE.Vector3(b.x + b.nx * n - b.nz * t, 0, b.z + b.nz * n + b.nx * t);
    const ground = (q) => Math.max(W.torrents ? W.torrents.height(q.x, q.z) : W.field.height(q.x, q.z), b.w && b.w.level != null ? b.w.level : -1e9);
    const real = (q) => {
      const y = drawn(q);
      if (y > -1e8) return Math.max(y, b.w && b.w.kind === 'l' ? b.w.level : b.w && W.water.shoreY ? W.water.shoreY(b.w, q.x, q.z) ?? -1e9 : -1e9);
      return about(q);
    };
    const about = (q) => {
      const e = W.water.shores && edge(q.x, q.z), y = b.w && (b.w.kind === 'l' ? b.w.level : W.water.shoreY && W.water.shoreY(b.w, q.x, q.z)), o = [0, 0, 0, 0];
      if (!e || y == null || !bankAt) return ground(q);
      bankAt(o, e.d, W.field.height(q.x, q.z), y, q.x, q.z, e.w);
      return Math.max(o[0], y);
    };
    E.copy(at(a, l));
    T.copy(at(a2, l2));
    E.y = real(E) + u;
    T.y = (v.flat ? E.y - u : real(T)) + u2;
  }
  f.position.copy(E);
  f.lookAt(T);
  f.updateMatrixWorld();
  W.rider.visible = !!v.rider;
  if (v.fov) (f.fov = v.fov), f.updateProjectionMatrix();
  const gl = W.renderer.getContext(), t = performance.now(), px = new Uint8Array(4);
  if (W.two) W.two.near.set = false;
  W.render();
  const img = v.jpg ? W.canvas.toDataURL('image/jpeg', 0.93) : W.canvas.toDataURL('image/png');
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  if (v.fov) (f.fov = 62), f.updateProjectionMatrix();
  const n2 = (a) => a.toArray().map((q) => +q.toFixed(2));
  const info = { eye: n2(E), to: n2(T) };
  if (b) for (const k of ['s', 'sand', 'stones', 'raw', 'far', 'up', 'slope', 'h', 'wide']) if (b[k] != null) info[k] = +(+b[k]).toFixed(2);
  if (b && b.w) info.w = b.w.kind + (b.w.width ? b.w.width.toFixed(0) : '');
  return { img, ms: Math.round(performance.now() - t), err: gl.getError(), stats: W.stats, info };
};
