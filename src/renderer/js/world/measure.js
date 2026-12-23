// What a picture costs on the graphics card, counted, not timed (a tool of the
// night: it lives in measuring copies of the projects only, see mk.py).
//   shot { time: 1000 }   orders, triangles, points computed, readings, overdraw
//   shot { time: 2000 }   the same, and what each material takes of it
//   shot { time: 3000 }   orders, triangles, points and memory only
import * as THREE from 'three';
import { FINE } from './weather.js';

const P = WebGL2RenderingContext.prototype;
const T = new Map(), B = new Map(), RB = new Map(); // textures, buffers, renderbuffers: bytes
const units = {}, bufs = {}, elements = new Map(), WORK = new WeakMap(), LOC = new WeakMap();
let unit = 0, vao = null, prog = null, rbo = null, NOW = null, ALL = -1, SKIP = false;

// ------------------------------------------------ what is on the card ---
const BPP = {
  [P.RGBA8]: 4, [P.SRGB8_ALPHA8]: 4, [P.RGB8]: 4, [P.RG8]: 2, [P.R8]: 1, [P.RGBA16F]: 8, [P.RGBA32F]: 16, [P.R11F_G11F_B10F]: 4, [P.R16F]: 2, [P.RG16F]: 4, [P.R32F]: 4, [P.RG32F]: 8,
  [P.DEPTH_COMPONENT24]: 4, [P.DEPTH_COMPONENT32F]: 4, [P.DEPTH24_STENCIL8]: 4, [P.DEPTH_COMPONENT16]: 2, [P.R16UI]: 2, [P.R8UI]: 1, [P.RGBA8UI]: 4, [P.RGB10_A2]: 4, [P.RGBA32UI]: 16,
  0x83F0: 0.5, 0x83F1: 0.5, 0x8C4C: 0.5, 0x8C4D: 0.5, 0x8E8C: 1, 0x8E8D: 1, 0x8DBB: 0.5, 0x8DBD: 1,
};
const FMT = { [P.RGBA8]: 'rgba', [P.SRGB8_ALPHA8]: 'srgba', [P.RG8]: 'rg', [P.R8]: 'r', [P.RGBA16F]: 'rgba16f', [P.R11F_G11F_B10F]: 'r11', [P.DEPTH_COMPONENT16]: 'z16', [P.DEPTH_COMPONENT24]: 'z24', [P.DEPTH_COMPONENT32F]: 'z32', 0x8E8C: 'BC7', 0x8E8D: 'BC7s', 0x8DBD: 'BC5' };
const size = (w, h, d, l, f, c) => { let s = 0; for (let i = 0; i < l; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i) * d * (BPP[f] || 4) * c; return s; };
const on = (n, f) => { const o = P[n]; P[n] = function (...a) { f.call(this, a); return o.apply(this, a); }; };
const cur = (t) => units[unit + ':' + (t >= P.TEXTURE_CUBE_MAP_POSITIVE_X && t <= P.TEXTURE_CUBE_MAP_NEGATIVE_Z ? P.TEXTURE_CUBE_MAP : t)];
on('activeTexture', (a) => { unit = a[0]; });
on('bindTexture', (a) => { units[unit + ':' + a[0]] = a[1]; });
on('texStorage2D', (a) => { T.set(cur(a[0]), { b: size(a[3], a[4], 1, a[1], a[2], a[0] === P.TEXTURE_CUBE_MAP ? 6 : 1), w: a[3], h: a[4], d: 0, l: a[1], f: a[2] }); });
on('texStorage3D', (a) => { T.set(cur(a[0]), { b: size(a[3], a[4], a[5], a[1], a[2], 1), w: a[3], h: a[4], d: a[5], l: a[1], f: a[2] }); });
on('texImage2D', (a) => { if (a.length === 9) T.set(cur(a[0]), { b: size(a[3], a[4], 1, 1, a[2], 1), w: a[3], h: a[4], d: 0, l: 1, f: a[2] }); });
on('deleteTexture', (a) => { T.delete(a[0]); });
on('bindRenderbuffer', (a) => { rbo = a[1]; });
on('renderbufferStorage', (a) => { RB.set(rbo, a[2] * a[3] * (BPP[a[1]] || 4)); });
on('renderbufferStorageMultisample', (a) => { RB.set(rbo, a[1] * a[3] * a[4] * (BPP[a[2]] || 4)); });
on('deleteRenderbuffer', (a) => { RB.delete(a[0]); });
on('bindVertexArray', (a) => { vao = a[0]; });
on('bindBuffer', (a) => { bufs[a[0]] = a[1]; if (a[0] === P.ELEMENT_ARRAY_BUFFER) elements.set(vao, a[1]); });
on('deleteBuffer', (a) => { B.delete(a[0]); });
// (points computed for each number of an index: a card keeps the last ones)
const work = (a) => {
  let max = 0, t = 0;
  for (let i = 0; i < a.length; i++) if (a[i] > max) max = a[i];
  const seen = new Int32Array(max + 1).fill(-1e6);
  for (let i = 0; i < a.length; i++) if (t - seen[a[i]] > 32) seen[a[i]] = t++;
  return a.length ? t / a.length : 1;
};
// (the size of each attribute, known when it is sent)
let LASTB = 0;
const SIZE = new WeakMap();
for (const C of [THREE.BufferAttribute, THREE.InterleavedBuffer]) {
  C.prototype.onUploadCallback = function () { SIZE.set(this, LASTB); };
  C.prototype.onUpload = function (f) { this.onUploadCallback = function () { SIZE.set(this, LASTB); f.call(this); }; return this; };
}
on('bufferData', (a) => {
  const b = bufs[a[0]], n = typeof a[1] === 'number' ? a[1] : a[1] ? a[1].byteLength : 0;
  B.set(b, n);
  LASTB = n;
  if (a[0] === P.ELEMENT_ARRAY_BUFFER && a[1] && a[1].length) WORK.set(b, work(a[1]));
});
on('useProgram', (a) => { prog = a[0]; });

// ------------------------------------------------ the orders ---
const drew = (gl, mode, n, k, inst) => {
  if (ALL >= 0 && prog) {
    let l = LOC.get(prog);
    if (l === undefined) LOC.set(prog, (l = gl.getUniformLocation(prog, 'uAll')));
    if (l) gl.uniform1f(l, ALL);
  }
  if (!NOW) return;
  NOW.calls++;
  NOW.tris += (mode === P.TRIANGLES ? n / 3 : mode === P.TRIANGLE_STRIP ? n - 2 : 0) * inst;
  NOW.pts += n * k * inst;
};
const share = () => { const w = WORK.get(elements.get(vao)); return w === undefined ? 0.6 : w; };
const order = (n, f) => { const o = P[n]; P[n] = function (...a) { f.call(this, a); if (!SKIP) o.apply(this, a); }; }; // (SKIP: counted, not drawn)
order('drawElements', function (a) { drew(this, a[0], a[1], share(), 1); });
order('drawElementsInstanced', function (a) { drew(this, a[0], a[1], share(), a[4]); });
order('drawRangeElements', function (a) { drew(this, a[0], a[3], share(), 1); });
order('drawArrays', function (a) { drew(this, a[0], a[2], 1, 1); });
order('drawArraysInstanced', function (a) { drew(this, a[0], a[2], 1, a[3]); });

// ------------------------------------------------ the counting materials ---
const WORDS = ['texture2DGradEXT', 'textureGrad', 'texture2DLodEXT', 'textureLod', 'texture2D', 'textureCube', 'texelFetch', 'texture'];
const NAME = { texture2DGradEXT: 'c_g', textureGrad: 'c_g', texture2DLodEXT: 'c_l', textureLod: 'c_l', texture2D: 'c_2', textureCube: 'c_t', texelFetch: 'c_f', texture: 'c_t' };
const HEAD = `
uniform float uAll; // (1: only what is thrown away counts)
float _rd = 0.0;
vec4 c_2(sampler2D s, vec2 u) { _rd += 1.0; return texture(s, u); }
vec4 c_2(sampler2D s, vec2 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 c_t(sampler2D s, vec2 u) { _rd += 1.0; return texture(s, u); }
vec4 c_t(sampler2D s, vec2 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 c_t(mediump sampler2DArray s, vec3 u) { _rd += 1.0; return texture(s, u); }
vec4 c_t(mediump sampler2DArray s, vec3 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 c_t(samplerCube s, vec3 u) { _rd += 1.0; return texture(s, u); }
vec4 c_t(samplerCube s, vec3 u, float b) { _rd += 1.0; return texture(s, u, b); }
float c_t(mediump sampler2DShadow s, vec3 u) { _rd += 1.0; return texture(s, u); }
float c_t(mediump sampler2DShadow s, vec3 u, float b) { _rd += 1.0; return texture(s, u); }
vec4 c_g(sampler2D s, vec2 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
vec4 c_g(mediump sampler2DArray s, vec3 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
float c_g(mediump sampler2DShadow s, vec3 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
vec4 c_l(sampler2D s, vec2 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 c_l(mediump sampler2DArray s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 c_l(samplerCube s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
float c_l(mediump sampler2DShadow s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 c_f(highp sampler2D s, ivec2 u, int l) { _rd += 1.0; return texelFetch(s, u, l); }
vec4 c_f(mediump sampler2DArray s, ivec3 u, int l) { _rd += 1.0; return texelFetch(s, u, l); }
`;
const OUT = 'gl_FragColor = uAll > 0.5 ? vec4(0.0) : vec4(_rd, 1.0, 0.0, 1.0);';
const LINES = {}; // (name of a material: how long its program is)
function counting(m) {
  if (m.userData.counted) return;
  m.userData.counted = true;
  const old = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = function (sh, r) {
    old.call(this, sh, r);
    const open = (f) => f.replace(/#include <([\w_/]+)>/g, (a, n) => THREE.ShaderChunk[n] || a);
    let f = open(open(open(sh.fragmentShader)));
    for (const w of WORDS) f = f.replace(new RegExp(`(^|[^\\w@])${w}(\\s*\\()`, 'g'), (a, b, c) => b + '@' + NAME[w] + c);
    f = f.replace(/@/g, '');
    const k = f.lastIndexOf('}'), at = f.search(/void\s+main\s*\(/);
    let body = f.slice(at, k);
    body = body.replace(/\breturn\s*;/g, `{ ${OUT} return; }`).replace(/\bdiscard\s*;/g, '{ if (uAll > 0.5) { gl_FragColor = vec4(_rd, 0.0, 1.0, 1.0); return; } discard; }');
    sh.fragmentShader = HEAD + f.slice(0, at) + body + '\n ' + OUT + '\n' + f.slice(k);
  };
  m.customProgramCacheKey = () => key + '|count';
  m.needsUpdate = true;
}

// (the bench cuts long lines: in pieces)
const say = (name, o) => {
  const s = JSON.stringify(o), n = Math.ceil(s.length / 1300);
  for (let i = 0; i < n; i++) console.log(`##${name} ${i + 1}/${n} ${s.slice(i * 1300, (i + 1) * 1300)}`);
};
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100, MB = (b) => r1(b / 1048576);
export const tagOf = (m) => {
  if (m.userData && m.userData.tag) return m.userData.tag;
  const k = typeof m.customProgramCacheKey === 'function' && Object.hasOwn(m, 'customProgramCacheKey') ? m.customProgramCacheKey() : '';
  const a = /\|cloudsv(\w*)/.exec(k) || /\|breeze(\w*)/.exec(k);
  return a && a[1] ? a[1].replace(/L$/, '') : '';
};

export function measure(W, basic) {
  if (!(W.time >= 1000)) return basic;
  const t0 = performance.now(), what = Math.floor(W.time / 1000), secs = (W.time % 1000) || 1.5, R = W.renderer, pipe = W.pipe, land = W.two ? W.two.land : W.camera, X = W.terrain;
  W.time = 100;
  const inside = (o, g) => { if (g) for (; o; o = o.parent) if (o === g) return true; return false; };
  const far = X.far && (X.far.group || X.far.mesh);
  const groups = [['cycliste', W.rider], ['arbres proches', X.near && X.near.group], ['arbres images', X.crowd && X.crowd.group], ['herbe', W.meadow && W.meadow.group], ['route', W.road.group], ['mobilier', W.props.group], ['lointain', far], ['oiseaux', W.birds && W.birds.group], ['eau', W.water && W.water.group]];
  const nameOf = (m, o) => tagOf(m) || m.name || (o && o.name) || m.type;
  const whoOf = (o, m) => {
    for (const [n, g] of groups) if (inside(o, g)) return n;
    const own = Array.isArray(o.material) ? o.material[0] : o.material || m;
    return 'tuile ' + (o.isInstancedMesh ? 'i ' : '') + nameOf(own, o) + (o.name && nameOf(own, null) !== o.name ? ' ' + o.name : '');
  };
  const views = W.landShade ? W.landShade.views : [];
  const passOf = (c) => {
    if (c === land || c === W.camera) return 'image';
    if (c === W.sun.shadow.camera) return 'ombre';
    if (W.sunFar && c === W.sunFar.shadow.camera) return 'ombreLoin';
    if (W.two && c === W.two.eye) return 'cycliste';
    if (W.two && c === W.two.sunEye) return 'ombreCycliste';
    if (pipe && c === pipe.cam) return 'ecran';
    const v = views.findIndex((o) => o.cam === c);
    if (v >= 0) return views.length > 1 ? (v ? 'ombreLarge' : 'ombreNette') : 'ombreLoin';
    return c.isPerspectiveCamera ? 'reflet' : 'dessus';
  };

  if (what === 4) return { ...basic, promenade: promenade(W, passOf, secs) };

  // ---- one whole picture, all its shadows drawn again
  const by = new Map(), draw = R.renderBufferDirect, used = new Map(), auto = R.shadowMap.autoUpdate;
  R.renderBufferDirect = function (cam, sc, geo, mat, obj, grp) {
    const pass = passOf(cam), who = whoOf(obj, mat), k = pass + '|' + who;
    if (pass === 'image') used.set(mat, who);
    let o = by.get(k);
    if (!o) by.set(k, (o = { calls: 0, tris: 0, pts: 0 }));
    NOW = o;
    try {
      draw.apply(this, arguments);
    } finally {
      NOW = null;
    }
  };
  if (W.two) W.two.fresh = true;
  W.sun.shadow.needsUpdate = true;
  if (W.sunFar) W.sunFar.shadow.needsUpdate = true;
  for (const v of views) v.version = -1;
  W.render();
  R.renderBufferDirect = draw;
  const pass = {}, who = {};
  for (const [k, o] of by) {
    const [p, w] = k.split('|'), a = (pass[p] ??= [0, 0, 0]);
    a[0] += o.calls;
    a[1] += o.tris / 1000;
    a[2] += o.pts / 1000;
    (who[p] ??= []).push([w, o.calls, r1(o.tris / 1000), r1(o.pts / 1000)]);
  }
  for (const a of Object.values(pass)) for (let i = 0; i < 3; i++) a[i] = Math.round(a[i]);
  const out = { pass };
  say('QUI', Object.fromEntries(Object.entries(who).filter(([p]) => p !== 'ecran').map(([p, l]) => [p, l.sort((a, b) => b[2] - a[2])])));

  // ---- memory
  const names = new Map(), props = R.properties;
  const see = (t, n) => { if (!t || !t.isTexture || !props.has(t)) return; const g = props.get(t).__webglTexture; if (g) { const s = names.get(g) || new Set(); s.add(n); names.set(g, s); } };
  const lists = (m) => (Array.isArray(m) ? m : m ? [m] : []);
  for (const root of [W.scene, W.kept, W.two && W.two.stage].filter(Boolean)) root.traverse((o) => { for (const m of [...lists(o.material), ...lists(o.customDepthMaterial)]) { see(m.map, 'map ' + nameOf(m, o)); const u = props.has(m) && props.get(m).uniforms; for (const k in u || {}) for (const t of lists(u[k] && u[k].value)) see(t, k); } });
  const sum = (m, f = (x) => x) => { let s = 0; for (const v of m.values()) s += f(v); return s; };
  out.memoire = { images: MB(sum(T, (t) => t.b)), formes: MB(sum(B)), tampons: MB(sum(RB)), nImages: T.size, nFormes: B.size };
  const kinds = {};
  for (const [g, t] of T) {
    const k = `${t.w}x${t.h}${t.d ? 'x' + t.d : ''} l${t.l} ${FMT[t.f] || '0x' + (t.f || 0).toString(16)} ${[...(names.get(g) || ['?'])].slice(0, 4).join('+')}`;
    (kinds[k] ??= [0, 0])[0]++;
    kinds[k][1] += t.b;
  }
  if (what >= 2) say('IMAGES', Object.entries(kinds).sort((a, b) => b[1][1] - a[1][1]).slice(0, 70).map(([k, v]) => [MB(v[1]), v[0], k]));
  // (the shapes, by what they are)
  const shapes = {}, had = new Set(), gone = (a) => a && !had.has(a) && had.add(a);
  for (const root of [W.scene, W.kept, W.two && W.two.stage].filter(Boolean)) root.traverse((o) => {
    const g = o.geometry;
    if (!g) return;
    const n = whoOf(o, Array.isArray(o.material) ? o.material[0] : o.material), s = (shapes[n] ??= [0, 0, 0, '']);
    const one = (a, k) => {
      if (a && a.isInterleavedBufferAttribute) a = a.data;
      if (!gone(a)) return;
      const size = SIZE.get(a) || 0;
      s[0] += size;
      s[1] += k === 'position' ? a.count : 0;
      if (!s[3].includes(k + ' ')) s[3] += k + ' ' + (a.count ? Math.round(size / a.count) : 0) + ' ';
    };
    for (const k in g.attributes) one(g.attributes[k], k);
    if (g.index) one(g.index, 'index');
    if (o.instanceMatrix) one(o.instanceMatrix, 'matrix');
    s[2]++;
  });
  say('FORMES', Object.entries(shapes).sort((a, b) => b[1][0] - a[1][0]).slice(0, 40).map(([k, v]) => [MB(v[0]), v[2], Math.round(v[1] / 1000), k, v[3]]));
  if (what === 3 || !pipe || !pipe.temporal) {
    out.s = Math.round((performance.now() - t0) / 1000);
    return out;
  }

  // ---- readings and surfaces: the landscape once more, in the same order
  const w = pipe.scene.width, h = pipe.scene.height, N = w * h;
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) });
  const mats = [...used.keys()], was = mats.map((m) => [m.blending, m.depthWrite, m.colorWrite]), back = W.scene.background, scene = pipe.scene, ca = R.getClearAlpha(), cc = R.getClearColor(new THREE.Color());
  const mask = land.layers.mask, px = new Uint16Array(N * 4), half = THREE.DataUtils.fromHalfFloat;
  mats.forEach(counting);
  W.scene.background = null;
  R.setClearColor(0, 0);
  R.shadowMap.autoUpdate = false;
  pipe.scene = rt;
  const goes = [[2, 1], [0]];
  const go = (first) => goes.forEach((l, i) => {
    land.layers.mask = l.reduce((m, x) => m | (1 << x), 0);
    pipe.part(W.scene, land, first && !i);
  });
  const read = () => {
    R.readRenderTargetPixels(rt, 0, 0, w, h, px);
    const s = [0, 0, 0];
    for (let i = 0; i < N * 4; i += 4) for (let k = 0; k < 3; k++) if (px[i + k]) s[k] += half(px[i + k]);
    return s.map((x) => x / N);
  };
  const colours = (f) => mats.forEach((m, i) => { m.colorWrite = f(m, i); });
  // (all that is drawn, hidden afterwards or not)
  ALL = 0;
  mats.forEach((m) => { m.blending = THREE.AdditiveBlending; });
  go(true);
  const over = read();
  // (the pixels it leaves without anything)
  mats.forEach((m) => { m.blending = THREE.NoBlending; });
  go(true);
  const seen = read();
  // (what is thrown away: the holes of the leaves, in front of what is seen)
  mats.forEach((m) => { m.blending = THREE.AdditiveBlending; m.depthWrite = false; });
  R.setRenderTarget(rt);
  R.clear(true, false, false);
  ALL = 1;
  go(false);
  const cut = read();
  ALL = 0;
  mats.forEach((m, i) => { m.depthWrite = was[i][1]; });
  out.lectures = { toutes: r2(over[0]), vues: r2(seen[0]), jetees: r2(cut[0]), total: r2(over[0] + cut[0]) };
  out.couches = { dessinees: r2(over[1]), jetees: r2(cut[2]), couvert: r2(seen[1]) };
  out.taille = [w, h];
  // ---- other orders: what is read then; and which materials are hidden
  if (what === 5) {
    const late = (r) => (r <= -1 ? 1.2 + (r + 2) * 0.1 : r), rest = (a, b) => a.materialVariant - b.materialVariant || a.z - b.z || a.id - b.id;
    const orders = {
      now: null,
      near: (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id,
      route: (a, b) => a.groupOrder - b.groupOrder || late(a.renderOrder) - late(b.renderOrder) || a.material.id - b.material.id || rest(a, b),
      nearRoute: (a, b) => a.groupOrder - b.groupOrder || late(a.renderOrder) - late(b.renderOrder) || a.z - b.z || a.id - b.id,
      allNear: (a, b) => a.groupOrder - b.groupOrder || (a.renderOrder < 2 ? 0 : a.renderOrder) - (b.renderOrder < 2 ? 0 : b.renderOrder) || a.z - b.z || a.id - b.id,
    };
    const res = {};
    mats.forEach((m) => { m.blending = THREE.AdditiveBlending; });
    for (const [k, f] of Object.entries(orders)) {
      R.setOpaqueSort(f);
      go(true);
      const a = read();
      // (how often the material changes from one order to the next)
      let last = null, turns = 0;
      R.renderBufferDirect = function (cam, sc, geo, mat, ...r) { if (mat !== last) turns++; last = mat; return draw.call(this, cam, sc, geo, mat, ...r); };
      go(true);
      R.renderBufferDirect = draw;
      res[k] = [r2(a[0]), r2(a[1]), turns];
    }
    R.setOpaqueSort(null);
    say('ORDRES (lectures dessinees, couches, changements de matiere)', res);
    const list = {}, all = [...new Set(used.values())];
    for (const name of all) {
      mats.forEach((m, i) => { m.depthWrite = was[i][1]; });
      colours((m) => used.get(m) === name);
      go(true);
      const a = read();
      // (once more over the same depths: only what is seen passes)
      mats.forEach((m) => { m.depthWrite = false; });
      R.setRenderTarget(rt);
      R.clear(true, false, false);
      go(false);
      const b = read();
      if (a[0] >= 0.05) list[name] = [r2(a[0]), r2(b[0]), r2(a[1]), r2(b[1])];
    }
    mats.forEach((m, i) => { m.depthWrite = was[i][1]; });
    say('CACHE (lectures dessinees, vues ; couches dessinees, vues)', Object.fromEntries(Object.entries(list).sort((a, b) => (b[1][0] - b[1][1]) - (a[1][0] - a[1][1]))));
  }
  // ---- what each material takes
  if (what === 2) {
    const list = {}, all = [...new Set(used.values())];
    for (const name of all) {
      colours((m) => used.get(m) === name);
      go(true);
      const a = read();
      mats.forEach((m) => { m.depthWrite = false; });
      list[name] = [r2(a[1]), r2(a[0])];
      mats.forEach((m, i) => { m.depthWrite = was[i][1]; });
    }
    // (those of a group that are not the same)
    const more = {};
    for (const name of all) {
      const its = mats.filter((m) => used.get(m) === name);
      if (its.length < 2 || list[name][1] < 0.15) continue;
      for (const m of its) {
        colours((x) => x === m);
        go(true);
        const a = read();
        const k = name + ' / ' + nameOf(m, null);
        more[k] = [r2((more[k] ? more[k][0] : 0) + a[1]), r2((more[k] ? more[k][1] : 0) + a[0])];
      }
    }
    say('PART', { ...Object.fromEntries(Object.entries(list).sort((a, b) => b[1][1] - a[1][1])), ...more });
  }
  ALL = -1;
  pipe.scene = scene;
  mats.forEach((m, i) => { [m.blending, m.depthWrite, m.colorWrite] = was[i]; });
  W.scene.background = back;
  R.setClearColor(cc, ca);
  R.shadowMap.autoUpdate = auto;
  land.layers.mask = mask;
  FINE.value.set(1, 0, 0, 0);
  R.setRenderTarget(null);
  rt.depthTexture.dispose();
  rt.dispose();
  if (W.two) W.two.fresh = true;
  out.s = Math.round((performance.now() - t0) / 1000);
  return out;
}

// A ride of a few seconds, at several speeds, on cards that follow more or less:
// what each picture of the screen asks for (counted, not drawn).
function promenade(W, passOf, secs) {
  const R = W.renderer, draw = R.renderBufferDirect, out = [], s0 = W.s, two = W.two;
  let sum = {}, goes = 0, wholes = 0;
  const land = two._landscape;
  two._landscape = function (jump, whole, ...a) {
    goes++;
    if (!this.go || whole) this._isWhole = 0;
    land.call(this, jump, whole, ...a);
    if (this.goes.length === 1) wholes++;
  };
  R.renderBufferDirect = function (cam, sc, geo, mat, obj, grp) {
    const p = passOf(cam);
    if (p === 'ecran') return draw.apply(this, arguments);
    NOW = sum[p] ??= { calls: 0, tris: 0, pts: 0 };
    try { draw.apply(this, arguments); } finally { NOW = null; }
  };
  SKIP = true;
  const plain = [[7, 1, 60, 2], [7, 1, 30, 2], [7, 1, 20, 3], [7, 4, 60, 2], [7, 4, 30, 2], [7, 4, 20, 3], [7, 4, 10, 3], [7, 8, 60, 2], [7, 8, 20, 3], [7, 8, 10, 3], [14, 1, 30, 2], [14, 4, 20, 3]];
  const tunes = [[1, 0, 0.16, 0.16], [1.4, 0.03, 0.16, 0.25], [1.4, 0.05, 0.25, 0.35], [1.6, 0.08, 0.3, 0.45]], turned = [], tuned = secs > 100;
  for (const q of tunes) for (const r of [[7, 1, 60, 2], [7, 1, 30, 2], [7, 1, 20, 3], [14, 1, 30, 2]]) turned.push([...r, q]);
  if (tuned) secs -= 100;
  for (const [v, x, fps, turns, tune] of tuned ? turned : plain) {
    two.tune = tune;

    const dt = 1 / fps, n = Math.max(24, Math.round(fps * secs)), back = v * x * (n + 8) * dt * 0.5;
    two.turns = turns;
    W.setState(s0 - back, v, 85, 220);
    W.snap();
    W.update(0.0001);
    W.render();
    for (let i = 1; i <= n + 8; i++) {
      if (i === 9) { sum = {}; goes = wholes = 0; two.sumWide = two.nWide = two.nFast = 0; }
      W.setState(s0 - back + v * x * dt * i, v, 85, 220);
      W.update(dt * Math.min(x, 3), { ride: dt * x });
      W.render();
    }
    const per = (k) => (sum[k] ? [Math.round(sum[k].calls / n), Math.round(sum[k].tris / n / 1000)] : [0, 0]), all = Object.keys(sum).map(per).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
    out.push(`${v * x} m/s (x${x}) a ${fps} i/s, ${turns} temps : ${all[0]} ordres, ${all[1]} k triangles par image ; decor ${per('image')}, ombre ${per('ombre')}, loin ${per('ombreLoin')}, nette ${per('ombreNette')}, large ${per('ombreLarge')}, reflet ${per('reflet')} ; entiers ${wholes} sur ${n}${tune ? ' ; reglage ' + tune + ' plus large de ' + ((100 * two.sumWide) / (two.nWide || 1)).toFixed(1) + ' %, vite ' + (two.nFast || 0) : ''}`);
  }
  SKIP = false;
  R.renderBufferDirect = draw;
  two._landscape = land;
  console.log('PROMENADE\n' + out.slice(0, 6).join('\n'));
  console.log('PROMENADE\n' + out.slice(6).join('\n'));
  return out.length;
}
