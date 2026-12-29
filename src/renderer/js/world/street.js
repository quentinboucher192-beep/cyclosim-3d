// What stands between the houses and the road: the clipped hedges, the low
// walls, the fences and the gates of the gardens, the lamps, the benches and
// the pots of a street. No map says where they are: each house near the road
// gets a front line, at the same distance of the asphalt all along, its own
// kind of fence, a gate in front of it and a hedge towards its neighbour. The
// same house has the same ones each time, whatever tile is built first.
// All of it is one or two meshes for each tile, one picture and one program.
import * as THREE from 'three';
import { pack } from './packed.js';
import { inRuns, inSight } from './rows.js';
import { withCloudShadow } from './weather.js';
import { photoLevel } from './photomats.js';
import { TileNoise } from './noise.js';
import { walkLevels, drawnGround } from './pavement.js';
import { urbanPoints } from './groundphoto.js';
import { ROAD_HALF } from './terrain.js';
import { widerAt } from './lanes.js';
import { nearSignal } from './signals.js';
import { footAt, uneven, PLANTS, HARD } from './footing.js';
import { streetAt } from './shops.js';
import { seasoned } from './season.js';

// ------------------------------------------------------------- the picture ---
// Bands, one above the other; each repeats along x (4 m). [first row, rows]
const PX = 1024, PY = 2048, BAND = 4, DENS = PX / BAND;
const BANDS = {
  laurel: [0, 352], privet: [352, 352], stone: [704, 288], render: [992, 288], flaurel: [1280, 56], fprivet: [1336, 56],
  weeds: [1392, 88], mesh: [1480, 256], wood: [1736, 160], paint: [1896, 40], slab: [1936, 112],
};
// v of a height above the foot of a band (m), a little inside it
const at = (b, m) => {
  const [y, n] = BANDS[b];
  return (y + Math.max(1.5, Math.min(n - 1.5, n - 1.5 - m * DENS))) / PY;
};
const tall = (b) => (BANDS[b][1] - 3) / DENS;

let maps = null;
function pictures() {
  const half = photoLevel().ground < 1024;
  if (maps && maps.half === half) return maps;
  const make = (name, w, h, srgb, blank) => { // (name: a file)
    const t = new THREE.DataTexture(new Uint8Array(blank), 1, 1);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = photoLevel().aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    fetch(`assets/materials/street/${name}`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status)))).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(half ? { resizeWidth: w >> 1, resizeHeight: h >> 1, resizeQuality: 'high' } : {}) })).then((im) => {
      const n = new THREE.Texture(im);
      t.dispose(); // (another size: the texture is created again)
      t.isDataTexture = false;
      t.source = n.source;
      t.premultiplyAlpha = false;
      t.flipY = false;
      t.onUpdate = () => {
        t.onUpdate = null;
        t.image = { data: null, width: im.width, height: im.height, depth: 1 };
        if (im.close) im.close();
      };
      t.needsUpdate = true;
      pack(t, srgb ? 'both' : 'normal');
    }).catch((e) => console.warn('street pictures', name, e && e.message));
    return t;
  };
  maps = { half, col: make('street_c.webp', PX, PY, true, [120, 120, 110, 255]), nrm: make('street_n.jpg', PX >> 1, PY >> 1, false, [128, 128, 255, 255]) };
  return maps;
}

// ------------------------------------------------------------ the material ---
let MATERIAL = null;
export function streetMaterial() {
  if (MATERIAL) return MATERIAL;
  const m = new THREE.MeshLambertMaterial(), P = pictures();
  const U = { uStC: { value: P.col }, uStN: { value: P.nrm } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute vec4 aTan;\nattribute vec4 aTint;\nvarying vec4 vTan;\nvarying vec4 vTint;\nvarying vec2 vBand;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTan = vec4(normalMatrix * aTan.xyz, aTan.w);\nvTint = aTint;\nvBand = uv;');
    sh.fragmentShader = 'varying vec4 vTan;\nvarying vec4 vTint;\nvarying vec2 vBand;\nuniform sampler2D uStC;\nuniform sampler2D uStN;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
  vec4 st = texture2D(uStC, vBand);
  // (boards: the veins of the wood stand out of it, grey with the years, dark where the
  // water has run; their upper edge is in the light, the lower one in its own shade)
  if (vBand.y > ${(BANDS.wood[0] / PY).toFixed(5)} && vBand.y < ${((BANDS.wood[0] + BANDS.wood[1]) / PY).toFixed(5)}) {
    float l = dot(st.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.254, b = (vBand.y * ${PY}.0 - ${BANDS.wood[0]}.0) / 40.0, y = fract(b), x = vBand.x * ${BAND}.0, n = floor(b) + 7.0 * floor(vBand.x * 2.0);
    float vein = y * 34.0 + 1.6 * sin(x * 2.1 + n * 1.7) + 0.7 * sin(x * 6.7 + y * 5.0 + n), far1 = clamp(1.6 - fwidth(vein), 0.0, 1.0);
    st.rgb *= clamp(l * sqrt(l), 0.42, 1.25) * (1.0 + 0.2 * far1 * sin(vein) * (0.6 + 0.4 * sin(vein * 0.37 + n)));
    st.rgb *= mix(vec3(0.84, 0.83, 0.82), vec3(1.07, 1.06, 1.03), smoothstep(-0.7, 0.8, sin(x * 1.3 + n * 2.3) + 0.6 * sin(x * 4.9 + n * 0.7)));
    st.rgb *= mix(1.16, 1.0, smoothstep(0.03, 0.2, y)) * mix(1.0, 0.66, smoothstep(0.72, 0.98, y));
  }
  // (small leaves keep their weight when they get smaller than a pixel)
  { vec2 q = vBand * vec2(${PX}.0, ${PY}.0), a = dFdx(q), b = dFdy(q);
    st.a *= 1.0 + 0.22 * max(0.0, 0.5 * log2(max(max(dot(a, a), dot(b, b)), 1e-8))); }
  // (a low wall in render: the coat has its grain, the rain runs down it from under the slabs,
  // its foot stays damp and mossy)
  if (vBand.y > ${(BANDS.render[0] / PY).toFixed(5)} && vBand.y < ${((BANDS.render[0] + BANDS.render[1]) / PY).toFixed(5)}) {
    float h = ${((BANDS.render[0] + BANDS.render[1] - 1.5) / DENS).toFixed(4)} - vBand.y * ${(PY / DENS).toFixed(1)}, x = vBand.x * ${BAND}.0, l = dot(st.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.527;
    float n1 = sin(x * 1.7 + 1.9 * sin(x * 0.61)), n2 = sin(x * 9.0 + 2.6 * sin(x * 2.3)) * sin(x * 4.1 + 1.0);
    st.rgb *= clamp(l * sqrt(l), 0.45, 1.25) * (1.0 - 0.3 * smoothstep(0.1, 0.8, n2) * smoothstep(0.15, 1.0, h));
    st.rgb *= mix(vec3(0.42, 0.45, 0.33), vec3(1.0), smoothstep(-0.02, 0.3 + 0.12 * n1, h + 0.12 * (l - 1.0)));
    st.rgb *= mix(vec3(0.88, 0.9, 0.92), vec3(1.06, 1.03, 0.97), 0.5 + 0.5 * n1);
  }
  if (st.a < 0.5) discard;
  diffuseColor.rgb = st.rgb * vTint.rgb * (2.0 * vTint.a);
  // (a hedge is no carpet of leaves: it grows in cushions, half a metre wide, each with its
  // top in the light and a hollow under it. Their shape: the stones of the wall, out of focus)
  vec2 lump = vec2(0.0), lumpX = dFdx(vBand), lumpY = dFdy(vBand);
  float leaf1 = 1.0; // (how much of its single leaves is seen: from some metres on, only the cushions)
  if (vBand.y < ${((BANDS.stone[0] - 1) / PY).toFixed(5)}) {
    leaf1 = 1.0 - smoothstep(14.0, 22.0, length(vViewPosition));
    float h = mod(vBand.y * ${PY}.0, ${BANDS.laurel[1]}.0);
    lump = textureGrad(uStN, vec2(vBand.x * 0.7 + 0.13 * floor(vBand.y * ${(PY / BANDS.laurel[1]).toFixed(4)}), (${BANDS.stone[0] + 20}.0 + 0.7 * h) / ${PY}.0), lumpX * 3.5, lumpY * 3.5).rg * 2.0 - 1.004;
    diffuseColor.rgb *= clamp(1.0 + 1.5 * lump.y - 0.5 * dot(lump, lump), 0.42, 1.4);
    // (and it is made of plants that press on one another, about a metre wide, some greener, some
    // darker; the hollows between the cushions are deeper in some places than in others; the
    // young shoots are pale, on the top of the cushions)
    float x1 = vBand.x * ${BAND}.0, y1 = h / ${DENS}.0, m1 = sin(2.3 * x1 + 1.9 * sin(1.1 * x1) + 1.6 * y1), m3 = sin(0.83 * x1 + 1.4 * sin(0.37 * x1));
    diffuseColor.rgb *= (1.0 + 0.07 * m1 + 0.12 * m3) * (1.0 - (0.34 + 0.2 * m1) * smoothstep(0.02, -0.3, lump.y)) * mix(vec3(1.0), vec3(1.42, 1.3, 0.95), smoothstep(0.05, 0.32, lump.y) * (0.65 + 0.35 * m3));
  }`)
      .replace('#include <normal_fragment_maps>', `
  { vec2 k = 1.3 * lump;
    if (leaf1 > 0.0) k += leaf1 * (textureGrad(uStN, vBand, lumpX, lumpY).rg * 2.0 - 1.0);
    vec3 T = vTan.xyz - normal * dot(normal, vTan.xyz);
    T /= max(length(T), 1e-4);
    normal = normalize(normal * sqrt(max(0.04, 1.0 - dot(k, k))) + T * k.x + cross(normal, T) * (k.y * sign(vTan.w))); }`);
  };
  m.customProgramCacheKey = () => 'street1';
  MATERIAL = seasoned(withCloudShadow(m, 'street'), 'street');
  return MATERIAL;
}
export function disposeStreet() {
  if (MATERIAL) MATERIAL.dispose();
  if (maps) for (const t of [maps.col, maps.nrm]) t.dispose();
  MATERIAL = maps = null;
}

// ---------------------------------------------------------------- shapes ---
class Shape {
  constructor() {
    this.n = 0;
    this.f = new Float32Array(5 * 2048); // place, u and v
    this.b = new Int8Array(8 * 2048); // normal, tangent
    this.c = new Uint8Array(4 * 2048);
    this.i = [];
    this.j = []; // (what is too small to be seen from afar)
    this.k = []; // (from afar: fewer points, the big shapes only)
    this.small = this.plain = false;
    this.lo = [1e9, 1e9, 1e9];
    this.hi = [-1e9, -1e9, -1e9];
  }

  // p: place, n: normal, t: where u goes, w: 1 or -1, whether v goes up along
  // n x t; c: colour (0..2), o: how much light gets there
  put(x, y, z, nx, ny, nz, tx, ty, tz, w, u, v, c, o = 1) {
    if ((this.n + 1) * 5 > this.f.length) {
      for (const k of ['f', 'b', 'c']) {
        const a = new this[k].constructor(this[k].length * 2);
        a.set(this[k]);
        this[k] = a;
      }
    }
    const { f, b } = this, k = this.n++, l = 127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1), q = 127 / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1);
    f[k * 5] = x;
    f[k * 5 + 1] = y;
    f[k * 5 + 2] = z;
    const { lo, hi } = this;
    if (x < lo[0]) lo[0] = x;
    if (y < lo[1]) lo[1] = y;
    if (z < lo[2]) lo[2] = z;
    if (x > hi[0]) hi[0] = x;
    if (y > hi[1]) hi[1] = y;
    if (z > hi[2]) hi[2] = z;
    f[k * 5 + 3] = u;
    f[k * 5 + 4] = v;
    b[k * 8] = nx * l;
    b[k * 8 + 1] = ny * l;
    b[k * 8 + 2] = nz * l;
    b[k * 8 + 4] = tx * q;
    b[k * 8 + 5] = ty * q;
    b[k * 8 + 6] = tz * q;
    b[k * 8 + 7] = w > 0 ? 127 : -127;
    for (let e = 0; e < 3; e++) this.c[k * 4 + e] = Math.max(0, Math.min(255, c[e] * 127.5));
    this.c[k * 4 + 3] = Math.max(0, Math.min(255, o * 255));
    return k;
  }

  // the same point, elsewhere in the picture
  twin(i, v) {
    const { f, b, c } = this, q = (n) => b[i * 8 + n] / 127, k = this.put(f[i * 5], f[i * 5 + 1], f[i * 5 + 2], q(0), q(1), q(2), q(4), q(5), q(6), q(7), f[i * 5 + 3], v, [0, 0, 0]);
    for (let n = 0; n < 4; n++) this.c[k * 4 + n] = this.c[i * 4 + n];
    return k;
  }

  quad(a, b, c, d) {
    (this.small ? this.j : this.i).push(a, b, c, a, c, d);
    if (this.plain) this.k.push(a, b, c, a, c, d);
  }

  // A flat piece: its corner, its two sides (u along the first one, v up along
  // the second), its place in the picture (metres along, from the foot).
  face(p, a, b, band, u, m0, m1, c, o0 = 1, o1 = o0, scale = 1, back = false) {
    let nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0];
    const la = Math.hypot(...a), v0 = at(band, m0), v1 = at(band, m1), du = (la * scale) / BAND;
    const g = (s, t) => this.put(p[0] + a[0] * s + b[0] * t, p[1] + a[1] * s + b[1] * t, p[2] + a[2] * s + b[2] * t, nx, ny, nz, a[0], a[1], a[2], 1, u / BAND + du * s, t ? v1 : v0, c, t ? o1 : o0);
    this.quad(g(0, 0), g(1, 0), g(1, 1), g(0, 1));
    if (!back) return;
    nx = -nx;
    ny = -ny;
    nz = -nz;
    const h = (s, t) => this.put(p[0] + a[0] * s + b[0] * t, p[1] + a[1] * s + b[1] * t, p[2] + a[2] * s + b[2] * t, nx, ny, nz, -a[0], -a[1], -a[2], 1, u / BAND - du * s, t ? v1 : v0, c, t ? o1 : o0);
    this.quad(h(1, 0), h(0, 0), h(0, 1), h(1, 1));
  }

  // A box: the middle of its foot, the way it runs (dx, dz), long, deep, high.
  // The picture runs along its length on all sides; up: along its height.
  box(x, y, z, dx, dz, L, W, H, band, c, { u = 0, m0 = 0, m1 = null, foot = 1, top = true, topBand = band, upright = false, under = false } = {}) {
    const ex = -dz, ez = dx, M = tall(band), q = Math.min(1, M / H), e1 = m1 == null ? m0 + H * q : m1, l = L / 2, w = W / 2;
    const P = (a, b, h) => [x + dx * a + ex * b, y + h, z + dz * a + ez * b];
    const side = (p, a, A) => {
      if (upright) this.face([p[0] + a[0] * A, p[1] + a[1] * A, p[2] + a[2] * A], [0, H, 0], [-a[0] * A, 0, -a[2] * A], band, u, m0, Math.min(M, m0 + A), c, 1);
      else this.face(p, [a[0] * A, 0, a[2] * A], [0, H, 0], band, u, m0, e1, c, foot, 1, q);
    };
    side(P(-l, w, 0), [dx, 0, dz], L);
    side(P(l, -w, 0), [-dx, 0, -dz], L);
    side(P(l, w, 0), [-ex, 0, -ez], W);
    side(P(-l, -w, 0), [ex, 0, ez], W);
    if (top) this.face(P(-l, w, H), [dx * L, 0, dz * L], [-ex * W, 0, -ez * W], topBand, u, 0, Math.min(tall(topBand), W), c, 1);
    if (under) this.face(P(-l, -w, 0), [dx * L, 0, dz * L], [ex * W, 0, ez * W], topBand, u, 0, Math.min(tall(topBand), W), c, 0.45);
  }

  // (a job) along: see inRuns in rows.js
  *geometry(along) {
    const lists = [this.k, this.i, this.j], total = lists.reduce((a, l) => a + l.length, 0), n = this.n;
    if (!total) return null;
    const all = n > 65535 ? new Uint32Array(total) : new Uint16Array(total);
    let at0 = 0;
    for (const l of lists) for (let a = 0; a < l.length; a += 40000) {
      const e = Math.min(l.length, a + 40000);
      for (let q = a; q < e; q++) all[at0++] = l[q];
      yield;
    }
    const f = new THREE.InterleavedBuffer(this.f.slice(0, n * 5), 5);
    yield;
    const g = new THREE.BufferGeometry(), b = new THREE.InterleavedBuffer(this.b.slice(0, n * 8), 8), [lo, hi] = [this.lo, this.hi].map((v) => new THREE.Vector3(...v));
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(f, 3, 0));
    g.setAttribute('uv', new THREE.InterleavedBufferAttribute(f, 2, 3));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(b, 3, 0, true));
    g.setAttribute('aTan', new THREE.InterleavedBufferAttribute(b, 4, 4, true));
    g.setAttribute('aTint', new THREE.BufferAttribute(this.c.slice(0, n * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(all, 1));
    g.userData = { near: this.k.length, big: this.i.length, small: this.j.length };
    g.boundingSphere = new THREE.Sphere(lo.clone().add(hi).multiplyScalar(0.5), lo.distanceTo(hi) / 2);
    g.userData.runs = yield* inRuns(g, lists.map((l) => l.length), along);
    // (once on the graphics card, no need of a second copy)
    for (const x of [f, b]) x.onUpload(function () {
      this.array = null;
    });
    return g;
  }
}

// What is drawn of a tile, its middle d metres away.
export function streetSeen(meshes, d) {
  for (const m of meshes) {
    const { near, big, small } = m.geometry.userData, close = d < 265;
    m.visible = d < 620 && (close ? big + small : near) > 0;
    m.geometry.userData.seen = !close ? [0, near] : d < 225 ? [near + big, near + 2 * big + small] : [near, near + big];
  }
}

// What a shadow map draws of a tile (its middle, its size): nothing where the
// map does not reach it, the plain shapes away from the rider, and nothing of
// what is cut out of the picture (solid: false).
export function streetShadow(m, cx, cz, S, solid) {
  const g = m.geometry, I = g.userData, out = (a) => Math.max(0, Math.abs(a) - S / 2);
  I.seen = [I.near + I.big, I.near + 2 * I.big + I.small];
  // (while the programs are asked for: all of it, see warmup.js)
  m.onBeforeRender = (renderer, scene, camera) => (m.frustumCulled ? inSight(m, I.runs, camera, ...I.seen) : g.setDrawRange(0, Infinity));
  m.onBeforeShadow = (renderer, o, camera, sun) => {
    const d = Math.hypot(out(camera.position.x - cx), out(camera.position.z - cz)), near = sun.right < 60;
    if (!solid) g.setDrawRange(0, -1);
    else if (near ? d > sun.right * 1.42 + 24 : d > 30) g.setDrawRange(0, near ? -1 : I.near);
    else if (m.frustumCulled) inSight(m, I.runs, sun, ...(near ? I.seen : [I.near, I.near + I.big])); // (the small things: thinner than a point of the wide map)
    else g.setDrawRange(0, Infinity);
  };
}

// ----------------------------------------------------------------- places ---
const STEP = 2.5, EDGE = 40; // metres between two readings; how far around the tile
const REACH = 26; // from the front line to its house
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, k) => a + (b - a) * k;
// the numbers of a house: always the same ones
const chance = (b, k) => {
  const v = Math.sin(Math.round(b.cx * 4) * 12.9898 + Math.round(b.cz * 4) * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};
const hash = (x, z, k = 0) => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 41.37) * 43758.5453;
  return v - Math.floor(v);
};

// The point of the route nearest to a place: { d, i, side (1: right) }
// (as if the road had its usual width there: see lanes.js)
function nearRoute(field, x, z, R, out) {
  if (field.route.extra) {
    const r = field.route;
    nearest(field, x, z, R + r.extraMost, out);
    if (out.i >= 0) out.d = Math.max(0, out.d - r.extra[out.i]);
    if (out.d >= R) {
      out.i = -1;
      out.d = R;
    }
    return out;
  }
  return nearest(field, x, z, R, out);
}
function nearest(field, x, z, R, out) {
  const r = field.route, C = field.cell, m = Math.ceil(R / C), cx = Math.floor(x / C), cz = Math.floor(z / C), list = field.around(cx, cz, m), X = r.x, Z = r.z;
  let best = R * R;
  out.i = -1;
  for (let k = 0; k < list.length; k++) {
    const i = list[k], ax = X[i], az = Z[i], vx = X[i + 1] - ax, vz = Z[i + 1] - az, wx = x - ax, wz = z - az;
    let t = (wx * vx + wz * vz) / (vx * vx + vz * vz || 1e-9);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = wx - vx * t, pz = wz - vz * t, d = px * px + pz * pz;
    if (d < best) {
      best = d;
      out.i = i;
      out.side = vx * wz - vz * wx > 0 ? 1 : -1;
    }
  }
  out.d = Math.sqrt(best);
  return out;
}

// metres from a place to the walls of a house (0 inside)
function toHouse(b, x, z) {
  const p = b.pts, n = p.length;
  let best = 1e9, inside = false;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const ax = p[j], az = p[j + 1], ex = p[i] - ax, ez = p[i + 1] - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9), 0, 1);
    const dx = ax + ex * t - x, dz = az + ez * t - z;
    best = Math.min(best, dx * dx + dz * dz);
    if (az > z !== p[i + 1] > z && x < ((p[i] - ax) * (z - az)) / (p[i + 1] - az) + ax) inside = !inside;
  }
  return inside ? 0 : Math.sqrt(best);
}

// (a house with a corner on the road, the traces being a few metres off, is not
// built: see buildings.js. Its ground is that of a garden)
const standing = new WeakMap();
export function isBuilt(b, field) {
  if (!standing.has(field)) standing.set(field, new WeakMap());
  const known = standing.get(field);
  if (!known.has(b)) {
    const R = {}, off = (x, z) => nearRoute(field, x, z, 4, R).i < 0;
    let ok = off(b.cx, b.cz);
    for (let q = 0; ok && q < b.pts.length; q += 2) ok = off(b.pts[q], b.pts[q + 1]);
    known.set(b, ok);
  }
  return known.get(b);
}

// What a building is for a garden: 2 a house with one, 1 a block of flats,
// 3 a workshop, 0 a shed of somebody's garden, -1 no garden at all (a shop, a
// barn, a church)
function owner(b) {
  if (b.use === 'E' || b.nat === 'e' || b.use === 'A' || b.use === 'C' || b.nat === 's' || b.nat === 'o') return -1;
  if (b.use === 'I' || b.nat === 'i') return 3;
  if (b.use === 'X' && b.wall < 5) return 0;
  return b.wall >= 11 ? 1 : 2;
}

// The front lines around a tile: rows of points { x, z, dx, dz (along), nx, nz
// (away from the road), s, own, house, gap (to the walls), e } (a job)
function* frontLines(field, t, S) {
  const geo = field.geo, roads = field.roads, x0 = t.x0 - EDGE, z0 = t.z0 - EDGE, N = Math.round((S + 2 * EDGE) / STEP) + 1, W = walkLevels(field.route);
  // ---- the houses around, by squares of 25 m
  const near = new Map(), all = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of geo.buildingsIn(t.i + a, t.j + b) || []) {
    if (h.pts.length < 6 || h.cx < x0 - 40 || h.cz < z0 - 40 || h.cx > x0 + S + 2 * EDGE + 40 || h.cz > z0 + S + 2 * EDGE + 40) continue;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let q = 0; q < h.pts.length; q += 2) {
      a0 = Math.min(a0, h.pts[q]);
      a1 = Math.max(a1, h.pts[q]);
      b0 = Math.min(b0, h.pts[q + 1]);
      b1 = Math.max(b1, h.pts[q + 1]);
    }
    if ((a1 - a0) * (b1 - b0) < 8 || !isBuilt(h, field)) continue;
    const o = { b: h, own: owner(h), big: (a1 - a0) * (b1 - b0) };
    all.push(o);
    for (let i = Math.floor((a0 - REACH - 2) / 25); i <= Math.floor((a1 + REACH + 2) / 25); i++) for (let j = Math.floor((b0 - REACH - 2) / 25); j <= Math.floor((b1 + REACH + 2) / 25); j++) {
      const k = i * 100003 + j;
      if (!near.has(k)) near.set(k, []);
      near.get(k).push(o);
    }
  }
  if (!all.length) return [];
  yield;
  const housesAt = (x, z) => near.get(Math.floor(x / 25) * 100003 + Math.floor(z / 25)) || [];
  // ---- how far from its line each point is (below 0: on the road's side)
  const R = {}, F = new Float32Array(N * N).fill(NaN);
  const line = (x, z) => {
    nearRoute(field, x, z, 60, R);
    const own = R.i < 0 ? 57 : R.d - ROAD_HALF, e = roads ? roads.edgeAt(x, z, own) : own;
    let off = mix(3.05, 1.75, smooth(3.5, 11, own));
    if (W && R.i >= 0 && R.d < 14) {
      const up = (R.side > 0 ? W.right : W.left)[R.i];
      if (up > 0.02) off = mix(off, (R.side > 0 ? W.wideRight : W.wideLeft)[R.i] + 0.1, smooth(0, 0.6, up));
    }
    return e - off;
  };
  let count = 0;
  const B = 4;
  for (let j = 0; j + 1 < N; j += B) for (let i = 0; i + 1 < N; i += B) {
    const x = x0 + (i + B / 2) * STEP, z = z0 + (j + B / 2) * STEP;
    if (!housesAt(x, z).length) continue;
    if (++count % 12 === 0) yield;
    if (Math.abs(line(x, z)) > 9.5) continue;
    for (let b = j; b <= Math.min(N - 1, j + B); b++) for (let a = i; a <= Math.min(N - 1, i + B); a++) if (Number.isNaN(F[b * N + a])) F[b * N + a] = line(x0 + a * STEP, z0 + b * STEP) || 1e-4;
  }
  yield;
  // ---- the line itself, square by square: from a side of one to another,
  // the houses on the right hand (north when it goes east)
  const next = new Map(), P = new Map();
  const cross = (i, j, v) => {
    const k = (j * N + i) * 2 + v;
    if (!P.has(k)) {
      const f0 = F[j * N + i], f1 = v ? F[(j + 1) * N + i] : F[j * N + i + 1], q = f0 / (f0 - f1);
      P.set(k, { x: x0 + (i + (v ? 0 : q)) * STEP, z: z0 + (j + (v ? q : 0)) * STEP });
    }
    return k;
  };
  for (let j = 0; j + 1 < N; j++) for (let i = 0; i + 1 < N; i++) {
    if (!i && j % 24 === 23) yield;
    const a = F[j * N + i], b = F[j * N + i + 1], c = F[(j + 1) * N + i + 1], d = F[(j + 1) * N + i];
    if (!(a * b * c * d === a * b * c * d)) continue; // (not read)
    const s = (a > 0) + (b > 0) * 2 + (c > 0) * 4 + (d > 0) * 8;
    if (s === 0 || s === 15) continue;
    const cuts = [];
    if (a > 0 !== b > 0) cuts.push(cross(i, j, 0));
    if (b > 0 !== c > 0) cuts.push(cross(i + 1, j, 1));
    if (d > 0 !== c > 0) cuts.push(cross(i, j + 1, 0));
    if (a > 0 !== d > 0) cuts.push(cross(i, j, 1));
    // (the middle of the corners that are on the houses' side)
    let mx = 0, mz = 0, m = 0;
    [[a, 0, 0], [b, 1, 0], [c, 1, 1], [d, 0, 1]].forEach(([f, u, v]) => {
      if (f <= 0) return;
      mx += x0 + (i + u) * STEP;
      mz += z0 + (j + v) * STEP;
      m++;
    });
    for (let q = 0; q + 1 < cuts.length; q += 2) {
      let k0 = cuts[q], k1 = cuts[q + 1];
      const p0 = P.get(k0), p1 = P.get(k1), dx = p1.x - p0.x, dz = p1.z - p0.z;
      if ((mx / m - p0.x) * dz - (mz / m - p0.z) * dx < 0) [k0, k1] = [k1, k0];
      next.set(k0, k1);
    }
  }
  const from = new Set(next.values()), lines = [], done = new Set();
  const follow = (k) => {
    const L = [];
    while (k !== undefined && !done.has(k)) {
      done.add(k);
      L.push(P.get(k));
      k = next.get(k);
    }
    if (k !== undefined && L.length > 3 && P.get(k) === L[0]) L.closed = true;
    if (L.length > 2) lines.push(L);
  };
  for (const k of next.keys()) if (!from.has(k)) follow(k);
  for (const k of next.keys()) if (!done.has(k)) follow(k);
  yield;
  // ---- smoother, evenly cut, and what is behind each point
  const out = [];
  for (const raw of lines) {
    let L = raw;
    for (let q = 0; q < 2; q++) L = L.map((p, k) => (k && k < L.length - 1 ? { x: (L[k - 1].x + 2 * p.x + L[k + 1].x) / 4, z: (L[k - 1].z + 2 * p.z + L[k + 1].z) / 4 } : p));
    const M = [L[0]];
    for (let k = 1; k < L.length; k++) {
      const p = M[M.length - 1], q = L[k], l = Math.hypot(q.x - p.x, q.z - p.z);
      if (l < 0.55 && k < L.length - 1) continue;
      const n = Math.ceil(l / 1.3);
      for (let a = 1; a <= n; a++) M.push({ x: mix(p.x, q.x, a / n), z: mix(p.z, q.z, a / n) });
    }
    let s = 0;
    for (let k = 0; k < M.length; k++) {
      const p = M[k], a = M[Math.max(0, k - 1)], b = M[Math.min(M.length - 1, k + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      if (k) s += Math.hypot(p.x - a.x, p.z - a.z);
      Object.assign(p, { s, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l });
      p.nx = p.dz;
      p.nz = -p.dx;
      p.gap = 99;
      nearRoute(field, p.x, p.z, 14, R);
      p.walk = !!W && R.i >= 0 && (R.side > 0 ? W.right : W.left)[R.i] > 0.3;
      let best = REACH;
      for (const o of housesAt(p.x, p.z)) {
        const d = toHouse(o.b, p.x + p.nx * 0.4, p.z + p.nz * 0.4);
        if (d < p.gap) p.gap = d;
        if (!o.own || d >= best) continue;
        // (it is behind the line, not across the road)
        if ((o.b.cx - p.x) * p.nx + (o.b.cz - p.z) * p.nz < 0) continue;
        best = d;
        p.house = o.own > 0 ? o : null;
        p.by = o;
      }
      if (k % 6 === 5) yield;
    }
    out.push(M);
  }
  out.houses = housesAt;
  return out;
}

// ----------------------------------------------------------- what to build ---
const GREENS = [[1, 1, 1], [0.86, 0.95, 0.9], [1.2, 1.12, 0.92], [0.74, 0.86, 0.78], [1.42, 1.28, 0.66]];
const COATS = [[1.12, 1.1, 1.04], [1.08, 0.98, 0.8], [0.98, 0.83, 0.61], [0.9, 0.68, 0.44], [0.78, 0.77, 0.74], [1.0, 0.82, 0.68]];
const ROCKS = [[1.05, 1.02, 0.97], [0.88, 0.92, 0.97], [1.28, 1.12, 0.88]];
const WOODS = [[0.95, 0.92, 0.88], [0.86, 0.68, 0.5], [0.52, 0.4, 0.3], [1.15, 1.1, 1.02]];
const PAINTS = [[1.35, 1.34, 1.3], [0.12, 0.13, 0.14], [0.16, 0.24, 0.17], [0.55, 0.57, 0.58], [0.2, 0.3, 0.4], [0.62, 0.52, 0.4]];
const one = (list, k) => list[Math.floor(k * list.length) % list.length];
const times = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// The kind of fence of a house: how high, in which colours.
function fenceOf(b, own, room, high) {
  const r = chance(b, 1), r2 = chance(b, 2), r3 = chance(b, 3), r4 = chance(b, 4), r5 = chance(b, 5);
  const leaf = r3 < 0.45 ? 'laurel' : 'privet', red = leaf === 'laurel' && r5 > 0.8;
  const green = times(leaf === 'laurel' ? GREENS[r4 < 0.6 ? 0 : 1] : one(GREENS, r4), 0.92 + 0.2 * r5);
  const f = { kind: 'none', leaf, green, red, coat: one(COATS, r3), rock: one(ROCKS, r4), wood: one(WOODS, r3), paint: one(PAINTS, r5), gate: r2 < 0.42 ? 'boards' : 'bars', open: r4 > 0.72 };
  if (own === 1) {
    // (blocks of flats: something low, or nothing)
    if (r < 0.4) Object.assign(f, { kind: 'hedge', h: 0.8 + 0.3 * r2, w: 0.7 });
    else if (r < 0.65) Object.assign(f, { kind: 'stone', h: 0.55 + 0.2 * r2 });
    f.gate = 'none';
    return f;
  }
  if (own === 3) return r < 0.7 ? Object.assign(f, { kind: 'mesh', h: 1.5, paint: PAINTS[r2 < 0.6 ? 2 : 3], gate: 'bars' }) : f;
  if (room < 3.4) return Object.assign(f, r < 0.45 ? { kind: 'render', h: 0.7 + 0.25 * r2 } : r < 0.8 ? { kind: 'stone', h: 0.65 + 0.25 * r2 } : { kind: 'hedge', h: 0.95 + 0.2 * r2, w: 0.55 });
  const list = high ? [['rails', 0.3], ['hedge', 0.5], ['stone', 0.68], ['wallhedge', 0.8], ['render', 0.88], ['none', 1]]
    : [['hedge', 0.34], ['wallhedge', 0.52], ['render', 0.67], ['stone', 0.82], ['wallboards', 0.92], ['rails', 0.95], ['mesh', 1]];
  f.kind = list.find((l) => r < l[1])[0];
  if (f.kind === 'hedge') Object.assign(f, { h: 1.3 + 0.45 * r2, w: 0.72 + 0.2 * r5 });
  if (f.kind === 'wallhedge') Object.assign(f, { h: 1.35 + 0.35 * r2, low: 0.42 + 0.2 * r5, w: 0.62, base: r3 < 0.5 ? 'stone' : 'render' });
  if (f.kind === 'render') f.h = 0.92 + 0.35 * r2;
  if (f.kind === 'stone') f.h = 0.8 + 0.3 * r2;
  if (f.kind === 'wallboards') Object.assign(f, { h: 1.2 + 0.2 * r2, low: 0.45 + 0.12 * r5 });
  if (f.kind === 'rails') f.h = 1.0 + 0.1 * r2;
  if (f.kind === 'mesh') Object.assign(f, { h: 1.25 + 0.2 * r2, paint: PAINTS[r3 < 0.6 ? 2 : 1] });
  return f;
}

// The point of a line s metres along it.
function between(L, a, b, s) {
  while (a + 1 < b && L[a + 1].s < s) a++;
  const p = L[a], q = L[a + 1], e = clamp((s - p.s) / (q.s - p.s || 1), 0, 1);
  return { x: mix(p.x, q.x, e), z: mix(p.z, q.z, e), nx: p.nx, nz: p.nz };
}
// The way from the gate of a garden (nx, nz: into the garden) to the nearest
// wall of the house (bx, bz), by mx, mz.
function drive(F) {
  const P = F.house.b.pts, p = between(F.line, F.a, F.b, F.gate), { x, z } = p;
  let best = 1e9, bx = 0, bz = 0;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const vx = P[i] - P[j], vz = P[i + 1] - P[j + 1], u = clamp(((x - P[j]) * vx + (z - P[j + 1]) * vz) / (vx * vx + vz * vz || 1e-9), 0.12, 0.88), ax = P[j] + vx * u, az = P[j + 1] + vz * u, d = Math.hypot(ax - x, az - z);
    if (d < best) [best, bx, bz] = [d, ax, az];
  }
  const m = Math.min(best * 0.6, 7);
  return { x, z, nx: p.nx, nz: p.nz, mx: x + p.nx * m, mz: z + p.nz * m, bx, bz };
}

// Where (x, z) is on a line, between two of its points: metres along (null:
// it does not pass there).
function along(line, a, b, x, z) {
  let best = 1.2, s = null;
  for (let k = a; k < b; k++) {
    const p = line[k], q = line[k + 1], vx = q.x - p.x, vz = q.z - p.z, u = clamp(((x - p.x) * vx + (z - p.z) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1), d = Math.hypot(p.x + vx * u - x, p.z + vz * u - z);
    if (d < best) [best, s] = [d, mix(p.s, q.s, u)];
  }
  return s;
}

// The gardens along the roads of a tile: { fronts, sides }, each with its
// points and its kind. Asked twice (the ground is painted first). (a job)
export function* streetPlan(field, t, S) {
  if (!field.geo || !field.geo.nBuildings) return null;
  const roads = field.roads, L = yield* frontLines(field, t, S);
  if (!L.length) return null;
  const fronts = [], sides = [], bare = [], houses = L.houses;
  // (Two tiles that read the same garden find the same line, to the point: each of
  // them decides by itself, and the same thing, whichever comes first. So nothing
  // here may depend on the tile: in the mountains or not, that is said of the square
  // of the house.)
  const decided = new Map(), up = new Map();
  const high = (b) => {
    const i = Math.floor(b.cx / S), j = Math.floor(b.cz / S), k = i + ',' + j;
    if (!up.has(k)) up.set(k, field.height((i + 0.5) * S, (j + 0.5) * S) > 750);
    return up.get(k);
  };
  const track = (x, z) => {
    for (const g of (roads && roads.grid.get(Math.floor(x / roads.cell) + ',' + Math.floor(z / roads.cell))) || []) {
      if (g.asphalt || g.group === -1) continue;
      const vx = g.bx - g.ax, vz = g.bz - g.az, q = clamp(((x - g.ax) * vx + (z - g.az) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1);
      if (Math.hypot(g.ax + vx * q - x, g.az + vz * q - z) < Math.max(g.ha, g.hb) + 0.5) return true;
    }
    return false;
  };
  const water = field.geo.waterAt ? (x, z) => field.geo.waterAt(x, z) > 0 : () => false, R = {};
  // metres to the asphalt, the ridden road's or another's
  const edge = (x, z) => {
    nearRoute(field, x, z, 14, R);
    const own = R.i < 0 ? 99 : R.d - ROAD_HALF;
    return roads ? roads.edgeAt(x, z, own) : own;
  };
  // (nobody comes near those: plain shapes)
  const plain = (p) => nearRoute(field, p.x, p.z, 50, R).i < 0;
  for (const line of L) {
    const ok = line.map((p) => (p.house && p.gap > 1.5 && !track(p.x, p.z) && !water(p.x, p.z) ? p.house : null));
    const nobody = (k) => k >= 0 && k < line.length && !ok[k] && line[k].gap > 1.5, took = new Uint8Array(line.length);
    yield;
    // (a few metres of somebody else in the middle of a garden: no)
    for (let a = 0; a < ok.length; ) {
      let b = a;
      while (b + 1 < ok.length && ok[b + 1] === ok[a]) b++;
      if (a && b + 1 < ok.length && ok[a] && ok[a - 1] === ok[b + 1] && ok[a - 1] && line[b].s - line[a].s < 5) for (let k = a; k <= b; k++) ok[k] = ok[a - 1];
      a = b + 1;
    }
    for (let a = 0; a < ok.length; ) {
      let b = a;
      while (b + 1 < ok.length && ok[b + 1] === ok[a]) b++;
      const o = ok[a], A = line[a], Z = line[b], len = Z.s - A.s, next = ok[b + 1];
      if (o && len > 2.4) {
        // the point in front of the house: everything is measured from there
        let ref = a, best = 1e9, room = 0, least = 99;
        for (let k = a; k <= b; k++) {
          const d = Math.hypot(line[k].x - o.b.cx, line[k].z - o.b.cz);
          room = Math.max(room, Math.min(9, line[k].gap));
          least = Math.min(least, line[k].gap);
          if (d < best) {
            best = d;
            ref = k;
          }
        }
        const p = line[ref];
        // (no other road between them)
        let free = true;
        for (let q = 0.14; q < 0.8 && free; q += 0.09) free = edge(mix(p.x, o.b.cx, q), mix(p.z, o.b.cz, q)) > 0.4;
        if (free) {
          // (a garden cut in two by a path: one fence, one gate)
          if (!decided.has(o.b)) decided.set(o.b, []);
          const known = decided.get(o.b);
          let D = known.find((d) => Math.hypot(d.x - p.x, d.z - p.z) < 5), gate = null;
          if (!D) {
            // (a few metres of fence between two open grounds: nobody builds that)
            const lonely = len < 9 && nobody(a - 1) && nobody(b + 1);
            const bare = lonely || (o.own === 1 && nearRoute(field, o.b.cx, o.b.cz, 45, R).i >= 0), fence = bare ? { kind: 'none', gate: 'none' } : fenceOf(o.b, o.own, room, high(o.b)), car = len > 8.5 && room > 4.4, wide = fence.gate === 'none' ? 2.4 : car ? 3.3 : 1.1;
            const side = wide / 2 + clamp((len - wide) / 2 - 0.1, 0.9, 2.6);
            if (len > wide + 2 && !bare) gate = clamp(p.s + (chance(o.b, 7) - 0.5) * Math.min(9, len * 0.5), A.s + side, Z.s - side);
            // (its yard: hard, or a lawn)
            known.push((D = { x: p.x, z: p.z, fence, car, wide, small: o.own === 1 ? chance(o.b, 31) < 0.42 : o.own !== 2 || (least < 2.6 && chance(o.b, 31) < 0.6), at: gate == null ? null : between(line, a, b, gate) }));
          } else if (D.at) {
            gate = along(line, a, b, D.at.x, D.at.z);
            if (gate < A.s + D.wide / 2 + 0.3 || gate > Z.s - D.wide / 2 - 0.3) gate = null;
          }
          yield;
          took.fill(1, a, b + 1);
          fronts.push({ line, a, b, s0: A.s, s1: Z.s, ref: p.s, house: o, fence: D.fence, small: D.small, gate, wide: D.wide, car: D.car, joins: [false, false], plain: plain(A) && plain(p) && plain(Z) });
        }
      }
      // towards the neighbour: half way between the two houses
      if (o && next && o !== next && o.own === 2 && next.own === 2 && len > 5) {
        const pts = [];
        let { x, z, nx, nz } = Z;
        for (let q = 0; q < 24; q++) {
          const da = toHouse(o.b, x, z), db = toHouse(next.b, x, z);
          let clear = 99;
          for (const h of houses(x, z)) clear = Math.min(clear, toHouse(h.b, x, z));
          if (clear < 1.35 || track(x, z) || water(x, z) || edge(x, z) < (q > 3 ? 1.7 : 0.9)) break;
          pts.push({ x, z });
          const k = clamp((da - db) * 0.3, -0.45, 0.45), l = Math.hypot(nx, nz);
          x += (nx / l) * 1.2 + Z.dx * -k;
          z += (nz / l) * 1.2 + Z.dz * -k;
        }
        yield;
        const who = chance(o.b, 9) > chance(next.b, 9) ? o : next;
        if (pts.length > 4) sides.push({ pts, fence: fenceOf(who.b, 2, 9, high(who.b)), pick: chance(who.b, 11), plain: plain(pts[0]) });
      }
      a = b + 1;
    }
    yield;
    // what belongs to no garden: the ground of a shop or of flats, a farmyard,
    // the foot of a wall that stands by the road, grass
    const kind = (k) => {
      const { by, gap, x, z } = line[k];
      if (took[k]) return null;
      if (gap <= 1.5) return 'wall';
      if (track(x, z) || water(x, z)) return null;
      return !by || gap > 19 ? 'grass' : by.own === 1 || by.own === 3 ? 'court' : by.own > 0 ? 'grass' : by.b.use === 'A' ? 'farm' : 'court';
    };
    for (let a = 0; a < line.length; ) {
      const what = kind(a);
      let b = a;
      while (b + 1 < line.length && kind(b + 1) === what) b++;
      if (what && b > a) bare.push({ line, a, b, kind: what, by: line[(a + b) >> 1].by, city: !!roads && what !== 'grass' && roads.townAt(line[(a + b) >> 1].x, line[(a + b) >> 1].z) > 0.6 });
      a = b + 1;
    }
  }
  // (one garden after the other: do their fences touch?)
  for (let k = 0; k + 1 < fronts.length; k++) {
    const F = fronts[k], G = fronts[k + 1];
    if (F.line !== G.line || F.b + 1 !== G.a || F.fence.kind !== G.fence.kind || F.fence.kind === 'none') continue;
    F.joins[1] = G.joins[0] = true;
    F.s1 = G.s0 = (F.s1 + G.s0) / 2;
  }
  return { fronts, sides, bare };
}

// Is the ground of a court hard (else: gravel)? In the middle of a town, always.
const hardCourt = (B) => !!B.by && (B.city || chance(B.by.b, 32) >= 0.5);
// Has it places for the cars?
const parking = (B) => B.kind === 'court' && hardCourt(B) && !(B.by.b.use === 'E' || B.by.b.nat === 'e') && (!B.city || chance(B.by.b, 62) < 0.55);

// ---------------------------------------------------------------- building ---
let waves = null;
// -1..1, slowly along a hedge
const wavy = (x, z) => (waves || (waves = new TileNoise(311, 16, 2))).fbm(x / 20, z / 20);

// Builds what the plan says, in the frame of the tile: { solid, cut, marks,
// posts } (posts: [x, z, how thick])
// (two shapes: all that is full, and what is cut out by its picture; the
// outlines on the ground, and how high they are). (a job)
export function* streetBuild(plan, field, t, S) {
  const A = new Shape(), C = new Shape(), marks = [], posts = [], trees = [], info = {}, info2 = {};
  const mine = (x, z) => x >= t.x0 && x < t.x0 + S && z >= t.z0 && z < t.z0 + S;
  const ground = (x, z) => field.height(x, z, info) + (t.lift && mine(x, z) ? t.lift(x, z) : 0);
  const X = (x) => x - t.cx, Z = (z) => z - t.cz;
  // The points of a line from s0 to s1: { x, z, dx, dz, nx, nz, s, y, end }
  // (end: metres to the nearer of its two ends that are free)
  const piece = (line, s0, s1, ref, free = [true, true]) => {
    const out = [];
    const add = (p, q, k, s) => {
      const x = mix(p.x, q.x, k), z = mix(p.z, q.z, k), dx = mix(p.dx, q.dx, k), dz = mix(p.dz, q.dz, k), l = Math.hypot(dx, dz) || 1;
      out.push({ x, z, dx: dx / l, dz: dz / l, nx: dz / l, nz: -dx / l, s: s - ref, end: Math.min(free[0] ? s - s0 : 99, free[1] ? s1 - s : 99), at: s });
    };
    const cuts = [s0, s1];
    if (free[0]) cuts.push(s0 + 0.07, s0 + 0.28);
    if (free[1]) cuts.push(s1 - 0.07, s1 - 0.28);
    for (const p of line) if (p.s > s0 + 0.35 && p.s < s1 - 0.35) cuts.push(p.s);
    cuts.sort((a, b) => a - b);
    let k = 0;
    for (const s of cuts) {
      if (out.length && s - out[out.length - 1].at < 0.02) continue;
      while (k + 2 < line.length && line[k + 1].s < s) k++;
      const p = line[k], q = line[k + 1] || p;
      add(p, q, clamp((s - p.s) / (q.s - p.s || 1), 0, 1), s);
    }
    for (let q = 0; q + 1 < out.length; q++) out[q].in = mine((out[q].x + out[q + 1].x) / 2, (out[q].z + out[q + 1].z) / 2);
    // (none of it here: nobody asks how high it is)
    if (out.length < 4 || out.some((p) => p.in)) for (const p of out) p.y = ground(p.x, p.z);
    return out;
  };
  // (fewer points where it runs straight)
  const thin = (P, most, tol = 0.03) => {
    const out = P.slice(0, 1);
    for (let a = 0, b = 1; b < P.length; b++) {
      const p = P[a], n = P[b + 1];
      let keep = !n || !P[b].in !== !P[b - 1].in || n.at - p.at > most || (P[b].end < 0.3 && !plain);
      for (let k = a + 1; k <= b && !keep; k++) {
        const e = (P[k].at - p.at) / (n.at - p.at);
        keep = Math.abs(mix(p.x, n.x, e) - P[k].x) + Math.abs(mix(p.z, n.z, e) - P[k].z) + Math.abs(mix(p.y, n.y, e) - P[k].y) > tol;
      }
      if (!keep) continue;
      out.push(P[b]);
      a = b;
    }
    return out;
  };
  let plain = false; // (seen from afar only)
  // its outline on the ground
  const mark = (P, o0, o1, h) => {
    const some = P.filter((p, k) => k === 0 || k === P.length - 1 || k % 2 === 0);
    if (some.length < 2 || !P.some((p) => p.in)) return;
    const pts = [];
    for (const p of some) pts.push(p.x + p.nx * o0, p.z + p.nz * o0);
    for (let k = some.length - 1; k >= 0; k--) pts.push(some[k].x + some[k].nx * o1, some[k].z + some[k].nz * o1);
    marks.push([Float32Array.from(pts), h]);
    for (const p of P) {
      const u = Math.floor(p.x + (p.nx * (o0 + o1)) / 2 - t.x0), v = Math.floor(p.z + (p.nz * (o0 + o1)) / 2 - t.z0);
      if (u >= 0 && v >= 0 && u < S && v < S && t.bmask) t.bmask[v * S + u] = 1;
    }
  };
  // A profile carried along the points. faces: rows of [away from the road,
  // up, m in the band, normal away, normal up, light]
  const sweep = (G, P, faces, band, tint, move = null, u0 = 0) => {
    for (const F of faces) {
      const n = F.length, idx = P.map(() => -1);
      const row = (k) => {
        if (idx[k] >= 0) return idx[k];
        const p = P[k];
        idx[k] = G.n;
        for (let q = 0; q < n; q++) {
          let [o, h, m, no, nu, lit] = F[q], lean = 0;
          if (move) [o, h, lean] = move(p, o, h, k);
          // (whether the picture goes up along the profile)
          const w = F[Math.min(n - 1, 1)][2] >= F[0][2] ? 1 : -1, c = typeof tint === 'function' ? tint(p, h) : tint;
          G.put(X(p.x + p.nx * o), p.y + h, Z(p.z + p.nz * o), p.nx * no + p.dx * lean, nu, p.nz * no + p.dz * lean, p.dx, 0, p.dz, w, (p.s + u0) / BAND, at(band, m), c, lit);
        }
        return idx[k];
      };
      for (let k = 0; k + 1 < P.length; k++) {
        if (!P[k].in) continue;
        const a = row(k), b = row(k + 1);
        for (let q = 0; q + 1 < n; q++) G.quad(a + q, b + q, b + q + 1, a + q + 1);
      }
      if (G.plain || G.small) continue;
      // (from afar: its corners, every 7 m or so)
      const some = F.map((f, q) => q).filter((q) => q === 0 || q === n - 1 || F[q][6]);
      for (let k = 0; k + 1 < P.length; ) {
        if (!P[k].in) {
          k++;
          continue;
        }
        let e = k + 1;
        while (e + 1 < P.length && P[e].in && P[e + 1].s - P[k].s < 7) e++;
        for (let q = 0; q + 1 < some.length; q++) G.k.push(idx[k] + some[q], idx[e] + some[q], idx[e] + some[q + 1], idx[k] + some[q], idx[e] + some[q + 1], idx[k] + some[q + 1]);
        k = e;
      }
    }
  };

  // ---- a hedge
  // (wild: 0 clipped last week, 1 not for two years)
  const hedge = (P, { h, w, band, tint, foot = 0, off = 0, both = false, red = false, u0 = 0, wild = 0.4 }) => {
    if (P.length < 2) return;
    const hi = tall(band) - 0.02, lo = 0.42, r = Math.min(0.14, w * 0.2);
    const raw = plain ? [[0.02, -0.25], [0, h - 0.05, 1], [w, h - 0.05, 1], [w - 0.02, -0.25]] : [[0.05, -0.25], [0, 0.36 * h], [0, h - r, 1], [r, h], [w - r, h], [w, h - r, 1], [w - 0.04, -0.25]];
    P = thin(P, plain ? 7 : 2.7 - 0.9 * wild, plain ? 0.15 : 0.05);
    // (the band is 1.4 m high: beyond, it comes back down)
    const pts = [];
    let m = foot;
    raw.forEach(([o, y, corner], k) => {
      const [po, py] = raw[Math.max(0, k - 1)], [qo, qy] = raw[Math.min(raw.length - 1, k + 1)];
      if (k) m += k === 1 ? Math.max(0.02, y) : Math.hypot(o - po, y - py);
      const tx = qo - po, ty = qy - py, l = Math.hypot(tx, ty) || 1;
      pts.push([o + off, y + foot, m, -ty / l, tx / l, 0.5 + 0.5 * smooth(-0.05, 0.42, y), corner]);
    });
    const fold = (v) => {
      if (v <= hi) return v;
      const q = (v - hi) % (2 * (hi - lo));
      return q <= hi - lo ? hi - q : lo + q - (hi - lo);
    };
    const faces = [[]];
    pts.forEach((p, k) => {
      if (k) {
        const a = pts[k - 1];
        for (let v = hi; v < p[2]; v += hi - lo) if (v > a[2] + 1e-3) {
          const q = (v - a[2]) / (p[2] - a[2]), c = a.slice(0, 6).map((e, i) => mix(e, p[i], q));
          faces[faces.length - 1].push(c);
          faces.push([c.slice()]);
        }
      }
      faces[faces.length - 1].push(p.slice());
    });
    for (const F of faces) for (const p of F) p[2] = fold(p[2]);
    const mid = off + w / 2;
    const move = (p, o, y) => {
      const k = plain ? 1 : Math.min(1, p.end / 0.28), e = Math.sqrt(Math.max(0, 1 - (1 - k) * (1 - k))), n = wavy(p.x + p.nx * o * 1.7 + y * 0.8, p.z + p.nz * o * 1.7 - y * 0.6), g = wavy(p.x * 0.31 + 7, p.z * 0.31);
      const side = Math.sign(o - mid) * Math.min(1, Math.abs(o - mid) / (w * 0.4));
      const lump = wild * wavy(p.x * 1.9 + 11, p.z * 1.9 + y), up1 = smooth(0.35, 1, (y - foot) / h);
      return [mid + (o - mid) * (0.42 + 0.58 * e) + side * ((0.06 + 0.1 * wild) * n + 0.13 * lump) * smooth(-0.1, 0.4, y), y > foot + 0.2 ? foot + (y - foot) * (0.87 + 0.13 * e) + ((0.05 + 0.13 * wild) * n + (0.08 + 0.2 * wild) * g + 0.2 * lump) * up1 : y, p.end < 0.3 ? (p.s < P[P.length >> 1].s ? -1 : 1) * (1 - k) * 0.9 : 0];
    };
    const col = red ? (p, y) => {
      const k = smooth(0.5, 1, (y - foot) / h) * (0.7 + 0.5 * wavy(p.x * 1.7, p.z * 1.7));
      return [mix(tint[0], 1.95, k), mix(tint[1], 0.62, k), mix(tint[2], 0.6, k)];
    } : (p, y) => {
      // (each plant its own green; dry places, where one of them is not well)
      const k = 0.94 + 0.2 * wavy(p.x * 0.6 + 3, p.z * 0.6), dry = smooth(0.42, 0.75, wavy(p.x * 0.9 + 21, p.z * 0.9 - 4 + y * 0.3)) * (0.35 + 0.65 * wild);
      return [tint[0] * k * (1 + 0.75 * dry), tint[1] * k * (1 + 0.12 * dry), tint[2] * k * (1 - 0.1 * dry)];
    };
    sweep(A, P, faces, band, col, move, u0);
    // its ends
    for (const k of [0, P.length - 1]) {
      const p = P[k], q = P[k ? k - 1 : 0];
      if (!(k ? q.in : p.in)) continue;
      const s = k ? 1 : -1, H = [0, 0.4 * h, h - 0.12], c = typeof col === 'function' ? col(p, foot + h * 0.6) : col, id = [];
      for (const y of H) for (const o of [off, off + w]) {
        const [oo, yy] = move(p, o, y + foot);
        id.push(A.put(X(p.x + p.nx * oo), p.y + yy, Z(p.z + p.nz * oo), p.dx * s, 0.15, p.dz * s, p.nx * s, 0, p.nz * s, 1, (oo * s + p.s + u0) / BAND, at(band, y), c, 0.6 + 0.4 * smooth(0, 0.4, y)));
      }
      for (const q0 of [0, 2]) if (s > 0) A.quad(id[q0], id[q0 + 1], id[q0 + 3], id[q0 + 2]);
      else A.quad(id[q0 + 1], id[q0], id[q0 + 2], id[q0 + 3]);
    }
    if (plain) return;
    // the leaves that stick out along its edges
    C.small = true;
    const fr = 'f' + band, T = tall(fr);
    const card = (o, y, out, up, sd) => sweep(C, P, sd > 0 ? [[[o, y - 0.055, 0, -0.55, 0.8, 0.92], [o + out, y - 0.055 + T, T, -0.55, 0.8, 1.08]]] : [[[o + out, y - 0.055 + T, T, 0.55, 0.8, 1.08], [o, y - 0.055, 0, 0.55, 0.8, 0.92]]], fr, col, (p, a, b, k) => {
      const [mo, my] = move(p, o, y);
      return [mo + a - o, my + b - y, 0];
    }, u0 + up);
    card(off + r * 0.35, h + foot, -0.05, 1.3, 1);
    card(off + w - r * 0.5, h + foot + 0.01, 0.04, 2.7, 1);
    if (both) {
      card(off + r * 0.5, h + foot, -0.04, 0.6, -1);
      card(off + w - r * 0.35, h + foot, 0.05, 2.1, -1);
    }
    C.small = false;
  };

  // ---- weeds at the foot of something (side: -1 on the road's side)
  const weeds = (P, o, k, side = -1, seed = 0, tall1 = 1) => {
    const T = tall('weeds');
    if (plain) return;
    C.small = true;
    const dice = (q, n) => hash(Math.round(P[q].x * 2), Math.round(P[q].z * 2), seed + n), on = (q) => q >= 0 && q + 1 < P.length && P[q].in && dice(q, 0) <= k;
    const of = (q) => [(0.55 + 0.55 * dice(q, 1)) * tall1, 0.85 + 0.35 * dice(q, 0) / k];
    for (let q = 0; q + 1 < P.length; q++) {
      if (!on(q)) continue;
      // (one height where two pieces meet; low where none follows: no straight cut)
      // (higher and lower every metre or so: tufts, not a ribbon)
      const a = P[q], b = P[q + 1], me = of(q), low = [0.2 * me[0], me[1]], half = (n) => of(n).map((v, i) => (v + me[i]) / 2), S = [[0, on(q - 1) ? half(q - 1) : low]], N = Math.max(3, Math.round((b.s - a.s) / 0.8));
      for (let i = 1; i < N; i++) S.push([(i + 0.5 * (dice(q, 20 + i) - 0.5)) / N, [me[0] * (0.3 + 0.95 * dice(q, 40 + i)), me[1] * (0.9 + 0.2 * dice(q, 60 + i))]]);
      S.push([1, on(q + 1) ? half(q + 1) : low]);
      if (side > 0) S.reverse();
      let id = null;
      for (const [s, [size, tone]] of S) {
        const m = (n) => mix(a[n], b[n], s), nx = m('nx'), nz = m('nz'), two = [0, 1].map((up) => {
          const oo = o + side * (0.02 + up * 0.09 * size);
          return C.put(X(m('x') + nx * oo), m('y') - 0.03 + up * T * size, Z(m('z') + nz * oo), nx * side * 0.35, 0.95, nz * side * 0.35, a.dx * -side, 0, a.dz * -side, 1, (-side * m('s') * 1.22) / BAND, at('weeds', up * T), times([1, 1, 1], tone), 0.72 + 0.36 * up);
        });
        if (id) C.quad(id[0], two[0], two[1], id[1]);
        id = two;
      }
    }
    C.small = false;
  };

  // ---- a wall and the slabs on it
  const wall = (P, { h, band, tint, w = 0.22, cope = [1, 0.98, 0.94], off = 0, u0 = 0 }) => {
    if (P.length < 2) return;
    P = thin(P, plain ? 9 : 6, plain ? 0.15 : 0.03);
    const T = tall(band), a = off, b = off + w, c0 = a - 0.04, c1 = b + 0.04, th = band === 'stone' ? 0.07 : 0.05;
    sweep(A, P, [
      [[a, -0.3, 0, -1, 0, 0.36], [a, 0.24 * h, 0.24 * T, -1, 0, 1], [a, h, T, -1, 0, 0.92]],
      [[b, h, T, 1, 0, 0.92], [b, -0.3, 0, 1, 0, 0.5]],
    ], band, tint, null, u0);
    sweep(A, P, [
      [[c0, h + th, 0.05, -0.12, 1, 1], [c1, h + th, 0.05 + c1 - c0, 0.12, 1, 1]],
    ], 'slab', cope, null, u0 * 1.3);
    if (plain) return;
    A.small = true;
    sweep(A, P, [
      [[c0, h - 0.004, 0.02, -1, 0, 1], [c0, h + th, 0.02 + th, -1, 0, 1]],
      [[c1, h + th, 0.02 + th, 1, 0, 1], [c1, h - 0.004, 0.02, 1, 0, 1]],
    ], 'slab', cope, null, u0 * 1.3);
    A.small = false;
    for (const k of [0, P.length - 1]) {
      const p = P[k], q = P[k ? k - 1 : 0], s = k ? 1 : -1;
      if (!(k ? q.in : p.in)) continue;
      const o = s > 0 ? a : b, d = s > 0 ? w : -w;
      A.face([X(p.x + p.nx * o), p.y, Z(p.z + p.nz * o)], [p.nx * d, 0, p.nz * d], [0, h, 0], band, p.s + 1, 0, T, tint, 0.8, 1);
      A.face([X(p.x + p.nx * (o - Math.sign(d) * 0.04)), p.y + h, Z(p.z + p.nz * (o - Math.sign(d) * 0.04))], [p.nx * (d + Math.sign(d) * 0.08), 0, p.nz * (d + Math.sign(d) * 0.08)], [0, th, 0], 'slab', p.s, 0.02, 0.02 + th, cope);
    }
  };

  // ---- posts, and what goes from one to the next
  const spots = (P, step) => {
    const s0 = P[0].at, s1 = P[P.length - 1].at, n = Math.max(1, Math.round((s1 - s0) / step)), out = [];
    let k = 0;
    for (let q = 0; q <= n; q++) {
      const s = s0 + ((s1 - s0) * q) / n;
      while (k + 2 < P.length && P[k + 1].at < s) k++;
      const a = P[k], b = P[k + 1], e = clamp((s - a.at) / (b.at - a.at || 1), 0, 1), dx = mix(a.dx, b.dx, e), dz = mix(a.dz, b.dz, e), l = Math.hypot(dx, dz) || 1;
      out.push({ x: mix(a.x, b.x, e), z: mix(a.z, b.z, e), y: mix(a.y, b.y, e), dx: dx / l, dz: dz / l, nx: dz / l, nz: -dx / l, s: s - s0 + a.s });
    }
    return out;
  };
  // a board from one place to another: y0..y1 above the ground, o away from the line
  const board = (a, b, o, y0, y1, th, band, m, c, u = 0) => {
    const p = [X(a.x + a.nx * o), a.y + y0, Z(a.z + a.nz * o)], q = [X(b.x + b.nx * o), b.y + y0, Z(b.z + b.nz * o)], d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], H = y1 - y0, m1 = Math.min(tall(band), m + (band === 'wood' ? 0.148 : H));
    A.face(p, d, [0, H, 0], band, u, m, m1, c, 0.95, 1);
    A.face([q[0] + b.nx * th, q[1], q[2] + b.nz * th], [-d[0], -d[1], -d[2]], [0, H, 0], band, u + 1, m, m1, c, 0.95, 1);
    A.face([p[0], p[1] + H, p[2]], d, [a.nx * th, 0, a.nz * th], band, u + 2, m, Math.min(m1, m + 0.05), c, 1.06);
  };
  const wood = (i) => (((i % 4) + 4) % 4) * 0.15625 + 0.004;
  const fences = {
    // rails on posts, as in the mountains
    rails: (P, f) => {
      const Q = spots(P, plain ? 5 : 2.5);
      Q.forEach((p, k) => {
        if (mine(p.x, p.z)) A.box(X(p.x + p.nx * 0.1), p.y - 0.3, Z(p.z + p.nz * 0.1), p.dx, p.dz, 0.11, 0.11, f.h + 0.36, 'wood', times(f.wood, 0.9), { u: k * 0.7, m0: wood(k), m1: wood(k) + 0.12, upright: true });
        const q = Q[k + 1];
        if (!q || !mine((p.x + q.x) / 2, (p.z + q.z) / 2)) return;
        for (let i = 0; i < 3; i++) {
          const y = 0.24 + (i * (f.h - 0.3)) / 2 + 0.03 * (hash(k, i, f.h) - 0.5);
          board(p, q, -0.012, y, y + 0.12, 0.055, 'wood', wood(k + i), times(f.wood, 0.9 + 0.2 * hash(k, i)), k * 1.3 + i * 0.6);
        }
      });
    },
    // boards on a low wall
    boards: (P, f) => {
      const Q = spots(P, plain ? 5 : 2.3), c = f.gate === 'boards' ? f.wood : f.paint, band = f.gate === 'boards' ? 'wood' : 'paint', n = Math.max(3, Math.round((f.h - f.low - 0.1) / 0.18)), H = (f.h - f.low - 0.13) / n;
      Q.forEach((p, k) => {
        if (mine(p.x, p.z)) A.box(X(p.x + p.nx * 0.14), p.y + f.low, Z(p.z + p.nz * 0.14), p.dx, p.dz, 0.06, 0.06, f.h - f.low, 'paint', band === 'wood' ? PAINTS[1] : c);
        const q = Q[k + 1];
        if (!q || !mine((p.x + q.x) / 2, (p.z + q.z) / 2)) return;
        for (let i = 0; i < n; i++) board(p, q, 0.085, f.low + 0.12 + i * H, f.low + 0.12 + i * H + H * 0.82, 0.024, band, band === 'wood' ? wood(i + k) : 0.01, times(c, 0.94 + 0.12 * hash(k, i, 3)), k * 1.1 + i * 0.37);
      });
    },
    // green wire on thin posts
    mesh: (P, f) => {
      const T = tall('mesh');
      if (plain) return;
      C.small = true;
      sweep(C, thin(P, 6), [[[0.05, 0.03, 0, -1, 0, 1], [0.05, f.h, T, -1, 0, 1]], [[0.052, f.h, T, 1, 0, 1], [0.052, 0.03, 0, 1, 0, 1]]], 'mesh', f.paint);
      C.small = false;
      for (const p of spots(P, 2.5)) if (mine(p.x, p.z)) A.box(X(p.x + p.nx * 0.08), p.y - 0.2, Z(p.z + p.nz * 0.08), p.dx, p.dz, 0.05, 0.05, f.h + 0.25, 'paint', f.paint, { top: false });
    },
  };

  // ---- round things: rings [radius, height], n sides
  // (rings: how wide, how high; how light there)
  const turned = (x, y, z, rings, n, band, c) => {
    const h0 = rings[0][1], H = rings[rings.length - 1][1] - h0 || 1, k0 = Math.min(1, tall(band) / Math.max(H, 1e-3));
    const rows = rings.map(([r, h, lit = 1], q) => {
      const [ra, ha] = rings[Math.max(0, q - 1)], [rb, hb] = rings[Math.min(rings.length - 1, q + 1)], row = [];
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
        row.push(A.put(X(x + ca * r), y + h, Z(z + sa * r), ca * (hb - ha), ra - rb, sa * (hb - ha), -sa, 0, ca, -1, (a * Math.max(rings[0][0], 0.05)) / BAND, at(band, (h - h0) * k0), c, lit));
      }
      return row;
    });
    for (let q = 0; q + 1 < rows.length; q++) for (let k = 0; k < n; k++) A.quad(rows[q][k], rows[q + 1][k], rows[q + 1][k + 1], rows[q][k + 1]);
  };
  // four corners, the first two along the foot
  const four = (a, b, c, d, band, tint, o0 = 1, o1 = 1) => {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...e) / BAND, m = Math.min(tall(band), Math.hypot(...f));
    A.quad(...[[a, 0, 0], [b, l, 0], [c, l, m], [d, 0, m]].map(([p, u, v]) => A.put(X(p[0]), p[1], Z(p[2]), n[0], n[1], n[2], e[0], e[1], e[2], 1, u, at(band, v), tint, v ? o1 : o0)));
  };
  // a bar from one place to another
  const bar = (a, b, w, h, band, c) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[2]) || 1, L = Math.hypot(...d), s = [(-d[2] / l) * w * 0.5, 0, (d[0] / l) * w * 0.5], u = [((-d[1] * d[0]) / l / L) * h * 0.5, (l / L) * h * 0.5, ((-d[1] * d[2]) / l / L) * h * 0.5];
    const P = (q, i, j) => [q[0] + s[0] * i + u[0] * j, q[1] + u[1] * j, q[2] + s[2] * i + u[2] * j];
    four(P(a, 1, -1), P(b, 1, -1), P(b, 1, 1), P(a, 1, 1), band, c);
    four(P(b, -1, -1), P(a, -1, -1), P(a, -1, 1), P(b, -1, 1), band, c);
    four(P(a, 1, 1), P(b, 1, 1), P(b, -1, 1), P(a, -1, 1), band, c);
    four(P(a, -1, -1), P(b, -1, -1), P(b, 1, -1), P(a, 1, -1), band, c, 0.6, 0.6);
    four(P(b, 1, -1), P(b, -1, -1), P(b, -1, 1), P(b, 1, 1), band, c);
    four(P(a, -1, -1), P(a, 1, -1), P(a, 1, 1), P(a, -1, 1), band, c);
  };
  // a crate, wider at the top or at the foot; p: a place with its directions,
  // [long, deep] at the foot and at the top, y0..y1
  const crate = (p, [l0, w0], [l1, w1], y0, y1, band, c, { slope = 0, under = false, foot = 0.75 } = {}) => {
    const Q = (l, w, i, j, y) => [p.x + (p.dx * l * i) / 2 + (p.nx * w * j) / 2, p.y + y, p.z + (p.dz * l * i) / 2 + (p.nz * w * j) / 2];
    const f = [[-1, -1], [1, -1], [1, 1], [-1, 1]], a = f.map(([i, j]) => Q(l0, w0, i, j, y0)), b = f.map(([i, j]) => Q(l1, w1, i, j, y1 + (j > 0 ? slope : 0)));
    for (let k = 0; k < 4; k++) four(a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k], band, c, foot, 1);
    four(b[0], b[1], b[2], b[3], band, c);
    if (under) four(a[3], a[2], a[1], a[0], band, c, 0.5, 0.5);
  };
  // A small open flower: five petals round a hollow, facing n; r: its radius.
  // (seen from the front: the petals bend back, and each of them takes the light its own way)
  const blossom = (x, y, z, n, r, turn, c) => {
    const l = Math.hypot(n[0], n[1], n[2]) || 1, N = [n[0] / l, n[1] / l, n[2] / l], q = Math.hypot(N[0], N[2]) || 1, a = [N[2] / q, 0, -N[0] / q], b = [N[1] * a[2], N[2] * a[0] - N[0] * a[2], -N[1] * a[0]];
    const P = (w, k, h, lean, light) => {
      const s = Math.sin(w), t = Math.cos(w), D = [a[0] * t + b[0] * s, b[1] * s, a[2] * t + b[2] * s];
      return A.put(X(x + D[0] * k + N[0] * h), y + D[1] * k + N[1] * h, Z(z + D[2] * k + N[2] * h), N[0] + D[0] * lean, N[1] + D[1] * lean, N[2] + D[2] * lean, a[0], 0, a[2], 1, turn, at('paint', 0.07), times(c, light), 1);
    };
    const m = P(0, 0, 0, 0, 0.3);
    for (let k = 0; k < 5; k++) {
      const w = turn + k * 1.2566, light = 0.84 + 0.3 * hash(k, turn);
      const e = [[-0.52, 0.84, 0.26, 0.1, 0.78], [0.06, 1.04, 0.3, 0.8, 1.05], [0.54, 0.82, 0.22, 0.5, 0.9]].map(([d, q0, h, lean, l0]) => P(w + d, r * q0, r * h, lean, light * l0));
      A.quad(m, e[0], e[1], e[2]);
    }
  };
  // a round bush, h high; flowers: their colour
  const bush = (x, y, z, r, h, band, tint, flowers = null) => {
    const n = r > 0.45 ? 10 : 8, F = r > 0.3 ? [-0.4, 0.1, 0.55, 1.0, Math.PI / 2] : [-0.4, 0.2, 0.85, Math.PI / 2], m = F.length - 1, rows = [], T = tall('f' + band), s0 = hash(Math.round(x * 4), Math.round(z * 4)), P = [];
    let len = 0;
    F.forEach((f, j) => {
      const row = [], pr = [], cf = Math.max(0, Math.cos(f)) ** 0.72, sf = Math.sin(f);
      if (j) len += (f - F[j - 1]) * (r + h) * 0.45;
      for (let k = 0; k <= n; k++) {
        const a = ((k % n) / n) * 2 * Math.PI + s0 * 6, ca = Math.cos(a), sa = Math.sin(a), q = 1 + (j === m ? 0 : 0.34 * wavy((x + ca * r) * 4 + f * 3, (z + sa * r) * 4 - f * 2)), R = cf * r * q, Y = h * (0.36 + 0.6 * sf * (0.65 + 0.35 * q));
        const p = [x + ca * R, y + Y, z + sa * R, ca * cf, Math.max(-0.2, sf) + 0.12, sa * cf];
        pr.push(p);
        if (j < m) row.push(A.put(X(p[0]), p[1], Z(p[2]), p[3], p[4], p[5], -sa, 0, ca, -1, ((k / n) * 2 * Math.PI * r + s0 * 3) / BAND, at(band, Math.min(1.34, 0.1 + len)), times(tint, 0.84 + 0.5 * (q - 1)), 0.42 + 0.5 * smooth(-0.1, 0.8, Y / h)));
      }
      rows.push(row);
      P.push(pr);
    });
    for (let j = 0; j + 1 < m; j++) for (let k = 0; k < n; k++) A.quad(rows[j][k], rows[j + 1][k], rows[j + 1][k + 1], rows[j][k + 1]);
    // (its top: the leaves as they are seen from above)
    const top = [...P[m - 1].slice(0, n), P[m][0]].map((p) => A.put(X(p[0]), p[1], Z(p[2]), p[3], p[4] + 0.2, p[5], 1, 0, 0, -1, (p[0] - x + s0 * 3) / BAND, at(band, clamp(0.68 + p[2] - z, 0.02, 1.34)), times(tint, 0.9), 0.95));
    for (let k = 0; k < n; k += 2) A.quad(top[n], top[(k + 2) % n], top[k + 1], top[k]);
    // (its leaves stick out all around, in every row)
    for (let j = 1; j < m; j++) for (let k = 0; k < n; k++) {
      const a = P[j][k], b = P[j][k + 1], id = [], e = 0.05 + 0.1 * hash(k, j, s0), up = T * (1.15 - 0.55 * a[4]);
      for (const [p, s] of [[a, 0], [b, 1]]) for (const u of [0, 1]) id.push(C.put(X(p[0] + p[3] * (u * e - 0.02)), p[1] - 0.06 + u * up, Z(p[2] + p[5] * (u * e - 0.02)), p[3] * 0.7, 0.75, p[5] * 0.7, b[0] - a[0], 0, b[2] - a[2], 1, ((k + s) * 2 * Math.PI * r) / n / BAND + j * 0.37 + s0, at('f' + band, u * T), times(tint, 0.95), 0.7 + 0.3 * u * smooth(0, 0.7, (p[1] - y) / h)));
      C.quad(id[0], id[1], id[3], id[2]);
    }
    // (two or three together, more of them where the sun comes)
    if (flowers) for (let q = 0, N = Math.round(15 * r + 5); q < N; q++) {
      const j = 1 + Math.floor(hash(q, s0, 1) * (m - 1)), k = Math.floor(hash(q, s0, 2) * n), a = P[j][k], b = j === m - 1 ? [x, a[1], z] : P[j + 1][k + 1], e = hash(q, s0, 3) * (j === m - 1 ? 0.85 : 1), l = Math.hypot(a[3], a[5]) || 1, tx = -a[5] / l, tz = a[3] / l;
      const cx = mix(a[0], b[0], e) + a[3] * 0.03, cy = mix(a[1], b[1], e) + 0.02, cz = mix(a[2], b[2], e) + a[5] * 0.03, w = 0.75 + 0.5 * hash(q, s0, 5);
      for (let i = 0, M = 1 + Math.floor(2.6 * hash(q, s0, 7)); i < M; i++) {
        const turn = 6.3 * hash(q, s0 + i, 6), g = i ? 0.034 + 0.016 * hash(i, q, s0) : 0, u = Math.cos(turn) * g, v = Math.sin(turn) * g, h = (k0) => hash(q, s0 + i, k0) - 0.5;
        blossom(cx - tx * u + a[3] * 0.02 * i, cy + v, cz - tz * u + a[5] * 0.02 * i, [a[3] + 0.9 * h(8) - tx * u * 9, Math.max(0.1, a[4]) + 0.35 + 0.6 * h(9), a[5] + 0.9 * h(10) - tz * u * 9], 0.021 + 0.013 * hash(q, s0 + i, 4), turn, times(flowers, w + 0.2 * h(11)));
      }
    }
  };
  const FLOWERS = [[0.86, 0.028, 0.04], [1.15, 0.27, 0.45], [1.4, 1.33, 1.22], [1.3, 0.82, 0.09], [0.44, 0.16, 0.78]];
  const IRON = [[0.1, 0.11, 0.12], [0.09, 0.15, 0.12], [0.5, 0.52, 0.53]];

  const things = {
    // a tall one with its arm over the road, or a lantern on a post of iron
    lamp: (p, old) => {
      if (old !== 'wall' && old !== 'wall2') posts.push([p.x, p.z, 0.1]);
      if (old === 'globe') {
        // a white ball on a thin post, as in the housing estates
        const c = IRON[hash(Math.floor(p.s / 900), 7) < 0.6 ? 1 : 2];
        turned(p.x, p.y, p.z, [[0.07, -0.2], [0.07, 0.6], [0.045, 0.66], [0.035, 3.3], [0.09, 3.34], [0.09, 3.38]], 8, 'paint', c);
        turned(p.x, p.y, p.z, [[0.09, 3.38], [0.185, 3.47], [0.225, 3.6], [0.185, 3.74], [0.1, 3.81], [0, 3.83]], 10, 'paint', [1.5, 1.48, 1.38]);
        return;
      }
      if (old === 'wood') {
        // the pole of the electricity, with its small lamp
        const H = 7.6, c = [0.62, 0.55, 0.47], tip = (k, y) => [p.x - p.nx * k, p.y + y, p.z - p.nz * k];
        turned(p.x, p.y, p.z, [[0.135, -0.3], [0.125, 1.5], [0.085, H], [0, H + 0.03]], 8, 'wood', c);
        bar(tip(0.08, 5.3), tip(0.95, 5.75), 0.04, 0.04, 'paint', IRON[2]);
        const h = { ...p, x: p.x - p.nx * 1.1, z: p.z - p.nz * 1.1, y: p.y + 5.68 };
        crate(h, [0.2, 0.42], [0.13, 0.34], 0, 0.12, 'paint', IRON[2]);
        for (const y of [H - 0.3, H - 0.62]) for (const e of [-1, 1]) turned(p.x + p.dx * e * 0.13, p.y + y, p.z + p.dz * e * 0.13, [[0.035, 0], [0.045, 0.04], [0.03, 0.09], [0, 0.1]], 6, 'paint', [0.5, 0.3, 0.2]);
        return;
      }
      if (old === 'wall' || old === 'wall2') {
        // on a wall (p: its foot): an arm, and a lantern or a plain head
        const c = IRON[hash(Math.floor(p.s / 900), 5) < 0.5 ? 0 : 1], H = p.high, tip = (k, y) => [p.x - p.nx * k, p.y + y, p.z - p.nz * k];
        A.box(X(p.x - p.nx * 0.02), p.y + H - 0.25, Z(p.z - p.nz * 0.02), p.dx, p.dz, 0.09, 0.05, 0.42, 'paint', c);
        bar(tip(0.02, H), tip(0.75, H + 0.1), 0.035, 0.035, 'paint', c);
        bar(tip(0.02, H - 0.2), tip(0.45, H + 0.05), 0.025, 0.025, 'paint', c);
        const g = { ...p, x: p.x - p.nx * 0.78, z: p.z - p.nz * 0.78, y: p.y + H - 0.5 };
        if (old === 'wall2') crate({ ...g, y: p.y + H + 0.02 }, [0.22, 0.5], [0.14, 0.4], 0, 0.12, 'paint', c);
        else {
          crate(g, [0.16, 0.16], [0.28, 0.28], 0, 0.36, 'paint', [1.1, 1.08, 0.98], { foot: 1, under: true });
          crate(g, [0.36, 0.36], [0.1, 0.1], 0.36, 0.5, 'paint', c, { under: true, foot: 1 });
        }
        return;
      }
      if (old) {
        const c = IRON[hash(Math.floor(p.s / 900), 5) < 0.5 ? 0 : 1];
        turned(p.x, p.y, p.z, [[0.15, -0.2], [0.15, 0.1], [0.1, 0.17], [0.095, 0.7], [0.115, 0.74], [0.06, 0.84], [0.042, 2.95], [0.085, 3.0], [0.085, 3.04], [0.03, 3.12]], 8, 'paint', c);
        const g = { ...p, y: p.y + 3.1 };
        crate(g, [0.2, 0.2], [0.36, 0.36], 0.02, 0.44, 'paint', [1.1, 1.08, 0.98], { foot: 1 });
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const q = (k, y) => [p.x + (p.dx * i + p.nx * j) * k, g.y + y, p.z + (p.dz * i + p.nz * j) * k];
          bar(q(0.1, 0.0), q(0.185, 0.45), 0.022, 0.022, 'paint', c);
        }
        crate(g, [0.44, 0.44], [0.12, 0.12], 0.44, 0.6, 'paint', c, { under: true, foot: 1 });
        turned(p.x, g.y, p.z, [[0.05, 0.58], [0.05, 0.66], [0.02, 0.7], [0.035, 0.75], [0.005, 0.8]], 6, 'paint', c);
        return;
      }
      const c = IRON[hash(Math.floor(p.s / 900), 6) < 0.6 ? 2 : 0], H = 6.2, tip = (k, y) => [p.x - p.nx * k, p.y + y, p.z - p.nz * k];
      // (on its plate, with the little door of its fuses; the foot is dirty)
      turned(p.x, p.y, p.z, [[0.17, -0.2, 0.55], [0.17, 0.02, 0.66], [0.105, 0.035, 0.5], [0.1, 0.1, 0.62], [0.087, 0.13, 0.7], [0.085, 0.5, 0.95], [0.085, 0.95], [0.092, 0.96, 1.1], [0.09, 1.0, 0.95], [0.064, 1.04, 0.8], [0.06, 1.2], [0.038, H]], 8, 'paint', c);
      A.box(X(p.x - p.nx * 0.079), p.y + 0.42, Z(p.z - p.nz * 0.079), p.dx, p.dz, 0.095, 0.03, 0.36, 'paint', times(c, 0.8));
      A.box(X(p.x - p.nx * 0.083), p.y + 0.44, Z(p.z - p.nz * 0.083), p.dx, p.dz, 0.075, 0.03, 0.32, 'paint', times(c, 1.12));
      bar(tip(-0.02, H - 0.05), tip(0.7, H + 0.22), 0.05, 0.05, 'paint', c);
      bar(tip(0.66, H + 0.21), tip(1.25, H + 0.3), 0.05, 0.05, 'paint', c);
      const h = { x: p.x - p.nx * 1.45, z: p.z - p.nz * 1.45, y: p.y + H + 0.27, dx: p.dx, dz: p.dz, nx: p.nx, nz: p.nz };
      crate(h, [0.26, 0.62], [0.17, 0.5], 0, 0.11, 'paint', c);
      four(...[[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([i, j]) => [h.x + p.dx * 0.13 * i + p.nx * 0.31 * j, h.y, h.z + p.dz * 0.13 * i + p.nz * 0.31 * j]), 'paint', [1.4, 1.38, 1.25]);
    },
    // a post of iron, against the cars
    // (on its foot of cast iron, splashed by the rain, with two rings under its head; where a
    // pavement is short those of its two ends would stand in one another)
    post: (p) => {
      if (posts.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 0.7)) return;
      posts.push([p.x, p.z, 0.05]);
      const rings = [[0.082, -0.15, 0.62], [0.082, 0.025, 0.72], [0.066, 0.05, 0.9], [0.06, 0.13, 0.8], [0.047, 0.17, 0.78], [0.043, 0.4, 1], [0.041, 0.71, 1], [0.052, 0.722, 1.12], [0.052, 0.752, 1.05], [0.041, 0.764, 0.72], [0.041, 0.816, 0.72], [0.056, 0.83, 1.12], [0.057, 0.9, 1.05], [0.05, 0.965, 1.08], [0.031, 1.003, 1.15], [0, 1.02, 1.2]];
      turned(p.x, p.y, p.z, rings, 8, 'paint', IRON[hash(Math.floor(p.s / 900), 5) < 0.5 ? 0 : 1]);
    },
    bench: (p, c = WOODS[1]) => {
      const q = (i, o, y) => ({ ...p, x: p.x + p.dx * i + p.nx * o, z: p.z + p.dz * i + p.nz * o, y: p.y + y }), L = 1.75, iron = IRON[0];
      for (const i of [-0.68, 0.68]) {
        const at0 = (o, y) => { const e = q(i, o, y); return [e.x, e.y, e.z]; };
        bar(at0(-0.2, -0.05), at0(-0.16, 0.42), 0.05, 0.05, 'paint', iron);
        bar(at0(0.24, -0.05), at0(0.14, 0.42), 0.05, 0.05, 'paint', iron);
        bar(at0(-0.24, 0.41), at0(0.22, 0.39), 0.05, 0.04, 'paint', iron);
        bar(at0(0.16, 0.38), at0(0.3, 0.86), 0.05, 0.04, 'paint', iron);
      }
      [[-0.2, 0.43], [-0.06, 0.427], [0.08, 0.42]].forEach(([o, y], k) => A.box(...((e) => [X(e.x), e.y, Z(e.z)])(q(0, o, y)), p.dx, p.dz, L, 0.125, 0.036, 'wood', times(c, 0.9 + 0.1 * k), { u: k * 1.3 + p.s, m0: wood(k), m1: wood(k) + 0.03, under: true }));
      for (const [o, y, k] of [[0.2, 0.56, 1], [0.245, 0.71, 2]]) {
        const a = q(-L / 2, o, y), b = q(L / 2, o, y), P = (e, i, h) => [e.x + p.nx * (i + h * 0.28), e.y + h, e.z + p.nz * (i + h * 0.28)];
        four(P(a, 0, 0), P(b, 0, 0), P(b, 0, 0.115), P(a, 0, 0.115), 'wood', c);
        four(P(b, 0.035, 0), P(a, 0.035, 0), P(a, 0.035, 0.115), P(b, 0.035, 0.115), 'wood', c);
        four(P(a, 0, 0.115), P(b, 0, 0.115), P(b, 0.035, 0.115), P(a, 0.035, 0.115), 'wood', times(c, 1.1));
      }
    },
    // a box of concrete or of wood, with its flowers
    planter: (p, k) => {
      const woody = k < 0.45, w = woody ? 0.42 : 0.5, L = woody ? 1.15 : 1.0, H = woody ? 0.42 : 0.5;
      crate(p, [L * (woody ? 1 : 0.88), w * (woody ? 1 : 0.82)], [L, w], woody ? 0.05 : -0.05, H, woody ? 'wood' : 'render', woody ? WOODS[1] : [0.84, 0.83, 0.79]);
      if (woody) for (const i of [-1, 1]) for (const j of [-1, 1]) A.box(X(p.x + p.dx * i * (L / 2 - 0.03) + p.nx * j * (w / 2 - 0.02)), p.y - 0.05, Z(p.z + p.dz * i * (L / 2 - 0.03) + p.nz * j * (w / 2 - 0.02)), p.dx, p.dz, 0.08, 0.08, H + 0.1, 'wood', times(WOODS[1], 0.9), { upright: true, m0: 0.004, m1: 0.08 });
      const f = one(FLOWERS, hash(Math.floor(p.s / 400), 8));
      for (const i of [-0.27, 0.0, 0.27]) bush(p.x + p.dx * i * L, p.y + H - 0.1, p.z + p.dz * i * L, 0.24, 0.42 + 0.1 * hash(p.s, i), 'privet', GREENS[0], times(f, i ? 1 : 0.85));
    },
    // a plant that climbs on a wall; p: its foot against the wall, with the
    // direction of the wall and, away from it, the inside of the house
    climber: (p, H, w, band, tint, flowers = null) => {
      const m = Math.max(5, Math.round(H / 0.5)), cols = [-1, -0.5, 0, 0.5, 1], seed = hash(Math.round(p.x * 4), Math.round(p.z * 4)), rows = [], L = [[], []];
      const half1 = (t) => w * (0.34 + 0.66 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.62)) * (1 - 0.8 * smooth(0.82, 1, t)) * (0.85 + 0.45 * wavy(p.x + t * H * 0.9, p.z + seed * 9));
      for (let j = 0; j <= m; j++) {
        const t = j / m, y = -0.05 + t * H, s = half1(t), dx = 0.35 * w * wavy(p.x * 0.7 + t * H * 0.6 + 5, p.z), row = [];
        cols.forEach((c, k) => {
          const u = dx + c * s, o = -(c * c > 0.9 ? 0.015 : (0.1 + 0.09 * wavy(u * 3 + p.x, y * 3 + p.z)) * (1 - 0.35 * c * c)), q = [p.x + p.dx * u + p.nx * o, p.y + y, p.z + p.dz * u + p.nz * o];
          row.push(A.put(X(q[0]), q[1], Z(q[2]), -p.nx + p.dx * c * 0.7, 0.18, -p.nz + p.dz * c * 0.7, p.dx, 0, p.dz, 1, (u + seed * 4) / BAND, at(band, 0.1 + (((y + seed) * 1) % 1.2 + 1.2) % 1.2), times(tint, 0.85 + 0.3 * hash(j, k, seed)), 0.62 + 0.38 * smooth(0, 0.6, y)));
          if (k === 0) L[0].push([...q, u, y]);
          if (k === 4) L[1].push([...q, u, y]);
          if (flowers && j && hash(j * 3 + k, seed, 2) < 0.55) for (let f = 0; f < 3; f++) {
            const a = (hash(j, k, f) - 0.5) * 0.4, b = (hash(k, j, f + 9) - 0.5) * 0.45, side = (hash(f, k, j + 5) - 0.5) * 1.1;
            blossom(q[0] + p.dx * a - p.nx * 0.05, q[1] + b, q[2] + p.dz * a - p.nz * 0.05, [p.dx * side - p.nx, 0.35 + 0.5 * hash(f, j, k + 3), p.dz * side - p.nz], 0.024 + 0.014 * hash(f, j, k), 6.3 * hash(k, f, j), times(flowers, 0.75 + 0.5 * hash(f, k, j)));
          }
        });
        rows.push(row);
      }
      // (the picture starts again every 1.2 m: rows of their own)
      for (let j = 0; j < m; j++) for (let k = 0; k < 4; k++) {
        const y0 = -0.05 + (j / m) * H + seed, v0 = 0.1 + ((y0 % 1.2) + 1.2) % 1.2, up = H / m, ids = [rows[j][k], rows[j][k + 1], rows[j + 1][k + 1], rows[j + 1][k]];
        if (v0 + up <= 1.34) {
          const again = [ids[2], ids[3]].map((i) => A.twin(i, at(band, v0 + up)));
          A.quad(ids[0], ids[1], again[0], again[1]);
        } else {
          const again = [ids[0], ids[1]].map((i) => A.twin(i, at(band, 0.1))), more = [ids[2], ids[3]].map((i) => A.twin(i, at(band, 0.1 + up)));
          A.quad(again[0], again[1], more[0], more[1]);
        }
      }
      // the leaves around it
      const T = tall('f' + band), line = [...L[0], ...L[1].slice().reverse()];
      for (let j = 0; j + 1 < line.length; j++) {
        const a = line[j], b = line[j + 1], e = [b[3] - a[3], b[4] - a[4]], l = Math.hypot(...e) || 1, out = [(-e[1] / l) * T * 0.9, (e[0] / l) * T * 0.9];
        const P = (q, k) => [q[0] + p.dx * out[0] * k - p.nx * (0.03 + 0.04 * k), q[1] + out[1] * k, q[2] + p.dz * out[0] * k - p.nz * (0.03 + 0.04 * k)];
        const id = [[a, 0, 0], [b, l, 0], [b, l, 1], [a, 0, 1]].map(([q, u, k]) => {
          const c = P(q, k);
          return C.put(X(c[0]), c[1], Z(c[2]), -p.nx, 0.35, -p.nz, p.dx * (e[0] / l), e[1] / l, p.dz * (e[0] / l), 1, (u + j * 0.61) / BAND, at('f' + band, k * T), tint, 0.92);
        });
        C.quad(id[0], id[1], id[2], id[3]);
      }
    },
    // a pot with a clipped bush
    pot: (p, k) => {
      posts.push([p.x, p.z, 0.15]);
      turned(p.x, p.y, p.z, [[0.14, -0.02], [0.2, 0.34], [0.225, 0.35], [0.225, 0.42], [0.18, 0.42], [0.17, 0.36], [0, 0.35]], 10, 'slab', k < 0.6 ? [1.45, 0.72, 0.5] : [1.1, 1.08, 1.02]);
      bush(p.x, p.y + 0.36, p.z, 0.24, 0.5, 'privet', GREENS[1], k > 0.5 ? one(FLOWERS, k * 7) : null);
    },
    // a bin on wheels, waiting to be emptied
    bin: (p, k) => {
      posts.push([p.x, p.z, 0.25]);
      const c = k < 0.5 ? [0.13, 0.22, 0.15] : [0.2, 0.21, 0.22], lid = k < 0.35 ? [1.05, 0.75, 0.08] : k < 0.5 ? c : k < 0.8 ? [0.16, 0.3, 0.17] : [1.05, 0.75, 0.08];
      crate(p, [0.46, 0.46], [0.56, 0.58], 0.05, 0.94, 'paint', c, { slope: 0.06, under: true });
      crate({ ...p, y: p.y + 0.94 }, [0.6, 0.64], [0.52, 0.54], 0, 0.05, 'paint', lid, { slope: 0.05, foot: 1 });
      bar([p.x + p.nx * 0.33 - p.dx * 0.24, p.y + 0.96, p.z + p.nz * 0.33 - p.dz * 0.24], [p.x + p.nx * 0.33 + p.dx * 0.24, p.y + 0.96, p.z + p.nz * 0.33 + p.dz * 0.24], 0.03, 0.03, 'paint', c);
      for (const i of [-1, 1]) A.box(X(p.x + p.dx * i * 0.26 + p.nx * 0.2), p.y, Z(p.z + p.dz * i * 0.26 + p.nz * 0.2), p.nx, p.nz, 0.19, 0.05, 0.19, 'paint', [0.06, 0.06, 0.06]);
    },
    litter: (p) => turned(p.x, p.y, p.z, [[0.17, 0.02], [0.2, 0.06], [0.225, 0.72], [0.245, 0.74], [0.245, 0.8], [0.2, 0.8], [0.19, 0.6], [0, 0.6]], 10, 'paint', IRON[hash(Math.floor(p.s / 900), 5) < 0.5 ? 0 : 1]),
    hydrant: (p) => {
      const c = [1.15, 0.12, 0.1];
      turned(p.x, p.y, p.z, [[0.13, -0.1], [0.13, 0.06], [0.085, 0.08], [0.085, 0.62], [0.12, 0.64], [0.125, 0.84], [0.1, 0.9], [0.03, 0.93], [0, 0.93]], 9, 'paint', c);
      for (const i of [-1, 1]) bar([p.x, p.y + 0.55, p.z], [p.x + p.dx * i * 0.17, p.y + 0.55, p.z + p.dz * i * 0.17], 0.09, 0.09, 'paint', times(c, 0.8));
    },
    // a cabinet of the electricity
    cabinet: (p, k) => {
      const L = k < 0.5 ? 0.95 : 0.6, H = k < 0.5 ? 1.05 : 0.8;
      A.box(X(p.x), p.y - 0.15, Z(p.z), p.dx, p.dz, L + 0.06, 0.34, 0.24, 'slab', [0.95, 0.94, 0.9]);
      A.box(X(p.x), p.y + 0.09, Z(p.z), p.dx, p.dz, L, 0.3, H, 'paint', [1.05, 1.02, 0.9]);
      crate({ ...p, y: p.y + 0.09 + H }, [L + 0.05, 0.35], [L - 0.05, 0.27], 0, 0.045, 'paint', [0.95, 0.92, 0.82], { foot: 1 });
      for (const i of k < 0.5 ? [-0.5, 0, 0.5] : [-0.5, 0.5]) A.box(X(p.x + p.dx * i * (L - 0.05) - p.nx * 0.151), p.y + 0.13, Z(p.z + p.dz * i * (L - 0.05) - p.nz * 0.151), p.dx, p.dz, 0.012, 0.006, H - 0.08, 'paint', [0.35, 0.34, 0.3]);
    },
  };

  // ---- a gate between its two pillars
  const gate = (F, G) => {
    const f = F.fence, solid = ['render', 'stone', 'wallhedge', 'wallboards'].includes(f.kind), stone = f.kind === 'stone' || f.base === 'stone', w = F.wide / 2;
    const H = f.kind === 'rails' ? 1.05 : clamp(f.h * (f.kind === 'hedge' ? 0.85 : 1) + 0.1, 0.95, 1.45), at0 = (d, o = 0) => ({ x: G.x + G.dx * d + G.nx * o, z: G.z + G.dz * d + G.nz * o });
    const y0 = ground(G.x, G.z), cope = [1, 0.98, 0.94];
    for (const e of [-1, 1]) {
      const pw = solid ? 0.36 : 0.13, p = at0(e * (w + pw / 2), 0.13), y = Math.min(y0, ground(p.x, p.z));
      if (!plain) posts.push([p.x, p.z, pw / 2]);
      if (solid) {
        const c = stone ? f.rock : f.coat;
        A.box(X(p.x), y - 0.3, Z(p.z), G.dx, G.dz, pw, pw, H + 0.42 + (y0 - y), stone ? 'stone' : 'render', c, { u: e * 1.7 + F.s0, foot: 0.8, top: false });
        A.box(X(p.x), y0 + H + 0.12, Z(p.z), G.dx, G.dz, pw + 0.1, pw + 0.1, 0.07, 'slab', cope, { u: 0.2 });
      } else A.box(X(p.x), y - 0.3, Z(p.z), G.dx, G.dz, pw, pw, H + 0.45 + (y0 - y), f.gate === 'boards' ? 'wood' : 'paint', f.gate === 'boards' ? f.wood : f.paint, { upright: f.gate === 'boards', m0: 0.004, m1: 0.13 });
    }
    if (plain) {
      const p = at0(-w, 0.12), q = at0(w, 0.12);
      board({ ...G, x: p.x, z: p.z, y: y0 }, { ...G, x: q.x, z: q.z, y: y0 }, 0, 0.08, H, 0.04, f.gate === 'boards' ? 'wood' : 'paint', 0.004, f.gate === 'boards' ? f.wood : f.paint);
      return;
    }
    // its leaves (one, for a small one), shut, or open towards the house
    A.small = true;
    const n = F.car ? 2 : 1, l = (F.wide - 0.06 * (n - 1)) / n, c = f.gate === 'boards' ? f.wood : f.paint;
    for (let q = 0; q < n; q++) {
      const e = q ? 1 : -1, hinge = at0(e * w, 0.12), open = f.open ? 1.45 : 0, cs = Math.cos(open), sn = Math.sin(open);
      const dx = -e * G.dx * cs + G.nx * sn, dz = -e * G.dz * cs + G.nz * sn;
      const M = (d) => ({ x: hinge.x + dx * d, z: hinge.z + dz * d, y: y0 + 0.07, dx, dz, nx: dz, nz: -dx });
      let a = M(0.02), b = M(l - 0.02);
      // (seen from the road from left to right)
      if (dx * G.dx + dz * G.dz < 0) [a, b] = [{ ...b, dx: -dx, dz: -dz, nx: -dz, nz: dx }, { ...a, dx: -dx, dz: -dz, nx: -dz, nz: dx }];
      const post = (p) => A.box(X(p.x), p.y, Z(p.z), a.dx, a.dz, 0.05, 0.05, H, 'paint', f.gate === 'boards' ? times(PAINTS[1], 1.5) : c);
      post(a);
      post(b);
      if (f.gate === 'boards') {
        const m = Math.round((H - 0.05) / 0.145), h = (H - 0.05) / m;
        for (let i = 0; i < m; i++) board(a, b, -0.03, 0.03 + i * h, 0.03 + i * h + h * 0.93, 0.03, 'wood', wood(i + q), times(c, 0.93 + 0.14 * hash(i, q, F.s0)), i * 0.83 + q);
      } else {
        for (const y of [0.05, 0.36, H - 0.07]) board(a, b, -0.02, y, y + 0.045, 0.04, 'paint', 0.01, c);
        board(a, b, -0.012, 0.09, 0.36, 0.014, 'paint', 0.0, times(c, 0.95), q);
        const L2 = Math.hypot(b.x - a.x, b.z - a.z), m = Math.round(L2 / 0.115);
        for (let i = 1; i < m; i++) {
          const k = i / m;
          // (thin: two faces are enough)
          A.face([X(mix(a.x, b.x, k)), a.y + 0.4, Z(mix(a.z, b.z, k))], [a.dx * 0.02, 0, a.dz * 0.02], [0, H - 0.47, 0], 'paint', k, 0, 0.14, c, 1, 1, 1, true);
        }
      }
    }
    // the letter box, on the pillar or on its own post
    if (F.fence.kind !== 'none') {
      const e = chance(F.house.b, 13) < 0.5 ? -1 : 1, k = chance(F.house.b, 14), o = solid ? -0.1 : f.kind === 'hedge' ? -0.21 : -0.05, p = at0(e * (w + (solid ? 0.18 : 0.45)), o), c2 = k < 0.4 ? PAINTS[0] : k < 0.6 ? PAINTS[2] : k < 0.85 ? PAINTS[1] : PAINTS[5], yb = y0 + (solid ? Math.min(0.95, H - 0.3) : 0.98);
      A.box(X(p.x), yb, Z(p.z), G.dx, G.dz, 0.26, 0.2, 0.3, 'paint', c2, { under: true });
      A.box(X(p.x), yb + 0.3, Z(p.z), G.dx, G.dz, 0.29, 0.24, 0.018, 'paint', times(c2, 0.9));
      const s = at0(e * (w + (solid ? 0.18 : 0.45)), o - 0.1);
      A.box(X(s.x), yb + 0.225, Z(s.z), G.dx, G.dz, 0.17, 0.008, 0.016, 'paint', times(c2, 0.35));
      if (!solid) A.box(X(p.x), y0 - 0.2, Z(p.z), G.dx, G.dz, 0.06, 0.06, yb - y0 + 0.2, 'paint', times(c2, 0.8));
      // the box of the meter on the other side; a bin that waits, or a pot
      const put = (d, o) => {
        const c = at0(d, o);
        return { ...G, x: c.x, z: c.z, y: ground(c.x, c.z), s: F.s0 };
      }, out = w + (solid ? 0.36 : 0.13), r = chance(F.house.b, 41);
      if (chance(F.house.b, 43) < 0.4) {
        const q = put(-e * (out + 0.34), solid ? 0.06 : -0.02);
        A.box(X(q.x), q.y - 0.1, Z(q.z), G.dx, G.dz, 0.38, 0.22, 0.86, 'paint', [1.08, 1.04, 0.9]);
        A.box(X(q.x - G.nx * 0.112), q.y + 0.24, Z(q.z - G.nz * 0.112), G.dx, G.dz, 0.32, 0.006, 0.46, 'paint', [0.86, 0.83, 0.72], { top: false });
      }
      if (r < 0.22) things.bin(put(e * (out + 0.5), -0.42), chance(F.house.b, 42));
      if (r < 0.06) things.bin(put(e * (out + 1.16), -0.4), 1 - chance(F.house.b, 42));
      if (r > 0.84) for (const i of [-1, 1]) things.pot(put(i * (out - 0.1), -0.36), chance(F.house.b, 44));
    }
    A.small = false;
  };

  // ---- bushes in a garden, seen over its fence, some of them in flower
  const garden = function* (F) {
    if (plain) return;
    A.small = C.small = true;
    const L = F.line, b = F.house.b, at0 = Math.max(L[F.a].s, F.s0), end = Math.min(L[F.b].s, F.s1), D = F.gate == null ? null : drive(F);
    // (metres to the way of the car, or of the people)
    const way = (x, z) => D ? Math.min(...[[D.x, D.z, D.mx, D.mz], [D.mx, D.mz, D.bx, D.bz]].map(([x0, z0, x1, z1]) => {
      const vx = x1 - x0, vz = z1 - z0, u = clamp(((x - x0) * vx + (z - z0) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1);
      return Math.hypot(x0 + vx * u - x, z0 + vz * u - z);
    })) : 99;
    let k = F.a, q = 0;
    for (let s = at0 + 1.2; s < end - 1; s += 1.7 + 2.6 * hash(s, b.cx, 1), q++) {
      while (k + 1 < F.b && L[k + 1].s < s) k++;
      const p = L[k], r = chance(b, 60 + q), v = chance(b, 90 + q);
      if (r > 0.62 || p.gap < 3 || (F.gate != null && Math.abs(s - F.gate) < F.wide / 2 + 1.1)) continue;
      const o = clamp(0.95 + v * v * (p.gap - 2.2), 0.95, 9), x = p.x + p.dx * (s - p.s) + p.nx * o, z = p.z + p.dz * (s - p.s) + p.nz * o;
      const own = nearRoute(field, x, z, 12, info2), e = own.i < 0 ? 99 : own.d - ROAD_HALF;
      if (!mine(x, z) || (field.roads ? field.roads.edgeAt(x, z, e) : e) < 4.3) continue;
      const R = 0.35 + 0.5 * v, leaf = r < 0.3 ? 'privet' : 'laurel';
      if (way(x, z) < R + (F.car ? 1.8 : 1)) continue;
      bush(x, ground(x, z) - 0.05, z, R, R * (1.5 + 0.8 * r), leaf, times(GREENS[v < 0.5 ? 0 : v < 0.8 ? 1 : 2], 0.85), chance(b, 120 + q) < 0.45 ? one(FLOWERS, chance(b, 121)) : null);
      yield;
    }
    A.small = C.small = false;
  };

  // ---- the fronts of the gardens
  let count = 0;
  for (const F of plan.fronts) {
    const f = F.fence;
    if (++count % 3 === 0) yield;
    plain = A.plain = F.plain;
    if (f.kind === 'none') {
      if (F.house.own === 2) yield* garden(F);
      yield;
      continue;
    }
    const cut = F.gate == null ? [[F.s0, F.s1, [!F.joins[0], !F.joins[1]]]] : [[F.s0, F.gate - F.wide / 2 - 0.1, [!F.joins[0], true]], [F.gate + F.wide / 2 + 0.1, F.s1, [true, !F.joins[1]]]];
    for (const [s0, s1, free] of cut) {
      if (s1 - s0 < 0.7) continue;
      const P = piece(F.line, s0, s1, F.ref, free), u0 = 3 * chance(F.house.b, 21);
      if (!P.some((p) => p.in)) continue;
      const town = F.house.town;
      if (f.kind === 'hedge') {
        hedge(P, { h: f.h, w: f.w, band: f.leaf, tint: f.green, red: f.red, u0, wild: chance(F.house.b, 71) });
        mark(P, 0.1, f.w - 0.1, f.h);
        weeds(P, 0.05, town ? 0.35 : 0.75);
      } else if (f.kind === 'wallhedge') {
        const coat = f.base === 'stone' ? f.rock : f.coat;
        wall(P, { h: f.low, band: f.base, tint: coat, u0 });
        hedge(P, { h: f.h - 0.05, w: f.w, band: f.leaf, tint: f.green, red: f.red, off: 0.3, u0, wild: 0.8 * chance(F.house.b, 71) });
        mark(P, 0, 0.3 + f.w, f.h);
        weeds(P, 0, 0.72);
      } else if (f.kind === 'render' || f.kind === 'stone') {
        wall(P, { h: f.h, band: f.kind, tint: f.kind === 'stone' ? f.rock : f.coat, w: f.kind === 'stone' ? 0.34 : 0.2, u0 });
        mark(P, 0, 0.25, f.h);
        weeds(P, 0, 0.74);
        if (f.kind === 'stone') weeds(P, 0.34, 0.5, 1, 5);
      } else if (f.kind === 'wallboards') {
        wall(P, { h: f.low, band: 'render', tint: f.coat, w: 0.2, u0 });
        fences.boards(P, f);
        mark(P, 0, 0.22, f.h * 0.85);
        weeds(P, 0, 0.72);
      } else {
        fences[f.kind](P, f);
        weeds(P, 0.1, 0.8);
        weeds(P, 0.1, 0.6, 1, 7);
      }
      yield;
    }
    if (F.house.own === 2 && (f.kind === 'rails' || f.kind === 'mesh' || (f.h < 1.45 && f.kind !== 'hedge' && f.kind !== 'wallhedge'))) {
      yield* garden(F);
      yield;
    }
    if (F.gate != null && f.gate !== 'none') {
      const G = spots(piece(F.line, F.gate - 0.5, F.gate + 0.5, F.ref, [false, false]), 0.5)[1];
      if (mine(G.x, G.z)) {
        gate(F, G);
        yield;
      }
    }
  }
  yield;
  // ---- between neighbours
  for (const D of plan.sides) {
    yield;
    plain = A.plain = D.plain;
    let s = 0;
    const L = D.pts.map((p, k) => {
      if (k) s += Math.hypot(p.x - D.pts[k - 1].x, p.z - D.pts[k - 1].z);
      const a = D.pts[Math.max(0, k - 1)], b = D.pts[Math.min(D.pts.length - 1, k + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { ...p, s, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l };
    });
    const f = D.fence, P = piece(L, 0.15, s, 0, [false, true]);
    if (!P.some((p) => p.in)) continue;
    if (D.pick < 0.62) {
      hedge(P, { h: clamp((f.h || 1.4) + 0.1, 1.2, 1.8), w: 0.7, band: f.leaf, tint: f.green, red: f.red, off: -0.35, both: true, u0: D.pick * 9, wild: 0.3 + 0.7 * D.pick });
      mark(P, -0.25, 0.25, 1.5);
      weeds(P, -0.3, 0.6);
      weeds(P, 0.3, 0.6, 1, 3);
    } else if (D.pick < 0.82) {
      const h = 0.8 + 0.4 * chance({ cx: L[0].x, cz: L[0].z }, 3), stone = f.kind === 'stone' || f.kind === 'rails';
      wall(P, { h, band: stone ? 'stone' : 'render', tint: stone ? f.rock : f.coat, w: 0.2, off: -0.1 });
      mark(P, -0.12, 0.12, h);
      weeds(P, -0.1, 0.55);
      weeds(P, 0.1, 0.55, 1, 3);
    } else fences.mesh(P, { h: 1.3, paint: PAINTS[2] });
  }
  yield;
  plain = A.plain = false;
  A.small = C.small = true;
  // ---- places for the cars, painted on the hard ground of flats, of shops
  const top = drawnGround(field), stripe = (x0, z0, x1, z1, w, c) => {
    const l = Math.hypot(x1 - x0, z1 - z0) || 1, ox = ((z1 - z0) / l) * w * 0.5, oz = (-(x1 - x0) / l) * w * 0.5, n = Math.ceil(l / 2.5);
    if (!mine((x0 + x1) / 2, (z0 + z1) / 2)) return;
    for (let q = 0; q < n; q++) {
      const P = (k, e) => {
        const x = mix(x0, x1, k) + ox * e, z = mix(z0, z1, k) + oz * e;
        return [x, top(x, z) + 0.024, z];
      };
      four(P(q / n, -1), P((q + 1) / n, -1), P((q + 1) / n, 1), P(q / n, 1), 'paint', c);
    }
  };
  // (is there room for a car? no house, no road, no fence, no other car, no steep ground)
  const parked = [], places = [], built = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of field.geo.buildingsIn(t.i + a, t.j + b) || []) built.push(h);
  const room = (x, z, dx, dz) => {
    const near = built.filter((h) => Math.abs(h.cx - x) < 90 && Math.abs(h.cz - z) < 90);
    let lo = 1e9, hi = -1e9;
    for (const a of [-2.25, -1.1, 0, 1.1, 2.25]) for (const b of [-0.95, 0, 0.95]) {
      const px = x + dx * a - dz * b, pz = z + dz * a + dx * b, y = field.height(px, pz);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
      if (hi - lo > 0.75 || (field.roads && field.roads.edgeAt(px, pz, 99) < 0.25)) return false;
      for (const q of parked) if (Math.abs((px - q.x) * q.dx + (pz - q.z) * q.dz) < 2.35 && Math.abs((pz - q.z) * q.dx - (px - q.x) * q.dz) < 1) return false;
      for (const h of near) if (toHouse(h, px, pz) < 0.3) return false;
    }
    const ox = X(x), oz = Z(z);
    for (const G of [A, C]) for (let q = 0, f = G.f; q < G.n; q++) {
      const px = f[q * 5] - ox, pz = f[q * 5 + 2] - oz;
      if (Math.abs(px) > 2.4 || Math.abs(pz) > 2.4 || Math.abs(px * dx + pz * dz) > 2.25 || Math.abs(pz * dx - px * dz) > 0.9) continue;
      const up = f[q * 5 + 1] - lo;
      if (up > 0.2 && up < 2) return false;
    }
    return true;
  };
  // (a car, its nose towards dx, dz; no tree grows there)
  const car = (x, z, dx, dz, n, c) => {
    if (!mine(x, z) || !room(x, z, dx, dz)) return;
    parked.push({ x, z, dx, dz, n, c }); // (drawn with those of all the tiles: cars.js)
    for (let q = -2; q <= 2; q++) for (const e of [-0.6, 0.6]) {
      const u = Math.floor(x + dx * q - dz * e - t.x0), v = Math.floor(z + dz * q + dx * e - t.z0);
      if (u >= 0 && v >= 0 && u < S && v < S && t.bmask) t.bmask[v * S + u] = 1;
    }
  };
  const bays = function* (L, a, b, id) {
    // (another row was there first)
    const others = places.slice(), free = (x, z, r) => others.every((q) => Math.hypot(q[0] - x, q[1] - z) > r);
    let k = a;
    while (k < b) {
      while (k < b && L[k].gap < 6.4) k++;
      let e = k;
      while (e < b && L[e + 1].gap >= 6.4) e++;
      const s0 = L[k].s + 1.4, room = L[e].s - 1.4 - s0, n = Math.min(12, Math.floor(room / 2.45));
      if (n >= 3) {
        const from = s0 + (room - n * 2.45) * id, faded = 0.72 + 0.4 * hash(id, 3);
        for (let q = 0; q <= n; q++) {
          yield;
          const p = between(L, k, e, from + q * 2.45);
          if (free(p.x + p.nx * 3.15, p.z + p.nz * 3.15, 3.2)) stripe(p.x + p.nx * 0.8, p.z + p.nz * 0.8, p.x + p.nx * 5.5, p.z + p.nz * 5.5, 0.1, times([1, 0.99, 0.95], faded));
          if (q === n) continue;
          const m = between(L, k, e, from + (q + 0.5) * 2.45);
          places.push([m.x + m.nx * 3.15, m.z + m.nz * 3.15]);
          if (hash(id * 7, q, 5) > 0.46 || !free(m.x + m.nx * 3.15, m.z + m.nz * 3.15, 3.6)) continue;
          const s = hash(id * 5, q, 6) < 0.65 ? 1 : -1, o = 3.0 + 0.35 * hash(id * 3, q, 8);
          car(m.x + m.nx * o, m.z + m.nz * o, m.nx * s, m.nz * s, (hash(id * 9, 9) + q * 0.618) % 1, (hash(id * 11, 10) + q * 0.382) % 1);
        }
      }
      k = e + 1;
    }
  };
  for (const B of plan.bare) if (parking(B)) yield* bays(B.line, B.a, B.b, chance(B.by.b, 61));
  for (const F of plan.fronts) if (F.small && F.house.own === 1 && F.fence.kind === 'none' && chance(F.house.b, 32) >= 0.55) yield* bays(F.line, F.a, F.b, chance(F.house.b, 61));
  yield;
  // (and the car of the house, on its drive, behind the gate)
  for (const F of plan.fronts) if (F.car && F.gate != null && F.house.own === 2 && !F.plain && chance(F.house.b, 91) < 0.42) {
    const D = drive(F), l = Math.hypot(D.bx - D.mx, D.bz - D.mz) || 1, dx = (D.bx - D.mx) / l, dz = (D.bz - D.mz) / l, o = 2.75 + 0.8 * chance(F.house.b, 92), x = D.bx - dx * o, z = D.bz - dz * o;
    if ((x - D.x) * D.nx + (z - D.z) * D.nz < 3.1 || (field.roads && field.roads.edgeAt(x, z, 99) < 2.5)) continue;
    const s = chance(F.house.b, 93) < 0.75 ? 1 : -1;
    car(x, z, dx * s, dz * s, chance(F.house.b, 94), chance(F.house.b, 95));
    yield;
  }
  yield;
  // ---- the trees that somebody planted: a row on a square, one in a garden
  // (their kind as in trees3d.js: 0 spruce, 1 pine, 2 oak, 3 birch)
  const plant = (x, z, kind, size, r) => {
    if (!mine(x, z)) return;
    const own = nearRoute(field, x, z, 14, info2).i < 0 ? 99 : info2.d - ROAD_HALF, u = Math.floor(x - t.x0), v = Math.floor(z - t.z0);
    if ((field.roads ? field.roads.edgeAt(x, z, own) : own) < 2.4 || (t.bmask && t.bmask[v * S + u])) return;
    for (const h of field.geo.buildingsIn(t.i, t.j) || []) if (Math.abs(h.cx - x) < 40 && Math.abs(h.cz - z) < 40 && toHouse(h, x, z) < (kind < 2 ? 2.6 : 3.2)) return;
    trees.push([x, z, kind, size, r]);
  };
  for (const B of plan.bare) {
    const L = B.line, b = B.by && B.by.b, id = b ? chance(b, 61) : 0.3;
    if (B.kind !== 'court' || (parking(B) && L[B.b].s - L[B.a].s > 9)) continue;
    // (all of one kind, all of an age)
    const step = 7 + 2.5 * id, size = 0.52 + 0.16 * id, n = Math.floor((L[B.b].s - L[B.a].s - 3) / step);
    for (let q = 0; q <= n; q++) {
      const s = L[B.a].s + 1.5 + (L[B.b].s - L[B.a].s - 3 - n * step) / 2 + q * step, p = between(L, B.a, B.b, s), gap = L.slice(B.a, B.b + 1).reduce((m, o) => (Math.abs(o.s - s) < 2 ? Math.min(m, o.gap) : m), 99);
      if (gap > 6.5) plant(p.x + p.nx * 2.3, p.z + p.nz * 2.3, 2, size * (0.92 + 0.16 * hash(q, id * 9)), hash(q, id * 7, 2));
      if (gap > 15) plant(p.x + p.nx * 10, p.z + p.nz * 10, 2, size * (0.92 + 0.16 * hash(q, id * 5)), hash(q, id * 3, 2));
    }
    yield;
  }
  for (const F of plan.fronts) {
    const L = F.line, b = F.house.b, r = chance(b, 101), span = Math.min(L[F.b].s, F.s1) - Math.max(L[F.a].s, F.s0);
    if (F.small || F.house.own === 3 || r > 0.62 || span < 9) continue;
    // (on the side that is not the way of the car)
    const mid = (F.s0 + F.s1) / 2, side = F.gate == null ? (r < 0.31 ? -1 : 1) : F.gate > mid ? -1 : 1, p = between(L, F.a, F.b, clamp(mid + side * span * (0.24 + 0.14 * chance(b, 102)), L[F.a].s, L[F.b].s)), o = 3 + 3.5 * chance(b, 103), k = chance(b, 104);
    const kind = k < 0.4 ? 2 : k < 0.72 ? 3 : k < 0.9 ? 0 : 1;
    plant(p.x + p.nx * o, p.z + p.nz * o, kind, (kind === 2 ? 0.36 : 0.44) + 0.22 * chance(b, 105), r);
    if (span > 26 && F.house.own === 1) plant(p.x + p.nx * o - p.nz * side * 9, p.z + p.nz * o + p.nx * side * 9, kind, 0.5, 1 - r);
  }
  yield;
  // ---- beside the doors: a slab, pots, a bench under the window
  const W1 = walkLevels(field.route);
  for (const h of field.geo.buildingsIn(t.i, t.j) || []) {
    const D = h.door, r = chance(h, 81), own = owner(h);
    if (!D || own < 1 || own === 3 || nearRoute(field, D.x, D.z, 30, info2).i < 0) continue;
    const p = (d, o) => {
      const x = D.x + D.nz * d + D.nx * o, z = D.z - D.nx * d + D.nz * o;
      return { x, z, y: ground(x, z), dx: D.nz, dz: -D.nx, nx: -D.nx, nz: -D.nz, s: h.cx };
    }, free = (q) => (field.roads ? field.roads.edgeAt(q.x, q.z, nearRoute(field, q.x, q.z, 12, info2).i < 0 ? 99 : info2.d - ROAD_HALF) : 9) > 0.9 && !(W1 && info2.i >= 0 && info2.d < ROAD_HALF + 4 && (info2.side > 0 ? W1.right : W1.left)[info2.i] > 0.3);
    const foot = p(0, 0.55);
    if (!free(foot)) continue;
    if (D.drop < 0.1) A.box(X(foot.x), foot.y - 0.12, Z(foot.z), foot.dx, foot.dz, 1.5, 1.05, 0.17, 'slab', [1, 0.98, 0.92], { u: r * 3 });
    if (D.drop > 0.9 || own === 1) continue;
    const e = chance(h, 82) < 0.5 ? -1 : 1;
    if (r < 0.42) for (const k of r < 0.24 ? [-1, 1] : [e]) things.pot(p(k * 1.02, 0.32), chance(h, 83));
    if (r > 0.3 && r < 0.55) {
      const q = p(-e * 2.1, 0.42);
      if (free(q)) things.bench(q, one(WOODS, chance(h, 84)));
    }
    yield;
  }
  // ---- along the route, in a village: at the same metres each time
  const r = field.route, W = walkLevels(r), urban = urbanPoints(r, field.geo), near = {}, gates = [];
  for (const F of plan.fronts) if (F.gate != null) {
    let k = F.a;
    while (k + 1 < F.b && F.line[k + 1].s < F.gate) k++;
    gates.push({ x: F.line[k].x, z: F.line[k].z, w: F.wide / 2 });
  }
  const walls = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of field.geo.buildingsIn(t.i + a, t.j + b) || []) if (h.cx > t.x0 - 25 && h.cx < t.x0 + S + 25 && h.cz > t.z0 - 25 && h.cz < t.z0 + S + 25 && isBuilt(h, field)) walls.push(h);
  // s metres along it, on one side (e), d metres from its asphalt (or a
  // function of the width of the pavement); null where nothing can stand
  const beside = (s, e, d, clear = 0.3) => {
    const q = s / r.ds, i = Math.floor(q), k = q - i;
    // (nor by the arches of the start and of the finish)
    if (s < 14 || s > (r.n - 1) * r.ds - 30 || !urban[i]) return null;
    const x0 = mix(r.x[i], r.x[i + 1], k), z0 = mix(r.z[i], r.z[i + 1], k);
    if (x0 < t.x0 - 8 || z0 < t.z0 - 8 || x0 > t.x0 + S + 8 || z0 > t.z0 + S + 8) return null;
    const up = W && Math.min((e > 0 ? W.right : W.left)[i], (e > 0 ? W.right : W.left)[i + 1]), wide = W && up > 0.97 ? Math.min((e > 0 ? W.wideRight : W.wideLeft)[i], (e > 0 ? W.wideRight : W.wideLeft)[i + 1]) : 0;
    const o = typeof d === 'function' ? d(wide) : d;
    if (o == null || (up > 0 && !wide)) return null;
    if (e > 0 && r.stops) { const h = ROAD_HALF + widerAt(r, s) + o; if (nearSignal(r, x0 - mix(r.tz[i], r.tz[i + 1], k) * h, z0 + mix(r.tx[i], r.tx[i + 1], k) * h, 1.6)) return null; }
    const tx = mix(r.tx[i], r.tx[i + 1], k), tz = mix(r.tz[i], r.tz[i + 1], k), l = Math.hypot(tx, tz) || 1, nx = (-tz / l) * e, nz = (tx / l) * e, half = ROAD_HALF + widerAt(r, s), x = x0 + nx * (half + o), z = z0 + nz * (half + o);
    const own = nearRoute(field, x, z, 12, near).d - ROAD_HALF;
    if (!mine(x, z) || own < Math.min(0.25, o - 0.05)) return null;
    // (nor in the rounded corner of a crossing)
    if (field.roads && (field.roads.edgeAt(x, z, 99) < clear + 0.25 || field.roads.edgeAt(x, z, own) < Math.min(clear + 0.25, o - 0.06))) return null;
    for (const g of gates) if (g && Math.hypot(g.x - x, g.z - z) < g.w + clear + 0.5) return null;
    for (const h of walls) if (Math.abs(h.cx - x) < 40 && Math.abs(h.cz - z) < 40 && toHouse(h, x, z) < clear) return null;
    return { x, z, y: wide ? mix(r.y[i], r.y[i + 1], k) + 0.2 : ground(x, z), dx: -nz, dz: nx, nx, nz, s, wide };
  };
  const every = function* (step, seed, f) {
    for (let k = 0, n = Math.floor((r.n * r.ds) / step); k < n; k++) {
      const s = (k + 0.5) * step, i = Math.floor(s / r.ds);
      if (r.x[i] < t.x0 - 30 || r.z[i] < t.z0 - 30 || r.x[i] > t.x0 + S + 30 || r.z[i] > t.z0 + S + 30) continue;
      f(s + (hash(k, seed, 1) - 0.5) * step * 0.25, hash(k, seed, 2), hash(k, seed, 3), k);
      yield;
    }
    yield;
  };
  const sideOf = (s, seed) => (hash(Math.floor(s / 700), seed) < 0.5 ? -1 : 1);
  // (of one kind for a street: an arm, a lantern, a ball, a pole of wood in the
  // hamlets. On a narrow pavement against its far side, or on the wall that
  // stands there; without one, behind the grass)
  yield* every(34, 11, (s) => {
    const e = sideOf(s, 1), i = Math.floor(s / r.ds), k = hash(Math.floor(s / 1100), 9), city = field.roads ? field.roads.townAt(r.x[i], r.z[i]) : 0.5;
    const at0 = W && W.wall[e > 0 ? 1 : 0][i] ? beside(s, e, (w) => (w && w < 3.4 ? w - 0.35 : null), -0.9) : null;
    if (at0) {
      const own = walls.find((h) => Math.abs(h.cx - at0.x) < 40 && Math.abs(h.cz - at0.z) < 40 && [-0.4, 0, 0.4].every((q) => toHouse(h, at0.x + at0.dx * q + at0.nx * 0.3, at0.z + at0.dz * q + at0.nz * 0.3) === 0 && toHouse(h, at0.x + at0.dx * q - at0.nx * 0.3, at0.z + at0.dz * q - at0.nz * 0.3) > 0));
      if (own && (own.wall > 0 ? own.wall : 6.5) > 4.9) {
        // (the wall itself, to the centimetre)
        const off = toHouse(own, at0.x - at0.nx * 0.3, at0.z - at0.nz * 0.3) - 0.3;
        A.small = false;
        things.lamp({ ...at0, x: at0.x + at0.nx * off, z: at0.z + at0.nz * off, high: Math.min(4.9, (own.wall > 0 ? own.wall : 6.5) - 0.6) }, k < 0.5 ? 'wall' : 'wall2');
        A.small = true;
        return;
      }
    }
    const p = beside(s, e, (w) => (w > 2.4 ? 0.6 : w ? w - 0.28 : 2.2), 0.3);
    if (!p) return;
    A.small = false;
    things.lamp(p, city > 0.55 ? (k < 0.42 ? 'post' : k < 0.6 ? 'globe' : '') : k < 0.3 ? 'post' : k < 0.72 ? 'wood' : '');
    A.small = true;
  });
  yield* every(46, 23, (s, a, b) => {
    const e = a < 0.5 ? -1 : 1, p = beside(s, e, (w) => (w > 2.2 ? w - 0.72 : null), 0.2);
    if (!p) return;
    things.bench(p);
    const q = beside(s + 1.6, e, (w) => (w > 2.2 ? w - 0.7 : null), 0.2);
    if (q && b < 0.6) things.litter(q);
  });
  yield* every(13, 37, (s, a, b) => {
    if (b > 0.5) return;
    const p = beside(s, a < 0.5 ? -1 : 1, (w) => (w > 2.6 ? 0.62 : w > 1.75 ? w - 0.64 : null), 0.22);
    if (p) things[b < 0.32 ? 'planter' : 'pot'](p, a);
  });
  yield* every(190, 41, (s, a, b) => {
    const p = beside(s, a < 0.5 ? -1 : 1, (w) => (w ? 0.5 : 1.9), 0.3);
    if (p) things[b < 0.45 ? 'hydrant' : 'cabinet'](p, a);
  });
  // against the walls that stand by the road: what climbs there, and weeds
  for (const h of walls) {
    const P = h.pts, n = P.length, own = owner(h);
    if (own !== 2 || nearRoute(field, h.cx, h.cz, 26, near).i < 0) continue;
    let turn = 0;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) turn += P[j] * P[i + 1] - P[i] * P[j + 1];
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      // (the inside on the side of n)
      const a = turn > 0 ? j : i, b = turn > 0 ? i : j, L = Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1]);
      if (L < 4) continue;
      const dx = (P[b] - P[a]) / L, dz = (P[b + 1] - P[a + 1]) / L, nx = -dz, nz = dx, mx = (P[a] + P[b]) / 2, mz = (P[a + 1] + P[b + 1]) / 2, k = nearRoute(field, mx, mz, 14, near);
      if (k.i < 1 || !urban[k.i] || k.d < 4.4 || k.d > 11 || (mx - r.x[k.i]) * nx + (mz - r.z[k.i]) * nz < k.d * 0.75) continue;
      const lane = (W && (k.side > 0 ? W.right : W.left)[k.i]) > 0.97, y0 = r.y[k.i] + 0.2, foot = (q) => {
        const x = P[a] + dx * q, z = P[a + 1] + dz * q;
        return { x, z, y: lane ? mix(r.y[k.i], r.y[k.i + 1], 0.5) + 0.2 + ((x - mx) * r.tx[k.i] + (z - mz) * r.tz[k.i]) * ((r.y[k.i + 1] - r.y[k.i]) / r.ds) : ground(x - nx * 0.1, z - nz * 0.1), dx, dz, nx, nz, s: q, at: q, end: 9, in: mine(x, z) };
      };
      const c = chance(h, 200 + i);
      if (c < 0.3) {
        const p = foot(chance(h, 230 + i) < 0.5 ? 0.62 : L - 0.62);
        if (p.in && nearRoute(field, p.x, p.z, 14, info2).d > ROAD_HALF + 0.9 && !(field.roads && field.roads.edgeAt(p.x, p.z, info2.d - ROAD_HALF) < 0.8)) things.climber(p, Math.min(h.wall > 0 ? h.wall - 0.6 : 4, 2.3 + 2.6 * chance(h, 260 + i)), 0.5 + 0.3 * c, c < 0.12 ? 'privet' : 'laurel', c < 0.2 ? GREENS[0] : one(GREENS, c * 3.3), c < 0.15 ? one(FLOWERS, c * 6.6) : null);
      }
    }
    yield;
  }
  // Tall grass and weeds against a wall, in tufts: a card along it, often one
  // across that looks at who comes (way: where the route goes).
  const tufts = (row, kind, id, way) => {
    const T = tall('weeds'), shade = 0.84 + 0.26 * hash(id, 3), n = row.length - 1;
    C.small = true;
    // (what grows at a place, and how high; between slabs only here and there)
    const isGrass = (q) => hash(id, q, 11) < (kind ? 0.55 : 0.86), on = (q) => q >= 0 && q < n && !(row[q].paved && hash(id, q, 91) < 0.45);
    const size = (q) => (isGrass(q) ? (0.6 + 1.1 * hash(id, q, 23) ** 2) * PLANTS[kind][1] : 0.65 + 0.6 * hash(id, q, 23)) * (row[q].paved ? 0.5 : 1) * (q === 0 || q === n - 1 ? 0.7 : 1), top = (q) => size(q) * (isGrass(q) ? 1 : 0.48);
    for (let q = 0; q < n; q++) {
      if (!on(q)) continue;
      const a = row[q], b = row[q + 1], e = hash(id, q, 37), grass = isGrass(q), dry = hash(id, q, 51) < 0.3;
      // (tall grass lies between 1.7 and 3.1 m in the picture; lower at the ends)
      const h = size(q), u = grass ? 1.72 + 0.7 * e : 3.15 + 1.6 * e;
      const c = dry ? [shade * 1.24, shade * 1.07, shade * 0.8] : [shade, shade, shade];
      // (broad leaves: without the flowers above them, whose thin stalks are lost
      // from some metres away)
      const H = grass ? T : 0.48 * T;
      // (from a place to another one, its top moved by l)
      // (ends: how high there, of its own height: no straight cut where none follows)
      const card = (x0, y0, z0, x1, y1, z1, lx, lz, k, u0, ends) => {
        const tx = x1 - x0, tz = z1 - z0, w = Math.hypot(tx, tz);
        let i = null;
        for (const [s, f] of [[0, ends[0]], ...(ends[0] < 0.5 ? [[0.34, 1]] : []), ...(ends[1] < 0.5 ? [[0.62, 0.94]] : []), [1, ends[1]]]) {
          const two = [0, 1].map((up) => C.put(X(x0 + tx * s + lx * up * f), y0 + (y1 - y0) * s - 0.04 + up * H * k * f, Z(z0 + tz * s + lz * up * f), (-tz / w) * 0.35, 0.95, (tx / w) * 0.35, tx, 0, tz, 1, (u0 + (s * w) / k) / BAND, at('weeds', up * H), c, 0.6 + 0.5 * up));
          if (i) C.quad(i[0], two[0], two[1], i[1]);
          i = two;
        }
      };
      const end = (j) => (on(j) ? Math.max(0.5, (top(j) + top(q)) / (2 * top(q))) : 0.22);
      const { nx, nz, dx, dz } = a, o = -0.03, lean = -0.1 * h;
      card(a.x - dx * 0.1 + nx * o, a.y, a.z - dz * 0.1 + nz * o, b.x + dx * 0.1 + nx * o, b.y, b.z + dz * 0.1 + nz * o, nx * lean, nz * lean, h, u, [end(q - 1), end(q + 1)]);
      if (hash(id, q, 63) > 0.72) continue;
      const g = (hash(id, q, 71) - 0.5) * 1.3, tx = -nx * 0.8 + dx * g, tz = -nz * 0.8 + dz * g, l = (0.34 + 0.3 * e) * Math.min(1.2, 0.5 + 0.5 * h), x = a.x + dx * 0.3, z = a.z + dz * 0.3, x1 = x + tx * l, z1 = z + tz * l, y1 = Math.max(ground(x1, z1), a.y - 0.08);
      if (-tz * way[0] + tx * way[1] < 0) card(x, a.y, z, x1, y1, z1, 0, 0, h * 0.85, u + 0.4, [0.8, 0.2]);
      else card(x1, y1, z1, x, a.y, z, 0, 0, h * 0.85, u + 0.4, [0.2, 0.8]);
    }
    C.small = false;
  };
  // along the walls of the houses: weeds and tall grass, in groups, not before
  // the doors (what lies there: see footing.js)
  for (const h of walls) {
    // (those of this tile: whether what lies there is known for the others depends on who was built first)
    if (!h.feet || Math.floor(h.cx / S) !== t.i || Math.floor(h.cz / S) !== t.j || field.height(h.cx, h.cz, info) === undefined || info.d > 60) continue;
    const P = h.pts, n = P.length;
    let turn = 0;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) turn += P[j] * P[i + 1] - P[i] * P[j + 1];
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const a = turn > 0 ? i : j, b = turn > 0 ? j : i, L = Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1]);
      if (L < 0.8) continue;
      // (out of the house: -nx, -nz)
      const dx = (P[b] - P[a]) / L, dz = (P[b + 1] - P[a + 1]) / L, nx = dz, nz = -dx, kind = footAt(h, -nx, -nz), share = PLANTS[kind][0], id = Math.round(P[a] * 3 + P[a + 1] * 7);
      if (h.shopSides && h.shopSides.some((s) => s[0] * nx + s[1] * nz < -0.9)) continue;
      // (not on a wall that turns its back to the route)
      const mx = P[a] + dx * L / 2, mz = P[a + 1] + dz * L / 2, m0 = nearRoute(field, mx, mz, 70, near).d;
      if (near.i < 0) continue;
      const way = [r.x[near.i + 1] - r.x[near.i], r.z[near.i + 1] - r.z[near.i]];
      if (nearRoute(field, mx - nx * 2, mz - nz * 2, 70, near).d > m0 + 1.3) continue;
      const alone = kind >= HARD;
      let row = [];
      const done = () => {
        tufts(row, kind, id, way);
        row = [];
      };
      if (alone) for (let q = 0.12 + 0.3 * hash(id, 81), k = 0; q < L - 0.3; k++) {
        const w = 0.24 + 0.34 * hash(id, k, 83), two = [q, q + w].map((s) => ({ x: P[a] + dx * s, z: P[a + 1] + dz * s, dx, dz, nx, nz, s }));
        if (two.every((p) => mine(p.x, p.z) && !(h.gaps || []).some((g) => Math.hypot(g[0] - p.x, g[1] - p.z) < g[2] + 0.35))) {
          for (const p of two) {
            const low = ground(p.x - nx * 0.1, p.z - nz * 0.1);
            p.y = Math.max(low, info.d < 13 ? streetAt(field, p.x - nx * 0.3, p.z - nz * 0.3, info2) : -1e9);
            p.paved = p.y > low + 0.05;
          }
          if (info.d > ROAD_HALF + 0.5) tufts(two, kind, id + k * 7, way);
        }
        // (the last one near the other corner)
        const next = q + 2 + 4 * hash(id, k, 87);
        q = next > L - 0.3 && q < L - 1.4 ? L - 0.31 - 0.3 * hash(id, k, 89) : next;
      }
      for (let q = 0, step = 0.6; !alone && q <= L; q += step) {
        const x = P[a] + dx * q, z = P[a + 1] + dz * q;
        if (0.5 + 0.5 * uneven(q * 1.3, id + 5) > share + 0.02 || !mine(x, z) || (h.gaps || []).some((g) => Math.hypot(g[0] - x, g[1] - z) < g[2] + 0.35)) {
          done();
          continue;
        }
        const low = ground(x - nx * 0.1, z - nz * 0.1), y = Math.max(low, info.d < 13 ? streetAt(field, x - nx * 0.3, z - nz * 0.3, info2) : -1e9);
        if (info.d < ROAD_HALF + 0.5) {
          done();
          continue;
        }
        // (none where a pavement runs up to the wall, moss lies there, see pavement.js: so low, a card was
        // but a flat green stain on the wall)
        const at = W ? nearRoute(field, x, z, 14, info2) : null, right = at && at.side > 0;
        if (at && at.i >= 0 && (right ? W.right : W.left)[at.i] > 0.2 && (W.wall[right ? 1 : 0][at.i] || W.wall[right ? 1 : 0][at.i + 1]) && at.d - ROAD_HALF < Math.max((right ? W.wideRight : W.wideLeft)[at.i], (right ? W.wideRight : W.wideLeft)[at.i + 1]) + 0.3) {
          done();
          continue;
        }
        if (at && at.i >= 0 && at.d < 12) (globalThis.LENS = globalThis.LENS || []).push([at.i, at.side, at.d - ROAD_HALF, W.left[at.i], W.right[at.i], W.wideLeft[at.i], W.wideRight[at.i], W.wall[0][at.i], W.wall[1][at.i], W.wall[1][at.i + 1], y - low, y - r.y[at.i], x, z, kind].map((v) => +v.toFixed(2)));
        row.push({ x, z, y, dx, dz, nx, nz, s: q, paved: y > low + 0.05 });
      }
      done();
    }
    yield;
  }
  // Weeds in the gutter, and behind the pavement where no wall stands: its
  // lines are not drawn with a ruler
  if (W) for (const [e, up, wide, wall1] of [[-1, W.left, W.wideLeft, W.wall[0]], [1, W.right, W.wideRight, W.wall[1]]]) {
    let rows = [[], []];
    const lay = () => {
      for (const [k, row] of rows.entries()) if (row.length > 2) {
        if (e > 0) row.reverse();
        weeds(row, 0, k ? 0.3 : 0.12, -1, 11 + k);
      }
      rows = [[], []];
    };
    for (let i = 0; i + 1 < r.n; i++) {
      if (up[i] < 0.97 || up[i + 1] < 0.97 || r.x[i] < t.x0 - 8 || r.z[i] < t.z0 - 8 || r.x[i] > t.x0 + S + 8 || r.z[i] > t.z0 + S + 8) {
        lay();
        continue;
      }
      for (let q = 0; q < r.ds - 0.01; q += r.ds / 5) {
        const k = q / r.ds, tx = mix(r.tx[i], r.tx[i + 1], k), tz = mix(r.tz[i], r.tz[i + 1], k), l = Math.hypot(tx, tz) || 1, nx = (-tz / l) * e, nz = (tx / l) * e, y = mix(r.y[i], r.y[i + 1], k), w = mix(wide[i], wide[i + 1], k) - (wall1[i] ? 0.36 : -0.02), half = ROAD_HALF + widerAt(r, i * r.ds + q);
        [0, w].forEach((o, n) => {
          const x = mix(r.x[i], r.x[i + 1], k) + nx * (half + o), z = mix(r.z[i], r.z[i + 1], k) + nz * (half + o);
          rows[n].push({ x, z, y: y + (n ? 0.2 : 0.06), dx: -nz, dz: nx, nx, nz, s: i * r.ds + q, in: mine(x, z) && !(n && wall1[i]) && !(field.roads && field.roads.edgeAt(x, z, 99) < 0.1) });
        });
      }
      if (i % 40 === 39) lay();
    }
    lay();
    yield;
  }
  // (posts at the ends of a pavement, where a road joins)
  if (W) for (const [e, up] of [[-1, W.left], [1, W.right]]) for (let i = 2; i < r.n - 2; i++) {
    if (up[i] < 0.99 || (up[i - 1] >= 0.99 && up[i + 1] >= 0.99) || hash(i, e, 7) > 0.5) continue;
    const way = up[i - 1] < 0.99 ? 1 : -1;
    for (let k = 0; k < 4; k++) {
      const p = beside((i + 0.02) * r.ds + way * (0.3 + k * 1.5), e, 0.36, 0.15);
      if (p) things.post(p);
    }
  }
  return { solid: A, cut: C, marks, posts, trees, cars: parked };
}

// ------------------------------------------------------------- the ground ---
const LAWNS = [[96, 112, 61], [104, 117, 66], [89, 105, 58], [116, 118, 70], [100, 110, 64]];
const GRAVELS = [[160, 149, 130], [150, 140, 121], [168, 158, 139], [147, 136, 118]];
const HARDS = [[150, 149, 150], [160, 159, 160], [142, 141, 142]];

// The gardens on the photo of the tile, before it is laid on the ground (ctx:
// C x C pixels, the tile and hx metres more on each side): a lawn behind each
// front line, a way from the gate to the house, gravel or slabs along its
// walls. Its alpha says how much it is paved (0.5: all of it), its hue whether
// that is gravel (see ground.js). (a job)
export function* paintYards(ctx, C, t, S, hx, plan, field) {
  const k = C / (S + 2 * hx), X = (x) => (x - t.x0 + hx) * k, Z = (z) => (z - t.z0 + hx) * k, css = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
  const near = (x, z, m) => x > t.x0 - m && x < t.x0 + S + m && z > t.z0 - m && z < t.z0 + S + m;
  // (does it reach the tile? m: how far it goes from its points, x(q) and z(q))
  const falls = (a, b, x, z, m) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let q = a; q <= b; q++) {
      x0 = Math.min(x0, x(q));
      x1 = Math.max(x1, x(q));
      z0 = Math.min(z0, z(q));
      z1 = Math.max(z1, z(q));
    }
    return x1 > t.x0 - m && x0 < t.x0 + S + m && z1 > t.z0 - m && z0 < t.z0 + S + m;
  };
  // (along a line: 21 m inwards at most, see below)
  const seen = (L, a, b) => falls(a, b, (q) => L[q].x, (q) => L[q].z, 24);
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  // a line w metres wide, with soft edges; hard: paved
  const stroke = (path, w, c, hard) => {
    for (const [more, a] of [[0.9, 0.4], [0.45, 0.6], [0, 1]]) {
      ctx.lineWidth = Math.max(1, (w + more) * k);
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = css(c, a);
      ctx.stroke(path);
    }
    if (!hard) return;
    ctx.globalCompositeOperation = 'destination-out';
    for (const [more, a] of [[0.5, 0.16], [0, 0.42]]) {
      ctx.lineWidth = Math.max(1, (w + more) * k);
      ctx.strokeStyle = `rgba(0,0,0,${a})`;
      ctx.stroke(path);
    }
  };
  // (metres to the asphalt)
  const R = {}, edge = (x, z) => {
    nearRoute(field, x, z, 14, R);
    const own = R.i < 0 ? 99 : R.d - ROAD_HALF;
    return field.roads ? field.roads.edgeAt(x, z, own) : own;
  };
  // (in the same order on the tile beside: they overlap)
  const here = (F) => near(F.line[F.a].x, F.line[F.a].z, 60) || near(F.line[F.b].x, F.line[F.b].z, 60);
  const some = plan.fronts.filter(here).sort((F, G) => F.house.b.cx - G.house.b.cx || F.house.b.cz - G.house.b.cz || F.ref - G.ref);
  // one ground, with a soft edge; hard: paved
  const lay = (path, c, hard) => {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = css(c, 0.94);
    ctx.fill(path);
    ctx.strokeStyle = css(c, 0.5);
    ctx.lineWidth = 1.1 * k;
    ctx.stroke(path);
    if (!hard) return;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.47)';
    ctx.fill(path);
  };
  // from the points a..b of a line inwards, as deep as most(p)
  const zone = (L, a, b, most) => {
    const path = new Path2D(), inner = [];
    for (let q = a; q <= b; q++) {
      // (at a corner: not over the road on the other side)
      const p = L[q], far = most(p), e = edge(p.x, p.z) - 0.4;
      let d = 0.6;
      while (d < far && edge(p.x + p.nx * (d + 1.2), p.z + p.nz * (d + 1.2)) > e) d += 1.2;
      path[q === a ? 'moveTo' : 'lineTo'](X(p.x + p.nx * 0.2), Z(p.z + p.nz * 0.2));
      inner.push([p.x + p.nx * d, p.z + p.nz * d]);
    }
    for (const [x, z] of inner.reverse()) path.lineTo(X(x), Z(z));
    path.closePath();
    return path;
  };
  // between the asphalt and the points a..b of a line, where there is no pavement
  const strip = (L, a, b, c, hard) => {
    for (let q = a; q < b; ) {
      while (q < b && L[q].walk) q++;
      let e = q;
      while (e < b && !L[e + 1].walk) e++;
      if (e > q) {
        const path = new Path2D(), back = [];
        for (let n = q; n <= e; n++) {
          const p = L[n], o = Math.min(4.2, edge(p.x, p.z) + 1.2);
          path[n === q ? 'moveTo' : 'lineTo'](X(p.x - p.nx * o), Z(p.z - p.nz * o));
          back.push([p.x + p.nx * 0.5, p.z + p.nz * 0.5]);
        }
        for (const [x, z] of back.reverse()) path.lineTo(X(x), Z(z));
        path.closePath();
        lay(path, c, hard);
      }
      q = e + 1;
    }
  };
  // The side of a street: grass most often, gravel, or a hard ground, the same
  // for a hundred metres or so
  const verge = (p, b) => {
    const r = b && chance(b, 51) < 0.25 ? chance(b, 52) : hash(Math.floor(p.x / 110), Math.floor(p.z / 110), 5), n = b ? chance(b, 53) : r;
    // (in the middle of a town: grass, or a hard ground)
    if (field.roads && field.roads.townAt(p.x, p.z) > 0.6) return r < 0.4 ? [one(LAWNS, n), false] : [one(HARDS, n), true];
    return r < 0.64 ? [one(LAWNS, n), false] : r < 0.86 ? [one(GRAVELS, n), true] : [one(HARDS, n), true];
  };
  // (a house that is not built leaves its roof on the photo: grass)
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of field.geo.buildingsIn(t.i + a, t.j + b) || []) {
    if (h.pts.length < 6 || !near(h.cx, h.cz, 60) || isBuilt(h, field)) continue;
    const path = new Path2D(), c = one(LAWNS, chance(h, 34));
    for (let q = 0; q < h.pts.length; q += 2) path[q ? 'lineTo' : 'moveTo'](X(h.pts[q]), Z(h.pts[q + 1]));
    path.closePath();
    lay(path, c, false);
    stroke(path, 3.2, c, false);
  }
  yield;
  for (const B of plan.bare.filter(here).sort((F, G) => F.line[F.a].x - G.line[G.a].x || F.line[F.a].z - G.line[G.a].z)) {
    yield;
    const { line: L, a, b, kind, by } = B, p = L[(a + b) >> 1], n = by ? chance(by.b, 33) : hash(Math.round(p.x / 40), Math.round(p.z / 40), 6);
    if (!seen(L, a, b)) continue;
    if (kind === 'grass') {
      lay(zone(L, a, b, (q) => Math.min(14, q.gap - 1)), one(LAWNS, n), false);
      strip(L, a, b, ...verge(p, null));
      continue;
    }
    const c = one(kind === 'farm' || (by && !hardCourt(B)) ? GRAVELS : HARDS, n);
    if (kind !== 'wall') lay(zone(L, a, b, (q) => clamp(q.gap + 1, 3, 20)), c, true);
    strip(L, a, b, c, true);
  }
  for (const F of some) {
    yield;
    const L = F.line, small = F.small;
    if (!seen(L, F.a, F.b)) continue;
    strip(L, F.a, F.b, ...verge(L[(F.a + F.b) >> 1], F.house.b));
    if (F.house.own === 3) continue;
    // the lawn: from the front line to a little behind the front of the house
    lay(zone(L, F.a, F.b, (p) => clamp(p.gap + 5, 5, 19)), small ? one(chance(F.house.b, 32) < 0.55 ? GRAVELS : HARDS, chance(F.house.b, 33)) : one(LAWNS, chance(F.house.b, 34)), small);
  }
  yield;
  for (const F of some) {
    yield;
    if (F.house.own === 3) continue;
    const P = F.house.b.pts, r = chance(F.house.b, 35), c = r < 0.62 ? one(GRAVELS, chance(F.house.b, 36)) : one(HARDS, chance(F.house.b, 36));
    // along the walls
    const path = new Path2D();
    for (let q = 0; q < P.length; q += 2) path[q ? 'lineTo' : 'moveTo'](X(P[q]), Z(P[q + 1]));
    path.closePath();
    if (falls(0, P.length / 2 - 1, (q) => P[q * 2], (q) => P[q * 2 + 1], 3)) stroke(path, r < 0.35 ? 1.6 : 2.6, c, true);
    if (F.gate == null && (F.house.own !== 1 || F.small)) continue;
    // from the road to the gate, to the house (to the door of flats, over the lawn)
    const { x, z, nx, nz, mx, mz, bx, bz } = drive(F.gate == null ? { ...F, gate: clamp(F.ref, F.line[F.a].s, F.line[F.b].s) } : F), way = new Path2D();
    way.moveTo(X(x - nx * 4), Z(z - nz * 4));
    way.lineTo(X(x + nx * 0.5), Z(z + nz * 0.5));
    way.quadraticCurveTo(X(mx), Z(mz), X(bx), Z(bz));
    stroke(way, F.car ? 2.9 : 1.2, c, true);
  }
  ctx.restore();
}
