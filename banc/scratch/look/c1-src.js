// What the scenery pass costs, material by material, as it is drawn on the road
// (two or three goes, half the size, lightest): lanes = invocations of the
// fragment program with the helpers of each 2 x 2 square of small triangles,
// texture reads of these lanes, and the time of the software drawing.
import './bench.js';
import * as THREE from 'three';
import { FINE } from 'proj/world/weather.js';
const WORDS = ['texture2DGradEXT', 'textureGrad', 'texture2DLodEXT', 'textureLod', 'texture2D', 'textureCube', 'texelFetch', 'texture'];
const NAME = { texture2DGradEXT: 'rq_g', textureGrad: 'rq_g', texture2DLodEXT: 'rq_l', textureLod: 'rq_l', texture2D: 'rq_2', textureCube: 'rq_t', texelFetch: 'rq_f', texture: 'rq_t' };
const HEAD = `
varying vec4 vC1b;
uniform float uC1m;
float _rd = 0.0, _dis = 0.0;
vec4 rq_t(sampler2D s, vec2 u) { _rd += 1.0; return texture(s, u); }
vec4 rq_2(sampler2D s, vec2 u) { _rd += 1.0; return texture(s, u); }
vec4 rq_2(sampler2D s, vec2 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 rq_t(sampler2D s, vec2 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 rq_t(mediump sampler2DArray s, vec3 u) { _rd += 1.0; return texture(s, u); }
vec4 rq_t(mediump sampler2DArray s, vec3 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 rq_t(samplerCube s, vec3 u) { _rd += 1.0; return texture(s, u); }
float rq_t(mediump sampler2DShadow s, vec3 u) { _rd += 1.0; return texture(s, u); }
vec4 rq_g(sampler2D s, vec2 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
vec4 rq_g(mediump sampler2DArray s, vec3 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
float rq_g(mediump sampler2DShadow s, vec3 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
float rq_l(mediump sampler2DShadow s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 rq_l(sampler2D s, vec2 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 rq_l(mediump sampler2DArray s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 rq_l(samplerCube s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 rq_f(highp sampler2D s, ivec2 u, int l) { _rd += 1.0; return texelFetch(s, u, l); }
vec4 rq_f(mediump sampler2DArray s, ivec3 u, int l) { _rd += 1.0; return texelFetch(s, u, l); }
`;
const FOOT = `
  { vec3 l = vC1b.xyz * gl_FragCoord.w, dx = dFdx(l), dy = dFdy(l);
    vec2 s = 1.0 - 2.0 * vec2(ivec2(gl_FragCoord.xy) & 1);
    float n = 1.0;
    vec3 a = l + s.x * dx, b = l + s.y * dy, c = a + s.y * dy;
    n += step(-1e-6, min(a.x, min(a.y, a.z))) + step(-1e-6, min(b.x, min(b.y, b.z))) + step(-1e-6, min(c.x, min(c.y, c.z)));
    float D = 1.0 / gl_FragCoord.w; gl_FragColor = vec4(1.0, step(25.0, D), step(70.0, D), step(150.0, D)) * 4.0 / n; }
`;

const flat = new Map();
function unindexed(g) {
  if (!g.index) return g;
  if (flat.has(g)) return flat.get(g);
  const n = g.index.count, ix = g.index.array, out = g.isInstancedBufferGeometry ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) {
    if (a.isInstancedBufferAttribute || (a.isInterleavedBufferAttribute && a.data.isInstancedInterleavedBuffer)) { out.setAttribute(k, a); continue; }
    const s = a.itemSize, src = a.isInterleavedBufferAttribute ? a.data.array : a.array, st = a.isInterleavedBufferAttribute ? a.data.stride : s, o0 = a.isInterleavedBufferAttribute ? a.offset : 0;
    if (!src || !src.length) return g; // (given back to the memory)
    const arr = new src.constructor(n * s);
    for (let i = 0; i < n; i++) for (let c = 0; c < s; c++) arr[i * s + c] = src[ix[i] * st + o0 + c];
    const b = new THREE.BufferAttribute(arr, s, a.normalized);
    b.gpuType = a.gpuType;
    out.setAttribute(k, b);
  }
  const vid = new Float32Array(n);
  for (let i = 0; i < n; i++) vid[i] = ix[i];
  out.setAttribute('aC1v', new THREE.BufferAttribute(vid, 1));
  out.groups = g.groups; out.drawRange = g.drawRange; out.boundingSphere = g.boundingSphere; out.boundingBox = g.boundingBox;
  if (g.isInstancedBufferGeometry) Object.defineProperty(out, 'instanceCount', { get: () => g.instanceCount, set: (v) => { g.instanceCount = v; } });
  flat.set(g, out);
  return out;
}

const names = new WeakMap();
const nameOf = (o, m) => {
  if (names.has(m)) return names.get(m) + (o.name && !/^tree/.test(names.get(m)) ? '/' + o.name : '');
  const n = nameOf1(o, m);
  names.set(m, n);
  return nameOf(o, m);
};
const nameOf1 = (o, m) => {
  let k = m.name || '';
  if (!k) { try { k = String(m.customProgramCacheKey()).replace(/\s+/g, ' '); } catch { k = ''; } if (k.length > 40) k = k.slice(0, 40); }
  return k || m.type;
};

window.cost = (spec) => {
  const W = window.W, R = W.renderer, gl = R.getContext(), size = spec.size ?? 0.5, light = spec.light ?? 2, turns = spec.turns ?? 2;
  W.pipe.setSize(W.canvas.width, W.canvas.height, size);
  W.lighten(light);
  const pic = window.shot(spec);
  const GOES = { 1: [[0, 1, 2]], 2: [[2, 1], [0]], 3: [[2], [1], [0]] }[turns], cam = W.two.land, w = W.pipe.scene.width, h = W.pipe.scene.height;
  const depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const f = R.renderBufferDirect, auto = R.shadowMap.autoUpdate;
  R.shadowMap.autoUpdate = false;
  let now = null;
  R.renderBufferDirect = function (c, sc, g, m, o, grp) { now = nameOf(o, m); return f.apply(this, arguments); };
  const goes = (target) => {
    const bg = W.scene.background, a = R.autoClear;
    if (spec.fine) FINE.value.set(size, Math.log2(size), 0.37, 1); // (as while riding: pictures that complete one another)
    R.setRenderTarget(target);
    GOES.forEach((l, k) => {
      cam.layers.mask = l.reduce((x, y) => x | (1 << y), 0);
      R.autoClear = !k;
      W.scene.background = k ? null : bg;
      R.render(W.scene, cam);
    });
    R.autoClear = a; W.scene.background = bg;
    FINE.value.set(1, 0, 0, 0);
  };
  const real = {}, KINDS = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'];
  for (const k of KINDS) real[k] = gl[k].bind(gl);
  const hook = (fn) => { for (const k of KINDS) gl[k] = (...a) => fn(real[k], a, k); };
  const unhook = () => { for (const k of KINDS) delete gl[k]; };
  const px = new Uint8Array(4), t4 = new Uint16Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.HALF_FLOAT, t4);
  // ---- the time of the software drawing, each draw waited for
  const time = {}, order = [], tris = {};
  goes(rt); goes(rt);
  const texts = {};
  hook((d, a) => { if (!texts[now]) { const [v, f0] = gl.getAttachedShaders(gl.getParameter(gl.CURRENT_PROGRAM)), sv = gl.getShaderSource(v), sf = gl.getShaderSource(f0); texts[now] = gl.getShaderParameter(v, gl.SHADER_TYPE) === gl.VERTEX_SHADER ? [sv, sf] : [sf, sv]; } d(...a); });
  goes(rt); unhook();
  const N = spec.times ?? 3;
  for (let i = 0; i < 1; i++) for (const tiny of [0]) {
    hook((d, a, k) => {
      if (tiny) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); }
      wait();
      const t = performance.now();
      d(...a);
      wait();
      const e = performance.now() - t;
      if (tiny) { gl.disable(gl.SCISSOR_TEST); gl.scissor(0, 0, w, h); }
      if (!(now in time)) { time[now] = []; order.push(now); tris[now] = [0, 0]; }
      const T = (time[now][i * 2 + tiny] = (time[now][i * 2 + tiny] || 0) + e);
      if (!i && !tiny) { tris[now][0]++; tris[now][1] += (k.startsWith('drawElements') ? a[1] : a[2]) / 3 * (k.endsWith('Instanced') ? a[a.length - 1] : 1); }
    });
    goes(rt);
    unhook();
  }
  R.state.reset();
  R.state.buffers.depth.setReversed(!!R.capabilities.reversedDepthBuffer); R.state.buffers.depth.setClear(1); // (the reset forgets it: the far things would win)
  // ---- the counts
  const list = new Set(), swapped = [];
  W.scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine)) return;
    for (const m of [].concat(o.material || [])) list.add(m);
    if (o.isMesh && o.visible) { const g = unindexed(o.geometry); if (g !== o.geometry) { swapped.push([o, o.geometry]); o.geometry = g; } }
  });
  for (const m of list) {
    if (m.userData.counted) continue;
    m.userData.counted = true;
    const old = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = function (sh, r) {
      old.call(this, sh, r);
      const inc = (s) => { for (let i = 0; i < 3; i++) s = s.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (a, n) => THREE.ShaderChunk[n] ?? a); return s; };
      let fs = inc(sh.fragmentShader);
      for (const x of WORDS) fs = fs.replace(new RegExp(`(^|[^\\w])${x}(\\s*\\()`, 'g'), (a, b, c) => b + '@' + NAME[x] + c);
      fs = fs.replace(/@/g, '').replace(/\bdiscard\s*;/g, '{ _dis = 1.0; if (uC1m < 0.5) discard; }');
      // (cats: of the lanes of the tree meshes, those that this cause alone takes away, in place of the reads)
      if (/^(hole|fade|edge|lens)$/.test(spec.cats) && /float show = clamp/.test(fs)) {
        const C = { hole: 'tCard.a < 0.1', fade: 'vShow * 1.2 <= vTree.w', edge: 'cE <= side', lens: 'tClear <= 0.0' }[spec.cats];
        fs = fs.replace('float show = clamp', 'float cE = edge; _rd = -99.0;\n _cat = (' + C + ') ? 1.0 : 0.0;\n float show = clamp').replace(/void main\(\) \{/, 'float _cat = 0.0;\nvoid main() {');
        fs = fs.replace('if (tLeaf > 0.5 && tCard.a < 0.1) { _dis = 1.0; if (uC1m < 0.5) discard; }', 'if (tLeaf > 0.5 && tCard.a < 0.1) { _dis = 1.0; if (uC1m < 0.5) discard; }');
        fs = fs.slice(0, fs.lastIndexOf('}')) + ' _rd = _cat;\n}' + fs.slice(fs.lastIndexOf('}') + 1);
      }
      fs = fs.replace('gl_FragColor = vec4(0.0); return; }', () => FOOT + ' return; }');
      let k = fs.lastIndexOf('}');
      fs = fs.slice(0, k) + FOOT + fs.slice(k);
      sh.fragmentShader = HEAD + fs;
      if (spec.cats === 'whole') sh.vertexShader = sh.vertexShader.replace('bt = clamp(1.0 - (1.0 - top1) / up1, 0.0, 1.0);', '');
      if (spec.cats === 'tips') sh.vertexShader = sh.vertexShader.replace('/ 0.992 + 0.01', '/ 0.992 + 0.06');
      let vs = inc(sh.vertexShader).replace(/\bgl_VertexID\b/g, 'int(aC1v + 0.5)');
      k = vs.lastIndexOf('}');
      sh.vertexShader = (/int\(aC1v/.test(vs) ? 'attribute float aC1v;\n' : '') + 'varying vec4 vC1b;\n' + vs.slice(0, k) + '\n  { int q = gl_VertexID % 3; vC1b = vec4(q == 0, q == 1, q == 2, 1.0) * gl_Position.w; }\n' + vs.slice(k);
    };
    m.customProgramCacheKey = () => key + '|lanes';
    m.needsUpdate = true;
  }
  let said = 0;
  R.debug.onShaderError = (g, p, vs, fs) => {
    const why = g.getShaderInfoLog(fs) || g.getShaderInfoLog(vs) || g.getProgramInfoLog(p) || '';
    if (said++ < 3) console.error('BAD ' + now + ' ' + why.slice(0, 400));
  };
  // (every surface that passes the depth, those without a hole; then the same with the holes)
  const px4 = new Float32Array(w * h * 4), half = new Uint16Array(w * h * 4), un = THREE.DataUtils.fromHalfFloat;
  const maps = {}, res = {};
  const total = new Float32Array(w * h), totalR = new Float32Array(w * h);
  gl.getExtension('EXT_float_blend');
  const bg = W.scene.background;
  W.scene.background = null;
  R.setClearColor(0, 0);
  // (all in one drawing: the picture is read and emptied each time the material changes)
  // ---- one page, one place, several orders: what each of them shades
  const cp = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
  const near = [], pics = [], first = new Map(swapped);
  W.scene.traverse((o) => { if (o.isMesh && o.visible && o.layers.test(((l) => (l.mask = 7, l))(new THREE.Layers()))) { if (/^tree mesh/.test(o.material.name) && o.count) near.push(o); if (o.material.name === 'tree picture') pics.push(o); } });
  const undo = [];
  const spread = (m, attr, size, order) => { const A = attr.array, old = A.slice(); order.forEach((j, i) => { for (let c = 0; c < size; c++) A[i * size + c] = old[j * size + c]; }); (attr.data || attr).clearUpdateRanges?.(); (attr.data || attr).needsUpdate = true; undo.push(() => { A.set(old); (attr.data || attr).needsUpdate = true; }); };
  const distN = (m, i) => { const A = m.instanceMatrix.array, g = m.matrixWorld.elements; return Math.hypot(A[i * 16 + 12] + g[12] - cp.x, A[i * 16 + 14] + g[14] - cp.z); };
  const DO = {
    n: () => near.forEach((m) => { const ix = [...Array(m.count).keys()].sort((a, b) => distN(m, a) - distN(m, b)); spread(m, m.instanceMatrix, 16, ix); spread(m, m.instanceColor, 3, ix); }),
    k: () => { const by = near.map((m) => [m, Math.min(...[...Array(m.count).keys()].map((i) => distN(m, i)))]).sort((a, b) => a[1] - b[1]); by.forEach(([m], i) => { const o = m.renderOrder; m.renderOrder = -0.2 + i * 0.001; undo.push(() => (m.renderOrder = o)); }); },
    p: () => pics.forEach((m) => { const d = m.geometry.attributes.aTree.data, n = m.geometry.instanceCount, A = d.array, g = m.matrixWorld.elements, D = Array.from({ length: n }, (_, i) => Math.hypot(A[i * 6] + g[12] - cp.x, A[i * 6 + 2] + g[14] - cp.z)), ix = [...Array(n).keys()].sort((a, b) => D[a] - D[b]); const old = A.slice(); ix.forEach((j, i) => { for (let c = 0; c < 6; c++) A[i * 6 + c] = old[j * 6 + c]; }); d.clearUpdateRanges(); d.needsUpdate = true; undo.push(() => { A.set(old); d.needsUpdate = true; }); }),
    // the triangles of a tree: those that face its picture first (b), or from the outside to the inside (o)
    b: () => leaves((x, y, z) => -(x + z)), z: () => leaves((x, y, z) => -z), o: () => leaves((x, y, z) => -Math.hypot(x, z)), m: () => leaves((x, y, z) => -(x + z) - 0.7 * Math.hypot(x, z)),
  };
  const leaves = (key) => near.forEach((m) => {
    const g = first.get(m) || m.geometry, now1 = m.geometry;
    if (!g.index) return;
    const P1 = g.attributes.position, ix = g.index.array, n = ix.length / 3, K = new Float32Array(n);
    for (let t = 0; t < n; t++) { let x = 0, y = 0, z = 0; for (let c = 0; c < 3; c++) { const v = ix[t * 3 + c]; x += P1.getX(v) / 3; y += P1.getY(v) / 3; z += P1.getZ(v) / 3; } K[t] = key(x, y, z); }
    const o1 = [...Array(n).keys()].sort((a, b) => K[a] - K[b]), ni = new ix.constructor(ix.length);
    o1.forEach((t, i) => { for (let c = 0; c < 3; c++) ni[i * 3 + c] = ix[t * 3 + c]; });
    const g2 = g.clone(); g2.setIndex(new THREE.BufferAttribute(ni, 1));
    m.geometry = unindexed(g2);
    undo.push(() => { m.geometry = now1; });
  });
  const P = w * h, FILL = { G: /^ground/, L: /^(ground|land2)/, T: /^tree/, A: /./ }, modes = {};
  const drawn = (d, a, count, tally) => {
      const cm = gl.getParameter(gl.COLOR_WRITEMASK);
      const p = gl.getParameter(gl.CURRENT_PROGRAM), u = gl.getUniformLocation(p, 'uC1m');
      const dm = gl.getParameter(gl.DEPTH_WRITEMASK), bl = gl.isEnabled(gl.BLEND);
      const bf = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map((x) => gl.getParameter(x)), be = [gl.BLEND_EQUATION_RGB, gl.BLEND_EQUATION_ALPHA].map((x) => gl.getParameter(x));
      const a2c = gl.isEnabled(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.blendEquation(gl.FUNC_ADD);
      if (count && u) { gl.uniform1f(u, 1); gl.depthMask(false); gl.colorMask(true, true, true, true); d(...a); gl.colorMask(false, false, false, false); }
      else gl.colorMask(true, true, true, true);
      if (u) gl.uniform1f(u, 0);
      gl.depthMask(dm);
      d(...a);
      gl.colorMask(...cm);
      gl.blendFuncSeparate(...bf); gl.blendEquationSeparate(...be);
      if (!bl) gl.disable(gl.BLEND);
      if (a2c) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  };
  const tidy = () => { R.state.reset(); R.state.buffers.depth.setReversed(!!R.capabilities.reversedDepthBuffer); R.state.buffers.depth.setClear(1); };
  let img0 = null;
  for (const mode of (spec.modes || '-,G,L,T,n,k,p,b,z,o,m,nkpm,nkpmL,A').split(',')) {
    for (const c of mode) DO[c]?.();
    const fill = [...mode].map((c) => FILL[c]).find(Boolean), O = {};
    for (const count of [1, 0]) {
      const clear = gl.clear;
      if (fill) {
        hook((d, a) => { if (fill.test(now)) d(...a); });
        goes(rt); unhook(); tidy();
        gl.clear = (b) => clear.call(gl, b & ~gl.DEPTH_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.properties.get(rt).__webglFramebuffer); gl.colorMask(true, true, true, true); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      let last = null;
      const flush = () => {
        if (last === null) return;
        const o = (O[last] ??= { lanes: 0, reads: 0, gone: 0, far: 0, kept: 0 });
        gl.colorMask(true, true, true, true);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.HALF_FLOAT, half);
        gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
        for (let i = 0; i < P; i++) {
          const v = half[i * 4];
          if (!v) continue;
          const a = un(v);
          if (!count) { o.kept += a / P; continue; }
          o.lanes += a / P; o.reads += un(half[i * 4 + 1]) / P; o.gone += un(half[i * 4 + 2]) / P; o.far += un(half[i * 4 + 3]) / P;
        }
      };
      hook((d, a) => { if (now !== last) { flush(); last = now; } drawn(d, a, count); });
      goes(rt);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.properties.get(rt).__webglFramebuffer);
      flush();
      unhook();
      delete gl.clear;
      tidy();
    }
    for (const u of undo.splice(0).reverse()) u();
    const T = {};
    for (const [k, o] of Object.entries(O)) T[k] = [o.lanes, o.reads, o.gone, o.far].map((v) => +v.toFixed(4));
    modes[mode] = T;
  }
  R.renderBufferDirect = f;
  for (const [o, g] of swapped) o.geometry = g;
  R.shadowMap.autoUpdate = auto;
  R.setRenderTarget(null);
  W.scene.background = bg;
  rt.dispose(); depthTexture.dispose();
  return { texts, w, h, modes, tris, order, bad: said, pic: pic.img };
};
